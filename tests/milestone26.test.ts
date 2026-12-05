// Living city (0.26.0): vehicle types, traffic lights, spacing, crossings and waiting citizens.

import { describe, expect, it } from 'vitest';
import { Box3 } from 'three';
import { LoopPath } from '../src/render3d/CityLife';
import {
  CYCLE, CYCLE_LENGTH, junctions, makeTraffic, place, roundCorners, signalAt, stepTraffic, trafficRoutes, type Vehicle, walkPhase,
} from '../src/render3d/Traffic';
import { VEHICLES, type VehicleKind, vehicleGeometry } from '../src/render3d/Vehicles';
import { QUALITY_PRESETS } from '../src/render3d/World3D';
import { buildDistricts } from '../src/render3d/CityDistricts';
import { seededRng } from './helpers';

const KINDS = Object.keys(VEHICLES) as VehicleKind[];

describe('vehicle models', () => {
  it('every type stands on the ground, faces +x, has its length, lights and paint mask', () => {
    for (const kind of KINDS) {
      const g = vehicleGeometry(kind);
      const box = new Box3().setFromBufferAttribute(g.getAttribute('position') as never);
      expect(box.min.y, kind).toBeGreaterThanOrEqual(-0.01);
      expect(box.max.x - box.min.x, kind).toBeCloseTo(VEHICLES[kind].length, -1);
      expect(box.max.z - box.min.z, kind).toBeLessThan(22); // fits in a lane
      const glow = Array.from(g.getAttribute('glow').array as Float32Array);
      expect(glow.some((v) => v > 0), `${kind} has lights`).toBe(true);
      const tint = Array.from(g.getAttribute('tint').array as Float32Array);
      expect(tint.some((v) => v > 0), `${kind} paint`).toBe(VEHICLES[kind].painted);
      expect((g.index ? g.index.count : g.getAttribute('position').count) / 3, `${kind} triangles`).toBeLessThan(300);
      g.dispose();
    }
  });

  it('each quality level offers more vehicle types than the one below', () => {
    const n = (q: keyof typeof QUALITY_PRESETS) => new Set(QUALITY_PRESETS[q].vehicles).size;
    expect(n('low')).toBeGreaterThanOrEqual(3);
    expect(n('medium')).toBeGreaterThan(n('low'));
    expect(n('high')).toBeGreaterThan(n('medium'));
  });
});

describe('traffic lights', () => {
  it('never shows green both ways, and the walk phase is red for every vehicle', () => {
    for (const j of junctions()) {
      for (let t = 0; t < CYCLE_LENGTH * 2; t += 0.25) {
        const x = signalAt(j, 'x', t), z = signalAt(j, 'z', t);
        expect(x !== 'red' && z !== 'red').toBe(false);
        if (walkPhase(j, t)) expect([x, z]).toEqual(['red', 'red']);
      }
      // Each direction gets its green every cycle.
      const greens = (axis: 'x' | 'z') => Array.from({ length: CYCLE_LENGTH * 4 }, (_, k) => signalAt(j, axis, k / 4)).filter((s) => s === 'green').length;
      expect(greens('x') / 4).toBeCloseTo(CYCLE.green, 0);
      expect(greens('z') / 4).toBeCloseTo(CYCLE.green, 0);
    }
  });

  it('a car stops at a red light before the junction and goes on green', () => {
    const j = { x: 0, z: 0, half: 22, offset: 0 };
    // Find a time when east-west is red.
    let t = 0;
    while (signalAt(j, 'x', t) !== 'red' || walkPhase(j, t)) t += 0.1;
    const path = new LoopPath([[-600, -7], [600, -7], [600, -400], [-600, -400]]);
    const car: Vehicle = { kind: 'sedan', path, d: 400, speed: 80, cruise: 80, x: 0, z: 0, heading: 0 };
    place(car);
    let stopped = false;
    for (let k = 0; k < 600 && !stopped; k++) {
      stepTraffic([car], [j], t + k / 60, 1 / 60);
      if (signalAt(j, 'x', t + k / 60) === 'green') break;
      stopped = car.speed < 0.5;
    }
    expect(stopped).toBe(true);
    // Front bumper stays before the junction box.
    expect(car.x + VEHICLES.sedan.length / 2).toBeLessThan(j.x - j.half);
    // Wait for green, then it drives through.
    for (let k = 0; k < 60 * CYCLE_LENGTH; k++) stepTraffic([car], [j], t + 10 + k / 60, 1 / 60);
    expect(car.x).toBeGreaterThan(j.x + j.half);
  });
});

