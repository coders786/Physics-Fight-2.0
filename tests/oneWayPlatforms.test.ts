/**
 * One-way drop-through catwalks — the `--------` legend primitive.
 *
 * These cover the pure decision layer that both the Matter collision mask and the
 * arena support query must share. The wiring itself (mask installed per tick, support
 * boxes suppressed) is asserted separately in the integration tests below, because a
 * correct predicate wired to only ONE of the two grounding paths produces a fighter
 * that falls through a deck while `isGrounded()` still says true.
 */

import { describe, expect, it } from 'vitest';
import {
  ALL_ONE_WAY_CATEGORIES,
  MAX_ONE_WAY_SURFACES,
  isPassingThrough,
  oneWayCategoryForIndex,
  setCollisionMask,
  type CollisionFilterBody,
  DROP_THROUGH_CLEARANCE_PX,
  DROP_THROUGH_WINDOW_MS,
  FULL_COLLISION_MASK,
  MASK_IGNORING_ONE_WAY,
  NO_ONE_WAY_DROP,
  ONE_WAY_COLLISION_CATEGORY,
  ONE_WAY_LAND_TOLERANCE_PX,
  ONE_WAY_RISE_EPSILON,
  advanceOneWayDrop,
  oneWayCollisionState,
  oneWaySurfaceIsSolid,
  oneWaySurfaceUnderFighter,
  shouldBeginDropThrough,
  type OneWayFighterState,
  type OneWaySurface,
} from '../src/systems/OneWayPlatforms';

/** Deck slab thickness, px — a typical `--------` catwalk. */
const SLAB = 24;
/** A catwalk spanning x 800..1600 with its walkable top at y 500. */
const DECK: OneWaySurface = {
  id: 1,
  minX: 800,
  maxX: 1600,
  topY: 500,
  bottomY: 500 + SLAB,
  category: oneWayCategoryForIndex(0)!,
};
/** A second catwalk 300px below the first, overlapping in x. */
const LOWER: OneWaySurface = {
  id: 2,
  minX: 900,
  maxX: 1500,
  topY: 800,
  bottomY: 800 + SLAB,
  category: oneWayCategoryForIndex(1)!,
};

/**
 * Matter's own filter test, reimplemented from `Collision.canCollide`, so the bitmask
 * this module hands out is verified against the semantics the engine actually applies
 * rather than against a guess about what the number means.
 */
function matterCanCollide(
  a: { category: number; mask: number },
  b: { category: number; mask: number }
): boolean {
  return (a.category & b.mask) !== 0 && (b.category & a.mask) !== 0;
}

/** Collision state of a fighter standing still on the catwalk. */
function resting(overrides: Partial<Parameters<typeof oneWayCollisionState>[0]> = {}) {
  return oneWayCollisionState({
    surfaces: [DECK],
    fighterX: 1200,
    fighterHalfW: 30,
    prevBottomY: DECK.topY,
    bottomY: DECK.topY,
    velY: 0,
    state: NO_ONE_WAY_DROP,
    nowMs: 0,
    ...overrides,
  });
}

