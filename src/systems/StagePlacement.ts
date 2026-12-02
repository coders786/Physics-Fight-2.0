/**
 * Pure placement planner for the interactive stage-physics elements (pillar 5).
 *
 * Why this is a separate module rather than inline in `ArenaBuilder`: the builders
 * create Matter bodies and sprites, so verifying that a stage actually *gets* its
 * advertised seesaws, bumpers, spring pads and pendulums would need a live Phaser
 * scene. Factoring the decision — which deck, at what coordinate, is it clear — out
 * of the side effects makes the whole placement auditable in Node, and it is the
 * same split the rest of the pillar work uses (`CameraRig`, `StagePhysics`,
 * `ArenaAudit` are pure; scenes are thin).
 *
 * The planner never invents coordinates. Every candidate comes from the deck list
 * that was really built, and every footprint is clearance-checked against that same
 * list plus the solid boxes, so an element can never be spawned intersecting
 * geometry. An arena whose decks leave no legal spot gets fewer elements, and the
 * caller reports what was actually planned.
 */

import { SEESAW_MAX_TILT_RAD } from './StagePhysics';

/** A walkable deck surface, as `ArenaBuilder` records it. */
export interface DeckSurface {
  /** Centre x of the deck. */
  x: number;
  /** Top (walkable) edge, world y. */
  topY: number;
  /** Full width, px. */
  w: number;
}

/** An axis-aligned solid box, as `ArenaBuilder` records it. */
export interface SolidBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface PlacementPlan {
  seesaws: { pivotX: number; pivotY: number; plankW: number; plankH: number }[];
  bumpers: { x: number; y: number; r: number }[];
  springPads: { x: number; deckTopY: number }[];
  pendulums: { anchorX: number; anchorY: number; ropeLength: number }[];
}

/** Which elements a stage wants, mirroring `ArenaLayoutSpec['fx']`. */
export interface StagePhysicsWants {
  seesawBridges: boolean;
  runeJumpPads: boolean;
  breakableBridges: boolean;
  chainAnvils: boolean;
}

/* -------------------------------------------------------------------------- */
/* Sizing — kept here so the planner and the builder cannot drift apart.        */
/* -------------------------------------------------------------------------- */

/** Cap per element type so a 4P grand stage never becomes a pinball table. */
export const MAX_SEESAWS = 2;
export const MAX_BUMPERS = 4;
export const MAX_SPRING_PADS = 3;
export const MAX_PENDULUMS = 2;

export const SPRING_PAD_W = 78;
export const SPRING_PAD_H = 30;
export const BUMPER_RADIUS_PX = 40;
/** Wrecking-ball collider radius, matching the 86px `prop_wrecking_ball` texture. */
export const WRECKING_BALL_R = 43;
/** `prop_chain_link` height; the rope is drawn as this many links. */
export const CHAIN_LINK_H = 26;
export const PENDULUM_ROPE_PX = 300;
export const SEESAW_PLANK_W = 460;
export const SEESAW_PLANK_H = 26;

/**
 * Plank widths to try, widest first.
 *
 * A seesaw needs roughly its own width in clear air, plus the end-drop sweep. Dense
 * stages simply do not have 460px of open span over a narrow ledge, and forcing the
 * plank anyway would spawn it intersecting a neighbouring deck. Shrinking the plank
 * is the honest answer: a shorter tilting bridge over a tighter gap is still a
 * tilting bridge, and the clearance guarantee is never traded away to hit a count.
 */
export const SEESAW_PLANK_WIDTHS = [460, 380, 320] as const;

/** Rope lengths to try, longest first — same reasoning as the plank widths. */
export const PENDULUM_ROPE_LENGTHS = [300, 240, 200] as const;
/** Fulcrum height for the narrow-ledge form: the plank hinges this far above it. */
export const SEESAW_FULCRUM_H = 40;

/* --- Gap-spanning bridge form (the `/======\` in the design blueprints) --- */