describe('traffic flow', () => {
  it('rounded corners keep the route and remove sharp turns', () => {
    const square: [number, number][] = [[0, 0], [400, 0], [400, -300], [0, -300]];
    const round = new LoopPath(roundCorners(square));
    expect(round.length).toBeLessThan(new LoopPath(square).length);
    expect(round.length).toBeGreaterThan(new LoopPath(square).length - 4 * 18);
    let prev = round.at(0).heading;
    for (let d = 2; d < round.length; d += 2) {
      const h = round.at(d).heading;
      const turn = Math.abs(Math.atan2(Math.sin(h - prev), Math.cos(h - prev)));
      expect(turn).toBeLessThan(0.5);
      prev = h;
    }
  });

  it('a busy city keeps moving: no gridlock and no car drives into the one ahead', () => {
    for (const q of ['low', 'medium', 'high'] as const) {
      const p = QUALITY_PRESETS[q];
      const kinds = [...Array.from({ length: p.cars }, (_, i) => p.vehicles[i % p.vehicles.length]), ...Array.from({ length: p.buses }, (): VehicleKind => 'bus')];
      const cars = makeTraffic(kinds, seededRng(q.length));
      const lights = junctions();
      const start = cars.map((c) => c.d);
      let overlaps = 0;
      for (let k = 0; k < 60 * 180; k++) {
        stepTraffic(cars, lights, k / 60, 1 / 60);
        if (k % 30) continue;
        for (const a of cars) {
          for (const b of cars) {
            if (a === b || Math.cos(a.heading - b.heading) < 0.9) continue;
            const along = Math.abs((b.x - a.x) * Math.cos(a.heading) - (b.z - a.z) * Math.sin(a.heading));
            const side = Math.abs((b.x - a.x) * Math.sin(a.heading) + (b.z - a.z) * Math.cos(a.heading));
            if (side < 5 && along < (VEHICLES[a.kind].length + VEHICLES[b.kind].length) / 2 - 3) overlaps++;
          }
        }
      }
      expect(overlaps, `${q} overlaps`).toBe(0);
      // Over three minutes every vehicle covers real distance (lights stop them only for a while).
      cars.forEach((c, i) => expect(c.d - start[i], `${q} ${c.kind} ${i}`).toBeGreaterThan(2000));
    }
  });

  it('routes run on the drawn streets and every one is driven', () => {
    const cars = makeTraffic(Array.from({ length: 24 }, (): VehicleKind => 'sedan'), seededRng(1));
    const used = new Set(cars.map((c) => c.path));
    expect(used.size).toBeGreaterThanOrEqual(trafficRoutes().length);
  });
});

describe('new city buildings', () => {
  const NEW = ['stadium', 'police_station', 'hotel', 'entertainment'];

  it('adds a stadium, police station, hotel and entertainment centre on free ground', () => {
    const d = buildDistricts(1, seededRng(5));
    for (const kind of NEW) {
      const p = d.placed.find((q) => q.kind === kind);
      expect(p, kind).toBeDefined();
      // No overlap with anything else in the districts, and inside the district area.
      for (const o of d.placed) {
        if (o === p || o.kind === 'airfield') continue;
        expect(Math.hypot(o.x - p!.x, o.z - p!.z), `${kind} vs ${o.kind} at ${o.x},${o.z}`).toBeGreaterThan((o.r + p!.r) * 0.8);
      }
    }
  });

  it('signs and floodlights light up on Medium and High, and join the roofs on Low', () => {
    expect(buildDistricts(1, seededRng(5)).signs.length).toBeGreaterThan(10);
    expect(buildDistricts(0.5, seededRng(5)).signs).toHaveLength(0);
  });
});

describe('citizens', () => {
  it('districts give places to wait and sit (bus stop, park benches, cafes)', () => {
    const d = buildDistricts(1, seededRng(5));
    expect(d.spots.filter((s) => s.sit).length).toBeGreaterThanOrEqual(4);
    expect(d.spots.filter((s) => !s.sit).length).toBeGreaterThanOrEqual(3);
  });
});
