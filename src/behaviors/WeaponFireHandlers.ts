import type { ISimulationWorld } from '../core/SimulationContext';
import type { CommandFrame } from '../core/CommandFrame';
import {
  LAYER_FIGHTER_ENEMY,
  LAYER_FIGHTER_PLAYER,
  LAYER_HEAVY_PROP,
  LAYER_WORLD_BLOCKS,
  LAYER_WORLD_STATIC,
  makeInteractionGroups,
  type EntityId,
  type EntityRecord,
  type WeaponSlotState
} from '../core/EntityManager';
import type { WeaponDef } from '../registries/WeaponRegistry';
import { MaterialChemistry } from '../physics/MaterialChemistry';

export type WeaponFireFn = (
  world: ISimulationWorld,
  shooter: EntityRecord,
  slot: WeaponSlotState,
  weapon: WeaponDef,
  aimX: number,
  aimY: number,
  cmd: CommandFrame
) => void;

const chemistryHelper = new MaterialChemistry();

const STAFF_POOL = ['granite_boulder', 'green_orb', 'grand_piano', 'containment_cage'] as const;

function applyRecoil(shooter: EntityRecord, aimX: number, aimY: number, recoil: number, isOvercharged: boolean): void {
  if (recoil <= 0) return;
  const mult = isOvercharged ? 1.35 : 1.0;
  shooter.body.applyImpulse({ x: -aimX * recoil * mult, y: -aimY * recoil * mult }, true);
}

function getMuzzleWorld(shooter: EntityRecord, weapon: WeaponDef, aimX: number, aimY: number): [number, number] {
  const p = shooter.body.translation();
  const dist = Math.hypot(weapon.muzzleOffset[0], weapon.muzzleOffset[1]) + 0.15;
  return [p.x + aimX * dist, p.y + aimY * dist];
}

function fireStandardProjectile(
  world: ISimulationWorld,
  shooter: EntityRecord,
  slot: WeaponSlotState,
  weapon: WeaponDef,
  aimX: number,
  aimY: number,
  statusOverride: string | null = null
): void {
  if (!weapon.projectileId) return;
  const [mx, my] = getMuzzleWorld(shooter, weapon, aimX, aimY);
  const spreadDeg = weapon.spreadDegrees + slot.spreadAccum;
  const spreadRad = ((world.rng.next() * 2 - 1) * spreadDeg * Math.PI) / 180;
  const cosS = Math.cos(spreadRad);
  const sinS = Math.sin(spreadRad);
  const dx = aimX * cosS - aimY * sinS;
  const dy = aimX * sinS + aimY * cosS;

  world.spawnProjectile({
    projectileId: weapon.projectileId,
    weaponId: weapon.id,
    ownerId: shooter.id,
    x: mx,
    y: my,
    dirX: dx,
    dirY: dy,
    statusOverride
  });

  const isOver = shooter.fighter?.activeBuffs.has('overcharge_energy') ?? false;
  applyRecoil(shooter, aimX, aimY, weapon.recoilImpulse, isOver);
  slot.recoilOffset = weapon.visualBlueprint.recoilSlideM;

  world.events.emit({
    type: 'WeaponFired',
    shooterId: shooter.id,
    weaponId: weapon.id,
    x: mx,
    y: my,
    dirX: dx,
    dirY: dy,
    muzzleFlashStyle: weapon.visualBlueprint.muzzleFlashStyle
  });
}

function enforceOwnerPropCap(world: ISimulationWorld, ownerId: EntityId, propFilter: string | null, maxCount: number): void {
  const owned: EntityRecord[] = [];
  for (const ent of world.entities.entities.values()) {
    if (ent.prop && ent.prop.ownerId === ownerId) {
      if (!propFilter || ent.prop.propId === propFilter) {
        owned.push(ent);
      }
    }
  }
  while (owned.length >= maxCount) {
    const oldest = owned.shift()!;
    world.entities.destroyEntity(world.physicsWorld, oldest.id);
  }
}