/** Largest deck-height step a bridge may span, px. Ruins terrace, so a strict height match finds nothing. */
export const SEESAW_MAX_STEP_PX = 80;
/** Smallest and largest open gap a bridge may span, px. */
export const SEESAW_MIN_GAP_PX = 80;
export const SEESAW_MAX_GAP_PX = 420;
/** How far each plank end must reach past the deck edge it bridges from, px. */
export const SEESAW_END_OVERLAP_PX = 70;
/**
 * Extra fulcrum height above the plank's own end drop.
 *
 * The bridge hinges high enough that at full tilt the LOW end is still this far above
 * the deck tops it spans, so a tilted plank can never drive into its own supports.
 * Without the margin the end lands exactly on the deck edge and the collider fights
 * the constraint every step.
 */
export const SEESAW_BRIDGE_CLEARANCE_PX = 34;

/**
 * Fulcrum height for a gap-spanning bridge.
 *
 * Derived, not tuned: the plank hinges at `deckTop - F`, and at full tilt the low end
 * sits at `deckTop - F + endDrop`. Requiring that to be at least
 * `SEESAW_BRIDGE_CLEARANCE_PX` above the deck top gives `F = endDrop + clearance`.
 */
export function seesawBridgeFulcrumPx(plankW: number): number {
  return seesawEndDropPx(plankW) + SEESAW_BRIDGE_CLEARANCE_PX;
}

/** A gap between two decks at bridgeable height, with the plank that would span it. */
export interface SeesawGapCandidate {
  pivotX: number;
  /** Deck-top level the fulcrum stands at (the higher of the two decks). */
  pivotY: number;
  plankW: number;
  plankH: number;
  gapPx: number;
}

/**
 * Find gaps a tilting bridge could span.
 *
 * This is the form the blueprints actually draw — `/========[ALTAR]========\` raised
 * between two wings — and it is the only form dense stages can host: a plank balanced
 * on a narrow ledge needs ~166px of clear air above the ledge, which a stage built
 * from stacked micro-shelves does not have anywhere. Measured on the shipped
 * geometry, gap-spanning hosts a bridge on enclosed_sky and glass_bridge where the
 * ledge rule hosts none on enclosed_sky.
 *
 * Pairs are emitted in a deterministic order (decks sorted by x, then topY) so the
 * same stage always resolves to the same bridges.
 */
export function findSeesawGaps(decks: DeckSurface[]): SeesawGapCandidate[] {
  const out: SeesawGapCandidate[] = [];
  if (!Array.isArray(decks) || decks.length < 2) return out;
  const sorted = decks.slice().sort((a, b) => a.x - b.x || a.topY - b.topY);
  const widthsAsc = SEESAW_PLANK_WIDTHS.slice().sort((p, q) => p - q);

  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i]!;
    for (let j = 0; j < sorted.length; j++) {
      if (i === j) continue;
      const b = sorted[j]!;
      if (b.x <= a.x) continue; // b must be strictly to the right
      if (Math.abs(a.topY - b.topY) > SEESAW_MAX_STEP_PX) continue;
      const gap = b.x - b.w * 0.5 - (a.x + a.w * 0.5);
      if (gap < SEESAW_MIN_GAP_PX || gap > SEESAW_MAX_GAP_PX) continue;

      // The plank must reach past both edges, but not past either deck's far side.
      const need = gap + SEESAW_END_OVERLAP_PX * 2;
      const room = gap + Math.min(a.w, b.w);
      let plankW = 0;
      for (const w of widthsAsc) {
        if (w >= need && w <= room) {
          plankW = w;
          break;
        }
      }
      if (plankW === 0) continue;

      out.push({
        pivotX: (a.x + a.w * 0.5 + (b.x - b.w * 0.5)) * 0.5,
        pivotY: Math.min(a.topY, b.topY),
        plankW,
        plankH: SEESAW_PLANK_H,
        gapPx: gap,
      });
    }
  }
  return out;
}
/** How far above the deck the pendulum anchor sits, beyond the rope itself. */
export const PENDULUM_ANCHOR_CLEARANCE_PX = 130;
/** How far above a deck a bumper floats, so there is an approach angle. */
export const BUMPER_MOUNT_HEIGHT_PX = 168;

/** Assumed deck thickness when testing clearance against a `DeckSurface`. */
const DECK_THICKNESS_PX = 80;

/**
 * Vertical drop of a seesaw plank end at maximum tilt.
 *
 * This is the number that decides where a seesaw may go: a plank tilts up to
 * `SEESAW_MAX_TILT_RAD`, so each end sweeps down by `halfW * sin(tilt)` — about 86px
 * for the 460px plank. If the supporting deck extended that far the end would drive
 * into its own support, which is why the deck must be narrow relative to the plank.
 */
