// Shared colour helpers and the few 2D textures Phaser still draws on top of the 3D world.
// The world, threats and defences themselves are 3D models (src/render3d).

import Phaser from 'phaser';

/** The colour to show for a threat, defence or ability in the current colour mode. */
export function colorOf(def: { color: string; colorBlindColor?: string }, colorBlind: boolean): string {
  return colorBlind && def.colorBlindColor ? def.colorBlindColor : def.color;
}

/** Coverage overlay colours (Okabe-Ito, safe for colour-blind players): 2+ launchers, 1, none. */
export const COVERAGE_COLORS = { strong: '#009E73', weak: '#F0E442', none: '#D55E00' };

/** Fire-control margin colours, same safe palette; always shown with a word as well. */
export const MARGIN_COLORS = { green: '#009E73', yellow: '#F0E442', red: '#D55E00' } as const;

/** Textures for 2D effects: the sparks of destroyed threats. */
export function generateTextures(scene: Phaser.Scene): void {
  const g = scene.make.graphics({}, false);
  g.fillStyle(0xffffff).fillCircle(5, 5, 5);
  g.generateTexture('spark', 10, 10);
  g.destroy();
}
