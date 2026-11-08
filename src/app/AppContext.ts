import type { Profile } from '../core/Profile';
import type { Shop } from '../core/Shop';
import type { City } from '../core/City';
import type { GameContent } from '../core/types';
import type { Orientation } from '../core/orientation';
import type {
  IAdsService, IAnalyticsService, IAudioService, ICloudSaveService, IFileExportService, ILocalizationService, IPurchaseService, ISaveService,
} from '../services/interfaces';
import type { UiRoot } from '../ui/UiRoot';
import type { World3D } from '../render3d/World3D';

/** Everything scenes and screens need, created once at startup and passed in explicitly. */
export interface AppContext {
  /** Content as authored (landscape). Stages use contentFor(orientation). */
  content: GameContent;
  /** Current layout; fixed while a stage runs (see app/orientation.ts). */
  orientation: Orientation;
  /** Content for a layout: landscape as authored, portrait derived from it (core/orientation.ts). */
  contentFor: (o: Orientation) => GameContent;
  /** Applies the screen's current layout, unless a stage is running. */
  syncOrientation: () => void;
  /** True while a stage is in progress: the layout stays as it started (set by StageScene). */
  layoutLocked: boolean;
  profile: Profile;
  shop: Shop;
  /** Build mode: plots, buildings and their bonuses. */
  city: City;
  ui: UiRoot;
  /** The 3D world drawn behind Phaser's transparent canvas. */
  world3d: World3D;
  services: {
    loc: ILocalizationService;
    save: ISaveService;
    analytics: IAnalyticsService;
    audio: IAudioService;
    exporter: IFileExportService;
    ads: IAdsService;
    purchases: IPurchaseService;
    cloud: ICloudSaveService;
  };
}
