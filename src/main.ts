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
import { Arsenal } from './core/Arsenal';
import type { Language } from './services/interfaces';
import { LocalAnalyticsService } from './services/LocalAnalyticsService';
import { LocalizationService } from './services/LocalizationService';
import { LocalSaveService } from './services/LocalSaveService';
import { capacitorSaveFiles, NativeSaveService } from './services/NativeSaveService';
import { Capacitor } from '@capacitor/core';
import { StubAdsService, StubCloudSaveService, StubPurchaseService } from './services/stubs';
import { UiRoot } from './ui/UiRoot';
import { applySettings } from './app/settings';
import { WebAudioService } from './services/AudioService';
import { HapticsService } from './services/HapticsService';
import { FileExportService } from './services/FileExportService';
import { TEST_HOOKS } from './app/testHooks';
import { SCREEN_SIZES, World3D } from './render3d/World3D';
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

/** Moves the start-up progress bar (index.html) to a real step once the code has loaded. */
function loadStep(percent: number): void {
  const track = document.querySelector<HTMLElement>('#loading .load-track');
  const fill = track?.querySelector<HTMLElement>('.load-fill');
  if (!track || !fill) return;
  fill.style.width = `${percent}%`;
  track.setAttribute('aria-valuenow', String(percent));
}

async function start(): Promise<void> {
  loadStep(20);
  // Phones keep the save in a private file (survives WebView storage clearing); the web build uses localStorage.
  const save = Capacitor.isNativePlatform() ? new NativeSaveService(await capacitorSaveFiles(), localStorage) : new LocalSaveService();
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

  loadStep(45);
  const loc = new LocalizationService((p) => fetchJson(p));
  await loc.init(profile.settings.language);

  const ui = new UiRoot(document.getElementById('ui')!, loc);

  const orientation = currentScreenOrientation();
  loadStep(65);
  // Let the bar paint before the 3D city is built (the longest synchronous step).
  await new Promise((r) => requestAnimationFrame(() => r(null)));

  const analytics = new LocalAnalyticsService(localStorage, __APP_VERSION__);
  // A save that had to be restored or replaced is reported in the play data (support and playtest).
  if (profile.loadReport.source !== 'main' && profile.loadReport.problem) analytics.log('save_recovered', { ...profile.loadReport });
  else if (profile.loadReport.migratedFrom) analytics.log('save_recovered', { source: 'main', migratedFrom: profile.loadReport.migratedFrom });

  const city = new City(content, profile);
  const ctx: AppContext = {
    content,
    orientation,
    syncOrientation: () => {},
    layoutLocked: false,
    profile,
    shop: new Shop(content, profile),
    city,
    arsenal: new Arsenal(content, profile, city),
    ui,
    world3d: new World3D(content.world, profile.settings.quality, content.city, SCREEN_SIZES[orientation]),
    services: {
      loc,
      save,
      analytics,
      audio: new WebAudioService(),
      haptics: new HapticsService(),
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

    width: SCREEN_SIZES[orientation].width,
    height: SCREEN_SIZES[orientation].height,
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
