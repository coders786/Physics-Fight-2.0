import type { ISimulationWorld } from '../core/SimulationContext';
import {
  LAYER_FIGHTER_PLAYER,
  LAYER_WORLD_BLOCKS,
  LAYER_WORLD_STATIC,
  makeInteractionGroups,
  type EntityRecord
} from '../core/EntityManager';

export type EnemyAIFn = (world: ISimulationWorld, ent: EntityRecord, dt: number) => void;

function findNearestAliveFighter(world: ISimulationWorld, x: number, y: number): EntityRecord | null {
  let best: EntityRecord | null = null;
  let bestDist = Infinity;
  for (const ent of world.entities.entities.values()) {
    if (!ent.fighter || !ent.fighter.alive) continue;
    const p = ent.body.translation();
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bestDist) {
      bestDist = d;
      best = ent;
    }
  }
  return best;
}

export const ENEMY_AI_MACHINES: Record<string, EnemyAIFn> = {
  ai_swarm_mite: (world, ent, dt) => {
    const ai = ent.enemy!;
    const p = ent.body.translation();
    const target = findNearestAliveFighter(world, p.x, p.y);
    if (!target) return;
    const tp = target.body.translation();
    const dx = tp.x - p.x;
    const dy = tp.y - p.y;
    const dist = Math.hypot(dx, dy);

    ai.stateTimer -= dt;

    if (ai.state === 'attached') {
      // Bite drain 5 HP/s unless target dashes!
      if (!target.fighter?.alive || (target.fighter.dashTimer > 0)) {
        if (ai.attachedJointId !== null) {
          world.entities.removeJoint(world.physicsWorld, ai.attachedJointId);
          ai.attachedJointId = null;
        }
        ai.state = 'hop';
        ai.stateTimer = 0.8;
        ent.body.applyImpulse({ x: -Math.sign(dx || 1) * 4, y: -5 }, true);
        return;
      }
      world.damageEntity(target.id, 5.0 * dt, ent.id, 'swarm_mite_bite', tp.x, tp.y);
      return;
    }

    if (ai.state === 'telegraph') {
      ai.telegraphTimer -= dt;
      if (ai.telegraphTimer <= 0) {
        ai.state = 'leap';
        ai.stateTimer = 0.7;
        const ux = dx / (dist || 1);
        const uy = dy / (dist || 1);
        ent.body.applyImpulse({ x: ux * 5.2, y: uy * 4.0 - 3.5 }, true);
      }
      return;
    }

    if (ai.state === 'leap') {
      if (dist <= 0.95 && ai.attachedJointId === null) {
        const jData = world.rapier.JointData.spring(0.55, 160, 8, { x: 0, y: 0 }, { x: 0, y: 0 });
        const jrec = world.createDestructibleJoint({
          entityA: ent.id,
          entityB: target.id,
          jointType: 'mite_bite',
          jointData: jData,
          restLength: 0.55,
          springStiffness: 160,
          breakForce: 140,
          maxStretchM: 1.6,
          anchorLocalA: { x: 0, y: 0 },
          anchorLocalB: { x: 0, y: 0 },
          color: '#FF4757',
          maxLifetime: 4.0
        });
        if (jrec) {
          ai.attachedJointId = jrec.id;
          ai.state = 'attached';
          return;
        }
      }
      if (ai.stateTimer <= 0) ai.state = 'hop';
      return;
    }

    // Default hop toward target
    if (ai.stateTimer <= 0) {
      if (dist < 4.5) {
        ai.state = 'telegraph';
        ai.telegraphTimer = 0.35;
        ai.telegraphDuration = 0.35;
        ai.telegraphX = tp.x;
        ai.telegraphY = tp.y;
      } else {
        ent.body.applyImpulse({ x: Math.sign(dx || 1) * 2.5, y: -4.2 }, true);
        ai.stateTimer = 0.75;
      }
    }
  },

  ai_gyro_roller: (world, ent, dt) => {
    const ai = ent.enemy!;
    const p = ent.body.translation();
    const target = findNearestAliveFighter(world, p.x, p.y);
    if (!target) return;
    const tp = target.body.translation();
    const dir = tp.x >= p.x ? 1 : -1;

    ai.stateTimer -= dt;
    if (ai.state === 'charge') {
      ai.telegraphTimer -= dt;
      ent.body.setAngvel(dir * 45.0, true);
      if (ai.telegraphTimer <= 0) {
        ai.state = 'ram';
        ai.stateTimer = 1.1;
        ent.body.setLinvel({ x: dir * 17.5, y: -1.5 }, true);
      }
    } else if (ai.state === 'ram') {
      for (const col of ent.colliders) {
        world.physicsWorld.contactPairsWith(col, (otherCol) => {
          const other = world.entities.getByColliderHandle(otherCol.handle);
          if (other && other.fighter && other.fighter.alive) {
            const key = Math.min(ent.id, other.id) * 1000000 + Math.max(ent.id, other.id);
            if (world.tick - (world.entities.pairDamageCooldowns.get(key) ?? -999) >= 20) {
              world.entities.pairDamageCooldowns.set(key, world.tick);
              world.damageEntity(other.id, 20, ent.id, 'gyro_roller', tp.x, tp.y);
              // The hit can kill/destroy the target and free its body handle.
              if (!world.entities.entities.has(other.id)) return;
              other.body.applyImpulse({ x: dir * 14, y: -6 }, true);
            }
          }
        });
      }
      if (ai.stateTimer <= 0) {
        ai.state = 'idle';
        ai.stateTimer = 0.8;
      }
    } else {
      ent.body.applyTorqueImpulse(dir * 12.0 * dt, true);
      if (ai.stateTimer <= 0) {
        ai.state = 'charge';
        ai.telegraphTimer = 0.85;
        ai.telegraphDuration = 0.85;
        ai.telegraphX = tp.x;
        ai.telegraphY = tp.y;
      }
    }
  },

  ai_piston_stomper: (world, ent, dt) => {
    const ai = ent.enemy!;
    const p = ent.body.translation();
    const target = findNearestAliveFighter(world, p.x, p.y);
    if (!target) return;
    const tp = target.body.translation();

    // Upright gyro
    const ang = ent.body.rotation();
    ent.body.applyTorqueImpulse((-ang * 35 - ent.body.angvel() * 6) * dt, true);

    ai.stateTimer -= dt;
    if (ai.state === 'hover_telegraph') {
      ai.telegraphTimer -= dt;
      ent.body.setGravityScale(0.05, true);
      ent.body.setLinvel({ x: (tp.x - p.x) * 3.0, y: 0 }, true);
      ai.telegraphX = p.x;
      ai.telegraphY = p.y + 6.0;
      if (ai.telegraphTimer <= 0) {
        ai.state = 'slam';
        ai.stateTimer = 0.9;
        ent.body.setGravityScale(4.5, true);
        ent.body.setLinvel({ x: 0, y: 22.0 }, true);
      }
    } else if (ai.state === 'slam') {
      const vel = ent.body.linvel();
      if (Math.abs(vel.y) < 0.8 || ai.stateTimer <= 0) {
        ent.body.setGravityScale(1.0, true);
        world.triggerExplosion({
          x: p.x,
          y: p.y + 0.7,
          radius: 2.6,
          maxDamage: 28,
          maxImpulse: 22,
          sourceEntityId: ent.id,
          ownerId: ent.id,
          style: 'shock',
          color: '#36D6FF'
        });
        ai.state = 'idle';
        ai.stateTimer = 1.3;
      }
    } else {
      if (ai.stateTimer <= 0) {
        ai.state = 'hover_telegraph';
        ai.telegraphTimer = 0.45;
        ai.telegraphDuration = 0.45;
        ent.body.applyImpulse({ x: Math.sign(tp.x - p.x) * 8.0, y: -26.0 }, true);
      }
    }
  },

  ai_magnet_drone: (world, ent, dt) => {
    const ai = ent.enemy!;
    const p = ent.body.translation();
    const target = findNearestAliveFighter(world, p.x, p.y);
    if (!target) return;
    const tp = target.body.translation();

    // PID hover ~4.5m above target X
    ent.body.setGravityScale(0, true);
    const desiredX = tp.x + Math.sin(world.tick * 0.03) * 3.0;
    const desiredY = Math.max(2.5, tp.y - 4.5);
    const vel = ent.body.linvel();
    const fx = (desiredX - p.x) * 14.0 - vel.x * 4.0;
    const fy = (desiredY - p.y) * 16.0 - vel.y * 4.5;
    ent.body.applyImpulse({ x: fx * dt, y: fy * dt }, true);

    ai.stateTimer -= dt;
    // Gather up to 2 loose crates/boulders into orbit shield
    if (ai.orbitPropIds.length < 2 && ai.stateTimer <= 0) {
      for (const cand of world.entities.entities.values()) {
        if (cand.body.isFixed() || (cand.kind !== 'block' && cand.kind !== 'prop')) continue;
        if (ai.orbitPropIds.includes(cand.id)) continue;
        const cp = cand.body.translation();
        if (Math.hypot(cp.x - p.x, cp.y - p.y) <= 7.0) {
          ai.orbitPropIds.push(cand.id);
          if (ai.orbitPropIds.length >= 2) break;
        }
      }
    }

    // Orbit gathered props
    for (let i = 0; i < ai.orbitPropIds.length; i++) {
      const pid = ai.orbitPropIds[i];
      const prop = world.entities.entities.get(pid);
      if (!prop) continue;
      const a = world.tick * 0.06 + i * Math.PI;
      const ox = p.x + Math.cos(a) * 1.9;
      const oy = p.y + Math.sin(a) * 1.9;
      const pp = prop.body.translation();
      prop.body.setLinvel({ x: (ox - pp.x) * 10, y: (oy - pp.y) * 10 }, true);
    }

    if (ai.stateTimer <= 0 && ai.orbitPropIds.length > 0) {
      const launchId = ai.orbitPropIds.pop()!;
      const prop = world.entities.entities.get(launchId);
      if (prop) {
        const pp = prop.body.translation();
        const dx = tp.x - pp.x;
        const dy = tp.y - pp.y;
        const d = Math.hypot(dx, dy) || 1;
        prop.body.setLinvel({ x: (dx / d) * 19.5, y: (dy / d) * 19.5 }, true);
      }
      ai.stateTimer = 2.0;
    }
  },

  ai_prism_sniper: (world, ent, dt) => {
    const ai = ent.enemy!;
    const p = ent.body.translation();
    const target = findNearestAliveFighter(world, p.x, p.y);
    if (!target) return;
    const tp = target.body.translation();

    // Check if wall nearby to stay pinned (low gravity cling); if destroyed, falls helplessly!
    let hasWall = false;
    for (const col of ent.colliders) {
      world.physicsWorld.contactPairsWith(col, () => {
        hasWall = true;
      });
    }
    ent.body.setGravityScale(hasWall ? 0.08 : 1.0, true);

    ai.stateTimer -= dt;
    if (ai.state === 'lock') {
      ai.telegraphTimer -= dt;
      ai.telegraphX = tp.x;
      ai.telegraphY = tp.y;
      if (ai.telegraphTimer <= 0) {
        ai.state = 'flash';
        ai.telegraphTimer = 0.35;
      }
    } else if (ai.state === 'flash') {
      ai.telegraphTimer -= dt;
      if (ai.telegraphTimer <= 0) {
        const dx = ai.telegraphX - p.x;
        const dy = ai.telegraphY - p.y;
        const d = Math.hypot(dx, dy) || 1;
        world.spawnProjectile({
          projectileId: 'sniper_enemy_bolt',
          weaponId: 'prism_sniper',
          ownerId: ent.id,
          x: p.x + (dx / d) * 0.7,
          y: p.y + (dy / d) * 0.7,
          dirX: dx / d,
          dirY: dy / d
        });
        ai.state = 'cooldown';
        ai.stateTimer = 1.4;
      }
    } else if (ai.stateTimer <= 0) {
      ai.state = 'lock';
      ai.telegraphTimer = 0.85;
      ai.telegraphDuration = 1.2;
      ai.telegraphX = tp.x;
      ai.telegraphY = tp.y;
    }
  },

  ai_bomb_cube: (world, ent, dt) => {
    const ai = ent.enemy!;
    const p = ent.body.translation();
    const target = findNearestAliveFighter(world, p.x, p.y);
    if (!target) return;
    const tp = target.body.translation();
    const dist = Math.hypot(tp.x - p.x, tp.y - p.y);

    if (ai.state === 'fuse') {
      ai.telegraphTimer -= dt;
      if (ai.telegraphTimer <= 0) {
        world.triggerExplosion({
          x: p.x,
          y: p.y,
          radius: 4.2,
          maxDamage: 45,
          maxImpulse: 22,
          sourceEntityId: ent.id,
          ownerId: ent.id,
          heatAmount: 65,
          style: 'fire',
          color: '#E83B3B'
        });
        world.damageEntity(ent.id, 9999, ent.id, 'self_destruct', p.x, p.y);
      }
      return;
    }

    const dir = tp.x >= p.x ? 1 : -1;
    ent.body.applyImpulse({ x: dir * 16.0 * dt, y: 0 }, true);
    if (dist <= 2.4) {
      ai.state = 'fuse';
      ai.telegraphTimer = 1.2;
      ai.telegraphDuration = 1.2;
      ai.telegraphX = p.x;
      ai.telegraphY = p.y;
    }
  },

  ai_saw_spider: (world, ent, dt) => {
    const ai = ent.enemy!;
    const p = ent.body.translation();
    const target = findNearestAliveFighter(world, p.x, p.y);
    if (!target) return;
    const tp = target.body.translation();

    // Anchor rope joint to static ceiling on spawn
    if (ai.state === 'init') {
      const anchor = world.spawnBlock({
        materialId: 'steel_girder',
        x: p.x,
        y: 1.8,
        width: 0.6,
        height: 0.4,
        isStatic: true
      });
      if (anchor) {
        const jData = world.rapier.JointData.rope(6.0, { x: 0, y: 0 }, { x: 0, y: 0 });
        const jrec = world.createDestructibleJoint({
          entityA: anchor.id,
          entityB: ent.id,
          jointType: 'rope',
          jointData: jData,
          restLength: 6.0,
          springStiffness: 0,
          breakForce: 140,
          maxStretchM: 7.5,
          anchorLocalA: { x: 0, y: 0 },
          anchorLocalB: { x: 0, y: 0 },
          color: '#7D8DA6'
        });
        if (jrec) ai.attachedJointId = jrec.id;
      }
      ai.state = 'swing';
    }

    ent.body.setAngvel(28.0, true);
    const dir = tp.x >= p.x ? 1 : -1;
    ent.body.applyImpulse({ x: dir * 12.0 * dt, y: 0 }, true);
    for (const col of ent.colliders) {
      world.physicsWorld.contactPairsWith(col, (otherCol) => {
        const other = world.entities.getByColliderHandle(otherCol.handle);
        if (other && other.fighter && other.fighter.alive) {
          const key = Math.min(ent.id, other.id) * 1000000 + Math.max(ent.id, other.id);
          if (world.tick - (world.entities.pairDamageCooldowns.get(key) ?? -999) >= 20) {
            world.entities.pairDamageCooldowns.set(key, world.tick);
            world.damageEntity(other.id, 14, ent.id, 'saw_spider', tp.x, tp.y);
          }
        }
      });
    }
  },

  ai_polarity_sentinel: (world, ent, dt) => {
    const ai = ent.enemy!;
    const p = ent.body.translation();
    const target = findNearestAliveFighter(world, p.x, p.y);
    if (!target) return;
    const tp = target.body.translation();
    const dir = tp.x >= p.x ? 1 : -1;
    ai.telegraphX = dir;

    const ang = ent.body.rotation();
    ent.body.applyTorqueImpulse((-ang * 45 - ent.body.angvel() * 7) * dt, true);
    ent.body.applyImpulse({ x: dir * 14.0 * dt, y: 0 }, true);
  },

  // --- BOSS 01: THE ARCHITECT (7 Linked Rigid Bodies) ---
  boss_the_architect: (world, ent, dt) => {
    const ai = ent.enemy!;
    const p = ent.body.translation();
    const target = findNearestAliveFighter(world, p.x, p.y);
    if (!target) return;
    const tp = target.body.translation();

    // Spawn 6 linked satellite armor/arm bodies on init
    if (ai.state === 'init') {
      const offsets: Array<[number, number, string]> = [
        [-1.8, 0.2, 'shield_left'],
        [1.8, 0.2, 'shield_right'],
        [-2.4, -0.8, 'arm_left'],
        [2.4, -0.8, 'arm_right'],
        [-3.0, 0.8, 'hammer_fist'],
        [3.0, 0.8, 'claw_hand']
      ];
      for (const [ox, oy, role] of offsets) {
        const part = world.spawnBlock({
          materialId: 'steel_girder',
          x: p.x + ox,
          y: p.y + oy,
          width: role.includes('shield') ? 0.6 : 1.1,
          height: role.includes('shield') ? 1.8 : 0.8,
          isStatic: false
        });
        if (part) {
          part.colorPrimary = '#D4AF37';
          part.colorHighlight = '#FFF0A8';
          const jData = world.rapier.JointData.spring(
            Math.hypot(ox, oy),
            320,
            18,
            { x: ox * 0.4, y: oy * 0.4 },
            { x: 0, y: 0 }
          );
          world.createDestructibleJoint({
            entityA: ent.id,
            entityB: part.id,
            jointType: 'boss_link',
            jointData: jData,
            restLength: Math.hypot(ox, oy),
            springStiffness: 320,
            breakForce: 9999,
            maxStretchM: 5.5,
            anchorLocalA: { x: ox * 0.4, y: oy * 0.4 },
            anchorLocalB: { x: 0, y: 0 },
            color: '#D4AF37'
          });
          ai.childEntityIds.push(part.id);
        }
      }
      ai.state = 'hover';
      ai.stateTimer = 2.0;
    }

    // Hover & track
    ent.body.setGravityScale(0.05, true);
    const vel = ent.body.linvel();
    const desiredX = Math.max(6, Math.min(world.arenaWidthM - 6, tp.x));
    const desiredY = 6.0 + Math.sin(world.tick * 0.025) * 1.2;
    ent.body.applyImpulse(
      {
        x: ((desiredX - p.x) * 28.0 - vel.x * 12.0) * dt,
        y: ((desiredY - p.y) * 32.0 - vel.y * 12.0) * dt
      },
      true
    );

    // Phase 2 at < 55% HP: Gravity Inversion pulse every 12s!
    if (ai.phase === 1 && ent.block && ent.block.hp < ent.block.maxHp * 0.55) {
      ai.phase = 2;
    }

    ai.stateTimer -= dt;
    if (ai.stateTimer <= 0) {
      const roll = world.rng.int(0, 2);
      if (roll === 0) {
        // Hammer slam shockwave
        world.triggerExplosion({
          x: tp.x,
          y: tp.y - 0.5,
          radius: 3.2,
          maxDamage: 24,
          maxImpulse: 22,
          sourceEntityId: ent.id,
          ownerId: ent.id,
          style: 'shock',
          color: '#D4AF37'
        });
      } else if (roll === 1) {
        // Crane Piano sky drop!
        world.spawnProp({ propId: 'grand_piano', x: tp.x, y: 2.0, vx: 0, vy: 5.0, ownerId: ent.id });
      } else {
        // 3-Boulder volley
        for (let b = -1; b <= 1; b++) {
          world.spawnProp({
            propId: 'granite_boulder',
            x: p.x + b * 1.4,
            y: p.y + 1.8,
            vx: (tp.x - p.x) * 0.9 + b * 3.0,
            vy: 3.0,
            ownerId: ent.id
          });
        }
      }
      if (ai.phase === 2) {
        world.applyStatus(target.id, 'ZERO_G_FLOAT', 100, ent.id);
      }
      ai.stateTimer = ai.phase === 2 ? 2.4 : 3.2;
    }
  },

  // --- BOSS 02: TWIN GYRO COLOSSI (2 Massive Wheels linked by 7.0 m Electrified Chain) ---
  boss_twin_gyro: (world, ent, dt) => {
    const ai = ent.enemy!;
    const p = ent.body.translation();
    const target = findNearestAliveFighter(world, p.x, p.y);
    if (!target) return;
    const tp = target.body.translation();

    if (ai.state === 'init' && ai.parentBossId === null) {
      const twin = world.spawnEnemy('twin_gyro_colossi', Math.min(world.arenaWidthM - 4, p.x + 6.5), p.y);
      if (twin && twin.enemy) {
        twin.enemy.parentBossId = ent.id;
        twin.enemy.state = 'pincer';
        ai.childEntityIds.push(twin.id);
        const jData = world.rapier.JointData.rope(7.0, { x: 0, y: 0 }, { x: 0, y: 0 });
        const jrec = world.createDestructibleJoint({
          entityA: ent.id,
          entityB: twin.id,
          jointType: 'boss_link',
          jointData: jData,
          restLength: 7.0,
          springStiffness: 0,
          breakForce: 9999,
          maxStretchM: 12.0,
          anchorLocalA: { x: 0, y: 0 },
          anchorLocalB: { x: 0, y: 0 },
          color: '#3BF2FF'
        });
        if (jrec) {
          jrec.electrified = true;
          ai.attachedJointId = jrec.id;
        }
      }
      ai.state = 'pincer';
    }

    const dir = tp.x >= p.x ? 1 : -1;
    ent.body.setAngvel(dir * 26.0, true);
    ent.body.applyImpulse({ x: dir * 65.0 * dt, y: 0 }, true);

    // Check electrified chain line intersection with fighters!
    if (ai.childEntityIds.length > 0) {
      const partner = world.entities.entities.get(ai.childEntityIds[0]);
      if (partner) {
        const pp = partner.body.translation();
        for (const fEnt of world.entities.entities.values()) {
          if (!fEnt.fighter || !fEnt.fighter.alive) continue;
          const fp = fEnt.body.translation();
          const sx = pp.x - p.x;
          const sy = pp.y - p.y;
          const lenSq = sx * sx + sy * sy || 1;
          const t = Math.max(0, Math.min(1, ((fp.x - p.x) * sx + (fp.y - p.y) * sy) / lenSq));
          const dist = Math.hypot(fp.x - (p.x + sx * t), fp.y - (p.y + sy * t));
          if (dist < 0.75) {
            world.damageEntity(fEnt.id, 18 * dt, ent.id, 'twin_gyro_chain', fp.x, fp.y);
            world.applyStatus(fEnt.id, 'ELECTRIFIED', 50, ent.id);
          }
        }
      }
    }
  },

  // --- BOSS 03: THE LEVIATHAN PRISM (Core + 8 Orbiting Glass & Steel Mirror Shields) ---
  boss_leviathan_prism: (world, ent, dt) => {
    const ai = ent.enemy!;
    const p = ent.body.translation();
    const target = findNearestAliveFighter(world, p.x, p.y);
    if (!target) return;
    const tp = target.body.translation();

    if (ai.state === 'init') {
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI * 2) / 8;
        const matId = i % 2 === 0 ? 'tempered_glass' : 'steel_girder';
        const shield = world.spawnBlock({
          materialId: matId,
          x: p.x + Math.cos(a) * 2.4,
          y: p.y + Math.sin(a) * 2.4,
          width: 0.45,
          height: 1.15,
          angle: a,
          isStatic: false
        });
        if (shield) {
          shield.body.setGravityScale(0, true);
          ai.orbitPropIds.push(shield.id);
        }
      }
      ai.state = 'orbit';
      ai.stateTimer = 2.0;
    }

    // Hover core
    ent.body.setGravityScale(0, true);
    const vel = ent.body.linvel();
    const desiredY = 6.5 + Math.sin(world.tick * 0.02) * 1.5;
    ent.body.applyImpulse(
      {
        x: ((world.arenaWidthM * 0.5 - p.x) * 18.0 - vel.x * 10.0) * dt,
        y: ((desiredY - p.y) * 24.0 - vel.y * 10.0) * dt
      },
      true
    );

    // Orbit remaining shields
    for (let i = 0; i < ai.orbitPropIds.length; i++) {
      const sid = ai.orbitPropIds[i];
      const sh = world.entities.entities.get(sid);
      if (!sh) continue;
      const a = world.tick * 0.025 + (i * Math.PI * 2) / 8;
      const ox = p.x + Math.cos(a) * 2.4;
      const oy = p.y + Math.sin(a) * 2.4;
      const sp = sh.body.translation();
      sh.body.setLinvel({ x: (ox - sp.x) * 12, y: (oy - sp.y) * 12 }, true);
      sh.body.setRotation(a, true);
    }

    // Fire Prism Laser beams every 2.2s
    ai.stateTimer -= dt;
    if (ai.stateTimer <= 0) {
      const dx = tp.x - p.x;
      const dy = tp.y - p.y;
      const d = Math.hypot(dx, dy) || 1;
      const ux = dx / d;
      const uy = dy / d;
      const ray = new world.rapier.Ray({ x: p.x + ux * 1.5, y: p.y + uy * 1.5 }, { x: ux, y: uy });
      const filter = makeInteractionGroups(0xffff, LAYER_WORLD_STATIC | LAYER_WORLD_BLOCKS | LAYER_FIGHTER_PLAYER);
      const hit = world.physicsWorld.castRay(ray, 28, true, undefined, filter);
      const ex = hit ? p.x + ux * (1.5 + hit.timeOfImpact) : p.x + ux * 28;
      const ey = hit ? p.y + uy * (1.5 + hit.timeOfImpact) : p.y + uy * 28;
      if (hit) {
        const hitEnt = world.entities.getByColliderHandle(hit.collider.handle);
        if (hitEnt) world.damageEntity(hitEnt.id, 18, ent.id, 'leviathan_prism', ex, ey);
      }
      world.events.emit({
        type: 'BeamTrace',
        x1: p.x,
        y1: p.y,
        x2: ex,
        y2: ey,
        color: '#29E3FF',
        widthPx: 5,
        durationSec: 0.25,
        style: 'laser'
      });
      ai.stateTimer = 2.2;
    }
  }
};

export function destroyEnemyWithChildren(world: ISimulationWorld, ent: EntityRecord): void {
  if (ent.enemy) {
    for (const cid of ent.enemy.childEntityIds) {
      world.entities.destroyEntity(world.physicsWorld, cid);
    }
    for (const oid of ent.enemy.orbitPropIds) {
      world.entities.destroyEntity(world.physicsWorld, oid);
    }
  }
}
