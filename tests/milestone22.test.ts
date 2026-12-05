// Milestone 22: failure reasons on the result screen and the loss replay (section 6A).
import { describe, expect, it } from 'vitest';
import { summarize } from '../src/core/analyticsSummary';
import {
  debrief, incidentReason, interceptorAt, LOW_CHANCE_BELOW, REASON_ORDER, replayIncidents, shotFailReason, timelineOf, trackAt,
  type Debrief, type Incident,
} from '../src/core/debrief';
import { StageSim, type ShotRecord, type ThreatTrack } from '../src/core/StageSim';
import type { GameContent, StageDef } from '../src/core/types';
import { BEGINNER, humanLikeMixedPlayer, loadRealContent, placeThreat, readPublicJson, seededRng } from './helpers';

function quiet(c: GameContent, fireControl?: StageDef['fireControl'], seed = 1): StageSim {
  const st: StageDef = { ...c.stages.w1_s4, fireControl, waves: [{ delaySeconds: 999, spawns: c.stages.w1_s1.waves[0].spawns }] };
  return new StageSim(c, st, st.loadout.map((l) => ({ ...l, level: 1 })), seededRng(seed));
}
const run = (s: StageSim, seconds: number) => { for (let i = 0; i < seconds * 60 && s.status === 'running'; i++) s.update(1 / 60); };

const shot = (over: Partial<ShotRecord>): ShotRecord => ({
  shotId: 1, time: 10, defenseId: 'long_range_aa', defenseUid: 1, threatId: 'fast_rocket', threatUid: 5, shots: 1,
  margin: 2, color: 'green', hitChance: 0.8, successChance: 0.8, cost: 8, outcome: 'missed', pending: 0, hits: 0,
  fromX: 0, fromY: -235, meetX: 0, meetY: -600, flightTime: 1.5, timeToImpact: 4, ...over,
});
const track = (over: Partial<ThreatTrack> = {}): ThreatTrack => ({
  uid: 5, threatId: 'fast_rocket', points: [8, 0, -900, 9, 0, -800, 10, 0, -700, 14, 0, -300], seenAt: 9, end: 'base', endAt: 14, damage: 12, ...over,
});

