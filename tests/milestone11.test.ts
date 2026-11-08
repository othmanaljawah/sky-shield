import { describe, expect, it } from 'vitest';
import { validateContent } from '../src/core/content';
import { orientationFor, PORTRAIT, portraitScale, toPortrait } from '../src/core/orientation';
import { StageSim } from '../src/core/StageSim';
import { summarize } from '../src/core/analyticsSummary';
import type { GameContent, InterceptorLevel, StageDef } from '../src/core/types';
import { BEGINNER, GOOD, humanLikeMixedPlayer, loadRealContent, seededRng, type Skill } from './helpers';

function play(c: GameContent, stage: StageDef, seed: number, skill: Skill): StageSim {
  const s = new StageSim(c, stage, stage.loadout.map((l) => ({ ...l, level: 1 })), seededRng(seed), 0);
  const player = humanLikeMixedPlayer(seed, skill);
  for (let t = 0; t < 400 && s.status === 'running'; t += 1 / 60) {
    player(s, t);
    s.update(1 / 60);
  }
  return s;
}

describe('portrait layout', () => {
  it('picks the layout from the screen shape', () => {
    expect(orientationFor(844, 390)).toBe('landscape');
    expect(orientationFor(390, 844)).toBe('portrait');
    expect(orientationFor(800, 800)).toBe('landscape');
  });

  it('derives valid portrait content without changing the landscape content', async () => {
    const c = await loadRealContent();
    const before = JSON.stringify(c);
    const p = toPortrait(c);
    expect(JSON.stringify(c)).toBe(before);
    expect(validateContent(p)).toEqual([]);
    expect([p.world.width, p.world.height, p.world.groundY]).toEqual([PORTRAIT.width, PORTRAIT.height, PORTRAIT.groundY]);
    expect(p.world.base.width).toBe(c.world.base.width);
    expect(p.world.base.x).toBe(PORTRAIT.width / 2);
  });

  it('keeps every launcher on screen and apart from its neighbours', async () => {
    const p = toPortrait(await loadRealContent());
    for (const s of Object.values(p.stages)) {
      const xs = s.loadout.map((l) => l.x).sort((a, b) => a - b);
      for (const x of xs) {
        expect(x, s.stageId).toBeGreaterThanOrEqual(80);
        expect(x, s.stageId).toBeLessThanOrEqual(PORTRAIT.width - 80);
      }
      for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1], s.stageId).toBeGreaterThanOrEqual(90);
    }
  });

  it('keeps the time a threat needs to reach the city, and the share of sky a launcher covers', async () => {
    const c = await loadRealContent();
    const p = toPortrait(c);
    const { ky } = portraitScale(c.world);
    const flight = (g: GameContent, id: string) => (g.world.groundY - g.world.lanes.north.spawnY) / g.threats[id].speed;
    for (const id of Object.keys(c.threats)) expect(flight(p, id)).toBeCloseTo(flight(c, id), 6);
    for (const id of Object.keys(c.defenses)) {
      const d = c.defenses[id];
      if (d.kind !== 'interceptor') continue;
      const l = d.levels[0] as InterceptorLevel;
      const pl = p.defenses[id].levels[0] as InterceptorLevel;
      const sky = (g: GameContent) => g.world.groundY - g.world.lanes.north.spawnY;
      expect(pl.range / sky(p)).toBeCloseTo(l.range / sky(c), 6);
      expect(pl.range).toBeCloseTo(l.range * ky, 6);
    }
  });

  it('is winnable by beginner and good scripted players, in about the same time as landscape', async () => {
    const c = await loadRealContent();
    const p = toPortrait(c);
    for (const id of c.world.stages) {
      for (const skill of [BEGINNER, GOOD]) {
        let wins = 0;
        const times: number[] = [];
        const landTimes: number[] = [];
        for (const seed of [1, 2, 3, 4]) {
          const s = play(p, p.stages[id], seed, skill);
          if (s.status === 'won') { wins++; times.push(s.time); }
          const l = play(c, c.stages[id], seed, skill);
          if (l.status === 'won') landTimes.push(l.time);
        }
        expect(wins, `${id} portrait`).toBeGreaterThanOrEqual(3);
        const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
        if (times.length && landTimes.length) expect(Math.abs(avg(times) - avg(landTimes)) / avg(landTimes), id).toBeLessThan(0.25);
      }
    }
  }, 120000);
});

describe('playtest summary by layout', () => {
  it('splits starts, wins and players by orientation; older events count as landscape', () => {
    const ev = (name: string, data: Record<string, string | number | boolean>) => ({ name, time: '2026-11-08T10:00:00Z', data });
    const s = summarize([
      { playerId: 'a', events: [ev('stage_start', { stageId: 'w1_s1', orientation: 'portrait' }), ev('stage_win', { stageId: 'w1_s1', orientation: 'portrait' })] },
      { playerId: 'b', events: [ev('stage_start', { stageId: 'w1_s1' }), ev('stage_fail', { stageId: 'w1_s1' }), ev('stage_start', { stageId: 'w1_s1', orientation: 'portrait' }), ev('quit_during_stage', { stageId: 'w1_s1', orientation: 'portrait' })] },
    ], ['w1_s1']);
    expect(s.byOrientation.portrait).toEqual({ players: 2, starts: 2, wins: 1, fails: 0, quits: 1, winRate: 1 });
    expect(s.byOrientation.landscape).toEqual({ players: 1, starts: 1, wins: 0, fails: 1, quits: 0, winRate: 0 });
  });
});