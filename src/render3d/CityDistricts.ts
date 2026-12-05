// The ready-made city around the base: districts outside the ring road, with houses, apartment
// blocks and shops (five or more variants each, with colour and rotation variety), a school with a
// playground, a hospital with a helipad and an ambulance, a fire station with its engine, a park
// with a fountain, a small airfield, a clock-tower landmark, side streets, sidewalks and crossings;
// since 0.26.0 also a stadium, a police station, a hotel tower and an entertainment centre, with
// signs and floodlights that shine at night.
//
// All of it is static and fictional: no real brands (signs are plain coloured panels), no real
// places. It adds at most one draw call (the self-lit signs on Medium and High): every other part
// goes into the scenery's existing merged meshes (walls with windows, roofs and details, and
// ground), coloured per vertex. Buildings stay well below the
// threats' flight height so they never hide a threat.

import { BoxGeometry, ConeGeometry, CylinderGeometry, PlaneGeometry, SphereGeometry, type BufferGeometry } from 'three';
import { paint, shade, wallBlock } from './geometry';
import { ROADS, type Spot } from './CityLife';
import { PALETTE } from './palette';

export interface DistrictParts {
  /** Walls that get the window texture (lit windows at night). */
  walls: BufferGeometry[];
  /** Roofs, trims, signs, vehicles, trees and other details. */
  roofs: BufferGeometry[];
  /** Flat ground pieces: streets, sidewalks, crossings, lawns, playground, runway. */
  ground: BufferGeometry[];
  /** What was placed where (kind, variant, centre and rough radius), for tests and tools. */
  placed: Placed[];
  /** Where citizens wait or sit (CityLife puts people there). */
  spots: Spot[];
  /** Shop signs, marquees and floodlights: self-lit, so they shine at night (Medium and High; on Low they join the roofs). */
  signs: BufferGeometry[];
}

export interface Placed {
  kind: string;
  variant?: number;
  x: number;
  z: number;
  /** Rough footprint radius (world units). */
  r: number;
}

/** The districts fill this area (world units); the countryside keeps out of it. */
export const DISTRICTS = { minX: -1100, maxX: 1100, minZ: -980, maxZ: 340 };
/** The airfield lies further west, beyond the districts. */
export const AIRFIELD = { x: -1400, z: -300, length: 560, width: 50 };
/**
 * Flag poles (world x, z and pole height): school, fire station, hospital, airfield, park and the
 * town square. The flags themselves wave (CityLife); they are plain colours, never real flags.
 */
export const FLAG_POLES: [number, number, number][] = [
  [-630, 135, 46], [810, -5, 40], [440, -690, 40], [-1280, -380, 34], [780, -220, 30], [-300, 60, 38],
];

/** Tallest district building: well under the threats' flight height (FLIGHT_ALT = 160). */
export const MAX_DISTRICT_HEIGHT = 118;

// Colours come from the shared city palette (palette.ts): light stone and plaster walls, a few
// natural roof materials, and bright colour only for small accents.
const WALLS = PALETTE.facades;
const ROOF_COLORS = PALETTE.roofs;
const AWNINGS = PALETTE.accents;
const ROAD = PALETTE.asphalt;
const SIDEWALK = PALETTE.sidewalk;
const WHITE = PALETTE.trim;
const DARK = PALETTE.dark;
const GLASS = PALETTE.glass;
const TRUNK = PALETTE.trunk;
const GREENS = PALETTE.trees;
const LAWN = PALETTE.lawn;

