/**
 * Pure, DOM-free layout data for all 18 arenas (pillars 1, 3, 4, 5).
 *
 * THE GEOMETRY SOURCE OF TRUTH since the geometry/dressing split: `ArenaBuilder`
 * no longer carries per-arena platform literals — it runs one generic loop over
 * `platforms` before its switch, and each case keeps only dressing plus the
 * handful of calls whose arguments are computed from mode/bounds variables.
 * The tuples were transpiled 1:1 from the shipped `addPlatform(x, y, w, h, ...)`
 * call sites — same values, same source order — so this table describes the
 * stages that actually ship rather than an idealised redraw, which is what makes
 * the arena audit suite meaningful.
 *
 * 23 in-switch calls use computed arguments (mode-conditional widths, vault
 * bounds, sea/sky wing offsets) and are therefore NOT in this table;
 * `platformsSkipped` records the count per arena so the audit suite can state
 * its own coverage honestly instead of silently claiming completeness.
 *
 * Coordinates are world px, y-down. `[x, y, w, h, angleRad, destructible, ...]`
 * — see `PlatformTuple` for the optional colour/mode/restitution tail.
 */
import type { ArenaId } from '../types';

/**
 * One walkable ledge, transpiled 1:1 from the legacy `addPlatform` call sites so the
 * geometry/dressing split changed nothing about what gets built: same arguments, same
 * source order (one-way category bits and destructible registration are order-
 * sensitive). The optional tail carries what the call sites carried per platform:
 * deck fill, trim colour, which player-count mode the ledge belongs to, restitution,
 * and last the declarative `kind`. Mode-tagged ledges stay IN `platforms` rather than in
 * a side array because the bounds derivation, the frozen correction table and the audit
 * all read the table mode-blindly, and splitting them out would silently change what
 * those three compute.
 */
export type PlatformTuple = [
  x: number,
  y: number,
  w: number,
  h: number,
  angleRad: number,
  destructible: boolean,
  fillHex?: number,
  trimHex?: number,
  mode?: 'both' | '2p' | '4p',
  restitution?: number,
  kind?: PlatformKind
];

export type BiomeKit =
  | 'orbital_station'
  | 'astral_colosseum'
  | 'volcanic_forge'
  | 'glacier_cryo'
  | 'dojo_temple'
  | 'cyber_neon'
  | 'toxic_industrial'
  | 'crystal_glass'
  | 'harbor_timber';

export interface BlastZoneSpec {
  /** Open arenas ring-out; enclosed arenas bounce off armored walls. */
  mode: 'open' | 'armored';
  top: boolean;
  left: boolean;
  right: boolean;
  bottom: boolean;
  /**
   * True when the TOP zone only KOs a fighter already in hitstun/launch, so a
   * high vertical aerial combo cannot accidentally self-KO the attacker.
   */
  topRequiresLaunch: boolean;
}

/* -------------------------------------------------------------------------- */
/*  Platform primitives                                                        */
/*                                                                             */
/*  The brief's ASCII legend names nine kinds of walkable geometry. Only four are      */
/*  real in the engine today, and saying so in the type is the point: a kind that      */
/*  has no builder support yet is a Phase C work item, not something a layout can      */
/*  quietly declare and have ignored.                                                  */
/* -------------------------------------------------------------------------- */

/**
 * What a platform tuple IS, as opposed to where it sits.
 *
 * - `solid`      `========` thick deck. The default, and what every shipped tuple is.
 * - `oneWay`     `--------` drop-through catwalk. Engine support landed in Phase C1
 *                (`OneWayPlatforms`): own collision category, down+jump to drop.
 * - `breakable`  `~~~~~~~~` 3 heavy hits, reforms in 11s. Ships today via the tuple's
 *                `destructible` slot; this kind is the declarative form of it.
 * - `moving`     `<======>` rail/shuttle with a visible track. Ships via
 *                `addMovingPlatform`.
 * - `sloped`     `/------\` curved walkable roof whose normal guides sliding fighters.
 *                Partially real: `slopeAngle` is clamped to +/-0.55 rad and the deck
 *                push gate rejects |angle| >= 0.2, so slopes exist but are not yet
 *                walkable-with-guided-normals.
 * - `seesaw`     `/======\` tilting plank, +/-22 degrees. Real, but placed by
 *                `StagePlacement.planStagePhysics` rather than declared per tuple.
 * - `chainSwing` `|CHAIN|` chain-suspended deck. Real, same placement caveat.
 * - `conveyor`   horizontal mag-rail belt. NOT IMPLEMENTED (archetype D).
 * - `hardlightToggle` telegraphed fade-in/out wing. NOT IMPLEMENTED (archetype D).
 */
export type PlatformKind =
  | 'solid'
  | 'oneWay'
  | 'breakable'
  | 'moving'
  | 'sloped'
  | 'seesaw'
  | 'chainSwing'
  | 'conveyor'
  | 'hardlightToggle';

export const PLATFORM_KINDS: readonly PlatformKind[] = [
  'solid',
  'oneWay',
  'breakable',
  'moving',
  'sloped',
  'seesaw',
  'chainSwing',
  'conveyor',
  'hardlightToggle',
];

/**
 * Kinds with no engine support yet. A layout may not declare one until its builder
 * path exists; `tests/arenaBlueprintValidator.test.ts` enforces this fleet-wide, so
 * the list is a worklist that shrinks rather than a permanent carve-out.
 */
export const UNIMPLEMENTED_PLATFORM_KINDS: readonly PlatformKind[] = [
  'conveyor',
  'hardlightToggle',
];

/* -------------------------------------------------------------------------- */
/*  Art direction                                                              */
/* -------------------------------------------------------------------------- */

/**
 * The brief's art-direction presets.
 *
 * Eight come from the brief (three showcase blueprints plus five archetypes) and two
 * are kept from the shipped set — `crystal_glass` for glass_bridge and `harbor_timber`
 * for ocean_boat — because both are distinctive and neither brief preset covers them.
 * Ten styles over 18 stages, with no style owning more than three.
 *
 * This is the TARGET look. `biome` below is the kit the stage renders with TODAY, and
 * the two deliberately disagree on 15 of 18 stages until Phase D/E rebuilds the kits.
 * Nothing is renamed here: `biome` feeds `biomeKitForArena`, the round banner in
 * `ArenaBiomeFx` and the audit display name, so collapsing the two would break all
 * three at once for no gain. `tests/arenaBlueprintValidator.test.ts` records the
 * per-arena gap as the art migration worklist.
 */
export type ArtStyle =
  | 'orbital_nasa'
  | 'astral_gilded'
  | 'volcanic_forge'
  | 'cyber_noir'
  | 'ukiyo_dojo'
  | 'arctic_ice'
  | 'industrial_steel'
  | 'championship_dome'
  | 'crystal_glass'
  | 'harbor_timber';

export const ART_STYLES: readonly ArtStyle[] = [
  'orbital_nasa',
  'astral_gilded',
  'volcanic_forge',
  'cyber_noir',
  'ukiyo_dojo',
  'arctic_ice',
  'industrial_steel',
  'championship_dome',
  'crystal_glass',
  'harbor_timber',
];

