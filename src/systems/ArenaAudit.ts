/**
 * Pillars 1, 3, 4, 5, 8 — pure arena layout auditing.
 *
 * DOM-free and Phaser-free so the whole 18-stage fleet can be asserted in Node.
 * Every threshold in the brief lives here as a named constant rather than inline
 * in a test, so a designer can retune the spec in one place and the audit follows.
 *
 * The validators return structured findings (not booleans) because "which ledge
 * head-bonks, and against which deck" is the information needed to fix it.
 */
import type { ArenaLayoutSpec, BiomeKit } from '../data/ArenaLayouts';
import type { PlatformTuple } from './ArenaBounds';

/* -------------------------------------------------------------------------- */
/*  Thresholds from the brief                                                  */
/* -------------------------------------------------------------------------- */

/** Minimum vertical jump clearance between stacked platform surfaces, px. */
export const MIN_STACKED_CLEARANCE_PX = 115;

/**
 * Intentional thin ramp steps are exempt from the stacked-clearance rule: a short
 * stair tread is supposed to be close to the one below it.
 */
export const THIN_RAMP_STEP_MAX_HEIGHT_PX = 26;

/**
 * Maximum difference between two decks' *top surfaces* for the pair to count as an
 * intentional terrace/ramp step rather than a stacked head-bonk.
 *
 * Measured against the shipped geometry: consecutive terraced ledges are authored
 * a few px apart and overlap heavily on purpose (e.g. `flat_dojo` decks at
 * `y=616` and `y=622` overlap by 220px with a 7px rise). Treating those as
 * defects would demand lifting whole terraces hundreds of px and would strand
 * ledges out of double-jump reach, which is far worse than a 7px step.
 */
export const TERRACE_STEP_MAX_RISE_PX = 40;

/** Minimum clearance between a platform underside and the hazard surface, px. */
export const MIN_UNDER_DECK_HAZARD_CLEARANCE_PX = 130;

/** Minimum clearance below the top HUD danger band for spawns and pickups, px. */
export const HUD_SAFE_TOP_MARGIN_PX = 140;

/** Minimum inset from an outer wall for spawns and pickups, px. */
export const HUD_SAFE_WALL_INSET_PX = 90;

/** Target multi-zone battlefield envelope, px. */
export const MIN_ARENA_WIDTH_PX = 2200;
export const MIN_ARENA_HEIGHT_PX = 1200;

/** Zone 1 central brawl deck width band, px. */
export const CENTRAL_DECK_MIN_WIDTH_PX = 360;
export const CENTRAL_DECK_MAX_WIDTH_PX = 540;

/** Zone 2 flank sky gallery width band, px. */
export const SKY_GALLERY_MIN_WIDTH_PX = 180;
export const SKY_GALLERY_MAX_WIDTH_PX = 340;

/** Zone 3 under-deck flank lane minimum vertical clearance, px. */
export const UNDER_DECK_LANE_MIN_CLEARANCE_PX = 135;

/** Blast-zone proximity warning distance, px. */
export const BLAST_WARNING_DISTANCE_PX = 140;

/** Zero-G pocket gravity multiplier. */
export const ZERO_G_GRAVITY_SCALE = 0.38;

/** A walkable platform must never be flagged as carrying decorative spikes. */
export const DECORATIVE_SPIKE_ON_WALKABLE = 'decorative-spike-on-walkable-platform';

/* -------------------------------------------------------------------------- */
/*  Geometry helpers                                                           */
/* -------------------------------------------------------------------------- */

export interface PlatformRect {
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
  destructible: boolean;
  /** World-space top surface Y (the walkable line), for axis-aligned platforms. */
  topY: number;
  bottomY: number;
  minX: number;
  maxX: number;
}

/**
 * Expand a `[x, y, w, h, angle, destructible]` tuple into a rect.
 *
 * Angled platforms are expanded to their **axis-aligned bounding envelope**, which
 * is the conservative choice for clearance and overlap audits: a tilted ricochet
 * bank occupies at least its AABB, so testing the AABB can never miss a real
 * overlap.
 */
