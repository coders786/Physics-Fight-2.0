import { storage } from '../services/storage';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private sharedNoiseBuf: AudioBuffer | null = null;
  private bgmTimer: number | null = null;
  private step = 0;
  private isMenuBgm = true;
  private activeVoices = 0;
  private lastPlayedAt = new Map<string, number>();

  private ensureCtx(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        this.ctx = new AC();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.ctx && !this.sharedNoiseBuf) {
      // Pre-bake ONE 1.0s noise buffer once at init — zero allocations during gameplay!
      const len = this.ctx.sampleRate;
      this.sharedNoiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const ch = this.sharedNoiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        ch[i] = Math.random() * 2 - 1;
      }
    }
    return this.ctx;
  }

  unlock(): void {
    this.ensureCtx();
  }

  private throttle(tag: string, minGapMs = 28): boolean {
    const now = performance.now();
    const prev = this.lastPlayedAt.get(tag) ?? 0;
    if (now - prev < minGapMs) return false;
    this.lastPlayedAt.set(tag, now);
    return true;
  }

  private canSfx(): boolean {
    return storage.get().soundOn && this.activeVoices < 12;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType = 'triangle',
    vol = 0.15,
    endFreq?: number,
    delay = 0
  ): void {
    if (!this.canSfx()) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;

    this.activeVoices++;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(24, freq), t0);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, endFreq), t0 + duration);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {}
    };
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  private noise(duration: number, vol = 0.14, filterFreq = 1200, delay = 0): void {
    if (!this.canSfx()) return;
    const ctx = this.ensureCtx();
    if (!ctx || !this.sharedNoiseBuf) return;

    this.activeVoices++;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.sharedNoiseBuf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, t0);
    filter.Q.value = 1.1;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      try {
        src.disconnect();
        filter.disconnect();
        gain.disconnect();
      } catch {}
    };
    src.start(t0, Math.random() * Math.max(0, 0.8 - duration), duration + 0.02);
  }

  playClick(): void {
    if (!this.throttle('click', 25)) return;
    this.tone(620, 0.055, 'square', 0.09, 920);
  }

  playUnlock(): void {
    [523, 659, 784, 1046].forEach((f, i) => {
      this.tone(f, 0.13, 'triangle', 0.14, f * 1.04, i * 0.065);
    });
  }

  playJump(): void {
    if (!this.throttle('jump', 35)) return;
    this.tone(240, 0.13, 'sine', 0.13, 620);
  }

  playDash(): void {
    if (!this.throttle('dash', 40)) return;
    this.noise(0.11, 0.14, 2100);
    this.tone(520, 0.11, 'sawtooth', 0.1, 170);
  }

  playShieldBlock(): void {
    if (!this.throttle('block', 35)) return;
    this.tone(920, 0.09, 'sine', 0.15, 1480);
    this.tone(460, 0.11, 'triangle', 0.11, 660);
  }

  playBonk(): void {
    if (!this.throttle('bonk', 28)) return;
    this.tone(320, 0.11, 'sine', 0.2, 95);
    this.noise(0.06, 0.12, 900);
  }

  playPunch(): void {
    if (!this.throttle('punch', 28)) return;
    this.tone(190, 0.085, 'triangle', 0.18, 65);
    this.noise(0.055, 0.12, 1050);
  }

  playHeavyHit(): void {
    if (!this.throttle('heavy', 35)) return;
    this.duckBgm(185);
    this.tone(145, 0.2, 'sawtooth', 0.22, 36);
    this.noise(0.16, 0.2, 620);
  }

  playSqueak(): void {
    if (!this.throttle('squeak', 45)) return;
    this.tone(980, 0.065, 'sine', 0.15, 1680);
    this.tone(1520, 0.075, 'sine', 0.13, 880, 0.055);
  }

  playLaser(): void {
    if (!this.throttle('laser', 28)) return;
    this.tone(1180, 0.1, 'sawtooth', 0.11, 240);
  }

  playGunshot(heavy = false): void {
    if (!this.throttle('gun', 28)) return;
    this.noise(heavy ? 0.18 : 0.09, heavy ? 0.22 : 0.15, heavy ? 680 : 1550);
    this.tone(heavy ? 150 : 320, heavy ? 0.15 : 0.075, 'square', 0.14, 48);
  }

  playPortalWarp(): void {
    if (!this.throttle('portal', 50)) return;
    this.tone(330, 0.2, 'sine', 0.15, 1280);
    this.tone(660, 0.2, 'triangle', 0.1, 240, 0.04);
  }

  playPianoDropWhistle(): void {
    if (!this.throttle('whistle', 120)) return;
    this.tone(1320, 0.32, 'sine', 0.11, 290);
  }

  playPianoCrash(): void {
    if (!this.throttle('piano', 70)) return;
    this.duckBgm(240);
    const notes = [130.8, 164.8, 196.0, 233.1, 261.6, 311.1, 392.0];
    notes.forEach((n) => {
      this.tone(n, 0.55, 'sawtooth', 0.065, n * 0.985);
    });
    this.noise(0.26, 0.22, 820);
  }

  playSlip(): void {
    if (!this.throttle('slip', 60)) return;
    this.tone(360, 0.1, 'sine', 0.16, 1250);
    this.tone(1250, 0.13, 'sine', 0.15, 260, 0.09);
  }

  playExplosion(): void {
    if (!this.throttle('boom', 45)) return;
    this.noise(0.32, 0.24, 420);
    this.tone(115, 0.28, 'sawtooth', 0.22, 28);
  }

  playGlassCrack(): void {
    if (!this.throttle('glass', 35)) return;
    this.noise(0.08, 0.14, 3400);
    this.tone(1650, 0.06, 'square', 0.08, 920);
  }

  playGlassShatter(): void {
    if (!this.throttle('shatter', 55)) return;
    this.noise(0.22, 0.2, 3800);
    [1820, 2240, 1480].forEach((f, i) => {
      this.tone(f, 0.09, 'triangle', 0.09, f * 0.65, i * 0.03);
    });
  }

  playPickup(): void {
    if (!this.throttle('pickup', 40)) return;
    this.tone(520, 0.07, 'triangle', 0.13, 780);
    this.tone(780, 0.09, 'triangle', 0.13, 1060, 0.055);
  }

  playHarpoon(): void {
    if (!this.throttle('harpoon', 45)) return;
    this.noise(0.07, 0.14, 2400);
    this.tone(240, 0.14, 'sawtooth', 0.14, 920);
  }

  playFreezeRay(): void {
    if (!this.throttle('freeze', 32)) return;
    this.tone(1180, 0.11, 'sine', 0.11, 1860);
    this.noise(0.06, 0.08, 4200);
  }

  playTeslaZap(): void {
    if (!this.throttle('tesla', 40)) return;
    this.tone(680, 0.09, 'sawtooth', 0.13, 140);
    this.tone(1420, 0.07, 'square', 0.09, 420, 0.025);
    this.noise(0.07, 0.14, 3100);
  }

  playMagnetPulse(): void {
    if (!this.throttle('magnet', 45)) return;
    this.tone(180, 0.22, 'triangle', 0.16, 480);
    this.tone(360, 0.18, 'sine', 0.11, 160, 0.03);
  }

  playSqueakyHammer(): void {
    if (!this.throttle('squeak', 45)) return;
    this.tone(920, 0.07, 'sine', 0.16, 1780);
    this.tone(1780, 0.09, 'sine', 0.15, 740, 0.065);
    this.noise(0.11, 0.18, 620);
  }

  playDryFire(): void {
    if (!this.throttle('dryfire', 110)) return;
    this.tone(310, 0.04, 'square', 0.11, 145);
    this.noise(0.025, 0.08, 1800);
  }

  playClash(): void {
    if (!this.throttle('clash', 80)) return;
    this.duckBgm(180);
    this.tone(1420, 0.12, 'triangle', 0.18, 620);
    this.tone(2120, 0.09, 'sine', 0.12, 980, 0.02);
    this.noise(0.08, 0.14, 2400);
  }

  playKoSlowMo(): void {
    this.duckBgm(360);
    this.tone(420, 0.48, 'sawtooth', 0.2, 52);
    this.noise(0.35, 0.22, 520);
  }

  private bgmDuckUntilMs = 0;

  duckBgm(durationMs = 180): void {
    this.bgmDuckUntilMs = Math.max(
      this.bgmDuckUntilMs,
      performance.now() + durationMs
    );
  }

  playWinFanfare(): void {
    const melody = [523.25, 659.25, 783.99, 1046.5];
    melody.forEach((f, idx) => {
      this.tone(f, idx === 3 ? 0.38 : 0.13, 'triangle', 0.15, f, idx * 0.1);
    });
  }

  startBgm(menuMode: boolean): void {
    this.isMenuBgm = menuMode;
    if (!storage.get().musicOn) {
      this.stopBgm();
      return;
    }
    if (this.bgmTimer !== null) return;

    this.bgmTimer = window.setInterval(() => {
      if (!storage.get().musicOn) {
        this.stopBgm();
        return;
      }
      const ctx = this.ctx;
      if (!ctx || ctx.state !== 'running' || this.activeVoices > 12) return;

      const menuNotes = [261.6, 329.6, 392.0, 523.3, 392.0, 329.6, 293.7, 349.2];
      const fightNotes = [196.0, 233.1, 261.6, 293.7, 311.1, 293.7, 261.6, 392.0];
      const seq = this.isMenuBgm ? menuNotes : fightNotes;
      const freq = seq[this.step % seq.length];
      const duckMult = performance.now() < this.bgmDuckUntilMs ? 0.62 : 1.0;

      this.tone(freq * 0.5, 0.12, 'triangle', 0.042 * duckMult);
      if (this.step % 2 === 0) {
        this.tone(freq, 0.09, 'square', 0.025 * duckMult);
      }
      this.step++;
    }, 220);
  }

  stopBgm(): void {
    if (this.bgmTimer !== null) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }
}

export const sound = new SoundEngine();
