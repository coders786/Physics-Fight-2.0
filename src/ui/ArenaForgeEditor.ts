import type { ArenaBlockDef, ArenaSpec } from '../registries/ArenaRegistry';
import type { MaterialId } from '../registries/MaterialRegistry';
import type { BiomeId } from '../registries/PostFXRegistry';

export const FORGE_STORAGE_KEY = 'physics_fight_v3_custom_arena';

export class ArenaForgeEditor {
  public activeMaterial: MaterialId = 'pine_wood';
  public blockWidth = 2.0;
  public blockHeight = 0.6;
  public isStatic = true;
  public spec: ArenaSpec;

  constructor() {
    this.spec = this.loadSaved() ?? this.createBlankArena();
  }

  public createBlankArena(): ArenaSpec {
    return {
      id: 'custom_forge',
      displayName: 'Custom Forge Arena',
      biomeId: 'sky_cyan',
      widthM: 32,
      heightM: 18,
      gravityY: 24,
      killY: 21,
      hasSideWalls: true,
      spawnPoints: [
        [8.0, 13.5],
        [24.0, 13.5],
        [12.0, 9.5],
        [20.0, 9.5]
      ],
      blocks: [
        { x: 16, y: 15.8, width: 22, height: 1.0, materialId: 'steel_girder', isStatic: true },
        { x: 12, y: 13.5, width: 2.0, height: 2.8, materialId: 'pine_wood', isStatic: false },
        { x: 20, y: 13.5, width: 2.0, height: 2.8, materialId: 'tempered_glass', isStatic: false },
        { x: 16, y: 11.7, width: 9.5, height: 0.6, materialId: 'pine_wood', isStatic: false }
      ],
      joints: [],
      fluids: [],
      winds: [],
      props: [],
      pedestals: [{ weaponId: 'p9_pistol', x: 16, y: 10.8 }]
    };
  }

  public addBlockAtWorld(wx: number, wy: number): void {
    const snapX = Math.round(wx * 2) / 2;
    const snapY = Math.round(wy * 2) / 2;
    const block: ArenaBlockDef = {
      x: snapX,
      y: snapY,
      width: this.blockWidth,
      height: this.blockHeight,
      materialId: this.activeMaterial,
      isStatic: this.isStatic
    };
    this.spec.blocks.push(block);
    this.save();
  }

  public removeNearestBlock(wx: number, wy: number): boolean {
    let bestIdx = -1;
    let bestD = 1.6;
    for (let i = 0; i < this.spec.blocks.length; i++) {
      const b = this.spec.blocks[i];
      const d = Math.hypot(b.x - wx, b.y - wy);
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      this.spec.blocks.splice(bestIdx, 1);
      this.save();
      return true;
    }
    return false;
  }

  public setBiome(biome: BiomeId): void {
    this.spec.biomeId = biome;
    this.save();
  }

  public exportJSON(): string {
    return JSON.stringify(this.spec, null, 2);
  }

  public importJSON(raw: string): boolean {
    try {
      const parsed = JSON.parse(raw) as Partial<ArenaSpec>;
      if (!parsed || !Array.isArray(parsed.blocks) || !Array.isArray(parsed.spawnPoints)) {
        return false;
      }
      const base = this.createBlankArena();
      this.spec = {
        ...base,
        ...parsed,
        blocks: parsed.blocks,
        spawnPoints: parsed.spawnPoints,
        joints: parsed.joints ?? [],
        fluids: parsed.fluids ?? [],
        winds: parsed.winds ?? [],
        props: parsed.props ?? [],
        pedestals: parsed.pedestals ?? []
      };
      this.save();
      return true;
    } catch {
      return false;
    }
  }

  public save(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(FORGE_STORAGE_KEY, JSON.stringify(this.spec));
      }
    } catch {
      // ignore storage failure
    }
  }

  public loadSaved(): ArenaSpec | null {
    try {
      if (typeof localStorage === 'undefined') return null;
      const raw = localStorage.getItem(FORGE_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<ArenaSpec>;
      if (!parsed || !Array.isArray(parsed.blocks) || !Array.isArray(parsed.spawnPoints)) {
        return null;
      }
      const base = this.createBlankArena();
      return {
        ...base,
        ...parsed,
        blocks: parsed.blocks,
        spawnPoints: parsed.spawnPoints,
        joints: parsed.joints ?? [],
        fluids: parsed.fluids ?? [],
        winds: parsed.winds ?? [],
        props: parsed.props ?? [],
        pedestals: parsed.pedestals ?? []
      };
    } catch {
      return null;
    }
  }
}