describe('why a shot failed', () => {
  it('names a reason for every failed order', async () => {
    const c = await loadRealContent();
    const fc = c.fireControl;
    expect(shotFailReason(shot({ outcome: 'too_late', color: 'red' }), fc)).toBe('too_late');
    expect(shotFailReason(shot({ outcome: 'missed', successChance: LOW_CHANCE_BELOW - 0.01 }), fc)).toBe('low_chance');
    expect(shotFailReason(shot({ outcome: 'missed', successChance: 0.85 }), fc)).toBe('unlucky');
    // Jamming is blamed only when it pushed a good chance below the line.
    const jam = { ...fc, jammingFactor: 0.7 };
    expect(shotFailReason(shot({ outcome: 'missed', hitChance: 0.5, successChance: 0.5 }), jam)).toBe('jammed'); // 71 % without jamming
    expect(shotFailReason(shot({ outcome: 'missed', hitChance: 0.2, successChance: 0.2 }), jam)).toBe('low_chance'); // 29 % without
    expect(shotFailReason(shot({ outcome: 'missed', hitChance: 0.8, successChance: 0.8 }), jam)).toBe('unlucky');
    expect(shotFailReason(shot({ outcome: 'missed', shots: 2, hitChance: 0.3, successChance: 0.51 }), jam)).toBe('jammed'); // pair: 67 % without
    expect(shotFailReason(shot({ outcome: 'hit', hits: 1 }), fc)).toBeNull();
    expect(shotFailReason(shot({ outcome: 'pending' }), fc)).toBeNull();
  });

  it('explains a threat that got through: last order, or the reason no order was carried out', async () => {
    const c = await loadRealContent();
    const fc = c.fireControl;
    expect(incidentReason(track(), undefined, fc)).toBe('not_fired');
    for (const b of ['out_of_range', 'blind_spot', 'out_of_ammo', 'reloading'] as const) {
      expect(incidentReason(track({ lastBlock: b }), undefined, fc)).toBe(b);
    }
    expect(incidentReason(track({ lastBlock: 'no_solution' }), undefined, fc)).toBe('too_late');
    expect(incidentReason(track(), shot({ outcome: 'pending' }), fc)).toBe('too_late');
    expect(incidentReason(track(), shot({ outcome: 'hit', hits: 1 }), fc)).toBe('too_tough');
    expect(incidentReason(track(), shot({ outcome: 'missed', successChance: 0.3 }), fc)).toBe('low_chance');
  });

  it('a red shot shows up as "too late", and the threat as having reached the city', async () => {
    const c = await loadRealContent();
    const s = quiet(c);
    const d = s.defenses.find((q) => q.def.defenseId === 'long_range_aa')!;
    const t = placeThreat(s, 'fast_rocket', 0, c.world.baseRadius + 40, 400);
    d.x = 0; d.y = -235; d.facing = Math.PI / 2;
    expect(s.fireAtThreat(t.id, { defenseUid: d.uid })).toBe(true);
    run(s, 3);
    const r = debrief(s);
    expect(r.orders).toBe(1);
    expect(r.hits).toBe(0);
    expect(r.reached).toBe(1);
    expect(r.reasons).toEqual([{ reason: 'too_late', count: 1 }]);
    expect(r.incidents[0]).toMatchObject({ reason: 'too_late', damage: t.def.damage });
    expect(r.incidents[0].shot?.shotId).toBe(s.shots[0].shotId);
  });

  it('a refused order is remembered: out of range, then the threat gets through', async () => {
    const c = await loadRealContent();
    const s = quiet(c);
    const d = s.defenses.find((q) => q.def.defenseId === 'short_range_aa')!;
    // Far beyond short range, on the other side of the city.
    const t = placeThreat(s, 'drone_swarm', -d.x * 2.4, -d.y * 2.4);
    expect(s.fireAtThreat(t.id, { defenseUid: d.uid })).toBe(false);
    expect(s.tracks.get(t.id)!.lastBlock).toBe('out_of_range');
    run(s, 40);
    const r = debrief(s);
    expect(r.orders).toBe(0);
    expect(r.reasons).toEqual([{ reason: 'out_of_range', count: 1 }]);
  });

  it('a threat nobody fired at is "nothing fired at it"', async () => {
    const c = await loadRealContent();
    const s = quiet(c);
    placeThreat(s, 'fast_rocket', 300, -500);
    run(s, 20);
    expect(debrief(s).reasons).toEqual([{ reason: 'not_fired', count: 1 }]);
  });

  it('every reason has text and a fix in both languages', async () => {
    const en = (await readPublicJson('i18n/en.json')) as Record<string, string>;
    const ar = (await readPublicJson('i18n/ar.json')) as Record<string, string>;
    for (const r of REASON_ORDER) {
      for (const k of [`reason.${r}`, `fix.${r}`]) {
        expect(en[k], k).toBeTruthy();
        expect(ar[k], k).toBeTruthy();
      }
      expect(en[`reason.${r}`]).not.toContain('{');
    }
  });

  it('in real losses, every failed order and every threat that got through is explained', async () => {
    const c = await loadRealContent();
    let losses = 0;
    for (const id of ['w1_s4', 'w1_s5']) {
      for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
        const st: StageDef = { ...c.stages[id], baseShield: Math.round(c.stages[id].baseShield * 0.35) };
        const s = new StageSim(c, st, st.loadout.map((l) => ({ ...l, level: 1 })), seededRng(seed));
        const p = humanLikeMixedPlayer(seed, BEGINNER);
        for (let t = 0; t < 400 && s.status === 'running'; t += 1 / 60) { p(s, t); s.update(1 / 60); }
        const r = debrief(s);
        const failedOrders = s.shots.filter((q) => q.outcome === 'missed' || q.outcome === 'too_late').length;
        const unexplained = r.incidents.filter((i) => !i.shot || ['hit', 'pending', 'target_gone'].includes(i.shot.outcome)).length;
        expect(r.reasons.reduce((n, x) => n + x.count, 0)).toBe(failedOrders + unexplained);
        expect(r.incidents.every((i) => REASON_ORDER.includes(i.reason))).toBe(true);
        // Every threat that hit the base is an incident, and their damage adds up to the shield lost.
        const lost = st.baseShield - s.shield;
        const done = r.incidents.reduce((n, i) => n + i.damage, 0);
        if (s.status === 'lost') { losses++; expect(done).toBeGreaterThanOrEqual(lost - 1e-9); } else expect(done).toBeCloseTo(lost, 6);
      }
    }
    expect(losses).toBeGreaterThan(0);
  });
});