describe('one-way collision category and masks', () => {
  it('uses a category that does not collide with the ones already in use', () => {
    // ArenaBuilder uses 1 (fighters), 2 (platforms/props) and 4 on interactive
    // element bodies. 8 is the next free bit.
    expect(ONE_WAY_COLLISION_CATEGORY).toBe(8);
    for (const used of [1, 2, 4]) {
      expect(ONE_WAY_COLLISION_CATEGORY & used, `category ${used} must stay free`).toBe(0);
    }
  });

  it('gives every catwalk its own distinct bit', () => {
    // One shared category cannot work: clearing a mask is all-or-nothing, and a
    // fighter standing on an upper deck is always above every deck below it, so a
    // union decision is always "solid" and the fighter can never drop through.
    const seen = new Set<number>();
    for (let i = 0; i < MAX_ONE_WAY_SURFACES; i++) {
      const c = oneWayCategoryForIndex(i);
      expect(c, `index ${i} must have a category`).not.toBeNull();
      expect(seen.has(c!), `index ${i} reuses category ${c}`).toBe(false);
      seen.add(c!);
      // Never touches the categories already in use.
      expect(c! & 1).toBe(0);
      expect(c! & 2).toBe(0);
      expect(c! & 4).toBe(0);
      // Must stay a positive int32: bit 31 is negative in JS and would silently
      // break Matter's canCollide bitmask test.
      expect(c!, `index ${i} overflows int32`).toBeGreaterThan(0);
    }
    expect(seen.size).toBe(MAX_ONE_WAY_SURFACES);
  });

  it('refuses to allocate past the cap rather than aliasing two catwalks', () => {
    expect(oneWayCategoryForIndex(MAX_ONE_WAY_SURFACES)).toBeNull();
    expect(oneWayCategoryForIndex(MAX_ONE_WAY_SURFACES + 5)).toBeNull();
    expect(oneWayCategoryForIndex(-1)).toBeNull();
    expect(oneWayCategoryForIndex(1.5)).toBeNull();
    expect(oneWayCategoryForIndex(NaN)).toBeNull();
  });

  it('ALL_ONE_WAY_CATEGORIES is exactly the union of every allocated bit', () => {
    let union = 0;
    for (let i = 0; i < MAX_ONE_WAY_SURFACES; i++) union |= oneWayCategoryForIndex(i)!;
    expect(ALL_ONE_WAY_CATEGORIES).toBe(union);
    expect(ALL_ONE_WAY_CATEGORIES & DECK.category).toBe(DECK.category);
    expect(ALL_ONE_WAY_CATEGORIES & LOWER.category).toBe(LOWER.category);
  });

  it('the full mask collides with a catwalk and the ignoring mask does not', () => {
    const catwalk = { category: ONE_WAY_COLLISION_CATEGORY, mask: FULL_COLLISION_MASK };
    const fighterSolid = { category: 1, mask: FULL_COLLISION_MASK };
    const fighterDropping = { category: 1, mask: MASK_IGNORING_ONE_WAY };

    expect(matterCanCollide(fighterSolid, catwalk)).toBe(true);
    expect(matterCanCollide(fighterDropping, catwalk)).toBe(false);
  });

  it('dropping through a catwalk still collides with ordinary geometry', () => {
    // A fighter mid-drop must not fall through the solid floor, props or other
    // fighters — only the catwalk it jumped off.
    const fighterDropping = { category: 1, mask: MASK_IGNORING_ONE_WAY };
    for (const category of [1, 2, 4]) {
      const other = { category, mask: FULL_COLLISION_MASK };
      expect(
        matterCanCollide(fighterDropping, other),
        `category ${category} must still collide while dropping`
      ).toBe(true);
    }
  });

  it('the ignoring mask clears every catwalk bit and nothing else', () => {
    expect(MASK_IGNORING_ONE_WAY).toBe(FULL_COLLISION_MASK & ~ALL_ONE_WAY_CATEGORIES);
    expect(MASK_IGNORING_ONE_WAY & ALL_ONE_WAY_CATEGORIES).toBe(0);
    for (const used of [1, 2, 4]) {
      expect(MASK_IGNORING_ONE_WAY & used, `category ${used} must survive`).toBe(used);
    }
  });

  it('clearing one catwalk bit leaves the others solid', () => {
    // The whole point of per-surface categories.
    const mask = FULL_COLLISION_MASK & ~DECK.category;
    expect(mask & DECK.category).toBe(0);
    expect(mask & LOWER.category).toBe(LOWER.category);
    expect(matterCanCollide({ category: 1, mask }, { category: DECK.category, mask: FULL_COLLISION_MASK })).toBe(false);
    expect(matterCanCollide({ category: 1, mask }, { category: LOWER.category, mask: FULL_COLLISION_MASK })).toBe(true);
  });
});

