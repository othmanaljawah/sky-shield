import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadContent } from '../src/core/content';
import { angleDiff, StageSim, type DefenseState, type ThreatState } from '../src/core/StageSim';
import type { InterceptorLevel, PadDef } from '../src/core/types';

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
 * 4 taps a second with imperfect aim), moving launchers to the side threats come from,
 * the shield when a heavy threat is close, and slow time when the sky is busy.
 */
export function humanLikeMixedPlayer(seed: number, skill: Skill = GOOD): (s: StageSim, t: number) => void {
  const shooters = ['short_range_aa', 'long_range_aa'].map((id, i) => humanLikeShooter(id, seed + i * 50, skill));
  const mover = humanLikeMover(skill);
  return (s, t) => {
    const near = s.content.world.baseRadius + 120;
    const shield = s.defenses.find((d) => d.def.kind === 'shield');
    if (shield && s.threats.some((q) => q.def.behavior === 'heavy' && StageSim.distance(q) < near)) s.activateShield(shield);
    if (s.threats.filter((q) => s.isVisible(q)).length >= 8) s.useAbility('slow_time');
    mover(s, t);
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
  /** Seconds a launcher sits with nothing to shoot before the player moves it toward the threats. */
  moveReaction: number;
}
export const GOOD: Skill = { tapInterval: 0.25, aimError: 50, lead: 1, moveReaction: 0.6 };
export const BEGINNER: Skill = { tapInterval: 0.5, aimError: 90, lead: 0.4, moveReaction: 1.5 };

/** Where a player would aim to hit a threat with a launcher (leading it by a share of the flight time). */
function aimPoint(s: StageSim, d: DefenseState, q: ThreatState, lead: number): { x: number; y: number } {
  const lv = s.stats(d) as InterceptorLevel;
  const f = (Math.hypot(q.x - d.x, q.y - d.y) / lv.projectileSpeed) * lead;
  const k = s.threatTimeScale;
  return { x: q.x + q.vx * k * f, y: q.y + q.vy * k * f };
}

/**
 * A human-like player using one launcher: taps at a limited rate, leads the threat
 * closest to the city among those it can hit, and misses by a random amount.
 */
export function humanLikeShooter(defenseId: string, seed: number, skill: Skill = GOOD): (s: StageSim, t: number) => void {
  const rng = seededRng(seed + 1000);
  let nextTap = 0;
  return (s, t) => {
    const d = s.defenses.find((x) => x.def.defenseId === defenseId);
    if (!d || d.cooldown > 0 || t < nextTap) return;
    const hittable = s.threats.filter((q) => s.isVisible(q) && s.coverage(d, ...xy(aimPoint(s, d, q, 1))) === 'ok');
    // Long-range focuses a boss (as the stage hint tells players); otherwise the threat closest to the city.
    const boss = defenseId === 'long_range_aa' ? hittable.find((q) => q.def.launches) : undefined;
    const tg = boss ?? hittable.sort((a, b) => StageSim.distance(a) - StageSim.distance(b))[0];
    if (!tg) return;
    const p = aimPoint(s, d, tg, skill.lead);
    s.select(d.uid);
    s.fireAt(p.x + (rng() - 0.5) * skill.aimError, p.y + (rng() - 0.5) * skill.aimError, true);
    nextTap = t + skill.tapInterval;
  };
}

/**
 * Moves an idle launcher (nothing it can hit for a while) to the free pad facing the most urgent
 * threat that no launcher covers, the way a player drags launchers toward the radar's warnings.
 */
export function humanLikeMover(skill: Skill = GOOD): (s: StageSim, t: number) => void {
  const idleSince = new Map<number, number>();
  // After a move a player gives the launcher a few seconds before moving it again (no hopping).
  const movedAt = new Map<number, number>();
  return (s, t) => {
    for (const d of s.defenses) {
      if (d.def.kind !== 'interceptor') continue;
      if (t - (movedAt.get(d.uid) ?? -Infinity) < skill.moveReaction * 4) continue;
      // A boss the long-range launcher cannot reach comes first (as the stage hint says).
      const boss = d.def.defenseId === 'long_range_aa' ? s.threats.find((q) => q.def.launches && s.isVisible(q)) : undefined;
      const busy = boss ? s.coverage(d, boss.x, boss.y) === 'ok' : s.threats.some((q) => s.isVisible(q) && s.coverage(d, q.x, q.y) === 'ok');
      if (busy) { idleSince.delete(d.uid); continue; }
      if (!idleSince.has(d.uid)) idleSince.set(d.uid, t);
      if (t - idleSince.get(d.uid)! < skill.moveReaction) continue;
      // Most urgent threat (closest to the city) that no launcher can reach yet, and a free pad
      // from which this launcher could reach it (a player looks at the arrows and the radar).
      const from = (pad: PadDef): DefenseState => ({ ...d, x: pad.x, y: pad.y, facing: Math.atan2(pad.y, pad.x) });
      const open = s.threats
        .filter((q) => StageSim.distance(q) < s.content.world.viewRadius + 150 && !s.defenses.some((o) => s.coverage(o, q.x, q.y) === 'ok'))
        .sort((a, b) => StageSim.distance(a) - StageSim.distance(b));
      if (boss) open.unshift(boss);
      for (const q of open) {
        const bearing = Math.atan2(q.y, q.x);
        const pad = s.freePads()
          .filter((p) => s.coverage(from(p), q.x * 0.8, q.y * 0.8) === 'ok')
          .sort((a, b) => Math.abs(angleDiff(Math.atan2(a.y, a.x), bearing)) - Math.abs(angleDiff(Math.atan2(b.y, b.x), bearing)))[0];
        if (pad) {
          if (s.moveDefenseToPad(d.uid, pad.padId)) { idleSince.set(d.uid, t); movedAt.set(d.uid, t); }
          break;
        }
      }
    }
  };
}

const xy = (p: { x: number; y: number }): [number, number] => [p.x, p.y];
