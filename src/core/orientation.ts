// Portrait support. Stages are authored once, for the 1600x900 landscape play area; this
// module derives the portrait version (900x1600) from them automatically.
//
// The goal is a fair comparison between the two layouts in the playtest:
//  - On the same phone, one game unit is the same size on screen in both layouts (the short side
//    of the screen always shows 900 units), so threats, blasts and tap targets look the same.
//  - Across the screen, positions are squeezed to fit the narrower width (factor kx).
//  - Up the screen there is more sky. Everything measured along the flight (threat speed,
//    interceptor speed, range) is stretched by ky, so a threat takes the same time to reach the
//    city and launchers reach the same share of the sky as in landscape.

import type { GameContent, InterceptorLevel, LaneDef, ShieldLevel, WorldDef } from './types';

export type Orientation = 'landscape' | 'portrait';

/** Portrait play area, in game units. */
export const PORTRAIT = { width: 900, height: 1600, groundY: 1520 };

export interface PortraitScale {
  /** Horizontal squeeze (portrait width / landscape width). */
  kx: number;
  /** Stretch along the flight (portrait flight height / landscape flight height). */
  ky: number;
}

/** Picks the layout for a screen size: portrait when taller than wide. */
export function orientationFor(width: number, height: number): Orientation {
  return height > width ? 'portrait' : 'landscape';
}

export function portraitScale(world: WorldDef): PortraitScale {
  const top = Math.min(...Object.values(world.lanes).map((l) => l.spawnY));
  return {
    kx: PORTRAIT.width / world.width,
    ky: (PORTRAIT.groundY - top) / (world.groundY - top),
  };
}

/** The portrait version of all content. Pure: the landscape content is not changed. */
export function toPortrait(c: GameContent): GameContent {
  const w = c.world;
  const { kx, ky } = portraitScale(w);
  const cxL = w.width / 2;
  const cxP = PORTRAIT.width / 2;
  const mapX = (x: number) => cxP + (x - cxL) * kx;

  const world: WorldDef = {
    ...w,
    width: PORTRAIT.width,
    height: PORTRAIT.height,
    groundY: PORTRAIT.groundY,
    // The city keeps its size (the 3D city looks the same); only its position follows the centre.
    base: { x: mapX(w.base.x), width: w.base.width },
    lanes: Object.fromEntries(
      Object.entries(w.lanes).map(([id, l]): [string, LaneDef] => [
        id,
        // Spawn heights above the top of the play area stay the same.
        { xMin: mapX(l.xMin), xMax: mapX(l.xMax), spawnY: l.spawnY },
      ]),
    ),
  };

  const threats = Object.fromEntries(
    Object.entries(c.threats).map(([id, t]) => [id, { ...t, speed: t.speed * ky, spread: t.spread != null ? t.spread * kx : undefined }]),
  );
  const defenses = Object.fromEntries(
    Object.entries(c.defenses).map(([id, d]) => [
      id,
      {
        ...d,
        levels: d.kind === 'interceptor'
          ? (d.levels as InterceptorLevel[]).map((l) => ({ ...l, range: l.range * ky, projectileSpeed: l.projectileSpeed * ky }))
          : (d.levels as ShieldLevel[]).map((l) => ({ ...l })),
      },
    ]),
  ) as GameContent['defenses'];
  const stages = Object.fromEntries(
    Object.entries(c.stages).map(([id, s]) => [id, { ...s, loadout: s.loadout.map((l) => ({ ...l, x: Math.round(mapX(l.x)) })) }]),
  );
  return { ...c, world, threats, defenses, stages };
}