export interface ArenaLayoutSpec {
  id: ArenaId;
  biome: BiomeKit;
  /**
   * Target art direction from the brief. See `ArtStyle` for why this coexists with
   * `biome` instead of replacing it.
   */
  artStyle: ArtStyle;
  enclosed: boolean;
  hazardY: number | null;
  hazardType: 'lava' | 'ocean' | 'abyss' | 'none';
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  blast: BlastZoneSpec;
  /**
   * `[x, y, w, h, angleRad, destructible, fillHex?, trimHex?, mode?, restitution?,
   * kind?]` — see `PlatformTuple`. The geometry/dressing split grew the tuple with
   * the per-platform colours and restitution the legacy call sites passed inline, so
   * `ArenaBuilder`'s generic loop rebuilds each ledge byte-identically. Growing the
   * tuple was the deliberate choice over migrating to objects: objects would touch
   * all four positional consumers (`ArenaAudit`, `ArenaRepairs`, `StagePlacement`,
   * the generated `ArenaCorrections`) and the 185-entry correction table at once.
   */
  platforms: PlatformTuple[];
  /** In-switch `addPlatform` calls with computed args, excluded above. */
  platformsSkipped: number;
  spawns: [number, number][];
  weaponSpawns: [number, number][];
  /** Biome physics elements this stage carries (pillar 5). */
  fx: {
    zeroGPockets: boolean;
    magmaGeysers: boolean;
    seesawBridges: boolean;
    chainAnvils: boolean;
    breakableBridges: boolean;
    runeJumpPads: boolean;
  };
}

const FLAT_DOJO: ArenaLayoutSpec = {
  id: 'flat_dojo',
  biome: 'dojo_temple',
  artStyle: 'ukiyo_dojo',
  enclosed: false,
  hazardY: 985,
  hazardType: 'abyss',
  bounds: { minX: -460, maxX: 3060, minY: -170, maxY: 1240 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [-80, 616, 440, 44, 0, false, 0x422133, 0xff9f43, '4p'],
    [2680, 616, 440, 44, 0, false, 0x422133, 0xff9f43, '4p'],
    [380, 504, 360, 28, 0, false, 0x4a2438, 0xffd32a, '4p'],
    [2220, 504, 360, 28, 0, false, 0x4a2438, 0xffd32a, '4p'],
    [130, 622, 420, 42, 0, false, 0x422133, 0xff9f43, '2p'],
    [2470, 622, 420, 42, 0, false, 0x422133, 0xff9f43, '2p'],
    [500, 508, 320, 26, 0, false, 0x4a2438, 0xffd32a, '2p'],
    [2100, 508, 320, 26, 0, false, 0x4a2438, 0xffd32a, '2p'],
    [900, 556, 380, 26, 0, false, 0x4a2438, 0xff9f43],
    [1700, 556, 380, 26, 0, false, 0x4a2438, 0xff9f43],
    [1300, 432, 460, 28, 0, false, 0x592941, 0xffd32a],
    [1300, 304, 340, 24, 0, false, 0x632d48, 0x74f2ff],
    [500, 180, 300, 24, 0, false, 0x592941, 0xffd32a],
    [2100, 180, 300, 24, 0, false, 0x592941, 0xffd32a],
    [700, 100, 240, 20, 0, false, 0x632d48, 0x74f2ff],
    [1900, 100, 240, 20, 0, false, 0x632d48, 0x74f2ff],
    [1300, 60, 200, 16, 0, false, 0x592941, 0xffd32a],
    [400, 800, 280, 24, 0, false, 0x4a2438, 0xff9f43],
    [2200, 800, 280, 24, 0, false, 0x4a2438, 0xff9f43],
    [700, 880, 220, 20, 0, false, 0x592941, 0xffd32a],
    [1900, 880, 220, 20, 0, false, 0x592941, 0xffd32a],
    [200, 720, 200, 20, 0, false, 0x4a2438, 0xff9f43],
    [2560, 720, 200, 20, 0, false, 0x4a2438, 0xff9f43],
    [1300, 780, 240, 20, 0, false, 0x592941, 0xffd32a],
    [260, 400, 180, 18, 0, false, 0x592941, 0xffd32a],
    [2420, 400, 180, 18, 0, false, 0x592941, 0xffd32a],
  ],
  platformsSkipped: 1,
  spawns: [[840, 608], [1760, 608], [900, 504], [1700, 504], [500, 180], [2100, 180]],
  weaponSpawns: [[500, 462], [900, 510], [1300, 386], [1700, 510], [2100, 462], [500, 140], [2100, 140], [700, 840]],
  fx: {
    zeroGPockets: false,
    magmaGeysers: false,
    seesawBridges: false,
    chainAnvils: false,
    breakableBridges: false,
    runeJumpPads: false,
  },
};

const LAVA_PIT: ArenaLayoutSpec = {
  id: 'lava_pit',
  biome: 'volcanic_forge',
  artStyle: 'volcanic_forge',
  enclosed: false,
  hazardY: 945,
  hazardType: 'lava',
  bounds: { minX: -140, maxX: 2690, minY: -140, maxY: 1200 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [810, 684, 760, 54, 0, false, 0x2f1829, 0xff5e00],
    [1790, 684, 760, 54, 0, false, 0x2f1829, 0xff5e00],
    [1300, 556, 520, 28, 0, true, 0x4a2233, 0xffbe0b],
    [680, 432, 360, 26, 0, false, 0x3b1e2e, 0xff9f1a],
    [1920, 432, 360, 26, 0, false, 0x3b1e2e, 0xff9f1a],
    [1300, 308, 380, 24, 0, false, 0x3b1e2e, 0xff5e00],
    [300, 120, 280, 24, 0, false, 0x4a2233, 0xffbe0b],
    [2300, 120, 280, 24, 0, false, 0x4a2233, 0xffbe0b],
    [500, 200, 220, 20, 0, false, 0x3b1e2e, 0xff5e00],
    [2100, 200, 220, 20, 0, false, 0x3b1e2e, 0xff5e00],
    [1300, 140, 240, 18, 0, false, 0x4a2233, 0xffd32a],
    [400, 820, 260, 24, 0, false, 0x2f1829, 0xff7f50],
    [2200, 820, 260, 24, 0, false, 0x2f1829, 0xff7f50],
    [700, 900, 200, 18, 0, false, 0x3b1e2e, 0xff9f1a],
    [1900, 900, 200, 18, 0, false, 0x3b1e2e, 0xff9f1a],
    [100, 500, 160, 18, 0, false, 0x2f1829, 0xff7f50],
    [2440, 500, 160, 18, 0, false, 0x2f1829, 0xff7f50],
    [100, 660, 140, 16, 0, false, 0x3b1e2e, 0xff9f1a],
    [2460, 660, 140, 16, 0, false, 0x3b1e2e, 0xff9f1a],
  ],
  platformsSkipped: 2,
  spawns: [[800, 608], [1800, 608], [680, 380], [1920, 380], [300, 120], [2300, 120]],
  weaponSpawns: [[680, 386], [1300, 510], [1920, 386], [300, 80], [2300, 80], [700, 860]],
  fx: {
    zeroGPockets: false,
    magmaGeysers: true,
    seesawBridges: false,
    chainAnvils: true,
    breakableBridges: false,
    runeJumpPads: false,
  },
};

