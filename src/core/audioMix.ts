// Audio design rules (project spec, section 10 "Audio Design"), as pure functions.
//
// The Web Audio service (services/AudioService.ts) only turns these numbers into sound, so the
// rules can be unit-tested without a sound card: where a sound comes from, how loud it is with
// distance, the gentle Doppler shift, ducking so warnings and the voice always cut through, the
// ambience mix by time of day, the music layers, the invented siren, callouts and haptics.
//
// Safe sound rules: no screams, crying or distress voices, no real alerts, broadcasts or radio.
// The siren is an invented stepped chime, not a copy of any real alarm.

export type AudioChannel = 'music' | 'sfx' | 'voice' | 'ambience';
export const AUDIO_CHANNELS: AudioChannel[] = ['music', 'sfx', 'voice', 'ambience'];

/** Realistic Audio Intensity setting. Soft is the default for children. */
export type AudioIntensity = 'soft' | 'normal' | 'full';
export const AUDIO_INTENSITIES: AudioIntensity[] = ['soft', 'normal', 'full'];

export interface IntensityProfile {
  /** Low-shelf gain on effects (dB): Soft takes the bass out of blasts. */
  bassDb: number;
  /** Volume of sharp sounds (launches, bursts, impacts). */
  blastGain: number;
  /** Low-pass on sharp sounds (Hz): Soft rounds off the crack of a burst. */
  blastLowpass: number;
  /** Siren volume. */
  sirenGain: number;
}

export const INTENSITY: Record<AudioIntensity, IntensityProfile> = {
  soft: { bassDb: -10, blastGain: 0.5, blastLowpass: 2000, sirenGain: 0.35 },
  normal: { bassDb: -4, blastGain: 0.78, blastLowpass: 4800, sirenGain: 0.65 },
  full: { bassDb: 0, blastGain: 1, blastLowpass: 12000, sirenGain: 0.95 },
};

// ---------- 3D positional sound ----------

/** Where the player "listens" from: the battle view's centre, its screen-up direction and size. */
export interface Listener {
  x: number;
  y: number;
  /** Map angle (radians; 0 = east, π/2 = south) that points to the top of the screen. */
  upAngle: number;
  /** Radius of the area on screen (map units). */
  radius: number;
}

export interface SpatialMix {
  /** Stereo position, -1 (left) .. 1 (right). */
  pan: number;
  /** Volume factor from distance. */
  gain: number;
  /** Low-pass frequency (Hz): far and off-screen sounds are muffled. */
  lowpass: number;
}

/** Off-screen sounds never fall below this volume, so threats are always heard from their side. */
export const OFFSCREEN_FLOOR = 0.14;
const OPEN_LOWPASS = 18000;
const FAR_LOWPASS = 1100;

/** Pan, distance volume and muffling for a sound at a map point. */
export function spatialize(src: { x: number; y: number }, l: Listener): SpatialMix {
  const dx = src.x - l.x, dy = src.y - l.y;
  const dist = Math.hypot(dx, dy);
  const d = dist / Math.max(1, l.radius);
  // Angle from screen-up; screen-right is a quarter turn clockwise (map y points south).
  const rel = Math.atan2(dy, dx) - l.upAngle;
  // Sounds near the middle are centred; at the edge and beyond they come fully from their side.
  const spread = Math.min(1, d / 0.6);
  const pan = clamp(Math.sin(rel) * spread * 0.9, -1, 1);
  let gain: number;
  let lowpass: number;
  if (d <= 1) {
    gain = 1 - 0.35 * d;
    lowpass = OPEN_LOWPASS;
  } else {
    gain = Math.max(OFFSCREEN_FLOOR, 0.65 * Math.exp(-(d - 1) * 1.6));
    lowpass = Math.max(FAR_LOWPASS, OPEN_LOWPASS * Math.exp(-(d - 1) * 2.8));
  }
  return { pan, gain, lowpass };
}

/** Speed of sound in map units per second (a gameplay value, chosen for a gentle effect). */
export const SOUND_SPEED = 1500;
/** Doppler shift is kept within ±6 %: noticeable on fast rockets, never cartoonish. */
export const DOPPLER_LIMIT = 0.06;

/** Pitch factor for a moving source: above 1 while it approaches the listener, below 1 as it leaves. */
export function doppler(src: { x: number; y: number; vx: number; vy: number }, l: { x: number; y: number }): number {
  const dx = l.x - src.x, dy = l.y - src.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return 1;
  const approach = (src.vx * dx + src.vy * dy) / dist;
  return clamp(1 + approach / SOUND_SPEED, 1 - DOPPLER_LIMIT, 1 + DOPPLER_LIMIT);
}

// ---------- dynamic mixing ----------

export interface DuckState {
  /** A voice callout is playing. */
  voice: boolean;
  /** A warning cue (margin alert, shield low) is playing. */
  alert: boolean;
  /** The siren is sounding. */
  siren: boolean;
}

