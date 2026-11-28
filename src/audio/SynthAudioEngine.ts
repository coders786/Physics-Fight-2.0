import type { GameEvent } from '../core/EventBus';
import { createNoiseBuffer, playMaterialFoley, type VoiceHandle } from './SoundRecipes';

export class SynthAudioEngine {
  private ctx: AudioContext | null = null;
  private submix: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private activeVoices: VoiceHandle[] = [];
  public muted = false;
  public masterVolume = 0.75;

  public static readonly MAX_VOICES = 28;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.submix = this.ctx.createGain();
      this.submix.gain.value = this.muted ? 0 : this.masterVolume;

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -12;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.12;

      this.submix.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);
      this.noiseBuffer = createNoiseBuffer(this.ctx, 0.5);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.submix && this.ctx) {
      this.submix.gain.setTargetAtTime(muted ? 0 : this.masterVolume, this.ctx.currentTime, 0.01);
    }
  }

  public processEvents(events: GameEvent[]): void {
    if (this.muted || !this.ctx || !this.submix || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    // Prune expired voices
    this.activeVoices = this.activeVoices.filter((v) => v.endTime > now);

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'AudioCue') {
        this.triggerCue(ev.cueId, ev.intensity, ev.pitchMul);
      } else if (ev.type === 'WeaponFired') {
        const cue =
          ev.weaponId === 'l40_rail_sniper'
            ? 'laser_ping'
            : ev.weaponId === 'b88_bazooka'
              ? 'explosion'
              : ev.weaponId === 'flux_katana'
                ? 'parry_bell'
                : 'wood';
        this.triggerCue(cue, 0.55, 1.15);
      }
    }
  }

  private triggerCue(profile: string, intensity: number, pitchMul: number): void {
    if (!this.ctx || !this.submix || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Voice limiter (28 voices max)
    while (this.activeVoices.length >= SynthAudioEngine.MAX_VOICES) {
      let lowestIdx = 0;
      for (let i = 1; i < this.activeVoices.length; i++) {
        if (this.activeVoices[i].priority < this.activeVoices[lowestIdx].priority) {
          lowestIdx = i;
        }
      }
      const victim = this.activeVoices.splice(lowestIdx, 1)[0];
      try {
        victim.gainNode.gain.setTargetAtTime(0.0001, now, 0.005);
        victim.stop(now + 0.01);
      } catch {
        // Already stopped
      }
    }

    const spawned = playMaterialFoley(
      this.ctx,
      this.submix,
      this.noiseBuffer,
      profile,
      intensity,
      pitchMul
    );
    for (const v of spawned) {
      this.activeVoices.push(v);
    }
  }
}
