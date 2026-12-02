/**
 * Arena bounds derivation and validation (Phase A of the arena redesign).
 *
 * Why this module exists: 7 of the 18 shipped arenas never assigned `bounds` in
 * `ArenaBuilder`'s per-arena switch, so they silently inherited the builder's
 * default rectangle `-1080..3680 × -540..1320` = **4760 × 1860** — roughly twice
 * their real geometry. Measured content extents for those seven run 2510–3200 wide
 * and 642–933 tall.
 *
 * That is not a cosmetic problem. `bounds` is the camera's clamp rectangle, the
 * blast-zone definition and the denominator of every "how open is this stage"
 * metric:
 *   - `resolveCameraFrame` can centre on empty space a thousand pixels from any
 *     platform, because the clamp allows it;
 *   - stage-element placement initially hung a `lava_pit` wrecking ball at
 *     x = -780, which is clear and in-bounds and completely outside the stage
 *     (its decks run 400..2200) — patched locally by `contentExtent`, but the
 *     underlying data was still wrong;
 *   - an open-air ratio computed against the default reads 94–99% for every arena,
 *     which is why the redesign's "40% negative space" check cannot be written
 *     until bounds are real.
 *
 * The margins below are **read off the 11 arenas that do author their bounds**, not
 * invented. Measured against each arena's own content extent (every platform's
 * rotated AABB envelope, every spawn and weapon spawn, and the hazard surface):
 *
 *   open arenas     left −420…−180  right +110…+310  top −240…−40  bottom +150…+300
 *   enclosed arenas left   −4…0     right   +0…+4    top  −70…0    bottom   +0…+90
 *
 * Enclosed chambers are bounded by their own walls, so their bounds hug the content;
 * open stages carry sky and blast-zone margin on every side.
 */

/**
 * `[x, y, w, h, angleRad, destructible]` — the shipped platform tuple shape from
 * `ArenaLayoutSpec`. A real tuple type, not an interface with numeric keys, so it can
 * be destructured and so `ArenaLayoutSpec['platforms'][number]` is assignable to it.
 */
import type { PlatformKind, PlatformTuple } from '../data/ArenaLayouts';

// The tuple type moved to ArenaLayouts when it grew per-platform colour, mode and
// restitution slots for the geometry/dressing split; re-exported here so the existing
// consumers keep importing it from one place.
export type { PlatformTuple };

export interface BoundsRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** The builder's default rectangle. No arena should ship with these exact values. */
export const DEFAULT_BOUNDS: BoundsRect = {
  minX: -1080,
  maxX: 3680,
  minY: -540,
  maxY: 1320,
};

/** True when a rect is exactly the inherited default — i.e. never authored. */
export function isDefaultBounds(b: BoundsRect): boolean {
  return (
    !!b &&
    b.minX === DEFAULT_BOUNDS.minX &&
    b.maxX === DEFAULT_BOUNDS.maxX &&
    b.minY === DEFAULT_BOUNDS.minY &&
    b.maxY === DEFAULT_BOUNDS.maxY
  );
}

export interface ContentExtentResult {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
  /** Highest (smallest y) anchor: a spawn or weapon spawn. */
  topAnchorY: number;
  /** Lowest (largest y) anchor. */
  bottomAnchorY: number;
  /** Lethal floor when the arena has one, otherwise the lowest content edge. */
  floorY: number;
}

/**
 * The rectangle that actually contains everything an arena builds.
 *
 * Angled platforms are measured by their rotated AABB envelope (the same
 * conservative bound `ArenaBuilder` pushes into `fastSolidBoxes`), so a ricochet
 * bank cannot poke outside the derived bounds. Spawns, weapon spawns and the hazard
 * surface are included: a bounds rect that excluded its own spawn would let the
 * camera clamp a fighter out of frame.
 */
export function contentExtentOf(opts: {
  platforms: PlatformTuple[];
  spawns: [number, number][];
  weaponSpawns: [number, number][];
  hazardY?: number | null;
}): ContentExtentResult | null {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const p of opts.platforms ?? []) {
    if (!p) continue;
    const [x, y, w, h, a] = p;
    if (![x, y, w, h].every((v) => Number.isFinite(v))) continue;
    const ang = Number.isFinite(a) ? a : 0;
    if (Math.abs(ang) < 0.08) {
      minX = Math.min(minX, x - w * 0.5);
      maxX = Math.max(maxX, x + w * 0.5);
      minY = Math.min(minY, y - h * 0.5);
      maxY = Math.max(maxY, y + h * 0.5);
    } else {
      const ca = Math.abs(Math.cos(ang));
      const sa = Math.abs(Math.sin(ang));
      const hw = (w * ca + h * sa) * 0.5;
      const hh = (w * sa + h * ca) * 0.5;
      minX = Math.min(minX, x - hw);
      maxX = Math.max(maxX, x + hw);
      minY = Math.min(minY, y - hh);
      maxY = Math.max(maxY, y + hh);
    }
  }

  let topAnchorY = Infinity;
  let bottomAnchorY = -Infinity;
  for (const list of [opts.spawns ?? [], opts.weaponSpawns ?? []]) {
    for (const pt of list) {
      if (!pt) continue;
      const [x, y] = pt;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      topAnchorY = Math.min(topAnchorY, y);
      bottomAnchorY = Math.max(bottomAnchorY, y);
    }
  }

  const hazardY = Number.isFinite(opts.hazardY ?? NaN) ? (opts.hazardY as number) : null;
  if (hazardY !== null) maxY = Math.max(maxY, hazardY);

  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;
  if (!Number.isFinite(minY)) minY = maxY;
  if (!Number.isFinite(topAnchorY)) topAnchorY = minY;
  if (!Number.isFinite(bottomAnchorY)) bottomAnchorY = maxY;

  return {
    minX,
    maxX,
    minY,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    topAnchorY,
    bottomAnchorY,
    floorY: hazardY ?? maxY,
  };
}