export function buildDistricts(density: number, rand: () => number): DistrictParts {
  const walls: BufferGeometry[] = [];
  const roofs: BufferGeometry[] = [];
  const ground: BufferGeometry[] = [];
  const placed: Placed[] = [];
  const spots: Spot[] = [];
  const signs: BufferGeometry[] = [];
  /** A citizen standing or sitting here (fewer on Low). */
  const spot = (x: number, z: number, ry: number, sit = false, keep = 1) => { if (rand() < keep * Math.min(1, density)) spots.push({ x, z, ry, sit }); };
  const mark = (kind: string, x: number, z: number, r: number, variant?: number) => placed.push({ kind, variant, x, z, r });
  const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];

  // ---------- primitives (each painted, ready to merge) ----------
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: number, ry = 0) => {
    const g = new BoxGeometry(w, h, d);
    if (ry) g.rotateY(ry);
    roofs.push(paint(g.translate(x, y + h / 2, z), color));
  };
  /** A self-lit box: a sign, marquee or lamp (glows at night on Medium and High). */
  const sign = (x: number, y: number, z: number, w: number, h: number, d: number, color: number, ry = 0) => {
    const g = new BoxGeometry(w, h, d);
    if (ry) g.rotateY(ry);
    (density >= 1 ? signs : roofs).push(paint(g.translate(x, y + h / 2, z), color));
  };
  /** Hip roof (four-sided pyramid) over a w x d footprint. */
  const hip = (x: number, y: number, z: number, w: number, h: number, d: number, color: number, ry = 0) => {
    const g = new ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).scale(w, h, d);
    if (ry) g.rotateY(ry);
    roofs.push(paint(g.translate(x, y + h / 2, z), color));
  };
  const cyl = (x: number, y: number, z: number, r: number, h: number, color: number, seg = 10, rTop = r) => {
    roofs.push(paint(new CylinderGeometry(rTop, r, h, seg).translate(x, y + h / 2, z), color));
  };
  const flat = (x: number, z: number, w: number, d: number, color: number, y = 0.7, ry = 0) => {
    const g = new PlaneGeometry(w, d).rotateX(-Math.PI / 2);
    if (ry) g.rotateY(ry);
    ground.push(paint(g.translate(x, y, z), color));
  };
  const disc = (x: number, z: number, r: number, color: number, y = 0.75, seg = 24) => {
    ground.push(paint(new CylinderGeometry(r, r, 0.4, seg).translate(x, y, z), color));
  };
  const tree = (x: number, z: number, s = 1) => {
    if (density < 1) {
      // Low quality: one simple cone per tree (keeps the static triangle budget).
      roofs.push(paint(new ConeGeometry(18 * s, 54 * s, 5).translate(x, 27 * s, z), pick(GREENS)));
      return;
    }
    cyl(x, 0, z, 4 * s, 16 * s, TRUNK, 6);
    roofs.push(paint(new ConeGeometry(18 * s, 40 * s, 7).translate(x, 16 * s + 20 * s, z), pick(GREENS)));
  };
  /** Block with windows, a darker plinth and a flat roof behind a slim parapet. */
  const block = (x: number, z: number, w: number, d: number, h: number, color: number, ry = 0) => {
    walls.push(wallBlock(x, z, w, d, h, color, ry));
    if (density >= 1) box(x, 0, z, w + 1.5, 4, d + 1.5, shade(color, 0.74), ry); // plinth (Medium and High)
    box(x, h, z, w + 1.5, 3.5, d + 1.5, PALETTE.parapet, ry);
  };

  // ---------- building variants ----------
  /** Five house types; ry turns the front door toward the street. */
  const house = (v: number, x: number, z: number, ry: number) => {
    const wall = pick(WALLS);
    const roof = ROOF_COLORS[v % ROOF_COLORS.length];
    mark('house', x, z, v === 4 ? 34 : 26, v);
    /** Door on the front face (+z before the turn). */
    const door = (d: number) => {
      box(x + Math.sin(ry) * (d / 2 + 0.6), 0, z + Math.cos(ry) * (d / 2 + 0.6), 8, 12, 1.2, pick(AWNINGS), ry);
    };
    if (v === 0) { // cottage
      walls.push(wallBlock(x, z, 32, 28, 22, wall, ry));
      hip(x, 22, z, 38, 18, 34, roof, ry);
      door(28);
    } else if (v === 1) { // long house with a stretched roof
      walls.push(wallBlock(x, z, 46, 28, 24, wall, ry));
      hip(x, 24, z, 52, 16, 34, roof, ry);
      door(28);
    } else if (v === 2) { // two storeys
      walls.push(wallBlock(x, z, 34, 32, 40, wall, ry));
      hip(x, 40, z, 40, 20, 38, roof, ry);
      door(32);
    } else if (v === 3) { // modern flat roof with a terrace rail
      walls.push(wallBlock(x, z, 40, 34, 26, wall, ry));
      box(x, 26, z, 44, 4, 38, WHITE, ry);
      box(x, 30, z, 44, 5, 2, roof, ry);
      door(34);
    } else { // L-shape: main house and a lower wing
      const wx = Math.cos(ry) * 22, wz = -Math.sin(ry) * 22;
      walls.push(wallBlock(x, z, 30, 30, 26, wall, ry));
      hip(x, 26, z, 36, 18, 36, roof, ry);
      walls.push(wallBlock(x + wx, z + wz, 22, 22, 18, shade(wall, 0.95), ry));
      hip(x + wx, 18, z + wz, 26, 12, 26, roof, ry);
      door(30);
    }
    // A garden tree beside some houses (fewer on low quality).
    if (rand() < 0.45 * density) tree(x + Math.cos(ry) * 30 + (rand() - 0.5) * 6, z - Math.sin(ry) * 30, 0.6);
  };

  /** Five apartment types: heights, widths, balconies and roof details differ. */
  const apartment = (v: number, x: number, z: number, ry: number) => {
    const color = pick(WALLS);
    const heights = [52, 68, 84, 100, MAX_DISTRICT_HEIGHT];
    const h = heights[v];
    const w = 52 + (v % 3) * 9;
    const d = 40;
    mark('apartment', x, z, Math.hypot(w, d) / 2, v);
    block(x, z, w, d, h, color, ry);
    // Balconies: slabs across the front every other floor (detail kept for medium and high).
    if (density >= 1) {
      const fx = Math.sin(ry) * (d / 2 + 2), fz = Math.cos(ry) * (d / 2 + 2);
      for (let y = 16; y < h - 8; y += 26) box(x + fx, y, z + fz, w * 0.8, 2.5, 5, WHITE, ry);
    }
    if (v === 1 || v === 3) cyl(x - w * 0.2, h + 5, z, 7, 14, 0xb7c0cc); // water tank
    if (v === 4) { // stepped top storey
      walls.push(wallBlock(x, z, w * 0.6, d * 0.6, 14, shade(color, 1.05), ry, h + 5));
      box(x, h + 19, z, w * 0.6 + 4, 4, d * 0.6 + 4, shade(color, 0.8), ry);
    }
    if (v === 2) box(x, h + 5, z, w * 0.5, 3, d * 0.5, PALETTE.lawn, ry); // roof garden
  };

  /** Six shop types; signs and awnings are plain colours (no brands, no text). */
  const shop = (v: number, x: number, z: number, ry: number) => {
    const color = pick(WALLS);
    const accent = AWNINGS[(v + Math.floor(rand() * 3)) % AWNINGS.length];
    mark(v === 5 ? 'mall' : 'shop', x, z, v === 5 ? 82 : 28, v);
    const front = (d: number, out: number) => [Math.sin(ry) * (d / 2 + out), Math.cos(ry) * (d / 2 + out)];
    if (v === 0) { // corner shop with an awning and a sign board
      block(x, z, 44, 34, 20, color, ry);
      const [fx, fz] = front(34, 5);
      box(x + fx, 12, z + fz, 40, 3, 10, accent, ry);
      sign(x, 25, z, 30, 8, 3, accent, ry);
    } else if (v === 1) { // cafe with umbrellas outside
      block(x, z, 38, 30, 18, color, ry);
      const [fx, fz] = front(30, 16);
      for (const k of [-12, 12]) {
        const ox = Math.cos(ry) * k, oz = -Math.sin(ry) * k;
        cyl(x + fx + ox, 0, z + fz + oz, 1, 12, DARK, 5);
        roofs.push(paint(new ConeGeometry(9, 5, 8).translate(x + fx + ox, 14, z + fz + oz), accent));
        spot(x + fx + ox + 4, z + fz + oz + 3, ry + Math.PI, true, 0.8); // a guest at the table
      }
    } else if (v === 2) { // market stalls under coloured canopies
      for (let k = -1; k <= 1; k++) {
        const ox = Math.cos(ry) * k * 22, oz = -Math.sin(ry) * k * 22;
        box(x + ox, 0, z + oz, 16, 8, 14, 0xd8c29a, ry);
        hip(x + ox, 12, z + oz, 20, 7, 18, AWNINGS[(v + k + 3) % AWNINGS.length], ry);
        cyl(x + ox, 0, z + oz, 1, 12, DARK, 4);
        const [fx, fz] = front(14, 6);
        spot(x + ox + fx, z + oz + fz, ry + Math.PI, false, 0.6); // a shopper at the stall
      }
    } else if (v === 3) { // office block with a glass band
      block(x, z, 50, 40, 46, color, ry);
      box(x, 20, z, 52, 6, 42, GLASS, ry);
    } else if (v === 4) { // bakery-style shop with a round sign on a post
      block(x, z, 36, 30, 22, color, ry);
      const [fx, fz] = front(30, 3);
      (density >= 1 ? signs : roofs).push(paint(new CylinderGeometry(7, 7, 2, 16).rotateX(Math.PI / 2).rotateY(ry).translate(x + fx, 28, z + fz), accent));
    } else { // mall: wide, low, glass entrance and a car park in front
      block(x, z, 150, 70, 30, color, ry);
      box(x, 8, z, 154, 10, 74, GLASS, ry);
      sign(x, 30, z, 60, 6, 6, accent, ry);
    }
  };

  // ---------- streets, sidewalks and crossings ----------
  const { frontZ, backZ, sideX, width } = ROADS;
  const half = width / 2;
  // Sidewalks on both sides of the ring road.
  for (const s of [-1, 1]) {
    flat(s * (sideX + half + 6), (frontZ + backZ) / 2, 12, frontZ - backZ + width + 24, SIDEWALK, 0.62);
    flat(s * (sideX - half - 6), (frontZ + backZ) / 2, 12, frontZ - backZ - width - 24, SIDEWALK, 0.62);
  }
  flat(0, frontZ + half + 6, sideX * 2 + width + 24, 12, SIDEWALK, 0.62);
  flat(0, frontZ - half - 6, sideX * 2 - width - 24, 12, SIDEWALK, 0.62);
  flat(0, backZ - half - 6, sideX * 2 + width + 24, 12, SIDEWALK, 0.62);
  flat(0, backZ + half + 6, sideX * 2 - width - 24, 12, SIDEWALK, 0.62);
  // District streets parallel to the ring road, joined to it by short side streets.
  const SOUTH_ST = 200, NORTH_ST = -820, EAST_ST = 1080;
  flat(0, SOUTH_ST, 1500, 30, ROAD);
  flat(0, NORTH_ST, 1500, 30, ROAD);
  flat((750 + EAST_ST) / 2 + 7, NORTH_ST, EAST_ST - 750 + 14, 30, ROAD); // on to the outer street (police station)
  for (const x of [-380, 380]) {
    flat(x, (frontZ + SOUTH_ST) / 2, 26, SOUTH_ST - frontZ - 30, ROAD);
    flat(x, (backZ + NORTH_ST) / 2, 26, backZ - NORTH_ST - 30, ROAD);
  }
  for (const side of [-1, 1]) {
    // Outer streets east and west, joined to the ring road by two side streets each.
    flat(side * EAST_ST, -310, 28, 1060, ROAD);
    for (const z of [-120, -500]) flat((side * (sideX + EAST_ST)) / 2, z, EAST_ST - sideX, 24, ROAD);
  }
  // Dashed centre lines on the ring road and the district streets (merged into the ground mesh).
  const dashes = (x0: number, z0: number, x1: number, z1: number, every = 44) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.floor(len / every);
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
      // Leave crossings and junctions clear.
      if (alongX && Math.abs(Math.abs(x) - 380) < 40) continue;
      if (!alongX && (Math.abs(z + 120) < 40 || Math.abs(z + 500) < 40)) continue;
      flat(x, z, alongX ? 20 : 2.2, alongX ? 2.2 : 20, PALETTE.laneLine, 0.85);
    }
  };
  dashes(-sideX + 40, frontZ, sideX - 40, frontZ);
  dashes(-sideX + 40, backZ, sideX - 40, backZ);
  for (const sx of [-sideX, sideX]) dashes(sx, backZ + 40, sx, frontZ - 40);
  if (density >= 1) {
    dashes(-740, SOUTH_ST, 740, SOUTH_ST, 52);
    dashes(-740, NORTH_ST, 740, NORTH_ST, 52);
  }
  // Zebra crossings where side streets meet the ring road.
  const zebra = (x: number, z: number, alongX: boolean) => {
    for (let k = -2; k <= 2; k++) flat(alongX ? x + k * 6 : x, alongX ? z : z + k * 6, alongX ? 3.5 : width - 6, alongX ? width - 6 : 3.5, WHITE, 0.8);
  };
  for (const x of [-380, 380]) { zebra(x, frontZ, true); zebra(x, backZ, true); }
  for (const z of [-120, -500]) { zebra(sideX, z, false); zebra(-sideX, z, false); }

  // ---------- south district: homes and the school ----------
  let v = 0;
  for (const [row, ry] of [[118, 0], [282, Math.PI]] as const) {
    for (let x = -650; x <= 650; x += 74) {
      if (Math.abs(Math.abs(x) - 380) < 46) continue; // side streets
      if (row === 118 && x < -400) continue; // playground
      if (row === 282 && x < -400) continue; // school
      house(v++ % 5, x + (rand() - 0.5) * 8, row + (rand() - 0.5) * 6, ry + (rand() - 0.5) * 0.12);
    }
  }
  // School: main hall, two wings, a sports field and a flag (plain pennant, no real flag).
  const SX = -560, SZ = 285;
  mark('school', SX, SZ - 15, 88);
  mark('playground', SX, 135, 70);
  block(SX, SZ, 170, 46, 34, 0xefcf8a);
  block(SX - 70, SZ - 40, 34, 40, 26, 0xefcf8a);
  block(SX + 70, SZ - 40, 34, 40, 26, 0xefcf8a);
  box(SX, 34, SZ, 40, 10, 20, PALETTE.accents[5]); // entrance roof
  flat(SX, 135, 200, 90, 0xe3cfa0); // playground
  flat(SX + 40, 135, 100, 60, LAWN, 0.8); // sports field
  flat(SX + 40, 135, 2, 60, WHITE, 0.9);
  for (const dz of [-30, 30]) flat(SX + 40, 135 + dz, 100, 2, WHITE, 0.9);
  for (const dx of [-50, 50]) flat(SX + 40 + dx, 135, 2, 60, WHITE, 0.9);
  for (const [px, pz, ph] of FLAG_POLES) cyl(px, 0, pz, 1.2, ph, 0xd0d5dd, 6);
  // Bus stop with a shelter on the school street.
  mark('bus_stop', SX + 140, SOUTH_ST + 22, 16);
  mark('school_bus', SX - 20, SOUTH_ST - 22, 26);
  box(SX + 140, 0, SOUTH_ST + 22, 28, 18, 8, GLASS);
  box(SX + 140, 18, SOUTH_ST + 22, 32, 3, 12, PALETTE.accents[1]);
  for (const dx of [-8, 0, 9]) spot(SX + 140 + dx, SOUTH_ST + 14, Math.PI / 2, false, 0.9); // waiting for the bus
  // A parked school bus.
  box(SX - 20, 0, SOUTH_ST - 22, 54, 18, 18, PALETTE.accents[2]);
  box(SX - 20, 10, SOUTH_ST - 22, 50, 5, 18.6, GLASS);

  // ---------- north district: apartments, shops, the hospital and the mall ----------
  v = 0;
  let s = 0;
  for (let x = -330; x <= 330; x += 78) {
    if (Math.abs(Math.abs(x) - 380) < 50) continue;
    // Shops face the ring road near the side streets; apartments in between.
    if (Math.abs(x) > 200 || Math.abs(x) < 40) shop(s++ % 5, x, -720, Math.PI);
    else apartment(v++ % 5, x, -725, Math.PI);
  }
  for (let x = -650; x <= 650; x += 82) {
    if (Math.abs(Math.abs(x) - 380) < 50 || x > 400) continue;
    apartment(v++ % 5, x, -905, 0);
  }
  // Mall with a car park.
  shop(5, -540, -730, Math.PI);
  // Hospital: main block, a wing, a coloured trim and a helipad with a plain "H".
  const HX = 540, HZ = -735;
  mark('hospital', HX, HZ - 10, 80);
  mark('helipad', HX, -905, 42);
  mark('ambulance', HX - 50, NORTH_ST + 24, 16);
  block(HX, HZ, 150, 64, 76, 0xf3f5f8, Math.PI);
  block(HX + 40, HZ - 52, 60, 40, 40, 0xf3f5f8);
  box(HX, 40, HZ + 33, 152, 6, 2, PALETTE.accents[3]);
  disc(HX, -905, 42, 0x4a5568);
  disc(HX, -905, 36, 0x5d6b80, 0.8);
  flat(HX - 10, -905, 4, 30, WHITE, 0.95);
  flat(HX + 10, -905, 4, 30, WHITE, 0.95);
  flat(HX, -905, 20, 4, WHITE, 0.95);
  // Ambulance parked by the entrance: white with a coloured stripe and a light.
  box(HX - 50, 0, NORTH_ST + 24, 30, 14, 15, WHITE);
  box(HX - 50, 6, NORTH_ST + 24, 30.4, 3, 15.4, PALETTE.accents[5]);
  box(HX - 58, 14, NORTH_ST + 24, 4, 3, 6, PALETTE.accents[1]);

  // ---------- east district: fire station, park, offices ----------
  const FX = 870, FZ = -40;
  mark('fire_station', FX + 10, FZ - 5, 70);
  mark('fire_engine', FX, FZ + 58, 26);
  block(FX, FZ, 110, 60, 30, 0xd9604f);
  for (let k = -1; k <= 1; k++) box(FX + k * 32, 0, FZ + 30.6, 24, 22, 1, DARK); // garage doors
  block(FX + 75, FZ - 10, 22, 22, 56, 0xd9604f); // hose tower
  // Fire engine parked outside, with a ladder.
  box(FX, 0, FZ + 58, 50, 16, 18, 0xc8463c);
  box(FX + 6, 16, FZ + 58, 36, 3, 6, 0xc9ccd3);
  // Park: lawn, ring path, fountain and trees.
  const PX = 880, PZ = -320;
  mark('park', PX, PZ, 120);
  disc(PX, PZ, 120, LAWN, 0.7, 32);
  disc(PX, PZ, 82, PALETTE.plaza, 0.75, 32);
  disc(PX, PZ, 70, LAWN, 0.8, 32);
  cyl(PX, 0, PZ, 22, 6, 0xc9ccd3, 16);
  disc(PX, PZ, 19, PALETTE.water, 6.2, 16);
  cyl(PX, 6, PZ, 3, 14, 0xc9ccd3, 8);
  roofs.push(paint(new ConeGeometry(7, 8, 8).rotateX(Math.PI).translate(PX, 22, PZ), 0x9fe3ff));
  const parkTrees = Math.round(10 * density);
  for (let k = 0; k < parkTrees; k++) {
    const a = (k / parkTrees) * Math.PI * 2 + 0.2;
    tree(PX + Math.cos(a) * 102, PZ + Math.sin(a) * 102, 0.75 + rand() * 0.25);
  }
  for (const a of [0.6, 2.2, 3.8, 5.4]) {
    box(PX + Math.cos(a) * 58, 0, PZ + Math.sin(a) * 58, 14, 4, 5, 0x9a6a4a, -a); // bench
    spot(PX + Math.cos(a) * 58, PZ + Math.sin(a) * 58, -a, true);
  }
  // People by the fountain.
  for (const a of [1.2, 4.4]) spot(PX + Math.cos(a) * 28, PZ + Math.sin(a) * 28, a + Math.PI / 2);
  // Office towers further north on the east street.
  mark('office', 880, -590, 40);
  mark('office', 880, -700, 33);
  block(880, -590, 60, 50, 92, PALETTE.towers[4]);
  box(880, 30, -590, 62, 8, 52, GLASS);
  block(880, -700, 50, 40, 64, PALETTE.towers[1]);

  // ---------- west district: a street of shops and homes ----------
  v = 0;
  s = 0;
  for (let z = -600; z <= 20; z += 70) {
    if (Math.abs(z + 120) < 40 || Math.abs(z + 500) < 40) continue;
    shop(s++ % 5, -790, z, Math.PI / 2);
    house(v++ % 5, -965, z, -Math.PI / 2);
  }


  // ---------- stadium (south-east): pitch, running track, stepped stands, roofs and floodlights ----------
  const STX = 905, STZ = 125;
  mark('stadium', STX, STZ, 82);
  flat(STX, STZ, 150, 104, 0xb5654a, 0.72); // running track
  flat(STX, STZ, 118, 72, 0x5fa64a, 0.78); // pitch
  flat(STX, STZ, 2, 72, WHITE, 0.86); // halfway line
  for (const sx of [-1, 1]) flat(STX + sx * 50, STZ, 18, 30, shade(0x5fa64a, 1.08), 0.82); // goal areas
  disc(STX, STZ, 10, shade(0x5fa64a, 1.12), 0.84, 16); // centre circle
  for (const sz of [-1, 1]) {
    // Long stands: a low tier and a high tier, seats in team colours, a roof canopy on top.
    box(STX, 0, STZ + sz * 60, 150, 9, 14, sz < 0 ? 0x3f6fd8 : 0xd8493f);
    box(STX, 0, STZ + sz * 72, 156, 20, 12, shade(sz < 0 ? 0x3f6fd8 : 0xd8493f, 0.85));
    if (density >= 1) box(STX, 26, STZ + sz * 70, 158, 2, 22, 0xe9edf2);
  }
  for (const sx of [-1, 1]) box(STX + sx * 83, 0, STZ, 14, 12, 92, 0x9aa3b2); // end stands
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    // Floodlight masts at the corners; the lamp heads glow at night.
    cyl(STX + sx * 84, 0, STZ + sz * 58, 1.8, 46, 0x8a919c, 6);
    sign(STX + sx * 84, 46, STZ + sz * 58, 12, 5, 4, 0xfff6d0, sx * sz > 0 ? 0.6 : -0.6);
  }
  spot(STX - 60, STZ - 98, 0, false, 0.8); // fans by the gates
  spot(STX + 55, STZ - 98, Math.PI, false, 0.8);

  // ---------- police station (north-east) with its car park ----------
  const PSX = 890, PSZ = -912;
  mark('police_station', PSX, PSZ, 58);
  block(PSX, PSZ, 92, 48, 30, 0xc8d3e2, Math.PI);
  box(PSX, 30, PSZ - 4, 36, 10, 24, 0xc8d3e2); // upper storey
  sign(PSX, 22, PSZ + 25.5, 64, 4, 1.2, 0x2d6cdf); // blue band over the door
  box(PSX, 0, PSZ + 30, 26, 14, 10, 0x2b3445); // entrance canopy
  flat(PSX, PSZ + 52, 110, 38, PALETTE.asphaltDark, 0.7); // car park, opening onto the street
  for (let k = -2; k <= 2; k++) flat(PSX + k * 20, PSZ + 52, 1.6, 26, WHITE, 0.8);
  // Two parked patrol cars (static; the moving ones are in the traffic).
  for (const k of [-1, 1]) {
    box(PSX + k * 10, 0.7, PSZ + 52, 15, 8, 28, 0xf4f6fa);
    box(PSX + k * 10, 8.7, PSZ + 54, 13, 5, 14, 0x34465e);
    sign(PSX + k * 10, 13.7, PSZ + 54, 8, 1.6, 2.4, k < 0 ? 0xff4040 : 0x4070ff);
  }
  spot(PSX - 30, PSZ + 34, 0, false, 0.7);

  // ---------- hotel tower (east): glass corners, a rooftop pool and a lit crown ----------
  const HTX = 1000, HTZ = -650;
  mark('hotel', HTX, HTZ, 32);
  walls.push(wallBlock(HTX, HTZ, 44, 34, 104, 0xe8e1d4));
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(HTX + sx * 21, 0, HTZ + sz * 16, 5, 104, 5, GLASS); // glass corners
  box(HTX, 104, HTZ, 46, 4, 36, PALETTE.parapet);
  flat(HTX + 6, HTZ, 20, 14, PALETTE.water, 108.2); // rooftop pool
  sign(HTX, 108, HTZ - 17.6, 30, 6, 1.2, 0xffd479); // crown sign
  box(HTX - 26, 0, HTZ, 14, 12, 30, 0x2b3445); // porte-cochère
  sign(HTX - 26, 12, HTZ, 15, 1.2, 31, 0xfff1c2);
  spot(HTX - 36, HTZ - 8, Math.PI / 2, false, 0.8);

  // ---------- entertainment centre (west): cinema hall, a dome and a big marquee on the outer street ----------
  const ECX = -950, ECZ = 140;
  mark('entertainment', ECX, ECZ, 70);
  block(ECX, ECZ, 66, 120, 26, 0xd7c6e8);
  if (density >= 1) {
    roofs.push(paint(new SphereGeometry(24, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(ECX + 4, 26, ECZ + 30), 0x8fd0f0)); // dome
  } else {
    cyl(ECX + 4, 26, ECZ + 30, 22, 10, 0x8fd0f0, 10, 11);
  }
  sign(ECX - 34, 14, ECZ - 18, 2, 9, 70, 0xff5fa2); // marquee over the entrance (west face)
  box(ECX - 40, 0, ECZ - 18, 12, 12, 60, 0x2b3445); // entrance canopy
  flat(ECX - 80, ECZ, 68, 140, PALETTE.plaza, 0.72); // forecourt down to the street
  for (const dz of [-40, -14, 10]) spot(ECX - 62, ECZ + dz, 0, false, 0.8);

  // ---------- airfield (far west) ----------
  const { x: AX, z: AZ, length, width: rw } = AIRFIELD;
  mark('airfield', AX, AZ, length / 2);
  flat(AX, AZ, length, rw, PALETTE.asphaltDark, 0.7);
  for (let k = -4; k <= 4; k++) flat(AX + k * 56, AZ, 26, 3, WHITE, 0.8);
  flat(AX + 160, AZ - 70, 160, 60, 0x7d8494, 0.7); // apron
  cyl(AX + 120, 0, AZ - 120, 9, 54, 0xf4f8ff, 10); // control tower
  cyl(AX + 120, 54, AZ - 120, 14, 12, GLASS, 10);
  box(AX + 210, 0, AZ - 80, 70, 26, 50, 0xb7c0cc); // hangar
  hip(AX + 210, 26, AZ - 80, 74, 12, 54, 0x8c93a3);
  // A small propeller plane on the apron: body, wings, tail.
  roofs.push(paint(new CylinderGeometry(5, 4, 44, 10).rotateZ(Math.PI / 2).translate(AX + 140, 9, AZ - 60), WHITE));
  box(AX + 142, 7, AZ - 60, 14, 2, 56, PALETTE.accents[1]);
  box(AX + 122, 9, AZ - 60, 6, 12, 2, PALETTE.accents[1]);

  // ---------- landmark: a clock tower at the heart of downtown ----------
  // (Added by World3D at the city centre so it stays clear of the downtown blocks.)

  return { walls, roofs, ground, placed, spots, signs };
}

