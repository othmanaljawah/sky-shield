// Keeps the defences shown on the launch pads in "My city" in line with the profile
// (owned defences, their levels, the pads the player chose, and the colour mode).

import { cityDefenseLayout } from '../core/loadout';
import { colorOf } from '../scenes/art';
import type { AppContext } from './AppContext';

export function syncCityDefenses(ctx: AppContext): void {
  const { content, profile, world3d } = ctx;
  if (!world3d.cityView) return;
  const cb = profile.settings.colorBlind;
  const level = (id: string) => profile.defenseLevel(id);
  const items = cityDefenseLayout(content, level, profile.defensePads).map((l) => {
    const def = content.defenses[l.defenseId];
    return { def, pad: content.world.pads.find((p) => p.padId === l.pad)!, level: level(l.defenseId), color: colorOf(def, cb) };
  });
  world3d.cityView.syncDefenses(items, content.world.pads);
}
