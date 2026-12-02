/**
 * Pillars 1, 3, 5 — deterministic repair of shipped arena geometry.
 *
 * The audit (`ArenaAudit.ts`) *finds* defects; this module *fixes* them, purely
 * and reproducibly, so the correction set can be baked into data and re-verified
 * by the test suite rather than hand-edited into a 4300-line switch statement.
 *
 * Design constraints that shaped it:
 *
 * - **Walls are never moved.** Shell blocks define the blast zone and the chamber
 *   silhouette; shifting them would silently change ring-out behaviour. Only
 *   walkable decks are adjusted.
 * - **Repairs are idempotent and convergent.** `repairLayout` iterates to a fixed
 *   point, because raising a deck to clear lava can create a new head-bonk stack
 *   against the deck above it. The iteration cap is asserted by the tests.
 * - **Every correction records a reason**, so a reviewer can see why a ledge moved
 *   instead of having to diff coordinates.
 */
import type { ArenaId } from '../types';
import {
  ANCHOR_CORRECTIONS,
  PLATFORM_Y_CORRECTIONS,
} from '../data/ArenaCorrections';
import type { ArenaLayoutSpec } from '../data/ArenaLayouts';
import {
  MIN_STACKED_CLEARANCE_PX,
  MIN_UNDER_DECK_HAZARD_CLEARANCE_PX,
  isShellBlock,
  layoutRects,
  repairAnchor,
  toPlatformRect,
  type PlatformRect,
} from './ArenaAudit';

/** How many fixed-point passes before giving up (tests assert it converges sooner). */
export const MAX_REPAIR_PASSES = 8;

/** A deck may never be pushed outside the declared blast bounds by a repair. */
const BOUNDS_MARGIN_PX = 8;

/**
 * Hard cap on how far a single repair may raise a deck, px.
 *
 * Without this, clearance constraints cascade: lifting deck A to clear B pushes A
 * under C, which lifts C under D, and one 35px head-bonk turns into a 250px
 * migration that strands ledges beyond double-jump reach.
 *
 * 260px was chosen by measurement, not taste. Two sweeps were run over the shipped
 * 18-stage fleet (389 authored platforms):
 *
 * Residual audit findings vs cap:
 *
 *   cap  90px -> 171 moved, 10 residual findings
 *   cap 110px -> 175 moved,  4 residual findings
 *   cap 120px -> 175 moved,  2 residual findings
 *   cap 200px -> 185 moved,  1 residual finding
 *   cap 260px -> 185 moved,  0 residual findings   <-- selected
 *
 * An earlier draft of this comment justified 120px by claiming larger lifts would
 * strand ledges beyond double-jump reach. That claim was **wrong** and is recorded
 * here so it is not re-derived: a reachability sweep (nearest supporting surface
 * within a 240px vertical reach, counting only decks that overlap it horizontally)
 * returned *exactly 63 unreachable decks at cap 120, 200 and 260 alike*. The count
 * is completely insensitive to the cap, so it cannot discriminate between them.
 *
 * Those 63 are pre-existing high ledges in the shipped geometry — the flank sky
 * galleries the brief describes as reachable "by double-jump/wall-kick/launch pad",
 * which a purely vertical-support heuristic cannot see. They are not regressions
 * introduced by these repairs, and raising the cap does not add to them.
 *
 * With reachability ruled out as a constraint, the cap is chosen purely on the
 * criterion that matters: 260px clears every stacked-clearance and hazard-pinch
 * violation in the fleet for only 10 more moved decks than 120px did.
 */
export const MAX_REPAIR_LIFT_PX = 260;

/**
 * Per-deck running total of lift already applied, so the cap bounds the *total*
 * migration rather than each pass. Without this a 3-pass repair could move a deck
 * 270px.
 */
type LiftBudget = Map<number, number>;

function remainingLift(budget: LiftBudget, i: number): number {
  return Math.max(0, MAX_REPAIR_LIFT_PX - (budget.get(i) ?? 0));
}

function spendLift(budget: LiftBudget, i: number, lift: number): void {
  budget.set(i, (budget.get(i) ?? 0) + lift);
}

export interface GeometryCorrection {
  /** Original authored tuple, used as the lookup key. */
  from: [number, number, number, number];
  /** Corrected tuple. */
  to: [number, number, number, number];
  reasons: string[];
}

