// Stage simulation: pure game rules with no rendering or input code.
// The Phaser scene calls update(dt) every frame, forwards player commands,
// and drains `events` to play effects and sounds.
//
// The battle is a flat map seen from above (see types.ts): the city sits at (0, 0), threats come
// from every side toward it, and defences stand on launch pads around it. Each interceptor
// launcher covers a range, a firing sector facing away from the city, and has a blind spot.

import type { AbilityDef, AssistDef, DefenseDef, GameContent, InterceptorLevel, LaneDef, PadDef, ShieldLevel, SpawnGroup, StageDef, ThreatDef } from './types';

export interface ThreatState {
  id: number;
  def: ThreatDef;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  /** Phase offset for the drones' side-to-side wobble. */
  wobble: number;
  /** Bosses only: seconds until the next launch of smaller threats. */
  launchTimer: number;
}

export interface InterceptorState {
  id: number;
  defenseUid: number;
  /** Where it was fired from (the 3D view uses this to draw the climb). */
  sx: number;
  sy: number;
  x: number;
  y: number;
  tx: number;
  ty: number;
  speed: number;
  damage: number;
  blastRadius: number;
}

export interface BlastState {
  id: number;
  x: number;
  y: number;
  radius: number;
  damage: number;
  age: number;
  hit: Set<number>;
}

export interface DefenseState {
  uid: number;
  def: DefenseDef;
  level: number;
  /** The pad it stands on, and that pad's position. */
  pad: string;
  x: number;
  y: number;
  /** Direction the firing sector faces (radians, map angle: 0 = east, π/2 = south): away from the city. */
  facing: number;
  /** Seconds until it can fire (interceptor) or be activated again (shield). */
  cooldown: number;
  /** Shield only: seconds left while active, and points it can still absorb. */
  activeTime: number;
  absorbLeft: number;
}

export interface AbilityState {
  def: AbilityDef;
  /** Seconds until it can be used again. */
  cooldown: number;
  /** Seconds left while active. */
  activeTime: number;
}

/** Why a launcher cannot hit a point. */
export type Coverage = 'ok' | 'out_of_range' | 'blind_spot';

/** A direction that threats will come from soon (or are coming from now). */
export interface LaneWarning {
  lane: string;
  /** First threat type in that direction (for colour and shape). */
  threat: string;
  /** Seconds (threat time) until the wave starts; 0 while it is spawning. */
  secondsLeft: number;
}

export type SimEvent =
  | { type: 'threat_destroyed'; x: number; y: number; color: string; threatId: string }
  | { type: 'threat_hit'; id: number }
  | { type: 'threat_launched'; x: number; y: number; count: number }
  | { type: 'ability_used'; abilityId: string }
  | { type: 'ability_ended'; abilityId: string }
  | { type: 'base_hit'; x: number; y: number; damage: number; absorbed: number }
  | { type: 'fired'; defenseUid: number; tx: number; ty: number }
  | { type: 'fire_blocked'; reason: 'out_of_range' | 'blind_spot' | 'reloading' | 'not_interceptor'; x: number; y: number }
  | { type: 'defense_moved'; defenseUid: number; pad: string }
  | { type: 'blast'; x: number; y: number; radius: number }
  | { type: 'shield_on'; defenseUid: number }
  | { type: 'wave_started'; wave: number }
  | { type: 'stage_end'; won: boolean };

export type StageStatus = 'running' | 'won' | 'lost';

/** How long a blast stays dangerous. Lingering a moment makes timing more forgiving. */
const BLAST_DURATION = 0.35;
/** A dragged launcher jumps to the nearest free pad within this distance of the finger. */
const PAD_SNAP = 170;
/** Moving to another pad costs a short pause before the launcher can fire again (seconds). */
const MOVE_FIRE_DELAY = 0.5;
/** Threats aim at a random point this far from the centre, so they arrive spread round the city. */
const TARGET_SPREAD = 0.5;
/** Side-to-side wobble of drones (world units per second). */
const SWARM_WOBBLE = 30;

interface GroupProgress {
  group: SpawnGroup;
  spawned: number;
  nextAt: number;
  /** Swarms: bearing (radians) of the group's centre. */
  anchor: number;
}

