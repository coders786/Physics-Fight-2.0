import type { ISimulationWorld } from '../core/SimulationContext';
import {
  LAYER_HEAVY_PROP,
  LAYER_WORLD_BLOCKS,
  LAYER_WORLD_STATIC,
  makeInteractionGroups,
  type EntityId,
  type EntityRecord
} from '../core/EntityManager';

export interface BlastParams {
  x: number;
  y: number;
  radius: number;
  maxDamage: number;
  maxImpulse: number;
  sourceEntityId: EntityId | null;
  ownerId: EntityId | null;
  heatAmount?: number;
  applyDaze?: boolean;
  style?: 'fire' | 'singularity' | 'sonic' | 'shock' | 'cluster';
  color?: string;
}

export class BlastOcclusionSystem {
  public executeExplosion(world: ISimulationWorld, params: BlastParams): void {
    const {
      x,
      y,
      radius,
      maxDamage,
      maxImpulse,
      sourceEntityId,
      ownerId,
      heatAmount = 0,
      applyDaze = false,
      style = 'fire',
      color = '#FF8A2B'
    } = params;

    const candidates: EntityRecord[] = [];
    for (const ent of world.entities.entities.values()) {
      if (ent.id === sourceEntityId) continue;
      if (ent.kind === 'debris' || ent.kind === 'static_wall' || ent.kind === 'projectile') continue;
      const p = ent.body.translation();
      const dist = Math.hypot(p.x - x, p.y - y);
      if (dist <= radius + 0.8) {
        candidates.push(ent);
      }
    }

    // Raycast filter against solid world walls/blocks/heavy props
    const rayFilterGroups = makeInteractionGroups(
      0xffff,
      LAYER_WORLD_STATIC | LAYER_WORLD_BLOCKS | LAYER_HEAVY_PROP
    );

    const glassToShatter = new Set<EntityId>();

    for (let i = 0; i < candidates.length; i++) {
      const target = candidates[i];
      if (target.fighter && target.fighter.spawnGraceTimer > 0) continue;

      const tp = target.body.translation();
      const dx = tp.x - x;
      const dy = tp.y - y;
      const dist = Math.hypot(dx, dy);
      if (dist > radius) continue;

      const baseDirX = dist > 1e-4 ? dx / dist : 0;
      const baseDirY = dist > 1e-4 ? dy / dist : -1;
      const baseAngle = Math.atan2(baseDirY, baseDirX);

      // 5 spread rays toward target (-0.28, -0.14, 0, +0.14, +0.28 rad)
      let transmissionSum = 0;
      const spreadAngles = [-0.24, -0.12, 0, 0.12, 0.24];

      for (let r = 0; r < 5; r++) {
        const ang = baseAngle + spreadAngles[r];
        const rdx = Math.cos(ang);
        const rdy = Math.sin(ang);
        const ray = new world.rapier.Ray({ x, y }, { x: rdx, y: rdy });

        let rayTransmission = 1.0;
        const maxToi = Math.max(0.05, dist - 0.15);

        const hit = world.physicsWorld.castRay(
          ray,
          maxToi,
          true,
          undefined,
          rayFilterGroups,
          undefined,
          undefined,
          (col) => {
            const ent = world.entities.getByColliderHandle(col.handle);
            if (!ent) return true;
            if (ent.id === sourceEntityId || ent.id === target.id) return false;
            return true;
          }
        );

        if (hit && hit.timeOfImpact < maxToi) {
          const blocker = world.entities.getByColliderHandle(hit.collider.handle);
          const matId = blocker?.block?.materialId;
          if (matId === 'tempered_glass') {
            rayTransmission = 0.70;
            if (blocker) glassToShatter.add(blocker.id);
          } else if (matId === 'steel_girder' || matId === 'granite_stone') {
            rayTransmission = 0.20; // 80% blocked!
          } else {
            rayTransmission = 0.35;
          }
        }
        transmissionSum += rayTransmission;
      }

      const avgTransmission = transmissionSum / 5.0;
      const falloff = Math.max(0.15, 1.0 - dist / Math.max(0.1, radius));
      const dmg = maxDamage * falloff * avgTransmission;
      const imp = maxImpulse * falloff * avgTransmission;

      if (!target.body.isFixed() && imp > 0.1) {
        target.body.applyImpulse(
          { x: baseDirX * imp, y: baseDirY * imp - Math.min(4.0, imp * 0.22) },
          true
        );
        if (target.fighter && imp >= 8.0) {
          target.fighter.ragdollTimer = Math.max(target.fighter.ragdollTimer, 0.45);
        }
      }

      if (dmg >= 1.0) {
        world.damageEntity(target.id, dmg, ownerId, 'explosion', tp.x, tp.y);
      }
      if (heatAmount > 0 && avgTransmission > 0.35) {
        world.applyStatus(target.id, 'BURNING', heatAmount * falloff * avgTransmission, ownerId);
      }
      if (applyDaze && avgTransmission > 0.35) {
        world.applyStatus(target.id, 'ACOUSTIC_DAZED', 100, ownerId);
      }
    }

    // Shatter any Tempered Glass hit by blast rays
    for (const gid of glassToShatter) {
      const g = world.entities.entities.get(gid);
      if (g) {
        const gp = g.body.translation();
        world.damageEntity(gid, 999, ownerId, 'explosion_glass', gp.x, gp.y);
      }
    }

    world.hitstopTicks = Math.max(world.hitstopTicks, 3);
    world.events.emit({
      type: 'Explosion',
      x,
      y,
      radius,
      maxDamage,
      maxImpulse,
      sourceEntityId,
      ownerId,
      color,
      style
    });
    world.events.emit({
      type: 'CameraTrauma',
      amount: Math.min(0.85, 0.25 + radius * 0.08),
      hitstopTicks: 3,
      killFlash: false
    });
    world.events.emit({
      type: 'ParticleBurst',
      x,
      y,
      vx: 0,
      vy: -2.5,
      count: 24,
      color,
      sizePx: 6,
      lifeSec: 0.45,
      spreadRad: Math.PI * 2,
      emissive: true,
      gravityMul: 0.3
    });
    world.events.emit({
      type: 'AudioCue',
      cueId: style === 'singularity' ? 'singularity_burst' : 'explosion',
      x,
      y,
      intensity: 1.0,
      pitchMul: world.rng.range(0.92, 1.08)
    });
  }
}