const OCEAN_BOAT: ArenaLayoutSpec = {
  id: 'ocean_boat',
  biome: 'harbor_timber',
  artStyle: 'harbor_timber',
  enclosed: false,
  hazardY: 950,
  hazardType: 'ocean',
  bounds: { minX: -180, maxX: 2790, minY: 90, maxY: 1200 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [410, 668, 400, 48, 0, false, 0x1e4a6e, 0x00d2d3],
    [2190, 668, 400, 48, 0, false, 0x1e4a6e, 0x00d2d3],
    [410, 512, 290, 24, 0, false, 0x24557d, 0xffd32a],
    [2190, 512, 290, 24, 0, false, 0x24557d, 0xffd32a],
    [350, 380, 200, 24, 0, false, 0x1a3f5e, 0x74f2ff],
    [2250, 380, 200, 24, 0, false, 0x1a3f5e, 0x74f2ff],
    [1300, 320, 300, 24, 0, false, 0x24557d, 0xffd32a],
    [350, 760, 240, 24, 0, false, 0x1a3f5e, 0x00d2d3],
    [2250, 760, 240, 24, 0, false, 0x1a3f5e, 0x00d2d3],
    [600, 810, 200, 20, 0, false, 0x1a3f5e, 0x00d2d3],
    [2000, 810, 200, 20, 0, false, 0x1a3f5e, 0x00d2d3],
    [60, 660, 160, 20, 0, false, 0x1a3f5e, 0x00d2d3],
    [2540, 660, 160, 20, 0, false, 0x1a3f5e, 0x00d2d3],
    [60, 720, 140, 16, 0, false, 0x1a3f5e, 0x00d2d3],
    [2560, 720, 140, 16, 0, false, 0x1a3f5e, 0x00d2d3],
  ],
  platformsSkipped: 2,
  spawns: [[1040, 604], [1560, 604], [350, 380], [2250, 380]],
  weaponSpawns: [[1300, 378], [350, 340], [2250, 340], [1300, 720]],
  fx: {
    zeroGPockets: false,
    magmaGeysers: false,
    seesawBridges: false,
    chainAnvils: false,
    breakableBridges: false,
    runeJumpPads: false,
  },
};

const GLASS_BRIDGE: ArenaLayoutSpec = {
  id: 'glass_bridge',
  biome: 'crystal_glass',
  artStyle: 'crystal_glass',
  enclosed: false,
  hazardY: 965,
  hazardType: 'abyss',
  bounds: { minX: -140, maxX: 2740, minY: -80, maxY: 1220 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [740, 568, 660, 46, 0, false, 0x262b54, 0x70e1f5],
    [1300, 568, 130, 46, 0, false, 0x262b54, 0xffbe0b],
    [1860, 568, 660, 46, 0, false, 0x262b54, 0x70e1f5],
    [1300, 440, 480, 26, 0, false, 0x262b54, 0xff6b81],
    [1300, 308, 360, 24, 0, false, 0x262b54, 0xffd32a],
    [1300, 180, 260, 20, 0, false, 0x262b54, 0xffd32a],
    [520, 260, 200, 18, 0, false, 0x222952, 0x70e1f5],
    [2080, 260, 200, 18, 0, false, 0x222952, 0x70e1f5],
    [580, 440, 320, 24, 0, false, 0x262b54, 0x00f5d4],
    [2020, 440, 320, 24, 0, false, 0x262b54, 0x00f5d4],
    [520, 790, 260, 24, 0, false, 0x1d2342, 0x00f5d4],
    [2080, 790, 260, 24, 0, false, 0x1d2342, 0x00f5d4],
    [1300, 830, 300, 20, 0, false, 0x262b54, 0x70e1f5],
    [100, 600, 160, 20, 0, false, 0x262b54, 0x70e1f5],
    [2500, 600, 160, 20, 0, false, 0x262b54, 0x70e1f5],
    [100, 480, 140, 18, 0, false, 0x222952, 0x00f5d4],
    [2500, 480, 140, 18, 0, false, 0x222952, 0x00f5d4],
  ],
  platformsSkipped: 3,
  spawns: [[760, 496], [1840, 496], [1300, 388], [1300, 642], [1300, 180], [1300, 830]],
  weaponSpawns: [[580, 394], [1300, 394], [1300, 654], [2020, 394], [1300, 140], [1300, 870]],
  fx: {
    zeroGPockets: false,
    magmaGeysers: false,
    seesawBridges: true,
    chainAnvils: false,
    breakableBridges: true,
    runeJumpPads: false,
  },
};

const RICOCHET_CAGE: ArenaLayoutSpec = {
  id: 'ricochet_cage',
  biome: 'orbital_station',
  artStyle: 'orbital_nasa',
  enclosed: true,
  hazardY: null,
  hazardType: 'none',
  bounds: { minX: 156, maxX: 2444, minY: 90, maxY: 800 },
  blast: { mode: 'armored', top: true, left: true, right: true, bottom: true, topRequiresLaunch: false },
  platforms: [
    [820, 636, 320, 26, 0, false, 0x2f365f, 0x00d2d3, 'both', 0.08],
    [1780, 636, 320, 26, 0, false, 0x2f365f, 0x00d2d3, 'both', 0.08],
    [1300, 508, 280, 26, 0, true, 0x2f365f, 0xff9f43, 'both', 0.08],
    [420, 508, 300, 26, 0, false, 0x2f365f, 0xffbe0b, 'both', 0.08],
    [2180, 508, 300, 26, 0, false, 0x2f365f, 0xffbe0b, 'both', 0.08],
    [1300, 368, 280, 24, 0, false, 0x2f365f, 0x00f5d4, 'both', 0.08],
    [420, 200, 240, 20, 0, false, 0x2f365f, 0x00f5d4],
    [2140, 200, 240, 20, 0, false, 0x2f365f, 0x00f5d4],
    [640, 400, 220, 20, 0, false, 0x2f365f, 0xff9f43],
    [1960, 400, 220, 20, 0, false, 0x2f365f, 0xff9f43],
    [560, 700, 240, 20, 0, false, 0x222642, 0xffbe0b],
    [2040, 700, 240, 20, 0, false, 0x222642, 0xffbe0b],
    [240, 400, 160, 18, 0, false, 0x2f365f, 0x00f5d4],
    [2360, 400, 160, 18, 0, false, 0x2f365f, 0x00f5d4],
    [240, 620, 140, 16, 0, false, 0x222642, 0xffbe0b],
    [2360, 620, 140, 16, 0, false, 0x222642, 0xffbe0b],
  ],
  platformsSkipped: 6,
  spawns: [[820, 696], [1780, 696], [820, 584], [1780, 584], [420, 200], [2140, 200]],
  weaponSpawns: [[420, 460], [820, 588], [1300, 320], [1780, 588], [2180, 460], [1300, 160]],
  fx: {
    zeroGPockets: false,
    magmaGeysers: false,
    seesawBridges: false,
    chainAnvils: false,
    breakableBridges: false,
    runeJumpPads: false,
  },
};

const BOX_WAREHOUSE: ArenaLayoutSpec = {
  id: 'box_warehouse',
  biome: 'toxic_industrial',
  artStyle: 'industrial_steel',
  enclosed: false,
  hazardY: 955,
  hazardType: 'ocean',
  bounds: { minX: -140, maxX: 2750, minY: -40, maxY: 1210 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [690, 700, 620, 48, 0, false, 0x22383c, 0x2ed573],
    [1910, 700, 620, 48, 0, false, 0x22383c, 0x2ed573],
    [1300, 604, 680, 48, 0, false, 0x1e4d3b, 0xffd32a],
    [900, 476, 360, 26, 0, false, 0x1e4d3b, 0x7bed9f],
    [1700, 476, 360, 26, 0, false, 0x1e4d3b, 0x7bed9f],
    [1300, 348, 400, 24, 0, false, 0x1e4d3b, 0xffd32a],
    [350, 300, 260, 20, 0, false, 0x1e4d3b, 0x7bed9f],
    [2250, 300, 260, 20, 0, false, 0x1e4d3b, 0x7bed9f],
    [1300, 220, 300, 24, 0, false, 0x1e4d3b, 0xffd32a],
    [500, 860, 220, 20, 0, false, 0x22383c, 0x2ed573],
    [2100, 860, 220, 20, 0, false, 0x22383c, 0x2ed573],
    [1300, 900, 260, 18, 0, false, 0x22383c, 0x7bed9f],
    [100, 680, 160, 20, 0, false, 0x22383c, 0x2ed573],
    [2500, 680, 160, 20, 0, false, 0x22383c, 0x2ed573],
    [100, 760, 140, 16, 0, false, 0x1e4d3b, 0x7bed9f],
    [2520, 760, 140, 16, 0, false, 0x1e4d3b, 0x7bed9f],
  ],
  platformsSkipped: 2,
  spawns: [[740, 626], [1860, 626], [1300, 534], [900, 424], [350, 300], [2250, 300]],
  weaponSpawns: [[900, 430], [1300, 300], [1700, 430], [1300, 180]],
  fx: {
    zeroGPockets: false,
    magmaGeysers: false,
    seesawBridges: false,
    chainAnvils: false,
    breakableBridges: false,
    runeJumpPads: false,
  },
};