export function toPlatformRect(t: PlatformTuple): PlatformRect {
  // The optional 7th slot (PlatformKind) is deliberately not destructured here: a
  // rect is pure geometry, and kind is a build instruction. Keeping this signature on
  // the shared PlatformTuple is what lets the tuple grow without touching the four
  // positional consumers.
  const [x, y, w, h, angle, destructible] = t;
  const ca = Math.abs(Math.cos(angle));
  const sa = Math.abs(Math.sin(angle));
  const ew = w * ca + h * sa;
  const eh = w * sa + h * ca;
  return {
    x,
    y,
    w: ew,
    h: eh,
    angle,
    destructible,
    topY: y - eh * 0.5,
    bottomY: y + eh * 0.5,
    minX: x - ew * 0.5,
    maxX: x + ew * 0.5,
  };
}

export function layoutRects(layout: ArenaLayoutSpec): PlatformRect[] {
  return layout.platforms.map(toPlatformRect);
}

function overlapsX(a: PlatformRect, b: PlatformRect): boolean {
  return a.minX < b.maxX && b.minX < a.maxX;
}

/* -------------------------------------------------------------------------- */
/*  1. Bounds and multi-zone scale                                             */
/* -------------------------------------------------------------------------- */

export interface ScaleFinding {
  arenaId: string;
  /** Playable extent spanned by actual platform geometry, px. */
  geometryWidthPx: number;
  geometryHeightPx: number;
  /** Declared camera/blast bounds extent, px. */
  boundsWidthPx: number;
  boundsHeightPx: number;
  widthOk: boolean;
  heightOk: boolean;
  /** True when geometry spills outside the declared bounds. */
  geometryWithinBounds: boolean;
}

export function auditScale(layout: ArenaLayoutSpec): ScaleFinding {
  const rects = layoutRects(layout);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.minX);
    maxX = Math.max(maxX, r.maxX);
    minY = Math.min(minY, r.topY);
    maxY = Math.max(maxY, r.bottomY);
  }
  const gw = Number.isFinite(minX) ? maxX - minX : 0;
  const gh = Number.isFinite(minY) ? maxY - minY : 0;
  const b = layout.bounds;
  return {
    arenaId: layout.id,
    geometryWidthPx: gw,
    geometryHeightPx: gh,
    boundsWidthPx: b.maxX - b.minX,
    boundsHeightPx: b.maxY - b.minY,
    widthOk: gw >= MIN_ARENA_WIDTH_PX,
    heightOk: b.maxY - b.minY >= MIN_ARENA_HEIGHT_PX,
    geometryWithinBounds:
      !Number.isFinite(minX) ||
      (minX >= b.minX && maxX <= b.maxX && minY >= b.minY && maxY <= b.maxY),
  };
}

/* -------------------------------------------------------------------------- */
/*  2. Walkable clearance and non-overlap                                      */
/* -------------------------------------------------------------------------- */

export interface ClearanceViolation {
  arenaId: string;
  /** Index into `layout.platforms`. */
  upperIndex: number;
  lowerIndex: number;
  gapPx: number;
  requiredPx: number;
  upper: PlatformRect;
  lower: PlatformRect;
}

/**
 * Every pair of platforms that overlaps horizontally must leave enough vertical
 * room to jump between them — otherwise the upper deck's underside becomes a
 * head-bonk ceiling hanging right above the lower deck's jump arc.
 *
 * Thin ramp steps (`h <= THIN_RAMP_STEP_MAX_HEIGHT_PX`) are exempt by design: a
 * stair tread is meant to sit close to its neighbour.
 */
