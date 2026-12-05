import { describe, expect, it } from 'vitest';
import { validateContent } from '../src/core/content';
import { clampChance, hitChance, marginColor, meetingPoint, rangeFactor, salvoChance, timeToImpact } from '../src/core/intercept';
import { StageSim } from '../src/core/StageSim';
import type { FireControlDef, GameContent, InterceptorLevel, StageDef } from '../src/core/types';
import { loadRealContent, placeThreat, seededRng } from './helpers';

const FC: FireControlDef = {
  marginGreenAbove: 1.5, marginYellowAbove: 0, hitChanceMin: 0.05, hitChanceMax: 0.95,
  rangeFactorAtMaxRange: 0.75, jammingFactor: 1, salvoReloadFactor: 1.6, targetTapRadius: 90,
};

describe('interception maths (section 6A)', () => {
  it('time to impact: distance to the base edge over speed, straight flight', () => {
    // 1000 units north, flying south at 100/s, base edge at 200: 8 s.
    expect(timeToImpact({ x: 0, y: -1000, vx: 0, vy: 100 }, 200)).toBeCloseTo(8, 6);
    expect(timeToImpact({ x: 0, y: -100, vx: 0, vy: 100 }, 200)).toBe(0); // already inside
    expect(timeToImpact({ x: 0, y: -1000, vx: 0, vy: -100 }, 200)).toBe(Infinity); // flying away
    expect(timeToImpact({ x: 0, y: -1000, vx: 100, vy: 0 }, 200)).toBe(Infinity); // passes by
  });

  it('meeting point: where interceptor and threat arrive at the same moment', () => {
    const from = { x: 0, y: 0 };
    const t = { x: 0, y: -1000, vx: 0, vy: 100 };
    // Closing at 400 + 100 after a 0.5 s delay (threat at -950): 950 / 500 = 1.9 s of flight.
    const m = meetingPoint(from, t, 400, 0.5)!;
    expect(m.flightTime).toBeCloseTo(2.4, 6);
    expect(m.y).toBeCloseTo(-1000 + 100 * 2.4, 6);
    // Same point reached by both: threat after flightTime, interceptor after (flightTime - delay).
    expect(Math.hypot(m.x - from.x, m.y - from.y)).toBeCloseTo(400 * (m.flightTime - 0.5), 6);
    // Crossing target: still exact.
    const c = { x: -600, y: -500, vx: 120, vy: 30 };
    const mc = meetingPoint({ x: 100, y: 50 }, c, 500, 0.2)!;
    expect(Math.hypot(mc.x - 100, mc.y - 50)).toBeCloseTo(500 * (mc.flightTime - 0.2), 6);
    expect(mc.x).toBeCloseTo(c.x + c.vx * mc.flightTime, 6);
    // A threat faster than the interceptor and flying away can never be caught.
    expect(meetingPoint(from, { x: 0, y: -500, vx: 0, vy: -300 }, 200, 0)).toBeNull();
  });

  it('margin colours use the data thresholds', () => {
    expect(marginColor(2, FC)).toBe('green');
    expect(marginColor(1.5, FC)).toBe('yellow');
    expect(marginColor(0, FC)).toBe('yellow');
    expect(marginColor(-0.01, FC)).toBe('red');
    expect(marginColor(1, { ...FC, marginGreenAbove: 0.5 })).toBe('green');
  });

  it('hit chance = accuracy x range x maneuver x jamming, clamped to 5..95 %', () => {
    expect(rangeFactor(0, 600, FC)).toBe(1);
    expect(rangeFactor(600, 600, FC)).toBeCloseTo(0.75, 9);
    expect(rangeFactor(300, 600, FC)).toBeCloseTo(0.875, 9);
    const p = hitChance({ accuracy: 0.9, distance: 300, range: 600, maneuver: 0.2, color: 'green' }, FC);
    expect(p).toBeCloseTo(0.9 * 0.875 * 0.8, 9);
    expect(hitChance({ accuracy: 0.9, distance: 300, range: 600, maneuver: 0.2, color: 'green' }, { ...FC, jammingFactor: 0.5 })).toBeCloseTo(p * 0.5, 9);
    expect(hitChance({ accuracy: 1, distance: 0, range: 600, maneuver: 0, color: 'green' }, FC)).toBe(0.95);
    expect(hitChance({ accuracy: 0.05, distance: 600, range: 600, maneuver: 0.5, color: 'yellow' }, FC)).toBe(0.05);
    expect(clampChance(0.5, FC)).toBe(0.5);
  });

  it('a red margin means 0 % (no random rescue)', () => {
    expect(hitChance({ accuracy: 1, distance: 0, range: 600, maneuver: 0, color: 'red' }, FC)).toBe(0);
  });

  it('a salvo of two: 1 - (1 - p)^2', () => {
    expect(salvoChance(0.7, 2)).toBeCloseTo(0.91, 9);
    expect(salvoChance(0.7, 1)).toBeCloseTo(0.7, 9);
    expect(salvoChance(0, 2)).toBe(0);
  });
});

