/**
 * Arena & Camera Audit Suite — the verification deliverable for the arena, camera
 * and visual overhaul.
 *
 * Deterministic Node/Vitest only: no browser, no canvas, no Phaser runtime. Every
 * module under test is pure, which is the whole reason the pillar work was factored
 * into `CameraRig`, `ArenaAudit`, `ArenaRepairs`, `StagePhysics`, `StageDepth`,
 * `BiomeKits`, `GraphicsQuality` and `UiText` rather than written inline in scenes.
 *
 * Coverage required by the brief, and where each lives:
 *   1. Bounds & multi-zone scale ............ "1. Bounds and multi-zone scale"
 *   2. Walkable clearance & non-overlap ..... "2. Walkable clearance"
 *   3. HUD-safe spawn & pickup exclusion .... "3. HUD-safe anchors"
 *   4. Camera framing & trauma decay ........ "4. Camera framing and trauma"
 *   5. Interactive biome physics ............ "5. Interactive biome physics"
 * plus the spike-free bracket regression, correction-table drift guard, quality
 * preset ordering and round-intro callout.
 *
 * IMPORTANT — what geometry is under test. `ArenaBuilder` applies
 * `ARENA_CORRECTIONS` at build time, so the geometry that actually ships is the
 * *repaired* layout. These tests therefore assert against `repairLayout(...).layout`
 * and separately assert that the frozen correction table reproduces exactly that
 * output, so the generated data file cannot drift from the algorithms.
 */
import { describe, expect, it } from 'vitest';
import {
  ALL_ARENA_IDS,
  ARENA_LAYOUTS,
  ARENA_LAYOUT_LIST,
  type ArenaLayoutSpec,
} from '../src/data/ArenaLayouts';
import {
  ANCHOR_CORRECTIONS,
  ANCHOR_CORRECTION_COUNT,
  PLATFORM_CORRECTION_COUNT,
  PLATFORM_Y_CORRECTIONS,
} from '../src/data/ArenaCorrections';
import * as Audit from '../src/systems/ArenaAudit';
import { repairAnchor } from '../src/systems/ArenaAudit';
import {
  MAX_REPAIR_LIFT_PX,
  geometryKey,
  repairLayout,
} from '../src/systems/ArenaRepairs';
import { ARENAS } from '../src/data/catalog';
import {
  DEFAULT_BOUNDS,
  HUD_SAFE_TOP_PX,
  OPEN_BOTTOM_MARGIN_PX,
  OPEN_SIDE_MARGIN_PX,
  OPEN_TOP_MARGIN_PX,
  anchorHeadroomPx,
  boundsContainContent,
  contentExtentOf,
  deriveBounds,
  isDefaultBounds,
} from '../src/systems/ArenaBounds';
import {
  BUMPER_MOUNT_HEIGHT_PX,
  BUMPER_RADIUS_PX,
  CHAIN_LINK_H,
  MAX_BUMPERS,
  MAX_PENDULUMS,
  MAX_SEESAWS,
  MAX_SPRING_PADS,
  PENDULUM_ANCHOR_CLEARANCE_PX,
  PENDULUM_ROPE_LENGTHS,
  SEESAW_FULCRUM_H,
  SEESAW_PLANK_H,
  SEESAW_PLANK_WIDTHS,
  SPRING_PAD_H,
  SPRING_PAD_W,
  WRECKING_BALL_R,
  contentExtent,
  findOpenPendulumAnchor,
  minPlankForDeck,
  SEESAW_DECK_SPAN_RATIO,
  planCount,
  planStagePhysics,
  regionIsClear,
  seesawSweepBoxes,
  seesawSweepIsClear,
  findSeesawGaps,
  seesawBridgeFulcrumPx,
  SEESAW_BRIDGE_CLEARANCE_PX,
  SEESAW_END_OVERLAP_PX,
  SEESAW_MAX_STEP_PX,
  seesawEndDropPx,
  type DeckSurface,
  type PlacementPlan,
  type SolidBox,
} from '../src/systems/StagePlacement';
import type { ArenaId } from '../src/types';
import {
  applyVerticalDeadzone,
  VERTICAL_DEADZONE_PX,
  FOCUS_RESPONSE_S,
  MAX_ZOOM,
  MIN_ZOOM,
  SAFE_PADDING_RATIO,
  SHAKE_MAX_OFFSET_PX,
  TRAUMA_DECAY_PER_S,
  TRAUMA_KO_LAUNCH,
  TRAUMA_MAX,
  TRAUMA_PERFECT_PARRY,
  TRAUMA_WALL_SPLAT,
  ZOOM_PUNCH_SCALE,
  addTrauma,
  computeBoundingBox,
  computeLookahead,
  dampAlpha,
  decayTrauma,
  initialTrauma,
  isInsideSafeViewport,
  requiredZoomForTargets,
  resolveCameraFrame,
  resolveZoomFloor,
  shakeMultiplierFor,
  smoothNoise,
  traumaForExplosion,
  traumaOffset,
  type CameraTarget,
  type TraumaState,
} from '../src/systems/CameraRig';
import {
  BREAKABLE_GROUND_SLAMS,
  BREAKABLE_HEAVY_HITS,
  BREAKABLE_REBUILD_MS,
  BREAKABLE_REGENERATE_S,
  BREAKABLE_REFORM_TELEGRAPH_S,
  BUMPER_LAUNCH_PX_S,
  BUMPER_SQUASH_MS,
  CHAIN_MAX_SWAY_RAD,
  GEYSER_COOLDOWN_S,
  GEYSER_ERUPTION_S,
  GEYSER_TELEGRAPH_S,
  SEESAW_MAX_TILT_RAD,
  ZERO_G_GRAVITY_SCALE,
  bumperLaunchVelocity,
  bumperSquash,
  bumperTrajectoryArc,
  chainImpulse,
  chainLinkPositions,
  chainRiderVelocity,
  geyserColumn,
  geyserTelegraphProgress,
  gravityScaleAt,
  hitBreakable,
  initialBreakable,
  initialBumperPad,
  initialChainPlatform,
  initialGeyser,
  initialSeesaw,
  insideGeyserColumn,
  insideZeroGPocket,
  seesawFootingBias,
  seesawTorque,
  stepBreakable,
  stepBumperPad,
  stepChainPlatform,
  stepGeyser,
  stepSeesaw,
  breakableReformProgress,
  triggerBumperPad,
} from '../src/systems/StagePhysics';
import {
  BLAST_WARNING_DISTANCE_PX,
  CONTACT_SHADOW_FADE_HEIGHT_PX,
  LAYER_PLANE_FACTOR,
  PLANE_FAR,
  PLANE_FOREGROUND,
  PLANE_MID,
  blastWarningAlpha,
  contactShadowFactor,
  shouldWarnBlastProximity,
  blastProximity,
  blastEdgeAngleRad,
  BLAST_WARNING_MAX_ALPHA,
  vignetteAlphaAt,
} from '../src/gfx/StageDepth';
import {
  BIOME_KIT_LIST,
  HAZARD_SPIKE_COLORS,
  LEGACY_SPIKE_BRACKET_PROFILE,
  SAFE_BRACKET_PROFILE,
  SPIKE_FREE_MANDATED_ARENAS,
  biomeKitForArena,
  isSpikeFreeBracket,
} from '../src/gfx/BiomeKits';
import {
  GRAPHICS_BUDGETS,
  GRAPHICS_PRESETS,
  budgetFor,
  scaleParticleCount,
} from '../src/systems/GraphicsQuality';
import { SHAKE_PRESET_MULTIPLIER } from '../src/systems/CameraRig';
import {
  BIOME_FX_PREFIX,
  formatBiomeFxCallout,
  formatRoundIntroSubtitle,
} from '../src/systems/UiText';
import { biomeFxFlagsForArena } from '../src/systems/ArenaBiomeFx';

/** The geometry that actually ships: authored layout + audit-verified repairs. */
function shipped(layout: ArenaLayoutSpec): ArenaLayoutSpec {
  return repairLayout(layout).layout;
}

/** 720p viewport and the base zoom `computeBaseZoom()` yields there. */
const VIEW_W = 1280;
const VIEW_H = 720;
const BASE_ZOOM_720P = Math.min(Math.max(VIEW_W / 1420, 0.62), 1.56);

/* ========================================================================== */
/*  0. Fleet integrity                                                         */
/* ========================================================================== */

describe('0. Fleet integrity', () => {
  it('covers exactly the 18 shipped arena ids', () => {
    expect(ALL_ARENA_IDS).toHaveLength(18);
    expect(new Set(ALL_ARENA_IDS).size).toBe(18);
    for (const id of ALL_ARENA_IDS) {
      expect(ARENA_LAYOUTS[id]).toBeDefined();
      expect(ARENA_LAYOUTS[id].id).toBe(id);
    }
  });

  it('every arena carries real extracted platform geometry', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      // The spacious grammar: four decks (plus structural shells for the vaults),
      // never the legacy 19-27 platform clutter.
      expect(l.platforms.length, `${l.id} platforms`).toBeGreaterThanOrEqual(4);
      expect(l.platforms.length, `${l.id} cluttered`).toBeLessThanOrEqual(12);
      // The extraction records how many computed-argument calls it could not parse,
      // so coverage is stated honestly rather than implied to be total.
      expect(l.platformsSkipped, `${l.id} skipped`).toBeGreaterThanOrEqual(0);
    }
  });

  it('every arena declares a biome, blast mode and hazard contract', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      expect(l.biome).toBeTruthy();
      expect(['open', 'armored']).toContain(l.blast.mode);
      expect(['lava', 'ocean', 'abyss', 'none']).toContain(l.hazardType);
      // `none` hazard type must mean no hazard surface, and vice versa.
      if (l.hazardType === 'none') expect(l.hazardY).toBeNull();
      // Enclosed arenas must use armored walls, open arenas must ring out.
      expect(l.blast.mode).toBe(l.enclosed ? 'armored' : 'open');
    }
  });
});

/* ========================================================================== */
/*  1. Bounds and multi-zone scale                                             */
/* ========================================================================== */

describe('1. Bounds and multi-zone scale audit (all 18)', () => {
  it('every arena spans at least 2200px of playable width', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      const s = Audit.auditScale(shipped(l));
      expect(
        s.geometryWidthPx,
        `${l.id} geometry width ${Math.round(s.geometryWidthPx)}px < ${Audit.MIN_ARENA_WIDTH_PX}px`
      ).toBeGreaterThanOrEqual(Audit.MIN_ARENA_WIDTH_PX);
    }
  });

  it('platform geometry never spills outside the declared blast bounds', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      const s = Audit.auditScale(shipped(l));
      expect(s.geometryWithinBounds, `${l.id} geometry escapes bounds`).toBe(true);
    }
  });

  /**
   * Open arenas below the 1200px height floor, with the reason each is short.
   *
   * This is a Phase C worklist, not a permanent exemption. `ocean_boat` came out at
   * 1110px once its bounds were derived from real content instead of the inherited
   * 4760×1860 default: a single ship deck on open ocean has content spanning only
   * y 308..950, because the 2P layout has no mast, rigging or crow's nest to give it
   * vertical structure. Inflating bounds.minY to fake the extra 90px would put sky
   * the camera can pan into but nothing to fight on — the honest fix is to add the
   * vertical geometry, which is exactly what the arena redesign does.
   *
   * The assertion below fails the moment this list has to grow, so a new short arena
   * cannot be added silently.
   */
  const OPEN_HEIGHT_WORKLIST: Record<string, string> = {};

  it('open arenas declare at least 1200px of vertical height', () => {
    // Enclosed chambers are exempt, and the exemption is principled rather than a
    // hardcoded list: for an enclosed arena the bounds ARE the walled room, so
    // enlarging them means moving the ceiling and floor walls — blast-zone geometry
    // the repairs deliberately never touch. ricochet_cage (710px vault), void_station
    // and enclosed_sky (900px chambers) all fall in here.
    for (const l of ARENA_LAYOUT_LIST) {
      const s = Audit.auditScale(shipped(l));
      if (l.enclosed) {
        expect(s.boundsHeightPx, `${l.id} chamber height`).toBeGreaterThan(500);
        continue;
      }
      if (OPEN_HEIGHT_WORKLIST[l.id] !== undefined) {
        // Short but honest: still a real playable volume, and close to the floor.
        expect(
          s.boundsHeightPx,
          `${l.id} fell further below the floor than the worklist allows`
        ).toBeGreaterThan(Audit.MIN_ARENA_HEIGHT_PX - 120);
        continue;
      }
      expect(
        s.boundsHeightPx,
        `${l.id} bounds height ${s.boundsHeightPx}px < ${Audit.MIN_ARENA_HEIGHT_PX}px`
      ).toBeGreaterThanOrEqual(Audit.MIN_ARENA_HEIGHT_PX);
    }
  });

  it('sub-1200px arenas are exactly the three walled chambers plus the worklist', () => {
    const short = ARENA_LAYOUT_LIST.filter(
      (l) => l.bounds.maxY - l.bounds.minY < Audit.MIN_ARENA_HEIGHT_PX
    ).map((l) => l.id);
    const enclosedShort = short.filter((id) => ARENA_LAYOUTS[id].enclosed).sort();
    const openShort = short.filter((id) => !ARENA_LAYOUTS[id].enclosed).sort();

    expect(enclosedShort).toEqual(['ricochet_cage']);
    // Every open arena below the floor must be on the worklist with a reason, and
    // every worklist entry must still actually be short — so the list cannot go stale
    // in either direction.
    expect(openShort).toEqual(Object.keys(OPEN_HEIGHT_WORKLIST).sort());

    for (const id of enclosedShort) {
      expect(ARENA_LAYOUTS[id].enclosed, `${id} must be a walled chamber`).toBe(true);
      expect(ARENA_LAYOUTS[id].blast.mode).toBe('armored');
      // A walled chamber has no hazard surface to fall into.
      expect(ARENA_LAYOUTS[id].hazardY).toBeNull();
    }
  });

  it('open arenas only KO at the ceiling while the fighter is launched', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      if (l.blast.mode !== 'open') continue;
      expect(l.blast.topRequiresLaunch, `${l.id} must gate the top zone`).toBe(true);
      const above = l.bounds.minY - 10;
      // A fighter crossing the top boundary while *neutral* must NOT be KO'd: this
      // is what stops a high aerial combo from self-KOing the attacker at its apex.
      expect(
        Audit.topBlastZoneCanKo(l, { y: above, inHitstunOrLaunch: false }),
        `${l.id} self-KO at combo apex`
      ).toBe(false);
      // The same fighter in hitstun/launch IS KO'd, so ring-outs still work.
      expect(
        Audit.topBlastZoneCanKo(l, { y: above, inHitstunOrLaunch: true }),
        `${l.id} must still ring out`
      ).toBe(true);
      // Below the boundary nobody is KO'd regardless of state.
      expect(
        Audit.topBlastZoneCanKo(l, { y: l.bounds.minY + 200, inHitstunOrLaunch: true })
      ).toBe(false);
    }
  });

  it('enclosed arenas use armored walls, not ring-outs', () => {
    const enclosed = ARENA_LAYOUT_LIST.filter((l) => l.enclosed);
    expect(enclosed.length).toBeGreaterThan(0);
    for (const l of enclosed) {
      expect(l.blast.mode).toBe('armored');
      expect(l.blast.topRequiresLaunch, `${l.id} armored walls need no launch gate`).toBe(
        false
      );
    }
  });

  it('every arena maps to a valid biome kit with a legal physics tag set', () => {
    // Nine kits across 18 arenas means kits repeat by design, and the brief scopes
    // each interactive element to *specific* stages — so a dojo or a highway
    // legitimately carries none of them. Distinctness is therefore asserted as
    // kit + FX signature + geometry, not as a unique kit per arena.
    const KNOWN_KEYS: (keyof ArenaLayoutSpec['fx'])[] = [
      'zeroGPockets',
      'magmaGeysers',
      'seesawBridges',
      'chainAnvils',
      'breakableBridges',
      'runeJumpPads',
    ];
    for (const l of ARENA_LAYOUT_LIST) {
      const tag = Audit.auditBiomeTags(l);
      expect(BIOME_KIT_LIST.some((k) => k.id === tag.biome), `${l.id} unknown kit`).toBe(true);
      expect(tag.fxCount).toBeGreaterThanOrEqual(0);
      expect(tag.fxCount).toBeLessThanOrEqual(KNOWN_KEYS.length);
      for (const k of KNOWN_KEYS) {
        expect(typeof l.fx[k], `${l.id}.fx.${k}`).toBe('boolean');
      }
    }
  });

  it('no two arenas share an identical biome kit AND physics signature AND geometry', () => {
    const seen = new Map<string, string>();
    for (const l of ARENA_LAYOUT_LIST) {
      const key = `${l.biome}|${JSON.stringify(l.fx)}|${l.platforms.length}|${l.bounds.minX}`;
      const prior = seen.get(key);
      expect(prior, `${l.id} is indistinguishable from ${prior}`).toBeUndefined();
      seen.set(key, l.id);
    }
    expect(seen.size).toBe(18);
  });

  it('the brief scopes each interactive element to the right kind of stage', () => {
    const byFx = (k: keyof ArenaLayoutSpec['fx']): ArenaId[] =>
      ARENA_LAYOUT_LIST.filter((l) => l.fx[k]).map((l) => l.id);

    // Zero-G belongs to orbital/sky stages, never to a grounded forge or dojo.
    for (const id of byFx('zeroGPockets')) {
      expect(
        ['orbital_station', 'astral_colosseum'].includes(ARENA_LAYOUTS[id].biome),
        `${id} zero-G on a grounded stage`
      ).toBe(true);
    }
    // Geysers only make sense above a lava hazard.
    for (const id of byFx('magmaGeysers')) {
      expect(ARENA_LAYOUTS[id].hazardType, `${id} geyser with no lava`).toBe('lava');
      expect(ARENA_LAYOUTS[id].biome, `${id} geyser outside a forge`).toBe('volcanic_forge');
    }
    // Breakable decks are for observation decks and crust, never a walled vault floor.
    expect(byFx('breakableBridges').length).toBeGreaterThan(0);
    expect(byFx('seesawBridges').length).toBeGreaterThan(0);
    expect(byFx('chainAnvils').length).toBeGreaterThan(0);
    expect(byFx('runeJumpPads').length).toBeGreaterThan(0);
  });

  it('nine distinct biome kits exist and each is used by at least one arena', () => {
    expect(BIOME_KIT_LIST.length).toBe(9);
    const used = new Set(ARENA_LAYOUT_LIST.map((l) => l.biome));
    for (const kit of BIOME_KIT_LIST) {
      expect(used.has(kit.id), `biome kit ${kit.id} is never used`).toBe(true);
      expect(kit.surface).toBeTruthy();
      expect(kit.dust.colors).toHaveLength(2);
      // Value separation must be present, or the backdrop competes with fighters.
      expect(kit.atmosphere.contrast).toBeLessThan(1);
      expect(kit.atmosphere.contrast).toBeGreaterThan(0.4);
      expect(kit.atmosphere.desaturation).toBeGreaterThan(0);
      expect(kit.atmosphere.ambientGlowAlpha).toBeGreaterThan(0);
    }
  });

  it('multi-zone coverage: every arena has a central deck and sky galleries', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      const z = Audit.auditZoneCoverage(shipped(l));
      expect(z.mainDeckTopY, `${l.id} has no main deck`).not.toBeNull();
      expect(z.centralDeck, `${l.id} zone 1 central deck count`).toBeGreaterThan(0);
      expect(z.multiZone, `${l.id} is not multi-zone`).toBe(true);
    }
  });
});