/** Stable key for a platform's authored geometry. */
export function geometryKey(x: number, y: number, w: number, h: number): string {
  return `${round2(x)},${round2(y)},${round2(w)},${round2(h)}`;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

interface RepairPassResult {
  rects: PlatformRect[];
  moved: boolean;
  reasons: Map<number, string[]>;
}

/**
 * One repair pass over the deck set, in place on a working copy.
 *
 * Pass order matters: hazard clearance first (it pushes decks *up*), then stacked
 * clearance (which also pushes up). Both only ever raise, so the process is
 * monotonic and cannot oscillate.
 */
function repairPass(
  layout: ArenaLayoutSpec,
  rects: PlatformRect[],
  budget: LiftBudget
): RepairPassResult {
  const reasons = new Map<number, string[]>();
  const addReason = (i: number, r: string): void => {
    const list = reasons.get(i);
    if (list) list.push(r);
    else reasons.set(i, [r]);
  };
  let moved = false;
  const shells = rects.map(isShellBlock);
  const hazardY = layout.hazardY;
  const b = layout.bounds;

  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (!r || shells[i]) continue;

    // (1) Under-deck hazard pinch: raise until the fighter-sized gap is restored.
    if (hazardY !== null) {
      const clearance = hazardY - r.bottomY;
      if (clearance > 0 && clearance < MIN_UNDER_DECK_HAZARD_CLEARANCE_PX) {
        let lift = MIN_UNDER_DECK_HAZARD_CLEARANCE_PX - clearance;
        lift = Math.min(lift, remainingLift(budget, i));
        if (lift <= 0) continue;
        const newY = r.y - lift;
        if (newY - r.h * 0.5 >= b.minY + BOUNDS_MARGIN_PX && !wouldEnterShell(r, lift, rects, shells)) {
          applyLift(r, lift);
          spendLift(budget, i, lift);
          addReason(
            i,
            `hazard-pinch: cleared ${Math.round(clearance)}px < ${MIN_UNDER_DECK_HAZARD_CLEARANCE_PX}px above hazardY=${hazardY}`
          );
          moved = true;
        }
      }
    }
  }

  // (2) Stacked clearance / double-deck interpenetration.
  for (let i = 0; i < rects.length; i++) {
    const a = rects[i];
    if (!a || shells[i]) continue;
    for (let j = 0; j < rects.length; j++) {
      if (i === j) continue;
      const other = rects[j];
      if (!other || shells[j]) continue;
      if (a.minX >= other.maxX || other.minX >= a.maxX) continue;

      const upperIsA = a.topY <= other.topY;
      const upper = upperIsA ? a : other;
      const lower = upperIsA ? other : a;
      const gap = lower.topY - upper.bottomY;

      const deeplyOverlapping =
        gap <= 0 &&
        Math.min(a.maxX, other.maxX) - Math.max(a.minX, other.minX) >
          Math.min(a.w, other.w) * 0.25;

      if (gap > MIN_STACKED_CLEARANCE_PX && !deeplyOverlapping) continue;
      if (gap <= 0 && !deeplyOverlapping) continue; // side-by-side, not stacked

      // Raise whichever of the pair is upper, but only if it is a movable deck.
      // Raise whichever of the pair is upper, but never a shell wall.
      const target = upperIsA ? i : j;
      const partner = upperIsA ? j : i;
      if (shells[target]) continue;
      const t = rects[target];
      if (!t) continue;
      const gapBefore = lower.topY - t.bottomY;
      let lift = MIN_STACKED_CLEARANCE_PX - gapBefore;
      if (lift <= 0) continue;
      lift = Math.min(lift, remainingLift(budget, target));
      if (lift <= 0) continue;
      if (t.y - lift - t.h * 0.5 < b.minY + BOUNDS_MARGIN_PX) continue;
      // Never lift a deck into the ceiling or a side wall it overlaps: that would
      // trade a head-bonk for a ledge buried inside solid geometry.
      if (wouldEnterShell(t, lift, rects, shells)) continue;
      applyLift(t, lift);
      spendLift(budget, target, lift);
      addReason(
        target,
        `stacked-clearance: ${Math.round(gapBefore)}px gap < ${MIN_STACKED_CLEARANCE_PX}px above deck #${partner}`
      );
      moved = true;
    }
  }

  return { rects, moved, reasons };
}

/** True when raising `r` by `lift` would push it into any shell block. */
function wouldEnterShell(
  r: PlatformRect,
  lift: number,
  rects: PlatformRect[],
  shells: boolean[]
): boolean {
  const topY = r.topY - lift;
  const bottomY = r.bottomY - lift;
  for (let k = 0; k < rects.length; k++) {
    if (!shells[k]) continue;
    const s = rects[k];
    if (!s) continue;
    if (r.minX >= s.maxX || s.minX >= r.maxX) continue;
    if (topY < s.bottomY && bottomY > s.topY) return true;
  }
  return false;
}

function applyLift(r: PlatformRect, lift: number): void {
  r.y -= lift;
  r.topY -= lift;
  r.bottomY -= lift;
}

/**
 * Repair a layout to a fixed point: decks are raised until every hazard pinch and
 * every head-bonk stack clears its threshold, then anchors are made HUD-safe.
 *
 * Returns a **new** layout; the input is never mutated.
 */
