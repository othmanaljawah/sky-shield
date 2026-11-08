// Renders a StageSim and turns taps into commands. Game rules stay in StageSim.

import Phaser from 'phaser';
import type { AppContext } from '../app/AppContext';
import { buildLoadout } from '../core/loadout';
import { HELP_BONUS_SHIELD } from '../core/Profile';
import { cityCoinBonus, NO_CITY_EFFECTS, type CityEffects } from '../core/City';
import { rewardFor, StageSim, starsFor, type SimEvent } from '../core/StageSim';
import type { GameContent, StageDef } from '../core/types';
import { orientationFor, type Orientation } from '../core/orientation';
import { Hud, type HudButton } from '../ui/Hud';
import { showHelp, showHint, showPause, showResult } from '../ui/screens';
import { openSettings } from '../app/settings';
import { TEST_HOOKS } from '../app/testHooks';
import { colorOf } from './art';
import { StageView3D } from '../render3d/StageView3D';

const SPARK_COLORS = [0xff6b9a, 0xffd34d, 0x6be3ff, 0x9dff7a, 0xc38bff, 0xffffff];
/** Largest simulation step; protects against huge jumps after the tab was in the background. */
const MAX_DT = 1 / 20;
/** Threat art is drawn larger than its hit radius so it reads clearly on small phones. */
const THREAT_ART_SCALE = 1.5;
/** Fallback world y for incoming-threat arrows when the HUD can't be measured. */
const WARNING_Y = 140;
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
  /** Content for this attempt's layout (landscape as authored, or derived portrait). */
  private content!: GameContent;
  private orientation: Orientation = 'landscape';
  /** Bonuses from the player's city buildings (Build mode), fixed for this attempt. */
  private cityFx: CityEffects = NO_CITY_EFFECTS;
  /** Defences handed out for free when this stage started. */
  private earned: string[] = [];

  /** The 3D world (threats, launchers, blasts, dome); Phaser only draws 2D overlays on top. */
  private view!: StageView3D;
  private fx!: Phaser.GameObjects.Graphics;
  private slowOverlay!: Phaser.GameObjects.Rectangle;
  private sparks!: Phaser.GameObjects.Particles.ParticleEmitter;
  private targets: { x: number; y: number; age: number }[] = [];
  /** Where a finger is held down on the sky; launchers keep firing there while held. */
  private hold: { x: number; y: number } | null = null;
  /** A finger pressed on a launcher: a tap selects it, a sideways drag moves it. */
  private press: { uid: number; startX: number; moved: boolean } | null = null;
  /** Shots per defence and uses per ability, reported with the stage result. */
  private usage: Record<string, number> = {};
  private debugText?: Phaser.GameObjects.Text;
  /** World y just under the HUD's top bar (measured; the bar is taller in portrait). */
  private warningY: number | null = null;

  constructor(private readonly ctx: AppContext) {
    super('Stage');
  }

  init(data: { stageId: string }): void {
    // Each attempt starts in the screen's current layout, then keeps it.
    this.ctx.syncOrientation();
    const { profile } = this.ctx;
    // The layout is fixed for the whole attempt (portrait uses the derived portrait content).
    this.orientation = this.ctx.orientation;
    this.content = this.ctx.contentFor(this.orientation);
    const content = this.content;
    this.stage = content.stages[data.stageId];
    // A stage that uses a defence the player doesn't own yet hands it out for free ("earned in stages").
    this.earned = this.stage.loadout.map((l) => l.defenseId).filter((id) => profile.grantDefense(id));
    if (this.earned.length) void profile.persist();
    const loadout = buildLoadout(content, this.stage, (id) => profile.defenseLevel(id));
    this.assisted = profile.needsHelp(this.stage.stageId);
    this.cityFx = this.ctx.city.effects();
    this.sim = new StageSim(
      content, this.stage, loadout, Math.random,
      // Adaptive help after losses plus the city's power station.
      (this.assisted ? HELP_BONUS_SHIELD : 0) + this.cityFx.bonusShield,
      profile.settings.assist ? content.assist : null,
      this.cityFx.shieldRechargeScale,
    );
    this.paused = false;
    this.ended = false;
    this.targets = [];
    this.hold = null;
    this.press = null;
    this.usage = {};
  }

  create(): void {
    const { ui, services } = this.ctx;
    const world = this.content.world;
    this.ctx.world3d.setMode('stage');
    this.ctx.world3d.addTo(this);
    this.view = new StageView3D(this.ctx.world3d, this.sim, this.colorBlind);
    this.fx = this.add.graphics().setDepth(5);
    this.slowOverlay = this.add.rectangle(0, 0, world.width, world.height, 0x6a5cff, 0.14).setOrigin(0).setDepth(7).setVisible(false);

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
        stageId: this.stage.stageId, timeSeconds: round1(this.sim.time), wave: this.sim.currentWaveNumber, reason: 'app_hidden', orientation: this.orientation,
      });
      if (!this.paused) this.pause(); // come back to a paused game, not a lost city
    };
    document.addEventListener('visibilitychange', onHidden);
    // Turning the phone mid-stage pauses it; a cover asks the player to turn it back (app/orientation.ts).
    this.ctx.layoutLocked = true;
    const onTurn = () => {
      this.warningY = null;
      if (orientationFor(window.innerWidth, window.innerHeight) !== this.orientation && !this.paused && !this.ended) this.pause();
    };
    window.addEventListener('resize', onTurn);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      ui.clearHud();
      this.view.dispose();
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('resize', onTurn);
      this.ctx.layoutLocked = false;
      // Back in the menus the layout may follow the screen again.
      setTimeout(() => this.ctx.syncOrientation(), 0);
    });

    // `assisted` = adaptive help after losses; `easyAssist` = the player's assist setting.
    services.analytics.log('stage_start', {
      stageId: this.stage.stageId, assisted: this.assisted, easyAssist: this.sim.assist != null, orientation: this.orientation,
      cityShield: this.cityFx.bonusShield, cityRechargePercent: Math.round((1 - this.cityFx.shieldRechargeScale) * 100), cityCoinPercent: this.cityFx.coinBonusPercent,
    });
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
    this.view.update(this.sim, visualDt, this.colorBlind, this.press?.uid ?? null);
    this.drawFx(visualDt);
    this.ctx.world3d.update(visualDt);
    this.slowOverlay.setVisible(this.sim.threatTimeScale < 1);
    this.hud.update(this.hudState(), visualDt);
    // Music builds with how busy the sky is.
    const onScreen = this.sim.threats.filter((t) => t.y > 0).length;
    this.ctx.services.audio.setIntensity(this.ended ? 0 : Math.min(1, onScreen / 14));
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
    const top = Math.min(...Object.values(world.lanes).map((l) => l.spawnY));
    const span = world.groundY - top;
    const buttons: HudButton[] = this.sim.defenses.map((d) => {
      const s = this.sim.stats(d);
      const full = 'reloadSeconds' in s ? s.reloadSeconds : s.rechargeSeconds * this.sim.shieldRechargeScale;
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
          this.view.flashThreat(e.id);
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
          this.view.flashDome();
          if (e.damage > 0) {
            this.cameras.main.shake(140, 0.004);
            this.ctx.world3d.shake(0.14, 0.004);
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

  private drawFx(dt: number): void {
    const g = this.fx;
    const world = this.content.world;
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

    for (const t of this.sim.threats) {
      // Warning arrows for threats still above the screen, drawn just under the HUD bar so
      // they are not hidden. They grow as the threat gets closer.
      if (t.y < 0) {
        const near = 1 + Math.max(0, 1 + t.y / 260) * 0.6;
        const y = this.arrowY();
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
          stageId: this.stage.stageId, timeSeconds: round1(this.sim.time), wave: this.sim.currentWaveNumber, reason: 'menu', orientation: this.orientation,
        });
        ui.clear();
        this.scene.start('Menu', { screen: 'select' });
      },
    });
  }

  private endStage(won: boolean): void {
    if (this.ended) return;
    this.ended = true;
    // The result screen may follow the phone again; the next attempt starts in the new layout.
    this.ctx.layoutLocked = false;
    document.documentElement.dataset.rotateBack = 'false';
    this.hold = null;
    const { profile, services, ui } = this.ctx;
    const stars = starsFor(this.stage, won, this.sim.shieldFraction);
    // Winning a stage again pays less than the first win (economy.replayRewardFactor).
    const replay = profile.stage(this.stage.stageId).wins > 0;
    const reward = rewardFor(this.stage, stars, this.sim.time, replay ? this.ctx.content.economy.replayRewardFactor : 1);
    const cityBonus = won ? cityCoinBonus(reward.total, this.cityFx) : 0;
    const usage = Object.fromEntries(Object.entries(this.usage).map(([k, v]) => [`used_${k}`, v]));
    services.analytics.log(won ? 'stage_win' : 'stage_fail', {
      stageId: this.stage.stageId,
      timeSeconds: round1(this.sim.time),
      shieldRemaining: Math.round(this.sim.shieldFraction * 100),
      stars,
      assisted: this.assisted,
      orientation: this.orientation,
      cityBonusCoins: cityBonus,
      ...usage,
    });
    profile.recordResult(this.stage.stageId, won, stars);
    if (reward.total > 0) profile.wallet.credit(reward.total, `stage_win:${this.stage.stageId}`);
    if (cityBonus > 0) profile.wallet.credit(cityBonus, `city_bonus:${this.stage.stageId}`);
    void profile.persist();

    const order = this.ctx.content.world.stages;
    const next = order[order.indexOf(this.stage.stageId) + 1];

    // Short pause so the last sparks land before the result panel.
    this.time.delayedCall(900, () => {
      services.audio.play(won ? 'win' : 'lose');
      showResult(ui, {
        won, stars, coins: reward.total + cityBonus, speedBonus: reward.speed, cityBonus,
        replayPercent: replay ? Math.round(this.ctx.content.economy.replayRewardFactor * 100) : undefined,
        // Nudge toward the workshop whenever an upgrade is affordable (this teaches upgrades).
        onWorkshop: this.ctx.shop.anyAffordable() ? () => { ui.clear(); this.scene.start('Menu', { screen: 'workshop' }); } : undefined,
        onRetry: () => { ui.clear(); this.scene.restart({ stageId: this.stage.stageId }); },
        onMenu: () => { ui.clear(); this.scene.start('Menu', { screen: 'select' }); },
        onNext: next ? () => { ui.clear(); this.scene.start('Stage', { stageId: next }); } : undefined,
      });
    });
  }

  /** Where warning arrows go: just under the HUD's top bar, whatever its height in this layout. */
  private arrowY(): number {
    if (this.warningY == null) {
      const bar = document.querySelector('.hud-top');
      const rect = this.game.canvas.getBoundingClientRect();
      if (!bar || rect.height === 0) return WARNING_Y;
      const bottom = bar.getBoundingClientRect().bottom;
      this.warningY = Math.max(40, (bottom - rect.top) * (this.content.world.height / rect.height) + 24);
    }
    return this.warningY;
  }

  private toViewport(x: number, y: number): { x: number; y: number } {
    const rect = this.game.canvas.getBoundingClientRect();
    const k = rect.width / this.content.world.width;
    return { x: rect.left + x * k, y: rect.top + Math.max(40, y) * k };
  }
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
