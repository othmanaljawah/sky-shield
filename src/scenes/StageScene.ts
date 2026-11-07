// Renders a StageSim and turns taps into commands. Game rules stay in StageSim.

import Phaser from 'phaser';
import type { AppContext } from '../app/AppContext';
import { buildLoadout } from '../core/loadout';
import { HELP_BONUS_SHIELD } from '../core/Profile';
import { rewardFor, StageSim, starsFor, type SimEvent } from '../core/StageSim';
import type { StageDef } from '../core/types';
import { Hud, type HudButton } from '../ui/Hud';
import { showHelp, showHint, showPause, showResult } from '../ui/screens';
import { openSettings } from '../app/settings';
import { TEST_HOOKS } from '../app/testHooks';
import { colorOf, defenseKey, drawBackdrop, drawCity, threatKey } from './art';

const SPARK_COLORS = [0xff6b9a, 0xffd34d, 0x6be3ff, 0x9dff7a, 0xc38bff, 0xffffff];
/** Largest simulation step; protects against huge jumps after the tab was in the background. */
const MAX_DT = 1 / 20;
/** Threat art is drawn larger than its hit radius so it reads clearly on small phones. */
const THREAT_ART_SCALE = 1.5;
const HIT_FLASH_SECONDS = 0.12;
/** World y for incoming-threat arrows: just below the HUD's top bar on phones. */
const WARNING_Y = 140;
/** Radius the blast textures are drawn at (see art.ts). */
const BLAST_TEX_RADIUS = 64;
/** Sideways finger movement (world units) before a press on a launcher becomes a drag. */
const DRAG_THRESHOLD = 18;

export class StageScene extends Phaser.Scene {
  sim!: StageSim;
  private stage!: StageDef;
  private hud!: Hud;
  paused = false;
  private ended = false;
  /** True when this attempt got adaptive help after repeated losses. */
  private assisted = false;
  /** Defences handed out for free when this stage started. */
  private earned: string[] = [];

  private threatSprites = new Map<number, Phaser.GameObjects.Image>();
  private interceptorSprites = new Map<number, Phaser.GameObjects.Image>();
  /** Hidden sprites kept for reuse (see syncMap). */
  private threatPool: Phaser.GameObjects.Image[] = [];
  private interceptorPool: Phaser.GameObjects.Image[] = [];
  private defenseSprites = new Map<number, Phaser.GameObjects.Image>();
  private hitFlash = new Map<number, number>();
  private fx!: Phaser.GameObjects.Graphics;
  private domeFill!: Phaser.GameObjects.Image;
  private domeRing!: Phaser.GameObjects.Image;
  private blastFills = new Map<number, Phaser.GameObjects.Image>();
  private blastRings = new Map<number, Phaser.GameObjects.Image>();
  private blastFillPool: Phaser.GameObjects.Image[] = [];
  private blastRingPool: Phaser.GameObjects.Image[] = [];
  private slowOverlay!: Phaser.GameObjects.Rectangle;
  private domeFlash = 0;
  private sparks!: Phaser.GameObjects.Particles.ParticleEmitter;
  private targets: { x: number; y: number; age: number }[] = [];
  /** Where a finger is held down on the sky; launchers keep firing there while held. */
  private hold: { x: number; y: number } | null = null;
  /** A finger pressed on a launcher: a tap selects it, a sideways drag moves it. */
  private press: { uid: number; startX: number; moved: boolean } | null = null;
  /** Shots per defence and uses per ability, reported with the stage result. */
  private usage: Record<string, number> = {};
  private debugText?: Phaser.GameObjects.Text;

  constructor(private readonly ctx: AppContext) {
    super('Stage');
  }

