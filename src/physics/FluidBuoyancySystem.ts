import type { ISimulationWorld } from '../core/SimulationContext';
import type { EntityRecord, FluidVolume } from '../core/EntityManager';
import { PROP_REGISTRY } from '../registries/PropRegistry';

export class FluidBuoyancySystem {
  public update(world: ISimulationWorld, dt: number): void {
    // 1. Update 1D Shallow-Water Wave Spring Meshes & Hydro-Dam Draining
    for (const fluid of world.entities.fluidVolumes.values()) {
      this.stepShallowWaterMesh(fluid, dt);

      if (fluid.draining && fluid.height > 0.35) {
        const drainRate = 2.2 * dt;
        const oldH = fluid.height;
        fluid.height = Math.max(0.25, fluid.height - drainRate);
        fluid.y += (oldH - fluid.height) * 0.5;
        fluid.surfaceY = fluid.y - fluid.height * 0.5;
        // Apply strong outward torrent force to nearby entities on lower spillway
        for (const ent of world.entities.entities.values()) {
          if (ent.body.isFixed()) continue;
          const p = ent.body.translation();
          if (Math.abs(p.y - fluid.y) < 6.0 && Math.abs(p.x - fluid.x) < 12.0) {
            const dirX = p.x < fluid.x ? -1 : 1;
            ent.body.applyImpulse({ x: dirX * 14.0 * dt * Math.max(0.5, ent.baseMassKg), y: 2.0 * dt }, true);
          }
        }
      }
    }

    // 2. Apply Buoyancy, Drag & Thermal/Chemical Effects to Submerged Bodies
    for (const ent of world.entities.entities.values()) {
      if (ent.body.isFixed() || ent.kind === 'debris' || ent.kind === 'static_wall') continue;

      const pos = ent.body.translation();
      const bodyHeight = this.getEntityHeight(ent);
      const area = this.getEntityArea(ent);
      const bodyBottomY = pos.y + bodyHeight * 0.5;
      const bodyTopY = pos.y - bodyHeight * 0.5;

      for (const fluid of world.entities.fluidVolumes.values()) {
        const left = fluid.x - fluid.width * 0.5;
        const right = fluid.x + fluid.width * 0.5;
        const bottom = fluid.y + fluid.height * 0.5;

        if (pos.x + bodyHeight * 0.4 < left || pos.x - bodyHeight * 0.4 > right) continue;
        if (bodyBottomY < fluid.surfaceY || bodyTopY > bottom) continue;

        const submergedDepth = Math.min(bodyBottomY, bottom) - Math.max(bodyTopY, fluid.surfaceY);
        const fSub = Math.max(0.0, Math.min(1.0, submergedDepth / Math.max(0.2, bodyHeight)));
        if (fSub <= 0) continue;

        const vSub = area * fSub;
        const vel = ent.body.linvel();
        const mass = Math.max(0.05, ent.body.mass());

        // Archimedes Buoyancy Force: (0, -fluid.density * gravityY * V_sub)
        const buoyImpulseY = -fluid.density * world.gravityY * vSub * dt;
        ent.body.applyImpulse({ x: 0, y: buoyImpulseY }, true);

        // Fluid linear & angular viscosity damping
        const speed = Math.hypot(vel.x, vel.y);
        if (ent.kind === 'projectile') {
          // Projectiles slow rapidly in water/slime/magma
          const dampFactor = Math.exp(-fluid.viscosity * 1.4 * dt);
          ent.body.setLinvel({ x: vel.x * dampFactor, y: vel.y * dampFactor }, true);
        } else {
          const dampK = fluid.viscosity * fSub;
          const linDampX = -vel.x * Math.min(0.85, dampK * 0.32) * mass;
          const linDampY = -vel.y * Math.min(0.85, dampK * 0.42) * mass;
          ent.body.applyImpulse({ x: linDampX * dt * 12, y: linDampY * dt * 12 }, true);
          ent.body.setAngvel(ent.body.angvel() * Math.max(0.82, 1 - dampK * dt * 0.8), true);
        }

        // Splash ripple injection when entering fluid surface above 3.0 m/s
        if (Math.abs(pos.y - fluid.surfaceY) < bodyHeight * 0.6 && speed > 3.0) {
          this.injectSplash(fluid, pos.x, vel.y * 0.04 * Math.min(3.0, mass));
          if (world.tick % 6 === 0) {
            world.events.emit({
              type: 'FluidSplash',
              fluidType: fluid.fluidType,
              x: pos.x,
              y: fluid.surfaceY,
              intensity: Math.min(1.0, speed / 15.0)
            });
          }
        }

        // Fluid chemistry effects
        if (fluid.fluidType === 'water') {
          // Immediately extinguishes BURNING (Section 3.7 Edge Case & TEST 07)
          if (ent.chemistry.heat > 0 || ent.chemistry.statuses.has('BURNING')) {
            ent.chemistry.heat = 0;
            ent.chemistry.statuses.delete('BURNING');
            world.events.emit({
              type: 'ParticleBurst',
              x: pos.x,
              y: fluid.surfaceY,
              vx: 0,
              vy: -3.5,
              count: 6,
              color: '#E5FAFF',
              sizePx: 4,
              lifeSec: 0.45,
              spreadRad: 0.9,
              emissive: false,
              gravityMul: -0.2
            });
          }
        } else if (fluid.fluidType === 'magma') {
          // Magma deals 28 HP/s + +65 heat/s -> BURNING
          world.damageEntity(ent.id, 28.0 * dt, null, 'magma', pos.x, pos.y);
          ent.chemistry.heat = Math.min(100, ent.chemistry.heat + 65.0 * dt);
          if (ent.chemistry.heat >= 60) {
            world.applyStatus(ent.id, 'BURNING', 100, null);
          }
        }
      }
    }
  }

