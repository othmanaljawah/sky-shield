import { describe, expect, it } from 'vitest';
import { validateContent } from '../src/core/content';
import { HELP_AFTER_LOSSES, HELP_BONUS_SHIELD, Profile } from '../src/core/Profile';
import { StageSim } from '../src/core/StageSim';
import type { GameContent, StageDef } from '../src/core/types';
import type { ISaveService } from '../src/services/interfaces';
import { BEGINNER, GOOD, humanLikeMixedPlayer, loadRealContent, seededRng, type Skill } from './helpers';

const DT = 1 / 60;
const SEEDS = [1, 2, 3, 4, 5, 6];

function play(c: GameContent, stage: StageDef, seed: number, skill?: Skill, bonusShield = 0): StageSim {
  const s = new StageSim(c, stage, stage.loadout.map((l) => ({ ...l, level: 1 })), seededRng(seed), bonusShield);
  const player = skill ? humanLikeMixedPlayer(seed, skill) : undefined;
  for (let t = 0; t < 400 && s.status === 'running'; t += DT) {
    player?.(s, t);
    s.update(DT);
  }
  return s;
}

class MemorySave implements ISaveService {
  store = new Map<string, string>();
  async load<T>(key: string) { const v = this.store.get(key); return v ? (JSON.parse(v) as T) : null; }
  async save<T>(key: string, value: T) { this.store.set(key, JSON.stringify(value)); }
  async remove(key: string) { this.store.delete(key); }
}

describe('World 1 tutorial stages', () => {
  it('has five stages in order', async () => {
    const c = await loadRealContent();
    expect(c.world.stages).toEqual(['w1_s1', 'w1_s2', 'w1_s3', 'w1_s4', 'w1_s5']);
    for (const id of c.world.stages) {
      expect(c.stages[id].hint_key, `${id} hint`).toBeTruthy();
      expect(c.stages[id].tip_key, `${id} tip`).toBeTruthy();
    }
  });

  it('teaches one new idea per stage (at most one new pair of threat + counter)', async () => {
    const c = await loadRealContent();
    const seen = new Set<string>();
    for (const id of c.world.stages) {
      const s = c.stages[id];
      const threats = s.waves.flatMap((w) => w.spawns.map((sp) => sp.threat));
      const launched = threats.map((t) => c.threats[t].launches?.threat).filter(Boolean) as string[];
      const items = new Set([
        ...threats.map((t) => `t:${t}`), ...launched.map((t) => `t:${t}`),
        ...s.loadout.map((l) => `d:${l.defenseId}`), ...(s.abilities ?? []).map((a) => `a:${a}`),
      ]);
      const fresh = [...items].filter((x) => !seen.has(x));
      expect(fresh.length, `${id} introduces ${fresh.join(', ')}`).toBeLessThanOrEqual(2);
      fresh.forEach((x) => seen.add(x));
    }
    // By the end, every threat, defence and ability has been taught.
    for (const t of Object.keys(c.threats)) expect(seen.has(`t:${t}`), t).toBe(true);
    for (const d of Object.keys(c.defenses)) expect(seen.has(`d:${d}`), d).toBe(true);
    for (const a of Object.keys(c.abilities)) expect(seen.has(`a:${a}`), a).toBe(true);
  });

  it('cannot be won by doing nothing', async () => {
    const c = await loadRealContent();
    for (const id of c.world.stages) expect(play(c, c.stages[id], 1).status, id).toBe('lost');
  });

  it('is won by a good player every time', async () => {
    const c = await loadRealContent();
    for (const id of c.world.stages) {
      for (const seed of SEEDS) expect(play(c, c.stages[id], seed, GOOD).status, `${id} seed ${seed}`).toBe('won');
    }
  });

  it('is won by a beginner (slow taps, poor aim, little lead) most of the time', async () => {
    const c = await loadRealContent();
    for (const id of c.world.stages) {
      const wins = SEEDS.filter((seed) => play(c, c.stages[id], seed, BEGINNER).status === 'won').length;
      expect(wins, id).toBeGreaterThanOrEqual(5);
    }
  });

  it('gets harder: the boss stage costs more shield than the first stages', async () => {
    const c = await loadRealContent();
    const avg = (id: string) => SEEDS.reduce((n, seed) => n + play(c, c.stages[id], seed, BEGINNER).shield, 0) / SEEDS.length;
    const early = (avg('w1_s1') + avg('w1_s2')) / 2;
    expect(avg('w1_s4')).toBeLessThan(early);
    expect(avg('w1_s5')).toBeLessThan(early);
  });
});

