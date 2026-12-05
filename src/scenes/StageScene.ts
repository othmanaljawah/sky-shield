// Renders a StageSim and turns taps into commands. Game rules stay in StageSim.
//
// The battle map is seen from above by the 3D defence camera (World3D). Taps on the sky are turned
// into map points where the tap ray crosses the threats' flight height; launchers are picked by
// their position on screen. Phaser draws the 2D effects (sparks, trails, markers, edge arrows) on
// top, at the screen positions of the map points.

import Phaser from 'phaser';
import type { AppContext } from '../app/AppContext';
import { buildLoadout } from '../core/loadout';
import { HELP_BONUS_SHIELD, type Difficulty } from '../core/Profile';
import { cityCoinBonus, NO_CITY_EFFECTS, type CityEffects } from '../core/City';
import { fireControlView, suggestedLauncher } from '../core/fireControl';
import { timeToImpact } from '../core/intercept';
import { bearingToAngle, rewardFor, StageSim, starsFor, type DefenseState, type SimEvent, type ThreatState } from '../core/StageSim';
import type { GameContent, StageDef } from '../core/types';
import { orientationFor, type Orientation } from '../core/orientation';
import { Hud, type HudButton } from '../ui/Hud';
import { showHelp, showHint, showPause, showResult } from '../ui/screens';
import { showReplay } from '../ui/replay';
import { StageAudio } from './StageAudio';
import { debrief, replayIncidents, type FailReason } from '../core/debrief';
import { commendationKey, newlyEarned, type BattleSummary } from '../core/commendations';
import { nextStep, type NextStep } from '../core/nextStep';
import { openSettings } from '../app/settings';
import { TEST_HOOKS } from '../app/testHooks';
import { colorOf, MARGIN_COLORS } from './art';
import { interceptorHeight, LAUNCH_HEIGHT, StageView3D } from '../render3d/StageView3D';
import { FLIGHT_ALT } from '../render3d/World3D';

const SPARK_COLORS = [0xff6b9a, 0xffd34d, 0x6be3ff, 0x9dff7a, 0xc38bff, 0xffffff];
/** Largest simulation step; protects against huge jumps after the tab was in the background. */
const MAX_DT = 1 / 20;
/** Threat art is drawn larger than its hit radius (matches StageView3D). */
const THREAT_ART_SCALE = 2;
/** Finger movement (game pixels) before a press on a launcher becomes a drag. */
const DRAG_THRESHOLD = 18;
/** How close (game pixels) a tap must be to a launcher on screen to pick it. */
const LAUNCHER_TAP_RADIUS = 62;
/** Gap (game pixels) between edge arrows and the screen edge or HUD. */
const EDGE_GAP = 22;

interface ScreenRect { left: number; top: number; right: number; bottom: number }

export class StageScene extends Phaser.Scene {
  sim!: StageSim;
  private stage!: StageDef;
  private hud!: Hud;
  paused = false;
  /** The pause menu itself is showing (not settings opened from it): Esc resumes. */
  private pauseMenuOpen = false;
  private ended = false;
  /** True when this attempt got adaptive help after repeated losses. */
  private assisted = false;
  private content!: GameContent;
  /** Layout this attempt started in (only the camera framing differs between layouts). */
  private orientation: Orientation = 'landscape';
  /** Bonuses from the player's city buildings (Build mode), fixed for this attempt. */
  private cityFx: CityEffects = NO_CITY_EFFECTS;
  /** Radar-ring outline of the detection range on dusk stages (null when everything is detected). */
  private detectOutline: number[] | null = null;
  /** Defences handed out for free when this stage started. */
  private earned: string[] = [];

  /** The 3D world (threats, launchers, blasts, dome); Phaser only draws 2D overlays on top. */
  private view!: StageView3D;
  private fx!: Phaser.GameObjects.Graphics;
  private slowOverlay!: Phaser.GameObjects.Rectangle;
  private sparks!: Phaser.GameObjects.Particles.ParticleEmitter;
  /** Target markers (map points) that fade out after a shot. */
  private targets: { x: number; y: number; age: number }[] = [];
  /** The threat selected for the fire-control display (tap a threat; tap it again or press Fire to shoot). */
  private targetId: number | null = null;
  /** A finger pressed on a launcher: a tap selects it, a drag moves it to another pad. */
  private press: { uid: number; startX: number; startY: number; moved: boolean } | null = null;
  /** Shots per defence and uses per ability, reported with the stage result. */
  private usage: Record<string, number> = {};
  private debugText?: Phaser.GameObjects.Text;
  /** Part of the canvas not covered by the HUD (measured lazily; reset when the screen changes). */
  private freeRect: ScreenRect | null = null;
  private clock = 0;
  /** Battle sound: positional effects, threat hums, callouts, siren, haptics. */
  private stageAudio!: StageAudio;
  /** Coverage overlay switched on by the player (HUD toggle). */
  private coverageOn = false;

  constructor(private readonly ctx: AppContext) {
    super('Stage');
  }

