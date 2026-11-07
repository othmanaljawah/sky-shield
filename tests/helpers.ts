import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadContent } from '../src/core/content';
import type { StageSim } from '../src/core/StageSim';
import type { InterceptorLevel } from '../src/core/types';

const PUBLIC = resolve(__dirname, '..', 'public');

export const readPublicJson = async (path: string): Promise<unknown> => JSON.parse(readFileSync(resolve(PUBLIC, path), 'utf8'));

export const loadRealContent = () => loadContent(readPublicJson);

/** Deterministic random numbers so simulation tests are repeatable. */
export function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A human-like player using every tool in the stage: both launchers (each at most
 * 4 taps a second with imperfect aim), the shield when a heavy threat is close,
 * and slow time when the sky is busy.
 */
export function humanLikeMixedPlayer(seed: number, skill: Skill = GOOD): (s: StageSim, t: number) => void {
  const shooters = ['short_range_aa', 'long_range_aa'].map((id, i) => humanLikeShooter(id, seed + i * 50, skill));
  return (s, t) => {
    const ground = s.content.world.groundY;
    const shield = s.defenses.find((d) => d.def.kind === 'shield');
    if (shield && s.threats.some((q) => q.def.behavior === 'heavy' && q.y > ground - 150)) s.activateShield(shield);
    if (s.threats.filter((q) => q.y > 0).length >= 8) s.useAbility('slow_time');
    for (const shoot of shooters) shoot(s, t);
  };
}

export interface Skill {
  /** Minimum seconds between taps on one launcher. */
  tapInterval: number;
  /** Aim error: up to ± half this many world units. */
  aimError: number;
  /** Fraction of the needed lead the player actually aims ahead (1 = perfect, 0 = aims at the threat itself). */
  lead: number;
}
export const GOOD: Skill = { tapInterval: 0.25, aimError: 50, lead: 1 };
export const BEGINNER: Skill = { tapInterval: 0.5, aimError: 90, lead: 0.4 };

/**
 * A human-like player using one launcher: taps at a limited rate, leads the
 * lowest threat in range, and misses by a random amount.
 */
export function humanLikeShooter(defenseId: string, seed: number, skill: Skill = GOOD): (s: StageSim, t: number) => void {
  const rng = seededRng(seed + 1000);
  let nextTap = 0;
  return (s, t) => {
    const d = s.defenses.find((x) => x.def.defenseId === defenseId);
    if (!d || d.cooldown > 0 || t < nextTap) return;
    const lv = s.stats(d) as InterceptorLevel;
    const inRange = [...s.threats].filter((q) => q.y > 0 && Math.hypot(q.x - d.x, q.y - d.y) < lv.range);
    // Long-range focuses a boss (as the stage hint tells players); otherwise the lowest threat first.
    const boss = defenseId === 'long_range_aa' ? inRange.find((q) => q.def.launches) : undefined;
    const tg = boss ?? inRange.sort((a, b) => b.y - a.y)[0];
    if (!tg) return;
    const f = (Math.hypot(tg.x - d.x, tg.y - d.y) / lv.projectileSpeed) * skill.lead;
    const k = s.threatTimeScale;
    s.select(d.uid);
    s.fireAt(tg.x + tg.vx * k * f + (rng() - 0.5) * skill.aimError, tg.y + tg.vy * k * f + (rng() - 0.5) * skill.aimError, true);
    nextTap = t + skill.tapInterval;
  };
}
