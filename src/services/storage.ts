import { SaveData } from '../types';

const STORAGE_KEY = 'physics_fight_2_save_v1';

const STARTER_SHAPES: SaveData['unlockedShapes'] = [
  'square',
  'anvil',
  'triangle',
  'crescent',
  'circle',
  'slime',
  'hexagon',
  'cog',
];

const STARTER_SKINS: SaveData['unlockedSkins'] = [
  'solid',
  'tiger_stripes',
  'cyber_circuit',
  'checker_racer',
  'hazard_stripes',
  'halftone_comic',
  'damascus_steel',
];

const STARTER_AURAS: SaveData['unlockedAuras'] = [
  'none',
  'ember_flame',
  'frost_snow',
  'crimson_oni',
  'ki_supernova',
  'seraph_wings',
];

const STARTER_EYES: SaveData['unlockedEyes'] = [
  'anime',
  'western',
  'eastern',
  'southern',
  'sleepy_zen',
  'sharingan_tomoe',
];

const STARTER_HANDS: SaveData['unlockedHands'] = [
  'toon_glove',
  'anime_wrap',
  'crab_pincer',
  'damascus_gauntlet',
];

const STARTER_HATS: SaveData['unlockedHats'] = [
  'none',
  'headband',
  'straw_hat',
  'chef_toque',
  'leather_aviator',
  'pixel_knight',
  'vector_visor',
  'valkyrie_wings',
];

const DEFAULT_SAVE: SaveData = {
  coins: 260,
  unlockedShapes: [...STARTER_SHAPES],
  unlockedSkins: [...STARTER_SKINS],
  unlockedAuras: [...STARTER_AURAS],
  unlockedEyes: [...STARTER_EYES],
  unlockedHands: [...STARTER_HANDS],
  unlockedHats: [...STARTER_HATS],
  p1Loadout: {
    shape: 'square',
    colorHex: 0xff4757,
    accentColorHex: 0xffbe0b,
    skin: 'tiger_stripes',
    aura: 'ember_flame',
    eyeStyle: 'anime',
    handStyle: 'toon_glove',
    hat: 'headband',
  },
  p2Loadout: {
    shape: 'circle',
    colorHex: 0x1e90ff,
    accentColorHex: 0x74f2ff,
    skin: 'cyber_circuit',
    aura: 'frost_snow',
    eyeStyle: 'western',
    handStyle: 'anime_wrap',
    hat: 'none',
  },
  p3Loadout: {
    shape: 'triangle',
    colorHex: 0xffbe0b,
    accentColorHex: 0xff7f50,
    skin: 'hazard_stripes',
    aura: 'ember_flame',
    eyeStyle: 'eastern',
    handStyle: 'toon_glove',
    hat: 'chef_toque',
  },
  p4Loadout: {
    shape: 'slime',
    colorHex: 0x2ed573,
    accentColorHex: 0xa3ff12,
    skin: 'checker_racer',
    aura: 'frost_snow',
    eyeStyle: 'southern',
    handStyle: 'crab_pincer',
    hat: 'headband',
  },
  soundOn: true,
  musicOn: true,
  touchControlsMode: 'auto',
  p2KeyboardLayout: 'auto',
  matchesPlayed: 0,
  bossesDefeated: 0,
};

class StorageService {
  private data: SaveData;

  constructor() {
    this.data = this.load();
  }

  private load(): SaveData {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(DEFAULT_SAVE);
      const parsed = JSON.parse(raw);
      const mergedShapes = Array.from(
        new Set([...STARTER_SHAPES, ...(parsed.unlockedShapes || [])])
      );
      const mergedSkins = Array.from(
        new Set([...STARTER_SKINS, ...(parsed.unlockedSkins || [])])
      );
      const mergedAuras = Array.from(
        new Set([...STARTER_AURAS, ...(parsed.unlockedAuras || [])])
      );
      const mergedEyes = Array.from(
        new Set([...STARTER_EYES, ...(parsed.unlockedEyes || [])])
      );
      const mergedHands = Array.from(
        new Set([...STARTER_HANDS, ...(parsed.unlockedHands || [])])
      );
      const mergedHats = Array.from(
        new Set([...STARTER_HATS, ...(parsed.unlockedHats || [])])
      );
      return {
        ...structuredClone(DEFAULT_SAVE),
        ...parsed,
        unlockedShapes: mergedShapes,
        unlockedSkins: mergedSkins,
        unlockedAuras: mergedAuras,
        unlockedEyes: mergedEyes,
        unlockedHands: mergedHands,
        unlockedHats: mergedHats,
        p1Loadout: { ...DEFAULT_SAVE.p1Loadout, ...(parsed.p1Loadout || {}) },
        p2Loadout: { ...DEFAULT_SAVE.p2Loadout, ...(parsed.p2Loadout || {}) },
      };
    } catch {
      return structuredClone(DEFAULT_SAVE);
    }
  }

  save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore storage quota / private mode issues
    }
  }

  get(): SaveData {
    return this.data;
  }

  addCoins(amount: number): number {
    this.data.coins = Math.max(0, Math.floor(this.data.coins + amount));
    this.save();
    return this.data.coins;
  }

  spendCoins(cost: number): boolean {
    if (this.data.coins < cost) return false;
    this.data.coins -= cost;
    this.save();
    return true;
  }
}

export const storage = new StorageService();
