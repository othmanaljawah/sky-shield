// Milestone 23: the audio system (project spec, section 10 "Audio Design").
import { describe, expect, it, vi } from 'vitest';
import {
  ambienceLayers, AUDIO_CHANNELS, callout, CalloutQueue, CALLOUT_GAP, doppler, DOPPLER_LIMIT, duckLevels, hapticFor, INTENSITY,
  musicLayers, musicTempo, OFFSCREEN_FLOOR, secondsToCity, SIREN_NOTES, SIREN_SECONDS, spatialize, type CalloutKind, type Listener,
} from '../src/core/audioMix';
import { DEFAULT_SETTINGS, Profile } from '../src/core/Profile';
import { StageSim } from '../src/core/StageSim';
import { NullAudioService } from '../src/services/AudioService';
import { NullHapticsService } from '../src/services/HapticsService';
import { PING_SPACING_MS, StageAudio } from '../src/scenes/StageAudio';
import type { ISaveService } from '../src/services/interfaces';
import { loadRealContent, readPublicJson, seededRng } from './helpers';

class MemorySave implements ISaveService {
  store = new Map<string, string>();
  async load<T>(key: string) { const v = this.store.get(key); return v ? (JSON.parse(v) as T) : null; }
  async save<T>(key: string, value: T) { this.store.set(key, JSON.stringify(value)); }
  async remove(key: string) { this.store.delete(key); }
}

const NORTH_UP: Listener = { x: 0, y: 0, upAngle: -Math.PI / 2, radius: 600 };

describe('3D positional sound', () => {
  it('pans by where a sound is on screen, and follows the turned view', () => {
    expect(spatialize({ x: 0, y: 0 }, NORTH_UP)).toMatchObject({ pan: 0, gain: 1 });
    expect(spatialize({ x: 500, y: 0 }, NORTH_UP).pan).toBeGreaterThan(0.7); // east = right
    expect(spatialize({ x: -500, y: 0 }, NORTH_UP).pan).toBeLessThan(-0.7); // west = left
    expect(Math.abs(spatialize({ x: 0, y: -500 }, NORTH_UP).pan)).toBeLessThan(1e-9); // north = ahead
    // View turned so east is up: south is now on the right.
    const eastUp = { ...NORTH_UP, upAngle: 0 };
    expect(spatialize({ x: 0, y: 500 }, eastUp).pan).toBeGreaterThan(0.7);
  });

  it('falls off with distance; off-screen threats stay audible from their side, muffled', () => {
    const near = spatialize({ x: 200, y: 0 }, NORTH_UP);
    const edge = spatialize({ x: 600, y: 0 }, NORTH_UP);
    const far = spatialize({ x: 2000, y: 0 }, NORTH_UP);
    expect(near.gain).toBeGreaterThan(edge.gain);
    expect(edge.gain).toBeGreaterThan(far.gain);
    expect(far.gain).toBeGreaterThanOrEqual(OFFSCREEN_FLOOR);
    expect(far.lowpass).toBeLessThan(edge.lowpass);
    expect(far.pan).toBeGreaterThan(0.7);
    // Zoomed in (smaller radius): the same point is now off screen and quieter.
    expect(spatialize({ x: 500, y: 0 }, { ...NORTH_UP, radius: 300 }).gain).toBeLessThan(spatialize({ x: 500, y: 0 }, NORTH_UP).gain);
  });

  it('a gentle Doppler shift: higher while approaching, lower while leaving, never more than 6 %', () => {
    const l = { x: 0, y: 0 };
    expect(doppler({ x: 0, y: -500, vx: 0, vy: 95 }, l)).toBeGreaterThan(1);
    expect(doppler({ x: 0, y: -500, vx: 0, vy: -95 }, l)).toBeLessThan(1);
    expect(doppler({ x: 0, y: -500, vx: 95, vy: 0 }, l)).toBeCloseTo(1, 9); // crossing
    expect(doppler({ x: 0, y: -500, vx: 0, vy: 9000 }, l)).toBe(1 + DOPPLER_LIMIT);
    expect(doppler({ x: 0, y: 0, vx: 50, vy: 0 }, l)).toBe(1);
  });
});

