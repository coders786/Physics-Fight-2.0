import type { ISimulationWorld } from '../core/SimulationContext';
import type { EntityId, EntityRecord } from '../core/EntityManager';
import { STATUS_EFFECT_REGISTRY } from '../registries/StatusEffectRegistry';

export class MaterialChemistry {
  public applyStatus(
    world: ISimulationWorld,
    targetId: EntityId,
    statusId: string,
    amount: number,
    sourceId: EntityId | null
  ): void {
    const target = world.entities.entities.get(targetId);
    if (!target || target.kind === 'debris' || target.kind === 'static_wall') return;
    const def = STATUS_EFFECT_REGISTRY[statusId];
    if (!def) return;

    // Water immediately blocks BURNING
    if (statusId === 'BURNING' && this.isEntityInWater(world, target)) {
      target.chemistry.heat = 0;
      return;
    }

    if (statusId === 'BURNING') {
      target.chemistry.heat = Math.min(100, target.chemistry.heat + amount);
    } else if (statusId === 'CRYO_BRITTLE') {
      target.chemistry.frost = Math.min(100, target.chemistry.frost + amount);
    }

    // Mutually exclusive magnetic poles: new polarity replaces old
    if (statusId === 'MAGNETIZED_NORTH') {
      target.chemistry.statuses.delete('MAGNETIZED_SOUTH');
    } else if (statusId === 'MAGNETIZED_SOUTH') {
      target.chemistry.statuses.delete('MAGNETIZED_NORTH');
    }

    let inst = target.chemistry.statuses.get(statusId);
    if (!inst) {
      inst = {
        statusId,
        stacks: 0,
        active: false,
        remainingSec: 0,
        sourceId,
        tickAccum: 0
      };
      target.chemistry.statuses.set(statusId, inst);
    }

    inst.stacks = Math.min(def.maxStackAmount, inst.stacks + amount);
    inst.sourceId = sourceId;
    if (inst.stacks >= def.triggerThreshold) {
      inst.active = true;
      inst.remainingSec = def.durationSec;

      if (statusId === 'ACOUSTIC_DAZED' && target.fighter) {
        target.fighter.ragdollTimer = Math.max(target.fighter.ragdollTimer, 0.65);
      }
      if (statusId === 'ELECTRIFIED' && target.fighter) {
        target.fighter.ragdollTimer = Math.max(target.fighter.ragdollTimer, 0.35);
      }
      if (statusId === 'POLYMER_WELDED') {
        this.tryCreatePolymerWeldJoint(world, target);
      }
    }

    // Check Thermal Shatter Steam & Polymer Melt reactions immediately
    this.checkReactions(world, target);
  }

