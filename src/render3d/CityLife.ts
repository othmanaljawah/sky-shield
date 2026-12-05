// Life in the city scene: traffic of many vehicle types on the street network (Traffic.ts) with
// working traffic lights, citizens strolling, crossing at zebras, waiting at bus stops and sitting
// in the park, and the day/night clock. Cartoon and calm; nobody is ever in danger.
//
// Everything is instanced (one draw call per vehicle type for all its vehicles, two for all
// people), so a busy street costs a handful of draw calls on any quality level.

import {
  BoxGeometry, Color, CylinderGeometry, DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshBasicMaterial, MeshLambertMaterial,
  Quaternion, SphereGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paint } from './geometry';
import { PALETTE } from './palette';
import { CYCLE, type Junction, junctions, makeTraffic, signalAt, type Signal, stepTraffic, type Vehicle, walkPhase } from './Traffic';
import { VEHICLES, type VehicleKind, vehicleGeometry, vehicleMaterial } from './Vehicles';

/** One full day and night, in seconds. */
export const DAY_CYCLE_SECONDS = 150;

/**
 * How dark it is at a time of day: 0 = full day, 1 = full night.
 * Half of the cycle is day, then dusk, night and dawn, with smooth changes.
 */
export function nightAmount(timeSeconds: number): number {
  const p = (((timeSeconds % DAY_CYCLE_SECONDS) + DAY_CYCLE_SECONDS) % DAY_CYCLE_SECONDS) / DAY_CYCLE_SECONDS;
  const smooth = (x: number) => x * x * (3 - 2 * x);
  if (p < 0.5) return 0;
  if (p < 0.62) return smooth((p - 0.5) / 0.12);
  if (p < 0.88) return 1;
  return 1 - smooth((p - 0.88) / 0.12);
}

/** A closed path of straight segments on the ground (x, z) with a total length. */
export class LoopPath {
  readonly length: number;
  private readonly cumulative: number[] = [0];

  constructor(readonly points: [number, number][]) {
    let total = 0;
    for (let i = 0; i < points.length; i++) {
      const [ax, az] = points[i];
      const [bx, bz] = points[(i + 1) % points.length];
      total += Math.hypot(bx - ax, bz - az);
      this.cumulative.push(total);
    }
    this.length = total;
  }

  /** Position and heading (radians around +y; 0 = facing +x) at a distance along the loop. */
  at(distance: number): { x: number; z: number; heading: number } {
    const d = ((distance % this.length) + this.length) % this.length;
    let i = 0;
    while (i < this.points.length - 1 && this.cumulative[i + 1] < d) i++;
    const [ax, az] = this.points[i];
    const [bx, bz] = this.points[(i + 1) % this.points.length];
    const seg = this.cumulative[i + 1] - this.cumulative[i];
    const k = seg > 0 ? (d - this.cumulative[i]) / seg : 0;
    return { x: ax + (bx - ax) * k, z: az + (bz - az) * k, heading: Math.atan2(-(bz - az), bx - ax) };
  }
}

/** Road layout around the city block (world units; the city centre is at z = -300). */
export const ROADS = {
  /** The front road (drawn by World3D's ground). */
  frontZ: 20,
  sideX: 680,
  backZ: -640,
  width: 44,
};

const CAR_COLORS = PALETTE.cars;
const BUS_COLORS = PALETTE.buses;
const FLAG_COLORS = [0x4dabf7, 0xffc53d, 0x51cf66, 0xff6b6b, 0xb197fc, 0xff922b];
const SIGNAL_COLORS: Record<Signal, number> = { red: 0xff3b30, yellow: 0xffc400, green: 0x34d058 };

/** Places where citizens stand or sit still (bus stops, park benches, cafe terraces). */
export interface Spot {
  x: number;
  z: number;
  /** Facing (radians around +y). */
  ry: number;
  sit: boolean;
}