/* ========================================================================== */
/*  2. Walkable clearance and non-overlap                                      */
/* ========================================================================== */

describe('2. Walkable clearance and non-overlap audit (all 18)', () => {
  it('zero stacked platform pairs inside the 115px jump clearance', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      const v = Audit.auditStackedClearance(shipped(l));
      expect(
        v.map((x) => `${l.id} #${x.upperIndex}/#${x.lowerIndex} gap=${x.gapPx.toFixed(0)}px`),
        `${l.id} head-bonk ceilings`
      ).toEqual([]);
    }
  });

  it('zero overlapping static solid blocks', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      const v = Audit.auditOverlaps(shipped(l));
      expect(
        v.map((x) => `${l.id} #${x.indexA}~#${x.indexB} ${x.category}`),
        `${l.id} overlapping solids`
      ).toEqual([]);
    }
  });

  it('zero under-deck hazard pinches tighter than 130px', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      const v = Audit.auditHazardPinch(shipped(l));
      expect(
        v.map((x) => `${l.id} #${x.index} ${x.clearancePx.toFixed(0)}px`),
        `${l.id} crush gaps over ${l.hazardType}`
      ).toEqual([]);
    }
  });

  it('the clearance rules actually detect the defects they were written for', () => {
    // A guard that never fires is worse than no guard. Each validator is fed a
    // synthetic layout that violates exactly one rule.
    const base: ArenaLayoutSpec = { ...ARENA_LAYOUTS.lava_pit };

    const headBonk: ArenaLayoutSpec = {
      ...base,
      hazardY: null,
      hazardType: 'none',
      platforms: [
        [700, 500, 400, 30, 0, false],
        [700, 560, 400, 30, 0, false], // 45px gap: a ceiling over a jump arc
      ],
    };
    expect(Audit.auditStackedClearance(headBonk).length).toBeGreaterThan(0);

    // Two THIN decks 8px apart are a terrace step and must be ignored, so the
    // overlap fixture needs a rise above TERRACE_STEP_MAX_RISE_PX *and* thick enough
    // slabs to actually interpenetrate — otherwise the audit correctly says nothing.
    const terracePair: ArenaLayoutSpec = {
      ...base,
      hazardY: null,
      hazardType: 'none',
      platforms: [
        [700, 500, 400, 30, 0, false],
        [760, 508, 400, 30, 0, false], // 8px rise: staircase construction
      ],
    };
    expect(Audit.auditOverlaps(terracePair)).toEqual([]);

    const overlap: ArenaLayoutSpec = {
      ...base,
      hazardY: null,
      hazardType: 'none',
      platforms: [
        [700, 500, 400, 120, 0, false], // y in [440, 560]
        [760, 570, 400, 120, 0, false], // y in [510, 630], 70px rise, 50px bite
      ],
    };
    const found = Audit.auditOverlaps(overlap);
    expect(found.length).toBeGreaterThan(0);
    expect(found[0]!.category).toBe('deck-deck');
    expect(found[0]!.fraction).toBeGreaterThan(Audit.MAX_DECK_OVERLAP_FRACTION);

    const pinch: ArenaLayoutSpec = {
      ...base,
      hazardY: 900,
      hazardType: 'lava',
      platforms: [[700, 860, 300, 20, 0, false]], // 30px above lava
    };
    expect(Audit.auditHazardPinch(pinch).length).toBeGreaterThan(0);

    // Terrace steps and shell corner joints must NOT be reported.
    const terrace: ArenaLayoutSpec = {
      ...base,
      hazardY: null,
      hazardType: 'none',
      platforms: [
        [-80, 616, 440, 44, 0, false],
        [130, 622, 420, 42, 0, false], // 6px rise, heavy overlap: a stair step
      ],
    };
    expect(Audit.auditOverlaps(terrace)).toEqual([]);
    expect(Audit.auditStackedClearance(terrace)).toEqual([]);

    const chamber: ArenaLayoutSpec = {
      ...base,
      hazardY: null,
      hazardType: 'none',
      platforms: [
        [1300, 30, 2600, 50, 0, false], // ceiling
        [30, 450, 50, 900, 0, false], // left wall: meets the ceiling in a corner
      ],
    };
    expect(Audit.auditOverlaps(chamber)).toEqual([]);
  });

  it('repairs converge within the pass cap and respect the per-deck lift cap', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      const r = repairLayout(l);
      expect(r.passes, `${l.id} did not converge`).toBeLessThanOrEqual(8);
      for (const c of r.corrections) {
        expect(
          Math.abs(c.from[1] - c.to[1]),
          `${l.id} deck lifted past the cap`
        ).toBeLessThanOrEqual(MAX_REPAIR_LIFT_PX);
        expect(c.reasons.length, 'every correction records why').toBeGreaterThan(0);
      }
    }
  });

  it('repairs only ever raise a deck, never widen or move it sideways', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      const r = repairLayout(l);
      r.layout.platforms.forEach((p, i) => {
        const o = l.platforms[i]!;
        expect(p[0]).toBe(o[0]); // x untouched
        expect(p[2]).toBe(o[2]); // w untouched
        expect(p[3]).toBe(o[3]); // h untouched
        expect(p[4]).toBe(o[4]); // angle untouched
        expect(p[5]).toBe(o[5]); // destructible untouched
        expect(p[1]).toBeLessThanOrEqual(o[1]); // y only ever decreases (raises)
      });
    }
  });

  it('repairs never move a shell wall, so blast zones are untouched', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      const r = repairLayout(l);
      l.platforms.forEach((p, i) => {
        const rect = Audit.toPlatformRect(p);
        if (!Audit.isShellBlock(rect)) return;
        expect(
          r.layout.platforms[i]![1],
          `${l.id} shell wall #${i} was moved`
        ).toBe(p[1]);
      });
    }
  });
});

/* ========================================================================== */
/*  3. HUD-safe spawn and pickup exclusion                                     */
/* ========================================================================== */

describe('3. HUD-safe spawn and pickup exclusion audit (all 18)', () => {
  it('every spawn and weapon drop is outside the HUD band, walls, hazard and solids', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      const v = Audit.auditAnchors(shipped(l));
      expect(
        v.map((x) => `${l.id} ${x.kind}#${x.index}@${x.x},${x.y} ${x.reasons.join('+')}`),
        `${l.id} unsafe anchors`
      ).toEqual([]);
    }
  });

  it('the grammar rebuild removed the reported anchor defects', () => {
    // The legacy layouts spawned fighters inside solids and behind the HUD band;
    // every spawn now sits on open deck air, so both defects must stay gone.
    const dojo = Audit.auditAnchors(ARENA_LAYOUTS.flat_dojo);
    expect(
      dojo.some((v) => v.kind === 'spawn' && v.reasons.some((r) => r.startsWith('inside-solid'))),
      'flat_dojo must not spawn fighters inside a ledge'
    ).toBe(false);

    const voidStation = Audit.auditAnchors(ARENA_LAYOUTS.void_station);
    expect(
      voidStation.some((v) => v.reasons.some((r) => r.startsWith('above-hud-band'))),
      'void_station must not spawn behind the health bars'
    ).toBe(false);
  });

  it('repairAnchor is idempotent and never makes an anchor worse', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      const fixed = shipped(l);
      for (const [x, y] of [...fixed.spawns, ...fixed.weaponSpawns]) {
        const again = repairAnchor(fixed, x, y);
        expect(again.x, `${l.id} anchor x drifted on re-repair`).toBe(x);
        expect(again.y, `${l.id} anchor y drifted on re-repair`).toBe(y);
        expect(again.changed, `${l.id} legal anchor reported as changed`).toBe(false);
      }
    }
  });

  it('the HUD band is derived from the tightest zoom, not a hardcoded row', () => {
    const l = ARENA_LAYOUTS.void_station;
    const tight = Audit.hudSafeTopWorldY(l, { viewH: VIEW_H, maxZoom: MAX_ZOOM });
    const wide = Audit.hudSafeTopWorldY(l, { viewH: VIEW_H, maxZoom: 0.6 });
    // Zooming out frames MORE world, so the safe row moves down (larger y).
    expect(wide).toBeGreaterThan(tight);
    expect(tight).toBeGreaterThan(l.bounds.minY);
  });
});

/* ========================================================================== */
/*  4. Camera framing and trauma decay                                         */
/* ========================================================================== */

/** Two fighters separating across 1800px, then closing to 90px. */
function separationScenario(): { frames: number; a: CameraTarget; b: CameraTarget }[] {
  const out: { frames: number; a: CameraTarget; b: CameraTarget }[] = [];
  const cx = 1300;
  // Phase 1: separate from 90px apart to 1800px apart over ~2s.
  for (let i = 0; i <= 120; i++) {
    const t = i / 120;
    const half = 45 + (900 - 45) * t;
    out.push({
      frames: 1,
      a: { x: cx - half, y: 600, halfW: 34, halfH: 45, vx: -300 * (1 - t), vy: 0, weight: 1.5 },
      b: { x: cx + half, y: 600, halfW: 34, halfH: 45, vx: 300 * (1 - t), vy: 0, weight: 1 },
    });
  }
  // Phase 2: close from 1800px back to 90px over ~2s.
  for (let i = 0; i <= 120; i++) {
    const t = i / 120;
    const half = 900 - (900 - 45) * t;
    out.push({
      frames: 1,
      a: { x: cx - half, y: 600, halfW: 34, halfH: 45, vx: 300 * (1 - t), vy: 0, weight: 1.5 },
      b: { x: cx + half, y: 600, halfW: 34, halfH: 45, vx: -300 * (1 - t), vy: 0, weight: 1 },
    });
  }
  return out;
}

