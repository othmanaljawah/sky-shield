// Builds what the workshop screen shows from the shop's offers and the content data.
// Kept out of the UI file so screens stay display-only.

import type { Shop } from '../core/Shop';
import type { GameContent, InterceptorLevel, ShieldLevel } from '../core/types';
import type { WorkshopCard, WorkshopStat } from '../ui/screens';

const secs = (n: number) => `${n}s`;

export function workshopCards(content: GameContent, shop: Shop, coins: number): WorkshopCard[] {
  return shop.offers().map((o) => {
    const def = content.defenses[o.defenseId];
    // Show current stats (or level 1 if not owned) and what the next level brings.
    const nowIdx = Math.max(0, o.level - 1);
    const now = def.levels[nowIdx];
    const next = o.nextLevel && o.level > 0 ? def.levels[o.nextLevel - 1] : null;
    let stats: WorkshopStat[];
    if (def.kind === 'interceptor') {
      const a = now as InterceptorLevel;
      const b = next as InterceptorLevel | null;
      stats = [
        { labelKey: 'stat.damage', now: String(a.damage), next: b ? String(b.damage) : null },
        { labelKey: 'stat.range', now: String(a.range), next: b ? String(b.range) : null },
        { labelKey: 'stat.reload', now: secs(a.reloadSeconds), next: b ? secs(b.reloadSeconds) : null },
        { labelKey: 'stat.blast', now: String(a.blastRadius), next: b ? String(b.blastRadius) : null },
      ];
    } else {
      const a = now as ShieldLevel;
      const b = next as ShieldLevel | null;
      stats = [
        { labelKey: 'stat.absorb', now: String(a.absorb), next: b ? String(b.absorb) : null },
        { labelKey: 'stat.duration', now: secs(a.durationSeconds), next: b ? secs(b.durationSeconds) : null },
        { labelKey: 'stat.recharge', now: secs(a.rechargeSeconds), next: b ? secs(b.rechargeSeconds) : null },
      ];
    }
    const stageIdx = o.earnedInStage ? content.world.stages.indexOf(o.earnedInStage) : -1;
    return {
      defenseId: o.defenseId,
      nameKey: def.name_key,
      color: def.color,
      level: o.level,
      maxLevel: content.economy.maxLevel,
      kind: o.kind,
      price: o.price,
      affordable: o.affordable,
      missing: o.price != null ? Math.max(0, o.price - coins) : 0,
      freeInStage: stageIdx >= 0 ? stageIdx + 1 : null,
      stats,
    };
  });
}
