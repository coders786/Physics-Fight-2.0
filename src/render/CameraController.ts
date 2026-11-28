import type { SimulationWorld } from '../core/SimulationWorld';
import { PIXELS_PER_METER } from '../core/SimulationWorld';

export class CameraController {
  public x = 16.0;
  public y = 9.0;
  public zoom = 1.0;
  public trauma = 0.0;
  public killFlashTimer = 0.0;
  private shakeTime = 0;

  public addTrauma(amount: number, killFlash = false): void {
    this.trauma = Math.min(1.0, this.trauma + amount);
    if (killFlash) {
      this.killFlashTimer = 0.045;
    }
  }

  public update(world: SimulationWorld, dt: number): void {
    this.trauma = Math.max(0, this.trauma - 1.45 * dt);
    if (this.killFlashTimer > 0) {
      this.killFlashTimer = Math.max(0, this.killFlashTimer - dt);
    }
    this.shakeTime += dt * 42.0;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let count = 0;

    for (const ent of world.entities.entities.values()) {
      const include =
        (ent.fighter && ent.fighter.alive) ||
        (ent.enemy && ent.enemy.isBoss);
      if (!include) continue;
      const p = ent.body.translation();
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
      count++;
    }

    let targetX = world.arenaWidthM * 0.5;
    let targetY = world.arenaHeightM * 0.5;
    let targetZoom = 1.0;

    if (count > 0) {
      const margin = 2.5;
      minX -= margin;
      maxX += margin;
      minY -= margin;
      maxY += margin;

      targetX = (minX + maxX) * 0.5;
      targetY = (minY + maxY) * 0.5;

      const spanW = Math.max(12.0, maxX - minX);
      const spanH = Math.max(7.0, maxY - minY);
      const zoomX = 1280 / (spanW * PIXELS_PER_METER);
      const zoomY = 720 / (spanH * PIXELS_PER_METER);
      targetZoom = Math.max(0.70, Math.min(1.25, Math.min(zoomX, zoomY)));
    } else {
      const zoomX = 1280 / (world.arenaWidthM * PIXELS_PER_METER);
      targetZoom = Math.max(0.70, Math.min(1.0, zoomX));
    }

    const posAlpha = 1 - Math.exp(-7.5 * dt);
    const zoomAlpha = 1 - Math.exp(-5.0 * dt);
    this.x += (targetX - this.x) * posAlpha;
    this.y += (targetY - this.y) * posAlpha;
    this.zoom += (targetZoom - this.zoom) * zoomAlpha;
  }

  public getShakeOffsetPx(): { x: number; y: number } {
    if (this.trauma <= 0.001) return { x: 0, y: 0 };
    const mag = 18.0 * this.trauma * this.trauma;
    const nx = Math.sin(this.shakeTime * 1.7) * Math.cos(this.shakeTime * 0.9);
    const ny = Math.cos(this.shakeTime * 1.3) * Math.sin(this.shakeTime * 1.1);
    return { x: nx * mag, y: ny * mag };
  }

  public worldToScreen(wx: number, wy: number): { x: number; y: number } {
    const shake = this.getShakeOffsetPx();
    const scale = PIXELS_PER_METER * this.zoom;
    return {
      x: 640 + (wx - this.x) * scale + shake.x,
      y: 360 + (wy - this.y) * scale + shake.y
    };
  }

  public screenToWorld(sx: number, sy: number): { x: number; y: number } {
    const scale = PIXELS_PER_METER * this.zoom;
    return {
      x: this.x + (sx - 640) / scale,
      y: this.y + (sy - 360) / scale
    };
  }
}
