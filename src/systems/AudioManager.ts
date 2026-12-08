/**
 * AudioManager — Tiny WebAudio helper.
 * Handles iOS autoplay unlock (must resume on first touch) + mute toggle.
 */

import Phaser from 'phaser';

export class AudioManager {
  private scene: Phaser.Scene;
  private muted = false;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.unlockOnFirstTouch();
  }

  private unlockOnFirstTouch(): void {
    // `scene.sound` is a union of NoAudio / HTML5Audio / WebAudio managers,
    // so only WebAudio exposes `context`. Narrow it loosely and no-op otherwise.
    type UnlockableSound = { context?: AudioContext; unlock?: () => void };

    const unlock = () => {
      try {
        const sm = this.scene.sound as unknown as UnlockableSound;
        const ctx = sm.context;
        if (ctx && ctx.state === 'suspended') void ctx.resume();
        sm.unlock?.();
      } catch {
        /* ignore */
      }
    };
    this.scene.input.once('pointerdown', unlock);
    window.addEventListener('touchend', unlock, { once: true, passive: true });
  }

  /** Plays a sound loaded in the scene's preload(). No-op if the key was never loaded. */
  play(key: string, volume = 1): void {
    if (this.muted || !this.scene.cache.audio.exists(key)) return;
    this.scene.sound.play(key, { volume });
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.scene.sound.mute = this.muted;
    return this.muted;
  }

  get isMuted(): boolean {
    return this.muted;
  }
}