const SKY_SHRINE: ArenaLayoutSpec = {
  id: 'sky_shrine',
  biome: 'astral_colosseum',
  artStyle: 'championship_dome',
  enclosed: false,
  hazardY: 955,
  hazardType: 'abyss',
  bounds: { minX: -140, maxX: 2750, minY: -70, maxY: 1210 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [360, 596, 440, 44, 0, false, 0x3b2e5a, 0xff9ff3],
    [2240, 596, 440, 44, 0, false, 0x3b2e5a, 0xff9ff3],
    [300, 220, 240, 20, 0, false, 0x32254f, 0x74f2ff],
    [2300, 220, 240, 20, 0, false, 0x32254f, 0x74f2ff],
    [1300, 160, 260, 20, 0, false, 0xb33951, 0xffd32a],
    [500, 780, 220, 20, 0, false, 0x3b2e5a, 0xff9ff3],
    [2100, 780, 220, 20, 0, false, 0x3b2e5a, 0xff9ff3],
    [1300, 840, 260, 18, 0, false, 0x3b2e5a, 0x74f2ff],
    [100, 520, 160, 20, 0, false, 0x32254f, 0x74f2ff],
    [2500, 520, 160, 20, 0, false, 0x32254f, 0x74f2ff],
    [100, 660, 140, 18, 0, false, 0x3b2e5a, 0xff9ff3],
    [2520, 660, 140, 18, 0, false, 0x3b2e5a, 0xff9ff3],
    [950, 528, 340, 26, 0, false, 0xb33951, 0xffd32a],
    [1650, 528, 340, 26, 0, false, 0xb33951, 0xffd32a],
    [1300, 404, 420, 26, 0, false, 0xb33951, 0xff9ff3],
    [1300, 280, 320, 24, 0, false, 0xb33951, 0x74f2ff],
  ],
  platformsSkipped: 3,
  spawns: [[940, 582], [1660, 582], [360, 524], [2240, 524], [300, 220], [2300, 220]],
  weaponSpawns: [[360, 540], [950, 482], [1300, 358], [1650, 482], [2240, 540], [1300, 160]],
  fx: {
    zeroGPockets: false,
    magmaGeysers: false,
    seesawBridges: false,
    chainAnvils: false,
    breakableBridges: false,
    runeJumpPads: true,
  },
};

const BOSS_CITADEL: ArenaLayoutSpec = {
  id: 'boss_citadel',
  biome: 'volcanic_forge',
  artStyle: 'championship_dome',
  enclosed: false,
  hazardY: 965,
  hazardType: 'lava',
  bounds: { minX: -380, maxX: 3020, minY: -90, maxY: 1220 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 708, 2080, 58, 0, false, 0x2c1638, 0xff3f34],
    [20, 620, 480, 46, 0, false, 0x351a45, 0xffbe0b],
    [2580, 620, 480, 46, 0, false, 0x351a45, 0xffbe0b],
    [820, 580, 420, 28, 0, false, 0x3d1e4d, 0xffbe0b],
    [1780, 580, 420, 28, 0, false, 0x3d1e4d, 0xffbe0b],
    [340, 488, 340, 26, 0, false, 0x3d1e4d, 0x74f2ff],
    [2260, 488, 340, 26, 0, false, 0x3d1e4d, 0x74f2ff],
    [1300, 448, 520, 28, 0, true, 0x47225c, 0x00d2d3],
    [1300, 312, 380, 24, 0, false, 0x4f2666, 0xffd32a],
    [300, 200, 240, 20, 0, false, 0x3d1e4d, 0xffbe0b],
    [2740, 200, 240, 20, 0, false, 0x3d1e4d, 0xffbe0b],
    [1300, 140, 300, 20, 0, false, 0x4f2666, 0xffd32a],
    [400, 800, 220, 20, 0, false, 0x2c1638, 0xff3f34],
    [2200, 800, 220, 20, 0, false, 0x2c1638, 0xff3f34],
    [1300, 860, 260, 18, 0, false, 0x2c1638, 0x74f2ff],
    [100, 560, 160, 20, 0, false, 0x351a45, 0xffbe0b],
    [2700, 560, 160, 20, 0, false, 0x351a45, 0xffbe0b],
    [100, 700, 140, 16, 0, false, 0x2c1638, 0xff3f34],
    [2720, 700, 140, 16, 0, false, 0x2c1638, 0xff3f34],
  ],
  platformsSkipped: 0,
  spawns: [[580, 632], [2020, 632], [20, 548], [2580, 548], [300, 200], [2740, 200]],
  weaponSpawns: [[20, 566], [820, 528], [1300, 400], [1780, 528], [2580, 566], [1300, 160]],
  fx: {
    zeroGPockets: false,
    magmaGeysers: false,
    seesawBridges: false,
    chainAnvils: true,
    breakableBridges: false,
    runeJumpPads: true,
  },
};

const ENCLOSED_SKY: ArenaLayoutSpec = {
  id: 'enclosed_sky',
  biome: 'astral_colosseum',
  artStyle: 'astral_gilded',
  enclosed: true,
  hazardY: null,
  hazardType: 'none',
  bounds: { minX: 0, maxX: 2600, minY: 0, maxY: 900 },
  blast: { mode: 'armored', top: true, left: true, right: true, bottom: true, topRequiresLaunch: false },
  platforms: [
    [1300, 30, 2600, 60, 0, false, 0x1a254a, 0x74f2ff, 'both', 0.15],
    [1300, 870, 2600, 60, 0, false, 0x1a254a, 0x74f2ff, 'both', 0.15],
    [30, 450, 60, 900, 0, false, 0x1a254a, 0x74f2ff, 'both', 0.15],
    [2570, 450, 60, 900, 0, false, 0x1a254a, 0x74f2ff, 'both', 0.15],
    [650, 560, 420, 30, 0, false, 0x2a3a5a, 0x48dbfb],
    [1950, 560, 420, 30, 0, false, 0x2a3a5a, 0x48dbfb],
    [1300, 420, 360, 26, 0, false, 0x2a3a5a, 0x74f2ff],
    [1300, 280, 240, 24, 0, false, 0x3a4a6a, 0x00f5d4],
    [400, 200, 300, 24, 0, false, 0x3a4a6a, 0x00f5d4],
    [2200, 200, 300, 24, 0, false, 0x3a4a6a, 0x00f5d4],
    [500, 340, 260, 22, 0, false, 0x2a3a5a, 0x48dbfb],
    [2100, 340, 260, 22, 0, false, 0x2a3a5a, 0x48dbfb],
    [1300, 120, 200, 20, 0, false, 0x4a5a6a, 0x74f2ff],
    [450, 720, 320, 26, 0, false, 0x2a3a5a, 0x48dbfb],
    [2150, 720, 320, 26, 0, false, 0x2a3a5a, 0x48dbfb],
    [700, 790, 240, 22, 0, false, 0x3a4a6a, 0x00f5d4],
    [1900, 790, 240, 22, 0, false, 0x3a4a6a, 0x00f5d4],
    [100, 400, 160, 20, 0, false, 0x2a3a5a, 0x00f5d4],
    [2500, 400, 160, 20, 0, false, 0x2a3a5a, 0x00f5d4],
    [100, 560, 140, 18, 0, false, 0x3a4a6a, 0x48dbfb],
    [2520, 560, 140, 18, 0, false, 0x3a4a6a, 0x48dbfb],
  ],
  platformsSkipped: 0,
  spawns: [[600, 520], [2000, 520], [1300, 340], [1300, 680], [400, 200], [2200, 200]],
  weaponSpawns: [[650, 480], [1300, 240], [1950, 480], [400, 160], [2200, 160], [700, 750]],
  fx: {
    zeroGPockets: false,
    magmaGeysers: false,
    seesawBridges: true,
    chainAnvils: false,
    breakableBridges: false,
    runeJumpPads: true,
  },
};

