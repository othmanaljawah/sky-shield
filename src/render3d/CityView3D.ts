// Build mode in 3D: plot pads around the city, "+" markers on empty plots (Build mode only),
// a selection ring, the city buildings (whose models grow with every level), and the player's
// defences standing on their launch pads, with the reach of the selected one.
// Original, toy-like shapes.

import { BoxGeometry, BufferGeometry, ConeGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, TorusGeometry } from 'three';
import type { PlacedBuilding } from '../core/Profile';
import type { CityDef, DefenseDef, InterceptorLevel, PadDef, PlotDef } from '../core/types';
import { defenseModel, disposeModel, GEO, ModelBuilder, reachGeometry } from './StageView3D';
import { CITY_CENTER_Z } from './World3D';

/** A defence shown on its launch pad in the city view. */
export interface PadDefense {
  def: DefenseDef;
  pad: PadDef;
  level: number;
  color: string;
}

/** Taps within this distance of a launch pad's centre pick the pad (world units). */
const PAD_TAP = 50;

/** Plot pads are squares of this size (world units). */
export const PLOT_SIZE = 130;
const POP_SECONDS = 0.45;

/** Plots are paved lots with a kerb, in the city palette (palette.ts). */
const PAD = new MeshLambertMaterial({ color: 0xe6e1d5 });
const PAD_EDGE = new MeshLambertMaterial({ color: 0xb4ad9d });
/** Thin paving joints across each plot. */
const PAD_JOINT = new MeshLambertMaterial({ color: 0xd2ccbd });
const MARK = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 });
const SELECT = new MeshBasicMaterial({ color: 0xffd34d });
const WHITE = new MeshLambertMaterial({ color: 0xffffff });
const CREAM = new MeshLambertMaterial({ color: 0xf1e7d6 });
const GREY = new MeshLambertMaterial({ color: 0x9aa1ad });
const DARK_BLUE = new MeshLambertMaterial({ color: 0x2f4b7c });
const ROOF = new MeshLambertMaterial({ color: 0xc4674f });
/** Window panes and plinths on the player's buildings. */
const GLASS = new MeshLambertMaterial({ color: 0x8db5d3 });
const PLINTH = new MeshLambertMaterial({ color: 0xb9b1a2 });
const STEEL = new MeshLambertMaterial({ color: 0x6f7a90 });
const FENCE = new MeshLambertMaterial({ color: 0xff922b });
/** Locked plots: a grey cover with stripes and a turning padlock (Build mode only). */
const LOCK_COVER = new MeshLambertMaterial({ color: 0x7d8594 });
const LOCK_STRIPE = new MeshLambertMaterial({ color: 0x5f6675 });
const LOCK_BODY = new MeshLambertMaterial({ color: 0xc9cfda });
const LOCK_SHACKLE = new MeshLambertMaterial({ color: 0x9aa3b3 });
/** Ghost buildings (the preview before buying) are this see-through, pulsing slightly. */
const GHOST_OPACITY = 0.5;
/**
 * Construction fence shown round a plot while its building goes up (shared by every plot). Built on
 * first use: the modules that provide ModelBuilder import this one, so it cannot run at load time.
 */
let fenceGeo: BufferGeometry | null = null;
function fenceGeometry(): BufferGeometry {
  if (fenceGeo) return fenceGeo;
  const b = new ModelBuilder();
  const half = PLOT_SIZE / 2 - 4;
  const g = new Group();
  for (let k = -3; k <= 3; k++) {
    const t = (k / 3) * half;
    for (const [x, z] of [[t, -half], [t, half], [-half, t], [half, t]]) b.add(GEO.cyl, FENCE, x, 7, z, 1.6, 14, 1.6);
  }
  for (const y of [5, 11]) {
    for (const s of [-1, 1]) {
      b.add(GEO.box, FENCE, 0, y, s * half, half * 2, 1.6, 1);
      b.add(GEO.box, FENCE, s * half, y, 0, 1, 1.6, half * 2);
    }
  }
  b.build(g);
  fenceGeo = (g.children[0] as Mesh).geometry;
  return fenceGeo;
}