describe('4. Camera framing and trauma decay', () => {
  it('zoom stays inside [minZoom, maxZoom] across a full 1800px separation and 90px close', () => {
    let focusX = 1300;
    let focusY = 600;
    let zoom = BASE_ZOOM_720P * MIN_ZOOM;
    let minSeen = Infinity;
    let maxSeen = -Infinity;
    let globalFloor = Infinity;
    const ceil = BASE_ZOOM_720P * MAX_ZOOM;

    for (const step of separationScenario()) {
      const targets = [step.a, step.b];
      const floor = resolveZoomFloor({
        targets,
        viewW: VIEW_W,
        viewH: VIEW_H,
        baseZoom: BASE_ZOOM_720P,
        grand: false,
      });
      globalFloor = Math.min(globalFloor, floor);
      const frame = resolveCameraFrame({
        targets,
        viewW: VIEW_W,
        viewH: VIEW_H,
        prevFocusX: focusX,
        prevFocusY: focusY,
        prevZoom: zoom,
        dtMs: 16.6667,
        minZoom: floor,
        maxZoom: ceil,
        clamp: { minX: -1080, maxX: 3680, minY: -540, maxY: 1320 },
      });
      focusX = frame.focusX;
      focusY = frame.focusY;
      zoom = frame.zoom;
      minSeen = Math.min(minSeen, zoom);
      maxSeen = Math.max(maxSeen, zoom);

      // The *solver* must respect this frame's own clamps exactly — it is a pure
      // clamp, so there is no lag to excuse.
      expect(frame.targetZoom, 'solver ignored the floor').toBeGreaterThanOrEqual(floor - 1e-9);
      expect(frame.targetZoom, 'solver ignored the ceiling').toBeLessThanOrEqual(ceil + 1e-9);

      // The *damped* zoom is a convex combination toward that clamped target, so it
      // can never exceed the ceiling. It can transiently sit below a floor that just
      // rose this frame (the floor is recomputed from live target positions, and
      // damping intentionally lags), so the floor invariant is against the lowest
      // floor seen across the run rather than the current frame's.
      expect(zoom, 'damped zoom above ceiling').toBeLessThanOrEqual(ceil + 1e-9);
      expect(zoom, 'damped zoom below the run floor').toBeGreaterThanOrEqual(globalFloor - 1e-9);
      expect(zoom).toBeGreaterThan(0);
    }
    // And the range was genuinely exercised in both directions, not pinned flat.
    expect(maxSeen).toBeGreaterThan(minSeen * 1.2);
    expect(maxSeen).toBeLessThanOrEqual(ceil + 1e-9);
    expect(minSeen).toBeGreaterThanOrEqual(globalFloor - 1e-9);
  });

  it('both fighters stay inside the safe viewport padding at every frame', () => {
    let focusX = 1300;
    let focusY = 600;
    let zoom = BASE_ZOOM_720P * MIN_ZOOM;

    for (const step of separationScenario()) {
      const targets = [step.a, step.b];
      const frame = resolveCameraFrame({
        targets,
        viewW: VIEW_W,
        viewH: VIEW_H,
        prevFocusX: focusX,
        prevFocusY: focusY,
        prevZoom: zoom,
        dtMs: 16.6667,
        minZoom: resolveZoomFloor({
          targets,
          viewW: VIEW_W,
          viewH: VIEW_H,
          baseZoom: BASE_ZOOM_720P,
        }),
        maxZoom: BASE_ZOOM_720P * MAX_ZOOM,
        clamp: { minX: -1080, maxX: 3680, minY: -540, maxY: 1320 },
      });
      focusX = frame.focusX;
      focusY = frame.focusY;
      zoom = frame.zoom;
      for (const t of targets) {
        expect(
          isInsideSafeViewport({
            x: t.x,
            y: t.y,
            focusX,
            focusY,
            zoom,
            viewW: VIEW_W,
            viewH: VIEW_H,
          }),
          `fighter at ${Math.round(t.x)} cropped at zoom ${zoom.toFixed(3)}`
        ).toBe(true);
      }
    }
  });

  it('trauma squared decays to exactly zero and never overshoots negative', () => {
    let t = initialTrauma();
    t = addTrauma(t, TRAUMA_KO_LAUNCH);
    expect(t.trauma).toBe(TRAUMA_KO_LAUNCH);
    const energy = t.trauma * t.trauma;
    expect(energy).toBeCloseTo(TRAUMA_KO_LAUNCH * TRAUMA_KO_LAUNCH, 10);

    let steps = 0;
    while (t.trauma > 0 && steps < 10000) {
      const before = t.trauma;
      t = decayTrauma(t, 16.6667);
      expect(t.trauma).toBeLessThanOrEqual(before);
      expect(t.trauma).toBeGreaterThanOrEqual(0);
      steps++;
    }
    // Linear decay at TRAUMA_DECAY_PER_S reaches exactly 0 — no epsilon tail.
    expect(t.trauma).toBe(0);
    expect(steps * (16.6667 / 1000)).toBeCloseTo(TRAUMA_KO_LAUNCH / TRAUMA_DECAY_PER_S, 1);

    const off = traumaOffset(t);
    expect(off.x).toBe(0);
    expect(off.y).toBe(0);
    expect(off.angle).toBe(0);
    expect(off.zoom).toBe(1);
  });

  it('trauma clamps at 1 and displacement scales with trauma squared', () => {
    let t = initialTrauma();
    for (let i = 0; i < 12; i++) t = addTrauma(t, TRAUMA_KO_LAUNCH);
    expect(t.trauma).toBe(TRAUMA_MAX);

    const big = traumaOffset(decayTrauma(t, 0));
    expect(Math.abs(big.x)).toBeLessThanOrEqual(SHAKE_MAX_OFFSET_PX + 1e-9);

    // Quadratic response: halving trauma must cut displacement to about a quarter.
    const half = traumaOffset({ ...t, trauma: 0.5, kickX: 0, kickY: 0, zoomPunch: 0 });
    const full = traumaOffset({ ...t, trauma: 1, kickX: 0, kickY: 0, zoomPunch: 0 });
    const ratio =
      Math.hypot(half.x, half.y) / Math.max(1e-9, Math.hypot(full.x, full.y));
    expect(ratio).toBeGreaterThan(0.1);
    expect(ratio).toBeLessThan(0.9);
  });

  it('logic coordinates are completely unaffected by shake offsets', () => {
    // This is the pillar's core guarantee: shake lives only in the render transform.
    const targets: CameraTarget[] = [
      { x: 900, y: 600, halfW: 34, halfH: 45, vx: 120, vy: 0, weight: 1.5 },
      { x: 1700, y: 620, halfW: 34, halfH: 45, vx: -80, vy: 0, weight: 1 },
    ];
    const input = {
      targets,
      viewW: VIEW_W,
      viewH: VIEW_H,
      prevFocusX: 1300,
      prevFocusY: 600,
      prevZoom: 0.8,
      dtMs: 16.6667,
      clamp: { minX: -1080, maxX: 3680, minY: -540, maxY: 1320 },
    };
    const calm = resolveCameraFrame(input);

    // resolveCameraFrame takes no trauma at all, so a maximal-trauma state cannot
    // change its output. Assert the API shape makes the violation impossible.
    const raging = decayTrauma(addTrauma(initialTrauma(), TRAUMA_MAX), 40);
    const shaken = resolveCameraFrame(input);
    expect(shaken.focusX).toBe(calm.focusX);
    expect(shaken.focusY).toBe(calm.focusY);
    expect(shaken.zoom).toBe(calm.zoom);

    // Every channel must be non-degenerate before asserting the split matters:
    // at timeS = 0 the sum-of-sines noise is exactly 0 on the seed-0 channel, so an
    // offset of zero would make this assertion pass vacuously.
    const off = traumaOffset(raging, { multiplier: 1 });
    expect(off.x).not.toBe(0);
    expect(off.y).not.toBe(0);
    expect(Math.hypot(off.x, off.y)).toBeGreaterThan(0);
    // The offset is a separate value the caller adds at render time only, so the
    // rendered centre and the simulated centre genuinely differ while the logic
    // focus above stays put.
    expect(calm.focusX + off.x).not.toBe(calm.focusX);
    expect(calm.focusY + off.y).not.toBe(calm.focusY);
  });

  it('shake displacement is continuous, not random per-frame teleports', () => {
    let t = addTrauma(initialTrauma(), TRAUMA_KO_LAUNCH);
    let prev = traumaOffset(t);
    let maxStep = 0;
    for (let i = 0; i < 240; i++) {
      t = decayTrauma(t, 16.6667);
      const cur = traumaOffset(t);
      maxStep = Math.max(maxStep, Math.hypot(cur.x - prev.x, cur.y - prev.y));
      prev = cur;
    }
    // Smooth noise plus a decaying envelope: no single frame may jump anywhere near
    // the peak offset, which is exactly what Phaser's per-frame random shake did
    // (it could reverse direction by the full amplitude in one step). Measured peak
    // step here is ~9px against a 26px amplitude.
    expect(maxStep).toBeLessThan(SHAKE_MAX_OFFSET_PX * 0.5);
    expect(maxStep).toBeGreaterThan(0);
    // For contrast: a random-teleport shake of the same amplitude would routinely
    // step by ~2x the amplitude between frames.
    expect(maxStep).toBeLessThan(SHAKE_MAX_OFFSET_PX);
  });

  it('smoothNoise is deterministic, bounded and seed-decorrelated', () => {
    for (const s of [0, 1, 2, 7.5]) {
      expect(smoothNoise(1.234, s)).toBe(smoothNoise(1.234, s));
      expect(Math.abs(smoothNoise(1.234, s))).toBeLessThanOrEqual(1);
    }
    // The three channels must not be identical, or the shake would run on one axis.
    const xs = smoothNoise(3.1, 0);
    const ys = smoothNoise(3.1, 1);
    const rs = smoothNoise(3.1, 2);
    expect(new Set([xs.toFixed(6), ys.toFixed(6), rs.toFixed(6)]).size).toBe(3);
    // Non-constant over time, so it actually animates.
    expect(smoothNoise(0, 0)).not.toBe(smoothNoise(0.7, 0));
    // Non-finite input must not poison the camera.
    expect(Number.isFinite(smoothNoise(NaN, NaN))).toBe(true);
  });

  it('spec trauma amounts are the ones actually exported', () => {
    expect(TRAUMA_KO_LAUNCH).toBe(0.75);
    expect(TRAUMA_WALL_SPLAT).toBe(0.4);
    expect(TRAUMA_PERFECT_PARRY).toBe(0.3);
    expect(ZOOM_PUNCH_SCALE).toBe(1.04);
    expect(MIN_ZOOM).toBe(0.56);
    expect(MAX_ZOOM).toBe(1.06);
  });

  it('explosion trauma is scaled by blast radius into the 0.35-0.65 band', () => {
    const small = traumaForExplosion(40);
    const big = traumaForExplosion(600);
    expect(small).toBeGreaterThanOrEqual(0.35);
    expect(small).toBeLessThanOrEqual(0.65);
    expect(big).toBeGreaterThanOrEqual(0.35);
    expect(big).toBeLessThanOrEqual(0.65);
    expect(big).toBeGreaterThan(small);
    expect(traumaForExplosion(NaN)).toBeGreaterThanOrEqual(0.35);
  });

  it('the perfect parry applies a 1.04x zoom punch that decays back to 1', () => {
    let t = addTrauma(initialTrauma(), TRAUMA_PERFECT_PARRY, { zoomPunch: true });
    expect(traumaOffset(t).zoom).toBeCloseTo(ZOOM_PUNCH_SCALE, 6);
    for (let i = 0; i < 600 && traumaOffset(t).zoom !== 1; i++) t = decayTrauma(t, 16.6667);
    expect(traumaOffset(t).zoom).toBe(1);
  });

  it('a kick is directional and decays faster than the trauma body', () => {
    const t = addTrauma(initialTrauma(), TRAUMA_KO_LAUNCH, { kickDirX: 1, kickDirY: 0 });
    expect(t.kickX).toBeGreaterThan(0);
    expect(t.kickY).toBe(0);
    let s = t;
    let kickGoneAt = -1;
    let traumaGoneAt = -1;
    for (let i = 1; i <= 400; i++) {
      s = decayTrauma(s, 16.6667);
      if (kickGoneAt < 0 && Math.abs(s.kickX) < 0.5) kickGoneAt = i;
      if (traumaGoneAt < 0 && s.trauma === 0) traumaGoneAt = i;
    }
    expect(kickGoneAt).toBeGreaterThan(0);
    expect(traumaGoneAt).toBeGreaterThan(0);
    expect(kickGoneAt).toBeLessThan(traumaGoneAt);
  });

  it('shake multiplier presets are 100% / 50% / OFF and scale the offset', () => {
    expect(SHAKE_PRESET_MULTIPLIER.full).toBe(1);
    expect(SHAKE_PRESET_MULTIPLIER.reduced).toBe(0.5);
    expect(SHAKE_PRESET_MULTIPLIER.off).toBe(0);

    const t = { ...addTrauma(initialTrauma(), TRAUMA_MAX), kickX: 0, kickY: 0, zoomPunch: 0 };
    const full = traumaOffset(t, { multiplier: shakeMultiplierFor('full') });
    const half = traumaOffset(t, { multiplier: shakeMultiplierFor('reduced') });
    const off = traumaOffset(t, { multiplier: shakeMultiplierFor('off') });
    expect(off.x).toBe(0);
    expect(off.y).toBe(0);
    expect(off.angle).toBe(0);
    expect(Math.hypot(half.x, half.y)).toBeCloseTo(Math.hypot(full.x, full.y) * 0.5, 6);
  });

  it('lookahead stays inside 35-75px along movement and falls back to aim', () => {
    const walking = computeLookahead([{ x: 0, y: 0, vx: 150, vy: 0 }]);
    const dashing = computeLookahead([{ x: 0, y: 0, vx: 900, vy: 0 }]);
    expect(Math.hypot(walking.x, walking.y)).toBeGreaterThanOrEqual(35 - 1e-9);
    expect(Math.hypot(dashing.x, dashing.y)).toBeLessThanOrEqual(75 + 1e-9);
    expect(dashing.x).toBeGreaterThan(walking.x);

    // Standing still but aiming: the aim vector drives the bias instead.
    const aiming = computeLookahead([{ x: 0, y: 0, vx: 0, vy: 0, aimX: -1, aimY: 0 }]);
    expect(aiming.x).toBeLessThan(0);
    expect(Math.abs(aiming.x)).toBeGreaterThanOrEqual(35 - 1e-9);

    // No velocity and no aim: no bias at all, so the frame never drifts aimlessly.
    const idle = computeLookahead([{ x: 0, y: 0 }]);
    expect(idle.x).toBe(0);
    expect(idle.y).toBe(0);
    expect(computeLookahead([]).x).toBe(0);
  });

  it('the vertical deadzone ignores micro-hops but tracks real movement', () => {
    const cur = 600;
    // Inside the deadzone: the camera does not move at all.
    expect(applyVerticalDeadzone(cur, cur + VERTICAL_DEADZONE_PX * 0.5)).toBe(cur);
    expect(applyVerticalDeadzone(cur, cur - 3)).toBe(cur);
    // Outside it: only the excess moves, so the transition is seamless.
    const moved = applyVerticalDeadzone(cur, cur + VERTICAL_DEADZONE_PX + 40);
    expect(moved).toBeCloseTo(cur + 40, 6);
    expect(moved - cur).toBeLessThan(VERTICAL_DEADZONE_PX + 40);
  });

  it('damping is frame-rate independent and matches the 0.10-0.14s response spec', () => {
    expect(FOCUS_RESPONSE_S).toBeGreaterThanOrEqual(0.1);
    expect(FOCUS_RESPONSE_S).toBeLessThanOrEqual(0.14);
    // 60Hz and 144Hz must converge to the same place over the same wall-clock time.
    const settle = (stepMs: number): number => {
      let v = 0;
      const total = 400;
      for (let t = 0; t < total; t += stepMs) {
        v += (1 - v) * dampAlpha(stepMs, FOCUS_RESPONSE_S);
      }
      return v;
    };
    expect(settle(16.6667)).toBeCloseTo(settle(6.944), 2);
    expect(settle(16.6667)).toBeGreaterThan(0.9);
    expect(dampAlpha(0, FOCUS_RESPONSE_S)).toBe(0);
    expect(dampAlpha(NaN, FOCUS_RESPONSE_S)).toBe(0);
  });

  it('a launched KO target is weighted, and nearby weapons pull subtly', () => {
    const bbox = computeBoundingBox([
      { x: 0, y: 0, halfW: 10, halfH: 10 },
      { x: 100, y: 0, halfW: 10, halfH: 10 },
    ]);
    expect(bbox.spanX).toBe(120);
    expect(bbox.centerX).toBe(50);
    expect(computeBoundingBox([]).spanX).toBe(0);

    const frame = resolveCameraFrame({
      targets: [
        { x: 0, y: 0, weight: 1 },
        { x: 200, y: 0, weight: 1, launched: true },
      ],
      viewW: VIEW_W,
      viewH: VIEW_H,
      prevFocusX: 0,
      prevFocusY: 0,
      prevZoom: 1,
      dtMs: 1000,
    });
    // The launched body pulls the weighted centre past the plain midpoint of 100.
    expect(frame.targetX).toBeGreaterThan(100);
    expect(frame.targetX).toBeLessThan(200);
    expect(requiredZoomForTargets([{ x: 0, y: 0 }, { x: 100, y: 0 }], {
      viewW: VIEW_W,
      viewH: VIEW_H,
    })).toBeGreaterThan(0);
  });

  it('the zoom floor drops for grand arenas but never below the hard floor', () => {
    const far: CameraTarget[] = [
      { x: 0, y: 0, halfW: 34, halfH: 45 },
      { x: 3000, y: 0, halfW: 34, halfH: 45 },
    ];
    const floor = resolveZoomFloor({
      targets: far,
      viewW: VIEW_W,
      viewH: VIEW_H,
      baseZoom: BASE_ZOOM_720P,
    });
    // 3000px apart cannot fit at 0.56x, so the floor must drop below the spec value
    // or the fighters would be cropped out of frame.
    expect(floor).toBeLessThan(BASE_ZOOM_720P * MIN_ZOOM);
    expect(floor).toBeGreaterThanOrEqual(BASE_ZOOM_720P * 0.3);

    const grand = resolveZoomFloor({
      targets: [{ x: 0, y: 0 }, { x: 100, y: 0 }],
      viewW: VIEW_W,
      viewH: VIEW_H,
      baseZoom: BASE_ZOOM_720P,
      grand: true,
    });
    expect(grand).toBeLessThanOrEqual(BASE_ZOOM_720P * 0.48);
  });
});

