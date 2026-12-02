/**
 * Pillars 3, 4, 6, 8 — pure biome art-kit descriptors.
 *
 * DOM-free on purpose: this module describes *what* a biome's support brackets,
 * deck surfaces, glow and landing dust look like, while `VectorPixelLayerArt` and
 * `ArenaBuilder` decide *how* to bake it into an offscreen canvas. Keeping the
 * parameters here means the audit suite can assert art rules (no spike silhouettes
 * on safe decks, one distinct kit per biome, material-matched dust) without a
 * canvas, a browser or a frame of rendering.
 */
import type { ArenaId } from '../types';
import type { BiomeKit } from '../data/ArenaLayouts';

/* -------------------------------------------------------------------------- */
/*  Support bracket geometry — the "fake spike" fix                            */
/* -------------------------------------------------------------------------- */

/**
 * Profile of the under-deck load-bearing capital.
 *
 * The reported defect (`▼ ▼ ▼` hanging under safe walkable platforms) came from the
 * shipped profile: a 112x36 trapezoid authored `moveTo(6,4) -> (w-6,4) -> (w-20,h-4)
 * -> (20,h-4)`, i.e. 100px wide at the top narrowing to 72px at the bottom. A
 * 14px-per-side taper over 36px of height reads unmistakably as a downward spike,
 * and it was mounted under *every* deck column in *every* arena — including the
 * three stages named in the report — while dealing no damage at all.
 *
 * The fix is structural, not cosmetic: sides are **vertical**, and the only inset is
 * a symmetric 45-degree corner chamfer. That still reads as a machined corbel
 * bracket (which is what it is) but can never be mistaken for a hazard.
 */
export interface BracketProfile {
  /** Horizontal inset of the top edge from the texture bounds, px. */
  topInset: number;
  /** Horizontal inset of the bottom edge, px. Equal to `topInset` for vertical sides. */
  bottomInset: number;
  /** 45-degree corner cut applied at the bottom corners, px. */
  chamfer: number;
  /** Texture size the profile is authored for. */
  width: number;
  height: number;
}

/**
 * The single spike-free bracket profile shared by all biomes.
 *
 * One profile rather than per-biome tapering, because taper *is* the spike
 * signal: if each biome got its own inset, one of them would eventually drift
 * back into a wedge. Biomes differ in colour, chamfer detailing and rivets,
 * never in silhouette.
 */
export const SAFE_BRACKET_PROFILE: BracketProfile = {
  topInset: 6,
  bottomInset: 6,
  chamfer: 9,
  width: 112,
  height: 36,
};

/** The shipped (defective) profile, kept so the regression test can pin the change. */
export const LEGACY_SPIKE_BRACKET_PROFILE: BracketProfile = {
  topInset: 6,
  bottomInset: 20,
  chamfer: 0,
  width: 112,
  height: 36,
};

/**
 * Maximum taper, in px per side, that still reads as a chamfer rather than a spike.
 * Anything beyond this over a 36px bracket is a wedge.
 */
export const MAX_SPIKE_FREE_TAPER_PX = 3;

/**
 * True when a bracket profile cannot be mistaken for a downward spike.
 *
 * Two conditions, both required:
 * 1. the sides are effectively vertical (`|bottomInset - topInset|` within the
 *    chamfer allowance), so the outline does not converge to a point;
 * 2. the bottom edge retains most of the top edge's width, so even with a chamfer
 *    the silhouette stays a block rather than a triangle.
 */
export function isSpikeFreeBracket(p: BracketProfile): boolean {
  const taper = Math.abs(p.bottomInset - p.topInset);
  if (taper > MAX_SPIKE_FREE_TAPER_PX) return false;
  const topW = Math.max(1, p.width - p.topInset * 2);
  const botW = p.width - p.bottomInset * 2 - p.chamfer * 2;
  return botW >= topW * 0.55;
}

/* -------------------------------------------------------------------------- */
/*  Biome kits                                                                 */
/* -------------------------------------------------------------------------- */

/** How a deck's top surface is treated, per biome. */
export type DeckSurfaceStyle =
  | 'brushed_titanium'
  | 'carved_basalt'
  | 'cast_iron'
  | 'cryo_crystal'
  | 'lacquered_timber'
  | 'carbon_fiber'
  | 'diamond_plate'
  | 'oak_plank'
  | 'crystal_glass';

/** Material-matched landing/skid dust (pillar 6). */
export interface LandingDustSpec {
  /** Two-tone dust colour, `[core, halo]`. */
  colors: [string, string];
  /** Mote count multiplier applied to the base burst. */
  density: number;
  /** True when the dust should read as sparks (hard, directional) rather than puff. */
  sparky: boolean;
}