describe('dynamic mixing', () => {
  it('the voice and warnings cut through; the city goes quiet under the siren', () => {
    const none = duckLevels({ voice: false, alert: false, siren: false });
    for (const c of AUDIO_CHANNELS) expect(none[c]).toBe(1);
    const voice = duckLevels({ voice: true, alert: false, siren: false });
    expect(voice.voice).toBe(1);
    expect(voice.sfx).toBeLessThan(0.7); // explosions never drown out the voice
    expect(voice.music).toBeLessThan(0.5);
    const alert = duckLevels({ voice: false, alert: true, siren: false });
    expect(alert.music).toBeLessThan(1);
    expect(duckLevels({ voice: false, alert: false, siren: true }).ambience).toBeLessThanOrEqual(0.3);
    const clear = duckLevels({ voice: false, alert: false, siren: false }, true);
    expect(clear.music).toBeLessThan(0.5);
    expect(clear.voice).toBe(1);
  });

  it('Soft (the default) lowers bass, sharp blasts and the siren; Full is the strongest', () => {
    expect(DEFAULT_SETTINGS.audioIntensity).toBe('soft');
    const { soft, normal, full } = INTENSITY;
    expect(soft.bassDb).toBeLessThan(normal.bassDb);
    expect(normal.bassDb).toBeLessThanOrEqual(full.bassDb);
    expect(soft.blastGain).toBeLessThan(normal.blastGain);
    expect(soft.blastLowpass).toBeLessThan(full.blastLowpass);
    expect(soft.sirenGain).toBeLessThan(normal.sirenGain);
    expect(normal.sirenGain).toBeLessThan(full.sirenGain);
  });
});

describe('ambience and music', () => {
  it('city ambience changes with the time of day, thins in battle and goes quiet at a siren', () => {
    const day = ambienceLayers('city', 0);
    const night = ambienceLayers('city', 1);
    expect(night.crickets).toBeGreaterThan(day.crickets);
    expect(night.birds).toBeLessThan(day.birds);
    expect(night.traffic).toBeLessThan(day.traffic);
    const battle = ambienceLayers('battle', 0);
    expect(battle.traffic).toBeLessThan(day.traffic);
    expect(battle.crowd).toBeLessThan(day.crowd);
    expect(battle.bells).toBe(0);
    const siren = ambienceLayers('city', 0, true);
    expect(siren).toMatchObject({ crowd: 0, birds: 0, bells: 0 });
    expect(siren.wind).toBe(day.wind);
    expect(Object.values(ambienceLayers('off', 0)).every((v) => v === 0)).toBe(true);
  });

  it('music is calm in Build mode and builds tension with each wave', () => {
    const city = musicLayers('city', 1);
    expect(city.perc + city.tension).toBe(0);
    let last = musicLayers('stage', 0);
    for (const i of [0.25, 0.5, 0.75, 1]) {
      const m = musicLayers('stage', i);
      expect(m.arp).toBeGreaterThanOrEqual(last.arp);
      expect(m.perc).toBeGreaterThanOrEqual(last.perc);
      expect(m.tension).toBeGreaterThanOrEqual(last.tension);
      last = m;
    }
    expect(last.tension).toBeGreaterThan(0.9);
    expect(musicTempo('stage', 1)).toBeGreaterThan(musicTempo('stage', 0));
    expect(musicTempo('city', 0)).toBeLessThan(musicTempo('stage', 0));
    for (const m of ['victory', 'defeat', 'off'] as const) expect(Object.values(musicLayers(m, 1)).every((v) => v === 0)).toBe(true);
  });

  it('the siren is an invented stepped chime: fixed pitches, three of them, short', () => {
    const pitches = new Set(SIREN_NOTES.map((n) => n.hz));
    expect(pitches.size).toBeGreaterThanOrEqual(3); // not a two-tone alternation
    for (const n of SIREN_NOTES) {
      expect(n.hz).toBeGreaterThan(400);
      expect(n.hz).toBeLessThan(900);
    }
    expect(SIREN_SECONDS).toBeLessThan(5);
  });
});

