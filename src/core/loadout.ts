// Which defences stand on the launch pads in a stage, and at what level.
//
// The stage's own loadout comes first, then any other defence the player owns (so buying a
// defence early is useful in earlier stages). Pads, in order of priority:
//  1. the pad the player chose for that defence in "My city" (Build mode),
//  2. the pad the stage lists for it,
//  3. the free pad opposite the first defence, then the ones beside it (extras spread out).

import type { Loadout } from './StageSim';
import type { GameContent, StageDef } from './types';

export function buildLoadout(
  content: GameContent,
  stage: StageDef,
  levelOf: (defenseId: string) => number,
  /** The player's chosen pad for a defence, if any (Profile.defensePads). */
  chosenPad: (defenseId: string) => string | undefined = () => undefined,
): Loadout[] {
  const pads = content.world.pads;
  const valid = new Set(pads.map((p) => p.padId));
  const listed = stage.loadout.map((l) => l.defenseId);
  const extras = Object.keys(content.defenses).filter((id) => !listed.includes(id) && levelOf(id) > 0);
  const ids = [...listed, ...extras];
  const padOf = new Map<string, string>();
  const taken = () => new Set(padOf.values());

  // 1. Player's choices (Profile keeps them on different pads; checked again here anyway).
  for (const id of ids) {
    const p = chosenPad(id);
    if (p && valid.has(p) && !taken().has(p)) padOf.set(id, p);
  }
  // 2. The stage's own pads, where still free.
  for (const l of stage.loadout) {
    if (!padOf.has(l.defenseId) && !taken().has(l.pad)) padOf.set(l.defenseId, l.pad);
  }
  // 3. Anything left: opposite the first defence, then alternating either side of that.
  const first = Math.max(0, pads.findIndex((p) => p.padId === padOf.get(ids[0])));
  const n = pads.length;
  const order = pads.map((_, i) => pads[(first + Math.floor(n / 2) + (i % 2 ? -1 : 1) * Math.ceil(i / 2) + n * 2) % n]);
  for (const id of ids) {
    if (padOf.has(id)) continue;
    const free = order.find((p) => !taken().has(p.padId));
    if (free) padOf.set(id, free.padId);
  }

  return ids
    .filter((id) => padOf.has(id))
    .map((id) => ({ defenseId: id, pad: padOf.get(id)!, level: Math.max(1, levelOf(id)) }));
}

/**
 * Where each owned defence stands in "My city": the player's choice, else the world default, else a
 * free pad. `chosen` marks the ones the player placed (the others follow each stage's own layout).
 */
export function cityDefenseLayout(
  content: GameContent,
  levelOf: (defenseId: string) => number,
  chosenPads: Record<string, string>,
): { defenseId: string; pad: string; chosen: boolean }[] {
  const out: { defenseId: string; pad: string; chosen: boolean }[] = [];
  const owned = Object.keys(content.defenses).filter((id) => levelOf(id) > 0);
  const used = new Set<string>();
  for (const id of owned) {
    const p = chosenPads[id];
    if (p && !used.has(p)) { out.push({ defenseId: id, pad: p, chosen: true }); used.add(p); }
  }
  for (const id of owned) {
    if (out.some((o) => o.defenseId === id)) continue;
    const p = [content.world.defaultPads[id], ...content.world.pads.map((q) => q.padId)].find((q) => q && !used.has(q));
    if (p) { out.push({ defenseId: id, pad: p, chosen: false }); used.add(p); }
  }
  return out;
}