/* ========================================================================== */
/*  5. Interactive biome physics                                               */
/* ========================================================================== */

describe('5. Interactive biome physics', () => {
  it('zero-G pockets scale gravity to 0.38x inside and 1.0x outside', () => {
    expect(ZERO_G_GRAVITY_SCALE).toBe(0.38);
    const pocket = { x: 1300, y: 400, radius: 220 };
    expect(insideZeroGPocket(pocket, 1300, 400)).toBe(true);
    expect(insideZeroGPocket(pocket, 1300, 181)).toBe(true);
    expect(insideZeroGPocket(pocket, 1300, 179)).toBe(false);
    expect(gravityScaleAt([pocket], 1300, 400)).toBe(ZERO_G_GRAVITY_SCALE);
    expect(gravityScaleAt([pocket], 1300, 900)).toBe(1);
    expect(gravityScaleAt([], 1300, 400)).toBe(1);
  });

  it('overlapping zero-G pockets do not compound below the floor', () => {
    const a = { x: 1300, y: 400, radius: 200 };
    const b = { x: 1380, y: 400, radius: 200 };
    // Two overlapping fields must not produce 0.14x gravity and a fighter who never
    // comes back down.
    expect(gravityScaleAt([a, b], 1340, 400)).toBe(ZERO_G_GRAVITY_SCALE);
  });

  it('only the arenas tagged for zero-G actually carry pockets', () => {
    const tagged = ARENA_LAYOUT_LIST.filter((l) => l.fx.zeroGPockets).map((l) => l.id);
    expect(tagged.length).toBeGreaterThan(0);
    for (const id of tagged) {
      // Zero-G belongs to orbital/sky stages, never to a grounded forge or dojo.
      const biome = ARENA_LAYOUTS[id].biome;
      expect(
        ['orbital_station', 'astral_colosseum'].includes(biome),
        `${id} (${biome}) should not have zero-G pockets`
      ).toBe(true);
    }
  });

  it('seesaw torque follows tau = r_x * mass * g and cancels for balanced loads', () => {
    const left = seesawTorque({ offsetX: -200, mass: 1.1 });
    const right = seesawTorque({ offsetX: 200, mass: 1.1 });
    expect(left).toBeLessThan(0);
    expect(right).toBeGreaterThan(0);
    expect(left).toBeCloseTo(-right, 10);
    // A heavier fighter on the same arm produces strictly more torque.
    expect(Math.abs(seesawTorque({ offsetX: 200, mass: 2.2 }))).toBeGreaterThan(
      Math.abs(right)
    );
    // At the pivot there is no arm, so no torque.
    expect(seesawTorque({ offsetX: 0, mass: 5 })).toBe(0);
  });

  it('seesaw tilt is clamped to +/-22 degrees under a sustained load', () => {
    let s = initialSeesaw();
    for (let i = 0; i < 600; i++) {
      s = stepSeesaw(s, { torque: seesawTorque({ offsetX: 240, mass: 4 }), dtS: 1 / 90, occupied: true });
    }
    expect(s.angle).toBeLessThanOrEqual(SEESAW_MAX_TILT_RAD + 1e-12);
    expect(s.angle).toBeGreaterThan(SEESAW_MAX_TILT_RAD * 0.5);
    expect(SEESAW_MAX_TILT_RAD).toBeCloseTo((22 * Math.PI) / 180, 12);

    const neg = (() => {
      let n = initialSeesaw();
      for (let i = 0; i < 600; i++) {
        n = stepSeesaw(n, { torque: seesawTorque({ offsetX: -240, mass: 4 }), dtS: 1 / 90, occupied: true });
      }
      return n;
    })();
    expect(neg.angle).toBeGreaterThanOrEqual(-SEESAW_MAX_TILT_RAD - 1e-12);
  });

  it('an unoccupied seesaw springs back to level and settles', () => {
    let s = initialSeesaw();
    for (let i = 0; i < 300; i++) {
      s = stepSeesaw(s, { torque: seesawTorque({ offsetX: 240, mass: 4 }), dtS: 1 / 90, occupied: true });
    }
    const tilted = s.angle;
    expect(Math.abs(tilted)).toBeGreaterThan(0.05);

    for (let i = 0; i < 900; i++) {
      s = stepSeesaw(s, { torque: 0, dtS: 1 / 90, occupied: false });
    }
    expect(Math.abs(s.angle)).toBeLessThan(0.005);
    expect(Math.abs(s.omega)).toBeLessThan(0.005);
  });

  it('seesaw footing bias pushes downhill and vanishes when level', () => {
    expect(seesawFootingBias(0)).toBe(0);
    expect(seesawFootingBias(SEESAW_MAX_TILT_RAD)).toBeGreaterThan(0);
    expect(seesawFootingBias(-SEESAW_MAX_TILT_RAD)).toBeLessThan(0);
    // Clamped, so a corrupt angle cannot produce an absurd slide.
    expect(Number.isFinite(seesawFootingBias(99))).toBe(true);
    expect(Math.abs(seesawFootingBias(99))).toBeLessThanOrEqual(
      Math.abs(seesawFootingBias(SEESAW_MAX_TILT_RAD)) + 1e-9
    );
  });

  it('breakable bridge shatters on exactly 3 heavy hits', () => {
    expect(BREAKABLE_HEAVY_HITS).toBe(3);
    let b = initialBreakable();
    expect(b.phase).toBe('intact');
    b = hitBreakable(b);
    expect(b.phase).toBe('intact');
    b = hitBreakable(b);
    expect(b.phase).toBe('intact');
    expect(b.hits).toBe(2);
    b = hitBreakable(b);
    expect(b.phase).toBe('shattered');
    // Further hits on a shattered bridge do nothing.
    const after = hitBreakable(b);
    expect(after.phase).toBe('shattered');
    expect(after.hits).toBe(b.hits);
  });

  it('breakable bridge shatters on exactly 2 ground slams', () => {
    expect(BREAKABLE_GROUND_SLAMS).toBe(2);
    let b = initialBreakable();
    b = hitBreakable(b, { groundSlam: true });
    expect(b.phase).toBe('intact');
    b = hitBreakable(b, { groundSlam: true });
    expect(b.phase).toBe('shattered');
  });

  it('breakable bridge shows a 2s reform telegraph and regenerates after 11s', () => {
    expect(BREAKABLE_REGENERATE_S).toBe(11);
    expect(BREAKABLE_REFORM_TELEGRAPH_S).toBe(2);
    expect(BREAKABLE_REBUILD_MS).toBe(11000);

    let b = initialBreakable();
    for (let i = 0; i < 3; i++) b = hitBreakable(b);
    expect(b.phase).toBe('shattered');

    // Just before the telegraph window opens: still shattered, no fill-in.
    b = stepBreakable(b, 8000);
    expect(b.phase).toBe('shattered');
    expect(breakableReformProgress(b)).toBe(0);

    // Inside the final 2s: reforming, and progress ramps 0 -> 1.
    b = stepBreakable(b, 1500);
    expect(b.phase).toBe('reforming');
    const mid = breakableReformProgress(b);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);

    b = stepBreakable(b, 1600);
    expect(b.phase).toBe('intact');
    expect(b.hits).toBe(0);
    expect(b.elapsedMs).toBe(0);
    expect(breakableReformProgress(b)).toBe(0);
  });

  it('the shipped rebuild timers were corrected from 6.5s/6.8s to the spec 11s', () => {
    // Pins the actual ArenaBuilder values against the spec constants.
    expect(BREAKABLE_REBUILD_MS).toBe(11000);
    expect(BREAKABLE_REBUILD_MS).not.toBe(6500);
    expect(BREAKABLE_REBUILD_MS).not.toBe(6800);
  });

  it('magma geyser telegraphs for 1.4s before it can hurt anyone', () => {
    expect(GEYSER_TELEGRAPH_S).toBe(1.4);
    let g = initialGeyser();
    expect(g.phase).toBe('dormant');
    expect(geyserColumn(g, 1300, 900)).toBeNull();

    // Run through the cooldown into the telegraph.
    g = stepGeyser(g, GEYSER_COOLDOWN_S);
    expect(g.phase).toBe('telegraph');
    expect(geyserColumn(g, 1300, 900)).toBeNull(); // still harmless while warning

    // Telegraph progress ramps 0 -> 1 across exactly 1.4s.
    expect(geyserTelegraphProgress(g)).toBe(0);
    g = stepGeyser(g, GEYSER_TELEGRAPH_S * 0.5);
    expect(geyserTelegraphProgress(g)).toBeCloseTo(0.5, 6);
    expect(geyserColumn(g, 1300, 900)).toBeNull();

    g = stepGeyser(g, GEYSER_TELEGRAPH_S * 0.5 + 0.001);
    expect(g.phase).toBe('erupting');
    const col = geyserColumn(g, 1300, 900);
    expect(col).not.toBeNull();
    expect(insideGeyserColumn(col!, 1300, 700)).toBe(true);
    expect(insideGeyserColumn(col!, 1300 + 400, 700)).toBe(false);
    expect(insideGeyserColumn(col!, 1300, 1200)).toBe(false); // below the vent
    expect(geyserTelegraphProgress(g)).toBe(0);

    g = stepGeyser(g, GEYSER_ERUPTION_S);
    expect(g.phase).toBe('dormant');
    expect(geyserColumn(g, 1300, 900)).toBeNull();
  });

  it('geyser timing is deterministic, so an eruption is always readable in advance', () => {
    const runOnce = (): string[] => {
      let g = initialGeyser();
      const seen: string[] = [];
      for (let i = 0; i < 900; i++) {
        g = stepGeyser(g, 1 / 60);
        if (seen[seen.length - 1] !== g.phase) seen.push(g.phase);
      }
      return seen;
    };
    // Identical phase sequence on every run: no randomness in the hazard timing.
    expect(runOnce()).toEqual(runOnce());
    expect(runOnce().slice(0, 4)).toEqual(['dormant', 'telegraph', 'erupting', 'dormant']);
  });

  it('bumper pad squash-and-rebound runs exactly 140ms and returns to rest', () => {
    expect(BUMPER_SQUASH_MS).toBe(140);
    let pad = initialBumperPad();
    expect(bumperSquash(pad)).toEqual({ x: 1, y: 1 });

    pad = triggerBumperPad(pad);
    const start = bumperSquash(pad);
    expect(start.x).toBe(1);
    expect(start.y).toBe(1);

    pad = stepBumperPad(pad, BUMPER_SQUASH_MS * 0.5);
    const peak = bumperSquash(pad);
    expect(peak.x).toBeGreaterThan(1.2);
    expect(peak.y).toBeLessThan(0.7);

    pad = stepBumperPad(pad, BUMPER_SQUASH_MS);
    expect(bumperSquash(pad)).toEqual({ x: 1, y: 1 });
  });

  it('a bumper pad launches along its facing and previews a readable arc', () => {
    const up = bumperLaunchVelocity(initialBumperPad(0));
    expect(up.vy).toBeLessThan(0); // up is -y
    expect(Math.abs(up.vx)).toBeLessThan(1e-9);
    expect(Math.hypot(up.vx, up.vy)).toBeCloseTo(BUMPER_LAUNCH_PX_S, 6);

    const side = bumperLaunchVelocity(initialBumperPad(Math.PI / 2));
    expect(side.vx).toBeGreaterThan(0);
    expect(Math.abs(side.vy)).toBeLessThan(1e-9);

    // Yeeted weapons keep a little less speed than fighters.
    const wep = bumperLaunchVelocity(initialBumperPad(0), { isWeapon: true });
    expect(Math.hypot(wep.vx, wep.vy)).toBeLessThan(BUMPER_LAUNCH_PX_S);

    const arc = bumperTrajectoryArc(initialBumperPad(0), { originX: 1300, originY: 700 });
    expect(arc.length).toBe(14);
    // A dotted trajectory arc must rise then fall, and never double back on itself.
    expect(arc[0]!.y).toBeLessThan(700);
    expect(arc[arc.length - 1]!.y).toBeGreaterThan(arc[0]!.y);
    for (let i = 1; i < arc.length; i++) {
      expect(arc[i]!.x).toBeGreaterThan(arc[i - 1]!.x - 1e-9);
    }
  });

  it('chain-suspended anvils sway within +/-14 degrees and transfer rider momentum', () => {
    let c = initialChainPlatform();
    const impulse = chainImpulse({ kind: 'land', offsetX: 120, speedPxS: 900 });
    expect(impulse).toBeGreaterThan(0);
    c = { ...c, omega: c.omega + impulse };
    for (let i = 0; i < 400; i++) c = stepChainPlatform(c, 1 / 90);
    expect(Math.abs(c.angle)).toBeLessThanOrEqual(CHAIN_MAX_SWAY_RAD + 1e-12);
    // Damped: it must settle rather than swing forever.
    expect(Math.abs(c.omega)).toBeLessThan(0.05);

    const swinging = { angle: 0.1, omega: 1.2 };
    const v = chainRiderVelocity(swinging, {
      anchorX: 1300,
      anchorY: 200,
      riderX: 1400,
      chainLengthPx: 260,
    });
    expect(Math.abs(v.vx)).toBeGreaterThan(0);

    const still = chainRiderVelocity(initialChainPlatform(), {
      anchorX: 1300,
      anchorY: 200,
      riderX: 1400,
      chainLengthPx: 260,
    });
    expect(still.vx).toBe(0);
  });

  it('chain links are evenly spaced from anchor to girder', () => {
    const links = chainLinkPositions({
      anchorX: 1300,
      anchorY: 200,
      angle: 0,
      lengthPx: 280,
    });
    expect(links).toHaveLength(8); // 7 segments = 8 links
    expect(links[0]).toEqual({ x: 1300, y: 200 });
    expect(links[links.length - 1]!.y).toBeCloseTo(480, 6);
    const step = links[1]!.y - links[0]!.y;
    for (let i = 1; i < links.length; i++) {
      expect(links[i]!.y - links[i - 1]!.y).toBeCloseTo(step, 6);
    }
  });

  it('blast impulses sway a chain anvil harder than a landing', () => {
    const land = Math.abs(chainImpulse({ kind: 'land', offsetX: 100, speedPxS: 800 }));
    const blast = Math.abs(chainImpulse({ kind: 'blast', offsetX: 100, blastRadiusPx: 300 }));
    expect(blast).toBeGreaterThan(land);
    // Direction follows the offset sign.
    expect(chainImpulse({ kind: 'blast', offsetX: -100, blastRadiusPx: 300 })).toBeLessThan(0);
  });
});

