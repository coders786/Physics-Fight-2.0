import type { ISimulationWorld } from '../core/SimulationContext';
import {
  LAYER_FIGHTER_ENEMY,
  LAYER_FIGHTER_PLAYER,
  LAYER_HEAVY_PROP,
  LAYER_PICKUP_POD,
  LAYER_WORLD_BLOCKS,
  LAYER_WORLD_STATIC,
  makeInteractionGroups,
  type EntityRecord,
  type PortalEndpoint
} from '../core/EntityManager';

export class ProjectileAndPropSystem {
  public update(world: ISimulationWorld, dt: number): void {
    this.updatePortals(world, dt);
    this.updateProps(world, dt);
    this.updateProjectiles(world, dt);
  }

  private updatePortals(world: ISimulationWorld, dt: number): void {
    const expiredOwners: number[] = [];

    for (const [ownerId, pair] of world.entities.portals) {
      if (pair.portalA.active) {
        pair.portalA.lifetime -= dt;
        if (pair.portalA.lifetime <= 0) pair.portalA.active = false;
      }
      if (pair.portalB.active) {
        pair.portalB.lifetime -= dt;
        if (pair.portalB.lifetime <= 0) pair.portalB.active = false;
      }

      if (!pair.portalA.active && !pair.portalB.active) {
        expiredOwners.push(ownerId);
        continue;
      }
      if (!pair.portalA.active || !pair.portalB.active) continue;

      for (const ent of world.entities.entities.values()) {
        if (ent.body.isFixed() || ent.kind === 'debris' || ent.portalCooldown > 0) continue;
        if (ent.projectile?.projectileId === 'portal_bolt') continue;

        const p = ent.body.translation();
        const vel = ent.body.linvel();

        if (this.tryTeleport(world, ent, p.x, p.y, vel.x, vel.y, pair.portalA, pair.portalB)) {
          continue;
        }
        this.tryTeleport(world, ent, p.x, p.y, vel.x, vel.y, pair.portalB, pair.portalA);
      }
    }

    for (const oid of expiredOwners) {
      world.entities.portals.delete(oid);
    }
  }

  private tryTeleport(
    world: ISimulationWorld,
    ent: EntityRecord,
    ex: number,
    ey: number,
    vx: number,
    vy: number,
    src: PortalEndpoint,
    dst: PortalEndpoint
  ): boolean {
    const dist = Math.hypot(ex - src.x, ey - src.y);
    if (dist > 0.85) return false;

    // Must be moving toward or inside portal plane
    const dotIn = vx * -src.normalX + vy * -src.normalY;
    if (dotIn < -1.0) return false;

    const inSpeed = Math.hypot(vx, vy);
    const outSpeed = Math.max(8.0, inSpeed);

    const tInX = -src.normalY;
    const tInY = src.normalX;
    const vN = Math.max(0.15, vx * -src.normalX + vy * -src.normalY);
    const vT = vx * tInX + vy * tInY;

    const tOutX = -dst.normalY;
    const tOutY = dst.normalX;
    let outDirX = dst.normalX * vN - tOutX * vT;
    let outDirY = dst.normalY * vN - tOutY * vT;
    const dirLen = Math.hypot(outDirX, outDirY) || 1;
    outDirX /= dirLen;
    outDirY /= dirLen;

    const offset = ent.projectile ? ent.projectile.radius + 0.35 : 0.95;
    const destX = dst.x + dst.normalX * offset;
    const destY = dst.y + dst.normalY * offset;

    ent.body.setTranslation({ x: destX, y: destY }, true);
    ent.body.setLinvel({ x: outDirX * outSpeed, y: outDirY * outSpeed }, true);
    if (ent.projectile) {
      ent.body.setRotation(Math.atan2(outDirY, outDirX), true);
    }
    ent.portalCooldown = 0.14;

    world.events.emit({
      type: 'PortalTeleport',
      entityId: ent.id,
      fromX: ex,
      fromY: ey,
      toX: destX,
      toY: destY
    });
    world.events.emit({
      type: 'AudioCue',
      cueId: 'portal_warp',
      x: destX,
      y: destY,
      intensity: 0.75,
      pitchMul: 1.0
    });
    return true;
  }

