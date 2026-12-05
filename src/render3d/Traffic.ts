// Traffic rules for the living city: routes over the street network, traffic lights at the
// junctions, and how each vehicle speeds up, keeps its distance and stops at a red light.
// Pure maths (no three.js objects), so it is unit-tested directly.

import { LoopPath, ROADS } from './CityLife';
import type { VehicleKind } from './Vehicles';
import { VEHICLES } from './Vehicles';

/** District streets (CityDistricts draws them). */
export const STREETS = { south: 200, north: -820, east: 1080, sideA: -120, sideB: -500, cross: 380 };

/** Lane offset from the road centre line (right-hand traffic). */
export const LANE = 7;

/**
 * Rounds the corners of a closed polyline so vehicles turn in an arc instead of snapping round.
 * Each corner becomes a few points on a circle of radius `r` (smaller on short legs).
 */
export function roundCorners(points: [number, number][], r = 18, steps = 4): [number, number][] {
  const out: [number, number][] = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const [px, pz] = points[(i - 1 + n) % n];
    const [cx, cz] = points[i];
    const [nx, nz] = points[(i + 1) % n];
    const inLen = Math.hypot(cx - px, cz - pz);
    const outLen = Math.hypot(nx - cx, nz - cz);
    const rr = Math.min(r, inLen / 2.2, outLen / 2.2);
    const ax = cx + ((px - cx) / inLen) * rr, az = cz + ((pz - cz) / inLen) * rr;
    const bx = cx + ((nx - cx) / outLen) * rr, bz = cz + ((nz - cz) / outLen) * rr;
    // Quadratic curve from a through the corner to b (close to a circular arc for right angles).
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const u = 1 - t;
      out.push([u * u * ax + 2 * u * t * cx + t * t * bx, u * u * az + 2 * u * t * cz + t * t * bz]);
    }
  }
  return out;
}

/** Closed routes over the street network (each is driven both ways round). */
export function trafficRoutes(): [number, number][][] {
  const { frontZ, backZ, sideX } = ROADS;
  const { south, north, east, sideA, sideB, cross } = STREETS;
  return [
    // The ring road round the city.
    [[-sideX, frontZ], [sideX, frontZ], [sideX, backZ], [-sideX, backZ]],
    // South district: out along one side street, along the school street, back by the other.
    [[-cross, frontZ], [-cross, south], [cross, south], [cross, frontZ]],
    // North district: the hospital and mall street.
    [[-cross, backZ], [cross, backZ], [cross, north], [-cross, north]],
    // East and west: out to the outer street and back.
    [[sideX, sideA], [east, sideA], [east, sideB], [sideX, sideB]],
    [[-sideX, sideB], [-east, sideB], [-east, sideA], [-sideX, sideA]],
    // A long loop: ring road east side, the east outer street, round the back.
    [[-cross, frontZ], [sideX, frontZ], [sideX, sideA], [east, sideA], [east, sideB], [sideX, sideB], [sideX, backZ], [-cross, backZ]],
  ];
}

export type Axis = 'x' | 'z';
export type Signal = 'green' | 'yellow' | 'red';

/** One light cycle (seconds): east-west green, yellow, all red, north-south green, yellow, all red, then a walk phase. */
export const CYCLE = { green: 7, yellow: 2, clear: 1, walk: 4 };
export const CYCLE_LENGTH = 2 * (CYCLE.green + CYCLE.yellow + CYCLE.clear) + CYCLE.walk;

export interface Junction {
  x: number;
  z: number;
  /** Start of this junction's cycle, so neighbouring lights don't all change together. */
  offset: number;
  /** Half the size of the box vehicles stop in front of. */
  half: number;
}

/** Junctions with traffic lights, where side streets meet the ring road and the district streets. */
export function junctions(): Junction[] {
  const { frontZ, backZ, sideX, width } = ROADS;
  const { south, north, east, sideA, sideB, cross } = STREETS;
  const out: Junction[] = [];
  const add = (x: number, z: number, half = width / 2) => out.push({ x, z, half, offset: (out.length * 5.3) % CYCLE_LENGTH });
  for (const x of [-cross, cross]) { add(x, frontZ); add(x, backZ); add(x, south, 15); add(x, north, 15); }
  for (const x of [-sideX, sideX]) { add(x, sideA); add(x, sideB); }
  for (const x of [-east, east]) { add(x, sideA, 14); add(x, sideB, 14); }
  return out;
}

/** The light a vehicle travelling along `axis` sees at a junction at time t. */
export function signalAt(j: Junction, axis: Axis, t: number): Signal {
  const p = (((t - j.offset) % CYCLE_LENGTH) + CYCLE_LENGTH) % CYCLE_LENGTH;
  const leg = CYCLE.green + CYCLE.yellow + CYCLE.clear;
  const mine = axis === 'x' ? p : p - leg;
  if (mine >= 0 && mine < CYCLE.green) return 'green';
  if (mine >= CYCLE.green && mine < CYCLE.green + CYCLE.yellow) return 'yellow';
  return 'red';
}

/** Pedestrians may cross during the walk phase at the end of the cycle (every vehicle has red). */
export function walkPhase(j: Junction, t: number): boolean {
  const p = (((t - j.offset) % CYCLE_LENGTH) + CYCLE_LENGTH) % CYCLE_LENGTH;
  return p >= CYCLE_LENGTH - CYCLE.walk;
}

export interface Vehicle {
  kind: VehicleKind;
  path: LoopPath;
  d: number;
  speed: number;
  cruise: number;
  /** World position and heading after the last step (lane offset applied). */
  x: number;
  z: number;
  heading: number;
}

const ACCEL = 45;
const BRAKE = 140;
/** Free space kept to the vehicle ahead. */
const GAP = 8;

