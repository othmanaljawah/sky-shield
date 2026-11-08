// 3D models for everything that moves during a stage, kept in sync with StageSim every frame.
// Original, toy-like shapes; nothing resembles real-world equipment.

import {
  BoxGeometry, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, Object3D, SphereGeometry,
  TorusGeometry, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DefenseState, StageSim } from '../core/StageSim';
import type { DefenseDef, ThreatDef } from '../core/types';
import { colorOf } from '../scenes/art';
import { DOME_HEIGHT, type World3D } from './World3D';

/** Threats are drawn larger than their hit radius so they read clearly on small phones. */
const THREAT_ART_SCALE = 1.5;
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
  private domeFlash = 0;
  private time = 0;

  constructor(
    private readonly world: World3D,
    sim: StageSim,
    private colorBlind: boolean,
  ) {
    world.plane.add(this.group);
    for (const d of sim.defenses) {
      const m = defenseModel(d.def, colorOf(d.def, colorBlind));
      m.root.position.set(world.worldX(d.x), 0, 6);
      world.scene.add(m.root);
      this.defenses.set(d.uid, { ...m, def: d.def });
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const d of this.defenses.values()) d.root.removeFromParent();
    this.world.dome.scale.y = DOME_HEIGHT;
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
    const { groundY, width } = this.world.def;
    const half = width / 2;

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
      m.root.position.set(t.x - half, groundY - t.y, 0);
      if (t.def.behavior === 'straight') {
        m.root.rotation.set(0, 0, Math.atan2(-t.vy, t.vx));
        m.root.children[0].rotation.x += dt * 6; // slow roll
      } else if (t.def.behavior === 'swarm') {
        m.root.rotation.z = Math.sin(this.time * 7 + t.id) * 0.18; // little hover wobble
      } else {
        m.root.rotation.y = Math.sin(this.time * 1.3 + t.id) * 0.25;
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
      m.position.set(p.x - half, groundY - p.y, 4);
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
      const x = b.x - half;
      const y = groundY - b.y;
      m.fill.position.set(x, y, 0);
      m.fill.scale.setScalar(b.radius * (0.4 + 0.6 * k));
      (m.fill.material as MeshBasicMaterial).opacity = 0.5 * (1 - k);
      m.ring.position.set(x, y, 0);
      m.ring.scale.setScalar(b.radius * (0.5 + 0.6 * k));
      (m.ring.material as MeshBasicMaterial).opacity = 1 - k;
    }
    for (const [id, m] of this.blasts) {
      if (alive.has(id)) continue;
      m.fill.visible = m.ring.visible = false;
      this.blastPool.push(m);
      this.blasts.delete(id);
    }

    // Defences on the road.
    for (const d of sim.defenses) {
      const m = this.defenses.get(d.uid);
      if (!m) continue;
      if (cbChanged) m.color.color.set(colorOf(d.def, colorBlind));
      m.root.position.x = this.world.worldX(d.x);
      const big = d.uid === sim.selectedUid || d.uid === pressedUid;
      m.root.scale.setScalar(big ? 1.15 : 1);
      m.color.opacity = d.def.kind === 'shield' && d.cooldown > 0 ? 0.55 : 1;
      m.color.transparent = m.color.opacity < 1;
      aimTurret(m.root, d, sim);
    }

    // City dome: brighter when the energy shield is on, flashes when hit.
    this.domeFlash = Math.max(0, this.domeFlash - dt * 3);
    const energy = sim.defenses.some((d) => d.activeTime > 0);
    const dome = this.world.dome;
    const color = this.domeFlash > 0 && !energy ? 0xffb36b : energy ? 0x7fe3ff : 0x9fe8ff;
    dome.material.color.setHex(color);
    dome.material.opacity = (energy ? 0.42 : 0.14 + 0.18 * sim.shieldFraction) + this.domeFlash * 0.4;
    dome.scale.y = energy ? DOME_HEIGHT * 1.15 : DOME_HEIGHT;
    this.world.domeRim.material.color.setHex(color);
  }
}

/** Points a launcher's barrel at the newest interceptor it fired (else straight up). */
function aimTurret(root: Group, d: DefenseState, sim: StageSim): void {
  const barrel = root.getObjectByName('barrel');
  if (!barrel) return;
  let target = 0;
  for (let i = sim.interceptors.length - 1; i >= 0; i--) {
    const p = sim.interceptors[i];
    if (p.defenseUid === d.uid) {
      target = Math.atan2(p.tx - d.x, d.y - p.ty);
      break;
    }
  }
  barrel.rotation.z += (-target - barrel.rotation.z) * 0.25;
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

function defenseModel(def: DefenseDef, color: string): { root: Group; color: MeshLambertMaterial } {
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
    // The barrel group turns toward each shot (aimTurret), so it is built separately.
    const barrel = new Group();
    barrel.name = 'barrel';
    barrel.position.y = 18;
    root.add(barrel);
    const top = new ModelBuilder();
    top.add(GEO.sphere, mat, 0, 0, 0, 13, 10, 13);
    const tubeW = def.defenseId === 'long_range_aa' ? 9 : 6;
    for (const x of [-6, 6]) {
      top.add(GEO.cyl, mat, x, 18, 0, tubeW, 30, tubeW);
      top.add(GEO.cyl, WHITE, x, 30, 0, tubeW * 0.7, 4, tubeW * 0.7);
    }
    top.build(barrel);
  }
  base.build(root);
  return { root, color: mat };
}
