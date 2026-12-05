// 3D models for everything that moves during a stage, kept in sync with StageSim every frame.
// Original, toy-like shapes; nothing resembles real-world equipment.

import {
  BoxGeometry, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, Object3D,
  RingGeometry, SphereGeometry, TorusGeometry, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DefenseState, InterceptorState, StageSim } from '../core/StageSim';
import type { DefenseDef, InterceptorLevel, ThreatDef } from '../core/types';
import { colorOf, COVERAGE_COLORS } from '../scenes/art';
import { CITY_CENTER_Z, DOME_HEIGHT, FLIGHT_ALT, type World3D } from './World3D';

/** Threats are drawn larger than their hit radius so they read clearly on small phones. */
const THREAT_ART_SCALE = 2;
/** The shield's resting edge glow. */
const RIM_COLOR = 0x9fe8ff;
const RIM_OPACITY = 0.8;
/** Coverage overlay grid: rings from the base edge outward, and slices round the circle. */
const COVERAGE_RING = 45;
const COVERAGE_SLICES = 72;

/** Height of a launcher's barrel top, where interceptors start their climb. */
export const LAUNCH_HEIGHT = 34;

/** Height of an interceptor in flight: it climbs from the launcher to flight height (where it bursts). */
export function interceptorHeight(p: InterceptorState): number {
  const total = Math.hypot(p.tx - p.sx, p.ty - p.sy) || 1;
  const k = 1 - Math.hypot(p.tx - p.x, p.ty - p.y) / total;
  return LAUNCH_HEIGHT + (FLIGHT_ALT - LAUNCH_HEIGHT) * Math.sqrt(Math.max(0, k));
}
const HIT_FLASH_SECONDS = 0.12;

// Shared geometry: built once, reused by every model.
export const GEO = {
  sphere: new SphereGeometry(1, 16, 12),
  sphereLow: new SphereGeometry(1, 10, 8),
  cyl: new CylinderGeometry(1, 1, 1, 12),
  cone: new ConeGeometry(1, 1, 12),
  box: new BoxGeometry(1, 1, 1),
  ring: new TorusGeometry(1, 0.18, 6, 16),
  blastRing: new TorusGeometry(1, 0.06, 6, 40),
};
const WHITE = new MeshLambertMaterial({ color: 0xffffff });
const SLATE = new MeshLambertMaterial({ color: 0x4a5a78 });
const DARK = new MeshLambertMaterial({ color: 0x3c4660 });
const GOLD = new MeshBasicMaterial({ color: 0xffd34d });
const FLAME = new MeshBasicMaterial({ color: 0xffd34d });
const COCKPIT = new MeshLambertMaterial({ color: 0xdff6ff, transparent: true, opacity: 0.85 });
/** Colours shared by every model (kept when a model is disposed). */
const SHARED_MATERIALS = new Set<Material>([WHITE, SLATE, DARK, GOLD, FLAME, COCKPIT]);

/**
 * Removes a model (or a whole group of them) and frees its GPU geometry and materials, keeping the
 * shared shapes and colours other models still use.
 */
export function disposeModel(root: Object3D): void {
  const sharedGeo = new Set<BufferGeometry>(Object.values(GEO));
  root.removeFromParent();
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    if (!sharedGeo.has(o.geometry)) o.geometry.dispose();
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (!SHARED_MATERIALS.has(m)) m.dispose();
  });
  root.clear();
}

interface ThreatModel {
  root: Group;
  /** The model's main coloured material (own instance, so it can flash and change colour). */
  body: MeshLambertMaterial;
  kind: string;
}