  private updateProps(world: ISimulationWorld, dt: number): void {
    const toDestroy: number[] = [];

    for (const ent of world.entities.entities.values()) {
      if (!ent.prop) continue;
      const pr = ent.prop;
      pr.lifetime += dt;
      if (pr.flashTimer > 0) pr.flashTimer = Math.max(0, pr.flashTimer - dt);

      if (pr.maxLifetime > 0 && pr.lifetime >= pr.maxLifetime) {
        toDestroy.push(ent.id);
        continue;
      }

      const p = ent.body.translation();

      // Singularity Grenade: 0.75s prime -> 2.0s implosion -> Supernova Burst!
      if (pr.propId === 'singularity_orb') {
        if (!pr.isSingularityActive && pr.lifetime >= 0.75) {
          pr.isSingularityActive = true;
          pr.singularityTimer = 2.0;
          ent.body.setBodyType(world.rapier.RigidBodyType.Fixed, true);
          world.events.emit({ type: 'AudioCue', cueId: 'singularity_hum', x: p.x, y: p.y, intensity: 0.95, pitchMul: 1.0 });
        } else if (pr.isSingularityActive) {
          pr.singularityTimer -= dt;
          // Pull all dynamic objects within 6.8m inward
          for (const other of world.entities.entities.values()) {
            if (other.id === ent.id || other.body.isFixed() || other.kind === 'static_wall') continue;
            const op = other.body.translation();
            const dx = p.x - op.x;
            const dy = p.y - op.y;
            const dist = Math.hypot(dx, dy);
            if (dist <= 6.8 && dist > 0.05) {
              const force = 360.0 / Math.max(1.1, dist);
              other.body.applyImpulse({ x: (dx / dist) * force * dt, y: (dy / dist) * force * dt }, true);
            }
          }
          if (pr.singularityTimer <= 0) {
            world.triggerExplosion({
              x: p.x,
              y: p.y,
              radius: 4.5,
              maxDamage: 32,
              maxImpulse: 26,
              sourceEntityId: ent.id,
              ownerId: pr.ownerId,
              style: 'singularity',
              color: '#B24BFF'
            });
            world.events.emit({ type: 'SingularityBurst', x: p.x, y: p.y, radius: 4.5 });
            toDestroy.push(ent.id);
            continue;
          }
        }
      }

      // Containment Cage: hold trapped victim cleanly + auto-rust timer (5.0s max)
      if (pr.propId === 'containment_cage' && pr.trappedEntityId !== null) {
        const victim = world.entities.entities.get(pr.trappedEntityId);
        if (!victim || !victim.fighter || !victim.fighter.alive) {
          pr.trappedEntityId = null;
        } else {
          pr.trappedTimer -= dt;
          victim.body.setTranslation({ x: p.x, y: p.y }, true);
          victim.body.setLinvel(ent.body.linvel(), true);
          if (pr.trappedTimer <= 0) {
            // Auto-rust break guarantees zero softlock!
            victim.fighter.trappedInCageId = null;
            pr.trappedEntityId = null;
            toDestroy.push(ent.id);
            continue;
          }
        }
      }

      // Spider-Mine: cling on first contact, arm after 0.60s, proximity 1.8m
      if (pr.isSpiderMine) {
        if (!pr.armed && pr.lifetime >= 0.60) {
          pr.armed = true;
        }
        if (pr.stuckToEntityId === null) {
          for (const col of ent.colliders) {
            world.physicsWorld.contactPairsWith(col, (otherCol) => {
              if (pr.stuckToEntityId !== null) return;
              const other = world.entities.getByColliderHandle(otherCol.handle);
              if (!other || other.id === ent.id || other.projectile) return;
              pr.stuckToEntityId = other.id;
              const op = other.body.translation();
              const jData = world.rapier.JointData.fixed(
                { x: 0, y: 0 },
                0,
                { x: p.x - op.x, y: p.y - op.y },
                0
              );
              world.createDestructibleJoint({
                entityA: ent.id,
                entityB: other.id,
                jointType: 'polymer_weld',
                jointData: jData,
                restLength: 0,
                springStiffness: 400,
                breakForce: 800,
                maxStretchM: 1.5,
                anchorLocalA: { x: 0, y: 0 },
                anchorLocalB: { x: p.x - op.x, y: p.y - op.y },
                color: '#C99E44'
              });
            });
          }
        }
        if (pr.armed) {
          for (const other of world.entities.entities.values()) {
            if ((!other.fighter && !other.enemy) || other.id === pr.ownerId) continue;
            const op = other.body.translation();
            if (Math.hypot(op.x - p.x, op.y - p.y) <= 1.8) {
              world.triggerExplosion({
                x: p.x,
                y: p.y,
                radius: 3.0,
                maxDamage: 26,
                maxImpulse: 16,
                sourceEntityId: ent.id,
                ownerId: pr.ownerId,
                style: 'cluster',
                color: '#FF7A29'
              });
              for (let i = 0; i < 3; i++) {
                const ang = -Math.PI * 0.8 + i * 0.8;
                world.spawnProp({
                  propId: 'cluster_bomblet',
                  x: p.x + Math.cos(ang) * 0.4,
                  y: p.y - 0.3,
                  vx: Math.cos(ang) * 9.0,
                  vy: Math.sin(ang) * 9.0 - 3.0,
                  ownerId: pr.ownerId
                });
              }
              toDestroy.push(ent.id);
              break;
            }
          }
        }
      }

      // Cluster Micro-Bomblet
      if (pr.propId === 'cluster_bomblet' && pr.lifetime >= 0.45) {
        world.triggerExplosion({
          x: p.x,
          y: p.y,
          radius: 1.8,
          maxDamage: 10,
          maxImpulse: 8,
          sourceEntityId: ent.id,
          ownerId: pr.ownerId,
          style: 'cluster',
          color: '#FFAE66'
        });
        toDestroy.push(ent.id);
      }

      // Hyper-Bounce Green Orb bounce cap (16 bounces)
      if (pr.propId === 'green_orb') {
        for (const col of ent.colliders) {
          let bounced = false;
          world.physicsWorld.contactPairsWith(col, () => {
            if (!bounced && world.tick % 4 === 0) {
              pr.bounceCount++;
              bounced = true;
            }
          });
        }
        if (pr.bounceCount >= 16) {
          world.events.emit({
            type: 'ParticleBurst',
            x: p.x,
            y: p.y,
            vx: 0,
            vy: 0,
            count: 14,
            color: '#36E875',
            sizePx: 4,
            lifeSec: 0.35,
            spreadRad: Math.PI * 2,
            emissive: true,
            gravityMul: 0.4
          });
          toDestroy.push(ent.id);
        }
      }
    }

    for (let i = 0; i < toDestroy.length; i++) {
      world.entities.destroyEntity(world.physicsWorld, toDestroy[i]);
    }
  }

