import type { GameEvent } from '../core/EventBus';
import { PIXELS_PER_METER } from '../core/SimulationWorld';

export interface ActiveBeamTrace {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  widthPx: number;
  life: number;
  maxLife: number;
  style: 'laser' | 'lightning' | 'plasma' | 'sonic' | 'tether';
}

export interface ActiveShockwave {
  worldX: number;
  worldY: number;
  maxRadiusM: number;
  age: number;
  duration: number;
  amplitude: number;
}

export class ParticlePool {
  public static readonly CAPACITY = 4096;

  private px = new Float32Array(ParticlePool.CAPACITY);
  private py = new Float32Array(ParticlePool.CAPACITY);
  private vx = new Float32Array(ParticlePool.CAPACITY);
  private vy = new Float32Array(ParticlePool.CAPACITY);
  private size = new Float32Array(ParticlePool.CAPACITY);
  private life = new Float32Array(ParticlePool.CAPACITY);
  private maxLife = new Float32Array(ParticlePool.CAPACITY);
  private gravMul = new Float32Array(ParticlePool.CAPACITY);
  private emissive = new Uint8Array(ParticlePool.CAPACITY);
  private colors: string[] = new Array(ParticlePool.CAPACITY).fill('#FFFFFF');
  private cursor = 0;

  public beams: ActiveBeamTrace[] = [];
  public shockwaves: ActiveShockwave[] = [];
  private seed = 0x9e3779b9;

  private nextRand(): number {
    let t = (this.seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  public spawnBurst(
    x: number,
    y: number,
    baseVx: number,
    baseVy: number,
    count: number,
    color: string,
    sizePx: number,
    lifeSec: number,
    spreadRad: number,
    isEmissive: boolean,
    gravityMul: number
  ): void {
    const baseAngle = Math.atan2(baseVy, baseVx);
    const baseSpd = Math.hypot(baseVx, baseVy);
    for (let i = 0; i < count; i++) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % ParticlePool.CAPACITY;

      const ang = baseAngle + (this.nextRand() - 0.5) * spreadRad * 2;
      const spd = (baseSpd > 0.2 ? baseSpd : 3.5) * (0.4 + this.nextRand() * 1.1);

      this.px[idx] = x;
      this.py[idx] = y;
      this.vx[idx] = Math.cos(ang) * spd;
      this.vy[idx] = Math.sin(ang) * spd;
      this.size[idx] = sizePx * (0.7 + this.nextRand() * 0.6);
      this.life[idx] = lifeSec * (0.75 + this.nextRand() * 0.5);
      this.maxLife[idx] = this.life[idx];
      this.gravMul[idx] = gravityMul;
      this.emissive[idx] = isEmissive ? 1 : 0;
      this.colors[idx] = color;
    }
  }

  public processEvents(events: GameEvent[]): void {
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'ParticleBurst') {
        this.spawnBurst(
          ev.x,
          ev.y,
          ev.vx,
          ev.vy,
          ev.count,
          ev.color,
          ev.sizePx,
          ev.lifeSec,
          ev.spreadRad,
          ev.emissive,
          ev.gravityMul
        );
      } else if (ev.type === 'BeamTrace') {
        this.beams.push({
          x1: ev.x1,
          y1: ev.y1,
          x2: ev.x2,
          y2: ev.y2,
          color: ev.color,
          widthPx: ev.widthPx,
          life: ev.durationSec,
          maxLife: ev.durationSec,
          style: ev.style
        });
      } else if (ev.type === 'Explosion') {
        this.addShockwave(ev.x, ev.y, ev.radius * 1.6, 0.36, 0.032);
      } else if (ev.type === 'AnchorSlam' || ev.type === 'Repulsor' || ev.type === 'SingularityBurst') {
        this.addShockwave(ev.x, ev.y, ev.radius * 1.4, 0.34, 0.028);
      } else if (ev.type === 'WeaponFired') {
        this.spawnBurst(
          ev.x,
          ev.y,
          ev.dirX * 8,
          ev.dirY * 8,
          6,
          '#FFE066',
          3.5,
          0.16,
          0.6,
          true,
          0.2
        );
      }
    }
  }

  private addShockwave(x: number, y: number, maxRadiusM: number, duration: number, amplitude: number): void {
    if (this.shockwaves.length >= 6) {
      this.shockwaves.shift();
    }
    this.shockwaves.push({ worldX: x, worldY: y, maxRadiusM, age: 0, duration, amplitude });
  }

  public update(dt: number): void {
    const g = 24.0;
    for (let i = 0; i < ParticlePool.CAPACITY; i++) {
      const l = this.life[i];
      if (l <= 0) continue;
      this.life[i] = l - dt;
      this.vy[i] += g * this.gravMul[i] * dt;
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
    }

    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].life -= dt;
      if (this.beams[i].life <= 0) this.beams.splice(i, 1);
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      this.shockwaves[i].age += dt;
      if (this.shockwaves[i].age >= this.shockwaves[i].duration) {
        this.shockwaves.splice(i, 1);
      }
    }
  }

  public render(
    sceneCtx: CanvasRenderingContext2D,
    emissiveCtx: CanvasRenderingContext2D,
    cameraZoom: number
  ): void {
    // Particles (world space already transformed on both contexts)
    for (let i = 0; i < ParticlePool.CAPACITY; i++) {
      const l = this.life[i];
      if (l <= 0) continue;
      const alpha = Math.max(0, Math.min(1, l / this.maxLife[i]));
      const r = this.size[i] / (PIXELS_PER_METER * cameraZoom);
      const ctx = this.emissive[i] ? emissiveCtx : sceneCtx;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = this.colors[i];
      ctx.beginPath();
      ctx.arc(this.px[i], this.py[i], r, 0, Math.PI * 2);
      ctx.fill();
    }
    sceneCtx.globalAlpha = 1;
    emissiveCtx.globalAlpha = 1;

    // Beam traces on emissive HDR layer
    for (let i = 0; i < this.beams.length; i++) {
      const b = this.beams[i];
      const alpha = Math.max(0, Math.min(1, b.life / b.maxLife));
      emissiveCtx.save();
      emissiveCtx.globalAlpha = alpha;
      emissiveCtx.strokeStyle = b.color;
      emissiveCtx.lineWidth = b.widthPx / (PIXELS_PER_METER * cameraZoom);
      emissiveCtx.lineCap = 'round';
      emissiveCtx.beginPath();
      if (b.style === 'lightning') {
        emissiveCtx.moveTo(b.x1, b.y1);
        const segs = 6;
        for (let s = 1; s < segs; s++) {
          const t = s / segs;
          const jx = ((s * 73) % 11 - 5) * 0.04;
          const jy = ((s * 37) % 11 - 5) * 0.04;
          emissiveCtx.lineTo(b.x1 + (b.x2 - b.x1) * t + jx, b.y1 + (b.y2 - b.y1) * t + jy);
        }
        emissiveCtx.lineTo(b.x2, b.y2);
      } else {
        emissiveCtx.moveTo(b.x1, b.y1);
        emissiveCtx.lineTo(b.x2, b.y2);
      }
      emissiveCtx.stroke();

      // Inner white hot core
      emissiveCtx.strokeStyle = '#FFFFFF';
      emissiveCtx.lineWidth = (b.widthPx * 0.4) / (PIXELS_PER_METER * cameraZoom);
      emissiveCtx.stroke();
      emissiveCtx.restore();
    }
  }
}