  init(data: { stageId: string }): void {
    // Each attempt starts in the screen's current layout, then keeps it.
    this.ctx.syncOrientation();
    const { profile } = this.ctx;
    this.orientation = this.ctx.orientation;
    this.content = this.ctx.content;
    const content = this.content;
    this.stage = content.stages[data.stageId];
    // A stage that uses a defence the player doesn't own yet hands it out for free ("earned in stages").
    this.earned = this.stage.loadout.map((l) => l.defenseId).filter((id) => profile.grantDefense(id));
    if (this.earned.length) void profile.persist();
    // Defences start on the pads the player chose in "My city", else where the stage puts them.
    const chosen = profile.defensePads;
    const loadout = buildLoadout(content, this.stage, (id) => profile.defenseLevel(id), (id) => chosen[id]);
    this.assisted = profile.needsHelp(this.stage.stageId);
    this.cityFx = this.ctx.city.effects();
    this.sim = new StageSim(
      content, this.stage, loadout, Math.random,
      // Adaptive help after losses plus the city's power station.
      (this.assisted ? HELP_BONUS_SHIELD : 0) + this.cityFx.bonusShield,
      profile.settings.assist ? content.assist : null,
      this.cityFx.shieldRechargeScale,
      // Arsenal stock, used once a launcher's free load runs out.
      Object.fromEntries((content.economy.ammoPacks ?? []).map((p) => [p.defenseId, profile.ammoStock(p.defenseId)])),
      // The city's radar station sees further over its half of the sky (dusk stages).
      this.cityFx.radar,
    );
    const R = content.world.spawnRadius;
    this.detectOutline = this.stage.detectRadius == null ? null : Array.from({ length: 64 }, (_, k) => {
      const a = (k / 64) * Math.PI * 2;
      return this.sim.detectRadiusAt(Math.cos(a) * 100, Math.sin(a) * 100) / R;
    });
    this.paused = false;
    this.pauseMenuOpen = false;
    this.ended = false;
    this.stockSpent = false;
    this.targets = [];
    this.targetId = null;
    this.press = null;
    this.usage = {};
    this.freeRect = null;
    this.coverageOn = false;
  }