/** Optional extras by quality: birds over the city (outside battles), waving flags, vehicle types and hangout spots. */
export interface LifeExtras {
  birds: number;
  /** Pole tops for flags (x, z, pole height); empty for none. */
  flagPoles: [number, number, number][];
  /** Vehicle types used for the cars (repeated in order); buses are added separately. */
  vehicleKinds?: VehicleKind[];
  /** Spots where some citizens wait or sit. */
  spots?: Spot[];
}
const SHIRT_COLORS = [0xff8787, 0x74c0fc, 0xffe066, 0x8ce99a, 0xd0bfff, 0xffc078, 0xfaa2c1, 0x96f2d7, 0xffffff, 0x5c7cfa, 0x868e96];
const SKIN_TONES = [0xf6d2b0, 0xe9b98f, 0xd39b6e, 0xb27a4f, 0x8d5a3a, 0x6b4129];
const LOW_KINDS: VehicleKind[] = ['sedan', 'suv', 'van', 'sedan', 'compact'];

interface Walker {
  path: LoopPath;
  /** Distance along the path. */
  d: number;
  speed: number;
  /** Sideways offset from the path centre (walk side by side). */
  side: number;
  /** Per-person bobbing phase. */
  phase: number;
  /** Body size (children are smaller). */
  size: number;
}

/** A citizen crossing a street at a zebra crossing, only in the walk phase of the lights. */
interface Crosser {
  junction: Junction;
  /** Kerb on each side of the road. */
  a: [number, number];
  b: [number, number];
  /** 0 = at kerb a, 1 = at kerb b; in between while crossing. */
  t: number;
  dir: 1 | -1;
  wait: number;
  size: number;
}

export class CityLife {
  readonly group = new Group();
  readonly vehicles: Vehicle[];
  private readonly people: Walker[] = [];
  private readonly crossers: Crosser[] = [];
  private readonly idle: (Spot & { size: number; phase: number })[] = [];
  /** One instanced mesh per vehicle type; index of each vehicle inside its mesh. */
  private readonly vehicleMeshes = new Map<VehicleKind, InstancedMesh>();
  private readonly slot: number[] = [];
  private readonly vehicleMat = vehicleMaterial();
  private readonly lights: Junction[];
  private readonly lamps: InstancedMesh | null = null;
  private readonly poles: InstancedMesh | null = null;
  /** Birds circling high over the city (hidden in battles, so nothing is mistaken for a threat). */
  private readonly birds: { r: number; h: number; a: number; speed: number; phase: number }[] = [];
  private birdMesh: InstancedMesh | null = null;
  private flagMesh: InstancedMesh | null = null;
  private flagPoles: [number, number, number][] = [];
  private time = 0;
  private readonly bodies: InstancedMesh;
  private readonly heads: InstancedMesh;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly up = new Vector3(0, 1, 0);
  private readonly pos = new Vector3();
  private readonly scale = new Vector3(1, 1, 1);
  private readonly color = new Color();

