import type { Profile } from '../core/Profile';
import type { Shop } from '../core/Shop';
import type { City } from '../core/City';
import type { Arsenal } from '../core/Arsenal';
import type { GameContent } from '../core/types';
import type { Orientation } from '../core/orientation';
import type {
  IAdsService, IAnalyticsService, IAudioService, ICloudSaveService, IFileExportService, IHapticsService, ILocalizationService, IPurchaseService, ISaveService,
} from '../services/interfaces';
import type { UiRoot } from '../ui/UiRoot';
import type { World3D } from '../render3d/World3D';

/** Everything scenes and screens need, created once at startup and passed in explicitly. */
export interface AppContext {
  content: GameContent;
  /** Current layout; fixed while a stage runs (see app/orientation.ts). Only the camera framing differs. */
  orientation: Orientation;
  /** Applies the screen's current layout, unless a stage is running. */
  syncOrientation: () => void;
  /** True while a stage is in progress: the layout stays as it started (set by StageScene). */
  layoutLocked: boolean;
  profile: Profile;
  shop: Shop;
  /** Build mode: plots, buildings and their bonuses. */
  city: City;
  /** Ammunition bought at the city's Arsenal and kept between stages. */
  arsenal: Arsenal;
  ui: UiRoot;
  /** The 3D world drawn behind Phaser's transparent canvas. */
  world3d: World3D;
  services: {
    loc: ILocalizationService;
    save: ISaveService;
    analytics: IAnalyticsService;
    audio: IAudioService;
    haptics: IHapticsService;
    exporter: IFileExportService;
    ads: IAdsService;
    purchases: IPurchaseService;
    cloud: ICloudSaveService;
  };
}
