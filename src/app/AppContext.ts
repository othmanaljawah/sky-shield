import type { Profile } from '../core/Profile';
import type { Shop } from '../core/Shop';
import type { GameContent } from '../core/types';
import type {
  IAdsService, IAnalyticsService, IAudioService, ICloudSaveService, IFileExportService, ILocalizationService, IPurchaseService, ISaveService,
} from '../services/interfaces';
import type { UiRoot } from '../ui/UiRoot';

/** Everything scenes and screens need, created once at startup and passed in explicitly. */
export interface AppContext {
  content: GameContent;
  profile: Profile;
  shop: Shop;
  ui: UiRoot;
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