export function repairLayout(layout: ArenaLayoutSpec): {
  layout: ArenaLayoutSpec;
  corrections: GeometryCorrection[];
  passes: number;
  /** Largest single-deck total lift actually applied, px. */
  maxLiftPx: number;
  /** True when at least one deck hit `MAX_REPAIR_LIFT_PX` and could not go further. */
  budgetExhausted: boolean;
} {
  let rects = layoutRects(layout);
  const allReasons = new Map<number, string[]>();
  const budget: LiftBudget = new Map();
  let passes = 0;
  let moved = true;

  while (moved && passes < MAX_REPAIR_PASSES) {
    const res = repairPass(layout, rects, budget);
    rects = res.rects;
    moved = res.moved;
    passes++;
    for (const [i, rs] of res.reasons) {
      const list = allReasons.get(i);
      if (list) list.push(...rs);
      else allReasons.set(i, [...rs]);
    }
  }

  // Repairs only ever change Y. Rebuilding from the rects would swap a rotated
  // deck's authored span for its AABB width and drop the colour/mode/restitution
  // tail, so the tuple is carried through verbatim apart from the lifted centre.
  const platforms: ArenaLayoutSpec['platforms'] = rects.map((r, i) => {
    const t = layout.platforms[i];
    if (!t) return [r.x, round2(r.y), r.w, r.h, r.angle, r.destructible] as typeof t;
    return [t[0], round2(r.y), t[2], t[3], t[4], t[5], ...t.slice(6)] as typeof t;
  });

  const corrections: GeometryCorrection[] = [];
  layout.platforms.forEach((p, i) => {
    const r = rects[i];
    if (!r) return;
    const from: [number, number, number, number] = [p[0], p[1], p[2], p[3]];
    const to: [number, number, number, number] = [p[0], round2(r.y), p[2], p[3]];
    if (to[1] !== from[1]) {
      corrections.push({ from, to, reasons: allReasons.get(i) ?? ['geometry-repair'] });
    }
  });

  // Anchors: HUD band, wall inset, hazard interior, solid interior.
  const spawns = layout.spawns.map(([x, y]) => {
    const r = repairAnchor({ ...layout, platforms }, x, y);
    return [r.x, r.y] as [number, number];
  });
  const weaponSpawns = layout.weaponSpawns.map(([x, y]) => {
    const r = repairAnchor({ ...layout, platforms }, x, y);
    return [r.x, r.y] as [number, number];
  });

  return {
    layout: { ...layout, platforms, spawns, weaponSpawns },
    corrections,
    passes,
    maxLiftPx: corrections.reduce(
      (m, c) => Math.max(m, Math.abs(c.from[1] - c.to[1])),
      0
    ),
    budgetExhausted: [...budget.values()].some((v) => v >= MAX_REPAIR_LIFT_PX - 1e-6),
  };
}

/**
 * Build a correction lookup for one arena, keyed by authored geometry so the
 * runtime `addPlatform` interception is an O(1) map hit.
 */
export function correctionIndex(
  corrections: GeometryCorrection[]
): Map<string, GeometryCorrection> {
  const m = new Map<string, GeometryCorrection>();
  for (const c of corrections) m.set(geometryKey(c.from[0], c.from[1], c.from[2], c.from[3]), c);
  return m;
}

/**
 * Apply a precomputed correction to authored `addPlatform` arguments.
 *
 * Returns `null` when the platform needs no change, so the hot path in
 * `ArenaBuilder` is a single map lookup plus an early exit.
 */
export function correctPlatformArgs(
  index: Map<string, GeometryCorrection>,
  x: number,
  y: number,
  w: number,
  h: number
): [number, number, number, number] | null {
  const c = index.get(geometryKey(x, y, w, h));
  if (!c) return null;
  return c.to;
}

/* -------------------------------------------------------------------------- */
/*  Runtime lookup (consumed by `ArenaBuilder` at stage-build time)            */
/* -------------------------------------------------------------------------- */

/**
 * Corrected centre Y for an authored `addPlatform` call, or the authored Y when
 * that ledge needs no repair.
 *
 * Keyed on the authored `(x, y, w, h)` so the `isGrand4P` variants — which are
 * authored at different coordinates — fall through untouched. One object property
 * read on the hot path; no allocation, no scan of the platform list.
 */
export function correctedPlatformY(
  arenaId: ArenaId,
  x: number,
  y: number,
  w: number,
  h: number
): number {
  const table = PLATFORM_Y_CORRECTIONS[arenaId];
  if (!table) return y;
  const v = table[geometryKey(x, y, w, h)];
  return v === undefined ? y : v;
}

/**
 * Corrected fighter-spawn / weapon-drop anchor, or the authored coordinate when it
 * is already HUD-safe and clear of solids and hazards.
 */
export function correctedAnchor(
  arenaId: ArenaId,
  x: number,
  y: number
): { x: number; y: number } {
  const table = ANCHOR_CORRECTIONS[arenaId];
  if (!table) return { x, y };
  const v = table[`${x},${y}`];
  return v ? { x: v[0], y: v[1] } : { x, y };
}

/** Apply `correctedAnchor` across a whole spawn list, preserving order and length. */
export function correctedAnchorList(
  arenaId: ArenaId,
  list: { x: number; y: number }[]
): { x: number; y: number }[] {
  const table = ANCHOR_CORRECTIONS[arenaId];
  if (!table) return list;
  return list.map((p) => {
    const v = table[`${p.x},${p.y}`];
    return v ? { x: v[0], y: v[1] } : p;
  });
}
