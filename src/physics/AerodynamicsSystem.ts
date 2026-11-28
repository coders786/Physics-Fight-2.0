import type { ISimulationWorld } from '../core/SimulationContext';
import { SHAPE_REGISTRY } from '../registries/ShapeRegistry';

export class AerodynamicsSystem {
  public update(world: ISimulationWorld, dt: number): void {
    // 1. Tick finite-duration WindFields
    const expiredWinds: number[] = [];
    for (const [wid, wf] of world.entities.windFields) {
      if (wf.remainingSec > 0) {
        wf.remainingSec -= dt;
        if (wf.remainingSec <= 0) {
          expiredWinds.push(wid);
        }
      }
    }
    for (let i = 0; i < expiredWinds.length; i++) {
      world.entities.windFields.delete(expiredWinds[i]);
    }

    const airDensity = 1.2;

    // 2. Apply aerodynamic forces to dynamic entities
    for (const ent of world.entities.entities.values()) {
      if (ent.body.isFixed() || ent.kind === 'debris') continue;
      if (
        ent.kind !== 'fighter' &&
        ent.kind !== 'prop' &&
        ent.kind !== 'projectile' &&
        ent.kind !== 'block' &&
        ent.kind !== 'enemy'
      ) {
        continue;
      }

      const pos = ent.body.translation();
      const vel = ent.body.linvel();
      const angVel = ent.body.angvel();
      const mass = Math.max(0.05, ent.body.mass());

      // Sum overlapping WindField forces & ambient air velocity
      let windVx = 0;
      let windVy = 0;
      let windForceX = 0;
      let windForceY = 0;

      for (const wf of world.entities.windFields.values()) {
        if (
          pos.x >= wf.x - wf.width * 0.5 &&
          pos.x <= wf.x + wf.width * 0.5 &&
          pos.y >= wf.y - wf.height * 0.5 &&
          pos.y <= wf.y + wf.height * 0.5
        ) {
          windForceX += wf.dirX * wf.forceN;
          windForceY += wf.dirY * wf.forceN;
          windVx += wf.dirX * 14.0;
          windVy += wf.dirY * 14.0;
        }
      }

      if (windForceX !== 0 || windForceY !== 0) {
        ent.body.applyImpulse({ x: windForceX * dt, y: windForceY * dt }, true);
      }

      const vAirX = vel.x - windVx;
      const vAirY = vel.y - windVy;
      const speed = Math.hypot(vAirX, vAirY);
      if (speed < 0.2) continue;

      let dragCoeff = 0.08;
      let liftCoeff = 0.0;
      let magnusCoeff = 0.0;
      let crossWidth = 0.8;

      if (ent.fighter) {
        const shape = SHAPE_REGISTRY[ent.fighter.shapeId];
        if (shape) {
          dragCoeff = shape.dragCoefficient;
          liftCoeff = shape.liftCoefficient;
          crossWidth = shape.boundingRadius * 1.6;
          if (shape.id === 'orb_sphere') magnusCoeff = 0.14;
          // Kite-Rhombus AERO_GLIDE passive when holding Jump while falling
          if (shape.passiveTraitId === 'AERO_GLIDE') {
            const cmd = world.getCommandFrame(ent.id);
            if (cmd?.jumpHeld && vel.y > 0.5) {
              liftCoeff = Math.max(liftCoeff, 1.35);
              // Gentle glide vertical brake toward <= 2.2 m/s sink rate
              if (vel.y > 2.2) {
                const brake = Math.min(mass * 28.0 * dt, (vel.y - 2.2) * mass * 0.35);
                ent.body.applyImpulse({ x: 0, y: -brake }, true);
              }
            }
          }
        }
      } else if (ent.prop) {
        crossWidth = ent.prop.width;
        if (ent.prop.propId === 'green_orb') {
          magnusCoeff = 0.22;
          dragCoeff = 0.06;
        }
      } else if (ent.projectile) {
        crossWidth = ent.projectile.radius * 2;
        dragCoeff = 0.01;
        if (ent.projectile.projectileId === 'saw_disc') {
          magnusCoeff = 0.06;
        }
      } else if (ent.block) {
        crossWidth = Math.max(ent.block.width, ent.block.height);
        dragCoeff = 0.14;
        if (ent.block.width > ent.block.height * 2.2) {
          liftCoeff = 0.25; // flat planks glide!
        }
      }

      // Quadratic aerodynamic drag: F_drag = -0.5 * rho * v * V_air * C_d * W
      const dragMag = 0.5 * airDensity * speed * dragCoeff * crossWidth;
      let fx = -dragMag * vAirX;
      let fy = -dragMag * vAirY;

      // Wing lift perpendicular to V_air
      if (liftCoeff > 0) {
        const bodyAngle = ent.body.rotation();
        const fwdX = Math.cos(bodyAngle);
        const fwdY = Math.sin(bodyAngle);
        const airAngle = Math.atan2(vAirY, vAirX);
        const fwdAngle = Math.atan2(fwdY, fwdX);
        const alpha = airAngle - fwdAngle;
        const perpX = -vAirY / speed;
        const perpY = vAirX / speed;
        const liftMag = 0.5 * speed * speed * liftCoeff * Math.sin(2 * alpha);
        fx += perpX * liftMag;
        fy += perpY * liftMag;
      }

      // Magnus spin force: F_magnus = magnusCoeff * [-w * vy, w * vx]
      if (magnusCoeff > 0 && Math.abs(angVel) > 1.0) {
        fx += magnusCoeff * (-angVel * vAirY);
        fy += magnusCoeff * (angVel * vAirX);
      }

      // Clamp aerodynamic impulse so velocity never reverses sign in a single step
      const impX = fx * dt;
      const impY = fy * dt;
      const maxImp = 0.8 * speed * mass;
      const impLen = Math.hypot(impX, impY);
      const scale = impLen > maxImp && impLen > 1e-6 ? maxImp / impLen : 1.0;

      ent.body.applyImpulse({ x: impX * scale, y: impY * scale }, true);
    }
  }
}
