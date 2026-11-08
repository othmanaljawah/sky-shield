// Content definitions. These mirror the JSON files in public/data.
// All numbers are invented gameplay values, not real-world specifications.

export type ThreatBehavior = 'straight' | 'swarm' | 'heavy';

export interface ThreatDef {
  threatId: string;
  name_key: string;
  behavior: ThreatBehavior;
  hp: number;
  /** World units per second. */
  speed: number;
  /** Shield points removed when it reaches the base. */
  damage: number;
  /** Collision radius in world units. */
  radius: number;
  /** Placeholder art colour (hex string). */
  color: string;
  /** Colour used in colour-blind mode (Okabe-Ito palette). */
  colorBlindColor?: string;
  /** Damage removed from every hit (minimum 1 gets through). Makes weak rapid fire poor against it. */
  armor?: number;
  /** Swarm only: horizontal spread of members spawned together. */
  spread?: number;
  /** Boss behaviour: releases smaller threats while it flies. */
  launches?: { threat: string; everySeconds: number; count: number };
}

export type DefenseKind = 'interceptor' | 'shield';

export interface InterceptorLevel {
  level: number;
  range: number;
  damage: number;
  reloadSeconds: number;
  projectileSpeed: number;
  blastRadius: number;
  price: number;
}

export interface ShieldLevel {
  level: number;
  /** Total shield points absorbed while active. */
  absorb: number;
  durationSeconds: number;
  rechargeSeconds: number;
  price: number;
}

export interface DefenseDef {
  defenseId: string;
  name_key: string;
  /** Short label for the in-stage HUD button. */
  short_key: string;
  kind: DefenseKind;
  color: string;
  colorBlindColor?: string;
  levels: InterceptorLevel[] | ShieldLevel[];
}

/** A player-triggered special ability with a cooldown. */
export interface AbilityDef {
  abilityId: string;
  name_key: string;
  short_key: string;
  color: string;
  colorBlindColor?: string;
  durationSeconds: number;
  cooldownSeconds: number;
  /** Multiplier applied to threat movement and spawning while active (slow time). */
  threatTimeScale: number;
}

export interface SpawnGroup {
  threat: string;
  count: number;
  intervalSeconds: number;
  lane: string;
  /** Optional speed multiplier (default 1) used to tune difficulty per stage. */
  speedScale?: number;
}

export interface WaveDef {
  /** Seconds to wait after the previous wave finished spawning (or after stage start for wave 1). */
  delaySeconds: number;
  spawns: SpawnGroup[];
}

export interface StageDef {
  stageId: string;
  world: number;
  name_key: string;
  /** Optional tutorial hint shown the first time the stage is played. */
  hint_key?: string;
  /** Short tip shown with the adaptive help after repeated losses. */
  tip_key?: string;
  /** Finishing a won stage within this time earns rewardCoins.speedBonus. */
  parTimeSeconds?: number;
  baseShield: number;
  /** Defences available in this stage and where they stand (x in world units). */
  loadout: { defenseId: string; x: number }[];
  /** Special abilities available in this stage. */
  abilities?: string[];
  /** Whether launchers can be dragged along the ground (default true). */
  allowReposition?: boolean;
  starThresholds: { oneStar: string; twoStars: string; threeStars: string };
  waves: WaveDef[];
  rewardCoins: { base: number; perStar: number; speedBonus?: number };
}

export interface LaneDef {
  /** Spawn area: x range at y = spawnY. */
  xMin: number;
  xMax: number;
  spawnY: number;
}

export interface WorldDef {
  world: number;
  width: number;
  height: number;
  groundY: number;
  base: { x: number; width: number };
  lanes: Record<string, LaneDef>;
  /** Player-facing stages, in order. */
  stages: string[];
  /** Test stages reachable only with ?stage=<id> in dev builds. */
  devStages?: string[];
}

export interface EconomyDef {
  startingCoins: number;
  /** defenseId -> level every new player owns. */
  starterDefenses: Record<string, number>;
  /** Share of the normal reward paid when winning a stage that was already won (0..1). */
  replayRewardFactor: number;
  maxLevel: number;
}

/** "Easy assist" setting for younger or newer players. */
export interface AssistDef {
  /** Multiplies the blast radius of the player's interceptors (bigger, more forgiving hits). */
  blastScale: number;
  /** Multiplies threat speed (slower time). */
  threatSpeedScale: number;
  /** Multiplies how close a tap must be to a launcher to select or drag it. */
  tapRadiusScale: number;
}

/** What a city building does. Values are per level; totals are capped by CityDef.caps. */
export type BuildingEffect =
  /** Extra shield points at the start of every stage. */
  | 'bonusShield'
  /** Energy shield recharges this many percent faster. */
  | 'shieldRechargePercent'
  /** Extra coins on every win, in percent of the stage reward. */
  | 'coinBonusPercent';

export interface BuildingLevel {
  level: number;
  price: number;
  value: number;
}

export interface BuildingDef {
  buildingId: string;
  name_key: string;
  /** Text describing the effect; receives {value}. */
  effect_key: string;
  effect: BuildingEffect;
  color: string;
  levels: BuildingLevel[];
}

/** A square plot of land (world units, ground plane) where one building can stand. */
export interface PlotDef {
  plotId: string;
  x: number;
  z: number;
}

/** Build mode content: plots, building types and the caps that keep their effects light. */
export interface CityDef {
  plots: PlotDef[];
  caps: Record<BuildingEffect, number>;
  buildings: Record<string, BuildingDef>;
}

export interface GameContent {
  economy: EconomyDef;
  city: CityDef;
  assist: AssistDef;
  world: WorldDef;
  threats: Record<string, ThreatDef>;
  defenses: Record<string, DefenseDef>;
  abilities: Record<string, AbilityDef>;
  stages: Record<string, StageDef>;
}
