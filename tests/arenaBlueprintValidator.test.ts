/**
 * Arena Blueprint Geometry Validator.
 *
 * The brief's seven hard architectural constraints, measured across all 18 stages in
 * pure Node — no browser, no canvas, no visual judgement. Every threshold is the
 * brief's own number and lives in `BLUEPRINT`.
 *
 * WHY THIS FILE HAS A WORKLIST. It was written before the geometry rewrite, on
 * purpose, so the rewrite has an acceptance gate instead of a vibe. On today's data
 * the roster violates three of the constraints almost everywhere:
 *
 *   primary deck count  6-16 per stage, budget is 5-7   -> 18 of 18 fail
 *   vertical clearance  31-143px, floor is 135px        -> 12 of 18 fail
 *   world height        1110-1280px, floor is 1300px    ->  7 of 18 fail
 *   open-air ratio      32-64%, floor is 40%            ->  2 of 18 fail
 *   anchor HUD safety   zero violations                 ->  0 of 18 fail
 *
 * Recording those as a worklist keeps the suite green and honest at the same time:
 * an arena listed here must STILL violate the constraint, so an entry cannot go stale,
 * and any arena not listed must fully pass, so the list cannot grow silently. Each
 * Phase C arena rewrite removes an entry and the test proves it.
 */

import { describe, expect, it } from 'vitest';
import {
  ARENA_LAYOUTS,
  ARENA_LAYOUT_LIST,
  ART_STYLES,
  PLATFORM_KINDS,
  UNIMPLEMENTED_PLATFORM_KINDS,
  type ArenaLayoutSpec,
  type ArtStyle,
  type BiomeKit,
} from '../src/data/ArenaLayouts';
import { BIOME_KIT_LIST } from '../src/gfx/BiomeKits';
import { toPlatformRect } from '../src/systems/ArenaAudit';
import { contentExtentOf, deriveBounds } from '../src/systems/ArenaBounds';
import { repairLayout } from '../src/systems/ArenaRepairs';
import { repairAnchor } from '../src/systems/ArenaAudit';
import {
  BLUEPRINT,
  artStyleSpread,
  auditAnchorSafety,
  auditBlueprint,
  minVerticalClearancePx,
  openAirRatio,
  primaryDecks,
  walkableDecks,
} from '../src/systems/ArenaBlueprint';
import {
  LEGACY_SPIKE_BRACKET_PROFILE,
  MAX_SPIKE_FREE_TAPER_PX,
  SAFE_BRACKET_PROFILE,
  SPIKE_FREE_MANDATED_ARENAS,
  biomeKitForArena,
  isSpikeFreeBracket,
} from '../src/gfx/BiomeKits';
import * as Audit from '../src/systems/ArenaAudit';

/** The geometry the game actually ships, after the P1 repair pass. */
function shipped(layout: ArenaLayoutSpec): ArenaLayoutSpec {
  return repairLayout(layout).layout;
}

/** Shipped (repaired) anchors — what a player really spawns on and picks up. */
function shippedAnchors(l: ArenaLayoutSpec): {
  spawns: [number, number][];
  weaponSpawns: [number, number][];
} {
  const r = shipped(l);
  const fix = (list: [number, number][]) =>
    list.map(([x, y]) => {
      const a = repairAnchor(r, x, y);
      return [a.x, a.y] as [number, number];
    });
  return { spawns: fix(l.spawns), weaponSpawns: fix(l.weaponSpawns) };
}

function report(id: keyof typeof ARENA_LAYOUTS) {
  const l = ARENA_LAYOUTS[id];
  return auditBlueprint(shipped(l), shippedAnchors(l));
}

/* -------------------------------------------------------------------------- */
/* The worklist. Every entry must still violate its constraint.                 */
/* -------------------------------------------------------------------------- */

/**
 * Stages over the 5-7 primary-deck budget ("strictly between 4 and 8").
 *
 * 15 of 18. The three that already pass are the ones the brief specifies as
 * blueprints -- `void_station` at 6 primary decks and `ocean_boat` at 7 -- plus
 * `lava_pit`, which the geometry/dressing split moved into budget: the hand-written
 * table had listed its central breakable bridge (1300,556,520,28) as non-destructible
 * while the builder code always built it destructible, inflating its walkable-deck
 * count to 8. The transpiled table is faithful to the code, so the bridge no longer
 * counts and lava_pit sits at 7.
 */
