// Commendations and the "next step" card (0.29.0).

import { describe, expect, it } from 'vitest';
import { commendationKey, commendationMet, newlyEarned, type BattleSummary } from '../src/core/commendations';
import { nextStep, type NextStepInput } from '../src/core/nextStep';
import { Profile } from '../src/core/Profile';
import { StageSim } from '../src/core/StageSim';
import { validateContent } from '../src/core/content';
import type { CommendationDef } from '../src/core/types';
import { LocalSaveService } from '../src/services/LocalSaveService';
import { runEconomy } from '../tools/economySim';
import { GOOD, humanLikeMixedPlayer, loadRealContent, seededRng } from './helpers';

const WIN: BattleSummary = { won: true, interceptors: 20, orders: 10, hits: 9, reached: 0, abilitiesUsed: 0, difficulty: 'standard' };
const def = (rule: CommendationDef['rule'], value?: number): CommendationDef => ({ id: rule, rule, value, coins: 50 });

describe('commendation rules', () => {
  it('judge each rule, and only a win counts', () => {
    expect(commendationMet(def('maxInterceptors', 20), WIN)).toBe(true);
    expect(commendationMet(def('maxInterceptors', 19), WIN)).toBe(false);
    expect(commendationMet(def('untouched'), WIN)).toBe(true);
    expect(commendationMet(def('untouched'), { ...WIN, reached: 1 })).toBe(false);
    expect(commendationMet(def('noAbility'), { ...WIN, abilitiesUsed: 1 })).toBe(false);
    expect(commendationMet(def('expert'), WIN)).toBe(false);
    expect(commendationMet(def('expert'), { ...WIN, difficulty: 'expert' })).toBe(true);
    expect(commendationMet(def('accuracy', 90), WIN)).toBe(true);
    expect(commendationMet(def('accuracy', 91), WIN)).toBe(false);
    // A few lucky shots are not accuracy.
    expect(commendationMet(def('accuracy', 50), { ...WIN, orders: 2, hits: 2 })).toBe(false);
    for (const rule of ['maxInterceptors', 'untouched', 'noAbility', 'accuracy'] as const) {
      expect(commendationMet(def(rule, 100), { ...WIN, won: false }), rule).toBe(false);
    }
  });

  it('a commendation is new only once', () => {
    const defs = [def('untouched'), def('maxInterceptors', 5)];
    const earned = new Set<string>();
    const first = newlyEarned('w1_s1', defs, WIN, (k) => earned.has(k));
    expect(first.map((d) => d.id)).toEqual(['untouched']);
    earned.add(commendationKey('w1_s1', 'untouched'));
    expect(newlyEarned('w1_s1', defs, WIN, (k) => earned.has(k))).toEqual([]);
  });

  it('earned commendations are kept in the save', async () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as unknown as Storage;
    const save = new LocalSaveService('bdp.', storage);
    const p = await Profile.load(save, 'en');
    p.addCommendation('w1_s2:untouched');
    p.addCommendation('w1_s2:untouched');
    await p.persist();
    const again = await Profile.load(save, 'en');
    expect(again.hasCommendation('w1_s2:untouched')).toBe(true);
    expect(again.hasCommendation('w1_s1:untouched')).toBe(false);
  });
});

