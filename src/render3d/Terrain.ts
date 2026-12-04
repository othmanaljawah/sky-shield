// The ground as a diorama island: grass of several tones, striped farmland, a lake with a river to
// the sea, dirt paths, soft hills, a sandy beach and an earth cliff dropping to a turquoise sea.
// Everything is flat, vertex-coloured geometry merged into one ground mesh (one draw call), so the
// island costs no more to draw than the old flat field did.

import { BufferGeometry, CircleGeometry, Float32BufferAttribute, PlaneGeometry, SphereGeometry } from 'three';
import { paint, shade } from './geometry';
import { PALETTE } from './palette';

/** Island centre (the city centre) and the sea level below the island's top. */
export const ISLAND = { x: 0, z: -300, seaY: -30 };

/** Island edge radius at an angle (radians): a wobbly circle, so it reads as a real coastline. */
export function islandRadius(a: number): number {
  return 2350 + 140 * Math.sin(3 * a + 0.4) + 90 * Math.sin(5 * a + 1.3) + 50 * Math.sin(9 * a);
}

/** The lake, the river from it to the sea, and the soft hills (world x, z). */
export const LAKE = { x: -1300, z: -1500, r: 220 };
export const RIVER: [number, number][] = [[-1300, -1500], [-1470, -1760], [-1640, -1960], [-1800, -2200], [-1900, -2420]];
export const HILLS = [
  { x: 1500, z: -1550, r: 380, h: 150 },
  { x: -1750, z: 600, r: 320, h: 130 },
  { x: 1650, z: 900, r: 340, h: 110 },
  { x: 300, z: -1950, r: 300, h: 100 },
];

const SEGMENTS = 128;
const GRASS = PALETTE.grass;
const GRASS_TONES = PALETTE.grassTones;
const FIELD_COLORS = PALETTE.fields;
const BEACH = PALETTE.beach;
const CLIFF = PALETTE.cliff;
const CLIFF_DARK = PALETTE.cliffDark;
const SEA = PALETTE.sea;
const SHALLOW = PALETTE.shallow;
const WATER = PALETTE.water;
const DIRT = PALETTE.dirt;

/** Distance from a point to a line segment. */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

/** True on dry, open land: inside the coast (with a margin), off the lake, river and hill tops. */
export function onOpenLand(x: number, z: number, margin = 0): boolean {
  const a = Math.atan2(z - ISLAND.z, x - ISLAND.x);
  if (Math.hypot(x - ISLAND.x, z - ISLAND.z) > islandRadius(a) - 120 - margin) return false;
  if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 40 + margin) return false;
  for (let i = 1; i < RIVER.length; i++) if (segDist(x, z, ...RIVER[i - 1], ...RIVER[i]) < 50 + margin) return false;
  for (const h of HILLS) if (Math.hypot(x - h.x, z - h.z) < h.r * 0.75 + margin) return false;
  return true;
}

/** A flat band between two radius functions round the island centre, at height y. */
function band(inner: (a: number) => number, outer: (a: number) => number, y: number, color: number): BufferGeometry {
  const pos: number[] = [];
  for (let i = 0; i < SEGMENTS; i++) {
    const a0 = (i / SEGMENTS) * Math.PI * 2, a1 = ((i + 1) / SEGMENTS) * Math.PI * 2;
    const p = (a: number, r: number) => [ISLAND.x + Math.cos(a) * r, y, ISLAND.z + Math.sin(a) * r];
    const i0 = p(a0, inner(a0)), i1 = p(a1, inner(a1)), o0 = p(a0, outer(a0)), o1 = p(a1, outer(a1));
    // Counter-clockwise seen from above, so the faces point up.
    pos.push(...i0, ...i1, ...o0, ...o0, ...i1, ...o1);
  }
  return finish(pos, color);
}

/** The cliff: the island's side wall from the top down to the sea, in two earth tones. */
function cliff(top: number, bottom: number): BufferGeometry[] {
  const light: number[] = [];
  const dark: number[] = [];
  for (let i = 0; i < SEGMENTS; i++) {
    const a0 = (i / SEGMENTS) * Math.PI * 2, a1 = ((i + 1) / SEGMENTS) * Math.PI * 2;
    const p = (a: number, y: number) => [ISLAND.x + Math.cos(a) * islandRadius(a), y, ISLAND.z + Math.sin(a) * islandRadius(a)];
    // Wound so the faces point out to sea.
    (i % 3 === 0 ? dark : light).push(...p(a0, top), ...p(a1, top), ...p(a0, bottom), ...p(a1, top), ...p(a1, bottom), ...p(a0, bottom));
  }
  return [finish(light, CLIFF), finish(dark, CLIFF_DARK)];
}

function finish(pos: number[], color: number): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return paint(g, color);
}