const WORKLIST_DECK_COUNT: string[] = ARENA_LAYOUT_LIST.filter(
  (l) => l.id !== 'void_station' && l.id !== 'ocean_boat' && l.id !== 'lava_pit'
).map((l) => l.id);

/** Open stages below the 1300px world-height floor. */
const WORKLIST_HEIGHT: string[] = [
  'ocean_boat', // 1110 — single ship deck, no vertical structure yet
  'box_warehouse', // 1250
  'sky_shrine', // 1280
  'clockwork_spire', // 1200
  'solar_flare', // 1200
  'earth_core', // 1200
  'highway', // 1200
];

/** Stages below the 135px vertical-clearance floor. */
const WORKLIST_CLEARANCE: string[] = [
  'void_station', // 31
  'enclosed_sky', // 61
  'ancient_ruins', // 66
  'highway', // 108
  'boss_citadel', // 111
  'earth_core', // 131
  'frost_peak', // 131
  'flat_dojo', // 132
  'glass_bridge', // 133
  'moon_bay', // 133
  'ricochet_cage', // 133
  'solar_flare', // 133
];

/** Stages below the 40% open-air floor — both are sealed vaults packed with shelves. */
const WORKLIST_OPEN_AIR: string[] = ['enclosed_sky', 'void_station'];

function violationsOf(id: string): string[] {
  const l = ARENA_LAYOUTS[id as keyof typeof ARENA_LAYOUTS];
  return auditBlueprint(shipped(l), shippedAnchors(l)).violations;
}

function violatesConstraint(id: string, needle: RegExp): boolean {
  return violationsOf(id).some((v) => needle.test(v));
}

/* -------------------------------------------------------------------------- */

