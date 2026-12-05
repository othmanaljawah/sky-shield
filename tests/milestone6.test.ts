import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, Profile } from '../src/core/Profile';
import { NullAudioService } from '../src/services/AudioService';
import type { ISaveService } from '../src/services/interfaces';
import { loadRealContent, readPublicJson } from './helpers';

class MemorySave implements ISaveService {
  store = new Map<string, string>();
  async load<T>(key: string) { const v = this.store.get(key); return v ? (JSON.parse(v) as T) : null; }
  async save<T>(key: string, value: T) { this.store.set(key, JSON.stringify(value)); }
  async remove(key: string) { this.store.delete(key); }
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? sourceFiles(p) : p.endsWith('.ts') ? [p] : [];
  });
}

const NAMESPACES = 'app|menu|lang|hud|pause|result|feedback|hint|tip|stage|threat|defense|ability|select|help|workshop|stat|settings|city|building|replay|callout';

describe('localisation coverage', () => {
  it('every translation key written in the code exists in English and Arabic', async () => {
    const en = (await readPublicJson('i18n/en.json')) as Record<string, string>;
    const ar = (await readPublicJson('i18n/ar.json')) as Record<string, string>;
    const keyPattern = new RegExp(`'((?:${NAMESPACES})\\.[a-z0-9_.]+)'`, 'g');
    const used = new Set<string>();
    for (const file of sourceFiles(resolve(__dirname, '..', 'src'))) {
      for (const m of readFileSync(file, 'utf8').matchAll(keyPattern)) used.add(m[1]);
    }
    // Keys built at runtime from a fixed set of values.
    for (const r of ['out_of_range', 'reloading']) used.add(`feedback.${r}`);
    for (const l of ['en', 'ar']) used.add(`lang.${l}`);
    for (const s of ['small', 'medium', 'large']) used.add(`settings.text_${s}`);
    for (const q of ['low', 'medium', 'high']) used.add(`settings.quality_${q}`);

    expect(used.size).toBeGreaterThan(40);
    const missing = [...used].filter((k) => !en[k] || !ar[k]);
    expect(missing).toEqual([]);
  });

  it('keeps placeholders identical between English and Arabic', async () => {
    const en = (await readPublicJson('i18n/en.json')) as Record<string, string>;
    const ar = (await readPublicJson('i18n/ar.json')) as Record<string, string>;
    const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of Object.keys(en)) expect(params(ar[key] ?? ''), key).toEqual(params(en[key]));
  });

  it('really is Arabic: every Arabic string except names of languages contains Arabic letters', async () => {
    const ar = (await readPublicJson('i18n/ar.json')) as Record<string, string>;
    const untranslated = Object.entries(ar)
      .filter(([k]) => k !== 'lang.en')
      .filter(([, v]) => !/[؀-ۿ]/.test(v));
    expect(untranslated).toEqual([]);
  });
});

describe('settings', () => {
  it('new players get the defaults', async () => {
    const p = await Profile.load(new MemorySave(), 'ar');
    expect(p.settings).toEqual({ language: 'ar', ...DEFAULT_SETTINGS });
  });

  it('saves and restores every setting, clamping volumes', async () => {
    const save = new MemorySave();
    const p = await Profile.load(save, 'en');
    p.updateSettings({ musicVolume: 1.7, sfxVolume: -1, textSize: 'large', colorBlind: true, assist: true, difficulty: 'expert' });
    p.setLanguage('ar');
    await p.persist();
    const again = await Profile.load(save, 'en');
    expect(again.settings).toEqual({ ...DEFAULT_SETTINGS, language: 'ar', musicVolume: 1, sfxVolume: 0, textSize: 'large', colorBlind: true, assist: true, quality: 'medium', difficulty: 'expert' });
    // An unknown difficulty falls back to Assisted.
    again.updateSettings({ difficulty: 'hard' as never });
    expect(again.settings.difficulty).toBe('assisted');
  });

  it('fills settings missing from older saves', async () => {
    const save = new MemorySave();
    const p = await Profile.load(save, 'en');
    await p.persist();
    const raw = JSON.parse(save.store.get('profile')!);
    raw.settings = { language: 'ar', musicVolume: 0.3, sfxVolume: 0.4 }; // milestone-1 shape
    save.store.set('profile', JSON.stringify(raw));
    const old = await Profile.load(save, 'en');
    expect(old.settings).toEqual({
      language: 'ar', musicVolume: 0.3, sfxVolume: 0.4, textSize: 'medium', colorBlind: false, assist: false, quality: 'medium', difficulty: 'assisted',
      // Sound settings added in 0.23.0: Soft intensity, callouts and subtitles on.
      voiceVolume: 0.8, ambienceVolume: 0.5, audioIntensity: 'soft', callouts: true, subtitles: true, haptics: true, clearMix: false,
    });
  });

  it('ignores an unknown graphics quality', async () => {
    const p = await Profile.load(new MemorySave(), 'en');
    p.updateSettings({ quality: 'ultra' as never });
    expect(p.settings.quality).toBe('medium');
    p.updateSettings({ quality: 'low' });
    expect(p.settings.quality).toBe('low');
  });
});

describe('colour-blind palette', () => {
  it('gives every threat, defence and ability its own colour-blind colour', async () => {
    const c = await loadRealContent();
    const threatColors = Object.values(c.threats).map((t) => t.colorBlindColor);
    expect(threatColors.every(Boolean)).toBe(true);
    expect(new Set(threatColors).size).toBe(threatColors.length); // threats never share a colour
    for (const d of Object.values(c.defenses)) expect(d.colorBlindColor, d.defenseId).toBeTruthy();
    for (const a of Object.values(c.abilities)) expect(a.colorBlindColor, a.abilityId).toBeTruthy();
  });
});

describe('audio service contract', () => {
  it('the silent implementation accepts every call (used in tests and without Web Audio)', () => {
    const a = new NullAudioService();
    a.unlock();
    a.setMix({ music: 0.5, sfx: 0.5, voice: 0.5, ambience: 0.5, intensity: 'soft', clearMix: false });
    a.setMusic('stage');
    a.setIntensity(2);
    a.play('win');
    expect(a.played).toEqual([{ sfx: 'win', at: undefined }]);
    expect(a.music).toBe('stage');
  });
});
