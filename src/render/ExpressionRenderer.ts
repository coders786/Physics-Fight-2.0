import type { EntityRecord } from '../core/EntityManager';
import type { SimulationWorld } from '../core/SimulationWorld';

export type EyeState =
  | 'IDLE'
  | 'AIM'
  | 'DASH'
  | 'LOW_HP'
  | 'DIZZY'
  | 'CRUSHED'
  | 'VICTORY'
  | 'DEAD';

export class ExpressionRenderer {
  public resolveEyeState(world: SimulationWorld, ent: EntityRecord): EyeState {
    const f = ent.fighter;
    if (!f) return 'IDLE';
    if (!f.alive) return 'DEAD';
    if (f.crushAccumSec > 0.03) return 'CRUSHED';
    if (f.dashTimer > 0) return 'DASH';
    const statuses = ent.chemistry.statuses;
    if (
      statuses.has('ELECTRIFIED') ||
      statuses.has('ACOUSTIC_DAZED') ||
      statuses.has('POLYMER_WELDED') ||
      f.trappedInCageId !== null
    ) {
      return 'DIZZY';
    }
    if (f.hp / f.maxHp < 0.25) return 'LOW_HP';
    if (
      world.modeState.winnerPlayerIndex !== null &&
      world.modeState.winnerPlayerIndex === f.playerIndex
    ) {
      return 'VICTORY';
    }
    const slot = f.weapons[f.activeWeaponIndex];
    if ((slot ? Math.abs(slot.recoilOffset) : 0) > 0.1 || Math.hypot(f.aimX, f.aimY) > 0.2) {
      return 'AIM';
    }
    return 'IDLE';
  }

  public renderFace(
    ctx: CanvasRenderingContext2D,
    world: SimulationWorld,
    ent: EntityRecord,
    timeSec: number,
    outlineWidth: number
  ): void {
    const f = ent.fighter;
    if (!f) return;

    const state = this.resolveEyeState(world, ent);
    const p = ent.body.translation();

    // Find nearest rival for pupil tracking
    let targetX = p.x + f.facingX;
    let targetY = p.y;
    let bestD = Infinity;
    for (const other of world.entities.entities.values()) {
      if (other.id === ent.id) continue;
      if ((other.fighter && other.fighter.alive && other.fighter.teamId !== f.teamId) || other.enemy) {
        const op = other.body.translation();
        const d = Math.hypot(op.x - p.x, op.y - p.y);
        if (d < bestD) {
          bestD = d;
          targetX = op.x;
          targetY = op.y;
        }
      }
    }

    const angToTarget = Math.atan2(targetY - p.y, targetX - p.x) - ent.body.rotation();
    const lookX = Math.cos(angToTarget) * 0.045;
    const lookY = Math.sin(angToTarget) * 0.045;

    // Random blink every ~3.2s for 0.11s
    const blinkPhase = (timeSec + f.playerIndex * 1.37) % 3.2;
    const isBlinking = state === 'IDLE' && blinkPhase > 3.09;

    const eyeSpacing = 0.16;
    const eyeY = -0.04;
    const eyeR = 0.095;

    ctx.save();
    // Apply inverse squash/stretch slightly or follow body local frame
    for (const side of [-1, 1]) {
      const ex = side * eyeSpacing;
      if (state === 'DEAD') {
        this.drawCrossEye(ctx, ex, eyeY, eyeR * 0.85, outlineWidth);
      } else if (state === 'CRUSHED') {
        this.drawChevronEye(ctx, ex, eyeY, eyeR * 0.85, side, outlineWidth);
      } else if (state === 'VICTORY') {
        this.drawHappyArcEye(ctx, ex, eyeY, eyeR * 0.85, outlineWidth);
      } else if (state === 'DIZZY') {
        this.drawSpiralEye(ctx, ex, eyeY, eyeR * 0.9, timeSec, outlineWidth);
      } else if (isBlinking) {
        ctx.strokeStyle = '#14181F';
        ctx.lineWidth = outlineWidth;
        ctx.beginPath();
        ctx.moveTo(ex - eyeR, eyeY);
        ctx.lineTo(ex + eyeR, eyeY);
        ctx.stroke();
      } else {
        // Sclera
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#14181F';
        ctx.lineWidth = outlineWidth * 0.85;
        ctx.beginPath();
        if (state === 'DASH') {
          ctx.ellipse(ex, eyeY, eyeR * 1.15, eyeR * 0.65, 0, 0, Math.PI * 2);
        } else {
          ctx.arc(ex, eyeY, eyeR, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.stroke();

        // Pupil
        ctx.fillStyle = '#14181F';
        ctx.beginPath();
        ctx.arc(ex + lookX, eyeY + lookY, eyeR * (state === 'LOW_HP' ? 0.38 : 0.48), 0, Math.PI * 2);
        ctx.fill();

        // Catchlight
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(ex + lookX - 0.02, eyeY + lookY - 0.02, eyeR * 0.16, 0, Math.PI * 2);
        ctx.fill();

        // Angry / Focused Brow for AIM or DASH
        if (state === 'AIM' || state === 'DASH') {
          ctx.strokeStyle = '#14181F';
          ctx.lineWidth = outlineWidth * 0.95;
          ctx.beginPath();
          ctx.moveTo(ex - eyeR * 0.9, eyeY - eyeR * (side === -1 ? 1.1 : 0.7));
          ctx.lineTo(ex + eyeR * 0.9, eyeY - eyeR * (side === 1 ? 1.1 : 0.7));
          ctx.stroke();
        }
      }
    }

    // Sweat drop when LOW_HP
    if (state === 'LOW_HP') {
      const bob = Math.sin(timeSec * 8) * 0.03;
      ctx.fillStyle = '#60D0FF';
      ctx.strokeStyle = '#14181F';
      ctx.lineWidth = outlineWidth * 0.7;
      ctx.beginPath();
      ctx.moveTo(0.32, -0.24 + bob);
      ctx.quadraticCurveTo(0.4, -0.1 + bob, 0.32, -0.06 + bob);
      ctx.quadraticCurveTo(0.24, -0.1 + bob, 0.32, -0.24 + bob);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawCrossEye(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    lw: number
  ): void {
    ctx.strokeStyle = '#14181F';
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - r, y - r);
    ctx.lineTo(x + r, y + r);
    ctx.moveTo(x + r, y - r);
    ctx.lineTo(x - r, y + r);
    ctx.stroke();
  }

  private drawChevronEye(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    side: number,
    lw: number
  ): void {
    ctx.strokeStyle = '#14181F';
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (side < 0) {
      ctx.moveTo(x - r, y - r * 0.7);
      ctx.lineTo(x + r * 0.6, y);
      ctx.lineTo(x - r, y + r * 0.7);
    } else {
      ctx.moveTo(x + r, y - r * 0.7);
      ctx.lineTo(x - r * 0.6, y);
      ctx.lineTo(x + r, y + r * 0.7);
    }
    ctx.stroke();
  }

  private drawHappyArcEye(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    lw: number
  ): void {
    ctx.strokeStyle = '#14181F';
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(x, y + r * 0.3, r * 0.8, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
  }

  private drawSpiralEye(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    timeSec: number,
    lw: number
  ): void {
    ctx.strokeStyle = '#14181F';
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    const rot = timeSec * 8;
    for (let a = 0; a < Math.PI * 4; a += 0.4) {
      const rad = (a / (Math.PI * 4)) * r;
      const px = x + Math.cos(a + rot) * rad;
      const py = y + Math.sin(a + rot) * rad;
      if (a === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
}
