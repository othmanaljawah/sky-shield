// The 3D world, drawn by three.js inside Phaser's own WebGL context (one canvas, one GPU context).
//
// The battle map (StageSim) is the ground seen from above: map (x, y) is world (x, z) around the
// city centre, and threats fly at FLIGHT_ALT above it. Taps are turned into map points by casting
// a ray from the camera to that flight height, so a tap lands exactly where the player sees a threat.
//
// Three camera modes:
//  - 'stage': the defence view (Defense mode), framed so the whole view circle fits any screen;
//             the player can turn it all the way round, zoom it and swing it to a threat (BattleView).
//  - 'city':  free city-builder camera (pan, pinch zoom, limited rotation), see CityCamera.
//  - 'menu':  a slow drift behind the title screen.

import {
  AmbientLight, BoxGeometry, BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide,
  Fog, Group, HemisphereLight, LOD, Mesh, MeshBasicMaterial, MeshLambertMaterial, Object3D, PCFSoftShadowMap, PerspectiveCamera,
  CircleGeometry, Float32BufferAttribute, PlaneGeometry, Quaternion, Raycaster, RepeatWrapping, Scene, SphereGeometry, SRGBColorSpace, Vector2, Vector3, WebGLRenderer,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type Phaser from 'phaser';
import type { CityDef, WorldDef } from '../core/types';
import { CityCameraState, CityControls, wrapAngle } from './CityCamera';
import { BattleControls } from './BattleControls';
import { CityView3D } from './CityView3D';
import { CityLife, nightAmount, ROADS, type Spot } from './CityLife';
import type { VehicleKind } from './Vehicles';
import { STREETS } from './Traffic';
import { AIRFIELD, buildDistricts, clockTower, DISTRICTS, FLAG_POLES } from './CityDistricts';
import { paint, seeded, shade, wallBlock } from './geometry';
import { PALETTE } from './palette';
import { buildTerrain, ISLAND, islandRadius, onOpenLand } from './Terrain';

const FOV = 35;
/** How steeply the defence camera looks down (radians from horizontal). */
const STAGE_PITCH = (56 * Math.PI) / 180;
/** World z of the city centre (the map's origin). */
export const CITY_CENTER_Z = -300;
/** Height at which threats fly and interceptors burst (world units). */
export const FLIGHT_ALT = 160;
/** Battle zoom limits: below 1 shows more than the view circle, above 1 moves closer. */
export const BATTLE_ZOOM = { min: 0.75, max: 1.8 };
/** How fast the battle camera eases toward a new angle, zoom or focus (per second). */
const BATTLE_EASE = 7;

/** Landscape and portrait game-canvas sizes (Phaser's drawing buffer). */
export const SCREEN_SIZES = { landscape: { width: 1600, height: 900 }, portrait: { width: 900, height: 1600 } };
const SKY = 0xa6d6f5;
/** City dome height (world units): over every building, up to the threats' flight height. */
export const DOME_HEIGHT = 175;
/** Seconds to glide between camera modes (never into 'stage', which must be exact for aiming). */
const BLEND_SECONDS = 0.7;

const UP = new Vector3(0, 1, 0);

/** One lighting set-up, used by the real lights and when baking light into static scenery. */
const LIGHT = {
  // Warm sun, cool sky fill: the miniature "warm light, cool shadows" look.
  sky: 0xe6f0ff, ground: 0x6a9a5a, hemi: 1.55, ambient: 0.33, sun: 0xffe7c2, sunIntensity: 2.0,
  sunDir: new Vector3(-900, 1400, 900),
};

export type ViewMode = 'menu' | 'stage' | 'city';
export type Quality = 'low' | 'medium' | 'high';

/** What each quality level changes. See docs/PERF_BUDGETS.md for the resulting budgets. */
export const QUALITY_PRESETS: Record<Quality, {
  /** Share of countryside trees and houses that are built. */
  density: number;
  bushes: boolean;
  clouds: number;
  /** Camera distance beyond which a countryside chunk switches to its simple model. */
  lodDistance: number;
  /** Real-time lighting and sun shadows; otherwise lighting is baked into vertex colours. */
  shadows: boolean;
  /** City life: cars on the street network, buses, and citizens on the square and sidewalks. */
  cars: number;
  /** Vehicle types the cars are drawn from (one draw call each; see Vehicles.ts). */
  vehicles: VehicleKind[];
  buses: number;
  people: number;
  /** Birds over the city outside battles, waving flags and the coastline ripple ring. */
  birds: number;
  flags: boolean;
  ripples: boolean;
}> = {
  low: { density: 0.5, bushes: false, clouds: 3, lodDistance: 1700, shadows: false, cars: 8, vehicles: ['sedan', 'suv', 'van'], buses: 1, people: 12, birds: 0, flags: false, ripples: false },
  medium: {
    density: 1, bushes: true, clouds: 7, lodDistance: 2600, shadows: false, cars: 14,
    vehicles: ['sedan', 'suv', 'taxi', 'compact', 'van', 'pickup', 'sedan', 'delivery', 'police', 'compact', 'suv', 'ambulance'], buses: 2, people: 24, birds: 8, flags: true, ripples: true },
  high: {
    density: 1.35, bushes: true, clouds: 9, lodDistance: 3800, shadows: true, cars: 20,
    vehicles: ['sedan', 'suv', 'taxi', 'compact', 'van', 'sports', 'pickup', 'sedan', 'delivery', 'police', 'compact', 'suv', 'ambulance', 'taxi', 'fire'], buses: 3, people: 36, birds: 12, flags: true, ripples: true },
};

/** Night look: sky colour and the tint multiplied into unlit (baked) scenery at full night. */
const NIGHT_SKY = 0x1c2a4f;
const NIGHT_TINT = new Color(0.22, 0.26, 0.46);
const WINDOW_GLOW = 0xffd479;

/** Downtown towers stand inside this radius around the city centre (under the dome). */
const DOWNTOWN_RADIUS = 150;


/** Countryside chunk size (world units): each chunk is one LOD object with two merged meshes. */
const CHUNK = 1000;

export interface RenderStats {
  drawCalls: number;
  triangles: number;
  textures: number;
  geometries: number;
}

export class World3D {
  private renderer: WebGLRenderer | null = null;
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  /** Battle map (radii, pads) the defence view is built around. */
  readonly def: WorldDef;
  /** Game-canvas size in game pixels (1600x900 landscape or 900x1600 portrait). */
  screen = { ...SCREEN_SIZES.landscape };
  /** The city's protective dome (tinted by the stage view). */
  readonly dome: Mesh<SphereGeometry, MeshLambertMaterial>;
  readonly domeRim: Mesh<BufferGeometry, MeshBasicMaterial>;
  readonly city = new CityCameraState();
  quality: Quality;

  private readonly sun: DirectionalLight;
  private readonly hemi: HemisphereLight;
  private readonly ambient: AmbientLight;
  /** Unlit scenery materials, darkened at night (lit ones darken with the lights). */
  private tintables: { mat: MeshBasicMaterial; base: Color }[] = [];
  private wallMat: MeshLambertMaterial | null = null;
  private lampMat: MeshBasicMaterial | null = null;
  private life: CityLife | null = null;
  /** Day/night clock (seconds); it runs outside stages only. */
  private clock = 0;
  /** Current darkness 0..1 (see nightAmount); in stages it is stageDusk (0 unless a dusk stage). */
  night = 0;
  /** Debug/test override for the time of day (0..1), or null for the clock. */
  nightOverride: number | null = null;
  /** Battle light on dusk stages (StageDef.dusk); 0 keeps battles in daylight. */
  stageDusk = 0;
  private readonly nightWindows = nightWindowTexture();
  /** Current sky colour (changes with night). */
  private readonly sky = new Color(SKY);
  /** Everything rebuilt when the quality level changes. */
  private scenery = new Group();
  /** Defence camera pose at angle 0 and zoom 1: looks at stageTarget from stageTarget + stageOffset. */
  private readonly stageTarget = new Vector3();
  private readonly stageOffset = new Vector3();
  /** How far stageTarget sits from the city centre toward the top of the screen (framing). */
  private stageShift = 0;
  /**
   * The player's battle view: angle round the city (radians), zoom, and a focus point (map
   * offset of the pivot). Each eases toward its target so turns and swings are smooth.
   */
  readonly battle = { yaw: 0, zoom: 1, fx: 0, fy: 0, toYaw: 0, toZoom: 1, toFx: 0, toFy: 0 };
  private readonly raycaster = new Raycaster();
  private readonly ndc = new Vector2();
  private readonly tmp = new Vector3();
  private clouds: Group[] = [];
  /** Created once and kept: a texture re-created after start-up drew blank in the shared GL context. */
  private readonly windows = windowTexture();
  private controls: CityControls | null = null;
  private mode: ViewMode = 'menu';
  private time = 0;
  private shakeLeft = 0;
  private shakeTotal = 0;
  private shakeAmount = 0;
  private blend: { t: number; pos: Vector3; quat: Quaternion } | null = null;
  /** Build mode plots and buildings (absent in unit tests that build the world without a city). */
  readonly cityView: CityView3D | null = null;
  /** Called with the tapped plot or launch pad (or null for empty ground) while in the city view. */
  onCityTap: ((hit: { kind: 'plot' | 'pad'; id: string } | null) => void) | null = null;

  constructor(world: WorldDef, quality: Quality = 'medium', cityDef?: CityDef, screen = SCREEN_SIZES.landscape) {
    this.def = world;
    this.screen = { ...screen };
    if (cityDef) {
      this.cityView = new CityView3D(cityDef);
      this.scene.add(this.cityView.group);
    }
    this.quality = quality;
    this.scene.fog = new Fog(SKY, 2600, 7600);

    this.camera = new PerspectiveCamera(FOV, screen.width / screen.height, 10, 12000);
    this.frameStage();

    this.hemi = new HemisphereLight(LIGHT.sky, LIGHT.ground, LIGHT.hemi);
    this.ambient = new AmbientLight(0xffffff, LIGHT.ambient);
    this.scene.add(this.hemi, this.ambient);
    this.sun = new DirectionalLight(LIGHT.sun, LIGHT.sunIntensity);
    this.sun.target.position.set(0, 0, -300);
    this.sun.position.copy(this.sun.target.position).add(LIGHT.sunDir);
    const sc = this.sun.shadow.camera;
    sc.left = -1700; sc.right = 1700; sc.top = 1300; sc.bottom = -1300; sc.near = 100; sc.far = 4500;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0008;
    this.scene.add(this.sun, this.sun.target);

    // Dome: a flattened half-sphere over the city; its edge is where threats hit the base.
    const r = world.baseRadius;
    this.dome = new Mesh(
      new SphereGeometry(1, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2),
      new MeshLambertMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.25, depthWrite: false, side: DoubleSide, emissive: 0x2a5a70 }),
    );
    this.dome.scale.set(r, DOME_HEIGHT, r);
    this.dome.position.set(0, 0, CITY_CENTER_Z);
    this.dome.renderOrder = 2;
    // Hidden at rest: battles show it only while the energy shield is on or the city is hit.
    this.dome.visible = false;
    this.scene.add(this.dome);
    const rimGeo = new CylinderGeometry(1, 1, 6, 48, 1, true);
    this.domeRim = new Mesh(rimGeo, new MeshBasicMaterial({ color: 0xbff4ff, transparent: true, opacity: 0.8, depthWrite: false }));
    this.domeRim.scale.set(r, 1, r);
    this.domeRim.position.set(0, 3, CITY_CENTER_Z);
    this.scene.add(this.domeRim);

    this.buildScenery();
  }

  /**
   * Places the defence camera so the whole view circle (at the ground and at flight height) fits
   * inside the part of the screen the HUD leaves free, in landscape and portrait alike. The same
   * circle is shown on the short side of the screen in both layouts, so play is the same in both.
   */
  private frameStage(): void {
    const { width, height } = this.screen;
    const portrait = height > width;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    // Free area in normalised device coordinates (-1..1): top bar, and the launcher dock in portrait.
    const top = 1 - 2 * (portrait ? 0.12 : 0.1);
    const bottom = -1 + 2 * (portrait ? 0.15 : 0.03);
    const side = 1 - 2 * 0.03;
    const R = this.def.viewRadius;
    const pts: Vector3[] = [];
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      for (const h of [0, FLIGHT_ALT]) pts.push(new Vector3(Math.cos(a) * R, h, CITY_CENTER_Z + Math.sin(a) * R));
    }
    const p = new Vector3();
    const place = (dist: number, shift: number) => {
      this.stageShift = shift;
      this.stageTarget.set(0, FLIGHT_ALT * 0.5, CITY_CENTER_Z + shift);
      this.stageOffset.set(0, Math.sin(STAGE_PITCH) * dist, Math.cos(STAGE_PITCH) * dist);
      this.placeStageCamera(0, 0, 0, false);
    };
    const bounds = () => {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const q of pts) {
        p.copy(q).project(this.camera);
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
      }
      return { minX, maxX, minY, maxY };
    };
    let shift = 0;
    for (let iter = 0; iter < 6; iter++) {
      // Closest camera distance at which the circle fits (binary search).
      let lo = 300, hi = 30000;
      for (let k = 0; k < 40; k++) {
        const mid = (lo + hi) / 2;
        place(mid, shift);
        const b = bounds();
        if (b.minX >= -side && b.maxX <= side && b.minY >= bottom && b.maxY <= top) hi = mid; else lo = mid;
      }
      place(hi, shift);
      // Centre the circle vertically in the free area by sliding the view north or south.
      const b = bounds();
      const off = (b.maxY + b.minY) / 2 - (top + bottom) / 2;
      if (Math.abs(off) < 0.002) break;
      shift -= (off / (b.maxY - b.minY)) * 2 * R;
    }
  }

  /** Switches between the landscape and portrait canvas sizes (app/orientation.ts). */
  setScreen(width: number, height: number): void {
    if (width === this.screen.width && height === this.screen.height) return;
    this.screen = { width, height };
    this.frameStage();
    if (this.mode === 'city') this.city.apply(this.camera);
    this.blend = null;
  }

  /** Map point (x, y) at height h -> world position. */
  mapToWorld(x: number, y: number, h = FLIGHT_ALT, out = new Vector3()): Vector3 {
    return out.set(x, h, CITY_CENTER_Z + y);
  }

  /** World position -> game-canvas pixel, or null when it is behind the camera. */
  project(v: Vector3): { x: number; y: number } | null {
    const p = this.tmp.copy(v).applyMatrix4(this.camera.matrixWorldInverse);
    if (p.z > -this.camera.near) return null;
    p.copy(v).project(this.camera);
    return { x: ((p.x + 1) / 2) * this.screen.width, y: ((1 - p.y) / 2) * this.screen.height };
  }

  /** Map point at height h -> game-canvas pixel (null when behind the camera). */
  projectMap(x: number, y: number, h = FLIGHT_ALT): { x: number; y: number } | null {
    return this.project(this.mapToWorld(x, y, h, this.tmp2));
  }
  private readonly tmp2 = new Vector3();

  /** Game-canvas pixel -> the map point under it at height h (where the tap ray crosses that height). */
  screenToMap(gx: number, gy: number, h = FLIGHT_ALT): { x: number; y: number } | null {
    this.ndc.set((gx / this.screen.width) * 2 - 1, 1 - (gy / this.screen.height) * 2);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const { origin, direction } = this.raycaster.ray;
    if (Math.abs(direction.y) < 1e-6) return null;
    const t = (h - origin.y) / direction.y;
    if (t <= 0) return null;
    return { x: origin.x + direction.x * t, y: origin.z + direction.z * t - CITY_CENTER_Z };
  }

  get shadowsOn(): boolean {
    return QUALITY_PRESETS[this.quality].shadows;
  }

  setMode(mode: ViewMode): void {
    // Glide between the title drift and the city view; the defence view is always exact.
    this.blend = mode === 'stage' || mode === this.mode ? null : { t: 0, pos: this.camera.position.clone(), quat: this.camera.quaternion.clone() };
    this.mode = mode;
    this.time = 0;
    // Lets the page style follow the view (styles.css: lighter vignette and no edge blur in battle).
    if (typeof document !== 'undefined') document.documentElement.dataset.view = mode;
    this.shakeLeft = 0;
    this.controls?.setEnabled(mode === 'city');
    this.cityView?.setBuildMode(mode === 'city');
    this.cityView?.setDefensesVisible(mode !== 'stage');
    this.life?.setBirdsVisible(mode !== 'stage');
    if (mode === 'stage') {
      this.applyNight(0);
      this.resetBattleView(true);
    }
    if (mode === 'city') this.city.apply(this.camera);
    else this.placeStageCamera(0, 0);
    if (this.blend) this.applyBlend(0);
  }

  // ---------- battle view (turn, zoom, focus) ----------

  /** Turns the battle view round the city (radians; positive turns the scene clockwise on screen). */
  turnBattle(delta: number): void {
    if (Number.isFinite(delta)) this.battle.toYaw += delta;
  }

  /** Zooms the battle view; factor > 1 moves closer. */
  zoomBattle(factor: number): void {
    if (!(factor > 0) || !Number.isFinite(factor)) return;
    const b = this.battle;
    b.toZoom = Math.min(BATTLE_ZOOM.max, Math.max(BATTLE_ZOOM.min, b.toZoom * factor));
    if (b.toZoom <= 1) b.toFx = b.toFy = 0; // zoomed out: everything fits, no need to look off-centre
  }

  /**
   * Swings the battle view so a map point (an incoming threat) is at the top of the screen, on
   * the far side of the city. Zoomed in, the view also slides toward it so it is on screen.
   */
  focusBattle(x: number, y: number): void {
    const b = this.battle;
    const phi = Math.atan2(y, x);
    const yaw = Math.atan2(-Math.cos(phi), -Math.sin(phi));
    b.toYaw = b.yaw + wrapAngle(yaw - b.yaw);
    const slide = Math.max(0, 1 - 1 / b.toZoom) * Math.min(Math.hypot(x, y), this.def.viewRadius);
    b.toFx = Math.cos(phi) * slide;
    b.toFy = Math.sin(phi) * slide;
  }

  /** Back to the starting battle view (angle 0, whole circle in view). */
  resetBattleView(instant = false): void {
    const b = this.battle;
    b.toYaw = instant ? 0 : b.yaw + wrapAngle(-b.yaw);
    b.toZoom = 1;
    b.toFx = b.toFy = 0;
    if (instant) Object.assign(b, { yaw: 0, zoom: 1, fx: 0, fy: 0 });
  }

  /** Screen-up direction of the battle view as a map angle (radians; 0 = east, π/2 = south). */
  get battleUpAngle(): number {
    const yaw = this.battle.yaw;
    return Math.atan2(-Math.cos(yaw), -Math.sin(yaw));
  }

  private easeBattle(dt: number): boolean {
    const b = this.battle;
    const k = 1 - Math.exp(-BATTLE_EASE * dt);
    const before = b.yaw + b.zoom + b.fx + b.fy;
    b.yaw += (b.toYaw - b.yaw) * k;
    b.zoom += (b.toZoom - b.zoom) * k;
    b.fx += (b.toFx - b.fx) * k;
    b.fy += (b.toFy - b.fy) * k;
    return Math.abs(b.yaw + b.zoom + b.fx + b.fy - before) > 1e-7;
  }

  /** Switches the quality level: rebuilds the scenery and turns sun shadows on or off. */
  setQuality(q: Quality): void {
    if (q === this.quality) return;
    this.quality = q;
    this.buildScenery();
    this.applyShadowSetting();
  }

  shake(seconds: number, amount: number): void {
    this.shakeLeft = this.shakeTotal = seconds;
    this.shakeAmount = amount;
  }

  /** Draw calls, triangles and GPU resources of the last frame (shown with ?debug). */
  stats(): RenderStats {
    const info = this.renderer?.info;
    return {
      drawCalls: info?.render.calls ?? 0,
      triangles: info?.render.triangles ?? 0,
      textures: info?.memory.textures ?? 0,
      geometries: info?.memory.geometries ?? 0,
    };
  }

  /**
   * Connects to Phaser's WebGL2 context once Phaser has booted. Sharing the context (instead of a
   * second canvas underneath) means the browser no longer has to combine two full-screen GPU
   * layers every frame, which was slow on the emulated budget phone.
   */
  attach(game: Phaser.Game): void {
    const pr = game.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
    const r = new WebGLRenderer({ canvas: game.canvas, context: pr.gl as WebGL2RenderingContext, antialias: false });
    r.autoClear = false;
    r.outputColorSpace = SRGBColorSpace;
    r.setClearColor(this.skyColor());
    r.shadowMap.type = PCFSoftShadowMap; // soft sun shadows (High only)
    this.renderer = r;
    this.applyShadowSetting();
    this.controls = new CityControls(game.canvas, this.city, this.camera, (ground) => {
      const pad = this.cityView?.padAt(ground.x, ground.z);
      const plot = this.cityView?.plotAt(ground.x, ground.z);
      this.onCityTap?.(pad ? { kind: 'pad', id: pad } : plot ? { kind: 'plot', id: plot } : null);
    });
    this.controls.setEnabled(this.mode === 'city');
    this.battleControls = new BattleControls(game.canvas, this);
  }

  /** Two-finger turn and pinch, wheel and keys for the battle view (null in unit tests). */
  battleControls: BattleControls | null = null;

  get mode3d(): ViewMode {
    return this.mode;
  }

  /** Adds the 3D world as the bottom layer of a Phaser scene; Phaser's 2D effects draw over it. */
  addTo(scene: Phaser.Scene): void {
    const layer = scene.add.extern().setDepth(-1000);
    (layer as unknown as { render: (r: Phaser.Renderer.WebGL.WebGLRenderer) => void }).render = (pr) => this.draw(pr);
  }

  private draw(pr: Phaser.Renderer.WebGL.WebGLRenderer): void {
    const r = this.renderer;
    if (!r) return;
    // Hand the GL state from Phaser to three.js and back again.
    pr.pipelines.clear();
    r.resetState();
    // Phaser keeps a fixed 1600x900 drawing buffer and only scales the canvas on screen.
    r.setViewport(0, 0, pr.width, pr.height);
    // resetState() forgets the clear colour, so set it every frame (it shows above the horizon in portrait).
    r.setClearColor(this.sky);
    r.clear();
    r.render(this.scene, this.camera);
    r.resetState();
    pr.pipelines.rebind();
  }

  /** Advances clouds and camera motion; drawing happens in Phaser's render pass (see addTo). */
  update(dt: number): void {
    this.time += dt;
    this.cityView?.update(dt);
    if (this.mode !== 'stage') this.clock += dt;
    const night = this.mode === 'stage' ? this.stageDusk : this.nightOverride ?? nightAmount(this.clock);
    if (Math.abs(night - this.night) > 0.002 || (night === 0 && this.night !== 0)) this.applyNight(night);
    this.life?.update(dt, this.night);
    // Water ripples: the foam ring round the coast breathes in and out.
    if (this.ripples) {
      const k = Math.sin(this.time * 0.9);
      this.ripples.scale.set(1 + k * 0.012, 1, 1 + k * 0.012);
      (this.ripples.material as MeshBasicMaterial).opacity = 0.35 + 0.2 * Math.sin(this.time * 1.3);
    }
    // Street lamps shimmer a little at night.
    if (this.lampMat && this.night > 0.3) {
      this.lampMat.color.setHex(0xffe08a).multiplyScalar(0.9 + 0.1 * Math.sin(this.time * 13) * Math.sin(this.time * 7.3));
    }
    for (const [i, c] of this.clouds.entries()) {
      c.position.x += dt * (12 + i * 3);
      if (c.position.x > 2600) c.position.x = -2600;
    }
    if (this.mode === 'menu') {
      // Slow, gentle turn around the city so the title screen feels alive.
      this.placeStageCamera(0, 0, Math.sin(this.time * 0.12) * 0.35);
    } else if (this.mode === 'city') {
      this.city.apply(this.camera);
    } else {
      const moved = this.easeBattle(dt);
      if (this.shakeLeft > 0) {
        this.shakeLeft = Math.max(0, this.shakeLeft - dt);
        const k = (this.shakeLeft / this.shakeTotal) * this.shakeAmount * this.def.viewRadius * 2;
        this.placeStageCamera((Math.random() - 0.5) * k, (Math.random() - 0.5) * k);
      } else if (moved || this.shakeTotal > 0) {
        this.shakeTotal = 0;
        this.placeStageCamera(0, 0);
      }
    }
    if (this.blend) this.applyBlend(dt);
  }

  /** Eases from the camera pose saved in setMode toward the pose the current mode just set. */
  private applyBlend(dt: number): void {
    const b = this.blend!;
    b.t = Math.min(1, b.t + dt / BLEND_SECONDS);
    const k = b.t * b.t * (3 - 2 * b.t);
    this.camera.position.lerpVectors(b.pos, this.camera.position, k);
    this.camera.quaternion.slerpQuaternions(b.quat, this.camera.quaternion, k);
    if (b.t >= 1) this.blend = null;
  }

  /**
   * Defence camera pose, optionally shaken (dx, dy world units) or turned further round the city
   * (extraYaw radians). In battle the player's angle, zoom and focus apply too (useBattle).
   */
  private placeStageCamera(dx: number, dy: number, extraYaw = 0, useBattle = this.mode === 'stage'): void {
    const b = this.battle;
    const yaw = (useBattle ? b.yaw : 0) + extraYaw;
    const zoom = useBattle ? b.zoom : 1;
    // Pivot: the framing point turns with the view; the focus slides it toward a threat.
    const pivot = this.tmp2.set(0, 0, this.stageShift).applyAxisAngle(UP, yaw);
    pivot.x += useBattle ? b.fx : 0;
    pivot.z += CITY_CENTER_Z + (useBattle ? b.fy : 0);
    pivot.y = this.stageTarget.y;
    const off = this.tmp.copy(this.stageOffset).multiplyScalar(1 / zoom).applyAxisAngle(UP, yaw);
    this.camera.position.copy(pivot).add(off);
    this.camera.position.x += dx;
    this.camera.position.y += dy;
    this.camera.up.copy(UP);
    this.camera.lookAt(pivot.x + dx, pivot.y + dy, pivot.z);
    this.camera.updateMatrixWorld();
  }

  private applyShadowSetting(): void {
    const on = this.shadowsOn;
    this.sun.castShadow = on;
    if (this.renderer) this.renderer.shadowMap.enabled = on;
    // Materials compile differently with shadows on, so ask three.js to rebuild their shaders.
    this.scene.traverse((o) => {
      const m = (o as Mesh).material as Material | Material[] | undefined;
      if (m) (Array.isArray(m) ? m : [m]).forEach((x) => (x.needsUpdate = true));
    });
  }

  // ---------- day and night ----------

  private skyColor(): Color {
    return this.sky.set(SKY).lerp(new Color(NIGHT_SKY), this.night);
  }

  /** Registers an unlit material so night can darken it; returns it for chaining. */
  private tintable(mat: MeshBasicMaterial): MeshBasicMaterial {
    this.tintables.push({ mat, base: mat.color.clone() });
    return mat;
  }

  /** Sets the look for a darkness level (0 = day, 1 = night). */
  private applyNight(n: number, force = false): void {
    if (!force && n === this.night) return;
    this.night = n;
    const tint = new Color(1, 1, 1).lerp(NIGHT_TINT, n);
    for (const { mat, base } of this.tintables) mat.color.copy(base).multiply(tint);
    this.hemi.intensity = LIGHT.hemi * (1 - 0.8 * n);
    this.ambient.intensity = LIGHT.ambient * (1 - 0.4 * n);
    this.sun.intensity = LIGHT.sunIntensity * (1 - 0.9 * n);
    const sky = this.skyColor();
    (this.scene.fog as Fog).color.copy(sky);
    this.renderer?.setClearColor(sky);
    if (this.wallMat) this.wallMat.emissive.setHex(WINDOW_GLOW).multiplyScalar(n);
    if (this.lampMat) this.lampMat.color.setHex(0x8a8f99).lerp(new Color(0xffe08a), n);
    this.dome.material.emissive.setHex(0x2a5a70).lerp(new Color(0x3f8fc0), n);
  }

  /** Roads around the city block (where the cars drive) with street lamps that light up at night. */
  private buildRoads(): void {
    const { sideX, backZ, frontZ, width } = ROADS;
    const len = frontZ - backZ;
    this.scenery.add(
      this.flat(width, len, PALETTE.asphalt, -sideX, 0.65, (frontZ + backZ) / 2),
      this.flat(width, len, PALETTE.asphalt, sideX, 0.65, (frontZ + backZ) / 2),
      this.flat(sideX * 2 + width, width, PALETTE.asphalt, 0, 0.65, backZ),
    );
    // Lamp posts along the side and back roads (kept off the front road, where the launchers stand).
    const poles: BufferGeometry[] = [];
    const heads: BufferGeometry[] = [];
    const lamp = (x: number, z: number) => {
      poles.push(paint(new CylinderGeometry(1.5, 2, 34, 6).translate(x, 17, z), 0x5d6576));
      heads.push(new CylinderGeometry(4.5, 2.5, 6, 6).translate(x, 36, z)); // lantern (24 triangles; a sphere was 80)
    };
    for (let z = -120; z > backZ; z -= 170) { lamp(-sideX - width / 2 - 6, z); lamp(sideX + width / 2 + 6, z); }
    for (let x = -sideX + 140; x < sideX - 60; x += 200) lamp(x, backZ - width / 2 - 6);
    // District streets get lamps too on Medium and High (the school street and the hospital street).
    if (QUALITY_PRESETS[this.quality].density >= 1) {
      for (let x = -660; x <= 660; x += 220) { lamp(x + 40, STREETS.south - 21); lamp(x - 40, STREETS.north + 21); }
    }
    this.scenery.add(this.sceneryMesh(mergeGeometries(poles), { cast: false }));
    this.lampMat = new MeshBasicMaterial({ color: 0x8a8f99 });
    this.scenery.add(new Mesh(mergeGeometries(heads), this.lampMat));
  }

  // ---------- static scenery (merged into a few meshes per quality level) ----------

  private buildScenery(): void {
    disposeTree(this.scenery);
    this.scene.remove(this.scenery);
    for (const c of this.clouds) this.scene.remove(c);
    this.life?.dispose();
    this.tintables = [];
    this.scenery = new Group();
    this.scene.add(this.scenery);
    this.buildGround();
    this.buildRoads();
    this.buildCountryside();
    this.buildCity();
    this.buildClouds();
    const q = QUALITY_PRESETS[this.quality];
    this.life = new CityLife(q.cars, q.people, this.def.baseRadius + 28, CITY_CENTER_Z, seeded(21), q.buses, {
      birds: q.birds, flagPoles: q.flags ? FLAG_POLES : [], vehicleKinds: q.vehicles, spots: this.spots,
    });
    this.life.setBirdsVisible(this.mode !== 'stage');
    this.ripples = q.ripples ? this.buildRipples() : null;
    this.scenery.add(this.life.group);
    this.applyNight(this.night, true);
  }

  /** Where citizens wait or sit (bus stops, benches, cafes), from the districts. */
  private spots: Spot[] = [];

  /** Foam ring along the coast (one transparent mesh; Medium and High). */
  private ripples: Mesh | null = null;

  private buildRipples(): Mesh {
    const ring = (cx: number, cz: number, r: (a: number) => number, width: number, y: number): number[] => {
      const pos: number[] = [];
      const n = 96;
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
        const p = (a: number, rr: number) => [cx + Math.cos(a) * rr - ISLAND.x, y, cz + Math.sin(a) * rr - ISLAND.z];
        pos.push(...p(a0, r(a0)), ...p(a1, r(a1)), ...p(a0, r(a0) + width), ...p(a0, r(a0) + width), ...p(a1, r(a1)), ...p(a1, r(a1) + width));
      }
      return pos;
    };
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(ring(ISLAND.x, ISLAND.z, (a) => islandRadius(a) + 30, 24, ISLAND.seaY + 1), 3));
    const m = new Mesh(g, this.tintable(new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false })));
    // Positioned at the island centre so scaling breathes the ring outward evenly.
    m.position.set(ISLAND.x, 0, ISLAND.z);
    this.scenery.add(m);
    return m;
  }

  /** Lit (real lights + shadows, High) or baked (unlit, cheaper) material for vertex-coloured meshes. */
  private sceneryMesh(geo: BufferGeometry, opts: { map?: CanvasTexture | null; cast?: boolean } = {}): Mesh {
    const lit = this.shadowsOn;
    const map = opts.map ?? null;
    const mesh = lit
      ? new Mesh(geo, new MeshLambertMaterial({ vertexColors: true, map }))
      : new Mesh(bake(geo), this.tintable(new MeshBasicMaterial({ vertexColors: true, map })));
    mesh.castShadow = lit && (opts.cast ?? true);
    mesh.receiveShadow = lit;
    return mesh;
  }

  private flat(w: number, d: number, color: number, x: number, y: number, z: number): Mesh {
    const lit = this.shadowsOn;
    const m = new Mesh(new PlaneGeometry(w, d), lit ? new MeshLambertMaterial({ color }) : this.tintable(new MeshBasicMaterial({ color })));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    m.receiveShadow = lit;
    return m;
  }

  private buildGround(): void {
    const { frontZ, sideX, width } = ROADS;
    // The island (sea, cliff, beach, grass tones, farmland, lake, river, paths, hills): one mesh.
    this.scenery.add(this.sceneryMesh(mergeGeometries(buildTerrain(QUALITY_PRESETS[this.quality].density, seeded(17), inCityArea)), { cast: false }));
    this.scenery.add(
      // Front road of the loop round the city, with a centre line.
      this.flat(sideX * 2 + width, width, PALETTE.asphalt, 0, 0.6, frontZ),
    );
    // Round paved square under the dome, and the launch pads around it.
    const square = Math.max(this.def.baseRadius, ...this.def.pads.map((p) => Math.hypot(p.x, p.y))) + 45;
    const parts: BufferGeometry[] = [paint(new CylinderGeometry(square + 6, square + 6, 0.8, 48).translate(0, 0.4, CITY_CENTER_Z), PALETTE.plazaEdge),
      paint(new CylinderGeometry(square, square, 1, 48).translate(0, 0.5, CITY_CENTER_Z), PALETTE.plaza)];
    for (const p of this.def.pads) {
      parts.push(paint(new CylinderGeometry(38, 40, 4, 20).translate(p.x, 2, CITY_CENTER_Z + p.y), PALETTE.padRing));
      parts.push(paint(new CylinderGeometry(30, 30, 4.4, 20).translate(p.x, 2.2, CITY_CENTER_Z + p.y), PALETTE.padCentre));
    }
    this.scenery.add(this.sceneryMesh(mergeGeometries(parts), { cast: false }));
  }

  /**
   * Hills, fields, little houses and trees outside the dome. Trees and houses are grouped into
   * chunks; each chunk is a level-of-detail object with a full model and a simple one for distance.
   */
  private buildCountryside(): void {
    const q = QUALITY_PRESETS[this.quality];
    const rand = seeded(7);
    const place = (out: BufferGeometry[], geo: BufferGeometry, color: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0) => {
      geo.scale(sx, sy, sz);
      if (ry) geo.rotateY(ry);
      geo.translate(x, y, z);
      out.push(paint(geo, color));
    };
    // Trees and houses, sorted into chunks with a detailed and a simple version.
    const chunks = new Map<string, { cx: number; cz: number; hi: BufferGeometry[]; lo: BufferGeometry[] }>();
    const chunkFor = (x: number, z: number) => {
      const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
      const key = `${cx},${cz}`;
      let c = chunks.get(key);
      if (!c) chunks.set(key, (c = { cx: (cx + 0.5) * CHUNK, cz: (cz + 0.5) * CHUNK, hi: [], lo: [] }));
      return c;
    };
    const count = Math.round(170 * q.density);
    for (let i = 0; i < count; i++) {
      const x = (rand() - 0.5) * 4600;
      const z = -300 + (rand() - 0.5) * 4600;
      const tree = rand() < 0.68;
      const s = 0.7 + rand() * 0.7;
      // Farm houses use the same size as the town's houses (consistent scale everywhere).
      const w = 30 + rand() * 14;
      const ry = rand() * 0.6 - 0.3;
      const green = rand() < 0.5 ? PALETTE.trees[0] : PALETTE.trees[2];
      // Only on open land (not in the sea, lake, river or on hill tops), clear of the city.
      if (inCityArea(x, z, 40) || !onOpenLand(x, z, tree ? 0 : 30)) continue;
      const c = chunkFor(x, z);
      if (tree) {
        place(c.hi, new CylinderGeometry(4, 5, 18, 6), PALETTE.trunk, x, 9 * s, z, s, s, s);
        place(c.hi, new ConeGeometry(20, 46, 7), green, x, (18 + 23) * s, z, s, s, s);
        place(c.lo, new ConeGeometry(20, 60, 4), green, x, 30 * s, z, s, s, s);
      } else {
        const colors = PALETTE.facades;
        const roofColor = PALETTE.roofs[i % 3];
        place(c.hi, new BoxGeometry(w, 24, 30), colors[i % colors.length], x, 12, z, 1, 1, 1, ry);
        place(c.hi, new ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4), roofColor, x, 24 + 9, z, w + 6, 18, 36, ry);
        // Soft shadow on the grass round the house (baked ambient occlusion).
        place(c.hi, new CircleGeometry(1, 10).rotateX(-Math.PI / 2), shade(PALETTE.grass, 0.85), x, 0.5, z, w * 0.8, 1, 26);
        // Simple version: walls and roof only.
        place(c.lo, new BoxGeometry(w, 24, 30), colors[i % colors.length], x, 12, z, 1, 1, 1, ry);
        place(c.lo, new ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4), roofColor, x, 24 + 9, z, w + 6, 18, 36, ry);
      }
    }
    // Low bushes along the near side of the road.
    if (q.bushes) {
      for (let i = 0; i < 40; i++) {
        const x = -2200 + i * 115 + rand() * 40;
        const z = DISTRICTS.maxZ + 30 + rand() * 40;
        if (!onOpenLand(x, z)) continue;
        const c = chunkFor(x, z);
        place(c.hi, new SphereGeometry(14, 8, 6), PALETTE.bush, x, 8, z, 1, 0.7, 1);
      }
    }
    for (const c of chunks.values()) {
      const lod = new LOD();
      lod.position.set(c.cx, 0, c.cz);
      const local = (parts: BufferGeometry[]) => mergeGeometries(parts).translate(-c.cx, 0, -c.cz);
      lod.addLevel(this.sceneryMesh(local(c.hi)), 0);
      if (c.lo.length) lod.addLevel(this.sceneryMesh(local(c.lo)), q.lodDistance);
      this.scenery.add(lod);
    }
  }

  /** Downtown under the dome: colourful towers with lit windows, tallest in the middle. */
  private buildCity(): void {
    const walls: BufferGeometry[] = [];
    const roofs: BufferGeometry[] = [];
    /** Soft dark patches under buildings: cheap baked ambient occlusion, part of the ground mesh. */
    const shadows: BufferGeometry[] = [];
    const rand = seeded(3);
    const colors = PALETTE.towers;
    const detailed = QUALITY_PRESETS[this.quality].density >= 1;
    const R = DOWNTOWN_RADIUS;
    let n = 0;
    for (let zc = -R + 30; zc <= R - 30; zc += 78) {
      let x = -R;
      while (x < R - 30) {
        const w = 40 + rand() * 26;
        const d = 40 + rand() * 20;
        const cxB = x + w / 2;
        // Only blocks that fit inside the round downtown, leaving the centre for the clock tower.
        if (Math.hypot(Math.abs(cxB) + w / 2, Math.abs(zc) + d / 2) > R + 12) { x += 24; continue; }
        if (Math.abs(cxB) < w / 2 + 22 && Math.abs(zc) < d / 2 + 22) { x += w + 8; continue; }
        const mid = 1 - Math.hypot(cxB, zc) / R;
        // Below the threats' flight height, so a building never hides a threat.
        const h = Math.min(FLIGHT_ALT - 25, 34 + rand() * 30 + mid * 70);
        const zz = CITY_CENTER_Z + zc;
        const cx = x + w / 2;
        const color = colors[n++ % colors.length];
        shadows.push(paint(new CircleGeometry(1, 10).rotateX(-Math.PI / 2).scale(w * 0.75, 1, d * 0.75).translate(cx, 1.05, zz), PALETTE.plazaEdge));
        // A plinth storey in a darker tone grounds every tower (Medium and High).
        if (detailed) roofs.push(paint(new BoxGeometry(w + 2, 6, d + 2).translate(cx, 3, zz), shade(color, 0.72)));
        if (h > 95) {
          // Tall towers step back near the top (same total height), crowned by a slim parapet.
          const body = Math.round(h * 0.72);
          walls.push(wallBlock(cx, zz, w, d, body, color));
          roofs.push(paint(new BoxGeometry(w + 1.5, 4, d + 1.5).translate(cx, body + 2, zz), PALETTE.parapet));
          walls.push(wallBlock(cx, zz, w * 0.68, d * 0.68, h - body - 4, shade(color, 1.04), 0, body + 4));
          roofs.push(paint(new BoxGeometry(w * 0.68 + 1.5, 4, d * 0.68 + 1.5).translate(cx, h + 2, zz), PALETTE.parapet));
          roofs.push(paint(new CylinderGeometry(0.8, 0.8, 16, 4).translate(cx + w * 0.18, h + 12, zz), PALETTE.dark)); // mast
        } else {
          walls.push(wallBlock(cx, zz, w, d, h, color));
          roofs.push(paint(new BoxGeometry(w + 1.5, 4, d + 1.5).translate(cx, h + 2, zz), PALETTE.parapet));
          // Rooftop plant: a low box (cheaper than the old round tops, and more believable).
          if (rand() < 0.55) roofs.push(paint(new BoxGeometry(w * 0.32, 7, d * 0.28).translate(cx - w * 0.15, h + 3.5, zz + d * 0.12), PALETTE.rooftop));
        }
        x += w + 8;
      }
    }
    // The landmark and the districts round the ring road join the same merged meshes (no extra draw calls).
    const tower = clockTower(0, CITY_CENTER_Z);
    const districts = buildDistricts(QUALITY_PRESETS[this.quality].density, seeded(5));
    this.spots = districts.spots;
    walls.push(...tower.walls, ...districts.walls);
    roofs.push(...tower.roofs, ...districts.roofs);
    for (const pl of districts.placed) {
      if (pl.kind === 'airfield' || pl.kind === 'park' || pl.kind === 'playground' || pl.kind === 'helipad') continue;
      shadows.push(paint(new CircleGeometry(pl.r * 0.95, 12).rotateX(-Math.PI / 2).translate(pl.x, 0.5, pl.z), shade(PALETTE.grass, 0.85)));
    }
    this.scenery.add(this.sceneryMesh(mergeGeometries([...shadows, ...districts.ground]), { cast: false }));
    // Walls always use real lights: at night the lights dim and the windows glow (emissive map).
    this.wallMat = new MeshLambertMaterial({ vertexColors: true, map: this.windows, emissiveMap: this.nightWindows, emissive: 0x000000 });
    const wallMesh = new Mesh(mergeGeometries(walls), this.wallMat);
    wallMesh.castShadow = wallMesh.receiveShadow = this.shadowsOn;
    this.scenery.add(wallMesh);
    this.scenery.add(this.sceneryMesh(mergeGeometries(roofs)));
    // Signs, marquees and floodlights light themselves (unlit material), so they shine at night.
    if (districts.signs.length) this.scenery.add(new Mesh(mergeGeometries(districts.signs), new MeshBasicMaterial({ vertexColors: true })));
  }

  private buildClouds(): void {
    const mat = this.tintable(new MeshBasicMaterial({ color: 0xf4f8ff }));
    const rand = seeded(11);
    this.clouds = [];
    for (let i = 0; i < QUALITY_PRESETS[this.quality].clouds; i++) {
      // Four puffs merged into one mesh: one draw call per cloud.
      const puffs: BufferGeometry[] = [];
      for (let k = 0; k < 4; k++) {
        const s = 50 + rand() * 50;
        puffs.push(new SphereGeometry(1, 10, 8).scale(s * 1.4, s * 0.7, s).translate(k * 70 - 100, rand() * 30, rand() * 30));
      }
      const g = new Group();
      g.add(new Mesh(mergeGeometries(puffs), mat));
      g.position.set(-2400 + i * 640 + rand() * 300, 700 + rand() * 300, -1500 - rand() * 1600);
      this.clouds.push(g);
      this.scenery.add(g);
    }
  }
}

