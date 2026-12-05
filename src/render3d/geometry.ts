// Small geometry helpers shared by the static scenery (World3D, CityDistricts).
// Every static shape gets a vertex colour so thousands of parts can be merged into a handful of
// meshes (one draw call each) that share one material.

import { BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute } from 'three';

/** Adds a constant vertex colour so many shapes can share one material and one draw call. */
export function paint(geo: BufferGeometry, color: number): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new Color(color);
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new Float32BufferAttribute(arr, 3));
  if (!g.getAttribute('uv')) g.setAttribute('uv', new Float32BufferAttribute(new Float32Array(n * 2), 2));
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  return g;
}

/** A colour darkened (k < 1) or lightened (k > 1). */
export function shade(color: number, k: number): number {
  return new Color(color).multiplyScalar(k).getHex();
}

/** Small deterministic random generator so the scenery is identical every launch. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Size of one facade texture tile on a wall (world units): two window bays wide and two floors
 * high, so each window stays 34 x 26 units whatever the building's shape (see World3D's
 * facadeTexture).
 */
const WINDOW_W = 68;
const WINDOW_H = 52;

/**
 * Four walls of a block (no top or bottom), centred at (x, z) on the ground, turned ry radians.
 * UVs repeat the facade texture once per WINDOW_W x WINDOW_H, so every building gets windows of
 * the same size whatever its shape. The roof is added separately.
 */
export function wallBlock(x: number, z: number, w: number, d: number, h: number, color: number, ry = 0, y0 = 0): BufferGeometry {
  const wall = new CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2, 1, 4, 1, true);
  wall.rotateY(Math.PI / 4);
  wall.scale(w, h, d);
  const uv = wall.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * (2 * (w + d))) / WINDOW_W, (uv.getY(i) * h) / WINDOW_H);
  if (ry) wall.rotateY(ry);
  wall.translate(x, y0 + h / 2, z);
  return paint(wall, color);
}
