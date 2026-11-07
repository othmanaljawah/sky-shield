// Original placeholder art drawn from simple shapes at startup (no image files needed yet).
// Calm, bright cartoon palette; nothing resembles real-world equipment.

import Phaser from 'phaser';
import type { GameContent, WorldDef } from '../core/types';

const hex = (c: string) => Phaser.Display.Color.HexStringToColor(c).color;

/** Texture key for a threat or defence in the current colour mode. */
export const threatKey = (id: string, colorBlind: boolean) => `threat_${id}${colorBlind ? '_cb' : ''}`;
export const defenseKey = (id: string, colorBlind: boolean) => `defense_${id}${colorBlind ? '_cb' : ''}`;

/** The colour to show for a threat, defence or ability in the current colour mode. */
export function colorOf(def: { color: string; colorBlindColor?: string }, colorBlind: boolean): string {
  return colorBlind && def.colorBlindColor ? def.colorBlindColor : def.color;
}

/** Draws every texture twice: the normal palette and the colour-blind palette (with dark outlines). */
export function generateTextures(scene: Phaser.Scene, content: GameContent): void {
  drawSet(scene, content, false);
  drawSet(scene, content, true);

  const g = scene.make.graphics({}, false);
  g.fillStyle(0xffffff).fillCircle(6, 6, 6);
  g.fillStyle(0xfff3a0).fillCircle(6, 6, 3);
  g.generateTexture('interceptor', 12, 12);
  g.clear();
  g.fillStyle(0xffffff).fillCircle(5, 5, 5);
  g.generateTexture('spark', 10, 10);

  // Blast and city-dome shapes are drawn once in white and tinted/scaled per frame,
  // which is much cheaper on phones than filling shapes in a Graphics object every frame.
  const R = 64;
  g.clear();
  g.fillStyle(0xffffff).fillCircle(R + 2, R + 2, R);
  g.generateTexture('blast_fill', 2 * R + 4, 2 * R + 4);
  g.clear();
  g.lineStyle(4, 0xffffff).strokeCircle(R + 3, R + 3, R);
  g.generateTexture('blast_ring', 2 * R + 6, 2 * R + 6);

  const { base } = content.world;
  const w = base.width + 80;
  const h = 340;
  g.clear();
  g.fillStyle(0xffffff).fillEllipse(w / 2 + 4, h / 2 + 4, w, h);
  g.generateTexture('dome_fill', w + 8, h + 8);
  g.clear();
  g.lineStyle(3, 0xffffff).strokeEllipse(w / 2 + 4, h / 2 + 4, w, h);
  g.generateTexture('dome_ring', w + 8, h + 8);
  g.destroy();
}