  private updateProjectiles(world: ISimulationWorld, dt: number): void {
    const toDestroy: number[] = [];

    for (const ent of Array.from(world.entities.entities.values())) {
      if (!ent.projectile) continue;
      if (!world.entities.entities.has(ent.id)) continue;
      const proj = ent.projectile;
      proj.age += dt;
      if (proj.age >= proj.maxAge) {
        toDestroy.push(ent.id);
        continue;
      }

      // Captured inside Torus-Ring orbit — skip normal flight
      if (proj.capturedByTorusId !== null) continue;

      // Copy the velocity out into plain numbers: the Vector returned by Rapier must not stay
      // live across the &mut body calls below (wasm-bindgen rejects that as unsafe aliasing).
      const velRaw = ent.body.linvel();
      const velX = velRaw.x;
      const velY = velRaw.y;
      const speed = Math.hypot(velX, velY);

      // Accelerating rocket or decelerating frost plume
      if (proj.accel !== 0 && speed > 0.1) {
        const nextSpeed = Math.max(2.0, Math.min(proj.maxSpeed, speed + proj.accel * dt));
        ent.body.setLinvel({ x: (velX / speed) * nextSpeed, y: (velY / speed) * nextSpeed }, true);
      }
      if (proj.projectileId === 'saw_disc') {
        ent.body.setAngvel(32.0, true);
      } else if (speed > 1.0 && proj.behaviorId !== 'polymer_weld_blob') {
        ent.body.setRotation(Math.atan2(velY, velX), true);
      }

      const posRaw = ent.body.translation();
      const p = { x: posRaw.x, y: posRaw.y };
      let destroyed = false;

      // 1. Check real Rapier contact pairs (guarantees Torus inner-hole bypass!)
      // Contacts are COLLECTED here and resolved after the callback returns: handleProjectileHit
      // mutates bodies and destroys entities, and doing that while Rapier's narrow phase is
      // borrowed trips wasm-bindgen's "recursive use of an object" aliasing guard.
      const contacts: EntityRecord[] = [];
      for (const col of ent.colliders) {
        world.physicsWorld.contactPairsWith(col, (otherCol) => {
          const other = world.entities.getByColliderHandle(otherCol.handle);
          if (!other || other.id === ent.id) return;
          if (other.id === proj.ownerId && proj.age < 0.25) return;
          if (proj.hitEntities.has(other.id)) return;
          if (contacts.some((c) => c.id === other.id)) return;
          contacts.push(other);
        });
      }

      for (const other of contacts) {
        // Another projectile may have destroyed this target earlier in the same tick.
        if (!world.entities.entities.has(other.id)) continue;
        destroyed = this.handleProjectileHit(world, ent, other, p.x, p.y, velX, velY);
        if (destroyed) break;
      }

      // 2. High-speed CCD Ray Sweep fallback for fast bullets (> 20 m/s) in case contact pair resolved cleanly during step
      if (!destroyed && speed > 18.0 && proj.bouncesLeft === 0) {
        const prevX = ent.transform.prevX;
        const prevY = ent.transform.prevY;
        const sweepDx = p.x - prevX;
        const sweepDy = p.y - prevY;
        const sweepDist = Math.hypot(sweepDx, sweepDy);
        if (sweepDist > 0.05) {
          const ray = new world.rapier.Ray({ x: prevX, y: prevY }, { x: sweepDx / sweepDist, y: sweepDy / sweepDist });
          const filterGroups = makeInteractionGroups(
            0xffff,
            LAYER_WORLD_STATIC | LAYER_WORLD_BLOCKS | LAYER_FIGHTER_PLAYER | LAYER_FIGHTER_ENEMY | LAYER_HEAVY_PROP | LAYER_PICKUP_POD
          );
          const hit = world.physicsWorld.castRayAndGetNormal(
            ray,
            sweepDist,
            true,
            undefined,
            filterGroups,
            undefined,
            undefined,
            (c) => {
              const target = world.entities.getByColliderHandle(c.handle);
              if (!target) return true;
              if (target.id === ent.id) return false;
              if (target.id === proj.ownerId && proj.age < 0.25) return false;
              if (proj.hitEntities.has(target.id)) return false;
              return true;
            }
          );
          if (hit) {
            const target = world.entities.getByColliderHandle(hit.collider.handle);
            if (target) {
              const hx = prevX + (sweepDx / sweepDist) * hit.timeOfImpact;
              const hy = prevY + (sweepDy / sweepDist) * hit.timeOfImpact;
              destroyed = this.handleProjectileHit(
                world,
                ent,
                target,
                hx,
                hy,
                velX,
                velY,
                hit.normal.x,
                hit.normal.y
              );
            }
          }
        }
      }

      if (destroyed) {
        toDestroy.push(ent.id);
      }
    }

    for (let i = 0; i < toDestroy.length; i++) {
      world.entities.destroyEntity(world.physicsWorld, toDestroy[i]);
    }
  }

