import type { ISimulationWorld } from '../core/SimulationContext';
import type { EntityRecord } from '../core/EntityManager';
import { SHAPE_REGISTRY } from '../registries/ShapeRegistry';
import { MATERIAL_REGISTRY } from '../registries/MaterialRegistry';

interface CrushAccumulator {
  sumMag: number;
  netX: number;
  netY: number;
}

export class CollisionDamageSystem {
  private crushAccum = new Map<number, CrushAccumulator>();

  public processStep(world: ISimulationWorld, dt: number): void {
    this.crushAccum.clear();

    // Reset peak impact trackers gently
    for (const ent of world.entities.entities.values()) {
      ent.lastPeakImpact *= 0.85;
      if (ent.fighter) {
        ent.fighter.isCrushed = false;
      }
    }

    // 1. Drain Collision Events (Start/Stop) for immediate triggers (Spring Pads, Cages, Nitro, Crown)
    world.eventQueue.drainCollisionEvents((h1, h2, started) => {
      if (!started) return;
      const e1 = world.entities.getByColliderHandle(h1);
      const e2 = world.entities.getByColliderHandle(h2);
      if (!e1 || !e2 || e1.id === e2.id) return;

      this.handleSpecialContactStart(world, e1, e2);
      this.handleSpecialContactStart(world, e2, e1);
    });

    // 2. Drain Contact Force Events for Kinetic Momentum Damage & Crush Accumulation
    const tempForce = { x: 0, y: 0 };
    const tempDir = { x: 0, y: 0 };

    world.eventQueue.drainContactForceEvents((ev) => {
      const h1 = ev.collider1();
      const h2 = ev.collider2();
      const e1 = world.entities.getByColliderHandle(h1);
      const e2 = world.entities.getByColliderHandle(h2);
      if (!e1 || !e2 || e1.id === e2.id) return;

      ev.totalForce(tempForce);
      ev.maxForceDirection(tempDir);
      const totalMag = ev.totalForceMagnitude();
      const maxMag = ev.maxForceMagnitude();

      // Accumulate opposing forces for Crush Check
      this.addCrushForce(e1.id, totalMag, tempForce.x, tempForce.y);
      this.addCrushForce(e2.id, totalMag, -tempForce.x, -tempForce.y);

      e1.lastPeakImpact = Math.max(e1.lastPeakImpact, maxMag);
      e2.lastPeakImpact = Math.max(e2.lastPeakImpact, maxMag);

      // Skip kinetic damage if either is a projectile (handled by ProjectileBehaviors) or debris
      if (e1.kind === 'projectile' || e2.kind === 'projectile') return;
      if (e1.kind === 'debris' || e2.kind === 'debris') return;

      this.evaluateKineticDamage(world, e1, e2, tempDir.x, tempDir.y, totalMag);
    });

    // 3. Evaluate Continuous Crush & Surface Interactions (Conveyors, Rolling Damage)
    for (const ent of world.entities.entities.values()) {
      if (ent.fighter && ent.fighter.alive) {
        this.evaluateEntityCrush(world, ent, dt);
        this.evaluateConveyorContact(world, ent);
      } else if (ent.block && !ent.block.isStatic && ent.block.hp > 0) {
        this.evaluateEntityCrush(world, ent, dt);
      }
    }
  }

  private addCrushForce(id: number, mag: number, fx: number, fy: number): void {
    let acc = this.crushAccum.get(id);
    if (!acc) {
      acc = { sumMag: 0, netX: 0, netY: 0 };
      this.crushAccum.set(id, acc);
    }
    acc.sumMag += mag;
    acc.netX += fx;
    acc.netY += fy;
  }

  private evaluateEntityCrush(world: ISimulationWorld, ent: EntityRecord, dt: number): void {
    const acc = this.crushAccum.get(ent.id);
    let squeezeForce = 0;
    if (acc) {
      const netMag = Math.hypot(acc.netX, acc.netY);
      squeezeForce = 0.5 * (acc.sumMag - netMag);
    }

    if (squeezeForce >= 260.0) {
      if (ent.fighter) {
        ent.fighter.crushAccumSec += dt;
        if (ent.fighter.crushAccumSec >= 0.14) {
          ent.fighter.isCrushed = true;
          const pos = ent.body.translation();
          world.damageEntity(ent.id, 48.0 * dt, null, 'crush', pos.x, pos.y);
          if (world.tick % 12 === 0) {
            world.events.emit({
              type: 'AudioCue',
              cueId: 'crush_creak',
              x: pos.x,
              y: pos.y,
              intensity: 0.65,
              pitchMul: world.rng.range(0.92, 1.08)
            });
          }
        }
      } else if (ent.block) {
        ent.block.crushAccumSec += dt;
        if (ent.block.crushAccumSec >= 0.14) {
          const pos = ent.body.translation();
          world.damageEntity(ent.id, 48.0 * dt, null, 'crush', pos.x, pos.y);
        }
      }
    } else {
      if (ent.fighter) ent.fighter.crushAccumSec = Math.max(0, ent.fighter.crushAccumSec - dt * 2);
      if (ent.block) ent.block.crushAccumSec = Math.max(0, ent.block.crushAccumSec - dt * 2);
    }
  }

