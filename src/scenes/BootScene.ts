import Phaser from 'phaser';
import type { AppContext } from '../app/AppContext';
import { generateTextures } from './art';

export class BootScene extends Phaser.Scene {
  constructor(private readonly ctx: AppContext) {
    super('Boot');
  }

  create(): void {
    generateTextures(this, this.ctx.content);
    this.scene.start('Menu');
  }
}