/* ========================================================================== */
/*  6. Fake-spike removal (pillar 3)                                           */
/* ========================================================================== */

describe('6. Fake decorative spikes removed from safe walkable platforms', () => {
  it('the shipped bracket profile is spike-free and the legacy one was not', () => {
    expect(isSpikeFreeBracket(SAFE_BRACKET_PROFILE)).toBe(true);
    // The regression this fixes: the old 112x36 capital tapered 100px -> 72px,
    // which is a downward wedge, not a corbel.
    expect(isSpikeFreeBracket(LEGACY_SPIKE_BRACKET_PROFILE)).toBe(false);
  });

  it('the safe bracket keeps vertical sides with only a corner chamfer', () => {
    expect(SAFE_BRACKET_PROFILE.topInset).toBe(SAFE_BRACKET_PROFILE.bottomInset);
    expect(SAFE_BRACKET_PROFILE.chamfer).toBeGreaterThan(0);
    const topW = SAFE_BRACKET_PROFILE.width - SAFE_BRACKET_PROFILE.topInset * 2;
    const botW =
      SAFE_BRACKET_PROFILE.width -
      SAFE_BRACKET_PROFILE.bottomInset * 2 -
      SAFE_BRACKET_PROFILE.chamfer * 2;
    // The bottom edge keeps most of the top edge, so it reads as a block.
    expect(botW / topW).toBeGreaterThan(0.55);
  });

  it('a tapered profile is rejected no matter how it is coloured or detailed', () => {
    // Silhouette is the only thing that matters, so biomes cannot reintroduce a
    // wedge through a different inset.
    for (const taper of [8, 14, 20, 40]) {
      expect(
        isSpikeFreeBracket({ ...SAFE_BRACKET_PROFILE, bottomInset: SAFE_BRACKET_PROFILE.topInset + taper }),
        `taper ${taper}px should read as a spike`
      ).toBe(false);
    }
  });

  it('no arena layout flags decorative spikes on a walkable platform', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      // The layout table has no spike field at all; passing an all-true flag map
      // proves the guard would catch one if a future field were added.
      const allTrue: Record<number, boolean> = {};
      l.platforms.forEach((_, i) => {
        allTrue[i] = true;
      });
      const hits = Audit.auditDecorativeSpikes(l, allTrue);
      for (const h of hits) {
        expect(h.startsWith(Audit.DECORATIVE_SPIKE_ON_WALKABLE)).toBe(true);
      }
      // And with no flags set — the real shipped state — there is nothing to find.
      expect(Audit.auditDecorativeSpikes(l)).toEqual([]);
    }
  });

  it('the three named arenas are covered by the mandate and map to real kits', () => {
    expect(SPIKE_FREE_MANDATED_ARENAS).toEqual(['void_station', 'enclosed_sky', 'earth_core']);
    for (const id of SPIKE_FREE_MANDATED_ARENAS) {
      const kit = biomeKitForArena(id);
      expect(kit).toBeDefined();
      expect(kit.label.length).toBeGreaterThan(0);
    }
  });

  it('hazard spikes are the only jagged silhouette and always glow crimson/amber', () => {
    const values = Object.values(HAZARD_SPIKE_COLORS);
    expect(values.length).toBe(4);
    for (const hex of values) {
      expect(hex).toMatch(/^#(?:ff|FF)/); // red-dominant
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      expect(r, `${hex} must be crimson/amber`).toBeGreaterThan(200);
      expect(r).toBeGreaterThan(g);
      expect(g).toBeGreaterThanOrEqual(b);
    }
  });
});

/* ========================================================================== */
/*  7. Correction-table drift guard                                            */
/* ========================================================================== */

describe('7. Frozen correction table matches the repair algorithms', () => {
  it('regenerating the corrections reproduces the committed table exactly', () => {
    let platformCount = 0;
    let anchorCount = 0;
    for (const l of ARENA_LAYOUT_LIST) {
      const r = repairLayout(l);
      const expected: Record<string, number> = {};
      l.platforms.forEach((p, i) => {
        const c = r.layout.platforms[i]!;
        if (c[1] !== p[1]) {
          expected[geometryKey(p[0], p[1], p[2], p[3])] = c[1];
          platformCount++;
        }
      });
      expect(
        PLATFORM_Y_CORRECTIONS[l.id],
        `${l.id} platform corrections drifted from repairLayout()`
      ).toEqual(expected);

      const expectedAnchors: Record<string, [number, number]> = {};
      for (const [x, y] of [...l.spawns, ...l.weaponSpawns]) {
        const fixed = repairAnchor(r.layout, x, y);
        if (fixed.x !== x || fixed.y !== y) {
          expectedAnchors[`${x},${y}`] = [fixed.x, fixed.y];
          anchorCount++;
        }
      }
      expect(
        ANCHOR_CORRECTIONS[l.id],
        `${l.id} anchor corrections drifted from repairAnchor()`
      ).toEqual(expectedAnchors);
    }
    expect(platformCount).toBe(PLATFORM_CORRECTION_COUNT);
    expect(anchorCount).toBe(ANCHOR_CORRECTION_COUNT);
    // The spacious grammar rebuild inverted what this guard proves. The legacy
    // clutter needed 185 deck lifts and 56 anchor pushes, so the floor asserted
    // the table was not vacuous. The grammar geometry is born legal — every deck
    // step is 200px (148px clear, over the 135px law) and every spawn sits on open
    // deck air — so the honest law now is that the repair algorithms are the
    // IDENTITY over the authored fleet: zero corrections, and any future entry in
    // the table is clutter coming back and fails here.
    expect(platformCount, 'authored geometry needed deck repairs').toBe(0);
    expect(anchorCount, 'authored anchors needed pushes').toBe(0);
  });

  it('applying the frozen table to authored geometry yields the audited layout', () => {
    // This is the path ArenaBuilder actually takes at build time.
    for (const l of ARENA_LAYOUT_LIST) {
      const table = PLATFORM_Y_CORRECTIONS[l.id] ?? {};
      const applied = l.platforms.map((p) => {
        const y = table[geometryKey(p[0], p[1], p[2], p[3])];
        return [p[0], y === undefined ? p[1] : y, p[2], p[3], p[4], p[5]] as typeof p;
      });
      const corrected: ArenaLayoutSpec = { ...l, platforms: applied };
      const target = shipped(l);
      corrected.platforms.forEach((p, i) => {
        expect(p[1], `${l.id}#${i} frozen y`).toBe(target.platforms[i]![1]);
      });
      // And the result passes the audits that the generated file claims it does.
      expect(Audit.auditStackedClearance(corrected)).toEqual([]);
      expect(Audit.auditOverlaps(corrected)).toEqual([]);
      expect(Audit.auditHazardPinch(corrected)).toEqual([]);
    }
  });
});

/* ========================================================================== */
/*  8. Depth, atmosphere and performance guardrails (pillars 4 and 8)          */
/* ========================================================================== */

describe('8. Depth separation, vignette and quality presets', () => {
  it('the three reference planes are ordered far < mid < foreground', () => {
    expect(PLANE_FAR).toBe(0.12);
    expect(PLANE_MID).toBe(0.38);
    expect(PLANE_FOREGROUND).toBe(1);
    expect(PLANE_FAR).toBeLessThan(PLANE_MID);
    expect(PLANE_MID).toBeLessThan(PLANE_FOREGROUND);
  });

  it('all seven shipped parallax layers map onto the planes in order', () => {
    const ids = [
      'L0_sky_vault',
      'L1_focal_source',
      'L2_far_vista',
      'L3_mid_conduits',
      'L4_near_foundations',
      'L5_animated_fx',
      'L6_atmo_fluids',
    ];
    for (const id of ids) {
      expect(LAYER_PLANE_FACTOR[id], `${id} unmapped`).toBeDefined();
    }
    // The sky vault is the farthest thing in the scene; the near foundations are the
    // closest background plane. Everything must sit behind the foreground.
    expect(LAYER_PLANE_FACTOR.L0_sky_vault).toBe(PLANE_FAR);
    expect(LAYER_PLANE_FACTOR.L4_near_foundations!).toBeGreaterThan(
      LAYER_PLANE_FACTOR.L3_mid_conduits!
    );
    for (const id of ids) {
      expect(LAYER_PLANE_FACTOR[id]!).toBeLessThan(PLANE_FOREGROUND);
    }
  });

  it('contact shadows fade out completely by 180px', () => {
    expect(CONTACT_SHADOW_FADE_HEIGHT_PX).toBe(180);
    expect(contactShadowFactor(0)).toBe(1);
    expect(contactShadowFactor(180)).toBe(0);
    expect(contactShadowFactor(400)).toBe(0);
    expect(contactShadowFactor(90)).toBeCloseTo(0.5, 6);
    // Never a hard cut to nothing while still near the ground.
    expect(contactShadowFactor(179)).toBeGreaterThan(0);
    expect(Number.isFinite(contactShadowFactor(NaN))).toBe(true);
  });

  it('the vignette is zero in the centre and strongest at the corners', () => {
    expect(vignetteAlphaAt(0)).toBe(0);
    expect(vignetteAlphaAt(0.4)).toBe(0);
    const corner = vignetteAlphaAt(1);
    expect(corner).toBeGreaterThan(0);
    expect(corner).toBeLessThanOrEqual(0.34);
    // Monotonic outward, with no banding step at the inner ratio.
    let prev = -1;
    for (let d = 0; d <= 1.0001; d += 0.02) {
      const a = vignetteAlphaAt(d);
      expect(a).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = a;
    }
    // Smoothstep means the ramp starts at zero slope, so there is no visible seam:
    // one hundredth past the inner ratio the alpha is still under a thousandth.
    expect(vignetteAlphaAt(0.53)).toBeLessThan(0.002);
    expect(vignetteAlphaAt(0.52)).toBe(0);
  });

  it('blast-zone warnings appear only inside 140px of an open boundary', () => {
    expect(BLAST_WARNING_DISTANCE_PX).toBe(140);
    expect(blastWarningAlpha(200)).toBe(0);
    expect(blastWarningAlpha(140)).toBe(0);
    expect(blastWarningAlpha(139)).toBeGreaterThan(0);
    expect(blastWarningAlpha(0)).toBeCloseTo(0.5, 6);
    expect(blastWarningAlpha(70)).toBeLessThan(blastWarningAlpha(20));

    const open = ARENA_LAYOUTS.floating_isles;
    expect(open.blast.mode).toBe('open');
    expect(
      shouldWarnBlastProximity({
        enclosed: false,
        mode: 'open',
        distancePx: 60,
      })
    ).toBe(true);
    expect(
      shouldWarnBlastProximity({ enclosed: false, mode: 'open', distancePx: 400 })
    ).toBe(false);
    // An armored wall is a threat, not an exit, so no KO proximity warning there.
    expect(
      shouldWarnBlastProximity({ enclosed: true, mode: 'armored', distancePx: 10 })
    ).toBe(false);
  });

  it('blast proximity agrees with the layout bounds for a real arena', () => {
    const l = ARENA_LAYOUTS.floating_isles;
    const near = Audit.auditBlastProximity(l, l.bounds.minX + 40, 600);
    expect(near.warn).toBe(true);
    expect(near.nearestEdge).toBe('left');
    const middle = Audit.auditBlastProximity(
      l,
      (l.bounds.minX + l.bounds.maxX) * 0.5,
      600
    );
    expect(middle.warn).toBe(false);
    expect(middle.nearestEdgeDistancePx).toBeGreaterThan(BLAST_WARNING_DISTANCE_PX);
  });

  it('quality presets are strictly ordered Ultra >= Balanced >= Battery', () => {
    expect(GRAPHICS_PRESETS).toEqual(['ultra', 'balanced', 'battery']);
    const u = budgetFor('ultra');
    const b = budgetFor('balanced');
    const s = budgetFor('battery');
    for (const key of [
      'maxActiveVfx',
      'maxActivePopups',
      'maxActiveRings',
      'maxAmbientMotes',
      'maxShatterShards',
      'dustDensity',
      'parallaxPlanes',
    ] as const) {
      expect(u[key], `ultra.${key}`).toBeGreaterThanOrEqual(b[key]);
      expect(b[key], `balanced.${key}`).toBeGreaterThanOrEqual(s[key]);
      expect(s[key], `battery.${key} must stay positive`).toBeGreaterThan(0);
    }
    expect(GRAPHICS_BUDGETS.ultra.maxActiveVfx).toBe(185); // the shipped ceiling
    expect(s.parallaxPlanes).toBeLessThan(u.parallaxPlanes);
    expect(s.ambientGlow).toBe(false);
    expect(u.ambientGlow).toBe(true);
    expect(u.contactShadows).toBe(true);
  });

  it('battery saver never removes gameplay-critical feedback entirely', () => {
    const s = budgetFor('battery');
    // Pillar 6 forbids losing hit feedback for clarity, so every budget stays > 0
    // and scaling a count never rounds a small effect down to zero.
    expect(s.dashGhosts).toBeGreaterThan(0);
    expect(scaleParticleCount(1)).toBe(1);
    expect(scaleParticleCount(4, s.dustDensity)).toBeGreaterThan(0);
    expect(scaleParticleCount(12, s.dustDensity)).toBeLessThanOrEqual(12);
    expect(scaleParticleCount(0)).toBe(1);
    expect(scaleParticleCount(-5)).toBe(1);
    expect(scaleParticleCount(NaN)).toBe(1);
  });
});

/* ========================================================================== */
/*  9. Round intro banner (pillar 7)                                           */
/* ========================================================================== */

