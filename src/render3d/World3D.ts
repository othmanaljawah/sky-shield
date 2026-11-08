// The 3D world, drawn by three.js inside Phaser's own WebGL context (one canvas, one GPU context).
//
// Gameplay still happens in StageSim's flat 1600x900 coordinates. The trick that keeps every
// rule, tap and overlay unchanged: those coordinates live on a tilted "play plane" that faces
// the camera square-on, at exactly the distance where one sim unit is one game pixel. So a sim
// point lands on the same screen spot as in the 2D game, while the ground and the city around
// it are seen from above at an angle, in real perspective.

import {
  AmbientLight, BoxGeometry, BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide,
  Fog, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshLambertMaterial, PerspectiveCamera, PlaneGeometry, RepeatWrapping,
  Float32BufferAttribute, Scene, SphereGeometry, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type Phaser from 'phaser';
import type { WorldDef } from '../core/types';

/** How far the play plane leans back from vertical; the camera looks down by the same angle. */
const TILT = (20 * Math.PI) / 180;
const FOV = 30;
const SKY = 0x9fd8ff;
/** City dome size (world units): tall and deep enough to cover every building. */
export const DOME_HEIGHT = 210;
const DOME_DEPTH = 290;

/** One lighting set-up, used by the real lights and when baking light into static scenery. */
const LIGHT = {
  sky: 0xeaf6ff, ground: 0x6a9a5a, hemi: 1.6, ambient: 0.35, sun: 0xfff2d8, sunIntensity: 1.9,
  sunDir: new Vector3(-900, 1400, 900),
};

export type ViewMode = 'menu' | 'stage';

export class World3D {
  private renderer: WebGLRenderer | null = null;
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  /** Children use sim-aligned local coordinates: (x - centre, groundY - y, depth toward the camera). */
  readonly plane = new Group();
  readonly def: WorldDef;
  /** The city's protective dome (tinted by the stage view). */
  readonly dome: Mesh<SphereGeometry, MeshLambertMaterial>;
  readonly domeRim: Mesh<BufferGeometry, MeshBasicMaterial>;

  private readonly basePos = new Vector3();
  private readonly target = new Vector3();
  private readonly normal = new Vector3(0, Math.sin(TILT), Math.cos(TILT));
  private readonly up = new Vector3(0, Math.cos(TILT), -Math.sin(TILT));
  private readonly clouds: Group[] = [];
  private mode: ViewMode = 'menu';
  private time = 0;
  private shakeLeft = 0;
  private shakeTotal = 0;
  private shakeAmount = 0;

  constructor(private readonly world: WorldDef) {
    this.def = world;
    this.scene.fog = new Fog(SKY, 2200, 7000);

    // Camera faces the play plane square-on. Visible height at distance d is 2 d tan(fov/2):
    // choose d so that it is exactly world.height sim units (1 unit = 1 game pixel).
    const dist = world.height / 2 / Math.tan(((FOV / 2) * Math.PI) / 180);
    this.camera = new PerspectiveCamera(FOV, world.width / world.height, 10, 9000);
    this.target.copy(this.planePoint(world.width / 2, world.height / 2));
    this.basePos.copy(this.target).addScaledVector(this.normal, dist);
    this.placeCamera(0, 0);

    this.plane.rotation.x = -TILT;
    this.scene.add(this.plane);

    // Real lights only shade the few moving models; static scenery has lighting baked in (bake()).
    this.scene.add(new HemisphereLight(LIGHT.sky, LIGHT.ground, LIGHT.hemi));
    this.scene.add(new AmbientLight(0xffffff, LIGHT.ambient));
    const sun = new DirectionalLight(LIGHT.sun, LIGHT.sunIntensity);
    sun.position.copy(LIGHT.sunDir);
    this.scene.add(sun);

    this.buildGround();
    this.buildCountryside();
    this.buildCity();
    this.buildClouds();

    // Dome: a flattened half-sphere over the city block.
    const r = world.base.width / 2 + 40;
    this.dome = new Mesh(
      new SphereGeometry(1, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2),
      new MeshLambertMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.25, depthWrite: false, side: DoubleSide, emissive: 0x2a5a70 }),
    );
    this.dome.scale.set(r, DOME_HEIGHT, DOME_DEPTH);
    this.dome.position.set(this.worldX(world.base.x), 0, -DOME_DEPTH + 30);
    this.dome.renderOrder = 2;
    this.scene.add(this.dome);
    const rimGeo = new CylinderGeometry(1, 1, 6, 48, 1, true);
    this.domeRim = new Mesh(rimGeo, new MeshBasicMaterial({ color: 0xbff4ff, transparent: true, opacity: 0.8, depthWrite: false }));
    this.domeRim.scale.set(r, 1, DOME_DEPTH);
    this.domeRim.position.set(this.dome.position.x, 3, this.dome.position.z);
    this.scene.add(this.domeRim);
  }

  /** Sim coordinates -> world position on the play plane. */
  planePoint(x: number, y: number, out = new Vector3()): Vector3 {
    const h = this.world.groundY - y;
    return out.set(this.worldX(x), h * Math.cos(TILT), -h * Math.sin(TILT));
  }

  worldX(x: number): number {
    return x - this.world.width / 2;
  }

  setMode(mode: ViewMode): void {
    this.mode = mode;
    this.time = 0;
    this.shakeLeft = 0;
    this.placeCamera(0, 0);
  }

  shake(seconds: number, amount: number): void {
    this.shakeLeft = this.shakeTotal = seconds;
    this.shakeAmount = amount;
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
    r.setClearColor(SKY);
    this.renderer = r;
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
    r.clear();
    r.render(this.scene, this.camera);
    r.resetState();
    pr.pipelines.rebind();
  }

  /** Advances clouds and camera motion; drawing happens in Phaser's render pass (see addTo). */
  update(dt: number): void {
    this.time += dt;
    for (const [i, c] of this.clouds.entries()) {
      c.position.x += dt * (12 + i * 3);
      if (c.position.x > 2600) c.position.x = -2600;
    }
    if (this.mode === 'menu') {
      // Slow, gentle drift so the title screen feels alive.
      const t = this.time * 0.12;
      this.placeCamera(Math.sin(t) * 140, Math.sin(t * 0.7) * 30);
    } else if (this.shakeLeft > 0) {
      this.shakeLeft = Math.max(0, this.shakeLeft - dt);
      const k = (this.shakeLeft / this.shakeTotal) * this.shakeAmount * this.world.width;
      this.placeCamera((Math.random() - 0.5) * k, (Math.random() - 0.5) * k);
      if (this.shakeLeft === 0) this.placeCamera(0, 0);
    }
  }

  private placeCamera(dx: number, dy: number): void {
    this.camera.position.copy(this.basePos);
    this.camera.position.x += dx;
    this.camera.position.addScaledVector(this.up, dy);
    this.camera.up.copy(this.up);
    const look = this.target.clone();
    look.x += dx * (this.mode === 'menu' ? 0.6 : 1);
    look.addScaledVector(this.up, dy);
    this.camera.lookAt(look);
  }

  // ---------- static scenery (built once, merged into a few meshes) ----------

  private buildGround(): void {
    const ground = new Mesh(new PlaneGeometry(14000, 9000), new MeshBasicMaterial({ color: 0x79c766 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.z = -2500;
    this.scene.add(ground);

    // Paved city square under the dome and a road along the defence line.
    const base = this.world.base;
    const pave = new Mesh(new PlaneGeometry(base.width + 120, 620), new MeshBasicMaterial({ color: 0xd9d3c4 }));
    pave.rotation.x = -Math.PI / 2;
    pave.position.set(this.worldX(base.x), 0.5, -270);
    this.scene.add(pave);
    const road = new Mesh(new PlaneGeometry(this.world.width + 800, 70), new MeshBasicMaterial({ color: 0x8c93a3 }));
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0.6, 20);
    this.scene.add(road);
    const stripe = new Mesh(new PlaneGeometry(this.world.width + 800, 4), new MeshBasicMaterial({ color: 0xfff3c4 }));
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(0, 0.8, 20);
    this.scene.add(stripe);
  }

  /** Hills, fields, little houses and trees outside the dome. All shapes go into one coloured mesh. */
  private buildCountryside(): void {
    const parts: BufferGeometry[] = [];
    const rand = seeded(7);
    const add = (geo: BufferGeometry, color: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0) => {
      geo.scale(sx, sy, sz);
      if (ry) geo.rotateY(ry);
      geo.translate(x, y, z);
      parts.push(paint(geo, color));
    };
    // Far hills.
    for (let i = 0; i < 14; i++) {
      const x = -6400 + i * 1000 + rand() * 300;
      add(new SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), i % 2 ? 0x8fd47a : 0x7cc46a, x, 0, -5200 - rand() * 900, 700 + rand() * 500, 300 + rand() * 400, 500);
    }
    // Field patches.
    const fieldColors = [0xb9e07a, 0x9ad36c, 0xe8d77a, 0x86c95f];
    for (let i = 0; i < 26; i++) {
      const x = (rand() - 0.5) * 5200;
      const z = -300 - rand() * 2200;
      if (Math.abs(x - this.worldX(this.world.base.x)) < 420 && z > -700) continue;
      add(new BoxGeometry(1, 1, 1), fieldColors[i % fieldColors.length], x, 0.4, z, 260 + rand() * 260, 1, 160 + rand() * 180, rand() * 0.4 - 0.2);
    }
    // Trees and houses scattered left and right of the city, behind the defence line.
    const bx = this.worldX(this.world.base.x);
    for (let i = 0; i < 90; i++) {
      const x = (rand() - 0.5) * 4000;
      const z = -80 - rand() * 1800;
      if (Math.abs(x - bx) < this.world.base.width / 2 + 120 && z > -720) continue;
      if (rand() < 0.65) {
        const s = 0.7 + rand() * 0.7;
        add(new CylinderGeometry(4, 5, 18, 6), 0x8a5a3c, x, 9 * s, z, s, s, s);
        add(new ConeGeometry(20, 46, 7), rand() < 0.5 ? 0x4fae5a : 0x3e9a4e, x, (18 + 23) * s, z, s, s, s);
      } else {
        const colors = [0xffd6a0, 0xffb8a8, 0xbfe0ff, 0xfff0b0];
        const w = 40 + rand() * 30;
        const ry = rand() * 0.6 - 0.3;
        add(new BoxGeometry(w, 30, 36), colors[i % colors.length], x, 15, z, 1, 1, 1, ry);
        const roof = new ConeGeometry(w * 0.78, 24, 4);
        roof.rotateY(Math.PI / 4);
        add(roof, 0xe0645a, x, 42, z, 1, 1, 36 / w, ry);
      }
    }
    // Low bushes along the near side of the road.
    for (let i = 0; i < 40; i++) {
      add(new SphereGeometry(14, 8, 6), 0x5bb860, -2200 + i * 115 + rand() * 40, 8, 90 + rand() * 40, 1, 0.7, 1);
    }
    const mesh = new Mesh(bake(mergeGeometries(parts)), new MeshBasicMaterial({ vertexColors: true }));
    this.scene.add(mesh);
  }

  /** The city under the dome: colourful towers with lit windows, kept behind the defence line. */
  private buildCity(): void {
    const walls: BufferGeometry[] = [];
    const roofs: BufferGeometry[] = [];
    const rand = seeded(3);
    const colors = [0xffc36b, 0xff9f8a, 0x9fd6ff, 0xc3a6ff, 0xffe08a, 0x8fe3c5, 0xffb3d9];
    const half = this.world.base.width / 2;
    const cx = this.worldX(this.world.base.x);
    const rows = [-120, -205, -290, -375, -455];
    let n = 0;
    for (const [ri, z] of rows.entries()) {
      // Taller towers toward the middle and the back, like a little downtown.
      let x = cx - half + 10;
      while (x < cx + half - 30) {
        const w = 40 + rand() * 26;
        const d = 40 + rand() * 20;
        const mid = 1 - Math.abs(x + w / 2 - cx) / half;
        const h = 36 + rand() * 34 + mid * 60 + ri * 12;
        // Keep everything behind the play plane so threats are never hidden by a building.
        const zz = Math.min(z, -h * Math.tan(TILT) - d / 2 - 10);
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
    const wallMat = new MeshBasicMaterial({ vertexColors: true, map: windowTexture() });
    this.scene.add(new Mesh(bake(mergeGeometries(walls)), wallMat));
    this.scene.add(new Mesh(bake(mergeGeometries(roofs)), new MeshBasicMaterial({ vertexColors: true })));
  }

  private buildClouds(): void {
    const mat = new MeshBasicMaterial({ color: 0xf4f8ff });
    const rand = seeded(11);
    for (let i = 0; i < 7; i++) {
      const g = new Group();
      for (let k = 0; k < 4; k++) {
        const puff = new Mesh(new SphereGeometry(1, 10, 8), mat);
        const s = 50 + rand() * 50;
        puff.scale.set(s * 1.4, s * 0.7, s);
        puff.position.set(k * 70 - 100, rand() * 30, rand() * 30);
        g.add(puff);
      }
      g.position.set(-2400 + i * 760 + rand() * 300, 700 + rand() * 300, -1500 - rand() * 1600);
      this.clouds.push(g);
      this.scene.add(g);
    }
  }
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

/** Light walls with bright window panes; multiplied by each building's colour. */
function windowTexture(): CanvasTexture {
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

/** Small deterministic random generator so the scenery is identical every launch. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