/** Where a vehicle is on its path (lane offset to the right of travel). */
export function place(v: Vehicle): void {
  const p = v.path.at(v.d);
  v.x = p.x + Math.sin(p.heading) * LANE;
  v.z = p.z + Math.cos(p.heading) * LANE;
  v.heading = p.heading;
}

/** Look-ahead along a vehicle's own route: step and reach (world units). */
const SAMPLE = 5;
const LOOK = 120;
/** A vehicle closer than this to a point of my route ahead is in my way. */
const IN_WAY = 6.5;

/** Points of a vehicle's lane ahead of it (following its route through corners). */
function laneAhead(v: Vehicle): [number, number][] {
  const pts: [number, number][] = [];
  for (let s = SAMPLE; s <= LOOK; s += SAMPLE) {
    const p = v.path.at(v.d + s);
    pts.push([p.x + Math.sin(p.heading) * LANE, p.z + Math.cos(p.heading) * LANE]);
  }
  return pts;
}

/** How far along my route another vehicle sits in my way (Infinity when it isn't). */
function inMyWay(v: Vehicle, ahead: [number, number][], o: Vehicle): number {
  // No filter by heading: oncoming traffic keeps to its own lane (too far from my lane points),
  // and a car turning across or into my lane is in my way, whichever way it came from.
  if (Math.abs(o.x - v.x) > LOOK + 30 || Math.abs(o.z - v.z) > LOOK + 30) return Infinity;
  for (let k = 0; k < ahead.length; k++) {
    if (Math.hypot(ahead[k][0] - o.x, ahead[k][1] - o.z) < IN_WAY) return (k + 1) * SAMPLE;
  }
  return Infinity;
}

/**
 * Speed each vehicle may have now: its cruise speed, or less to keep its distance to whatever is
 * ahead on its route (also through corners and merges) or to stop at a light that isn't green.
 */
export function targetSpeeds(all: Vehicle[], lights: Junction[], t: number): number[] {
  const lanes = all.map(laneAhead);
  const way = all.map((v, i) => all.map((o, j) => (i === j ? Infinity : inMyWay(v, lanes[i], o))));
  return all.map((v, i) => {
    let limit = v.cruise;
    const len = VEHICLES[v.kind].length;
    all.forEach((o, j) => {
      const d = way[i][j];
      if (!Number.isFinite(d)) return;
      // Two vehicles each in the other's way (paths meeting at a merge): the one that is further
      // into the merge goes, the other waits (ties: the first one listed goes).
      const back = way[j][i];
      if (Number.isFinite(back) && (d > back || (d === back && i < j))) return;
      const gap = d - (len + VEHICLES[o.kind].length) / 2 - GAP;
      limit = Math.min(limit, gap <= 0 ? 0 : Math.min(o.speed + gap * 1.2, gap * 2.5));
    });
    // Stop at the line when the light ahead is not green (go on through yellow if too close to stop).
    const fx = Math.cos(v.heading), fz = -Math.sin(v.heading);
    const axis: Axis = Math.abs(fx) > Math.abs(fz) ? 'x' : 'z';
    for (const j of lights) {
      const dx = j.x - v.x, dz = j.z - v.z;
      const ahead = dx * fx + dz * fz;
      const side = Math.abs(dx * fz - dz * fx);
      if (side > j.half + 4) continue;
      const toLine = ahead - j.half - 4 - len / 2;
      if (toLine < -2 || toLine > 90) continue;
      const s = signalAt(j, axis, t);
      if (s === 'green') continue;
      if (s === 'yellow' && toLine < (v.speed * v.speed) / (2 * BRAKE) + 2) continue;
      limit = Math.min(limit, Math.max(0, toLine) * 2);
    }
    return Math.max(0, limit);
  });
}

/** Moves every vehicle one step: speed eases toward its target, never through the car ahead. */
export function stepTraffic(all: Vehicle[], lights: Junction[], t: number, dt: number): void {
  const targets = targetSpeeds(all, lights, t);
  all.forEach((v, i) => {
    const want = targets[i];
    v.speed = want > v.speed ? Math.min(want, v.speed + ACCEL * dt) : Math.max(want, v.speed - BRAKE * dt);
    v.d += v.speed * dt;
    place(v);
  });
}

/** Builds the vehicles: kinds spread over the routes, both directions, spaced along each route. */
export function makeTraffic(kinds: VehicleKind[], rand: () => number): Vehicle[] {
  const routes = trafficRoutes().map((r) => roundCorners(r));
  const paths = routes.flatMap((r) => [new LoopPath(r), new LoopPath([...r].reverse())]);
  const perPath = new Map<LoopPath, number>();
  const placedSoFar: Vehicle[] = [];
  return kinds.map((kind, i) => {
    // The ring road gets the most traffic; the rest is spread over the district loops.
    const path = i % 3 === 0 ? paths[i % 2] : paths[2 + (i % (paths.length - 2))];
    const k = perPath.get(path) ?? 0;
    perPath.set(path, k + 1);
    const spec = VEHICLES[kind];
    const cruise = spec.speed[0] + rand() * (spec.speed[1] - spec.speed[0]);
    const v: Vehicle = { kind, path, d: k * 170 + rand() * 40, speed: cruise, cruise, x: 0, z: 0, heading: 0 };
    place(v);
    // Routes share streets: move along until clear of every vehicle already placed.
    const clear = () => placedSoFar.every((o) => Math.hypot(o.x - v.x, o.z - v.z) > (spec.length + VEHICLES[o.kind].length) / 2 + GAP + 4);
    for (let tries = 0; tries < 400 && !clear(); tries++) { v.d += 12; place(v); }
    placedSoFar.push(v);
    return v;
  });
}