/* -------------------------------------------------------------------------- */
/* Margins                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Horizontal margin each side of the content, px.
 *
 * The brief requires the outer **110px** of an arena never to hold a spawn or a
 * weapon drop. 110 is therefore a floor, not a guess; 160 is used so a fighter
 * knocked to the very edge still has room inside the blast zone before the boundary
 * itself, and it sits inside the authored range (+110…+310 right, −180…−420 left).
 */
export const OPEN_SIDE_MARGIN_PX = 160;

/**
 * Sky headroom above the highest content, px.
 *
 * Must exceed the brief's **160px** HUD exclusion band, or a spawn near the top of
 * the stage would sit under the HUD pill. 220 clears the band and leaves launch room;
 * the authored range is −40…−240, so this is at its generous end deliberately.
 */
export const OPEN_TOP_MARGIN_PX = 220;

/**
 * Depth below the lethal floor / lowest content, px.
 *
 * The authored median is +250 and the range +150…+300. This is the blast zone a
 * fighter falls through before the ring-out registers.
 */
export const OPEN_BOTTOM_MARGIN_PX = 250;

/** Enclosed chambers hug their walls: margin measured at −4…+4 / −70…0 / 0…+90. */
export const ENCLOSED_SIDE_MARGIN_PX = 4;
export const ENCLOSED_TOP_MARGIN_PX = 70;
export const ENCLOSED_BOTTOM_MARGIN_PX = 90;

/** Round to 10px so derived bounds read like authored ones. */
function round10(v: number): number {
  // `Object.is(-0, 0)` is false, and a derived bound of -0 would never toEqual an
  // authored 0, so the sign of zero is normalised away.
  const r = Math.round(v / 10) * 10;
  return r === 0 ? 0 : r;
}

/**
 * Derive an arena's bounds from what it actually builds.
 *
 * Returns `null` when the content extent cannot be computed, so a caller can never
 * silently fall back to the default rectangle again.
 */
export function deriveBounds(opts: {
  platforms: PlatformTuple[];
  spawns: [number, number][];
  weaponSpawns: [number, number][];
  hazardY?: number | null;
  enclosed?: boolean;
}): BoundsRect | null {
  const ext = contentExtentOf(opts);
  if (!ext) return null;

  if (opts.enclosed) {
    return {
      minX: round10(ext.minX - ENCLOSED_SIDE_MARGIN_PX),
      maxX: round10(ext.maxX + ENCLOSED_SIDE_MARGIN_PX),
      minY: round10(ext.minY - ENCLOSED_TOP_MARGIN_PX),
      maxY: round10(ext.maxY + ENCLOSED_BOTTOM_MARGIN_PX),
    };
  }

  return {
    minX: round10(ext.minX - OPEN_SIDE_MARGIN_PX),
    maxX: round10(ext.maxX + OPEN_SIDE_MARGIN_PX),
    // The top margin is measured from the highest *content*, but must also clear the
    // HUD band above the highest anchor — whichever demands more sky wins.
    minY: round10(
      Math.min(ext.minY - OPEN_TOP_MARGIN_PX, ext.topAnchorY - OPEN_TOP_MARGIN_PX)
    ),
    maxY: round10(ext.floorY + OPEN_BOTTOM_MARGIN_PX),
  };
}

/** Does a bounds rect fully contain everything the arena builds and places? */
export function boundsContainContent(opts: {
  bounds: BoundsRect;
  platforms: PlatformTuple[];
  spawns: [number, number][];
  weaponSpawns: [number, number][];
  hazardY?: number | null;
}): { ok: boolean; violations: string[] } {
  const ext = contentExtentOf(opts);
  const violations: string[] = [];
  if (!ext) return { ok: false, violations: ['no finite content'] };
  const b = opts.bounds;
  if (!b || ![b.minX, b.maxX, b.minY, b.maxY].every((v) => Number.isFinite(v))) {
    return { ok: false, violations: ['bounds are not finite'] };
  }
  if (b.minX > ext.minX) violations.push(`content left ${ext.minX} < bounds.minX ${b.minX}`);
  if (b.maxX < ext.maxX) violations.push(`content right ${ext.maxX} > bounds.maxX ${b.maxX}`);
  if (b.minY > ext.minY) violations.push(`content top ${ext.minY} < bounds.minY ${b.minY}`);
  if (b.maxY < ext.maxY) violations.push(`content bottom ${ext.maxY} > bounds.maxY ${b.maxY}`);
  if (Number.isFinite(opts.hazardY ?? NaN) && b.maxY < (opts.hazardY as number)) {
    violations.push(`hazardY ${opts.hazardY} below bounds.maxY ${b.maxY}`);
  }
  return { ok: violations.length === 0, violations };
}

/**
 * Headroom above the highest anchor, px — the brief's HUD exclusion band check.
 *
 * A spawn needs at least `HUD_SAFE_TOP_PX` of camera-reachable sky above it or it
 * renders under the health-bar pill.
 */
export const HUD_SAFE_TOP_PX = 160;

export function anchorHeadroomPx(opts: {
  bounds: BoundsRect;
  spawns: [number, number][];
  weaponSpawns: [number, number][];
}): number {
  let top = Infinity;
  for (const list of [opts.spawns ?? [], opts.weaponSpawns ?? []]) {
    for (const pt of list) {
      if (pt && Number.isFinite(pt[1])) top = Math.min(top, pt[1]);
    }
  }
  if (!Number.isFinite(top)) return Infinity;
  return top - opts.bounds.minY;
}
