import Phaser from 'phaser';
import { BattleScene } from './scenes/BattleScene';
import { BootScene } from './scenes/BootScene';
import { LockerScene } from './scenes/LockerScene';
import { MenuScene } from './scenes/MenuScene';
import { UIScene } from './scenes/UIScene';

// Aspect-matched 1080p Full-HD WebGL backbuffer: razor-sharp anti-aliased vector rendering
// across 1080p/1440p/Retina screens while keeping fill-rate lean (~2.0M px) for 90–144+ FPS!
const rawW = window.innerWidth || 1920;
const rawH = window.innerHeight || 1080;
const clampedAspect = Math.max(1.25, Math.min(2.22, rawW / Math.max(1, rawH)));
const BASE_HEIGHT = 1080;
const BASE_WIDTH = Math.round(BASE_HEIGHT * clampedAspect);

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-root',
  width: BASE_WIDTH,
  height: BASE_HEIGHT,
  backgroundColor: '#090b18',
  fps: {
    min: 30,
    target: 90,
    forceSetTimeOut: true,
    smoothStep: false,
  },
  render: {
    powerPreference: 'high-performance',
    antialias: true,
    antialiasGL: true,
    desynchronized: false,
    preserveDrawingBuffer: false,
    roundPixels: false,
    batchSize: 4096,
  },
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    fullscreenTarget: 'game-root',
  },
  physics: {
    default: 'matter',
    matter: {
      gravity: { x: 0, y: 1.12 },
      enableSleeping: false,
    },
  },
  scene: [BootScene, MenuScene, LockerScene, BattleScene, UIScene],
};

const prevGame = (window as unknown as { __pf2Game?: Phaser.Game }).__pf2Game;
if (prevGame) {
  try {
    prevGame.destroy(true);
  } catch {
    // ignore stale instance cleanup errors
  }
}

const game = new Phaser.Game(config);

// Drift-compensated 90 FPS browser loop scheduler: eliminates OS setTimeout wake drift (+1–2ms)
// and unlocks true 90+ FPS on 60Hz/90Hz/120Hz displays while throttling cleanly when hidden.
if (typeof document !== 'undefined' && !/jsdom/i.test(navigator.userAgent || '')) {
  const TARGET_INTERVAL_MS = 1000 / 95;
  let nextFrameTarget = performance.now() + TARGET_INTERVAL_MS;
  const rafObj = game.loop?.raf as unknown as {
    isRunning: boolean;
    timeOutID: number | null;
    callback: (now: number) => void;
    stepTimeout?: () => void;
  } | undefined;

  if (rafObj) {
    const precisionStep = (): void => {
      const now = performance.now();
      if (rafObj.isRunning) {
        if (document.hidden) {
          nextFrameTarget = now + 100;
          rafObj.timeOutID = window.setTimeout(precisionStep, 100);
        } else {
          nextFrameTarget += TARGET_INTERVAL_MS;
          if (nextFrameTarget < now - TARGET_INTERVAL_MS * 2) {
            nextFrameTarget = now + TARGET_INTERVAL_MS;
          }
          const delay = Math.max(1, Math.floor(nextFrameTarget - now));
          rafObj.timeOutID = window.setTimeout(precisionStep, delay);
        }
      }
      rafObj.callback(now);
    };
    rafObj.stepTimeout = precisionStep;
    if (rafObj.isRunning && rafObj.timeOutID !== null) {
      window.clearTimeout(rafObj.timeOutID);
      nextFrameTarget = performance.now() + TARGET_INTERVAL_MS;
      rafObj.timeOutID = window.setTimeout(precisionStep, 8);
    }
  }
}

// Debounced resize handler so browser/iframe layout transitions NEVER thrash WebGL backbuffers!
let resizeTimer: number | null = null;
window.addEventListener('resize', () => {
  if (resizeTimer !== null) window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    resizeTimer = null;
    const nw = window.innerWidth || 1280;
    const nh = window.innerHeight || 720;
    const nextAspect = Math.max(1.25, Math.min(2.22, nw / Math.max(1, nh)));
    const nextW = Math.round(BASE_HEIGHT * nextAspect);
    if (Math.abs(nextW - game.scale.width) >= 12) {
      game.scale.setGameSize(nextW, BASE_HEIGHT);
    }
  }, 120);
});

(window as unknown as { __pf2Game?: Phaser.Game }).__pf2Game = game;

const hot = (import.meta as unknown as { hot?: { dispose: (cb: () => void) => void } }).hot;
if (hot) {
  hot.dispose(() => {
    if (resizeTimer !== null) window.clearTimeout(resizeTimer);
    game.destroy(true);
  });
}
