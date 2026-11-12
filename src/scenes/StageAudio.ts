// Battle sound: turns stage events into positional effects, keeps the threat hums and the
// listener in step with the view, raises radar and fire-control callouts (voice + subtitles),
// the siren, margin alerts and haptics. Rules live in core/audioMix.ts; no game rules here.

import type { AppContext } from '../app/AppContext';
import { CalloutQueue, callout, LANE_DIR, secondsToCity, type Callout } from '../core/audioMix';
import type { MarginColor } from '../core/intercept';
import { bearingToAngle, type SimEvent, type StageSim } from '../core/StageSim';
import type { StageDef } from '../core/types';
import type { MovingSound } from '../services/interfaces';
import type { Hud } from '../ui/Hud';

/** Shield share under which "Shield low" is called out (once per stage). */
const SHIELD_LOW = 0.3;
/** Milliseconds between radar pings for the directions of one wave (longer than the ping's own gap). */
export const PING_SPACING_MS = 180;
/** Seconds between updates of the threat hums (position, distance, Doppler). */
const HUM_UPDATE_SECONDS = 0.1;
/** Seconds a subtitle stays up. */
const SUBTITLE_SECONDS = 3;

export class StageAudio {
  private readonly queue = new CalloutQueue();
  private clock = 0;
  private shieldLowSaid = false;
  private shieldHum = false;
  private humClock = 0;
  /** True while the hums were told to go quiet (paused, ended, or not started yet). */
  private humsQuiet = true;
  /** Margin colour last shown for the selected threat (an alert plays when it turns red). */
  private lastTarget: { id: number; color: MarginColor } | null = null;
  /** Callouts said this stage (reported with the result). */
  said = 0;

  constructor(
    private readonly ctx: AppContext,
    private readonly sim: StageSim,
    private readonly stage: StageDef,
    /** The HUD is rebuilt when settings change, so it is looked up each time. */
    private readonly hud: () => Hud,
  ) {
    const audio = ctx.services.audio;
    audio.setMusic('stage');
    audio.setAmbience('battle', 0);
  }

  /** Every frame (dt = 0 while paused): listener, threat hums, shield hum, alerts and callouts. */
  update(dt: number, paused: boolean, ended: boolean, target: { id: number; color: MarginColor; covered: boolean } | null): void {
    const audio = this.ctx.services.audio;
    const w3d = this.ctx.world3d;
    const b = w3d.battle;
    audio.setListener({ x: b.fx, y: b.fy, upAngle: w3d.battleUpAngle, radius: this.ctx.content.world.viewRadius / Math.max(0.1, b.zoom) });
    // Threat hums: about ten updates a second is plenty (the service smooths over 80 ms).
    if (paused || ended) {
      if (!this.humsQuiet) { audio.setThreats([]); this.humsQuiet = true; }
    } else {
      this.humClock += dt;
      if (this.humsQuiet || this.humClock >= HUM_UPDATE_SECONDS) {
        audio.setThreats(this.movingThreats());
        this.humClock = 0;
        this.humsQuiet = false;
      }
    }
    const shieldOn = !ended && this.sim.defenses.some((d) => d.activeTime > 0);
    if (shieldOn !== this.shieldHum) { this.shieldHum = shieldOn; audio.setShieldHum(shieldOn); }
    if (paused || ended) return;
    this.clock += dt;

    // Margin alert: the selected threat just turned red, with nothing on its way to it.
    if (target && this.lastTarget?.id === target.id && this.lastTarget.color !== 'red' && target.color === 'red' && !target.covered) {
      const t = this.sim.threats.find((q) => q.id === target.id);
      audio.play('alert', t);
      this.queue.push(callout('too_late', {}, this.clock, t ? { x: t.x, y: t.y } : undefined));
    }
    this.lastTarget = target ? { id: target.id, color: target.color } : null;

    if (!this.shieldLowSaid && this.sim.shieldFraction < SHIELD_LOW && this.sim.shield > 0) {
      this.shieldLowSaid = true;
      this.queue.push(callout('shield_low', {}, this.clock));
    }

    const c = this.queue.next(this.clock);
    if (c) this.say(c);
  }