export class CityView3D {
  readonly group = new Group();
  private readonly markers = new Map<string, Group>();
  /** Lock covers for plots that can be locked (those with unlockAfter), and the ids locked now. */
  private readonly locks = new Map<string, { root: Group; padlock: Group }>();
  private locked = new Set<string>();
  /** The see-through building shown on a plot before it is bought or upgraded. */
  private ghost: { root: Group; plotId: string; key: string; materials: MeshLambertMaterial[] } | null = null;
  private readonly models = new Map<string, { key: string; root: Group }>();
  private readonly selection: Mesh;
  private readonly pops: { root: Group; t: number; fence?: Mesh }[] = [];
  private buildMode = false;
  private selected: string | null = null;
  private time = 0;
  /** Defence models on the launch pads, by pad id (key = defence and colour, to rebuild on change). */
  private readonly padModels = new Map<string, { key: string; root: Group }>();
  private padDefenses: PadDefense[] = [];
  private pads: PadDef[] = [];
  private selectedPad: string | null = null;
  private defensesVisible = true;
  private readonly reach = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ transparent: true, opacity: 0.22, depthWrite: false, side: DoubleSide }));

  constructor(private readonly city: CityDef) {
    // All pads in one merged mesh pair (pad + darker edge): two draw calls for every plot.
    const pads = new ModelBuilder();
    for (const p of city.plots) {
      pads.add(GEO.box, PAD_EDGE, p.x, 1, p.z, PLOT_SIZE, 2, PLOT_SIZE);
      pads.add(GEO.box, PAD, p.x, 2, p.z, PLOT_SIZE - 12, 2, PLOT_SIZE - 12);
      for (const k of [-1, 1]) {
        pads.add(GEO.box, PAD_JOINT, p.x + k * (PLOT_SIZE - 12) / 6, 3.05, p.z, 1.2, 0.1, PLOT_SIZE - 14);
        pads.add(GEO.box, PAD_JOINT, p.x, 3.05, p.z + k * (PLOT_SIZE - 12) / 6, PLOT_SIZE - 14, 0.1, 1.2);
      }
    }
    pads.build(this.group);
    this.group.traverse((o) => { if ((o as Mesh).isMesh) { o.castShadow = false; o.receiveShadow = true; } });

    for (const p of city.plots) {
      const m = new Group();
      m.add(new Mesh(new BoxGeometry(40, 2.5, 9), MARK), new Mesh(new BoxGeometry(9, 2.5, 40), MARK));
      m.position.set(p.x, 6, p.z);
      m.visible = false;
      this.markers.set(p.plotId, m);
      this.group.add(m);
      if (p.unlockAfter) this.addLock(p);
    }
    this.selection = new Mesh(new TorusGeometry(PLOT_SIZE * 0.55, 3.5, 6, 40), SELECT);
    this.selection.rotation.x = -Math.PI / 2;
    this.selection.visible = false;
    this.group.add(this.selection);
    this.reach.rotation.x = -Math.PI / 2;
    this.reach.visible = false;
    this.reach.renderOrder = 3;
    this.group.add(this.reach);
  }

  /** The launch pad under a ground point, or null. */
  padAt(x: number, z: number): string | null {
    let best: string | null = null;
    let bestD = PAD_TAP;
    for (const p of this.pads) {
      const d = Math.hypot(p.x - x, CITY_CENTER_Z + p.y - z);
      if (d <= bestD) { best = p.padId; bestD = d; }
    }
    return best;
  }

  /**
   * Shows the player's defences on their pads (outside battles; a stage draws its own). Models are
   * rebuilt only when something changed; a defence that moved pops up on its new pad.
   */
  syncDefenses(items: PadDefense[], pads: PadDef[]): void {
    this.pads = pads;
    this.padDefenses = items;
    const wanted = new Map(items.map((d) => [d.pad.padId, d]));
    for (const [padId, m] of this.padModels) {
      const want = wanted.get(padId);
      if (want && m.key === `${want.def.defenseId}|${want.color}`) continue;
      disposeModel(m.root);
      this.padModels.delete(padId);
    }
    for (const d of items) {
      if (this.padModels.has(d.pad.padId)) continue;
      const m = defenseModel(d.def, d.color);
      m.root.position.set(d.pad.x, 4, CITY_CENTER_Z + d.pad.y);
      // Barrels lean out, away from the city: the side this launcher covers.
      const barrel = m.root.getObjectByName('barrel');
      if (barrel) barrel.rotation.y = -Math.atan2(d.pad.y, d.pad.x);
      m.root.visible = this.defensesVisible;
      this.group.add(m.root);
      this.padModels.set(d.pad.padId, { key: `${d.def.defenseId}|${d.color}`, root: m.root });
      if (this.time > 0) {
        m.root.scale.set(1, 0.01, 1);
        this.pops.push({ root: m.root, t: 0 });
      }
    }
    this.selectPad(this.selectedPad);
  }

  /** Battles draw their own launchers, so the city's copies hide during a stage. */
  setDefensesVisible(on: boolean): void {
    this.defensesVisible = on;
    for (const m of this.padModels.values()) m.root.visible = on;
    if (!on) this.selectPad(null);
  }

  /** Selects a launch pad: ring round it and, if a launcher stands there, the area it covers. */
  selectPad(padId: string | null): void {
    this.selectedPad = padId;
    const pad = this.pads.find((p) => p.padId === padId);
    if (padId) this.selected = null;
    this.selection.visible = !!pad && this.buildMode;
    if (pad) {
      this.selection.position.set(pad.x, 5, CITY_CENTER_Z + pad.y);
      this.selection.scale.setScalar(0.45);
    }
    const d = this.padDefenses.find((q) => q.pad.padId === padId);
    this.reach.visible = !!d && d.def.kind === 'interceptor' && this.buildMode;
    if (d && this.reach.visible) {
      this.reach.geometry.dispose();
      const facing = Math.atan2(d.pad.y, d.pad.x);
      this.reach.geometry = reachGeometry({ def: d.def, facing }, d.def.levels[d.level - 1] as InterceptorLevel, false);
      (this.reach.material as MeshBasicMaterial).color.set(d.color);
      this.reach.position.set(d.pad.x, 7, CITY_CENTER_Z + d.pad.y);
    }
  }

  /** Markers and the selection ring show only in Build mode (never during a stage). */
  setBuildMode(on: boolean): void {
    this.buildMode = on;
    if (!on) {
      this.select(null);
      this.selectPad(null);
    }
    this.refreshMarkers();
  }

  select(plotId: string | null): void {
    this.selected = plotId;
    if (plotId) this.selectPad(null);
    const p = plotId ? this.plot(plotId) : undefined;
    this.selection.visible = !!p && this.buildMode;
    if (p) {
      this.selection.position.set(p.x, 5, p.z);
      this.selection.scale.setScalar(1);
    }
  }

  /** The plot under a ground point, or null. */
  plotAt(x: number, z: number): string | null {
    const half = PLOT_SIZE / 2;
    return this.city.plots.find((p) => Math.abs(p.x - x) <= half && Math.abs(p.z - z) <= half)?.plotId ?? null;
  }

  /** Brings the models in line with the saved buildings; new or upgraded ones pop up. */
  sync(placed: Record<string, PlacedBuilding>): void {
    for (const p of this.city.plots) {
      const b = placed[p.plotId];
      const key = b ? `${b.buildingId}:${b.level}` : '';
      const have = this.models.get(p.plotId);
      if (have?.key === key) continue;
      if (have) {
        have.root.removeFromParent();
        have.root.traverse((o) => (o as Mesh).geometry?.dispose());
        this.models.delete(p.plotId);
      }
      if (!b) continue;
      const root = buildingModel(b.buildingId, b.level, this.city.buildings[b.buildingId]?.color ?? '#ffffff');
      root.position.set(p.x, 3, p.z);
      this.group.add(root);
      this.models.set(p.plotId, { key, root });
      // Only animate changes after start-up (a first sync just shows the saved city).
      if (have !== undefined || this.time > 0) {
        root.scale.set(1, 0.01, 1);
        // Construction: a fence goes up round the plot while the building rises, then comes down.
        const fence = new Mesh(fenceGeometry(), FENCE);
        fence.position.set(p.x, 2, p.z);
        this.group.add(fence);
        this.pops.push({ root, t: 0, fence });
      }
    }
    this.refreshMarkers();
  }

  update(dt: number): void {
    this.time += dt;
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const p = this.pops[i];
      // With a fence the building waits a moment (construction), then pops up; t runs to 1.6.
      const span = p.fence ? 1.6 : 1;
      p.t = Math.min(span, p.t + dt / POP_SECONDS);
      const g = Math.max(0, Math.min(1, p.fence ? p.t - 0.3 : p.t));
      // Ease out with a small overshoot: buildings "pop" up.
      const k = 1 + 2.2 * Math.pow(g - 1, 3) + 1.2 * Math.pow(g - 1, 2);
      p.root.scale.set(1, Math.max(0.01, g === 0 ? 0.01 : k), 1);
      if (p.fence) p.fence.scale.y = p.t < 1.3 ? Math.min(1, p.t * 4) : Math.max(0.01, (span - p.t) / 0.3);
      if (p.t >= span) {
        p.root.scale.set(1, 1, 1);
        p.fence?.removeFromParent();
        this.pops.splice(i, 1);
      }
    }
    if (this.selection.visible) this.selection.scale.setScalar((this.selectedPad ? 0.45 : 1) * (1 + Math.sin(this.time * 5) * 0.04));
    for (const m of this.markers.values()) if (m.visible) m.position.y = 6 + Math.sin(this.time * 3) * 2;
    for (const l of this.locks.values()) {
      if (!l.root.visible) continue;
      l.padlock.rotation.y = this.time * 0.9;
      l.padlock.position.y = 34 + Math.sin(this.time * 2) * 2.5;
    }
    if (this.ghost) {
      const o = GHOST_OPACITY + Math.sin(this.time * 4) * 0.12;
      for (const m of this.ghost.materials) m.opacity = o;
    }
  }

  /** Which plots are locked now (City.lockedPlots); their cover and padlock show in Build mode. */
  setLocked(plotIds: string[]): void {
    this.locked = new Set(plotIds);
    this.refreshMarkers();
  }

  /**
   * Shows a see-through copy of a building on a plot: what a purchase would put there. For an
   * upgrade the current model hides behind the next level's ghost. Pass null to clear.
   */
  preview(plotId: string | null, buildingId?: string, level?: number): void {
    const key = plotId && buildingId && level ? `${plotId}|${buildingId}|${level}` : '';
    if (this.ghost?.key === key) return;
    if (this.ghost) {
      this.ghost.root.removeFromParent();
      this.ghost.root.traverse((o) => (o as Mesh).geometry?.dispose());
      for (const m of this.ghost.materials) m.dispose();
      const under = this.models.get(this.ghost.plotId);
      if (under) under.root.visible = true;
      const marker = this.markers.get(this.ghost.plotId);
      if (marker) marker.visible = this.buildMode && !under && !this.locked.has(this.ghost.plotId);
      this.ghost = null;
    }
    const p = plotId ? this.plot(plotId) : undefined;
    if (!p || !buildingId || !level || !this.buildMode) return;
    const root = buildingModel(buildingId, level, this.city.buildings[buildingId]?.color ?? '#ffffff');
    const materials: MeshLambertMaterial[] = [];
    root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const m = (mesh.material as MeshLambertMaterial).clone();
      m.transparent = true;
      m.opacity = GHOST_OPACITY;
      m.depthWrite = false;
      m.emissive.set(0x3a5f8f);
      mesh.material = m;
      mesh.castShadow = false;
      materials.push(m);
    });
    root.position.set(p.x, 3, p.z);
    root.renderOrder = 2;
    this.group.add(root);
    const under = this.models.get(p.plotId);
    if (under) under.root.visible = false;
    const marker = this.markers.get(p.plotId);
    if (marker) marker.visible = false;
    this.ghost = { root, plotId: p.plotId, key, materials };
  }

  private addLock(p: PlotDef): void {
    const root = new Group();
    const cover = new ModelBuilder();
    const inner = PLOT_SIZE - 12;
    cover.add(GEO.box, LOCK_COVER, 0, 3.4, 0, inner, 1.2, inner);
    // Diagonal stripes, clipped to the cover by keeping them short near the corners.
    for (let k = -2; k <= 2; k++) {
      const len = inner * Math.SQRT2 * (1 - Math.abs(k) * 0.33) - 10;
      const off = k * 26;
      cover.add(GEO.box, LOCK_STRIPE, off / Math.SQRT2, 4.1, -off / Math.SQRT2, 8, 0.4, len, 0, Math.PI / 4);
    }
    cover.build(root);
    const padlock = new Group();
    const lock = new ModelBuilder();
    lock.add(GEO.box, LOCK_BODY, 0, 0, 0, 30, 24, 10);
    lock.add(GEO.cyl, LOCK_SHACKLE, 0, 1, 5.4, 4, 1, 4, Math.PI / 2); // keyhole
    const shackle = new TorusGeometry(9, 2.6, 6, 14, Math.PI);
    lock.add(shackle, LOCK_SHACKLE, 0, 12, 0, 1, 1, 1);
    shackle.dispose();
    lock.add(GEO.box, LOCK_SHACKLE, -9, 13, 0, 5.2, 4, 5.2);
    lock.add(GEO.box, LOCK_SHACKLE, 9, 13, 0, 5.2, 4, 5.2);
    lock.build(padlock);
    padlock.position.y = 34;
    root.add(padlock);
    root.traverse((o) => { if ((o as Mesh).isMesh) o.castShadow = false; });
    root.position.set(p.x, 0, p.z);
    root.visible = false;
    this.group.add(root);
    this.locks.set(p.plotId, { root, padlock });
  }

  private refreshMarkers(): void {
    for (const [id, m] of this.markers) m.visible = this.buildMode && !this.models.has(id) && !this.locked.has(id) && this.ghost?.plotId !== id;
    for (const [id, l] of this.locks) l.root.visible = this.buildMode && this.locked.has(id);
    if (!this.buildMode) this.preview(null);
    this.selection.visible = this.buildMode && (this.selected != null || this.selectedPad != null);
    if (!this.buildMode) this.reach.visible = false;
  }

  private plot(plotId: string): PlotDef | undefined {
    return this.city.plots.find((p) => p.plotId === plotId);
  }
}