describe('commendation data', () => {
  it('every stage offers two or three, and bad data is rejected', async () => {
    const c = await loadRealContent();
    for (const id of c.world.stages) {
      const n = c.stages[id].commendations?.length ?? 0;
      expect(n, id).toBeGreaterThanOrEqual(2);
      expect(n, id).toBeLessThanOrEqual(3);
    }
    const bad = (cm: CommendationDef[], stage = 'w1_s1') => validateContent({ ...c, stages: { ...c.stages, [stage]: { ...c.stages[stage], commendations: cm } } }).join(' ');
    expect(bad([def('untouched'), def('untouched')])).toMatch(/unique/);
    expect(bad([{ id: 'x', rule: 'fly' as never, coins: 5 }])).toMatch(/unknown rule/);
    expect(bad([{ id: 'x', rule: 'accuracy', coins: 5 }])).toMatch(/positive value/);
    expect(bad([{ id: 'x', rule: 'untouched', coins: 0 }])).toMatch(/coin reward/);
    expect(bad([def('noAbility')])).toMatch(/no abilities/); // stage 1 has no abilities
  });

  it('the careful scripted player can earn every commendation that does not need Expert', async () => {
    const c = await loadRealContent();
    const r = runEconomy(c, { runs: 20, levels: [1] });
    for (const row of r.rows.filter((x) => x.player === 'careful')) {
      for (const cm of c.stages[row.stageId].commendations ?? []) {
        if (cm.rule === 'expert' || cm.rule === 'noAbility') continue;
        expect(row.commendations[cm.id], `${row.stageId} ${cm.id}`).toBeGreaterThan(0);
      }
    }
    // Without slow time (the scripted player always uses it when it can), every noAbility stage is still won.
    for (const id of c.world.stages.filter((s) => c.stages[s].commendations?.some((cm) => cm.rule === 'noAbility'))) {
      let wins = 0;
      for (let seed = 1; seed <= 10; seed++) {
        const st = c.stages[id];
        const s = new StageSim(c, st, st.loadout.map((l) => ({ ...l, level: 1 })), seededRng(seed));
        s.useAbility = () => false;
        const p = humanLikeMixedPlayer(seed, GOOD);
        for (let t = 0; t < 400 && s.status === 'running'; t += 1 / 60) { p(s, t); s.update(1 / 60); }
        if (s.status === 'won') wins++;
      }
      expect(wins, id).toBeGreaterThanOrEqual(8);
    }
  }, 120000);
});

describe('next step', () => {
  const base: NextStepInput = {
    won: false, stars: 0, reasons: [], dusk: false, radarBuilt: false, arsenalBuilt: false, powerBuilt: false,
    build: (id) => ({ price: id === 'radar' ? 220 : id === 'arsenal' ? 200 : 250, affordable: true }),
    upgrades: [
      { defenseId: 'long_range_aa', nextLevel: 2, price: 150, affordable: false },
      { defenseId: 'short_range_aa', nextLevel: 3, price: 200, affordable: true },
    ],
  };

  it('a perfect win needs no suggestion', () => {
    expect(nextStep({ ...base, won: true, stars: 3, reasons: ['too_late'] })).toBeNull();
  });

  it('running out of ammo points at the Arsenal', () => {
    expect(nextStep({ ...base, reasons: ['too_late', 'out_of_ammo'] })).toMatchObject({ kind: 'build_arsenal', target: 'city', price: 200 });
    expect(nextStep({ ...base, reasons: ['out_of_ammo'], arsenalBuilt: true })).toMatchObject({ kind: 'buy_pack', target: 'city' });
  });

  it('a dusk stage without a radar points at the radar', () => {
    expect(nextStep({ ...base, dusk: true, reasons: ['too_late'] })).toMatchObject({ kind: 'build_radar', price: 220 });
    expect(nextStep({ ...base, dusk: true, radarBuilt: true, reasons: ['too_late'] })).toMatchObject({ kind: 'upgrade' });
  });

  it('late or out-of-range shots suggest the cheapest affordable upgrade', () => {
    expect(nextStep({ ...base, won: true, stars: 2, reasons: ['out_of_range'] })).toMatchObject({ kind: 'upgrade', target: 'workshop', defenseId: 'short_range_aa', level: 3, affordable: true });
    const none = { ...base, upgrades: base.upgrades.map((u) => ({ ...u, affordable: false })) };
    expect(nextStep({ ...none, reasons: ['too_late'] })).toMatchObject({ defenseId: 'long_range_aa', price: 150, affordable: false });
  });

  it('bad luck gets no purchase suggestion; a loss with nothing else points at the shield', () => {
    expect(nextStep({ ...base, won: true, stars: 2, reasons: ['unlucky'] })).toBeNull();
    expect(nextStep({ ...base, reasons: [] })).toMatchObject({ kind: 'build_power' });
    expect(nextStep({ ...base, reasons: [], powerBuilt: true })).toBeNull();
    // Nothing can be built (no free plot): no suggestion rather than a wrong one.
    expect(nextStep({ ...base, dusk: true, build: () => null, reasons: ['unlucky'] })).toBeNull();
  });
});
