import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stagesCsv, summarize, type PlayerExport, type SummaryEvent } from '../src/core/analyticsSummary';
import { validateContent } from '../src/core/content';
import { StageSim } from '../src/core/StageSim';
import { LocalAnalyticsService } from '../src/services/LocalAnalyticsService';
import { BEGINNER, humanLikeMixedPlayer, loadRealContent, placeThreat, seededRng } from './helpers';

const ORDER = ['w1_s1', 'w1_s2', 'w1_s3', 'w1_s4', 'w1_s5'];
let clock = 0;
const ev = (name: string, data: SummaryEvent['data']): SummaryEvent => ({ name, time: new Date(1_800_000_000_000 + clock++ * 1000).toISOString(), data });

/** In-memory Storage for the analytics service. */
class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, v); }
}

function samplePlayers(): PlayerExport[] {
  return [
    { playerId: 'a', events: [
      ev('stage_start', { stageId: 'w1_s1', assisted: false }),
      ev('stage_win', { stageId: 'w1_s1', timeSeconds: 40, shieldRemaining: 100, stars: 3, used_long_range_aa: 12 }),
      ev('stage_start', { stageId: 'w1_s2', assisted: false }),
      ev('stage_fail', { stageId: 'w1_s2', timeSeconds: 30, shieldRemaining: 0, stars: 0, used_long_range_aa: 5, used_short_range_aa: 9 }),
      ev('stage_start', { stageId: 'w1_s2', assisted: false }),
      ev('quit_during_stage', { stageId: 'w1_s2', timeSeconds: 12, wave: 1, reason: 'menu' }),
      ev('defense_upgraded', { defenseId: 'long_range_aa', level: 2, price: 150, source: 'coins' }),
      ev('tutorial_step_completed', { stageId: 'w1_s1', step: 'hint.w1_s1' }),
    ] },
    { playerId: 'b', events: [
      ev('stage_start', { stageId: 'w1_s1', assisted: false }),
      ev('stage_fail', { stageId: 'w1_s1', timeSeconds: 25, shieldRemaining: 0, stars: 0, used_long_range_aa: 6 }),
      ev('stage_start', { stageId: 'w1_s1', assisted: true }),
      ev('stage_win', { stageId: 'w1_s1', timeSeconds: 50, shieldRemaining: 60, stars: 1, used_long_range_aa: 20 }),
    ] },
    { playerId: 'c', events: [
      ev('stage_start', { stageId: 'w1_s1', assisted: false }),
      ev('quit_during_stage', { stageId: 'w1_s1', timeSeconds: 8, wave: 1, reason: 'app_hidden' }),
    ] },
  ];
}

describe('playtest summary', () => {
  it('computes win rate, time, shield, stuck players and assisted starts per stage', () => {
    const s = summarize(samplePlayers(), ORDER);
    expect(s.players).toBe(3);
    const s1 = s.stages.find((x) => x.stageId === 'w1_s1')!;
    expect(s1).toMatchObject({ players: 3, starts: 4, wins: 2, fails: 1, quits: 1, winRate: 0.67, avgWinSeconds: 45, avgShieldOnWin: 80, stuckPlayers: 1, assistedStarts: 1 });
    const s2 = s.stages.find((x) => x.stageId === 'w1_s2')!;
    expect(s2).toMatchObject({ players: 1, starts: 2, wins: 0, fails: 1, quits: 1, winRate: 0, avgWinSeconds: null, stuckPlayers: 1 });
    const s5 = s.stages.find((x) => x.stageId === 'w1_s5')!;
    expect(s5).toMatchObject({ players: 0, starts: 0, winRate: null });
  });

  it('measures early drop-off over stages 1-3 for all players', () => {
    const s = summarize(samplePlayers(), ORDER);
    expect(s.dropOff).toEqual([
      { stageId: 'w1_s1', neverWon: 1, share: 0.33 },
      { stageId: 'w1_s2', neverWon: 3, share: 1 },
      { stageId: 'w1_s3', neverWon: 3, share: 1 },
    ]);
  });

  it('adds up defence use, purchases and tutorial steps', () => {
    const s = summarize(samplePlayers(), ORDER);
    expect(s.usage).toEqual({ long_range_aa: 43, short_range_aa: 9 });
    expect(s.purchases.upgraded).toEqual({ long_range_aa: 1 });
    expect(s.tutorialSteps).toEqual({ 'hint.w1_s1': 1 });
  });

  it('writes a CSV with one row per stage', () => {
    const csv = stagesCsv(summarize(samplePlayers(), ORDER)).split('\n');
    expect(csv[0]).toBe('stageId,players,starts,wins,fails,quits,winRate,avgWinSeconds,avgShieldOnWin,stuckPlayers,assistedStarts');
    expect(csv).toHaveLength(1 + ORDER.length);
    expect(csv[1]).toBe('w1_s1,3,4,2,1,1,0.67,45,80,1,1');
  });
});