export interface BiomeArtKit {
  id: BiomeKit;
  label: string;
  surface: DeckSurfaceStyle;
  /** Under-deck glow: thruster vents, magma veins, frost bloom, rune light. */
  underglow: {
    color: string;
    /** 0 disables the underglow entirely (no free emissive light in a biome). */
    intensity: number;
    /** `vents` = cyan grilles, `veins` = molten cracks, `bloom` = frost, `runes` = sigils. */
    kind: 'vents' | 'veins' | 'bloom' | 'runes' | 'none';
  };
  /** Rivet / bolt spacing along the deck edge, px. 0 disables rivets. */
  rivetSpacingPx: number;
  /** Edge filigree or hardlight rail colour drawn along the walkable top. */
  edgeTrim: string;
  /** Safety-chevron colour recessed into the corners (orbital/industrial only). */
  chevron: string | null;
  /** Landing and skid dust, material-matched. */
  dust: LandingDustSpec;
  /** Ambient mote field (pooled — see `GraphicsQuality`). */
  motes: {
    kind:
      | 'stardust'
      | 'sparkle'
      | 'spark'
      | 'ash'
      | 'ember'
      | 'snow'
      | 'petal'
      | 'bubble'
      | 'none';
    tint: number;
    density: number;
  };
  /** Background plane treatment: lower contrast and slightly desaturated. */
  atmosphere: {
    /** Multiplier on background-plane contrast; <1 flattens it behind gameplay. */
    contrast: number;
    /** 0..1 blend toward the horizon haze colour. */
    desaturation: number;
    /** Soft radial ambient glow behind the central combat deck. */
    ambientGlow: string;
    ambientGlowAlpha: number;
  };
}

const KITS: Record<BiomeKit, BiomeArtKit> = {
  orbital_station: {
    id: 'orbital_station',
    label: 'ORBITAL / SCI-FI STATION',
    surface: 'brushed_titanium',
    underglow: { color: '#48dbfb', intensity: 0.85, kind: 'vents' },
    rivetSpacingPx: 48,
    edgeTrim: '#9fb4d8',
    chevron: '#ffd32a',
    dust: { colors: ['#cfd8ea', '#7f8db0'], density: 1.0, sparky: true },
    motes: { kind: 'stardust', tint: 0x9fd8ff, density: 1.0 },
    atmosphere: {
      contrast: 0.72,
      desaturation: 0.34,
      ambientGlow: '#1b3a63',
      ambientGlowAlpha: 0.4,
    },
  },
  astral_colosseum: {
    id: 'astral_colosseum',
    label: 'ASTRAL / SKY COLOSSEUM',
    surface: 'carved_basalt',
    underglow: { color: '#a06bff', intensity: 0.7, kind: 'runes' },
    rivetSpacingPx: 0,
    edgeTrim: '#ffd32a',
    chevron: null,
    dust: { colors: ['#ffe6a8', '#8f7bd8'], density: 0.9, sparky: false },
    motes: { kind: 'sparkle', tint: 0xffd98a, density: 1.1 },
    atmosphere: {
      contrast: 0.66,
      desaturation: 0.4,
      ambientGlow: '#2a1c52',
      ambientGlowAlpha: 0.46,
    },
  },
  volcanic_forge: {
    id: 'volcanic_forge',
    label: 'VOLCANIC / FORGE CORE',
    surface: 'cast_iron',
    underglow: { color: '#ff6e20', intensity: 0.95, kind: 'veins' },
    rivetSpacingPx: 40,
    edgeTrim: '#ff9f43',
    chevron: null,
    dust: { colors: ['#ff8c42', '#5a2b1c'], density: 1.15, sparky: true },
    motes: { kind: 'ember', tint: 0xff8040, density: 1.25 },
    atmosphere: {
      contrast: 0.74,
      desaturation: 0.24,
      ambientGlow: '#4a1408',
      ambientGlowAlpha: 0.5,
    },
  },
  glacier_cryo: {
    id: 'glacier_cryo',
    label: 'GLACIER / ICE',
    surface: 'cryo_crystal',
    underglow: { color: '#8ef0ff', intensity: 0.6, kind: 'bloom' },
    rivetSpacingPx: 0,
    edgeTrim: '#d8fbff',
    chevron: null,
    dust: { colors: ['#eafcff', '#8fc6e8'], density: 0.85, sparky: false },
    motes: { kind: 'snow', tint: 0xd8f6ff, density: 1.0 },
    atmosphere: {
      contrast: 0.64,
      desaturation: 0.44,
      ambientGlow: '#16324a',
      ambientGlowAlpha: 0.42,
    },
  },
  dojo_temple: {
    id: 'dojo_temple',
    label: 'DOJO / TEMPLE',
    surface: 'lacquered_timber',
    underglow: { color: '#ff6b81', intensity: 0.4, kind: 'none' },
    rivetSpacingPx: 0,
    edgeTrim: '#ffd32a',
    chevron: null,
    dust: { colors: ['#e8c896', '#7a4a2a'], density: 0.8, sparky: false },
    motes: { kind: 'petal', tint: 0xffb8d0, density: 0.9 },
    atmosphere: {
      contrast: 0.7,
      desaturation: 0.3,
      ambientGlow: '#3a1c2a',
      ambientGlowAlpha: 0.38,
    },
  },
  cyber_neon: {
    id: 'cyber_neon',
    label: 'CYBER / NEON',
    surface: 'carbon_fiber',
    underglow: { color: '#00ffc8', intensity: 0.9, kind: 'vents' },
    rivetSpacingPx: 0,
    edgeTrim: '#00ffc8',
    chevron: '#ff2e88',
    dust: { colors: ['#9dfff0', '#2b6f7a'], density: 1.05, sparky: true },
    motes: { kind: 'spark', tint: 0x6dfff0, density: 1.1 },
    atmosphere: {
      contrast: 0.78,
      desaturation: 0.18,
      ambientGlow: '#0d2b3a',
      ambientGlowAlpha: 0.44,
    },
  },
  toxic_industrial: {
    id: 'toxic_industrial',
    label: 'TOXIC / INDUSTRIAL',
    surface: 'diamond_plate',
    underglow: { color: '#9dff4d', intensity: 0.55, kind: 'vents' },
    rivetSpacingPx: 36,
    edgeTrim: '#ffd32a',
    chevron: '#ffd32a',
    dust: { colors: ['#b9c4a8', '#4d5540'], density: 1.1, sparky: true },
    motes: { kind: 'ash', tint: 0xb6d08a, density: 1.15 },
    atmosphere: {
      contrast: 0.7,
      desaturation: 0.36,
      ambientGlow: '#1d2a14',
      ambientGlowAlpha: 0.4,
    },
  },
  crystal_glass: {
    id: 'crystal_glass',
    label: 'CRYSTAL / GLASS SPIRE',
    surface: 'crystal_glass',
    underglow: { color: '#bfe9ff', intensity: 0.5, kind: 'bloom' },
    rivetSpacingPx: 0,
    edgeTrim: '#eaf7ff',
    chevron: null,
    dust: { colors: ['#eaf7ff', '#7fa8c8'], density: 0.8, sparky: false },
    motes: { kind: 'sparkle', tint: 0xcfeeff, density: 0.85 },
    atmosphere: {
      contrast: 0.62,
      desaturation: 0.46,
      ambientGlow: '#1a2c44',
      ambientGlowAlpha: 0.4,
    },
  },
  harbor_timber: {
    id: 'harbor_timber',
    label: 'HARBOR / SHIP TIMBER',
    surface: 'oak_plank',
    underglow: { color: '#ffd32a', intensity: 0.35, kind: 'none' },
    rivetSpacingPx: 52,
    edgeTrim: '#ffd32a',
    chevron: null,
    dust: { colors: ['#e0b878', '#6b4423'], density: 0.85, sparky: false },
    motes: { kind: 'bubble', tint: 0xbfe4ff, density: 0.9 },
    atmosphere: {
      contrast: 0.72,
      desaturation: 0.28,
      ambientGlow: '#2a2416',
      ambientGlowAlpha: 0.36,
    },
  },
};

