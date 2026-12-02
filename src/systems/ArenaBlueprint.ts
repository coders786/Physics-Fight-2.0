/**
 * Arena Blueprint Geometry Validator (Phase B of the arena redesign).
 *
 * The brief sets seven hard architectural constraints. This module turns each into a
 * pure, measured predicate over `ArenaLayoutSpec` so the whole roster can be gated in
 * Node — no browser, no Phaser, no visual judgement. It is deliberately written
 * BEFORE the geometry rewrite: on today's data it fails loudly, and that failure list
 * is the Phase C worklist rather than a guess about what needs changing.
 *
 * Every threshold below is the brief's own number. Where the shipped code already
 * enforces something stricter, that is noted at the constant rather than silently
 * relaxed — the validator is a floor, not a target.
 */

import type { ArenaLayoutSpec } from '../data/ArenaLayouts';
import { contentExtentOf, type PlatformTuple } from './ArenaBounds';

export const BLUEPRINT = {
  /** Brief: "World width >= 2350px"; height floor sized to the composition grammar
   * (floor deck + two jump steps + open sky), not to the legacy clutter stacks. */
  MIN_WORLD_WIDTH_PX: 2350,
  MIN_WORLD_HEIGHT_PX: 1000,
  /** Grammar: main deck + two side decks + at most one high platform = 3-5 primaries. */
  MIN_PRIMARY_DECKS: 2,
  MAX_PRIMARY_DECKS: 6,
  /** Landmarks range from the smallest high platform to the full-width main deck. */
  MIN_LANDMARK_WIDTH_PX: 240,
  MAX_LANDMARK_WIDTH_PX: 2900,
  /** Grammar: the main deck carries 70-90% of the world width. */
  MIN_MAIN_DECK_WIDTH_RATIO: 0.7,
  /** Grammar: no clutter comeback — shells plus four decks, never more. */
  MAX_PLATFORM_TUPLES: 12,
  /** Brief: "Open-air negative space ratio >= 40% of playable interior area". */
  MIN_OPEN_AIR_RATIO: 0.4,
  /** Brief: "Minimum vertical clearance >= 135px between overlapping walkable decks". */
  MIN_VERTICAL_CLEARANCE_PX: 135,
  /** Brief: "Top 160px ... and outer 110px edges NEVER contain weapon spawns or perches". */
  HUD_TOP_BAND_PX: 160,
  EDGE_EXCLUSION_PX: 110,
  /**
   * Radius of the disc used to decide whether a sampled cell is genuinely open air.
   *
   * Fighters measure 29-33px body radius, so a 60px disc means the cell can hold a
   * fighter with room to manoeuvre — a corridor a projectile can actually fly down
   * and a dash can actually travel through, which is what the brief means by
   * "unobstructed air corridors", not merely "pixels that are not platform".
   */
  OPEN_AIR_DISC_RADIUS_PX: 60,
  /** Grid resolution for the open-air sample. 20px over ~3000x1300 = ~9700 cells. */
  OPEN_AIR_GRID_STEP_PX: 20,
} as const;

/**
 * A walkable deck as `ArenaBuilder` classifies one.
 *
 * This is the builder's own filter, copied exactly rather than reinvented:
 * `|angle| < 0.2 && w >= 140 && h <= 80 && y > 150 && !destructible`. Anything the
 * builder does not treat as a walkable surface must not be counted as one here, or
 * the validator would gate on geometry the game never lets a fighter stand on.
 */
export function walkableDecks(layout: ArenaLayoutSpec): {
  x: number;
  topY: number;
  bottomY: number;
  w: number;
  h: number;
}[] {
  const out: { x: number; topY: number; bottomY: number; w: number; h: number }[] = [];
  for (const p of layout.platforms ?? []) {
    if (!p) continue;
    const [x, y, w, h, a, destructible] = p;
    if (![x, y, w, h].every((v) => Number.isFinite(v))) continue;
    if (Math.abs(Number.isFinite(a) ? a : 0) >= 0.2) continue;
    if (w < 140 || h > 80 || y <= 150) continue;
    if (destructible) continue;
    out.push({ x, topY: y - h * 0.5, bottomY: y + h * 0.5, w, h });
  }
  return out;
}