const FLOATING_ISLES: ArenaLayoutSpec = {
  id: 'floating_isles',
  biome: 'astral_colosseum',
  artStyle: 'astral_gilded',
  enclosed: false,
  hazardY: 1050,
  hazardType: 'abyss',
  bounds: { minX: -400, maxX: 3000, minY: -200, maxY: 1300 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 720, 600, 40, 0, false, 0x2d2a3e, 0x00f5d4],
    [400, 560, 340, 36, 0, false, 0x2d2a3e, 0x48dbfb],
    [2200, 560, 340, 36, 0, false, 0x2d2a3e, 0x48dbfb],
    [600, 400, 280, 30, 0, false, 0x3d3a4e, 0x74f2ff],
    [2000, 400, 280, 30, 0, false, 0x3d3a4e, 0x74f2ff],
    [1300, 260, 400, 28, 0, false, 0x3d3a4e, 0x00f5d4],
    [300, 120, 260, 24, 0, false, 0x3d3a4e, 0x74f2ff],
    [2300, 120, 260, 24, 0, false, 0x3d3a4e, 0x74f2ff],
    [500, 80, 200, 20, 0, false, 0x4d4a5e, 0x00f5d4],
    [2100, 80, 200, 20, 0, false, 0x4d4a5e, 0x00f5d4],
    [1300, 40, 240, 18, 0, false, 0x4d4a5e, 0x74f2ff],
    [200, 300, 240, 22, 0, false, 0x2d2a3e, 0x48dbfb],
    [2400, 300, 240, 22, 0, false, 0x2d2a3e, 0x48dbfb],
    [800, 450, 280, 24, 0, false, 0x3d3a4e, 0x74f2ff],
    [1800, 450, 280, 24, 0, false, 0x3d3a4e, 0x74f2ff],
    [350, 620, 260, 22, 0, false, 0x2d2a3e, 0x48dbfb],
    [2250, 620, 260, 22, 0, false, 0x2d2a3e, 0x48dbfb],
    [100, 400, 160, 20, 0, false, 0x2d2a3e, 0x48dbfb],
    [2600, 400, 160, 20, 0, false, 0x2d2a3e, 0x48dbfb],
    [100, 560, 140, 16, 0, false, 0x3d3a4e, 0x74f2ff],
    [2620, 560, 140, 16, 0, false, 0x3d3a4e, 0x74f2ff],
  ],
  platformsSkipped: 0,
  spawns: [[500, 520], [2100, 520], [1300, 450], [1300, 650], [300, 120], [2300, 120]],
  weaponSpawns: [[400, 480], [1300, 220], [2200, 480], [300, 80], [2300, 80], [800, 410]],
  fx: {
    zeroGPockets: true,
    magmaGeysers: false,
    seesawBridges: false,
    chainAnvils: false,
    breakableBridges: false,
    runeJumpPads: true,
  },
};

const CLOCKWORK_SPIRE: ArenaLayoutSpec = {
  id: 'clockwork_spire',
  biome: 'toxic_industrial',
  artStyle: 'industrial_steel',
  enclosed: false,
  hazardY: 1000,
  hazardType: 'abyss',
  bounds: { minX: -200, maxX: 2800, minY: 0, maxY: 1200 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 640, 700, 50, 0, false, 0x3a2e1e, 0xfacc15, 'both', 0.08],
    [500, 760, 300, 28, 0, false, 0x3a2e1e, 0xd97706],
    [2100, 760, 300, 28, 0, false, 0x3a2e1e, 0xd97706],
    [300, 600, 240, 24, 0, false, 0x3a2e1e, 0xb45309],
    [2300, 600, 240, 24, 0, false, 0x3a2e1e, 0xb45309],
    [1300, 460, 320, 26, 0, false, 0x4a3828, 0xfacc15],
    [1300, 320, 240, 22, 0, false, 0x4a3828, 0xd97706],
    [400, 180, 260, 24, 0, false, 0x4a3828, 0xfacc15],
    [2200, 180, 260, 24, 0, false, 0x4a3828, 0xfacc15],
    [200, 260, 200, 20, 0, false, 0x3a2e1e, 0xb45309],
    [2400, 260, 200, 20, 0, false, 0x3a2e1e, 0xb45309],
    [1300, 120, 220, 18, 0, false, 0x5a4838, 0xd97706],
    [400, 820, 280, 24, 0, false, 0x3a2e1e, 0xd97706],
    [2200, 820, 280, 24, 0, false, 0x3a2e1e, 0xd97706],
    [700, 900, 220, 20, 0, false, 0x4a3828, 0xb45309],
    [1900, 900, 220, 20, 0, false, 0x4a3828, 0xb45309],
    [100, 600, 160, 20, 0, false, 0x3a2e1e, 0xb45309],
    [2600, 600, 160, 20, 0, false, 0x3a2e1e, 0xb45309],
    [100, 720, 140, 16, 0, false, 0x4a3828, 0xd97706],
    [2620, 720, 140, 16, 0, false, 0x4a3828, 0xd97706],
  ],
  platformsSkipped: 0,
  spawns: [[500, 720], [2100, 720], [1300, 420], [1300, 600], [400, 180], [2200, 180]],
  weaponSpawns: [[300, 560], [1300, 280], [2300, 560], [400, 140], [2200, 140], [700, 860]],
  fx: {
    zeroGPockets: false,
    magmaGeysers: false,
    seesawBridges: false,
    chainAnvils: false,
    breakableBridges: false,
    runeJumpPads: false,
  },
};

