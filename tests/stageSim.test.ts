import { describe, expect, it } from 'vitest';
import { rewardFor, StageSim, starsFor } from '../src/core/StageSim';
import type { GameContent, InterceptorLevel } from '../src/core/types';
import { humanLikeShooter, loadRealContent, seededRng } from './helpers';

const DT = 1 / 60;

function makeSim(c: GameContent, stageId: string, seed = 1): StageSim {
  const stage = c.stages[stageId];
  return new StageSim(c, stage, stage.loadout.map((l) => ({ ...l, level: 1 })), seededRng(seed));
}

/** Plays like a careful player: aims ahead of the threat closest to the city. */
function autoAim(sim: StageSim): void {
  const launcher = sim.defenses.find((d) => d.uid === sim.selectedUid)!;
  if (launcher.cooldown > 0 || !sim.threats.length) return;
  const s = sim.stats(launcher) as InterceptorLevel;
  const claimed = new Set(sim.interceptors.map((p) => `${Math.round(p.tx)}`));
  // Lead each target (estimate the flight time twice), then shoot the closest one it can hit.
  const lead = (t: (typeof sim.threats)[number]) => {
    let px = t.x;
    let py = t.y;
    for (let i = 0; i < 2; i++) {
      const tFlight = Math.hypot(px - launcher.x, py - launcher.y) / s.projectileSpeed;
      px = t.x + t.vx * tFlight;
      py = t.y + t.vy * tFlight;
    }
    return { px, py };
  };
  const target = [...sim.threats]
    .sort((a, b) => StageSim.distance(a) - StageSim.distance(b))
    .find((t) => sim.isVisible(t) && !claimed.has(`${Math.round(t.x)}`) && sim.coverage(launcher, lead(t).px, lead(t).py) === 'ok');
  if (!target) return;
  const { px, py } = lead(target);
  sim.fireAt(px, py);
}

function run(sim: StageSim, player?: (s: StageSim) => void, maxSeconds = 300): void {
  for (let t = 0; t < maxSeconds && sim.status === 'running'; t += DT) {
    player?.(sim);
    sim.update(DT);
  }
}

describe('StageSim', () => {
  it('an idle player loses stage 1 (threats really hurt)', async () => {
    const sim = makeSim(await loadRealContent(), 'w1_s1');
    run(sim);
    expect(sim.status).toBe('lost');
    expect(sim.events.some((e) => e.type === 'stage_end' && !e.won)).toBe(true);
  });

  it('a careful player wins stage 1 with 3 stars', async () => {
    const c = await loadRealContent();
    for (const seed of [1, 2, 3, 4, 5]) {
      const sim = makeSim(c, 'w1_s1', seed);
      run(sim, autoAim);
      expect(sim.status, `seed ${seed}`).toBe('won');
      expect(starsFor(sim.stage, true, sim.shieldFraction), `seed ${seed}`).toBe(3);
    }
  });

  it('a human-like player (imperfect aim) still wins stage 1', async () => {
    const c = await loadRealContent();
    for (const seed of [1, 2, 3, 4]) {
      const sim = makeSim(c, 'w1_s1', seed);
      const play = humanLikeShooter('long_range_aa', seed);
      let t = 0;
      run(sim, (s) => { play(s, t); t += DT; });
      expect(sim.status, `seed ${seed}`).toBe('won');
    }
  });

  it('refuses to fire while reloading, out of range or into the blind spot', async () => {
    const sim = makeSim(await loadRealContent(), 'w1_s1');
    const d = sim.defenses[0]; // long-range on the north pad, facing north
    expect(d.pad).toBe('n');
    expect(sim.fireAt(d.x, d.y - 300)).toBe(true);
    expect(sim.fireAt(d.x, d.y - 300)).toBe(false);
    expect(sim.events.at(-1)).toMatchObject({ type: 'fire_blocked', reason: 'reloading' });
    d.cooldown = 0;
    expect(sim.fireAt(d.x, d.y - 1500)).toBe(false);
    expect(sim.events.at(-1)).toMatchObject({ type: 'fire_blocked', reason: 'out_of_range' });
    // Too close to the launcher, and behind it (over the city): both are its blind spot.
    expect(sim.fireAt(d.x, d.y - 40)).toBe(false);
    expect(sim.events.at(-1)).toMatchObject({ type: 'fire_blocked', reason: 'blind_spot' });
    expect(sim.fireAt(0, 200)).toBe(false);
    expect(sim.events.at(-1)).toMatchObject({ type: 'fire_blocked', reason: 'blind_spot' });
  });

  it('spawns all waves in order', async () => {
    const sim = makeSim(await loadRealContent(), 'w1_s1');
    run(sim);
    const waves = sim.events.filter((e) => e.type === 'wave_started').map((e) => (e as { wave: number }).wave);
    // Idle player may lose before the last wave; whatever started must be in order.
    expect(waves).toEqual(waves.map((_, i) => i + 1));
  });

  it('computes stars and coins from stage data', async () => {
    const stage = (await loadRealContent()).stages.w1_s1;
    expect(starsFor(stage, false, 1)).toBe(0);
    expect(starsFor(stage, true, 0.5)).toBe(1);
    expect(starsFor(stage, true, 0.7)).toBe(2);
    expect(starsFor(stage, true, 0.95)).toBe(3);
    expect(rewardFor(stage, 3, 999)).toEqual({ stars: 100 + 3 * 30, speed: 0, total: 190 });
    expect(rewardFor(stage, 3, stage.parTimeSeconds!)).toEqual({ stars: 190, speed: 20, total: 210 });
    expect(rewardFor(stage, 0, 1).total).toBe(0);
  });
});