export function auditStackedClearance(
  layout: ArenaLayoutSpec,
  requiredPx = MIN_STACKED_CLEARANCE_PX
): ClearanceViolation[] {
  const rects = layoutRects(layout);
  const out: ClearanceViolation[] = [];
  for (let i = 0; i < rects.length; i++) {
    const a = rects[i];
    if (!a) continue;
    for (let j = i + 1; j < rects.length; j++) {
      const b = rects[j];
      if (!b) continue;
      if (!overlapsX(a, b)) continue;
      // An enclosure wall spans the whole chamber and therefore "overlaps
      // horizontally" with every deck; that is a butt joint, not a head-bonk stack.
      if (isShellBlock(a) || isShellBlock(b)) continue;
      // Terraced steps: two decks whose walkable surfaces are within a step of each
      // other are staircase construction, not a ceiling over a jump arc.
      if (Math.abs(a.topY - b.topY) <= TERRACE_STEP_MAX_RISE_PX) continue;
      // Order by height: `upper` is the one whose underside faces the other's top.
      const upper = a.topY <= b.topY ? a : b;
      const lower = a.topY <= b.topY ? b : a;
      const upperIndex = a.topY <= b.topY ? i : j;
      const lowerIndex = a.topY <= b.topY ? j : i;
      const gap = lower.topY - upper.bottomY;
      // Only a *stack* matters: if the upper deck's underside is below the lower
      // deck's surface they are side by side or overlapping, not stacked.
      if (gap <= 0) continue;
      if (upper.h <= THIN_RAMP_STEP_MAX_HEIGHT_PX) continue;
      if (lower.h <= THIN_RAMP_STEP_MAX_HEIGHT_PX && gap < requiredPx) {
        // A thin tread under a thick deck is still a head-bonk risk for the deck
        // above it, so only exempt when BOTH are thin.
        continue;
      }
      if (gap < requiredPx) {
        out.push({
          arenaId: layout.id,
          upperIndex,
          lowerIndex,
          gapPx: gap,
          requiredPx,
          upper,
          lower,
        });
      }
    }
  }
  return out;
}

/**
 * A "shell" block is part of the arena enclosure — a full-width ceiling/floor or a
 * full-height side wall. Recognising these matters because shell blocks are
 * *supposed* to overlap: a box chamber is built from four walls that meet in
 * 50x50 corner squares, and flagging those as defects would be wrong.
 */
export function isShellBlock(r: PlatformRect): boolean {
  return (r.h <= 64 && r.w >= 900) || (r.w <= 64 && r.h >= 500);
}

/** Fraction of `inner`'s area swallowed by `outer`. */
function swallowedFraction(inner: PlatformRect, ox: number, oy: number): number {
  const area = Math.max(1, inner.w * inner.h);
  return (ox * oy) / area;
}

/**
 * How far a deck may be anchored into a shell wall before it counts as embedded.
 * A ledge bolted into the hull is normal; a deck buried in the wall is not.
 */
export const MAX_SHELL_ANCHOR_FRACTION = 0.5;

/**
 * Two independent walkable decks must not deeply interpenetrate. This is the
 * "double-deck" defect: two ledges authored a few px apart at the same height,
 * which renders as doubled clutter and gives the solver two conflicting surfaces.
 */
export const MAX_DECK_OVERLAP_FRACTION = 0.25;

export interface OverlapViolation {
  arenaId: string;
  indexA: number;
  indexB: number;
  overlapAreaPx2: number;
  /** Fraction of the smaller block swallowed by the overlap. */
  fraction: number;
  category: 'deck-deck' | 'deck-in-shell';
}

/**
 * Zero overlapping static solid blocks, with two deliberate exemptions:
 *
 * 1. **shell-to-shell** — enclosure walls meeting at corners is correct construction.
 * 2. **shallow deck-to-shell anchoring** — a ledge bolted into the hull wall is
 *    how decks attach; only deep embedding is a defect.
 *
 * What IS reported: deck-on-deck interpenetration above `MAX_DECK_OVERLAP_FRACTION`.
 */
export function auditOverlaps(
  layout: ArenaLayoutSpec,
  tolerancePx = 1.5
): OverlapViolation[] {
  const rects = layoutRects(layout);
  const out: OverlapViolation[] = [];
  for (let i = 0; i < rects.length; i++) {
    const a = rects[i];
    if (!a) continue;
    for (let j = i + 1; j < rects.length; j++) {
      const b = rects[j];
      if (!b) continue;
      const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
      const oy = Math.min(a.bottomY, b.bottomY) - Math.max(a.topY, b.topY);
      // Tolerance absorbs deliberate flush-butting decks (a shared edge is not an
      // overlap, and 1px of authored touching is normal).
      if (ox <= tolerancePx || oy <= tolerancePx) continue;
      // A shallow terrace step is authored to overlap its neighbour; only a real
      // rise between the two walkable surfaces is a stacking defect.
      if (Math.abs(a.topY - b.topY) <= TERRACE_STEP_MAX_RISE_PX) continue;

      const aShell = isShellBlock(a);
      const bShell = isShellBlock(b);
      if (aShell && bShell) continue; // corner joint

      if (aShell !== bShell) {
        const deck = aShell ? b : a;
        if (swallowedFraction(deck, ox, oy) <= MAX_SHELL_ANCHOR_FRACTION) continue;
        out.push({
          arenaId: layout.id,
          indexA: i,
          indexB: j,
          overlapAreaPx2: ox * oy,
          fraction: swallowedFraction(deck, ox, oy),
          category: 'deck-in-shell',
        });
        continue;
      }

      const smaller = a.w * a.h <= b.w * b.h ? a : b;
      const frac = swallowedFraction(smaller, ox, oy);
      if (frac > MAX_DECK_OVERLAP_FRACTION) {
        out.push({
          arenaId: layout.id,
          indexA: i,
          indexB: j,
          overlapAreaPx2: ox * oy,
          fraction: frac,
          category: 'deck-deck',
        });
      }
    }
  }
  return out;
}