  constructor(
    carCount: number, peopleCount: number, walkRadius: number, private readonly centerZ: number, rand: () => number, busCount = 0,
    extras: LifeExtras = { birds: 0, flagPoles: [] },
  ) {
    const { frontZ, sideX, backZ, width } = ROADS;
    // ---------- traffic ----------
    const kinds = extras.vehicleKinds?.length ? extras.vehicleKinds : LOW_KINDS;
    const list: VehicleKind[] = [...Array.from({ length: carCount }, (_, i) => kinds[i % kinds.length]), ...Array.from({ length: busCount }, (): VehicleKind => 'bus')];
    this.vehicles = makeTraffic(list, rand);
    const counts = new Map<VehicleKind, number>();
    for (const v of this.vehicles) {
      const n = counts.get(v.kind) ?? 0;
      this.slot.push(n);
      counts.set(v.kind, n + 1);
    }
    let painted = 0;
    let buses = 0;
    for (const [kind, n] of counts) {
      const mesh = new InstancedMesh(vehicleGeometry(kind), this.vehicleMat.material, n);
      for (let i = 0; i < n; i++) {
        const c = kind === 'bus' ? BUS_COLORS[buses++ % BUS_COLORS.length] : VEHICLES[kind].painted ? CAR_COLORS[painted++ % CAR_COLORS.length] : 0xffffff;
        mesh.setColorAt(i, this.color.setHex(c));
      }
      this.vehicleMeshes.set(kind, mesh);
    }
    // Traffic lights: one pole at a corner of each junction, with a lamp for each direction.
    this.lights = carCount + busCount > 0 ? junctions() : [];
    if (this.lights.length) {
      const pole = mergeGeometries([
        paint(new CylinderGeometry(1.2, 1.6, 30, 6).translate(0, 15, 0), 0x4a5160),
        paint(new BoxGeometry(5, 10, 5).translate(0, 32, 0), 0x2b2f38),
      ]);
      this.poles = new InstancedMesh(pole, new MeshLambertMaterial({ vertexColors: true }), this.lights.length);
      this.lamps = new InstancedMesh(new BoxGeometry(3.4, 3.4, 3.4), new MeshBasicMaterial({ color: 0xffffff }), this.lights.length * 2);
      this.lights.forEach((j, i) => {
        const px = j.x + j.half + 5, pz = j.z + j.half + 5;
        this.m.makeTranslation(px, 0, pz);
        this.poles!.setMatrixAt(i, this.m);
        // The lamp on the west face shows the east-west light; the one on the south face, north-south.
        this.m.makeTranslation(px - 3.4, 33, pz);
        this.lamps!.setMatrixAt(i * 2, this.m);
        this.m.makeTranslation(px, 33, pz - 3.4);
        this.lamps!.setMatrixAt(i * 2 + 1, this.m);
      });
    }

    // ---------- citizens ----------
    // Citizens stroll round the dome on the paved square.
    const walk = new LoopPath(Array.from({ length: 16 }, (_, i): [number, number] => {
      const a = (i / 16) * Math.PI * 2;
      return [Math.cos(a) * walkRadius, centerZ + Math.sin(a) * walkRadius];
    }));
    // Some citizens walk the sidewalk outside the ring road instead (both ways round).
    const out = sideX + width / 2 + 6;
    const sidewalk = new LoopPath([[-out, frontZ + width / 2 + 6], [out, frontZ + width / 2 + 6], [out, backZ - width / 2 - 6], [-out, backZ - width / 2 - 6]]);
    for (let i = 0; i < peopleCount; i++) {
      const path = i % 4 === 1 ? sidewalk : i % 4 === 3 ? new LoopPath([...sidewalk.points].reverse()) : i % 3 === 0 ? new LoopPath([...walk.points].reverse()) : walk;
      this.people.push({ path, d: rand() * path.length, speed: 9 + rand() * 7, side: (rand() - 0.5) * 16, phase: rand() * 6, size: i % 7 === 5 ? 0.72 : 0.92 + rand() * 0.16 });
    }
    // A few citizens cross at the zebra crossings where side streets meet the ring road.
    const zebras = this.lights.filter((j) => j.half === width / 2);
    const crosserCount = this.lights.length ? Math.max(2, Math.round(peopleCount / 5)) : 0;
    for (let i = 0; i < crosserCount; i++) {
      const j = zebras[i % zebras.length];
      // Crossings run across the ring road: along z on the front and back roads, along x on the sides.
      const alongZ = Math.abs(Math.abs(j.x) - sideX) > 1;
      const reach = j.half + 7;
      const off = (i % 2 ? 1 : -1) * (3 + rand() * 6);
      const a: [number, number] = alongZ ? [j.x + off, j.z - reach] : [j.x - reach, j.z + off];
      const b: [number, number] = alongZ ? [j.x + off, j.z + reach] : [j.x + reach, j.z + off];
      this.crossers.push({ junction: j, a, b, t: i % 2, dir: i % 2 ? -1 : 1, wait: rand() * 4, size: 0.9 + rand() * 0.15 });
    }
    // Citizens waiting at bus stops and sitting on benches.
    for (const s of extras.spots ?? []) this.idle.push({ ...s, size: 0.9 + rand() * 0.15, phase: rand() * 6 });

    const total = this.people.length + this.crossers.length + this.idle.length;
    this.bodies = new InstancedMesh(new CylinderGeometry(3, 4, 10, 6).translate(0, 5, 0), new MeshLambertMaterial({ color: 0xffffff }), Math.max(1, total));
    this.heads = new InstancedMesh(new SphereGeometry(3, 8, 6).translate(0, 13, 0), new MeshLambertMaterial({ color: 0xffffff }), Math.max(1, total));
    for (let i = 0; i < total; i++) {
      this.bodies.setColorAt(i, this.color.setHex(SHIRT_COLORS[i % SHIRT_COLORS.length]));
      this.heads.setColorAt(i, this.color.setHex(SKIN_TONES[(i * 5) % SKIN_TONES.length]));
    }

    // Birds: a simple V of two thin wings, flapping as they circle.
    for (let i = 0; i < extras.birds; i++) {
      this.birds.push({ r: 450 + rand() * 600, h: 230 + rand() * 80, a: rand() * Math.PI * 2, speed: (0.12 + rand() * 0.08) * (i % 2 ? 1 : -1), phase: rand() * 6 });
    }
    if (extras.birds > 0) {
      const wing = (side: number) => new BoxGeometry(14, 1.2, 4).translate(7, 0, 0).rotateZ(side * 0.35).scale(side, 1, 1);
      this.birdMesh = new InstancedMesh(mergeGeometries([wing(1), wing(-1)]), new MeshLambertMaterial({ color: 0x3c4660 }), extras.birds);
    }
    // Flags: a plain coloured cloth on each pole, waving in the wind.
    this.flagPoles = extras.flagPoles;
    if (this.flagPoles.length) {
      this.flagMesh = new InstancedMesh(new BoxGeometry(16, 10, 0.8).translate(8, 0, 0), new MeshLambertMaterial({ color: 0xffffff }), this.flagPoles.length);
      this.flagPoles.forEach((_, i) => this.flagMesh!.setColorAt(i, new Color(FLAG_COLORS[i % FLAG_COLORS.length])));
    }

    for (const mesh of this.movingMeshes) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false; // instances move around; the bounding sphere of the template would cull wrongly
      mesh.castShadow = true;
      this.group.add(mesh);
    }
    for (const mesh of [this.poles, this.lamps]) {
      if (!mesh) continue;
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
    if (this.lamps) this.lamps.instanceMatrix.needsUpdate = true;
    this.update(0, 0);
  }