export function seesawEndDropPx(plankW = SEESAW_PLANK_W): number {
  return plankW * 0.5 * Math.sin(SEESAW_MAX_TILT_RAD);
}

/**
 * Narrowest plank that a ledge of width `deckW` may carry.
 *
 * The constraint runs in this direction and not the other: the deck must stay well
 * inside the plank's span so that both ends overhang open air. If the deck were
 * wider than ~46% of the plank, a plank tilted to `SEESAW_MAX_TILT_RAD` would drive
 * its end into the very ledge supporting it.
 *
 * An earlier revision expressed this as a *maximum* plank per deck (`deckW / 0.46`),
 * which grew with deck width and therefore preferred the widest ledges — exactly
 * backwards, and it let a 460px plank be mounted on a 2600px floor shell.
 */
export function minPlankForDeck(deckW: number): number {
  return deckW / SEESAW_DECK_SPAN_RATIO;
}

/**
 * Largest deck span a plank may bridge, as a fraction of the plank width.
 *
 * At 0.46 a 460px plank needs a ledge of 212px or less, leaving ~124px of each end
 * cantilevered past the ledge — comfortably beyond the ~86px the end drops at full
 * tilt, so the end is always over open air.
 */
export const SEESAW_DECK_SPAN_RATIO = 0.46;

/**
 * Does this solid box *be* the given deck — i.e. is it the host the element mounts on?
 *
 * A deck appears in both lists: once as a walkable `DeckSurface` and once as its own
 * collider in the solid box list. Both have to be excluded together when testing the
 * footprint of something that deliberately rests on that deck, or the element rejects
 * itself. Matched on geometry rather than object identity because the two lists are
 * built independently by `ArenaBuilder`.
 */
function boxIsDeckHost(b: SolidBox, sf: DeckSurface): boolean {
  const bw = b.maxX - b.minX;
  const bcx = (b.minX + b.maxX) * 0.5;
  return (
    Math.abs(bcx - sf.x) < 2 &&
    Math.abs(bw - sf.w) < 2 &&
    Math.abs(b.minY - sf.topY) < 2
  );
}

/**
 * Is the axis-aligned box centred at `(cx, cy)` free of every solid surface?
 *
 * Tests both the walkable deck list and the solid box list, because a deck can be
 * walkable while a separate collider (glass, wall, shell) occupies the same air.
 *
 * `host` is the deck the element is mounting on, and is excluded from both lists.
 * Without that exclusion the check is unsatisfiable by construction: a spring pad's
 * footprint necessarily overlaps the top of the deck it sits on, so it always failed
 * against its own support. Excluding the host keeps the check meaningful — every
 * *other* deck, wall and collider in the footprint still rejects the placement.
 */
export function regionIsClear(
  decks: DeckSurface[],
  boxes: SolidBox[],
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  pad = 6,
  host?: DeckSurface
): boolean {
  if (![cx, cy, halfW, halfH].every((v) => Number.isFinite(v))) return false;
  const minX = cx - halfW - pad;
  const maxX = cx + halfW + pad;
  const minY = cy - halfH - pad;
  const maxY = cy + halfH + pad;

  for (const sf of decks) {
    if (!sf || ![sf.x, sf.topY, sf.w].every((v) => Number.isFinite(v))) continue;
    if (host && sf === host) continue;
    if (sf.x + sf.w * 0.5 < minX || sf.x - sf.w * 0.5 > maxX) continue;
    if (sf.topY > maxY || sf.topY + DECK_THICKNESS_PX < minY) continue;
    return false;
  }
  for (const b of boxes) {
    if (!b || ![b.minX, b.maxX, b.minY, b.maxY].every((v) => Number.isFinite(v))) continue;
    if (host && boxIsDeckHost(b, host)) continue;
    if (b.maxX < minX || b.minX > maxX) continue;
    if (b.maxY < minY || b.minY > maxY) continue;
    return false;
  }
  return true;
}

export interface PlanStagePhysicsOpts {
  fx: StagePhysicsWants;
  /** Walkable decks, in build order. Destructible decks must already be excluded. */
  decks: DeckSurface[];
  /** Solid colliders. */
  boxes: SolidBox[];
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  /** Lethal floor for open-air pendulum placement; defaults to `bounds.maxY`. */
  hazardY?: number | null;
}

