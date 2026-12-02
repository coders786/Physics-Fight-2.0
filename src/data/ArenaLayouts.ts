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
  bounds: { minX: -460, maxX: 3060, minY: 0, maxY: 1240 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 684, 2820, 56, 0, false, 0x592941, 0xffd32a],
    [160, 484, 920, 44, 0, false, 0x422133, 0xff9f43],
    [2440, 484, 920, 44, 0, false, 0x422133, 0xff9f43],
    [1300, 264, 260, 24, 0, false, 0x592941, 0xffd32a],
  ],
  platformsSkipped: 1,
  spawns: [[880, 622], [1720, 622], [160, 428], [2440, 428], [1160, 622], [1440, 622]],
  weaponSpawns: [[440, 428], [2160, 428], [1300, 218], [1300, 622]],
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
  bounds: { minX: -140, maxX: 2690, minY: 0, maxY: 1200 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1280, 684, 2260, 56, 0, false, 0x2f1829, 0xff5e00],
    [390, 484, 740, 44, 0, false, 0x4a2233, 0xffbe0b],
    [2160, 484, 740, 44, 0, false, 0x4a2233, 0xffbe0b],
    [1100, 264, 260, 24, 0, true, 0x2f1829, 0xff5e00],
  ],
  platformsSkipped: 2,
  spawns: [[860, 622], [1700, 622], [390, 428], [2160, 428], [1140, 622], [1420, 622]],
  weaponSpawns: [[610, 428], [1940, 428], [1100, 218], [1280, 622]],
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
  bounds: { minX: -180, maxX: 2790, minY: -20, maxY: 1200 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 668, 2380, 56, 0, false, 0x1e4a6e, 0x00d2d3],
    [365, 468, 770, 44, 0, false, 0x24557d, 0xffd32a],
    [2245, 468, 770, 44, 0, false, 0x24557d, 0xffd32a],
    [1460, 248, 260, 24, 0, false, 0x1e4a6e, 0xffd32a],
  ],
  platformsSkipped: 2,
  spawns: [[880, 606], [1720, 606], [365, 412], [2245, 412], [1160, 606], [1440, 606]],
  weaponSpawns: [[595, 412], [2015, 412], [1460, 202], [1300, 606]],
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
  bounds: { minX: -140, maxX: 2740, minY: 20, maxY: 1220 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 704, 2300, 38, 0, false, 0x262b54, 0x70e1f5],
    [395, 504, 750, 44, 0, false, 0x222952, 0x70e1f5],
    [2205, 504, 750, 44, 0, false, 0x222952, 0x70e1f5],
    [1300, 284, 260, 24, 0, false, 0x262b54, 0xffd32a],
  ],
  platformsSkipped: 3,
  spawns: [[880, 651], [1720, 651], [395, 448], [2205, 448], [1160, 651], [1440, 651]],
  weaponSpawns: [[615, 448], [1985, 448], [1300, 238], [1300, 651]],
  fx: {
    zeroGPockets: false,
    magmaGeysers: false,
    seesawBridges: false,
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
  bounds: { minX: 60, maxX: 2540, minY: 20, maxY: 890 },
  blast: { mode: 'armored', top: true, left: true, right: true, bottom: true, topRequiresLaunch: false },
  platforms: [
    [1300, 110, 2480, 44, 0, false, 0x222642, 0xffbe0b, 'both', 0.08],
    [1300, 770, 2480, 52, 0, false, 0x222642, 0xffbe0b, 'both', 0.08],
    [84, 440, 48, 660, 0, false, 0x222642, 0xff4757, 'both', 0.12],
    [2516, 440, 48, 660, 0, false, 0x222642, 0xff4757, 'both', 0.12],
    [190, 182, 205, 24, -Math.PI / 4, false, 0x2f365f, 0x00f5d4, 'both', 0.12],
    [2410, 182, 205, 24, Math.PI / 4, false, 0x2f365f, 0x00f5d4, 'both', 0.12],
    [1300, 770, 1830, 52, 0, false, 0x2f365f, 0x00d2d3, 'both', 0.08],
    [611, 570, 590, 44, 0, false, 0x222642, 0xffbe0b],
    [1989, 570, 590, 44, 0, false, 0x222642, 0xffbe0b],
    [1300, 350, 260, 24, 0, true, 0x2f365f, 0x00f5d4],
  ],
  platformsSkipped: 6,
  spawns: [[880, 710], [1720, 710], [611, 514], [1989, 514], [1160, 710], [1440, 710]],
  weaponSpawns: [[791, 514], [1809, 514], [1300, 304], [1300, 710]],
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
  bounds: { minX: -140, maxX: 2750, minY: -80, maxY: 1210 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 604, 2310, 56, 0, false, 0x1e4d3b, 0xffd32a],
    [395, 404, 750, 44, 0, false, 0x22383c, 0x2ed573],
    [2215, 404, 750, 44, 0, false, 0x22383c, 0x2ed573],
    [1140, 184, 260, 24, 0, false, 0x1e4d3b, 0xffd32a],
  ],
  platformsSkipped: 2,
  spawns: [[880, 542], [1720, 542], [395, 348], [2215, 348], [1160, 542], [1440, 542]],
  weaponSpawns: [[615, 348], [1995, 348], [1140, 138], [1300, 542]],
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
  bounds: { minX: -140, maxX: 2750, minY: -30, maxY: 1210 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 656, 2310, 50, 0, false, 0x3b2e5a, 0xff9ff3],
    [395, 456, 750, 44, 0, false, 0x32254f, 0x74f2ff],
    [2215, 456, 750, 44, 0, false, 0x32254f, 0x74f2ff],
    [1480, 236, 260, 24, 0, false, 0x3b2e5a, 0xffd32a],
  ],
  platformsSkipped: 3,
  spawns: [[880, 597], [1720, 597], [395, 400], [2215, 400], [1160, 597], [1440, 597]],
  weaponSpawns: [[615, 400], [1995, 400], [1480, 190], [1300, 597]],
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
  bounds: { minX: -380, maxX: 3020, minY: 20, maxY: 1220 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1320, 708, 2720, 56, 0, false, 0x2c1638, 0xff3f34],
    [220, 508, 880, 44, 0, false, 0x351a45, 0xffbe0b],
    [2420, 508, 880, 44, 0, false, 0x351a45, 0xffbe0b],
    [1320, 288, 260, 24, 0, true, 0x2c1638, 0xffbe0b],
  ],
  platformsSkipped: 0,
  spawns: [[900, 646], [1740, 646], [220, 452], [2420, 452], [1180, 646], [1460, 646]],
  weaponSpawns: [[480, 452], [2160, 452], [1320, 242], [1320, 646]],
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
  bounds: { minX: 0, maxX: 2600, minY: -70, maxY: 990 },
  blast: { mode: 'armored', top: true, left: true, right: true, bottom: true, topRequiresLaunch: false },
  platforms: [
    [1300, 30, 2600, 60, 0, false, 0x1a254a, 0x74f2ff, 'both', 0.15],
    [30, 450, 60, 900, 0, false, 0x1a254a, 0x74f2ff, 'both', 0.15],
    [2570, 450, 60, 900, 0, false, 0x1a254a, 0x74f2ff, 'both', 0.15],
    [1300, 870, 2080, 56, 0, false, 0x1a254a, 0x74f2ff, 'both', 0.15],
    [500, 670, 680, 44, 0, false, 0x2a3a5a, 0x48dbfb],
    [2100, 670, 680, 44, 0, false, 0x2a3a5a, 0x48dbfb],
    [1300, 450, 260, 24, 0, false, 0x1a254a, 0x00f5d4],
  ],
  platformsSkipped: 0,
  spawns: [[880, 808], [1720, 808], [500, 614], [2100, 614], [1160, 808], [1440, 808]],
  weaponSpawns: [[700, 614], [1900, 614], [1300, 404], [1300, 808]],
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
  bounds: { minX: -400, maxX: 3000, minY: 30, maxY: 1300 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 720, 2720, 56, 0, false, 0x2d2a3e, 0x00f5d4],
    [200, 520, 880, 44, 0, false, 0x3d3a4e, 0x74f2ff],
    [2400, 520, 880, 44, 0, false, 0x3d3a4e, 0x74f2ff],
    [1100, 300, 260, 24, 0, false, 0x2d2a3e, 0x00f5d4],
  ],
  platformsSkipped: 0,
  spawns: [[880, 658], [1720, 658], [200, 464], [2400, 464], [1160, 658], [1440, 658]],
  weaponSpawns: [[460, 464], [2140, 464], [1100, 254], [1300, 658]],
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
  bounds: { minX: -200, maxX: 2800, minY: -50, maxY: 1250 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 640, 2400, 56, 0, false, 0x3a2e1e, 0xfacc15, 'both', 0.08],
    [350, 440, 780, 44, 0, false, 0x4a3828, 0xfacc15],
    [2250, 440, 780, 44, 0, false, 0x4a3828, 0xfacc15],
    [1460, 220, 260, 24, 0, false, 0x3a2e1e, 0xfacc15],
  ],
  platformsSkipped: 0,
  spawns: [[880, 578], [1720, 578], [350, 384], [2250, 384], [1160, 578], [1440, 578]],
  weaponSpawns: [[580, 384], [2020, 384], [1460, 174], [1300, 578]],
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
  bounds: { minX: -300, maxX: 2900, minY: 50, maxY: 1270 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 740, 2560, 56, 0, false, 0x3d342c, 0xffd32a],
    [275, 540, 830, 44, 0, false, 0x4d443c, 0x8b7355],
    [2325, 540, 830, 44, 0, false, 0x4d443c, 0x8b7355],
    [1140, 320, 260, 24, 0, false, 0x3d342c, 0x8b7355],
  ],
  platformsSkipped: 0,
  spawns: [[880, 678], [1720, 678], [275, 484], [2325, 484], [1160, 678], [1440, 678]],
  weaponSpawns: [[525, 484], [2075, 484], [1140, 274], [1300, 678]],
  fx: {
    zeroGPockets: false,
    magmaGeysers: false,
    seesawBridges: false,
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
  bounds: { minX: -400, maxX: 3000, minY: 90, maxY: 1350 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 780, 2720, 56, 0, false, 0x2e2e38, 0x48dbfb, 'both', 0.04],
    [200, 580, 880, 44, 0, false, 0x3e3e48, 0xbae6fd],
    [2400, 580, 880, 44, 0, false, 0x3e3e48, 0xbae6fd],
    [1480, 360, 260, 24, 0, false, 0x2e2e38, 0xbae6fd],
  ],
  platformsSkipped: 0,
  spawns: [[880, 718], [1720, 718], [200, 524], [2400, 524], [1160, 718], [1440, 718]],
  weaponSpawns: [[460, 524], [2140, 524], [1480, 314], [1300, 718]],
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
  bounds: { minX: -200, maxX: 2800, minY: 30, maxY: 1200 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 720, 2400, 56, 0, false, 0x2e1204, 0xff5e00, 'both', 0.05],
    [350, 520, 780, 44, 0, false, 0x3e1a08, 0xff9f1a],
    [2250, 520, 780, 44, 0, false, 0x3e1a08, 0xff9f1a],
    [1300, 300, 260, 24, 0, false, 0x2e1204, 0xffbe0b],
  ],
  platformsSkipped: 0,
  spawns: [[880, 658], [1720, 658], [350, 464], [2250, 464], [1160, 658], [1440, 658]],
  weaponSpawns: [[580, 464], [2020, 464], [1300, 254], [1300, 658]],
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
  bounds: { minX: 0, maxX: 2600, minY: -70, maxY: 990 },
  blast: { mode: 'armored', top: true, left: true, right: true, bottom: true, topRequiresLaunch: false },
  platforms: [
    [1300, 30, 2600, 50, 0, false, 0x12182a, 0x70e1f5, 'both', 0.1],
    [30, 450, 50, 900, 0, false, 0x12182a, 0x70e1f5, 'both', 0.1],
    [2570, 450, 50, 900, 0, false, 0x12182a, 0x70e1f5, 'both', 0.1],
    [1300, 870, 2080, 56, 0, false, 0x12182a, 0x70e1f5, 'both', 0.1],
    [500, 670, 680, 44, 0, false, 0x1e2a3a, 0x48dbfb],
    [2100, 670, 680, 44, 0, false, 0x1e2a3a, 0x48dbfb],
    [1300, 450, 260, 24, 0, false, 0x12182a, 0x48dbfb],
  ],
  platformsSkipped: 0,
  spawns: [[880, 808], [1720, 808], [500, 614], [2100, 614], [1160, 808], [1440, 808]],
  weaponSpawns: [[700, 614], [1900, 614], [1300, 404], [1300, 808]],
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
  bounds: { minX: -200, maxX: 2800, minY: 50, maxY: 1230 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 740, 2400, 56, 0, false, 0x22161a, 0xff9f43],
    [350, 540, 780, 44, 0, false, 0x2a1c1e, 0xd97706],
    [2250, 540, 780, 44, 0, false, 0x2a1c1e, 0xd97706],
    [1120, 320, 260, 24, 0, true, 0x22161a, 0xff5e00],
  ],
  platformsSkipped: 0,
  spawns: [[880, 678], [1720, 678], [350, 484], [2250, 484], [1160, 678], [1440, 678]],
  weaponSpawns: [[580, 484], [2020, 484], [1120, 274], [1300, 678]],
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
  bounds: { minX: -300, maxX: 2900, minY: 70, maxY: 1300 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 760, 2560, 56, 0, false, 0x1e2a3a, 0xbae6fd, 'both', 0.02],
    [275, 560, 830, 44, 0, false, 0x2a3a4a, 0x74f2ff],
    [2325, 560, 830, 44, 0, false, 0x2a3a4a, 0x74f2ff],
    [1460, 340, 260, 24, 0, false, 0x1e2a3a, 0x48dbfb],
  ],
  platformsSkipped: 0,
  spawns: [[880, 698], [1720, 698], [275, 504], [2325, 504], [1160, 698], [1440, 698]],
  weaponSpawns: [[525, 504], [2075, 504], [1460, 294], [1300, 698]],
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
  bounds: { minX: -200, maxX: 2800, minY: 30, maxY: 1300 },
  blast: { mode: 'open', top: true, left: true, right: true, bottom: true, topRequiresLaunch: true },
  platforms: [
    [1300, 720, 2400, 56, 0, false, 0x1e1e2e, 0x00f5d4, 'both', 0.03],
    [350, 520, 780, 44, 0, false, 0x2e2e3e, 0x48dbfb],
    [2250, 520, 780, 44, 0, false, 0x2e2e3e, 0x48dbfb],
    [1300, 300, 260, 24, 0, false, 0x1e1e2e, 0x48dbfb],
  ],
  platformsSkipped: 4,
  spawns: [[880, 658], [1720, 658], [350, 464], [2250, 464], [1160, 658], [1440, 658]],
  weaponSpawns: [[580, 464], [2020, 464], [1300, 254], [1300, 658]],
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