describe('loss replay', () => {
  it('tracks every threat: samples, when it came into view, and how it ended', async () => {
    const c = await loadRealContent();
    const st = c.stages.w1_s1;
    // A huge shield so the stage runs to the end with nobody firing.
    const s = new StageSim(c, st, st.loadout.map((l) => ({ ...l, level: 1 })), seededRng(3), 100000);
    for (let t = 0; t < 400 && s.status === 'running'; t += 1 / 60) s.update(1 / 60);
    expect(s.status).toBe('won');
    expect(s.tracks.size).toBeGreaterThan(3);
    for (const tr of s.tracks.values()) {
      expect(tr.end).toBe('base'); // nobody fired
      expect(tr.seenAt).toBeGreaterThan(tr.points[0]);
      expect(tr.endAt).toBeGreaterThanOrEqual(tr.seenAt!);
      const n = tr.points.length / 3;
      expect(n).toBeGreaterThan(5);
      // Last sample is where it reached the city.
      expect(Math.hypot(tr.points.at(-2)!, tr.points.at(-1)!)).toBeLessThan(c.world.baseRadius + 40);
    }
  });

  it('timeline: seen, launch, meeting point, impact, with the margin; red meets after the impact', async () => {
    const c = await loadRealContent();
    const s = quiet(c);
    const d = s.defenses.find((q) => q.def.defenseId === 'long_range_aa')!;
    run(s, 1);
    const t = placeThreat(s, 'fast_rocket', 0, c.world.baseRadius + 40, 400);
    d.x = 0; d.y = -235; d.facing = Math.PI / 2;
    s.fireAtThreat(t.id, { defenseUid: d.uid });
    run(s, 3);
    const inc = debrief(s).incidents[0];
    const tl = timelineOf(inc);
    expect(tl.launch).toBeCloseTo(s.shots[0].time, 9);
    expect(tl.meet).toBeCloseTo(s.shots[0].time + s.shots[0].flightTime, 9);
    expect(tl.color).toBe('red');
    expect(tl.meet!).toBeGreaterThan(tl.impact);
    expect(tl.start).toBeLessThanOrEqual(tl.seen);
    expect(tl.end).toBeGreaterThan(tl.meet!);
  });

  it('positions along the replay: threat between samples, interceptor from pad to meeting point', () => {
    const tr = track();
    expect(trackAt(tr, 0)).toEqual({ x: 0, y: -900 });
    expect(trackAt(tr, 9.5)).toEqual({ x: 0, y: -750 });
    expect(trackAt(tr, 99)).toEqual({ x: 0, y: -300 });
    const sh = shot({});
    expect(interceptorAt(sh, 9)).toBeNull();
    expect(interceptorAt(sh, 10)).toEqual({ x: 0, y: -235 });
    expect(interceptorAt(sh, 10.75)!.y).toBeCloseTo((-235 - 600) / 2, 9);
    expect(interceptorAt(sh, 20)).toEqual({ x: 0, y: -600 });
  });

  it('replays the last threats that did damage (at most three)', () => {
    const inc = (endAt: number, damage: number): Incident => ({ track: track({ endAt, uid: endAt }), reason: 'not_fired', damage });
    const d: Debrief = { orders: 0, interceptors: 0, hits: 0, reached: 5, reasons: [], incidents: [inc(1, 0), inc(2, 4), inc(3, 0), inc(4, 12), inc(5, 12), inc(6, 30)] };
    expect(replayIncidents(d).map((i) => i.track.endAt)).toEqual([4, 5, 6]);
    expect(replayIncidents({ ...d, incidents: [inc(1, 0), inc(2, 0)] }).map((i) => i.track.endAt)).toEqual([1, 2]);
    expect(replayIncidents({ ...d, incidents: [] })).toEqual([]);
  });
});

describe('playtest data', () => {
  it('sums failure reasons and counts replays watched', () => {
    const ev = (name: string, data: Record<string, string | number | boolean>) => ({ name, time: '', sessionId: 'a', data });
    const sum = summarize([
      { playerId: 'p1', events: [ev('stage_fail', { stageId: 'w1_s1', fail_too_late: 2, fail_not_fired: 1 }), ev('replay_watched', { stageId: 'w1_s1' })] },
      { playerId: 'p2', events: [ev('stage_win', { stageId: 'w1_s1', fail_too_late: 1 })] },
    ] as never, ['w1_s1']);
    expect(sum.fireControl).toEqual({ failReasons: { too_late: 3, not_fired: 1 }, replaysWatched: 1, playersWhoWatched: 1 });
  });
});
