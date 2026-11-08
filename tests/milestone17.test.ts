import { InstancedMesh, Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { AIRFIELD, DISTRICTS, FLAG_POLES, MAX_DISTRICT_HEIGHT } from '../src/render3d/CityDistricts';
import { CityLife } from '../src/render3d/CityLife';
import { CityView3D } from '../src/render3d/CityView3D';
import { HILLS, ISLAND, islandRadius, LAKE, onOpenLand, RIVER } from '../src/render3d/Terrain';
import { CITY_CENTER_Z, FLIGHT_ALT, QUALITY_PRESETS } from '../src/render3d/World3D';
import { loadRealContent } from './helpers';

describe('the island diorama', () => {
  it('holds the whole city, the districts, the airfield and the threats\' spawn circle', async () => {
    const c = await loadRealContent();
    let minR = Infinity;
    for (let i = 0; i < 360; i++) minR = Math.min(minR, islandRadius((i * Math.PI) / 180));
    const far = (x: number, z: number) => Math.hypot(x - ISLAND.x, z - ISLAND.z);
    const corners = [[DISTRICTS.minX, DISTRICTS.minZ], [DISTRICTS.maxX, DISTRICTS.minZ], [DISTRICTS.minX, DISTRICTS.maxZ], [DISTRICTS.maxX, DISTRICTS.maxZ]];
    for (const [x, z] of corners) expect(far(x, z)).toBeLessThan(minR - 300);
    expect(far(AIRFIELD.x - AIRFIELD.length / 2, AIRFIELD.z)).toBeLessThan(minR - 200);
    expect(c.world.spawnRadius).toBeLessThan(minR - 600); // threats appear over land, not out at sea
    expect(ISLAND.z).toBe(CITY_CENTER_Z);
  });

  it('knows open land from water and hill tops', () => {
    expect(onOpenLand(1400, 300)).toBe(true); // countryside east of the city
    expect(onOpenLand(LAKE.x, LAKE.z)).toBe(false);
    expect(onOpenLand(...RIVER[2])).toBe(false);
    expect(onOpenLand(HILLS[0].x, HILLS[0].z)).toBe(false);
    expect(onOpenLand(ISLAND.x + 3000, ISLAND.z)).toBe(false); // the sea
  });
});

describe('a city in motion', () => {
  it('adds birds, flags and ripples only on Medium and High', () => {
    expect(QUALITY_PRESETS.low).toMatchObject({ birds: 0, flags: false, ripples: false });
    expect(QUALITY_PRESETS.medium.birds).toBeGreaterThan(0);
    expect(QUALITY_PRESETS.high.birds).toBeGreaterThanOrEqual(QUALITY_PRESETS.medium.birds);
    expect(QUALITY_PRESETS.medium.flags && QUALITY_PRESETS.medium.ripples).toBe(true);
  });

  it('flies birds high over the city, hidden during battles; flags wave on their poles', () => {
    const life = new CityLife(2, 2, 182, CITY_CENTER_Z, () => 0.5, 0, { birds: 5, flagPoles: FLAG_POLES });
    const meshes = life.group.children.filter((o) => o instanceof InstancedMesh) as InstancedMesh[];
    const birds = meshes.find((m) => m.count === 5)!;
    const flags = meshes.find((m) => m.count === FLAG_POLES.length)!;
    life.update(1, 0);
    for (let i = 0; i < 5; i++) expect(birds.instanceMatrix.array[i * 16 + 13]).toBeGreaterThan(FLIGHT_ALT + 40);
    const before = Array.from(flags.instanceMatrix.array.slice(0, 16));
    life.update(0.4, 0);
    expect(Array.from(flags.instanceMatrix.array.slice(0, 16))).not.toEqual(before); // it moved
    life.setBirdsVisible(false);
    expect(birds.visible).toBe(false);
    // Poles stand below the threats' flight height, like every building.
    for (const [, , h] of FLAG_POLES) expect(h).toBeLessThan(MAX_DISTRICT_HEIGHT);
    life.dispose();
  });

  it('puts a construction fence round a plot while its building goes up, then removes it', async () => {
    const c = await loadRealContent();
    const view = new CityView3D(c.city);
    view.update(0.1); // after start-up, changes animate
    const meshes = () => view.group.children.filter((o) => o instanceof Mesh).length;
    const before = meshes();
    view.sync({ w1: { buildingId: 'homes', level: 1 } });
    expect(meshes()).toBe(before + 1); // the fence
    for (let i = 0; i < 40; i++) view.update(0.05);
    expect(meshes()).toBe(before);
  });
});
