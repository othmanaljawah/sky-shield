// Which defences stand on the launch pads in a stage, and at what level.
// The stage's own loadout always comes first; any other defence the player owns
// joins on a free pad, so buying a defence early is useful in earlier stages.

import type { Loadout } from './StageSim';
import type { GameContent, StageDef } from './types';

export function buildLoadout(content: GameContent, stage: StageDef, levelOf: (defenseId: string) => number): Loadout[] {
  const result: Loadout[] = stage.loadout.map((l) => ({ ...l, level: Math.max(1, levelOf(l.defenseId)) }));
  const listed = new Set(stage.loadout.map((l) => l.defenseId));
  for (const id of Object.keys(content.defenses)) {
    const level = levelOf(id);
    if (listed.has(id) || level <= 0) continue;
    // Pads are listed clockwise from north: start opposite the stage's first pad, so extras spread out.
    const pads = content.world.pads;
    const first = Math.max(0, pads.findIndex((p) => p.padId === result[0]?.pad));
    const order = pads.map((_, i) => pads[(first + Math.floor(pads.length / 2) + (i % 2 ? -1 : 1) * Math.ceil(i / 2) + pads.length * 2) % pads.length]);
    const pad = order.find((p) => result.every((r) => r.pad !== p.padId));
    if (pad) result.push({ defenseId: id, pad: pad.padId, level });
  }
  return result;
}
