/**
 * GENERATED FILE — do not hand-edit.
 *
 * Frozen, audit-verified geometry corrections for all 18 arenas (pillars 1 and 3).
 *
 * Regenerated over the spacious grammar rebuild: every entry was produced by
 * running `repairLayout` (`src/systems/ArenaRepairs.ts`) over the authored
 * `src/data/ArenaLayouts.ts` tuples, then re-auditing with `src/systems/ArenaAudit.ts`.
 * Corrections are keyed by the **authored** platform arguments and anchor
 * coordinate, so `ArenaBuilder` applies them with an O(1) lookup at build time.
 *
 * Two kinds of repair are baked in:
 *
 * 1. `platformY` — raises a deck that sat too close under another deck or too
 *    low over a hazard. Walls and shell blocks are never moved.
 * 2. `anchors` — pushes a fighter spawn or weapon drop out of the HUD danger
 *    band, inside the outer wall inset, out of the hazard and out of solids.
 *
 * Coverage: 0 deck corrections and 0 anchor corrections across 18 arenas.
 *
 *   flat_dojo         0 decks, 0 anchors
 *   lava_pit          0 decks, 0 anchors
 *   ocean_boat        0 decks, 0 anchors
 *   glass_bridge      0 decks, 0 anchors
 *   ricochet_cage     0 decks, 0 anchors
 *   box_warehouse     0 decks, 0 anchors
 *   sky_shrine        0 decks, 0 anchors
 *   boss_citadel      0 decks, 0 anchors
 *   enclosed_sky      0 decks, 0 anchors
 *   floating_isles    0 decks, 0 anchors
 *   clockwork_spire   0 decks, 0 anchors
 *   ancient_ruins     0 decks, 0 anchors
 *   moon_bay          0 decks, 0 anchors
 *   solar_flare       0 decks, 0 anchors
 *   void_station      0 decks, 0 anchors
 *   earth_core        0 decks, 0 anchors
 *   frost_peak        0 decks, 0 anchors
 *   highway           0 decks, 0 anchors
 */
import type { ArenaId } from '../types';

/** Authored `"x,y,w,h"` -> corrected centre Y. Absent key means "unchanged". */
export const PLATFORM_Y_CORRECTIONS: Record<ArenaId, Record<string, number>> = {
  flat_dojo: {
  },
  lava_pit: {
  },
  ocean_boat: {
  },
  glass_bridge: {
  },
  ricochet_cage: {
  },
  box_warehouse: {
  },
  sky_shrine: {
  },
  boss_citadel: {
  },
  enclosed_sky: {
  },
  floating_isles: {
  },
  clockwork_spire: {
  },
  ancient_ruins: {
  },
  moon_bay: {
  },
  solar_flare: {
  },
  void_station: {
  },
  earth_core: {
  },
  frost_peak: {
  },
  highway: {
  },
};

/** Authored `"x,y"` -> corrected anchor. Absent key means "unchanged". */
export const ANCHOR_CORRECTIONS: Record<ArenaId, Record<string, [number, number]>> = {
  flat_dojo: {
  },
  lava_pit: {
  },
  ocean_boat: {
  },
  glass_bridge: {
  },
  ricochet_cage: {
  },
  box_warehouse: {
  },
  sky_shrine: {
  },
  boss_citadel: {
  },
  enclosed_sky: {
  },
  floating_isles: {
  },
  clockwork_spire: {
  },
  ancient_ruins: {
  },
  moon_bay: {
  },
  solar_flare: {
  },
  void_station: {
  },
  earth_core: {
  },
  frost_peak: {
  },
  highway: {
  },
};

export const PLATFORM_CORRECTION_COUNT = 0;
export const ANCHOR_CORRECTION_COUNT = 0;
