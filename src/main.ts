// Only the Latin and Arabic subsets ship, to keep the download small.
import '@fontsource/noto-sans/latin-400.css';
import '@fontsource/noto-sans/latin-700.css';
import '@fontsource/noto-sans-arabic/arabic-400.css';
import '@fontsource/noto-sans-arabic/arabic-700.css';
import './styles.css';

import Phaser from 'phaser';
import type { AppContext } from './app/AppContext';
import { loadContent } from './core/content';
import { pickQuality, Profile } from './core/Profile';
import { Shop } from './core/Shop';
import { City } from './core/City';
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
import { World3D } from './render3d/World3D';
import { toPortrait, type Orientation } from './core/orientation';
import { currentScreenOrientation, setupOrientation } from './app/orientation';

declare const __APP_VERSION__: string;
import { BootScene } from './scenes/BootScene';
import { MenuScene } from './scenes/MenuScene';
import { StageScene } from './scenes/StageScene';

async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}${path}`);
  if (!res.ok) throw new Error(`Failed to load ${path}: ${res.status}`);
  return res.json() as Promise<T>;
}

const AUTO_QUALITY_KEY = 'bdp.autoQuality';

async function start(): Promise<void> {
  const save = new LocalSaveService();
  const content = await loadContent((p) => fetchJson(p));
  const deviceLang: Language = navigator.language?.toLowerCase().startsWith('ar') ? 'ar' : 'en';
  const profile = await Profile.load(save, deviceLang, content.economy);
  // First launch only: start weaker phones on Low graphics. Players can change it in Settings.
  if (!localStorage.getItem(AUTO_QUALITY_KEY)) {
    const nav = navigator as Navigator & { deviceMemory?: number };
    profile.updateSettings({ quality: pickQuality(nav.hardwareConcurrency, nav.deviceMemory) });
    localStorage.setItem(AUTO_QUALITY_KEY, profile.settings.quality);
    await profile.persist();
  }

  const loc = new LocalizationService((p) => fetchJson(p));
  await loc.init(profile.settings.language);

  const ui = new UiRoot(document.getElementById('ui')!, loc);

  // Portrait content is derived once from the landscape data (core/orientation.ts).
  const portrait = toPortrait(content);
  const contentFor = (o: Orientation) => (o === 'portrait' ? portrait : content);
  const orientation = currentScreenOrientation();

  const ctx: AppContext = {
    content,
    orientation,
    contentFor,
    syncOrientation: () => {},
    layoutLocked: false,
    profile,
    shop: new Shop(content, profile),
    city: new City(content, profile),
    ui,
    world3d: new World3D(contentFor(orientation).world, profile.settings.quality, content.city),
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
  ctx.world3d.cityView?.sync(profile.buildings);
  // Browsers allow sound only after a user gesture: unlock on the first touch or click.
  window.addEventListener('pointerdown', () => ctx.services.audio.unlock(), { capture: true });
  // Soft click for every menu button.
  document.getElementById('ui')!.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('button')) ctx.services.audio.play('click');
  });
  // The "turn your phone back" cover (shown when a stage runs in the other layout) follows the language too.
  const rotate = document.getElementById('rotate')!;
  const updateRotate = () => {
    rotate.replaceChildren(Object.assign(document.createElement('div'), { textContent: '⟳' }), Object.assign(document.createElement('p'), { textContent: loc.t('app.rotate_back') }));
    rotate.dir = loc.direction;
  };
  updateRotate();
  loc.onChange(updateRotate);

  document.getElementById('loading')?.remove();

  // One WebGL2 context shared by Phaser (2D effects) and three.js (the 3D world, see World3D).
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: true, stencil: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 is not available on this device.');
  const phaserGame = new Phaser.Game({
    type: Phaser.WEBGL,
    canvas,
    context: gl as unknown as CanvasRenderingContext2D, // Phaser's typing; it accepts a WebGL context here
    parent: 'game',
    backgroundColor: '#9fd8ff',

    width: contentFor(orientation).world.width,
    height: contentFor(orientation).world.height,
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    // antialias = smooth texture scaling; antialiasGL off: no MSAA (expensive on cheap phone GPUs).
    render: { antialias: true, antialiasGL: false, powerPreference: 'high-performance' },
    fps: { target: 60 },
    // Sound is handled by our own audio service (IAudioService), not Phaser's.
    audio: { noAudio: true },
    scene: [new BootScene(), new MenuScene(ctx), new StageScene(ctx)],
  });

  phaserGame.events.once(Phaser.Core.Events.READY, () => ctx.world3d.attach(phaserGame));
  ctx.syncOrientation = setupOrientation(ctx, phaserGame);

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
