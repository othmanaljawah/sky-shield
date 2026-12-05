// What the fire-control display shows for the selected threat (build prompt section 6A).
//
// Pure: takes the stage and a choice of threat and launcher, returns the numbers to show at the
// player's difficulty and the advisor's hint. Numbers come straight from StageSim.solution, so
// the display never shows anything that is not true.
//
// Assisted: margin colour, hit chance (and salvo chance), and an advisor hint; the game picks
//           the best launcher when a threat is selected.
// Standard: the same numbers, no advice, the player's own launcher choice.
// Expert:   only time to impact and flight time; the player judges the margin.

import type { Difficulty } from './Profile';
import type { DefenseState, FireBlock, FireSolution, StageSim, ThreatState } from './StageSim';
import type { MarginColor } from './intercept';

/** Below this chance a salvo of two is worth suggesting (where salvos are allowed). */
export const SALVO_ADVICE_BELOW = 0.7;
/** A yellow margin on a threat further away than this (seconds) is worth waiting on. */
export const WAIT_ADVICE_ABOVE = 4;

export type Advice =
  /** Fire now: a good shot. */
  | 'fire'
  /** Fire two: one interceptor's chance is low, or the threat needs several hits. */
  | 'salvo'
  /** Tight margin with time to spare: wait for green. */
  | 'wait'
  /** Red: it will land before any interceptor arrives. Shield or let it go. */
  | 'too_late'
  /** The selected launcher can't engage; another one can. */
  | 'switch'
  /** Cost is high for what it would stop (only where ammo is limited). */
  | 'save_ammo'
  /** Nothing can engage it from here. */
  | 'blocked'
  /** Interceptors already in the air could finish it: pick the next threat. */
  | 'in_flight';

export interface FireControlView {
  threatUid: number;
  threatNameKey: string;
  defenseUid: number;
  defenseNameKey: string;
  timeToImpact: number;
  flightTime: number;
  /** Null in Expert (the player judges it from the two times). */
  margin: number | null;
  color: MarginColor | null;
  hitChance: number | null;
  /** Null where salvos are off, or in Expert. */
  salvoChance: number | null;
  salvoAllowed: boolean;
  /** Interceptors left; null when ammo is unlimited in this stage. */
  ammoLeft: number | null;
  /** The stage shows interceptor cost against threat value. */
  costShown: boolean;
  shotCost: number;
  threatValue: number;
  /** Seconds of reload left (0 = ready). */
  reload: number;
  /** Why it can't fire at all (range, blind spot, out of ammo, can't catch). */
  blocked: FireBlock | null;
  canFire: boolean;
  canSalvo: boolean;
  /** Assisted only. */
  advice: Advice | null;
}

/** The launcher the game would choose for a threat (Assisted): StageSim.bestSolution, else the selected one. */
export function suggestedLauncher(sim: StageSim, t: ThreatState): DefenseState | undefined {
  const best = sim.bestSolution(t);
  return sim.defenses.find((d) => d.uid === (best?.defenseUid ?? sim.selectedUid));
}

export function fireControlView(sim: StageSim, t: ThreatState, d: DefenseState, difficulty: Difficulty): FireControlView {
  const sol = sim.solution(d, t);
  // A shot that can't be fired (out of range, blind spot, can't catch it) has no real margin or
  // chance: hide them rather than show numbers that don't apply. Out of ammo still shows them.
  const expert = difficulty === 'expert' || (sol.blocked != null && sol.blocked !== 'out_of_ammo');
  const left = sim.ammoAvailable(d);
  const ammo = Number.isFinite(left) ? left : null;
  const blocked = sol.blocked ?? null;
  const canFire = !blocked && d.cooldown <= 0;
  const canSalvo = canFire && sim.salvoAllowed && (ammo == null || ammo >= 2);
  return {
    threatUid: t.id,
    threatNameKey: t.def.name_key,
    defenseUid: d.uid,
    defenseNameKey: d.def.name_key,
    timeToImpact: sol.timeToImpact,
    flightTime: sol.flightTime,
    margin: expert || !Number.isFinite(sol.margin) ? null : sol.margin,
    color: expert || !Number.isFinite(sol.flightTime) ? null : sol.color,
    hitChance: expert || blocked === 'no_solution' ? null : sol.hitChance,
    salvoChance: expert || !sim.salvoAllowed || blocked === 'no_solution' ? null : sol.salvoChance,
    salvoAllowed: sim.salvoAllowed,
    ammoLeft: ammo,
    costShown: sim.costShown,
    shotCost: sol.shotCost,
    threatValue: sol.threatValue,
    reload: Math.max(0, d.cooldown),
    blocked,
    canFire,
    canSalvo,
    advice: difficulty === 'assisted' ? advise(sim, t, d, sol) : null,
  };
}

/** The advisor's one-line hint (Assisted); null when there is nothing useful to add (reloading). */
export function advise(sim: StageSim, t: ThreatState, d: DefenseState, sol: FireSolution): Advice | null {
  const incoming = sim.interceptors.filter((p) => p.targetId === t.id).reduce((n, p) => n + Math.max(1, p.damage - (t.def.armor ?? 0)), 0);
  if (incoming >= t.hp) return 'in_flight';
  if (sol.blocked) {
    const other = sim.bestSolution(t);
    return other && other.defenseUid !== d.uid ? 'switch' : 'blocked';
  }
  if (sol.color === 'red') return 'too_late';
  // Reloading: the panel already says so; advice resumes when the launcher is ready.
  if (!sol.ready) return null;
  if (sol.color === 'yellow' && sol.timeToImpact > WAIT_ADVICE_ABOVE) return 'wait';
  // Where ammo is limited, a costly interceptor on a small threat is worth a second thought,
  // as long as there is no hurry.
  if (sim.costShown && Number.isFinite(sim.ammoAvailable(d)) && sol.shotCost > sol.threatValue && sol.timeToImpact > WAIT_ADVICE_ABOVE) return 'save_ammo';
  const lvl = d.def.levels[d.level - 1] as { damage?: number };
  const tough = t.hp > (lvl.damage ?? 0) - (t.def.armor ?? 0);
  if (sim.salvoAllowed && (sol.hitChance < SALVO_ADVICE_BELOW || tough) && sim.ammoAvailable(d) >= 2) return 'salvo';
  return 'fire';
}
