import { Box3, BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { buildDistricts, clockTower, MAX_DISTRICT_HEIGHT } from '../src/render3d/CityDistricts';
import { ROADS } from '../src/render3d/CityLife';
import { seeded } from '../src/render3d/geometry';
import { PLOT_SIZE } from '../src/render3d/CityView3D';
import { CITY_CENTER_Z, FLIGHT_ALT } from '../src/render3d/World3D';
import { loadRealContent } from './helpers';

const top = (gs: BufferGeometry[]) => {
  const b = new Box3();
  for (const g of gs) { g.computeBoundingBox(); b.union(g.boundingBox!); }
  return b.max.y;
};

describe('the ready-made city', () => {
  const d = buildDistricts(1, seeded(5));
  const kinds = (k: string) => d.placed.filter((p) => p.kind === k);

  it('has at least 5 variants each of houses, apartment blocks and shops', () => {
    for (const k of ['house', 'apartment', 'shop']) {
      expect(new Set(kinds(k).map((p) => p.variant)).size, k).toBeGreaterThanOrEqual(5);
    }
    expect(kinds('house').length).toBeGreaterThanOrEqual(25);
  });

  it('has the school, hospital, fire station, park, airfield and landmark, with their vehicles', () => {
    const all = [...d.placed, ...clockTower(0, CITY_CENTER_Z).placed].map((p) => p.kind);
    for (const k of ['school', 'playground', 'bus_stop', 'school_bus', 'hospital', 'helipad', 'ambulance', 'fire_station', 'fire_engine', 'park', 'mall', 'office', 'airfield', 'landmark']) {
      expect(all, k).toContain(k);
    }
  });

  it('keeps every building below the threats\' flight height', () => {
    expect(top([...d.walls, ...d.roofs])).toBeLessThanOrEqual(MAX_DISTRICT_HEIGHT + 30);
    expect(MAX_DISTRICT_HEIGHT + 30).toBeLessThan(FLIGHT_ALT);
    const tower = clockTower(0, CITY_CENTER_Z);
    expect(top([...tower.walls, ...tower.roofs])).toBeLessThan(FLIGHT_ALT);
  });

  it('keeps off the ring road, the Build mode plots and the launch pads', async () => {
    const c = await loadRealContent();
    const { frontZ, backZ, sideX, width } = ROADS;
    const half = width / 2 + 10; // road plus sidewalk
    for (const p of d.placed) {
      if (p.kind === 'airfield') continue;
      const near = (a: number, b: number) => Math.abs(a - b) < half + p.r * 0.7;
      const alongX = p.x > -sideX - half && p.x < sideX + half;
      const alongZ = p.z > backZ - half && p.z < frontZ + half;
      const onRing = (alongX && (near(p.z, frontZ) || near(p.z, backZ))) || (alongZ && (near(p.x, sideX) || near(p.x, -sideX)));
      expect(onRing, `${p.kind} at ${p.x},${p.z}`).toBe(false);
      // Nothing is inside the ring road (that is the downtown, the plots and the pads).
      expect(p.x > -sideX && p.x < sideX && p.z > backZ && p.z < frontZ, `${p.kind} inside the ring`).toBe(false);
    }
    // And the plots and pads themselves are all inside the ring.
    for (const plot of c.city.plots) expect(Math.abs(plot.x) + PLOT_SIZE / 2 < sideX && plot.z < frontZ && plot.z > backZ).toBe(true);
    for (const pad of c.world.pads) expect(Math.hypot(pad.x, pad.y) < Math.min(sideX, frontZ - CITY_CENTER_Z)).toBe(true);
  });

  it('is identical every launch, and lighter on low quality', () => {
    const again = buildDistricts(1, seeded(5));
    expect(again.placed).toEqual(d.placed);
    const tris = (x: ReturnType<typeof buildDistricts>) => [...x.walls, ...x.roofs, ...x.ground].reduce((n, g) => n + g.getAttribute('position').count / 3, 0);
    expect(tris(buildDistricts(0.5, seeded(5)))).toBeLessThan(tris(d));
  });
});
