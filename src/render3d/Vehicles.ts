// Vehicle models for city traffic: original, toy-like cars, vans, trucks and service vehicles.
//
// Each type is one merged geometry with vertex colours plus two extra attributes:
//  - `tint` (0/1): parts that take the per-car paint colour (instanceColor); glass, tyres, lights
//    and fixed liveries (taxi, police, ambulance, fire engine) keep their own colour;
//  - `glow` (0..1): head-, tail- and roof lights, which shine at night (uNight).
// One shared material draws every type, so each type costs one draw call for all its cars.
// Models stand on the ground (y = 0) and face +x; lengths are in world units (a sedan is 30).

import { BoxGeometry, BufferAttribute, type BufferGeometry, CylinderGeometry, MeshLambertMaterial, PlaneGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paint } from './geometry';

export type VehicleKind =
  | 'sedan' | 'compact' | 'suv' | 'sports' | 'pickup' | 'van' | 'taxi' | 'delivery' | 'police' | 'ambulance' | 'fire' | 'bus';

export interface VehicleSpec {
  /** Bumper to bumper, for spacing in traffic. */
  length: number;
  /** Cruising speed range (world units per second). */
  speed: [number, number];
  /** Takes a paint colour per car (otherwise a fixed livery). */
  painted: boolean;
}

export const VEHICLES: Record<VehicleKind, VehicleSpec> = {
  sedan: { length: 30, speed: [70, 100], painted: true },
  compact: { length: 25, speed: [65, 90], painted: true },
  suv: { length: 32, speed: [65, 95], painted: true },
  sports: { length: 31, speed: [90, 120], painted: true },
  pickup: { length: 34, speed: [65, 90], painted: true },
  van: { length: 34, speed: [60, 80], painted: true },
  taxi: { length: 30, speed: [70, 95], painted: false },
  delivery: { length: 46, speed: [50, 70], painted: false },
  police: { length: 31, speed: [75, 100], painted: false },
  ambulance: { length: 38, speed: [70, 90], painted: false },
  fire: { length: 52, speed: [55, 70], painted: false },
  bus: { length: 54, speed: [50, 60], painted: true },
};

const GLASS = 0x34465e;
const TYRE = 0x262a33;
const TRIM = 0xd9dde4;
const HEAD = 0xfff4c8;
const TAIL = 0xff3b3b;
const WHITE = 0xf6f7f9;

/** Marks every vertex of a part: takes the paint colour or not, and how strongly it glows at night. */
function tag(g: BufferGeometry, tint: number, glow: number): BufferGeometry {
  const n = g.getAttribute('position').count;
  g.setAttribute('tint', new BufferAttribute(new Float32Array(n).fill(tint), 1));
  g.setAttribute('glow', new BufferAttribute(new Float32Array(n).fill(glow), 1));
  return g;
}

class Builder {
  readonly parts: BufferGeometry[] = [];
  /** Painted (tinted) box: x = centre along the car, y = bottom. */
  body(x: number, y: number, l: number, h: number, w: number, color = WHITE, tint = 1): void {
    this.parts.push(tag(paint(new BoxGeometry(l, h, w).translate(x, y + h / 2, 0), color), tint, 0));
  }
  fixed(x: number, y: number, l: number, h: number, w: number, color: number, glow = 0, z = 0): void {
    this.parts.push(tag(paint(new BoxGeometry(l, h, w).translate(x, y + h / 2, z), color), 0, glow));
  }
  /** Two axles with tyres sticking out on both sides (cheaper than four wheels). */
  wheels(xs: number[], r: number, w: number): void {
    for (const x of xs) this.parts.push(tag(paint(new CylinderGeometry(r, r, w + 2, 6).rotateX(Math.PI / 2).translate(x, r, 0), TYRE), 0, 0));
  }
  /** Flat light faces just in front of (dir 1) or behind (dir -1) the body, one each side. */
  lights(x: number, y: number, w: number, dir: 1 | -1, color: number, size = 3): void {
    for (const s of [-1, 1]) {
      const g = new PlaneGeometry(size, size * 0.8).rotateY(dir * Math.PI / 2).translate(x + dir * 0.3, y, s * (w / 2 - size / 2 - 1));
      this.parts.push(tag(paint(g, color), 0, 1));
    }
  }
  build(): BufferGeometry {
    const g = mergeGeometries(this.parts);
    for (const p of this.parts) p.dispose();
    return g;
  }
}

