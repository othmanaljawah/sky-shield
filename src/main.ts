// Only the Latin and Arabic subsets ship, to keep the download small.
import '@fontsource/noto-sans/latin-400.css';
import '@fontsource/noto-sans/latin-700.css';
import '@fontsource/noto-sans-arabic/arabic-400.css';
import '@fontsource/noto-sans-arabic/arabic-700.css';
import './styles.css';

import Phaser from 'phaser';
import type { AppContext } from './app/AppContext';
import { loadContent } from './core/content';
import { Profile } from './core/Profile';
import { Shop } from './core/Shop';
import type { Language } from './services/interfaces';
import { LocalAnalyticsService } from './services/LocalAnalyticsService';
import { LocalizationService } from './services/LocalizationService';
import { LocalSaveService } from './services/LocalSaveService';
import { StubAdsService, StubCloudSaveService, StubPurchaseService } from './services/stubs';
import { UiRoot } from './ui/UiRoot';
import { applySettings } from './app/settings';
import { WebAudioService } from './services/AudioService';
import { FileExportService } from './services/FileExportService';
import { TEST_HOOKS } from './app/testHooks';

declare const __APP_VERSION__: string;
import { BootScene } from './scenes/BootScene';
import { MenuScene } from './scenes/MenuScene';
import { StageScene } from './scenes/StageScene';

async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}${path}`);
  if (!res.ok) throw new Error(`Failed to load ${path}: ${res.status}`);
  return res.json() as Promise<T>;
}

async function start(): Promise<void> {
  const save = new LocalSaveService();
  const content = await loadContent((p) => fetchJson(p));
  const deviceLang: Language = navigator.language?.toLowerCase().startsWith('ar') ? 'ar' : 'en';
  const profile = await Profile.load(save, deviceLang, content.economy);

  const loc = new LocalizationService((p) => fetchJson(p));
  await loc.init(profile.settings.language);

  const ui = new UiRoot(document.getElementById('ui')!, loc);

  const ctx: AppContext = {
    content,
    profile,
    shop: new Shop(content, profile),
    ui,
    services: {
      loc,
      save,
      analytics: new LocalAnalyticsService(localStorage, __APP_VERSION__),
      audio: new WebAudioService(),
      exporter: new FileExportService(),
      ads: new StubAdsService(),
      purchases: new StubPurchaseService(),
      cloud: new StubCloudSaveService(),
    },
  };

  applySettings(ctx);
  // Browsers allow sound only after a user gesture: unlock on the first touch or click.
  window.addEventListener('pointerdown', () => ctx.services.audio.unlock(), { capture: true });
  // Soft click for every menu button.
  document.getElementById('ui')!.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('button')) ctx.services.audio.play('click');
  });
  // The "rotate your device" message follows the chosen language too.
  const rotate = document.getElementById('rotate')!;
  const updateRotate = () => {
    rotate.replaceChildren(Object.assign(document.createElement('div'), { textContent: '⟳' }), Object.assign(document.createElement('p'), { textContent: loc.t('app.rotate') }));
    rotate.dir = loc.direction;
  };
  updateRotate();
  loc.onChange(updateRotate);

  document.getElementById('loading')?.remove();

  const phaserGame = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    backgroundColor: '#7cc8ff',
    width: content.world.width,
    height: content.world.height,
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    render: { antialias: true, powerPreference: 'high-performance' },
    fps: { target: 60 },
    // Sound is handled by our own audio service (IAudioService), not Phaser's.
    audio: { noAudio: true },
    scene: [new BootScene(ctx), new MenuScene(ctx), new StageScene(ctx)],
  });

  // Exposed for the test team and for debugging in the browser console.
  (window as unknown as { game: AppContext }).game = ctx;
  // Dev only: lets automated play-tests step frames when the browser throttles animation.
  if (TEST_HOOKS) (window as unknown as { phaser: Phaser.Game }).phaser = phaserGame;
}

start().catch((err) => {
  console.error(err);
  const el = document.getElementById('loading');
  if (el) el.textContent = 'Something went wrong while loading. / حدث خطأ أثناء التحميل.';
});
