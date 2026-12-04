// The Arsenal: ammunition bought with coins and kept between stages. Pure logic, like Shop and
// City: the UI asks for offers and calls buy, and every coin spent goes through the wallet log.
//
// Each stage gives every launcher a free load (defenses.json `ammo`), enough to win when shots are
// aimed with care. Bought interceptors wait in the Arsenal and are used only once a launcher's free
// load runs out, so the stock lasts across stages and is spent only when it is needed. The Arsenal
// building decides how many packs of each type fit in store; without it nothing can be bought.

import type { City } from './City';
import type { Profile } from './Profile';
import type { AmmoPackDef, GameContent } from './types';

export interface AmmoOffer {
  defenseId: string;
  /** Interceptors in store now, and the most that fit. */
  stock: number;
  capacity: number;
  packSize: number;
  price: number;
  /** A whole pack still fits in store. */
  fits: boolean;
  affordable: boolean;
}

export type ArsenalError = 'no_arsenal' | 'unknown_pack' | 'not_owned' | 'storage_full' | 'not_enough_coins';

export class Arsenal {
  constructor(private readonly content: GameContent, private readonly profile: Profile, private readonly city: City) {}

  /** Interceptors of each type that fit in store (0 until the Arsenal is built). */
  capacity(pack: AmmoPackDef): number {
    return this.city.effects().ammoPacks * pack.size;
  }

  /** One offer per launcher type the player owns that has a pack. */
  offers(): AmmoOffer[] {
    return (this.content.economy.ammoPacks ?? [])
      .filter((p) => this.profile.defenseLevel(p.defenseId) > 0)
      .map((p) => this.offer(p));
  }

  offer(pack: AmmoPackDef): AmmoOffer {
    const stock = this.profile.ammoStock(pack.defenseId);
    const capacity = this.capacity(pack);
    return {
      defenseId: pack.defenseId, stock, capacity, packSize: pack.size, price: pack.price,
      fits: stock + pack.size <= capacity,
      affordable: this.profile.wallet.canAfford(pack.price),
    };
  }

  /** Buys one pack of interceptors for a launcher type. */
  buy(defenseId: string): { ok: true; offer: AmmoOffer } | { ok: false; error: ArsenalError } {
    const pack = (this.content.economy.ammoPacks ?? []).find((p) => p.defenseId === defenseId);
    if (!pack) return { ok: false, error: 'unknown_pack' };
    if (this.city.effects().ammoPacks <= 0) return { ok: false, error: 'no_arsenal' };
    if (this.profile.defenseLevel(defenseId) <= 0) return { ok: false, error: 'not_owned' };
    const o = this.offer(pack);
    if (!o.fits) return { ok: false, error: 'storage_full' };
    if (!o.affordable) return { ok: false, error: 'not_enough_coins' };
    this.profile.wallet.debit(pack.price, `ammo_bought:${defenseId}:${pack.size}`);
    this.profile.setAmmoStock(defenseId, o.stock + pack.size);
    return { ok: true, offer: this.offer(pack) };
  }

  /** Takes interceptors used in a stage out of store (never below 0). */
  use(used: Record<string, number>): void {
    for (const [id, n] of Object.entries(used)) {
      if (n > 0) this.profile.setAmmoStock(id, this.profile.ammoStock(id) - n);
    }
  }
}