export interface Loadout {
  defenseId: string;
  pad: string;
  level: number;
}

/** Map direction (radians, 0 = east, π/2 = south) for a compass bearing in degrees (0 = north). */
export function bearingToAngle(degrees: number): number {
  return ((degrees - 90) * Math.PI) / 180;
}

/** Difference between two angles, in (-π, π]. */
export function angleDiff(a: number, b: number): number {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

export class StageSim {
  readonly threats: ThreatState[] = [];
  readonly interceptors: InterceptorState[] = [];
  readonly blasts: BlastState[] = [];
  readonly defenses: DefenseState[] = [];
  readonly abilities: AbilityState[] = [];
  events: SimEvent[] = [];

  status: StageStatus = 'running';
  /** Real stage time (used for results and analytics). */
  time = 0;
  /** Time as experienced by threats; runs slower during slow time. */
  private threatTime = 0;
  shield: number;
  readonly maxShield: number;
  selectedUid: number;

  /** Index of the wave currently spawning, or waves.length once all have spawned. */
  waveIndex = 0;
  private waveTimer: number;
  private groups: GroupProgress[] = [];
  private nextId = 1;
  private readonly pads: Map<string, PadDef>;

  constructor(
    readonly content: GameContent,
    readonly stage: StageDef,
    loadout: Loadout[],
    private readonly rng: () => number = Math.random,
    /** Extra shield from adaptive help after repeated losses; never enough to win by itself. */
    bonusShield = 0,
    /** "Easy assist" setting: bigger blasts and slower threats. Null when off. */
    readonly assist: AssistDef | null = null,
    /** City water plant: the energy shield's recharge time is multiplied by this (1 = no plant). */
    readonly shieldRechargeScale = 1,
  ) {
    this.maxShield = stage.baseShield + bonusShield;
    this.shield = this.maxShield;
    this.waveTimer = stage.waves[0].delaySeconds;
    this.pads = new Map(content.world.pads.map((p) => [p.padId, p]));
    for (const l of loadout) {
      const def = content.defenses[l.defenseId];
      const pad = this.pads.get(l.pad) ?? content.world.pads[0];
      this.defenses.push({
        uid: this.nextId++, def, level: l.level, pad: pad.padId, x: pad.x, y: pad.y, facing: Math.atan2(pad.y, pad.x),
        cooldown: 0, activeTime: 0, absorbLeft: 0,
      });
    }
    this.selectedUid = this.defenses.find((d) => d.def.kind === 'interceptor')?.uid ?? this.defenses[0].uid;
    for (const id of stage.abilities ?? []) this.abilities.push({ def: content.abilities[id], cooldown: 0, activeTime: 0 });
  }

  /** Speed multiplier for threats right now (below 1 while slow time is active). */
  get threatTimeScale(): number {
    let scale = 1;
    for (const a of this.abilities) if (a.activeTime > 0) scale = Math.min(scale, a.def.threatTimeScale);
    return scale;
  }

  useAbility(abilityId: string): boolean {
    const a = this.abilities.find((x) => x.def.abilityId === abilityId);
    if (this.status !== 'running' || !a || a.cooldown > 0 || a.activeTime > 0) return false;
    a.activeTime = a.def.durationSeconds;
    this.events.push({ type: 'ability_used', abilityId });
    return true;
  }

  get totalWaves(): number {
    return this.stage.waves.length;
  }

  /** 1-based wave number for the HUD. */
  get currentWaveNumber(): number {
    return Math.min(this.waveIndex + (this.groups.length ? 1 : 0), this.totalWaves) || 1;
  }

  get shieldFraction(): number {
    return Math.max(0, this.shield) / this.maxShield;
  }

  stats(d: DefenseState): InterceptorLevel | ShieldLevel {
    return d.def.levels[d.level - 1];
  }

  /** Distance from the city centre. */
  static distance(p: { x: number; y: number }): number {
    return Math.hypot(p.x, p.y);
  }

  /** True when a threat is inside the area the defence view shows. */
  isVisible(t: ThreatState): boolean {
    return StageSim.distance(t) <= this.content.world.viewRadius;
  }

  /** Whether a launcher can hit a point: inside its range, outside its blind spot and inside its firing sector. */
  coverage(d: DefenseState, x: number, y: number): Coverage {
    if (d.def.kind !== 'interceptor') return 'out_of_range';
    const s = this.stats(d) as InterceptorLevel;
    const dist = Math.hypot(x - d.x, y - d.y);
    if (dist > s.range) return 'out_of_range';
    if (dist < (d.def.minRange ?? 0)) return 'blind_spot';
    const arc = d.def.arcDegrees ?? 360;
    if (arc < 360 && Math.abs(angleDiff(Math.atan2(y - d.y, x - d.x), d.facing)) > (arc * Math.PI) / 360) return 'blind_spot';
    return 'ok';
  }

  defenseAt(x: number, y: number, baseRadius = 60): DefenseState | undefined {
    const radius = baseRadius * (this.assist?.tapRadiusScale ?? 1);
    // Nearest launcher within reach (larger assist radii can overlap neighbours).
    let best: DefenseState | undefined;
    let bestDist = radius;
    for (const d of this.defenses) {
      const dist = Math.hypot(d.x - x, d.y - y);
      if (dist <= bestDist) { best = d; bestDist = dist; }
    }
    return best;
  }

  get canReposition(): boolean {
    return this.stage.allowReposition !== false && this.status === 'running';
  }

  /** Pads with no defence on them. */
  freePads(): PadDef[] {
    return this.content.world.pads.filter((p) => !this.defenses.some((d) => d.pad === p.padId));
  }

  /**
   * Player drags a launcher: it jumps to the free pad nearest the finger (if one is close enough).
   * Moving costs a short pause before it can fire again, so repositioning is a real decision.
   */
  moveDefense(uid: number, x: number, y: number): boolean {
    let best: PadDef | undefined;
    let bestDist = PAD_SNAP;
    // Its own pad counts as free: if the finger is still nearest to it, the launcher stays.
    const own = this.defenses.find((q) => q.uid === uid)?.pad;
    for (const p of this.content.world.pads.filter((q) => q.padId === own || !this.defenses.some((d) => d.pad === q.padId))) {
      const dist = Math.hypot(p.x - x, p.y - y);
      if (dist < bestDist) { best = p; bestDist = dist; }
    }
    return best ? this.moveDefenseToPad(uid, best.padId) : false;
  }

  moveDefenseToPad(uid: number, padId: string): boolean {
    const d = this.defenses.find((q) => q.uid === uid);
    const pad = this.pads.get(padId);
    if (!d || !pad || !this.canReposition || d.pad === padId) return false;
    if (this.defenses.some((q) => q !== d && q.pad === padId)) return false;
    d.pad = padId;
    d.x = pad.x;
    d.y = pad.y;
    d.facing = Math.atan2(pad.y, pad.x);
    if (d.def.kind === 'interceptor') d.cooldown = Math.max(d.cooldown, MOVE_FIRE_DELAY);
    this.events.push({ type: 'defense_moved', defenseUid: uid, pad: padId });
    return true;
  }

  select(uid: number): void {
    const d = this.defenses.find((x) => x.uid === uid);
    if (!d) return;
    if (d.def.kind === 'shield') this.activateShield(d);
    else this.selectedUid = uid;
  }

  /**
   * Player taps the sky: the selected interceptor launcher fires at that point.
   * `quiet` suppresses "blocked" feedback, used for repeated fire while a finger is held down.
   */
  fireAt(x: number, y: number, quiet = false): boolean {
    if (this.status !== 'running') return false;
    const block = (reason: 'out_of_range' | 'blind_spot' | 'reloading' | 'not_interceptor') => {
      if (!quiet) this.events.push({ type: 'fire_blocked', reason, x, y });
      return false;
    };
    const d = this.defenses.find((q) => q.uid === this.selectedUid);
    if (!d || d.def.kind !== 'interceptor') return block('not_interceptor');
    const s = this.stats(d) as InterceptorLevel;
    if (d.cooldown > 0) return block('reloading');
    const cover = this.coverage(d, x, y);
    if (cover !== 'ok') return block(cover);
    d.cooldown = s.reloadSeconds;
    this.interceptors.push({
      id: this.nextId++, defenseUid: d.uid, sx: d.x, sy: d.y, x: d.x, y: d.y, tx: x, ty: y,
      speed: s.projectileSpeed, damage: s.damage, blastRadius: s.blastRadius * (this.assist?.blastScale ?? 1),
    });
    this.events.push({ type: 'fired', defenseUid: d.uid, tx: x, ty: y });
    return true;
  }

  activateShield(d: DefenseState): boolean {
    if (this.status !== 'running' || d.def.kind !== 'shield' || d.cooldown > 0 || d.activeTime > 0) return false;
    const s = this.stats(d) as ShieldLevel;
    d.activeTime = s.durationSeconds;
    d.absorbLeft = s.absorb;
    this.events.push({ type: 'shield_on', defenseUid: d.uid });
    return true;
  }

  /**
   * Directions threats come from now, or will come from in the next wave. Shown before a wave
   * starts, so no attack is ever a surprise (fairness rule: every direction is announced first).
   */
  laneWarnings(): LaneWarning[] {
    const out: LaneWarning[] = [];
    const add = (sp: SpawnGroup, secondsLeft: number) => {
      if (!out.some((w) => w.lane === sp.lane)) out.push({ lane: sp.lane, threat: sp.threat, secondsLeft });
    };
    for (const g of this.groups) if (g.spawned < g.group.count) add(g.group, 0);
    if (!this.groups.length && this.waveIndex < this.stage.waves.length) {
      for (const sp of this.stage.waves[this.waveIndex].spawns) add(sp, Math.max(0, this.waveTimer));
    }
    return out;
  }

  update(dt: number): void {
    if (this.status !== 'running') return;
    this.time += dt;
    // Slow time affects only the threats (and when new ones appear), never the player's defences.
    const threatDt = dt * this.threatTimeScale;
    this.threatTime += threatDt;
    this.updateAbilities(dt);
    this.updateSpawning(threatDt);
    this.updateDefenses(dt);
    this.updateInterceptors(dt);
    this.updateBlasts(dt);
    this.updateThreats(threatDt);
    this.checkEnd();
  }

  private updateAbilities(dt: number): void {
    for (const a of this.abilities) {
      if (a.activeTime > 0) {
        a.activeTime -= dt;
        if (a.activeTime <= 0) {
          a.activeTime = 0;
          a.cooldown = a.def.cooldownSeconds;
          this.events.push({ type: 'ability_ended', abilityId: a.def.abilityId });
        }
      } else if (a.cooldown > 0) {
        a.cooldown = Math.max(0, a.cooldown - dt);
      }
    }
  }

  private updateSpawning(dt: number): void {
    const waves = this.stage.waves;
    if (this.waveIndex >= waves.length) return;

    if (!this.groups.length) {
      this.waveTimer -= dt;
      if (this.waveTimer > 0) return;
      // Start the wave: every spawn group runs in parallel.
      this.groups = waves[this.waveIndex].spawns.map((group) => ({ group, spawned: 0, nextAt: 0, anchor: this.laneAngle(this.lane(group)) }));
      this.events.push({ type: 'wave_started', wave: this.waveIndex + 1 });
    }

    let allDone = true;
    for (const g of this.groups) {
      g.nextAt -= dt;
      while (g.spawned < g.group.count && g.nextAt <= 0) {
        this.spawn(g);
        g.spawned++;
        g.nextAt += g.group.intervalSeconds;
      }
      if (g.spawned < g.group.count) allDone = false;
    }
    if (allDone) {
      this.groups = [];
      this.waveIndex++;
      if (this.waveIndex < waves.length) this.waveTimer = waves[this.waveIndex].delaySeconds;
    }
  }

  private lane(g: SpawnGroup): LaneDef {
    return this.content.world.lanes[g.lane];
  }

  /** A random map angle inside a lane's spread. */
  private laneAngle(lane: LaneDef): number {
    return bearingToAngle(lane.angle + (this.rng() - 0.5) * lane.spread);
  }

  private spawn(g: GroupProgress): void {
    const def = this.content.threats[g.group.threat];
    const r = this.content.world.spawnRadius;
    if (def.behavior === 'swarm') {
      // Swarm members appear side by side around the group's bearing.
      const side = (this.rng() - 0.5) * (def.spread ?? 100);
      const x = Math.cos(g.anchor) * r - Math.sin(g.anchor) * side;
      const y = Math.sin(g.anchor) * r + Math.cos(g.anchor) * side;
      this.addThreat(def, x, y, g.group.speedScale ?? 1);
    } else {
      const a = this.laneAngle(this.lane(g.group));
      this.addThreat(def, Math.cos(a) * r, Math.sin(a) * r, g.group.speedScale ?? 1);
    }
  }

  /** Creates a threat heading for a random point on the base. */
  private addThreat(def: ThreatDef, x: number, y: number, speedScale: number): void {
    const a = this.rng() * Math.PI * 2;
    const k = this.rng() * this.content.world.baseRadius * TARGET_SPREAD;
    const dx = Math.cos(a) * k - x;
    const dy = Math.sin(a) * k - y;
    const speed = def.speed * speedScale * (this.assist?.threatSpeedScale ?? 1);
    const len = Math.hypot(dx, dy) || 1;
    this.threats.push({
      id: this.nextId++, def, x, y, vx: (dx / len) * speed, vy: (dy / len) * speed,
      hp: def.hp, wobble: this.rng() * Math.PI * 2,
      // First launch comes soon after the boss becomes visible.
      launchTimer: def.launches ? def.launches.everySeconds * 0.5 : 0,
    });
  }

  /** A boss releases a small group of threats beside itself while in view. */
  private launchFrom(t: ThreatState): void {
    const l = t.def.launches!;
    const child = this.content.threats[l.threat];
    const len = Math.hypot(t.vx, t.vy) || 1;
    const fx = t.vx / len, fy = t.vy / len;
    for (let i = 0; i < l.count; i++) {
      const side = (i - (l.count - 1) / 2) * child.radius * 3;
      this.addThreat(child, t.x - fy * side + fx * t.def.radius * 0.6, t.y + fx * side + fy * t.def.radius * 0.6, 1);
    }
    this.events.push({ type: 'threat_launched', x: t.x, y: t.y, count: l.count });
  }

  private updateDefenses(dt: number): void {
    for (const d of this.defenses) {
      if (d.activeTime > 0) {
        d.activeTime -= dt;
        if (d.activeTime <= 0 || d.absorbLeft <= 0) {
          d.activeTime = 0;
          d.cooldown = (this.stats(d) as ShieldLevel).rechargeSeconds * this.shieldRechargeScale;
        }
      } else if (d.cooldown > 0) {
        d.cooldown = Math.max(0, d.cooldown - dt);
      }
    }
  }

  private updateInterceptors(dt: number): void {
    for (let i = this.interceptors.length - 1; i >= 0; i--) {
      const p = this.interceptors[i];
      const dx = p.tx - p.x;
      const dy = p.ty - p.y;
      const dist = Math.hypot(dx, dy);
      const step = p.speed * dt;
      if (step >= dist) {
        this.interceptors.splice(i, 1);
        this.blasts.push({ id: this.nextId++, x: p.tx, y: p.ty, radius: p.blastRadius, damage: p.damage, age: 0, hit: new Set() });
        this.events.push({ type: 'blast', x: p.tx, y: p.ty, radius: p.blastRadius });
      } else {
        p.x += (dx / dist) * step;
        p.y += (dy / dist) * step;
      }
    }
  }

  private updateBlasts(dt: number): void {
    for (let i = this.blasts.length - 1; i >= 0; i--) {
      const b = this.blasts[i];
      b.age += dt;
      for (const t of this.threats) {
        if (b.hit.has(t.id) || t.hp <= 0) continue;
        if (Math.hypot(t.x - b.x, t.y - b.y) <= b.radius + t.def.radius) {
          b.hit.add(t.id);
          t.hp -= Math.max(1, b.damage - (t.def.armor ?? 0));
          if (t.hp > 0) this.events.push({ type: 'threat_hit', id: t.id });
        }
      }
      if (b.age >= BLAST_DURATION) this.blasts.splice(i, 1);
    }
  }

  private updateThreats(dt: number): void {
    const { baseRadius, viewRadius } = this.content.world;
    for (let i = this.threats.length - 1; i >= 0; i--) {
      const t = this.threats[i];
      if (t.hp <= 0) {
        this.threats.splice(i, 1);
        this.events.push({ type: 'threat_destroyed', x: t.x, y: t.y, color: t.def.color, threatId: t.def.threatId });
        continue;
      }
      t.x += t.vx * dt;
      t.y += t.vy * dt;
      if (t.def.behavior === 'swarm') {
        // Wobble sideways (across the direction of flight).
        const len = Math.hypot(t.vx, t.vy) || 1;
        const w = Math.sin(this.threatTime * 3 + t.wobble) * SWARM_WOBBLE * dt;
        t.x += (-t.vy / len) * w;
        t.y += (t.vx / len) * w;
      }
      const dist = StageSim.distance(t);
      if (t.def.launches && dist < viewRadius) {
        t.launchTimer -= dt;
        if (t.launchTimer <= 0 && dist > baseRadius + 200) {
          t.launchTimer = t.def.launches.everySeconds;
          this.launchFrom(t);
        }
      }
      if (dist <= baseRadius + t.def.radius * 0.5) {
        this.threats.splice(i, 1);
        this.hitBase(t);
      }
    }
  }

  private hitBase(t: ThreatState): void {
    let damage = t.def.damage;
    let absorbed = 0;
    for (const d of this.defenses) {
      if (d.activeTime > 0 && d.absorbLeft > 0) {
        absorbed = Math.min(d.absorbLeft, damage);
        d.absorbLeft -= absorbed;
        damage -= absorbed;
        break;
      }
    }
    this.shield = Math.max(0, this.shield - damage);
    this.events.push({ type: 'base_hit', x: t.x, y: t.y, damage, absorbed });
  }

  private checkEnd(): void {
    if (this.shield <= 0) {
      this.status = 'lost';
    } else if (this.waveIndex >= this.stage.waves.length && this.threats.length === 0) {
      this.status = 'won';
    } else {
      return;
    }
    this.events.push({ type: 'stage_end', won: this.status === 'won' });
  }
}

/** Stars earned for a finished stage, from its data-defined rules. */
export function starsFor(stage: StageDef, won: boolean, shieldFraction: number): number {
  if (!won) return 0;
  const rules = [stage.starThresholds.oneStar, stage.starThresholds.twoStars, stage.starThresholds.threeStars];
  let stars = 0;
  for (const rule of rules) {
    if (!ruleMet(rule, won, shieldFraction)) break;
    stars++;
  }
  return stars;
}

function ruleMet(rule: string, won: boolean, shieldFraction: number): boolean {
  if (rule === 'win') return won;
  const m = /^baseShieldAbove(\d+)$/.exec(rule);
  if (m) return shieldFraction * 100 > Number(m[1]);
  return false;
}

export interface Reward {
  /** Base + per-star coins. */
  stars: number;
  /** Extra coins for finishing within the stage's par time. */
  speed: number;
  total: number;
}

/**
 * Coins for a finished stage: by stars, plus a bonus for finishing quickly. Nothing for a loss.
 * `factor` scales the whole reward (e.g. economy.replayRewardFactor when replaying a won stage),
 * so replaying easy stages is not the fastest way to earn.
 */
export function rewardFor(stage: StageDef, stars: number, timeSeconds: number, factor = 1): Reward {
  if (stars <= 0) return { stars: 0, speed: 0, total: 0 };
  const fromStars = Math.round((stage.rewardCoins.base + stage.rewardCoins.perStar * stars) * factor);
  const fast = stage.parTimeSeconds != null && timeSeconds <= stage.parTimeSeconds;
  const speed = fast ? Math.round((stage.rewardCoins.speedBonus ?? 0) * factor) : 0;
  return { stars: fromStars, speed, total: fromStars + speed };
}