  private get movingMeshes(): InstancedMesh[] {
    return [...this.vehicleMeshes.values(), this.bodies, this.heads, this.birdMesh, this.flagMesh].filter((m): m is InstancedMesh => m !== null);
  }

  /** Birds stay out of battles: nothing in the sky should look like a threat. */
  setBirdsVisible(on: boolean): void {
    if (this.birdMesh) this.birdMesh.visible = on;
  }

  /** Moves everyone; `night` (0..1) turns head-, tail- and roof lights on. */
  update(dt: number, night: number): void {
    this.time += dt;
    this.birds.forEach((b, i) => {
      b.a += b.speed * dt;
      this.pos.set(Math.cos(b.a) * b.r, b.h + Math.sin(this.time * 0.7 + b.phase) * 8, this.centerZ + Math.sin(b.a) * b.r);
      // Facing along the circle; wings flap by squashing the V.
      this.q.setFromAxisAngle(this.up, -b.a + (b.speed > 0 ? 0 : Math.PI));
      this.scale.set(1, 0.4 + Math.abs(Math.sin(this.time * 6 + b.phase)) * 1.6, 1);
      this.m.compose(this.pos, this.q, this.scale);
      this.birdMesh!.setMatrixAt(i, this.m);
    });
    this.flagPoles.forEach(([x, z, h], i) => {
      this.pos.set(x, h - 6, z);
      this.q.setFromAxisAngle(this.up, 0.6 + Math.sin(this.time * 2.2 + i * 1.7) * 0.35);
      this.scale.set(1 + Math.sin(this.time * 4.1 + i) * 0.06, 1, 1);
      this.m.compose(this.pos, this.q, this.scale);
      this.flagMesh!.setMatrixAt(i, this.m);
    });
    this.scale.set(1, 1, 1);

    // Traffic: lights, spacing and stops (Traffic.ts), then the instance matrices.
    stepTraffic(this.vehicles, this.lights, this.time, Math.min(dt, 0.1));
    this.vehicles.forEach((v, i) => {
      this.pos.set(v.x, 0.7, v.z);
      this.q.setFromAxisAngle(this.up, v.heading);
      this.m.compose(this.pos, this.q, this.scale);
      this.vehicleMeshes.get(v.kind)!.setMatrixAt(this.slot[i], this.m);
    });
    if (this.lamps) {
      this.lights.forEach((j, i) => {
        this.lamps!.setColorAt(i * 2, this.color.setHex(SIGNAL_COLORS[signalAt(j, 'x', this.time)]));
        this.lamps!.setColorAt(i * 2 + 1, this.color.setHex(SIGNAL_COLORS[signalAt(j, 'z', this.time)]));
      });
      if (this.lamps.instanceColor) this.lamps.instanceColor.needsUpdate = true;
    }
    this.vehicleMat.setNight(night);

    // Citizens: strollers, crossers, then those waiting or sitting.
    let k = 0;
    for (const h of this.people) {
      h.d += h.speed * dt;
      h.phase += dt * 9;
      const p = h.path.at(h.d);
      this.person(k++, p.x + Math.sin(p.heading) * h.side, 2 + Math.abs(Math.sin(h.phase)) * 1.5, p.z + Math.cos(p.heading) * h.side, p.heading, h.size);
    }
    for (const c of this.crossers) {
      const moving = c.t > 0 && c.t < 1;
      if (!moving) {
        c.wait -= dt;
        // Step off the kerb only at the start of the walk phase, so nobody is caught mid-road.
        if (c.wait <= 0 && walkPhase(c.junction, this.time) && walkPhase(c.junction, this.time - 0.6) === false) c.t += c.dir * 0.001;
      } else {
        const len = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]);
        c.t = Math.min(1, Math.max(0, c.t + (c.dir * dt * len) / (CYCLE.walk - 0.6) / len));
        if (c.t <= 0 || c.t >= 1) { c.dir = c.t >= 1 ? -1 : 1; c.wait = 2 + (c.size * 37) % 6; }
      }
      const x = c.a[0] + (c.b[0] - c.a[0]) * c.t, z = c.a[1] + (c.b[1] - c.a[1]) * c.t;
      const heading = Math.atan2(-(c.b[1] - c.a[1]) * c.dir, (c.b[0] - c.a[0]) * c.dir);
      this.person(k++, x, moving ? 2 + Math.abs(Math.sin(this.time * 9 + c.size * 10)) * 1.5 : 2, z, heading, c.size);
    }
    for (const s of this.idle) {
      // A small shift of weight or a turn of the head now and then.
      const sway = Math.sin(this.time * 0.8 + s.phase) * 0.15;
      this.person(k++, s.x, s.sit ? 3 : 2, s.z, s.ry + sway, s.size * (s.sit ? 0.78 : 1));
    }
    for (const mesh of this.movingMeshes) mesh.instanceMatrix.needsUpdate = true;
    this.bodies.count = this.heads.count = k;
  }

  private person(i: number, x: number, y: number, z: number, heading: number, size: number): void {
    this.pos.set(x, y, z);
    this.q.setFromAxisAngle(this.up, heading);
    this.scale.setScalar(size);
    this.m.compose(this.pos, this.q, this.scale);
    this.bodies.setMatrixAt(i, this.m);
    this.heads.setMatrixAt(i, this.m);
    this.scale.setScalar(1);
  }

  dispose(): void {
    for (const mesh of [...this.movingMeshes, this.poles, this.lamps]) {
      if (!mesh) continue;
      mesh.geometry.dispose();
      if (mesh.material !== this.vehicleMat.material) (mesh.material as MeshLambertMaterial).dispose();
      mesh.dispose();
    }
    this.vehicleMat.material.dispose();
  }
}
