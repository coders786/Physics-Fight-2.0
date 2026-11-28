import type { SimulationWorld } from '../core/SimulationWorld';
import { WEAPON_REGISTRY } from '../registries/WeaponRegistry';
import { ENEMY_REGISTRY } from '../registries/EnemyRegistry';
import type { CameraController } from './CameraController';

export interface OnboardingState {
  moved: boolean;
  dashed: boolean;
  shot: boolean;
  specialed: boolean;
  swapped: boolean;
}

export class DiegeticCueRenderer {
  public onboarding: OnboardingState = {
    moved: false,
    dashed: false,
    shot: false,
    specialed: false,
    swapped: false
  };

  public renderWorldCues(
    ctx: CanvasRenderingContext2D,
    world: SimulationWorld,
    timeSec: number
  ): void {
    // 1. Reload / Cooldown Radial Arcs above fighters
    for (const ent of world.entities.entities.values()) {
      const f = ent.fighter;
      if (!f || !f.alive) continue;
      const p = ent.body.translation();
      const slot = f.weapons[f.activeWeaponIndex];
      const activeWeaponId = slot ? slot.weaponId : '';
      const weapon = WEAPON_REGISTRY[activeWeaponId];
      const cooldownLeft = slot ? slot.cooldownTimer : 0;
      if (cooldownLeft > 0 && weapon && weapon.fireCooldownSec > 0.25) {
        const pct = 1 - Math.min(1, cooldownLeft / weapon.fireCooldownSec);
        ctx.save();
        ctx.translate(p.x, p.y - 1.05);
        ctx.strokeStyle = 'rgba(20, 24, 31, 0.65)';
        ctx.lineWidth = 0.08;
        ctx.beginPath();
        ctx.arc(0, 0, 0.22, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#FACC15';
        ctx.beginPath();
        ctx.arc(0, 0, 0.22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct);
        ctx.stroke();
        ctx.restore();
      }

      // Matter Staff label pill
      if (activeWeaponId === 'matter_staff' && slot) {
        ctx.save();
        ctx.translate(p.x, p.y - 1.35);
        ctx.scale(1 / 40, 1 / 40);
        ctx.font = '700 10px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(20, 24, 31, 0.78)';
        ctx.fillRect(-38, -8, 76, 16);
        ctx.fillStyle = '#FDE047';
        ctx.fillText(slot.staffNextPropId.replace(/_/g, ' ').slice(0, 11).toUpperCase(), 0, 4);
        ctx.restore();
      }
    }

    // 2. Enemy Attack Telegraphs
    for (const ent of world.entities.entities.values()) {
      const en = ent.enemy;
      if (!en || en.telegraphTimer <= 0) continue;
      const enDef = ENEMY_REGISTRY[en.archetypeId];
      const radius = enDef ? enDef.radius : Math.max(ent.block?.width ?? 0.5, 0.5) * 0.5;
      const p = ent.body.translation();
      const pulse = 1 + Math.sin(timeSec * 24) * 0.15;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.strokeStyle = '#FF2A55';
      ctx.lineWidth = 0.06;
      ctx.setLineDash([0.15, 0.1]);
      ctx.beginPath();
      ctx.arc(0, 0, radius * 1.45 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  public renderScreenCues(
    hudCtx: CanvasRenderingContext2D,
    world: SimulationWorld,
    camera: CameraController
  ): void {
    // Offscreen directional arrows for alive fighters outside [0..1280, 0..720]
    for (const ent of world.entities.entities.values()) {
      const f = ent.fighter;
      if (!f || !f.alive) continue;
      const p = ent.body.translation();
      const sc = camera.worldToScreen(p.x, p.y);
      if (sc.x >= 20 && sc.x <= 1260 && sc.y >= 20 && sc.y <= 700) continue;

      const cx = Math.max(28, Math.min(1252, sc.x));
      const cy = Math.max(28, Math.min(692, sc.y));
      const ang = Math.atan2(sc.y - 360, sc.x - 640);

      hudCtx.save();
      hudCtx.translate(cx, cy);
      hudCtx.rotate(ang);
      hudCtx.fillStyle = '#FACC15';
      hudCtx.strokeStyle = '#14181F';
      hudCtx.lineWidth = 2;
      hudCtx.beginPath();
      hudCtx.moveTo(14, 0);
      hudCtx.lineTo(-10, -9);
      hudCtx.lineTo(-6, 0);
      hudCtx.lineTo(-10, 9);
      hudCtx.closePath();
      hudCtx.fill();
      hudCtx.stroke();
      hudCtx.restore();
    }

    // Dissolving Keycap Onboarding Badges (for P1 while in active match / title playground)
    const p1 = Array.from(world.entities.entities.values()).find(
      (e) => e.fighter && e.fighter.playerIndex === 0 && !e.fighter.isBot
    );
    if (p1?.fighter) {
      const pf = p1.fighter;
      if (Math.abs(p1.body.linvel().x) > 1.5) this.onboarding.moved = true;
      if (pf.dashTimer > 0) this.onboarding.dashed = true;
      const p1Slot = pf.weapons[pf.activeWeaponIndex];
      if (p1Slot && Math.abs(p1Slot.recoilOffset) > 0.02) this.onboarding.shot = true;
      if (pf.abilityCooldown > 0) this.onboarding.specialed = true;

      const badges: Array<{ label: string; done: boolean }> = [
        { label: 'WASD Move', done: this.onboarding.moved },
        { label: 'E Dash', done: this.onboarding.dashed },
        { label: 'R Shoot', done: this.onboarding.shot },
        { label: 'Q Special', done: this.onboarding.specialed },
        { label: 'F Grab', done: this.onboarding.swapped }
      ];
      const pending = badges.filter((b) => !b.done);
      if (pending.length > 0 && world.tick < 60 * 35) {
        hudCtx.save();
        hudCtx.font = '700 11px Inter, system-ui, sans-serif';
        hudCtx.textAlign = 'center';
        const totalW = pending.length * 88;
        let bx = 640 - totalW * 0.5 + 44;
        for (const b of pending) {
          hudCtx.fillStyle = 'rgba(20, 24, 31, 0.72)';
          hudCtx.beginPath();
          hudCtx.roundRect(bx - 39, 676, 78, 24, 6);
          hudCtx.fill();
          hudCtx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
          hudCtx.lineWidth = 1;
          hudCtx.stroke();
          hudCtx.fillStyle = '#F8FAFC';
          hudCtx.fillText(b.label, bx, 692);
          bx += 88;
        }
        hudCtx.restore();
      }
    }
  }
}
