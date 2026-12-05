import { describe, expect, it } from 'vitest';
import { advise, fireControlView, SALVO_ADVICE_BELOW, suggestedLauncher } from '../src/core/fireControl';
import { StageSim } from '../src/core/StageSim';
import type { GameContent, StageDef } from '../src/core/types';
import { loadRealContent, placeThreat, seededRng } from './helpers';

/** Stage 4's launchers (long north, short south, shield west) with nothing spawning. */
function quiet(c: GameContent, fireControl?: StageDef['fireControl']): StageSim {
  const st: StageDef = { ...c.stages.w1_s4, fireControl, waves: [{ delaySeconds: 999, spawns: c.stages.w1_s1.waves[0].spawns }] };
  return new StageSim(c, st, st.loadout.map((l) => ({ ...l, level: 1 })), seededRng(1));
}

const long = (s: StageSim) => s.defenses.find((d) => d.def.defenseId === 'long_range_aa')!;
const short = (s: StageSim) => s.defenses.find((d) => d.def.defenseId === 'short_range_aa')!;

describe('fire-control display by difficulty', () => {
  it('Assisted shows margin, chance and advice; Standard drops the advice; Expert shows only the times', async () => {
    const c = await loadRealContent();
    const s = quiet(c, { salvo: true });
    const d = long(s);
    const t = placeThreat(s, 'fast_rocket', d.x + 60, d.y - 330);
    const sol = s.solution(d, t);
    const a = fireControlView(s, t, d, 'assisted');
    expect(a).toMatchObject({ color: sol.color, canFire: true, canSalvo: true, salvoAllowed: true, blocked: null });
    expect(a.margin).toBeCloseTo(sol.margin, 9);
    expect(a.hitChance).toBeCloseTo(sol.hitChance, 9);
    expect(a.salvoChance).toBeCloseTo(sol.salvoChance, 9);
    expect(a.timeToImpact).toBeCloseTo(sol.timeToImpact, 9);
    expect(a.flightTime).toBeCloseTo(sol.flightTime, 9);
    expect(a.advice).not.toBeNull();

    const std = fireControlView(s, t, d, 'standard');
    expect(std.advice).toBeNull();
    expect(std.hitChance).toBeCloseTo(sol.hitChance, 9);
    expect(std.color).toBe(sol.color);

    const ex = fireControlView(s, t, d, 'expert');
    expect(ex).toMatchObject({ margin: null, color: null, hitChance: null, salvoChance: null, advice: null, canFire: true });
    expect(ex.timeToImpact).toBeCloseTo(sol.timeToImpact, 9);
    expect(ex.flightTime).toBeCloseTo(sol.flightTime, 9);
  });

  it('shows no margin or chance for a shot that cannot be fired, and says why', async () => {
    const c = await loadRealContent();
    const s = quiet(c);
    const d = long(s);
    const behind = placeThreat(s, 'fast_rocket', 0, 300); // over the city, behind the north launcher
    const v = fireControlView(s, behind, d, 'assisted');
    expect(v).toMatchObject({ blocked: 'blind_spot', canFire: false, margin: null, hitChance: null, color: null });
    expect(v.advice).toBe('switch'); // the short-range launcher on the south pad reaches it
  });

  it('shows ammo and cost only where ammo is limited, and the salvo only where allowed', async () => {
    const c = await loadRealContent();
    const plain = quiet(c);
    const t1 = placeThreat(plain, 'fast_rocket', long(plain).x, long(plain).y - 330);
    expect(fireControlView(plain, t1, long(plain), 'assisted')).toMatchObject({ ammoLeft: null, salvoAllowed: false, salvoChance: null, canSalvo: false });

    const s = quiet(c, { salvo: true, ammo: true });
    const d = long(s);
    const t = placeThreat(s, 'fast_rocket', d.x, d.y - 330);
    const v = fireControlView(s, t, d, 'assisted');
    expect(v.ammoLeft).toBe(d.ammoLeft);
    expect(v.shotCost).toBe(d.def.shotCost);
    expect(v.threatValue).toBe(t.def.damage);
    d.ammoLeft = 1;
    expect(fireControlView(s, t, d, 'assisted')).toMatchObject({ canFire: true, canSalvo: false });
  });

  it('cannot fire while reloading, and gives no "fire now" advice then', async () => {
    const c = await loadRealContent();
    const s = quiet(c);
    const d = long(s);
    const t = placeThreat(s, 'fast_rocket', d.x, d.y - 330);
    d.cooldown = 0.5;
    const v = fireControlView(s, t, d, 'assisted');
    expect(v).toMatchObject({ canFire: false, reload: 0.5, advice: null });
  });
});