export class StageView3D {
  private readonly group = new Group();
  private readonly threats = new Map<number, ThreatModel>();
  private readonly threatPool = new Map<string, ThreatModel[]>();
  private readonly interceptors = new Map<number, Mesh>();
  private readonly interceptorPool: Mesh[] = [];
  private readonly blasts = new Map<number, { fill: Mesh; ring: Mesh }>();
  private readonly blastPool: { fill: Mesh; ring: Mesh }[] = [];
  private readonly defenses = new Map<number, { root: Group; color: MeshLambertMaterial; def: DefenseDef }>();
  private readonly hitFlash = new Map<number, number>();
  private readonly interceptorMat = new MeshBasicMaterial({ color: 0xfffbe0 });
  /** Range and firing sector of the selected launcher, drawn at flight height (where taps aim). */
  private readonly reach = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ transparent: true, opacity: 0.13, depthWrite: false, side: DoubleSide }));
  private readonly reachEdge = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ transparent: true, opacity: 0.6, depthWrite: false, side: DoubleSide }));
  private reachKey = '';
  /** Coverage overlay: map cells round the city coloured by how many launchers reach them. */
  private readonly coverage = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.45, depthWrite: false, side: DoubleSide }));
  private coverageKey = '';
  /** Whether the player switched the coverage overlay on. */
  showCoverage = false;
  private domeFlash = 0;
  private time = 0;

  constructor(
    private readonly world: World3D,
    sim: StageSim,
    private colorBlind: boolean,
  ) {
    world.scene.add(this.group);
    for (const d of sim.defenses) {
      const m = defenseModel(d.def, colorOf(d.def, colorBlind));
      m.root.position.set(d.x, 4, CITY_CENTER_Z + d.y);
      this.group.add(m.root);
      this.defenses.set(d.uid, { ...m, def: d.def });
    }
    this.reach.rotation.x = this.reachEdge.rotation.x = -Math.PI / 2;
    this.reach.renderOrder = this.reachEdge.renderOrder = 3;
    this.coverage.renderOrder = 2;
    this.coverage.visible = false;
    this.group.add(this.reach, this.reachEdge, this.coverage);
  }

  dispose(): void {
    this.group.removeFromParent();
    // Free everything built for this stage (merged threat and launcher models, pooled blasts,
    // overlays); only the shared shapes and colours stay. Without this every stage left about
    // 60 geometries behind on the GPU, and long sessions slowed down (found in the 0.24.0 pass).
    disposeModel(this.group);
    this.threats.clear();
    this.threatPool.clear();
    this.interceptors.clear();
    this.interceptorPool.length = 0;
    this.blasts.clear();
    this.blastPool.length = 0;
    this.defenses.clear();
    this.world.dome.scale.y = DOME_HEIGHT;
    this.world.dome.visible = false;
    this.world.domeRim.material.opacity = RIM_OPACITY;
    this.world.domeRim.material.color.setHex(RIM_COLOR);
  }

  /** Rebuilds the coverage overlay when a launcher moved or changed level (cheap otherwise). */
  private updateCoverage(sim: StageSim): void {
    this.coverage.visible = this.showCoverage;
    if (!this.showCoverage) return;
    const key = sim.defenses.map((d) => `${d.uid}:${d.pad}:${d.level}`).join('|');
    if (key === this.coverageKey) return;
    this.coverageKey = key;
    this.coverage.geometry.dispose();
    this.coverage.geometry = coverageGeometry(sim);
  }

  /** Shows the range and firing sector of the launcher being pressed, or else the selected one. */
  private updateReach(sim: StageSim, pressedUid: number | null): void {
    const d = sim.defenses.find((q) => q.uid === (pressedUid ?? sim.selectedUid));
    const show = d != null && d.def.kind === 'interceptor';
    this.reach.visible = this.reachEdge.visible = show;
    if (!show) return;
    const s = sim.stats(d) as InterceptorLevel;
    const key = `${d.uid}|${d.pad}|${d.level}|${this.colorBlind}`;
    if (key !== this.reachKey) {
      this.reachKey = key;
      this.reach.geometry.dispose();
      this.reachEdge.geometry.dispose();
      this.reach.geometry = reachGeometry(d, s, false);
      this.reachEdge.geometry = reachGeometry(d, s, true);
      const color = colorOf(d.def, this.colorBlind);
      (this.reach.material as MeshBasicMaterial).color.set(color);
      (this.reachEdge.material as MeshBasicMaterial).color.set(color);
    }
    this.reach.position.set(d.x, FLIGHT_ALT, CITY_CENTER_Z + d.y);
    this.reachEdge.position.copy(this.reach.position);
  }

  flashThreat(id: number): void {
    this.hitFlash.set(id, HIT_FLASH_SECONDS);
  }

  flashDome(): void {
    this.domeFlash = 1;
  }

  update(sim: StageSim, dt: number, colorBlind: boolean, pressedUid: number | null): void {
    this.time += dt;
    const cbChanged = colorBlind !== this.colorBlind;
    this.colorBlind = colorBlind;

    // Threats.
    const alive = new Set<number>();
    for (const t of sim.threats) {
      alive.add(t.id);
      let m = this.threats.get(t.id);
      if (!m) {
        const kind = t.def.threatId;
        m = this.threatPool.get(kind)?.pop() ?? threatModel(t.def, colorOf(t.def, colorBlind));
        m.body.color.set(colorOf(t.def, colorBlind));
        m.root.visible = true;
        this.group.add(m.root);
        this.threats.set(t.id, m);
      } else if (cbChanged) {
        m.body.color.set(colorOf(t.def, colorBlind));
      }
      m.root.position.set(t.x, FLIGHT_ALT, CITY_CENTER_Z + t.y);
      // Undetected threats (dusk stages) stay hidden until the city's detection reaches them.
      m.root.visible = sim.isDetected(t);
      // Models point along +x; turn them to face where they fly (map y is world z).
      const heading = Math.atan2(-t.vy, t.vx);
      if (t.def.behavior === 'straight') {
        m.root.rotation.set(0, heading, 0);
        m.root.children[0].rotation.x += dt * 6; // slow roll
      } else if (t.def.behavior === 'swarm') {
        m.root.rotation.set(0, heading, Math.sin(this.time * 7 + t.id) * 0.18); // little hover wobble
      } else {
        m.root.rotation.set(0, heading + Math.sin(this.time * 1.3 + t.id) * 0.25, 0);
      }
      const flash = this.hitFlash.get(t.id) ?? 0;
      if (flash > 0) {
        m.body.emissive.setHex(0xffffff);
        this.hitFlash.set(t.id, flash - dt);
      } else if (m.body.emissive.getHex() !== 0) {
        m.body.emissive.setHex(0);
        this.hitFlash.delete(t.id);
      }
    }
    for (const [id, m] of this.threats) {
      if (alive.has(id)) continue;
      m.root.visible = false;
      m.body.emissive.setHex(0);
      const pool = this.threatPool.get(m.kind) ?? [];
      pool.push(m);
      this.threatPool.set(m.kind, pool);
      this.threats.delete(id);
      this.hitFlash.delete(id);
    }

    // Interceptors: small glowing balls.
    alive.clear();
    for (const p of sim.interceptors) {
      alive.add(p.id);
      let m = this.interceptors.get(p.id);
      if (!m) {
        m = this.interceptorPool.pop() ?? new Mesh(GEO.sphereLow, this.interceptorMat);
        m.scale.setScalar(7);
        m.visible = true;
        this.group.add(m);
        this.interceptors.set(p.id, m);
      }
      m.position.set(p.x, interceptorHeight(p), CITY_CENTER_Z + p.y);
    }
    for (const [id, m] of this.interceptors) {
      if (alive.has(id)) continue;
      m.visible = false;
      this.interceptorPool.push(m);
      this.interceptors.delete(id);
    }

    // Blasts: a glowing bubble and a ring that grow and fade.
    alive.clear();
    for (const b of sim.blasts) {
      alive.add(b.id);
      let m = this.blasts.get(b.id);
      if (!m) {
        m = this.blastPool.pop() ?? {
          fill: new Mesh(GEO.sphere, new MeshBasicMaterial({ color: 0xfff3a0, transparent: true, depthWrite: false })),
          ring: new Mesh(GEO.blastRing, new MeshBasicMaterial({ color: 0xff8fd0, transparent: true, depthWrite: false })),
        };
        m.fill.visible = m.ring.visible = true;
        this.group.add(m.fill, m.ring);
        this.blasts.set(b.id, m);
      }
      const k = Math.min(1, b.age / 0.35);
      const z = CITY_CENTER_Z + b.y;
      m.fill.position.set(b.x, FLIGHT_ALT, z);
      m.fill.scale.setScalar(b.radius * (0.4 + 0.6 * k));
      (m.fill.material as MeshBasicMaterial).opacity = 0.5 * (1 - k);
      // The ring lies flat at flight height: it shows exactly the area the blast reaches.
      m.ring.rotation.x = Math.PI / 2;
      m.ring.position.set(b.x, FLIGHT_ALT, z);
      m.ring.scale.setScalar(b.radius * (0.5 + 0.6 * k));
      (m.ring.material as MeshBasicMaterial).opacity = 1 - k;
    }
    for (const [id, m] of this.blasts) {
      if (alive.has(id)) continue;
      m.fill.visible = m.ring.visible = false;
      this.blastPool.push(m);
      this.blasts.delete(id);
    }

    // Defences on their pads.
    for (const d of sim.defenses) {
      const m = this.defenses.get(d.uid);
      if (!m) continue;
      if (cbChanged) m.color.color.set(colorOf(d.def, colorBlind));
      m.root.position.set(d.x, 4, CITY_CENTER_Z + d.y);
      const big = d.uid === sim.selectedUid || d.uid === pressedUid;
      m.root.scale.setScalar(big ? 1.15 : 1);
      m.color.opacity = d.def.kind === 'shield' && d.cooldown > 0 ? 0.55 : 1;
      m.color.transparent = m.color.opacity < 1;
      // Life on the launchers: radar dishes turn; a ready shield generator glows softly.
      const dish = m.root.getObjectByName('dish');
      if (dish) dish.rotation.y += dt * 2.4;
      const ready = d.def.kind === 'shield' && d.cooldown <= 0 && d.activeTime <= 0;
      m.color.emissive.copy(m.color.color).multiplyScalar(ready ? 0.18 + 0.14 * Math.sin(this.time * 4) : d.activeTime > 0 ? 0.35 : 0);
      aimTurret(m.root, d, sim);
    }

    this.updateReach(sim, pressedUid);
    this.updateCoverage(sim);

    // Shield: a thin glowing edge round the city. The dome itself shows only while the energy
    // shield is on, or for a moment when the city is hit, so it never hides the city.
    this.domeFlash = Math.max(0, this.domeFlash - dt * 2.5);
    const energy = sim.defenses.some((d) => d.activeTime > 0);
    const dome = this.world.dome;
    const color = this.domeFlash > 0 && !energy ? 0xffb36b : energy ? 0x7fe3ff : RIM_COLOR;
    dome.visible = energy || this.domeFlash > 0;
    if (dome.visible) {
      dome.material.color.setHex(color);
      dome.material.opacity = energy ? 0.36 + this.domeFlash * 0.2 : this.domeFlash * 0.42;
      dome.scale.y = energy ? DOME_HEIGHT * 1.1 : DOME_HEIGHT;
    }
    const rim = this.world.domeRim.material;
    rim.color.setHex(color);
    rim.opacity = Math.min(1, 0.35 + 0.35 * sim.shieldFraction + this.domeFlash * 0.4 + (energy ? 0.3 : 0));
  }
}