describe('callouts', () => {
  it('one at a time, most important first, with a gap; stale ones are dropped', () => {
    const q = new CalloutQueue();
    q.push(callout('approach', { dir: 'n', s: 8 }, 0));
    q.push(callout('shield_low', {}, 0));
    q.push(callout('approach', { dir: 'n', s: 8 }, 0)); // duplicate
    expect(q.size).toBe(2);
    expect(q.next(0)!.kind).toBe('shield_low');
    expect(q.next(1)).toBeNull(); // inside the gap
    // By the end of the gap the approach callout (max 1.5 s old) is stale: never say an old time.
    expect(q.next(CALLOUT_GAP)).toBeNull();
    expect(q.size).toBe(0);
  });

  it('a time said late is counted down by the wait', () => {
    const q = new CalloutQueue();
    q.push(callout('approach', { dir: 'e', s: 10 }, 0));
    expect(q.next(1.2)!.params.s).toBe(8);
  });

  it('"about N seconds" is never more than the truth (every threat of stages 1 to 5, no one firing)', async () => {
    const c = await loadRealContent();
    const { spawnRadius, baseRadius } = c.world;
    for (const id of c.world.stages) {
      const st = c.stages[id];
      const s = new StageSim(c, st, st.loadout.map((l) => ({ ...l, level: 1 })), seededRng(4), 100000);
      // Each threat's spawn time and the time its callout would promise (from its own speed).
      const born = new Map<number, { at: number; said: number }>();
      for (let t = 0; t < 900 && s.status === 'running'; t += 1 / 60) {
        s.update(1 / 60);
        s.events = [];
        for (const q of s.threats) {
          // Wave spawns only (the boss drops its small threats much closer; those aren't called out).
          if (born.has(q.id) || Math.hypot(q.x, q.y) < spawnRadius - Math.hypot(q.vx, q.vy) / 60 - 1) continue;
          born.set(q.id, { at: s.time - 1 / 60, said: secondsToCity(spawnRadius, baseRadius, q.def.radius, Math.hypot(q.vx, q.vy)) });
        }
      }
      let slack = Infinity;
      const kinds = new Set<string>();
      for (const tr of s.tracks.values()) {
        const b = born.get(tr.uid);
        if (!b || tr.end !== 'base') continue;
        kinds.add(tr.threatId);
        const took = tr.endAt! - b.at;
        expect(took, `${id} ${tr.threatId}`).toBeGreaterThanOrEqual(b.said);
        slack = Math.min(slack, took - b.said);
      }
      expect(slack, id).toBeLessThan(3); // and close enough to be useful
      // Every kind of wave threat in the stage was checked.
      const waveKinds = new Set(st.waves.flatMap((w) => w.spawns.map((sp) => sp.threat)));
      expect([...kinds].sort(), id).toEqual([...waveKinds].sort());
    }
  });

  it('every callout has text in both languages', async () => {
    const en = (await readPublicJson('i18n/en.json')) as Record<string, string>;
    const ar = (await readPublicJson('i18n/ar.json')) as Record<string, string>;
    const kinds: CalloutKind[] = ['approach', 'many', 'boss', 'last_wave', 'shield_low', 'too_late'];
    for (const k of kinds) {
      expect(en[`callout.${k}`], k).toBeTruthy();
      expect(ar[`callout.${k}`], k).toBeTruthy();
    }
  });
});

describe('haptics and settings', () => {
  it('light vibration; Soft keeps everything light except the win', () => {
    for (const e of ['launch', 'salvo', 'impact', 'absorbed', 'lose'] as const) expect(hapticFor(e, 'soft')).toBe('light');
    expect(hapticFor('impact', 'normal')).toBe('medium');
    expect(hapticFor('impact', 'full')).toBe('heavy');
    const h = new NullHapticsService();
    h.setEnabled(false);
    h.pulse('impact');
    expect(h.pulses).toEqual([]);
  });

  it('sound settings: four volumes, intensity, callouts, subtitles, vibration, clear mix', async () => {
    const p = await Profile.load(new MemorySave(), 'en');
    expect(p.settings).toMatchObject({ voiceVolume: 0.8, ambienceVolume: 0.5, audioIntensity: 'soft', callouts: true, subtitles: true, haptics: true, clearMix: false });
    p.updateSettings({ voiceVolume: 3, ambienceVolume: -2, audioIntensity: 'loud' as never });
    expect(p.settings).toMatchObject({ voiceVolume: 1, ambienceVolume: 0, audioIntensity: 'soft' });
  });
});

