import Phaser from 'phaser';
import { BootScene } from './scenes/BootScene';
import { MenuScene } from './scenes/MenuScene';
import { GameScene } from './scenes/GameScene';
import { DeviceDetector } from './systems/DeviceDetector';
import { PerformanceManager } from './systems/PerformanceManager';

/**
 * Phaser 4 2D Starter — entry point.
 * - Smart device detection drives scale + quality
 * - FIT scale mode works on phone, tablet, desktop, TV
 * - Matter physics for 2D
 * - No Next.js, no generic web dev — pure game engine
 */

const info = DeviceDetector.detect();

const config: Phaser.Types.Core.GameConfig = {
  type: info.supportsWebGL ? Phaser.AUTO : Phaser.CANVAS,
  parent: 'game-container',
  backgroundColor: '#0b0f1a',
  // Logical game size — ScaleManager FIT will letterbox to any screen
  width: 960,
  height: 540,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: 960,
    height: 540,
  },
  physics: {
    default: 'matter',
    matter: {
      gravity: { x: 0, y: 1 },
      debug: false,
      enableSleeping: false,
    },
  },
  // Adaptive quality from the device tier (fps target/limit, antialias, roundPixels)
  ...PerformanceManager.configFor(info),
  input: {
    // Multi-touch: joystick + buttons at once
    // (MobileControls adds extra pointers, this is the base)
    activePointers: 3,
    // Gamepad support (Xbox / PlayStation / Backbone / 8BitDo ...)
    gamepad: true,
  },
  scene: [BootScene, MenuScene, GameScene],
};

const game = new Phaser.Game(config);

// Runtime tweaks + device summary in the console
PerformanceManager.apply(game);

// Expose for debugging in console
(window as unknown as { __game?: Phaser.Game; __device?: unknown }).__game = game;
(window as unknown as { __device?: unknown }).__device = info;

// Prevent context menu on long-press (mobile)
document.addEventListener('contextmenu', (e) => e.preventDefault());

// Prevent double-tap zoom / scroll bounce
document.addEventListener(
  'touchmove',
  (e) => {
    if (e.cancelable) e.preventDefault();
  },
  { passive: false },
);

// Wake lock on Android Chrome — keep screen on during play
const wakeLock = async () => {
  try {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (t: string) => Promise<unknown> };
    };
    await nav.wakeLock?.request('screen');
  } catch {
    /* ignore */
  }
};
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void wakeLock();
});
void wakeLock();
