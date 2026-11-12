// Interception maths: the numbers behind every shot (build prompt, section 6A).
//
// Pure functions, no game state: StageSim and the fire-control display both call them, so what
// the player reads is exactly what decides the shot. All values are invented gameplay numbers
// (simple motion maths in world units and seconds), not real weapon data.
//
// For one threat and one launcher:
// - time to impact  = how long until the threat reaches the base (straight-line flight),
// - meeting point   = where an interceptor fired now meets the threat (threat keeps its velocity),
// - flight time     = launch delay + distance to the meeting point / interceptor speed,
// - margin          = time to impact - flight time (green / yellow / red, thresholds in data),
// - hit chance      = base accuracy x range factor x maneuver factor x jamming factor,
//                     clamped to the data's range (5 %..95 %); 0 when the margin is red,
// - salvo of n      = 1 - (1 - p)^n, for n times the ammo and cost.

import type { FireControlDef } from './types';

export interface Point {
  x: number;
  y: number;
}

/** A moving threat as the maths needs it (velocity already includes any slow-time factor). */
export interface Mover extends Point {
  vx: number;
  vy: number;
}

export type MarginColor = 'green' | 'yellow' | 'red';

/**
 * Seconds until a threat flying straight reaches a circle of `radius` round the city centre (0, 0).
 * Infinity when its path never touches the circle; 0 when it is already inside.
 */
export function timeToImpact(t: Mover, radius: number): number {
  if (t.x * t.x + t.y * t.y <= radius * radius) return 0;
  // |p + v s| = radius  =>  (v.v) s^2 + 2 (p.v) s + (p.p - r^2) = 0; first positive root.
  const a = t.vx * t.vx + t.vy * t.vy;
  if (a === 0) return Infinity;
  const b = 2 * (t.x * t.vx + t.y * t.vy);
  const c = t.x * t.x + t.y * t.y - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return Infinity;
  const s = (-b - Math.sqrt(disc)) / (2 * a);
  return s >= 0 ? s : Infinity;
}

/**
 * Where an interceptor launched now (after `launchDelay` seconds on the pad, then flying straight at
 * `speed`) meets a threat that keeps its velocity. Returns the point and the total flight time,
 * or null when the interceptor can never catch it.
 */
export function meetingPoint(from: Point, t: Mover, speed: number, launchDelay: number): { x: number; y: number; flightTime: number } | null {
  // Threat position when the interceptor leaves the pad.
  const px = t.x + t.vx * launchDelay - from.x;
  const py = t.y + t.vy * launchDelay - from.y;
  // |p + v s| = speed s  =>  (v.v - speed^2) s^2 + 2 (p.v) s + p.p = 0; smallest positive root.
  const a = t.vx * t.vx + t.vy * t.vy - speed * speed;
  const b = 2 * (px * t.vx + py * t.vy);
  const c = px * px + py * py;
  let s: number;
  if (Math.abs(a) < 1e-9) {
    if (b >= 0) return null;
    s = -c / b;
  } else {
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const r = Math.sqrt(disc);
    const s1 = (-b - r) / (2 * a);
    const s2 = (-b + r) / (2 * a);
    const pos = [s1, s2].filter((v) => v >= 0);
    if (!pos.length) return null;
    s = Math.min(...pos);
  }
  return { x: from.x + px + t.vx * s, y: from.y + py + t.vy * s, flightTime: launchDelay + s };
}

export function marginColor(margin: number, fc: FireControlDef): MarginColor {
  if (margin > fc.marginGreenAbove) return 'green';
  if (margin >= fc.marginYellowAbove) return 'yellow';
  return 'red';
}

/** Hit chance falls from 1 at the launcher to `rangeFactorAtMaxRange` at the edge of its range. */
export function rangeFactor(distance: number, range: number, fc: FireControlDef): number {
  const k = Math.max(0, Math.min(1, distance / range));
  return 1 - (1 - fc.rangeFactorAtMaxRange) * k;
}

export function clampChance(p: number, fc: FireControlDef): number {
  return Math.max(fc.hitChanceMin, Math.min(fc.hitChanceMax, p));
}

/**
 * Chance one interceptor hits. A red margin means the threat reaches the base first, so the
 * chance is 0 (a red shot never succeeds; there is no random rescue).
 */
export function hitChance(
  inputs: { accuracy: number; distance: number; range: number; maneuver: number; color: MarginColor },
  fc: FireControlDef,
): number {
  if (inputs.color === 'red') return 0;
  const p = inputs.accuracy * rangeFactor(inputs.distance, inputs.range, fc) * (1 - inputs.maneuver) * fc.jammingFactor;
  return clampChance(p, fc);
}

/** Chance that at least one of `shots` independent interceptors hits. */
export function salvoChance(p: number, shots: number): number {
  return 1 - (1 - p) ** Math.max(1, shots);
}