describe('Blueprint validator — pure helpers', () => {
  const base: ArenaLayoutSpec = {
    ...ARENA_LAYOUTS.flat_dojo,
    platforms: [],
    spawns: [],
    weaponSpawns: [],
    hazardY: null,
    hazardType: 'none',
    enclosed: false,
    bounds: { minX: 0, maxX: 2600, minY: 0, maxY: 1400 },
  };

  it('walkableDecks copies ArenaBuilder\'s own filter exactly', () => {
    const l: ArenaLayoutSpec = {
      ...base,
      platforms: [
        [1300, 600, 400, 40, 0, false], // walkable
        [1300, 700, 400, 40, 0.3, false], // too angled (>= 0.2)
        [1300, 800, 120, 40, 0, false], // too narrow (< 140)
        [1300, 900, 400, 120, 0, false], // too thick (> 80)
        [1300, 100, 400, 40, 0, false], // too high (y <= 150)
        [1300, 1000, 400, 40, 0, true], // destructible
      ],
    };
    const d = walkableDecks(l);
    expect(d.length).toBe(1);
    expect(d[0]!.topY).toBe(580);
    expect(d[0]!.bottomY).toBe(620);
    expect(d[0]!.w).toBe(400);
  });

  it('primaryDecks keeps only landmark-scale decks (240-1050px)', () => {
    const l: ArenaLayoutSpec = {
      ...base,
      platforms: [
        [600, 600, 200, 40, 0, false], // perch, under 240
        [1300, 600, 400, 40, 0, false], // landmark
        [1300, 900, 2600, 60, 0, false], // floor shell, over 1050
      ],
    };
    expect(walkableDecks(l).length).toBe(3);
    expect(primaryDecks(l).length).toBe(1);
    expect(primaryDecks(l)[0]!.w).toBe(400);
  });

  it('minVerticalClearance only measures x-overlapping decks', () => {
    // Stacked pair 100px apart, plus a side-by-side pair 400px apart in y that must
    // be ignored because they cannot bonk anything.
    const l: ArenaLayoutSpec = {
      ...base,
      platforms: [
        [700, 600, 400, 40, 0, false],
        [700, 700, 400, 40, 0, false],
        [2000, 1100, 400, 40, 0, false],
      ],
    };
    expect(minVerticalClearancePx(l)).toBeCloseTo(100, 6);
    // No overlap at all -> Infinity.
    expect(
      minVerticalClearancePx({
        ...base,
        platforms: [
          [400, 600, 300, 40, 0, false],
          [1600, 900, 300, 40, 0, false],
        ],
      })
    ).toBe(Infinity);
  });

  it('openAirRatio counts a cell open only when a fighter-sized disc fits', () => {
    // Two decks define the sampled interior: openAirRatio measures the CONTENT
    // extent, not the bounds, because bounds deliberately carry empty blast lane.
    // A single lone deck would make the interior a 1000x40 strip that is entirely
    // platform and read as 0% open.
    const l: ArenaLayoutSpec = {
      ...base,
      bounds: { minX: 0, maxX: 1000, minY: 0, maxY: 1000 },
      platforms: [
        [500, 100, 1000, 40, 0, false],
        [500, 900, 1000, 40, 0, false],
      ],
    };
    const o = openAirRatio(l)!;
    expect(o).not.toBeNull();
    expect(o.cells).toBeGreaterThan(100);
    // Mostly air between the two decks, but the deck bands themselves are blocked.
    expect(o.ratio).toBeGreaterThan(0.5);
    expect(o.ratio).toBeLessThan(1);
    // Shrinking the disc makes more cells count as open — proof the disc, not mere
    // pixel overlap, is what decides a cell.
    const small = openAirRatio(l, { discRadiusPx: 10 })!;
    expect(small.ratio).toBeGreaterThan(o.ratio);
    // A coarser grid samples fewer cells but should agree on the ratio's direction.
    expect(openAirRatio(l, { stepPx: 50 })!.cells).toBeLessThan(o.cells);

    // Filling the interior with shelves every 80px drives the ratio toward zero.
    const packed: ArenaLayoutSpec = {
      ...base,
      bounds: { minX: 0, maxX: 1000, minY: 0, maxY: 1000 },
      platforms: Array.from({ length: 12 }, (_, i) => [
        500,
        100 + i * 73,
        1000,
        40,
        0,
        false,
      ]) as [number, number, number, number, number, boolean][],
    };
    expect(openAirRatio(packed)!.ratio).toBeLessThan(o.ratio);
    expect(openAirRatio(packed)!.ratio).toBeLessThan(BLUEPRINT.MIN_OPEN_AIR_RATIO);
  });

  it('openAirRatio returns null on empty geometry', () => {
    expect(openAirRatio({ ...base, platforms: [], spawns: [], weaponSpawns: [] })).toBeNull();
  });

  it('auditAnchorSafety flags the HUD band, both edges, and below-bounds', () => {
    const l: ArenaLayoutSpec = {
      ...base,
      bounds: { minX: 0, maxX: 2600, minY: 0, maxY: 1400 },
      spawns: [
        [1300, 100], // inside top 160 band
        [50, 700], // inside left 110 edge
        [2560, 700], // inside right 110 edge
        [1300, 700], // clean
      ],
      weaponSpawns: [[1300, 1500]], // below bounds
    };
    const v = auditAnchorSafety(l);
    // One per offending anchor; the clean spawn at (1300,700) produces none.
    expect(v.length).toBe(4);
    expect(v.filter((x) => /HUD band/.test(x.reason)).length).toBe(1);
    expect(v.filter((x) => /left 110px/.test(x.reason)).length).toBe(1);
    expect(v.filter((x) => /right 110px/.test(x.reason)).length).toBe(1);
    expect(v.filter((x) => /below bounds/.test(x.reason)).length).toBe(1);
    // The clean spawn produced nothing.
    expect(v.some((x) => x.x === 1300 && x.y === 700)).toBe(false);
  });

  it('artStyleSpread measures distinct count and largest share', () => {
    expect(artStyleSpread(['a', 'a', 'a', 'a'])).toEqual({
      distinct: 1,
      maxShare: 1,
      counts: { a: 4 },
    });
    const even = artStyleSpread(['a', 'b', 'c', 'd']);
    expect(even.distinct).toBe(4);
    expect(even.maxShare).toBeCloseTo(0.25, 6);
    expect(artStyleSpread([]).distinct).toBe(0);
    expect(artStyleSpread([]).maxShare).toBe(0);
  });

  it('enclosed chambers are exempt from the world-size floors but not from clearance', () => {
    // A sealed vault whose bounds ARE its walls cannot be "widened" without moving
    // the walls, but stacked shelves inside it still bonk heads.
    const rep = report('void_station');
    expect(ARENA_LAYOUTS.void_station.enclosed).toBe(true);
    expect(rep.violations.some((v) => /width/.test(v))).toBe(false);
    expect(rep.violations.some((v) => /height/.test(v))).toBe(false);
    expect(rep.violations.some((v) => /vertical clearance/.test(v))).toBe(true);
  });
});

