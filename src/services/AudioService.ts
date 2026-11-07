// Placeholder audio, synthesised with the Web Audio API: no sound files, nothing
// to license, tiny download. Sounds are deliberately soft and friendly (pops,
// sparkles, chimes) to match the calm, all-ages tone. Replace with produced
// assets later behind the same IAudioService interface.

import type { IAudioService, MusicMode, SfxName } from './interfaces';

type Wave = OscillatorType;

/** Minimum gap between two plays of the same sound, so swarms don't become noise. */
const MIN_GAP_SECONDS: Partial<Record<SfxName, number>> = { pop: 0.05, sparkle: 0.06, launch_light: 0.05, blocked: 0.25, drop: 0.1 };
const DEFAULT_GAP = 0.03;

// Chord roots (MIDI) for a gentle I–vi–IV–V loop in C, and a pentatonic scale for melody.
const BAR_ROOTS = [48, 45, 41, 43];
const PENTATONIC = [0, 2, 4, 7, 9];
const ARP_PATTERN = [0, 2, 4, 2, 3, 1, 4, 2];

const midiToHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

export class WebAudioService implements IAudioService {
  private ctx: AudioContext | null = null;
  private musicGain!: GainNode;
  private sfxGain!: GainNode;
  private noise!: AudioBuffer;
  private musicVolume = 0.6;
  private sfxVolume = 0.8;
  private mode: MusicMode = 'off';
  private intensity = 0;
  private lastPlayed = new Map<SfxName, number>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextStepTime = 0;
  private step = 0;

  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return; // No Web Audio: the game simply stays silent.
      const ctx = new Ctor();
      this.ctx = ctx;
      this.musicGain = ctx.createGain();
      this.sfxGain = ctx.createGain();
      this.musicGain.connect(ctx.destination);
      this.sfxGain.connect(ctx.destination);
      this.applyVolumes();
      this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      // Save battery and avoid sound when the app goes to the background.
      document.addEventListener('visibilitychange', () => {
        if (!this.ctx) return;
        if (document.hidden) void this.ctx.suspend();
        else void this.ctx.resume();
      });
    }
    if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume();
    this.restartMusic();
  }

  setVolumes(music: number, sfx: number): void {
    this.musicVolume = clamp01(music);
    this.sfxVolume = clamp01(sfx);
    this.applyVolumes();
    if (this.ctx) this.restartMusic();
  }

  setMusic(mode: MusicMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.intensity = 0;
    this.restartMusic();
  }

  setIntensity(level: number): void {
    this.intensity = clamp01(level);
  }

  play(name: SfxName): void {
    const ctx = this.ctx;
    if (!ctx || this.sfxVolume <= 0 || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const gap = MIN_GAP_SECONDS[name] ?? DEFAULT_GAP;
    if (now - (this.lastPlayed.get(name) ?? -1) < gap) return;
    this.lastPlayed.set(name, now);
    const out = this.sfxGain;

    switch (name) {
      case 'click': this.tone(out, 'sine', 880, 990, 0.06, 0.12); break;
      case 'launch_light':
        this.tone(out, 'triangle', 700, 1300, 0.08, 0.07);
        this.noiseBurst(out, 0.05, 0.03, 4000, 'highpass');
        break;
      case 'launch_heavy':
        this.tone(out, 'triangle', 260, 640, 0.25, 0.12);
        this.noiseBurst(out, 0.2, 0.05, 1200, 'bandpass');
        break;
      case 'pop':
        this.noiseBurst(out, 0.12, 0.12, 1800, 'lowpass');
        this.tone(out, 'sine', 520, 220, 0.1, 0.1);
        break;
      case 'sparkle':
        [1320, 1760, 2093].forEach((f, i) => this.tone(out, 'triangle', f, f, 0.12, 0.05, i * 0.035));
        break;
      case 'big_sparkle':
        [60, 64, 67, 72, 76, 79, 84].forEach((m, i) => this.tone(out, 'triangle', midiToHz(m), midiToHz(m), 0.3, 0.08, i * 0.06));
        this.noiseBurst(out, 0.5, 0.05, 6000, 'highpass');
        break;
      case 'thud':
        this.tone(out, 'sine', 150, 55, 0.3, 0.3);
        this.noiseBurst(out, 0.2, 0.12, 400, 'lowpass');
        break;
      case 'shield':
        this.tone(out, 'sine', 300, 900, 0.5, 0.12);
        this.tone(out, 'sine', 450, 1350, 0.5, 0.06);
        break;
      case 'slow': this.tone(out, 'triangle', 900, 220, 0.8, 0.12); break;
      case 'blocked': this.tone(out, 'square', 230, 200, 0.08, 0.04); break;
      case 'drop': this.tone(out, 'triangle', 620, 320, 0.15, 0.07); break;
      case 'wave':
        this.tone(out, 'sine', 660, 660, 0.15, 0.08);
        this.tone(out, 'sine', 880, 880, 0.2, 0.08, 0.13);
        break;
      case 'win':
        [72, 76, 79, 84].forEach((m, i) => this.tone(out, 'triangle', midiToHz(m), midiToHz(m), i === 3 ? 0.6 : 0.2, 0.12, i * 0.12));
        break;
      case 'lose':
        [67, 64, 60].forEach((m, i) => this.tone(out, 'sine', midiToHz(m), midiToHz(m), 0.35, 0.1, i * 0.2));
        break;
      case 'coin':
        this.tone(out, 'square', 1320, 1320, 0.06, 0.04);
        this.tone(out, 'square', 1760, 1760, 0.12, 0.04, 0.07);
        break;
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

  private noiseBurst(out: AudioNode, dur: number, vol: number, freq: number, type: BiquadFilterType, delay = 0): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(g).connect(out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // Squared curve: sliders feel more even to the ear than a linear gain.
    this.musicGain.gain.setTargetAtTime(this.musicVolume ** 2, t, 0.05);
    this.sfxGain.gain.setTargetAtTime(this.sfxVolume ** 2, t, 0.05);
  }

  // ---------- music ----------

  private restartMusic(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (!this.ctx || this.mode === 'off' || this.musicVolume <= 0) return;
    this.step = 0;
    this.nextStepTime = this.ctx.currentTime + 0.1;
    // Look-ahead scheduler: every 50 ms, schedule notes due in the next 200 ms.
    this.timer = setInterval(() => this.scheduleMusic(), 50);
  }

  private scheduleMusic(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    while (this.nextStepTime < ctx.currentTime + 0.2) {
      this.playStep(this.step, this.nextStepTime);
      const bpm = this.mode === 'menu' ? 78 : 92 + this.intensity * 28;
      this.nextStepTime += 60 / bpm / 2; // eighth notes
      this.step = (this.step + 1) % 32;
    }
  }

  private playStep(step: number, t: number): void {
    const bar = Math.floor(step / 8);
    const beat = step % 8;
    const root = BAR_ROOTS[bar];
    const out = this.musicGain;
    const stage = this.mode === 'stage';
    const busy = stage ? this.intensity : 0;

    // Soft pad at the start of each bar (minor third on the A-minor bar).
    if (beat === 0) {
      for (const interval of [12, root === 45 ? 15 : 16, 19]) {
        this.musicTone(out, 'sine', midiToHz(root + interval), 1.6, 0.03, t);
      }
    }
    // Bass on beats 1 and 3.
    if (beat === 0 || beat === 4) this.musicTone(out, 'triangle', midiToHz(root), 0.45, 0.1, t);
    // Melody arpeggio: sparse in the menu, every step once a stage gets busy.
    const playArp = stage ? busy > 0.35 || beat % 2 === 0 : beat % 2 === 0 && bar % 2 === 0;
    if (playArp) {
      const degree = PENTATONIC[ARP_PATTERN[(step + bar) % ARP_PATTERN.length]];
      this.musicTone(out, 'triangle', midiToHz(72 + degree), 0.18, 0.035 + busy * 0.02, t);
    }
    // Light percussion builds with the wave.
    if (busy > 0.5) this.musicNoise(out, 0.03, 0.015 + busy * 0.015, t);
    if (busy > 0.7 && (beat === 0 || beat === 4)) this.musicTone(out, 'sine', 110, 0.15, 0.08, t, 50);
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
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }
}

/** Silent implementation for tests and devices without Web Audio. */
export class NullAudioService implements IAudioService {
  played: SfxName[] = [];
  music: MusicMode = 'off';
  play(sfx: SfxName): void { this.played.push(sfx); }
  setMusic(mode: MusicMode): void { this.music = mode; }
  setIntensity(_level: number): void {}
  setVolumes(_music: number, _sfx: number): void {}
  unlock(): void {}
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
}
