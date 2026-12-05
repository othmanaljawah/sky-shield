import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadContent } from '../src/core/content';
import { angleDiff, StageSim, type DefenseState, type ThreatState } from '../src/core/StageSim';
import type { PadDef } from '../src/core/types';

const PUBLIC = resolve(__dirname, '..', 'public');

export const readPublicJson = async (path: string): Promise<unknown> => JSON.parse(readFileSync(resolve(PUBLIC, path), 'utf8'));

export const loadRealContent = () => loadContent(readPublicJson);

/**
 * Puts a threat into a running stage at a map point, flying straight at the city centre
 * (tests use it to aim at known positions). Returns its state.
 */
export function placeThreat(s: StageSim, threatId: string, x: number, y: number, speed?: number): ThreatState {
  const def = s.content.threats[threatId];
  const v = speed ?? def.speed;
  const len = Math.hypot(x, y) || 1;
  const t: ThreatState = { id: 100000 + s.threats.length, def, x, y, vx: (-x / len) * v, vy: (-y / len) * v, hp: def.hp, wobble: 0, launchTimer: 99 };
  s.threats.push(t);
  s.tracks.set(t.id, { uid: t.id, threatId, points: [s.time, x, y] });
  return t;
}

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
  /** Minimum seconds between orders to one launcher. */
  tapInterval: number;
  /** Seconds a launcher sits with nothing to shoot before the player moves it toward the threats. */
  moveReaction: number;
  /** Reads the fire-control display: holds fire on red margins and waits for green when there is time. */
  readsMargin: boolean;
  /** Fires a salvo of two (where the stage allows) when one interceptor's chance is below this. 0 = never. */
  salvoBelow: number;
  /** Chance of picking a random reachable threat instead of the most urgent one. */
  distraction: number;
  /** Chance of firing a salvo of two at a threat that needs several hits (heavy shell, boss). */
  salvoOnTough: number;
  /** Long-range leaves drones to the short-range launcher when anything else is in reach. */
  usesRoles: boolean;
}
export const GOOD: Skill = { tapInterval: 0.25, moveReaction: 0.6, readsMargin: true, salvoBelow: 0.7, distraction: 0, salvoOnTough: 1, usesRoles: true };
export const BEGINNER: Skill = { tapInterval: 0.5, moveReaction: 1.5, readsMargin: false, salvoBelow: 0, distraction: 0.3, salvoOnTough: 0.5, usesRoles: false };

/** Seconds to impact under which a player stops waiting for a green margin. */
const URGENT_SECONDS = 4;

/**
 * A human-like player using one launcher: gives orders at a limited rate, picks the threat
 * closest to the city among those the launcher can engage (sometimes another one when
 * distracted), reads the margin and hit chance, and fires one or two interceptors.
 */
export function humanLikeShooter(defenseId: string, seed: number, skill: Skill = GOOD): (s: StageSim, t: number) => void {
  const rng = seededRng(seed + 1000);
  let nextTap = 0;
  return (s, t) => {
    const d = s.defenses.find((x) => x.def.defenseId === defenseId);
    if (!d || d.cooldown > 0 || t < nextTap) return;
    // A threat that interceptors in the air could already finish is left alone (players see the markers).
    const incoming = new Map<number, number>();
    for (const p of s.interceptors) incoming.set(p.targetId, (incoming.get(p.targetId) ?? 0) + p.damage);
    const covered = (q: ThreatState) => (incoming.get(q.id) ?? 0) - (q.def.armor ?? 0) >= q.hp;
    const options = s.threats
      .filter((q) => s.isVisible(q) && !covered(q))
      .map((q) => ({ q, sol: s.solution(d, q) }))
      .filter((o) => o.sol.possible && !o.sol.blocked && (!skill.readsMargin || o.sol.color !== 'red'));
    if (!options.length) return;
    // Long-range focuses a boss (as the stage hint tells players); otherwise the threat closest to the city.
    const long = defenseId === 'long_range_aa';
    const boss = long ? options.find((o) => o.q.def.launches) : undefined;
    const roleOptions = long && skill.usesRoles && options.some((o) => o.q.def.behavior !== 'swarm')
      ? options.filter((o) => o.q.def.behavior !== 'swarm') : options;
    let pick = boss ?? [...roleOptions].sort((a, b) => a.sol.timeToImpact - b.sol.timeToImpact)[0];
    if (!boss && rng() < skill.distraction) pick = options[Math.floor(rng() * options.length)];
    // A careful player waits for green while the threat is still far off.
    if (skill.readsMargin && pick.sol.color === 'yellow' && pick.sol.timeToImpact > URGENT_SECONDS) return;
    const tough = pick.q.hp > d.def.levels[d.level - 1].level && pick.q.hp > (s.stats(d) as { damage: number }).damage - (pick.q.def.armor ?? 0);
    const salvo = s.salvoAllowed && d.ammoLeft >= 2
      && (pick.sol.hitChance < skill.salvoBelow || (tough && rng() < skill.salvoOnTough));
    s.fireAtThreat(pick.q.id, { defenseUid: d.uid, shots: salvo ? 2 : 1, quiet: true });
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
