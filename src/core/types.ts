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
  /** How hard it is to predict (0 = flies straight, 0.3 = dodges a lot); lowers the hit chance. */
  maneuver?: number;
}

/** Fire-control rules shared by every launcher (data/firecontrol.json); see core/intercept.ts. */
export interface FireControlDef {
  /** Margin (seconds) above this is green; between marginYellowAbove and this is yellow; below is red. */
  marginGreenAbove: number;
  marginYellowAbove: number;
  /** Hit chance is always clamped into this range (except a red margin, which is 0). */
  hitChanceMin: number;
  hitChanceMax: number;
  /** Range factor at the very edge of a launcher's range (1 at the launcher itself). */
  rangeFactorAtMaxRange: number;
  /** Jamming factor (1 = no jamming; World 1 has none). */
  jammingFactor: number;
  /** A salvo of two takes this many times the normal reload (so it is safer, not simply twice the fire). */
  salvoReloadFactor: number;
  /** A tap selects the nearest threat within this many world units of the finger. */
  targetTapRadius: number;
}

export type DefenseKind = 'interceptor' | 'shield';

export interface InterceptorLevel {
  level: number;
  range: number;
  damage: number;
  reloadSeconds: number;
  projectileSpeed: number;
  blastRadius: number;
  /** Base chance (0..1) that one interceptor hits, before range and maneuver factors. */
  accuracy: number;
  /** Free interceptors each launcher starts a stage with (where the stage counts ammo). Bought
   * stock from the Arsenal is used once these run out. */
  ammo: number;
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
  /**
   * Interceptors only: width of the firing sector in degrees (default 360 = all round). The sector
   * faces away from the city centre, so where a launcher stands decides which sides it covers.
   */
  arcDegrees?: number;
  /** Interceptors only: blind spot around the launcher; it cannot hit anything closer than this. */
  minRange?: number;
  /** Interceptors only: seconds on the pad between the order and the launch. */
  launchDelay?: number;
  /** Interceptors only: cost of one interceptor, shown against the value of the threat it stops. */
  shotCost?: number;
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
  /** Defences available in this stage and the launch pad each one starts on (WorldDef.pads). */
  loadout: { defenseId: string; pad: string }[];
  /** Special abilities available in this stage. */
  abilities?: string[];
  /** Whether launchers can be dragged along the ground (default true). */
  allowReposition?: boolean;
  /** Optional fire-control features, introduced late in World 1: salvos of two, limited ammo. */
  /** cost: shows each interceptor's cost against what the threat would do (taught in stage 5). */
  fireControl?: { salvo?: boolean; ammo?: boolean; cost?: boolean };
  starThresholds: { oneStar: string; twoStars: string; threeStars: string };
  waves: WaveDef[];
  rewardCoins: { base: number; perStar: number; speedBonus?: number };
  /**
   * How far out threats are detected (world units). Omitted: everything on the map is seen, as in
   * the first stages. Dusk stages set less; a radar station adds range on its side (0.28.0).
   */
  detectRadius?: number;
  /** Battle light: 0 = day (default), up to 1 = night. Dusk stages use about 0.55. */
  dusk?: number;
  /** Optional goals, each paid once when a win meets it (core/commendations.ts, 0.29.0). */
  commendations?: CommendationDef[];
}

export type CommendationRule = 'maxInterceptors' | 'untouched' | 'noAbility' | 'expert' | 'accuracy';

export interface CommendationDef {
  /** Unique within the stage. */
  id: string;
  rule: CommendationRule;
  /** maxInterceptors: the most interceptors allowed; accuracy: the share of orders that must hit, in percent. */
  value?: number;
  /** Coins paid the first time it is earned (never scaled down on replays). */
  coins: number;
}

// Battle coordinates: a flat map seen from above, in world units, with the city centre at (0, 0).
// x points east, y points south (so north is negative y). Threats fly at one height above the
// ground; the 3D view decides that height, the rules never need it.

/** A direction threats come from. */
export interface LaneDef {
  /** Compass bearing from the city, in degrees: 0 = north, 90 = east, 180 = south, 270 = west. */
  angle: number;
  /** Threats appear spread over this many degrees around the bearing. */
  spread: number;
}

/** A launch pad around the city: defences stand on pads and can be moved between them. */
export interface PadDef {
  padId: string;
  x: number;
  y: number;
}

export interface WorldDef {
  world: number;
  /** A threat that comes this close to the city centre hits the base. */
  baseRadius: number;
  /** Threats appear on this circle (beyond what the camera shows) and fly to the city. */
  spawnRadius: number;
  /** The defence view shows at least this circle around the city, in every screen shape. */
  viewRadius: number;
  pads: PadDef[];
  /** Where each defence stands in "My city" until the player chooses (and in stages that don't list it). */
  defaultPads: Record<string, string>;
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
  /** Ammunition sold at the Arsenal: one pack size and price per launcher type. */
  ammoPacks: AmmoPackDef[];
}

/** A pack of interceptors for one launcher type, bought at the city's Arsenal. */
export interface AmmoPackDef {
  defenseId: string;
  /** Interceptors in one pack. */
  size: number;
  price: number;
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
  | 'coinBonusPercent'
  /** Arsenal: how many ammunition packs of each launcher type can be kept in store. */
  | 'ammoPacks'
  /** Radar station: extra detection range (world units) over the half of the sky on its side of the city. */
  | 'radarRange';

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
  /** The plot stays locked until this stage has been won (omit for a plot open from the start). */
  unlockAfter?: string;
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
  fireControl: FireControlDef;
  world: WorldDef;
  threats: Record<string, ThreatDef>;
  defenses: Record<string, DefenseDef>;
  abilities: Record<string, AbilityDef>;
  stages: Record<string, StageDef>;
}