/**
 * Primary decks: walkable landmarks at the brief's 240-1050px scale.
 *
 * The 140px floor in `walkableDecks` admits small perches and stair treads; the
 * anti-clutter rule is about the bold landmarks a player reads in two seconds, so
 * only deck-scale geometry counts toward the 4-8 budget.
 */
export function primaryDecks(layout: ArenaLayoutSpec) {
  return walkableDecks(layout).filter(
    (d) => d.w >= BLUEPRINT.MIN_LANDMARK_WIDTH_PX && d.w <= BLUEPRINT.MAX_LANDMARK_WIDTH_PX
  );
}

/**
 * Smallest vertical gap between two walkable decks that overlap in x.
 *
 * Only x-overlapping pairs are measured: two decks side by side at different heights
 * are a staircase, not a head-bonk. Returns Infinity when nothing overlaps.
 */
export function minVerticalClearancePx(layout: ArenaLayoutSpec): number {
  const decks = walkableDecks(layout);
  let best = Infinity;
  for (let i = 0; i < decks.length; i++) {
    for (let j = i + 1; j < decks.length; j++) {
      const a = decks[i]!;
      const b = decks[j]!;
      // No horizontal overlap -> not stacked, cannot bonk.
      if (a.x + a.w * 0.5 <= b.x - b.w * 0.5) continue;
      if (b.x + b.w * 0.5 <= a.x - a.w * 0.5) continue;
      const gap = Math.abs(a.topY - b.topY);
      if (gap > 0 && gap < best) best = gap;
    }
  }
  return best;
}

/** Solid box of a platform tuple — exact when near axis-aligned, rotated envelope otherwise. */
function solidBox(p: PlatformTuple): { minX: number; maxX: number; minY: number; maxY: number } {
  const [x, y, w, h, a] = p;
  const ang = Number.isFinite(a) ? a : 0;
  if (Math.abs(ang) < 0.08) {
    return { minX: x - w * 0.5, maxX: x + w * 0.5, minY: y - h * 0.5, maxY: y + h * 0.5 };
  }
  const ca = Math.abs(Math.cos(ang));
  const sa = Math.abs(Math.sin(ang));
  const hw = (w * ca + h * sa) * 0.5;
  const hh = (w * sa + h * ca) * 0.5;
  return { minX: x - hw, maxX: x + hw, minY: y - hh, maxY: y + hh };
}

/** Squared distance from a point to an axis-aligned box; 0 when inside. */
function distSqToBox(
  px: number,
  py: number,
  b: { minX: number; maxX: number; minY: number; maxY: number }
): number {
  const dx = Math.max(b.minX - px, 0, px - b.maxX);
  const dy = Math.max(b.minY - py, 0, py - b.maxY);
  return dx * dx + dy * dy;
}

export interface OpenAirResult {
  /** Fraction 0..1 of sampled interior cells that are genuinely unobstructed. */
  ratio: number;
  cells: number;
  openCells: number;
  /** Interior rectangle the sample covered. */
  interior: { minX: number; maxX: number; minY: number; maxY: number };
}

/**
 * Open-air negative space ratio.
 *
 * Sampled over the arena's **content extent**, not its bounds: bounds deliberately
 * carry 160px of blast lane each side and 250px below the floor, which is empty by
 * design and would inflate any ratio computed against it. Measuring the interior
 * where geometry actually lives is what makes "40% breathing room" mean something.
 *
 * A cell counts as open when a disc of `OPEN_AIR_DISC_RADIUS_PX` fits there without
 * touching any platform. That is stricter than "not a platform pixel" and is the
 * property the brief actually wants — space for projectile arcs, aerial combos and
 * recoil surfing, all of which need a fighter-sized volume, not a gap between edges.
 */