describe('oneWaySurfaceIsSolid', () => {
  it('is solid for a fighter resting on the deck', () => {
    expect(
      oneWaySurfaceIsSolid({ prevBottomY: DECK.topY, velY: 0, topY: DECK.topY })
    ).toBe(true);
  });

  it('is solid for a fighter falling onto the deck from above', () => {
    expect(
      oneWaySurfaceIsSolid({ prevBottomY: DECK.topY - 200, velY: 9, topY: DECK.topY })
    ).toBe(true);
  });

  it('lets a rising fighter pass up through the deck', () => {
    expect(
      oneWaySurfaceIsSolid({ prevBottomY: DECK.topY + 40, velY: -12, topY: DECK.topY })
    ).toBe(false);
  });

  it('stays pass-through at the apex while the fighter is still below the deck', () => {
    // Jumped up through the catwalk but has not cleared it: falling again from below
    // must NOT snap it back onto the deck.
    expect(
      oneWaySurfaceIsSolid({ prevBottomY: DECK.topY + 60, velY: 0, topY: DECK.topY })
    ).toBe(false);
  });

  it('becomes solid at the apex once the fighter has cleared the deck', () => {
    // Jumped up through it and got above: standard one-way behaviour is to land on top.
    expect(
      oneWaySurfaceIsSolid({ prevBottomY: DECK.topY - 4, velY: 0, topY: DECK.topY })
    ).toBe(true);
  });

  it('tolerates resting-contact penetration without flickering', () => {
    // slop is 0.5px and one tick of fall adds a little more; the tolerance must cover
    // both or a standing fighter would alternate solid/pass-through every frame.
    for (const pen of [0.5, 1, 2, 4, ONE_WAY_LAND_TOLERANCE_PX]) {
      expect(
        oneWaySurfaceIsSolid({ prevBottomY: DECK.topY + pen, velY: 0.4, topY: DECK.topY }),
        `${pen}px of penetration should still read as solid`
      ).toBe(true);
    }
    // ...but genuinely below the deck must not.
    expect(
      oneWaySurfaceIsSolid({
        prevBottomY: DECK.topY + ONE_WAY_LAND_TOLERANCE_PX + 2,
        velY: 0.4,
        topY: DECK.topY,
      })
    ).toBe(false);
  });

  it('treats residual resting jitter as not rising, but a real jump as rising', () => {
    expect(
      oneWaySurfaceIsSolid({ prevBottomY: DECK.topY, velY: -ONE_WAY_RISE_EPSILON, topY: DECK.topY })
    ).toBe(true);
    expect(
      oneWaySurfaceIsSolid({
        prevBottomY: DECK.topY,
        velY: -(ONE_WAY_RISE_EPSILON + 0.01),
        topY: DECK.topY,
      })
    ).toBe(false);
    // A jump launch is far above the epsilon (typically -10 to -14 Matter units).
    expect(oneWaySurfaceIsSolid({ prevBottomY: DECK.topY, velY: -13, topY: DECK.topY })).toBe(
      false
    );
  });

  it('fails safe to solid on non-finite input', () => {
    // A NaN must never silently turn a floor into a hole.
    for (const bad of [NaN, Infinity, -Infinity]) {
      expect(oneWaySurfaceIsSolid({ prevBottomY: bad, velY: 0, topY: DECK.topY })).toBe(true);
      expect(oneWaySurfaceIsSolid({ prevBottomY: DECK.topY, velY: bad, topY: DECK.topY })).toBe(
        true
      );
      expect(oneWaySurfaceIsSolid({ prevBottomY: DECK.topY, velY: 0, topY: bad })).toBe(true);
    }
  });
});

describe('oneWaySurfaceUnderFighter', () => {
  it('finds the catwalk a grounded fighter stands on', () => {
    const s = oneWaySurfaceUnderFighter({
      surfaces: [DECK, LOWER],
      fighterX: 1200,
      fighterHalfW: 30,
      supportTopY: DECK.topY,
    });
    expect(s?.id).toBe(1);
  });

  it('returns null when the support is not a catwalk at all', () => {
    // Standing on a solid deck at some other height.
    expect(
      oneWaySurfaceUnderFighter({
        surfaces: [DECK],
        fighterX: 1200,
        fighterHalfW: 30,
        supportTopY: 700,
      })
    ).toBeNull();
    expect(
      oneWaySurfaceUnderFighter({
        surfaces: [DECK],
        fighterX: 1200,
        fighterHalfW: 30,
        supportTopY: null,
      })
    ).toBeNull();
  });

  it('rejects a catwalk at the right height but the wrong x', () => {
    // Matching on Y alone would accept a ledge the fighter is 2000px away from.
    expect(
      oneWaySurfaceUnderFighter({
        surfaces: [DECK],
        fighterX: 3000,
        fighterHalfW: 30,
        supportTopY: DECK.topY,
      })
    ).toBeNull();
  });

  it('accepts a fighter whose span just reaches the catwalk edge', () => {
    expect(
      oneWaySurfaceUnderFighter({
        surfaces: [DECK],
        fighterX: DECK.minX - 20,
        fighterHalfW: 30,
        supportTopY: DECK.topY,
      })?.id
    ).toBe(1);
    // 1px further and the span no longer reaches.
    expect(
      oneWaySurfaceUnderFighter({
        surfaces: [DECK],
        fighterX: DECK.minX - 31,
        fighterHalfW: 30,
        supportTopY: DECK.topY,
      })
    ).toBeNull();
  });
});

