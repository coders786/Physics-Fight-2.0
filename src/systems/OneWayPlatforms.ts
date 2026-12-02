/**
 * One-way drop-through platforms — the `--------` catwalk primitive.
 *
 * The brief's ASCII legend requires one-way drop-through catwalks, and the redesign
 * lays them into most arenas. This is the engine feature that makes them real.
 *
 * WHY THIS IS PURE AND WHY THAT MATTERS. Grounding in this game is decided twice and
 * independently: physically, by Matter collision between the fighter body and a static
 * platform body; and logically, by `ArenaBuilder.querySupportAt` scanning
 * `fastSolidBoxes`, which is what `Fighter.probeGroundSupport` reports as `grounded`.
 * A one-way platform has to be suppressed in BOTH, or the fighter falls through a deck
 * while `isGrounded()` still returns true — which would leave jump, dash, shield and
 * the coyote-time window all reading ground that is not there. Every decision below is
 * therefore a pure predicate the two call sites can share, so they cannot disagree.
 *
 * WHY MASK TOGGLING AND NOT PAIR SUPPRESSION. Phaser 4.2.1's Matter exposes
 * `collisionStart`/`collisionActive`/`collisionEnd` and `beforeUpdate`, but NOT
 * `beforeSolve`, and this project has no collision event hooks at all. The only
 * per-tick mechanism available is `body.collisionFilter.mask`, so one-way platforms get
 * their own category and a fighter that must pass through one has that category cleared
 * from its mask for the tick.
 *
 * ONE CATEGORY PER CATWALK, NOT ONE FOR ALL OF THEM. The obvious design — a single
 * category for "one-way", cleared from the fighter's mask while it drops — is wrong,
 * and provably so. Clearing is all-or-nothing, so the decision has to be a union over
 * the surfaces near the fighter; but a fighter standing on an upper catwalk is always
 * above every catwalk below it, so the lower one always qualifies and the union is
 * always "solid". The fighter then cannot drop through the upper deck at all. A
 * tick-by-tick simulation of exactly that stack is what caught it.
 *
 * So each catwalk gets its own category bit and the mask clears precisely the bits of
 * the surfaces this fighter must pass through this tick, leaving every other catwalk
 * solid. Matter allows 32 categories; 1 (fighters), 2 (platforms/props) and 4 are
 * taken, leaving bits 3..30 — far more than the brief's 5-7 decks per arena, and
 * `MAX_ONE_WAY_SURFACES` caps it well inside the positive-int32 range regardless.
 *
 * This also makes the two grounding paths agree exactly: `querySupportAt` reports the
 * id of the catwalk it contacted, and support is suppressed only when that specific id
 * is in the pass-through set.
 */

import {
  DROP_THROUGH_CLEARANCE_PX,
  DROP_THROUGH_WINDOW_MS,
  isDroppingThrough,
} from './GroundPhysics';

/**
 * First Matter collision category bit used by one-way catwalks.
 *
 * Categories 1 (fighters), 2 (platforms/props) and 4 are already in use on the
 * interactive element bodies in `ArenaBuilder`; 8 is the next free bit. Each catwalk
 * takes the next one up — see `oneWayCategoryForIndex`.
 */
export const ONE_WAY_COLLISION_CATEGORY = 8;

/**
 * How many catwalks one arena may have.
 *
 * `8 << 23` is 2^26; going further risks reaching bit 31, which is negative in a
 * JavaScript int32 and would silently break Matter's `canCollide` bitmask test. The
 * brief budgets 5-7 primary decks per arena, so this is generous by a wide margin.
 */
export const MAX_ONE_WAY_SURFACES = 24;

/**
 * The category bit for the nth catwalk, or null past `MAX_ONE_WAY_SURFACES`.
 *
 * Returning null rather than wrapping is deliberate: an arena that somehow exceeded
 * the cap builds the extra decks as ordinary solid platforms and warns, which is a
 * visible degradation, instead of aliasing two catwalks onto one bit and making them
 * pass through together.
 */
export function oneWayCategoryForIndex(index: number): number | null {
  if (!Number.isInteger(index) || index < 0 || index >= MAX_ONE_WAY_SURFACES) return null;
  return ONE_WAY_COLLISION_CATEGORY << index;
}