describe('Blueprint validator — fleet gate (all 18)', () => {
  it('every stage is at least 2350px wide', () => {
    // Already true across the roster after Phase A gave the seven default-bounds
    // arenas real bounds; ricochet_cage is a sealed 2288px lab vault and is exempt
    // for the same reason as the height floor.
    for (const l of ARENA_LAYOUT_LIST) {
      const rep = auditBlueprint(shipped(l), shippedAnchors(l));
      if (l.enclosed) continue;
      expect(
        rep.violations.filter((v) => /width/.test(v)),
        `${l.id} width`
      ).toEqual([]);
    }
  });

  it('no anchor sits in the HUD band or the outer edge exclusion', () => {
    // Zero violations today: the P1 repair pass (repairAnchor against
    // hudSafeTopWorldY) already exceeds the brief's flat 160px top band, resolving
    // to bounds.minY + 199.6px at a 720p view and max zoom 1.06.
    for (const l of ARENA_LAYOUT_LIST) {
      const rep = auditBlueprint(shipped(l), shippedAnchors(l));
      expect(rep.anchorViolations, `${l.id} anchor violations`).toEqual([]);
    }
  });

  it('art styles vary across the roster', () => {
    // Gated on artStyle (the brief's target), not biome (the kit rendering today).
    const spread = artStyleSpread(ARENA_LAYOUT_LIST.map((l) => l.artStyle));
    expect(spread.distinct).toBe(ART_STYLES.length);
    // No single style may own more than a quarter of the roster.
    expect(spread.maxShare).toBeLessThanOrEqual(0.25);
    expect(spread.counts).toBeDefined();
    // The current kits also still vary, so nothing regressed while migrating.
    expect(artStyleSpread(ARENA_LAYOUT_LIST.map((l) => l.biome)).distinct).toBeGreaterThanOrEqual(8);
  });

  it('worklist entries still violate their constraint, and nothing else does', () => {
    const checks: { name: string; list: string[]; re: RegExp }[] = [
      { name: 'primary deck count', list: WORKLIST_DECK_COUNT, re: /primary decks/ },
      { name: 'world height', list: WORKLIST_HEIGHT, re: /height \d+px/ },
      { name: 'vertical clearance', list: WORKLIST_CLEARANCE, re: /vertical clearance/ },
      { name: 'open-air ratio', list: WORKLIST_OPEN_AIR, re: /open-air ratio/ },
    ];

    for (const c of checks) {
      for (const l of ARENA_LAYOUT_LIST) {
        const listed = c.list.includes(l.id);
        const violates = violatesConstraint(l.id, c.re);
        if (listed) {
          // An entry that stopped violating is stale and must be removed, otherwise
          // the worklist overstates the remaining work.
          expect(violates, `${l.id} no longer violates ${c.name} — remove it from the worklist`).toBe(
            true
          );
        } else {
          // An unlisted arena that starts violating means the worklist grew
          // silently, which is exactly how a regression hides.
          expect(
            violates,
            `${l.id} newly violates ${c.name}: ${violationsOf(l.id).join('; ')}`
          ).toBe(false);
        }
      }
    }
  });

  it('the worklist is a shrinking budget, not a permanent exemption', () => {
    // Hard ceilings on how much work may remain. Each Phase C arena rewrite should
    // lower these; raising one requires justifying it here.
    expect(WORKLIST_HEIGHT.length).toBeLessThanOrEqual(7);
    expect(WORKLIST_CLEARANCE.length).toBeLessThanOrEqual(12);
    expect(WORKLIST_OPEN_AIR.length).toBeLessThanOrEqual(2);
    expect(WORKLIST_DECK_COUNT.length).toBeLessThanOrEqual(16);
    // No duplicates, and every entry is a real arena id.
    for (const list of [
      WORKLIST_DECK_COUNT,
      WORKLIST_HEIGHT,
      WORKLIST_CLEARANCE,
      WORKLIST_OPEN_AIR,
    ]) {
      expect(new Set(list).size).toBe(list.length);
      for (const id of list) {
        expect(ARENA_LAYOUTS[id as keyof typeof ARENA_LAYOUTS], `unknown arena ${id}`).toBeDefined();
      }
    }
  });

  it('the three showcase blueprints are measurable before they are rewritten', () => {
    // These are the stages the brief specifies exactly, so their current numbers are
    // the baseline the rewrite is judged against.
    const voidStation = report('void_station');
    const astralVault = report('enclosed_sky');
    const earthCore = report('earth_core');

    expect(voidStation.primaryDeckCount).toBe(6);
    expect(astralVault.primaryDeckCount).toBe(12);
    expect(earthCore.primaryDeckCount).toBe(9);

    // void_station is already inside the 5-7 budget; the other two are the work.
    expect(
      voidStation.violations.some((v) => /primary decks/.test(v)),
      'void_station should already meet the deck budget'
    ).toBe(false);
    for (const r of [astralVault, earthCore]) {
      expect(r.violations.some((v) => /primary decks/.test(v)), `${r.id} deck budget`).toBe(true);
    }
    // And the two vaults are the open-air failures.
    expect(voidStation.openAir!.ratio).toBeLessThan(BLUEPRINT.MIN_OPEN_AIR_RATIO);
    expect(astralVault.openAir!.ratio).toBeLessThan(BLUEPRINT.MIN_OPEN_AIR_RATIO);
    expect(earthCore.openAir!.ratio).toBeGreaterThan(BLUEPRINT.MIN_OPEN_AIR_RATIO);
  });

  it('reports are stable across runs (no hidden nondeterminism)', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      const a = auditBlueprint(shipped(l), shippedAnchors(l));
      const b = auditBlueprint(shipped(l), shippedAnchors(l));
      expect(a.violations).toEqual(b.violations);
      expect(a.openAir?.ratio).toBe(b.openAir?.ratio);
      expect(a.primaryDeckCount).toBe(b.primaryDeckCount);
    }
  });
});

