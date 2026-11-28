import type { ISimulationWorld } from '../core/SimulationContext';
import type { EntityRecord } from '../core/EntityManager';

export class ElectromagnetismSystem {
  public static readonly K_MAG = 240.0;
  public static readonly MAX_MAG_FORCE_N = 140.0;
  public static readonly MAX_RANGE_M = 7.5;

  public update(world: ISimulationWorld, dt: number): void {
    const activeSources: EntityRecord[] = [];
    const targets: EntityRecord[] = [];

    for (const ent of world.entities.entities.values()) {
      if (ent.kind === 'debris' || ent.kind === 'static_wall') continue;

      // Sync chargeSign from active magnetic status
      const hasN = ent.chemistry.statuses.get('MAGNETIZED_NORTH')?.active ?? false;
      const hasS = ent.chemistry.statuses.get('MAGNETIZED_SOUTH')?.active ?? false;
      if (hasN && !hasS) ent.chemistry.chargeSign = 1;
      else if (hasS && !hasN) ent.chemistry.chargeSign = -1;
      else if (!hasN && !hasS) ent.chemistry.chargeSign = 0;

      const hasRepulsorPod = ent.fighter?.activeBuffs.has('polarity_repulsor') ?? false;
      if (ent.chemistry.chargeSign !== 0 || hasRepulsorPod) {
        activeSources.push(ent);
      }
      if (
        ent.chemistry.chargeSign !== 0 ||
        ent.chemistry.magneticSusceptibility > 0 ||
        ent.projectile?.projectileId === 'saw_disc'
      ) {
        targets.push(ent);
      }
    }

    // Solve pairwise magnetic attraction / repulsion (strictly deterministic ascending IDs)
    const processedPairs = new Set<number>();

    for (let i = 0; i < activeSources.length; i++) {
      const a = activeSources[i];
      const posA = a.body.translation();
      const qA = a.chemistry.chargeSign;
      const repulsorA = a.fighter?.activeBuffs.has('polarity_repulsor') ?? false;

      for (let j = 0; j < targets.length; j++) {
        const b = targets[j];
        if (a.id === b.id) continue;

        const minId = Math.min(a.id, b.id);
        const maxId = Math.max(a.id, b.id);
        const pairKey = minId * 1000000 + maxId;
        if (processedPairs.has(pairKey)) continue;
        processedPairs.add(pairKey);

        const posB = b.body.translation();
        const dx = posB.x - posA.x;
        const dy = posB.y - posA.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 1e-4 || dist > ElectromagnetismSystem.MAX_RANGE_M) continue;

        const ux = dx / dist;
        const uy = dy / dist;
        const denom = Math.max(0.8, dist * dist);

        // Polarity Repulsor Pod ('P' Supply Pod): deflects Steel, Saw Discs, Cages away (<= 110 N)
        if (
          repulsorA &&
          (b.chemistry.magneticSusceptibility > 0 ||
            b.projectile?.projectileId === 'saw_disc' ||
            b.prop?.propId === 'containment_cage')
        ) {
          const repForce = Math.min(110.0, (ElectromagnetismSystem.K_MAG * 0.8) / denom);
          if (!b.body.isFixed()) {
            b.body.applyImpulse({ x: ux * repForce * dt, y: uy * repForce * dt }, true);
          }
          continue;
        }

        const qB = b.chemistry.chargeSign;
        let forceOnA = 0; // positive = toward B, negative = away from B

        if (qA !== 0 && qB !== 0) {
          // Opposite poles (qA * qB = -1) -> attract (+); same poles (+1) -> repel (-)
          const raw = -(ElectromagnetismSystem.K_MAG * qA * qB) / denom;
          forceOnA = Math.max(
            -ElectromagnetismSystem.MAX_MAG_FORCE_N,
            Math.min(ElectromagnetismSystem.MAX_MAG_FORCE_N, raw)
          );
        } else if (qA !== 0 && b.chemistry.magneticSusceptibility > 0) {
          const raw = (ElectromagnetismSystem.K_MAG * 0.7 * b.chemistry.magneticSusceptibility) / denom;
          forceOnA = Math.min(ElectromagnetismSystem.MAX_MAG_FORCE_N, raw);
        }

        if (Math.abs(forceOnA) < 0.05) continue;

        const impX = ux * forceOnA * dt;
        const impY = uy * forceOnA * dt;

        if (!a.body.isFixed()) {
          a.body.applyImpulse({ x: impX, y: impY }, true);
        }
        if (!b.body.isFixed()) {
          b.body.applyImpulse({ x: -impX, y: -impY }, true);
        }
      }
    }
  }
}
