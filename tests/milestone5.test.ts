import { describe, expect, it } from 'vitest';
import { workshopCards } from '../src/app/workshopView';
import { validateContent } from '../src/core/content';
import { buildLoadout } from '../src/core/loadout';
import { Profile } from '../src/core/Profile';
import { Shop } from '../src/core/Shop';
import { rewardFor, StageSim } from '../src/core/StageSim';
import { Wallet } from '../src/core/Wallet';
import type { GameContent, StageDef } from '../src/core/types';
import type { ISaveService } from '../src/services/interfaces';
import { BEGINNER, humanLikeMixedPlayer, loadRealContent, seededRng } from './helpers';

class MemorySave implements ISaveService {
  store = new Map<string, string>();
  async load<T>(key: string) { const v = this.store.get(key); return v ? (JSON.parse(v) as T) : null; }
  async save<T>(key: string, value: T) { this.store.set(key, JSON.stringify(value)); }
  async remove(key: string) { this.store.delete(key); }
}

async function setup(coins = 0) {
  const c = await loadRealContent();
  const save = new MemorySave();
  const profile = await Profile.load(save, 'en', c.economy);
  if (coins > 0) profile.wallet.credit(coins, 'test');
  return { c, save, profile, shop: new Shop(c, profile) };
}

describe('starting kit', () => {
  it('new players own only the starter defences, from economy data', async () => {
    const { c, profile } = await setup();
    for (const id of Object.keys(c.defenses)) {
      expect(profile.defenseLevel(id), id).toBe(c.economy.starterDefenses[id] ?? 0);
    }
    expect(profile.wallet.balance).toBe(c.economy.startingCoins);
  });

  it('rejects broken economy data', async () => {
    const c = await loadRealContent();
    const bad = { ...c.economy, starterDefenses: { mystery: 1 }, replayRewardFactor: 2 };
    const errors = validateContent({ ...c, economy: bad }).join('\n');
    expect(errors).toMatch(/starter defense "mystery"/);
    expect(errors).toMatch(/replayRewardFactor/);
  });
});

describe('Shop', () => {
  it('buys a defence with coins and records it in the wallet log', async () => {
    const { c, profile, shop } = await setup(500);
    const price = c.defenses.energy_shield.levels[0].price;
    const res = shop.purchase('energy_shield');
    expect(res.ok).toBe(true);
    expect(profile.defenseLevel('energy_shield')).toBe(1);
    expect(profile.wallet.balance).toBe(500 - price);
    expect(profile.wallet.log.at(-1)).toMatchObject({ type: 'debit', amount: price, source: 'defense_bought:energy_shield' });
  });

  it('upgrades level by level up to the max, charging each level price', async () => {
    const { c, profile, shop } = await setup(10_000);
    const levels = c.defenses.long_range_aa.levels;
    let spent = 0;
    for (let lvl = 2; lvl <= c.economy.maxLevel; lvl++) {
      const res = shop.purchase('long_range_aa');
      expect(res.ok).toBe(true);
      spent += levels[lvl - 1].price;
      expect(profile.defenseLevel('long_range_aa')).toBe(lvl);
      expect(profile.wallet.log.at(-1)!.source).toBe(`defense_upgraded:long_range_aa:${lvl}`);
    }
    expect(profile.wallet.balance).toBe(10_000 - spent);
    expect(shop.offer('long_range_aa').kind).toBe('max');
    expect(shop.purchase('long_range_aa')).toEqual({ ok: false, error: 'max_level' });
  });

  it('refuses purchases the player cannot afford, changing nothing', async () => {
    const { profile, shop } = await setup(10);
    const before = profile.wallet.log.length;
    expect(shop.offer('long_range_aa').affordable).toBe(false);
    expect(shop.purchase('long_range_aa')).toEqual({ ok: false, error: 'not_enough_coins' });
    expect(profile.defenseLevel('long_range_aa')).toBe(1);
    expect(profile.wallet.balance).toBe(10);
    expect(profile.wallet.log.length).toBe(before);
  });

  it('tells the player which stage gives a defence for free', async () => {
    const { shop } = await setup();
    expect(shop.offer('short_range_aa').earnedInStage).toBe('w1_s2');
    expect(shop.offer('energy_shield').earnedInStage).toBe('w1_s4');
  });

  it('keeps the wallet log consistent after a whole session of buying', async () => {
    const { save, profile, shop, c } = await setup(3000);
    while (shop.anyAffordable()) {
      const o = shop.offers().find((x) => x.affordable)!;
      expect(shop.purchase(o.defenseId).ok).toBe(true);
    }
    await profile.persist();
    const reloaded = await Profile.load(save, 'en', c.economy);
    expect(() => Wallet.verify(reloaded.wallet.log)).not.toThrow();
    expect(reloaded.wallet.balance).toBe(profile.wallet.balance);
    expect(reloaded.wallet.balance).toBeGreaterThanOrEqual(0);
    for (const id of Object.keys(c.defenses)) expect(reloaded.defenseLevel(id)).toBe(profile.defenseLevel(id));
  });
});

describe('earning defences in stages', () => {
  it('grants a defence once, at level 1, without touching coins', async () => {
    const { profile } = await setup(100);
    expect(profile.grantDefense('short_range_aa')).toBe(true);
    expect(profile.grantDefense('short_range_aa')).toBe(false);
    expect(profile.defenseLevel('short_range_aa')).toBe(1);
    expect(profile.wallet.balance).toBe(100);
  });
});