  public propagateConductiveShock(
    world: ISimulationWorld,
    startEntityId: EntityId,
    shockDamage: number,
    attackerId: EntityId | null
  ): EntityId[] {
    const visited = new Set<EntityId>();
    const queue: Array<{ id: EntityId; depth: number }> = [{ id: startEntityId, depth: 0 }];
    const shockedTargets: EntityId[] = [];
    visited.add(startEntityId);

    while (queue.length > 0) {
      const curr = queue.shift()!;
      const ent = world.entities.entities.get(curr.id);
      if (!ent) continue;

      shockedTargets.push(ent.id);

      // Apply shock damage & ELECTRIFIED status to fighters/enemies
      if ((ent.fighter && ent.fighter.alive) || ent.enemy) {
        const p = ent.body.translation();
        world.damageEntity(ent.id, shockDamage, attackerId, 'electrified', p.x, p.y);
        this.applyStatus(world, ent.id, 'ELECTRIFIED', 100, attackerId);
      } else if (ent.block?.materialId === 'nitro_barrel') {
        const p = ent.body.translation();
        world.damageEntity(ent.id, shockDamage, attackerId, 'electrified', p.x, p.y);
      }

      if (curr.depth >= 12) continue;

      // Only conduct outward if this entity is conductive or electrified
      if (!ent.chemistry.conductive && !ent.fighter && !ent.enemy) continue;

      const pEnt = ent.body.translation();
      const entHalfW = ent.block ? ent.block.width * 0.5 : ent.prop ? ent.prop.width * 0.5 : 0.65;
      const entHalfH = ent.block ? ent.block.height * 0.5 : ent.prop ? ent.prop.height * 0.5 : 0.65;

      // 1. Rapier direct contact pairs
      for (const col of ent.colliders) {
        world.physicsWorld.contactPairsWith(col, (otherCol) => {
          const other = world.entities.getByColliderHandle(otherCol.handle);
          if (!other || visited.has(other.id)) return;
          if (other.chemistry.conductive || other.fighter || other.enemy) {
            visited.add(other.id);
            queue.push({ id: other.id, depth: curr.depth + 1 });
          }
        });
      }

      // 2. 0.12 m proximity margin check for conductive/touching structures
      const inWater = this.isEntityInWater(world, ent);
      const proxRadius = inWater ? 4.5 : 0.12;

      for (const other of world.entities.entities.values()) {
        if (visited.has(other.id) || other.kind === 'debris') continue;
        if (!other.chemistry.conductive && !other.fighter && !other.enemy) continue;

        const pO = other.body.translation();
        const oHalfW = other.block ? other.block.width * 0.5 : other.prop ? other.prop.width * 0.5 : 0.65;
        const oHalfH = other.block ? other.block.height * 0.5 : other.prop ? other.prop.height * 0.5 : 0.65;

        if (inWater) {
          if (Math.hypot(pO.x - pEnt.x, pO.y - pEnt.y) <= proxRadius) {
            visited.add(other.id);
            queue.push({ id: other.id, depth: curr.depth + 1 });
          }
        } else {
          const gapX = Math.abs(pO.x - pEnt.x) - (entHalfW + oHalfW);
          const gapY = Math.abs(pO.y - pEnt.y) - (entHalfH + oHalfH);
          if (gapX <= 0.12 && gapY <= 0.12) {
            visited.add(other.id);
            queue.push({ id: other.id, depth: curr.depth + 1 });
          }
        }
      }
    }

    return shockedTargets;
  }