/** True inside the city, its districts or the airfield (plus a margin): no countryside there. */
function inCityArea(x: number, z: number, margin: number): boolean {
  const d = DISTRICTS;
  if (x > d.minX - margin && x < d.maxX + margin && z > d.minZ - margin && z < d.maxZ + margin) return true;
  const a = AIRFIELD;
  return Math.abs(x - a.x) < a.length / 2 + 120 + margin && Math.abs(z - a.z) < 220 + margin;
}

/** Frees GPU memory of a scenery group before it is rebuilt. */
function disposeTree(root: Object3D): void {
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    // Textures are shared and kept (see World3D.windows); only materials and geometry are freed.
    for (const mat of mats) mat.dispose();
  });
}


/**
 * Bakes the scene's lighting into vertex colours (same maths as three's Lambert shading), so the
 * big static meshes can use an unlit material: much less work per pixel on cheap phone GPUs.
 */
function bake(geo: BufferGeometry): BufferGeometry {
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const col = geo.getAttribute('color');
  const sky = new Color(LIGHT.sky), ground = new Color(LIGHT.ground), sun = new Color(LIGHT.sun);
  const dir = LIGHT.sunDir.clone().normalize();
  const n = new Vector3();
  const light = new Color();
  const hemi = new Color();
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(nrm, i).normalize();
    hemi.copy(ground).lerp(sky, 0.5 * n.y + 0.5).multiplyScalar(LIGHT.hemi);
    light.setRGB(LIGHT.ambient, LIGHT.ambient, LIGHT.ambient).add(hemi)
      .add(sun.clone().multiplyScalar(LIGHT.sunIntensity * Math.max(0, n.dot(dir))))
      .multiplyScalar(1 / Math.PI);
    col.setXYZ(i, col.getX(i) * light.r, col.getY(i) * light.g, col.getZ(i) * light.b);
  }
  return geo;
}


