// Stage simulation: pure game rules with no rendering or input code.
// The Phaser scene calls update(dt) every frame, forwards player commands,
// and drains `events` to play effects and sounds.
//
// The battle is a flat map seen from above (see types.ts): the city sits at (0, 0), threats come
// from every side toward it, and defences stand on launch pads around it. Each interceptor
// launcher covers a range, a firing sector facing away from the city, and has a blind spot.

import type { RadarCover } from './City';
import { hitChance, marginColor, meetingPoint, salvoChance, timeToImpact, type MarginColor } from './intercept';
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
  /** The meeting point it flies to. */
  tx: number;
  ty: number;
  speed: number;
  damage: number;
  blastRadius: number;
  /** Seconds it still waits on the pad (launch delay). */
  wait: number;
  /** The threat it was fired at, and the shot it belongs to (ShotRecord). */
  targetId: number;
  shotId: number;
  /** Decided at launch from the shown hit chance, so the odds on screen are the real odds. */
  willHit: boolean;
}

/** Why an order to fire could not be carried out. */
export type FireBlock = 'out_of_range' | 'blind_spot' | 'reloading' | 'not_interceptor' | 'no_target' | 'no_solution' | 'out_of_ammo';

/** The fire-control numbers for one launcher against one threat (core/intercept.ts). */
export interface FireSolution {
  defenseUid: number;
  threatId: number;
  /** False when the launcher cannot engage at all (see `blocked`). Reloading still counts as possible. */
  possible: boolean;
  blocked?: FireBlock;
  /** Ready to fire this instant (not reloading, ammo left). */
  ready: boolean;
  meetX: number;
  meetY: number;
  /** Launcher to meeting point (world units). */
  distance: number;
  flightTime: number;
  timeToImpact: number;
  margin: number;
  color: MarginColor;
  hitChance: number;
  /** Chance with a salvo of two (only offered where the stage allows salvos). */
  salvoChance: number;
  /** Cost of one interceptor and the value (base damage) of the threat it would stop. */
  shotCost: number;
  threatValue: number;
}

export type ShotOutcome = 'pending' | 'hit' | 'missed' | 'too_late' | 'target_gone';

/** One order to fire (one or two interceptors at one threat), kept for the result screen and replay. */
export interface ShotRecord {
  shotId: number;
  /** Stage time when it was fired. */
  time: number;
  defenseId: string;
  defenseUid: number;
  threatId: string;
  threatUid: number;
  shots: number;
  margin: number;
  color: MarginColor;
  hitChance: number;
  /** Chance that at least one interceptor of this order hits. */
  successChance: number;
  cost: number;
  outcome: ShotOutcome;
  /** Interceptors still flying, and how many of this order hit. */
  pending: number;
  hits: number;
  /** Stage time when the outcome was known. */
  resolvedAt?: number;
  /** Where it was launched from and where it was sent (for the replay). */
  fromX: number;
  fromY: number;
  meetX: number;
  meetY: number;
  flightTime: number;
  timeToImpact: number;
}

/** A threat's flight, kept for the loss replay and the result screen (section 6A, teaching tool). */
export interface ThreatTrack {
  uid: number;
  threatId: string;
  /** Flat list of samples: time, x, y, time, x, y, ... (stage time, about every TRACK_STEP s). */
  points: number[];
  /** Stage time when it first came into view. */
  seenAt?: number;
  end?: 'destroyed' | 'base';
  endAt?: number;
  /** Shield damage it did on reaching the base (after the energy shield). */
  damage?: number;
  absorbed?: number;
  /** The last reason an order to fire at it was refused (reloading, out of range, ...). */
  lastBlock?: FireBlock;
}