/**
 * Channel multipliers for automatic ducking: warnings and the voice always cut through, and
 * explosions never drown out the voice. `clearMix` is the hearing-friendly option: quieter music
 * and ambience, so cues and speech stand out.
 */
export function duckLevels(s: DuckState, clearMix = false): Record<AudioChannel, number> {
  const out: Record<AudioChannel, number> = { music: 1, sfx: 1, voice: 1, ambience: 1 };
  if (s.voice) { out.music *= 0.4; out.ambience *= 0.35; out.sfx *= 0.55; }
  if (s.alert) { out.music *= 0.55; out.ambience *= 0.55; out.sfx *= 0.85; }
  if (s.siren) { out.music *= 0.7; out.ambience *= 0.3; }
  if (clearMix) { out.music *= 0.45; out.ambience *= 0.35; out.sfx *= 0.85; }
  return out;
}

// ---------- city ambience ----------

export type AmbienceContext = 'menu' | 'city' | 'battle' | 'off';

export interface AmbienceLayers {
  wind: number;
  traffic: number;
  crowd: number;
  birds: number;
  crickets: number;
  /** Chance per second of a soft, generic distant bell (day, outside battles). */
  bells: number;
}

const QUIET: AmbienceLayers = { wind: 0, traffic: 0, crowd: 0, birds: 0, crickets: 0, bells: 0 };
const DAY: AmbienceLayers = { wind: 0.2, traffic: 0.5, crowd: 0.35, birds: 0.55, crickets: 0, bells: 0.03 };
const NIGHT: AmbienceLayers = { wind: 0.28, traffic: 0.18, crowd: 0.06, birds: 0.04, crickets: 0.45, bells: 0 };
/** During a battle the city thins out: fewer cars, people indoors, birds quiet. */
const BATTLE: AmbienceLayers = { wind: 0.38, traffic: 0.2, crowd: 0.08, birds: 0.12, crickets: 0, bells: 0 };

/** Ambience layer levels by place, time of day (night 0..1) and whether the siren is sounding. */
export function ambienceLayers(context: AmbienceContext, night: number, siren = false): AmbienceLayers {
  if (context === 'off') return { ...QUIET };
  const n = clamp(night, 0, 1);
  const base = context === 'battle' ? BATTLE : lerpLayers(DAY, NIGHT, n);
  if (!siren) return base;
  // The city goes quiet when a siren starts; only the wind stays.
  return { wind: base.wind, traffic: base.traffic * 0.25, crowd: 0, birds: 0, crickets: base.crickets * 0.3, bells: 0 };
}

function lerpLayers(a: AmbienceLayers, b: AmbienceLayers, k: number): AmbienceLayers {
  const out = { ...a };
  for (const key of Object.keys(a) as (keyof AmbienceLayers)[]) out[key] = a[key] + (b[key] - a[key]) * k;
  return out;
}

// ---------- adaptive music ----------

export type MusicMode = 'menu' | 'city' | 'stage' | 'victory' | 'defeat' | 'off';

/** Levels of the layered music stems. */
export interface MusicLayers {
  pad: number;
  bass: number;
  arp: number;
  perc: number;
  tension: number;
}

const SILENT_MUSIC: MusicLayers = { pad: 0, bass: 0, arp: 0, perc: 0, tension: 0 };

/**
 * Stem levels: calm in the menu and in Build mode, building tension with each wave in a stage
 * (`intensity` 0..1). Victory and defeat play a short theme instead (the stems fade out).
 */
export function musicLayers(mode: MusicMode, intensity: number): MusicLayers {
  const i = clamp(intensity, 0, 1);
  switch (mode) {
    case 'menu': return { pad: 0.9, bass: 0.5, arp: 0.45, perc: 0, tension: 0 };
    case 'city': return { pad: 1, bass: 0.35, arp: 0.3, perc: 0, tension: 0 };
    case 'stage': return { pad: 0.7, bass: 0.8, arp: 0.35 + 0.65 * i, perc: smoothstep(0.25, 0.75, i), tension: smoothstep(0.55, 1, i) };
    default: return { ...SILENT_MUSIC };
  }
}

/** Tempo (beats per minute) for a mode and intensity. */
export function musicTempo(mode: MusicMode, intensity: number): number {
  if (mode === 'city') return 72;
  if (mode === 'stage') return 90 + 26 * clamp(intensity, 0, 1);
  return 78;
}

// ---------- the siren (an invented tone) ----------

/**
 * The warning tone: a soft, stepped three-note chime played twice, with a slow pulse. Real
 * sirens sweep up and down continuously or alternate two pitches; this does neither, so it can
 * never be mistaken for (or copy) a real alert.
 */