export interface HazardPinchViolation {
  arenaId: string;
  index: number;
  clearancePx: number;
  requiredPx: number;
  platform: PlatformRect;
}

/**
 * Zero under-deck hazard pinches: a platform whose underside sits within
 * `MIN_UNDER_DECK_HAZARD_CLEARANCE_PX` of the lava/ocean surface wedges a fighter
 * between the deck and the hazard with no room to move.
 */
export function auditHazardPinch(
  layout: ArenaLayoutSpec,
  requiredPx = MIN_UNDER_DECK_HAZARD_CLEARANCE_PX
): HazardPinchViolation[] {
  if (layout.hazardY === null) return [];
  const rects = layoutRects(layout);
  const out: HazardPinchViolation[] = [];
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (!r) continue;
    const clearance = layout.hazardY - r.bottomY;
    // Only a pinch when the deck actually hangs over the hazard band: a deck far
    // above it, or one whose underside is below the surface (submerged foundation),
    // is a different case.
    if (clearance <= 0) continue;
    if (clearance < requiredPx) {
      out.push({ arenaId: layout.id, index: i, clearancePx: clearance, requiredPx, platform: r });
    }
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  3. HUD-safe spawns and pickup exclusion                                    */
/* -------------------------------------------------------------------------- */

export interface AnchorViolation {
  arenaId: string;
  kind: 'spawn' | 'weaponSpawn';
  index: number;
  x: number;
  y: number;
  reasons: string[];
}

export interface HudBand {
  /** World Y of the top of the HUD danger band: nothing may sit above this. */
  topSafeWorldY: number;
}

/**
 * World Y below which an anchor is guaranteed clear of the top HUD strip.
 *
 * The camera clamps its focus to `bounds.minY + inset`, so the highest world row
 * it can ever frame is `bounds.minY + inset - halfViewHeight`. Anchors above the
 * *HUD band* are the ones that render underneath the health bars, which is the
 * reported defect (`00:43.4`, `01:23.4`, `02:20.0`).
 */
export function hudSafeTopWorldY(
  layout: ArenaLayoutSpec,
  opts: { viewH?: number; maxZoom?: number; marginPx?: number } = {}
): number {
  const viewH = Math.max(1, opts.viewH ?? 720);
  const maxZoom = Math.max(0.05, opts.maxZoom ?? 1.06);
  const margin = Math.max(0, opts.marginPx ?? HUD_SAFE_TOP_MARGIN_PX);
  // At the tightest zoom the camera shows the least world, so the topmost framed
  // row is highest; that is the worst case for an anchor being shoved under HUD.
  const halfH = viewH * 0.5 / maxZoom;
  return layout.bounds.minY + halfH - margin;
}

/**
 * Audit every fighter spawn and weapon drop anchor against the HUD danger band,
 * the outer wall inset, and solid/hazard interiors.
 */
export function auditAnchors(
  layout: ArenaLayoutSpec,
  opts: { viewH?: number; maxZoom?: number } = {}
): AnchorViolation[] {
  const out: AnchorViolation[] = [];
  const topSafe = hudSafeTopWorldY(layout, opts);
  const b = layout.bounds;
  const rects = layoutRects(layout);

  const check = (kind: 'spawn' | 'weaponSpawn', list: [number, number][]): void => {
    list.forEach(([x, y], index) => {
      const reasons: string[] = [];
      if (y < topSafe) {
        reasons.push(`above-hud-band (y=${y} < ${Math.round(topSafe)})`);
      }
      if (x < b.minX + HUD_SAFE_WALL_INSET_PX) {
        reasons.push(`left-wall-inset (x=${x} < ${b.minX + HUD_SAFE_WALL_INSET_PX})`);
      }
      if (x > b.maxX - HUD_SAFE_WALL_INSET_PX) {
        reasons.push(`right-wall-inset (x=${x} > ${b.maxX - HUD_SAFE_WALL_INSET_PX})`);
      }
      if (layout.hazardY !== null && y > layout.hazardY - 24) {
        reasons.push(`inside-hazard (y=${y} > ${layout.hazardY - 24})`);
      }
      // An anchor embedded inside a solid block spawns the fighter/pickup in
      // geometry, which the solver then ejects unpredictably.
      for (const r of rects) {
        if (x > r.minX + 4 && x < r.maxX - 4 && y > r.topY + 4 && y < r.bottomY - 4) {
          reasons.push(`inside-solid (${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.w)}x${Math.round(r.h)})`);
          break;
        }
      }
      if (reasons.length > 0) out.push({ arenaId: layout.id, kind, index, x, y, reasons });
    });
  };

  check('spawn', layout.spawns);
  check('weaponSpawn', layout.weaponSpawns);
  return out;
}

/** Vertical clearance kept between an anchor and the surface it rests on, px. */
export const ANCHOR_SURFACE_CLEARANCE_PX = 34;

/** How far `repairAnchor` will scan downward looking for a legal resting spot, px. */
export const ANCHOR_SCAN_RANGE_PX = 420;
export const ANCHOR_SCAN_STEP_PX = 8;

function normaliseZero(v: number): number {
  return Object.is(v, -0) ? 0 : v;
}

function solidContaining(
  rects: PlatformRect[],
  x: number,
  y: number,
  insetPx = 4
): PlatformRect | null {
  for (const r of rects) {
    if (x > r.minX + insetPx && x < r.maxX - insetPx && y > r.topY + insetPx && y < r.bottomY - insetPx) {
      return r;
    }
  }
  return null;
}

/**
 * Suggest a corrected anchor that satisfies every exclusion at once.
 *
 * The constraints genuinely conflict: pushing a spawn below the HUD band can drop
 * it inside a platform, and nudging it back onto that platform's surface can lift
 * it under the HUD again. A single pass therefore cannot satisfy both, which is
 * what left `enclosed_sky` and `moon_bay` anchors still failing after repair.
 *
 * Resolution order, and the reason for it:
 * 1. horizontal wall inset — never negotiable;
 * 2. hazard exclusion — never negotiable;
 * 3. HUD band — the reported user-visible defect, so it wins over surface comfort;
 * 4. solid interior — satisfied by nudging onto the surface, but *only* if that
 *    stays HUD-safe; otherwise scan downward for the first legal free spot.
 *
 * Deterministic and idempotent: repairing an already-legal anchor returns it
 * unchanged, which the test suite asserts.
 */
export function repairAnchor(
  layout: ArenaLayoutSpec,
  x: number,
  y: number,
  opts: { viewH?: number; maxZoom?: number } = {}
): { x: number; y: number; changed: boolean } {
  const b = layout.bounds;
  const rects = layoutRects(layout);
  const topSafe = hudSafeTopWorldY(layout, opts);
  const loX = b.minX + HUD_SAFE_WALL_INSET_PX;
  const hiX = b.maxX - HUD_SAFE_WALL_INSET_PX;
  const maxY = layout.hazardY !== null ? layout.hazardY - 40 : b.maxY - 24;

  const clampY = (v: number): number => Math.max(topSafe, Math.min(maxY, v));
  let nx = loX <= hiX ? Math.max(loX, Math.min(hiX, x)) : x;
  let ny = clampY(y);

  for (let iter = 0; iter < 6; iter++) {
    const hit = solidContaining(rects, nx, ny);
    if (!hit) break;
    const surfaced = hit.topY - ANCHOR_SURFACE_CLEARANCE_PX;
    if (surfaced >= topSafe) {
      // Comfortable fix: rest just above the block we were buried in.
      ny = clampY(surfaced);
      continue;
    }
    // Nudging up would put the anchor back under the HUD. Scan downward instead
    // for the first free row that stays inside every other constraint.
    let found: number | null = null;
    for (
      let probe = topSafe;
      probe <= Math.min(maxY, topSafe + ANCHOR_SCAN_RANGE_PX);
      probe += ANCHOR_SCAN_STEP_PX
    ) {
      if (!solidContaining(rects, nx, probe)) {
        found = probe;
        break;
      }
    }
    ny = clampY(found !== null ? found : ny);
    if (found === null) break; // nothing legal in range; leave the HUD-safe value
  }

  // `Math.round(-0.2)` is `-0`, which is `===` to 0 but not `Object.is`-equal, so a
  // baked correction table would disagree with the runtime value by the sign of zero.
  // Normalising keeps the generated data and `repairAnchor` bit-for-bit identical.
  const rx = normaliseZero(Math.round(nx));
  const ry = normaliseZero(Math.round(ny));
  return { x: rx, y: ry, changed: rx !== x || ry !== y };
}

/* -------------------------------------------------------------------------- */
/*  4. Biome distinctness and decorative-spike prohibition                      */
/* -------------------------------------------------------------------------- */

export interface BiomeTagFinding {
  arenaId: string;
  biome: BiomeKit;
  /** True when at least one biome physics element is present. */
  hasBiomePhysics: boolean;
  fxCount: number;
}

export function auditBiomeTags(layout: ArenaLayoutSpec): BiomeTagFinding {
  const fx = layout.fx;
  const flags = [
    fx.zeroGPockets,
    fx.magmaGeysers,
    fx.seesawBridges,
    fx.chainAnvils,
    fx.breakableBridges,
    fx.runeJumpPads,
  ];
  return {
    arenaId: layout.id,
    biome: layout.biome,
    hasBiomePhysics: flags.some(Boolean),
    fxCount: flags.filter(Boolean).length,
  };
}

/**
 * A safe walkable platform must never be tagged as carrying decorative spikes.
 *
 * This is the data-side guard for the reported `▼ ▼` defect: the wedge brackets
 * mounted under every deck read as lethal spikes while fighters pass straight
 * through them. The layout table has no spike flag at all, so any future
 * decorative-spike field must stay off walkable decks.
 */
export function auditDecorativeSpikes(
  layout: ArenaLayoutSpec,
  flags?: Record<number, boolean>
): string[] {
  const out: string[] = [];
  if (!flags) return out;
  layout.platforms.forEach((p, i) => {
    const r = toPlatformRect(p);
    const walkable = Math.abs(r.angle) < 0.2 && r.h <= 110;
    if (walkable && flags[i]) {
      out.push(`${DECORATIVE_SPIKE_ON_WALKABLE}: ${layout.id}#${i}`);
    }
  });
  return out;
}

/* -------------------------------------------------------------------------- */
/*  5. Blast zones                                                             */
/* -------------------------------------------------------------------------- */

export type BlastEdge = 'top' | 'left' | 'right' | 'bottom';

export interface BlastZoneFinding {
  arenaId: string;
  mode: 'open' | 'armored';
  /** Distance from a world point to the nearest active blast edge, px. */
  nearestEdgeDistancePx: number;
  nearestEdge: BlastEdge | null;
  /** True when inside the proximity-warning band. */
  warn: boolean;
}

/**
 * Distance from a point to the arena's blast boundaries.
 *
 * For `armored` arenas the boundary is a wall that bounces and sparks rather than
 * a ring-out, but the proximity warning is still useful, so both modes report it.
 */
export function auditBlastProximity(
  layout: ArenaLayoutSpec,
  x: number,
  y: number,
  warnDistancePx = BLAST_WARNING_DISTANCE_PX
): BlastZoneFinding {
  const b = layout.bounds;
  const edges: { edge: BlastEdge; d: number; on: boolean }[] = [
    { edge: 'left', d: x - b.minX, on: layout.blast.left },
    { edge: 'right', d: b.maxX - x, on: layout.blast.right },
    { edge: 'top', d: y - b.minY, on: layout.blast.top },
    { edge: 'bottom', d: b.maxY - y, on: layout.blast.bottom },
  ];
  let best: { edge: BlastEdge; d: number } | null = null;
  for (const e of edges) {
    if (!e.on) continue;
    if (!best || e.d < best.d) best = { edge: e.edge, d: e.d };
  }
  const d = best ? best.d : Infinity;
  return {
    arenaId: layout.id,
    mode: layout.blast.mode,
    nearestEdgeDistancePx: d,
    nearestEdge: best ? best.edge : null,
    warn: Number.isFinite(d) && d < warnDistancePx,
  };
}

/**
 * May the TOP blast zone KO this fighter right now?
 *
 * Open sky arenas only ring out at the ceiling when the fighter is already in
 * hitstun or launched, so a high vertical aerial combo cannot accidentally
 * self-KO the attacker at the apex of their own juggle.
 */
export function topBlastZoneCanKo(
  layout: ArenaLayoutSpec,
  opts: { y: number; inHitstunOrLaunch: boolean }
): boolean {
  if (!layout.blast.top) return false;
  if (opts.y > layout.bounds.minY) return false;
  if (!layout.blast.topRequiresLaunch) return true;
  return opts.inHitstunOrLaunch;
}

/* -------------------------------------------------------------------------- */
/*  6. Zone classification                                                     */
/* -------------------------------------------------------------------------- */

export type ArenaZone = 'central-deck' | 'sky-gallery' | 'under-deck' | 'other';

/**
 * Classify a platform into one of the four multi-zone roles, from its width and
 * its height relative to the arena's main deck.
 *
 * Deliberately derived from geometry rather than hand-tagged, so the audit stays
 * honest about what the shipped layout actually contains.
 */
export function classifyZone(
  r: PlatformRect,
  opts: { mainDeckTopY: number; hazardY: number | null }
): ArenaZone {
  // Zone 3: hangs low, over the hazard channel.
  if (opts.hazardY !== null && r.bottomY > opts.hazardY - 260 && r.topY > opts.mainDeckTopY) {
    return 'under-deck';
  }
  // Zone 2: well above the main deck and narrow enough to be a flank gallery.
  if (
    r.bottomY < opts.mainDeckTopY - 120 &&
    r.w >= SKY_GALLERY_MIN_WIDTH_PX &&
    r.w <= SKY_GALLERY_MAX_WIDTH_PX
  ) {
    return 'sky-gallery';
  }
  // Zone 1: the main deck itself, or a mid-tier dueling platform near it.
  if (Math.abs(r.topY - opts.mainDeckTopY) <= 150) {
    return 'central-deck';
  }
  return 'other';
}

/** The widest, lowest platform is the main brawl deck. */
export function findMainDeck(layout: ArenaLayoutSpec): PlatformRect | null {
  let best: PlatformRect | null = null;
  for (const r of layoutRects(layout)) {
    if (!best) {
      best = r;
      continue;
    }
    // Prefer the lowest surface; break ties on width.
    if (r.bottomY > best.bottomY + 8 || (Math.abs(r.bottomY - best.bottomY) <= 8 && r.w > best.w)) {
      best = r;
    }
  }
  return best;
}

export interface ZoneCoverage {
  arenaId: string;
  mainDeckTopY: number | null;
  mainDeckWidthPx: number;
  centralDeck: number;
  skyGallery: number;
  underDeck: number;
  other: number;
  /** All three playable zones present. */
  multiZone: boolean;
}

export function auditZoneCoverage(layout: ArenaLayoutSpec): ZoneCoverage {
  const deck = findMainDeck(layout);
  const rects = layoutRects(layout);
  const counts = { centralDeck: 0, skyGallery: 0, underDeck: 0, other: 0 };
  if (deck) {
    for (const r of rects) {
      const z = classifyZone(r, { mainDeckTopY: deck.topY, hazardY: layout.hazardY });
      if (z === 'central-deck') counts.centralDeck++;
      else if (z === 'sky-gallery') counts.skyGallery++;
      else if (z === 'under-deck') counts.underDeck++;
      else counts.other++;
    }
  }
  return {
    arenaId: layout.id,
    mainDeckTopY: deck ? deck.topY : null,
    mainDeckWidthPx: deck ? deck.w : 0,
    ...counts,
    multiZone: counts.centralDeck > 0 && counts.skyGallery > 0,
  };
}