/**
 * Decide where each advertised element goes.
 *
 * Decks are visited centre-out in a deterministic order so the same stage always
 * receives the same elements in the same places — no per-run layout drift, which
 * matters because the baked correction table and the audit suite both assume stable
 * geometry.
 *
 * Each rule encodes a playability requirement, not just a free spot:
 * - a seesaw needs a *narrow* ledge so its tilted ends cantilever over open air;
 * - a spring pad is offset toward a deck end so it never lands on the deck centre
 *   where fighters already spawn and fight;
 * - a bumper floats above a deck, because buried in a ledge it has no approach
 *   angle and cannot be bounced off;
 * - a pendulum anchor sits high enough that the ball's lowest swing point still
 *   clears the deck below by a fightable margin.
 */
export function planStagePhysics(opts: PlanStagePhysicsOpts): PlacementPlan {
  const plan: PlacementPlan = {
    seesaws: [],
    bumpers: [],
    springPads: [],
    pendulums: [],
  };
  if (!opts || !opts.fx || !Array.isArray(opts.decks) || opts.decks.length === 0) return plan;

  const stageCX = (opts.bounds.minX + opts.bounds.maxX) * 0.5;
  const hostDecks = opts.decks
    .slice()
    .sort((a, b) => Math.abs(a.x - stageCX) - Math.abs(b.x - stageCX));

  // Working copies. Every accepted element adds its own footprint, so the planner
  // enforces mutual exclusion as it goes: two spring pads cannot land on the same
  // patch of deck, and a bumper cannot be planned into a pendulum's sweep. Planning
  // all four kinds against the original geometry alone would allow exactly that,
  // because the elements are chosen by independent loops.
  const decks: DeckSurface[] = hostDecks.slice();
  const boxes: SolidBox[] = opts.boxes.slice();

  /** Reserve an element's footprint so later candidates see it. */
  const reserve = (cx: number, cy: number, halfW: number, halfH: number): void => {
    boxes.push({
      minX: cx - halfW,
      maxX: cx + halfW,
      minY: cy - halfH,
      maxY: cy + halfH,
    });
  };

  if (opts.fx.seesawBridges) {
    // Preferred form: a bridge spanning a real gap between two decks.
    for (const cand of findSeesawGaps(hostDecks)) {
      if (plan.seesaws.length >= MAX_SEESAWS) break;
      const fulcrum = seesawBridgeFulcrumPx(cand.plankW);
      const plankCY = cand.pivotY - fulcrum;
      // No host to exclude here — the bridge stands between decks, over open air, so
      // the whole swept volume must be genuinely clear.
      if (!seesawSweepIsClear(decks, boxes, cand.pivotX, plankCY, cand.plankW)) continue;
      plan.seesaws.push({
        pivotX: cand.pivotX,
        pivotY: cand.pivotY,
        plankW: cand.plankW,
        plankH: SEESAW_PLANK_H,
      });
      reserveSeesawSweep(boxes, cand.pivotX, plankCY, cand.plankW);
      decks.push({ x: cand.pivotX, topY: plankCY - SEESAW_PLANK_H * 0.5, w: cand.plankW });
    }
  }

  if (opts.fx.seesawBridges && plan.seesaws.length === 0) {
    // Fallback for open stages: a plank balanced on a narrow ledge. Only reached when
    // the stage has no bridgeable gap at all.
    for (const sf of hostDecks) {
      if (plan.seesaws.length >= MAX_SEESAWS) break;
      // Narrow ledge only: the ends must overhang open air rather than stab into
      // their own support at full tilt.
      if (sf.w < 96) continue;
      const pivotY = sf.topY;
      for (const plankW of SEESAW_PLANK_WIDTHS) {
        // The plank must be long enough that this ledge stays well inside its span.
        if (plankW < minPlankForDeck(sf.w)) continue;
        const plankCY = pivotY - SEESAW_PLANK_H * 0.5 - SEESAW_FULCRUM_H;
        if (!seesawSweepIsClear(decks, boxes, sf.x, plankCY, plankW, sf)) continue;
        plan.seesaws.push({
          pivotX: sf.x,
          pivotY,
          plankW,
          plankH: SEESAW_PLANK_H,
        });
        reserveSeesawSweep(boxes, sf.x, plankCY, plankW);
        // The plank is itself a walkable deck once built.
        decks.push({ x: sf.x, topY: plankCY - SEESAW_PLANK_H * 0.5, w: plankW });
        break;
      }
    }
  }

  if (opts.fx.runeJumpPads) {
    for (const sf of hostDecks) {
      if (plan.springPads.length >= MAX_SPRING_PADS) break;
      if (sf.w < SPRING_PAD_W + 92) continue;
      const side = plan.springPads.length % 2 === 0 ? 1 : -1;
      const px = sf.x + side * Math.min(sf.w * 0.3, 150);
      const padCY = sf.topY - SPRING_PAD_H * 0.5;
      if (
        !regionIsClear(decks, boxes, px, padCY, SPRING_PAD_W * 0.5, SPRING_PAD_H * 0.5, 8, sf)
      ) {
        continue;
      }
      plan.springPads.push({ x: px, deckTopY: sf.topY });
      reserve(px, padCY, SPRING_PAD_W * 0.5, SPRING_PAD_H * 0.5);
      decks.push({ x: px, topY: sf.topY - SPRING_PAD_H, w: SPRING_PAD_W });
    }
  }

  if (opts.fx.breakableBridges) {
    for (const sf of hostDecks) {
      if (plan.bumpers.length >= MAX_BUMPERS) break;
      if (sf.w < 200) continue;
      const bx = sf.x + (plan.bumpers.length % 2 === 0 ? -1 : 1) * sf.w * 0.22;
      const by = sf.topY - BUMPER_MOUNT_HEIGHT_PX;
      if (!regionIsClear(decks, boxes, bx, by, BUMPER_RADIUS_PX, BUMPER_RADIUS_PX, 10, sf)) {
        continue;
      }
      plan.bumpers.push({ x: bx, y: by, r: BUMPER_RADIUS_PX });
      reserve(bx, by, BUMPER_RADIUS_PX, BUMPER_RADIUS_PX);
    }
  }

  if (opts.fx.chainAnvils) {
    // A ball swinging in empty sky above the highest deck can never hit anybody:
    // the primary path must hang it inside the platform band, exactly like the
    // open-air fallback does, or the stage gets no primary anvil and falls back.
    const bandExt = contentExtent(decks);
    const bandTop = bandExt ? bandExt.topY - 60 : Number.NEGATIVE_INFINITY;
    for (const sf of hostDecks) {
      if (plan.pendulums.length >= MAX_PENDULUMS) break;
      if (sf.w < 240) continue;
      const anchorX = sf.x + (plan.pendulums.length % 2 === 0 ? -1 : 1) * sf.w * 0.18;
      for (const rope of PENDULUM_ROPE_LENGTHS) {
        const anchorY = sf.topY - rope - PENDULUM_ANCHOR_CLEARANCE_PX;
        // The anchor must be inside the arena, the ball inside the fight band, and
        // the whole swept disc clear — a ball resting inside a platform makes the
        // constraint fight the collider every single step.
        if (anchorY < opts.bounds.minY + 60) continue;
        if (anchorY + rope < bandTop) continue;
        if (
          !regionIsClear(
            decks,
            boxes,
            anchorX,
            anchorY + rope * 0.5,
            rope * 0.62,
            rope * 0.62,
            16,
            sf
          )
        ) {
          continue;
        }
        plan.pendulums.push({ anchorX, anchorY, ropeLength: rope });
        reserve(anchorX, anchorY + rope * 0.5, rope * 0.62, rope * 0.62);
        break;
      }
    }

    // Dense stages stack decks too closely for any of them to host the full sweep.
    // Fall back to open air inside the content extent rather than shipping a stage
    // that advertises chain anvils and has none.
    if (plan.pendulums.length === 0) {
      const open = findOpenPendulumAnchor({
        decks,
        boxes,
        bounds: opts.bounds,
        floorY: Number.isFinite(opts.hazardY ?? NaN)
          ? (opts.hazardY as number)
          : opts.bounds.maxY,
      });
      if (open) plan.pendulums.push(open);
    }
  }

  return plan;
}