const ANCIENT_RUINS: ArenaLayoutSpec = {
  id: 'ancient_ruins',
  biome: 'dojo_temple',
  artStyle: 'ukiyo_dojo',
  enclosed: false,
  hazardY: 1020,
  hazardType: 'abyss',
  bounds: { minX: -300, maxX: 2900, minY: -100, maxY: 1300 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 740, 800, 52, 0, false, 0x3d342c, 0xffd32a],
    [300, 620, 360, 38, 0, false, 0x3d342c, 0xb8860b],
    [2300, 620, 360, 38, 0, false, 0x3d342c, 0xb8860b],
    [200, 460, 280, 32, 0, false, 0x4d443c, 0x8b7355],
    [2400, 460, 280, 32, 0, false, 0x4d443c, 0x8b7355],
    [1300, 340, 400, 28, 0, false, 0x4d443c, 0xffd32a],
    [1300, 220, 280, 24, 0, false, 0x5d544c, 0xf4a460],
    [150, 80, 240, 24, 0, false, 0x5d544c, 0xf4a460],
    [2550, 80, 240, 24, 0, false, 0x5d544c, 0xf4a460],
    [350, 160, 200, 20, 0, false, 0x4d443c, 0x8b7355],
    [2250, 160, 200, 20, 0, false, 0x4d443c, 0x8b7355],
    [1300, 100, 260, 18, 0, false, 0x5d544c, 0xffd32a],
    [100, 300, 220, 22, 0, false, 0x4d443c, 0x8b7355],
    [2500, 300, 220, 22, 0, false, 0x4d443c, 0x8b7355],
    [600, 380, 240, 24, 0, false, 0x3d342c, 0xb8860b],
    [2000, 380, 240, 24, 0, false, 0x3d342c, 0xb8860b],
    [250, 520, 200, 20, 0, false, 0x4d443c, 0x8b7355],
    [2450, 520, 200, 20, 0, false, 0x4d443c, 0x8b7355],
    [400, 850, 280, 24, 0, false, 0x3d342c, 0xb8860b],
    [2200, 850, 280, 24, 0, false, 0x3d342c, 0xb8860b],
    [700, 920, 220, 20, 0, false, 0x4d443c, 0x8b7355],
    [1900, 920, 220, 20, 0, false, 0x4d443c, 0x8b7355],
    [100, 500, 160, 20, 0, false, 0x4d443c, 0x8b7355],
    [2600, 500, 160, 20, 0, false, 0x4d443c, 0x8b7355],
    [100, 660, 140, 16, 0, false, 0x3d342c, 0xb8860b],
    [2620, 660, 140, 16, 0, false, 0x3d342c, 0xb8860b],
  ],
  platformsSkipped: 0,
  spawns: [[350, 580], [2250, 580], [1300, 450], [1300, 700], [150, 80], [2550, 80]],
  weaponSpawns: [[200, 420], [1300, 300], [2400, 420], [350, 120], [2250, 120], [700, 880]],
  fx: {
    zeroGPockets: false,
    magmaGeysers: false,
    seesawBridges: true,
    chainAnvils: false,
    breakableBridges: false,
    runeJumpPads: true,
  },
};

const MOON_BAY: ArenaLayoutSpec = {
  id: 'moon_bay',
  biome: 'orbital_station',
  artStyle: 'orbital_nasa',
  enclosed: false,
  hazardY: 1100,
  hazardType: 'abyss',
  bounds: { minX: -400, maxX: 3000, minY: -200, maxY: 1400 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 780, 700, 44, 0, false, 0x2e2e38, 0x48dbfb, 'both', 0.04],
    [350, 640, 320, 34, 0, false, 0x2e2e38, 0x74f2ff],
    [2250, 640, 320, 34, 0, false, 0x2e2e38, 0x74f2ff],
    [150, 500, 240, 28, 0, false, 0x3e3e48, 0xbae6fd],
    [2450, 500, 240, 28, 0, false, 0x3e3e48, 0xbae6fd],
    [1300, 360, 360, 26, 0, false, 0x3e3e48, 0x48dbfb],
    [1300, 240, 260, 22, 0, false, 0x4e4e58, 0x00f5d4],
    [100, 80, 220, 22, 0, false, 0x4e4e58, 0x00f5d4],
    [2500, 80, 220, 22, 0, false, 0x4e4e58, 0x00f5d4],
    [300, 160, 180, 20, 0, false, 0x3e3e48, 0xbae6fd],
    [2300, 160, 180, 20, 0, false, 0x3e3e48, 0xbae6fd],
    [1300, 100, 220, 18, 0, false, 0x4e4e58, 0x48dbfb],
    [80, 300, 200, 20, 0, false, 0x3e3e48, 0xbae6fd],
    [2420, 300, 200, 20, 0, false, 0x3e3e48, 0xbae6fd],
    [500, 380, 240, 22, 0, false, 0x2e2e38, 0x74f2ff],
    [2100, 380, 240, 22, 0, false, 0x2e2e38, 0x74f2ff],
    [200, 550, 180, 18, 0, false, 0x3e3e48, 0xbae6fd],
    [2320, 550, 180, 18, 0, false, 0x3e3e48, 0xbae6fd],
    [400, 900, 280, 24, 0, false, 0x2e2e38, 0x74f2ff],
    [2200, 900, 280, 24, 0, false, 0x2e2e38, 0x74f2ff],
    [700, 980, 200, 18, 0, false, 0x3e3e48, 0xbae6fd],
    [1900, 980, 200, 18, 0, false, 0x3e3e48, 0xbae6fd],
    [100, 600, 160, 20, 0, false, 0x3e3e48, 0xbae6fd],
    [2600, 600, 160, 20, 0, false, 0x3e3e48, 0xbae6fd],
    [100, 720, 140, 16, 0, false, 0x2e2e38, 0x74f2ff],
    [2620, 720, 140, 16, 0, false, 0x2e2e38, 0x74f2ff],
  ],
  platformsSkipped: 0,
  spawns: [[400, 600], [2200, 600], [1300, 470], [1300, 740], [100, 80], [2500, 80]],
  weaponSpawns: [[150, 460], [1300, 320], [2450, 460], [100, 40], [2500, 40], [700, 940]],
  fx: {
    zeroGPockets: true,
    magmaGeysers: false,
    seesawBridges: false,
    chainAnvils: false,
    breakableBridges: false,
    runeJumpPads: false,
  },
};

const SOLAR_FLARE: ArenaLayoutSpec = {
  id: 'solar_flare',
  biome: 'volcanic_forge',
  artStyle: 'volcanic_forge',
  enclosed: false,
  hazardY: 950,
  hazardType: 'lava',
  bounds: { minX: -200, maxX: 2800, minY: 0, maxY: 1200 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 720, 700, 44, 0, false, 0x2e1204, 0xff5e00, 'both', 0.05],
    [400, 600, 300, 28, 0, false, 0x3e1a08, 0xff9f1a],
    [2200, 600, 300, 28, 0, false, 0x3e1a08, 0xff9f1a],
    [200, 460, 260, 24, 0, false, 0x4e240c, 0xffbe0b],
    [2400, 460, 260, 24, 0, false, 0x4e240c, 0xffbe0b],
    [1300, 340, 340, 26, 0, false, 0x4e240c, 0xffd32a],
    [1300, 220, 240, 22, 0, false, 0x5e2e10, 0xff5e00],
    [150, 80, 220, 22, 0, false, 0x5e2e10, 0xff5e00],
    [2450, 80, 220, 22, 0, false, 0x5e2e10, 0xff5e00],
    [350, 160, 180, 20, 0, false, 0x4e240c, 0xffbe0b],
    [2150, 160, 180, 20, 0, false, 0x4e240c, 0xffbe0b],
    [1300, 100, 220, 18, 0, false, 0x5e2e10, 0xffd32a],
    [80, 300, 200, 20, 0, false, 0x4e240c, 0xffbe0b],
    [2420, 300, 200, 20, 0, false, 0x4e240c, 0xffbe0b],
    [500, 380, 240, 22, 0, false, 0x2e1204, 0xff5e00],
    [2100, 380, 240, 22, 0, false, 0x2e1204, 0xff5e00],
    [200, 520, 180, 18, 0, false, 0x4e240c, 0xffbe0b],
    [2320, 520, 180, 18, 0, false, 0x4e240c, 0xffbe0b],
    [400, 850, 280, 24, 0, false, 0x2e1204, 0xff5e00],
    [2200, 850, 280, 24, 0, false, 0x2e1204, 0xff5e00],
    [700, 930, 200, 18, 0, false, 0x3e1a08, 0xff9f1a],
    [1900, 930, 200, 18, 0, false, 0x3e1a08, 0xff9f1a],
    [100, 560, 160, 20, 0, false, 0x4e240c, 0xffbe0b],
    [2600, 560, 160, 20, 0, false, 0x4e240c, 0xffbe0b],
    [100, 720, 140, 16, 0, false, 0x2e1204, 0xff5e00],
    [2620, 720, 140, 16, 0, false, 0x2e1204, 0xff5e00],
  ],
  platformsSkipped: 0,
  spawns: [[450, 560], [2150, 560], [1300, 450], [1300, 680], [150, 80], [2450, 80]],
  weaponSpawns: [[200, 420], [1300, 300], [2400, 420], [150, 40], [2450, 40], [700, 890]],
  fx: {
    zeroGPockets: false,
    magmaGeysers: true,
    seesawBridges: false,
    chainAnvils: false,
    breakableBridges: false,
    runeJumpPads: false,
  },
};

