import { Mesh, MeshLambertMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { City } from '../src/core/City';
import { validateContent } from '../src/core/content';
import { Profile } from '../src/core/Profile';
import type { ISaveService } from '../src/services/interfaces';
import { CityView3D } from '../src/render3d/CityView3D';
import { loadRealContent } from './helpers';

class MemorySave implements ISaveService {
  store = new Map<string, string>();
  async load<T>(key: string) { const v = this.store.get(key); return v ? (JSON.parse(v) as T) : null; }
  async save<T>(key: string, value: T) { this.store.set(key, JSON.stringify(value)); }
  async remove(key: string) { this.store.delete(key); }
}

async function player(coins = 5000) {
  const c = await loadRealContent();
  const profile = await Profile.load(new MemorySave(), 'en', { starterDefenses: c.economy.starterDefenses, startingCoins: coins });
  return { c, profile, city: new City(c, profile) };
}

describe('locked plots', () => {
  it('keeps some plots locked until a stage is won, with enough open plots for every building', async () => {
    const { c, city } = await player();
    const lockable = c.city.plots.filter((p) => p.unlockAfter);
    expect(lockable.length).toBeGreaterThanOrEqual(2);
    expect(c.city.plots.length - lockable.length).toBeGreaterThanOrEqual(Object.keys(c.city.buildings).length);
    expect(city.lockedPlots().sort()).toEqual(lockable.map((p) => p.plotId).sort());
    for (const p of lockable) expect(c.world.stages).toContain(p.unlockAfter);
  });

  it('refuses to build on a locked plot and offers nothing there', async () => {
    const { city, profile } = await player();
    expect(city.lockOf('w4')).toBe('w1_s2');
    expect(city.offersForPlot('w4')).toEqual([]);
    expect(city.build('w4', 'homes')).toEqual({ ok: false, error: 'plot_locked' });
    expect(profile.wallet.balance).toBe(5000);
  });

  it('opens a plot once its stage is won (a loss is not enough)', async () => {
    const { city, profile } = await player();
    profile.recordResult('w1_s2', false, 0);
    expect(city.lockOf('w4')).toBe('w1_s2');
    profile.recordResult('w1_s2', true, 2);
    expect(city.lockOf('w4')).toBeNull();
    expect(city.build('w4', 'homes').ok).toBe(true);
    expect(city.lockedPlots()).toEqual(['e4']);
  });

  it('keeps a building that already stands on a lockable plot (older saves)', async () => {
    const { city, profile } = await player();
    profile.setBuilding('e4', { buildingId: 'power_station', level: 1 });
    expect(city.lockOf('e4')).toBeNull();
    expect(city.offersForPlot('e4')[0].kind).toBe('upgrade');
    expect(city.upgrade('e4').ok).toBe(true);
  });

  it('rejects a plot that waits for an unknown stage, or too few open plots', async () => {
    const c = await loadRealContent();
    const bad = { ...c, city: { ...c.city, plots: c.city.plots.map((p) => ({ ...p, unlockAfter: 'w9_s9' })) } };
    const errors = validateContent(bad).join('\n');
    expect(errors).toMatch(/unlocks after unknown stage "w9_s9"/);
    expect(errors).toMatch(/at least one open plot per building type/);
  });
});

describe('the city view: locks and the build preview', () => {
  const meshes = (root: { traverse: (f: (o: unknown) => void) => void }) => {
    const out: Mesh[] = [];
    root.traverse((o) => { if ((o as Mesh).isMesh) out.push(o as Mesh); });
    return out;
  };
  const visibleNear = (view: CityView3D, x: number, z: number) =>
    view.group.children.filter((o) => o.visible && Math.abs(o.position.x - x) < 1 && Math.abs(o.position.z - z) < 1);

  it('shows a padlock cover on locked plots in Build mode only, instead of the "+" marker', async () => {
    const { c } = await player();
    const view = new CityView3D(c.city);
    const w4 = c.city.plots.find((p) => p.plotId === 'w4')!;
    view.setLocked(['w4']);
    expect(visibleNear(view, w4.x, w4.z)).toHaveLength(0); // nothing outside Build mode
    view.setBuildMode(true);
    const shown = visibleNear(view, w4.x, w4.z);
    expect(shown).toHaveLength(1); // the lock, not the "+" marker
    expect(meshes(shown[0]).length).toBeGreaterThan(1);
    view.update(0.5);
    view.setLocked([]);
    expect(visibleNear(view, w4.x, w4.z)).toHaveLength(1); // now the "+" marker
    expect(meshes(visibleNear(view, w4.x, w4.z)[0])).toHaveLength(2);
  });

  it('previews a see-through building, hides the model it would replace and cleans up', async () => {
    const { c } = await player();
    const view = new CityView3D(c.city);
    view.setBuildMode(true);
    view.sync({ e1: { buildingId: 'water_plant', level: 1 } });
    const before = view.group.children.length;
    view.preview('w1', 'homes', 1);
    expect(view.group.children.length).toBe(before + 1);
    const ghost = view.group.children[view.group.children.length - 1];
    for (const m of meshes(ghost)) {
      const mat = m.material as MeshLambertMaterial;
      expect(mat.transparent).toBe(true);
      expect(mat.opacity).toBeLessThan(1);
    }
    // Upgrade preview: the level-1 model hides behind the level-2 ghost.
    const e1 = c.city.plots.find((p) => p.plotId === 'e1')!;
    view.preview('e1', 'water_plant', 2);
    expect(view.group.children.length).toBe(before + 1);
    const atE1 = view.group.children.filter((o) => o.position.x === e1.x && o.position.z === e1.z && o.position.y === 3);
    expect(atE1.filter((o) => o.visible)).toHaveLength(1); // only the ghost
    view.update(0.2);
    view.preview(null);
    expect(view.group.children.length).toBe(before);
    expect(atE1[0].visible).toBe(true);
    // Leaving Build mode clears a preview too.
    view.preview('w1', 'homes', 1);
    view.setBuildMode(false);
    expect(view.group.children.length).toBe(before);
  });
});
