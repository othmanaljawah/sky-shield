// Player progress: stages, stars, owned defences, settings and the wallet log.
// Persisted through ISaveService; versioned so the format can migrate later.

import type { ISaveService, Language } from '../services/interfaces';
import { Wallet, type WalletEvent } from './Wallet';
import { AUDIO_INTENSITIES, type AudioIntensity } from './audioMix';

export const PROFILE_VERSION = 1;
const SAVE_KEY = 'profile';

export interface StageProgress {
  bestStars: number;
  wins: number;
  losses: number;
  /** Losses in a row since the last win; drives adaptive help. */
  lossStreak: number;
}

/** Losses in a row before the game offers gentle help. */
export const HELP_AFTER_LOSSES = 2;
/** Extra shield points given by adaptive help. */
export const HELP_BONUS_SHIELD = 20;

export type TextSize = 'small' | 'medium' | 'large';
/**
 * Fire-control help (section 6A). Assisted: the display does the maths, picks the best launcher
 * and advises. Standard: numbers but no advice. Expert: only the times; the player judges.
 */
export type Difficulty = 'assisted' | 'standard' | 'expert';
const DIFFICULTIES: Difficulty[] = ['assisted', 'standard', 'expert'];
/** 3D graphics level: scenery detail, level-of-detail distances and sun shadows (render3d/World3D). */
export type GraphicsQuality = 'low' | 'medium' | 'high';
const QUALITIES: GraphicsQuality[] = ['low', 'medium', 'high'];

/**
 * Starting graphics level from what the browser reports about the device. Never picks High
 * (sun shadows): players opt in. Unknown values count as an average phone.
 */
export function pickQuality(cores?: number, memoryGb?: number): GraphicsQuality {
  return (cores ?? 6) <= 4 || (memoryGb ?? 4) <= 2 ? 'low' : 'medium';
}

export interface Settings {
  language: Language;
  /** 0..1 */
  musicVolume: number;
  /** 0..1 */
  sfxVolume: number;
  textSize: TextSize;
  /** Swaps threat and defence colours for a colour-blind-friendly palette. */
  colorBlind: boolean;
  /** Easy assist: bigger blasts, slower threats, larger tap targets (data/assist.json). */
  assist: boolean;
  quality: GraphicsQuality;
  /** Fire-control help level; Assisted is the default for children and new players. */
  difficulty: Difficulty;
  /** 0..1: radar and fire-control callouts. */
  voiceVolume: number;
  /** 0..1: city sounds (traffic, birds, wind). */
  ambienceVolume: number;
  /** Realistic Audio Intensity: Soft (default, for children) lowers bass, sharp blasts and the siren. */
  audioIntensity: AudioIntensity;
  /** Radar and fire-control callouts (voice and subtitles). */
  callouts: boolean;
  /** Subtitles for callouts. */
  subtitles: boolean;
  /** Light vibration for launches and impacts. */
  haptics: boolean;
  /** Hearing-friendly mix: music and ambience lower, cues and speech clearer. */
  clearMix: boolean;
}

export const DEFAULT_SETTINGS: Omit<Settings, 'language'> = {
  musicVolume: 0.6,
  sfxVolume: 0.8,
  voiceVolume: 0.8,
  ambienceVolume: 0.5,
  audioIntensity: 'soft',
  callouts: true,
  subtitles: true,
  haptics: true,
  clearMix: false,
  textSize: 'medium',
  colorBlind: false,
  assist: false,
  quality: 'medium',
  difficulty: 'assisted',
};

export interface ProfileData {
  version: number;
  stages: Record<string, StageProgress>;
  /** defenseId -> owned level (1..5). */
  ownedDefenses: Record<string, number>;
  settings: Settings;
  walletEvents: WalletEvent[];
  /** Tutorial hint keys the player has already dismissed. */
  seenHints?: string[];
  /** Build mode: plotId -> the building standing on it. Missing in saves from before 0.9.0. */
  buildings?: Record<string, PlacedBuilding>;
  /**
   * Build mode: defenseId -> the launch pad the player chose for it (it starts there in every
   * stage). Defences without a choice start where each stage puts them. Missing before 0.15.0.
   */
  defensePads?: Record<string, string>;
  /** Arsenal stock: defenseId -> interceptors bought and kept in store. Missing before 0.25.0. */
  ammoStock?: Record<string, number>;
}

export interface PlacedBuilding {
  buildingId: string;
  /** 1..number of levels in data/buildings.json */
  level: number;
}

/** What a brand-new player starts with; comes from data/economy.json. */
export interface StarterKit {
  starterDefenses: Record<string, number>;
  startingCoins: number;
}

const DEFAULT_STARTER: StarterKit = { starterDefenses: { long_range_aa: 1 }, startingCoins: 0 };

export function newProfile(language: Language, starter: StarterKit = DEFAULT_STARTER): ProfileData {
  return {
    version: PROFILE_VERSION,
    stages: {},
    ownedDefenses: { ...starter.starterDefenses },
    settings: { language, ...DEFAULT_SETTINGS },
    walletEvents: [],
  };
}

export class Profile {
  readonly wallet: Wallet;

  private constructor(private data: ProfileData, private readonly save: ISaveService) {
    this.wallet = new Wallet(data.walletEvents);
    // Saves from earlier builds lack newer settings: fill them with defaults.
    data.settings = { ...DEFAULT_SETTINGS, ...data.settings };
  }