  public update(world: ISimulationWorld, dt: number): void {
    const fireSpreadPairs: Array<{ targetId: EntityId; sourceId: EntityId }> = [];

    for (const ent of world.entities.entities.values()) {
      if (ent.kind === 'debris' || ent.kind === 'static_wall') continue;

      // Ambient heat/frost decay
      if (!ent.chemistry.statuses.has('BURNING') && ent.chemistry.heat > 0) {
        ent.chemistry.heat = Math.max(0, ent.chemistry.heat - 8.0 * dt);
      }
      if (!ent.chemistry.statuses.has('CRYO_BRITTLE') && ent.chemistry.frost > 0) {
        ent.chemistry.frost = Math.max(0, ent.chemistry.frost - 8.0 * dt);
      }

      // Trigger Nitro Barrel detonation at heat >= 50
      if (ent.block?.materialId === 'nitro_barrel' && ent.chemistry.heat >= 50) {
        const p = ent.body.translation();
        world.damageEntity(ent.id, 999, null, 'nitro_heat', p.x, p.y);
        continue;
      }

      // Melt Glacial Ice under heat >= 35
      if (ent.block?.materialId === 'glacial_ice' && ent.chemistry.heat >= 35) {
        const p = ent.body.translation();
        world.damageEntity(ent.id, 30 * dt, null, 'melt', p.x, p.y);
      }

      this.checkReactions(world, ent);

      // Tick all active statuses
      let gravScale = ent.baseGravityScale;
      if (ent.fighter?.activeBuffs.has('anti_gravity')) {
        gravScale = 0.35;
      }

      const expired: string[] = [];
      for (const [sid, inst] of ent.chemistry.statuses) {
        if (!inst.active) continue;
        const def = STATUS_EFFECT_REGISTRY[sid];
        if (!def) {
          expired.push(sid);
          continue;
        }

        inst.remainingSec -= dt;
        if (inst.remainingSec <= 0) {
          expired.push(sid);
          continue;
        }

        const p = ent.body.translation();

        if (sid === 'BURNING') {
          const dmgRate = ent.block?.materialId === 'pine_wood' ? 9.0 : def.tickDamagePerSec;
          world.damageEntity(ent.id, dmgRate * dt, inst.sourceId, 'burning', p.x, p.y);

          // Spread +18 heat/s to touching flammable neighbors
          for (const col of ent.colliders) {
            world.physicsWorld.contactPairsWith(col, (otherCol) => {
              const other = world.entities.getByColliderHandle(otherCol.handle);
              if (other && other.id !== ent.id && other.chemistry.flammable) {
                fireSpreadPairs.push({ targetId: other.id, sourceId: ent.id });
              }
            });
          }

          if (world.tick % 5 === 0) {
            world.events.emit({
              type: 'ParticleBurst',
              x: p.x + world.rng.range(-0.3, 0.3),
              y: p.y - 0.2,
              vx: 0,
              vy: -3.2,
              count: 2,
              color: world.rng.next() > 0.5 ? '#FF6B2B' : '#FFE066',
              sizePx: 4,
              lifeSec: 0.32,
              spreadRad: 0.5,
              emissive: true,
              gravityMul: -0.25
            });
          }
        } else if (sid === 'ELECTRIFIED') {
          world.damageEntity(ent.id, def.tickDamagePerSec * dt, inst.sourceId, 'electrified', p.x, p.y);
          // Muscle spasm jitter
          if (world.entities.entities.has(ent.id) && !ent.body.isFixed() && world.tick % 4 === 0) {
            ent.body.applyImpulse(
              { x: world.rng.range(-0.8, 0.8), y: world.rng.range(-0.5, 0.2) },
              true
            );
          }
          // Periodic arc to nearby Fighter within 1.8m (4.5m in water)
          inst.tickAccum += dt;
          if (inst.tickAccum >= 0.45) {
            inst.tickAccum = 0;
            const arcRad = this.isEntityInWater(world, ent) ? 4.5 : 1.8;
            for (const other of world.entities.entities.values()) {
              if (other.id === ent.id || (!other.fighter && !other.enemy)) continue;
              const pO = other.body.translation();
              if (Math.hypot(pO.x - p.x, pO.y - p.y) <= arcRad) {
                world.damageEntity(other.id, 10, inst.sourceId, 'electric_arc', pO.x, pO.y);
                world.events.emit({
                  type: 'BeamTrace',
                  x1: p.x,
                  y1: p.y,
                  x2: pO.x,
                  y2: pO.y,
                  color: '#3BF2FF',
                  widthPx: 2.5,
                  durationSec: 0.14,
                  style: 'lightning'
                });
                break;
              }
            }
          }
        } else if (sid === 'LACERATED_SHARD') {
          const vel = ent.body.linvel();
          if (Math.hypot(vel.x, vel.y) > 5.0) {
            world.damageEntity(ent.id, def.tickDamagePerSec * dt, inst.sourceId, 'lacerated', p.x, p.y);
          }
        } else if (sid === 'ZERO_G_FLOAT') {
          gravScale = def.gravityMultiplier;
        } else if (sid === 'CRYO_BRITTLE') {
          for (const col of ent.colliders) {
            col.setFriction(0.03);
          }
        }
      }

      for (const sid of expired) {
        ent.chemistry.statuses.delete(sid);
        if (sid === 'POLYMER_WELDED') {
          this.releasePolymerWeldJoints(world, ent.id);
        }
      }

      // Hex-Cube Anchor Slam overrides negative gravity!
      if (ent.fighter?.abilityActiveTimer && ent.fighter.abilityActiveTimer > 0 && ent.fighter.shapeId === 'hex_cube') {
        gravScale = Math.max(gravScale, 1.5);
      }

      if (!ent.body.isFixed() && ent.kind !== 'projectile') {
        ent.body.setGravityScale(gravScale, true);
      }
    }

    // Apply fire spread after loop
    for (let i = 0; i < fireSpreadPairs.length; i++) {
      const sp = fireSpreadPairs[i];
      this.applyStatus(world, sp.targetId, 'BURNING', 18.0 * dt, sp.sourceId);
    }
  }

