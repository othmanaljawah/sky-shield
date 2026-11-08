// Build mode in 3D: plot pads around the city, "+" markers on empty plots (Build mode only),
// a selection ring, the city buildings (whose models grow with every level), and the player's
// defences standing on their launch pads, with the reach of the selected one.
// Original, toy-like shapes.

import { BoxGeometry, BufferGeometry, ConeGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, TorusGeometry } from 'three';
import type { PlacedBuilding } from '../core/Profile';
import type { CityDef, DefenseDef, InterceptorLevel, PadDef, PlotDef } from '../core/types';
import { defenseModel, GEO, ModelBuilder, reachGeometry } from './StageView3D';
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

const PAD = new MeshLambertMaterial({ color: 0xd8dfc8 });
const PAD_EDGE = new MeshLambertMaterial({ color: 0x9fae8c });
const MARK = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 });
const SELECT = new MeshBasicMaterial({ color: 0xffd34d });
const WHITE = new MeshLambertMaterial({ color: 0xffffff });
const CREAM = new MeshLambertMaterial({ color: 0xf3ead2 });
const GREY = new MeshLambertMaterial({ color: 0x8c93a3 });
const DARK_BLUE = new MeshLambertMaterial({ color: 0x2f4b7c });
const ROOF = new MeshLambertMaterial({ color: 0xe0645a });
const STEEL = new MeshLambertMaterial({ color: 0x6f7a90 });
const FENCE = new MeshLambertMaterial({ color: 0xff922b });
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
    }
    pads.build(this.group);
    this.group.traverse((o) => { if ((o as Mesh).isMesh) { o.castShadow = false; o.receiveShadow = true; } });

    for (const p of city.plots) {
      const m = new Group();
      m.add(new Mesh(new BoxGeometry(46, 3, 12), MARK), new Mesh(new BoxGeometry(12, 3, 46), MARK));
      m.position.set(p.x, 6, p.z);
      m.visible = false;
      this.markers.set(p.plotId, m);
      this.group.add(m);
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
      m.root.removeFromParent();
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
  }

  private refreshMarkers(): void {
    for (const [id, m] of this.markers) m.visible = this.buildMode && !this.models.has(id);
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
    b.add(GEO.box, CREAM, x, h / 2, z, w, h, 30);
    const roof = new ConeGeometry(w * 0.78, 20, 4).rotateY(Math.PI / 4);
    b.add(roof, ROOF, x, h + 10, z, 1, 1, 30 / w);
    roof.dispose();
    b.add(GEO.box, accent, x, h * 0.35, z + 15.5, 8, 12, 1); // front door
  };

  if (buildingId === 'power_station') {
    const hallH = level >= 3 ? 36 : 28;
    b.add(GEO.box, CREAM, -12, hallH / 2, 0, 70, hallH, 52);
    b.add(GEO.box, GREY, -12, hallH + 2, 0, 74, 4, 56);
    b.add(GEO.box, accent, -12, hallH * 0.55, 26.5, 50, 6, 1); // yellow stripe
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
      b.add(GEO.box, accent, 0, 61, 0, 34, 4, 30);
    }
  }
  b.build(root);
  return root;
}