  static async load(save: ISaveService, defaultLanguage: Language, starter: StarterKit = DEFAULT_STARTER): Promise<Profile> {
    const saved = await save.load<ProfileData>(SAVE_KEY);
    if (saved && saved.version === PROFILE_VERSION) {
      try {
        return new Profile(saved, save);
      } catch (err) {
        // A wallet log that fails verification is rejected rather than trusted.
        console.warn('Saved profile rejected, starting fresh', err);
      }
    }
    const fresh = new Profile(newProfile(defaultLanguage, starter), save);
    if (starter.startingCoins > 0) fresh.wallet.credit(starter.startingCoins, 'starting_coins');
    return fresh;
  }

  /** Sets an owned defence level (used by the shop). */
  setDefenseLevel(defenseId: string, level: number): void {
    this.data.ownedDefenses[defenseId] = level;
  }

  /** Buildings by plot id (a copy; change them through setBuilding). */
  get buildings(): Record<string, PlacedBuilding> {
    return { ...(this.data.buildings ?? {}) };
  }

  /** Places or upgrades a building on a plot (used by City). */
  setBuilding(plotId: string, building: PlacedBuilding): void {
    this.data.buildings = { ...(this.data.buildings ?? {}), [plotId]: { ...building } };
  }

  /** Launch pads chosen by the player, by defence id (a copy; change them through placeDefense). */
  get defensePads(): Record<string, string> {
    return { ...(this.data.defensePads ?? {}) };
  }

  /**
   * Puts a defence on a launch pad for every stage. A defence already chosen for that pad swaps
   * to the moved defence's old pad (or, if it had none, goes back to automatic).
   */
  placeDefense(defenseId: string, padId: string): void {
    const pads = { ...(this.data.defensePads ?? {}) };
    const old = pads[defenseId];
    for (const [id, pad] of Object.entries(pads)) {
      if (id === defenseId || pad !== padId) continue;
      if (old) pads[id] = old;
      else delete pads[id];
    }
    pads[defenseId] = padId;
    this.data.defensePads = pads;
  }

  /** Interceptors of one launcher type kept in the Arsenal (0 when none). */
  ammoStock(defenseId: string): number {
    const n = this.data.ammoStock?.[defenseId] ?? 0;
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  /** Sets the Arsenal stock of one launcher type (never below 0). */
  setAmmoStock(defenseId: string, count: number): void {
    this.data.ammoStock = { ...(this.data.ammoStock ?? {}), [defenseId]: Math.max(0, Math.floor(count)) };
  }

  /** Lets each stage choose the defence's starting pad again. */
  clearDefensePad(defenseId: string): void {
    const pads = { ...(this.data.defensePads ?? {}) };
    delete pads[defenseId];
    this.data.defensePads = pads;
  }

  /** Gives a defence at level 1 if the player does not have it yet. Returns true when it was new. */
  grantDefense(defenseId: string): boolean {
    if (this.defenseLevel(defenseId) > 0) return false;
    this.data.ownedDefenses[defenseId] = 1;
    return true;
  }

  get settings(): Settings {
    return this.data.settings;
  }

  stage(stageId: string): StageProgress {
    // Older saves may lack lossStreak; fill defaults field by field.
    const p: Partial<StageProgress> = this.data.stages[stageId] ?? {};
    return { bestStars: p.bestStars ?? 0, wins: p.wins ?? 0, losses: p.losses ?? 0, lossStreak: p.lossStreak ?? 0 };
  }

  /** A stage is open when it is the first one or the stage before it has been won. */
  isUnlocked(stageOrder: string[], stageId: string): boolean {
    const i = stageOrder.indexOf(stageId);
    return i === 0 || (i > 0 && this.stage(stageOrder[i - 1]).wins > 0);
  }

  needsHelp(stageId: string): boolean {
    return this.stage(stageId).lossStreak >= HELP_AFTER_LOSSES;
  }

  hasSeenHint(key: string): boolean {
    return this.data.seenHints?.includes(key) ?? false;
  }

  markHintSeen(key: string): void {
    if (!this.hasSeenHint(key)) this.data.seenHints = [...(this.data.seenHints ?? []), key];
  }

  get totalStars(): number {
    return Object.values(this.data.stages).reduce((n, s) => n + s.bestStars, 0);
  }

  defenseLevel(defenseId: string): number {
    return this.data.ownedDefenses[defenseId] ?? 0;
  }

  recordResult(stageId: string, won: boolean, stars: number): void {
    const p = this.stage(stageId);
    this.data.stages[stageId] = {
      bestStars: Math.max(p.bestStars, stars),
      wins: p.wins + (won ? 1 : 0),
      losses: p.losses + (won ? 0 : 1),
      lossStreak: won ? 0 : p.lossStreak + 1,
    };
  }

  setLanguage(language: Language): void {
    this.data.settings.language = language;
  }

  updateSettings(change: Partial<Omit<Settings, 'language'>>): void {
    const s = { ...this.data.settings, ...change };
    s.musicVolume = Math.max(0, Math.min(1, s.musicVolume));
    s.sfxVolume = Math.max(0, Math.min(1, s.sfxVolume));
    s.voiceVolume = Math.max(0, Math.min(1, s.voiceVolume));
    s.ambienceVolume = Math.max(0, Math.min(1, s.ambienceVolume));
    if (!AUDIO_INTENSITIES.includes(s.audioIntensity)) s.audioIntensity = DEFAULT_SETTINGS.audioIntensity;
    if (!QUALITIES.includes(s.quality)) s.quality = DEFAULT_SETTINGS.quality;
    if (!DIFFICULTIES.includes(s.difficulty)) s.difficulty = DEFAULT_SETTINGS.difficulty;
    this.data.settings = s;
  }

  async persist(): Promise<void> {
    this.data.walletEvents = [...this.wallet.log];
    await this.save.save(SAVE_KEY, this.data);
  }
}