describe('shouldBeginDropThrough', () => {
  const groundedOnDeck = {
    grounded: true,
    jumpPressed: true,
    moveY: 1,
    standingSurface: DECK,
    state: NO_ONE_WAY_DROP,
  };

  it('fires on down+jump while grounded on a catwalk', () => {
    expect(shouldBeginDropThrough(groundedOnDeck)).toBe(true);
  });

  it('accepts crouch as holding down', () => {
    expect(shouldBeginDropThrough({ ...groundedOnDeck, moveY: 0, crouchShield: true })).toBe(true);
  });

  it('does nothing without down held — a plain jump must still jump', () => {
    expect(shouldBeginDropThrough({ ...groundedOnDeck, moveY: 0 })).toBe(false);
    expect(shouldBeginDropThrough({ ...groundedOnDeck, moveY: -1 })).toBe(false);
    // moveY is analog; a slight downward tilt is not a deliberate drop.
    expect(shouldBeginDropThrough({ ...groundedOnDeck, moveY: 0.4 })).toBe(false);
    expect(shouldBeginDropThrough({ ...groundedOnDeck, moveY: 0.6 })).toBe(true);
  });

  it('does not consume the jump when standing on a solid deck', () => {
    // The bug this guards: down+jump on ordinary geometry silently eating the jump.
    expect(shouldBeginDropThrough({ ...groundedOnDeck, standingSurface: null })).toBe(false);
  });

  it('requires a grounded fighter and a fresh jump press', () => {
    expect(shouldBeginDropThrough({ ...groundedOnDeck, grounded: false })).toBe(false);
    expect(shouldBeginDropThrough({ ...groundedOnDeck, jumpPressed: false })).toBe(false);
  });

  it('will not restart the window while already dropping through that surface', () => {
    // Otherwise holding down+jump extends the window forever and the fighter sinks
    // through the deck below as well.
    expect(
      shouldBeginDropThrough({
        ...groundedOnDeck,
        state: { dropSurfaceId: DECK.id, dropStartedAtMs: 1000 },
      })
    ).toBe(false);
    // A different surface may still start its own window.
    expect(
      shouldBeginDropThrough({
        ...groundedOnDeck,
        state: { dropSurfaceId: LOWER.id, dropStartedAtMs: 1000 },
      })
    ).toBe(true);
  });
});