  create(): void {
    const { ui, services } = this.ctx;
    const { width, height } = this.scale.gameSize;
    this.ctx.world3d.setMode('stage');
    // Dusk stages are played in low light (and detect threats later: StageDef.detectRadius).
    this.ctx.world3d.stageDusk = this.stage.dusk ?? 0;
    this.ctx.world3d.addTo(this);
    this.view = new StageView3D(this.ctx.world3d, this.sim, this.colorBlind);
    this.fx = this.add.graphics().setDepth(5);
    this.slowOverlay = this.add.rectangle(0, 0, width, height, 0x6a5cff, 0.14).setOrigin(0).setDepth(7).setVisible(false);

    this.sparks = this.add.particles(0, 0, 'spark', {
      speed: { min: 60, max: 280 },
      lifespan: { min: 350, max: 750 },
      scale: { start: 1.1, end: 0 },
      tint: SPARK_COLORS,
      emitting: false,
      // Cap on live sparks keeps big swarm/boss bursts cheap on low-end phones.
      maxParticles: 400,
    }).setDepth(6);

    const w3d = this.ctx.world3d;
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.onPointerDown(p.worldX, p.worldY));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!p.isDown) return;
      if (this.press) {
        if (!this.press.moved && Math.hypot(p.worldX - this.press.startX, p.worldY - this.press.startY) > DRAG_THRESHOLD) this.press.moved = true;
        if (this.press.moved && !this.paused) {
          // The launcher follows the finger across the ground, jumping to the nearest free pad.
          const g = w3d.screenToMap(p.worldX, p.worldY, 0);
          if (g) this.sim.moveDefense(this.press.uid, g.x, g.y);
        }
      }
    });
    // Desktop: Space fires one interceptor at the selected threat, Shift+Space a salvo of two.
    this.input.keyboard?.on('keydown-SPACE', (e: KeyboardEvent) => this.fire(e.shiftKey ? 2 : 1));
    // Keyboard play without pointing: T selects the next threat by urgency, Esc or P pauses.
    this.input.keyboard?.on('keydown-T', () => { if (!this.paused && !this.ended) this.targetNext(); });
    const togglePause = () => {
      if (this.ended) return;
      if (!this.paused) this.pause();
      else if (this.pauseMenuOpen) this.resume();
    };
    this.input.keyboard?.on('keydown-ESC', togglePause);
    this.input.keyboard?.on('keydown-P', togglePause);
    const release = () => {
      // A tap (no drag) on the shield launcher switches it on.
      if (this.press && !this.press.moved && !this.paused) {
        const d = this.sim.defenses.find((q) => q.uid === this.press!.uid);
        if (d?.def.kind === 'shield') this.onHudButton(`d:${d.uid}`);
      }
      this.press = null;
    };
    this.input.on('pointerup', release);
    this.input.on('pointerupoutside', release);
    this.input.on('gameout', release);

    this.hud = new Hud(ui, () => this.pause(), (key) => this.onHudButton(key));
    this.stageAudio = new StageAudio(this.ctx, this.sim, this.stage, () => this.hud);
    // Leaving the app mid-stage (home button, app switch, closing) counts as a quit for drop-off analysis.
    let hiddenLogged = false;
    const onHidden = () => {
      if (!document.hidden || hiddenLogged || this.ended) return;
      hiddenLogged = true;
      services.analytics.log('quit_during_stage', {
        stageId: this.stage.stageId, timeSeconds: round1(this.sim.time), wave: this.sim.currentWaveNumber, reason: 'app_hidden', orientation: this.orientation,
      });
      if (!this.paused) this.pause(); // come back to a paused game, not a lost city
    };
    document.addEventListener('visibilitychange', onHidden);
    // Turning the phone mid-stage pauses it; a cover asks the player to turn it back (app/orientation.ts).
    this.ctx.layoutLocked = true;
    const onTurn = () => {
      this.freeRect = null;
      if (orientationFor(window.innerWidth, window.innerHeight) !== this.orientation && !this.paused && !this.ended) this.pause();
    };
    window.addEventListener('resize', onTurn);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      ui.clearHud();
      this.view.dispose();
      this.stageAudio.dispose();
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('resize', onTurn);
      this.ctx.layoutLocked = false;
      // Back in the menus the layout may follow the screen again.
      setTimeout(() => this.ctx.syncOrientation(), 0);
    });

    // `assisted` = adaptive help after losses; `easyAssist` = the player's assist setting.
    services.analytics.log('stage_start', {
      stageId: this.stage.stageId, assisted: this.assisted, easyAssist: this.sim.assist != null, orientation: this.orientation,
      difficulty: this.difficulty,
      audioIntensity: this.ctx.profile.settings.audioIntensity,
      callouts: this.ctx.profile.settings.callouts,
      cityShield: this.cityFx.bonusShield, cityRechargePercent: Math.round((1 - this.cityFx.shieldRechargeScale) * 100), cityCoinPercent: this.cityFx.coinBonusPercent,
      cityRadar: this.cityFx.radar ? `${this.cityFx.radar.side}:${this.cityFx.radar.range}` : 'none',
    });
    for (const id of this.earned) services.analytics.log('defense_bought', { defenseId: id, source: 'earned', stageId: this.stage.stageId, price: 0 });

    if (TEST_HOOKS) {
      // Lets automated play-tests inspect the running stage.
      (window as unknown as { __stage: StageScene }).__stage = this;
      if (new URLSearchParams(location.search).has('debug')) {
        this.debugText = this.add.text(width - 10, height - 10, '', { fontSize: '22px', color: '#ffffff', backgroundColor: '#0008' })
          .setOrigin(1, 1).setDepth(20);
      }
    }

    this.showIntro();
  }

  /** Before play: the tutorial hint (first time only), or gentle help after repeated losses. */
  private showIntro(): void {
    const { ui, services, profile } = this.ctx;
    const hint = this.stage.hint_key;
    if (hint && !profile.hasSeenHint(hint)) {
      this.paused = true;
      showHint(ui, hint, () => {
        ui.clear();
        this.paused = false;
        profile.markHintSeen(hint);
        void profile.persist();
        services.analytics.log('tutorial_step_completed', { stageId: this.stage.stageId, step: hint });
      });
    } else if (this.assisted) {
      this.paused = true;
      showHelp(ui, {
        tipKey: this.stage.tip_key,
        bonus: HELP_BONUS_SHIELD,
        onStart: () => {
          ui.clear();
          this.paused = false;
        },
      });
    }
  }

  update(_time: number, deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, MAX_DT);
    // A second finger turns or zooms the view: stop dragging with the first one.
    if (this.ctx.world3d.battleControls?.gesture) this.press = null;
    if (!this.paused) {
      this.sim.update(dt);
      this.keepTarget();
      this.handleEvents(this.sim.events);
      this.sim.events = [];
    }
    const visualDt = this.paused ? 0 : dt;
    this.clock += visualDt;
    this.view.update(this.sim, visualDt, this.colorBlind, this.press?.uid ?? null);
    this.ctx.world3d.update(visualDt);
    this.drawFx(visualDt);
    this.slowOverlay.setVisible(this.sim.threatTimeScale < 1);
    const state = this.hudState();
    this.hud.update(state, visualDt);
    // Sound follows the view; a margin alert needs the selected threat's colour (not when blocked).
    const f = state.fire;
    const target = f && f.color && !f.blocked && Number.isFinite(f.margin)
      ? { id: f.threatUid, color: f.color, covered: this.sim.interceptors.some((p) => p.targetId === f.threatUid) }
      : null;
    this.stageAudio.update(visualDt, this.paused, this.ended, target);
    // Music builds with how busy the sky is.
    const inView = this.sim.threats.filter((t) => this.sim.isVisible(t)).length;
    this.ctx.services.audio.setIntensity(this.ended ? 0 : Math.min(1, inView / 14));
    if (this.debugText) {
      const r = this.ctx.world3d.stats();
      this.debugText.setText(
        `${this.game.loop.actualFps.toFixed(0)} fps · ${this.sim.threats.length} threats · ` +
        `${r.drawCalls} calls · ${(r.triangles / 1000).toFixed(1)}k tris · ${r.textures} tex · ${this.ctx.world3d.quality}`,
      );
    }
  }

  private get colorBlind(): boolean {
    return this.ctx.profile.settings.colorBlind;
  }

  private hudState() {
    const world = this.content.world;
    const cb = this.colorBlind;
    const buttons: HudButton[] = this.sim.defenses.map((d) => {
      const s = this.sim.stats(d);
      const full = 'reloadSeconds' in s ? s.reloadSeconds : s.rechargeSeconds * this.sim.shieldRechargeScale;
      return {
        key: `d:${d.uid}`, kind: 'defense', shortKey: d.def.short_key, nameKey: d.def.name_key, color: colorOf(d.def, cb), level: d.level,
        ammo: Number.isFinite(this.sim.ammoAvailable(d)) ? this.sim.ammoAvailable(d) : undefined,
        selected: d.uid === this.sim.selectedUid,
        ready: d.activeTime > 0 ? 0 : d.cooldown > 0 ? 1 - d.cooldown / full : 1,
        active: d.activeTime > 0,
      };
    });
    for (const a of this.sim.abilities) {
      buttons.push({
        key: `a:${a.def.abilityId}`, kind: 'ability', shortKey: a.def.short_key, nameKey: a.def.name_key, color: colorOf(a.def, cb),
        selected: false,
        ready: a.activeTime > 0 ? 0 : a.cooldown > 0 ? 1 - a.cooldown / a.def.cooldownSeconds : 1,
        active: a.activeTime > 0,
      });
    }
    const r = world.spawnRadius;
    return {
      shield: this.sim.shieldFraction,
      wave: this.sim.currentWaveNumber,
      totalWaves: this.sim.totalWaves,
      buttons,
      radar: {
        blips: this.sim.threats.filter((t) => this.sim.isDetected(t)).map((t) => ({ x: t.x / r, y: t.y / r, behavior: t.def.behavior, color: colorOf(t.def, cb) })),
        base: world.baseRadius / r,
        view: world.viewRadius / r,
        detect: this.detectOutline,
        lanes: this.sim.laneWarnings().map((w) => ({
          angle: bearingToAngle(world.lanes[w.lane].angle), color: colorOf(this.content.threats[w.threat], cb), soon: w.secondsLeft > 0,
        })),
        slowed: this.sim.threatTimeScale < 1,
        rotation: this.ctx.world3d.battle.yaw,
      },
      coverage: this.coverageOn,
      fire: this.fireView(),
    };
  }

  /** Fire-control numbers for the selected threat and launcher, at the player's difficulty. */
  private fireView() {
    const t = this.target;
    const d = this.selectedLauncher ?? this.sim.defenses.find((q) => q.def.kind === 'interceptor');
    return t && d ? fireControlView(this.sim, t, d, this.difficulty) : null;
  }

  /** Screen position (game pixels) of a map point at a height; null when behind the camera. */
  private screenOf(x: number, y: number, h = FLIGHT_ALT): { x: number; y: number } | null {
    return this.ctx.world3d.projectMap(x, y, h);
  }

  private onPointerDown(gx: number, gy: number): void {
    if (this.paused || this.ended || this.ctx.world3d.battleControls?.gesture) return;
    // Launchers are picked by where they appear on screen.
    const reach = LAUNCHER_TAP_RADIUS * (this.sim.assist?.tapRadiusScale ?? 1);
    let hit: { uid: number; kind: string } | null = null;
    let best = reach;
    for (const d of this.sim.defenses) {
      const p = this.screenOf(d.x, d.y, 24);
      if (!p) continue;
      const dist = Math.hypot(p.x - gx, p.y - gy);
      if (dist <= best) { best = dist; hit = { uid: d.uid, kind: d.def.kind }; }
    }
    if (hit) {
      // Launchers are selected at once; the shield waits for release so a drag doesn't switch it on.
      this.press = { uid: hit.uid, startX: gx, startY: gy, moved: false };
      if (hit.kind === 'interceptor') this.sim.select(hit.uid);
      return;
    }
    // A tap on a threat selects it for the fire-control display; tapping the selected one again
    // fires a single interceptor (a quick shot once the numbers have been read).
    const m = this.ctx.world3d.screenToMap(gx, gy);
    const t = m ? this.sim.threatNear(m.x, m.y) : undefined;
    if (!t) return;
    if (t.id === this.targetId) this.fire(1);
    else this.selectTarget(t.id);
  }

  private get difficulty(): Difficulty {
    return this.ctx.profile.settings.difficulty;
  }

  /** Selects a threat; in Assisted the game also picks the best launcher for it. */
  private selectTarget(id: number): void {
    const t = this.sim.threats.find((q) => q.id === id);
    if (!t) return;
    this.targetId = id;
    this.countUse('target');
    this.ctx.services.audio.play('click');
    if (this.difficulty === 'assisted') {
      const d = suggestedLauncher(this.sim, t);
      if (d && d.def.kind === 'interceptor') this.sim.select(d.uid);
    }
  }

  /** The selected threat while it is alive and in view (else nothing is selected). */
  private get target(): ThreatState | undefined {
    if (this.targetId == null) return undefined;
    return this.sim.threats.find((q) => q.id === this.targetId && q.hp > 0 && this.sim.isVisible(q));
  }

  /**
   * Clears a target that is gone. In Assisted, swaps to a better launcher when the chosen one
   * can no longer engage the target (out of range, blind spot, out of ammo).
   */
  private keepTarget(): void {
    const t = this.target;
    if (!t) {
      this.targetId = null;
      return;
    }
    if (this.difficulty !== 'assisted') return;
    const d = this.selectedLauncher;
    if (d && !this.sim.solution(d, t).blocked) return;
    const best = this.sim.bestSolution(t);
    if (best) this.sim.select(best.defenseUid);
  }

  private get selectedLauncher(): DefenseState | undefined {
    return this.sim.defenses.find((q) => q.uid === this.sim.selectedUid && q.def.kind === 'interceptor');
  }

  /** Fire button (or a second tap on the target): one interceptor, or a salvo of two. */
  private fire(shots: number): void {
    if (this.paused || this.ended) return;
    const t = this.target;
    if (!t) return;
    if (this.difficulty === 'assisted') {
      // The advisor hands the shot to a ready launcher if the selected one is reloading or can't reach.
      const d = this.selectedLauncher;
      const sol = d ? this.sim.solution(d, t) : undefined;
      const best = this.sim.bestSolution(t);
      if (best && best.ready && (!sol || sol.blocked || !sol.ready)) this.sim.select(best.defenseUid);
    }
    // Counted from what was actually fired: stages without salvos turn a request for two into one.
    if (this.sim.fireAtThreat(t.id, { shots }) && (this.sim.shots.at(-1)?.shots ?? 1) > 1) this.countUse('salvo');
  }

  private onHudButton(key: string): void {
    if (this.paused || this.ended) return;
    const [kind, id] = key.split(':');
    if (kind === 'a') this.sim.useAbility(id);
    else if (kind === 'v') this.onViewButton(id);
    else if (kind === 'f') this.fire(Number(id));
    else this.sim.select(Number(id));
  }

  /** View buttons: focus on the most urgent threat, or show what the launchers cover. */
  private onViewButton(id: string): void {
    this.countUse(id); // reported with the result as used_focus / used_coverage
    if (id === 'coverage') {
      this.coverageOn = !this.coverageOn;
      this.view.showCoverage = this.coverageOn;
      return;
    }
    const w3d = this.ctx.world3d;
    const world = this.content.world;
    // Most urgent = soonest to reach the city.
    const eta = (t: { x: number; y: number; vx: number; vy: number }) => (StageSim.distance(t) - world.baseRadius) / Math.max(1, Math.hypot(t.vx, t.vy));
    const t = [...this.sim.threats].sort((a, b) => eta(a) - eta(b))[0];
    if (t) {
      w3d.focusBattle(t.x, t.y);
      // Also aim at it, so Focus then Fire works without having to hit a moving threat.
      if (this.sim.isVisible(t) && t.hp > 0) this.selectTarget(t.id);
      return;
    }
    // Nothing in the air yet: look toward where the next wave comes from, else back to the full view.
    const next = this.sim.laneWarnings()[0];
    if (next) {
      const a = bearingToAngle(world.lanes[next.lane].angle);
      w3d.focusBattle(Math.cos(a) * world.viewRadius, Math.sin(a) * world.viewRadius);
    } else {
      w3d.resetBattleView();
    }
  }

  /** Selects the next visible threat by urgency (soonest to reach the city) and turns the view to it. */
  private targetNext(): void {
    const radius = this.content.world.baseRadius;
    const eta = (t: ThreatState) => (StageSim.distance(t) - radius) / Math.max(1, Math.hypot(t.vx, t.vy));
    const list = this.sim.threats.filter((q) => q.hp > 0 && this.sim.isVisible(q)).sort((a, b) => eta(a) - eta(b));
    if (!list.length) return;
    const i = list.findIndex((q) => q.id === this.targetId);
    const t = list[(i + 1) % list.length];
    this.selectTarget(t.id);
    this.ctx.world3d.focusBattle(t.x, t.y);
  }

  private countUse(id: string): void {
    this.usage[id] = (this.usage[id] ?? 0) + 1;
  }

  private burst(count: number, x: number, y: number): void {
    const p = this.screenOf(x, y);
    if (p) this.sparks.explode(count, p.x, p.y);
  }

  private handleEvents(events: SimEvent[]): void {
    const { ui, services } = this.ctx;
    for (const e of events) {
      // Sound and haptics for every event (positional, see StageAudio).
      this.stageAudio.onEvent(e);
      switch (e.type) {
        case 'threat_destroyed':
          this.burst(e.threatId === 'drone_swarm' ? 10 : e.threatId === 'fast_rocket' ? 18 : e.threatId === 'carrier_boss' ? 90 : 40, e.x, e.y);
          if (e.threatId === 'carrier_boss') {
            this.cameras.main.flash(250, 255, 240, 200);
          }
          break;
        case 'threat_launched':
          this.burst(6, e.x, e.y);
          break;
        case 'threat_hit':
          this.view.flashThreat(e.id);
          break;
        case 'defense_moved':
          this.countUse('moved');
          break;
        case 'fired': {
          const d = this.sim.defenses.find((x) => x.uid === e.defenseUid);
          if (d) this.countUse(d.def.defenseId);
          this.targets.push({ x: e.tx, y: e.ty, age: 0 });
          break;
        }
        case 'base_hit':
          this.view.flashDome();
          if (e.damage > 0) {
            this.cameras.main.shake(140, 0.004);
            this.ctx.world3d.shake(0.14, 0.004);
          }
          break;
        case 'shot_resolved': {
          // Explain a failed interception where it happened (the result screen lists them all later).
          if (e.outcome !== 'missed' && e.outcome !== 'too_late') break;
          const p = this.screenOf(e.x, e.y);
          if (p) {
            const v = this.toViewport(p.x, p.y);
            ui.toast(ui.loc.t(`shot.${e.outcome}`), v.x, v.y);
          }
          break;
        }
        case 'fire_blocked': {
          const p = this.screenOf(e.x, e.y);
          if (e.reason !== 'not_interceptor' && p) {
            const v = this.toViewport(p.x, p.y);
            ui.toast(ui.loc.t(`feedback.${e.reason}`), v.x, v.y);
          }
          break;
        }
        case 'shield_on': {
          const d = this.sim.defenses.find((x) => x.uid === e.defenseUid);
          if (d) {
            this.countUse(d.def.defenseId);
            services.analytics.log('ability_used', { stageId: this.stage.stageId, abilityId: d.def.defenseId, timeSeconds: round1(this.sim.time) });
          }
          break;
        }
        case 'ability_used':
          this.countUse(e.abilityId);
          services.analytics.log('ability_used', { stageId: this.stage.stageId, abilityId: e.abilityId, timeSeconds: round1(this.sim.time) });
          break;
        case 'stage_end':
          this.endStage(e.won);
          break;
        default:
          break;
      }
    }
  }

  private drawFx(dt: number): void {
    const g = this.fx;
    const sim = this.sim;
    const world = this.content.world;
    const free = this.free();
    g.clear();

    // While a launcher is pressed, mark the free pads it can be dragged to.
    if (this.press && sim.canReposition) {
      for (const pad of sim.freePads()) {
        const p = this.screenOf(pad.x, pad.y, 4);
        if (p) g.lineStyle(3, 0xffffff, 0.85).strokeCircle(p.x, p.y, 20).fillStyle(0xffffff, 0.25).fillCircle(p.x, p.y, 20);
      }
    }

    // Interceptor trails, from the launcher's barrel to the interceptor.
    for (const p of sim.interceptors) {
      const a = this.screenOf(p.sx, p.sy, LAUNCH_HEIGHT);
      const b = this.screenOf(p.x, p.y, interceptorHeight(p));
      if (a && b) g.lineStyle(3, 0xffffff, 0.5).lineBetween(a.x, a.y, b.x, b.y);
    }

    // Target markers fade out after the interceptor arrives.
    this.targets = this.targets.filter((tg) => (tg.age += dt) < 1.2);
    for (const tg of this.targets) {
      const p = this.screenOf(tg.x, tg.y);
      if (!p) continue;
      const a = 1 - tg.age / 1.2;
      g.lineStyle(2, 0xffffff, a).strokeCircle(p.x, p.y, 12).lineBetween(p.x - 18, p.y, p.x + 18, p.y).lineBetween(p.x, p.y - 18, p.x, p.y + 18);
    }

    // Directions of the next wave (and the one arriving now), at the edge of the view circle.
    // Every direction is announced before its wave starts: no attack is a surprise.
    const centre = this.screenOf(0, 0);
    if (centre) {
      for (const w of sim.laneWarnings()) {
        const a = bearingToAngle(world.lanes[w.lane].angle);
        const p = this.screenOf(Math.cos(a) * world.viewRadius * 0.92, Math.sin(a) * world.viewRadius * 0.92);
        if (!p) continue;
        const pulse = 0.55 + 0.45 * Math.sin(this.clock * (w.secondsLeft > 0 ? 6 : 3));
        const color = Phaser.Display.Color.HexStringToColor(colorOf(this.content.threats[w.threat], this.colorBlind)).color;
        this.arrow(g, clampTo(free, p), Math.atan2(centre.y - p.y, centre.x - p.x), 1.3, color, 0.4 + 0.5 * pulse);
      }
    }

    // Fire control: a predicted path and impact point for every threat in view (brighter for the
    // selected one), a ring round the selected threat, and the meeting point of the selected launcher.
    const k = sim.threatTimeScale;
    const target = this.target;
    for (const t of sim.threats) {
      if (!sim.isVisible(t)) continue;
      const tti = timeToImpact({ x: t.x, y: t.y, vx: t.vx * k, vy: t.vy * k }, world.baseRadius + t.def.radius * 0.5);
      if (!Number.isFinite(tti)) continue;
      const a = this.screenOf(t.x, t.y);
      const b = this.screenOf(t.x + t.vx * k * tti, t.y + t.vy * k * tti);
      if (!a || !b) continue;
      const sel = t === target;
      dashed(g, a, b, sel ? 3 : 2, 0xffffff, sel ? 0.85 : 0.3);
      g.lineStyle(sel ? 3 : 2, 0xff5a3d, sel ? 0.95 : 0.45)
        .lineBetween(b.x - 7, b.y - 7, b.x + 7, b.y + 7).lineBetween(b.x - 7, b.y + 7, b.x + 7, b.y - 7);
    }
    if (target) {
      const p = this.screenOf(target.x, target.y);
      const side = this.screenOf(target.x + target.def.radius * THREAT_ART_SCALE, target.y);
      if (p) {
        const r = (side ? Math.max(14, Math.abs(side.x - p.x)) : 22) + 8 + Math.sin(this.clock * 6) * 2;
        g.lineStyle(3, 0xffffff, 0.95).strokeCircle(p.x, p.y, r);
        // Corner ticks make the selection readable against any background.
        for (let i = 0; i < 4; i++) {
          const a = i * Math.PI / 2 + Math.PI / 4;
          g.lineBetween(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, p.x + Math.cos(a) * (r + 8), p.y + Math.sin(a) * (r + 8));
        }
      }
      const d = this.selectedLauncher;
      const sol = d ? sim.solution(d, target) : undefined;
      if (sol && Number.isFinite(sol.flightTime) && (!sol.blocked || sol.blocked === 'out_of_ammo')) {
        const m = this.screenOf(sol.meetX, sol.meetY);
        // In Expert the marker carries no colour: the player judges the margin from the times.
        const hex = this.difficulty === 'expert' ? '#ffffff' : MARGIN_COLORS[sol.color];
        const color = Phaser.Display.Color.HexStringToColor(hex).color;
        if (m) {
          g.lineStyle(3, 0x1d2a44, 0.7).strokeCircle(m.x, m.y, 13);
          g.lineStyle(3, color, sol.blocked ? 0.5 : 1).strokeCircle(m.x, m.y, 11)
            .lineBetween(m.x - 17, m.y, m.x - 7, m.y).lineBetween(m.x + 7, m.y, m.x + 17, m.y)
            .lineBetween(m.x, m.y - 17, m.x, m.y - 7).lineBetween(m.x, m.y + 7, m.x, m.y + 17);
        }
      }
    }

    for (const t of sim.threats) {
      // Threats not yet detected (dusk stages) show nowhere: only the lane warnings point their way.
      if (!sim.isDetected(t)) continue;
      const p = this.screenOf(t.x, t.y);
      const onScreen = p != null && p.x >= free.left && p.x <= free.right && p.y >= free.top && p.y <= free.bottom;
      if (!onScreen) {
        // Edge arrow pointing at a threat outside the view; it grows as the threat gets closer.
        if (!centre) continue;
        const target = p ?? this.screenOf(t.x * 0.5, t.y * 0.5);
        if (!target) continue;
        const dir = Math.atan2(target.y - centre.y, target.x - centre.x);
        const edge = edgePoint(free, centre, dir);
        const near = 1 + Math.max(0, 1 - (StageSim.distance(t) - world.viewRadius) / (world.spawnRadius - world.viewRadius)) * 0.6;
        this.arrow(g, edge, dir, near, Phaser.Display.Color.HexStringToColor(colorOf(t.def, this.colorBlind)).color, 0.9);
        continue;
      }
      // Health bar for tough threats that need several hits.
      if (t.def.hp >= 30 && t.hp < t.def.hp) {
        const side = this.screenOf(t.x + t.def.radius * THREAT_ART_SCALE, t.y);
        const r = side ? Math.max(10, Math.abs(side.x - p.x)) : 20;
        const w = Math.max(48, r * 2);
        const y = p.y - r - 14;
        g.fillStyle(0x1d2a44, 0.8).fillRect(p.x - w / 2, y, w, 7);
        g.fillStyle(0xffd34d).fillRect(p.x - w / 2 + 1, y + 1, (w - 2) * (t.hp / t.def.hp), 5);
      }
    }
  }

  /** A filled arrow at `at`, pointing along `dir` (radians, screen space). */
  private arrow(g: Phaser.GameObjects.Graphics, at: { x: number; y: number }, dir: number, scale: number, color: number, alpha: number): void {
    const c = Math.cos(dir), s = Math.sin(dir);
    const len = 22 * scale, half = 12 * scale;
    // Tip forward along dir, base behind it.
    const tipX = at.x + c * len * 0.5, tipY = at.y + s * len * 0.5;
    const bx = at.x - c * len * 0.5, by = at.y - s * len * 0.5;
    g.fillStyle(0x1d2a44, alpha * 0.6).fillCircle(at.x, at.y, len * 0.75);
    g.fillStyle(color, alpha).fillTriangle(tipX, tipY, bx - s * half, by + c * half, bx + s * half, by - c * half);
  }

  /** The part of the canvas the HUD leaves free (game pixels), with a small margin. */
  private free(): ScreenRect {
    if (this.freeRect) return this.freeRect;
    const { width, height } = this.scale.gameSize;
    const rect = this.game.canvas.getBoundingClientRect();
    const k = rect.height > 0 ? height / rect.height : 1;
    const bar = document.querySelector('.hud-top')?.getBoundingClientRect();
    const top = bar && rect.height > 0 ? (bar.bottom - rect.top) * k : height * 0.1;
    let bottom = height;
    if (this.orientation === 'portrait') {
      const dock = document.querySelector('.defense-bar')?.getBoundingClientRect();
      if (dock && rect.height > 0) bottom = (dock.top - rect.top) * k;
    }
    const r = { left: EDGE_GAP, right: width - EDGE_GAP, top: Math.max(40, top + EDGE_GAP), bottom: Math.min(height, bottom) - EDGE_GAP };
    // Only cache real measurements (the HUD may not be laid out on the very first frame).
    if (bar && rect.height > 0) this.freeRect = r;
    return r;
  }

  private pause(): void {
    if (this.ended || this.paused) return;
    this.paused = true;
    this.showPauseMenu();
  }

  private resume(): void {
    this.pauseMenuOpen = false;
    this.ctx.ui.clear();
    this.paused = false;
  }

  private showPauseMenu(): void {
    const { ui, services } = this.ctx;
    this.pauseMenuOpen = true;
    showPause(ui, {
      onResume: () => this.resume(),
      onSettings: () => {
        this.pauseMenuOpen = false;
        openSettings(this.ctx, () => {
          // Rebuild the HUD so new colours and text size apply, then return to the pause menu.
          this.hud = new Hud(ui, () => this.pause(), (key) => this.onHudButton(key));
          this.freeRect = null;
          this.showPauseMenu();
        });
      },
      onQuit: () => {
        this.pauseMenuOpen = false;
        this.spendArsenalStock();
        services.analytics.log('quit_during_stage', {
          stageId: this.stage.stageId, timeSeconds: round1(this.sim.time), wave: this.sim.currentWaveNumber, reason: 'menu', orientation: this.orientation,
        });
        ui.clear();
        this.scene.start('Menu', { screen: 'select' });
      },
    });
  }

  /** Takes the Arsenal stock fired this stage out of store (once, at the end or on quit). */
  private spendArsenalStock(): void {
    if (this.stockSpent) return;
    this.stockSpent = true;
    this.ctx.arsenal.use(this.sim.reserveUsed);
    void this.ctx.profile.persist();
  }
  private stockSpent = false;

  private endStage(won: boolean): void {
    if (this.ended) return;
    this.ended = true;
    this.spendArsenalStock();
    // The result screen may follow the phone again; the next attempt starts in the new layout.
    this.ctx.layoutLocked = false;
    document.documentElement.dataset.rotateBack = 'false';
    const { profile, services, ui } = this.ctx;
    const stars = starsFor(this.stage, won, this.sim.shieldFraction);
    // Winning a stage again pays less than the first win (economy.replayRewardFactor).
    const replay = profile.stage(this.stage.stageId).wins > 0;
    const reward = rewardFor(this.stage, stars, this.sim.time, replay ? this.ctx.content.economy.replayRewardFactor : 1);
    const cityBonus = won ? cityCoinBonus(reward.total, this.cityFx) : 0;
    const usage = Object.fromEntries(Object.entries(this.usage).map(([k, v]) => [`used_${k}`, v]));
    const report = debrief(this.sim);
    // Commendations: optional goals, each paid once, in full even on a replay.
    const summary: BattleSummary = {
      won, interceptors: report.interceptors, orders: report.orders, hits: report.hits, reached: report.reached,
      abilitiesUsed: this.sim.abilityUses, difficulty: this.difficulty,
    };
    const earnedNow = newlyEarned(this.stage.stageId, this.stage.commendations, summary, (k) => profile.hasCommendation(k));
    const commendationCoins = earnedNow.reduce((n, c) => n + c.coins, 0);
    const failures = Object.fromEntries(report.reasons.map((r) => [`fail_${r.reason}`, r.count]));
    services.analytics.log(won ? 'stage_win' : 'stage_fail', {
      stageId: this.stage.stageId,
      timeSeconds: round1(this.sim.time),
      shieldRemaining: Math.round(this.sim.shieldFraction * 100),
      stars,
      assisted: this.assisted,
      orientation: this.orientation,
      cityBonusCoins: cityBonus,
      difficulty: this.difficulty,
      // Fire control: orders, interceptors, and how they ended (section 6A).
      shotOrders: this.sim.shots.length,
      interceptors: this.sim.shots.reduce((n, s) => n + s.shots, 0),
      shotsHit: this.sim.shots.filter((s) => s.outcome === 'hit').length,
      shotsMissed: this.sim.shots.filter((s) => s.outcome === 'missed').length,
      shotsTooLate: this.sim.shots.filter((s) => s.outcome === 'too_late').length,
      costSpent: this.sim.costSpent,
      reachedCity: report.reached,
      calloutsSaid: this.stageAudio.said,
      commendationsNew: earnedNow.map((c) => c.id).join(','),
      commendationCoins,
      ...failures,
      ...usage,
    });
    profile.recordResult(this.stage.stageId, won, stars);
    if (reward.total > 0) profile.wallet.credit(reward.total, `stage_win:${this.stage.stageId}`);
    if (cityBonus > 0) profile.wallet.credit(cityBonus, `city_bonus:${this.stage.stageId}`);
    for (const c of earnedNow) {
      profile.addCommendation(commendationKey(this.stage.stageId, c.id));
      profile.wallet.credit(c.coins, `commendation:${this.stage.stageId}:${c.id}`);
    }
    void profile.persist();

    // One concrete suggestion for what to do next (city or workshop).
    const step = this.nextStepFor(won, stars, report.reasons.map((r) => r.reason));
    const commendations = (this.stage.commendations ?? []).map((c) => ({
      def: c, earned: profile.hasCommendation(commendationKey(this.stage.stageId, c.id)), isNew: earnedNow.includes(c),
    }));

    const order = this.ctx.content.world.stages;
    const next = order[order.indexOf(this.stage.stageId) + 1];

    // A loss replay shows the threats that got through (section 6A, teaching tool).
    const incidents = won ? [] : replayIncidents(report);
    let replays = 0;
    const result = () => showResult(ui, {
      won, stars, coins: reward.total + cityBonus, speedBonus: reward.speed, cityBonus,
      replayPercent: replay ? Math.round(this.ctx.content.economy.replayRewardFactor * 100) : undefined,
      // Nudge toward the workshop whenever an upgrade is affordable (this teaches upgrades).
      onWorkshop: this.ctx.shop.anyAffordable() ? () => { ui.clear(); this.scene.start('Menu', { screen: 'workshop' }); } : undefined,
      onRetry: () => { ui.clear(); this.scene.restart({ stageId: this.stage.stageId }); },
      onMenu: () => { ui.clear(); this.scene.start('Menu', { screen: 'select' }); },
      onNext: next ? () => { ui.clear(); this.scene.start('Stage', { stageId: next }); } : undefined,
      debrief: report,
      commendations: won ? commendations : undefined,
      nextStep: step ?? undefined,
      nextStepNameKey: step?.defenseId ? this.content.defenses[step.defenseId].name_key : undefined,
      onNextStep: step ? () => { ui.clear(); this.scene.start('Menu', { screen: step.target }); } : undefined,
      onReplay: incidents.length ? () => {
        replays++;
        services.analytics.log('replay_watched', { stageId: this.stage.stageId, incidents: incidents.length, times: replays });
        showReplay(ui, {
          incidents,
          baseRadius: this.content.world.baseRadius,
          viewRadius: this.content.world.viewRadius,
          pads: this.content.world.pads,
          threatColor: (id) => colorOf(this.content.threats[id], this.colorBlind),
          threatName: (id) => ui.loc.t(this.content.threats[id].name_key),
          marginColors: MARGIN_COLORS,
          onClose: result,
        });
      } : undefined,
    });

    // Short pause so the last sparks land before the result panel.
    this.time.delayedCall(900, () => {
      this.stageAudio.end(won);
      result();
    });
  }

  /** The result screen's suggestion (core/nextStep.ts), from what the city and the shop offer now. */
  private nextStepFor(won: boolean, stars: number, reasons: FailReason[]): NextStep | null {
    const { city, shop, content } = this.ctx;
    const freePlot = city.def.plots.some((p) => !city.buildingOn(p.plotId) && !city.lockOf(p.plotId));
    return nextStep({
      won, stars, reasons, dusk: this.stage.detectRadius != null,
      radarBuilt: !!city.plotOf('radar'), arsenalBuilt: !!city.plotOf('arsenal'), powerBuilt: !!city.plotOf('power_station'),
      build: (id) => {
        if (!content.city.buildings[id] || city.plotOf(id) || !freePlot) return null;
        const o = city.offer(id);
        return o.price == null ? null : { price: o.price, affordable: o.affordable };
      },
      upgrades: this.stage.loadout.map((l) => shop.offer(l.defenseId))
        .filter((o) => o.kind === 'upgrade' && o.price != null && o.nextLevel != null && content.defenses[o.defenseId].kind === 'interceptor')
        .map((o) => ({ defenseId: o.defenseId, nextLevel: o.nextLevel!, price: o.price!, affordable: o.affordable })),
    });
  }

  /** Game pixels -> page (CSS) pixels, for DOM toasts. */
  private toViewport(x: number, y: number): { x: number; y: number } {
    const rect = this.game.canvas.getBoundingClientRect();
    const k = rect.width / this.scale.gameSize.width;
    return { x: rect.left + x * k, y: rect.top + Math.max(40, y) * k };
  }
}