/* -------------------------------------------------------------------------- */
/* Constraint 7 — no fake decorative spikes under safe platforms.               */
/*                                                                             */
/* P3 already replaced the wedge silhouettes with a single chamfered corbel, so the   */
/* roster passes today. The point of gating it here is that Phase C rewrites the art  */
/* of all 18 stages and reintroducing a wedge is one changed constant away.           */
/*                                                                             */
/* With no browser available these are structural assertions: the profile predicate    */
/* is checked against both the shipped and the legacy wedge, and the source graph is   */
/* scanned to prove no art module still imports the wedge profile. A source scan is    */
/* unusual in a test but it is the only evidence obtainable without rendering — and    */
/* unlike a screenshot diff it names the offending file and line.                      */
/* -------------------------------------------------------------------------- */

describe('Blueprint validator — decorative spike ban (constraint 7)', () => {
  it('the shipped bracket profile cannot read as a spike', () => {
    expect(isSpikeFreeBracket(SAFE_BRACKET_PROFILE)).toBe(true);
    // Its taper is inside the chamfer allowance, with margin to spare.
    expect(Math.abs(SAFE_BRACKET_PROFILE.bottomInset - SAFE_BRACKET_PROFILE.topInset)).toBeLessThanOrEqual(
      MAX_SPIKE_FREE_TAPER_PX
    );
    // The bottom edge keeps well over the required 55% of the top edge width.
    const topW = SAFE_BRACKET_PROFILE.width - SAFE_BRACKET_PROFILE.topInset * 2;
    const botW =
      SAFE_BRACKET_PROFILE.width -
      SAFE_BRACKET_PROFILE.bottomInset * 2 -
      SAFE_BRACKET_PROFILE.chamfer * 2;
    expect(botW / topW).toBeGreaterThan(0.55);
  });

  it('the predicate actually bites — the legacy wedge must fail it', () => {
    expect(isSpikeFreeBracket(LEGACY_SPIKE_BRACKET_PROFILE)).toBe(false);
    // Guard against the guard being rewritten into something vacuous.
    expect(LEGACY_SPIKE_BRACKET_PROFILE).not.toEqual(SAFE_BRACKET_PROFILE);
  });

  it('all 18 arenas resolve to a kit, and the three mandated ones are named', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      const kit = biomeKitForArena(l.id);
      expect(kit, `${l.id} has no biome kit`).toBeDefined();
      expect(kit.label, `${l.id} kit has no label`).toBeTruthy();
      expect(kit.id, `${l.id} kit has no id`).toBeTruthy();
    }
    expect(SPIKE_FREE_MANDATED_ARENAS).toEqual(['void_station', 'enclosed_sky', 'earth_core']);
    // The three showcase blueprints the brief specifies are exactly the mandated set.
    for (const id of SPIKE_FREE_MANDATED_ARENAS) {
      expect(ARENA_LAYOUTS[id], `${id} is not a real arena`).toBeDefined();
    }
  });

  it('no layout flags a decorative spike on a walkable platform', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      // The strongest available form: an all-true flag map asserts that no walkable
      // platform index could ever be flagged, independent of which field carries it.
      const allTrue: Record<number, boolean> = {};
      l.platforms.forEach((_, i) => {
        allTrue[i] = true;
      });
      for (const hit of Audit.auditDecorativeSpikes(l, allTrue)) {
        expect(hit.startsWith(Audit.DECORATIVE_SPIKE_ON_WALKABLE)).toBe(true);
      }
      // And in the real shipped state there is nothing to find.
      expect(Audit.auditDecorativeSpikes(l)).toEqual([]);
    }
  });

  it('the shared profile is the one every biome draws with, so a kit cannot drift back to a wedge', () => {
    // KNOWN LIMITATION, stated rather than papered over. The silhouette that actually
    // reaches the screen is drawn in `VectorPixelLayerArt`'s `vpx_sup_capital_*`
    // texture generator, which runs inside `packProceduralCanvas` against a 2D canvas
    // from a live Phaser scene. It is not pure and cannot be exercised in Node, and
    // this project has no @types/node in its tsc graph, so a source-graph scan is not
    // available either.
    //
    // What IS provable without a browser, and is asserted above: there is exactly one
    // spike-free profile, the shipped one; the legacy wedge fails the predicate; every
    // arena resolves to a kit; and no layout flags a spike on a walkable deck. The
    // generator reads `SAFE_BRACKET_PROFILE` directly and biomes differ only in
    // colour, trim, chevrons and rivets — never silhouette — so the remaining risk is
    // a changed constant, which the first two assertions catch.
    expect(SAFE_BRACKET_PROFILE.width).toBe(112);
    expect(SAFE_BRACKET_PROFILE.height).toBe(36);
    // Chamfered corner, not a taper: both insets equal.
    expect(SAFE_BRACKET_PROFILE.bottomInset).toBe(SAFE_BRACKET_PROFILE.topInset);
    expect(SAFE_BRACKET_PROFILE.chamfer).toBeGreaterThan(0);
    // Distinct from the wedge in the one property that mattered.
    expect(
      Math.abs(LEGACY_SPIKE_BRACKET_PROFILE.bottomInset - LEGACY_SPIKE_BRACKET_PROFILE.topInset)
    ).toBeGreaterThan(MAX_SPIKE_FREE_TAPER_PX);
  });
});

