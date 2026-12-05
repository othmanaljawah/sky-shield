// Economy simulation tool (0.27.0): `npm run economy` must keep working and stay deterministic,
// so every balance change can be compared with docs/ECONOMY_BASELINE.md.

import { describe, expect, it } from 'vitest';
import { formatEconomy, runEconomy } from '../tools/economySim';
import { loadRealContent } from './helpers';

describe('economy simulation', () => {
  it('covers every stage, player and level, and gives the same numbers twice', async () => {
    const c = await loadRealContent();
    const a = runEconomy(c, { runs: 2, levels: [1] });
    const b = runEconomy(c, { runs: 2, levels: [1] });
    expect(a).toEqual(b);
    expect(a.rows).toHaveLength(c.world.stages.length * 2);
    for (const r of a.rows) {
      expect(r.wins).toBeLessThanOrEqual(r.games);
      expect(Object.keys(r.freeLoad).length, r.stageId).toBeGreaterThan(0);
    }
    expect(a.campaign.careful).toHaveLength(c.world.stages.length);
    expect(a.sinks.total).toBe(a.sinks.secondLaunchers + a.sinks.upgrades + a.sinks.buildings);
  }, 60000);

  it('the first-pass maximum matches the stage reward data', async () => {
    const c = await loadRealContent();
    const r = runEconomy(c, { runs: 1, levels: [1] });
    const expected = c.world.stages.reduce((n, id) => {
      const k = c.stages[id].rewardCoins;
      return n + k.base + 3 * k.perStar + (k.speedBonus ?? 0);
    }, 0);
    expect(r.maxFirstPass).toBe(expected);
    expect(formatEconomy(r, c)).toContain(`pays ${expected} coins`);
  }, 60000);
});