function drawSet(scene: Phaser.Scene, content: GameContent, cb: boolean): void {
  const g = scene.make.graphics({}, false);
  // Colour-blind mode adds a strong dark outline so shapes stand out from the sky by brightness too.
  const outline = (draw: () => void) => {
    if (cb) {
      g.lineStyle(3, 0x1d2a44, 1);
      draw();
    }
  };

  for (const t of Object.values(content.threats)) {
    g.clear();
    const c = hex(colorOf(t, cb));
    if (t.behavior === 'straight') {
      // Rounded rocket pointing right (+x); rotated to its heading in the scene.
      g.fillStyle(0xffffff).fillRoundedRect(4, 4, 30, 12, 6);
      g.fillStyle(c).fillTriangle(34, 4, 34, 16, 44, 10);
      g.fillStyle(c).fillTriangle(4, 4, 0, 0, 10, 4).fillTriangle(4, 16, 0, 20, 10, 16);
      g.fillStyle(0xffd34d).fillCircle(2, 10, 3);
      outline(() => g.strokeRoundedRect(4, 4, 30, 12, 6));
      g.generateTexture(threatKey(t.threatId, cb), 46, 20);
    } else if (t.behavior === 'swarm') {
      // Small round drone with four rotor rings.
      g.fillStyle(c).fillCircle(14, 14, 7);
      g.lineStyle(2, 0x5a3a8a);
      for (const [x, y] of [[5, 5], [23, 5], [5, 23], [23, 23]]) g.strokeCircle(x, y, 4);
      g.fillStyle(0xffffff).fillCircle(14, 14, 2.5);
      outline(() => g.strokeCircle(14, 14, 7));
      g.generateTexture(threatKey(t.threatId, cb), 28, 28);
    } else if (t.launches) {
      // Boss carrier: wide rounded body with a hatch row and little wings, sized from its radius.
      const w = t.radius * 3;
      const hgt = t.radius * 1.5;
      const cx = w / 2 + 4;
      const cy = hgt / 2 + 6;
      g.fillStyle(0x3c4660).fillTriangle(cx - w * 0.5, cy, cx - w * 0.2, cy - hgt * 0.1, cx - w * 0.25, cy + hgt * 0.45);
      g.fillStyle(0x3c4660).fillTriangle(cx + w * 0.5, cy, cx + w * 0.2, cy - hgt * 0.1, cx + w * 0.25, cy + hgt * 0.45);
      g.fillStyle(c).fillEllipse(cx, cy, w * 0.8, hgt);
      g.fillStyle(0xffffff, 0.3).fillEllipse(cx, cy - hgt * 0.22, w * 0.55, hgt * 0.28);
      g.fillStyle(0xffd34d);
      for (let i = -2; i <= 2; i++) g.fillCircle(cx + i * w * 0.11, cy + hgt * 0.18, hgt * 0.07);
      g.lineStyle(3, 0x2b3350).strokeEllipse(cx, cy, w * 0.8, hgt);
      g.generateTexture(threatKey(t.threatId, cb), w + 8, hgt + 12);
    } else {
      // Big, slow, rounded shell with stripes, sized from its radius (radius 26 -> 52x40).
      const s = t.radius / 26;
      g.fillStyle(c).fillEllipse(30 * s, 24 * s, 52 * s, 40 * s);
      g.fillStyle(0xffffff, 0.35).fillRect(14 * s, 12 * s, 6 * s, 24 * s).fillRect(26 * s, 6 * s, 6 * s, 36 * s);
      g.lineStyle(cb ? 4 : 3, cb ? 0x1d2a44 : 0x3c4660).strokeEllipse(30 * s, 24 * s, 52 * s, 40 * s);
      g.generateTexture(threatKey(t.threatId, cb), 60 * s, 48 * s);
    }
  }

  for (const d of Object.values(content.defenses)) {
    g.clear();
    const c = hex(colorOf(d, cb));
    if (d.kind === 'shield') {
      g.fillStyle(0x4a5a78).fillRoundedRect(8, 30, 48, 22, 6);
      g.fillStyle(c).fillCircle(32, 28, 14);
      g.fillStyle(0xffffff, 0.6).fillCircle(27, 23, 5);
    } else {
      g.fillStyle(0x4a5a78).fillRoundedRect(6, 34, 52, 18, 6);
      g.fillStyle(c).fillRoundedRect(22, 6, 20, 32, 6);
      g.fillStyle(0xffffff, 0.5).fillRect(27, 10, 4, 22);
    }
    g.generateTexture(defenseKey(d.defenseId, cb), 64, 54);
  }

  g.destroy();
}

export function drawBackdrop(scene: Phaser.Scene, world: WorldDef): void {
  const g = scene.add.graphics();
  g.fillGradientStyle(0x7cc8ff, 0x7cc8ff, 0xe4f6ff, 0xe4f6ff, 1).fillRect(0, 0, world.width, world.groundY);

  // Soft clouds.
  g.fillStyle(0xffffff, 0.8);
  for (const [x, y, s] of [[200, 140, 1], [620, 90, 0.8], [1150, 170, 1.2], [1450, 80, 0.7]]) {
    g.fillEllipse(x, y, 140 * s, 46 * s).fillEllipse(x + 45 * s, y - 18 * s, 90 * s, 50 * s);
  }

  // Rolling hills and ground.
  g.fillStyle(0x8fd47a).fillEllipse(250, world.groundY + 30, 700, 160).fillEllipse(1350, world.groundY + 30, 760, 170);
  g.fillStyle(0x6cbf5c).fillRect(0, world.groundY, world.width, world.height - world.groundY);
  g.fillStyle(0x5aa94c).fillRect(0, world.groundY, world.width, 6);
}

/** City buildings sitting on the ground across the base area. */
export function drawCity(scene: Phaser.Scene, world: WorldDef): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics();
  const left = world.base.x - world.base.width / 2;
  const colors = [0xffc36b, 0xff9f8a, 0x9fd6ff, 0xc3a6ff, 0xffe08a, 0x8fe3c5];
  const widths = [50, 40, 60, 45, 55, 42, 48];
  let x = left;
  let i = 0;
  while (x < left + world.base.width - 30) {
    const w = widths[i % widths.length];
    const hgt = 70 + ((i * 37) % 80);
    const top = world.groundY - hgt;
    g.fillStyle(colors[i % colors.length]).fillRoundedRect(x, top, w - 6, hgt, { tl: 8, tr: 8, bl: 0, br: 0 });
    g.fillStyle(0xffffff, 0.7);
    for (let wy = top + 12; wy < world.groundY - 16; wy += 20) {
      for (let wx = x + 8; wx < x + w - 16; wx += 14) g.fillRect(wx, wy, 7, 9);
    }
    x += w;
    i++;
  }
  return g;
}
