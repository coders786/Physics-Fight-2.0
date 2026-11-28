import type { ISimulationWorld } from '../core/SimulationContext';
import type { CommandFrame } from '../core/CommandFrame';
import {
  LAYER_HEAVY_PROP,
  LAYER_WORLD_BLOCKS,
  LAYER_WORLD_STATIC,
  makeInteractionGroups,
  type EntityRecord
} from '../core/EntityManager';
import { SHAPE_REGISTRY } from '../registries/ShapeRegistry';

export type ShapeAbilityFn = (
  world: ISimulationWorld,
  fighterEnt: EntityRecord,
  cmd: CommandFrame
) => void;

export type ShapeAbilityTickFn = (
  world: ISimulationWorld,
  fighterEnt: EntityRecord,
  dt: number,
  cmd: CommandFrame
) => void;

function getAimDir(fighterEnt: EntityRecord): [number, number] {
  const f = fighterEnt.fighter!;
  const len = Math.hypot(f.aimX, f.aimY);
  if (len > 1e-4) return [f.aimX / len, f.aimY / len];
  return [f.facingX >= 0 ? 1 : -1, 0];
}

export const SHAPE_ABILITY_ACTIVATE: Record<string, ShapeAbilityFn> = {
  ANCHOR_SLAM: (world, ent) => {
    const f = ent.fighter!;
    const p = ent.body.translation();
    ent.body.setRotation(0, true);
    ent.body.setAngvel(0, true);
    ent.body.setAdditionalMass(ent.baseMassKg * 3.5, true);
    f.abilityActiveTimer = 0.65;
    if (!f.grounded) {
      ent.body.setLinvel({ x: ent.body.linvel().x * 0.25, y: 24.0 }, true);
    } else {
      // Grounded stomp pulse immediately (1.8 m)
      world.triggerExplosion({
        x: p.x,
        y: p.y + 0.3,
        radius: 1.8,
        maxDamage: 16,
        maxImpulse: 18,
        sourceEntityId: ent.id,
        ownerId: ent.id,
        style: 'shock',
        color: '#84A9FF'
      });
      world.events.emit({ type: 'AnchorSlam', entityId: ent.id, x: p.x, y: p.y, radius: 1.8 });
    }
    world.events.emit({ type: 'AudioCue', cueId: 'steel', x: p.x, y: p.y, intensity: 1.0, pitchMul: 0.65 });
  },

  PINBALL_OVERDRIVE: (world, ent) => {
    const f = ent.fighter!;
    const [dx, dy] = getAimDir(ent);
    f.abilityActiveTimer = 1.3;
    f.abilityAuxTimer = 0;
    for (const col of ent.colliders) {
      col.setRestitution(1.35);
    }
    ent.body.setLinvel({ x: dx * 18.0, y: dy * 18.0 }, true);
    ent.body.setAngvel((dx >= 0 ? 1 : -1) * 40.0, true);
    const p = ent.body.translation();
    world.events.emit({ type: 'AudioCue', cueId: 'rubber', x: p.x, y: p.y, intensity: 0.9, pitchMul: 1.4 });
  },

  VECTOR_DRILL_THRUST: (world, ent) => {
    const f = ent.fighter!;
    const [dx, dy] = getAimDir(ent);
    f.abilityActiveTimer = 0.42;
    f.abilityAuxTimer = 1; // 1 block pierce remaining
    const aimAngle = Math.atan2(dy, dx) + Math.PI / 2;
    ent.body.setRotation(aimAngle, true);
    ent.body.setAngvel(0, true);
    ent.body.setGravityScale(0.1, true);
    ent.body.setLinvel({ x: dx * 21.0, y: dy * 21.0 }, true);
    const p = ent.body.translation();
    world.events.emit({
      type: 'ParticleBurst',
      x: p.x,
      y: p.y,
      vx: -dx * 6,
      vy: -dy * 6,
      count: 14,
      color: '#FF9491',
      sizePx: 4,
      lifeSec: 0.28,
      spreadRad: 0.7,
      emissive: true,
      gravityMul: 0
    });
  },

  REPULSOR_SHOCKWAVE: (world, ent) => {
    const f = ent.fighter!;
    f.abilityActiveTimer = 0.16;
    const p = ent.body.translation();
    const radius = 4.2;

    // Reverse ALL projectiles inside 4.2m
    for (const other of world.entities.entities.values()) {
      if (other.id === ent.id || other.kind === 'debris' || other.kind === 'static_wall') continue;
      const op = other.body.translation();
      const dx = op.x - p.x;
      const dy = op.y - p.y;
      const dist = Math.hypot(dx, dy);
      if (dist > radius) continue;

      if (other.projectile) {
        const vel = other.body.linvel();
        const nvx = -vel.x * 1.25;
        const nvy = -vel.y * 1.25;
        other.body.setLinvel({ x: nvx, y: nvy }, true);
        other.body.setRotation(Math.atan2(nvy, nvx), true);
        other.projectile.ownerId = ent.id;
        other.projectile.hitEntities.clear();
      } else if (!other.body.isFixed()) {
        const ux = dist > 1e-4 ? dx / dist : 0;
        const uy = dist > 1e-4 ? dy / dist : -1;
        const falloff = 1 - dist / radius;
        const imp = 26.0 * Math.max(0.25, falloff);
        other.body.applyImpulse({ x: ux * imp, y: uy * imp - 3.0 }, true);
        if (other.fighter || other.enemy) {
          world.damageEntity(other.id, 14 * Math.max(0.35, falloff), ent.id, 'repulsor', op.x, op.y);
        }
      }
    }

    world.events.emit({ type: 'Repulsor', entityId: ent.id, x: p.x, y: p.y, radius });
    world.events.emit({ type: 'CameraTrauma', amount: 0.35, hitstopTicks: 2, killFlash: false });
    world.events.emit({ type: 'AudioCue', cueId: 'repulsor', x: p.x, y: p.y, intensity: 1.0, pitchMul: 1.0 });
  },

  CYCLONE_BLADE_SPIN: (world, ent) => {
    const f = ent.fighter!;
    f.abilityActiveTimer = 1.0;
    f.abilityAuxTimer = 0;
    ent.body.setAngvel(36.0, true);
    const p = ent.body.translation();
    world.events.emit({ type: 'AudioCue', cueId: 'steel', x: p.x, y: p.y, intensity: 0.85, pitchMul: 1.5 });
  },

  ELASTIC_SPRING_TETHER: (world, ent) => {
    const f = ent.fighter!;
    // If already tethered, snap tether for slingshot!
    if (f.tetherJointId !== null) {
      world.entities.removeJoint(world.physicsWorld, f.tetherJointId);
      f.tetherJointId = null;
      f.tetherTargetId = null;
      return;
    }

    const p = ent.body.translation();
    const [dx, dy] = getAimDir(ent);
    const ray = new world.rapier.Ray({ x: p.x + dx * 0.75, y: p.y + dy * 0.75 }, { x: dx, y: dy });
    const filterGroups = makeInteractionGroups(
      0xffff,
      LAYER_WORLD_STATIC | LAYER_WORLD_BLOCKS | LAYER_HEAVY_PROP
    );
    const hit = world.physicsWorld.castRay(ray, 9.5, true, undefined, filterGroups);
    if (!hit) return;

    const target = world.entities.getByColliderHandle(hit.collider.handle);
    if (!target || target.id === ent.id) return;

    const hitWx = p.x + dx * (0.75 + hit.timeOfImpact);
    const hitWy = p.y + dy * (0.75 + hit.timeOfImpact);
    const tp = target.body.translation();
    const ta = target.body.rotation();
    const cosT = Math.cos(-ta);
    const sinT = Math.sin(-ta);
    const lx = (hitWx - tp.x) * cosT - (hitWy - tp.y) * sinT;
    const ly = (hitWx - tp.x) * sinT + (hitWy - tp.y) * cosT;

    const jointData = world.rapier.JointData.spring(1.6, 220.0, 14.0, { x: 0, y: 0 }, { x: lx, y: ly });
    const jrec = world.createDestructibleJoint({
      entityA: ent.id,
      entityB: target.id,
      jointType: 'tether',
      jointData,
      restLength: 1.6,
      springStiffness: 220.0,
      breakForce: 900,
      maxStretchM: 12.0,
      anchorLocalA: { x: 0, y: 0 },
      anchorLocalB: { x: lx, y: ly },
      color: '#2BE08E',
      maxLifetime: 2.2
    });
    if (jrec) {
      f.tetherJointId = jrec.id;
      f.tetherTargetId = target.id;
      world.events.emit({ type: 'AudioCue', cueId: 'rubber', x: p.x, y: p.y, intensity: 0.7, pitchMul: 1.25 });
    }
  },

  BOOMERANG_ORBIT: (world, ent) => {
    const f = ent.fighter!;
    const [dx, dy] = getAimDir(ent);
    f.abilityActiveTimer = 0.80; // 0.40s outbound + 0.40s return
    f.abilityAuxTimer = 0;
    f.dashDirX = dx;
    f.dashDirY = dy;
    ent.body.setGravityScale(0.05, true);
    ent.body.setLinvel({ x: dx * 21.0, y: dy * 21.0 }, true);
    ent.body.setAngvel(28.0, true);
    const p = ent.body.translation();
    world.events.emit({ type: 'AudioCue', cueId: 'whoosh', x: p.x, y: p.y, intensity: 0.85, pitchMul: 1.15 });
  },

  LEVER_CATAPULT: (world, ent) => {
    const f = ent.fighter!;
    f.abilityActiveTimer = 0.30;
    const sign = f.facingX >= 0 ? 1 : -1;
    ent.body.applyTorqueImpulse(sign * 22.0, true);
    ent.body.setAngvel(sign * 24.0, true);
    const p = ent.body.translation();
    world.events.emit({ type: 'AudioCue', cueId: 'whoosh', x: p.x, y: p.y, intensity: 0.8, pitchMul: 0.85 });
  },

  JETSTREAM_GUST: (world, ent) => {
    const f = ent.fighter!;
    const [dx, dy] = getAimDir(ent);
    const p = ent.body.translation();
    f.abilityActiveTimer = 0.25;
    ent.body.setLinvel({ x: dx * 16.0, y: dy * 16.0 }, true);

    // Emit 6.5m directional wake cone pushing everything behind/away
    const wakeDirX = -dx;
    const wakeDirY = -dy;
    for (const other of world.entities.entities.values()) {
      if (other.id === ent.id || other.body.isFixed() || other.kind === 'debris') continue;
      const op = other.body.translation();
      const ox = op.x - p.x;
      const oy = op.y - p.y;
      const dist = Math.hypot(ox, oy);
      if (dist > 6.5 || dist < 1e-4) continue;
      const dot = (ox / dist) * wakeDirX + (oy / dist) * wakeDirY;
      if (dot > 0.25) {
        const scale = 1 - dist / 6.5;
        other.body.applyImpulse({ x: wakeDirX * 16.0 * scale, y: wakeDirY * 16.0 * scale }, true);
      }
    }

    world.events.emit({
      type: 'ParticleBurst',
      x: p.x,
      y: p.y,
      vx: wakeDirX * 8,
      vy: wakeDirY * 8,
      count: 16,
      color: '#E2FAFF',
      sizePx: 4,
      lifeSec: 0.35,
      spreadRad: 0.65,
      emissive: true,
      gravityMul: 0
    });
    world.events.emit({ type: 'AudioCue', cueId: 'wind_gust', x: p.x, y: p.y, intensity: 0.9, pitchMul: 1.1 });
  },

  TORQUE_OVERCLOCK: (world, ent) => {
    const f = ent.fighter!;
    f.abilityActiveTimer = 1.4;
    f.abilityAuxTimer = 0;
    const sign = f.facingX >= 0 ? 1 : -1;
    ent.body.setAngvel(sign * 50.0, true);
    const p = ent.body.translation();
    world.events.emit({ type: 'AudioCue', cueId: 'steel', x: p.x, y: p.y, intensity: 0.85, pitchMul: 1.3 });
  },

  ROTOR_UPDRAFT: (world, ent) => {
    const f = ent.fighter!;
    f.abilityActiveTimer = 1.2;
    ent.body.setAngvel(42.0, true);
    const p = ent.body.translation();
    world.events.emit({ type: 'AudioCue', cueId: 'wind_gust', x: p.x, y: p.y, intensity: 0.8, pitchMul: 0.85 });
  },

  GYRO_RING_CAPTURE: (world, ent) => {
    const f = ent.fighter!;
    const p = ent.body.translation();
    // If already capturing & tapped again, or timer ended -> fire captured projectiles!
    if (f.abilityActiveTimer > 0 && f.capturedProjectiles.length > 0) {
      releaseCapturedTorusProjectiles(world, ent);
      f.abilityActiveTimer = 0;
      return;
    }
    f.abilityActiveTimer = 0.80;
    world.events.emit({ type: 'AudioCue', cueId: 'singularity_hum', x: p.x, y: p.y, intensity: 0.75, pitchMul: 1.2 });
  }
};

