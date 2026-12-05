// Ammunition and the Arsenal (0.25.0): ammo counts in every stage, each launcher starts with a
// free load, and interceptors bought at the city's Arsenal are kept between stages and used only
// once the free load runs out.

import { describe, expect, it } from 'vitest';
import { Arsenal } from '../src/core/Arsenal';
import { City } from '../src/core/City';
import { Profile } from '../src/core/Profile';
import { StageSim } from '../src/core/StageSim';
import { validateContent } from '../src/core/content';
import type { ISaveService } from '../src/services/interfaces';
import { BEGINNER, GOOD, humanLikeMixedPlayer, loadRealContent, placeThreat, seededRng } from './helpers';

class MemorySave implements ISaveService {
  store = new Map<string, string>();
  async load<T>(key: string) { const v = this.store.get(key); return v ? (JSON.parse(v) as T) : null; }
  async save<T>(key: string, value: T) { this.store.set(key, JSON.stringify(value)); }
  async remove(key: string) { this.store.delete(key); }
}

async function setup(coins = 5000) {
  const c = await loadRealContent();
  const save = new MemorySave();
  const profile = await Profile.load(save, 'en', { starterDefenses: c.economy.starterDefenses, startingCoins: coins });
  const city = new City(c, profile);
  return { c, save, profile, city, arsenal: new Arsenal(c, profile, city) };
}

describe('ammunition data', () => {
  it('every World 1 stage counts ammo; only stage 5 teaches cost', async () => {
    const c = await loadRealContent();
    for (const id of c.world.stages) {
      expect(c.stages[id].fireControl?.ammo, id).toBe(true);
      expect(!!c.stages[id].fireControl?.cost, id).toBe(id === 'w1_s5');
    }
    expect(validateContent(c)).toEqual([]);
  });

  it('rejects a pack for a shield or with a bad size or price', async () => {
    const c = await loadRealContent();
    const bad = { ...c, economy: { ...c.economy, ammoPacks: [{ defenseId: 'energy_shield', size: 0, price: -1 }] } };
    const errors = validateContent(bad).join(' ');
    expect(errors).toMatch(/interceptor/);
    expect(errors).toMatch(/size/);
    expect(errors).toMatch(/price/);
  });
});

describe('the Arsenal', () => {
  it('sells nothing until it is built, then only what fits in store', async () => {
    const { profile, city, arsenal } = await setup();
    expect(arsenal.buy('long_range_aa')).toEqual({ ok: false, error: 'no_arsenal' });
    expect(city.build('w1', 'arsenal').ok).toBe(true);
    const pack = arsenal.offers().find((o) => o.defenseId === 'long_range_aa')!;
    // Level 1 stores 2 packs of each type.
    expect(pack.capacity).toBe(2 * pack.packSize);
    const before = profile.wallet.balance;
    expect(arsenal.buy('long_range_aa').ok).toBe(true);
    expect(arsenal.buy('long_range_aa').ok).toBe(true);
    expect(profile.ammoStock('long_range_aa')).toBe(2 * pack.packSize);
    expect(profile.wallet.balance).toBe(before - 2 * pack.price);
    expect(profile.wallet.log.at(-1)!.source).toBe(`ammo_bought:long_range_aa:${pack.packSize}`);
    expect(arsenal.buy('long_range_aa')).toEqual({ ok: false, error: 'storage_full' });
    // Upgrading the Arsenal makes room for more.
    expect(city.upgrade('w1').ok).toBe(true);
    expect(arsenal.buy('long_range_aa').ok).toBe(true);
  });

  it('offers only launchers the player owns, and needs the coins', async () => {
    const { profile, city, arsenal } = await setup(230);
    expect(city.build('w1', 'arsenal').ok).toBe(true);
    // Starter kit: long range only.
    expect(arsenal.offers().map((o) => o.defenseId)).toEqual(['long_range_aa']);
    expect(arsenal.buy('short_range_aa')).toEqual({ ok: false, error: 'not_owned' });
    expect(profile.wallet.balance).toBeLessThan(40);
    expect(arsenal.buy('long_range_aa')).toEqual({ ok: false, error: 'not_enough_coins' });
  });

  it('keeps the stock in the save and takes used interceptors out', async () => {
    const { c, save, profile, city, arsenal } = await setup();
    city.build('w1', 'arsenal');
    arsenal.buy('long_range_aa');
    arsenal.use({ long_range_aa: 4, short_range_aa: 99 });
    expect(profile.ammoStock('long_range_aa')).toBe(6);
    expect(profile.ammoStock('short_range_aa')).toBe(0);
    await profile.persist();
    const again = await Profile.load(save, 'en', { starterDefenses: c.economy.starterDefenses, startingCoins: 0 });
    expect(again.ammoStock('long_range_aa')).toBe(6);
  });
});

describe('ammo in a stage', () => {
  it('uses the free load first, then the Arsenal stock, then refuses', async () => {
    const c = await loadRealContent();
    const st = { ...c.stages.w1_s1, waves: [{ delaySeconds: 999, spawns: c.stages.w1_s1.waves[0].spawns }] };
    const s = new StageSim(c, st, st.loadout.map((l) => ({ ...l, level: 1 })), seededRng(1), 0, null, 1, { long_range_aa: 2 });
    const d = s.defenses[0];
    d.ammoLeft = 1;
    expect(s.ammoAvailable(d)).toBe(3);
    const fire = () => {
      const t = placeThreat(s, 'fast_rocket', d.x, d.y - 300);
      d.cooldown = 0;
      return s.fireAtThreat(t.id, { defenseUid: d.uid, quiet: true });
    };
    expect(fire()).toBe(true);
    expect(d.ammoLeft).toBe(0);
    expect(s.reserveUsed.long_range_aa ?? 0).toBe(0);
    expect(fire()).toBe(true);
    expect(fire()).toBe(true);
    expect(s.reserveUsed.long_range_aa).toBe(2);
    expect(s.ammoAvailable(d)).toBe(0);
    expect(fire()).toBe(false);
    const t = placeThreat(s, 'fast_rocket', d.x, d.y - 300);
    expect(s.solution(d, t).blocked).toBe('out_of_ammo');
  });

  it('every stage can be won with the free load alone (no Arsenal), careful or beginner', async () => {
    const c = await loadRealContent();
    for (const id of c.world.stages) {
      for (const skill of [GOOD, BEGINNER]) {
        let wins = 0;
        for (const seed of [1, 2, 3, 4, 5, 6]) {
          const st = c.stages[id];
          const s = new StageSim(c, st, st.loadout.map((l) => ({ ...l, level: 1 })), seededRng(seed));
          const p = humanLikeMixedPlayer(seed, skill);
          for (let t = 0; t < 400 && s.status === 'running'; t += 1 / 60) { p(s, t); s.update(1 / 60); }
          if (s.status === 'won') wins++;
        }
        expect(wins, `${id} ${skill === GOOD ? 'good' : 'beginner'}`).toBeGreaterThanOrEqual(5);
      }
    }
  }, 60000);
});