/** A flat disc or ellipse on the ground. */
function patch(x: number, z: number, rx: number, rz: number, color: number, y: number, ry = 0, seg = 12): BufferGeometry {
  const g = new CircleGeometry(1, seg).rotateX(-Math.PI / 2).scale(rx, 1, rz);
  if (ry) g.rotateY(ry);
  return paint(g.translate(x, y, z), color);
}

/** A flat rectangle on the ground. */
function rect(x: number, z: number, w: number, d: number, color: number, y: number, ry = 0): BufferGeometry {
  const g = new PlaneGeometry(w, d).rotateX(-Math.PI / 2);
  if (ry) g.rotateY(ry);
  return paint(g.translate(x, y, z), color);
}

/**
 * The whole island and sea as flat coloured pieces. `inCity(x, z, margin)` keeps fields, patches
 * and paths out of the city and its districts. `density` thins details on low quality.
 */
export function buildTerrain(density: number, rand: () => number, inCity: (x: number, z: number, margin: number) => boolean): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  const R = islandRadius;
  const { seaY } = ISLAND;
  // Sea, shallows round the coast, the cliff, the beach and the grass top.
  out.push(rect(ISLAND.x, ISLAND.z, 20000, 20000, SEA, seaY));
  out.push(band((a) => R(a), (a) => R(a) + 200, seaY + 0.5, SHALLOW));
  out.push(...cliff(0, seaY));
  out.push(band((a) => R(a) - 100, (a) => R(a), 0.25, BEACH));
  out.push(band(() => 0, (a) => R(a) - 100, 0, GRASS));

  // Grass of several tones, so the land is never one flat green.
  const patches = Math.round(46 * density);
  for (let i = 0; i < patches; i++) {
    const a = rand() * Math.PI * 2, r = 400 + rand() * 1700;
    const x = ISLAND.x + Math.cos(a) * r, z = ISLAND.z + Math.sin(a) * r;
    if (!onOpenLand(x, z, 60) || inCity(x, z, 60)) continue;
    out.push(patch(x, z, 120 + rand() * 180, 80 + rand() * 120, GRASS_TONES[i % GRASS_TONES.length], 0.1, rand() * Math.PI));
  }

  // Farmland: fields with darker crop rows.
  const fields = Math.round(26 * Math.max(0.5, density));
  for (let i = 0; i < fields; i++) {
    const a = rand() * Math.PI * 2, r = 900 + rand() * 1200;
    const x = ISLAND.x + Math.cos(a) * r, z = ISLAND.z + Math.sin(a) * r;
    const w = 220 + rand() * 220, d = 140 + rand() * 140, ry = rand() * 0.5 - 0.25;
    if (!onOpenLand(x, z, Math.max(w, d) / 2) || inCity(x, z, Math.max(w, d) / 2)) continue;
    const color = FIELD_COLORS[i % FIELD_COLORS.length];
    out.push(rect(x, z, w, d, color, 0.3, ry));
    const rows = 6;
    const rowColor = shade(color, 0.78);
    for (let k = 0; k < rows; k++) {
      // Rows run along the field's length, spaced across its width (local z after the turn).
      const off = ((k + 0.5) / rows - 0.5) * d;
      out.push(rect(x + Math.sin(ry) * off, z + Math.cos(ry) * off, w * 0.92, 5, rowColor, 0.4, ry));
    }
  }

  // Lake with a sandy edge, and the river from it to the sea.
  out.push(patch(LAKE.x, LAKE.z, LAKE.r + 18, LAKE.r * 0.8 + 18, BEACH, 0.35, 0.3, 24));
  out.push(patch(LAKE.x, LAKE.z, LAKE.r, LAKE.r * 0.8, WATER, 0.45, 0.3, 24));
  for (let i = 1; i < RIVER.length; i++) {
    const [ax, az] = RIVER[i - 1], [bx, bz] = RIVER[i];
    const len = Math.hypot(bx - ax, bz - az);
    out.push(rect((ax + bx) / 2, (az + bz) / 2, 46, len + 30, WATER, 0.45, Math.atan2(bx - ax, bz - az)));
  }

  // Dirt paths from the district streets out into the countryside.
  const paths: [number, number, number, number][] = [
    [1100, -120, 1900, -120], [-1100, -560, -1900, -560], [0, 215, 0, 1650], [0, -835, 0, -1900],
  ];
  for (const [ax, az, bx, bz] of paths) {
    const len = Math.hypot(bx - ax, bz - az);
    out.push(rect((ax + bx) / 2, (az + bz) / 2, 18, len, DIRT, 0.35, Math.atan2(bx - ax, bz - az)));
  }

  // Soft hills (half domes).
  const seg = density < 1 ? 10 : 16;
  for (const h of HILLS) {
    const g = new SphereGeometry(1, seg, Math.max(4, seg / 2), 0, Math.PI * 2, 0, Math.PI / 2).scale(h.r, h.h, h.r * 0.8).translate(h.x, 0, h.z);
    out.push(paint(g, PALETTE.lawn));
  }
  return out;
}