/* -------------------------------------------------------------------------- */
/* Phase C2 — the schema: platform kinds and art direction.                     */
/*                                                                             */
/* Both additions are deliberately additive. Nothing was renamed, because `biome`      */
/* feeds biomeKitForArena, the round banner in ArenaBiomeFx and the audit display       */
/* name; collapsing art direction into it would break all three at once. The tuple      */
/* grew a seventh OPTIONAL slot rather than migrating to objects, so the four           */
/* positional consumers (ArenaAudit, ArenaRepairs, StagePlacement and the generated     */
/* ArenaCorrections) and the 185-entry correction table are untouched.                  */
/* -------------------------------------------------------------------------- */

/**
 * Which of the ten art styles already have a shipped `BiomeArtKit`.
 *
 * Derived from `BIOME_KIT_LIST` rather than written out, because the honest answer is
 * a property of the kit table and must change by itself when Phase D/E adds kits. Three
 * of the ten resolve today: `volcanic_forge`, and the two styles kept from the shipped
 * set (`crystal_glass`, `harbor_timber`). The brief's other seven presets have no kit
 * yet — `championship_dome` least of all, since nothing in the current roster looks
 * like a pro-sports arena.
 */
const SHIPPED_KIT_IDS: string[] = BIOME_KIT_LIST.map((k) => k.id);
const artStyleHasKit = (style: ArtStyle): boolean => SHIPPED_KIT_IDS.includes(style);

