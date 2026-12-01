declare global {
  interface Window {
    PokiSDK?: {
      init: () => Promise<void>;
      gameLoadingFinished: () => void;
      gameplayStart: () => void;
      gameplayStop: () => void;
      commercialBreak: (onPause?: () => void) => Promise<void>;
      rewardedBreak: (onPause?: () => void) => Promise<boolean>;
      happyTime?: (intensity?: number) => void;
    };
  }
}

class PokiService {
  private initialized = false;
  private inGameplay = false;

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    if (typeof window !== 'undefined' && window.PokiSDK) {
      try {
        await window.PokiSDK.init();
        window.PokiSDK.gameLoadingFinished();
      } catch {
        // Adblock or standalone environment — continue smoothly
      }
    }
  }

  gameplayStart(): void {
    if (this.inGameplay) return;
    this.inGameplay = true;
    try {
      window.PokiSDK?.gameplayStart();
    } catch {
      // no-op
    }
  }

  gameplayStop(): void {
    if (!this.inGameplay) return;
    this.inGameplay = false;
    try {
      window.PokiSDK?.gameplayStop();
    } catch {
      // no-op
    }
  }

  happyTime(intensity = 0.8): void {
    try {
      window.PokiSDK?.happyTime?.(intensity);
    } catch {
      // no-op
    }
  }

  async commercialBreak(onPauseAudio?: () => void, onResumeAudio?: () => void): Promise<void> {
    if (!window.PokiSDK) return;
    try {
      onPauseAudio?.();
      await window.PokiSDK.commercialBreak();
    } catch {
      // no-op
    } finally {
      onResumeAudio?.();
    }
  }
}

export const poki = new PokiService();
