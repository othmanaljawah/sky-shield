// Platform service contracts. Game code depends only on these interfaces, so a
// local or stub implementation can be swapped for a real one later.

export type Language = 'en' | 'ar';

export interface ILocalizationService {
  readonly language: Language;
  readonly direction: 'ltr' | 'rtl';
  setLanguage(lang: Language): Promise<void>;
  /** Looks up a key; {name} placeholders are replaced from params. */
  t(key: string, params?: Record<string, string | number>): string;
  onChange(listener: () => void): void;
}

export interface ISaveService {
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
  | 'replay_watched';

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
  | 'coin';

export type MusicMode = 'menu' | 'stage' | 'off';

/** Sound effects and music with separate volumes. */
export interface IAudioService {
  play(sfx: SfxName): void;
  setMusic(mode: MusicMode): void;
  /** 0..1: how busy the stage is; music builds with it. */
  setIntensity(level: number): void;
  setVolumes(music: number, sfx: number): void;
  /** Browsers only allow sound after a user gesture; call from the first tap. */
  unlock(): void;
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
