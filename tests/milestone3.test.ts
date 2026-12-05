import { describe, expect, it } from 'vitest';
import { StageSim } from '../src/core/StageSim';
import type { GameContent, InterceptorLevel, ShieldLevel, SpawnGroup, StageDef } from '../src/core/types';
import { humanLikeMover, humanLikeShooter, loadRealContent, placeThreat, seededRng } from './helpers';

const DT = 1 / 60;

function customStage(c: GameContent, spawns: SpawnGroup[], loadout = c.stages.dev_all.loadout): StageDef {
  return { ...c.stages.dev_all, stageId: 'test', loadout, waves: [{ delaySeconds: 0, spawns }] };
}

const one = (threat: string, count = 1, intervalSeconds = 1): SpawnGroup => ({ threat, count, intervalSeconds, lane: 'north' });

function sim(c: GameContent, stage: StageDef, seed = 1): StageSim {
  return new StageSim(c, stage, stage.loadout.map((l) => ({ ...l, level: 1 })), seededRng(seed));
}

function step(s: StageSim, seconds: number, each?: (s: StageSim, t: number) => void): void {
  for (let t = 0; t < seconds && s.status === 'running'; t += DT) {
    each?.(s, t);
    s.update(DT);
  }
}

describe('Energy Shield', () => {
  it('absorbs a Heavy Shell hit, then needs to recharge', async () => {
    const c = await loadRealContent();
    // Two shells far apart, so the stage is still running after the first impact.
    const stage = customStage(c, [one('heavy_shell', 2, 15)]);
    const withShield = sim(c, stage);
    const shieldDef = withShield.defenses.find((d) => d.def.kind === 'shield')!;
    const lvl = withShield.stats(shieldDef) as ShieldLevel;
    let used = false;
    let cooldownSeen = false;
    step(withShield, 120, (s) => {
      const t = s.threats[0];
      if (!used && t && StageSim.distance(t) < c.world.baseRadius + 120) used = s.activateShield(shieldDef);
      if (shieldDef.cooldown > 0) {
        cooldownSeen = true;
        expect(s.activateShield(shieldDef)).toBe(false);
      }
    });
    const without = sim(c, stage);
    step(without, 120);

    const heavy = c.threats.heavy_shell.damage;
    expect(without.maxShield - without.shield).toBe(heavy * 2);
    expect(withShield.maxShield - withShield.shield).toBe(heavy * 2 - Math.min(lvl.absorb, heavy));
    expect(cooldownSeen).toBe(true);
  });
});

describe('Slow Time', () => {
  it('slows threats but not the player, then goes on cooldown', async () => {
    const c = await loadRealContent();
    const stage = customStage(c, [one('heavy_shell')]);
    const normal = sim(c, stage);
    const slowed = sim(c, stage);
    step(normal, 0.05);
    step(slowed, 0.05);
    const y0 = slowed.threats[0].y;
    expect(slowed.useAbility('slow_time')).toBe(true);
    expect(slowed.events.some((e) => e.type === 'ability_used')).toBe(true);
    step(normal, 2);
    step(slowed, 2);
    const scale = c.abilities.slow_time.threatTimeScale;
    expect(slowed.threats[0].y - y0).toBeCloseTo((normal.threats[0].y - y0) * scale, 0);

    // Launchers reload at normal speed during slow time.
    const launcher = slowed.defenses.find((d) => d.def.defenseId === 'short_range_aa')!;
    slowed.select(launcher.uid);
    const near = placeThreat(slowed, 'drone_swarm', launcher.x * 1.5, launcher.y * 1.5);
    expect(slowed.fireAtThreat(near.id)).toBe(true);
    step(slowed, (slowed.stats(launcher) as InterceptorLevel).reloadSeconds + 0.05);
    expect(launcher.cooldown).toBe(0);

    step(slowed, c.abilities.slow_time.durationSeconds);
    expect(slowed.useAbility('slow_time')).toBe(false);
    expect(slowed.abilities[0].cooldown).toBeGreaterThan(0);
  });
});

