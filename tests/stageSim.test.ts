import { describe, expect, it } from 'vitest';
import { rewardFor, StageSim, starsFor } from '../src/core/StageSim';
import type { GameContent } from '../src/core/types';
import { humanLikeShooter, loadRealContent, placeThreat, seededRng } from './helpers';

const DT = 1 / 60;

function makeSim(c: GameContent, stageId: string, seed = 1): StageSim {
  const stage = c.stages[stageId];
  return new StageSim(c, stage, stage.loadout.map((l) => ({ ...l, level: 1 })), seededRng(seed));
}

/** Plays like a careful player: engages the threat soonest to hit, only on a green or yellow margin. */
function autoAim(sim: StageSim): void {
  const launcher = sim.defenses.find((d) => d.uid === sim.selectedUid)!;
  if (launcher.cooldown > 0 || !sim.threats.length) return;
  const claimed = new Set(sim.interceptors.map((p) => p.targetId));
  const target = sim.threats
    .filter((t) => sim.isVisible(t) && !claimed.has(t.id))
    .map((t) => ({ t, sol: sim.solution(launcher, t) }))
    .filter((o) => !o.sol.blocked && o.sol.color !== 'red')
    .sort((a, b) => a.sol.timeToImpact - b.sol.timeToImpact)[0];
  if (target) sim.fireAtThreat(target.t.id);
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
    const c = await loadRealContent();
    const sim = makeSim(c, 'w1_s1');
    const d = sim.defenses[0]; // long-range on the north pad, facing north
    expect(d.pad).toBe('n');
    // Empty sky: nothing to target.
    expect(sim.fireAt(d.x, d.y - 300)).toBe(false);
    expect(sim.events.at(-1)).toMatchObject({ type: 'fire_blocked', reason: 'no_target' });
    const near = placeThreat(sim, 'fast_rocket', d.x, d.y - 300, 1);
    expect(sim.fireAt(near.x, near.y)).toBe(true);
    expect(sim.fireAt(near.x, near.y)).toBe(false);
    expect(sim.events.at(-1)).toMatchObject({ type: 'fire_blocked', reason: 'reloading' });
    d.cooldown = 0;
    const far = placeThreat(sim, 'fast_rocket', 0, -(c.world.viewRadius - 5), 1);
    far.x = d.x; far.y = d.y - 1000; // beyond its range (placed directly for the test)
    expect(sim.fireAtThreat(far.id)).toBe(false);
    expect(sim.events.at(-1)).toMatchObject({ type: 'fire_blocked', reason: 'out_of_range' });
    // Too close to the launcher, and behind it (over the city): both are its blind spot.
    const close = placeThreat(sim, 'fast_rocket', d.x + 20, d.y - 30, 1);
    expect(sim.fireAtThreat(close.id)).toBe(false);
    expect(sim.events.at(-1)).toMatchObject({ type: 'fire_blocked', reason: 'blind_spot' });
    const behind = placeThreat(sim, 'fast_rocket', 0, 200, 1);
    expect(sim.fireAtThreat(behind.id)).toBe(false);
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
