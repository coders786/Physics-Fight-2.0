import { createEmptyCommandFrame, type CommandFrame } from '../core/CommandFrame';
import type { EntityRecord } from '../core/EntityManager';
import type { SimulationWorld } from '../core/SimulationWorld';

export class VirtualAICommander {
  public generateCommand(world: SimulationWorld, botEnt: EntityRecord): CommandFrame {
    const cmd = createEmptyCommandFrame();
    const f = botEnt.fighter;
    if (!f || !f.alive) return cmd;

    const p = botEnt.body.translation();

    // If trapped in Containment Cage, rattle out immediately!
    if (f.trappedInCageId !== null) {
      if (world.tick % 16 === 0) {
        cmd.dashPressed = true;
      }
      return cmd;
    }

    // Find nearest enemy or rival fighter
    let target: EntityRecord | null = null;
    let bestDist = Infinity;
    for (const other of world.entities.entities.values()) {
      if (other.id === botEnt.id) continue;
      if (other.fighter && other.fighter.alive && other.fighter.teamId !== f.teamId) {
        const op = other.body.translation();
        const d = Math.hypot(op.x - p.x, op.y - p.y);
        if (d < bestDist) {
          bestDist = d;
          target = other;
        }
      } else if (other.enemy) {
        const op = other.body.translation();
        const d = Math.hypot(op.x - p.x, op.y - p.y);
        if (d < bestDist) {
          bestDist = d;
          target = other;
        }
      }
    }

    // Edge avoidance: steer toward arena center if near abyss edge
    const centerX = world.arenaWidthM * 0.5;
    if (p.x < 4.5) {
      cmd.moveX = 1;
      cmd.jumpPressed = world.tick % 20 === 0;
    } else if (p.x > world.arenaWidthM - 4.5) {
      cmd.moveX = -1;
      cmd.jumpPressed = world.tick % 20 === 0;
    } else if (target) {
      const tp = target.body.translation();
      const dx = tp.x - p.x;
      const dy = tp.y - p.y;
      const dist = Math.hypot(dx, dy) || 1;

      // Keep ideal combat spacing (4.5m..8m)
      if (dist > 6.5) cmd.moveX = Math.sign(dx);
      else if (dist < 2.6) cmd.moveX = -Math.sign(dx);
      else cmd.moveX = Math.sin(world.tick * 0.04 + f.playerIndex) > 0 ? 1 : -1;

      if (dy < -1.8 && f.grounded && world.tick % 24 === 0) {
        cmd.jumpPressed = true;
        cmd.jumpHeld = true;
      }

      // Aim directly at target
      cmd.hasExplicitAim = true;
      cmd.aimX = tp.x;
      cmd.aimY = tp.y;

      // Shoot when lined up
      if (dist < 14.0 && world.tick % 14 === 0) {
        cmd.shootPressed = true;
        cmd.shootHeld = true;
      } else if (world.tick % 14 < 4) {
        cmd.shootHeld = true;
      }

      // Use signature ability periodically
      if (dist < 7.0 && f.abilityCooldown <= 0 && f.energy >= 1.5 && world.tick % 90 === 0) {
        cmd.specialPressed = true;
      }

      // Dash away if very low HP or falling
      if (p.y > world.arenaHeightM - 2.5 && f.dashCooldown <= 0 && f.energy >= 1.0) {
        cmd.dashPressed = true;
        cmd.moveX = Math.sign(centerX - p.x) || 1;
        cmd.moveY = -1;
      }
    }

    return cmd;
  }
}