  public releasePolymerWeldJoints(world: ISimulationWorld, entityId: EntityId): void {
    const toRemove: number[] = [];
    for (const [jid, jrec] of world.entities.joints) {
      if (jrec.jointType === 'polymer_weld' && (jrec.entityA === entityId || jrec.entityB === entityId)) {
        toRemove.push(jid);
      }
    }
    for (const jid of toRemove) {
      world.entities.removeJoint(world.physicsWorld, jid);
    }
  }

  private tryCreatePolymerWeldJoint(world: ISimulationWorld, target: EntityRecord): void {
    // Weld target to first touching non-self entity
    for (const col of target.colliders) {
      let welded = false;
      world.physicsWorld.contactPairsWith(col, (otherCol) => {
        if (welded) return;
        const other = world.entities.getByColliderHandle(otherCol.handle);
        if (!other || other.id === target.id || other.kind === 'projectile') return;
        const pA = target.body.translation();
        const pB = other.body.translation();
        const midX = (pA.x + pB.x) * 0.5;
        const midY = (pA.y + pB.y) * 0.5;
        const jointData = world.rapier.JointData.fixed(
          { x: midX - pA.x, y: midY - pA.y },
          0,
          { x: midX - pB.x, y: midY - pB.y },
          0
        );
        world.createDestructibleJoint({
          entityA: target.id,
          entityB: other.id,
          jointType: 'polymer_weld',
          jointData,
          restLength: 0,
          springStiffness: 240,
          breakForce: 180,
          maxStretchM: 1.5,
          anchorLocalA: { x: midX - pA.x, y: midY - pA.y },
          anchorLocalB: { x: midX - pB.x, y: midY - pB.y },
          color: '#A8FF35',
          maxLifetime: 6.0
        });
        welded = true;
      });
      if (welded) break;
    }
  }

  private checkReactions(world: ISimulationWorld, ent: EntityRecord): void {
    const burning = ent.chemistry.statuses.get('BURNING')?.active ?? false;
    const cryo = ent.chemistry.statuses.get('CRYO_BRITTLE')?.active ?? false;
    const welded = ent.chemistry.statuses.get('POLYMER_WELDED')?.active ?? false;

    if (burning && cryo) {
      // THERMAL SHATTER STEAM: 18 burst dmg + 12 N*s steam push + cancels both!
      ent.chemistry.statuses.delete('BURNING');
      ent.chemistry.statuses.delete('CRYO_BRITTLE');
      ent.chemistry.heat = 0;
      ent.chemistry.frost = 0;

      const p = ent.body.translation();
      world.damageEntity(ent.id, 18, null, 'thermal_steam', p.x, p.y);
      if (world.entities.entities.has(ent.id) && !ent.body.isFixed()) {
        ent.body.applyImpulse({ x: world.rng.range(-4, 4), y: -12.0 }, true);
      }
      world.events.emit({
        type: 'StatusReaction',
        entityId: ent.id,
        reactionId: 'THERMAL_SHATTER_STEAM',
        x: p.x,
        y: p.y
      });
      world.events.emit({
        type: 'ParticleBurst',
        x: p.x,
        y: p.y,
        vx: 0,
        vy: -4,
        count: 14,
        color: '#E5FAFF',
        sizePx: 6,
        lifeSec: 0.5,
        spreadRad: Math.PI,
        emissive: true,
        gravityMul: -0.3
      });
      world.events.emit({
        type: 'AudioCue',
        cueId: 'steam_burst',
        x: p.x,
        y: p.y,
        intensity: 0.9,
        pitchMul: 1.0
      });
    }

    if (burning && welded) {
      ent.chemistry.statuses.delete('POLYMER_WELDED');
      this.releasePolymerWeldJoints(world, ent.id);
    }
  }

  private isEntityInWater(world: ISimulationWorld, ent: EntityRecord): boolean {
    const p = ent.body.translation();
    for (const fluid of world.entities.fluidVolumes.values()) {
      if (fluid.fluidType !== 'water') continue;
      if (
        p.x >= fluid.x - fluid.width * 0.5 &&
        p.x <= fluid.x + fluid.width * 0.5 &&
        p.y >= fluid.surfaceY &&
        p.y <= fluid.y + fluid.height * 0.5
      ) {
        return true;
      }
    }
    return false;
  }
}