/** Seconds between samples of a threat's track. */
const TRACK_STEP = 0.25;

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
  /** Free interceptors left this stage (Infinity unless the stage counts ammo). Arsenal stock
   * comes on top once these run out: see StageSim.ammoAvailable. */
  ammoLeft: number;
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
  | { type: 'base_hit'; x: number; y: number; damage: number; absorbed: number; threatId: string }
  | { type: 'fired'; defenseUid: number; tx: number; ty: number; shotId: number; threatId: number; shots: number }
  | { type: 'fire_blocked'; reason: FireBlock; x: number; y: number }
  | { type: 'shot_resolved'; shotId: number; outcome: ShotOutcome; x: number; y: number }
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
  /** Every order to fire this stage, oldest first. */
  readonly shots: ShotRecord[] = [];
  /** Every threat's flight this stage, by threat id (uid). */
  readonly tracks = new Map<number, ThreatTrack>();
  /** Total cost of the interceptors fired. */
  costSpent = 0;
  /** Arsenal stock still available this stage, and how much of it was used (by launcher type). */
  readonly reserve: Record<string, number>;
  readonly reserveUsed: Record<string, number> = {};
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
  /** Special abilities used so far (commendations). */
  abilityUses = 0;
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
    /** Arsenal stock by launcher type, used once a launcher's free load runs out. */
    ammoReserve: Record<string, number> = {},
    /** City radar station: extra detection on its half of the sky (dusk stages, 0.28.0). */
    readonly radar: RadarCover | null = null,
  ) {
    this.reserve = { ...ammoReserve };
    this.maxShield = stage.baseShield + bonusShield;
    this.shield = this.maxShield;
    this.waveTimer = stage.waves[0].delaySeconds;
    this.pads = new Map(content.world.pads.map((p) => [p.padId, p]));
    for (const l of loadout) {
      const def = content.defenses[l.defenseId];
      const pad = this.pads.get(l.pad) ?? content.world.pads[0];
      const lvl = def.levels[l.level - 1] as InterceptorLevel;
      this.defenses.push({
        uid: this.nextId++, def, level: l.level, pad: pad.padId, x: pad.x, y: pad.y, facing: Math.atan2(pad.y, pad.x),
        cooldown: 0, activeTime: 0, absorbLeft: 0,
        ammoLeft: def.kind === 'interceptor' && stage.fireControl?.ammo ? lvl.ammo : Infinity,
      });
    }
    this.selectedUid = this.defenses.find((d) => d.def.kind === 'interceptor')?.uid ?? this.defenses[0].uid;
    for (const id of stage.abilities ?? []) this.abilities.push({ def: content.abilities[id], cooldown: 0, activeTime: 0 });
  }

  /** Interceptors a launcher can still fire: its free load plus the Arsenal stock of its type. */
  ammoAvailable(d: DefenseState): number {
    if (!Number.isFinite(d.ammoLeft)) return Infinity;
    return d.ammoLeft + Math.max(0, this.reserve[d.def.defenseId] ?? 0);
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
    this.abilityUses++;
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

  /**
   * How far out a threat at this point is detected: the stage's range (everything, unless it is a
   * dusk stage), plus the city radar's range when the point lies in the half of the sky it watches.
   */
  detectRadiusAt(x: number, y: number): number {
    const { spawnRadius } = this.content.world;
    const base = this.stage.detectRadius ?? spawnRadius;
    if (!this.radar || base >= spawnRadius) return base;
    return Math.min(spawnRadius, base + (radarWatches(this.radar.side, x, y) ? this.radar.range : 0));
  }

  /** Detected: shown in the view, on the radar ring and as an edge arrow. */
  isDetected(t: ThreatState): boolean {
    return StageSim.distance(t) <= this.detectRadiusAt(t.x, t.y);
  }

  /** Detected and inside the area the defence view shows: can be selected and fired at. */
  isVisible(t: ThreatState): boolean {
    return StageSim.distance(t) <= this.content.world.viewRadius && this.isDetected(t);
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

  /** The stage teaches interceptor cost against threat value (fire-control panel and advice). */
  get costShown(): boolean {
    return !!this.stage.fireControl?.cost;
  }

  /** Whether this stage offers salvos of two. */
  get salvoAllowed(): boolean {
    return !!this.stage.fireControl?.salvo;
  }

  /** The fire-control numbers for a launcher against a threat, right now (section 6A). */
  solution(d: DefenseState, t: ThreatState): FireSolution {
    const fc = this.content.fireControl;
    const k = this.threatTimeScale;
    const mover = { x: t.x, y: t.y, vx: t.vx * k, vy: t.vy * k };
    const tti = timeToImpact(mover, this.content.world.baseRadius + t.def.radius * 0.5);
    const base: FireSolution = {
      defenseUid: d.uid, threatId: t.id, possible: false, ready: false, meetX: t.x, meetY: t.y, distance: 0,
      flightTime: Infinity, timeToImpact: tti, margin: -Infinity, color: 'red', hitChance: 0, salvoChance: 0,
      shotCost: d.def.shotCost ?? 0, threatValue: t.def.damage,
    };
    if (d.def.kind !== 'interceptor') return { ...base, blocked: 'not_interceptor' };
    const s = this.stats(d) as InterceptorLevel;
    const meet = meetingPoint(d, mover, s.projectileSpeed, d.def.launchDelay ?? 0);
    if (!meet) return { ...base, blocked: 'no_solution' };
    const distance = Math.hypot(meet.x - d.x, meet.y - d.y);
    const margin = tti - meet.flightTime;
    const color = marginColor(margin, fc);
    const p = hitChance({ accuracy: s.accuracy, distance, range: s.range, maneuver: t.def.maneuver ?? 0, color }, fc);
    const out: FireSolution = {
      ...base, meetX: meet.x, meetY: meet.y, distance, flightTime: meet.flightTime, margin, color, hitChance: p, salvoChance: salvoChance(p, 2),
    };
    const cover = this.coverage(d, meet.x, meet.y);
    if (cover !== 'ok') return { ...out, blocked: cover };
    if (this.ammoAvailable(d) < 1) return { ...out, possible: true, blocked: 'out_of_ammo' };
    return { ...out, possible: true, ready: d.cooldown <= 0 };
  }

  /**
   * The best launcher for a threat: one that can engage, ready first, then the highest hit
   * chance, then the widest margin. Undefined when no launcher can engage it.
   */
  bestSolution(t: ThreatState): FireSolution | undefined {
    let best: FireSolution | undefined;
    for (const d of this.defenses) {
      if (d.def.kind !== 'interceptor') continue;
      const s = this.solution(d, t);
      if (!s.possible || s.blocked) continue;
      if (!best || Number(s.ready) - Number(best.ready) > 0
        || (s.ready === best.ready && (s.hitChance > best.hitChance || (s.hitChance === best.hitChance && s.margin > best.margin)))) best = s;
    }
    return best;
  }

  /**
   * Orders interceptors at one threat: `shots` = 1, or 2 where the stage allows salvos. Uses the
   * given launcher, or the selected one. Whether each interceptor hits is decided here from the
   * hit chance the display shows. `quiet` suppresses "blocked" feedback (held finger, bots).
   */
  fireAtThreat(threatId: number, opts: { defenseUid?: number; shots?: number; quiet?: boolean } = {}): boolean {
    if (this.status !== 'running') return false;
    const t = this.threats.find((q) => q.id === threatId && q.hp > 0);
    const d = this.defenses.find((q) => q.uid === (opts.defenseUid ?? this.selectedUid));
    const block = (reason: FireBlock, x: number, y: number) => {
      if (!opts.quiet) this.events.push({ type: 'fire_blocked', reason, x, y });
      const track = t && this.tracks.get(t.id);
      if (track && reason !== 'not_interceptor') track.lastBlock = reason;
      return false;
    };
    if (!t) return block('no_target', 0, 0);
    if (!d || d.def.kind !== 'interceptor') return block('not_interceptor', t.x, t.y);
    const shots = this.salvoAllowed ? Math.max(1, Math.min(2, Math.round(opts.shots ?? 1))) : 1;
    const sol = this.solution(d, t);
    if (sol.blocked) return block(sol.blocked, t.x, t.y);
    if (d.cooldown > 0) return block('reloading', t.x, t.y);
    if (this.ammoAvailable(d) < shots) return block('out_of_ammo', t.x, t.y);
    const s = this.stats(d) as InterceptorLevel;
    d.cooldown = s.reloadSeconds * (shots > 1 ? this.content.fireControl.salvoReloadFactor : 1);
    // The free load goes first; Arsenal stock covers the rest.
    const fromLoad = Math.min(shots, d.ammoLeft);
    d.ammoLeft -= fromLoad;
    const fromStock = shots - fromLoad;
    if (fromStock > 0) {
      const id = d.def.defenseId;
      this.reserve[id] = (this.reserve[id] ?? 0) - fromStock;
      this.reserveUsed[id] = (this.reserveUsed[id] ?? 0) + fromStock;
    }
    const cost = (d.def.shotCost ?? 0) * shots;
    this.costSpent += cost;
    const shotId = this.nextId++;
    this.shots.push({
      shotId, time: this.time, defenseId: d.def.defenseId, defenseUid: d.uid, threatId: t.def.threatId, threatUid: t.id, shots,
      margin: sol.margin, color: sol.color, hitChance: sol.hitChance, successChance: salvoChance(sol.hitChance, shots), cost,
      outcome: 'pending', pending: shots, hits: 0,
      fromX: d.x, fromY: d.y, meetX: sol.meetX, meetY: sol.meetY, flightTime: sol.flightTime, timeToImpact: sol.timeToImpact,
    });
    for (let i = 0; i < shots; i++) {
      this.interceptors.push({
        id: this.nextId++, defenseUid: d.uid, sx: d.x, sy: d.y, x: d.x, y: d.y, tx: sol.meetX, ty: sol.meetY,
        speed: s.projectileSpeed, damage: s.damage, blastRadius: s.blastRadius * (this.assist?.blastScale ?? 1),
        // A second interceptor follows a moment later; the meeting point already allows for it.
        wait: (d.def.launchDelay ?? 0) + i * 0.08, targetId: t.id, shotId, willHit: this.rng() < sol.hitChance,
      });
    }
    this.events.push({ type: 'fired', defenseUid: d.uid, tx: sol.meetX, ty: sol.meetY, shotId, threatId: t.id, shots });
    return true;
  }

  /**
   * Player taps the sky: the nearest visible threat within reach of the finger becomes the target
   * of the selected launcher (a single interceptor). Tapping empty sky fires nothing.
   */
  fireAt(x: number, y: number, quiet = false): boolean {
    if (this.status !== 'running') return false;
    const t = this.threatNear(x, y);
    if (!t) {
      if (!quiet) this.events.push({ type: 'fire_blocked', reason: 'no_target', x, y });
      return false;
    }
    return this.fireAtThreat(t.id, { quiet });
  }

  /** The visible threat nearest a point, within the tap radius (bigger with the easy assist). */
  threatNear(x: number, y: number): ThreatState | undefined {
    let best: ThreatState | undefined;
    let bestDist = this.content.fireControl.targetTapRadius * (this.assist?.tapRadiusScale ?? 1);
    for (const t of this.threats) {
      if (t.hp <= 0 || !this.isVisible(t)) continue;
      const dist = Math.hypot(t.x - x, t.y - y) - t.def.radius;
      if (dist <= bestDist) { best = t; bestDist = dist; }
    }
    return best;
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
    const id = this.nextId++;
    this.tracks.set(id, { uid: id, threatId: def.threatId, points: [this.time, x, y] });
    this.threats.push({
      id, def, x, y, vx: (dx / len) * speed, vy: (dy / len) * speed,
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
      if (p.wait > 0) {
        p.wait -= dt;
        continue;
      }
      const dx = p.tx - p.x;
      const dy = p.ty - p.y;
      const dist = Math.hypot(dx, dy);
      const step = p.speed * dt;
      if (step >= dist) {
        this.interceptors.splice(i, 1);
        this.detonate(p);
      } else {
        p.x += (dx / dist) * step;
        p.y += (dy / dist) * step;
      }
    }
  }

  /**
   * An interceptor reaches its meeting point. A hit bursts on the target itself (and may catch
   * threats around it); a miss bursts beside the target and never damages it, so the outcome is
   * always the one decided at launch from the shown hit chance.
   */
  private detonate(p: InterceptorState): void {
    const t = this.threats.find((q) => q.id === p.targetId && q.hp > 0);
    const shot = this.shots.find((s) => s.shotId === p.shotId);
    let x = p.tx, y = p.ty;
    const hit = new Set<number>();
    if (t && p.willHit) {
      x = t.x; y = t.y;
    } else if (t) {
      // Near miss: burst just outside reach of the target, on the side away from the city.
      const a = Math.atan2(t.y, t.x);
      const off = p.blastRadius + t.def.radius + 6;
      x = t.x + Math.cos(a) * off; y = t.y + Math.sin(a) * off;
      hit.add(t.id);
    }
    this.blasts.push({ id: this.nextId++, x, y, radius: p.blastRadius, damage: p.damage, age: 0, hit });
    this.events.push({ type: 'blast', x, y, radius: p.blastRadius });
    if (!shot) return;
    shot.pending--;
    if (t && p.willHit) shot.hits++;
    if (shot.pending > 0) return;
    if (shot.hits > 0) shot.outcome = 'hit';
    else if (this.tracks.get(shot.threatUid)?.end === 'base' || shot.color === 'red') shot.outcome = 'too_late';
    else if (!t) shot.outcome = 'target_gone';
    else shot.outcome = 'missed';
    shot.resolvedAt = this.time;
    this.events.push({ type: 'shot_resolved', shotId: shot.shotId, outcome: shot.outcome, x, y });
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
        this.endTrack(t, 'destroyed');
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
      const track = this.tracks.get(t.id);
      if (track) {
        if (track.seenAt == null && this.isVisible(t)) track.seenAt = this.time;
        if (this.time - track.points[track.points.length - 3] >= TRACK_STEP) track.points.push(this.time, t.x, t.y);
      }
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
    const track = this.endTrack(t, 'base');
    if (track) { track.damage = damage; track.absorbed = absorbed; }
    this.events.push({ type: 'base_hit', x: t.x, y: t.y, damage, absorbed, threatId: t.def.threatId });
  }

  private endTrack(t: ThreatState, how: 'destroyed' | 'base'): ThreatTrack | undefined {
    const track = this.tracks.get(t.id);
    if (!track || track.end) return track;
    track.points.push(this.time, t.x, t.y);
    track.end = how;
    track.endAt = this.time;
    return track;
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

/** Half-width of the sky a radar watches, from the middle of its side (degrees): its 3 lanes plus north and south. */
export const RADAR_HALF_ARC = 115;

/** Whether a radar on this side of the city watches a map point (x east, y south). */
export function radarWatches(side: 'west' | 'east', x: number, y: number): boolean {
  const bearing = (Math.atan2(x, -y) * 180) / Math.PI; // 0 = north, 90 = east
  const centre = side === 'east' ? 90 : -90;
  const diff = Math.abs((((bearing - centre) % 360) + 540) % 360 - 180);
  return diff <= RADAR_HALF_ARC;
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