  init(data: { stageId: string }): void {
    const { content, profile } = this.ctx;
    this.stage = content.stages[data.stageId];
    // A stage that uses a defence the player doesn't own yet hands it out for free ("earned in stages").
    this.earned = this.stage.loadout.map((l) => l.defenseId).filter((id) => profile.grantDefense(id));
    if (this.earned.length) void profile.persist();
    const loadout = buildLoadout(content, this.stage, (id) => profile.defenseLevel(id));
    this.assisted = profile.needsHelp(this.stage.stageId);
    this.sim = new StageSim(
      content, this.stage, loadout, Math.random,
      this.assisted ? HELP_BONUS_SHIELD : 0,
      profile.settings.assist ? content.assist : null,
    );
    this.paused = false;
    this.ended = false;
    this.threatSprites.clear();
    this.interceptorSprites.clear();
    // Sprites belong to the previous run of the scene, which Phaser has destroyed.
    this.threatPool = [];
    this.interceptorPool = [];
    this.blastFills.clear();
    this.blastRings.clear();
    this.blastFillPool = [];
    this.blastRingPool = [];
    this.defenseSprites.clear();
    this.hitFlash.clear();
    this.targets = [];
    this.hold = null;
    this.press = null;
    this.usage = {};
  }

  create(): void {
    const { content, ui, services } = this.ctx;
    const world = content.world;
    drawBackdrop(this, world);
    this.domeFill = this.add.image(world.base.x, world.groundY, 'dome_fill');
    this.domeRing = this.add.image(world.base.x, world.groundY, 'dome_ring');
    drawCity(this, world);
    this.fx = this.add.graphics().setDepth(5);
    this.slowOverlay = this.add.rectangle(0, 0, world.width, world.height, 0x6a5cff, 0.14).setOrigin(0).setDepth(7).setVisible(false);

    for (const d of this.sim.defenses) {
      const img = this.add.image(d.x, d.y, defenseKey(d.def.defenseId, this.colorBlind)).setDepth(3);
      this.defenseSprites.set(d.uid, img);
    }

    this.sparks = this.add.particles(0, 0, 'spark', {
      speed: { min: 60, max: 280 },
      lifespan: { min: 350, max: 750 },
      scale: { start: 1.1, end: 0 },
      tint: SPARK_COLORS,
      emitting: false,
      // Cap on live sparks keeps big swarm/boss bursts cheap on low-end phones.
      maxParticles: 400,
    }).setDepth(6);

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.onPointerDown(p.worldX, p.worldY));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!p.isDown) return;
      if (this.press) {
        if (!this.press.moved && Math.abs(p.worldX - this.press.startX) > DRAG_THRESHOLD) this.press.moved = true;
        if (this.press.moved && !this.paused) this.sim.moveDefense(this.press.uid, p.worldX);
      } else if (this.hold) {
        this.hold = { x: p.worldX, y: p.worldY };
      }
    });
    const release = () => {
      // A tap (no drag) on the shield launcher switches it on.
      if (this.press && !this.press.moved && !this.paused) {
        const d = this.sim.defenses.find((q) => q.uid === this.press!.uid);
        if (d?.def.kind === 'shield') this.onHudButton(`d:${d.uid}`);
      }
      this.press = null;
      this.hold = null;
    };
    this.input.on('pointerup', release);
    this.input.on('pointerupoutside', release);
    this.input.on('gameout', release);

    this.hud = new Hud(ui, () => this.pause(), (key) => this.onHudButton(key));
    // Leaving the app mid-stage (home button, app switch, closing) counts as a quit for drop-off analysis.
    let hiddenLogged = false;
    const onHidden = () => {
      if (!document.hidden || hiddenLogged || this.ended) return;
      hiddenLogged = true;
      services.analytics.log('quit_during_stage', {
        stageId: this.stage.stageId, timeSeconds: round1(this.sim.time), wave: this.sim.currentWaveNumber, reason: 'app_hidden',
      });
      if (!this.paused) this.pause(); // come back to a paused game, not a lost city
    };
    document.addEventListener('visibilitychange', onHidden);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      ui.clearHud();
      document.removeEventListener('visibilitychange', onHidden);
    });

    // `assisted` = adaptive help after losses; `easyAssist` = the player's assist setting.
    services.analytics.log('stage_start', { stageId: this.stage.stageId, assisted: this.assisted, easyAssist: this.sim.assist != null });
    services.audio.setMusic('stage');
    for (const id of this.earned) services.analytics.log('defense_bought', { defenseId: id, source: 'earned', stageId: this.stage.stageId, price: 0 });

    if (TEST_HOOKS) {
      // Lets automated play-tests inspect the running stage.
      (window as unknown as { __stage: StageScene }).__stage = this;
      if (new URLSearchParams(location.search).has('debug')) {
        this.debugText = this.add.text(world.width - 10, world.height - 10, '', { fontSize: '22px', color: '#ffffff', backgroundColor: '#0008' })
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
    if (!this.paused) {
      if (this.hold && !this.ended) this.sim.fireAt(this.hold.x, this.hold.y, true);
      this.sim.update(dt);
      this.handleEvents(this.sim.events);
      this.sim.events = [];
    }
    const visualDt = this.paused ? 0 : dt;
    this.syncSprites(visualDt);
    this.drawFx(visualDt);
    this.slowOverlay.setVisible(this.sim.threatTimeScale < 1);
    this.hud.update(this.hudState(), visualDt);
    // Music builds with how busy the sky is.
    const onScreen = this.sim.threats.filter((t) => t.y > 0).length;
    this.ctx.services.audio.setIntensity(this.ended ? 0 : Math.min(1, onScreen / 14));
    this.debugText?.setText(`${this.game.loop.actualFps.toFixed(0)} fps · ${this.sim.threats.length} threats`);
  }

  private get colorBlind(): boolean {
    return this.ctx.profile.settings.colorBlind;
  }

  private hudState() {
    const world = this.ctx.content.world;
    const cb = this.colorBlind;
    const top = Math.min(...Object.values(world.lanes).map((l) => l.spawnY));
    const span = world.groundY - top;
    const buttons: HudButton[] = this.sim.defenses.map((d) => {
      const s = this.sim.stats(d);
      const full = 'reloadSeconds' in s ? s.reloadSeconds : s.rechargeSeconds;
      return {
        key: `d:${d.uid}`, kind: 'defense', shortKey: d.def.short_key, nameKey: d.def.name_key, color: colorOf(d.def, cb), level: d.level,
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
    return {
      shield: this.sim.shieldFraction,
      wave: this.sim.currentWaveNumber,
      totalWaves: this.sim.totalWaves,
      buttons,
      radar: {
        blips: this.sim.threats.map((t) => ({
          x: Phaser.Math.Clamp(t.x / world.width, 0.02, 0.98), y: (t.y - top) / span, behavior: t.def.behavior, color: colorOf(t.def, cb),
        })),
        screenTop: -top / span,
        baseLeft: (world.base.x - world.base.width / 2) / world.width,
        baseRight: (world.base.x + world.base.width / 2) / world.width,
        slowed: this.sim.threatTimeScale < 1,
      },
    };
  }

  private onPointerDown(x: number, y: number): void {
    if (this.paused || this.ended) return;
    const hit = this.sim.defenseAt(x, y);
    if (hit) {
      // Launchers are selected at once; the shield waits for release so a drag doesn't switch it on.
      this.press = { uid: hit.uid, startX: x, moved: false };
      if (hit.def.kind === 'interceptor') this.sim.select(hit.uid);
      return;
    }
    this.sim.fireAt(x, y);
    this.hold = { x, y };
  }

  private onHudButton(key: string): void {
    if (this.paused || this.ended) return;
    const [kind, id] = key.split(':');
    if (kind === 'a') this.sim.useAbility(id);
    else this.sim.select(Number(id));
  }

  private countUse(id: string): void {
    this.usage[id] = (this.usage[id] ?? 0) + 1;
  }

  private handleEvents(events: SimEvent[]): void {
    const { ui, services } = this.ctx;
    const sfx = services.audio;
    for (const e of events) {
      switch (e.type) {
        case 'threat_destroyed':
          this.sparks.explode(e.threatId === 'drone_swarm' ? 10 : e.threatId === 'fast_rocket' ? 18 : e.threatId === 'carrier_boss' ? 90 : 40, e.x, e.y);
          if (e.threatId === 'carrier_boss') {
            this.cameras.main.flash(250, 255, 240, 200);
            sfx.play('big_sparkle');
          } else {
            sfx.play('sparkle');
          }
          break;
        case 'threat_launched':
          this.sparks.explode(6, e.x, e.y);
          sfx.play('drop');
          break;
        case 'threat_hit':
          this.hitFlash.set(e.id, HIT_FLASH_SECONDS);
          break;
        case 'blast':
          sfx.play('pop');
          break;
        case 'wave_started':
          sfx.play('wave');
          break;
        case 'fired': {
          const d = this.sim.defenses.find((x) => x.uid === e.defenseUid);
          if (d) this.countUse(d.def.defenseId);
          this.targets.push({ x: e.tx, y: e.ty, age: 0 });
          sfx.play(d?.def.defenseId === 'long_range_aa' ? 'launch_heavy' : 'launch_light');
          break;
        }
        case 'base_hit':
          this.domeFlash = 1;
          if (e.damage > 0) {
            this.cameras.main.shake(140, 0.004);
            sfx.play('thud');
          } else {
            sfx.play('pop'); // fully absorbed by the energy shield
          }
          break;
        case 'fire_blocked': {
          const p = this.toViewport(e.x, e.y);
          if (e.reason !== 'not_interceptor') {
            ui.toast(ui.loc.t(`feedback.${e.reason}`), p.x, p.y);
            sfx.play('blocked');
          }
          break;
        }
        case 'shield_on': {
          sfx.play('shield');
          const d = this.sim.defenses.find((x) => x.uid === e.defenseUid);
          if (d) {
            this.countUse(d.def.defenseId);
            services.analytics.log('ability_used', { stageId: this.stage.stageId, abilityId: d.def.defenseId, timeSeconds: round1(this.sim.time) });
          }
          break;
        }
        case 'ability_used':
          sfx.play('slow');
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

  private syncSprites(dt: number): void {
    const cb = this.colorBlind;
    syncMap(this.threatSprites, this.sim.threats, (t) => this.add.image(t.x, t.y, threatKey(t.def.threatId, cb)).setDepth(4).setScale(THREAT_ART_SCALE), (img, t) => {
      img.setPosition(t.x, t.y);
      // Follows the colour-blind setting if it changes mid-stage.
      const key = threatKey(t.def.threatId, cb);
      if (img.texture.key !== key) img.setTexture(key);
      if (t.def.behavior === 'straight') img.setRotation(Math.atan2(t.vy, t.vx));
      const flash = this.hitFlash.get(t.id) ?? 0;
      if (flash > 0) {
        img.setTintFill(0xffffff);
        this.hitFlash.set(t.id, flash - dt);
      } else if (img.isTinted) {
        img.clearTint();
        this.hitFlash.delete(t.id);
      }
    }, this.threatPool);
    syncMap(this.interceptorSprites, this.sim.interceptors, (p) => this.add.image(p.x, p.y, 'interceptor').setDepth(4), (img, p) => {
      img.setPosition(p.x, p.y);
    }, this.interceptorPool);
    for (const d of this.sim.defenses) {
      const img = this.defenseSprites.get(d.uid)!;
      const key = defenseKey(d.def.defenseId, cb);
      if (img.texture.key !== key) img.setTexture(key);
      img.setX(d.x);
      img.setScale(d.uid === this.sim.selectedUid || this.press?.uid === d.uid ? 1.15 : 1);
      img.setAlpha(d.def.kind === 'shield' && d.cooldown > 0 ? 0.55 : 1);
    }
  }

  private drawFx(dt: number): void {
    const g = this.fx;
    const world = this.ctx.content.world;
    g.clear();

    // Range of the selected launcher.
    const sel = this.sim.defenses.find((d) => d.uid === this.sim.selectedUid);
    if (sel) {
      const s = this.sim.stats(sel);
      if ('range' in s) g.lineStyle(3, Phaser.Display.Color.HexStringToColor(colorOf(sel.def, this.colorBlind)).color, 0.35).strokeCircle(sel.x, sel.y, s.range);
    }
    // Small arrows under the launcher being pressed show it can slide left and right.
    if (this.press && this.sim.canReposition) {
      const d = this.sim.defenses.find((q) => q.uid === this.press!.uid);
      if (d) {
        const y = d.y + 36;
        g.fillStyle(0xffffff, 0.9)
          .fillTriangle(d.x - 46, y, d.x - 32, y - 9, d.x - 32, y + 9)
          .fillTriangle(d.x + 46, y, d.x + 32, y - 9, d.x + 32, y + 9);
      }
    }

    // Interceptor trails.
    for (const p of this.sim.interceptors) {
      const d = this.sim.defenses.find((x) => x.uid === p.defenseUid);
      if (d) g.lineStyle(3, 0xffffff, 0.5).lineBetween(d.x, d.y - 20, p.x, p.y);
    }

    // Target markers fade out after the interceptor arrives.
    this.targets = this.targets.filter((tg) => (tg.age += dt) < 1.2);
    for (const tg of this.targets) {
      const a = 1 - tg.age / 1.2;
      g.lineStyle(2, 0xffffff, a).strokeCircle(tg.x, tg.y, 12).lineBetween(tg.x - 18, tg.y, tg.x + 18, tg.y).lineBetween(tg.x, tg.y - 18, tg.x, tg.y + 18);
    }

    // Blasts: colourful expanding rings, as pooled pre-drawn images (cheap to scale and fade;
    // filling circles in a Graphics object every frame was the game's biggest CPU cost on phones).
    syncMap(this.blastFills, this.sim.blasts, (b) => this.add.image(b.x, b.y, 'blast_fill').setDepth(5).setTint(0xfff3a0), (img, b) => {
      const k = Math.min(1, b.age / 0.35);
      img.setPosition(b.x, b.y).setScale((b.radius * (0.4 + 0.6 * k)) / BLAST_TEX_RADIUS).setAlpha(0.55 * (1 - k));
    }, this.blastFillPool);
    syncMap(this.blastRings, this.sim.blasts, (b) => this.add.image(b.x, b.y, 'blast_ring').setDepth(5).setTint(0xff8fd0), (img, b) => {
      const k = Math.min(1, b.age / 0.35);
      img.setPosition(b.x, b.y).setScale((b.radius * (0.5 + 0.6 * k)) / BLAST_TEX_RADIUS).setAlpha(1 - k);
    }, this.blastRingPool);

    for (const t of this.sim.threats) {
      // Warning arrows for threats still above the screen, drawn just under the HUD bar so
      // they are not hidden. They grow as the threat gets closer.
      if (t.y < 0) {
        const near = 1 + Math.max(0, 1 + t.y / 260) * 0.6;
        const y = WARNING_Y;
        const x = Phaser.Math.Clamp(t.x, 24, world.width - 24);
        g.fillStyle(Phaser.Display.Color.HexStringToColor(colorOf(t.def, this.colorBlind)).color, 0.9)
          .fillTriangle(x - 12 * near, y, x + 12 * near, y, x, y + 20 * near);
      }
      // Health bar for tough threats that need several hits.
      if (t.def.hp >= 30 && t.hp < t.def.hp && t.y > 0) {
        const w = Math.max(56, t.def.radius * 2.4);
        const y = t.y - t.def.radius * THREAT_ART_SCALE - 12;
        g.fillStyle(0x1d2a44, 0.8).fillRect(t.x - w / 2, y, w, 7);
        g.fillStyle(0xffd34d).fillRect(t.x - w / 2 + 1, y + 1, (w - 2) * (t.hp / t.def.hp), 5);
      }
    }

    // City shield dome: brighter when the energy shield is active, flashes on hits.
    this.domeFlash = Math.max(0, this.domeFlash - dt * 3);
    const energy = this.sim.defenses.some((d) => d.activeTime > 0);
    const color = this.domeFlash > 0 && !energy ? 0xffb36b : energy ? 0x7fe3ff : 0x9fe8ff;
    const alpha = (energy ? 0.4 : 0.12 + 0.18 * this.sim.shieldFraction) + this.domeFlash * 0.4;
    // Pre-drawn dome images: only tint, alpha and height change (no per-frame shape building).
    const scaleY = energy ? 380 / 340 : 1;
    this.domeFill.setTint(color).setAlpha(alpha).setScale(1, scaleY);
    this.domeRing.setTint(color).setAlpha(Math.min(1, alpha + 0.3)).setScale(1, scaleY);
  }

  private pause(): void {
    if (this.ended || this.paused) return;
    this.paused = true;
    this.hold = null;
    this.showPauseMenu();
  }

  private showPauseMenu(): void {
    const { ui, services } = this.ctx;
    showPause(ui, {
      onResume: () => {
        ui.clear();
        this.paused = false;
      },
      onSettings: () =>
        openSettings(this.ctx, () => {
          // Rebuild the HUD so new colours and text size apply, then return to the pause menu.
          this.hud = new Hud(ui, () => this.pause(), (key) => this.onHudButton(key));
          this.showPauseMenu();
        }),
      onQuit: () => {
        services.analytics.log('quit_during_stage', {
          stageId: this.stage.stageId, timeSeconds: round1(this.sim.time), wave: this.sim.currentWaveNumber, reason: 'menu',
        });
        ui.clear();
        this.scene.start('Menu', { screen: 'select' });
      },
    });
  }

  private endStage(won: boolean): void {
    if (this.ended) return;
    this.ended = true;
    this.hold = null;
    const { profile, services, ui } = this.ctx;
    const stars = starsFor(this.stage, won, this.sim.shieldFraction);
    // Winning a stage again pays less than the first win (economy.replayRewardFactor).
    const replay = profile.stage(this.stage.stageId).wins > 0;
    const reward = rewardFor(this.stage, stars, this.sim.time, replay ? this.ctx.content.economy.replayRewardFactor : 1);
    const usage = Object.fromEntries(Object.entries(this.usage).map(([k, v]) => [`used_${k}`, v]));
    services.analytics.log(won ? 'stage_win' : 'stage_fail', {
      stageId: this.stage.stageId,
      timeSeconds: round1(this.sim.time),
      shieldRemaining: Math.round(this.sim.shieldFraction * 100),
      stars,
      assisted: this.assisted,
      ...usage,
    });
    profile.recordResult(this.stage.stageId, won, stars);
    if (reward.total > 0) profile.wallet.credit(reward.total, `stage_win:${this.stage.stageId}`);
    void profile.persist();

    const order = this.ctx.content.world.stages;
    const next = order[order.indexOf(this.stage.stageId) + 1];

    // Short pause so the last sparks land before the result panel.
    this.time.delayedCall(900, () => {
      services.audio.play(won ? 'win' : 'lose');
      showResult(ui, {
        won, stars, coins: reward.total, speedBonus: reward.speed,
        replayPercent: replay ? Math.round(this.ctx.content.economy.replayRewardFactor * 100) : undefined,
        // Nudge toward the workshop whenever an upgrade is affordable (this teaches upgrades).
        onWorkshop: this.ctx.shop.anyAffordable() ? () => { ui.clear(); this.scene.start('Menu', { screen: 'workshop' }); } : undefined,
        onRetry: () => { ui.clear(); this.scene.restart({ stageId: this.stage.stageId }); },
        onMenu: () => { ui.clear(); this.scene.start('Menu', { screen: 'select' }); },
        onNext: next ? () => { ui.clear(); this.scene.start('Stage', { stageId: next }); } : undefined,
      });
    });
  }

  private toViewport(x: number, y: number): { x: number; y: number } {
    const rect = this.game.canvas.getBoundingClientRect();
    const k = rect.width / this.ctx.content.world.width;
    return { x: rect.left + x * k, y: rect.top + Math.max(40, y) * k };
  }
}

/** Keeps one sprite per entity id: creates new ones, updates existing, destroys removed. */
function syncMap<T extends { id: number }>(
  map: Map<number, Phaser.GameObjects.Image>,
  items: T[],
  create: (item: T) => Phaser.GameObjects.Image,
  update: (img: Phaser.GameObjects.Image, item: T) => void,
  pool: Phaser.GameObjects.Image[],
): void {
  const alive = new Set<number>();
  for (const it of items) {
    alive.add(it.id);
    let img = map.get(it.id);
    if (!img) {
      // Reuse a hidden sprite when possible: avoids garbage-collection hitches on low-end phones.
      img = pool.pop();
      if (img) img.setVisible(true).setRotation(0).clearTint();
      else img = create(it);
      map.set(it.id, img);
    }
    update(img, it);
  }
  for (const [id, img] of map) {
    if (!alive.has(id)) {
      img.setVisible(false);
      pool.push(img);
      map.delete(id);
    }
  }
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
