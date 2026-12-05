// Platform service contracts. Game code depends only on these interfaces, so a
// local or stub implementation can be swapped for a real one later.

import type { AmbienceContext, AudioIntensity, HapticEvent, Listener, MusicMode } from '../core/audioMix';

export type Language = 'en' | 'ar';

export interface ILocalizationService {
  readonly language: Language;
  readonly direction: 'ltr' | 'rtl';
  setLanguage(lang: Language): Promise<void>;
  /** Looks up a key; {name} placeholders are replaced from params. */
  t(key: string, params?: Record<string, string | number>): string;
  onChange(listener: () => void): void;
}

/** Thrown by ISaveService.load when an entry exists but is not valid JSON (a copy is kept as `<key>.unreadable`). */
export class UnreadableSaveError extends Error {
  constructor(readonly key: string) {
    super(`Save entry "${key}" is unreadable`);
  }
}

export interface ISaveService {
  /** The stored value, null when missing; throws UnreadableSaveError when it can't be parsed. */
  load<T>(key: string): Promise<T | null>;
  save<T>(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
}

export type AnalyticsEventName =
  | 'stage_start'
  | 'stage_win'
  | 'stage_fail'
  | 'defense_bought'
  | 'defense_upgraded'
  | 'ability_used'
  | 'quit_during_stage'
  | 'tutorial_step_completed'
  /** Build mode (0.9.0). */
  | 'building_built'
  | 'building_upgraded'
  /** Build mode: a defence's starting pad chosen (pad id, or "auto") (0.15.0). */
  | 'defense_placed'
  /** Loss replay opened from the result screen (0.22.0). */
  | 'replay_watched'
  /** Arsenal: a pack of interceptors bought (launcher type, count, price, stock after) (0.25.0). */
  | 'ammo_bought'
  /** Start-up: the save was restored from its backup, replaced, or upgraded from an older format (0.27.0). */
  | 'save_recovered';

export interface AnalyticsEvent {
  name: AnalyticsEventName;
  time: string;
  sessionId: string;
  data: Record<string, string | number | boolean>;
}

export interface IAnalyticsService {
  log(name: AnalyticsEventName, data?: Record<string, string | number | boolean>): void;
  getEvents(): readonly AnalyticsEvent[];
  /** Returns the full log as a JSON string for export. */
  exportJson(): string;
  clear(): void;
  /** Clears events and forgets the anonymous player id (a new one is made on next start). */
  reset(): void;
}

export type SfxName =
  | 'click'
  | 'launch_light'
  | 'launch_heavy'
  | 'pop'
  | 'sparkle'
  | 'big_sparkle'
  | 'thud'
  | 'shield'
  | 'slow'
  | 'blocked'
  | 'drop'
  | 'wave'
  | 'win'
  | 'lose'
  | 'coin'
  /** Margin alert: the selected threat just turned red (always cuts through the mix). */
  | 'alert'
  /** Radar ping from the direction of a new wave. */
  | 'ping'
  /** Short radio tone before a callout (also stands in for the voice where none is available). */
  | 'chirp';

export type { MusicMode, AmbienceContext, AudioIntensity, Listener, HapticEvent } from '../core/audioMix';

/** The audio manager's mix: one volume per channel (0..1), the intensity setting and the clear mix. */
export interface AudioMixSettings {
  music: number;
  sfx: number;
  voice: number;
  ambience: number;
  intensity: AudioIntensity;
  /** Hearing-friendly mix: music and ambience lower, cues and speech clearer. */
  clearMix: boolean;
}

/** A moving sound source (a threat in flight), in map units. */
export interface MovingSound {
  id: number;
  kind: 'rocket' | 'drone' | 'heavy' | 'boss';
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/**
 * The audio manager: music, effects, voice and ambience on separate channels, positional
 * effects, ducking, and the intensity setting (see core/audioMix.ts for the rules).
 */
export interface IAudioService {
  /** Plays an effect; with `at` (map point) it comes from there (pan, distance, muffling). */
  play(sfx: SfxName, at?: { x: number; y: number }): void;
  setMusic(mode: MusicMode): void;
  /** 0..1: how busy the stage is; music builds with it. */
  setIntensity(level: number): void;
  setMix(mix: AudioMixSettings): void;
  /** The battle view the positional sounds are heard from; null outside battles. */
  setListener(listener: Listener | null): void;
  /** Threats in flight: the nearest few hum from where they are, with a gentle Doppler shift. */
  setThreats(list: MovingSound[]): void;
  setAmbience(context: AmbienceContext, night: number): void;
  /** The invented warning tone; the city ambience goes quiet while it sounds. */
  siren(): void;
  /** The energy shield's hum while it is up. */
  setShieldHum(on: boolean): void;
  /**
   * A calm voice callout: a radio chirp, then the device's speech voice where one exists for the
   * language (placeholder until a recorded voice). Ducks the other channels while it plays.
   */
  say(text: string, lang: string, at?: { x: number; y: number }): void;
  /** Browsers only allow sound after a user gesture; call from the first tap. */
  unlock(): void;
}

/** Light vibration for launches and impacts; does nothing where vibration isn't supported. */
export interface IHapticsService {
  setEnabled(on: boolean, intensity: AudioIntensity): void;
  pulse(event: HapticEvent): void;
}

export type ExportResult = 'shared' | 'downloaded' | 'failed';

/** Hands a text file to the user: a download on the web, the share sheet on phones. */
export interface IFileExportService {
  exportText(fileName: string, mimeType: string, text: string): Promise<ExportResult>;
}

export interface AdResult {
  rewarded: boolean;
}

export interface IAdsService {
  readonly available: boolean;
  showRewarded(placement: string): Promise<AdResult>;
}

export interface PurchaseResult {
  success: boolean;
  productId: string;
}

export interface IPurchaseService {
  readonly available: boolean;
  purchase(productId: string): Promise<PurchaseResult>;
  restore(): Promise<PurchaseResult[]>;
}

export interface ICloudSaveService {
  readonly available: boolean;
  push(data: unknown): Promise<void>;
  pull(): Promise<unknown | null>;
}