/**
 * Facade tile, 128 px: two window bays by two floors (geometry.ts WINDOW_W x WINDOW_H). Floor
 * bands, framed windows with a mullion and transom, and glass that darkens toward the top like a
 * reflected sky. Multiplied by each building's colour. Null outside a browser (unit tests).
 */
const FACADE_PX = 128;
/** One window per bay and floor: frame and glass rectangles inside a 64 px cell. */
const WIN = { x: 10, y: 13, w: 44, h: 40, frame: 2 };

function facadeCanvas(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = FACADE_PX;
  return c.getContext('2d');
}

function canvasTexture(g: CanvasRenderingContext2D): CanvasTexture {
  const tex = new CanvasTexture(g.canvas);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function windowTexture(): CanvasTexture | null {
  const g = facadeCanvas();
  if (!g) return null;
  g.fillStyle = '#ececec';
  g.fillRect(0, 0, FACADE_PX, FACADE_PX);
  for (let fy = 0; fy < 2; fy++) {
    const y0 = fy * 64;
    // Floor band (slab edge) at the top of each floor, with a thin shadow line under it.
    g.fillStyle = '#dcdcdc';
    g.fillRect(0, y0, FACADE_PX, 5);
    g.fillStyle = '#d0d0d0';
    g.fillRect(0, y0 + 5, FACADE_PX, 1);
    for (let bx = 0; bx < 2; bx++) {
      const x0 = bx * 64;
      const { x, y, w, h, frame } = WIN;
      g.fillStyle = '#fbfbfb';
      g.fillRect(x0 + x - frame, y0 + y - frame, w + frame * 2, h + frame * 2);
      const glass = g.createLinearGradient(0, y0 + y, 0, y0 + y + h);
      glass.addColorStop(0, '#6f93b3');
      glass.addColorStop(0.55, '#9dbdd6');
      glass.addColorStop(1, '#b8d3e6');
      g.fillStyle = glass;
      g.fillRect(x0 + x, y0 + y, w, h);
      // A soft diagonal sky reflection.
      g.fillStyle = 'rgba(255,255,255,0.18)';
      g.beginPath();
      g.moveTo(x0 + x, y0 + y + h * 0.65);
      g.lineTo(x0 + x + w * 0.45, y0 + y);
      g.lineTo(x0 + x + w * 0.62, y0 + y);
      g.lineTo(x0 + x, y0 + y + h * 0.95);
      g.fill();
      // Mullion, transom and sill.
      g.fillStyle = '#f4f4f4';
      g.fillRect(x0 + x + w / 2 - 1, y0 + y, 2, h);
      g.fillRect(x0 + x, y0 + y + 12, w, 2);
      g.fillStyle = '#ffffff';
      g.fillRect(x0 + x - 4, y0 + y + h + frame, w + 8, 3);
    }
  }
  return canvasTexture(g);
}

/**
 * Emissive map for night, same layout as windowTexture: only some windows are lit, each a little
 * differently, so the city looks lived in rather than switched on.
 */
function nightWindowTexture(): CanvasTexture | null {
  const g = facadeCanvas();
  if (!g) return null;
  g.fillStyle = '#000000';
  g.fillRect(0, 0, FACADE_PX, FACADE_PX);
  const lit = [1, 0.62, 0, 0.85];
  for (let fy = 0; fy < 2; fy++) {
    for (let bx = 0; bx < 2; bx++) {
      const k = lit[fy * 2 + bx];
      if (!k) continue;
      const v = Math.round(255 * k);
      const { x, y, w, h } = WIN;
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(bx * 64 + x, fy * 64 + y, w, h);
      g.fillStyle = '#000000';
      g.fillRect(bx * 64 + x + w / 2 - 1, fy * 64 + y, 2, h);
    }
  }
  return canvasTexture(g);
}
