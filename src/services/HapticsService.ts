// Light vibration for launches and impacts (spec: "adjustable or off").
// On phones it uses the Capacitor Haptics plugin (Android and iOS); in a browser it falls back to
// navigator.vibrate where available (Android Chrome), and does nothing elsewhere.

import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { HAPTIC_MS, hapticFor, type AudioIntensity, type HapticEvent, type HapticStrength } from '../core/audioMix';
import type { IHapticsService } from './interfaces';

/** Vibrations closer together than this are skipped (swarms, salvos). */
const MIN_GAP_MS = 90;

const STYLE: Record<HapticStrength, ImpactStyle> = { light: ImpactStyle.Light, medium: ImpactStyle.Medium, heavy: ImpactStyle.Heavy };

export class HapticsService implements IHapticsService {
  private enabled = true;
  private intensity: AudioIntensity = 'soft';
  private last = 0;
  private readonly native = Capacitor.isNativePlatform();

  setEnabled(on: boolean, intensity: AudioIntensity): void {
    this.enabled = on;
    this.intensity = intensity;
  }

  pulse(event: HapticEvent): void {
    if (!this.enabled) return;
    const strength = hapticFor(event, this.intensity);
    if (!strength) return;
    const now = performance.now();
    if (now - this.last < MIN_GAP_MS) return;
    this.last = now;
    if (this.native) {
      void Haptics.impact({ style: STYLE[strength] }).catch(() => {});
    } else if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(HAPTIC_MS[strength]);
    }
  }
}

/** For tests: records the pulses. */
export class NullHapticsService implements IHapticsService {
  pulses: HapticEvent[] = [];
  enabled = true;
  setEnabled(on: boolean): void { this.enabled = on; }
  pulse(event: HapticEvent): void { if (this.enabled) this.pulses.push(event); }
}
