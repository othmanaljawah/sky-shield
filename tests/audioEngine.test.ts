// The Web Audio engine against a fake AudioContext: hums silenced while sound is suspended, and the
// scheduler writing mix levels only when they change (code review fixes after 0.24.0).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebAudioService } from '../src/services/AudioService';

interface FakeParam { value: number; targets: number[] }

/** A node whose params record every setTargetAtTime; any other method is a no-op. */
function fakeNode(): Record<string, unknown> {
  const params = new Map<string, FakeParam>();
  const param = (): FakeParam => {
    const p: FakeParam = { value: 0, targets: [] };
    return new Proxy(p, {
      get(o, k) {
        if (k === 'setTargetAtTime') return (v: number) => { o.targets.push(v); return o; };
        if (k in o) return o[k as keyof FakeParam];
        return () => o;
      },
    }) as FakeParam;
  };
  const base: Record<string, unknown> = {
    connect: (n: unknown) => n, disconnect() {}, start() {}, stop() {},
    getChannelData: () => new Float32Array(16),
  };
  return new Proxy(base, {
    get(o, k: string) {
      if (k in o) return o[k];
      if (['gain', 'frequency', 'Q', 'pan', 'playbackRate', 'threshold', 'knee', 'ratio', 'attack', 'release', 'detune'].includes(k)) {
        if (!params.has(k)) params.set(k, param());
        return params.get(k);
      }
      return undefined;
    },
    set(o, k: string, v) { o[k] = v; return true; },
  });
}

class FakeContext {
  state: AudioContextState = 'running';
  currentTime = 0;
  sampleRate = 8;
  destination = fakeNode();
  gains: ReturnType<typeof fakeNode>[] = [];
  createGain() { const n = fakeNode(); this.gains.push(n); return n; }
  createOscillator() { return fakeNode(); }
  createBufferSource() { return fakeNode(); }
  createBiquadFilter() { return fakeNode(); }
  createStereoPanner() { return fakeNode(); }
  createDynamicsCompressor() { return fakeNode(); }
  createBuffer() { return fakeNode(); }
  async resume() { this.state = 'running'; }
  async suspend() { this.state = 'suspended'; }
}

let ctx: FakeContext;
const totalTargets = () => ctx.gains.reduce((n, g) => n + (g.gain as FakeParam).targets.length, 0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { AudioContext: function () { ctx = new FakeContext(); return ctx; } });
  vi.stubGlobal('document', { hidden: false, addEventListener() {} });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Web Audio engine', () => {
  it('silences the threat hums even when the silence arrives while sound is suspended', () => {
    const audio = new WebAudioService();
    audio.unlock();
    audio.setThreats([{ id: 1, kind: 'rocket', x: 0, y: -400, vx: 0, vy: 90 }]);
    // StageAudio sends the empty list once; here it arrives while the app is coming back from the background.
    ctx.state = 'suspended';
    const before = ctx.gains.map((g) => (g.gain as FakeParam).targets.length);
    audio.setThreats([]);
    const silenced = ctx.gains.filter((g, i) => (g.gain as FakeParam).targets.length > before[i]);
    expect(silenced.length).toBeGreaterThanOrEqual(4); // every hum voice faded
    for (const g of silenced) expect((g.gain as FakeParam).targets.at(-1)).toBe(0);
  });

  it('the scheduler writes mix levels only when they change', () => {
    const audio = new WebAudioService();
    audio.unlock();
    audio.setAmbience('off', 0);
    vi.advanceTimersByTime(200); // first ticks set every level once
    const settled = totalTargets();
    vi.advanceTimersByTime(1000); // 20 ticks, nothing changes
    expect(totalTargets() - settled).toBe(0);
    audio.setMusic('menu');
    vi.advanceTimersByTime(100);
    expect(totalTargets()).toBeGreaterThan(settled);
  });
});