/** A dashed line (Phaser graphics have no dash style). */
function dashed(g: Phaser.GameObjects.Graphics, a: { x: number; y: number }, b: { x: number; y: number }, width: number, color: number, alpha: number): void {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 1) return;
  const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
  g.lineStyle(width, color, alpha);
  for (let s = 0; s < len; s += 16) {
    const e = Math.min(len, s + 9);
    g.lineBetween(a.x + ux * s, a.y + uy * s, a.x + ux * e, a.y + uy * e);
  }
}

/** Keeps a point inside a rectangle. */
function clampTo(r: ScreenRect, p: { x: number; y: number }): { x: number; y: number } {
  return { x: Math.min(r.right, Math.max(r.left, p.x)), y: Math.min(r.bottom, Math.max(r.top, p.y)) };
}

/** Where a ray from `from` (inside the rectangle) along `dir` leaves the rectangle. */
function edgePoint(r: ScreenRect, from: { x: number; y: number }, dir: number): { x: number; y: number } {
  const c = Math.cos(dir), s = Math.sin(dir);
  let t = Infinity;
  if (c > 1e-6) t = Math.min(t, (r.right - from.x) / c);
  if (c < -1e-6) t = Math.min(t, (r.left - from.x) / c);
  if (s > 1e-6) t = Math.min(t, (r.bottom - from.y) / s);
  if (s < -1e-6) t = Math.min(t, (r.top - from.y) / s);
  if (!Number.isFinite(t) || t < 0) t = 0;
  return clampTo(r, { x: from.x + c * t, y: from.y + s * t });
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