describe('oneWayCollisionState', () => {
  it('is solid on every catwalk for a fighter resting on the upper one', () => {
    const r = resting();
    expect(r.passThroughIds).toEqual([]);
    expect(r.mask).toBe(FULL_COLLISION_MASK);
    expect(r.stillDropping).toBe(false);
  });

  it('a rising fighter passes through the deck it is inside', () => {
    const r = resting({
      surfaces: [DECK, LOWER],
      prevBottomY: DECK.topY + 40,
      bottomY: DECK.topY + 30,
      velY: -12,
    });
    // The deck being risen through MUST be suppressed, or Matter's penetration
    // resolution ejects the fighter upward out of the slab.
    expect(isPassingThrough(r, DECK.id)).toBe(true);
    expect(r.mask & DECK.category).toBe(0);
    // "Not rising" is a per-fighter condition, so LOWER is suppressed too while the
    // fighter climbs. That is inert rather than wrong: LOWER is 260px away, nothing
    // contacts it, and the moment the apex turns into a fall it becomes solid again —
    // which the next test pins, because that is the case that could actually break.
    expect(isPassingThrough(r, LOWER.id)).toBe(true);
  });

  it('a deck below re-engages the moment the rise turns into a fall', () => {
    // The behaviour the inert suppression above must not break: jump up through DECK,
    // and LOWER has to be solid again by the time the fighter comes down onto it.
    const rising = resting({
      surfaces: [DECK, LOWER],
      prevBottomY: DECK.topY + 40,
      bottomY: DECK.topY + 30,
      velY: -12,
    });
    expect(isPassingThrough(rising, LOWER.id)).toBe(true);

    const falling = resting({
      surfaces: [DECK, LOWER],
      prevBottomY: LOWER.topY - 60,
      bottomY: LOWER.topY - 40,
      velY: 7,
    });
    expect(isPassingThrough(falling, LOWER.id)).toBe(false);
    expect(falling.mask & LOWER.category).toBe(LOWER.category);
  });

  it('ignores catwalks the fighter is nowhere near horizontally', () => {
    // No x overlap -> no possible contact, so nothing is suppressed and nothing is
    // reported. A catwalk 1800px away must never influence the mask.
    const r = resting({ fighterX: 3000, prevBottomY: DECK.topY - 400, velY: 8 });
    expect(r.passThroughIds).toEqual([]);
    expect(r.mask).toBe(FULL_COLLISION_MASK);
  });

  it('a drop suppresses ONLY the surface jumped off', () => {
    // The bug a single shared category cannot express: with one bit for "one-way",
    // LOWER always qualifies (the fighter is above it), so the union is always solid
    // and the fighter can never leave DECK at all.
    const r = oneWayCollisionState({
      surfaces: [DECK, LOWER],
      fighterX: 1200,
      fighterHalfW: 30,
      prevBottomY: DECK.topY,
      bottomY: DECK.topY,
      velY: 3,
      state: { dropSurfaceId: DECK.id, dropStartedAtMs: 5000 },
      nowMs: 5020,
    });
    expect(r.stillDropping).toBe(true);
    expect(r.passThroughIds).toEqual([DECK.id]);
    expect(r.mask & DECK.category).toBe(0);
    expect(r.mask & LOWER.category).toBe(LOWER.category);
    expect(isPassingThrough(r, DECK.id)).toBe(true);
    expect(isPassingThrough(r, LOWER.id)).toBe(false);
  });

  it('a drop with nothing below suppresses the deck entirely', () => {
    const r = oneWayCollisionState({
      surfaces: [DECK],
      fighterX: 1200,
      fighterHalfW: 30,
      prevBottomY: DECK.topY,
      bottomY: DECK.topY,
      velY: 3,
      state: { dropSurfaceId: DECK.id, dropStartedAtMs: 5000 },
      nowMs: 5020,
    });
    expect(r.stillDropping).toBe(true);
    expect(r.passThroughIds).toEqual([DECK.id]);
    expect(matterCanCollide({ category: 1, mask: r.mask }, DECK as never)).toBe(false);
  });

  it('the window self-terminates once the fighter clears the whole slab', () => {
    // Measured against the UNDERSIDE, not the top face. Ending it at the top leaves a
    // band where the window has closed but the fighter is still inside the landing
    // tolerance, and the deck catches it again — it falls a few pixels and pops back
    // onto the surface it just dropped through. A tick simulation caught exactly that.
    const state = { dropSurfaceId: DECK.id, dropStartedAtMs: 5000 };
    // Still inside the slab: window open.
    const inside = oneWayCollisionState({
      surfaces: [DECK],
      fighterX: 1200,
      fighterHalfW: 30,
      prevBottomY: DECK.topY + 10,
      bottomY: DECK.bottomY - 1,
      velY: 6,
      state,
      nowMs: 5100,
    });
    expect(inside.stillDropping).toBe(true);
    expect(inside.passThroughIds).toEqual([DECK.id]);

    // Past the underside plus clearance: window closed, and the deck does NOT re-engage
    // because the fighter is now well below its top face.
    const cleared = oneWayCollisionState({
      surfaces: [DECK],
      fighterX: 1200,
      fighterHalfW: 30,
      prevBottomY: DECK.bottomY + 20,
      bottomY: DECK.bottomY + DROP_THROUGH_CLEARANCE_PX + 1,
      velY: 6,
      state,
      nowMs: 5100,
    });
    expect(cleared.stillDropping).toBe(false);
    // The window is closed, but the deck must NOT re-engage: the fighter is now below
    // its top face, so it stays pass-through and simply keeps falling. Re-engaging here
    // is the pop-back-up bug.
    expect(isPassingThrough(cleared, DECK.id)).toBe(true);
    expect(advanceOneWayDrop(state, cleared.stillDropping)).toEqual(NO_ONE_WAY_DROP);
  });

  it('the window expires after DROP_THROUGH_WINDOW_MS even if the fighter lingers', () => {
    const state = { dropSurfaceId: DECK.id, dropStartedAtMs: 5000 };
    const expired = oneWayCollisionState({
      surfaces: [DECK],
      fighterX: 1200,
      fighterHalfW: 30,
      prevBottomY: DECK.topY,
      bottomY: DECK.topY,
      velY: 0,
      state,
      nowMs: 5000 + DROP_THROUGH_WINDOW_MS,
    });
    expect(expired.stillDropping).toBe(false);
    // Back to resting on the deck.
    expect(expired.passThroughIds).toEqual([]);
  });

  it('a stale drop id for a surface that no longer exists is ignored', () => {
    // A catwalk can be destroyed or an arena rebuilt; a dangling id must not suppress
    // anything.
    const r = resting({ state: { dropSurfaceId: 999, dropStartedAtMs: 0 }, nowMs: 10 });
    expect(r.stillDropping).toBe(false);
    expect(r.passThroughIds).toEqual([]);
  });

  it('advanceOneWayDrop prunes a finished window and keeps an active one', () => {
    const active = { dropSurfaceId: DECK.id, dropStartedAtMs: 100 };
    expect(advanceOneWayDrop(active, true)).toBe(active);
    expect(advanceOneWayDrop(active, false)).toEqual(NO_ONE_WAY_DROP);
    expect(advanceOneWayDrop(NO_ONE_WAY_DROP, false)).toEqual(NO_ONE_WAY_DROP);
    expect(advanceOneWayDrop(NO_ONE_WAY_DROP, true)).toEqual(NO_ONE_WAY_DROP);
  });

  it('isPassingThrough is false for null and for unknown ids', () => {
    const r = { mask: FULL_COLLISION_MASK, passThroughIds: [DECK.id], stillDropping: true };
    expect(isPassingThrough(r, DECK.id)).toBe(true);
    expect(isPassingThrough(r, LOWER.id)).toBe(false);
    expect(isPassingThrough(r, null)).toBe(false);
  });

  it('an empty catwalk list yields a full mask and nothing suppressed', () => {
    const r = oneWayCollisionState({
      surfaces: [],
      fighterX: 1200,
      fighterHalfW: 30,
      prevBottomY: 0,
      bottomY: 0,
      velY: 0,
      state: NO_ONE_WAY_DROP,
      nowMs: 0,
    });
    expect(r.mask).toBe(FULL_COLLISION_MASK);
    expect(r.passThroughIds).toEqual([]);
    expect(r.stillDropping).toBe(false);
  });
});

