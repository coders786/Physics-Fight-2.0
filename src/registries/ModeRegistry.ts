export interface ModeDef {
  id: string;
  displayName: string;
  shortIcon: string;
  controllerId: string;
  minPlayers: number;
  maxPlayers: number;
  supportsBots: boolean;
  defaultRoundsToWin: number;
  suddenDeathSec: number;
  accentColor: string;
}

export const MODE_REGISTRY: Record<string, ModeDef> = {
  versus_duel: {
    id: 'versus_duel',
    displayName: 'Versus Duel / Brawl',
    shortIcon: 'VS',
    controllerId: 'mode_versus_duel',
    minPlayers: 2,
    maxPlayers: 4,
    supportsBots: true,
    defaultRoundsToWin: 3,
    suddenDeathSec: 55.0,
    accentColor: '#FF5E5B'
  },

  geo_gauntlet: {
    id: 'geo_gauntlet',
    displayName: 'Geo-Gauntlet',
    shortIcon: 'WAV',
    controllerId: 'mode_geo_gauntlet',
    minPlayers: 1,
    maxPlayers: 2,
    supportsBots: false,
    defaultRoundsToWin: 99,
    suddenDeathSec: 999,
    accentColor: '#3FE0D0'
  },

  titan_takedown: {
    id: 'titan_takedown',
    displayName: 'Titan Takedown',
    shortIcon: 'BSS',
    controllerId: 'mode_titan_takedown',
    minPlayers: 1,
    maxPlayers: 2,
    supportsBots: false,
    defaultRoundsToWin: 3,
    suddenDeathSec: 999,
    accentColor: '#FFB82E'
  },

  structure_derby: {
    id: 'structure_derby',
    displayName: 'Structure Derby',
    shortIcon: 'DRB',
    controllerId: 'mode_structure_derby',
    minPlayers: 2,
    maxPlayers: 4,
    supportsBots: true,
    defaultRoundsToWin: 3,
    suddenDeathSec: 75.0,
    accentColor: '#4E79FF'
  },

  king_of_crown: {
    id: 'king_of_crown',
    displayName: 'King of the Collapsing Crown',
    shortIcon: 'KNG',
    controllerId: 'mode_king_of_crown',
    minPlayers: 2,
    maxPlayers: 4,
    supportsBots: true,
    defaultRoundsToWin: 1,
    suddenDeathSec: 65.0,
    accentColor: '#FFD633'
  },

  arena_forge: {
    id: 'arena_forge',
    displayName: 'Arena Forge & Sandbox',
    shortIcon: 'FRG',
    controllerId: 'mode_arena_forge',
    minPlayers: 1,
    maxPlayers: 4,
    supportsBots: true,
    defaultRoundsToWin: 99,
    suddenDeathSec: 999,
    accentColor: '#2BE08E'
  }
};

export const MODE_LIST: ModeDef[] = Object.values(MODE_REGISTRY);

export type ModeId = string;