const VOID_STATION: ArenaLayoutSpec = {
  id: 'void_station',
  biome: 'orbital_station',
  artStyle: 'orbital_nasa',
  enclosed: true,
  hazardY: null,
  hazardType: 'none',
  bounds: { minX: 0, maxX: 2600, minY: 0, maxY: 900 },
  blast: { mode: 'armored', top: true, left: true, right: true, bottom: true, topRequiresLaunch: false },
  platforms: [
    [1300, 30, 2600, 50, 0, false, 0x12182a, 0x70e1f5, 'both', 0.1],
    [1300, 870, 2600, 50, 0, false, 0x12182a, 0x70e1f5, 'both', 0.1],
    [30, 450, 50, 900, 0, false, 0x12182a, 0x70e1f5, 'both', 0.1],
    [2570, 450, 50, 900, 0, false, 0x12182a, 0x70e1f5, 'both', 0.1],
    [650, 540, 400, 30, 0, false, 0x1e2a3a, 0x48dbfb],
    [1950, 540, 400, 30, 0, false, 0x1e2a3a, 0x48dbfb],
    [1300, 400, 340, 26, 0, false, 0x1e2a3a, 0x70e1f5],
    [1300, 260, 260, 24, 0, false, 0x2e3a4a, 0x00f5d4],
    [200, 100, 200, 20, 0, false, 0x2e3a4a, 0x00f5d4],
    [2200, 100, 200, 20, 0, false, 0x2e3a4a, 0x00f5d4],
    [400, 180, 160, 18, 0, false, 0x1e2a3a, 0x48dbfb],
    [2000, 180, 160, 18, 0, false, 0x1e2a3a, 0x48dbfb],
    [1300, 120, 220, 16, 0, false, 0x2e3a4a, 0x70e1f5],
    [100, 300, 180, 18, 0, false, 0x1e2a3a, 0x48dbfb],
    [2320, 300, 180, 18, 0, false, 0x1e2a3a, 0x48dbfb],
    [500, 380, 220, 20, 0, false, 0x2e3a4a, 0x00f5d4],
    [2100, 380, 220, 20, 0, false, 0x2e3a4a, 0x00f5d4],
    [200, 500, 160, 16, 0, false, 0x1e2a3a, 0x48dbfb],
    [2240, 500, 160, 16, 0, false, 0x1e2a3a, 0x48dbfb],
    [400, 720, 240, 22, 0, false, 0x1e2a3a, 0x48dbfb],
    [2200, 720, 240, 22, 0, false, 0x1e2a3a, 0x48dbfb],
    [700, 800, 180, 16, 0, false, 0x2e3a4a, 0x00f5d4],
    [1900, 800, 180, 16, 0, false, 0x2e3a4a, 0x00f5d4],
    [100, 400, 160, 20, 0, false, 0x1e2a3a, 0x00f5d4],
    [2500, 400, 160, 20, 0, false, 0x1e2a3a, 0x00f5d4],
    [100, 560, 140, 16, 0, false, 0x2e3a4a, 0x48dbfb],
    [2520, 560, 140, 16, 0, false, 0x2e3a4a, 0x48dbfb],
  ],
  platformsSkipped: 0,
  spawns: [[600, 500], [2000, 500], [1300, 320], [1300, 660], [200, 100], [2200, 100]],
  weaponSpawns: [[650, 460], [1300, 220], [1950, 460], [200, 60], [2200, 60], [700, 740]],
  fx: {
    zeroGPockets: true,
    magmaGeysers: false,
    seesawBridges: false,
    chainAnvils: false,
    breakableBridges: true,
    runeJumpPads: false,
  },
};

const EARTH_CORE: ArenaLayoutSpec = {
  id: 'earth_core',
  biome: 'volcanic_forge',
  artStyle: 'volcanic_forge',
  enclosed: false,
  hazardY: 980,
  hazardType: 'lava',
  bounds: { minX: -200, maxX: 2800, minY: 0, maxY: 1200 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 740, 800, 52, 0, false, 0x22161a, 0xff9f43],
    [350, 620, 320, 32, 0, false, 0x2a1c1e, 0xd97706],
    [2250, 620, 320, 32, 0, false, 0x2a1c1e, 0xd97706],
    [150, 480, 260, 26, 0, false, 0x3a221e, 0xff5e00],
    [2450, 480, 260, 26, 0, false, 0x3a221e, 0xff5e00],
    [1300, 360, 380, 26, 0, false, 0x3a221e, 0xff9f43],
    [1300, 240, 280, 22, 0, false, 0x4a2c1e, 0xffd32a],
    [100, 80, 200, 20, 0, false, 0x4a2c1e, 0xffd32a],
    [2500, 80, 200, 20, 0, false, 0x4a2c1e, 0xffd32a],
    [300, 160, 160, 18, 0, false, 0x3a221e, 0xff5e00],
    [2300, 160, 160, 18, 0, false, 0x3a221e, 0xff5e00],
    [1300, 100, 220, 16, 0, false, 0x4a2c1e, 0xff9f43],
    [80, 300, 180, 18, 0, false, 0x3a221e, 0xff5e00],
    [2440, 300, 180, 18, 0, false, 0x3a221e, 0xff5e00],
    [500, 380, 220, 20, 0, false, 0x22161a, 0xff9f43],
    [2100, 380, 220, 20, 0, false, 0x22161a, 0xff9f43],
    [180, 520, 160, 16, 0, false, 0x3a221e, 0xff5e00],
    [2360, 520, 160, 16, 0, false, 0x3a221e, 0xff5e00],
    [400, 860, 260, 24, 0, false, 0x22161a, 0xff9f43],
    [2200, 860, 260, 24, 0, false, 0x22161a, 0xff9f43],
    [700, 940, 180, 18, 0, false, 0x2a1c1e, 0xd97706],
    [1900, 940, 180, 18, 0, false, 0x2a1c1e, 0xd97706],
    [100, 560, 160, 20, 0, false, 0x3a221e, 0xff5e00],
    [2600, 560, 160, 20, 0, false, 0x3a221e, 0xff5e00],
    [100, 720, 140, 16, 0, false, 0x22161a, 0xff9f43],
    [2620, 720, 140, 16, 0, false, 0x22161a, 0xff9f43],
  ],
  platformsSkipped: 0,
  spawns: [[400, 580], [2200, 580], [1300, 470], [1300, 700], [100, 80], [2500, 80]],
  weaponSpawns: [[150, 440], [1300, 320], [2450, 440], [100, 40], [2500, 40], [700, 880]],
  fx: {
    zeroGPockets: false,
    magmaGeysers: true,
    seesawBridges: false,
    chainAnvils: true,
    breakableBridges: true,
    runeJumpPads: false,
  },
};