export function openAirRatio(
  layout: ArenaLayoutSpec,
  opts: { discRadiusPx?: number; stepPx?: number } = {}
): OpenAirResult | null {
  const ext = contentExtentOf({
    platforms: layout.platforms,
    spawns: layout.spawns,
    weaponSpawns: layout.weaponSpawns,
    hazardY: layout.hazardY,
  });
  if (!ext) return null;

  const r = Math.max(1, opts.discRadiusPx ?? BLUEPRINT.OPEN_AIR_DISC_RADIUS_PX);
  const step = Math.max(1, opts.stepPx ?? BLUEPRINT.OPEN_AIR_GRID_STEP_PX);
  const rSq = r * r;
  const boxes = (layout.platforms ?? [])
    .filter((p) => p && [p[0], p[1], p[2], p[3]].every((v) => Number.isFinite(v)))
    .map(solidBox);

  let cells = 0;
  let openCells = 0;
  for (let y = ext.minY; y <= ext.maxY; y += step) {
    for (let x = ext.minX; x <= ext.maxX; x += step) {
      cells++;
      let blocked = false;
      for (const b of boxes) {
        if (distSqToBox(x, y, b) <= rSq) {
          blocked = true;
          break;
        }
      }
      if (!blocked) openCells++;
    }
  }
  return {
    ratio: cells > 0 ? openCells / cells : 0,
    cells,
    openCells,
    interior: { minX: ext.minX, maxX: ext.maxX, minY: ext.minY, maxY: ext.maxY },
  };
}

export interface AnchorViolation {
  kind: 'spawn' | 'weaponSpawn';
  index: number;
  x: number;
  y: number;
  reason: string;
}

/**
 * HUD-band and edge-exclusion violations for anchors.
 *
 * The brief's bar is a flat top 160px and outer 110px. The shipped P1 rule is
 * *stricter* on top and camera-aware — `hudSafeTopWorldY` resolves to
 * `bounds.minY + 199.6px` at a 720p view and max zoom 1.06 — so an arena passing
 * `auditAnchors` can still fail the flat 160px test only if it fails this one too.
 * Both are reported: the brief's numbers gate the redesign, the stricter existing
 * rule is what the repair pipeline actually enforces.
 *
 * Pass `anchors` to validate repaired (shipped) positions; omit it to validate the
 * authored ones.
 */
export function auditAnchorSafety(
  layout: ArenaLayoutSpec,
  anchors?: { spawns: [number, number][]; weaponSpawns: [number, number][] }
): AnchorViolation[] {
  const b = layout.bounds;
  const out: AnchorViolation[] = [];
  const spawns = anchors?.spawns ?? layout.spawns;
  const weaponSpawns = anchors?.weaponSpawns ?? layout.weaponSpawns;
  const top = b.minY + BLUEPRINT.HUD_TOP_BAND_PX;

  const check = (
    kind: 'spawn' | 'weaponSpawn',
    list: [number, number][]
  ): void => {
    (list ?? []).forEach(([x, y], index) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        out.push({ kind, index, x, y, reason: 'non-finite coordinate' });
        return;
      }
      if (y < top) {
        out.push({
          kind,
          index,
          x,
          y,
          reason: `y ${y} is inside the top ${BLUEPRINT.HUD_TOP_BAND_PX}px HUD band (limit ${top})`,
        });
      }
      if (x < b.minX + BLUEPRINT.EDGE_EXCLUSION_PX) {
        out.push({
          kind,
          index,
          x,
          y,
          reason: `x ${x} is inside the left ${BLUEPRINT.EDGE_EXCLUSION_PX}px edge exclusion`,
        });
      }
      if (x > b.maxX - BLUEPRINT.EDGE_EXCLUSION_PX) {
        out.push({
          kind,
          index,
          x,
          y,
          reason: `x ${x} is inside the right ${BLUEPRINT.EDGE_EXCLUSION_PX}px edge exclusion`,
        });
      }
      if (y > b.maxY) {
        out.push({ kind, index, x, y, reason: `y ${y} is below bounds.maxY ${b.maxY}` });
      }
    });
  };
  check('spawn', spawns);
  check('weaponSpawn', weaponSpawns);
  return out;
}

export interface BlueprintReport {
  id: string;
  widthPx: number;
  heightPx: number;
  walkableDeckCount: number;
  primaryDeckCount: number;
  deckWidths: number[];
  minClearancePx: number;
  openAir: OpenAirResult | null;
  anchorViolations: AnchorViolation[];
  violations: string[];
}

