import { InstancedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { CityLife, DAY_CYCLE_SECONDS, LoopPath, nightAmount, ROADS } from '../src/render3d/CityLife';
import { CITY_CENTER_Z, QUALITY_PRESETS, World3D } from '../src/render3d/World3D';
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
    expect(q.low.buses).toBeLessThan(q.high.buses);
    expect(new Set(q.low.vehicles).size).toBeLessThan(new Set(q.high.vehicles).size);
    const life = new CityLife(q.medium.cars, q.medium.people, 182, CITY_CENTER_Z, () => 0.5, q.medium.buses, { birds: 0, flagPoles: [], vehicleKinds: q.medium.vehicles });
    const meshes = life.group.children.filter((o) => o instanceof InstancedMesh) as InstancedMesh[];
    // One mesh per vehicle type (cars plus the bus), traffic-light poles and lamps, people bodies and heads.
    const types = new Set([...q.medium.vehicles.slice(0, q.medium.cars), 'bus']).size;
    expect(meshes).toHaveLength(types + 4);
    expect(life.vehicles).toHaveLength(q.medium.cars + q.medium.buses);
    life.update(1, 0);
    life.dispose();
  });

  it('citizens stroll round the dome (between the city edge and the launch pads) and along the sidewalks', async () => {
    const c = await loadRealContent();
    const r = c.world.baseRadius + 12;
    const life = new CityLife(0, 12, r, CITY_CENTER_Z, () => 0.5);
    const bodies = life.group.children.find((o) => o instanceof InstancedMesh && o.count === 12) as InstancedMesh;
    const nearestPad = Math.min(...c.world.pads.map((p) => Math.hypot(p.x, p.y)));
    for (let step = 0; step < 5; step++) {
      life.update(3, 0);
      for (let i = 0; i < bodies.count; i++) {
        const m = bodies.instanceMatrix.array;
        const x = m[i * 16 + 12], z = m[i * 16 + 14];
        if (i % 4 === 1 || i % 4 === 3) {
          // The others walk the sidewalk just outside the ring road.
          const outside = Math.abs(x) > ROADS.sideX + ROADS.width / 2 || z > ROADS.frontZ + ROADS.width / 2 || z < ROADS.backZ - ROADS.width / 2;
          expect(outside, `person ${i}`).toBe(true);
          continue;
        }
        const d = Math.hypot(x, z - CITY_CENTER_Z);
        expect(d).toBeGreaterThan(c.world.baseRadius);
        expect(d).toBeLessThan(nearestPad - 30);
      }
    }
    life.dispose();
  });
});
