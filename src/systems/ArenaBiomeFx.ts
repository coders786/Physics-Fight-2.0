/**
 * Pillars 5 and 7 — bridge from an arena id to its interactive biome element flags.
 *
 * `UiText.formatBiomeFxCallout` is deliberately pure and knows nothing about arena
 * data (so it can be unit-tested with plain objects), while `ARENA_LAYOUTS` is the
 * single source of truth for which stage carries which element. This module is the
 * thin adapter between them, and it is what keeps the round-intro callout from
 * drifting out of sync with the stage that is actually loaded.
 */
import type { ArenaId } from '../types';
import { ARENA_LAYOUTS } from '../data/ArenaLayouts';
import type { BiomeFxFlags } from './UiText';

/** No interactive elements — the callout is omitted entirely for such a stage. */
const NONE: BiomeFxFlags = {};

export function biomeFxFlagsForArena(arenaId: ArenaId | undefined | null): BiomeFxFlags {
  if (!arenaId) return NONE;
  const layout = ARENA_LAYOUTS[arenaId];
  if (!layout) return NONE;
  return {
    zeroGPockets: layout.fx.zeroGPockets,
    magmaGeysers: layout.fx.magmaGeysers,
    seesawBridges: layout.fx.seesawBridges,
    chainAnvils: layout.fx.chainAnvils,
    breakableBridges: layout.fx.breakableBridges,
    runeJumpPads: layout.fx.runeJumpPads,
  };
}

/** Human-readable biome label for the same stage, e.g. `VOLCANIC / FORGE CORE`. */
export function biomeLabelForArena(arenaId: ArenaId | undefined | null): string {
  if (!arenaId) return '';
  const layout = ARENA_LAYOUTS[arenaId];
  return layout ? layout.biome.replace(/_/g, ' ').toUpperCase() : '';
}
