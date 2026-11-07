// Which defences stand on the ground in a stage, and at what level.
// The stage's own loadout always comes first; any other defence the player owns
// joins at a free spot, so buying a defence early is useful in earlier stages.

import type { Loadout } from './StageSim';
import type { GameContent, StageDef } from './types';

/** Preferred spots for extra defences, tried in order. */
const EXTRA_SPOTS = [450, 1150, 300, 1300, 200, 1400];
const MIN_GAP = 90;

export function buildLoadout(content: GameContent, stage: StageDef, levelOf: (defenseId: string) => number): Loadout[] {
  const result: Loadout[] = stage.loadout.map((l) => ({ ...l, level: Math.max(1, levelOf(l.defenseId)) }));
  const listed = new Set(stage.loadout.map((l) => l.defenseId));
  for (const id of Object.keys(content.defenses)) {
    const level = levelOf(id);
    if (listed.has(id) || level <= 0) continue;
    const x = EXTRA_SPOTS.find((spot) => result.every((r) => Math.abs(r.x - spot) >= MIN_GAP));
    if (x != null) result.push({ defenseId: id, x, level });
  }
  return result;
}
