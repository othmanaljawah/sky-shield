// Life in the city scene: cars driving a loop of roads around the city block, buses on the ring
// road and through the districts, citizens strolling round the dome and along the sidewalks, and
// the day/night clock. Cartoon and calm; nobody is ever in danger.
//
// Everything is instanced (one draw call per part type for all cars or all people), so a busy
// street costs a handful of draw calls on any quality level.

import {
  BoxGeometry, Color, CylinderGeometry, DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshBasicMaterial, MeshLambertMaterial,
  Quaternion, SphereGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paint } from './geometry';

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

const CAR_COLORS = [0xff6b6b, 0x4dabf7, 0xffd43b, 0x69db7c, 0xb197fc, 0xffa94d, 0xf783ac, 0x63e6be];
const BUS_COLORS = [0xffc53d, 0x4dabf7, 0x51cf66];
const FLAG_COLORS = [0x4dabf7, 0xffc53d, 0x51cf66, 0xff6b6b, 0xb197fc, 0xff922b];

/** Optional extras by quality: birds over the city (outside battles) and waving flags. */
export interface LifeExtras {
  birds: number;
  /** Pole tops for flags (x, z, pole height); empty for none. */
  flagPoles: [number, number, number][];
}
const SHIRT_COLORS = [0xff8787, 0x74c0fc, 0xffe066, 0x8ce99a, 0xd0bfff, 0xffc078, 0xfaa2c1, 0x96f2d7, 0xffffff];

interface Mover {
  path: LoopPath;
  /** Distance along the path. */
  d: number;
  speed: number;
  /** Sideways offset from the path centre (drive on the right / walk side by side). */
  side: number;
  /** Per-person bobbing phase. */
  phase: number;
}

export class CityLife {
  readonly group = new Group();
  private readonly cars: Mover[] = [];
  private readonly people: Mover[] = [];
  private readonly buses: Mover[] = [];
  /** Bus body (coloured per bus) and details (windows and wheels); absent when there are no buses. */
  private readonly busParts: InstancedMesh[] = [];
  /** Birds circling high over the city (hidden in battles, so nothing is mistaken for a threat). */
  private readonly birds: { r: number; h: number; a: number; speed: number; phase: number }[] = [];
  private birdMesh: InstancedMesh | null = null;
  private flagMesh: InstancedMesh | null = null;
  private flagPoles: [number, number, number][] = [];
  private time = 0;
  private readonly carParts: InstancedMesh[] = [];
  private readonly lights: InstancedMesh;
  private readonly bodies: InstancedMesh;
  private readonly heads: InstancedMesh;
  private readonly headlightMat = new MeshBasicMaterial({ color: 0xfff3b0 });
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly up = new Vector3(0, 1, 0);
  private readonly pos = new Vector3();
  private readonly scale = new Vector3(1, 1, 1);

  constructor(
    carCount: number, peopleCount: number, walkRadius: number, private readonly centerZ: number, rand: () => number, busCount = 0,
    extras: LifeExtras = { birds: 0, flagPoles: [] },
  ) {
    const { frontZ, sideX, backZ } = ROADS;
    const road = new LoopPath([[-sideX, frontZ], [sideX, frontZ], [sideX, backZ], [-sideX, backZ]]);
    for (let i = 0; i < carCount; i++) {
      // Half the cars drive the loop the other way round (on the other lane).
      const reverse = i % 2 === 1;
      const path = reverse ? new LoopPath([...road.points].reverse()) : road;
      this.cars.push({ path, d: (i / carCount) * path.length + rand() * 60, speed: 70 + rand() * 40, side: 10, phase: 0 });
    }
    // Citizens stroll round the dome on the paved square.
    const walk = new LoopPath(Array.from({ length: 16 }, (_, i): [number, number] => {
      const a = (i / 16) * Math.PI * 2;
      return [Math.cos(a) * walkRadius, centerZ + Math.sin(a) * walkRadius];
    }));
    // Some citizens walk the sidewalk outside the ring road instead (both ways round).
    const { width } = ROADS;
    const out = sideX + width / 2 + 6;
    const sidewalk = new LoopPath([[-out, frontZ + width / 2 + 6], [out, frontZ + width / 2 + 6], [out, backZ - width / 2 - 6], [-out, backZ - width / 2 - 6]]);
    for (let i = 0; i < peopleCount; i++) {
      const path = i % 4 === 1 ? sidewalk : i % 4 === 3 ? new LoopPath([...sidewalk.points].reverse()) : i % 3 === 0 ? new LoopPath([...walk.points].reverse()) : walk;
      this.people.push({ path, d: rand() * path.length, speed: 9 + rand() * 7, side: (rand() - 0.5) * 16, phase: rand() * 6 });
    }

    // Car parts: coloured body, white cabin, dark wheels; headlights glow at night.
    const body = new InstancedMesh(new BoxGeometry(30, 10, 16), new MeshLambertMaterial({ color: 0xffffff }), Math.max(1, carCount));
    const cabin = new InstancedMesh(new BoxGeometry(16, 8, 14).translate(-2, 9, 0), new MeshLambertMaterial({ color: 0xe8f4ff }), Math.max(1, carCount));
    const axle = (x: number) => new CylinderGeometry(4, 4, 18, 8).rotateX(Math.PI / 2).translate(x, -5, 0);
    const wheels = new InstancedMesh(mergeGeometries([axle(9), axle(-9)]), new MeshLambertMaterial({ color: 0x30343f }), Math.max(1, carCount));
    this.lights = new InstancedMesh(new BoxGeometry(2, 3, 12).translate(15.5, 1, 0), this.headlightMat, Math.max(1, carCount));
    this.carParts.push(body, cabin, wheels, this.lights);
    this.cars.forEach((_, i) => body.setColorAt(i, new Color(CAR_COLORS[i % CAR_COLORS.length])));

    // People: a rounded coloured body and a head.
    this.bodies = new InstancedMesh(new CylinderGeometry(3, 4, 10, 6).translate(0, 5, 0), new MeshLambertMaterial({ color: 0xffffff }), Math.max(1, peopleCount));
    this.heads = new InstancedMesh(new SphereGeometry(3, 8, 6).translate(0, 13, 0), new MeshLambertMaterial({ color: 0xf1c27d }), Math.max(1, peopleCount));
    this.people.forEach((_, i) => this.bodies.setColorAt(i, new Color(SHIRT_COLORS[i % SHIRT_COLORS.length])));

    // Buses: a school bus through the school street, a city bus on the ring road, another in the north.
    const routes: [number, number][][] = [
      [[-380, frontZ], [-380, 200], [380, 200], [380, frontZ]],
      [...road.points].reverse(),
      [[-380, backZ], [380, backZ], [380, -820], [-380, -820]],
    ];
    for (let i = 0; i < busCount; i++) {
      const path = new LoopPath(routes[i % routes.length]);
      this.buses.push({ path, d: rand() * path.length, speed: 50 + rand() * 10, side: 10, phase: 0 });
    }
    if (busCount > 0) {
      const busBody = new InstancedMesh(new BoxGeometry(52, 16, 18).translate(0, 2, 0), new MeshLambertMaterial({ color: 0xffffff }), busCount);
      const band = paint(new BoxGeometry(46, 5, 18.6).translate(-2, 6, 0), 0xcfeeff);
      const front = paint(new BoxGeometry(1, 6, 14).translate(26.2, 5, 0), 0xcfeeff);
      const busAxle = (x: number) => paint(new CylinderGeometry(4.5, 4.5, 19, 8).rotateX(Math.PI / 2).translate(x, -6, 0), 0x30343f);
      const busDetail = new InstancedMesh(mergeGeometries([band, front, busAxle(16), busAxle(-16)]), new MeshLambertMaterial({ vertexColors: true }), busCount);
      this.buses.forEach((_, i) => busBody.setColorAt(i, new Color(BUS_COLORS[i % BUS_COLORS.length])));
      this.busParts.push(busBody, busDetail);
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

    for (const mesh of [...this.carParts, ...this.busParts, this.bodies, this.heads, ...this.extraMeshes]) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false; // instances move around; the bounding sphere of the template would cull wrongly
      mesh.castShadow = true;
      this.group.add(mesh);
    }
    for (const p of this.carParts) p.count = carCount;
    this.bodies.count = this.heads.count = peopleCount;
    this.update(0, 0);
  }