/** Every category bit a catwalk may occupy. */
export const ALL_ONE_WAY_CATEGORIES = (() => {
  let bits = 0;
  for (let i = 0; i < MAX_ONE_WAY_SURFACES; i++) bits |= oneWayCategoryForIndex(i)!;
  return bits;
})();

/** Matter's default mask: collide with every category. */
export const FULL_COLLISION_MASK = 0xffffffff;

/** Mask for a fighter that must fall through *every* catwalk this tick. */
export const MASK_IGNORING_ONE_WAY = FULL_COLLISION_MASK & ~ALL_ONE_WAY_CATEGORIES;

/**
 * How far below a catwalk's top surface a fighter may be and still count as having
 * been "above" it last tick, px.
 *
 * Must cover resting-contact penetration (`slop` is 0.5px) plus one tick of downward
 * travel, or a fighter standing still on a catwalk would flicker between solid and
 * pass-through. Small enough that a fighter genuinely below the deck never qualifies.
 */
export const ONE_WAY_LAND_TOLERANCE_PX = 6;

/**
 * Upward Matter velocity still treated as "not rising".
 *
 * Matter velocity is ~60px/s per unit, so 0.5 is ~30px/s — below perceptible motion
 * but enough to absorb the residual jitter of a body resting on a static surface.
 * A fighter leaving a jump is far above this (typically -10 to -14), so it passes
 * through cleanly.
 */
export const ONE_WAY_RISE_EPSILON = 0.5;

/** A one-way catwalk surface, in world space. */
export interface OneWaySurface {
  /** Stable identity, so dropping through one ledge never disables the one below. */
  id: number;
  minX: number;
  maxX: number;
  /** World Y of the walkable top face. */
  topY: number;
  /** This catwalk's own Matter collision category bit. */
  category: number;
  /**
   * World Y of the underside of the slab.
   *
   * Not decorative. A dropping fighter must clear the WHOLE slab before the deck
   * becomes solid again: `oneWaySurfaceIsSolid` treats anything within
   * `ONE_WAY_LAND_TOLERANCE_PX` below the top as "was above", so ending the drop
   * window at the top face lets the deck re-engage while the fighter is still inside
   * that tolerance. It then falls a few pixels and is caught again, popping back onto
   * the surface it just dropped through. Measuring against the underside closes the
   * window only once the fighter is genuinely below the geometry.
   */
  bottomY: number;
}

/**
 * Whether a one-way surface should be SOLID for a fighter this tick.
 *
 * Two conditions, both required:
 * 1. the fighter was at or above the surface last tick (`prevBottomY`), so a body
 *    rising from underneath is never caught mid-pass and ejected upward;
 * 2. the fighter is not rising, so a jump carries it clean through the deck and it
 *    only becomes solid again once the apex turns into a fall.
 *
 * `bottomY` is accepted for the drop-window test the caller runs alongside this.
 */
export function oneWaySurfaceIsSolid(opts: {
  prevBottomY: number;
  velY: number;
  topY: number;
  tolerancePx?: number;
}): boolean {
  const { prevBottomY, velY, topY } = opts;
  if (!Number.isFinite(prevBottomY) || !Number.isFinite(velY) || !Number.isFinite(topY)) {
    return true; // Never let a NaN silently make a floor pass-through.
  }
  const tol = opts.tolerancePx ?? ONE_WAY_LAND_TOLERANCE_PX;
  const wasAbove = prevBottomY <= topY + tol;
  const notRising = velY >= -ONE_WAY_RISE_EPSILON;
  return wasAbove && notRising;
}

/** Horizontal overlap between a fighter's span and a catwalk, with a small margin. */
function overlapsX(fighterX: number, fighterHalfW: number, s: OneWaySurface): boolean {
  return fighterX + fighterHalfW >= s.minX && fighterX - fighterHalfW <= s.maxX;
}

export interface OneWayFighterState {
  /** Surface the fighter is currently falling through, or null. */
  dropSurfaceId: number | null;
  /** Match-clock ms when that drop began, or null. */
  dropStartedAtMs: number | null;
}

export const NO_ONE_WAY_DROP: OneWayFighterState = {
  dropSurfaceId: null,
  dropStartedAtMs: null,
};

