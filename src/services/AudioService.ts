// The audio manager (project spec, section 10 "Audio Design"), synthesised with the Web Audio API.
//
// Placeholder sound: every sound is generated in code, so there are no files to license and the
// download stays tiny (docs/AUDIO_LICENSES.md). The rules (positions, Doppler, ducking, ambience,
// music layers, siren, intensity) live in core/audioMix.ts; this file only makes the sound.
// Produced and recorded sounds can replace these later behind the same IAudioService.
//
// Signal flow:
//   effects -> [bass shelf -> compressor] -> sfx volume -> sfx duck --\
//   cues (siren, margin alert)            -> cue volume (never ducked) -+-> limiter -> speakers
//   music stems                           -> music volume -> duck ----|
//   voice (radio chirp; speech is the OS) -> voice volume -> duck ----|
//   ambience layers                       -> ambience volume -> duck -/

import {
  ambienceLayers, AUDIO_CHANNELS, doppler, duckLevels, INTENSITY, musicLayers, musicTempo, SIREN_NOTES, SIREN_SECONDS, spatialize,
  type AmbienceContext, type AmbienceLayers, type AudioChannel, type Listener, type MusicLayers, type MusicMode,
} from '../core/audioMix';
import type { AudioMixSettings, IAudioService, MovingSound, SfxName } from './interfaces';

type Wave = OscillatorType;

/** Minimum gap between two plays of the same sound, so swarms don't become noise. */
const MIN_GAP_SECONDS: Partial<Record<SfxName, number>> = {
  pop: 0.05, sparkle: 0.06, launch_light: 0.05, blocked: 0.25, drop: 0.1, ping: 0.12, alert: 0.6, thud: 0.08,
};
const DEFAULT_GAP = 0.03;
/** Sharp sounds that the intensity setting softens. */
const BLASTS: SfxName[] = ['launch_light', 'launch_heavy', 'pop', 'thud', 'big_sparkle'];
/** Threats heard at once (the nearest to the city). */
const HUM_VOICES = 4;
const HUM_LEVEL: Record<MovingSound['kind'], number> = { rocket: 0.05, drone: 0.03, heavy: 0.06, boss: 0.08 };
/** After the last threat (or the shield) goes quiet, its sound sources are stopped after the fade. */
const HUM_RELEASE_MS = 900;
/** How often the wind and crowd levels wobble (seconds). */
const WOBBLE_SECONDS = 0.5;
/** Smoothing (s) of hum position and pitch between the ~10 updates a second. */
const HUM_SMOOTH = 0.12;
const SHIELD_RELEASE_MS = 1500;

// Chord roots (MIDI) for a gentle I–vi–IV–V loop in C, and a pentatonic scale for melody.
const BAR_ROOTS = [48, 45, 41, 43];
const PENTATONIC = [0, 2, 4, 7, 9];
const ARP_PATTERN = [0, 2, 4, 2, 3, 1, 4, 2];
const STEM_NAMES: (keyof MusicLayers)[] = ['pad', 'bass', 'arp', 'perc', 'tension'];

const midiToHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

interface Bus {
  volume: GainNode;
  duck: GainNode;
}

interface HumVoice {
  id: number | null;
  osc: OscillatorNode;
  noise: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  pan: StereoPannerNode | null;
  lowpass: BiquadFilterNode;
  base: number;
}

export class WebAudioService implements IAudioService {
  private ctx: AudioContext | null = null;
  private buses!: Record<AudioChannel, Bus>;
  private sfxIn!: GainNode;
  private bassShelf!: BiquadFilterNode;
  private cueBus!: GainNode;
  private stems!: Record<keyof MusicLayers, GainNode>;
  private noise!: AudioBuffer;
  private brown!: AudioBuffer;

