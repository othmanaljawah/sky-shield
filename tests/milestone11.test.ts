import { describe, expect, it } from 'vitest';
import { orientationFor } from '../src/core/orientation';
import { summarize } from '../src/core/analyticsSummary';
import { SCREEN_SIZES, World3D } from '../src/render3d/World3D';
import { loadRealContent } from './helpers';

/** The view circle as it appears on screen (game pixels) in one layout. */
async function framing(layout: 'landscape' | 'portrait') {
  const c = await loadRealContent();
  const size = SCREEN_SIZES[layout];
  const w = new World3D(c.world, 'low', undefined, size);
  w.setMode('stage');
  const R = c.world.viewRadius;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    for (const h of [0, 160]) {
      const p = w.projectMap(Math.cos(a) * R, Math.sin(a) * R, h)!;
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
  }
  return { c, w, size, minX, maxX, minY, maxY };
}

describe('portrait and landscape', () => {
  it('picks the layout from the screen shape', () => {
    expect(orientationFor(844, 390)).toBe('landscape');
    expect(orientationFor(390, 844)).toBe('portrait');
    expect(orientationFor(800, 800)).toBe('landscape');
  });

  it('shows the whole view circle on screen, below the HUD bar, in both layouts', async () => {
    for (const layout of ['landscape', 'portrait'] as const) {
      const f = await framing(layout);
      expect(f.minX, layout).toBeGreaterThanOrEqual(0);
      expect(f.maxX, layout).toBeLessThanOrEqual(f.size.width);
      expect(f.minY, layout).toBeGreaterThanOrEqual(f.size.height * 0.08);
      expect(f.maxY, layout).toBeLessThanOrEqual(f.size.height);
      // And it uses the room: the circle fills most of the short side.
      const short = Math.min(f.size.width, f.size.height);
      expect(Math.max(f.maxX - f.minX, f.maxY - f.minY) / short, layout).toBeGreaterThan(0.75);
    }
  });

  it('is fair: the same stage data, and the circle is about the same size on the short side', async () => {
    const land = await framing('landscape');
    const port = await framing('portrait');
    const share = (f: Awaited<ReturnType<typeof framing>>) => (f.maxX - f.minX) / Math.min(f.size.width, f.size.height);
    expect(Math.abs(share(land) - share(port)) / share(land)).toBeLessThan(0.2);
  });

  it('turns a tap back into the map point under the finger, at flight height and on the ground', async () => {
    for (const layout of ['landscape', 'portrait'] as const) {
      const { w } = await framing(layout);
      for (const [x, y] of [[0, 0], [400, -300], [-500, 200], [120, 560]]) {
        for (const h of [0, 160]) {
          const p = w.projectMap(x, y, h)!;
          const back = w.screenToMap(p.x, p.y, h)!;
          expect(back.x, `${layout} ${x},${y},${h}`).toBeCloseTo(x, 3);
          expect(back.y, `${layout} ${x},${y},${h}`).toBeCloseTo(y, 3);
        }
      }
    }
  });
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
