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
  Fog, Group, HemisphereLight, LOD, Mesh, MeshBasicMaterial, MeshLambertMaterial, Object3D, PCFShadowMap, PerspectiveCamera,
  PlaneGeometry, Quaternion, Raycaster, RepeatWrapping, Float32BufferAttribute, Scene, SphereGeometry, SRGBColorSpace, Vector2, Vector3, WebGLRenderer,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type Phaser from 'phaser';
import type { CityDef, WorldDef } from '../core/types';
import { CityCameraState, CityControls, wrapAngle } from './CityCamera';
import { BattleControls } from './BattleControls';
import { CityView3D } from './CityView3D';
import { CityLife, nightAmount, ROADS } from './CityLife';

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
const SKY = 0x9fd8ff;
/** City dome height (world units): over every building, up to the threats' flight height. */
export const DOME_HEIGHT = 175;
/** Seconds to glide between camera modes (never into 'stage', which must be exact for aiming). */
const BLEND_SECONDS = 0.7;

const UP = new Vector3(0, 1, 0);

/** One lighting set-up, used by the real lights and when baking light into static scenery. */
const LIGHT = {
  sky: 0xeaf6ff, ground: 0x6a9a5a, hemi: 1.6, ambient: 0.35, sun: 0xfff2d8, sunIntensity: 1.9,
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
  /** City life: cars on the road loop and citizens on the square. */
  cars: number;
  people: number;
}> = {
  low: { density: 0.5, bushes: false, clouds: 3, lodDistance: 1700, shadows: false, cars: 6, people: 12 },
  medium: { density: 1, bushes: true, clouds: 7, lodDistance: 2600, shadows: false, cars: 10, people: 24 },
  high: { density: 1.35, bushes: true, clouds: 9, lodDistance: 3800, shadows: true, cars: 14, people: 36 },
};

/** Night look: sky colour and the tint multiplied into unlit (baked) scenery at full night. */
const NIGHT_SKY = 0x1c2a4f;
const NIGHT_TINT = new Color(0.22, 0.26, 0.46);
const WINDOW_GLOW = 0xffd479;

/** Downtown towers stand inside this radius around the city centre (under the dome). */
const DOWNTOWN_RADIUS = 150;