describe('the advisor (Assisted)', () => {
  it('says too late on a red margin', async () => {
    const c = await loadRealContent();
    const s = quiet(c);
    const d = long(s);
    d.x = 0; d.y = -235; d.facing = Math.PI / 2;
    const t = placeThreat(s, 'fast_rocket', 0, c.world.baseRadius + 40, 400);
    expect(advise(s, t, d, s.solution(d, t))).toBe('too_late');
  });

  it('says wait on a yellow margin while there is time, fire on green', async () => {
    const c = await loadRealContent();
    const s = quiet(c);
    const d = long(s);
    const t = placeThreat(s, 'fast_rocket', d.x, d.y - 330);
    const sol = s.solution(d, t);
    expect(sol.color).toBe('green');
    expect(advise(s, t, d, sol)).toBe('fire');
    expect(advise(s, t, d, { ...sol, color: 'yellow', timeToImpact: 6 })).toBe('wait');
    expect(advise(s, t, d, { ...sol, color: 'yellow', timeToImpact: 2 })).toBe('fire');
  });

  it('suggests a salvo for a low chance or a tough target, only where salvos are allowed', async () => {
    const c = await loadRealContent();
    const s = quiet(c, { salvo: true });
    const d = long(s);
    const shell = placeThreat(s, 'heavy_shell', d.x, d.y - 330);
    expect(advise(s, shell, d, s.solution(d, shell))).toBe('salvo'); // needs several hits
    const rocket = placeThreat(s, 'fast_rocket', d.x + 40, d.y - 330);
    const sol = s.solution(d, rocket);
    expect(advise(s, rocket, d, { ...sol, hitChance: SALVO_ADVICE_BELOW - 0.1 })).toBe('salvo');
    const plain = quiet(c);
    const d2 = long(plain);
    const shell2 = placeThreat(plain, 'heavy_shell', d2.x, d2.y - 330);
    expect(advise(plain, shell2, d2, plain.solution(d2, shell2))).toBe('fire');
  });

  it('says save ammo for a costly shot at a small threat where the stage teaches cost and there is time', async () => {
    const c = await loadRealContent();
    const s = quiet(c, { ammo: true, cost: true });
    const d = long(s);
    const drone = placeThreat(s, 'drone_swarm', d.x, d.y - 330);
    expect(d.def.shotCost!).toBeGreaterThan(drone.def.damage);
    expect(advise(s, drone, d, s.solution(d, drone))).toBe('save_ammo');
    // Ammo counted but cost not taught yet (stages 1 to 4): no cost advice.
    const early = quiet(c, { ammo: true });
    const d2 = long(early);
    const drone2 = placeThreat(early, 'drone_swarm', d2.x, d2.y - 330);
    expect(advise(early, drone2, d2, early.solution(d2, drone2))).toBe('fire');
  });

  it('says an interceptor is on its way once enough are flying at the target', async () => {
    const c = await loadRealContent();
    const s = quiet(c);
    const d = long(s);
    const t = placeThreat(s, 'fast_rocket', d.x, d.y - 330);
    s.fireAtThreat(t.id, { defenseUid: d.uid });
    d.cooldown = 0;
    expect(advise(s, t, d, s.solution(d, t))).toBe('in_flight');
  });

  it('picks the launcher that can reach the threat', async () => {
    const c = await loadRealContent();
    const s = quiet(c);
    s.select(long(s).uid);
    const southDrone = placeThreat(s, 'drone_swarm', short(s).x, short(s).y + 120);
    expect(suggestedLauncher(s, southDrone)?.uid).toBe(short(s).uid);
  });
});
