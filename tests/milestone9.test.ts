import { describe, expect, it } from 'vitest';
import { City, cityCoinBonus, cityEffects, NO_CITY_EFFECTS } from '../src/core/City';
import { validateContent } from '../src/core/content';
import { buildLoadout } from '../src/core/loadout';
import { summarize } from '../src/core/analyticsSummary';
import { Profile } from '../src/core/Profile';
import { StageSim } from '../src/core/StageSim';
import type { ISaveService } from '../src/services/interfaces';
import { loadRealContent } from './helpers';

class MemorySave implements ISaveService {
  store = new Map<string, string>();
  async load<T>(key: string) { const v = this.store.get(key); return v ? (JSON.parse(v) as T) : null; }
  async save<T>(key: string, value: T) { this.store.set(key, JSON.stringify(value)); }
  async remove(key: string) { this.store.delete(key); }
}

async function richPlayer(coins = 5000) {
  const c = await loadRealContent();
  const save = new MemorySave();
  const profile = await Profile.load(save, 'en', { starterDefenses: c.economy.starterDefenses, startingCoins: coins });
  return { c, save, profile, city: new City(c, profile) };
}

describe('building data', () => {
  it('loads five buildings and eight plots, all valid', async () => {
    const c = await loadRealContent();
    expect(Object.keys(c.city.buildings).sort()).toEqual(['arsenal', 'homes', 'power_station', 'radar', 'water_plant']);
    expect(c.city.plots).toHaveLength(8);
    expect(validateContent(c)).toEqual([]);
  });

  it('rejects buildings stronger than the caps, weaker upgrades and duplicate plots', async () => {
    const c = await loadRealContent();
    const power = c.city.buildings.power_station;
    const bad = {
      ...c,
      city: {
        ...c.city,
        plots: [...c.city.plots, c.city.plots[0]],
        buildings: {
          ...c.city.buildings,
          power_station: { ...power, levels: [{ level: 1, price: 100, value: 99 }, { level: 2, price: 100, value: 1 }] },
        },
      },
    };
    const errors = validateContent(bad).join('\n');
    expect(errors).toMatch(/plot ids must be unique/);
    expect(errors).toMatch(/exceeds the bonusShield cap/);
    expect(errors).toMatch(/weaker than the level before/);
  });
});

describe('Build mode rules', () => {
  it('builds on an empty plot, paying through the wallet log', async () => {
    const { city, profile } = await richPlayer(1000);
    const res = city.build('w1', 'homes');
    expect(res.ok).toBe(true);
    expect(profile.wallet.balance).toBe(1000 - 150);
    expect(profile.wallet.log.at(-1)?.source).toBe('building_built:homes:w1');
    expect(city.buildingOn('w1')).toEqual({ buildingId: 'homes', level: 1 });
    expect(city.plotOf('homes')).toBe('w1');
  });

  it('allows each building type once and one building per plot', async () => {
    const { city } = await richPlayer();
    expect(city.build('w1', 'homes').ok).toBe(true);
    expect(city.build('w2', 'homes')).toEqual({ ok: false, error: 'already_built' });
    expect(city.build('w1', 'power_station')).toEqual({ ok: false, error: 'plot_taken' });
    expect(city.build('nowhere', 'power_station')).toEqual({ ok: false, error: 'unknown_plot' });
    expect(city.build('w2', 'castle')).toEqual({ ok: false, error: 'unknown_building' });
    // An empty plot offers only the types not built yet.
    expect(city.offersForPlot('w2').map((o) => o.buildingId).sort()).toEqual(['arsenal', 'power_station', 'radar', 'water_plant']);
  });

  it('upgrades level by level up to the maximum', async () => {
    const { city, profile } = await richPlayer();
    city.build('e1', 'power_station');
    expect(city.upgrade('e1').ok).toBe(true);
    expect(city.upgrade('e1').ok).toBe(true);
    expect(city.buildingOn('e1')?.level).toBe(3);
    expect(city.upgrade('e1')).toEqual({ ok: false, error: 'max_level' });
    expect(city.offer('power_station').kind).toBe('max');
    expect(city.upgrade('e2')).toEqual({ ok: false, error: 'empty_plot' });
    expect(profile.wallet.log.at(-1)?.source).toBe('building_upgraded:power_station:3');
  });

  it('refuses when coins are short and changes nothing', async () => {
    const { city, profile } = await richPlayer(100);
    expect(city.build('w1', 'power_station')).toEqual({ ok: false, error: 'not_enough_coins' });
    expect(profile.wallet.balance).toBe(100);
    expect(city.buildingOn('w1')).toBeNull();
  });

  it('keeps the city after saving and loading; old saves start with an empty city', async () => {
    const { c, save, profile, city } = await richPlayer();
    city.build('w3', 'water_plant');
    city.upgrade('w3');
    await profile.persist();
    const again = await Profile.load(save, 'en', { starterDefenses: c.economy.starterDefenses, startingCoins: 0 });
    expect(again.buildings).toEqual({ w3: { buildingId: 'water_plant', level: 2 } });

    const raw = JSON.parse(save.store.get('profile')!);
    delete raw.buildings; // a 0.8.0 save
    save.store.set('profile', JSON.stringify(raw));
    const old = await Profile.load(save, 'en');
    expect(old.buildings).toEqual({});
    expect(new City(c, old).effects()).toEqual(NO_CITY_EFFECTS);
  });
});