/** Countryside keeps this area around the city free for the Build mode plots (data/buildings.json). */
const CITY_CLEAR_X = ROADS.sideX + 50;
const CITY_CLEAR_Z = ROADS.backZ - 50;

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
  /** Current darkness 0..1 (see nightAmount); forced to 0 during stages so threats stay easy to see. */
  night = 0;
  /** Debug/test override for the time of day (0..1), or null for the clock. */
  nightOverride: number | null = null;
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
    this.shakeLeft = 0;
    this.controls?.setEnabled(mode === 'city');
    this.cityView?.setBuildMode(mode === 'city');
    this.cityView?.setDefensesVisible(mode !== 'stage');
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
    r.shadowMap.type = PCFShadowMap;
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
    const night = this.mode === 'stage' ? 0 : this.nightOverride ?? nightAmount(this.clock);
    if (Math.abs(night - this.night) > 0.002 || (night === 0 && this.night !== 0)) this.applyNight(night);
    this.life?.update(dt, this.night);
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
      this.flat(width, len, 0x8c93a3, -sideX, 0.65, (frontZ + backZ) / 2),
      this.flat(width, len, 0x8c93a3, sideX, 0.65, (frontZ + backZ) / 2),
      this.flat(sideX * 2 + width, width, 0x8c93a3, 0, 0.65, backZ),
    );
    // Lamp posts along the side and back roads (kept off the front road, where the launchers stand).
    const poles: BufferGeometry[] = [];
    const heads: BufferGeometry[] = [];
    const lamp = (x: number, z: number) => {
      poles.push(paint(new CylinderGeometry(1.5, 2, 34, 6).translate(x, 17, z), 0x6f7a90));
      heads.push(new SphereGeometry(5, 8, 6).translate(x, 36, z));
    };
    for (let z = -120; z > backZ; z -= 170) { lamp(-sideX - width / 2 - 6, z); lamp(sideX + width / 2 + 6, z); }
    for (let x = -sideX + 140; x < sideX - 60; x += 200) lamp(x, backZ - width / 2 - 6);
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
    this.life = new CityLife(q.cars, q.people, this.def.baseRadius + 28, CITY_CENTER_Z, seeded(21));
    this.scenery.add(this.life.group);
    this.applyNight(this.night, true);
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
    this.scenery.add(
      this.flat(14000, 12000, 0x79c766, 0, 0, -1500),
      // Front road of the loop round the city, with a centre line.
      this.flat(sideX * 2 + width, width, 0x8c93a3, 0, 0.6, frontZ),
      this.flat(sideX * 2, 3, 0xfff3c4, 0, 0.8, frontZ),
    );
    // Round paved square under the dome, and the launch pads around it.
    const square = Math.max(this.def.baseRadius, ...this.def.pads.map((p) => Math.hypot(p.x, p.y))) + 45;
    const parts: BufferGeometry[] = [paint(new CylinderGeometry(square, square, 1, 48).translate(0, 0.5, CITY_CENTER_Z), 0xd9d3c4)];
    for (const p of this.def.pads) {
      parts.push(paint(new CylinderGeometry(38, 40, 4, 20).translate(p.x, 2, CITY_CENTER_Z + p.y), 0xb7bfcc));
      parts.push(paint(new CylinderGeometry(30, 30, 4.4, 20).translate(p.x, 2.2, CITY_CENTER_Z + p.y), 0x9aa3b4));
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
    const shared: BufferGeometry[] = [];
    const place = (out: BufferGeometry[], geo: BufferGeometry, color: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0) => {
      geo.scale(sx, sy, sz);
      if (ry) geo.rotateY(ry);
      geo.translate(x, y, z);
      out.push(paint(geo, color));
    };
    // Far hills.
    for (let i = 0; i < 14; i++) {
      const x = -6400 + i * 1000 + rand() * 300;
      place(shared, new SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), i % 2 ? 0x8fd47a : 0x7cc46a, x, 0, -5200 - rand() * 900, 700 + rand() * 500, 300 + rand() * 400, 500);
    }
    // Field patches.
    const fieldColors = [0xb9e07a, 0x9ad36c, 0xe8d77a, 0x86c95f];
    for (let i = 0; i < 26; i++) {
      const x = (rand() - 0.5) * 5200;
      const z = 900 - rand() * 3400;
      if (Math.abs(x) < CITY_CLEAR_X && z > CITY_CLEAR_Z - 120 && z < ROADS.frontZ + 200) continue;
      place(shared, new BoxGeometry(1, 1, 1), fieldColors[i % fieldColors.length], x, 0.4, z, 260 + rand() * 260, 1, 160 + rand() * 180, rand() * 0.4 - 0.2);
    }
    this.scenery.add(this.sceneryMesh(mergeGeometries(shared), { cast: false }));

    // Trees and houses, sorted into chunks with a detailed and a simple version.
    const chunks = new Map<string, { cx: number; cz: number; hi: BufferGeometry[]; lo: BufferGeometry[] }>();
    const chunkFor = (x: number, z: number) => {
      const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
      const key = `${cx},${cz}`;
      let c = chunks.get(key);
      if (!c) chunks.set(key, (c = { cx: (cx + 0.5) * CHUNK, cz: (cz + 0.5) * CHUNK, hi: [], lo: [] }));
      return c;
    };
    const count = Math.round(130 * q.density);
    for (let i = 0; i < count; i++) {
      const x = (rand() - 0.5) * 4600;
      const z = 900 - rand() * 3100;
      const tree = rand() < 0.65;
      const s = 0.7 + rand() * 0.7;
      const w = 40 + rand() * 30;
      const ry = rand() * 0.6 - 0.3;
      const green = rand() < 0.5 ? 0x4fae5a : 0x3e9a4e;
      // Keep the city block, its roads and the near side of the front road clear.
      if (Math.abs(x) < CITY_CLEAR_X + 40 && z > CITY_CLEAR_Z && z < ROADS.frontZ + 90) continue;
      const c = chunkFor(x, z);
      if (tree) {
        place(c.hi, new CylinderGeometry(4, 5, 18, 6), 0x8a5a3c, x, 9 * s, z, s, s, s);
        place(c.hi, new ConeGeometry(20, 46, 7), green, x, (18 + 23) * s, z, s, s, s);
        place(c.lo, new ConeGeometry(20, 60, 4), green, x, 30 * s, z, s, s, s);
      } else {
        const colors = [0xffd6a0, 0xffb8a8, 0xbfe0ff, 0xfff0b0];
        place(c.hi, new BoxGeometry(w, 30, 36), colors[i % colors.length], x, 15, z, 1, 1, 1, ry);
        const roof = new ConeGeometry(w * 0.78, 24, 4);
        roof.rotateY(Math.PI / 4);
        place(c.hi, roof, 0xe0645a, x, 42, z, 1, 1, 36 / w, ry);
        // Simple version: same walls, a lower-detail roof (still a roof, so it reads as a house).
        place(c.lo, new BoxGeometry(w, 30, 36), colors[i % colors.length], x, 15, z, 1, 1, 1, ry);
        place(c.lo, new ConeGeometry(w * 0.78, 24, 4).rotateY(Math.PI / 4), 0xe0645a, x, 42, z, 1, 1, 36 / w, ry);
      }
    }
    // Low bushes along the near side of the road.
    if (q.bushes) {
      for (let i = 0; i < 40; i++) {
        const x = -2200 + i * 115 + rand() * 40;
        const z = 90 + rand() * 40;
        const c = chunkFor(x, z);
        place(c.hi, new SphereGeometry(14, 8, 6), 0x5bb860, x, 8, z, 1, 0.7, 1);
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
    const rand = seeded(3);
    const colors = [0xffc36b, 0xff9f8a, 0x9fd6ff, 0xc3a6ff, 0xffe08a, 0x8fe3c5, 0xffb3d9];
    const R = DOWNTOWN_RADIUS;
    let n = 0;
    for (let zc = -R + 30; zc <= R - 30; zc += 78) {
      let x = -R;
      while (x < R - 30) {
        const w = 40 + rand() * 26;
        const d = 40 + rand() * 20;
        const cxB = x + w / 2;
        // Only blocks that fit inside the round downtown.
        if (Math.hypot(Math.abs(cxB) + w / 2, Math.abs(zc) + d / 2) > R + 12) { x += 24; continue; }
        const mid = 1 - Math.hypot(cxB, zc) / R;
        // Below the threats' flight height, so a building never hides a threat.
        const h = Math.min(FLIGHT_ALT - 25, 34 + rand() * 30 + mid * 70);
        const zz = CITY_CENTER_Z + zc;
        const color = colors[n++ % colors.length];
        const wall = new CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2, 1, 4, 1, true);
        wall.rotateY(Math.PI / 4);
        wall.scale(w, h, d);
        const uv = wall.getAttribute('uv');
        for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * (2 * (w + d))) / 34, (uv.getY(i) * h) / 26);
        wall.translate(x + w / 2, h / 2, zz);
        walls.push(paint(wall, color));
        const roof = new BoxGeometry(w + 6, 8, d + 6);
        roof.translate(x + w / 2, h + 4, zz);
        roofs.push(paint(roof, shade(color, 0.82)));
        if (rand() < 0.4) {
          const top = new CylinderGeometry(6, 8, 18, 8);
          top.translate(x + w / 2, h + 17, zz);
          roofs.push(paint(top, 0xffffff));
        }
        x += w + 8;
      }
    }
    // Walls always use real lights: at night the lights dim and the windows glow (emissive map).
    this.wallMat = new MeshLambertMaterial({ vertexColors: true, map: this.windows, emissiveMap: this.nightWindows, emissive: 0x000000 });
    const wallMesh = new Mesh(mergeGeometries(walls), this.wallMat);
    wallMesh.castShadow = wallMesh.receiveShadow = this.shadowsOn;
    this.scenery.add(wallMesh);
    this.scenery.add(this.sceneryMesh(mergeGeometries(roofs)));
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

/** Adds a constant vertex colour so many shapes can share one material and one draw call. */
function paint(geo: BufferGeometry, color: number): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new Color(color);
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new Float32BufferAttribute(arr, 3));
  if (!g.getAttribute('uv')) g.setAttribute('uv', new Float32BufferAttribute(new Float32Array(n * 2), 2));
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  return g;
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

function shade(color: number, k: number): number {
  return new Color(color).multiplyScalar(k).getHex();
}

/** Light walls with bright window panes; multiplied by each building's colour. Null outside a browser (unit tests). */
function windowTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e8e8e8';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#ffffff';
  g.fillRect(12, 14, 40, 34);
  g.fillStyle = '#bfe6ff';
  g.fillRect(16, 18, 32, 26);
  const tex = new CanvasTexture(c);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** Emissive map for night: black walls and warm window panes (same layout as windowTexture). */
function nightWindowTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000000';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#ffffff';
  g.fillRect(16, 18, 32, 26);
  const tex = new CanvasTexture(c);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** Small deterministic random generator so the scenery is identical every launch. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