function releaseCapturedTorusProjectiles(world: ISimulationWorld, ent: EntityRecord): void {
  const f = ent.fighter!;
  const [dx, dy] = getAimDir(ent);
  const p = ent.body.translation();
  for (let i = 0; i < f.capturedProjectiles.length; i++) {
    const pid = f.capturedProjectiles[i];
    const proj = world.entities.entities.get(pid);
    if (!proj || !proj.projectile) continue;
    proj.projectile.capturedByTorusId = null;
    proj.projectile.ownerId = ent.id;
    proj.projectile.hitEntities.clear();
    const outSpeed = Math.max(18.0, proj.projectile.speed * 1.4);
    proj.body.setTranslation({ x: p.x + dx * 0.95, y: p.y + dy * 0.95 }, true);
    proj.body.setLinvel({ x: dx * outSpeed, y: dy * outSpeed }, true);
  }
  f.capturedProjectiles.length = 0;
}

export const SHAPE_ABILITY_TICK: Record<string, ShapeAbilityTickFn> = {
  ANCHOR_SLAM: (world, ent, dt) => {
    const f = ent.fighter!;
    if (f.abilityActiveTimer <= 0) return;
    f.abilityActiveTimer -= dt;
    ent.body.setRotation(0, true);
    ent.body.setAngvel(0, true);
    if (f.grounded) {
      const p = ent.body.translation();
      f.abilityActiveTimer = 0;
      ent.body.setAdditionalMass(0, true);
      world.triggerExplosion({
        x: p.x,
        y: p.y + 0.35,
        radius: 2.8,
        maxDamage: 22,
        maxImpulse: 24,
        sourceEntityId: ent.id,
        ownerId: ent.id,
        style: 'shock',
        color: '#84A9FF'
      });
      world.events.emit({ type: 'AnchorSlam', entityId: ent.id, x: p.x, y: p.y, radius: 2.8 });
    } else if (f.abilityActiveTimer <= 0) {
      ent.body.setAdditionalMass(0, true);
    }
  },

  PINBALL_OVERDRIVE: (world, ent, dt) => {
    const f = ent.fighter!;
    if (f.abilityActiveTimer <= 0) return;
    f.abilityActiveTimer -= dt;
    f.abilityAuxTimer = Math.max(0, f.abilityAuxTimer - dt);
    const p = ent.body.translation();
    const vel = ent.body.linvel();
    const speed = Math.hypot(vel.x, vel.y);

    for (const col of ent.colliders) {
      world.physicsWorld.contactPairsWith(col, (otherCol) => {
        const other = world.entities.getByColliderHandle(otherCol.handle);
        if (!other || other.id === ent.id) return;
        if ((other.fighter || other.enemy) && f.abilityAuxTimer <= 0) {
          const op = other.body.translation();
          world.damageEntity(other.id, 16 + speed * 0.6, ent.id, 'pinball_overdrive', op.x, op.y);
          f.abilityAuxTimer = 0.12;
        } else if (f.abilityAuxTimer <= 0) {
          // Wall/floor bounce boosts speed 1.15x (cap 28 m/s)
          const newSpeed = Math.min(28.0, Math.max(12.0, speed * 1.15));
          if (speed > 0.1) {
            ent.body.setLinvel({ x: (vel.x / speed) * newSpeed, y: (vel.y / speed) * newSpeed }, true);
          }
          f.abilityAuxTimer = 0.05;
        }
      });
    }

    if (f.abilityActiveTimer <= 0) {
      const shape = SHAPE_REGISTRY[f.shapeId];
      for (const col of ent.colliders) {
        col.setRestitution(shape?.restitution ?? 0.75);
      }
    }
    if (world.tick % 2 === 0) {
      world.events.emit({
        type: 'ParticleBurst',
        x: p.x,
        y: p.y,
        vx: -vel.x * 0.1,
        vy: -vel.y * 0.1,
        count: 2,
        color: '#3FE0D0',
        sizePx: 4,
        lifeSec: 0.25,
        spreadRad: 0.3,
        emissive: true,
        gravityMul: 0
      });
    }
  },

  VECTOR_DRILL_THRUST: (world, ent, dt) => {
    const f = ent.fighter!;
    if (f.abilityActiveTimer <= 0) return;
    f.abilityActiveTimer -= dt;
    for (const col of ent.colliders) {
      world.physicsWorld.contactPairsWith(col, (otherCol) => {
        const other = world.entities.getByColliderHandle(otherCol.handle);
        if (!other || other.id === ent.id) return;
        const op = other.body.translation();
        if (other.fighter || other.enemy) {
          world.damageEntity(other.id, 24, ent.id, 'vector_drill', op.x, op.y);
          f.abilityActiveTimer = 0;
          if (!world.entities.entities.has(other.id)) return;
          const vel = ent.body.linvel();
          const len = Math.hypot(vel.x, vel.y) || 1;
          other.body.applyImpulse({ x: (vel.x / len) * 14, y: (vel.y / len) * 14 - 3 }, true);
        } else if (
          other.block &&
          f.abilityAuxTimer > 0 &&
          (other.block.materialId === 'pine_wood' ||
            other.block.materialId === 'tempered_glass' ||
            other.block.materialId === 'glacial_ice')
        ) {
          f.abilityAuxTimer = 0;
          world.damageEntity(other.id, 90, ent.id, 'vector_drill', op.x, op.y);
        }
      });
    }
    if (f.abilityActiveTimer <= 0) {
      ent.body.setGravityScale(ent.baseGravityScale, true);
    }
  },

  CYCLONE_BLADE_SPIN: (world, ent, dt) => {
    const f = ent.fighter!;
    if (f.abilityActiveTimer <= 0) return;
    f.abilityActiveTimer -= dt;
    f.abilityAuxTimer -= dt;
    ent.body.setAngvel(36.0, true);
    const p = ent.body.translation();

    // 2.4 m inward air pull + slicing ticks every 0.16s
    for (const other of world.entities.entities.values()) {
      if (other.id === ent.id || other.body.isFixed() || other.kind === 'debris') continue;
      const op = other.body.translation();
      const dx = p.x - op.x;
      const dy = p.y - op.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= 2.4 && dist > 0.1) {
        other.body.applyImpulse({ x: (dx / dist) * 8.0 * dt, y: (dy / dist) * 8.0 * dt }, true);
      }
      if (dist <= 1.35 && (other.fighter || other.enemy) && f.abilityAuxTimer <= 0) {
        world.damageEntity(other.id, 7, ent.id, 'cyclone_blade', op.x, op.y);
        if (!world.entities.entities.has(other.id)) return;
        const tx = -dy / (dist || 1);
        const ty = dx / (dist || 1);
        other.body.applyImpulse({ x: tx * 7.5, y: ty * 7.5 - 2.5 }, true);
      }
    }
    if (f.abilityAuxTimer <= 0) f.abilityAuxTimer = 0.16;
  },

  BOOMERANG_ORBIT: (world, ent, dt) => {
    const f = ent.fighter!;
    if (f.abilityActiveTimer <= 0) return;
    f.abilityActiveTimer -= dt;
    ent.body.setAngvel(28.0, true);
    if (f.abilityActiveTimer <= 0.40) {
      // Return phase
      ent.body.setLinvel({ x: -f.dashDirX * 19.0, y: -f.dashDirY * 19.0 }, true);
    }
    for (const col of ent.colliders) {
      world.physicsWorld.contactPairsWith(col, (otherCol) => {
        const other = world.entities.getByColliderHandle(otherCol.handle);
        if (!other || other.id === ent.id) return;
        if (other.fighter || other.enemy) {
          const key = Math.min(ent.id, other.id) * 1000000 + Math.max(ent.id, other.id);
          const prev = world.entities.pairDamageCooldowns.get(key) ?? -999;
          if (world.tick - prev >= 12) {
            world.entities.pairDamageCooldowns.set(key, world.tick);
            const op = other.body.translation();
            world.damageEntity(other.id, 18, ent.id, 'boomerang_orbit', op.x, op.y);
          }
        }
      });
    }
    if (f.abilityActiveTimer <= 0) {
      ent.body.setGravityScale(ent.baseGravityScale, true);
    }
  },

  LEVER_CATAPULT: (world, ent, dt) => {
    const f = ent.fighter!;
    if (f.abilityActiveTimer <= 0) return;
    f.abilityActiveTimer -= dt;
    for (const col of ent.colliders) {
      world.physicsWorld.contactPairsWith(col, (otherCol) => {
        const other = world.entities.getByColliderHandle(otherCol.handle);
        if (!other || other.id === ent.id || other.body.isFixed()) return;
        const op = other.body.translation();
        const p = ent.body.translation();
        const dirX = op.x >= p.x ? 1 : -1;
        other.body.applyImpulse({ x: dirX * 16.0, y: -18.0 }, true);
        if (other.fighter || other.enemy) {
          world.damageEntity(other.id, 22, ent.id, 'lever_catapult', op.x, op.y);
        }
        f.abilityActiveTimer = 0;
      });
    }
  },

  TORQUE_OVERCLOCK: (world, ent, dt) => {
    const f = ent.fighter!;
    if (f.abilityActiveTimer <= 0) return;
    f.abilityActiveTimer -= dt;
    f.abilityAuxTimer -= dt;
    const sign = f.facingX >= 0 ? 1 : -1;
    ent.body.setAngvel(sign * 50.0, true);
    if (f.abilityAuxTimer <= 0) {
      f.abilityAuxTimer = 0.22;
      for (const col of ent.colliders) {
        world.physicsWorld.contactPairsWith(col, (otherCol) => {
          const other = world.entities.getByColliderHandle(otherCol.handle);
          if (!other || other.id === ent.id || other.body.isFixed()) return;
          const op = other.body.translation();
          if (other.fighter || other.enemy || other.block) {
            world.damageEntity(other.id, 6, ent.id, 'torque_overclock', op.x, op.y);
            if (!world.entities.entities.has(other.id)) return;
            other.body.applyImpulse({ x: -sign * 7.0, y: -3.5 }, true);
          }
        });
      }
    }
  },

  ROTOR_UPDRAFT: (world, ent, dt) => {
    const f = ent.fighter!;
    if (f.abilityActiveTimer <= 0) return;
    f.abilityActiveTimer -= dt;
    ent.body.setAngvel(42.0, true);
    const mass = Math.max(0.2, ent.body.mass());
    // Upward lift 29.0 * mass N (exceeds 24.0 m/s^2 gravity!)
    ent.body.applyImpulse({ x: 0, y: -29.0 * mass * dt }, true);
    const p = ent.body.translation();
    for (const other of world.entities.entities.values()) {
      if (other.id === ent.id || other.body.isFixed()) continue;
      const op = other.body.translation();
      if (Math.abs(op.x - p.x) < 1.5 && op.y > p.y && op.y < p.y + 4.5) {
        other.body.applyImpulse({ x: 0, y: -14.0 * dt }, true);
      }
    }
  },

  GYRO_RING_CAPTURE: (world, ent, dt) => {
    const f = ent.fighter!;
    if (f.abilityActiveTimer <= 0) return;
    f.abilityActiveTimer -= dt;
    const p = ent.body.translation();

    // Orbit captured projectiles inside inner ring (r = 0.26 m)
    for (let i = 0; i < f.capturedProjectiles.length; i++) {
      const pid = f.capturedProjectiles[i];
      const proj = world.entities.entities.get(pid);
      if (!proj || !proj.projectile) continue;
      proj.projectile.capturedOrbitAngle += 12.0 * dt;
      const a = proj.projectile.capturedOrbitAngle;
      proj.body.setTranslation({ x: p.x + Math.cos(a) * 0.26, y: p.y + Math.sin(a) * 0.26 }, true);
      proj.body.setLinvel({ x: 0, y: 0 }, true);
    }

    // Capture incoming projectiles entering inner aperture
    if (f.capturedProjectiles.length < 6) {
      for (const other of world.entities.entities.values()) {
        if (!other.projectile || other.projectile.capturedByTorusId !== null) continue;
        const op = other.body.translation();
        if (Math.hypot(op.x - p.x, op.y - p.y) <= 0.55) {
          other.projectile.capturedByTorusId = ent.id;
          other.projectile.capturedOrbitAngle = world.rng.range(0, Math.PI * 2);
          f.capturedProjectiles.push(other.id);
          if (f.capturedProjectiles.length >= 6) break;
        }
      }
    }

    if (f.abilityActiveTimer <= 0 && f.capturedProjectiles.length > 0) {
      releaseCapturedTorusProjectiles(world, ent);
    }
  }
};
