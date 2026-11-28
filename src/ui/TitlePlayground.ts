import type { SimulationWorld } from '../core/SimulationWorld';
import { TITLE_PLAYGROUND_ARENA } from '../registries/ArenaRegistry';

export function bootTitlePlayground(world: SimulationWorld): void {
  world.startMatch(TITLE_PLAYGROUND_ARENA, 'versus_duel', [
    { playerIndex: 0, shapeId: 'hex_cube', isBot: false, teamId: 0, weaponId: 'matter_staff' },
    { playerIndex: 1, shapeId: 'orb_sphere', isBot: true, teamId: 1, weaponId: 'p9_pistol' }
  ]);

  // Give P1 an endless Matter Staff on the Title Playground
  for (const ent of world.entities.entities.values()) {
    if (ent.fighter && ent.fighter.playerIndex === 0) {
      const slot = ent.fighter.weapons[0];
      slot.weaponId = 'matter_staff';
      slot.ammo = -1;
      slot.maxAmmo = -1;
    }
  }
}
