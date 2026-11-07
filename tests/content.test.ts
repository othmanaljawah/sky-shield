import { describe, expect, it } from 'vitest';
import { validateContent } from '../src/core/content';
import { loadRealContent, readPublicJson } from './helpers';

describe('game content', () => {
  it('loads and validates the shipped data files', async () => {
    const c = await loadRealContent();
    expect(Object.keys(c.threats).sort()).toEqual(['carrier_boss', 'drone_swarm', 'fast_rocket', 'heavy_shell']);
    expect(Object.keys(c.defenses).sort()).toEqual(['energy_shield', 'long_range_aa', 'short_range_aa']);
    for (const d of Object.values(c.defenses)) expect(d.levels).toHaveLength(5);
  });

  it('reports broken references', async () => {
    const c = await loadRealContent();
    const stage = structuredClone(c.stages.w1_s1);
    stage.waves[0].spawns[0].threat = 'mystery';
    stage.waves[0].spawns[0].lane = 'nowhere';
    const errors = validateContent({ ...c, stages: { ...c.stages, w1_s1: stage } });
    expect(errors.join('\n')).toMatch(/unknown threat "mystery"/);
    expect(errors.join('\n')).toMatch(/unknown lane "nowhere"/);
  });

  it('has every name and hint key translated in English and Arabic', async () => {
    const c = await loadRealContent();
    const en = (await readPublicJson('i18n/en.json')) as Record<string, string>;
    const ar = (await readPublicJson('i18n/ar.json')) as Record<string, string>;
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());

    const keys = [
      ...Object.values(c.threats).map((t) => t.name_key),
      ...Object.values(c.defenses).flatMap((d) => [d.name_key, d.short_key]),
      ...Object.values(c.abilities).flatMap((a) => [a.name_key, a.short_key]),
      ...Object.values(c.stages).flatMap((s) => [s.name_key, s.hint_key].filter(Boolean) as string[]),
    ];
    for (const k of keys) {
      expect(en[k], `en missing ${k}`).toBeTruthy();
      expect(ar[k], `ar missing ${k}`).toBeTruthy();
    }
  });
});
