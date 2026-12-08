import Phaser from 'phaser';
import { DeviceDetector } from '../systems/DeviceDetector';

/**
 * BootScene — Generates all textures procedurally (no external assets needed)
 * so the starter runs instantly. Swap these for real atlases in public/assets.
 */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('BootScene');
  }

  preload(): void {
    const info = DeviceDetector.detect();
    this.add
      .text(this.scale.width / 2, this.scale.height / 2 - 20, 'PHASER 4 · 2D STARTER', {
        fontSize: '28px',
        color: '#e2e8f0',
        fontStyle: 'bold',
      })
      .setOrigin(0.5);
    this.add
      .text(
        this.scale.width / 2,
        this.scale.height / 2 + 16,
        `${info.deviceClass} · ${info.os} · ${info.browser} · ${info.performanceTier} tier`,
        { fontSize: '14px', color: '#94a3b8' },
      )
      .setOrigin(0.5);

    // Hide the HTML boot overlay once Phaser is alive
    document.getElementById('boot-msg')?.classList.add('hidden');
  }

  create(): void {
    this.generateTextures();
    this.scene.start('MenuScene');
  }

  private generateTextures(): void {
    const g = this.make.graphics({ x: 0, y: 0 }, false);

    // Player — rounded square hero
    g.fillStyle(0x38bdf8, 1);
    g.fillRoundedRect(0, 0, 36, 36, 8);
    g.fillStyle(0x0ea5e9, 1);
    g.fillRoundedRect(0, 24, 36, 12, { tl: 0, tr: 0, bl: 8, br: 8 });
    g.fillStyle(0xffffff, 1);
    g.fillCircle(12, 14, 4);
    g.fillCircle(24, 14, 4);
    g.generateTexture('player', 36, 36);
    g.clear();

    // Enemy — spiky red blob
    g.fillStyle(0xf87171, 1);
    g.fillCircle(18, 18, 16);
    g.fillStyle(0xef4444, 1);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.fillTriangle(
        18 + Math.cos(a) * 12, 18 + Math.sin(a) * 12,
        18 + Math.cos(a + 0.3) * 12, 18 + Math.sin(a + 0.3) * 12,
        18 + Math.cos(a + 0.15) * 22, 18 + Math.sin(a + 0.15) * 22,
      );
    }
    g.fillStyle(0xffffff, 1);
    g.fillCircle(12, 15, 3);
    g.fillCircle(24, 15, 3);
    g.generateTexture('enemy', 36, 36);
    g.clear();

    // Coin / pickup
    g.fillStyle(0xfbbf24, 1);
    g.fillCircle(10, 10, 9);
    g.fillStyle(0xf59e0b, 1);
    g.fillCircle(10, 10, 6);
    g.generateTexture('coin', 20, 20);
    g.clear();

    // Platform tile
    g.fillStyle(0x334155, 1);
    g.fillRoundedRect(0, 0, 64, 20, 4);
    g.fillStyle(0x475569, 1);
    g.fillRoundedRect(0, 0, 64, 6, 4);
    g.generateTexture('platform', 64, 20);
    g.clear();

    // Particle dot
    g.fillStyle(0xffffff, 1);
    g.fillCircle(4, 4, 4);
    g.generateTexture('dot', 8, 8);
    g.clear();

    // Background tile (solid bands — works in both WebGL and Canvas renderers)
    g.fillStyle(0x0f172a, 1);
    g.fillRect(0, 0, 32, 32);
    g.fillStyle(0x1e293b, 1);
    g.fillRect(0, 16, 32, 16);
    g.generateTexture('bg-tile', 32, 32);
    g.clear();

    g.destroy();
  }
}