describe('Drone Swarm', () => {
  it('spawns as a cluster around one point', async () => {
    const c = await loadRealContent();
    const s = sim(c, customStage(c, [one('drone_swarm', 10, 0)]));
    step(s, 0.02);
    expect(s.threats).toHaveLength(10);
    const xs = s.threats.map((t) => t.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(c.threats.drone_swarm.spread!);
  });
});

describe('Heavy Shell armour', () => {
  it('shrugs off weak hits but not strong ones', async () => {
    const c = await loadRealContent();
    const short = c.defenses.short_range_aa.levels[0] as InterceptorLevel;
    const long = c.defenses.long_range_aa.levels[0] as InterceptorLevel;
    const armor = c.threats.heavy_shell.armor!;
    const hitsShort = Math.ceil(c.threats.heavy_shell.hp / Math.max(1, short.damage - armor));
    const hitsLong = Math.ceil(c.threats.heavy_shell.hp / Math.max(1, long.damage - armor));
    expect(hitsLong).toBeGreaterThanOrEqual(4); // still needs repeated hits
    expect(hitsShort).toBeGreaterThan(hitsLong * 5); // rapid fire is the wrong tool
  });
});

/** Average shield left over a few seeds when one human-like player uses only `defenseId`. */
function shieldLeft(c: GameContent, spawns: SpawnGroup[], defenseId: string): number {
  let total = 0;
  for (const seed of [1, 2, 3, 4]) {
    const stage = customStage(c, spawns, [{ defenseId, pad: 'n' }]);
    const s = sim(c, stage, seed);
    const play = humanLikeShooter(defenseId, seed);
    step(s, 300, play);
    total += s.shield;
  }
  return total / 4;
}

describe('balance: no single defence is best against every threat', () => {
  it('short-range beats long-range against drone swarms', async () => {
    const c = await loadRealContent();
    const swarms = [one('drone_swarm', 12, 0.3), { ...one('drone_swarm', 12, 0.3), lane: 'east' }];
    expect(shieldLeft(c, swarms, 'short_range_aa')).toBeGreaterThan(shieldLeft(c, swarms, 'long_range_aa'));
  });

  it('long-range beats short-range against fast rockets', async () => {
    const c = await loadRealContent();
    // Both lanes inside the long-range launcher's firing sector (it stands on the north pad, facing out).
    const rockets = [one('fast_rocket', 8, 1.2), { ...one('fast_rocket', 4, 2), lane: 'northeast' }];
    expect(shieldLeft(c, rockets, 'long_range_aa')).toBeGreaterThan(shieldLeft(c, rockets, 'short_range_aa'));
  });

  it('long-range beats short-range against heavy shells', async () => {
    const c = await loadRealContent();
    const shells = [one('heavy_shell', 3, 6)];
    expect(shieldLeft(c, shells, 'long_range_aa')).toBeGreaterThan(shieldLeft(c, shells, 'short_range_aa'));
  });
});

describe('all-threats test stage', () => {
  it('rewards using every tool over relying on one launcher', async () => {
    const c = await loadRealContent();
    const stage = c.stages.dev_all;
    const avg = (player: (seed: number) => (s: StageSim, t: number) => void) => {
      let total = 0;
      for (const seed of [1, 2, 3, 4]) {
        const s = sim(c, stage, seed);
        step(s, 300, player(seed));
        total += s.shield;
      }
      return total / 4;
    };
    const mixed = avg((seed) => {
      const short = humanLikeShooter('short_range_aa', seed);
      const long = humanLikeShooter('long_range_aa', seed + 50);
      // Moving launchers to the side the threats come from is one of the tools.
      const move = humanLikeMover();
      return (s, t) => {
        move(s, t);
        const shield = s.defenses.find((d) => d.def.kind === 'shield')!;
        if (s.threats.some((q) => q.def.behavior === 'heavy' && StageSim.distance(q) < c.world.baseRadius + 150)) s.activateShield(shield);
        if (s.threats.filter((q) => s.isVisible(q)).length >= 8) s.useAbility('slow_time');
        short(s, t);
        long(s, t);
      };
    });
    const longOnly = avg((seed) => humanLikeShooter('long_range_aa', seed));
    const shortOnly = avg((seed) => humanLikeShooter('short_range_aa', seed));
    // Threats come from every side here, so even good mixed play loses some shield.
    expect(mixed).toBeGreaterThan(40);
    expect(mixed).toBeGreaterThan(longOnly);
    expect(mixed).toBeGreaterThan(shortOnly);
  });
});
