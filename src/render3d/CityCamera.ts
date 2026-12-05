// City-builder camera: tilted top-down view with one-finger pan, two-finger pinch zoom and a
// full 360° twist rotation (mouse: drag to pan, wheel to zoom). Used outside battles; the battle
// camera (World3D, BattleControls) turns and zooms with two fingers while one finger aims.

import { Plane, Raycaster, Vector2, Vector3, type PerspectiveCamera } from 'three';

/** Limits keep the city in view and the view readable; all values are world units or radians. */
export const CITY_CAMERA_LIMITS = {
  minDistance: 240, // close enough to watch the traffic and people (0.26.0; was 520)
  maxDistance: 2600,
  /** Camera looks down at this angle (city-builder style). */
  pitch: (38 * Math.PI) / 180,
  minX: -1500,
  maxX: 1500,
  minZ: -1700,
  maxZ: 300,
};

/** A press that moves less than this (CSS px) and ends within TAP_MS is a tap, not a drag. */
const TAP_SLOP = 12;
const TAP_MS = 600;

export const CITY_CAMERA_HOME = { x: 0, z: -260, distance: 1500, yaw: 0 };

/** Pure camera state (no input or rendering), so the limits can be unit-tested. */
export class CityCameraState {
  x = CITY_CAMERA_HOME.x;
  z = CITY_CAMERA_HOME.z;
  distance = CITY_CAMERA_HOME.distance;
  yaw = CITY_CAMERA_HOME.yaw;

  reset(): void {
    Object.assign(this, CITY_CAMERA_HOME);
  }

  pan(dx: number, dz: number): void {
    const L = CITY_CAMERA_LIMITS;
    this.x = clamp(this.x + dx, L.minX, L.maxX);
    this.z = clamp(this.z + dz, L.minZ, L.maxZ);
  }

  /** factor > 1 moves closer. */
  zoom(factor: number): void {
    if (!(factor > 0)) return;
    const L = CITY_CAMERA_LIMITS;
    this.distance = clamp(this.distance / factor, L.minDistance, L.maxDistance);
  }

  /** Turns all the way round (threats can come from any side); the angle wraps to (-π, π]. */
  rotate(delta: number): void {
    if (!Number.isFinite(delta)) return;
    this.yaw = wrapAngle(this.yaw + delta);
  }

  /** Writes position and orientation into a three.js camera. */
  apply(camera: PerspectiveCamera): void {
    const { pitch } = CITY_CAMERA_LIMITS;
    const flat = Math.cos(pitch) * this.distance;
    camera.position.set(this.x + Math.sin(this.yaw) * flat, Math.sin(pitch) * this.distance, this.z + Math.cos(this.yaw) * flat);
    camera.up.set(0, 1, 0);
    camera.lookAt(this.x, 0, this.z);
  }
}

/**
 * Touch and mouse input for the city camera. Panning keeps the ground point under the finger
 * under the finger (ray cast to the ground plane), which feels natural at every zoom level.
 */
export class CityControls {
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private readonly ground = new Plane(new Vector3(0, 1, 0), 0);
  private readonly ray = new Raycaster();
  private enabled = false;
  /** The current gesture, to tell a tap (short, nearly still, one finger) from a drag. */
  private gesture: { x: number; y: number; at: number; tap: boolean } | null = null;

  constructor(
    private readonly el: HTMLElement,
    private readonly state: CityCameraState,
    private readonly camera: PerspectiveCamera,
    /** Called with the ground point under a tap. */
    private readonly onTap: (ground: Vector3) => void = () => {},
  ) {
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointercancel', this.onUp);
    el.addEventListener('wheel', this.onWheel, { passive: false });
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.pointers.clear();
  }

  private onDown = (e: PointerEvent): void => {
    if (!this.enabled) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 1) this.gesture = { x: e.clientX, y: e.clientY, at: performance.now(), tap: true };
    else if (this.gesture) this.gesture.tap = false; // a second finger: pinch or twist, not a tap
  };

  private onUp = (e: PointerEvent): void => {
    const was = this.pointers.has(e.pointerId);
    this.pointers.delete(e.pointerId);
    const g = this.gesture;
    if (!was || !g || this.pointers.size > 0) return;
    this.gesture = null;
    const still = Math.hypot(e.clientX - g.x, e.clientY - g.y) < TAP_SLOP;
    if (this.enabled && g.tap && still && e.type === 'pointerup' && performance.now() - g.at < TAP_MS) {
      const p = this.groundAt(e.clientX, e.clientY);
      if (p) this.onTap(p);
    }
  };

  private onMove = (e: PointerEvent): void => {
    if (!this.enabled) return;
    const prev = this.pointers.get(e.pointerId);
    if (!prev) return;
    const next = { x: e.clientX, y: e.clientY };
    if (this.pointers.size === 1) {
      // One finger: drag the ground.
      const a = this.groundAt(prev.x, prev.y);
      const b = this.groundAt(next.x, next.y);
      if (a && b) {
        this.state.pan(a.x - b.x, a.z - b.z);
        this.state.apply(this.camera);
      }
    } else if (this.pointers.size === 2) {
      // Two fingers: pinch to zoom, twist to rotate (both measured against the other finger).
      const other = [...this.pointers.entries()].find(([id]) => id !== e.pointerId)![1];
      const before = Math.hypot(prev.x - other.x, prev.y - other.y);
      const after = Math.hypot(next.x - other.x, next.y - other.y);
      if (before > 10) this.state.zoom(after / before);
      const a0 = Math.atan2(prev.y - other.y, prev.x - other.x);
      const a1 = Math.atan2(next.y - other.y, next.x - other.x);
      this.state.rotate(wrapAngle(a1 - a0));
      this.state.apply(this.camera);
    }
    this.pointers.set(e.pointerId, next);
  };

  private onWheel = (e: WheelEvent): void => {
    if (!this.enabled) return;
    e.preventDefault();
    this.state.zoom(Math.exp(-e.deltaY * 0.0015));
    this.state.apply(this.camera);
  };

  private groundAt(clientX: number, clientY: number): Vector3 | null {
    const r = this.el.getBoundingClientRect();
    const ndc = new Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    return this.ray.ray.intersectPlane(this.ground, new Vector3());
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function wrapAngle(a: number): number {
  a %= 2 * Math.PI;
  if (a > Math.PI) a -= 2 * Math.PI;
  if (a <= -Math.PI) a += 2 * Math.PI;
  return a;
}