/**
 * The surface a grounded fighter is standing on, or null.
 *
 * `supportSurfaceId` is authoritative: it is the id the arena's own support query
 * reported for the box the fighter's feet actually contacted, so there is nothing to
 * guess at. `supportTopY` is the fallback for the Matter-intersection grounding path,
 * which reaches a body without going through the fast-box table; matching on Y alone
 * there would accept a catwalk the fighter is nowhere near horizontally, so the x-span
 * is checked as well.
 */
export function oneWaySurfaceUnderFighter(opts: {
  surfaces: OneWaySurface[];
  fighterX: number;
  fighterHalfW: number;
  supportSurfaceId?: number | null;
  supportTopY?: number | null;
  tolerancePx?: number;
}): OneWaySurface | null {
  const surfaces = opts.surfaces ?? [];
  if (opts.supportSurfaceId !== null && opts.supportSurfaceId !== undefined) {
    const byId = surfaces.find((s) => s.id === opts.supportSurfaceId);
    // An id from a previous arena build must not resolve against the current list.
    return byId ?? null;
  }
  const topY = opts.supportTopY;
  if (topY === null || topY === undefined || !Number.isFinite(topY)) return null;
  const tol = opts.tolerancePx ?? ONE_WAY_LAND_TOLERANCE_PX;
  for (const s of surfaces) {
    if (!overlapsX(opts.fighterX, opts.fighterHalfW, s)) continue;
    if (Math.abs(s.topY - topY) <= tol) return s;
  }
  return null;
}

/**
 * Whether a down+jump press should begin dropping through a catwalk.
 *
 * Requires all of: grounded, a fresh jump press, down held, actually standing on a
 * one-way surface, and not already in a drop window. Without the "standing on one-way"
 * check, down+jump on a solid deck would consume the player's jump and do nothing —
 * the classic bug that makes drop-through feel broken even when the collision side
 * works.
 */
export function shouldBeginDropThrough(opts: {
  grounded: boolean;
  jumpPressed: boolean;
  /** PlayerInputState.moveY, -1..1; down is positive. */
  moveY: number;
  crouchShield?: boolean;
  standingSurface: OneWaySurface | null;
  state: OneWayFighterState;
}): boolean {
  if (!opts.grounded || !opts.jumpPressed) return false;
  if (opts.standingSurface === null) return false;
  const downHeld = (opts.moveY ?? 0) > 0.5 || opts.crouchShield === true;
  if (!downHeld) return false;
  // Already dropping through this very surface: do not restart the window, or holding
  // down+jump would extend it indefinitely and the fighter would sink through the
  // next deck too.
  if (
    opts.state.dropSurfaceId !== null &&
    opts.state.dropSurfaceId === opts.standingSurface.id &&
    opts.state.dropStartedAtMs !== null
  ) {
    return false;
  }
  return true;
}

export interface OneWayTickResult {
  /** Collision mask to install on the fighter this tick. */
  mask: number;
  /**
   * Ids of the catwalks whose collision is suppressed for this fighter this tick.
   *
   * The support query must suppress exactly these and no others, so the two grounding
   * paths cannot disagree: Matter lets the fighter through the decks listed here, and
   * `Fighter.probeGroundSupport` reports no ground on those same decks.
   *
   * "Suppressed" is broader than "being dropped through", and deliberately so. A deck
   * the fighter is rising past, or is simply underneath, is also listed — in both cases
   * it must not collide. Only x-overlapping decks are ever considered, so a catwalk
   * across the stage is never touched. The list being non-empty therefore does not mean
   * the fighter is falling out of the stage; it means these specific decks will not
   * stop it this tick.
   */
  passThroughIds: number[];
  /** Whether the drop window for the keyed surface is still open. */
  stillDropping: boolean;
}

/**
 * Resolve every catwalk near a fighter for one tick.
 *
 * The mask and the pass-through set are returned together because they must never be
 * computed separately — a call site that got one right and the other wrong would
 * produce a fighter that either falls through every catwalk or cannot drop through any.
 *
 * The drop window is keyed to the surface the fighter actually jumped off, using
 * `GroundPhysics.isDroppingThrough`: it self-terminates once the fighter's bottom
 * clears that slab (so the next catwalk down stays solid) or after
 * `DROP_THROUGH_WINDOW_MS`, whichever comes first.
 */
