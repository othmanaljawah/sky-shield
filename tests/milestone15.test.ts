import { describe, expect, it } from 'vitest';
import { validateContent } from '../src/core/content';
import { buildLoadout, cityDefenseLayout } from '../src/core/loadout';
import { Profile } from '../src/core/Profile';
import { StageSim } from '../src/core/StageSim';
import type { ISaveService } from '../src/services/interfaces';
import { CityView3D } from '../src/render3d/CityView3D';
import { CITY_CENTER_Z } from '../src/render3d/World3D';
import { loadRealContent, seededRng } from './helpers';

class MemorySave implements ISaveService {
  store = new Map<string, string>();
  async load<T>(key: string) { const v = this.store.get(key); return v ? (JSON.parse(v) as T) : null; }
  async save<T>(key: string, value: T) { this.store.set(key, JSON.stringify(value)); }
  async remove(key: string) { this.store.delete(key); }
}

describe('choosing launch pads in Build mode', () => {
  it('saves the chosen pads, swaps when a pad is taken, and can go back to automatic', async () => {
    const save = new MemorySave();
    const p = await Profile.load(save, 'en');
    p.placeDefense('long_range_aa', 'e');
    p.placeDefense('short_range_aa', 'w');
    expect(p.defensePads).toEqual({ long_range_aa: 'e', short_range_aa: 'w' });
    // Long-range onto the short-range's pad: they swap.
    p.placeDefense('long_range_aa', 'w');
    expect(p.defensePads).toEqual({ long_range_aa: 'w', short_range_aa: 'e' });
    // A defence without a chosen pad pushes the one there back to automatic.
    p.placeDefense('energy_shield', 'e');
    expect(p.defensePads).toEqual({ long_range_aa: 'w', energy_shield: 'e' });
    p.clearDefensePad('energy_shield');
    await p.persist();
    const again = await Profile.load(save, 'en');
    expect(again.defensePads).toEqual({ long_range_aa: 'w' });
  });

  it('stages start defences on the chosen pads, else on the stage pads, never two on one pad', async () => {
    const c = await loadRealContent();
    const levels: Record<string, number> = { long_range_aa: 2, short_range_aa: 1, energy_shield: 1 };
    const chosen: Record<string, string> = { short_range_aa: 'n', energy_shield: 'se' };
    // Stage 2 lists long-range on "n" and short-range on "e"; the player put short-range on "n".
    const l = buildLoadout(c, c.stages.w1_s2, (id) => levels[id] ?? 0, (id) => chosen[id]);
    const pad = Object.fromEntries(l.map((x) => [x.defenseId, x.pad]));
    expect(pad.short_range_aa).toBe('n');
    expect(pad.energy_shield).toBe('se');
    expect(pad.long_range_aa).not.toBe('n'); // its stage pad was taken, so it gets a free one
    expect(new Set(l.map((x) => x.pad)).size).toBe(l.length);
    expect(l.find((x) => x.defenseId === 'long_range_aa')?.level).toBe(2);
    // Without choices nothing changes from the stage's own layout.
    const auto = buildLoadout(c, c.stages.w1_s2, (id) => levels[id] ?? 0);
    expect(auto.slice(0, 2).map((x) => x.pad)).toEqual(['n', 'e']);
    // An unknown pad (old save, changed data) is ignored.
    const bad = buildLoadout(c, c.stages.w1_s1, () => 1, () => 'nowhere');
    expect(bad[0].pad).toBe('n');
  });

  it('a chosen layout changes what the battle covers', async () => {
    const c = await loadRealContent();
    const st = c.stages.w1_s1;
    const sim = new StageSim(c, st, buildLoadout(c, st, () => 1, (id) => (id === 'long_range_aa' ? 'e' : undefined)), seededRng(1));
    const long = sim.defenses.find((d) => d.def.defenseId === 'long_range_aa')!;
    expect(long.pad).toBe('e');
    expect(sim.coverage(long, 520, 0)).toBe('ok');
    expect(sim.coverage(long, 0, -520)).toBe('blind_spot');
  });

  it('shows owned defences in the city on chosen pads first, then the default pads', async () => {
    const c = await loadRealContent();
    const owned: Record<string, number> = { long_range_aa: 1, short_range_aa: 1 };
    const layout = cityDefenseLayout(c, (id) => owned[id] ?? 0, { short_range_aa: 'n' });
    expect(layout).toEqual([
      { defenseId: 'short_range_aa', pad: 'n', chosen: true },
      // Its default "n" is taken, so long-range shows on the next free pad.
      { defenseId: 'long_range_aa', pad: 'ne', chosen: false },
    ]);
    expect(validateContent({ ...c, world: { ...c.world, defaultPads: { long_range_aa: 'zz' } } }).join()).toMatch(/unknown pad "zz"/);
  });

  it('taps on a launch pad in the city pick the pad', async () => {
    const c = await loadRealContent();
    const view = new CityView3D(c.city);
    const pads = c.world.pads;
    view.syncDefenses([{ def: c.defenses.long_range_aa, pad: pads[0], level: 1, color: '#3d8bff' }], pads);
    const e = pads.find((p) => p.padId === 'e')!;
    expect(view.padAt(e.x + 20, CITY_CENTER_Z + e.y - 15)).toBe('e');
    expect(view.padAt(0, CITY_CENTER_Z)).toBeNull(); // the city centre is not a pad
    // Plots stay tappable: none of them lies on a launch pad.
    for (const plot of c.city.plots) expect(view.padAt(plot.x, plot.z), plot.plotId).toBeNull();
  });
});