const FROST_PEAK: ArenaLayoutSpec = {
  id: 'frost_peak',
  biome: 'glacier_cryo',
  artStyle: 'arctic_ice',
  enclosed: false,
  hazardY: 1050,
  hazardType: 'abyss',
  bounds: { minX: -300, maxX: 2900, minY: -100, maxY: 1300 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 760, 800, 44, 0, false, 0x1e2a3a, 0xbae6fd, 'both', 0.02],
    [350, 640, 340, 30, 0, false, 0x2a3a4a, 0x74f2ff],
    [2250, 640, 340, 30, 0, false, 0x2a3a4a, 0x74f2ff],
    [200, 500, 280, 26, 0, false, 0x3a4a5a, 0x48dbfb],
    [2400, 500, 280, 26, 0, false, 0x3a4a5a, 0x48dbfb],
    [1300, 360, 400, 26, 0, false, 0x3a4a5a, 0xbae6fd],
    [1300, 240, 300, 22, 0, false, 0x4a5a6a, 0x00f5d4],
    [100, 80, 200, 20, 0, false, 0x4a5a6a, 0x00f5d4],
    [2500, 80, 200, 20, 0, false, 0x4a5a6a, 0x00f5d4],
    [300, 160, 160, 18, 0, false, 0x3a4a5a, 0x48dbfb],
    [2300, 160, 160, 18, 0, false, 0x3a4a5a, 0x48dbfb],
    [1300, 100, 220, 16, 0, false, 0x4a5a6a, 0xbae6fd],
    [80, 300, 180, 18, 0, false, 0x3a4a5a, 0x48dbfb],
    [2440, 300, 180, 18, 0, false, 0x3a4a5a, 0x48dbfb],
    [500, 380, 220, 20, 0, false, 0x2a3a4a, 0x74f2ff],
    [2100, 380, 220, 20, 0, false, 0x2a3a4a, 0x74f2ff],
    [180, 520, 160, 16, 0, false, 0x3a4a5a, 0x48dbfb],
    [2360, 520, 160, 16, 0, false, 0x3a4a5a, 0x48dbfb],
    [400, 880, 260, 24, 0, false, 0x1e2a3a, 0xbae6fd],
    [2200, 880, 260, 24, 0, false, 0x1e2a3a, 0xbae6fd],
    [700, 960, 180, 18, 0, false, 0x3a4a5a, 0x48dbfb],
    [1900, 960, 180, 18, 0, false, 0x3a4a5a, 0x48dbfb],
    [100, 600, 160, 20, 0, false, 0x3a4a5a, 0x48dbfb],
    [2600, 600, 160, 20, 0, false, 0x3a4a5a, 0x48dbfb],
    [100, 740, 140, 16, 0, false, 0x1e2a3a, 0xbae6fd],
    [2620, 740, 140, 16, 0, false, 0x1e2a3a, 0xbae6fd],
  ],
  platformsSkipped: 0,
  spawns: [[400, 600], [2200, 600], [1300, 470], [1300, 720], [100, 80], [2500, 80]],
  weaponSpawns: [[200, 460], [1300, 320], [2400, 460], [100, 40], [2500, 40], [700, 880]],
  fx: {
    zeroGPockets: false,
    magmaGeysers: false,
    seesawBridges: false,
    chainAnvils: false,
    breakableBridges: false,
    runeJumpPads: false,
  },
};

const HIGHWAY: ArenaLayoutSpec = {
  id: 'highway',
  biome: 'cyber_neon',
  artStyle: 'cyber_noir',
  enclosed: false,
  hazardY: 1050,
  hazardType: 'abyss',
  bounds: { minX: -200, maxX: 2800, minY: 0, maxY: 1200 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 720, 900, 52, 0, false, 0x1e1e2e, 0x00f5d4, 'both', 0.03],
    [1300, 600, 400, 28, 0, false, 0x2e2e3e, 0x48dbfb],
    [1300, 480, 400, 28, 0, false, 0x2e2e3e, 0x48dbfb],
    [400, 560, 320, 26, 0, false, 0x2e2e3e, 0x74f2ff],
    [2200, 560, 320, 26, 0, false, 0x2e2e3e, 0x74f2ff],
    [200, 420, 260, 24, 0, false, 0x3e3e4e, 0x00f5d4],
    [2400, 420, 260, 24, 0, false, 0x3e3e4e, 0x00f5d4],
    [150, 100, 200, 20, 0, false, 0x3e3e4e, 0x00f5d4],
    [2450, 100, 200, 20, 0, false, 0x3e3e4e, 0x00f5d4],
    [350, 180, 160, 18, 0, false, 0x2e2e3e, 0x48dbfb],
    [2150, 180, 160, 18, 0, false, 0x2e2e3e, 0x48dbfb],
    [1300, 120, 220, 16, 0, false, 0x3e3e4e, 0x74f2ff],
    [80, 300, 180, 18, 0, false, 0x2e2e3e, 0x48dbfb],
    [2420, 300, 180, 18, 0, false, 0x2e2e3e, 0x48dbfb],
    [500, 380, 220, 20, 0, false, 0x3e3e4e, 0x00f5d4],
    [2100, 380, 220, 20, 0, false, 0x3e3e4e, 0x00f5d4],
    [200, 520, 160, 16, 0, false, 0x2e2e3e, 0x48dbfb],
    [2320, 520, 160, 16, 0, false, 0x2e2e3e, 0x48dbfb],
    [400, 860, 260, 24, 0, false, 0x1e1e2e, 0x00f5d4],
    [2200, 860, 260, 24, 0, false, 0x1e1e2e, 0x00f5d4],
    [700, 940, 180, 18, 0, false, 0x2e2e3e, 0x48dbfb],
    [1900, 940, 180, 18, 0, false, 0x2e2e3e, 0x48dbfb],
    [100, 600, 160, 20, 0, false, 0x2e2e3e, 0x48dbfb],
    [2600, 600, 160, 20, 0, false, 0x2e2e3e, 0x48dbfb],
    [100, 740, 140, 16, 0, false, 0x1e1e2e, 0x00f5d4],
    [2620, 740, 140, 16, 0, false, 0x1e1e2e, 0x00f5d4],
  ],
  platformsSkipped: 4,
  spawns: [[450, 520], [2150, 520], [1300, 470], [1300, 680], [150, 100], [2450, 100]],
  weaponSpawns: [[200, 380], [1300, 300], [2400, 380], [150, 60], [2450, 60], [700, 880]],
  fx: {
    zeroGPockets: false,
    magmaGeysers: false,
    seesawBridges: false,
    chainAnvils: false,
    breakableBridges: false,
    runeJumpPads: false,
  },
};

export const ARENA_LAYOUTS: Record<ArenaId, ArenaLayoutSpec> = {
  flat_dojo: FLAT_DOJO,
  lava_pit: LAVA_PIT,
  ocean_boat: OCEAN_BOAT,
  glass_bridge: GLASS_BRIDGE,
  ricochet_cage: RICOCHET_CAGE,
  box_warehouse: BOX_WAREHOUSE,
  sky_shrine: SKY_SHRINE,
  boss_citadel: BOSS_CITADEL,
  enclosed_sky: ENCLOSED_SKY,
  floating_isles: FLOATING_ISLES,
  clockwork_spire: CLOCKWORK_SPIRE,
  ancient_ruins: ANCIENT_RUINS,
  moon_bay: MOON_BAY,
  solar_flare: SOLAR_FLARE,
  void_station: VOID_STATION,
  earth_core: EARTH_CORE,
  frost_peak: FROST_PEAK,
  highway: HIGHWAY,
};

export const ARENA_LAYOUT_LIST: ArenaLayoutSpec[] = [
  FLAT_DOJO,
  LAVA_PIT,
  OCEAN_BOAT,
  GLASS_BRIDGE,
  RICOCHET_CAGE,
  BOX_WAREHOUSE,
  SKY_SHRINE,
  BOSS_CITADEL,
  ENCLOSED_SKY,
  FLOATING_ISLES,
  CLOCKWORK_SPIRE,
  ANCIENT_RUINS,
  MOON_BAY,
  SOLAR_FLARE,
  VOID_STATION,
  EARTH_CORE,
  FROST_PEAK,
  HIGHWAY,
];

/** All 18 arena ids, in shipped order. */
export const ALL_ARENA_IDS: ArenaId[] = ARENA_LAYOUT_LIST.map((a) => a.id);