/** Every biome kit, for fleet-wide assertions. */
export const BIOME_KIT_LIST: BiomeArtKit[] = Object.values(KITS);

export function biomeKit(kit: BiomeKit): BiomeArtKit {
  return KITS[kit] ?? KITS.orbital_station;
}

/** Arena -> biome kit. Mirrors `ARENA_LAYOUTS[arenaId].biome`. */
const ARENA_BIOME: Record<ArenaId, BiomeKit> = {
  flat_dojo: 'dojo_temple',
  lava_pit: 'volcanic_forge',
  ocean_boat: 'harbor_timber',
  glass_bridge: 'crystal_glass',
  ricochet_cage: 'orbital_station',
  box_warehouse: 'toxic_industrial',
  sky_shrine: 'astral_colosseum',
  boss_citadel: 'volcanic_forge',
  enclosed_sky: 'astral_colosseum',
  floating_isles: 'astral_colosseum',
  clockwork_spire: 'toxic_industrial',
  ancient_ruins: 'dojo_temple',
  moon_bay: 'orbital_station',
  solar_flare: 'volcanic_forge',
  void_station: 'orbital_station',
  earth_core: 'volcanic_forge',
  frost_peak: 'glacier_cryo',
  highway: 'cyber_neon',
};

export function biomeKitForArena(arenaId: ArenaId): BiomeArtKit {
  return biomeKit(ARENA_BIOME[arenaId] ?? 'orbital_station');
}

export function biomeIdForArena(arenaId: ArenaId): BiomeKit {
  return ARENA_BIOME[arenaId] ?? 'orbital_station';
}

/**
 * Arenas that must carry ZERO spike-like decoration on safe decks, named
 * explicitly in the report: Void Station, Astral Vault, Earth Core Mantle.
 */
export const SPIKE_FREE_MANDATED_ARENAS: ArenaId[] = [
  'void_station',
  'enclosed_sky',
  'earth_core',
];

/**
 * Real damaging hazards are the ONLY things allowed a jagged silhouette, and they
 * must glow crimson/amber so a player can tell "lethal" from "structural" at a
 * glance, at any zoom, in any biome.
 */
export const HAZARD_SPIKE_COLORS = {
  lava: '#ff2e2e',
  abyss: '#ff6e20',
  ocean: '#ff9f43',
  none: '#ff6e20',
} as const;