/** Half-width of the box used to model one tilting plank end. */
const SEESAW_END_HALF_W = 42;

/**
 * The three boxes a tilting plank actually sweeps, in world space.
 *
 * Modelling the sweep as one big rectangle — plank half-width by
 * `plankH/2 + endDrop` — is wrong in a way that matters: it demands ~166px of clear
 * air above the ledge, which no stage with stacked decks has, so every seesaw was
 * rejected. But the plank is a rigid bar hinged at its centre: the *middle* stays at
 * a fixed height and only the two ENDS travel, each dropping `endDrop` while sitting
 * out past the ledge it is balanced on. So the true swept volume is a thin horizontal
 * band plus two small columns at the tips.
 */
export function seesawSweepBoxes(
  pivotX: number,
  plankCY: number,
  plankW: number,
  plankH = SEESAW_PLANK_H
): SolidBox[] {
  const halfW = plankW * 0.5;
  const drop = seesawEndDropPx(plankW);
  return [
    // The plank itself, level.
    {
      minX: pivotX - halfW,
      maxX: pivotX + halfW,
      minY: plankCY - plankH * 0.5,
      maxY: plankCY + plankH * 0.5,
    },
    // Left tip sweep.
    {
      minX: pivotX - halfW - SEESAW_END_HALF_W * 0.5,
      maxX: pivotX - halfW + SEESAW_END_HALF_W * 0.5,
      minY: plankCY,
      maxY: plankCY + drop,
    },
    // Right tip sweep.
    {
      minX: pivotX + halfW - SEESAW_END_HALF_W * 0.5,
      maxX: pivotX + halfW + SEESAW_END_HALF_W * 0.5,
      minY: plankCY,
      maxY: plankCY + drop,
    },
  ];
}