describe('battle sound (StageAudio)', () => {
  async function setup(settings: Partial<typeof DEFAULT_SETTINGS> = {}) {
    const c = await loadRealContent();
    const st = c.stages.w1_s1;
    const sim = new StageSim(c, st, st.loadout.map((l) => ({ ...l, level: 1 })), seededRng(2), 100000);
    const audio = new NullAudioService();
    const haptics = new NullHapticsService();
    const subtitles: string[] = [];
    const ctx = {
      content: c,
      profile: { settings: { ...DEFAULT_SETTINGS, ...settings } },
      world3d: { battle: { fx: 0, fy: 0, zoom: 1 }, battleUpAngle: -Math.PI / 2 },
      services: { audio, haptics, loc: { language: 'en', t: (k: string, p: Record<string, unknown> = {}) => `${k}${JSON.stringify(p)}` } },
    };
    const hud = { showSubtitle: (text: string) => subtitles.push(text) };
    const sa = new StageAudio(ctx as never, sim, st, () => hud as never);
    const run = (seconds: number) => {
      for (let i = 0; i < seconds * 60 && sim.status === 'running'; i++) {
        sim.update(1 / 60);
        for (const e of sim.events) sa.onEvent(e);
        sim.events = [];
        sa.update(1 / 60, false, false, null);
      }
    };
    return { c, sim, audio, haptics, subtitles, sa, run };
  }

  it('first wave: siren, radar pings from the threat side, and a callout with direction and time', async () => {
    const { audio, subtitles, run, c } = await setup();
    expect(audio.music).toBe('stage');
    expect(audio.ambience).toBe('battle');
    run(c.stages.w1_s1.waves[0].delaySeconds + 2.5);
    expect(audio.sirens).toBe(1);
    const pings = audio.played.filter((p) => p.sfx === 'ping');
    expect(pings.length).toBeGreaterThan(0);
    expect(Math.hypot(pings[0].at!.x, pings[0].at!.y)).toBeCloseTo(c.world.spawnRadius, 6);
    expect(audio.said.length).toBeGreaterThan(0);
    expect(audio.said[0]).toMatch(/^callout\.(approach|many)/);
    expect(subtitles).toEqual(audio.said);
    expect(audio.listener).toMatchObject({ x: 0, y: 0, radius: c.world.viewRadius });
    expect(audio.threats.length).toBeGreaterThan(0);
  });

  it('positional effects and haptics for launches and impacts; callouts can be turned off', async () => {
    const { sim, audio, haptics, run, sa } = await setup({ callouts: false });
    // Wait for a threat some launcher can engage, then fire at it.
    let shot: { d: (typeof sim.defenses)[number] } | null = null;
    for (let i = 0; i < 120 && !shot; i++) {
      run(0.5);
      for (const t of sim.threats) {
        const best = sim.bestSolution(t);
        if (best?.ready && sim.fireAtThreat(t.id, { defenseUid: best.defenseUid })) {
          shot = { d: sim.defenses.find((q) => q.uid === best.defenseUid)! };
          break;
        }
      }
    }
    expect(shot).not.toBeNull();
    run(0.1);
    const launch = audio.played.find((p) => p.sfx === 'launch_heavy' || p.sfx === 'launch_light');
    expect(launch?.at).toMatchObject({ x: shot!.d.x, y: shot!.d.y });
    expect(haptics.pulses).toContain('launch');
    run(120);
    expect(audio.played.some((p) => p.sfx === 'thud' && p.at)).toBe(true);
    expect(haptics.pulses).toContain('impact');
    expect(audio.said).toEqual([]);
    expect(sa.said).toBe(0);
    sa.end(true);
    expect(audio.music).toBe('victory');
    expect(audio.threats).toEqual([]);
  });

  it('a wave from several directions gets a radar ping from each, a moment apart', async () => {
    vi.useFakeTimers();
    try {
      const { c, audio, sa } = await setup();
      const lanes = ['north', 'east', 'southwest'];
      // A wave with three directions (the stage data only matters for this event).
      (sa as unknown as { stage: { waves: unknown[] } }).stage = {
        ...c.stages.w1_s1,
        waves: [{ delaySeconds: 1, spawns: lanes.map((lane) => ({ threat: 'fast_rocket', lane, count: 1, intervalSeconds: 1 })) }],
      } as never;
      sa.onEvent({ type: 'wave_started', wave: 1 });
      vi.advanceTimersByTime(lanes.length * PING_SPACING_MS);
      const pings = audio.played.filter((p) => p.sfx === 'ping');
      expect(pings).toHaveLength(lanes.length);
      expect(new Set(pings.map((p) => `${Math.round(p.at!.x)},${Math.round(p.at!.y)}`)).size).toBe(lanes.length);
      // Spaced wider than the audio service's per-sound gap, so none is merged away.
      expect(PING_SPACING_MS / 1000).toBeGreaterThan(0.12);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a margin alert when the selected threat turns red with nothing on its way', async () => {
    const { audio, sa } = await setup();
    sa.update(0.1, false, false, { id: 7, color: 'yellow', covered: false });
    sa.update(0.1, false, false, { id: 7, color: 'red', covered: false });
    expect(audio.played.filter((p) => p.sfx === 'alert')).toHaveLength(1);
    // Not when an interceptor is already flying at it, nor when the selection changes.
    sa.update(0.1, false, false, { id: 8, color: 'yellow', covered: false });
    sa.update(0.1, false, false, { id: 8, color: 'red', covered: true });
    sa.update(0.1, false, false, { id: 9, color: 'red', covered: false });
    expect(audio.played.filter((p) => p.sfx === 'alert')).toHaveLength(1);
  });
});