describe('play-data export', () => {
  it('includes format, app version, anonymous player id and every event', () => {
    const storage = new MemoryStorage();
    const a = new LocalAnalyticsService(storage, '0.6.0');
    a.log('stage_start', { stageId: 'w1_s1' });
    const out = JSON.parse(a.exportJson());
    expect(out).toMatchObject({ format: 'sky-shield-playtest-v1', appVersion: '0.6.0', eventCount: 1 });
    expect(out.playerId).toMatch(/^p-[a-z0-9]+$/);
    // Same device keeps its id; reset gives the next tester a new one.
    expect(new LocalAnalyticsService(storage).playerId).toBe(out.playerId);
    a.reset();
    expect(a.getEvents()).toHaveLength(0);
    expect(new LocalAnalyticsService(storage).playerId).not.toBe(out.playerId);
  });

  it('a damaged or edited play-data store never stops the game from starting', () => {
    for (const raw of ['{"name":"x"}', '42', 'null', '[1, null, {"name":"stage_start"}]', '{broken']) {
      const storage = new MemoryStorage();
      storage.setItem('bdp.analytics', raw);
      const a = new LocalAnalyticsService(storage);
      expect(a.getEvents()).toEqual([]);
      a.log('stage_start', { stageId: 'w1_s1' });
      expect(a.getEvents()).toHaveLength(1);
    }
    const kept = new MemoryStorage();
    kept.setItem('bdp.analytics', JSON.stringify([{ name: 'stage_start', time: 't', sessionId: 's', data: {} }, 7]));
    expect(new LocalAnalyticsService(kept).getEvents()).toHaveLength(1);
  });

  it('npm run summarize merges export files (and ignores duplicates and foreign files)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sky-'));
    const players = samplePlayers();
    const file = (p: PlayerExport) => JSON.stringify({ format: 'sky-shield-playtest-v1', playerId: p.playerId, events: p.events });
    writeFileSync(join(dir, 'a.json'), file(players[0]));
    writeFileSync(join(dir, 'a-again.json'), file(players[0])); // same player exported twice
    writeFileSync(join(dir, 'b.json'), file(players[1]));
    writeFileSync(join(dir, 'c.json'), file(players[2]));
    writeFileSync(join(dir, 'other.json'), JSON.stringify({ hello: 'world' }));
    const root = resolve(__dirname, '..');
    execFileSync(process.execPath, [join(root, 'tools', 'summarize.ts'), dir], { cwd: dir, stdio: 'pipe' });
    const merged = JSON.parse(readFileSync(join(dir, 'playtest-summary.json'), 'utf8'));
    expect(merged).toEqual(JSON.parse(JSON.stringify(summarize(players, ORDER))));
    expect(readFileSync(join(dir, 'playtest-stages.csv'), 'utf8').split('\n')).toHaveLength(6);
  });
});

describe('easy assist', () => {
  it('is validated to only ever help', async () => {
    const c = await loadRealContent();
    const errors = validateContent({ ...c, assist: { blastScale: 0.5, threatSpeedScale: 1.5, tapRadiusScale: 1 } }).join('\n');
    expect(errors).toMatch(/blastScale/);
    expect(errors).toMatch(/threatSpeedScale/);
  });

  it('makes blasts bigger, threats slower and launchers easier to tap', async () => {
    const c = await loadRealContent();
    const st = c.stages.w1_s1;
    const make = (assist: boolean) => new StageSim(c, st, st.loadout.map((l) => ({ ...l, level: 1 })), seededRng(1), 0, assist ? c.assist : null);
    const on = make(true);
    const off = make(false);
    for (let i = 0; i < 300; i++) { on.update(1 / 60); off.update(1 / 60); }
    const speed = (s: StageSim) => Math.hypot(s.threats[0].vx, s.threats[0].vy);
    expect(speed(on)).toBeCloseTo(speed(off) * c.assist.threatSpeedScale, 5);
    const d = on.defenses[0];
    on.fireAtThreat(placeThreat(on, 'fast_rocket', d.x, d.y - 300, 1).id);
    off.fireAtThreat(placeThreat(off, 'fast_rocket', d.x, d.y - 300, 1).id);
    expect(on.interceptors[0].blastRadius).toBeCloseTo(off.interceptors[0].blastRadius * c.assist.blastScale, 5);
    expect(on.defenseAt(d.x + 80, d.y)).toBe(d);
    expect(off.defenseAt(d.x + 80, d.y)).toBeUndefined();
  });

  it('helps a beginner keep more shield on the boss stage', async () => {
    const c = await loadRealContent();
    const st = c.stages.w1_s5;
    const avg = (assist: boolean) => {
      let total = 0;
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const s = new StageSim(c, st, st.loadout.map((l) => ({ ...l, level: 1 })), seededRng(seed), 0, assist ? c.assist : null);
        const p = humanLikeMixedPlayer(seed, BEGINNER);
        for (let t = 0; t < 400 && s.status === 'running'; t += 1 / 60) { p(s, t); s.update(1 / 60); }
        total += s.shield;
      }
      return total / 6;
    };
    expect(avg(true)).toBeGreaterThan(avg(false));
  });
});