  private handleProjectileHit(
    world: ISimulationWorld,
    projEnt: EntityRecord,
    target: EntityRecord,
    hx: number,
    hy: number,
    vx: number,
    vy: number,
    nx = 0,
    ny = -1
  ): boolean {
    const proj = projEnt.projectile!;
    proj.hitEntities.add(target.id);

    // Falling Supply Pod parachute pop!
    if (target.pickup) {
      target.pickup.parachuteOpen = false;
      target.body.setGravityScale(1.2, true);
      target.body.applyImpulse({ x: vx * 0.12, y: vy * 0.12 }, true);
      return true;
    }

    // Aegis Shield Pod reflects small ballistic rounds (mass <= 0.15 kg)
    if (target.fighter?.activeBuffs.has('aegis_shield') && projEnt.baseMassKg <= 0.15 && proj.explosionRadius === 0) {
      projEnt.body.setLinvel({ x: -vx * 1.1, y: -vy * 1.1 }, true);
      proj.ownerId = target.id;
      proj.hitEntities.clear();
      proj.hitEntities.add(target.id);
      world.events.emit({ type: 'AudioCue', cueId: 'parry_bell', x: hx, y: hy, intensity: 0.8, pitchMul: 1.1 });
      return false;
    }

    // Open Portal A / B on portal_bolt impact
    if (proj.behaviorId === 'open_portal') {
      const owner = world.entities.entities.get(proj.ownerId);
      const slot = owner?.fighter?.weapons[owner.fighter.activeWeaponIndex];
      const nextSlot = slot?.portalNextSlot === 'A' ? 'B' : 'A'; // toggled on fire, so invert back
      const len = Math.hypot(nx, ny) || 1;
      const outNx = nx / len;
      const outNy = ny / len;

      let pair = world.entities.portals.get(proj.ownerId);
      if (!pair) {
        pair = {
          ownerId: proj.ownerId,
          portalA: { entityId: null, x: 0, y: 0, normalX: 0, normalY: -1, active: false, lifetime: 0 },
          portalB: { entityId: null, x: 0, y: 0, normalX: 0, normalY: -1, active: false, lifetime: 0 }
        };
        world.entities.portals.set(proj.ownerId, pair);
      }
      const ep = nextSlot === 'A' ? pair.portalA : pair.portalB;
      ep.x = hx;
      ep.y = hy;
      ep.normalX = outNx;
      ep.normalY = outNy;
      ep.active = true;
      ep.lifetime = 14.0;

      world.events.emit({
        type: 'ParticleBurst',
        x: hx,
        y: hy,
        vx: outNx * 3,
        vy: outNy * 3,
        count: 10,
        color: nextSlot === 'A' ? '#29E3FF' : '#FF9429',
        sizePx: 4,
        lifeSec: 0.35,
        spreadRad: 1.0,
        emissive: true,
        gravityMul: 0
      });
      return true;
    }

    // Spawn Hyper-Bounce Gel Pad
    if (proj.behaviorId === 'spawn_gel_pad') {
      world.spawnProp({ propId: 'sticky_gel_pad', x: hx, y: hy - 0.15, ownerId: proj.ownerId });
      return true;
    }

    // Winch Harpoon impale
    if (proj.behaviorId === 'winch_harpoon') {
      const shooter = world.entities.entities.get(proj.ownerId);
      if (shooter && shooter.fighter) {
        const sp = shooter.body.translation();
        const tp = target.body.translation();
        const dist = Math.max(1.2, Math.hypot(tp.x - sp.x, tp.y - sp.y));
        const jData = world.rapier.JointData.rope(dist, { x: 0, y: 0 }, { x: hx - tp.x, y: hy - tp.y });
        world.createDestructibleJoint({
          entityA: shooter.id,
          entityB: target.id,
          jointType: 'harpoon',
          jointData: jData,
          restLength: dist,
          springStiffness: 0,
          breakForce: 900,
          maxStretchM: 18,
          anchorLocalA: { x: 0, y: 0 },
          anchorLocalB: { x: hx - tp.x, y: hy - tp.y },
          color: '#C99E44',
          maxLifetime: 4.5
        });
        shooter.fighter.harpoonProjectileId = target.id;
      }
      if (target.fighter || target.enemy) {
        world.damageEntity(target.id, proj.damage, proj.ownerId, 'harpoon', hx, hy);
      }
      return true;
    }

    // Explosive rocket
    if (proj.explosionRadius > 0) {
      if (proj.age < 0.08 && target.id === proj.ownerId) return false;
      world.triggerExplosion({
        x: hx,
        y: hy,
        radius: proj.explosionRadius,
        maxDamage: proj.explosionDamage,
        maxImpulse: proj.explosionImpulse,
        sourceEntityId: projEnt.id,
        ownerId: proj.ownerId,
        heatAmount: 75,
        applyDaze: true,
        style: 'fire',
        color: '#FF7A29'
      });
      return true;
    }

    // Polarity Sentinel Front Magnetic Shield deflection!
    if (target.enemy?.archetypeId === 'polarity_sentinel') {
      const tp = target.body.translation();
      const dirToProj = hx - tp.x;
      const facing = target.enemy.telegraphX >= 0 ? 1 : -1;
      if (dirToProj * facing > 0.15) {
        projEnt.body.setLinvel({ x: -vx * 1.1, y: -vy * 1.1 }, true);
        proj.hitEntities.clear();
        proj.hitEntities.add(target.id);
        world.events.emit({ type: 'AudioCue', cueId: 'parry_bell', x: hx, y: hy, intensity: 0.7, pitchMul: 0.9 });
        return false;
      }
    }

    // Normal damage & knockback impulse
    const isBlock = target.kind === 'block';
    const dmg = isBlock ? proj.blockDamage : proj.damage;
    if (dmg > 0) {
      world.damageEntity(target.id, dmg, proj.ownerId, proj.weaponId, hx, hy);
    }

    // The hit above may have shattered/destroyed the target this very tick; its Rapier body
    // handle is then freed and touching it panics the wasm module.
    if (!world.entities.entities.has(target.id)) return true;

    if (!target.body.isFixed() && proj.impulse > 0) {
      const spd = Math.hypot(vx, vy) || 1;
      target.body.applyImpulse({ x: (vx / spd) * proj.impulse, y: (vy / spd) * proj.impulse }, true);
      if (target.fighter && proj.impulse >= 12.0) {
        target.fighter.ragdollTimer = Math.max(target.fighter.ragdollTimer, 0.35);
      }
    }

    if (proj.statusId) {
      world.applyStatus(target.id, proj.statusId, proj.statusAmount, proj.ownerId);
    }

    world.events.emit({
      type: 'ParticleBurst',
      x: hx,
      y: hy,
      vx: -vx * 0.15,
      vy: -vy * 0.15,
      count: 6,
      color: proj.color,
      sizePx: 3,
      lifeSec: 0.22,
      spreadRad: 1.2,
      emissive: true,
      gravityMul: 0.5
    });

    // Rail-bolt pierces 1 Wood or Glass block with 75% retained damage
    if (
      proj.pierceLeft > 0 &&
      target.block &&
      (target.block.materialId === 'pine_wood' || target.block.materialId === 'tempered_glass')
    ) {
      proj.pierceLeft--;
      proj.damage *= 0.75;
      proj.blockDamage *= 0.75;
      return false;
    }

    // Ricochet Ripper Saw Disc slices through Wood/Glass or bounces off Steel/Stone up to 8 times
    if (proj.behaviorId === 'ricochet_saw') {
      if (
        target.block &&
        (target.block.materialId === 'pine_wood' || target.block.materialId === 'tempered_glass')
      ) {
        return false; // slices straight through!
      }
      if (proj.bouncesLeft > 0) {
        proj.bouncesLeft--;
        proj.hitEntities.delete(target.id); // can hit again later
        return false;
      }
    }

    return true;
  }
}