/** One building at a level; each level adds parts so growth is visible. */
function buildingModel(buildingId: string, level: number, accentHex: string): Group {
  const root = new Group();
  const b = new ModelBuilder();
  const accent = new MeshLambertMaterial({ color: accentHex });
  const house = (x: number, z: number, w = 34, h = 24) => {
    b.add(GEO.box, PLINTH, x, 1.5, z, w + 1.5, 3, 31.5);
    b.add(GEO.box, CREAM, x, h / 2, z, w, h, 30);
    const roof = new ConeGeometry(w * 0.78, 20, 4).rotateY(Math.PI / 4);
    b.add(roof, ROOF, x, h + 10, z, 1, 1, 30 / w);
    roof.dispose();
    b.add(GEO.box, accent, x - w * 0.22, 6.5, z + 15.3, 7, 11, 1); // front door
    b.add(GEO.box, GLASS, x + w * 0.2, h * 0.55, z + 15.3, 10, 8, 0.8); // front window
    b.add(GEO.box, GLASS, x, h * 0.55, z - 15.3, 14, 8, 0.8); // back window
  };

  if (buildingId === 'power_station') {
    const hallH = level >= 3 ? 36 : 28;
    b.add(GEO.box, CREAM, -12, hallH / 2, 0, 70, hallH, 52);
    b.add(GEO.box, GREY, -12, hallH + 2, 0, 74, 4, 56);
    b.add(GEO.box, PLINTH, -12, 2, 0, 72, 4, 54);
    b.add(GEO.box, accent, -12, hallH * 0.78, 26.5, 66, 3, 1); // accent band
    for (const x of [-34, -20, -6, 8]) b.add(GEO.box, GLASS, x, hallH * 0.45, 26.3, 9, 9, 0.8); // windows
    const tower = (z: number) => {
      b.add(GEO.cyl, WHITE, 36, 23, z, 15, 46, 15);
      b.add(GEO.cyl, accent, 36, 44, z, 15.5, 4, 15.5);
    };
    tower(-18);
    if (level >= 2) tower(22);
    if (level >= 3) for (const x of [-34, -12, 10]) b.add(GEO.box, DARK_BLUE, x, hallH + 7, 0, 18, 2, 40, 0, 0, 0.25);
  } else if (buildingId === 'water_plant') {
    const tank = (x: number, z: number) => {
      b.add(GEO.cyl, accent, x, 16, z, 22, 32, 22);
      b.add(GEO.sphere, WHITE, x, 32, z, 22, 8, 22);
    };
    tank(-24, level >= 2 ? -24 : 0);
    if (level >= 2) tank(-24, 26);
    b.add(GEO.box, WHITE, 28, 11, 18, 34, 22, 28); // pump house
    b.add(GEO.box, STEEL, 2, 6, 18, 24, 4, 4); // pipe
    if (level >= 3) {
      for (const [dx, dz] of [[-8, -8], [8, -8], [-8, 8], [8, 8]]) b.add(GEO.box, STEEL, 32 + dx, 22, -26 + dz, 3, 44, 3);
      b.add(GEO.sphere, accent, 32, 52, -26, 18, 14, 18); // water tower
    }
  } else if (buildingId === 'arsenal') {
    // Arsenal: a supply warehouse with an arched roof, roll-up doors and crates; a second hall at
    // level 2 and a loading crane at level 3. A store building, nothing aggressive about it.
    // A long hall running east-west, so its arched side and doors face the street (and the camera).
    const hall = (z: number) => {
      const len = 92, depth = 38;
      b.add(GEO.box, PLINTH, 0, 2, z, len + 2, 4, depth + 2);
      b.add(GEO.box, CREAM, 0, 12, z, len, 20, depth);
      // Arched roof: a half cylinder lying along the hall (its lower half hides inside the walls).
      b.add(GEO.cyl, GREY, 0, 22, z, 11, len + 2, depth / 2 + 1, 0, 0, Math.PI / 2);
      // Rib lines across the roof.
      for (const x of [-30, -10, 10, 30]) b.add(GEO.cyl, STEEL, x, 22, z, 11.6, 1.2, depth / 2 + 1.6, 0, 0, Math.PI / 2);
      for (const dx of [-24, 24]) {
        b.add(GEO.box, accent, dx, 9, z + depth / 2 + 0.6, 20, 16, 1); // roll-up doors
        for (let k = 0; k < 3; k++) b.add(GEO.box, STEEL, dx, 4 + k * 5, z + depth / 2 + 1.2, 20, 0.8, 0.6);
      }
      b.add(GEO.box, GLASS, 0, 13, z + depth / 2 + 0.6, 10, 6, 0.8);
    };
    hall(level >= 2 ? -38 : -14);
    if (level >= 2) hall(8);
    // Supply crates on the apron in front (more with every level).
    const crates = level === 1 ? 3 : level === 2 ? 5 : 7;
    for (let i = 0; i < crates; i++) {
      const x = -42 + (i % 4) * 16, z = (level >= 2 ? 42 : 22) + Math.floor(i / 4) * 12;
      b.add(GEO.box, i % 2 ? accent : DARK_BLUE, x, 5, z, 12, 10, 10);
      b.add(GEO.box, STEEL, x, 10.4, z, 12.4, 0.8, 10.4);
    }
    if (level >= 3) {
      // Loading crane beside the halls.
      b.add(GEO.box, STEEL, 50, 26, 40, 4, 52, 4);
      b.add(GEO.box, accent, 36, 52, 40, 36, 4, 4);
      b.add(GEO.box, STEEL, 22, 42, 40, 1, 18, 1);
      b.add(GEO.box, DARK_BLUE, 22, 31, 40, 10, 8, 8);
    }
  } else if (buildingId === 'radar') {
    // Radar station: an operations hut and a lattice mast with a tilted dish; the mast grows at
    // level 2 and a second, smaller dish and a beacon join at level 3.
    b.add(GEO.box, PLINTH, -22, 2, 10, 46, 4, 34);
    b.add(GEO.box, CREAM, -22, 12, 10, 42, 18, 30); // operations hut
    b.add(GEO.box, GREY, -22, 22, 10, 45, 3, 33);
    b.add(GEO.box, GLASS, -22, 13, 25.3, 26, 7, 0.8);
    b.add(GEO.box, accent, -22, 19, 25.4, 42, 2, 0.8); // accent band
    const mastH = level >= 2 ? 64 : 48;
    for (const [dx, dz] of [[-5, -5], [5, -5], [-5, 5], [5, 5]]) b.add(GEO.box, STEEL, 24 + dx, mastH / 2, -8 + dz, 2.4, mastH, 2.4);
    for (let y = 10; y < mastH; y += 12) b.add(GEO.box, STEEL, 24, y, -8, 12, 1.2, 12); // lattice rings
    b.add(GEO.box, DARK_BLUE, 24, mastH + 2, -8, 14, 4, 14); // turntable
    // Dish: a flattened sphere tilted toward the sky, with its feed arm.
    b.add(GEO.cyl, WHITE, 24, mastH + 10, -8, 13, 2, 13, 0.9, 0, 0);
    b.add(GEO.cyl, accent, 24, mastH + 10.4, -7.6, 13.8, 1, 13.8, 0.9, 0, 0); // rim
    b.add(GEO.cyl, STEEL, 24, mastH + 13, -4, 0.8, 10, 0.8, 0.9, 0, 0); // feed arm
    if (level >= 3) {
      b.add(GEO.cyl, STEEL, -34, 30, 0, 2, 20, 2);
      b.add(GEO.cyl, WHITE, -34, 42, 0, 7, 1.4, 7, 0.9, 0, 0);
      b.add(GEO.sphere, accent, 24, mastH + 20, -8, 3, 3, 3); // beacon
    }
  } else {
    // Homes: two houses, then four, then an apartment block joins them.
    house(-28, -28);
    house(28, 28);
    if (level >= 2) {
      house(28, -28);
      house(-28, 28);
    }
    if (level >= 3) {
      b.add(GEO.box, CREAM, 0, 30, 0, 30, 60, 26);
      b.add(GEO.box, GREY, 0, 61.5, 0, 31.5, 3, 27.5); // parapet
      for (let y = 12; y < 58; y += 12) {
        for (const s of [-1, 1]) b.add(GEO.box, GLASS, s * 7, y, 13.3, 9, 6, 0.8);
        b.add(GEO.box, accent, 0, y - 4.5, 13.6, 28, 1, 1.4); // floor band
      }
    }
  }
  b.build(root);
  return root;
}