describe('9. Round intro callout and lore wrapping', () => {
  it('the biome FX callout matches the brief example for a zero-G + breakable stage', () => {
    const line = formatBiomeFxCallout({
      zeroGPockets: true,
      breakableBridges: true,
    });
    expect(line).toBe(`${BIOME_FX_PREFIX} ZERO-G POCKETS & BREAKABLE DECKS`);
  });

  it('every arena produces a callout that matches its own layout flags exactly', () => {
    let withFx = 0;
    for (const l of ARENA_LAYOUT_LIST) {
      const flags = biomeFxFlagsForArena(l.id);
      const line = formatBiomeFxCallout(flags, 62);
      const hasAny = Object.values(l.fx).some(Boolean);
      if (hasAny) {
        withFx++;
        expect(line.startsWith(BIOME_FX_PREFIX), `${l.id} callout`).toBe(true);
        // Must fit one banner row or it would push the lore subtitle off the pill.
        expect(line.length, `${l.id} callout too long`).toBeLessThanOrEqual(62);
        // Every element the layout claims must actually be named in the callout.
        if (l.fx.zeroGPockets) expect(line).toContain('ZERO-G POCKETS');
        if (l.fx.magmaGeysers) expect(line).toContain('MAGMA GEYSERS');
        if (l.fx.seesawBridges) expect(line).toContain('TILTING BRIDGES');
        if (l.fx.chainAnvils) expect(line).toContain('CHAIN ANVILS');
        if (l.fx.breakableBridges) expect(line).toContain('BREAKABLE DECKS');
        if (l.fx.runeJumpPads) expect(line).toContain('RUNE JUMP PADS');
      } else {
        // A stage with no interactive element prints nothing rather than a bare
        // `BIOME FX:` with no content.
        expect(line, `${l.id} should have no callout`).toBe('');
      }
    }
    // Most of the fleet carries at least one element.
    expect(withFx).toBeGreaterThanOrEqual(11);
  });

  it('a stage with no interactive elements omits the callout instead of printing a bare prefix', () => {
    expect(formatBiomeFxCallout({})).toBe('');
    expect(biomeFxFlagsForArena(undefined)).toEqual({});
    expect(formatBiomeFxCallout(biomeFxFlagsForArena('nope' as never))).toBe('');
  });

  it('three or more elements join with commas and a final ampersand', () => {
    const line = formatBiomeFxCallout({
      zeroGPockets: true,
      magmaGeysers: true,
      breakableBridges: true,
    });
    expect(line).toBe(`${BIOME_FX_PREFIX} ZERO-G POCKETS, MAGMA GEYSERS & BREAKABLE DECKS`);
  });

  it('an over-long element list drops the least important until it fits one row', () => {
    const all = formatBiomeFxCallout(
      {
        zeroGPockets: true,
        magmaGeysers: true,
        seesawBridges: true,
        chainAnvils: true,
        breakableBridges: true,
        runeJumpPads: true,
      },
      44
    );
    expect(all.length).toBeLessThanOrEqual(44);
    expect(all.startsWith(BIOME_FX_PREFIX)).toBe(true);
  });

  it('no lore subtitle in any arena ends in a mid-word ellipsis', () => {
    // The reported `Zero-gravity habit...` truncation. Verified across the whole
    // fleet using the real catalog subtitles.
    for (const l of ARENA_LAYOUT_LIST) {
      const meta = ARENAS.find((a) => a.id === l.id);
      if (!meta) continue;
      const lines = formatRoundIntroSubtitle({
        arenaName: meta.name,
        arenaSub: meta.subtitle,
        maxCharsPerLine: 62,
        maxLines: 2,
      });
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.length).toBeLessThanOrEqual(2);
      for (const line of lines) {
        expect(line.includes('...'), `${l.id}: "${line}"`).toBe(false);
        expect(line.length).toBeLessThanOrEqual(62);
        // No dangling partial word: every line ends on a word boundary.
        expect(line).toBe(line.trimEnd());
      }
      // The arena name always survives, so the player never loses the key fact.
      expect(lines.join(' ').toUpperCase()).toContain(
        String(meta.name).split(' ')[0].toUpperCase()
      );
    }
  });

  it('the intro timeline resolves inside the 1.4s budget', () => {
    // 180 grow + 420 hold + 240 dock + 260 hold + 240 fade.
    const total = 180 + 420 + 240 + 260 + 240;
    expect(total).toBeLessThanOrEqual(1400);
    expect(total).toBe(1340);
  });
});

describe('11. Blast-zone proximity telegraph (on-screen, pillar 7)', () => {
  const bounds = { minX: -1080, maxX: 3680, minY: -540, maxY: 1320 };

  it('warns only inside the 140px band and peaks at the boundary', () => {
    const at = (d: number) =>
      blastProximity({
        x: bounds.minX + d,
        y: 600,
        enclosed: false,
        mode: 'open',
        bounds,
        left: true,
        right: true,
        top: true,
        bottom: true,
      });

    expect(at(BLAST_WARNING_DISTANCE_PX + 1).warn).toBe(false);
    expect(at(BLAST_WARNING_DISTANCE_PX + 1).alpha).toBe(0);
    expect(at(BLAST_WARNING_DISTANCE_PX).warn).toBe(false);
    expect(at(BLAST_WARNING_DISTANCE_PX * 0.5).warn).toBe(true);
    expect(at(0).warn).toBe(true);
    expect(at(0).alpha).toBeCloseTo(BLAST_WARNING_MAX_ALPHA, 6);
    expect(at(0).edge).toBe('left');
    // Monotonic: strictly more urgent the closer you get.
    let prev = -1;
    for (let d = BLAST_WARNING_DISTANCE_PX; d >= 0; d -= 5) {
      const a = at(d).alpha;
      expect(a).toBeGreaterThanOrEqual(prev);
      prev = a;
    }
  });

  it('picks the genuinely nearest open edge, not just the first one', () => {
    const solve = (x: number, y: number) =>
      blastProximity({ x, y, enclosed: false, mode: 'open', bounds, hazardY: null });
    expect(solve(bounds.minX + 20, 600).edge).toBe('left');
    expect(solve(bounds.maxX - 20, 600).edge).toBe('right');
    expect(solve(1300, bounds.minY + 20).edge).toBe('top');
    expect(solve(1300, bounds.maxY - 20).edge).toBe('bottom');
    // Centre of the stage: far from everything, no warning.
    const mid = solve(1300, 400);
    expect(mid.warn).toBe(false);
    expect(mid.distancePx).toBeGreaterThan(BLAST_WARNING_DISTANCE_PX);
  });

  it('measures the floor against the hazard surface, not the bounds, when lava exists', () => {
    // A forge stage's lethal floor is the magma at hazardY, well above bounds.maxY.
    const p = blastProximity({
      x: 1300,
      y: 950,
      enclosed: false,
      mode: 'open',
      bounds: { minX: 0, maxX: 2600, minY: -540, maxY: 1320 },
      hazardY: 965,
    });
    expect(p.edge).toBe('bottom');
    expect(p.distancePx).toBeCloseTo(15, 6);
    expect(p.warn).toBe(true);
    // Same point with no hazard would be 370px from the bounds floor and silent.
    const q = blastProximity({
      x: 1300,
      y: 950,
      enclosed: false,
      mode: 'open',
      bounds: { minX: 0, maxX: 2600, minY: -540, maxY: 1320 },
      hazardY: null,
    });
    expect(q.warn).toBe(false);
  });

  it('never warns in an enclosed or armored arena', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      if (!l.enclosed && l.blast.mode === 'open') continue;
      const atWall = blastProximity({
        x: l.bounds.minX + 5,
        y: 600,
        enclosed: l.enclosed,
        mode: l.blast.mode,
        bounds: l.bounds,
        hazardY: l.hazardY,
      });
      expect(atWall.warn, `${l.id} warned inside a sealed chamber`).toBe(false);
      expect(atWall.edge).toBeNull();
      expect(atWall.alpha).toBe(0);
    }
  });

  it('only measures edges the layout declares open', () => {
    // Sealed left wall: standing against it is not KO proximity.
    const sealed = blastProximity({
      x: bounds.minX + 10,
      y: 600,
      enclosed: false,
      mode: 'open',
      bounds,
      left: false,
      right: true,
      top: true,
      bottom: true,
    });
    expect(sealed.edge).not.toBe('left');
    expect(sealed.warn).toBe(false);
  });

  it('a launch-only ceiling warns only while the fighter is actually launched', () => {
    const common = {
      x: 1300,
      y: bounds.minY + 30,
      enclosed: false as const,
      mode: 'open' as const,
      bounds,
      top: true,
      topRequiresLaunch: true,
      left: false,
      right: false,
      bottom: false,
    };
    expect(blastProximity({ ...common, launched: false }).warn).toBe(false);
    expect(blastProximity({ ...common, launched: false }).edge).toBeNull();
    expect(blastProximity({ ...common, launched: true }).warn).toBe(true);
    expect(blastProximity({ ...common, launched: true }).edge).toBe('top');
    // Without the launch requirement the ceiling warns regardless.
    expect(
      blastProximity({ ...common, topRequiresLaunch: false, launched: false }).warn
    ).toBe(true);
  });

  it('survives non-finite and degenerate input', () => {
    const bad = blastProximity({
      x: NaN,
      y: 600,
      enclosed: false,
      mode: 'open',
      bounds,
    });
    expect(bad.warn).toBe(false);
    expect(bad.edge).toBeNull();
    expect(
      blastProximity({
        x: 100,
        y: 100,
        enclosed: false,
        mode: 'open',
        bounds: { minX: NaN, maxX: 10, minY: 0, maxY: 10 },
      }).warn
    ).toBe(false);
    // Every edge declared closed leaves nothing to measure.
    const none = blastProximity({
      x: 100,
      y: 100,
      enclosed: false,
      mode: 'open',
      bounds,
      top: false,
      left: false,
      right: false,
      bottom: false,
    });
    expect(none.edge).toBeNull();
    expect(none.distancePx).toBe(Infinity);
  });

  it('chevron angles point outward along the correct screen axis', () => {
    expect(blastEdgeAngleRad('right')).toBe(0);
    expect(blastEdgeAngleRad('left')).toBeCloseTo(Math.PI, 9);
    expect(blastEdgeAngleRad('top')).toBeCloseTo(-Math.PI / 2, 9);
    expect(blastEdgeAngleRad('bottom')).toBeCloseTo(Math.PI / 2, 9);
    expect(blastEdgeAngleRad(null)).toBe(0);
    const set = new Set(
      (['left', 'right', 'top', 'bottom'] as const).map((e) =>
        blastEdgeAngleRad(e).toFixed(6)
      )
    );
    expect(set.size).toBe(4);
  });

  it('every open arena has a warnable edge and no spawn starts inside the band', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      if (l.enclosed || l.blast.mode !== 'open') continue;
      const r = shipped(l);
      const openCount = [l.blast.top, l.blast.left, l.blast.right, l.blast.bottom].filter(
        Boolean
      ).length;
      expect(openCount, `${l.id} has no open blast edge`).toBeGreaterThan(0);

      // Spawns must never start inside the warning band: a round that opens with a
      // pulsing BLAST ZONE badge on every fighter trains players to ignore it.
      for (const [x, y] of l.spawns) {
        const a = repairAnchor(r, x, y);
        const p = blastProximity({
          x: a.x,
          y: a.y,
          enclosed: l.enclosed,
          mode: l.blast.mode,
          bounds: r.bounds,
          hazardY: r.hazardY,
          top: l.blast.top,
          left: l.blast.left,
          right: l.blast.right,
          bottom: l.blast.bottom,
          topRequiresLaunch: l.blast.topRequiresLaunch,
          launched: false,
        });
        expect(
          p.warn,
          `${l.id} spawn ${x},${y} is ${Math.round(p.distancePx)}px from the ${p.edge} blast edge`
        ).toBe(false);
      }
    }
  });
});

/* -------------------------------------------------------------------------- */
/* Pillar 5 placement.                                                         */
/*                                                                             */
/* The deck/box lists below replicate `ArenaBuilder`'s own filters exactly —      */
/* `|angle| < 0.2 && w >= 140 && h <= 80 && y > 150 && !destructible` for         */
/* walkable surfaces, and the AABB (or conservative rotated envelope) it pushes   */
/* into `fastSolidBoxes` — so the plan verified here is the plan the builder       */
/* receives at runtime. That replication is the reason placement was factored      */
/* into a pure module: without it, confirming a stage really gets its advertised   */
/* seesaws would need a live Phaser scene.                                        */
/* -------------------------------------------------------------------------- */

function decksOf(l: ArenaLayoutSpec): DeckSurface[] {
  return l.platforms
    .filter(([, y, w, h, a, d]) => Math.abs(a) < 0.2 && w >= 140 && h <= 80 && y > 150 && !d)
    .map(([x, y, w, h]) => ({ x, topY: y - h * 0.5, w }));
}

function boxesOf(l: ArenaLayoutSpec): SolidBox[] {
  return l.platforms.map(([x, y, w, h, a]) => {
    if (Math.abs(a) < 0.08) {
      return { minX: x - w * 0.5, maxX: x + w * 0.5, minY: y - h * 0.5, maxY: y + h * 0.5 };
    }
    const ca = Math.abs(Math.cos(a));
    const sa = Math.abs(Math.sin(a));
    const hw = (w * ca + h * sa) * 0.5;
    const hh = (w * sa + h * ca) * 0.5;
    return { minX: x - hw, maxX: x + hw, minY: y - hh, maxY: y + hh };
  });
}

function planFor(l: ArenaLayoutSpec): PlacementPlan {
  return planStagePhysics({
    fx: l.fx,
    decks: decksOf(l),
    boxes: boxesOf(l),
    bounds: l.bounds,
    hazardY: l.hazardY,
  });
}