/**
 * Coverage overlay at flight height (just under the threats): each cell of a polar grid round the
 * city is coloured by how many launchers can hit its centre: 2+ strong, 1 weak, 0 not covered.
 */
export function coverageGeometry(sim: StageSim): BufferGeometry {
  const { baseRadius, viewRadius } = sim.content.world;
  const colors = [new Color(COVERAGE_COLORS.none), new Color(COVERAGE_COLORS.weak), new Color(COVERAGE_COLORS.strong)];
  const pos: number[] = [];
  const col: number[] = [];
  const y = FLIGHT_ALT - 4;
  const launchers = sim.defenses.filter((d) => d.def.kind === 'interceptor');
  for (let r0 = baseRadius; r0 < viewRadius; r0 += COVERAGE_RING) {
    const r1 = Math.min(viewRadius, r0 + COVERAGE_RING);
    for (let i = 0; i < COVERAGE_SLICES; i++) {
      const a0 = (i / COVERAGE_SLICES) * Math.PI * 2;
      const a1 = ((i + 1) / COVERAGE_SLICES) * Math.PI * 2;
      const rm = (r0 + r1) / 2, am = (a0 + a1) / 2;
      const n = launchers.filter((d) => sim.coverage(d, Math.cos(am) * rm, Math.sin(am) * rm) === 'ok').length;
      const c = colors[Math.min(2, n)];
      const p = (r: number, a: number) => [Math.cos(a) * r, y, CITY_CENTER_Z + Math.sin(a) * r];
      for (const v of [p(r0, a0), p(r1, a0), p(r1, a1), p(r0, a0), p(r1, a1), p(r0, a1)]) {
        pos.push(...v);
        col.push(c.r, c.g, c.b);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  return g;
}

/**
 * Builds the reach shape of a launcher: a flat sector between its blind-spot radius and its range,
 * facing away from the city. Lies in the XY plane; the mesh is turned flat (x stays x, y becomes -z).
 */
export function reachGeometry(d: Pick<DefenseState, 'def' | 'facing'>, s: InterceptorLevel, edge: boolean): BufferGeometry {
  const arc = ((d.def.arcDegrees ?? 360) * Math.PI) / 180;
  const full = arc >= Math.PI * 2 - 1e-6;
  // After the turn, a ring angle Î¸ points at map angle -Î¸.
  const start = full ? 0 : -d.facing - arc / 2;
  const inner = edge ? s.range - 6 : d.def.minRange ?? 0;
  return new RingGeometry(Math.max(0.1, inner), s.range, full ? 64 : Math.max(8, Math.round(arc * 12)), 1, start, full ? Math.PI * 2 : arc);
}

/** Turns a launcher's barrel toward the newest interceptor it fired (else outward, away from the city). */
function aimTurret(root: Group, d: DefenseState, sim: StageSim): void {
  const barrel = root.getObjectByName('barrel');
  if (!barrel) return;
  let dir = d.facing;
  for (let i = sim.interceptors.length - 1; i >= 0; i--) {
    const p = sim.interceptors[i];
    if (p.defenseUid === d.uid) {
      dir = Math.atan2(p.ty - d.y, p.tx - d.x);
      break;
    }
  }
  // Map angle -> rotation about y (map y is world z, so the sign flips); ease along the short way round.
  const yaw = -dir;
  let delta = (yaw - barrel.rotation.y) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  barrel.rotation.y += delta * 0.25;
}

/**
 * Collects a model's parts and merges them into one mesh per material, so each model costs only
 * a few draw calls (one per colour) instead of one per part. That matters with 20+ threats on
 * screen, and twice over when sun shadows are on.
 */
export class ModelBuilder {
  private readonly parts = new Map<Material, BufferGeometry[]>();

  /** Adds a scaled, rotated (x then y then z, in radians) and moved copy of a shared shape. */
  add(geo: BufferGeometry, mat: Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0): void {
    const g = geo.clone().scale(sx, sy, sz);
    if (rx) g.rotateX(rx);
    if (ry) g.rotateY(ry);
    if (rz) g.rotateZ(rz);
    g.translate(x, y, z);
    const list = this.parts.get(mat) ?? [];
    list.push(g);
    this.parts.set(mat, list);
  }

  /** Builds the merged meshes into `parent`. */
  build(parent: Object3D): void {
    for (const [mat, list] of this.parts) {
      const mesh = new Mesh(mergeGeometries(list), mat);
      mesh.castShadow = true; // only drawn when sun shadows are on (High quality)
      parent.add(mesh);
      list.forEach((g) => g.dispose());
    }
    this.parts.clear();
  }
}

function threatModel(def: ThreatDef, color: string): ThreatModel {
  const root = new Group();
  const body = new MeshLambertMaterial({ color: new Color(color) });
  const r = def.radius * THREAT_ART_SCALE;
  const b = new ModelBuilder();
  const model: ThreatModel = { root, body, kind: def.threatId };

  if (def.behavior === 'straight') {
    // Rounded rocket pointing along +x, with fins and a little flame. Built in an inner group that rolls.
    const s = r / 14;
    const inner = new Group();
    root.add(inner);
    b.add(GEO.cyl, WHITE, 0, 0, 0, 6 * s, 26 * s, 6 * s, 0, 0, Math.PI / 2);
    b.add(GEO.cone, body, 17 * s, 0, 0, 6 * s, 10 * s, 6 * s, 0, 0, -Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      // Fin: a thin box above the tube, turned around the tube's axis.
      const fin = GEO.box.clone().scale(8 * s, 8 * s, 1.5 * s).translate(-10 * s, 7 * s, 0).rotateX((i * Math.PI) / 2);
      b.add(fin, body, 0, 0, 0, 1, 1, 1);
      fin.dispose();
    }
    b.add(GEO.sphereLow, FLAME, -16 * s, 0, 0, 5 * s, 4 * s, 4 * s);
    b.build(inner);
  } else if (def.behavior === 'swarm') {
    // Little round drone with four rotor rings, tipped toward the camera so the rotors show.
    const s = r / 10;
    const tilt = new Group();
    tilt.rotation.x = 1.0;
    root.add(tilt);
    b.add(GEO.sphere, body, 0, 0, 0, 6 * s, 4.5 * s, 6 * s);
    b.add(GEO.sphereLow, WHITE, 0, 2.5 * s, 3 * s, 2.2 * s, 2.2 * s, 2.2 * s);
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      b.add(GEO.box, DARK, x * 4.5 * s, 0, z * 4.5 * s, 9 * s, 1.2 * s, 1.5 * s, 0, Math.atan2(-z, x));
      b.add(GEO.ring, DARK, x * 8 * s, 1.5 * s, z * 8 * s, 4.5 * s, 4.5 * s, 4.5 * s, Math.PI / 2);
    }
    b.build(tilt);
  } else if (def.launches) {
    // Boss carrier: wide rounded body, wings, a cockpit bubble and a row of hatch lights.
    b.add(GEO.sphere, body, 0, 0, 0, r * 1.25, r * 0.5, r * 0.6);
    b.add(GEO.sphere, COCKPIT, 0, r * 0.35, r * 0.1, r * 0.35, r * 0.25, r * 0.3);
    for (const side of [-1, 1]) {
      b.add(GEO.box, DARK, side * r * 1.1, -r * 0.05, 0, r * 0.9, r * 0.08, r * 0.45, 0, 0, side * 0.25);
      b.add(GEO.sphereLow, FLAME, side * r * 1.5, -r * 0.1, 0, r * 0.12, r * 0.12, r * 0.12);
    }
    for (let i = -2; i <= 2; i++) b.add(GEO.sphereLow, GOLD, i * r * 0.32, -r * 0.18, r * 0.5, r * 0.08, r * 0.08, r * 0.08);
    b.build(root);
  } else {
    // Big, slow, round shell with light bands.
    b.add(GEO.sphere, body, 0, 0, 0, r * 0.95, r * 0.75, r * 0.75);
    for (const x of [-0.35, 0.2]) b.add(GEO.ring, WHITE, x * r, 0, 0, r * 0.7, r * 0.7, r * 0.5, 0, Math.PI / 2);
    b.build(root);
  }
  return model;
}

export function defenseModel(def: DefenseDef, color: string): { root: Group; color: MeshLambertMaterial } {
  const root = new Group();
  const mat = new MeshLambertMaterial({ color: new Color(color) });
  const base = new ModelBuilder();
  // Shared chunky base with wheels.
  base.add(GEO.box, SLATE, 0, 10, 0, 56, 14, 40);
  for (const x of [-20, 20]) for (const z of [-16, 16]) base.add(GEO.cyl, DARK, x, 6, z, 7, 4, 7, Math.PI / 2);
  if (def.kind === 'shield') {
    base.add(GEO.cyl, SLATE, 0, 22, 0, 10, 12, 10);
    base.add(GEO.sphere, mat, 0, 38, 0, 15, 15, 15);
    base.add(GEO.sphereLow, WHITE, -5, 44, 9, 4, 4, 4);
  } else {
    // A small radar dish on a mast at the back, turning all the time (StageView3D.update).
    const dish = new Group();
    dish.name = 'dish';
    dish.position.set(-22, 30, -12);
    const d = new ModelBuilder();
    d.add(GEO.cyl, DARK, 0, -8, 0, 2, 16, 2);
    d.add(GEO.cone, WHITE, 0, 2, 0, 9, 5, 9, Math.PI);
    d.add(GEO.sphereLow, GOLD, 0, 4, 0, 2, 2, 2);
    d.build(dish);
    root.add(dish);
    // The barrel group turns toward each shot (aimTurret), so it is built separately.
    const barrel = new Group();
    barrel.name = 'barrel';
    barrel.position.y = 18;
    root.add(barrel);
    // Tubes lean out toward +x (the aim direction); the group turns about y to aim.
    const lean = new Group();
    lean.rotation.z = -0.55;
    barrel.add(lean);
    const top = new ModelBuilder();
    top.add(GEO.sphere, mat, 0, 0, 0, 13, 10, 13);
    const tubeW = def.defenseId === 'long_range_aa' ? 9 : 6;
    for (const x of [-6, 6]) {
      top.add(GEO.cyl, mat, x, 18, 0, tubeW, 30, tubeW);
      top.add(GEO.cyl, WHITE, x, 30, 0, tubeW * 0.7, 4, tubeW * 0.7);
    }
    top.build(lean);
  }
  base.build(root);
  return { root, color: mat };
}