  private evaluateConveyorContact(world: ISimulationWorld, ent: EntityRecord): void {
    for (const col of ent.colliders) {
      world.physicsWorld.contactPairsWith(col, (otherCol) => {
        const other = world.entities.getByColliderHandle(otherCol.handle);
        if (!other || !other.block || !other.block.isConveyor) return;
        const vel = ent.body.linvel();
        const targetVx = other.block.conveyorSpeed;
        const diff = targetVx - vel.x;
        ent.body.applyImpulse({ x: diff * ent.baseMassKg * 0.12, y: 0 }, true);
      });
    }
  }

  private handleSpecialContactStart(
    world: ISimulationWorld,
    actor: EntityRecord,
    target: EntityRecord
  ): void {
    // Spring Launch Pad
    if (target.block?.isSpringPad && !actor.block?.isStatic) {
      const impulse = target.block.springImpulse * Math.max(0.5, actor.baseMassKg);
      const vel = actor.body.linvel();
      actor.body.setLinvel({ x: vel.x, y: Math.min(vel.y, 0) }, true);
      actor.body.applyImpulse({ x: 0, y: -impulse }, true);
      if (actor.fighter) {
        actor.fighter.squashX = 0.75;
      }
      const p = target.body.translation();
      world.events.emit({
        type: 'AudioCue',
        cueId: 'rubber',
        x: p.x,
        y: p.y,
        intensity: 0.9,
        pitchMul: 1.2
      });
    }

    // Sticky Hyper-Bounce Gel Pad
    if (target.prop?.isStickyGel && !actor.block?.isStatic) {
      const pT = target.body.translation();
      const pA = actor.body.translation();
      const dx = pA.x - pT.x;
      const dy = pA.y - pT.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = dx / len;
      const ny = dy / len < -0.2 ? dy / len : -0.9;
      const bounceImp = 19.0 * Math.max(0.5, actor.baseMassKg);
      actor.body.applyImpulse({ x: nx * bounceImp * 0.5, y: ny * bounceImp }, true);
      world.events.emit({
        type: 'AudioCue',
        cueId: 'rubber',
        x: pT.x,
        y: pT.y,
        intensity: 0.85,
        pitchMul: 1.35
      });
    }

    // Containment Cage Auto-Snap Trap on Fighters
    if (
      target.prop?.propId === 'containment_cage' &&
      target.prop.trappedEntityId === null &&
      actor.fighter &&
      actor.fighter.alive &&
      actor.fighter.trappedInCageId === null &&
      actor.id !== target.prop.ownerId
    ) {
      const pC = target.body.translation();
      const pF = actor.body.translation();
      if (Math.hypot(pC.x - pF.x, pC.y - pF.y) <= 1.25) {
        target.prop.trappedEntityId = actor.id;
        target.prop.trappedTimer = 5.0;
        actor.fighter.trappedInCageId = target.id;
        actor.fighter.cageRattleCooldown = 0;
        world.events.emit({
          type: 'AudioCue',
          cueId: 'steel',
          x: pC.x,
          y: pC.y,
          intensity: 0.95,
          pitchMul: 0.85
        });
      }
    }

    // Spider-Mine trigger
    if (
      target.prop?.isSpiderMine &&
      target.prop.armed &&
      (actor.fighter || actor.enemy) &&
      actor.id !== target.prop.ownerId
    ) {
      const p = target.body.translation();
      world.triggerExplosion({
        x: p.x,
        y: p.y,
        radius: 3.0,
        maxDamage: 26,
        maxImpulse: 16,
        sourceEntityId: target.id,
        ownerId: target.prop.ownerId,
        style: 'cluster',
        color: '#FF7A29'
      });
      // Spawn 3 micro-bomblets
      for (let i = 0; i < 3; i++) {
        const ang = -Math.PI * 0.8 + i * 0.8 + world.rng.range(-0.15, 0.15);
        world.spawnProp({
          propId: 'cluster_bomblet',
          x: p.x + Math.cos(ang) * 0.4,
          y: p.y - 0.3,
          vx: Math.cos(ang) * 9.0,
          vy: Math.sin(ang) * 9.0 - 3.0,
          ownerId: target.prop.ownerId
        });
      }
      world.entities.destroyEntity(world.physicsWorld, target.id);
    }

    // Gravity Crown pick-up / ownership transfer in King of Crown handled in ModeControllers
  }