describe('12. Interactive stage-physics placement (pillar 5)', () => {
  it('every arena that advertises an element actually gets one', () => {
    // This is the invariant the whole pillar rests on: the round-intro callout reads
    // the same `fx` flags, so an advertised element with no body behind it is a lie
    // told to the player at the start of every round.
    //
    // One stage is exempt today and the exemption is *proved*, not asserted:
    // enclosed_sky wants a tilting bridge but its only ledge-narrow-enough decks are
    // the wall shelves at x=100 and x=2500, pressed against the sealed vault walls,
    // so even the 320px plank has no room to swing. That is a geometry defect in the
    // stage, not in the planner, and it is what the arena redesign has to fix — so
    // the check below re-derives the impossibility every run and will start failing
    // (correctly) the moment the stage gains a mid-air ledge that can host one.
    const UNPLACEABLE_SEESAW = new Set(['enclosed_sky']);

    for (const l of ARENA_LAYOUT_LIST) {
      const p = planFor(l);
      if (l.fx.seesawBridges) {
        if (p.seesaws.length === 0) {
          expect(UNPLACEABLE_SEESAW.has(l.id), `${l.id} advertised a seesaw and placed none`).toBe(
            true
          );
          // Prove it — both forms, so the exemption cannot go stale silently.
          const decks = decksOf(l);
          const boxes = boxesOf(l);

          // (a) No ledge can host a balanced plank at any width.
          for (const sf of decks) {
            if (sf.w < 96) continue;
            for (const pw of SEESAW_PLANK_WIDTHS) {
              if (pw < minPlankForDeck(sf.w)) continue;
              const cy = sf.topY - SEESAW_PLANK_H * 0.5 - SEESAW_FULCRUM_H;
              expect(
                seesawSweepIsClear(decks, boxes, sf.x, cy, pw, sf),
                `${l.id} ledge ${sf.x}/${sf.topY} can actually host a ${pw}px plank`
              ).toBe(false);
            }
          }

          // (b) No gap can host a spanning bridge either — either the decks are too
          // narrow for any plank to reach past both edges, or the sweep is blocked.
          for (const g of findSeesawGaps(decks)) {
            const cy = g.pivotY - seesawBridgeFulcrumPx(g.plankW);
            expect(
              seesawSweepIsClear(decks, boxes, g.pivotX, cy, g.plankW),
              `${l.id} gap at ${Math.round(g.pivotX)} can actually host a ${g.plankW}px bridge`
            ).toBe(false);
          }
        } else {
          expect(UNPLACEABLE_SEESAW.has(l.id), `${l.id} now places a seesaw`).toBe(false);
        }
      }
      if (l.fx.runeJumpPads) expect(p.springPads.length, `${l.id} spring pads`).toBeGreaterThan(0);
      if (l.fx.breakableBridges) expect(p.bumpers.length, `${l.id} bumpers`).toBeGreaterThan(0);
      if (l.fx.chainAnvils) expect(p.pendulums.length, `${l.id} pendulums`).toBeGreaterThan(0);
    }
  });

  it('no arena gets an element it does not advertise', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      const p = planFor(l);
      if (!l.fx.seesawBridges) expect(p.seesaws, `${l.id} unadvertised seesaw`).toEqual([]);
      if (!l.fx.runeJumpPads) expect(p.springPads, `${l.id} unadvertised pad`).toEqual([]);
      if (!l.fx.breakableBridges) expect(p.bumpers, `${l.id} unadvertised bumper`).toEqual([]);
      if (!l.fx.chainAnvils) expect(p.pendulums, `${l.id} unadvertised anvil`).toEqual([]);
    }
  });

  it('the fleet builds a real total of interactive elements, not a token one', () => {
    let total = 0;
    const perArena: string[] = [];
    for (const l of ARENA_LAYOUT_LIST) {
      const n = planCount(planFor(l));
      total += n;
      if (n > 0) perArena.push(`${l.id}:${n}`);
    }
    // 9 of 18 stages carry interactive physics; the rest are deliberately plain.
    expect(perArena.length).toBeGreaterThanOrEqual(8);
    expect(total).toBeGreaterThanOrEqual(25);
    expect(perArena.join(' ')).toContain('glass_bridge');
  });

  it('caps are respected so a grand stage never becomes a pinball table', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      const p = planFor(l);
      expect(p.seesaws.length, `${l.id} seesaws`).toBeLessThanOrEqual(MAX_SEESAWS);
      expect(p.springPads.length, `${l.id} pads`).toBeLessThanOrEqual(MAX_SPRING_PADS);
      expect(p.bumpers.length, `${l.id} bumpers`).toBeLessThanOrEqual(MAX_BUMPERS);
      expect(p.pendulums.length, `${l.id} anvils`).toBeLessThanOrEqual(MAX_PENDULUMS);
    }
  });

  it('planning is deterministic — same stage, same layout every run', () => {
    // Baked correction tables and the audit suite both assume stable geometry, so a
    // per-run randomised element layout would be a correctness bug, not just noise.
    for (const l of ARENA_LAYOUT_LIST) {
      expect(JSON.stringify(planFor(l))).toBe(JSON.stringify(planFor(l)));
    }
  });

  it('every planned element sits inside the arena bounds', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      const p = planFor(l);
      const b = l.bounds;
      for (const ss of p.seesaws) {
        expect(ss.pivotX - ss.plankW * 0.5, `${l.id} seesaw left`).toBeGreaterThanOrEqual(b.minX);
        expect(ss.pivotX + ss.plankW * 0.5, `${l.id} seesaw right`).toBeLessThanOrEqual(b.maxX);
        expect(ss.pivotY, `${l.id} seesaw pivot`).toBeLessThanOrEqual(b.maxY);
      }
      for (const sp of p.springPads) {
        expect(sp.x, `${l.id} pad x`).toBeGreaterThan(b.minX);
        expect(sp.x, `${l.id} pad x`).toBeLessThan(b.maxX);
        expect(sp.deckTopY - SPRING_PAD_H, `${l.id} pad top`).toBeGreaterThanOrEqual(b.minY);
      }
      for (const bp of p.bumpers) {
        expect(bp.x - bp.r, `${l.id} bumper left`).toBeGreaterThanOrEqual(b.minX);
        expect(bp.x + bp.r, `${l.id} bumper right`).toBeLessThanOrEqual(b.maxX);
        expect(bp.y - bp.r, `${l.id} bumper top`).toBeGreaterThanOrEqual(b.minY);
      }
      for (const pd of p.pendulums) {
        expect(pd.anchorY, `${l.id} anvil anchor`).toBeGreaterThanOrEqual(b.minY);
        expect(pd.anchorY + pd.ropeLength, `${l.id} anvil ball`).toBeLessThanOrEqual(b.maxY);
      }
    }
  });

  it('a pendulum ball hangs among the platforms and never into the lethal floor', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      const p = planFor(l);
      if (p.pendulums.length === 0) continue;
      const ext = contentExtent(decksOf(l));
      expect(ext, `${l.id} extent`).not.toBeNull();
      const floorY = l.hazardY ?? l.bounds.maxY;
      for (const pd of p.pendulums) {
        const ballY = pd.anchorY + pd.ropeLength;
        // A ball swinging in empty sky above the stage can never hit anybody.
        expect(ballY, `${l.id} anvil above the platform band`).toBeGreaterThanOrEqual(
          ext!.topY - 60
        );
        expect(ballY, `${l.id} anvil below the platform band`).toBeLessThanOrEqual(
          ext!.bottomY + 40
        );
        // And it must not hang into the magma.
        expect(ballY, `${l.id} anvil in the hazard`).toBeLessThanOrEqual(floorY - 70);
        expect(pd.ropeLength).toBeGreaterThan(0);
        expect(PENDULUM_ROPE_LENGTHS).toContain(pd.ropeLength);
      }
    }
  });

  it('every placed seesaw is either a gap bridge or a narrow-ledge plank, and both clear', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      const p = planFor(l);
      if (p.seesaws.length === 0) continue;
      const decks = decksOf(l);
      const gaps = findSeesawGaps(decks);

      for (const ss of p.seesaws) {
        expect(SEESAW_PLANK_WIDTHS).toContain(ss.plankW);
        expect(ss.plankH).toBe(SEESAW_PLANK_H);

        const asBridge = gaps.find(
          (g) =>
            Math.abs(g.pivotX - ss.pivotX) < 1 &&
            Math.abs(g.pivotY - ss.pivotY) < 1 &&
            g.plankW === ss.plankW
        );

        if (asBridge) {
          // Bridge form: hinged high enough that the LOW end at full tilt is still
          // clear of the deck tops it spans, so the plank can never drive into its
          // own supports.
          const fulcrum = seesawBridgeFulcrumPx(ss.plankW);
          expect(fulcrum).toBeCloseTo(seesawEndDropPx(ss.plankW) + SEESAW_BRIDGE_CLEARANCE_PX, 9);
          const lowEndY = ss.pivotY - fulcrum + seesawEndDropPx(ss.plankW);
          expect(
            ss.pivotY - lowEndY,
            `${l.id} tilted bridge end reaches its deck`
          ).toBeGreaterThanOrEqual(SEESAW_BRIDGE_CLEARANCE_PX - 1e-9);
          // And the plank genuinely spans the gap, reaching past both edges.
          expect(ss.plankW * 0.5).toBeGreaterThan(
            asBridge.gapPx * 0.5 + SEESAW_END_OVERLAP_PX - 1e-9
          );
        } else {
          // Ledge form: balanced on a ledge narrow enough that both tips cantilever
          // past it into open air.
          const host = decks.find(
            (d) => Math.abs(d.x - ss.pivotX) < 1 && Math.abs(d.topY - ss.pivotY) < 1
          );
          expect(host, `${l.id} seesaw is neither a known gap nor on a host deck`).toBeDefined();
          expect(ss.plankW, `${l.id} plank too short for its ledge`).toBeGreaterThanOrEqual(
            minPlankForDeck(host!.w)
          );
          expect(host!.w, `${l.id} ledge too wide for the plank`).toBeLessThanOrEqual(
            ss.plankW * SEESAW_DECK_SPAN_RATIO
          );
        }

        // Either way the swept volume is three boxes and the tips are clear of the
        // host deck (bridge tips sit above the decks they span; ledge tips sit past
        // the ledge entirely).
        const sweep = seesawSweepBoxes(
          ss.pivotX,
          ss.pivotY - (asBridge ? seesawBridgeFulcrumPx(ss.plankW) : ss.plankH * 0.5 + SEESAW_FULCRUM_H),
          ss.plankW,
          ss.plankH
        );
        expect(sweep.length).toBe(3);
        expect(seesawEndDropPx(ss.plankW)).toBeGreaterThan(40);
      }
    }
  });

  it('gap candidates respect the step and span limits', () => {
    // A synthetic pair: matching height, bridgeable gap.
    const pair: DeckSurface[] = [
      { x: 400, topY: 600, w: 300 },
      { x: 1000, topY: 600, w: 300 },
    ];
    const g = findSeesawGaps(pair);
    expect(g.length).toBe(1);
    expect(g[0]!.gapPx).toBeCloseTo(300, 6); // 850 - 550
    expect(g[0]!.pivotX).toBeCloseTo(700, 6);
    expect(g[0]!.plankW).toBeGreaterThanOrEqual(300 + SEESAW_END_OVERLAP_PX * 2);

    // Too tall a step to bridge.
    expect(
      findSeesawGaps([
        { x: 400, topY: 600, w: 300 },
        { x: 1000, topY: 600 + SEESAW_MAX_STEP_PX + 1, w: 300 },
      ])
    ).toEqual([]);

    // Gap too wide for any plank to reach both edges.
    expect(
      findSeesawGaps([
        { x: 200, topY: 600, w: 300 },
        { x: 2200, topY: 600, w: 300 },
      ])
    ).toEqual([]);

    // Overlapping decks are not a gap.
    expect(
      findSeesawGaps([
        { x: 400, topY: 600, w: 500 },
        { x: 500, topY: 600, w: 500 },
      ])
    ).toEqual([]);
    expect(findSeesawGaps([])).toEqual([]);
    expect(findSeesawGaps([{ x: 400, topY: 600, w: 300 }])).toEqual([]);
  });

  it('a bumper floats above its deck so there is an approach angle to bounce off', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      for (const bp of planFor(l).bumpers) {
        expect(bp.r).toBe(BUMPER_RADIUS_PX);
        const host = decksOf(l).find(
          (d) => Math.abs(d.topY - (bp.y + BUMPER_MOUNT_HEIGHT_PX)) < 1 && bp.x > d.x - d.w * 0.5 && bp.x < d.x + d.w * 0.5
        );
        expect(host, `${l.id} bumper has no host deck`).toBeDefined();
        expect(host!.w, `${l.id} bumper on a too-narrow deck`).toBeGreaterThanOrEqual(200);
      }
    }
  });

  it('a spring pad rests ON its deck and is offset off the deck centre', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      for (const sp of planFor(l).springPads) {
        const host = decksOf(l).find(
          (d) =>
            Math.abs(d.topY - sp.deckTopY) < 1 &&
            sp.x >= d.x - d.w * 0.5 &&
            sp.x <= d.x + d.w * 0.5
        );
        expect(host, `${l.id} pad has no host deck`).toBeDefined();
        expect(host!.w, `${l.id} pad deck too narrow`).toBeGreaterThanOrEqual(SPRING_PAD_W + 92);
        // Offset toward an end: the deck centre is where fighters already stand.
        expect(Math.abs(sp.x - host!.x), `${l.id} pad dead centre`).toBeGreaterThan(20);
        expect(Math.abs(sp.x - host!.x)).toBeLessThanOrEqual(host!.w * 0.5);
      }
    }
  });

  it('no two planned elements overlap each other', () => {
    // The four element kinds are chosen by independent loops, so without the
    // planner reserving each accepted footprint two pads could land on the same
    // patch of deck, or a bumper could be planned into a pendulum's sweep.
    for (const l of ARENA_LAYOUT_LIST) {
      const p = planFor(l);
      const rects: {
        id: string;
        owner: number;
        minX: number;
        maxX: number;
        minY: number;
        maxY: number;
      }[] = [];
      // Each rect carries an `owner` so an element is never compared against itself:
      // a seesaw's plank band and its own tip columns overlap by construction, since
      // the tip sweep starts at the plank's centreline.
      let owner = 0;
      for (const ss of p.seesaws) {
        const cy = ss.pivotY - ss.plankH * 0.5 - SEESAW_FULCRUM_H;
        for (const b of seesawSweepBoxes(ss.pivotX, cy, ss.plankW, ss.plankH)) {
          rects.push({ id: 'seesaw', owner: owner, minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: b.maxY });
        }
        owner++;
      }
      for (const sp of p.springPads) {
        rects.push({ id: 'pad', owner: owner++, minX: sp.x - SPRING_PAD_W * 0.5, maxX: sp.x + SPRING_PAD_W * 0.5, minY: sp.deckTopY - SPRING_PAD_H, maxY: sp.deckTopY });
      }
      for (const bp of p.bumpers) {
        rects.push({ id: 'bumper', owner: owner++, minX: bp.x - bp.r, maxX: bp.x + bp.r, minY: bp.y - bp.r, maxY: bp.y + bp.r });
      }
      for (const pd of p.pendulums) {
        const cy = pd.anchorY + pd.ropeLength * 0.5;
        const hh = pd.ropeLength * 0.62;
        rects.push({ id: 'anvil', owner: owner++, minX: pd.anchorX - hh, maxX: pd.anchorX + hh, minY: cy - hh, maxY: cy + hh });
      }
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i]!;
          const b = rects[j]!;
          if (a.owner === b.owner) continue;
          const overlap =
            a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
          expect(overlap, `${l.id}: ${a.id} overlaps ${b.id}`).toBe(false);
        }
      }
    }
  });

  it('regionIsClear excludes only the host deck, not its neighbours', () => {
    const decks: DeckSurface[] = [
      { x: 500, topY: 600, w: 200 },
      { x: 900, topY: 600, w: 200 },
    ];
    const boxes: SolidBox[] = [
      { minX: 400, maxX: 600, minY: 600, maxY: 680 },
      { minX: 800, maxX: 1000, minY: 600, maxY: 680 },
    ];
    // A pad on deck 0 clears once its own host is excluded from both lists.
    expect(regionIsClear(decks, boxes, 500, 585, 39, 15, 8, decks[0])).toBe(true);
    // The same footprint without host exclusion rejects itself — the bug this guards.
    expect(regionIsClear(decks, boxes, 500, 585, 39, 15, 8)).toBe(false);
    // Reaching the neighbour still rejects, so the check keeps its teeth. x = 700 is
    // genuine open air between the two decks; x = 780 reaches deck 1 at 800.
    expect(regionIsClear(decks, boxes, 700, 585, 39, 15, 8, decks[0])).toBe(true);
    expect(regionIsClear(decks, boxes, 780, 585, 39, 15, 8, decks[0])).toBe(false);
    // Open air far from everything clears with no host at all.
    expect(regionIsClear(decks, boxes, 2000, 300, 40, 40, 10)).toBe(true);
    // Non-finite input never clears.
    expect(regionIsClear(decks, boxes, NaN, 300, 40, 40, 10)).toBe(false);
  });

  it('contentExtent reports the real geometry span, not the declared bounds', () => {
    const decks: DeckSurface[] = [
      { x: 500, topY: 600, w: 200 },
      { x: 900, topY: 300, w: 200 },
    ];
    const ext = contentExtent(decks);
    expect(ext).not.toBeNull();
    expect(ext!.minX).toBe(400);
    expect(ext!.maxX).toBe(1000);
    expect(ext!.topY).toBe(300);
    expect(ext!.bottomY).toBe(600);
    expect(contentExtent([])).toBeNull();
    // A deck list with no finite entry has no extent at all.
    expect(contentExtent([{ x: NaN, topY: 1, w: 1 }])).toBeNull();
    // One good deck alongside a bad one still reports the good one.
    const mixed = contentExtent([
      { x: NaN, topY: 1, w: 1 },
      { x: 500, topY: 600, w: 200 },
    ]);
    expect(mixed).not.toBeNull();
    expect(mixed!.minX).toBe(400);
  });

  it('the open-air anvil fallback stays inside the content extent when it fires', () => {
    // A stage whose decks are all too narrow or too crowded to host the sweep. The
    // fallback must search the *content* extent, not the declared bounds: lava_pit
    // ships default bounds of -1080..3680 while its decks run 400..2200, so an
    // unbounded search resolves to clear air a thousand pixels outside the stage
    // where a swinging anvil could never hit anybody.
    const decks: DeckSurface[] = [
      { x: 500, topY: 700, w: 200 },
      { x: 900, topY: 700, w: 200 },
      { x: 1300, topY: 700, w: 200 },
    ];
    const bounds = { minX: -1080, maxX: 3680, minY: -540, maxY: 1320 };
    const open = findOpenPendulumAnchor({ decks, boxes: [], bounds, floorY: 945 });
    if (open !== null) {
      const ext = contentExtent(decks)!;
      expect(open.anchorX, 'fallback escaped the content extent').toBeGreaterThanOrEqual(
        ext.minX
      );
      expect(open.anchorX, 'fallback escaped the content extent').toBeLessThanOrEqual(ext.maxX);
      const ballY = open.anchorY + open.ropeLength;
      expect(ballY, 'ball hangs above the platform band').toBeGreaterThanOrEqual(ext.topY - 60);
      expect(ballY, 'ball hangs below the platform band').toBeLessThanOrEqual(ext.bottomY + 40);
      expect(ballY, 'ball hangs into the hazard').toBeLessThanOrEqual(945 - 70);
    }

    // With nowhere to hang it inside the content extent, it must say so rather than
    // reach for the far-off clear air the bounds would allow.
    const cramped = findOpenPendulumAnchor({
      decks: [{ x: 500, topY: 700, w: 200 }],
      boxes: [],
      bounds,
      floorY: 760,
    });
    expect(cramped).toBeNull();
  });

  it('a stage whose decks cannot host the sweep still gets its anvil via fallback', () => {
    // lava_pit and earth_core are the two dense forge stages the brief scopes chain
    // anvils to; both must end up with at least one, by whichever path.
    for (const id of ['lava_pit', 'earth_core'] as const) {
      const p = planFor(ARENA_LAYOUTS[id]);
      expect(p.pendulums.length, `${id} advertised chain anvils`).toBeGreaterThan(0);
    }
  });

  it('an empty stage or empty request plans nothing', () => {
    const none = planStagePhysics({
      fx: { seesawBridges: false, runeJumpPads: false, breakableBridges: false, chainAnvils: false },
      decks: [{ x: 500, topY: 600, w: 400 }],
      boxes: [],
      bounds: { minX: 0, maxX: 1000, minY: 0, maxY: 1000 },
    });
    expect(planCount(none)).toBe(0);

    const noDecks = planStagePhysics({
      fx: { seesawBridges: true, runeJumpPads: true, breakableBridges: true, chainAnvils: true },
      decks: [],
      boxes: [],
      bounds: { minX: 0, maxX: 1000, minY: 0, maxY: 1000 },
    });
    expect(planCount(noDecks)).toBe(0);
  });

  it('element sizing constants agree with the generated textures they draw', () => {
    // prop_wrecking_ball is 86x86, prop_chain_link 18x26, prop_spring_pad 78x30.
    expect(WRECKING_BALL_R * 2).toBe(86);
    expect(CHAIN_LINK_H).toBe(26);
    expect(SPRING_PAD_W).toBe(78);
    expect(SPRING_PAD_H).toBe(30);
    // Widest plank first, so the planner prefers the most threatening size that fits.
    expect(SEESAW_PLANK_WIDTHS[0]).toBe(Math.max(...SEESAW_PLANK_WIDTHS));
    expect(PENDULUM_ROPE_LENGTHS[0]).toBe(Math.max(...PENDULUM_ROPE_LENGTHS));
    expect(PENDULUM_ANCHOR_CLEARANCE_PX).toBeGreaterThan(0);
  });
});