export function oneWayCollisionState(opts: {
  surfaces: OneWaySurface[];
  fighterX: number;
  fighterHalfW: number;
  prevBottomY: number;
  bottomY: number;
  velY: number;
  state: OneWayFighterState;
  nowMs: number;
}): OneWayTickResult {
  const surfaces = opts.surfaces ?? [];
  const dropping =
    opts.state.dropSurfaceId !== null && opts.state.dropStartedAtMs !== null
      ? surfaces.find((s) => s.id === opts.state.dropSurfaceId) ?? null
      : null;

  const dropActive =
    dropping !== null &&
    isDroppingThrough({
      fighterBottomY: opts.bottomY,
      // The deck's UNDERSIDE, not its top face — see OneWaySurface.bottomY. Passing
      // topY here leaves a band where the window has closed but the fighter is still
      // inside the landing tolerance, and it gets caught on the deck it just left.
      platformTopY: dropping.bottomY,
      msSinceDropStart: Math.max(0, opts.nowMs - (opts.state.dropStartedAtMs ?? 0)),
    });

  const passThroughIds: number[] = [];
  let mask = FULL_COLLISION_MASK;
  for (const s of surfaces) {
    // No x overlap -> no possible contact, so its bit is irrelevant and left set.
    if (!overlapsX(opts.fighterX, opts.fighterHalfW, s)) continue;
    // The surface being dropped through is suppressed for the window; every other
    // catwalk keeps its own bit, which is what lets a fighter drop one ledge and land
    // on the next instead of sinking through both.
    const suppressedByDrop = dropActive && dropping !== null && s.id === dropping.id;
    const solid =
      !suppressedByDrop &&
      oneWaySurfaceIsSolid({
        prevBottomY: opts.prevBottomY,
        velY: opts.velY,
        topY: s.topY,
      });
    if (!solid) {
      passThroughIds.push(s.id);
      mask &= ~s.category;
    }
  }

  return { mask, passThroughIds, stillDropping: dropActive };
}

/** Whether a specific catwalk is pass-through for the fighter this tick. */
export function isPassingThrough(r: OneWayTickResult, surfaceId: number | null): boolean {
  if (surfaceId === null) return false;
  return r.passThroughIds.indexOf(surfaceId) !== -1;
}

/**
 * Prune a drop window that has finished.
 *
 * Called every tick so `dropSurfaceId` cannot outlive its window and accidentally
 * suppress the same surface on a later, unrelated pass.
 */
export function advanceOneWayDrop(
  state: OneWayFighterState,
  stillDropping: boolean
): OneWayFighterState {
  if (state.dropSurfaceId === null) return NO_ONE_WAY_DROP;
  return stillDropping ? state : NO_ONE_WAY_DROP;
}

/**
 * The part of a Matter body this module touches, expressed structurally.
 *
 * Deliberately not `MatterJS.BodyType`: keeping it structural means the mask
 * installation can be unit-tested with a plain object, which is the only way to test
 * it at all without a browser.
 */
export interface CollisionFilterBody {
  collisionFilter?: { category?: number; mask?: number; group?: number };
  parts?: CollisionFilterBody[];
}

/**
 * Install a collision mask on a body and every one of its parts.
 *
 * The parts matter, not just the parent: Matter's detector tests the filters of the
 * part bodies that sit in the broadphase buckets, and fighters are compound bodies
 * (`createGeometricMatterBody` builds them via `fromVertices` or `Body.create({parts})`).
 * Setting only the parent leaves the parts colliding with the catwalk and the fighter
 * still cannot fall through. `createGeometricMatterBody` loops parts for restitution
 * and friction for exactly the same reason.
 *
 * Idempotent and allocation-free, so it is safe to call every tick.
 */
export function setCollisionMask(body: CollisionFilterBody, mask: number): void {
  if (!Number.isFinite(mask)) return;
  if (body.collisionFilter) body.collisionFilter.mask = mask;
  const parts = body.parts;
  if (parts) {
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (part && part !== body && part.collisionFilter) part.collisionFilter.mask = mask;
    }
  }
}

/** Re-exported so callers do not have to import two modules for one feature. */
export { DROP_THROUGH_CLEARANCE_PX, DROP_THROUGH_WINDOW_MS };
