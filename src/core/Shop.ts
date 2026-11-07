// Store rules: buying defences and upgrading them with coins. Pure logic; the
// UI asks for offers and calls buy/upgrade, and every coin change goes through
// the wallet's event log.

import type { Profile } from './Profile';
import type { GameContent } from './types';

export type OfferKind = 'buy' | 'upgrade' | 'max';

export interface Offer {
  defenseId: string;
  kind: OfferKind;
  /** Current owned level (0 = not owned). */
  level: number;
  /** Level the purchase leads to, or null at max. */
  nextLevel: number | null;
  price: number | null;
  affordable: boolean;
  /** First stage that hands this defence out for free, if any. */
  earnedInStage: string | null;
}

export type PurchaseError = 'max_level' | 'not_enough_coins' | 'unknown_defense';

export class Shop {
  constructor(private readonly content: GameContent, private readonly profile: Profile) {}

  offers(): Offer[] {
    return Object.keys(this.content.defenses).map((id) => this.offer(id));
  }

  offer(defenseId: string): Offer {
    const def = this.content.defenses[defenseId];
    const level = this.profile.defenseLevel(defenseId);
    const max = this.content.economy.maxLevel;
    const earnedInStage = this.content.world.stages.find((s) => this.content.stages[s].loadout.some((l) => l.defenseId === defenseId)) ?? null;
    if (level >= max) return { defenseId, kind: 'max', level, nextLevel: null, price: null, affordable: false, earnedInStage };
    const price = def.levels[level].price;
    return {
      defenseId,
      kind: level === 0 ? 'buy' : 'upgrade',
      level,
      nextLevel: level + 1,
      price,
      affordable: this.profile.wallet.canAfford(price),
      earnedInStage,
    };
  }

  /** Buys the defence (level 1) or raises it one level. Returns an error code instead of throwing. */
  purchase(defenseId: string): { ok: true; offer: Offer } | { ok: false; error: PurchaseError } {
    if (!this.content.defenses[defenseId]) return { ok: false, error: 'unknown_defense' };
    const o = this.offer(defenseId);
    if (o.kind === 'max' || o.nextLevel == null || o.price == null) return { ok: false, error: 'max_level' };
    if (!o.affordable) return { ok: false, error: 'not_enough_coins' };
    const source = o.kind === 'buy' ? `defense_bought:${defenseId}` : `defense_upgraded:${defenseId}:${o.nextLevel}`;
    // Free level-1 purchases (price 0) do not create a wallet event.
    if (o.price > 0) this.profile.wallet.debit(o.price, source);
    this.profile.setDefenseLevel(defenseId, o.nextLevel);
    return { ok: true, offer: o };
  }

  /** True if at least one purchase is affordable right now (used to nudge players to the workshop). */
  anyAffordable(): boolean {
    return this.offers().some((o) => o.affordable);
  }
}