describe('building effects', () => {
  it('add up per type and stay within the caps', async () => {
    const c = await loadRealContent();
    const full = cityEffects(c.city, {
      a: { buildingId: 'power_station', level: 3 },
      b: { buildingId: 'water_plant', level: 3 },
      d: { buildingId: 'homes', level: 3 },
      e: { buildingId: 'arsenal', level: 3 },
    });
    expect(full).toEqual({ bonusShield: 15, shieldRechargeScale: 0.75, coinBonusPercent: 15, ammoPacks: 6, radar: null });
    // Even a tampered save with extra copies cannot go past the caps.
    const tampered = cityEffects(c.city, {
      a: { buildingId: 'power_station', level: 3 },
      b: { buildingId: 'power_station', level: 3 },
    });
    expect(tampered.bonusShield).toBe(c.city.caps.bonusShield);
    // Unknown buildings or levels are ignored.
    expect(cityEffects(c.city, { x: { buildingId: 'castle', level: 1 }, y: { buildingId: 'homes', level: 9 } })).toEqual(NO_CITY_EFFECTS);
  });

  it('homes add a rounded share of the win reward', () => {
    expect(cityCoinBonus(130, { ...NO_CITY_EFFECTS, coinBonusPercent: 10 })).toBe(13);
    expect(cityCoinBonus(125, { ...NO_CITY_EFFECTS, coinBonusPercent: 5 })).toBe(6);
    expect(cityCoinBonus(0, { ...NO_CITY_EFFECTS, coinBonusPercent: 15 })).toBe(0);
  });

  it('the power station raises the starting shield and the water plant shortens the recharge', async () => {
    const c = await loadRealContent();
    // A stage that has the energy shield launcher.
    const stage = Object.values(c.stages).find((s) => s.loadout.some((l) => c.defenses[l.defenseId].kind === 'shield'))!;
    const loadout = buildLoadout(c, stage, () => 1);
    const plain = new StageSim(c, stage, loadout, () => 0.5);
    const city = new StageSim(c, stage, loadout, () => 0.5, 15, null, 0.75);
    expect(city.maxShield).toBe(plain.maxShield + 15);

    const rechargeAfterUse = (sim: StageSim) => {
      const shield = sim.defenses.find((d) => d.def.kind === 'shield');
      if (!shield) return null;
      sim.activateShield(shield);
      for (let i = 0; i < 60 * 20 && shield.activeTime > 0; i++) sim.update(1 / 60);
      return shield.cooldown;
    };
    const a = rechargeAfterUse(plain);
    const b = rechargeAfterUse(city);
    expect(a).toBeGreaterThan(0);
    expect(b).toBeCloseTo((a ?? 0) * 0.75, 1);
  });
});

describe('playtest summary', () => {
  it('reports who built what and the coins homes added', () => {
    const ev = (name: string, data: Record<string, string | number | boolean>) => ({ name, time: '2026-11-08T10:00:00Z', data });
    const s = summarize([
      { playerId: 'a', events: [ev('building_built', { buildingId: 'homes' }), ev('building_upgraded', { buildingId: 'homes', level: 2 }), ev('stage_win', { stageId: 'w1_s1', cityBonusCoins: 21 })] },
      { playerId: 'b', events: [ev('stage_win', { stageId: 'w1_s1' })] },
    ], ['w1_s1']);
    expect(s.city).toEqual({ builtBy: { homes: 1 }, upgrades: { homes: 1 }, bonusCoins: 21, playersWhoBuilt: 1 });
  });
});