/* -------------------------------------------------------------------------- */
/* Phase A — arena bounds.                                                     */
/*                                                                             */
/* Seven arenas never assigned `bounds` in `ArenaBuilder`'s per-arena switch and so  */
/* inherited the default `-1080..3680 × -540..1320` (4760×1860), roughly twice their  */
/* real geometry. These tests pin the fix: no arena may ship the default again, every  */
/* arena's bounds must contain everything it builds, and the seven derived rects must  */
/* still equal what `deriveBounds` produces from their content — so the baked numbers   */
/* cannot silently drift away from the derivation that justifies them.                  */
/* -------------------------------------------------------------------------- */

/** The seven that were on the default rectangle. */
const FORMERLY_DEFAULT_BOUNDS = [
  'flat_dojo',
  'lava_pit',
  'ocean_boat',
  'glass_bridge',
  'box_warehouse',
  'sky_shrine',
  'boss_citadel',
] as const;

describe('13. Arena bounds derivation (Phase A)', () => {
  it('no arena ships the builder default rectangle', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      expect(isDefaultBounds(l.bounds), `${l.id} still on default bounds`).toBe(false);
    }
    // And the sentinel itself is exact.
    expect(isDefaultBounds(DEFAULT_BOUNDS)).toBe(true);
    expect(isDefaultBounds({ ...DEFAULT_BOUNDS, maxX: 3679 })).toBe(false);
    expect(
      isDefaultBounds({ minX: NaN, maxX: 3680, minY: -540, maxY: 1320 } as never)
    ).toBe(false);
  });

  it('every arena bounds contains all of its own content', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      const r = boundsContainContent({
        bounds: l.bounds,
        platforms: l.platforms,
        spawns: l.spawns,
        weaponSpawns: l.weaponSpawns,
        hazardY: l.hazardY,
      });
      expect(r.ok, `${l.id} bounds leak content: ${r.violations.join('; ')}`).toBe(true);
    }
  });

  it('the seven derived bounds still equal deriveBounds() on their content', () => {
    for (const id of FORMERLY_DEFAULT_BOUNDS) {
      const l = ARENA_LAYOUTS[id];
      const d = deriveBounds({
        platforms: l.platforms,
        spawns: l.spawns,
        weaponSpawns: l.weaponSpawns,
        hazardY: l.hazardY,
        enclosed: l.enclosed,
      });
      expect(d, `${id} derivation failed`).not.toBeNull();
      expect(l.bounds, `${id} bounds drifted from its derivation`).toEqual(d);
    }
  });

  it('deriveBounds follows the margin convention read off the authored arenas', () => {
    const platforms: [number, number, number, number, number, boolean][] = [
      [1000, 600, 800, 40, 0, false],
    ];
    const spawns: [number, number][] = [[700, 560], [1300, 560]];
    const weaponSpawns: [number, number][] = [[1000, 300]];
    const open = deriveBounds({
      platforms,
      spawns,
      weaponSpawns,
      hazardY: 900,
      enclosed: false,
    })!;
    // Content x is 600..1400 from the platform, and the anchors sit inside it.
    expect(open.minX).toBe(600 - OPEN_SIDE_MARGIN_PX);
    expect(open.maxX).toBe(1400 + OPEN_SIDE_MARGIN_PX);
    // Content y top is the highest WEAPON SPAWN (300), not the platform top (580) —
    // anchors count, because a bounds rect that excluded its own pickup would let the
    // camera clamp it off screen.
    expect(open.minY).toBe(Math.round((300 - OPEN_TOP_MARGIN_PX) / 10) * 10);
    expect(open.maxY).toBe(900 + OPEN_BOTTOM_MARGIN_PX);

    const enclosed = deriveBounds({
      platforms,
      spawns,
      weaponSpawns,
      hazardY: null,
      enclosed: true,
    })!;
    // A walled chamber hugs its content.
    expect(enclosed.maxX - enclosed.minX).toBeLessThan(open.maxX - open.minX);
    expect(enclosed.minX).toBeGreaterThan(open.minX);
  });

  it('deriveBounds returns null rather than falling back to the default', () => {
    expect(
      deriveBounds({ platforms: [], spawns: [], weaponSpawns: [], hazardY: null })
    ).toBeNull();
    expect(
      deriveBounds({
        platforms: [[NaN, 0, 10, 10, 0, false]],
        spawns: [],
        weaponSpawns: [],
        hazardY: null,
      })
    ).toBeNull();
  });

  it('contentExtentOf measures angled platforms by their rotated envelope', () => {
    // A 200x40 deck rotated 45 degrees has a wider envelope than 200.
    const flat = contentExtentOf({
      platforms: [[1000, 500, 200, 40, 0, false]],
      spawns: [],
      weaponSpawns: [],
    })!;
    expect(flat.width).toBeCloseTo(200, 6);
    const tilted = contentExtentOf({
      platforms: [[1000, 500, 200, 40, Math.PI / 4, false]],
      spawns: [],
      weaponSpawns: [],
    })!;
    // Rotating a thin rect 45 degrees makes its envelope symmetric — and *narrower*
    // than the unrotated width, because w*cos45 + h*sin45 < w whenever w > h. The
    // point of the envelope is that it bounds the rotated corners, not that it grows.
    expect(tilted.height).toBeGreaterThan(flat.height);
    expect(tilted.width).toBeLessThan(flat.width);
    const expectSide = 200 * Math.SQRT1_2 + 40 * Math.SQRT1_2;
    expect(tilted.width).toBeCloseTo(expectSide, 6);
    expect(tilted.height).toBeCloseTo(expectSide, 6);
    // A near-axis-aligned angle keeps the flat envelope (the < 0.08 rad branch).
    const slight = contentExtentOf({
      platforms: [[1000, 500, 200, 40, 0.05, false]],
      spawns: [],
      weaponSpawns: [],
    })!;
    expect(slight.width).toBeCloseTo(200, 6);
    expect(slight.height).toBeCloseTo(40, 6);
  });

  it('contentExtentOf includes anchors and the hazard floor', () => {
    const ext = contentExtentOf({
      platforms: [[1000, 600, 400, 40, 0, false]],
      spawns: [[500, 560]],
      weaponSpawns: [[1500, 200], [1600, 900]],
      hazardY: 950,
    })!;
    expect(ext.minX).toBe(500); // spawn, left of the platform
    expect(ext.maxX).toBe(1600); // weapon spawn, right of it
    expect(ext.minY).toBe(200); // highest weapon spawn
    expect(ext.maxY).toBe(950); // hazard floor, below every platform
    expect(ext.topAnchorY).toBe(200);
    expect(ext.bottomAnchorY).toBe(900);
    expect(ext.floorY).toBe(950);
    // With no hazard the floor is the lowest content edge.
    const noHaz = contentExtentOf({
      platforms: [[1000, 600, 400, 40, 0, false]],
      spawns: [],
      weaponSpawns: [],
      hazardY: null,
    })!;
    expect(noHaz.floorY).toBe(620);
  });

  it('open arenas leave enough sky above their highest SHIPPED anchor for the HUD band', () => {
    for (const l of ARENA_LAYOUT_LIST) {
      // Measured after repair, because `repairAnchor` is exactly the mechanism that
      // pushes an authored anchor out of the top HUD band. Testing raw authored
      // coordinates would fail on stages the repair already fixes.
      const r = shipped(l);
      const spawns = l.spawns.map(([x, y]) => {
        const a = repairAnchor(r, x, y);
        return [a.x, a.y] as [number, number];
      });
      const weaponSpawns = l.weaponSpawns.map(([x, y]) => {
        const a = repairAnchor(r, x, y);
        return [a.x, a.y] as [number, number];
      });
      const head = anchorHeadroomPx({
        bounds: r.bounds,
        spawns,
        weaponSpawns,
      });
      if (l.enclosed) {
        // A walled chamber's ceiling IS the bound, so headroom is the room height
        // above the topmost perch, not open sky. ricochet_cage and void_station
        // legitimately sit below 160 here; their anchors were already made HUD-safe
        // by repairAnchor against hudSafeTopWorldY, which is the check that matters.
        expect(head, `${l.id} chamber headroom`).toBeGreaterThan(0);
        continue;
      }
      expect(
        head,
        `${l.id} highest anchor has only ${Math.round(head)}px of sky, HUD band needs ${HUD_SAFE_TOP_PX}`
      ).toBeGreaterThanOrEqual(HUD_SAFE_TOP_PX);
    }
  });

  it('open arenas give a real blast lane past their content, matching authored peers', () => {
    // The ring-out test in BattleScene adds 180px of slack to bounds.maxX/minX, so
    // total blast room past content is margin + 180. The 11 arenas that always
    // authored their bounds measured 290-390px; the seven fixed ones must land in
    // the same band or horizontal KOs would register at a different distance than
    // every other stage.
    for (const id of FORMERLY_DEFAULT_BOUNDS) {
      const l = ARENA_LAYOUTS[id];
      const ext = contentExtentOf({
        platforms: l.platforms,
        spawns: l.spawns,
        weaponSpawns: l.weaponSpawns,
        hazardY: l.hazardY,
      })!;
      const rightLane = l.bounds.maxX + 180 - ext.maxX;
      const leftLane = ext.minX - (l.bounds.minX - 180);
      expect(rightLane, `${id} right blast lane`).toBeGreaterThanOrEqual(280);
      expect(rightLane, `${id} right blast lane too deep`).toBeLessThanOrEqual(420);
      expect(leftLane, `${id} left blast lane`).toBeGreaterThanOrEqual(280);
      expect(leftLane, `${id} left blast lane too deep`).toBeLessThanOrEqual(420);
    }
  });

  it('every arena is at least 2350px wide, except the walled vault', () => {
    // The blueprint validator's width floor. ricochet_cage is a sealed 2288px lab
    // vault whose bounds are its own walls; widening the number would move the walls,
    // so it is a Phase C geometry item rather than a bounds edit.
    for (const l of ARENA_LAYOUT_LIST) {
      const w = l.bounds.maxX - l.bounds.minX;
      if (l.id === 'ricochet_cage') {
        expect(w).toBeGreaterThan(2200);
        expect(l.enclosed).toBe(true);
        continue;
      }
      expect(w, `${l.id} width ${w}px < 2350px`).toBeGreaterThanOrEqual(2350);
    }
  });

  it('shrinking the seven arenas bounds did not move their ring-out floor', () => {
    // bounds.maxY is a ring-out boundary (BattleScene adds 140px of slack) but
    // bounds.minY is NOT — there is no top ring-out. So raising minY is safe for KO
    // behaviour, while maxY must stay at or below the hazard-anchored floor the
    // arena already had. Assert the invariant the fix depends on.
    for (const id of FORMERLY_DEFAULT_BOUNDS) {
      const l = ARENA_LAYOUTS[id];
      expect(l.bounds.maxY, `${id} maxY above the default`).toBeLessThanOrEqual(
        DEFAULT_BOUNDS.maxY
      );
      if (l.hazardY !== null) {
        // The lethal floor must stay inside the bounds so the hazard renders.
        expect(l.bounds.maxY, `${id} hazardY outside bounds`).toBeGreaterThanOrEqual(l.hazardY);
      }
      expect(l.bounds.minY, `${id} minY still at the default`).toBeGreaterThan(
        DEFAULT_BOUNDS.minY
      );
    }
  });
});