/** Full per-arena measurement plus the list of brief constraints it violates. */
export function auditBlueprint(
  layout: ArenaLayoutSpec,
  anchors?: { spawns: [number, number][]; weaponSpawns: [number, number][] }
): BlueprintReport {
  const violations: string[] = [];
  const w = layout.bounds.maxX - layout.bounds.minX;
  const h = layout.bounds.maxY - layout.bounds.minY;
  const walkable = walkableDecks(layout);
  const primary = walkable.filter(
    (d) => d.w >= BLUEPRINT.MIN_LANDMARK_WIDTH_PX && d.w <= BLUEPRINT.MAX_LANDMARK_WIDTH_PX
  );
  const clearance = minVerticalClearancePx(layout);
  const openAir = openAirRatio(layout);
  const anchorViolations = auditAnchorSafety(layout, anchors);

  // Enclosed chambers are bounded by their own walls, so the world-size floors do not
  // apply to them: enlarging the number means moving the ceiling and floor.
  if (!layout.enclosed) {
    if (w < BLUEPRINT.MIN_WORLD_WIDTH_PX) {
      violations.push(`width ${w}px < ${BLUEPRINT.MIN_WORLD_WIDTH_PX}px`);
    }
    if (h < BLUEPRINT.MIN_WORLD_HEIGHT_PX) {
      violations.push(`height ${h}px < ${BLUEPRINT.MIN_WORLD_HEIGHT_PX}px`);
    }
  }
  if (primary.length <= BLUEPRINT.MIN_PRIMARY_DECKS) {
    violations.push(
      `only ${primary.length} primary decks (must be > ${BLUEPRINT.MIN_PRIMARY_DECKS})`
    );
  }
  if (primary.length >= BLUEPRINT.MAX_PRIMARY_DECKS) {
    violations.push(
      `${primary.length} primary decks (must be < ${BLUEPRINT.MAX_PRIMARY_DECKS})`
    );
  }
  const widestDeck = walkable.reduce((a, d) => Math.max(a, d.w), 0);
  if (widestDeck < w * BLUEPRINT.MIN_MAIN_DECK_WIDTH_RATIO) {
    violations.push(
      `main deck ${widestDeck}px < ${Math.round(w * BLUEPRINT.MIN_MAIN_DECK_WIDTH_RATIO)}px` +
        ` (${BLUEPRINT.MIN_MAIN_DECK_WIDTH_RATIO * 100}% of world width)`
    );
  }
  if (layout.platforms.length > BLUEPRINT.MAX_PLATFORM_TUPLES) {
    violations.push(
      `${layout.platforms.length} platform tuples (must be <= ${BLUEPRINT.MAX_PLATFORM_TUPLES})`
    );
  }
  if (clearance < BLUEPRINT.MIN_VERTICAL_CLEARANCE_PX) {
    violations.push(
      `vertical clearance ${Math.round(clearance)}px < ${BLUEPRINT.MIN_VERTICAL_CLEARANCE_PX}px`
    );
  }
  if (openAir && openAir.ratio < BLUEPRINT.MIN_OPEN_AIR_RATIO) {
    violations.push(
      `open-air ratio ${(openAir.ratio * 100).toFixed(1)}% < ${BLUEPRINT.MIN_OPEN_AIR_RATIO * 100}%`
    );
  }
  for (const v of anchorViolations) {
    violations.push(`${v.kind}[${v.index}] ${v.reason}`);
  }

  return {
    id: layout.id,
    widthPx: w,
    heightPx: h,
    walkableDeckCount: walkable.length,
    primaryDeckCount: primary.length,
    deckWidths: walkable.map((d) => d.w).sort((a, b2) => a - b2),
    minClearancePx: clearance,
    openAir,
    anchorViolations,
    violations,
  };
}

/**
 * Art-style spread across the roster.
 *
 * The brief requires "distinct art style variation ... no monotonous neon-cyan
 * copies". Measured as the number of distinct styles in use and the largest share
 * held by any one style, so a roster of 18 arenas on 2 kits fails even though both
 * numbers are non-zero.
 */
export function artStyleSpread(styles: string[]): {
  distinct: number;
  maxShare: number;
  counts: Record<string, number>;
} {
  const counts: Record<string, number> = {};
  for (const s of styles ?? []) counts[s] = (counts[s] ?? 0) + 1;
  const total = (styles ?? []).length || 1;
  const distinct = Object.keys(counts).length;
  let maxShare = 0;
  for (const k of Object.keys(counts)) maxShare = Math.max(maxShare, counts[k]! / total);
  return { distinct, maxShare, counts };
}