export const WEAPON_FIRE_HANDLERS: Record<string, WeaponFireFn> = {
  ballistic_single: (world, shooter, slot, weapon, aimX, aimY) => {
    fireStandardProjectile(world, shooter, slot, weapon, aimX, aimY);
  },

  smg_burst: (world, shooter, slot, weapon, aimX, aimY) => {
    fireStandardProjectile(world, shooter, slot, weapon, aimX, aimY);
    slot.spreadAccum = Math.min(4.5, slot.spreadAccum + 0.55);
  },

  rail_sniper_shot: (world, shooter, slot, weapon, aimX, aimY) => {
    fireStandardProjectile(world, shooter, slot, weapon, aimX, aimY);
    world.events.emit({ type: 'CameraTrauma', amount: 0.22, hitstopTicks: 0, killFlash: false });
  },

  rocket_launcher: (world, shooter, slot, weapon, aimX, aimY) => {
    fireStandardProjectile(world, shooter, slot, weapon, aimX, aimY);
    world.events.emit({ type: 'CameraTrauma', amount: 0.24, hitstopTicks: 0, killFlash: false });
  },

  polarity_dart_shot: (world, shooter, slot, weapon, aimX, aimY) => {
    const status = slot.polaritySign >= 0 ? 'MAGNETIZED_NORTH' : 'MAGNETIZED_SOUTH';
    fireStandardProjectile(world, shooter, slot, weapon, aimX, aimY, status);
  },

  matter_staff_summon: (world, shooter, slot, weapon, aimX, aimY) => {
    enforceOwnerPropCap(world, shooter.id, null, 6);
    const propId = slot.staffNextPropId || 'granite_boulder';
    const [mx, my] = getMuzzleWorld(shooter, weapon, aimX, aimY);

    if (propId === 'grand_piano') {
      const targetX = mx + aimX * 4.5;
      const targetY = Math.max(1.5, my - 4.5);
      world.spawnProp({
        propId: 'grand_piano',
        x: targetX,
        y: targetY,
        vx: 0,
        vy: 6.0,
        ownerId: shooter.id
      });
    } else {
      world.spawnProp({
        propId,
        x: mx + aimX * 0.4,
        y: my + aimY * 0.4,
        vx: aimX * 15.5,
        vy: aimY * 15.5,
        angvel: aimX * 6.0,
        ownerId: shooter.id
      });
    }

    // Queue next deterministic prop from 4-prop bag
    const idx = Math.floor(world.rng.next() * STAFF_POOL.length);
    slot.staffNextPropId = STAFF_POOL[idx];

    const isOver = shooter.fighter?.activeBuffs.has('overcharge_energy') ?? false;
    applyRecoil(shooter, aimX, aimY, weapon.recoilImpulse, isOver);
    slot.recoilOffset = weapon.visualBlueprint.recoilSlideM;
    world.events.emit({
      type: 'WeaponFired',
      shooterId: shooter.id,
      weaponId: weapon.id,
      x: mx,
      y: my,
      dirX: aimX,
      dirY: aimY,
      muzzleFlashStyle: weapon.visualBlueprint.muzzleFlashStyle
    });
  },

  piano_dropper: (world, shooter, slot, weapon, aimX, aimY) => {
    enforceOwnerPropCap(world, shooter.id, 'grand_piano', 2);
    const p = shooter.body.translation();
    const dropX = p.x + aimX * 4.8;
    const dropY = Math.max(1.2, p.y - 5.2);
    world.spawnProp({
      propId: 'grand_piano',
      x: dropX,
      y: dropY,
      vx: 0,
      vy: 6.0,
      ownerId: shooter.id
    });
    slot.recoilOffset = weapon.visualBlueprint.recoilSlideM;
    world.events.emit({
      type: 'WeaponFired',
      shooterId: shooter.id,
      weaponId: weapon.id,
      x: p.x,
      y: p.y,
      dirX: aimX,
      dirY: aimY,
      muzzleFlashStyle: weapon.visualBlueprint.muzzleFlashStyle
    });
  },

  cage_launcher: (world, shooter, slot, weapon, aimX, aimY) => {
    enforceOwnerPropCap(world, shooter.id, 'containment_cage', 2);
    const [mx, my] = getMuzzleWorld(shooter, weapon, aimX, aimY);
    world.spawnProp({
      propId: 'containment_cage',
      x: mx + aimX * 0.4,
      y: my + aimY * 0.4,
      vx: aimX * 14.0,
      vy: aimY * 14.0 - 1.5,
      ownerId: shooter.id
    });
    applyRecoil(shooter, aimX, aimY, weapon.recoilImpulse, false);
    slot.recoilOffset = weapon.visualBlueprint.recoilSlideM;
  },

  orb_launcher: (world, shooter, slot, weapon, aimX, aimY) => {
    const [mx, my] = getMuzzleWorld(shooter, weapon, aimX, aimY);
    world.spawnProp({
      propId: 'green_orb',
      x: mx + aimX * 0.3,
      y: my + aimY * 0.3,
      vx: aimX * 18.0,
      vy: aimY * 18.0,
      angvel: aimX * 18.0,
      ownerId: shooter.id
    });
    applyRecoil(shooter, aimX, aimY, weapon.recoilImpulse, false);
    slot.recoilOffset = weapon.visualBlueprint.recoilSlideM;
  },

  boulder_catapult: (world, shooter, slot, weapon, aimX, aimY) => {
    const [mx, my] = getMuzzleWorld(shooter, weapon, aimX, aimY);
    world.spawnProp({
      propId: 'granite_boulder',
      x: mx + aimX * 0.45,
      y: my + aimY * 0.45,
      vx: aimX * 14.5,
      vy: aimY * 14.5 - 2.0,
      angvel: aimX * 6.0,
      ownerId: shooter.id
    });
    applyRecoil(shooter, aimX, aimY, weapon.recoilImpulse, false);
    slot.recoilOffset = weapon.visualBlueprint.recoilSlideM;
  },

  singularity_lob: (world, shooter, slot, weapon, aimX, aimY) => {
    const [mx, my] = getMuzzleWorld(shooter, weapon, aimX, aimY);
    world.spawnProp({
      propId: 'singularity_orb',
      x: mx,
      y: my,
      vx: aimX * 14.0,
      vy: aimY * 14.0 - 2.0,
      ownerId: shooter.id
    });
    applyRecoil(shooter, aimX, aimY, weapon.recoilImpulse, false);
    slot.recoilOffset = weapon.visualBlueprint.recoilSlideM;
  },

  mine_launcher: (world, shooter, slot, weapon, aimX, aimY) => {
    const [mx, my] = getMuzzleWorld(shooter, weapon, aimX, aimY);
    world.spawnProp({
      propId: 'spider_mine',
      x: mx,
      y: my,
      vx: aimX * 16.0,
      vy: aimY * 16.0 - 1.5,
      ownerId: shooter.id
    });
    applyRecoil(shooter, aimX, aimY, weapon.recoilImpulse, false);
    slot.recoilOffset = weapon.visualBlueprint.recoilSlideM;
  },

  portal_emitter: (world, shooter, slot, weapon, aimX, aimY) => {
    fireStandardProjectile(world, shooter, slot, weapon, aimX, aimY);
    slot.portalNextSlot = slot.portalNextSlot === 'A' ? 'B' : 'A';
  },

  gravity_tether_beam: (world, shooter, _slot, weapon, aimX, aimY) => {
    const f = shooter.fighter!;
    const p = shooter.body.translation();
    const [mx, my] = getMuzzleWorld(shooter, weapon, aimX, aimY);

    if (f.tetherTargetId === null) {
      // Lock onto first loose Prop, Block, Enemy, or Ragdolled Fighter along 10.5m cone
      let bestId: number | null = null;
      let bestDist = 10.5;
      for (const other of world.entities.entities.values()) {
        if (other.id === shooter.id || other.body.isFixed() || other.kind === 'debris' || other.kind === 'projectile') continue;
        const op = other.body.translation();
        const dx = op.x - p.x;
        const dy = op.y - p.y;
        const dist = Math.hypot(dx, dy);
        if (dist > bestDist || dist < 0.2) continue;
        const dot = (dx / dist) * aimX + (dy / dist) * aimY;
        if (dot > 0.78) {
          bestDist = dist;
          bestId = other.id;
        }
      }
      f.tetherTargetId = bestId;
    }

    if (f.tetherTargetId !== null) {
      const target = world.entities.entities.get(f.tetherTargetId);
      if (!target || target.body.isFixed()) {
        f.tetherTargetId = null;
        return;
      }
      const tp = target.body.translation();
      if (Math.hypot(tp.x - p.x, tp.y - p.y) > 13.5) {
        f.tetherTargetId = null;
        return;
      }
      const holdX = p.x + aimX * 2.8;
      const holdY = p.y + aimY * 2.8;
      const tVel = target.body.linvel();
      const fx = (holdX - tp.x) * 260.0 - tVel.x * 18.0;
      const fy = (holdY - tp.y) * 260.0 - tVel.y * 18.0;
      const dt = world.fixedDt;
      target.body.applyImpulse(
        {
          x: Math.max(-45, Math.min(45, fx * dt)),
          y: Math.max(-45, Math.min(45, fy * dt - target.body.mass() * world.gravityY * dt))
        },
        true
      );
      world.events.emit({
        type: 'BeamTrace',
        x1: mx,
        y1: my,
        x2: tp.x,
        y2: tp.y,
        color: '#FF4CE6',
        widthPx: 3.5,
        durationSec: 0.05,
        style: 'tether'
      });
    }
  },

  winch_harpoon_fire: (world, shooter, slot, weapon, aimX, aimY) => {
    const f = shooter.fighter!;
    if (f.harpoonProjectileId !== null) {
      // Reel in active harpoon joint!
      for (const jrec of world.entities.joints.values()) {
        if (jrec.jointType === 'harpoon' && (jrec.entityA === shooter.id || jrec.entityB === shooter.id)) {
          const otherId = jrec.entityA === shooter.id ? jrec.entityB : jrec.entityA;
          const other = world.entities.entities.get(otherId);
          if (other) {
            const pS = shooter.body.translation();
            const pO = other.body.translation();
            const dx = pO.x - pS.x;
            const dy = pO.y - pS.y;
            const dist = Math.hypot(dx, dy) || 1;
            const ux = dx / dist;
            const uy = dy / dist;
            if (other.body.isFixed() || other.baseMassKg > shooter.baseMassKg * 2.0) {
              shooter.body.applyImpulse({ x: ux * 8.0 * world.fixedDt * 8, y: uy * 8.0 * world.fixedDt * 8 }, true);
            } else {
              other.body.applyImpulse({ x: -ux * 8.0 * world.fixedDt * 8, y: -uy * 8.0 * world.fixedDt * 8 }, true);
            }
          }
        }
      }
      return;
    }
    fireStandardProjectile(world, shooter, slot, weapon, aimX, aimY);
  },

  vortex_wind_blast: (world, shooter, slot, weapon, aimX, aimY) => {
    const [mx, my] = getMuzzleWorld(shooter, weapon, aimX, aimY);
    const chargeMult = Math.min(1.0, 0.45 + slot.chargeTimer / Math.max(0.1, weapon.maxChargeSec));
    const forceN = 140.0 * chargeMult;

    // Spawn short-lived directional WindField cone
    const wid = world.entities.allocVolumeId();
    world.entities.windFields.set(wid, {
      id: wid,
      x: mx + aimX * 3.5,
      y: my + aimY * 3.5,
      width: 7.0,
      height: 4.5,
      dirX: aimX,
      dirY: aimY,
      forceN,
      remainingSec: 0.16,
      ownerId: shooter.id
    });

    // Extinguish non-metal fires and push rockets/projectiles
    for (const ent of world.entities.entities.values()) {
      if (ent.id === shooter.id || ent.kind === 'debris') continue;
      const ep = ent.body.translation();
      const dx = ep.x - mx;
      const dy = ep.y - my;
      const dist = Math.hypot(dx, dy);
      if (dist > 7.5 || dist < 0.05) continue;
      const dot = (dx / dist) * aimX + (dy / dist) * aimY;
      if (dot > 0.5) {
        if (!ent.body.isFixed()) {
          const scale = (1 - dist / 7.5) * chargeMult;
          ent.body.applyImpulse({ x: aimX * 14.0 * scale, y: aimY * 14.0 * scale }, true);
        }
        if (ent.chemistry.statuses.has('BURNING') && !ent.chemistry.conductive) {
          ent.chemistry.statuses.delete('BURNING');
          ent.chemistry.heat = 0;
        }
      }
    }

    applyRecoil(shooter, aimX, aimY, weapon.recoilImpulse * chargeMult, false);
    world.events.emit({
      type: 'ParticleBurst',
      x: mx,
      y: my,
      vx: aimX * 12,
      vy: aimY * 12,
      count: 10,
      color: '#E2FAFF',
      sizePx: 4,
      lifeSec: 0.25,
      spreadRad: 0.55,
      emissive: true,
      gravityMul: 0
    });
    world.events.emit({ type: 'AudioCue', cueId: 'wind_gust', x: mx, y: my, intensity: chargeMult, pitchMul: 1.0 });
  },

  thermite_cutting_beam: (world, shooter, slot, weapon, aimX, aimY) => {
    const [mx, my] = getMuzzleWorld(shooter, weapon, aimX, aimY);
    const reach = 3.4;
    const dt = world.fixedDt;
    const ray = new world.rapier.Ray({ x: mx, y: my }, { x: aimX, y: aimY });
    const filterGroups = makeInteractionGroups(
      0xffff,
      LAYER_WORLD_STATIC | LAYER_WORLD_BLOCKS | LAYER_FIGHTER_PLAYER | LAYER_FIGHTER_ENEMY | LAYER_HEAVY_PROP
    );

    let endX = mx + aimX * reach;
    let endY = my + aimY * reach;

    const hit = world.physicsWorld.castRay(ray, reach, true, undefined, filterGroups, undefined, shooter.body);
    if (hit) {
      endX = mx + aimX * hit.timeOfImpact;
      endY = my + aimY * hit.timeOfImpact;
      const target = world.entities.getByColliderHandle(hit.collider.handle);
      if (target) {
        world.damageEntity(target.id, 32 * dt, shooter.id, 'thermite', endX, endY);
        world.applyStatus(target.id, 'BURNING', 85 * dt, shooter.id);
        if (target.prop?.isStickyGel) {
          world.entities.destroyEntity(world.physicsWorld, target.id);
        }
      }
    }

    // Cut bridge/rope joints intersecting the beam
    const toCut: number[] = [];
    for (const [jid, jrec] of world.entities.joints) {
      if (jrec.jointType !== 'bridge' && jrec.jointType !== 'rope') continue;
      const entA = world.entities.entities.get(jrec.entityA);
      const entB = world.entities.entities.get(jrec.entityB);
      if (!entA || !entB) continue;
      const pA = entA.body.translation();
      const pB = entB.body.translation();
      const jx = (pA.x + pB.x) * 0.5;
      const jy = (pA.y + pB.y) * 0.5;
      const segDx = endX - mx;
      const segDy = endY - my;
      const lenSq = segDx * segDx + segDy * segDy || 1;
      const t = Math.max(0, Math.min(1, ((jx - mx) * segDx + (jy - my) * segDy) / lenSq));
      const dist = Math.hypot(jx - (mx + segDx * t), jy - (my + segDy * t));
      if (dist <= 0.45) {
        jrec.stressRatio += dt / 0.25;
        if (jrec.stressRatio >= 1.0) {
          toCut.push(jid);
        }
      }
    }
    for (const jid of toCut) {
      world.entities.removeJoint(world.physicsWorld, jid);
    }

    slot.recoilOffset = weapon.visualBlueprint.recoilSlideM;
    world.events.emit({
      type: 'BeamTrace',
      x1: mx,
      y1: my,
      x2: endX,
      y2: endY,
      color: '#FF9E3D',
      widthPx: 4,
      durationSec: 0.06,
      style: 'plasma'
    });
  },

  tesla_chain_lightning: (world, shooter, slot, weapon, aimX, aimY) => {
    const [mx, my] = getMuzzleWorld(shooter, weapon, aimX, aimY);
    const maxRange = 14.0;
    const ray = new world.rapier.Ray({ x: mx, y: my }, { x: aimX, y: aimY });
    const filterGroups = makeInteractionGroups(
      0xffff,
      LAYER_WORLD_STATIC | LAYER_WORLD_BLOCKS | LAYER_FIGHTER_PLAYER | LAYER_FIGHTER_ENEMY | LAYER_HEAVY_PROP
    );

    const hit = world.physicsWorld.castRay(ray, maxRange, true, undefined, filterGroups, undefined, shooter.body);
    let endX = mx + aimX * maxRange;
    let endY = my + aimY * maxRange;

    if (hit) {
      endX = mx + aimX * hit.timeOfImpact;
      endY = my + aimY * hit.timeOfImpact;
      const firstTarget = world.entities.getByColliderHandle(hit.collider.handle);
      if (firstTarget) {
        // BFS across touching Steel Girders, Cages, Water & nearby Fighters!
        const shockedIds = chemistryHelper.propagateConductiveShock(world, firstTarget.id, 18, shooter.id);

        // Also fork up to 4 jumps within 3.5m
        const visited = new Set<number>(shockedIds);
        let cx = endX;
        let cy = endY;
        for (let jump = 0; jump < 4; jump++) {
          let nextEnt: EntityRecord | null = null;
          let bestDist = 3.5;
          for (const cand of world.entities.entities.values()) {
            if (cand.id === shooter.id || visited.has(cand.id)) continue;
            if (!cand.fighter && !cand.enemy && !cand.chemistry.conductive) continue;
            const cp = cand.body.translation();
            const d = Math.hypot(cp.x - cx, cp.y - cy);
            if (d < bestDist) {
              bestDist = d;
              nextEnt = cand;
            }
          }
          if (!nextEnt) break;
          visited.add(nextEnt.id);
          const np = nextEnt.body.translation();
          chemistryHelper.propagateConductiveShock(world, nextEnt.id, 14, shooter.id);
          world.events.emit({
            type: 'BeamTrace',
            x1: cx,
            y1: cy,
            x2: np.x,
            y2: np.y,
            color: '#3BF2FF',
            widthPx: 3,
            durationSec: 0.20,
            style: 'lightning'
          });
          cx = np.x;
          cy = np.y;
        }
      }
    }

    slot.recoilOffset = weapon.visualBlueprint.recoilSlideM;
    world.events.emit({
      type: 'BeamTrace',
      x1: mx,
      y1: my,
      x2: endX,
      y2: endY,
      color: '#3BF2FF',
      widthPx: 4,
      durationSec: 0.22,
      style: 'lightning'
    });
    world.events.emit({ type: 'AudioCue', cueId: 'tesla', x: mx, y: my, intensity: 1.0, pitchMul: 1.0 });
  },

  prism_bounce_laser: (world, shooter, slot, weapon, aimX, aimY) => {
    const [mx, my] = getMuzzleWorld(shooter, weapon, aimX, aimY);
    let ox = mx;
    let oy = my;
    let dx = aimX;
    let dy = aimY;
    let remainingLen = 40.0;
    let dmg = 18.0;
    const filterGroups = makeInteractionGroups(
      0xffff,
      LAYER_WORLD_STATIC | LAYER_WORLD_BLOCKS | LAYER_FIGHTER_PLAYER | LAYER_FIGHTER_ENEMY | LAYER_HEAVY_PROP
    );

    for (let bounce = 0; bounce < 7 && remainingLen > 0.2; bounce++) {
      const ray = new world.rapier.Ray({ x: ox, y: oy }, { x: dx, y: dy });
      const hit = world.physicsWorld.castRayAndGetNormal(
        ray,
        remainingLen,
        true,
        undefined,
        filterGroups,
        undefined,
        bounce === 0 ? shooter.body : undefined
      );

      if (!hit) {
        world.events.emit({
          type: 'BeamTrace',
          x1: ox,
          y1: oy,
          x2: ox + dx * remainingLen,
          y2: oy + dy * remainingLen,
          color: '#FF42B3',
          widthPx: 3.5 + bounce * 0.6,
          durationSec: 0.22,
          style: 'laser'
        });
        break;
      }

      const hx = ox + dx * hit.timeOfImpact;
      const hy = oy + dy * hit.timeOfImpact;
      remainingLen -= hit.timeOfImpact;

      world.events.emit({
        type: 'BeamTrace',
        x1: ox,
        y1: oy,
        x2: hx,
        y2: hy,
        color: '#FF42B3',
        widthPx: 3.5 + bounce * 0.6,
        durationSec: 0.22,
        style: 'laser'
      });

      const target = world.entities.getByColliderHandle(hit.collider.handle);
      if (!target) break;

      if (target.fighter || target.enemy) {
        world.damageEntity(target.id, dmg, shooter.id, 'prism_laser', hx, hy);
        // If target has Aegis Shield Pod, reflect!
        if (target.fighter?.activeBuffs.has('aegis_shield')) {
          const nx = hit.normal.x;
          const ny = hit.normal.y;
          const dot = dx * nx + dy * ny;
          dx = dx - 2 * dot * nx;
          dy = dy - 2 * dot * ny;
          ox = hx + nx * 0.05;
          oy = hy + ny * 0.05;
          dmg *= 1.25;
          continue;
        }
        break;
      }

      if (target.chemistry.opticalReflectivity >= 0.5) {
        const nx = hit.normal.x;
        const ny = hit.normal.y;
        const dot = dx * nx + dy * ny;
        dx = dx - 2 * dot * nx;
        dy = dy - 2 * dot * ny;
        ox = hx + nx * 0.05;
        oy = hy + ny * 0.05;
        dmg *= 1.25; // +25% damage boost per bounce!
      } else {
        // Wood/Rubber absorbs beam & wood heats up
        if (target.chemistry.flammable) {
          world.applyStatus(target.id, 'BURNING', 45, shooter.id);
        }
        world.damageEntity(target.id, dmg * 0.5, shooter.id, 'prism_laser', hx, hy);
        break;
      }
    }

    slot.recoilOffset = weapon.visualBlueprint.recoilSlideM;
    world.events.emit({ type: 'AudioCue', cueId: 'laser_ping', x: mx, y: my, intensity: 0.9, pitchMul: 1.0 });
  },

  piledriver_ram: (world, shooter, slot, weapon, aimX, aimY) => {
    const p = shooter.body.translation();
    const reach = 1.65;
    let firstTarget: EntityRecord | null = null;
    let bestDist = reach + 0.5;

    for (const cand of world.entities.entities.values()) {
      if (cand.id === shooter.id || cand.kind === 'debris' || cand.kind === 'static_wall') continue;
      const cp = cand.body.translation();
      const dx = cp.x - p.x;
      const dy = cp.y - p.y;
      const dist = Math.hypot(dx, dy);
      if (dist > bestDist || dist < 0.05) continue;
      if ((dx / dist) * aimX + (dy / dist) * aimY > 0.45) {
        bestDist = dist;
        firstTarget = cand;
      }
    }

    // Downward swing acts as Pogo Vault!
    if (aimY > 0.6 && firstTarget) {
      shooter.body.applyImpulse({ x: -aimX * 14.0, y: -16.0 }, true);
    }

    if (firstTarget) {
      // Newton's Cradle Transfer across up to 4 touching blocks/crates!
      const visited = new Set<number>([shooter.id, firstTarget.id]);
      let curr: EntityRecord | null = firstTarget;
      let currImp = 26.0;
      let currDmg = 28.0;

      for (let step = 0; step < 4 && curr; step++) {
        const cp = curr.body.translation();
        world.damageEntity(curr.id, currDmg, shooter.id, 'piledriver', cp.x, cp.y);
        // The damage above can shatter this target and free its body handle.
        if (!world.entities.entities.has(curr.id)) break;
        if (!curr.body.isFixed()) {
          curr.body.applyImpulse({ x: aimX * currImp, y: aimY * currImp - 2.0 }, true);
          if (curr.fighter) curr.fighter.ragdollTimer = Math.max(curr.fighter.ragdollTimer, 0.45);
        }

        // Find next touching crate/entity along impulse direction
        let nextEnt: EntityRecord | null = null;
        for (const col of curr.colliders) {
          world.physicsWorld.contactPairsWith(col, (otherCol) => {
            if (nextEnt) return;
            const other = world.entities.getByColliderHandle(otherCol.handle);
            if (!other || visited.has(other.id) || other.body.isFixed()) return;
            const op = other.body.translation();
            const dx = op.x - cp.x;
            const dy = op.y - cp.y;
            const d = Math.hypot(dx, dy) || 1;
            if ((dx / d) * aimX + (dy / d) * aimY > 0.35) {
              nextEnt = other;
            }
          });
        }
        if (nextEnt) visited.add((nextEnt as EntityRecord).id);
        curr = nextEnt;
        currImp *= 0.75;
        currDmg *= 0.75;
      }

      world.hitstopTicks = Math.max(world.hitstopTicks, 4);
      world.events.emit({ type: 'CameraTrauma', amount: 0.32, hitstopTicks: 4, killFlash: false });
      world.events.emit({ type: 'AudioCue', cueId: 'steel', x: p.x, y: p.y, intensity: 1.0, pitchMul: 0.7 });
    }

    slot.recoilOffset = weapon.visualBlueprint.recoilSlideM;
  },

  flail_whip_swing: (world, shooter, slot, weapon, aimX, aimY) => {
    const f = shooter.fighter!;
    const p = shooter.body.translation();
    // Apply whip impulse to flail ball if spawned, or radial smash
    if (f.flailBallId !== null) {
      const ball = world.entities.entities.get(f.flailBallId);
      if (ball) {
        const bp = ball.body.translation();
        const tx = -aimY;
        const ty = aimX;
        ball.body.applyImpulse({ x: (aimX * 18.0 + tx * 14.0), y: (aimY * 18.0 + ty * 14.0) }, true);
        world.events.emit({ type: 'AudioCue', cueId: 'whoosh', x: bp.x, y: bp.y, intensity: 0.85, pitchMul: 0.9 });
      }
    } else {
      // Fallback swing hit if flail ball was detached
      for (const other of world.entities.entities.values()) {
        if (other.id === shooter.id || other.body.isFixed()) continue;
        const op = other.body.translation();
        const d = Math.hypot(op.x - p.x, op.y - p.y);
        if (d <= 2.1) {
          world.damageEntity(other.id, 24, shooter.id, 'wrecking_flail', op.x, op.y);
          if (!world.entities.entities.has(other.id)) continue;
          other.body.applyImpulse({ x: aimX * 16, y: aimY * 16 - 4 }, true);
        }
      }
    }
    slot.recoilOffset = weapon.visualBlueprint.recoilSlideM;
  },

  katana_parry_slash: (world, shooter, slot, weapon, aimX, aimY) => {
    const p = shooter.body.translation();
    const reach = 1.75;

    for (const other of world.entities.entities.values()) {
      if (other.id === shooter.id || other.kind === 'debris') continue;
      const op = other.body.translation();
      const dx = op.x - p.x;
      const dy = op.y - p.y;
      const dist = Math.hypot(dx, dy);
      if (dist > reach || dist < 0.05) continue;
      const dot = (dx / dist) * aimX + (dy / dist) * aimY;
      if (dot < 0.34) continue; // ~140 deg cone (cos 70 = 0.342)

      // Bullet Parry!
      if (other.projectile) {
        const speed = Math.max(20, Math.hypot(other.body.linvel().x, other.body.linvel().y) * 1.4);
        other.body.setLinvel({ x: aimX * speed, y: aimY * speed }, true);
        other.body.setRotation(Math.atan2(aimY, aimX), true);
        other.projectile.ownerId = shooter.id;
        other.projectile.hitEntities.clear();
        world.events.emit({ type: 'AudioCue', cueId: 'parry_bell', x: op.x, y: op.y, intensity: 1.0, pitchMul: 1.0 });
        continue;
      }

      if (other.fighter || other.enemy || other.block) {
        world.damageEntity(other.id, 20, shooter.id, 'flux_katana', op.x, op.y);
        if (!world.entities.entities.has(other.id)) continue;
        if (!other.body.isFixed()) {
          other.body.applyImpulse({ x: aimX * 9.0, y: aimY * 9.0 - 2.0 }, true);
        }
      }
    }

    slot.recoilOffset = weapon.visualBlueprint.recoilSlideM;
    world.events.emit({
      type: 'WeaponFired',
      shooterId: shooter.id,
      weaponId: weapon.id,
      x: p.x + aimX * 0.9,
      y: p.y + aimY * 0.9,
      dirX: aimX,
      dirY: aimY,
      muzzleFlashStyle: weapon.visualBlueprint.muzzleFlashStyle
    });
  },

  sonic_cone_blast: (world, shooter, slot, weapon, aimX, aimY) => {
    const [mx, my] = getMuzzleWorld(shooter, weapon, aimX, aimY);
    const reach = 7.0;
    const filterGroups = makeInteractionGroups(
      0xffff,
      LAYER_WORLD_STATIC | LAYER_WORLD_BLOCKS | LAYER_HEAVY_PROP
    );

    for (const other of world.entities.entities.values()) {
      if (other.id === shooter.id || other.kind === 'debris' || other.kind === 'static_wall') continue;
      const op = other.body.translation();
      const dx = op.x - mx;
      const dy = op.y - my;
      const dist = Math.hypot(dx, dy);
      if (dist > reach || dist < 0.05) continue;
      const dot = (dx / dist) * aimX + (dy / dist) * aimY;
      if (dot < 0.866) continue; // 60 deg total cone (cos 30 = 0.866)

      // Raycast occlusion check
      const ray = new world.rapier.Ray({ x: mx, y: my }, { x: dx / dist, y: dy / dist });
      const hit = world.physicsWorld.castRay(ray, Math.max(0.1, dist - 0.2), true, undefined, filterGroups, undefined, shooter.body);
      if (hit) {
        const blocker = world.entities.getByColliderHandle(hit.collider.handle);
        if (blocker && blocker.id !== other.id && blocker.block?.materialId !== 'tempered_glass') {
          continue;
        }
      }

      if (other.block?.materialId === 'tempered_glass') {
        world.damageEntity(other.id, 999, shooter.id, 'sonic_shatter', op.x, op.y);
      } else if (other.projectile) {
        const vel = other.body.linvel();
        other.body.setLinvel({ x: -vel.x + aimX * 18.0, y: -vel.y + aimY * 18.0 }, true);
        other.projectile.ownerId = shooter.id;
      } else {
        if (!other.body.isFixed()) {
          other.body.applyImpulse({ x: aimX * 15.0, y: aimY * 15.0 - 3.0 }, true);
        }
        if (other.fighter || other.enemy) {
          world.damageEntity(other.id, 8, shooter.id, 'sonic_megaphone', op.x, op.y);
          world.applyStatus(other.id, 'ACOUSTIC_DAZED', 100, shooter.id);
        }
      }
    }

    applyRecoil(shooter, aimX, aimY, weapon.recoilImpulse, false);
    slot.recoilOffset = weapon.visualBlueprint.recoilSlideM;
    world.events.emit({ type: 'AudioCue', cueId: 'sonic_horn', x: mx, y: my, intensity: 1.0, pitchMul: 1.0 });
    world.events.emit({
      type: 'WeaponFired',
      shooterId: shooter.id,
      weaponId: weapon.id,
      x: mx,
      y: my,
      dirX: aimX,
      dirY: aimY,
      muzzleFlashStyle: weapon.visualBlueprint.muzzleFlashStyle
    });
  },

  gravity_mallet_swing: (world, shooter, slot, weapon, aimX, aimY) => {
    const p = shooter.body.translation();
    const reach = 1.55;

    for (const other of world.entities.entities.values()) {
      if (other.id === shooter.id || other.kind === 'debris' || other.kind === 'static_wall') continue;
      const op = other.body.translation();
      const dx = op.x - p.x;
      const dy = op.y - p.y;
      const dist = Math.hypot(dx, dy);
      if (dist > reach || dist < 0.05) continue;
      const dot = (dx / dist) * aimX + (dy / dist) * aimY;
      if (dot < 0.25) continue;

      world.damageEntity(other.id, 18, shooter.id, 'gravity_mallet', op.x, op.y);
      if (!world.entities.entities.has(other.id)) continue;
      if (!other.body.isFixed()) {
        other.body.applyImpulse({ x: aimX * 6.0, y: -14.0 }, true);
        world.applyStatus(other.id, 'ZERO_G_FLOAT', 100, shooter.id);
      }
    }

    slot.recoilOffset = weapon.visualBlueprint.recoilSlideM;
    world.events.emit({ type: 'AudioCue', cueId: 'antigrav_chime', x: p.x, y: p.y, intensity: 0.9, pitchMul: 1.0 });
  }
};