describe('setCollisionMask', () => {
  it('reaches every part of a compound body, not just the parent', () => {
    // Fighters are compound: createGeometricMatterBody builds them via fromVertices or
    // Body.create({parts}). Matter tests the filters of the PART bodies sitting in the
    // broadphase buckets, so setting only the parent leaves the fighter unable to fall
    // through. It loops parts for restitution and friction for the same reason.
    const parts = [
      { collisionFilter: { category: 1, mask: FULL_COLLISION_MASK, group: 0 } },
      { collisionFilter: { category: 1, mask: FULL_COLLISION_MASK, group: 0 } },
    ];
    const body = { collisionFilter: { category: 1, mask: FULL_COLLISION_MASK, group: 0 }, parts };
    setCollisionMask(body, MASK_IGNORING_ONE_WAY);
    expect(body.collisionFilter!.mask).toBe(MASK_IGNORING_ONE_WAY);
    for (const p of parts) expect(p.collisionFilter!.mask).toBe(MASK_IGNORING_ONE_WAY);
  });

  it('is idempotent and restores the full mask', () => {
    const body = { collisionFilter: { category: 1, mask: FULL_COLLISION_MASK } };
    setCollisionMask(body, MASK_IGNORING_ONE_WAY);
    setCollisionMask(body, MASK_IGNORING_ONE_WAY);
    expect(body.collisionFilter!.mask).toBe(MASK_IGNORING_ONE_WAY);
    setCollisionMask(body, FULL_COLLISION_MASK);
    expect(body.collisionFilter!.mask).toBe(FULL_COLLISION_MASK);
  });

  it('tolerates a body with no filter and a self-referencing parts list', () => {
    // Matter parents list themselves in `parts`; the guard must not recurse forever.
    const bare: CollisionFilterBody = {};
    expect(() => setCollisionMask(bare, MASK_IGNORING_ONE_WAY)).not.toThrow();
    const self: CollisionFilterBody = { collisionFilter: { mask: FULL_COLLISION_MASK } };
    self.parts = [self];
    expect(() => setCollisionMask(self, MASK_IGNORING_ONE_WAY)).not.toThrow();
    expect(self.collisionFilter!.mask).toBe(MASK_IGNORING_ONE_WAY);
  });

  it('ignores a non-finite mask rather than corrupting the filter', () => {
    const body = { collisionFilter: { mask: FULL_COLLISION_MASK } };
    setCollisionMask(body, NaN);
    expect(body.collisionFilter!.mask).toBe(FULL_COLLISION_MASK);
  });
});

/* -------------------------------------------------------------------------- */
/* End-to-end behaviour, integrated tick by tick.                              */
/*                                                                             */
/* The pure predicates above are each individually correct, but one-way platforms     */
/* live or die on the SEQUENCE: a fighter must rise through a deck, land on it from    */
/* above, drop through it on command, and then land on the next deck down rather than  */
/* sinking through that one too. This harness integrates the same decision BattleScene  */
/* makes once per tick and applies the landing rule Matter's collision would, so the    */
/* whole arc is covered without a browser.                                             */
/*                                                                             */
/* Units: Matter reports velocity as displacement per step, so velY is px/tick and      */
/* gravity is px/tick^2. The fixed step is 90Hz, matching the game's manual integrator. */
/* -------------------------------------------------------------------------- */

const TICK_MS = 1000 / 90;
const GRAVITY_PX_PER_TICK2 = 1.0;
/** A normal jump launch, in the same units the spring pad uses (-26.5 is a pad). */
const JUMP_VEL = -13;

interface SimFighter {
  bottomY: number;
  prevBottomY: number;
  velY: number;
  nowMs: number;
  state: OneWayFighterState;
  grounded: boolean;
}

/**
 * Advance one tick: decide per-catwalk pass-through, integrate, then apply the landing
 * Matter's collision would have applied on every deck that is still solid.
 */
