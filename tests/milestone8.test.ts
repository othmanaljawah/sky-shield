import { PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { CITY_CAMERA_HOME, CITY_CAMERA_LIMITS, CityCameraState } from '../src/render3d/CityCamera';
import { countScene, PERF_BUDGETS } from '../src/render3d/budgets';
import { World3D, type Quality } from '../src/render3d/World3D';
import { loadRealContent } from './helpers';
import { pickQuality } from '../src/core/Profile';

describe('city camera', () => {
  it('starts at home and can always be recentred', () => {
    const c = new CityCameraState();
    c.pan(400, -300);
    c.zoom(2);
    c.rotate(0.3);
    c.reset();
    expect({ x: c.x, z: c.z, distance: c.distance, yaw: c.yaw }).toEqual(CITY_CAMERA_HOME);
  });

  it('keeps pan and zoom inside the limits, and turns all the way round', () => {
    const L = CITY_CAMERA_LIMITS;
    const c = new CityCameraState();
    c.pan(1e6, -1e6);
    expect([c.x, c.z]).toEqual([L.maxX, L.minZ]);
    c.zoom(1000);
    expect(c.distance).toBe(L.minDistance);
    c.zoom(0.0001);
    expect(c.distance).toBe(L.maxDistance);
    c.zoom(0); // a broken pinch must not break the camera
    c.zoom(Number.NaN);
    expect(c.distance).toBe(L.maxDistance);
    // Rotation goes all the way round and wraps.
    c.rotate(Math.PI * 1.5);
    expect(c.yaw).toBeCloseTo(-Math.PI / 2, 9);
    c.rotate(Math.PI / 2);
    expect(c.yaw).toBeCloseTo(0, 9);
    c.rotate(Number.NaN);
    expect(c.yaw).toBeCloseTo(0, 9);
  });

  it('looks down at the city at the city-builder angle', () => {
    const c = new CityCameraState();
    const cam = new PerspectiveCamera();
    c.apply(cam);
    const down = Math.atan2(cam.position.y, Math.hypot(cam.position.x - c.x, cam.position.z - c.z));
    expect(down).toBeCloseTo(CITY_CAMERA_LIMITS.pitch, 5);
  });
});

describe('3D performance budgets', () => {
  const qualities: Quality[] = ['low', 'medium', 'high'];

  for (const q of qualities) {
    it(`static scene fits the ${q} budget`, async () => {
      const content = await loadRealContent();
      const world = new World3D(content.world, q);
      const n = countScene(world.scene);
      expect(n.triangles).toBeLessThanOrEqual(PERF_BUDGETS[q].staticTriangles);
      expect(n.drawCalls).toBeLessThanOrEqual(PERF_BUDGETS[q].staticDrawCalls);
    });
  }

  it('higher quality never draws less than lower quality', async () => {
    const content = await loadRealContent();
    const tri = (q: Quality) => countScene(new World3D(content.world, q).scene).triangles;
    expect(tri('low')).toBeLessThan(tri('medium'));
    expect(tri('medium')).toBeLessThan(tri('high'));
  });

  it('switching quality rebuilds the scenery without leaking objects', async () => {
    const content = await loadRealContent();
    const world = new World3D(content.world, 'medium');
    const before = countScene(world.scene);
    world.setQuality('high');
    world.setQuality('low');
    world.setQuality('medium');
    expect(countScene(world.scene)).toEqual(before);
  });
});

describe('starting graphics quality', () => {
  it('starts weak phones on Low and never picks High by itself', () => {
    expect(pickQuality(2, 2)).toBe('low');
    expect(pickQuality(4, 8)).toBe('low');
    expect(pickQuality(8, 2)).toBe('low');
    expect(pickQuality(8, 8)).toBe('medium');
    expect(pickQuality(undefined, undefined)).toBe('medium');
  });
});