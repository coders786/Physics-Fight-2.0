import type { ISimulationWorld } from '../core/SimulationContext';

export class JointStressSystem {
  public update(world: ISimulationWorld, dt: number): void {
    const toSnap: Array<{ id: number; x: number; y: number; type: string }> = [];

    for (const [jid, jrec] of world.entities.joints) {
      jrec.age += dt;
      const entA = world.entities.entities.get(jrec.entityA);
      const entB = world.entities.entities.get(jrec.entityB);

      if (!entA || !entB || !jrec.joint.isValid()) {
        toSnap.push({ id: jid, x: 0, y: 0, type: jrec.jointType });
        continue;
      }

      if (jrec.maxLifetime > 0 && jrec.age >= jrec.maxLifetime) {
        const pA = entA.body.translation();
        toSnap.push({ id: jid, x: pA.x, y: pA.y, type: jrec.jointType });
        continue;
      }

      const pA = entA.body.translation();
      const aA = entA.body.rotation();
      const cosA = Math.cos(aA);
      const sinA = Math.sin(aA);
      const wxA = pA.x + jrec.anchorLocalA.x * cosA - jrec.anchorLocalA.y * sinA;
      const wyA = pA.y + jrec.anchorLocalA.x * sinA + jrec.anchorLocalA.y * cosA;

      const pB = entB.body.translation();
      const aB = entB.body.rotation();
      const cosB = Math.cos(aB);
      const sinB = Math.sin(aB);
      const wxB = pB.x + jrec.anchorLocalB.x * cosB - jrec.anchorLocalB.y * sinB;
      const wyB = pB.y + jrec.anchorLocalB.x * sinB + jrec.anchorLocalB.y * cosB;

      const dist = Math.hypot(wxB - wxA, wyB - wyA);
      const stretch = Math.max(0, dist - jrec.restLength);
      const stress =
        stretch * jrec.springStiffness +
        0.5 * (entA.lastPeakImpact + entB.lastPeakImpact);

      jrec.stressRatio = jrec.breakForce > 0 ? Math.min(1.2, stress / jrec.breakForce) : 0;

      if (
        (jrec.maxStretchM > 0 && dist > jrec.maxStretchM) ||
        (jrec.breakForce > 0 && stress > jrec.breakForce)
      ) {
        toSnap.push({
          id: jid,
          x: (wxA + wxB) * 0.5,
          y: (wyA + wyB) * 0.5,
          type: jrec.jointType
        });
      }
    }

    for (let i = 0; i < toSnap.length; i++) {
      const s = toSnap[i];
      if (world.entities.removeJoint(world.physicsWorld, s.id)) {
        world.events.emit({
          type: 'JointSnapped',
          jointId: s.id,
          jointType: s.type,
          x: s.x,
          y: s.y
        });
        world.events.emit({
          type: 'ParticleBurst',
          x: s.x,
          y: s.y,
          vx: 0,
          vy: -2.0,
          count: 6,
          color: '#E6B486',
          sizePx: 3,
          lifeSec: 0.35,
          spreadRad: Math.PI,
          emissive: false,
          gravityMul: 1.0
        });
        world.events.emit({
          type: 'AudioCue',
          cueId: 'wood',
          x: s.x,
          y: s.y,
          intensity: 0.75,
          pitchMul: 1.35
        });
      }
    }
  }
}
