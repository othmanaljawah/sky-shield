import { InstancedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { CityLife, DAY_CYCLE_SECONDS, LoopPath, nightAmount, ROADS } from '../src/render3d/CityLife';
import { QUALITY_PRESETS, World3D } from '../src/render3d/World3D';
import { loadRealContent } from './helpers';

describe('day and night', () => {
  it('starts in full day and reaches full night later in the cycle', () => {
    expect(nightAmount(0)).toBe(0);
    expect(nightAmount(DAY_CYCLE_SECONDS * 0.4)).toBe(0);
    expect(nightAmount(DAY_CYCLE_SECONDS * 0.75)).toBe(1);
    // Dusk and dawn change smoothly, never jumping.
    let prev = nightAmount(0);
    for (let t = 0; t <= DAY_CYCLE_SECONDS * 2; t += 0.5) {
      const n = nightAmount(t);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(1);
      expect(Math.abs(n - prev)).toBeLessThan(0.05);
      prev = n;
    }
    expect(nightAmount(DAY_CYCLE_SECONDS * 3.75)).toBe(1); // repeats
    expect(nightAmount(-DAY_CYCLE_SECONDS * 0.25)).toBe(1); // negative times wrap too
  });

  it('is mostly day: at least half of every cycle is full daylight', () => {
    let day = 0;
    const steps = 1000;
    for (let i = 0; i < steps; i++) if (nightAmount((i / steps) * DAY_CYCLE_SECONDS) === 0) day++;
    expect(day / steps).toBeGreaterThanOrEqual(0.5);
  });

  it('stages are always in daylight, whatever the clock says', async () => {
    const c = await loadRealContent();
    const w = new World3D(c.world, 'low', c.city);
    w.nightOverride = 1;
    w.setMode('city');
    w.update(1);
    expect(w.night).toBe(1);
    w.setMode('stage');
    w.update(1);
    expect(w.night).toBe(0);
  });
});

describe('city life', () => {
  it('drives a closed loop: positions stay on the road rectangle and wrap around', () => {
    const { frontZ, sideX, backZ } = ROADS;
    const loop = new LoopPath([[-sideX, frontZ], [sideX, frontZ], [sideX, backZ], [-sideX, backZ]]);
    expect(loop.length).toBeCloseTo(2 * (2 * sideX) + 2 * (frontZ - backZ), 5);
    for (let d = -500; d < loop.length * 2; d += 37) {
      const p = loop.at(d);
      const onEdge = Math.abs(Math.abs(p.x) - sideX) < 1e-6 || Math.abs(p.z - frontZ) < 1e-6 || Math.abs(p.z - backZ) < 1e-6;
      expect(onEdge).toBe(true);
    }
    expect(loop.at(0)).toEqual(loop.at(loop.length));
    expect(loop.at(10).heading).toBeCloseTo(0, 6); // first leg heads along +x
  });

  it('has more cars and people on higher quality, all drawn with a few instanced meshes', () => {
    const q = QUALITY_PRESETS;
    expect(q.low.cars).toBeLessThan(q.medium.cars);
    expect(q.medium.cars).toBeLessThan(q.high.cars);
    expect(q.low.people).toBeLessThan(q.high.people);
    const life = new CityLife(q.medium.cars, q.medium.people, 228, () => 0.5);
    const meshes = life.group.children.filter((o) => o instanceof InstancedMesh) as InstancedMesh[];
    expect(meshes).toHaveLength(6); // body, cabin, wheels, headlights, people bodies, heads
    expect(meshes.map((m) => m.count).sort((a, b) => a - b)).toEqual([10, 10, 10, 10, 24, 24]);
    life.update(1, 0);
    life.dispose();
  });

  it('keeps cars off the front road during stages (that is where the launchers stand)', () => {
    const life = new CityLife(8, 0, 228, () => 0.5);
    const frontCars = () => {
      const body = life.group.children[0] as InstancedMesh;
      let visibleOnFront = 0;
      const m = new (body.instanceMatrix.array.constructor as Float32ArrayConstructor)(16);
      for (let i = 0; i < body.count; i++) {
        for (let k = 0; k < 16; k++) m[k] = body.instanceMatrix.array[i * 16 + k];
        const scaleX = Math.hypot(m[0], m[1], m[2]);
        const z = m[14];
        if (z > -60 && scaleX > 0) visibleOnFront++;
      }
      return visibleOnFront;
    };
    life.update(0, 0);
    expect(frontCars()).toBeGreaterThan(0);
    life.setStageMode(true);
    life.update(0, 0);
    expect(frontCars()).toBe(0);
    life.dispose();
  });
});