  private mix: AudioMixSettings = { music: 0.6, sfx: 0.8, voice: 0.8, ambience: 0.5, intensity: 'soft', clearMix: false };
  private mode: MusicMode = 'off';
  private intensity = 0;
  private listener: Listener | null = null;
  private ambience: AmbienceContext = 'off';
  private night = 0;
  private layers: AmbienceLayers = ambienceLayers('off', 0);
  private ambienceNodes: Partial<Record<'wind' | 'traffic' | 'crowd', GainNode>> = {};
  private hums: HumVoice[] = [];
  private shieldHum: { out: GainNode; oscs: OscillatorNode[] } | null = null;
  private shieldWanted = false;
  private shieldOff: ReturnType<typeof setTimeout> | null = null;
  private humRelease: ReturnType<typeof setTimeout> | null = null;
  /** Last value scheduled on each mix param, so the scheduler only writes changes. */
  private targets = new WeakMap<AudioParam, number>();
  private wobbleAt = 0;
  private windWobble = 1;
  private crowdWobble = 1;
  /** The device's speech voices (filled asynchronously; see build). */
  private voices: SpeechSynthesisVoice[] = [];
  private voiceUntil = 0;
  private alertUntil = 0;
  private sirenUntil = 0;
  private lastPlayed = new Map<SfxName, number>();
  private nextStepTime = 0;
  private step = 0;

  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return; // No Web Audio: the game simply stays silent.
      this.build(new Ctor());
      // Save battery and avoid sound when the app goes to the background.
      document.addEventListener('visibilitychange', () => {
        if (!this.ctx) return;
        if (document.hidden) {
          void this.ctx.suspend();
          if ('speechSynthesis' in window) window.speechSynthesis.cancel();
        } else {
          void this.ctx.resume();
        }
      });
    }
    if (this.ctx!.state === 'suspended' && !document.hidden) void this.ctx!.resume();
  }

  private build(ctx: AudioContext): void {
    this.ctx = ctx;
    // A gentle limiter on the output: many bursts at once never clip.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    limiter.connect(ctx.destination);

    const bus = (): Bus => {
      const volume = ctx.createGain();
      const duck = ctx.createGain();
      volume.connect(duck).connect(limiter);
      return { volume, duck };
    };
    this.buses = { music: bus(), sfx: bus(), voice: bus(), ambience: bus() };

    // Effects: bass shelf (intensity) and a compressor, so explosions stay under the voice.
    this.sfxIn = ctx.createGain();
    this.bassShelf = ctx.createBiquadFilter();
    this.bassShelf.type = 'lowshelf';
    this.bassShelf.frequency.value = 220;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.ratio.value = 4;
    comp.attack.value = 0.005;
    comp.release.value = 0.15;
    this.sfxIn.connect(this.bassShelf).connect(comp).connect(this.buses.sfx.volume);

    // Warning cues skip the ducking: they always cut through.
    this.cueBus = ctx.createGain();
    this.cueBus.connect(limiter);

    this.stems = {} as Record<keyof MusicLayers, GainNode>;
    for (const s of STEM_NAMES) {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(this.buses.music.volume);
      this.stems[s] = g;
    }

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const white = this.noise.getChannelData(0);
    for (let i = 0; i < white.length; i++) white[i] = Math.random() * 2 - 1;
    // Brown noise (deeper rumble) for wind and traffic.
    this.brown = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const brown = this.brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < brown.length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      brown[i] = last * 3.5;
    }

    this.buildAmbience();
    this.applyMix();
    if (this.shieldWanted) this.setShieldHum(true);
    // Speech voices load asynchronously in most browsers: ask now (at the first tap, long before the
    // first callout) and keep the list current.
    if ('speechSynthesis' in window) {
      const synth = window.speechSynthesis;
      this.voices = synth.getVoices();
      synth.addEventListener?.('voiceschanged', () => { this.voices = synth.getVoices(); });
    }
    this.nextStepTime = ctx.currentTime + 0.1;
    // One look-ahead scheduler for music, ambience events and ducking: every 50 ms.
    setInterval(() => this.tick(), 50);
  }

  // ---------- settings ----------

  setMix(mix: AudioMixSettings): void {
    this.mix = { ...mix };
    this.applyMix();
  }

  private applyMix(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    // Squared curve: sliders feel more even to the ear than a linear gain.
    for (const c of AUDIO_CHANNELS) this.buses[c].volume.gain.setTargetAtTime(clamp01(this.mix[c]) ** 2, t, 0.05);
    this.cueBus.gain.setTargetAtTime(clamp01(this.mix.sfx) ** 2 * (this.mix.clearMix ? 1.2 : 1), t, 0.05);
    this.bassShelf.gain.setTargetAtTime(INTENSITY[this.mix.intensity].bassDb, t, 0.05);
  }

  setMusic(mode: MusicMode): void {
    if (mode === this.mode) return;
    const was = this.mode;
    this.mode = mode;
    if (mode === 'stage' && was !== 'stage') this.intensity = 0;
    if (mode === 'victory' || mode === 'defeat') this.stinger(mode === 'victory');
  }

  setIntensity(level: number): void {
    this.intensity = clamp01(level);
  }

  setListener(listener: Listener | null): void {
    this.listener = listener;
  }

  setAmbience(context: AmbienceContext, night: number): void {
    this.ambience = context;
    this.night = clamp01(night);
  }

  // ---------- effects ----------

  play(name: SfxName, at?: { x: number; y: number }): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (name === 'win' || name === 'lose') { this.setMusic(name === 'win' ? 'victory' : 'defeat'); return; }
    const cue = name === 'alert';
    // Each sound is silenced only by its own channel: the radio chirp belongs to the voice.
    const volume = name === 'chirp' ? this.mix.voice : this.mix.sfx;
    if (!cue && volume <= 0) return;
    const now = ctx.currentTime;
    const gap = MIN_GAP_SECONDS[name] ?? DEFAULT_GAP;
    if (now - (this.lastPlayed.get(name) ?? -1) < gap) return;
    this.lastPlayed.set(name, now);

    const out = this.placed(cue ? this.cueBus : name === 'chirp' ? this.buses.voice.volume : this.sfxIn, at);
    const prof = INTENSITY[this.mix.intensity];
    // Sharp sounds get the intensity setting's volume and low-pass.
    let dest: AudioNode = out;
    if (BLASTS.includes(name)) {
      const g = ctx.createGain();
      g.gain.value = prof.blastGain;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = prof.blastLowpass;
      g.connect(lp).connect(out);
      dest = g;
    }

    switch (name) {
      case 'click': this.tone(dest, 'sine', 880, 990, 0.06, 0.1); break;
      case 'launch_light':
        // Short bright whoosh of a small interceptor leaving the pad.
        this.sweep(dest, this.noise, 900, 3600, 0.32, 0.22, 'bandpass', 1.2);
        this.noiseBurst(dest, 0.03, 0.08, 5000, 'highpass');
        break;
      case 'launch_heavy':
        // Deeper whoosh with a soft thump.
        this.sweep(dest, this.noise, 420, 2400, 0.6, 0.28, 'bandpass', 0.9);
        this.tone(dest, 'sine', 95, 45, 0.28, 0.22);
        break;
      case 'pop':
        // Mid-air burst: a crack, a short body and a low boom (all softened by the intensity).
        this.noiseBurst(dest, 0.07, 0.28, 3500, 'lowpass');
        this.noiseBurst(dest, 0.35, 0.16, 900, 'lowpass', 0.01, this.brown);
        this.tone(dest, 'sine', 85, 38, 0.32, 0.2);
        break;
      case 'sparkle':
        [1320, 1760, 2093].forEach((f, i) => this.tone(dest, 'triangle', f, f, 0.12, 0.04, i * 0.035));
        break;
      case 'big_sparkle':
        [60, 64, 67, 72, 76, 79, 84].forEach((m, i) => this.tone(dest, 'triangle', midiToHz(m), midiToHz(m), 0.3, 0.07, i * 0.06));
        this.noiseBurst(dest, 0.6, 0.08, 800, 'lowpass', 0, this.brown);
        break;
      case 'thud':
        // The shield takes a hit: a deep, round thud (no crash or debris).
        this.tone(dest, 'sine', 72, 34, 0.5, 0.32);
        this.noiseBurst(dest, 0.4, 0.14, 320, 'lowpass', 0, this.brown);
        break;
      case 'shield':
        this.tone(dest, 'sine', 300, 900, 0.5, 0.1);
        this.tone(dest, 'sine', 450, 1350, 0.5, 0.05);
        break;
      case 'slow': this.tone(dest, 'triangle', 900, 220, 0.8, 0.1); break;
      case 'blocked': this.tone(dest, 'square', 230, 200, 0.08, 0.035); break;
      case 'drop': this.tone(dest, 'triangle', 620, 320, 0.15, 0.06); break;
      case 'wave':
        this.tone(dest, 'sine', 660, 660, 0.15, 0.07);
        this.tone(dest, 'sine', 880, 880, 0.2, 0.07, 0.13);
        break;
      case 'coin':
        this.tone(dest, 'square', 1320, 1320, 0.06, 0.035);
        this.tone(dest, 'square', 1760, 1760, 0.12, 0.035, 0.07);
        break;
      case 'ping':
        // Radar ping with a faint echo.
        this.tone(dest, 'sine', 1450, 1400, 0.55, 0.09);
        this.tone(dest, 'sine', 1450, 1400, 0.45, 0.03, 0.24);
        break;
      case 'alert':
        // Margin alert: two short, clear tones. Ducks everything else for a moment.
        this.tone(dest, 'triangle', 880, 880, 0.12, 0.14);
        this.tone(dest, 'triangle', 1175, 1175, 0.16, 0.14, 0.14);
        this.alertUntil = now + 0.8;
        break;
      case 'chirp':
        // Radio blip before a callout.
        this.tone(dest, 'sine', 1250, 1250, 0.05, 0.08);
        this.tone(dest, 'sine', 1650, 1650, 0.06, 0.07, 0.06);
        this.noiseBurst(dest, 0.08, 0.03, 2200, 'bandpass', 0.02);
        break;
    }
  }

  /** Routes a sound through pan, distance volume and muffling when it has a map position. */
  private placed(out: AudioNode, at?: { x: number; y: number }): AudioNode {
    const ctx = this.ctx!;
    if (!at || !this.listener) return out;
    const s = spatialize(at, this.listener);
    const g = ctx.createGain();
    g.gain.value = s.gain;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = s.lowpass;
    if ('createStereoPanner' in ctx) {
      const p = ctx.createStereoPanner();
      p.pan.value = s.pan;
      g.connect(p).connect(lp).connect(out);
    } else {
      g.connect(lp).connect(out);
    }
    return g;
  }

  siren(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const prof = INTENSITY[this.mix.intensity];
    let t = ctx.currentTime + 0.05;
    const out = ctx.createGain();
    out.gain.value = prof.sirenGain * 0.16;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = this.mix.intensity === 'soft' ? 2200 : 5000;
    // Slow pulse (tremolo), so it reads as a warning without being harsh.
    const trem = ctx.createGain();
    trem.gain.value = 0.8;
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    lfo.frequency.value = 4.5;
    depth.gain.value = 0.2;
    lfo.connect(depth).connect(trem.gain);
    out.connect(trem).connect(lp).connect(this.cueBus);
    for (const n of SIREN_NOTES) {
      this.musicTone(out, 'triangle', n.hz, n.seconds * 0.98, 0.9, t);
      this.musicTone(out, 'sine', n.hz / 2, n.seconds * 0.98, 0.35, t);
      t += n.seconds;
    }
    lfo.start();
    lfo.stop(t + 0.1);
    this.sirenUntil = ctx.currentTime + SIREN_SECONDS + 1.5;
  }

  say(text: string, lang: string, at?: { x: number; y: number }): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.mix.voice <= 0) return;
    this.play('chirp', at);
    const seconds = 0.6 + text.length * 0.065;
    this.voiceUntil = ctx.currentTime + seconds;
    // The device's speech voice, where it has one for the language (placeholder for a recorded voice).
    const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;
    if (!synth) return;
    const code = lang === 'ar' ? 'ar' : 'en';
    if (!this.voices.length) this.voices = synth.getVoices();
    // No voice for the language (or the list hasn't loaded): chirp and subtitle only, never a
    // voice reading the text in the wrong language.
    const voice = this.voices.find((v) => v.lang.toLowerCase().startsWith(code));
    if (!voice) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 1;
    u.pitch = 1;
    u.volume = clamp01(this.mix.voice);
    setTimeout(() => synth.speak(u), 140);
  }

  // ---------- threats in flight ----------

  setThreats(list: MovingSound[]): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!list.length) {
      // Fade out, then stop the voices entirely so nothing runs in menus or on the result screen.
      // Done even while the context is suspended (back from the background): the fade is applied
      // when it resumes, and this silence is never sent again.
      if (this.hums.length && !this.humRelease) {
        for (const h of this.hums) { h.id = null; h.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.15); }
        this.humRelease = setTimeout(() => this.releaseHums(), HUM_RELEASE_MS);
      }
      return;
    }
    if (ctx.state !== 'running') return;
    if (this.humRelease) { clearTimeout(this.humRelease); this.humRelease = null; }
    if (!this.hums.length) this.buildHums();
    const t = ctx.currentTime;
    // The nearest few to the city are heard.
    const chosen = [...list].sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y)).slice(0, HUM_VOICES);
    const free = this.hums.filter((h) => !chosen.some((c) => c.id === h.id));
    for (const h of this.hums) if (!chosen.some((c) => c.id === h.id)) h.id = null;
    for (const s of chosen) {
      let h = this.hums.find((v) => v.id === s.id);
      if (!h) {
        h = free.shift();
        if (!h) continue;
        h.id = s.id;
        this.tuneHum(h, s.kind);
      }
      const l = this.listener ?? { x: 0, y: 0, upAngle: -Math.PI / 2, radius: 600 };
      const sp = spatialize(s, l);
      const rate = doppler(s, l);
      h.gain.gain.setTargetAtTime(HUM_LEVEL[s.kind] * sp.gain, t, HUM_SMOOTH);
      h.pan?.pan.setTargetAtTime(sp.pan, t, HUM_SMOOTH);
      h.lowpass.frequency.setTargetAtTime(sp.lowpass, t, HUM_SMOOTH);
      h.osc.frequency.setTargetAtTime(h.base * rate, t, HUM_SMOOTH);
      h.noise.playbackRate.setTargetAtTime(rate, t, HUM_SMOOTH);
    }
    for (const h of this.hums) if (h.id == null) h.gain.gain.setTargetAtTime(0, t, 0.15);
  }

  /** Stops and disconnects the threat voices (they are rebuilt when threats fly again). */
  private releaseHums(): void {
    this.humRelease = null;
    for (const h of this.hums) {
      h.osc.stop();
      h.noise.stop();
      h.lowpass.disconnect();
    }
    this.hums = [];
  }

  private buildHums(): void {
    const ctx = this.ctx!;
    for (let i = 0; i < HUM_VOICES; i++) {
      const osc = ctx.createOscillator();
      const noise = ctx.createBufferSource();
      noise.buffer = this.noise;
      noise.loop = true;
      const filter = ctx.createBiquadFilter();
      const oscGain = ctx.createGain();
      oscGain.gain.value = 0.35;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const pan = ('createStereoPanner' in ctx) ? ctx.createStereoPanner() : null;
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      osc.connect(oscGain).connect(gain);
      noise.connect(filter).connect(gain);
      if (pan) gain.connect(pan).connect(lowpass);
      else gain.connect(lowpass);
      lowpass.connect(this.sfxIn);
      osc.start();
      noise.start(0, Math.random() * 1.5);
      this.hums.push({ id: null, osc, noise, filter, gain, pan, lowpass, base: 200 });
    }
  }

  /** Each kind of threat has its own sound: a rushing rocket, buzzing drones, a low heavy rumble. */
  private tuneHum(h: HumVoice, kind: MovingSound['kind']): void {
    const t = this.ctx!.currentTime;
    const set = (wave: Wave, base: number, filterType: BiquadFilterType, freq: number, q: number) => {
      h.osc.type = wave;
      h.base = base;
      h.osc.frequency.setValueAtTime(base, t);
      h.filter.type = filterType;
      h.filter.frequency.setValueAtTime(freq, t);
      h.filter.Q.setValueAtTime(q, t);
    };
    if (kind === 'rocket') set('sawtooth', 160, 'bandpass', 1800, 0.8);
    else if (kind === 'drone') set('square', 210, 'bandpass', 900, 3);
    else if (kind === 'heavy') set('triangle', 62, 'lowpass', 380, 0.7);
    else set('triangle', 48, 'lowpass', 260, 0.7);
  }

  setShieldHum(on: boolean): void {
    // Remembered even before sound is unlocked, and applied once it is (see build).
    this.shieldWanted = on;
    const ctx = this.ctx;
    if (!ctx) return;
    if (on) {
      if (this.shieldOff) { clearTimeout(this.shieldOff); this.shieldOff = null; }
      if (!this.shieldHum) {
        const out = ctx.createGain();
        out.gain.value = 0;
        out.connect(this.sfxIn);
        const oscs = ([[110, 0.6], [165, 0.35], [330, 0.12]] as const).map(([f, v]) => {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.frequency.value = f;
          g.gain.value = v;
          o.connect(g).connect(out);
          o.start();
          return o;
        });
        this.shieldHum = { out, oscs };
      }
      this.shieldHum.out.gain.setTargetAtTime(0.05, ctx.currentTime, 0.15);
    } else if (this.shieldHum && !this.shieldOff) {
      // Fade out, then stop the oscillators.
      this.shieldHum.out.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
      const hum = this.shieldHum;
      this.shieldOff = setTimeout(() => {
        this.shieldOff = null;
        for (const o of hum.oscs) o.stop();
        hum.out.disconnect();
        if (this.shieldHum === hum) this.shieldHum = null;
      }, SHIELD_RELEASE_MS);
    }
  }

  // ---------- the scheduler: music, ambience, ducking ----------

  private tick(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;

    // Ducking: voice and warnings cut through; the city goes quiet under the siren.
    const siren = now < this.sirenUntil;
    const duck = duckLevels({ voice: now < this.voiceUntil, alert: now < this.alertUntil, siren }, this.mix.clearMix);
    for (const c of AUDIO_CHANNELS) this.target(this.buses[c].duck.gain, duck[c], now, 0.08);

    // Ambience: levels follow the layers; wind and crowd wobble a little a few times a second.
    this.layers = ambienceLayers(this.ambience, this.night, siren);
    if (now >= this.wobbleAt) {
      this.wobbleAt = now + WOBBLE_SECONDS;
      this.windWobble = 0.8 + Math.random() * 0.4;
      this.crowdWobble = 0.7 + Math.random() * 0.6;
    }
    if (this.ambienceNodes.wind) this.target(this.ambienceNodes.wind.gain, this.layers.wind * 0.5 * this.windWobble, now, 0.6);
    if (this.ambienceNodes.traffic) this.target(this.ambienceNodes.traffic.gain, this.layers.traffic * 0.35, now, 0.8);
    if (this.ambienceNodes.crowd) this.target(this.ambienceNodes.crowd.gain, this.layers.crowd * 0.06 * this.crowdWobble, now, 0.25);
    const dt = 0.05;
    if (Math.random() < this.layers.birds * 0.9 * dt) this.bird();
    if (Math.random() < this.layers.crickets * 2.5 * dt) this.cricket();
    if (Math.random() < this.layers.bells * dt) this.bell();
    if (Math.random() < this.layers.traffic * 0.12 * dt) this.carPass();

    // Music: stems follow the mode and intensity; notes are scheduled 200 ms ahead.
    const layers = musicLayers(this.mode, this.intensity);
    for (const s of STEM_NAMES) this.target(this.stems[s].gain, layers[s], now, 1.2);
    const playing = STEM_NAMES.some((s) => layers[s] > 0) && this.mix.music > 0;
    if (!playing) { this.nextStepTime = now + 0.1; return; }
    if (this.nextStepTime < now) this.nextStepTime = now + 0.05;
    while (this.nextStepTime < now + 0.2) {
      this.playStep(this.step, this.nextStepTime, layers);
      this.nextStepTime += 60 / musicTempo(this.mode, this.intensity) / 2; // eighth notes
      this.step = (this.step + 1) % 32;
    }
  }

  /** Moves a param toward a value, scheduling only when the value changes (tick runs 20 times a second). */
  private target(param: AudioParam, value: number, now: number, timeConstant: number): void {
    if (this.targets.get(param) === value) return;
    this.targets.set(param, value);
    param.setTargetAtTime(value, now, timeConstant);
  }

  private buildAmbience(): void {
    const ctx = this.ctx!;
    const loop = (buf: AudioBuffer, type: BiquadFilterType, freq: number, q = 0.7): GainNode => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(this.buses.ambience.volume);
      src.start(0, Math.random() * 2);
      return g;
    };
    this.ambienceNodes = {
      wind: loop(this.brown, 'lowpass', 520),
      traffic: loop(this.brown, 'lowpass', 260),
      crowd: loop(this.noise, 'bandpass', 750, 0.9),
    };
  }

  private bird(): void {
    const out = this.panned(this.buses.ambience.volume, Math.random() * 1.6 - 0.8);
    const base = 2400 + Math.random() * 1600;
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) this.tone(out, 'sine', base, base * (1.15 + Math.random() * 0.3), 0.07, 0.025, i * 0.11);
  }

  private cricket(): void {
    const out = this.panned(this.buses.ambience.volume, Math.random() * 1.8 - 0.9);
    for (let i = 0; i < 3; i++) this.tone(out, 'sine', 4600, 4600, 0.025, 0.012, i * 0.05);
  }

  /** A soft, generic distant bell (day only, never in battle). */
  private bell(): void {
    const out = this.panned(this.buses.ambience.volume, Math.random() * 1.2 - 0.6);
    const f = [392, 440, 523.25][Math.floor(Math.random() * 3)];
    for (const [k, v] of [[1, 0.03], [2.76, 0.012], [5.4, 0.006]]) this.tone(out, 'sine', f * k, f * k, 2.6, v);
  }

  /** A car passing from one side to the other. */
  private carPass(): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.brown;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.09, t + 0.9);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2);
    let tail: AudioNode = g;
    if ('createStereoPanner' in ctx) {
      const p = ctx.createStereoPanner();
      const dir = Math.random() < 0.5 ? -1 : 1;
      p.pan.setValueAtTime(-0.8 * dir, t);
      p.pan.linearRampToValueAtTime(0.8 * dir, t + 2);
      g.connect(p);
      tail = p;
    }
    src.connect(f).connect(g);
    tail.connect(this.buses.ambience.volume);
    src.start(t, Math.random());
    src.stop(t + 2.1);
  }

  private panned(out: AudioNode, pan: number): AudioNode {
    const ctx = this.ctx!;
    if (!('createStereoPanner' in ctx)) return out;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    p.connect(out);
    return p;
  }

  // ---------- music ----------

  private playStep(step: number, t: number, layers: MusicLayers): void {
    const bar = Math.floor(step / 8);
    const beat = step % 8;
    const root = BAR_ROOTS[bar];
    const s = this.stems;
    // Pad at the start of each bar (minor third on the A-minor bar).
    if (beat === 0 && layers.pad > 0.02) {
      for (const interval of [12, root === 45 ? 15 : 16, 19]) this.musicTone(s.pad, 'sine', midiToHz(root + interval), 1.6, 0.03, t);
    }
    // Bass on beats 1 and 3.
    if ((beat === 0 || beat === 4) && layers.bass > 0.02) this.musicTone(s.bass, 'triangle', midiToHz(root), 0.45, 0.1, t);
    // Melody arpeggio: sparse when calm, every step as the stage gets busy.
    if (layers.arp > 0.02 && (layers.arp > 0.6 || beat % 2 === 0)) {
      const degree = PENTATONIC[ARP_PATTERN[(step + bar) % ARP_PATTERN.length]];
      this.musicTone(s.arp, 'triangle', midiToHz(72 + degree), 0.18, 0.04, t);
    }
    // Light percussion builds with the wave.
    if (layers.perc > 0.02) {
      this.musicNoise(s.perc, 0.03, 0.03, t);
      if (beat === 0 || beat === 4) this.musicTone(s.perc, 'sine', 110, 0.15, 0.1, t, 50);
    }
    // Tension: a low pulsing ostinato and a held fifth.
    if (layers.tension > 0.02) {
      this.musicTone(s.tension, 'triangle', midiToHz(root - 12), 0.12, 0.06, t);
      if (beat === 0) this.musicTone(s.tension, 'sine', midiToHz(root + 19), 1.5, 0.02, t);
    }
  }

  /** A short victory theme, or a gentle one after a loss, on the music channel. */
  private stinger(won: boolean): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const out = this.buses.music.volume;
    const t = ctx.currentTime + 0.05;
    if (won) {
      [72, 76, 79, 84].forEach((m, i) => this.musicTone(out, 'triangle', midiToHz(m), i === 3 ? 0.9 : 0.22, 0.12, t + i * 0.13));
      [60, 64, 67].forEach((m) => this.musicTone(out, 'sine', midiToHz(m), 1.4, 0.05, t + 0.39));
    } else {
      [67, 64, 62, 60].forEach((m, i) => this.musicTone(out, 'sine', midiToHz(m), 0.5, 0.08, t + i * 0.24));
      this.musicTone(out, 'sine', midiToHz(48), 1.6, 0.05, t + 0.72);
    }
  }

  // ---------- synthesis helpers ----------

  private tone(out: AudioNode, wave: Wave, from: number, to: number, dur: number, vol: number, delay = 0): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(from, t);
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private noiseBurst(out: AudioNode, dur: number, vol: number, freq: number, type: BiquadFilterType, delay = 0, buf = this.noise): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(g).connect(out);
    src.start(t, Math.random() * 1.2);
    src.stop(t + dur + 0.02);
  }

  /** Filtered noise whose band sweeps (a whoosh). */
  private sweep(out: AudioNode, buf: AudioBuffer, from: number, to: number, dur: number, vol: number, type: BiquadFilterType, q: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * 1.2);
    src.stop(t + dur + 0.02);
  }

  private musicTone(out: AudioNode, wave: Wave, freq: number, dur: number, vol: number, t: number, slideTo?: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private musicNoise(out: AudioNode, dur: number, vol: number, t: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 7000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * 1.2);
    src.stop(t + dur + 0.02);
  }
}

/** Silent implementation for tests and devices without Web Audio; records what was asked. */
export class NullAudioService implements IAudioService {
  played: { sfx: SfxName; at?: { x: number; y: number } }[] = [];
  music: MusicMode = 'off';
  ambience: AmbienceContext = 'off';
  said: string[] = [];
  sirens = 0;
  shieldHum = false;
  mix: AudioMixSettings | null = null;
  listener: Listener | null = null;
  threats: MovingSound[] = [];
  play(sfx: SfxName, at?: { x: number; y: number }): void { this.played.push({ sfx, at }); }
  setMusic(mode: MusicMode): void { this.music = mode; }
  setIntensity(_level: number): void {}
  setMix(mix: AudioMixSettings): void { this.mix = mix; }
  setListener(l: Listener | null): void { this.listener = l; }
  setThreats(list: MovingSound[]): void { this.threats = list; }
  setAmbience(context: AmbienceContext, _night: number): void { this.ambience = context; }
  siren(): void { this.sirens++; }
  setShieldHum(on: boolean): void { this.shieldHum = on; }
  say(text: string): void { this.said.push(text); }
  unlock(): void {}
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
}