/** Is the whole swept volume of a candidate seesaw free of geometry? */
export function seesawSweepIsClear(
  decks: DeckSurface[],
  boxes: SolidBox[],
  pivotX: number,
  plankCY: number,
  plankW: number,
  host?: DeckSurface
): boolean {
  for (const b of seesawSweepBoxes(pivotX, plankCY, plankW)) {
    const cx = (b.minX + b.maxX) * 0.5;
    const cy = (b.minY + b.maxY) * 0.5;
    if (
      !regionIsClear(
        decks,
        boxes,
        cx,
        cy,
        (b.maxX - b.minX) * 0.5,
        (b.maxY - b.minY) * 0.5,
        12,
        host
      )
    ) {
      return false;
    }
  }
  return true;
}

/** Reserve a placed seesaw's swept volume so later elements avoid it. */
export function reserveSeesawSweep(
  into: SolidBox[],
  pivotX: number,
  plankCY: number,
  plankW: number
): void {
  for (const b of seesawSweepBoxes(pivotX, plankCY, plankW)) into.push({ ...b });
}

/**
 * Content extent of a stage, derived from the decks that were actually built.
 *
 * Several arenas ship the default bounds (`-1080..3680`) while their real geometry
 * occupies a much narrower band — `lava_pit`'s decks run 400..2200 inside bounds of
 * -1080..3680. Searching for open air across the *bounds* therefore finds perfectly
 * clear spots a thousand pixels outside the stage, where a swinging anvil would be
 * invisible and irrelevant. Everything positional is constrained to the content
 * extent instead.
 */