  /** Sounds and haptics for one stage event. */
  onEvent(e: SimEvent): void {
    const { audio, haptics } = this.ctx.services;
    switch (e.type) {
      case 'threat_destroyed':
        audio.play(e.threatId === 'carrier_boss' ? 'big_sparkle' : 'sparkle', e);
        break;
      case 'threat_launched':
        audio.play('drop', e);
        break;
      case 'blast':
        audio.play('pop', e);
        break;
      case 'wave_started':
        audio.play('wave');
        this.onWave(e.wave);
        break;
      case 'defense_moved':
        audio.play('click');
        break;
      case 'fired': {
        const d = this.sim.defenses.find((x) => x.uid === e.defenseUid);
        audio.play(d?.def.defenseId === 'long_range_aa' ? 'launch_heavy' : 'launch_light', d);
        haptics.pulse(e.shots > 1 ? 'salvo' : 'launch');
        break;
      }
      case 'base_hit':
        audio.play(e.damage > 0 ? 'thud' : 'pop', e);
        haptics.pulse(e.damage > 0 ? 'impact' : 'absorbed');
        break;
      case 'fire_blocked':
        if (e.reason !== 'not_interceptor') audio.play('blocked');
        break;
      case 'shield_on':
        audio.play('shield');
        break;
      case 'ability_used':
        audio.play('slow');
        break;
      default:
        break;
    }
  }

  /** The stage is over: music theme, haptics, and the battle sounds stop. */
  end(won: boolean): void {
    const { audio, haptics } = this.ctx.services;
    audio.setThreats([]);
    audio.setShieldHum(false);
    audio.setMusic(won ? 'victory' : 'defeat');
    haptics.pulse(won ? 'win' : 'lose');
    this.queue.clear();
  }

  /** Leaving the stage: positional sound off. */
  dispose(): void {
    const audio = this.ctx.services.audio;
    audio.setThreats([]);
    audio.setShieldHum(false);
    audio.setListener(null);
  }

  /**
   * A wave starts: radar pings from each new direction, the siren on the first wave and when the
   * boss comes, and callouts with honest times ("about 12 seconds" is never more than the truth).
   */
  private onWave(wave: number): void {
    const audio = this.ctx.services.audio;
    const { world, threats } = this.ctx.content;
    const spawns = this.stage.waves[wave - 1]?.spawns ?? [];
    const lanes = new Map<string, { seconds: number; boss: boolean }>();
    for (const s of spawns) {
      const def = threats[s.threat];
      const speed = def.speed * (s.speedScale ?? 1) * (this.sim.assist?.threatSpeedScale ?? 1);
      const seconds = secondsToCity(world.spawnRadius, world.baseRadius, def.radius, speed);
      const prev = lanes.get(s.lane);
      lanes.set(s.lane, { seconds: Math.min(prev?.seconds ?? Infinity, seconds), boss: (prev?.boss ?? false) || !!def.launches });
    }
    const point = (lane: string) => {
      const a = bearingToAngle(world.lanes[lane].angle);
      return { x: Math.cos(a) * world.spawnRadius, y: Math.sin(a) * world.spawnRadius };
    };
    // One ping per direction, a moment apart (the same sound twice at once would be merged).
    [...lanes.keys()].forEach((lane, i) => {
      if (i === 0) audio.play('ping', point(lane));
      else setTimeout(() => audio.play('ping', point(lane)), i * PING_SPACING_MS);
    });
    const boss = [...lanes.entries()].find(([, v]) => v.boss);
    if (wave === 1 || boss) audio.siren();

    if (wave === this.stage.waves.length && this.stage.waves.length > 1) this.queue.push(callout('last_wave', {}, this.clock));
    if (boss) this.queue.push(callout('boss', { dir: LANE_DIR[boss[0]] }, this.clock, point(boss[0])));
    const rest = [...lanes.entries()].filter(([, v]) => !v.boss);
    if (rest.length > 2) {
      this.queue.push(callout('many', { n: rest.length, s: Math.min(...rest.map(([, v]) => v.seconds)) }, this.clock));
    } else {
      for (const [lane, v] of rest) this.queue.push(callout('approach', { dir: LANE_DIR[lane], s: v.seconds }, this.clock, point(lane)));
    }
  }

  private say(c: Callout): void {
    const { profile, services } = this.ctx;
    if (!profile.settings.callouts) return;
    const t = services.loc.t.bind(services.loc);
    const params = { ...c.params };
    if (typeof params.dir === 'string') params.dir = t(`dir.${params.dir}`);
    const text = t(c.key, params);
    this.said++;
    if (profile.settings.subtitles) this.hud().showSubtitle(text, c.kind, SUBTITLE_SECONDS);
    services.audio.say(text, services.loc.language, c.at);
  }

  private movingThreats(): MovingSound[] {
    const k = this.sim.threatTimeScale;
    return this.sim.threats.map((t) => ({
      id: t.id,
      kind: t.def.launches ? 'boss' : t.def.behavior === 'swarm' ? 'drone' : t.def.behavior === 'heavy' ? 'heavy' : 'rocket',
      x: t.x, y: t.y, vx: t.vx * k, vy: t.vy * k,
    }));
  }
}