function simTick(
  f: SimFighter,
  surfaces: OneWaySurface[],
  opts: { x: number; halfW: number; input?: { down: boolean; jump: boolean } }
): { passThroughIds: number[] } {
  const input = opts.input ?? { down: false, jump: false };

  // The support query reports whichever catwalk the feet rest on, mirroring
  // ArenaBuilder.querySupportAt returning oneWaySurfaceId. This is the second of the
  // two grounding paths that must agree with the mask.
  const supportSurfaceId = (() => {
    if (!f.grounded) return null;
    for (const s of surfaces) {
      if (Math.abs(s.topY - f.bottomY) > DROP_THROUGH_CLEARANCE_PX + 2) continue;
      if (opts.x + opts.halfW < s.minX || opts.x - opts.halfW > s.maxX) continue;
      return s.id;
    }
    return null;
  })();

  if (input.down && input.jump) {
    const standing = oneWaySurfaceUnderFighter({
      surfaces,
      fighterX: opts.x,
      fighterHalfW: opts.halfW,
      supportSurfaceId,
    });
    if (
      standing !== null &&
      shouldBeginDropThrough({
        grounded: f.grounded,
        jumpPressed: true,
        moveY: input.down ? 1 : 0,
        standingSurface: standing,
        state: f.state,
      })
    ) {
      f.state = { dropSurfaceId: standing.id, dropStartedAtMs: f.nowMs };
    }
  }

  const r = oneWayCollisionState({
    surfaces,
    fighterX: opts.x,
    fighterHalfW: opts.halfW,
    prevBottomY: f.prevBottomY,
    bottomY: f.bottomY,
    velY: f.velY,
    state: f.state,
    nowMs: f.nowMs,
  });

  // Integrate.
  f.prevBottomY = f.bottomY;
  f.velY += GRAVITY_PX_PER_TICK2;
  f.bottomY += f.velY;

  // Landing rule: a deck that is still solid stops the fighter at its top face, exactly
  // as the Matter collision would when its category bit is set in the mask.
  f.grounded = false;
  for (const s of surfaces) {
    if (isPassingThrough(r, s.id)) continue;
    if (opts.x + opts.halfW < s.minX || opts.x - opts.halfW > s.maxX) continue;
    if (f.prevBottomY <= s.topY + ONE_WAY_LAND_TOLERANCE_PX && f.bottomY >= s.topY) {
      f.bottomY = s.topY;
      f.velY = 0;
      f.grounded = true;
      break;
    }
  }

  f.state = advanceOneWayDrop(f.state, r.stillDropping);
  f.nowMs += TICK_MS;
  return { passThroughIds: r.passThroughIds };
}

function makeFighter(bottomY: number, velY = 0, grounded = true): SimFighter {
  return { bottomY, prevBottomY: bottomY, velY, nowMs: 0, state: NO_ONE_WAY_DROP, grounded };
}

