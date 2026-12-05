// Applies player settings to the running app and opens the settings screen.
// Used by both the main menu and the in-stage pause menu.

import { Profile, type TextSize } from '../core/Profile';
import { showSettings } from '../ui/screens';
import type { AppContext } from './AppContext';

const TEXT_SCALE: Record<TextSize, number> = { small: 0.9, medium: 1, large: 1.2 };

/** Pushes current settings to audio, text size and colour mode. Call at startup and after every change. */
export function applySettings(ctx: AppContext): void {
  const s = ctx.profile.settings;
  ctx.services.audio.setMix({
    music: s.musicVolume, sfx: s.sfxVolume, voice: s.voiceVolume, ambience: s.ambienceVolume,
    intensity: s.audioIntensity, clearMix: s.clearMix,
  });
  ctx.services.haptics.setEnabled(s.haptics, s.audioIntensity);
  const root = document.documentElement;
  root.style.setProperty('--ui-scale', String(TEXT_SCALE[s.textSize] ?? 1));
  root.dataset.colorBlind = String(s.colorBlind);
  // Bigger HUD buttons in easy-assist mode (larger tap targets).
  root.dataset.assist = String(s.assist);
  // The tilt-shift edge blur (styles.css) is drawn on High only: it costs GPU time on cheap phones.
  root.dataset.quality = s.quality;
  ctx.world3d.setQuality(s.quality);
}

export function openSettings(ctx: AppContext, onBack: () => void): void {
  const { profile, services, ui } = ctx;
  showSettings(ui, {
    get: () => ({ ...profile.settings }),
    onChange: (change) => {
      profile.updateSettings(change);
      applySettings(ctx);
      // Let players hear the new effects volume right away.
      if (change.sfxVolume != null) services.audio.play('click');
      if (change.voiceVolume != null) services.audio.play('chirp');
      // Let players hear what the intensity setting does.
      if (change.audioIntensity != null) services.audio.play('pop');
      if (change.haptics) services.haptics.pulse('impact');
      void profile.persist();
    },
    onLanguage: async (lang) => {
      profile.setLanguage(lang);
      await services.loc.setLanguage(lang);
      await profile.persist();
    },
    onBack,
    onExport: () => exportPlayData(ctx),
    onReset: () => void resetEverything(ctx),
  });
}

/** Saves the tester's play data as a JSON file (download on web, share sheet on phones). */
export async function exportPlayData(ctx: AppContext): Promise<string> {
  const { analytics, exporter } = ctx.services;
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const result = await exporter.exportText(`sky-shield-playdata-${stamp}.json`, 'application/json', analytics.exportJson());
  return result === 'failed' ? 'settings.export_failed' : 'settings.export_done';
}

/** Wipes progress, coins, settings and play data, then restarts: for handing the device to the next tester. */
export async function resetEverything(ctx: AppContext): Promise<void> {
  await Profile.erase(ctx.services.save);
  ctx.services.analytics.reset();
  // Let the next tester's first launch pick the graphics level again (see main.ts).
  localStorage.removeItem('bdp.autoQuality');
  location.reload();
}
