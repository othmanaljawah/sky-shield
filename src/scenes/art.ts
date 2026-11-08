// Shared colour helpers and the few 2D textures Phaser still draws on top of the 3D world.
// The world, threats and defences themselves are 3D models (src/render3d).

import Phaser from 'phaser';

/** The colour to show for a threat, defence or ability in the current colour mode. */
export function colorOf(def: { color: string; colorBlindColor?: string }, colorBlind: boolean): string {
  return colorBlind && def.colorBlindColor ? def.colorBlindColor : def.color;
}

/** Textures for 2D effects: the sparks of destroyed threats. */
export function generateTextures(scene: Phaser.Scene): void {
  const g = scene.make.graphics({}, false);
  g.fillStyle(0xffffff).fillCircle(5, 5, 5);
  g.generateTexture('spark', 10, 10);
  g.destroy();
}
