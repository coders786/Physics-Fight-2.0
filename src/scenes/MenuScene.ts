import Phaser from 'phaser';
import { DeviceDetector } from '../systems/DeviceDetector';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super('MenuScene');
  }

  create(): void {
    const { width, height } = this.scale;
    const info = DeviceDetector.detect();
    const cx = width / 2;

    // Background
    this.add.tileSprite(0, 0, width, height, 'bg-tile').setOrigin(0).setTileScale(4, 4);
    this.add.rectangle(0, 0, width, height, 0x0b0f1a, 0.35).setOrigin(0);

    // Title
    this.add
      .text(cx, height * 0.22, 'PHASER 4', {
        fontSize: '64px',
        color: '#38bdf8',
        fontStyle: 'bold',
        stroke: '#0b0f1a',
        strokeThickness: 6,
      })
      .setOrigin(0.5);
    this.add
      .text(cx, height * 0.22 + 52, '2D GAME STARTER', {
        fontSize: '22px',
        color: '#e2e8f0',
        fontStyle: 'bold',
      })
      .setOrigin(0.5);

    // Device badge
    const badgeY = height * 0.38;
    this.add
      .text(
        cx,
        badgeY,
        `${info.deviceClass.toUpperCase()} · ${info.os.toUpperCase()} · ${info.browser} · ${info.orientation.toUpperCase()}`,
        { fontSize: '13px', color: '#94a3b8', backgroundColor: '#1e293b', padding: { x: 12, y: 6 } },
      )
      .setOrigin(0.5);

    this.add
      .text(
        cx,
        badgeY + 30,
        info.isTouchDevice
          ? '👆 Touch controls ready — joystick + buttons enabled'
          : '⌨️ Keyboard ready — WASD / Arrows + Space / J / K',
        { fontSize: '14px', color: '#cbd5e1' },
      )
      .setOrigin(0.5);

    // Play button
    const btnY = height * 0.58;
    const btn = this.add
      .rectangle(cx, btnY, 220, 64, 0x38bdf8, 1)
      .setInteractive({ useHandCursor: true });
    const label = this.add
      .text(cx, btnY, '▶  PLAY', { fontSize: '26px', color: '#0b0f1a', fontStyle: 'bold' })
      .setOrigin(0.5);

    btn.on('pointerover', () => btn.setFillStyle(0x7dd3fc));
    btn.on('pointerout', () => btn.setFillStyle(0x38bdf8));
    btn.on('pointerdown', () => {
      this.cameras.main.flash(120, 56, 189, 248);
      this.scene.start('GameScene');
    });

    // Pulse animation
    this.tweens.add({ targets: [btn, label], scale: 1.05, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });

    // Footer hints
    this.add
      .text(cx, height - 36, 'Mobile native controls · Smart device detection · Matter physics · No Next.js', {
        fontSize: '11px',
        color: '#64748b',
      })
      .setOrigin(0.5);

    // Keyboard shortcut
    this.input.keyboard?.once('keydown-ENTER', () => this.scene.start('GameScene'));
    this.input.keyboard?.once('keydown-SPACE', () => this.scene.start('GameScene'));

    // Orientation hint for portrait phones
    if (info.isMobile && info.isPortrait) {
      this.add
        .text(cx, height * 0.72, '↻ Rotate for landscape — best experience', {
          fontSize: '13px',
          color: '#fbbf24',
        })
        .setOrigin(0.5);
    }

    // Fullscreen toggle (top-right, inside the safe area)
    if (info.supportsFullscreen) this.addFullscreenButton(info.safeArea);
  }

  private addFullscreenButton(safe: { top: number; right: number }): void {
    const x = this.scale.width - 30 - safe.right;
    const y = 30 + safe.top;
    const s = 8; // icon half-size

    // "Enter fullscreen" icon: corners pointing outwards
    const expand = this.add.graphics().setPosition(x, y);
    expand.lineStyle(3, 0xe2e8f0, 1);
    expand.beginPath();
    expand.moveTo(-s, -s / 2).lineTo(-s, -s).lineTo(-s / 2, -s);
    expand.moveTo(s / 2, -s).lineTo(s, -s).lineTo(s, -s / 2);
    expand.moveTo(s, s / 2).lineTo(s, s).lineTo(s / 2, s);
    expand.moveTo(-s / 2, s).lineTo(-s, s).lineTo(-s, s / 2);
    expand.strokePath();

    // "Exit fullscreen" icon: corners pointing inwards
    const compress = this.add.graphics().setPosition(x, y).setVisible(false);
    compress.lineStyle(3, 0xe2e8f0, 1);
    compress.beginPath();
    compress.moveTo(-s, -s / 2).lineTo(-s / 2, -s / 2).lineTo(-s / 2, -s);
    compress.moveTo(s, -s / 2).lineTo(s / 2, -s / 2).lineTo(s / 2, -s);
    compress.moveTo(s, s / 2).lineTo(s / 2, s / 2).lineTo(s / 2, s);
    compress.moveTo(-s, s / 2).lineTo(-s / 2, s / 2).lineTo(-s / 2, s);
    compress.strokePath();

    const sync = (): void => {
      const on = this.scale.isFullscreen;
      expand.setVisible(!on);
      compress.setVisible(on);
    };
    this.scale.on(Phaser.Scale.Events.ENTER_FULLSCREEN, sync);
    this.scale.on(Phaser.Scale.Events.LEAVE_FULLSCREEN, sync);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.ENTER_FULLSCREEN, sync);
      this.scale.off(Phaser.Scale.Events.LEAVE_FULLSCREEN, sync);
    });

    // Must be called from a user gesture (pointerdown) — browsers require it
    this.add
      .rectangle(x, y, 44, 44, 0x1e293b, 0.85)
      .setStrokeStyle(2, 0x475569)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.scale.toggleFullscreen());
  }
}
