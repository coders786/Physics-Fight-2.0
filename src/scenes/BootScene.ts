import Phaser from 'phaser';
import { generateAllTextures } from '../gfx/ProceduralTextures';
import { poki } from '../services/poki';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('BootScene');
  }

  async create(): Promise<void> {
    if (this.game.renderer.type === Phaser.CANVAS) {
      const cr = this.game.renderer as Phaser.Renderer.Canvas.CanvasRenderer;
      if (cr.gameContext) {
        cr.gameContext.imageSmoothingEnabled = true;
        cr.gameContext.imageSmoothingQuality = 'high';
      }
    }
    generateAllTextures(this);
    await poki.init();
    this.scene.start('MenuScene');
  }
}
