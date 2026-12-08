/**
 * PerformanceManager — Adaptive quality driven by DeviceDetector.
 *
 * Phaser 4 removed the `resolution` game-config option, so quality is applied via:
 *  - frame-rate target / limit (low-end devices step at 30 fps)
 *  - antialias + roundPixels (low-end devices skip AA)
 *  - particle budgets (see particleBudget())
 *
 * Usage:
 *   const info = DeviceDetector.detect();
 *   const config = { ...PerformanceManager.configFor(info), scene: [...] };
 *   const game = new Phaser.Game(config);
 *   PerformanceManager.apply(game); // runtime tweaks + log
 */

import Phaser from 'phaser';
import { DeviceDetector, type DeviceInfo } from './DeviceDetector';

export class PerformanceManager {
  /** Game-config fragments to merge before `new Phaser.Game(config)`. */
  static configFor(
    info: DeviceInfo = DeviceDetector.detect(),
  ): Pick<Phaser.Types.Core.GameConfig, 'fps' | 'render'> {
    const low = info.performanceTier === 'low';
    return {
      fps: {
        target: low ? 30 : 60,
        // Hard cap on low-end devices so the CPU/GPU gets breathing room
        limit: low ? 30 : 0,
      },
      render: {
        antialias: !low,
        pixelArt: false,
        roundPixels: low,
      },
    };
  }

  /** Runtime tweaks. Call once after `new Phaser.Game(config)`. */
  static apply(game: Phaser.Game): void {
    const info = DeviceDetector.detect();

    // Keep the loop target in sync with the tier (safe to change at any time)
    game.loop.targetFps = info.performanceTier === 'low' ? 30 : 60;

    if (info.isLowEnd) {
      // eslint-disable-next-line no-console
      console.info('[PerformanceManager] Low-end device — adaptive quality ON (30 fps, no AA)');
    }

    DeviceDetector.logSummary(info);
  }

  /** Returns particle budget for the current device. */
  static particleBudget(): number {
    return DeviceDetector.detect().recommendedParticleCount;
  }

  /** Enemy / entity count multiplier (1 = full). */
  static entityBudget(): number {
    const tier = DeviceDetector.detect().performanceTier;
    return tier === 'low' ? 0.5 : 1;
  }

  /**
   * FPS monitor — dev aid. Call from a scene's create().
   * Logs once every 2 s in dev builds and reports sustained drops via `onDrop`.
   */
  static createFpsMonitor(scene: Phaser.Scene, onDrop?: (fps: number) => void): void {
    const isDev = import.meta.env.DEV;
    let frames = 0;
    let last = performance.now();
    scene.events.on(Phaser.Scenes.Events.UPDATE, () => {
      frames++;
      const now = performance.now();
      if (now - last >= 2000) {
        const fps = Math.round((frames * 1000) / (now - last));
        if (isDev) {
          // eslint-disable-next-line no-console
          console.debug(`[FPS] ${fps}`);
        }
        if (fps < 30 && onDrop) onDrop(fps);
        frames = 0;
        last = now;
      }
    });
  }
}