  private get extraMeshes(): InstancedMesh[] {
    return [this.birdMesh, this.flagMesh].filter((m): m is InstancedMesh => m !== null);
  }

  /** Birds stay out of battles: nothing in the sky should look like a threat. */
  setBirdsVisible(on: boolean): void {
    if (this.birdMesh) this.birdMesh.visible = on;
  }

  /** Moves everyone; `night` (0..1) turns headlights on. */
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
    this.scale.set(1, 1, 1);
    this.flagPoles.forEach(([x, z, h], i) => {
      this.pos.set(x, h - 6, z);
      this.q.setFromAxisAngle(this.up, 0.6 + Math.sin(this.time * 2.2 + i * 1.7) * 0.35);
      this.scale.set(1 + Math.sin(this.time * 4.1 + i) * 0.06, 1, 1);
      this.m.compose(this.pos, this.q, this.scale);
      this.flagMesh!.setMatrixAt(i, this.m);
    });
    this.scale.set(1, 1, 1);
    this.cars.forEach((c, i) => {
      c.d += c.speed * dt;
      const p = c.path.at(c.d);
      // Right-hand traffic: offset to the right of the direction of travel.
      this.pos.set(p.x + Math.sin(p.heading) * c.side, 9, p.z + Math.cos(p.heading) * c.side);
      this.q.setFromAxisAngle(this.up, p.heading);
      this.m.compose(this.pos, this.q, this.scale);
      for (const part of this.carParts) part.setMatrixAt(i, this.m);
    });
    this.buses.forEach((b, i) => {
      b.d += b.speed * dt;
      const p = b.path.at(b.d);
      this.pos.set(p.x + Math.sin(p.heading) * b.side, 11, p.z + Math.cos(p.heading) * b.side);
      this.q.setFromAxisAngle(this.up, p.heading);
      this.m.compose(this.pos, this.q, this.scale);
      for (const part of this.busParts) part.setMatrixAt(i, this.m);
    });
    this.people.forEach((h, i) => {
      h.d += h.speed * dt;
      h.phase += dt * 9;
      const p = h.path.at(h.d);
      this.pos.set(p.x + Math.sin(p.heading) * h.side, 2 + Math.abs(Math.sin(h.phase)) * 1.5, p.z + Math.cos(p.heading) * h.side);
      this.q.setFromAxisAngle(this.up, p.heading);
      this.m.compose(this.pos, this.q, this.scale);
      this.bodies.setMatrixAt(i, this.m);
      this.heads.setMatrixAt(i, this.m);
    });
    for (const mesh of [...this.carParts, ...this.busParts, this.bodies, this.heads, ...this.extraMeshes]) mesh.instanceMatrix.needsUpdate = true;
    this.lights.visible = night > 0.25;
  }

  dispose(): void {
    for (const mesh of [...this.carParts, ...this.busParts, this.bodies, this.heads, ...this.extraMeshes]) {
      mesh.geometry.dispose();
      (mesh.material as MeshLambertMaterial).dispose();
      mesh.dispose();
    }
  }
}