/** A saloon-style cabin: glass box with a painted roof slab on top. */
function cabin(b: Builder, x: number, y: number, l: number, h: number, w: number, roofColor = WHITE, tint = 1): void {
  b.fixed(x, y, l, h, w - 1, GLASS);
  b.body(x, y + h, l + 1, 1.6, w, roofColor, tint);
}

export function vehicleGeometry(kind: VehicleKind): BufferGeometry {
  const b = new Builder();
  switch (kind) {
    case 'sedan':
      b.body(0, 2.5, 30, 7.5, 15);
      cabin(b, -2, 10, 15, 6, 14);
      b.wheels([9, -9], 3.6, 15);
      b.lights(15, 7, 15, 1, HEAD);
      b.lights(-15, 7, 15, -1, TAIL);
      break;
    case 'compact':
      b.body(0, 2.5, 25, 8, 14);
      cabin(b, -2.5, 10.5, 15, 6.5, 13);
      b.wheels([7.5, -7.5], 3.4, 14);
      b.lights(12.5, 7.5, 14, 1, HEAD);
      b.lights(-12.5, 7.5, 14, -1, TAIL);
      break;
    case 'suv':
      b.body(0, 3.5, 32, 10, 16);
      cabin(b, -2, 13.5, 20, 7, 15);
      b.fixed(-2, 22.6, 16, 1, 12, 0x3a3f4a); // roof rails
      b.wheels([10, -10], 4.4, 16);
      b.lights(16, 10, 16, 1, HEAD);
      b.lights(-16, 10, 16, -1, TAIL);
      break;
    case 'sports':
      b.body(0, 2, 31, 6, 16);
      cabin(b, -3, 8, 11, 4.5, 14);
      b.body(-14.5, 8.5, 3, 1.2, 15); // rear wing
      b.fixed(-14.5, 8, 1, 1, 13, 0x22252c);
      b.wheels([10, -10], 3.6, 16);
      b.lights(15.5, 5.5, 16, 1, HEAD);
      b.lights(-15.5, 5.5, 16, -1, TAIL);
      break;
    case 'pickup':
      b.body(0, 3.5, 34, 8, 16);
      cabin(b, 4, 11.5, 12, 7, 15);
      b.body(-10, 11.5, 13, 3, 1.5, WHITE, 1); // bed sides
      b.fixed(-10, 11.5, 13, 0.5, 13, 0x3a3f4a); // bed floor
      b.wheels([11, -11], 4.2, 16);
      b.lights(17, 9, 16, 1, HEAD);
      b.lights(-17, 9, 16, -1, TAIL);
      break;
    case 'van':
      b.body(-1, 3, 32, 17, 16);
      b.fixed(14.6, 11, 1.4, 7, 14, GLASS); // windscreen
      b.fixed(2, 14, 12, 4, 16.4, GLASS); // side windows
      b.wheels([10, -10], 4, 16);
      b.lights(15, 7, 16, 1, HEAD);
      b.lights(-17, 9, 16, -1, TAIL);
      break;
    case 'taxi':
      b.body(0, 2.5, 30, 7.5, 15, 0xffc933, 0);
      b.fixed(0, 6, 30.2, 1.4, 15.2, 0x2b2d33); // chequer band
      cabin(b, -2, 10, 15, 6, 14, 0xffc933, 0);
      b.fixed(-2, 17.6, 6, 2.4, 4, 0xfff1a8, 0.8); // roof sign
      b.wheels([9, -9], 3.6, 15);
      b.lights(15, 7, 15, 1, HEAD);
      b.lights(-15, 7, 15, -1, TAIL);
      break;
    case 'delivery':
      b.body(15, 3, 13, 14, 16, 0x4a78c8, 0); // cab
      b.fixed(21.6, 10, 1, 6, 14, GLASS);
      b.fixed(-7, 3, 32, 22, 17, 0xeef0f4); // cargo box
      b.fixed(-7, 12, 32.2, 3, 17.2, 0x4a78c8); // stripe
      b.wheels([15, -2, -16], 4.4, 16);
      b.lights(21.6, 7, 16, 1, HEAD);
      b.lights(-23.2, 7, 17, -1, TAIL);
      break;
    case 'police':
      b.body(0, 2.5, 31, 7.5, 15, 0xf4f6fa, 0);
      b.fixed(0, 5, 18, 3.5, 15.2, 0x2a4a8a); // door band
      cabin(b, -2, 10, 15, 6, 14, 0xf4f6fa, 0);
      b.fixed(-2, 17.6, 3, 2, 10, 0xff4040, 1, -3); // light bar
      b.fixed(-2, 17.6, 3, 2, 10, 0x4070ff, 1, 3);
      b.wheels([9.5, -9.5], 3.6, 15);
      b.lights(15.5, 7, 15, 1, HEAD);
      b.lights(-15.5, 7, 15, -1, TAIL);
      break;
    case 'ambulance':
      b.body(13, 3, 12, 12, 16, 0xf6f7f9, 0); // cab
      b.fixed(19.4, 9, 1, 5, 14, GLASS);
      b.fixed(-6, 3, 26, 20, 17, 0xf6f7f9); // box
      b.fixed(-6, 11, 26.2, 3, 17.2, 0xe03b3b); // red stripe
      b.fixed(10, 15, 3, 2, 12, 0xff4040, 1); // light bar
      b.wheels([12, -12], 4.2, 16);
      b.lights(19.4, 7, 16, 1, HEAD);
      b.lights(-19.2, 7, 17, -1, TAIL);
      break;
    case 'fire':
      b.body(18, 3, 14, 15, 17, 0xd9332c, 0); // cab
      b.fixed(25.6, 11, 1, 6, 15, GLASS);
      b.fixed(-7, 3, 36, 14, 17, 0xd9332c); // body
      b.fixed(-7, 8, 36.2, 2, 17.2, TRIM); // chrome stripe
      b.fixed(-8, 17, 34, 2.4, 6, 0xb8bec8); // ladder
      b.fixed(-8, 19.4, 34, 1, 1.2, 0x8a919c, 0, 2.4);
      b.fixed(-8, 19.4, 34, 1, 1.2, 0x8a919c, 0, -2.4);
      b.fixed(17, 18, 3, 2, 12, 0xff4040, 1); // light bar
      b.wheels([18, -4, -18], 4.6, 17);
      b.lights(25.6, 7, 17, 1, HEAD);
      b.lights(-25.2, 7, 17, -1, TAIL);
      break;
    case 'bus':
      b.body(0, 3, 54, 17, 18);
      b.fixed(-1, 11, 48, 6, 18.6, GLASS); // window band
      b.fixed(27.1, 9, 1, 9, 15, GLASS); // windscreen
      b.fixed(0, 20, 30, 2, 12, 0xc9ced8); // roof unit
      b.wheels([17, -17], 4.6, 18);
      b.lights(27, 6, 18, 1, HEAD);
      b.lights(-27, 6, 18, -1, TAIL);
      break;
  }
  return b.build();
}

/**
 * The shared traffic material: per-car paint only where `tint` is 1, and lamps that light up as
 * `uNight` goes from 0 (day) to 1 (night). Lambert, like the rest of the city's moving things.
 */
export function vehicleMaterial(): { material: MeshLambertMaterial; setNight: (n: number) => void } {
  const uniforms = { uNight: { value: 0 } };
  const material = new MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = uniforms.uNight;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float tint;\nattribute float glow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;')
      .replace('vColor.rgb *= instanceColor.rgb;', 'vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, tint);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying float vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vGlow * uNight * 1.4;');
  };
  material.customProgramCacheKey = () => 'sky-shield-vehicle';
  return { material, setNight: (n) => { uniforms.uNight.value = n; } };
}
