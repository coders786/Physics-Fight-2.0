import type { ISimulationWorld } from '../core/SimulationContext';
import type { EntityRecord } from '../core/EntityManager';
import { PICKUP_REGISTRY } from '../registries/PickupRegistry';
import { MATERIAL_REGISTRY } from '../registries/MaterialRegistry';

export type PickupApplyFn = (world: ISimulationWorld, collector: EntityRecord) => void;

export const PICKUP_APPLY_HANDLERS: Record<string, PickupApplyFn> = {
  apply_med_gel: (_world, collector) => {
    const f = collector.fighter;
    if (!f) return;
    f.hp = Math.min(f.maxHp, f.hp + 35);
    f.energy = Math.min(f.maxEnergy, f.energy + 1.0);
    collector.chemistry.statuses.delete('BURNING');
    collector.chemistry.statuses.delete('CRYO_BRITTLE');
    collector.chemistry.statuses.delete('LACERATED_SHARD');
    collector.chemistry.heat = 0;
    collector.chemistry.frost = 0;
  },

  apply_aegis_shield: (_world, collector) => {
    const f = collector.fighter;
    if (!f) return;
    f.shieldHp = 55;
    f.shieldTimer = 10.0;
    f.activeBuffs.set('aegis_shield', 10.0);
  },

  apply_overcharge: (world, collector) => {
    const f = collector.fighter;
    if (!f) return;
    f.activeBuffs.set('overcharge_energy', 8.0);
    world.applyStatus(collector.id, 'OVERCHARGED', 100, collector.id);
    collector.body.setAdditionalMass(collector.baseMassKg * 0.15, true);
  },

  apply_anti_gravity: (_world, collector) => {
    const f = collector.fighter;
    if (!f) return;
    f.activeBuffs.set('anti_gravity', 7.5);
    collector.body.setGravityScale(0.35, true);
  },

  apply_colossus_growth: (world, collector) => {
    const f = collector.fighter;
    if (!f) return;
    // Clearance check upward/outward before growing
    const p = collector.body.translation();
    const rayUp = new world.rapier.Ray({ x: p.x, y: p.y }, { x: 0, y: -1 });
    const hitUp = world.physicsWorld.castRay(rayUp, 1.35, true, undefined, undefined, undefined, collector.body);
    if (hitUp && hitUp.timeOfImpact < 1.1) {
      collector.body.setTranslation({ x: p.x, y: p.y + 0.35 }, true);
    }
    f.activeBuffs.set('colossus_growth', 8.0);
    f.scaleMultiplier = 1.45;
    f.hp = Math.min(f.maxHp + 30, f.hp + 30);
    collector.body.setAdditionalMass(collector.baseMassKg * 1.2, true);
  },

  apply_chrono_haste: (_world, collector) => {
    const f = collector.fighter;
    if (!f) return;
    f.activeBuffs.set('chrono_haste', 7.0);
  },

  apply_polarity_repulsor: (_world, collector) => {
    const f = collector.fighter;
    if (!f) return;
    f.activeBuffs.set('polarity_repulsor', 8.0);
  },

  apply_nanite_repair: (world, collector) => {
    const p = collector.body.translation();
    for (const ent of world.entities.entities.values()) {
      if (!ent.block || ent.block.isStatic) continue;
      const bp = ent.body.translation();
      if (Math.hypot(bp.x - p.x, bp.y - p.y) <= 5.5) {
        const mat = MATERIAL_REGISTRY[ent.block.materialId];
        if (mat && mat.maxHp > 0) {
          ent.block.hp = Math.min(mat.maxHp, ent.block.hp + 100);
        }
      }
    }
  }
};

export class PickupSystem {
  public update(world: ISimulationWorld, dt: number): void {
    const toDestroy: number[] = [];

    for (const ent of world.entities.entities.values()) {
      if (!ent.pickup) continue;
      const pk = ent.pickup;
      pk.age += dt;
      if (pk.age >= pk.maxAge) {
        toDestroy.push(ent.id);
        continue;
      }

      const p = ent.body.translation();
      // Check grounded to fold parachute
      if (pk.parachuteOpen) {
        const ray = new world.rapier.Ray({ x: p.x, y: p.y + pk.radius }, { x: 0, y: 1 });
        const hit = world.physicsWorld.castRay(ray, 0.25, true, undefined, undefined, undefined, ent.body);
        if (hit) {
          pk.parachuteOpen = false;
          ent.body.setGravityScale(1.0, true);
        }
      }

      // Check fighter collection
      for (const fighterEnt of world.entities.entities.values()) {
        if (!fighterEnt.fighter || !fighterEnt.fighter.alive) continue;
        const fp = fighterEnt.body.translation();
        if (Math.hypot(fp.x - p.x, fp.y - p.y) <= pk.radius + 0.85) {
          const def = PICKUP_REGISTRY[pk.pickupId];
          if (def) {
            const fn = PICKUP_APPLY_HANDLERS[def.handlerId];
            if (fn) fn(world, fighterEnt);
            world.events.emit({
              type: 'PickupCollected',
              collectorId: fighterEnt.id,
              pickupId: def.id,
              x: p.x,
              y: p.y
            });
            world.events.emit({
              type: 'AudioCue',
              cueId: 'pickup',
              x: p.x,
              y: p.y,
              intensity: 0.85,
              pitchMul: 1.0
            });
          }
          toDestroy.push(ent.id);
          break;
        }
      }
    }

    for (const id of toDestroy) {
      world.entities.destroyEntity(world.physicsWorld, id);
    }

    // Tick active fighter buffs & expirations
    for (const ent of world.entities.entities.values()) {
      const f = ent.fighter;
      if (!f) continue;
      const expired: string[] = [];
      for (const [buffId, rem] of f.activeBuffs) {
        const next = rem - dt;
        if (next <= 0) expired.push(buffId);
        else f.activeBuffs.set(buffId, next);
      }
      for (const bid of expired) {
        f.activeBuffs.delete(bid);
        if (bid === 'colossus_growth') {
          f.scaleMultiplier = 1.0;
          ent.body.setAdditionalMass(0, true);
          f.hp = Math.min(f.maxHp, f.hp);
        } else if (bid === 'overcharge_energy') {
          ent.body.setAdditionalMass(0, true);
        } else if (bid === 'anti_gravity') {
          ent.body.setGravityScale(ent.baseGravityScale, true);
        } else if (bid === 'aegis_shield') {
          f.shieldHp = 0;
        }
      }
    }
  }
}
