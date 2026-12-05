// "Next step" on the result screen (0.29.0): one concrete thing in the city or the workshop that
// answers what went wrong in this stage, so the player knows what to do next. Pure: the scene
// passes in what the city and the shop offer.

import type { FailReason } from './debrief';

export type NextStepKind = 'build_radar' | 'build_arsenal' | 'buy_pack' | 'upgrade' | 'build_power';

export interface NextStep {
  kind: NextStepKind;
  /** Where the player goes to do it. */
  target: 'city' | 'workshop';
  /** The launcher to upgrade (kind 'upgrade'). */
  defenseId?: string;
  level?: number;
  /** Coins it costs (absent for buying a pack, whose price is on the Arsenal card). */
  price?: number;
  affordable: boolean;
}

export interface UpgradeChoice {
  defenseId: string;
  nextLevel: number;
  price: number;
  affordable: boolean;
}

export interface NextStepInput {
  won: boolean;
  stars: number;
  /** Failure reasons, most frequent first (debrief). */
  reasons: FailReason[];
  /** The stage is at dusk (threats detected later). */
  dusk: boolean;
  radarBuilt: boolean;
  arsenalBuilt: boolean;
  powerBuilt: boolean;
  /** Price and affordability of building a type, or null when it can't be built now. */
  build: (buildingId: 'radar' | 'arsenal' | 'power_station') => { price: number; affordable: boolean } | null;
  /** Possible upgrades of the launchers used in this stage. */
  upgrades: UpgradeChoice[];
}

/** Reasons a stronger or faster launcher answers. */
const UPGRADE_FIXES: FailReason[] = ['too_late', 'not_fired', 'out_of_range', 'blind_spot', 'reloading', 'too_tough'];

/** The one suggestion to show, or null when there is nothing useful to suggest (a perfect win). */
export function nextStep(i: NextStepInput): NextStep | null {
  if (i.won && i.stars >= 3) return null;
  const buildStep = (kind: NextStepKind, id: 'radar' | 'arsenal' | 'power_station'): NextStep | null => {
    const b = i.build(id);
    return b ? { kind, target: 'city', price: b.price, affordable: b.affordable } : null;
  };
  // Ran out of interceptors: the Arsenal keeps spares.
  if (i.reasons.includes('out_of_ammo')) {
    if (!i.arsenalBuilt) { const s = buildStep('build_arsenal', 'arsenal'); if (s) return s; }
    else return { kind: 'buy_pack', target: 'city', affordable: true };
  }
  // At dusk, a radar station gives the extra seconds.
  if (i.dusk && !i.radarBuilt) { const s = buildStep('build_radar', 'radar'); if (s) return s; }
  // Late, out of reach or too tough: the cheapest upgrade of a launcher used here (affordable first).
  if (i.reasons.some((r) => UPGRADE_FIXES.includes(r)) && i.upgrades.length) {
    const u = [...i.upgrades].sort((a, b) => Number(b.affordable) - Number(a.affordable) || a.price - b.price)[0];
    return { kind: 'upgrade', target: 'workshop', defenseId: u.defenseId, level: u.nextLevel, price: u.price, affordable: u.affordable };
  }
  // A loss with nothing else to point at: a stronger shield.
  if (!i.won && !i.powerBuilt) return buildStep('build_power', 'power_station');
  return null;
}
