// Debrief: why interceptions failed, for the result screen and the loss replay (section 6A).
//
// Fairness rule: every failed interception is explained. Pure functions over what StageSim
// recorded (shot orders and threat tracks), so tests can check every case without a renderer.

import type { FireControlDef } from './types';
import type { ShotRecord, StageSim, ThreatTrack } from './StageSim';
import { salvoChance, type MarginColor } from './intercept';

/**
 * Why a shot failed or a threat got through:
 * - too_late:     the interceptor could not reach the meeting point before the threat reached the city
 * - low_chance:   fired at a low hit chance and missed
 * - unlucky:      fired at a good chance and missed (it happens; ×2 helps for important targets)
 * - jammed:       missed because jamming pushed a good chance below the line (not used in World 1)
 * - too_tough:    hit, but the threat was tough enough to keep going
 * - out_of_range / blind_spot / out_of_ammo / reloading: an order to fire at it was refused
 * - not_fired:    nothing was fired at it
 */
export type FailReason =
  | 'too_late' | 'low_chance' | 'unlucky' | 'jammed' | 'too_tough'
  | 'out_of_range' | 'blind_spot' | 'out_of_ammo' | 'reloading' | 'not_fired';

/** Order used to break ties: the reasons a player can most easily act on first. */
export const REASON_ORDER: FailReason[] = [
  'too_late', 'not_fired', 'low_chance', 'out_of_range', 'blind_spot', 'reloading', 'out_of_ammo', 'too_tough', 'unlucky', 'jammed',
];

/** A miss below this chance (of the whole order) counts as "low chance" rather than bad luck. */
export const LOW_CHANCE_BELOW = 0.6;

/** A threat that reached the city, with the last order fired at it and the reason it got through. */
export interface Incident {
  track: ThreatTrack;
  shot?: ShotRecord;
  reason: FailReason;
  /** Shield damage it did (0 when the energy shield took it all). */
  damage: number;
}

export interface Debrief {
  /** Orders to fire, interceptors launched, and orders that hit. */
  orders: number;
  interceptors: number;
  hits: number;
  /** Threats that reached the city. */
  reached: number;
  /** Each failure reason with how often it happened, most frequent first. */
  reasons: { reason: FailReason; count: number }[];
  /** Threats that reached the city, in the order they arrived. */
  incidents: Incident[];
}

/** The reason one order failed, or null when it hit (or is still in flight / lost its target). */
export function shotFailReason(s: ShotRecord, fc: FireControlDef): FailReason | null {
  if (s.outcome === 'too_late') return 'too_late';
  if (s.outcome !== 'missed') return null;
  if (s.successChance >= LOW_CHANCE_BELOW) return 'unlucky';
  // A low chance is blamed on jamming only when jamming is what made it low: without it, the
  // order would have had a good chance. Otherwise the shot itself was a long shot.
  if (fc.jammingFactor < 1) {
    const unjammed = Math.min(fc.hitChanceMax, s.hitChance / fc.jammingFactor);
    if (salvoChance(unjammed, s.shots) >= LOW_CHANCE_BELOW) return 'jammed';
  }
  return 'low_chance';
}

/** Why a threat that reached the city got through. */
export function incidentReason(track: ThreatTrack, shot: ShotRecord | undefined, fc: FireControlDef): FailReason {
  if (shot) {
    // Still flying when the threat arrived, or launched with a red margin: too late either way.
    if (shot.outcome === 'pending' || shot.outcome === 'target_gone') return 'too_late';
    if (shot.outcome === 'hit') return 'too_tough';
    return shotFailReason(shot, fc) ?? 'too_late';
  }
  switch (track.lastBlock) {
    case 'out_of_range':
    case 'blind_spot':
    case 'out_of_ammo':
    case 'reloading':
      return track.lastBlock;
    case 'no_solution':
      return 'too_late';
    default:
      return 'not_fired';
  }
}

