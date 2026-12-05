// Detection and the radar station (0.28.0): dusk stages detect threats later, and a radar
// station sees further over the half of the sky on its side of the city.

import { describe, expect, it } from 'vitest';
import { cityEffects } from '../src/core/City';
import { radarWatches, StageSim } from '../src/core/StageSim';
import { validateContent } from '../src/core/content';
import { runEconomy } from '../tools/economySim';
import { loadRealContent, placeThreat } from './helpers';

const at = (bearing: number, r = 100): [number, number] => {
  const a = (bearing * Math.PI) / 180;
  return [Math.sin(a) * r, -Math.cos(a) * r]; // x east, y south
};

describe('radar coverage', () => {
  it('a radar watches its three lanes plus north and south', () => {
    const lanes = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 };
    const watched = (side: 'west' | 'east') => Object.entries(lanes).filter(([, b]) => radarWatches(side, ...at(b))).map(([k]) => k);
    expect(watched('west').sort()).toEqual(['n', 'nw', 's', 'sw', 'w']);
    expect(watched('east').sort()).toEqual(['e', 'n', 'ne', 's', 'se']);
  });

  it('the side comes from the plot, and the range stays within the cap', async () => {
    const c = await loadRealContent();
    const west = c.city.plots.find((p) => p.x < 0)!.plotId;
    const east = c.city.plots.find((p) => p.x > 0)!.plotId;
    expect(cityEffects(c.city, { [west]: { buildingId: 'radar', level: 1 } }).radar).toEqual({ side: 'west', range: 40 });
    expect(cityEffects(c.city, { [east]: { buildingId: 'radar', level: 3 } }).radar).toEqual({ side: 'east', range: 140 });
    expect(cityEffects(c.city, {}).radar).toBeNull();
  });
});

describe('detection in a stage', () => {
  it('stages 1-3 see everything; stages 4-5 are at dusk', async () => {
    const c = await loadRealContent();
    for (const id of ['w1_s1', 'w1_s2', 'w1_s3']) expect(c.stages[id].detectRadius, id).toBeUndefined();
    for (const id of ['w1_s4', 'w1_s5']) {
      expect(c.stages[id].detectRadius, id).toBeLessThan(c.world.viewRadius);
      expect(c.stages[id].dusk, id).toBeGreaterThan(0);
    }
  });

  it('a threat inside the view but beyond detection is hidden, and the radar reveals it on its side only', async () => {
    const c = await loadRealContent();
    const st = c.stages.w1_s4;
    const loadout = st.loadout.map((l) => ({ ...l, level: 1 }));
    const plain = new StageSim(c, st, loadout, () => 0.5);
    const radar = new StageSim(c, st, loadout, () => 0.5, 0, null, 1, {}, { side: 'west', range: 80 });
    const r = (st.detectRadius! + c.world.viewRadius) / 2; // between dusk detection and the view edge
    for (const sim of [plain, radar]) {
      placeThreat(sim, 'fast_rocket', ...at(270, r));
      placeThreat(sim, 'fast_rocket', ...at(90, r));
    }
    const [pw, pe] = plain.threats;
    expect(plain.isDetected(pw)).toBe(false);
    expect(plain.isVisible(pw)).toBe(false);
    expect(plain.isDetected(pe)).toBe(false);
    const [rw, re] = radar.threats;
    expect(radar.isVisible(rw)).toBe(true);
    expect(radar.isVisible(re)).toBe(false);
    expect(radar.detectRadiusAt(...at(270))).toBe(st.detectRadius! + 80);
    expect(radar.detectRadiusAt(...at(90))).toBe(st.detectRadius);
    // Hidden threats can't be picked by tapping.
    expect(plain.fireAt(pw.x, pw.y, true)).toBe(false);
  });

  it('a radar adds nothing on a stage that already sees everything', async () => {
    const c = await loadRealContent();
    const st = c.stages.w1_s2;
    const s = new StageSim(c, st, st.loadout.map((l) => ({ ...l, level: 1 })), () => 0.5, 0, null, 1, {}, { side: 'west', range: 140 });
    expect(s.detectRadiusAt(...at(270))).toBe(c.world.spawnRadius);
  });

  it('rejects a detection range that leaves no time to react', async () => {
    const c = await loadRealContent();
    const bad = { ...c, stages: { ...c.stages, w1_s4: { ...c.stages.w1_s4, detectRadius: c.world.baseRadius + 50 } } };
    expect(validateContent(bad).join(' ')).toMatch(/detectRadius/);
  });
});

describe('balance at dusk', () => {
  it('stages 4-5 stay winnable without a radar, and a radar on the busy side earns more stars', async () => {
    const c = await loadRealContent();
    const none = runEconomy(c, { runs: 12, levels: [1], stages: ['w1_s4', 'w1_s5'] });
    for (const r of none.rows) expect(r.wins / r.games, `${r.stageId} ${r.player}`).toBeGreaterThanOrEqual(0.75);
    const west = runEconomy(c, { runs: 12, levels: [1], stages: ['w1_s4'], radar: { side: 'west', range: 40 } });
    const stars = (rows: typeof none.rows, p: string) => rows.find((r) => r.stageId === 'w1_s4' && r.player === p)!.avgStars;
    expect(stars(west.rows, 'careful')).toBeGreaterThan(stars(none.rows, 'careful'));
  }, 120000);
});