export function contentExtent(decks: DeckSurface[]): {
  minX: number;
  maxX: number;
  /** Highest (smallest y) walkable deck top. */
  topY: number;
  /** Lowest (largest y) walkable deck top. */
  bottomY: number;
} | null {
  if (!Array.isArray(decks) || decks.length === 0) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let topY = Infinity;
  let bottomY = -Infinity;
  for (const d of decks) {
    if (!d || ![d.x, d.topY, d.w].every((v) => Number.isFinite(v))) continue;
    minX = Math.min(minX, d.x - d.w * 0.5);
    maxX = Math.max(maxX, d.x + d.w * 0.5);
    topY = Math.min(topY, d.topY);
    bottomY = Math.max(bottomY, d.topY);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;
  return { minX, maxX, topY, bottomY };
}

/**
 * Fallback pendulum anchor: hang the anvil over open air inside the stage's content
 * extent when no deck has room above it for the full sweep.
 *
 * Dense forge stages (`lava_pit`, `earth_core`) stack decks closely enough that the
 * swept disc always intersects a neighbour, yet they are exactly the stages the brief
 * scopes chain anvils to — so refusing to place one there would leave the element
 * advertised but absent. The search is exhaustive over a fixed grid and scored
 * deterministically (nearest the content centre, then highest), so the same stage
 * always resolves to the same anchor.
 *
 * Returns `null` when even open air cannot fit the sweep, in which case the stage
 * honestly gets no anvil.
 */
export function findOpenPendulumAnchor(opts: {
  decks: DeckSurface[];
  boxes: SolidBox[];
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  /** Lethal floor the ball must not hang into: `hazardY` when present, else bounds. */
  floorY: number;
}): { anchorX: number; anchorY: number; ropeLength: number } | null {
  const ext = contentExtent(opts.decks);
  if (!ext) return null;

  const searchMinX = Math.max(ext.minX + 180, opts.bounds.minX + 60);
  const searchMaxX = Math.min(ext.maxX - 180, opts.bounds.maxX - 60);
  if (searchMaxX - searchMinX < 120) return null;
  const centreX = (ext.minX + ext.maxX) * 0.5;
  const topY = Math.max(opts.bounds.minY + 60, ext.topY - 620);
  // The band the ball must hang inside: among the platforms, where fights actually
  // happen. Without this the search happily returns an anchor in empty sky hundreds
  // of pixels above the highest deck (measured: lava_pit resolved to y = -430 with
  // its nearest deck at 296), which is clear, in-bounds, and completely irrelevant —
  // a wrecking ball nobody can ever be hit by.
  const bandTop = ext.topY - 60;
  const bandBottom = ext.bottomY + 40;
  const bandCentreY = (ext.topY + ext.bottomY) * 0.5;

  type Candidate = { anchorX: number; anchorY: number; ropeLength: number; score: number };
  // Held in an array rather than a `let ... | null` because the `break` on success
  // makes TypeScript narrow the variable to `never` after the loop.
  const best: Candidate[] = [];

  for (const rope of PENDULUM_ROPE_LENGTHS) {
    // Derive the anchor range from where the BALL must hang, not from where the
    // anchor must sit. Bounding the anchor by `ext.topY - 160` collapsed the search
    // to a single row on stages whose highest deck is near the arena ceiling
    // (earth_core: highest deck 229, bounds.minY 0, so only y = 60 was ever tried
    // and the whole stage reported no anvil).
    const ayMin = Math.max(opts.bounds.minY + 60, bandTop - rope, topY);
    const ayMax = Math.min(bandBottom - rope, opts.floorY - 70 - rope, ext.topY + 260);
    if (ayMax < ayMin) continue;

    for (let x = searchMinX; x <= searchMaxX; x += 100) {
      for (let ay = ayMin; ay <= ayMax; ay += 60) {
        // The ball's lowest swing point must stay clear of the lethal floor...
        if (ay + rope > opts.floorY - 70) continue;
        // ...and must hang inside the platform band, not above it.
        const ballY = ay + rope;
        if (ballY < bandTop || ballY > bandBottom) continue;
        if (
          !regionIsClear(
            opts.decks,
            opts.boxes,
            x,
            ay + rope * 0.5,
            rope * 0.62,
            rope * 0.62,
            16
          )
        ) {
          continue;
        }
        // Prefer a long rope (more threatening sweep), then a ball hanging near the
        // vertical centre of the platform band, then near the stage's centre x.
        const score =
          rope * 4 - Math.abs(x - centreX) * 0.6 - Math.abs(ballY - bandCentreY) * 0.8;
        if (best.length === 0 || score > best[0]!.score) {
          best[0] = { anchorX: x, anchorY: ay, ropeLength: rope, score };
        }
      }
    }
    // A longer rope that fits beats a shorter one anywhere: stop at the first length
    // that produced a candidate rather than scanning every shorter option.
    if (best.length > 0) break;
  }

  const win = best[0];
  return win
    ? { anchorX: win.anchorX, anchorY: win.anchorY, ropeLength: win.ropeLength }
    : null;
}

/** Total elements a plan creates, for assertions and logging. */
export function planCount(plan: PlacementPlan): number {
  return (
    plan.seesaws.length +
    plan.bumpers.length +
    plan.springPads.length +
    plan.pendulums.length
  );
}
