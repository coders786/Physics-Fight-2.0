import { SynthAudioEngine } from './audio/SynthAudioEngine';
import { ensureRapierInitialized, FIXED_DT, SimulationWorld } from './core/SimulationWorld';
import { InputManager } from './input/InputManager';
import { VirtualAICommander } from './input/VirtualAICommander';
import { RendererOrchestrator } from './render/RendererOrchestrator';
import { bootTitlePlayground } from './ui/TitlePlayground';
import { VisualMenuOverlay } from './ui/VisualMenuOverlay';

async function bootstrap(): Promise<void> {
  await ensureRapierInitialized();

  const canvas = document.getElementById('display-canvas') as HTMLCanvasElement | null;
  const overlayEl = document.getElementById('ui-overlay') as HTMLElement | null;
  if (!canvas || !overlayEl) {
    throw new Error('Missing #display-canvas or #ui-overlay in index.html');
  }

  const world = new SimulationWorld(0x20261128, 'versus_duel');
  const input = new InputManager();
  const ai = new VirtualAICommander();
  const audio = new SynthAudioEngine();
  const renderer = new RendererOrchestrator(canvas);
  renderer.showHud = false; // Title playground starts without corner HUD until a match starts

  input.attach(canvas);
  bootTitlePlayground(world);

  const menu = new VisualMenuOverlay(overlayEl, world, renderer, input, audio);

  // Unlock WebAudio on first pointer/key gesture
  const unlockOnce = (): void => {
    audio.unlock();
  };
  window.addEventListener('pointerdown', unlockOnce, { once: true });
  window.addEventListener('keydown', unlockOnce, { once: true });

  // ESC pause toggle
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape') return;
    if (menu.screen === 'PLAYING') menu.setScreen('PAUSED');
    else if (menu.screen === 'PAUSED') menu.setScreen('PLAYING');
  });

  const reloadForgeArena = (): void => {
    world.startMatch(menu.forge.spec, 'arena_forge', [
      {
        playerIndex: 0,
        shapeId: menu.slots[0].shapeId,
        isBot: false,
        teamId: 0,
        weaponId: menu.slots[0].weaponId
      }
    ]);
  };

  // Arena Forge canvas click placement/erasing
  canvas.addEventListener('mousedown', (e) => {
    if (menu.screen !== 'FORGE') return;
    const rect = canvas.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 1280;
    const sy = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 720;
    const wPos = renderer.camera.screenToWorld(sx, sy);

    if (e.button === 0) {
      menu.forge.addBlockAtWorld(wPos.x, wPos.y);
      reloadForgeArena();
    } else if (e.button === 2) {
      if (menu.forge.removeNearestBlock(wPos.x, wPos.y)) {
        reloadForgeArena();
      }
    }
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  let lastTimeMs = performance.now();
  let accumulator = 0;
  let lastWinner: number | null = null;

  const loop = (nowMs: number): void => {
    const rawDt = Math.min(0.1, (nowMs - lastTimeMs) / 1000);
    lastTimeMs = nowMs;

    const paused =
      menu.screen === 'PAUSED' || menu.screen === 'SETUP' || menu.screen === 'SETTINGS';

    if (!paused) {
      accumulator += rawDt;
      let guard = 0;
      while (accumulator >= FIXED_DT && guard < 5) {
        guard++;
        input.updateMouseWorld((sx, sy) => renderer.camera.screenToWorld(sx, sy));

        // Feed one CommandFrame per fighter before the deterministic fixed step
        for (const ent of world.entities.entities.values()) {
          if (!ent.fighter) continue;
          const cmd = ent.fighter.isBot
            ? ai.generateCommand(world, ent)
            : input.samplePlayerInput(ent.fighter.playerIndex);
          world.setCommandFrame(ent.id, cmd);
        }

        world.stepFixed(FIXED_DT);

        const events = world.events.drain();
        renderer.processEvents(events);
        audio.processEvents(events);
        input.endTick();
        accumulator -= FIXED_DT;
      }
      if (accumulator > FIXED_DT * 5) accumulator = 0; // recover from long tab stalls

      if (menu.screen === 'PLAYING' && world.modeState.winnerPlayerIndex !== lastWinner) {
        lastWinner = world.modeState.winnerPlayerIndex;
        menu.renderUI();
      }
    }

    const alpha = Math.max(0, Math.min(1, accumulator / FIXED_DT));
    renderer.renderFrame(world, alpha, rawDt);
    requestAnimationFrame(loop);
  };

  requestAnimationFrame(loop);
}

void bootstrap();