describe('one-way catwalks — integrated behaviour', () => {
  it('a fighter rests on the catwalk indefinitely', () => {
    const f = makeFighter(DECK.topY);
    for (let i = 0; i < 300; i++) {
      simTick(f, [DECK], { x: 1200, halfW: 30 });
    }
    expect(f.bottomY).toBe(DECK.topY);
    expect(f.grounded).toBe(true);
    expect(f.velY).toBe(0);
  });

  it('a fighter jumping up from BELOW passes through and lands on top', () => {
    // Starts under the catwalk. Jumping from on top of a deck can never take a fighter
    // below its top face, so the pass-through has to be set up from underneath — which
    // is also the case that matters, since being caught mid-rise and ejected upward is
    // the classic one-way platform bug.
    const f = makeFighter(DECK.topY + 40, JUMP_VEL, false);
    let snagged = false;
    let roseAbove = false;
    for (let i = 0; i < 200; i++) {
      const r = simTick(f, [DECK], { x: 1200, halfW: 30 });
      // A solid deck while the fighter is still below its top face would be a snag:
      // Matter's penetration resolution would eject it upward out of the slab.
      if (!isPassingThrough({ passThroughIds: r.passThroughIds } as never, DECK.id) &&
          f.bottomY > DECK.topY + ONE_WAY_LAND_TOLERANCE_PX) {
        snagged = true;
      }
      if (f.bottomY < DECK.topY) roseAbove = true;
      if (roseAbove && f.grounded) break;
    }
    expect(snagged, 'the deck went solid while the fighter was still inside it').toBe(false);
    expect(roseAbove).toBe(true);
    // Having cleared it, the fighter lands on top rather than falling back through.
    expect(f.grounded).toBe(true);
    expect(f.bottomY).toBe(DECK.topY);
    expect(f.velY).toBe(0);
  });

  it('down+jump drops through a lone catwalk and keeps falling', () => {
    const f = makeFighter(DECK.topY);
    const first = simTick(f, [DECK], { x: 1200, halfW: 30, input: { down: true, jump: true } });
    expect(first.passThroughIds).toEqual([DECK.id]);
    expect(f.state.dropSurfaceId).toBe(DECK.id);

    // Holding the input must not extend the window (that would sink it forever).
    for (let i = 0; i < 60; i++) {
      simTick(f, [DECK], { x: 1200, halfW: 30, input: { down: true, jump: true } });
    }
    expect(f.bottomY).toBeGreaterThan(DECK.topY + 200);
    expect(f.grounded).toBe(false);
    expect(f.state).toEqual(NO_ONE_WAY_DROP);
  });

  it('a plain jump on a catwalk still jumps — the press is not eaten', () => {
    const f = makeFighter(DECK.topY);
    f.velY = JUMP_VEL;
    f.grounded = false;
    for (let i = 0; i < 10; i++) {
      simTick(f, [DECK], { x: 1200, halfW: 30, input: { down: false, jump: true } });
    }
    expect(f.state).toEqual(NO_ONE_WAY_DROP);
    expect(f.bottomY).toBeLessThan(DECK.topY);
  });

  it('down+jump on a solid deck opens no drop window', () => {
    // Only LOWER is a catwalk and the fighter stands on ordinary geometry well above
    // it, so the support query names nothing and the press is left alone.
    const f = makeFighter(400, 0, true);
    simTick(f, [LOWER], { x: 1200, halfW: 30, input: { down: true, jump: true } });
    expect(f.state).toEqual(NO_ONE_WAY_DROP);
  });

  it('dropping through one catwalk lands on the catwalk below it', () => {
    // The case that proves per-surface categories are load-bearing: DECK is suppressed
    // while LOWER keeps its bit, so the fighter drops exactly one level and stops. With
    // a single shared category this never happens — LOWER is always solid, so the
    // fighter can never leave DECK at all.
    const f = makeFighter(DECK.topY);
    for (let i = 0; i < 300; i++) {
      simTick(f, [DECK, LOWER], {
        x: 1200,
        halfW: 30,
        input: i === 0 ? { down: true, jump: true } : { down: false, jump: false },
      });
      if (f.grounded && f.bottomY === LOWER.topY) break;
    }
    expect(f.bottomY).toBe(LOWER.topY);
    expect(f.grounded).toBe(true);
    expect(f.state).toEqual(NO_ONE_WAY_DROP);
  });

  it('a fighter falling from above lands on the catwalk', () => {
    const f = makeFighter(DECK.topY - 400, 4, false);
    for (let i = 0; i < 200; i++) {
      simTick(f, [DECK], { x: 1200, halfW: 30 });
      if (f.grounded) break;
    }
    expect(f.grounded).toBe(true);
    expect(f.bottomY).toBe(DECK.topY);
  });

  it('a fighter falling past the edge is not caught by the catwalk', () => {
    const f = makeFighter(DECK.topY - 100, 4, false);
    for (let i = 0; i < 60; i++) {
      const r = simTick(f, [DECK], { x: 3000, halfW: 30 });
      expect(r.passThroughIds, 'a catwalk 1800px away is irrelevant').toEqual([]);
    }
    expect(f.grounded).toBe(false);
    expect(f.bottomY).toBeGreaterThan(DECK.topY + 100);
  });

  it('the collision mask and the support query agree per catwalk', () => {
    // Grounding is decided twice in this game: by the Matter mask and by
    // ArenaBuilder.querySupportAt via Fighter.probeGroundSupport. BattleScene feeds
    // BOTH from the single OneWayTickResult, suppressing support for exactly the ids in
    // passThroughIds. A disagreement means a fighter falling through a deck while
    // isGrounded() says true, which breaks jump, dash, shield and coyote time at once.
    const scenarios: { name: string; f: SimFighter; surfaces: OneWaySurface[] }[] = [
      { name: 'resting on the upper deck', f: makeFighter(DECK.topY), surfaces: [DECK, LOWER] },
      {
        name: 'rising inside the upper deck',
        f: makeFighter(DECK.topY + 30, JUMP_VEL, false),
        surfaces: [DECK, LOWER],
      },
      {
        name: 'falling onto the upper deck',
        f: makeFighter(DECK.topY - 200, 6, false),
        surfaces: [DECK, LOWER],
      },
      {
        name: 'mid-drop through the upper deck',
        f: { ...makeFighter(DECK.topY), state: { dropSurfaceId: DECK.id, dropStartedAtMs: 0 } },
        surfaces: [DECK, LOWER],
      },
      { name: 'no catwalks', f: makeFighter(400), surfaces: [] },
    ];

    for (const sc of scenarios) {
      const r = oneWayCollisionState({
        surfaces: sc.surfaces,
        fighterX: 1200,
        fighterHalfW: 30,
        prevBottomY: sc.f.prevBottomY,
        bottomY: sc.f.bottomY,
        velY: sc.f.velY,
        state: sc.f.state,
        nowMs: 10,
      });
      for (const surf of sc.surfaces) {
        const maskLetsItThrough = (r.mask & surf.category) === 0;
        // BattleScene suppresses support for exactly the ids in passThroughIds.
        const supportSuppressed = isPassingThrough(r, surf.id);
        expect(
          maskLetsItThrough === supportSuppressed,
          `${sc.name}: mask and support query disagree about catwalk ${surf.id}`
        ).toBe(true);
        // And the pass-through list matches the mask bit for bit.
        expect(supportSuppressed, `${sc.name}: catwalk ${surf.id} mask`).toBe(maskLetsItThrough);
      }
    }
  });
});
