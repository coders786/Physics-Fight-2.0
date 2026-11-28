import { POSTFX_REGISTRY } from '../registries/PostFXRegistry';
import type { CameraController } from './CameraController';

export class ParallaxBackdrop {
  public render(
    ctx: CanvasRenderingContext2D,
    biomeId: string,
    camera: CameraController,
    timeSec: number
  ): void {
    const preset = POSTFX_REGISTRY[biomeId] ?? POSTFX_REGISTRY.dusk_teal;
    const W = 1280;
    const H = 720;

    // Plane 1: Sky Gradient
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, preset.skyTop);
    sky.addColorStop(1, preset.skyBottom);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // Celestial & Biome Accents
    ctx.save();
    if (preset.hasStars) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
      for (let s = 0; s < 36; s++) {
        const sx = ((s * 233) % W);
        const sy = ((s * 97) % 340);
        const twinkle = 0.4 + 0.6 * Math.abs(Math.sin(timeSec * 1.5 + s));
        ctx.globalAlpha = twinkle;
        ctx.fillRect(sx, sy, 2, 2);
      }
      ctx.globalAlpha = 1;
    }

    if (preset.hasFurnaceGlow) {
      const furn = ctx.createRadialGradient(640, 660, 20, 640, 660, 440);
      furn.addColorStop(0, preset.sunDiscColor);
      furn.addColorStop(0.25, 'rgba(255, 107, 43, 0.35)');
      furn.addColorStop(1, 'rgba(255, 107, 43, 0)');
      ctx.fillStyle = furn;
      ctx.fillRect(0, 180, W, H - 180);
    } else if (preset.hasWireframeRing) {
      ctx.strokeStyle = 'rgba(63, 224, 208, 0.16)';
      ctx.lineWidth = 1.4;
      const shift = ((camera.x - 16) * 8) % 64;
      for (let x = -shift; x < W; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      for (let y = 0; y < H; y += 64) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
    } else {
      const sunGrad = ctx.createRadialGradient(960, 145, 10, 960, 145, 140);
      sunGrad.addColorStop(0, preset.sunDiscColor);
      sunGrad.addColorStop(0.35, 'rgba(255, 230, 153, 0.32)');
      sunGrad.addColorStop(1, 'rgba(255, 230, 153, 0)');
      ctx.fillStyle = sunGrad;
      ctx.beginPath();
      ctx.arc(960, 145, 140, 0, Math.PI * 2);
      ctx.fill();
    }

    if (preset.hasClouds) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      for (let c = 0; c < 5; c++) {
        const cx = ((c * 320 + timeSec * 10 - (camera.x - 16) * 4) % (W + 200) + W + 200) % (W + 200) - 100;
        const cy = 90 + (c % 3) * 45;
        ctx.beginPath();
        ctx.arc(cx, cy, 34, 0, Math.PI * 2);
        ctx.arc(cx + 32, cy - 10, 42, 0, Math.PI * 2);
        ctx.arc(cx + 68, cy, 30, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // Plane 2: Far Silhouette Skyline (0.08x parallax)
    const camDx = (camera.x - 16) * 40;
    const camDy = (camera.y - 9) * 40;
    this.drawSkylineLayer(ctx, preset.farCityColor, camDx * 0.08, camDy * 0.04, 340, 110, 0, false, preset.windowGlowColor, 0);

    // Plane 3: Mid Silhouette Skyline (0.22x parallax) + lit windows
    this.drawSkylineLayer(
      ctx,
      preset.midCityColor,
      camDx * 0.22,
      camDy * 0.11,
      440,
      88,
      17,
      preset.windowDensity > 0,
      preset.windowGlowColor,
      preset.windowDensity
    );

    // Plane 4: Distant Architectural Girders (0.45x parallax)
    ctx.save();
    ctx.strokeStyle = preset.girderColor;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 10;
    const girderStep = 260;
    const gOff = ((-camDx * 0.45) % girderStep + girderStep) % girderStep;
    for (let x = gOff - girderStep; x < W + girderStep; x += girderStep) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 40, H);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + 40, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    ctx.restore();

    // Ambient Dust Motes
    ctx.save();
    ctx.fillStyle = preset.ambientDustColor;
    ctx.globalAlpha = 0.32;
    for (let i = 0; i < 22; i++) {
      const mx = ((i * 197 + timeSec * 14 - camDx * 0.3) % W + W) % W;
      const my = ((i * 113 + Math.sin(timeSec * 0.7 + i) * 18) % H + H) % H;
      ctx.beginPath();
      ctx.arc(mx, my, (i % 3) + 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawSkylineLayer(
    ctx: CanvasRenderingContext2D,
    color: string,
    offsetX: number,
    offsetY: number,
    baseY: number,
    bWidth: number,
    seed: number,
    withWindows: boolean,
    windowColor: string,
    windowDensity: number
  ): void {
    const W = 1280;
    const H = 720;
    const startIdx = Math.floor(offsetX / bWidth) - 1;
    const count = Math.ceil(W / bWidth) + 3;

    ctx.fillStyle = color;
    for (let i = 0; i < count; i++) {
      const bi = startIdx + i;
      const hash = Math.abs(Math.sin((bi + seed) * 12.9898) * 43758.5453);
      const frac = hash - Math.floor(hash);
      const bx = bi * bWidth - offsetX;
      const by = baseY + (1 - frac) * 120 - offsetY;

      ctx.fillRect(bx, by, bWidth + 2, H - by + 40);

      if (frac > 0.65) {
        ctx.fillRect(bx + bWidth * 0.35, by - 26, 6, 26);
      } else if (frac < 0.3) {
        ctx.fillRect(bx + 10, by - 14, bWidth - 20, 14);
      }

      if (withWindows) {
        ctx.save();
        ctx.fillStyle = windowColor;
        ctx.globalAlpha = 0.45;
        for (let wy = by + 16; wy < H - 40; wy += 24) {
          for (let wx = bx + 12; wx < bx + bWidth - 14; wx += 18) {
            const wh = Math.abs(Math.sin(wx * 0.31 + wy * 0.19) * 100);
            if (wh - Math.floor(wh) < windowDensity * 1.8) {
              ctx.fillRect(wx, wy, 7, 10);
            }
          }
        }
        ctx.restore();
        ctx.fillStyle = color;
      }
    }
  }
}