/** A stage with nothing spawning, the w1_s1 launchers, and optional fire-control features. */
function quiet(c: GameContent, fireControl?: StageDef['fireControl'], seed = 1): StageSim {
  const st: StageDef = { ...c.stages.w1_s4, fireControl, waves: [{ delaySeconds: 999, spawns: c.stages.w1_s1.waves[0].spawns }] };
  return new StageSim(c, st, st.loadout.map((l) => ({ ...l, level: 1 })), seededRng(seed));
}

const run = (s: StageSim, seconds: number) => { for (let i = 0; i < seconds * 60; i++) s.update(1 / 60); };

describe('firing in a stage', () => {
  it('shows the same numbers it fires with, and records the shot', async () => {
    const c = await loadRealContent();
    const s = quiet(c);
    const d = s.defenses.find((q) => q.def.defenseId === 'long_range_aa')!;
    const t = placeThreat(s, 'fast_rocket', d.x + 80, d.y - 420);
    const sol = s.solution(d, t);
    expect(sol.possible && sol.ready && !sol.blocked).toBe(true);
    expect(sol.color).toBe('green');
    expect(sol.margin).toBeCloseTo(sol.timeToImpact - sol.flightTime, 9);
    const lvl = s.stats(d) as InterceptorLevel;
    expect(sol.hitChance).toBeCloseTo(hitChance({ accuracy: lvl.accuracy, distance: sol.distance, range: lvl.range, maneuver: 0, color: 'green' }, c.fireControl), 9);
    expect(sol.shotCost).toBe(d.def.shotCost);
    expect(sol.threatValue).toBe(t.def.damage);
    expect(s.fireAtThreat(t.id, { defenseUid: d.uid })).toBe(true);
    expect(s.shots).toHaveLength(1);
    expect(s.shots[0]).toMatchObject({ threatUid: t.id, defenseId: 'long_range_aa', shots: 1, color: 'green', outcome: 'pending' });
    expect(s.shots[0].hitChance).toBeCloseTo(sol.hitChance, 9);
    expect(s.interceptors[0]).toMatchObject({ tx: sol.meetX, ty: sol.meetY, targetId: t.id });
    run(s, sol.flightTime + 0.3);
    expect(['hit', 'missed']).toContain(s.shots[0].outcome);
    expect(s.events.some((e) => e.type === 'shot_resolved' && e.shotId === s.shots[0].shotId)).toBe(true);
  });

  it('hits about as often as the chance it shows (over many shots)', async () => {
    const c = await loadRealContent();
    let hits = 0, chance = 0;
    const N = 300;
    for (let seed = 1; seed <= N; seed++) {
      const s = quiet(c, undefined, seed);
      const d = s.defenses.find((q) => q.def.defenseId === 'long_range_aa')!;
      const t = placeThreat(s, 'fast_rocket', d.x + 100, d.y - 400);
      s.fireAtThreat(t.id, { defenseUid: d.uid });
      chance += s.shots[0].hitChance;
      run(s, 2);
      if (s.shots[0].outcome === 'hit') hits++;
    }
    expect(Math.abs(hits / N - chance / N)).toBeLessThan(0.07);
  });

  it('a red shot never succeeds, and is explained as too late', async () => {
    const c = await loadRealContent();
    for (let seed = 1; seed <= 20; seed++) {
      const s = quiet(c, undefined, seed);
      const d = s.defenses.find((q) => q.def.defenseId === 'long_range_aa')!;
      // A rocket about to reach the city, far on the other side of it from the launcher.
      const t = placeThreat(s, 'fast_rocket', 0, c.world.baseRadius + 40, 400);
      d.x = 0; d.y = -235; d.facing = Math.PI / 2; // facing south over the city, so it can reach
      const sol = s.solution(d, t);
      expect(sol.color).toBe('red');
      expect(sol.hitChance).toBe(0);
      s.fireAtThreat(t.id, { defenseUid: d.uid });
      run(s, 3);
      expect(s.shots[0].hits).toBe(0);
      expect(s.shots[0].outcome).toBe('too_late');
    }
  });

  it('a miss never damages its target', async () => {
    const c = await loadRealContent();
    let misses = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const s = quiet(c, undefined, seed);
      const d = s.defenses.find((q) => q.def.defenseId === 'long_range_aa')!;
      const t = placeThreat(s, 'heavy_shell', d.x, d.y - 450);
      s.fireAtThreat(t.id, { defenseUid: d.uid });
      run(s, 1.5);
      if (s.shots[0].outcome === 'missed') {
        misses++;
        expect(t.hp).toBe(t.def.hp);
      } else {
        expect(t.hp).toBeLessThan(t.def.hp);
      }
    }
    expect(misses).toBeGreaterThan(0);
  });

  it('salvos only where the stage allows them: two interceptors, double cost, longer reload', async () => {
    const c = await loadRealContent();
    const single = quiet(c);
    const d1 = single.defenses.find((q) => q.def.defenseId === 'long_range_aa')!;
    single.fireAtThreat(placeThreat(single, 'heavy_shell', d1.x, d1.y - 450).id, { defenseUid: d1.uid, shots: 2 });
    expect(single.interceptors).toHaveLength(1);
    expect(single.shots[0].shots).toBe(1); // what the stage counts as used_salvo (none here)

    const s = quiet(c, { salvo: true });
    const d = s.defenses.find((q) => q.def.defenseId === 'long_range_aa')!;
    const t = placeThreat(s, 'heavy_shell', d.x, d.y - 450);
    const p = s.solution(d, t).hitChance;
    expect(s.fireAtThreat(t.id, { defenseUid: d.uid, shots: 2 })).toBe(true);
    expect(s.interceptors).toHaveLength(2);
    expect(s.shots[0].successChance).toBeCloseTo(1 - (1 - p) ** 2, 9);
    expect(s.costSpent).toBe(2 * d.def.shotCost!);
    expect(d.cooldown).toBeCloseTo((s.stats(d) as InterceptorLevel).reloadSeconds * c.fireControl.salvoReloadFactor, 9);
  });

  it('limited ammo where the stage turns it on', async () => {
    const c = await loadRealContent();
    const free = quiet(c);
    expect(free.defenses.find((q) => q.def.kind === 'interceptor')!.ammoLeft).toBe(Infinity);
    const s = quiet(c, { ammo: true, salvo: true });
    const d = s.defenses.find((q) => q.def.defenseId === 'long_range_aa')!;
    expect(d.ammoLeft).toBe((s.stats(d) as InterceptorLevel).ammo);
    d.ammoLeft = 1;
    const t = placeThreat(s, 'heavy_shell', d.x, d.y - 450);
    expect(s.fireAtThreat(t.id, { defenseUid: d.uid, shots: 2 })).toBe(false);
    expect(s.events.at(-1)).toMatchObject({ type: 'fire_blocked', reason: 'out_of_ammo' });
    expect(s.fireAtThreat(t.id, { defenseUid: d.uid })).toBe(true);
    d.cooldown = 0;
    expect(s.solution(d, t).blocked).toBe('out_of_ammo');
    expect(s.fireAtThreat(t.id, { defenseUid: d.uid })).toBe(false);
  });

  it('tapping the sky targets the nearest threat near the finger, or nothing', async () => {
    const c = await loadRealContent();
    const s = quiet(c);
    const d = s.defenses.find((q) => q.def.defenseId === 'long_range_aa')!;
    s.select(d.uid);
    const t = placeThreat(s, 'fast_rocket', d.x + 50, d.y - 250); // inside the view circle and the dusk detection range
    expect(s.fireAt(t.x + c.fireControl.targetTapRadius * 3, t.y)).toBe(false);
    expect(s.events.at(-1)).toMatchObject({ type: 'fire_blocked', reason: 'no_target' });
    expect(s.fireAt(t.x + 40, t.y - 20)).toBe(true);
    expect(s.interceptors[0].targetId).toBe(t.id);
  });

  it('picks the best launcher for a threat', async () => {
    const c = await loadRealContent();
    const s = quiet(c);
    const long = s.defenses.find((q) => q.def.defenseId === 'long_range_aa')!; // north pad
    // Far to the north: only the long-range launcher reaches it.
    const t = placeThreat(s, 'fast_rocket', long.x, long.y - 500);
    expect(s.bestSolution(t)?.defenseUid).toBe(long.uid);
    long.cooldown = 1;
    expect(s.bestSolution(t)?.ready).toBe(false); // still the only one, just reloading
  });

  it('validates fire-control data', async () => {
    const c = await loadRealContent();
    expect(validateContent(c)).toEqual([]);
    const bad = { ...c, fireControl: { ...c.fireControl, marginGreenAbove: -1, hitChanceMax: 1.2, salvoReloadFactor: 0.5 } };
    const errors = validateContent(bad).join('\n');
    expect(errors).toMatch(/marginGreenAbove/);
    expect(errors).toMatch(/hit chance range/);
    expect(errors).toMatch(/salvoReloadFactor/);
  });
});