export function debrief(sim: Pick<StageSim, 'shots' | 'tracks'> & { content: { fireControl: FireControlDef } }): Debrief {
  const fc = sim.content.fireControl;
  const counts = new Map<FailReason, number>();
  const add = (r: FailReason) => counts.set(r, (counts.get(r) ?? 0) + 1);

  for (const s of sim.shots) {
    const r = shotFailReason(s, fc);
    if (r) add(r);
  }

  const incidents: Incident[] = [];
  for (const track of sim.tracks.values()) {
    if (track.end !== 'base') continue;
    const shot = lastShotAt(sim.shots, track.uid);
    const reason = incidentReason(track, shot, fc);
    // A failed order was already counted above; count the threats nobody answered (or that survived a hit).
    if (!shot || shot.outcome === 'hit' || shot.outcome === 'pending' || shot.outcome === 'target_gone') add(reason);
    incidents.push({ track, shot, reason, damage: track.damage ?? 0 });
  }
  incidents.sort((a, b) => (a.track.endAt ?? 0) - (b.track.endAt ?? 0));

  const reasons = [...counts.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || REASON_ORDER.indexOf(a.reason) - REASON_ORDER.indexOf(b.reason));

  return {
    orders: sim.shots.length,
    interceptors: sim.shots.reduce((n, s) => n + s.shots, 0),
    hits: sim.shots.filter((s) => s.outcome === 'hit').length,
    reached: incidents.length,
    reasons,
    incidents,
  };
}

function lastShotAt(shots: ShotRecord[], threatUid: number): ShotRecord | undefined {
  for (let i = shots.length - 1; i >= 0; i--) if (shots[i].threatUid === threatUid) return shots[i];
  return undefined;
}

/**
 * The incidents a loss replay shows: the last few that did shield damage (they ended the stage),
 * or the last few of any kind when the energy shield absorbed them all.
 */
export function replayIncidents(d: Debrief, max = 3): Incident[] {
  const harmful = d.incidents.filter((i) => i.damage > 0);
  return (harmful.length ? harmful : d.incidents).slice(-max);
}

/** Key moments of one incident on the replay timeline (stage seconds). */
export interface Timeline {
  start: number;
  end: number;
  seen: number;
  launch?: number;
  /** When the interceptor reaches (or would reach) the meeting point. */
  meet?: number;
  impact: number;
  margin?: number;
  color?: MarginColor;
  chance?: number;
}

/** Seconds of lead-in before the threat appears and of tail after the last moment. */
const TIMELINE_PAD = 0.6;

export function timelineOf(inc: Incident): Timeline {
  const p = inc.track.points;
  const first = p[0];
  const impact = inc.track.endAt ?? p[p.length - 3];
  const seen = Math.max(first, Math.min(impact, inc.track.seenAt ?? first));
  const s = inc.shot;
  const launch = s?.time;
  const meet = s ? s.time + s.flightTime : undefined;
  const lastMoment = Math.max(impact, meet ?? impact);
  return {
    start: Math.max(first, seen - TIMELINE_PAD),
    end: lastMoment + TIMELINE_PAD,
    seen,
    launch,
    meet,
    impact,
    margin: s?.margin,
    color: s?.color,
    chance: s?.successChance,
  };
}

/** A threat's position at a stage time, between recorded samples (clamped to its flight). */
export function trackAt(track: ThreatTrack, time: number): { x: number; y: number } {
  const p = track.points;
  if (time <= p[0]) return { x: p[1], y: p[2] };
  for (let i = 3; i < p.length; i += 3) {
    if (time <= p[i]) {
      const t0 = p[i - 3], t1 = p[i];
      const k = t1 > t0 ? (time - t0) / (t1 - t0) : 1;
      return { x: p[i - 2] + (p[i + 1] - p[i - 2]) * k, y: p[i - 1] + (p[i + 2] - p[i - 1]) * k };
    }
  }
  return { x: p[p.length - 2], y: p[p.length - 1] };
}

/** Where the interceptor of an order is at a stage time (null before launch). */
export function interceptorAt(s: ShotRecord, time: number): { x: number; y: number } | null {
  if (time < s.time) return null;
  const k = s.flightTime > 0 ? Math.min(1, (time - s.time) / s.flightTime) : 1;
  return { x: s.fromX + (s.meetX - s.fromX) * k, y: s.fromY + (s.meetY - s.fromY) * k };
}