describe('Big Carrier boss', () => {
  it('drops drones while it flies', async () => {
    const c = await loadRealContent();
    const stage: StageDef = {
      ...c.stages.w1_s5,
      waves: [{ delaySeconds: 0, spawns: [{ threat: 'carrier_boss', count: 1, intervalSeconds: 1, lane: 'north' }] }],
    };
    const s = new StageSim(c, stage, stage.loadout.map((l) => ({ ...l, level: 1 })), seededRng(1));
    let launched = 0;
    for (let t = 0; t < 30 && s.status === 'running'; t += DT) {
      s.update(DT);
      for (const e of s.events) if (e.type === 'threat_launched') launched += e.count;
      s.events = [];
    }
    expect(launched).toBeGreaterThanOrEqual(c.threats.carrier_boss.launches!.count * 2);
    expect(s.threats.some((q) => q.def.threatId === 'drone_swarm')).toBe(true);
  });

  it('is destroyed by a good player who focuses it', async () => {
    const c = await loadRealContent();
    for (const seed of SEEDS) {
      const s = new StageSim(c, c.stages.w1_s5, c.stages.w1_s5.loadout.map((l) => ({ ...l, level: 1 })), seededRng(seed));
      const p = humanLikeMixedPlayer(seed, GOOD);
      let killed = false;
      for (let t = 0; t < 400 && s.status === 'running'; t += DT) {
        p(s, t);
        s.update(DT);
        if (s.events.some((e) => e.type === 'threat_destroyed' && e.threatId === 'carrier_boss')) killed = true;
        s.events = [];
      }
      expect(killed, `seed ${seed}`).toBe(true);
    }
  });

  it('rejects content where a threat launches an unknown threat', async () => {
    const c = await loadRealContent();
    const boss = { ...c.threats.carrier_boss, launches: { threat: 'nope', everySeconds: 1, count: 1 } };
    expect(validateContent({ ...c, threats: { ...c.threats, carrier_boss: boss } }).join()).toMatch(/unknown threat "nope"/);
  });
});

describe('progress and adaptive help', () => {
  it('unlocks stages in order as they are won', async () => {
    const c = await loadRealContent();
    const order = c.world.stages;
    const p = await Profile.load(new MemorySave(), 'en');
    expect(order.map((id) => p.isUnlocked(order, id))).toEqual([true, false, false, false, false]);
    p.recordResult('w1_s1', false, 0);
    expect(p.isUnlocked(order, 'w1_s2')).toBe(false);
    p.recordResult('w1_s1', true, 2);
    expect(p.isUnlocked(order, 'w1_s2')).toBe(true);
    expect(p.isUnlocked(order, 'w1_s3')).toBe(false);
  });

  it('keeps the best stars and total stars', async () => {
    const p = await Profile.load(new MemorySave(), 'en');
    p.recordResult('w1_s1', true, 3);
    p.recordResult('w1_s1', true, 1);
    p.recordResult('w1_s2', true, 2);
    expect(p.stage('w1_s1').bestStars).toBe(3);
    expect(p.totalStars).toBe(5);
  });

  it('offers help after repeated losses, and stops after a win', async () => {
    const p = await Profile.load(new MemorySave(), 'en');
    for (let i = 0; i < HELP_AFTER_LOSSES - 1; i++) p.recordResult('w1_s3', false, 0);
    expect(p.needsHelp('w1_s3')).toBe(false);
    p.recordResult('w1_s3', false, 0);
    expect(p.needsHelp('w1_s3')).toBe(true);
    p.recordResult('w1_s3', true, 1);
    expect(p.needsHelp('w1_s3')).toBe(false);
  });

  it('help adds a little shield but never wins on its own', async () => {
    const c = await loadRealContent();
    for (const id of c.world.stages) {
      const idle = play(c, c.stages[id], 1, undefined, HELP_BONUS_SHIELD);
      expect(idle.maxShield).toBe(c.stages[id].baseShield + HELP_BONUS_SHIELD);
      expect(idle.status, id).toBe('lost');
    }
  });

  it('remembers seen hints and progress across a save and reload', async () => {
    const save = new MemorySave();
    const p = await Profile.load(save, 'ar');
    p.markHintSeen('hint.w1_s1');
    p.recordResult('w1_s1', true, 3);
    p.wallet.credit(190, 'stage_win:w1_s1');
    await p.persist();
    const again = await Profile.load(save, 'en');
    expect(again.hasSeenHint('hint.w1_s1')).toBe(true);
    expect(again.hasSeenHint('hint.w1_s2')).toBe(false);
    expect(again.stage('w1_s1')).toMatchObject({ bestStars: 3, wins: 1, lossStreak: 0 });
    expect(again.wallet.balance).toBe(190);
    expect(again.settings.language).toBe('ar');
  });
});