  private stepShallowWaterMesh(fluid: FluidVolume, dt: number): void {
    const n = fluid.waveHeights.length;
    const k = 140.0;
    const d = 4.2;
    const spread = 0.22;

    for (let i = 0; i < n; i++) {
      const h = fluid.waveHeights[i];
      const accel = -k * h - d * fluid.waveVelocities[i];
      fluid.waveVelocities[i] += accel * dt;
    }
    for (let i = 0; i < n; i++) {
      fluid.waveHeights[i] += fluid.waveVelocities[i] * dt;
    }
    // Propagate neighbors
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < n; i++) {
        if (i > 0) {
          const deltaL = spread * (fluid.waveHeights[i] - fluid.waveHeights[i - 1]);
          fluid.waveVelocities[i - 1] += deltaL;
        }
        if (i < n - 1) {
          const deltaR = spread * (fluid.waveHeights[i] - fluid.waveHeights[i + 1]);
          fluid.waveVelocities[i + 1] += deltaR;
        }
      }
    }
  }

  public injectSplash(fluid: FluidVolume, worldX: number, impulse: number): void {
    const n = fluid.waveHeights.length;
    const rel = (worldX - (fluid.x - fluid.width * 0.5)) / Math.max(0.1, fluid.width);
    const idx = Math.max(0, Math.min(n - 1, Math.floor(rel * n)));
    fluid.waveVelocities[idx] += Math.max(-4.5, Math.min(4.5, impulse));
  }

  private getEntityHeight(ent: EntityRecord): number {
    if (ent.block) return ent.block.height;
    if (ent.prop) return ent.prop.height;
    if (ent.fighter) return 1.15 * ent.fighter.scaleMultiplier;
    if (ent.enemy) return 1.0;
    if (ent.projectile) return ent.projectile.radius * 2;
    return 1.0;
  }

  private getEntityArea(ent: EntityRecord): number {
    if (ent.block) return ent.block.width * ent.block.height;
    if (ent.prop) {
      const def = PROP_REGISTRY[ent.prop.propId];
      return def?.shapeType === 'circle'
        ? Math.PI * ent.prop.radius * ent.prop.radius
        : ent.prop.width * ent.prop.height;
    }
    if (ent.fighter) return 1.15 * ent.fighter.scaleMultiplier;
    if (ent.enemy) return 0.95;
    if (ent.projectile) return Math.PI * ent.projectile.radius * ent.projectile.radius;
    return 1.0;
  }
}