export const SIREN_NOTES: { hz: number; seconds: number }[] = [
  { hz: 523.25, seconds: 0.42 }, { hz: 659.25, seconds: 0.42 }, { hz: 587.33, seconds: 0.85 },
  { hz: 523.25, seconds: 0.42 }, { hz: 659.25, seconds: 0.42 }, { hz: 587.33, seconds: 0.95 },
];
export const SIREN_SECONDS = SIREN_NOTES.reduce((n, s) => n + s.seconds, 0);

// ---------- radar and fire-control callouts ----------

/** Lane id (world1.json) to the compass key used in text (dir.*). */
export const LANE_DIR: Record<string, string> = {
  north: 'n', northeast: 'ne', east: 'e', southeast: 'se', south: 's', southwest: 'sw', west: 'w', northwest: 'nw',
};

export type CalloutKind = 'approach' | 'many' | 'boss' | 'last_wave' | 'shield_low' | 'too_late';

export interface Callout {
  kind: CalloutKind;
  /** Text key and parameters (callout.*; direction keys are resolved by the caller). */
  key: string;
  params: Record<string, string | number>;
  /** Higher plays first. */
  priority: number;
  /** Seconds after it was raised before it is dropped unsaid: a late number would be a wrong number. */
  maxAge: number;
  /** Map point it is about (for the radio chirp's direction), if any. */
  at?: { x: number; y: number };
  raisedAt: number;
}

/** Callouts are short and calm, with a gap between them so they never pile up. */
export const CALLOUT_GAP = 2.2;

const PRIORITY: Record<CalloutKind, number> = { shield_low: 5, boss: 4, last_wave: 3, approach: 2, many: 2, too_late: 1 };
const MAX_AGE: Record<CalloutKind, number> = { shield_low: 3, boss: 2.5, last_wave: 2, approach: 1.5, many: 1.5, too_late: 1 };

export function callout(kind: CalloutKind, params: Record<string, string | number>, now: number, at?: { x: number; y: number }): Callout {
  return { kind, key: `callout.${kind}`, params, priority: PRIORITY[kind], maxAge: MAX_AGE[kind], at, raisedAt: now };
}

/**
 * Whole seconds until the first threat of a spawn group reaches the city, from when its wave
 * starts: an honest lower bound. A threat counts as arrived at the city edge plus half its radius
 * (as in StageSim); it can't close the distance faster than its speed, and the result is rounded
 * down (slow time only makes it later). A callout never promises more time than there is.
 */
export function secondsToCity(spawnRadius: number, baseRadius: number, threatRadius: number, speed: number): number {
  return Math.max(1, Math.floor((spawnRadius - baseRadius - threatRadius * 0.5) / Math.max(1, speed)));
}

/** A small queue that says one callout at a time, most important first, and drops stale ones. */
export class CalloutQueue {
  private items: Callout[] = [];
  private lastAt = -Infinity;

  push(c: Callout): void {
    // One of each kind and direction at a time.
    if (this.items.some((q) => q.key === c.key && JSON.stringify(q.params) === JSON.stringify(c.params))) return;
    this.items.push(c);
  }

  /** The callout to say now, or null (still in the gap, or nothing fresh). */
  next(now: number): Callout | null {
    this.items = this.items.filter((c) => now - c.raisedAt <= c.maxAge);
    if (!this.items.length || now - this.lastAt < CALLOUT_GAP) return null;
    this.items.sort((a, b) => b.priority - a.priority || a.raisedAt - b.raisedAt);
    const c = this.items.shift()!;
    this.lastAt = now;
    // A time said late is counted down by the wait, so it stays a lower bound.
    if (typeof c.params.s === 'number') {
      return { ...c, params: { ...c.params, s: Math.max(1, Math.floor(c.params.s - (now - c.raisedAt))) } };
    }
    return c;
  }

  get size(): number {
    return this.items.length;
  }

  clear(): void {
    this.items = [];
  }
}

// ---------- haptics ----------

export type HapticEvent = 'launch' | 'salvo' | 'impact' | 'absorbed' | 'win' | 'lose';
export type HapticStrength = 'light' | 'medium' | 'heavy';

/** Light vibration for launches and impacts (spec); Soft keeps everything light. */
export function hapticFor(event: HapticEvent, intensity: AudioIntensity): HapticStrength | null {
  const soft = intensity === 'soft';
  switch (event) {
    case 'launch': return 'light';
    case 'salvo': return soft ? 'light' : 'medium';
    case 'impact': return soft ? 'light' : intensity === 'full' ? 'heavy' : 'medium';
    case 'absorbed': return 'light';
    case 'win': return 'medium';
    case 'lose': return soft ? 'light' : 'medium';
  }
}

/** Vibration length on devices that only support navigator.vibrate (milliseconds). */
export const HAPTIC_MS: Record<HapticStrength, number> = { light: 12, medium: 24, heavy: 40 };

// ---------- helpers ----------

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