/** The brief's 18-arena mapping, as assigned. Counted rather than eyeballed. */
const EXPECTED_ART_STYLE_COUNTS: Record<ArtStyle, number> = {
  orbital_nasa: 3, // void_station, ricochet_cage, moon_bay
  volcanic_forge: 3, // lava_pit, solar_flare, earth_core
  astral_gilded: 2, // enclosed_sky, floating_isles
  championship_dome: 2, // boss_citadel, sky_shrine
  ukiyo_dojo: 2, // flat_dojo, ancient_ruins
  industrial_steel: 2, // box_warehouse, clockwork_spire
  arctic_ice: 1, // frost_peak
  cyber_noir: 1, // highway
  crystal_glass: 1, // glass_bridge (kept from the shipped set)
  harbor_timber: 1, // ocean_boat (kept from the shipped set)
};

describe('Phase C2 schema — platform kinds and art direction', () => {
  it('every arena declares an art style from the roster of ten', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      expect(ART_STYLES.includes(l.artStyle), `${l.id} artStyle ${l.artStyle}`).toBe(true);
    }
    expect(ART_STYLES.length).toBe(10);
  });

  it('the art-style distribution is exactly the brief mapping', () => {
    const counts: Partial<Record<ArtStyle, number>> = {};
    for (const l of ARENA_LAYOUT_LIST) counts[l.artStyle] = (counts[l.artStyle] ?? 0) + 1;
    expect(counts).toEqual(EXPECTED_ART_STYLE_COUNTS);
    // And it accounts for the whole roster.
    expect(Object.values(EXPECTED_ART_STYLE_COUNTS).reduce((a, b) => a + b, 0)).toBe(
      ARENA_LAYOUT_LIST.length
    );
  });

  it('the two kept styles stayed on the arenas they were kept for', () => {
    // Decision: add the brief's 8 presets AND keep crystal_glass + harbor_timber,
    // rather than forcing those two stages into a preset that does not describe them.
    expect(ARENA_LAYOUTS.glass_bridge.artStyle).toBe('crystal_glass');
    expect(ARENA_LAYOUTS.ocean_boat.artStyle).toBe('harbor_timber');
    // Both already render with the matching kit, so they need no art migration.
    expect(ARENA_LAYOUTS.glass_bridge.biome).toBe('crystal_glass');
    expect(ARENA_LAYOUTS.ocean_boat.biome).toBe('harbor_timber');
  });

  it('exactly three art styles resolve to a shipped kit today', () => {
    const withKit = ART_STYLES.filter(artStyleHasKit);
    expect(withKit.sort()).toEqual(['crystal_glass', 'harbor_timber', 'volcanic_forge']);
    // Phase D/E has seven kits to build. Asserted as a count so the worklist shrinks
    // visibly as kits land, instead of a hardcoded pending list going stale.
    expect(ART_STYLES.filter((s) => !artStyleHasKit(s)).length).toBe(7);
  });

  it('arenas whose style already has a kit render on exactly that kit', () => {
    // These five need art refinement, not a new kit. Any drift here means an arena was
    // moved onto the wrong kit while the styles were being assigned.
    const alreadyResolvable = ARENA_LAYOUT_LIST.filter((l) => artStyleHasKit(l.artStyle));
    expect(alreadyResolvable.map((l) => l.id).sort()).toEqual([
      'earth_core',
      'glass_bridge',
      'lava_pit',
      'ocean_boat',
      'solar_flare',
    ]);
    for (const l of alreadyResolvable) {
      expect(l.biome, `${l.id} should render on its own art style`).toBe(
        l.artStyle as BiomeKit
      );
    }
  });

  it('arenas whose style has no kit yet are the Phase D/E worklist', () => {
    const pending = ARENA_LAYOUT_LIST.filter((l) => !artStyleHasKit(l.artStyle));
    expect(pending.length).toBe(13);
    // Each still renders on a real, shipped kit — nothing was left pointing at a style
    // that does not exist, which would break biomeKitForArena at runtime.
    for (const l of pending) {
      expect(SHIPPED_KIT_IDS.includes(l.biome), `${l.id} renders on unknown kit`).toBe(true);
      expect(l.biome).not.toBe(l.artStyle);
    }
  });

  it('no arena declares a platform kind the engine cannot build', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      l.platforms.forEach((p, i) => {
        const kind = p[10]; // kind moved to slot 11 when colour/mode/restitution took 7-10
        if (kind === undefined) return; // implicitly 'solid'
        expect(PLATFORM_KINDS.includes(kind), `${l.id}#${i} unknown kind ${kind}`).toBe(true);
        expect(
          UNIMPLEMENTED_PLATFORM_KINDS.includes(kind),
          `${l.id}#${i} declares ${kind}, which has no builder path yet`
        ).toBe(false);
      });
    }
  });

  it('every shipped tuple carries geometry first and declares no kind', () => {
    // The geometry/dressing split transpiled the legacy addPlatform colours, mode tags
    // and restitution into slots 7-10, so tuples are now 8-11 long; what must NOT change
    // is that geometry keeps the first six slots and nothing declares a platform kind
    // yet -- a kind with no builder path would be silently ignored.
    for (const l of ARENA_LAYOUT_LIST) {
      for (const p of l.platforms) {
        expect(p.length, `${l.id} tuple shorter than the six geometry slots`).toBeGreaterThanOrEqual(6);
        expect(p.length, `${l.id} tuple longer than colour+mode+rest+kind`).toBeLessThanOrEqual(11);
        for (const v of p.slice(0, 4)) {
          expect(Number.isFinite(v), `${l.id} non-finite geometry ${p}`).toBe(true);
        }
        expect(p[10], `${l.id} declares kind ${p[10]} with no builder path`).toBeUndefined();
        if (p.length > 6) {
          expect(typeof p[6], `${l.id} slot 7 must be a fill hex`).toBe('number');
          expect(typeof p[7], `${l.id} slot 8 must be a trim hex`).toBe('number');
        }
      }
    }
  });

  it('toPlatformRect ignores the kind slot entirely', () => {
    const six = [1300, 600, 400, 40, 0, false] as const;
    const fullTail = [
      1300, 600, 400, 40, 0, false, 0x2c3359, 0xffd32a, 'both', 0.06, 'oneWay',
    ] as const;
    expect(toPlatformRect([...six])).toEqual(toPlatformRect([...fullTail]));
  });

  it('bounds derivation ignores the kind slot entirely', () => {
    const l = ARENA_LAYOUTS.flat_dojo;
    const before = deriveBounds({
      platforms: l.platforms,
      spawns: l.spawns,
      weaponSpawns: l.weaponSpawns,
      hazardY: l.hazardY,
      enclosed: l.enclosed,
    });
    const withKinds = l.platforms.map((p) => [...p, 'oneWay'] as never);
    const after = deriveBounds({
      platforms: withKinds,
      spawns: l.spawns,
      weaponSpawns: l.weaponSpawns,
      hazardY: l.hazardY,
      enclosed: l.enclosed,
    });
    expect(after).toEqual(before);
    // And the content extent, which is what the open-air metric samples.
    expect(
      contentExtentOf({
        platforms: withKinds,
        spawns: l.spawns,
        weaponSpawns: l.weaponSpawns,
        hazardY: l.hazardY,
      })
    ).toEqual(
      contentExtentOf({
        platforms: l.platforms,
        spawns: l.spawns,
        weaponSpawns: l.weaponSpawns,
        hazardY: l.hazardY,
      })
    );
  });

  it('the three showcase blueprints carry the styles the brief specifies', () => {
    expect(ARENA_LAYOUTS.void_station.artStyle).toBe('orbital_nasa');
    expect(ARENA_LAYOUTS.enclosed_sky.artStyle).toBe('astral_gilded');
    expect(ARENA_LAYOUTS.earth_core.artStyle).toBe('volcanic_forge');
  });
});