describe('replay rewards', () => {
  it('pays the replay share of the normal reward', async () => {
    const c = await loadRealContent();
    const stage = c.stages.w1_s1;
    const first = rewardFor(stage, 3, 1);
    const replay = rewardFor(stage, 3, 1, c.economy.replayRewardFactor);
    expect(replay.total).toBe(Math.round(first.stars * c.economy.replayRewardFactor) + Math.round(first.speed * c.economy.replayRewardFactor));
    expect(replay.total).toBeLessThan(first.total);
  });
});

describe('loadout', () => {
  it('uses the stage loadout first, at owned levels, then adds other owned defences on free pads', async () => {
    const c = await loadRealContent();
    const levels: Record<string, number> = { long_range_aa: 3, energy_shield: 1 };
    const l = buildLoadout(c, c.stages.w1_s2, (id) => levels[id] ?? 0);
    expect(l.slice(0, 2).map((x) => [x.defenseId, x.level, x.pad])).toEqual([['long_range_aa', 3, 'n'], ['short_range_aa', 1, 'e']]);
    const shield = l.find((x) => x.defenseId === 'energy_shield');
    expect(shield?.pad).toBe('s'); // opposite the first launcher, so extras spread round the city
    expect(new Set(l.map((x) => x.pad)).size).toBe(l.length);
  });
});

describe('repositioning launchers', () => {
  // Only the stage's own defences, so nothing else stands in the way.
  const sim = (c: GameContent, stage: StageDef) =>
    new StageSim(c, stage, stage.loadout.map((l) => ({ ...l, level: 1 })), seededRng(1));

  it('jumps to the free pad nearest the finger, turns to face outward, and briefly cannot fire', async () => {
    const c = await loadRealContent();
    const s = sim(c, c.stages.w1_s2);
    const [long, short] = s.defenses;
    const south = c.world.pads.find((p) => p.padId === 's')!;
    expect(s.moveDefense(long.uid, south.x + 30, south.y - 20)).toBe(true);
    expect([long.pad, long.x, long.y]).toEqual(['s', south.x, south.y]);
    expect(long.facing).toBeCloseTo(Math.PI / 2, 6); // facing south (map y points south)
    expect(long.cooldown).toBeGreaterThan(0);
    expect(s.events.at(-1)).toMatchObject({ type: 'defense_moved', defenseUid: long.uid, pad: 's' });
    // A finger still nearest its own pad keeps it there (no flicking between neighbouring pads).
    expect(s.moveDefense(long.uid, south.x - 40, south.y)).toBe(false);
    expect(long.pad).toBe('s');
    // Pads hold one defence: dragging onto the short-range launcher's pad does nothing.
    expect(s.moveDefense(long.uid, short.x, short.y)).toBe(false);
    expect(long.pad).toBe('s');
    // Too far from every pad (out in the fields): stays put.
    expect(s.moveDefense(long.uid, 0, 900)).toBe(false);
  });

  it('only covers the side it faces: moving changes what it can hit', async () => {
    const c = await loadRealContent();
    const s = sim(c, c.stages.w1_s1);
    const long = s.defenses[0];
    const eastThreat = { x: 520, y: 0 };
    expect(s.coverage(long, eastThreat.x, eastThreat.y)).toBe('blind_spot');
    s.moveDefenseToPad(long.uid, 'e');
    expect(s.coverage(long, eastThreat.x, eastThreat.y)).toBe('ok');
  });

  it('is refused where a stage does not allow it', async () => {
    const c = await loadRealContent();
    const s = sim(c, { ...c.stages.w1_s2, allowReposition: false });
    const pad = s.defenses[0].pad;
    expect(s.moveDefenseToPad(s.defenses[0].uid, 's')).toBe(false);
    expect(s.defenses[0].pad).toBe(pad);
  });
});

describe('upgrades matter, but are never required', () => {
  it('a beginner keeps more shield on stage 4 with upgraded defences', async () => {
    const c = await loadRealContent();
    const avg = (level: number) => {
      let total = 0;
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const st = c.stages.w1_s4;
        const s = new StageSim(c, st, buildLoadout(c, st, () => level), seededRng(seed));
        const p = humanLikeMixedPlayer(seed, BEGINNER);
        for (let t = 0; t < 400 && s.status === 'running'; t += 1 / 60) { p(s, t); s.update(1 / 60); }
        total += s.shield;
      }
      return total / 6;
    };
    expect(avg(4)).toBeGreaterThan(avg(1));
  });
});

describe('workshop view', () => {
  it('shows current and next stats, the missing coins, and the free stage', async () => {
    const { c, shop, profile } = await setup(100);
    const cards = workshopCards(c, shop, profile.wallet.balance);
    const long = cards.find((x) => x.defenseId === 'long_range_aa')!;
    expect(long.kind).toBe('upgrade');
    expect(long.stats.find((s) => s.labelKey === 'stat.damage')).toMatchObject({ now: '14', next: '16' });
    expect(long.missing).toBe(c.defenses.long_range_aa.levels[1].price - 100);
    const shield = cards.find((x) => x.defenseId === 'energy_shield')!;
    expect(shield).toMatchObject({ kind: 'buy', level: 0, freeInStage: 4 });
  });
});