  private evaluateKineticDamage(
    world: ISimulationWorld,
    eA: EntityRecord,
    eB: EntityRecord,
    nx: number,
    ny: number,
    forceMag: number
  ): void {
    // Pair cooldown 0.12 s = 7 ticks
    const minId = Math.min(eA.id, eB.id);
    const maxId = Math.max(eA.id, eB.id);
    const pairKey = minId * 1000000 + maxId;
    const prevTick = world.entities.pairDamageCooldowns.get(pairKey) ?? -999;
    if (world.tick - prevTick < 7) return;

    const pA = eA.body.translation();
    const pB = eB.body.translation();
    const midX = (pA.x + pB.x) * 0.5;
    const midY = (pA.y + pB.y) * 0.5;

    const rAx = midX - pA.x;
    const rAy = midY - pA.y;
    const rBx = midX - pB.x;
    const rBy = midY - pB.y;

    const velA = eA.body.linvel();
    const velB = eB.body.linvel();
    const wA = eA.body.angvel();
    const wB = eB.body.angvel();

    // Rotational surface velocity cross(angVel, r) = [-w * ry, w * rx]
    const surfAx = velA.x - wA * rAy;
    const surfAy = velA.y + wA * rAx;
    const surfBx = velB.x - wB * rBy;
    const surfBy = velB.y + wB * rBx;

    const relVx = surfAx - surfBx;
    const relVy = surfAy - surfBy;

    const nLen = Math.hypot(nx, ny);
    const unitNx = nLen > 1e-4 ? nx / nLen : 0;
    const unitNy = nLen > 1e-4 ? ny / nLen : 1;
    const vN = Math.abs(relVx * unitNx + relVy * unitNy);

    // Also include rotational tangential speed when spinning fast (> 12 rad/s)
    const spinSpeedBonus = (Math.abs(wA) > 12 || Math.abs(wB) > 12) ? Math.hypot(relVx, relVy) * 0.35 : 0;
    const effectiveVn = Math.max(vN, spinSpeedBonus);

    const matA = eA.block ? MATERIAL_REGISTRY[eA.block.materialId] : undefined;
    const matB = eB.block ? MATERIAL_REGISTRY[eB.block.materialId] : undefined;
    const resistA = matA ? matA.impactResistanceSpeed : 4.5;
    const resistB = matB ? matB.impactResistanceSpeed : 4.5;
    const vMin = Math.max(4.5, Math.min(resistA, resistB));

    if (effectiveVn <= vMin && forceMag < 80) return;

    // Emit material Foley audio on meaningful collisions
    if (effectiveVn > 2.2) {
      const intensity = Math.min(1.0, effectiveVn / 18.0);
      world.events.emit({
        type: 'AudioCue',
        cueId: eA.soundProfile !== 'none' ? eA.soundProfile : eB.soundProfile,
        x: midX,
        y: midY,
        intensity,
        pitchMul: world.rng.range(0.92, 1.08)
      });
    }

    if (effectiveVn <= vMin) return;

    const invMassA = eA.body.isFixed() ? 0 : 1 / Math.max(0.05, eA.body.mass());
    const invMassB = eB.body.isFixed() ? 0 : 1 / Math.max(0.05, eB.body.mass());
    const invSum = invMassA + invMassB;
    if (invSum <= 0) return;
    const mEff = 1.0 / invSum;

    const vExcess = effectiveVn - vMin;
    const shapeA = eA.fighter ? SHAPE_REGISTRY[eA.fighter.shapeId] : undefined;
    const shapeB = eB.fighter ? SHAPE_REGISTRY[eB.fighter.shapeId] : undefined;

    const hardA = matA ? matA.hardnessMultiplier : 1.0;
    const hardB = matB ? matB.hardnessMultiplier : 1.0;
    let crushMultA = shapeA ? shapeA.crushDamageMultiplier : 1.0;
    let crushMultB = shapeB ? shapeB.crushDamageMultiplier : 1.0;

    if (eA.fighter?.activeBuffs.has('colossus_growth')) crushMultA *= 1.6;
    if (eB.fighter?.activeBuffs.has('colossus_growth')) crushMultB *= 1.6;

    // Apex-Triangle passive WEDGE_SPLITTER
    const wedgeBonusA =
      shapeA?.passiveTraitId === 'WEDGE_SPLITTER' &&
      (eB.block?.materialId === 'pine_wood' ||
        eB.block?.materialId === 'tempered_glass' ||
        eB.block?.materialId === 'glacial_ice')
        ? 1.35
        : 1.0;
    const wedgeBonusB =
      shapeB?.passiveTraitId === 'WEDGE_SPLITTER' &&
      (eA.block?.materialId === 'pine_wood' ||
        eA.block?.materialId === 'tempered_glass' ||
        eA.block?.materialId === 'glacial_ice')
        ? 1.35
        : 1.0;

    // Heavy Bulwark passive on Bastion-Hexagon
    const bulwarkRedA = shapeA?.passiveTraitId === 'HEAVY_BULWARK' ? 0.7 : 1.0;
    const bulwarkRedB = shapeB?.passiveTraitId === 'HEAVY_BULWARK' ? 0.7 : 1.0;

    // Slime cube absorbs 100% fall damage!
    if (eA.block?.materialId === 'slime_cube' || eB.block?.materialId === 'slime_cube') {
      return;
    }

    const baseDmg = 0.5 * mEff * Math.pow(vExcess, 1.55) * 0.44;
    let dmgOnA = baseDmg * hardB * crushMultB * wedgeBonusB * bulwarkRedA;
    let dmgOnB = baseDmg * hardA * crushMultA * wedgeBonusA * bulwarkRedB;

    // Grand Slam Piano drop crush spike
    if (eB.prop?.propId === 'grand_piano' && effectiveVn > 6.0 && eA.fighter) {
      dmgOnA = Math.max(dmgOnA, 55);
      world.applyStatus(eA.id, 'ACOUSTIC_DAZED', 100, eB.prop.ownerId);
    }
    if (eA.prop?.propId === 'grand_piano' && effectiveVn > 6.0 && eB.fighter) {
      dmgOnB = Math.max(dmgOnB, 55);
      world.applyStatus(eB.id, 'ACOUSTIC_DAZED', 100, eA.prop.ownerId);
    }

    // Soften self-damage on heavy falling blocks/fighters landing gently on static ground
    if (eB.body.isFixed() && eA.fighter) {
      dmgOnA *= 0.45;
      if (shapeA?.passiveTraitId === 'FLAT_FOOTING' && Math.abs(eA.body.rotation()) < 0.25) {
        dmgOnA *= 0.77;
      }
      // Landing squash
      eA.fighter.squashX = Math.min(1.38, 1.0 + effectiveVn * 0.025);
    }
    if (eA.body.isFixed() && eB.fighter) {
      dmgOnB *= 0.45;
      if (shapeB?.passiveTraitId === 'FLAT_FOOTING' && Math.abs(eB.body.rotation()) < 0.25) {
        dmgOnB *= 0.77;
      }
      eB.fighter.squashX = Math.min(1.38, 1.0 + effectiveVn * 0.025);
    }

    // Spawn grace protection
    if (eA.fighter && eA.fighter.spawnGraceTimer > 0) dmgOnA = 0;
    if (eB.fighter && eB.fighter.spawnGraceTimer > 0) dmgOnB = 0;

    // Ragdoll knockdown on high impulse
    const approxImpulse = mEff * effectiveVn;
    if (approxImpulse >= 12.0) {
      if (eA.fighter) eA.fighter.ragdollTimer = Math.max(eA.fighter.ragdollTimer, 0.45);
      if (eB.fighter) eB.fighter.ragdollTimer = Math.max(eB.fighter.ragdollTimer, 0.45);
    }

    world.entities.pairDamageCooldowns.set(pairKey, world.tick);

    if (dmgOnA >= 2.0) {
      world.damageEntity(eA.id, dmgOnA, eB.id, 'kinetic_impact', midX, midY);
    }
    if (dmgOnB >= 2.0) {
      world.damageEntity(eB.id, dmgOnB, eA.id, 'kinetic_impact', midX, midY);
    }

    const maxDmg = Math.max(dmgOnA, dmgOnB);
    if (maxDmg >= 14.0) {
      world.hitstopTicks = Math.max(world.hitstopTicks, 2);
      world.events.emit({
        type: 'CameraTrauma',
        amount: 0.16,
        hitstopTicks: 2,
        killFlash: false
      });
      world.events.emit({
        type: 'ParticleBurst',
        x: midX,
        y: midY,
        vx: -unitNy * 4,
        vy: unitNx * 4,
        count: 8,
        color: '#FFE07D',
        sizePx: 3,
        lifeSec: 0.3,
        spreadRad: Math.PI * 0.8,
        emissive: true,
        gravityMul: 0.5
      });
    }

    world.events.emit({
      type: 'CollisionImpact',
      entityA: eA.id,
      entityB: eB.id,
      x: midX,
      y: midY,
      nx: unitNx,
      ny: unitNy,
      impactSpeed: effectiveVn,
      impulse: approxImpulse,
      damageA: dmgOnA,
      damageB: dmgOnB,
      soundProfileA: eA.soundProfile,
      soundProfileB: eB.soundProfile,
      massA: eA.baseMassKg,
      massB: eB.baseMassKg
    });
  }
}