/** The downtown landmark: a clock tower with four clock faces and a golden top. */
export function clockTower(x: number, z: number): DistrictParts {
  const walls = [wallBlock(x, z, 30, 30, 104, 0xf0e4cc)];
  const roofs: BufferGeometry[] = [];
  const add = (g: BufferGeometry, color: number) => roofs.push(paint(g, color));
  add(new BoxGeometry(36, 8, 36).translate(x, 4, z), 0xcbb58f); // plinth
  add(new BoxGeometry(34, 14, 34).translate(x, 104 + 7, z), 0xcbb58f); // clock storey
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    add(new CylinderGeometry(8, 8, 1.5, 20).rotateX(Math.PI / 2).rotateY(a).translate(x + Math.sin(a) * 17.5, 111, z + Math.cos(a) * 17.5), 0xffffff);
    add(new BoxGeometry(1.2, 6, 0.6).rotateY(a).translate(x + Math.sin(a) * 18.4, 112.5, z + Math.cos(a) * 18.4), 0x3c4660);
  }
  add(new ConeGeometry(Math.SQRT1_2 * 36, 22, 4).rotateY(Math.PI / 4).translate(x, 118 + 11, z), 0x6e9e89); // copper-green spire
  return { walls, roofs, ground: [], placed: [{ kind: 'landmark', x, z, r: 25 }], spots: [], signs: [] };
}
