// Milestone 24: device pass. A model leak found on the emulator (every stage left about 60 GPU
// geometries behind and long sessions slowed down) is fixed by disposeModel.
import { describe, expect, it } from 'vitest';
import { BufferGeometry, Group, Material, Mesh } from 'three';
import { defenseModel, disposeModel, GEO } from '../src/render3d/StageView3D';
import { loadRealContent } from './helpers';

describe('model disposal (0.24.0 leak fix)', () => {
  it('frees a model\'s own geometry and materials, and keeps the shared ones', async () => {
    const c = await loadRealContent();
    const parent = new Group();
    const models = Object.values(c.defenses).map((d) => defenseModel(d, '#3a7bd5'));
    for (const m of models) parent.add(m.root);
    const own = new Set<BufferGeometry | Material>();
    const shared = new Set<BufferGeometry>(Object.values(GEO));
    const disposed = new Set<unknown>();
    parent.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      for (const x of [o.geometry, ...(Array.isArray(o.material) ? o.material : [o.material])]) {
        x.addEventListener('dispose', () => disposed.add(x));
        if (!shared.has(x as BufferGeometry)) own.add(x);
      }
    });
    expect(own.size).toBeGreaterThan(models.length); // merged geometry and a colour per model at least
    disposeModel(parent);
    // Every model's own colour material and merged geometries are freed.
    for (const m of models) expect(disposed.has(m.color)).toBe(true);
    const geos = [...own].filter((x): x is BufferGeometry => x instanceof BufferGeometry);
    expect(geos.length).toBeGreaterThan(0);
    for (const g of geos) expect(disposed.has(g)).toBe(true);
    for (const g of shared) expect(disposed.has(g)).toBe(false);
    expect(parent.children).toHaveLength(0);
  });
});
