import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import { StageSim } from '../src/core/StageSim';
import { COVERAGE_COLORS } from '../src/scenes/art';
import { coverageGeometry } from '../src/render3d/StageView3D';
import { BATTLE_ZOOM, SCREEN_SIZES, World3D } from '../src/render3d/World3D';
import { loadRealContent, seededRng } from './helpers';

async function battleWorld(layout: 'landscape' | 'portrait' = 'landscape') {
  const c = await loadRealContent();
  const w = new World3D(c.world, 'low', undefined, SCREEN_SIZES[layout]);
  w.setMode('stage');
  return { c, w };
}

/** Lets the camera ease all the way to its target. */
const settle = (w: World3D) => { for (let i = 0; i < 120; i++) w.update(1 / 30); };

describe('battle camera: turn, zoom and focus', () => {
  it('swings a threat from any side to the top of the screen, above the city', async () => {
    for (const layout of ['landscape', 'portrait'] as const) {
      const { w } = await battleWorld(layout);
      for (const deg of [0, 60, 135, 200, 290]) {
        const a = (deg * Math.PI) / 180;
        const threat = { x: Math.cos(a) * 500, y: Math.sin(a) * 500 };
        w.focusBattle(threat.x, threat.y);
        settle(w);
        const p = w.projectMap(threat.x, threat.y)!;
        const centre = w.projectMap(0, 0)!;
        expect(p.y, `${layout} ${deg}°`).toBeLessThan(centre.y - 100);
        expect(Math.abs(p.x - centre.x), `${layout} ${deg}°`).toBeLessThan(2);
        expect(Math.cos(w.battleUpAngle - a)).toBeCloseTo(1, 3);
      }
    }
  });

  it('turns all the way round and taps still land on the map point under the finger', async () => {
    const { w } = await battleWorld();
    w.turnBattle(Math.PI * 2.6);
    settle(w);
    for (const [x, y] of [[0, 0], [300, -420], [-450, 120]]) {
      const p = w.projectMap(x, y)!;
      const back = w.screenToMap(p.x, p.y)!;
      expect(back.x).toBeCloseTo(x, 3);
      expect(back.y).toBeCloseTo(y, 3);
    }
  });

  it('zooms within limits; zoomed in, focus slides the view so the threat stays on screen', async () => {
    const { w } = await battleWorld();
    const radiusOnScreen = () => Math.abs(w.projectMap(400, 0)!.x - w.projectMap(0, 0)!.x);
    const r1 = radiusOnScreen();
    w.zoomBattle(100);
    expect(w.battle.toZoom).toBe(BATTLE_ZOOM.max);
    settle(w);
    expect(radiusOnScreen()).toBeGreaterThan(r1 * 1.4);
    // A threat at the edge of the view is still on screen after focusing on it.
    w.focusBattle(0, 580);
    settle(w);
    const p = w.projectMap(0, 580)!;
    expect(p.y).toBeGreaterThan(0);
    expect(p.y).toBeLessThan(w.screen.height);
    w.zoomBattle(0.0001);
    expect(w.battle.toZoom).toBe(BATTLE_ZOOM.min);
    w.zoomBattle(Number.NaN); // a broken pinch must not break the camera
    expect(w.battle.toZoom).toBe(BATTLE_ZOOM.min);
  });

  it('every stage starts from the full, unturned view', async () => {
    const { w } = await battleWorld();
    const start = w.projectMap(250, -300)!;
    w.turnBattle(1.3);
    w.zoomBattle(1.5);
    settle(w);
    w.setMode('menu');
    w.setMode('stage');
    const again = w.projectMap(250, -300)!;
    expect(again.x).toBeCloseTo(start.x, 3);
    expect(again.y).toBeCloseTo(start.y, 3);
  });
});

describe('coverage overlay', () => {
  it('colours each zone by how many launchers reach it', async () => {
    const c = await loadRealContent();
    // Long-range on the north pad, short-range on the north-east pad.
    const st = c.stages.w1_s2;
    const sim = new StageSim(c, st, [{ defenseId: 'long_range_aa', pad: 'n', level: 1 }, { defenseId: 'short_range_aa', pad: 'ne', level: 1 }], seededRng(1));
    const g = coverageGeometry(sim);
    const pos = g.getAttribute('position');
    const col = g.getAttribute('color');
    const colourAt = (x: number, y: number) => {
      // Nearest cell centre (6 vertices per cell; average them).
      let best = -1, bestD = Infinity;
      for (let i = 0; i < pos.count; i += 6) {
        let cx = 0, cz = 0;
        for (let k = 0; k < 6; k++) { cx += pos.getX(i + k) / 6; cz += pos.getZ(i + k) / 6; }
        const d = Math.hypot(cx - x, cz - (y - 300));
        if (d < bestD) { bestD = d; best = i; }
      }
      return new Color(col.getX(best), col.getY(best), col.getZ(best)).getHexString();
    };
    const hex = (s: string) => new Color(s).getHexString();
    expect(colourAt(0, 520)).toBe(hex(COVERAGE_COLORS.none)); // south: nobody faces it
    expect(colourAt(0, -480)).toBe(hex(COVERAGE_COLORS.weak)); // north: long-range only
    expect(colourAt(120, -400)).toBe(hex(COVERAGE_COLORS.strong)); // north, a little east: both reach it
    expect(g.getAttribute('position').count / 3).toBeLessThan(2000); // cheap: under 2,000 triangles
  });
});

describe('shield look', () => {
  it('shows no dome over the city at rest (only the thin edge glow)', async () => {
    const c = await loadRealContent();
    const w = new World3D(c.world, 'low', c.city);
    expect(w.dome.visible).toBe(false);
    expect(w.domeRim.visible).toBe(true);
    expect(StageSim.distance({ x: w.domeRim.scale.x, y: 0 })).toBe(c.world.baseRadius);
  });
});
