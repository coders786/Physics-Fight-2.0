import type { GameEvent } from '../core/EventBus';
import { PIXELS_PER_METER, type SimulationWorld } from '../core/SimulationWorld';
import { AtlasCache } from './AtlasCache';
import { BodyCraftRenderer } from './BodyCraftRenderer';
import { CameraController } from './CameraController';
import { DiegeticCueRenderer } from './DiegeticCueRenderer';
import { ExpressionRenderer } from './ExpressionRenderer';
import { HUDRenderer } from './HUDRenderer';
import { ParallaxBackdrop } from './ParallaxBackdrop';
import { ParticlePool } from './ParticlePool';
import { WeaponPropRenderer } from './WeaponPropRenderer';
import { WebGLPostPipeline } from './WebGLPostPipeline';

export class RendererOrchestrator {
  public readonly camera = new CameraController();
  public readonly particles = new ParticlePool();
  public readonly hud = new HUDRenderer();
  public readonly cues = new DiegeticCueRenderer();
  public readonly postFX: WebGLPostPipeline;

  private readonly sceneCanvas: HTMLCanvasElement;
  private readonly sceneCtx: CanvasRenderingContext2D;
  private readonly emissiveCanvas: HTMLCanvasElement;
  private readonly emissiveCtx: CanvasRenderingContext2D;
  private readonly hudCanvas: HTMLCanvasElement;
  private readonly hudCtx: CanvasRenderingContext2D;

  private readonly atlas = new AtlasCache();
  private readonly backdrop = new ParallaxBackdrop();
  private readonly expr = new ExpressionRenderer();
  private readonly bodyCraft: BodyCraftRenderer;
  private readonly weaponProp = new WeaponPropRenderer();

  public showHud = true;
  private timeSec = 0;

  constructor(displayCanvas: HTMLCanvasElement) {
    this.sceneCanvas = document.createElement('canvas');
    this.sceneCanvas.width = 1280;
    this.sceneCanvas.height = 720;
    this.sceneCtx = this.sceneCanvas.getContext('2d')!;

    this.emissiveCanvas = document.createElement('canvas');
    this.emissiveCanvas.width = 1280;
    this.emissiveCanvas.height = 720;
    this.emissiveCtx = this.emissiveCanvas.getContext('2d')!;

    this.hudCanvas = document.createElement('canvas');
    this.hudCanvas.width = 1280;
    this.hudCanvas.height = 720;
    this.hudCtx = this.hudCanvas.getContext('2d')!;

    this.bodyCraft = new BodyCraftRenderer(this.atlas, this.expr);
    this.postFX = new WebGLPostPipeline(displayCanvas);
  }

  public processEvents(events: GameEvent[]): void {
    this.particles.processEvents(events);
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'CameraTrauma') {
        this.camera.addTrauma(ev.amount, ev.killFlash);
      }
    }
  }

  public renderFrame(world: SimulationWorld, alpha: number, dt: number): void {
    this.timeSec += dt;
    this.camera.update(world, dt);
    this.particles.update(dt);

    // Clear buffers
    this.sceneCtx.clearRect(0, 0, 1280, 720);
    this.emissiveCtx.clearRect(0, 0, 1280, 720);

    // 1. 4-Plane Parallax Backdrop (screen space)
    this.backdrop.render(this.sceneCtx, world.currentArenaDef?.biomeId ?? 'dusk_teal', this.camera, this.timeSec);

    // 2. Transform both Scene & Emissive contexts to World Meters
    const scale = PIXELS_PER_METER * this.camera.zoom;
    const shake = this.camera.getShakeOffsetPx();
    const applyWorldTransform = (ctx: CanvasRenderingContext2D): void => {
      ctx.save();
      ctx.translate(640 + shake.x, 360 + shake.y);
      ctx.scale(scale, scale);
      ctx.translate(-this.camera.x, -this.camera.y);
    };

    applyWorldTransform(this.sceneCtx);
    applyWorldTransform(this.emissiveCtx);

    this.bodyCraft.renderWorld(
      this.sceneCtx,
      this.emissiveCtx,
      world,
      alpha,
      this.camera.zoom,
      this.timeSec
    );
    this.weaponProp.render(
      this.sceneCtx,
      this.emissiveCtx,
      world,
      alpha,
      this.camera.zoom,
      this.timeSec
    );
    this.particles.render(this.sceneCtx, this.emissiveCtx, this.camera.zoom);
    this.cues.renderWorldCues(this.sceneCtx, world, this.timeSec);

    this.sceneCtx.restore();
    this.emissiveCtx.restore();

    // 3. HUD & Screen-space Diegetic Cues on isolated Bypass Canvas
    if (this.showHud) {
      this.hud.render(this.hudCtx, world, dt);
      this.cues.renderScreenCues(this.hudCtx, world, this.camera);
    } else {
      this.hudCtx.clearRect(0, 0, 1280, 720);
    }

    // 4. WebGL2 5-Pass HDR Composite
    this.postFX.render(
      this.sceneCanvas,
      this.emissiveCanvas,
      this.hudCanvas,
      world.currentArenaDef?.biomeId ?? 'dusk_teal',
      this.camera,
      this.particles.shockwaves,
      this.timeSec
    );
  }
}
