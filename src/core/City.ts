// Build mode rules: placing and upgrading city buildings on plots, and the light bonuses they
// give in stages. Pure logic, like Shop: the UI asks for offers and calls build/upgrade, and
// every coin spent goes through the wallet's event log.

import type { PlacedBuilding, Profile } from './Profile';
import type { BuildingEffect, CityDef, GameContent } from './types';

export interface CityEffects {
  /** Extra shield points at the start of every stage. */
  bonusShield: number;
  /** The energy shield's recharge time is multiplied by this (below 1 = faster). */
  shieldRechargeScale: number;
  /** Extra coins on every win, in percent of the stage reward. */
  coinBonusPercent: number;
  /** Arsenal: ammunition packs of each launcher type that can be kept in store (0 = no Arsenal). */
  ammoPacks: number;
  /** Radar station: extra detection range on the side of the city it stands on (null = none). */
  radar: RadarCover | null;
}

/** The half of the sky a radar station watches, and how much further it sees there. */
export interface RadarCover {
  side: 'west' | 'east';
  range: number;
}

export const NO_CITY_EFFECTS: CityEffects = { bonusShield: 0, shieldRechargeScale: 1, coinBonusPercent: 0, ammoPacks: 0, radar: null };

export type CityOfferKind = 'build' | 'upgrade' | 'max';

export interface CityOffer {
  buildingId: string;
  kind: CityOfferKind;
  /** Current level (0 = not built). */
  level: number;
  nextLevel: number | null;
  price: number | null;
  affordable: boolean;
  /** Effect value now (0 when not built) and after the purchase (null at max). */
  value: number;
  nextValue: number | null;
}

export type CityError = 'unknown_plot' | 'unknown_building' | 'plot_taken' | 'already_built' | 'plot_locked' | 'empty_plot' | 'max_level' | 'not_enough_coins';

/** Adds up the effects of the placed buildings, each total kept within the caps in buildings.json. */
export function cityEffects(city: CityDef, placed: Record<string, PlacedBuilding>): CityEffects {
  const totals: Record<BuildingEffect, number> = { bonusShield: 0, shieldRechargePercent: 0, coinBonusPercent: 0, ammoPacks: 0, radarRange: 0 };
  let radarSide: RadarCover['side'] | null = null;
  for (const [plotId, p] of Object.entries(placed)) {
    const def = city.buildings[p.buildingId];
    const lvl = def?.levels[p.level - 1];
    if (!lvl) continue;
    totals[def.effect] += lvl.value;
    // A radar watches the half of the sky on its side of the city (plots stand west or east).
    if (def.effect === 'radarRange') radarSide = (city.plots.find((q) => q.plotId === plotId)?.x ?? 0) < 0 ? 'west' : 'east';
  }
  const cap = (e: BuildingEffect) => Math.min(totals[e], city.caps[e]);
  return {
    bonusShield: cap('bonusShield'),
    shieldRechargeScale: 1 - cap('shieldRechargePercent') / 100,
    coinBonusPercent: cap('coinBonusPercent'),
    ammoPacks: cap('ammoPacks'),
    radar: radarSide && totals.radarRange > 0 ? { side: radarSide, range: cap('radarRange') } : null,
  };
}

/** Extra coins the homes add to a stage reward (whole coins, rounded). */
export function cityCoinBonus(rewardCoins: number, effects: CityEffects): number {
  return Math.round((rewardCoins * effects.coinBonusPercent) / 100);
}

export class City {
  constructor(private readonly content: GameContent, private readonly profile: Profile) {}

  get def(): CityDef {
    return this.content.city;
  }

  /** The building on a plot, or null for an empty plot. */
  buildingOn(plotId: string): PlacedBuilding | null {
    return this.profile.buildings[plotId] ?? null;
  }

  /** Where a building type stands (each type can be built once), or null. */
  plotOf(buildingId: string): string | null {
    return Object.entries(this.profile.buildings).find(([, b]) => b.buildingId === buildingId)?.[0] ?? null;
  }

  effects(): CityEffects {
    return cityEffects(this.def, this.profile.buildings);
  }

  /**
   * The stage a plot is still waiting for, or null when it is open. A plot with a building on it
   * always counts as open (a save from before the plot was locked keeps working).
   */
  lockOf(plotId: string): string | null {
    const plot = this.def.plots.find((p) => p.plotId === plotId);
    if (!plot?.unlockAfter || this.buildingOn(plotId)) return null;
    return this.profile.stage(plot.unlockAfter).wins > 0 ? null : plot.unlockAfter;
  }

  /** Plot ids that are locked right now. */
  lockedPlots(): string[] {
    return this.def.plots.map((p) => p.plotId).filter((id) => this.lockOf(id) != null);
  }

  /** Empty plot: one 'build' offer per building type not yet built (none while locked). Built plot: its upgrade (or max). */
  offersForPlot(plotId: string): CityOffer[] {
    const here = this.buildingOn(plotId);
    if (here) return [this.offer(here.buildingId)];
    if (this.lockOf(plotId)) return [];
    return Object.keys(this.def.buildings).filter((id) => !this.plotOf(id)).map((id) => this.offer(id));
  }

  offer(buildingId: string): CityOffer {
    const def = this.def.buildings[buildingId];
    const plot = this.plotOf(buildingId);
    const level = plot ? this.profile.buildings[plot].level : 0;
    const value = level ? def.levels[level - 1].value : 0;
    if (level >= def.levels.length) return { buildingId, kind: 'max', level, nextLevel: null, price: null, affordable: false, value, nextValue: null };
    const next = def.levels[level];
    return {
      buildingId, kind: level ? 'upgrade' : 'build', level, nextLevel: next.level,
      price: next.price, affordable: this.profile.wallet.canAfford(next.price), value, nextValue: next.value,
    };
  }

  /** Builds a new building on an empty plot. */
  build(plotId: string, buildingId: string): { ok: true; offer: CityOffer } | { ok: false; error: CityError } {
    if (!this.def.plots.some((p) => p.plotId === plotId)) return { ok: false, error: 'unknown_plot' };
    if (!this.def.buildings[buildingId]) return { ok: false, error: 'unknown_building' };
    if (this.buildingOn(plotId)) return { ok: false, error: 'plot_taken' };
    if (this.plotOf(buildingId)) return { ok: false, error: 'already_built' };
    if (this.lockOf(plotId)) return { ok: false, error: 'plot_locked' };
    return this.buy(plotId, buildingId);
  }

  /** Raises the building on a plot one level. */
  upgrade(plotId: string): { ok: true; offer: CityOffer } | { ok: false; error: CityError } {
    const here = this.buildingOn(plotId);
    if (!here) return { ok: false, error: 'empty_plot' };
    return this.buy(plotId, here.buildingId);
  }

  private buy(plotId: string, buildingId: string): { ok: true; offer: CityOffer } | { ok: false; error: CityError } {
    const o = this.offer(buildingId);
    if (o.kind === 'max' || o.nextLevel == null || o.price == null) return { ok: false, error: 'max_level' };
    if (!o.affordable) return { ok: false, error: 'not_enough_coins' };
    const source = o.kind === 'build' ? `building_built:${buildingId}:${plotId}` : `building_upgraded:${buildingId}:${o.nextLevel}`;
    this.profile.wallet.debit(o.price, source);
    this.profile.setBuilding(plotId, { buildingId, level: o.nextLevel });
    return { ok: true, offer: o };
  }
}
