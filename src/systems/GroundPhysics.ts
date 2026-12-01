/**
 * Pillar 7 — Ground/wall physics: thin-ledge `WALL KICK!` rejection, coyote time,
 * jump buffering, moving-platform momentum and surface friction.
 *
 * The reported defect: fighters trapped under, or brushing, the 12–24px vertical
 * side edge of a thin horizontal floating ledge triggered `WALL KICK!` endlessly.
 * The cause was structural — the fast support-query path used in play had **no
 * geometric eligibility test at all**; only the unused `intersectPoint` fallback
 * checked body extents. `isWallKickEligible` is that missing gate.
 *
 * Pure and DOM-free; distances are px, speeds px/s, times ms.
 */

/* -------------------------------------------------------------------------- */
/*  Wall-kick geometric eligibility                                            */
/* -------------------------------------------------------------------------- */

/** Contact normal must be this horizontal to count as a wall. */
export const WALL_NORMAL_MIN_X = 0.85;

/** A genuine wall must be at least this tall relative to the fighter. */
export const WALL_HEIGHT_RATIO = 0.9;

/** Per-wall cooldown, ms. */
export const WALL_KICK_COOLDOWN_MS = 180;

/**
 * Absolute height floor, px. A ledge this short is a shelf, never a wall, even
 * for a small fighter — this is what rejects the reported 12–24px ledges.
 */
export const MIN_WALL_HEIGHT_PX = 42;

export interface WallKickInput {
  /** Contact normal of the surface being brushed. */
  normalX: number;
  normalY: number;
  /** Vertical extent of the contacted solid, px. */
  wallHeightPx: number;
  /** Fighter body height, px. */
  fighterHeightPx: number;
  grounded: boolean;
  /** True when something overhead is pinning the fighter down. */
  overheadContact: boolean;
  /** Ms since this same wall was last kicked. */
  msSinceWallKick: number;
  /** True when the fighter is pressing into the wall (required to wall-slide). */
  pressingIntoWall: boolean;
}

export interface WallKickEligibility {
  eligible: boolean;
  reason:
    | 'eligible'
    | 'normal-not-horizontal'
    | 'too-short'
    | 'grounded'
    | 'overhead-contact'
    | 'cooldown'
    | 'not-pressing';
}

/**
 * Strict geometric eligibility for wall-slide and `WALL KICK!`.
 *
 * All four spec rules are enforced, in an order chosen so the rejection reason is
 * the most diagnostic one:
 *  1. contact normal must be horizontal (`|normal.x| >= 0.85`);
 *  2. the surface must be a genuine vertical wall/pillar/thick block whose height
 *     is `>= fighterHeight * 0.90` — never a thin one-way shelf or floating ledge;
 *  3. the fighter must be airborne and clear of overhead contact;
 *  4. the per-wall 180ms cooldown must have elapsed.
 */
export function isWallKickEligible(input: WallKickInput): WallKickEligibility {
  const nx = Number.isFinite(input.normalX) ? input.normalX : 0;
  const ny = Number.isFinite(input.normalY) ? input.normalY : 0;
  const nLen = Math.hypot(nx, ny);
  const unitX = nLen > 1e-9 ? nx / nLen : 0;

  if (Math.abs(unitX) < WALL_NORMAL_MIN_X) {
    return { eligible: false, reason: 'normal-not-horizontal' };
  }

  const wallH = Number.isFinite(input.wallHeightPx)
    ? Math.max(0, input.wallHeightPx)
    : 0;
  const fighterH = Number.isFinite(input.fighterHeightPx)
    ? Math.max(1, input.fighterHeightPx)
    : 64;
  const required = Math.max(MIN_WALL_HEIGHT_PX, fighterH * WALL_HEIGHT_RATIO);
  if (wallH < required) {
    return { eligible: false, reason: 'too-short' };
  }

  if (input.grounded) return { eligible: false, reason: 'grounded' };
  if (input.overheadContact) return { eligible: false, reason: 'overhead-contact' };
  if (!input.pressingIntoWall) return { eligible: false, reason: 'not-pressing' };
  if (input.msSinceWallKick < WALL_KICK_COOLDOWN_MS) {
    return { eligible: false, reason: 'cooldown' };
  }

  return { eligible: true, reason: 'eligible' };
}

/** Horizontal component of the diagonal vault impulse, px/s. */
export const WALL_KICK_HORIZ_PX_S = 430;
/** Upward component of the diagonal vault impulse, px/s. */
export const WALL_KICK_VERT_PX_S = 520;

/**
 * Authentic diagonal vault: kicks the fighter cleanly outward *and* upward
 * (`vx = normal.x * wallKickHoriz`, `vy = -wallKickVert`), rather than the
 * near-horizontal nudge that left fighters stuck against the ledge.
 */
export function computeWallKickImpulse(normalX: number): {
  vx: number;
  vy: number;
} {
  const sign = Math.sign(normalX) || 1;
  return {
    vx: sign * WALL_KICK_HORIZ_PX_S,
    vy: -WALL_KICK_VERT_PX_S,
  };
}

/* -------------------------------------------------------------------------- */
/*  Coyote time & jump buffering                                               */
/* -------------------------------------------------------------------------- */

/** Grace period after walking off a ledge during which a jump still works. */
export const COYOTE_TIME_MS = 95;

/** Jump presses this far before landing are remembered and executed on contact. */
export const JUMP_BUFFER_MS = 110;

/**
 * Advance the coyote timer. Resets to the full window while grounded, otherwise
 * counts down. Returns the new value.
 */
export function advanceCoyote(prevMs: number, grounded: boolean, dtMs: number): number {
  const dt = Number.isFinite(dtMs) ? Math.max(0, dtMs) : 0;
  if (grounded) return COYOTE_TIME_MS;
  return Math.max(0, (Number.isFinite(prevMs) ? prevMs : 0) - dt);
}

/** Advance the jump-input buffer, counting down from the full window on a press. */
export function advanceJumpBuffer(
  prevMs: number,
  jumpPressed: boolean,
  dtMs: number
): number {
  const dt = Number.isFinite(dtMs) ? Math.max(0, dtMs) : 0;
  if (jumpPressed) return JUMP_BUFFER_MS;
  return Math.max(0, (Number.isFinite(prevMs) ? prevMs : 0) - dt);
}

/* -------------------------------------------------------------------------- */
/*  Moving-platform momentum (Galilean relativity)                             */
/* -------------------------------------------------------------------------- */

/**
 * Per-tick platform velocity delta transferred to a rider, so standing on a
 * moving/tilting platform carries the fighter smoothly instead of letting them
 * slide off or jitter.
 */
export function platformDeltaVel(
  prevPlatformVxPxS: number,
  platformVxPxS: number
): number {
  const a = Number.isFinite(prevPlatformVxPxS) ? prevPlatformVxPxS : 0;
  const b = Number.isFinite(platformVxPxS) ? platformVxPxS : 0;
  return b - a;
}

/**
 * Jumping off a speeding platform preserves tangential momentum: the rider keeps
 * the platform's deck velocity on top of their own jump impulse, so they are
 * genuinely flung forward.
 */
export function jumpOffPlatformVelocity(opts: {
  riderVxPxS: number;
  riderVyPxS: number;
  platformVxPxS: number;
  jumpImpulsePxS: number;
  /** Fraction of deck velocity retained; 1 = full Galilean inheritance. */
  inheritance?: number;
}): { vx: number; vy: number } {
  const inherit = Math.min(1, Math.max(0, opts.inheritance ?? 1));
  return {
    vx: opts.riderVxPxS + opts.platformVxPxS * inherit,
    vy: opts.riderVyPxS - Math.abs(opts.jumpImpulsePxS),
  };
}

/* -------------------------------------------------------------------------- */
/*  One-way drop-through                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Clearance below a one-way platform's top surface at which the drop-through is
 * complete and the platform becomes solid again. Prevents snagging on the lip.
 */
export const DROP_THROUGH_CLEARANCE_PX = 4;

/** How long a platform stays pass-through for one specific fighter, ms. */
export const DROP_THROUGH_WINDOW_MS = 420;

/**
 * Whether a fighter should still be falling through a specific one-way platform.
 *
 * Keyed by platform identity by the caller, so dropping through one ledge never
 * disables the ledge below it.
 */
export function isDroppingThrough(opts: {
  fighterBottomY: number;
  platformTopY: number;
  msSinceDropStart: number;
}): boolean {
  if (opts.msSinceDropStart >= DROP_THROUGH_WINDOW_MS) return false;
  return opts.fighterBottomY <= opts.platformTopY + DROP_THROUGH_CLEARANCE_PX;
}

/* -------------------------------------------------------------------------- */
/*  Surface friction by material                                               */
/* -------------------------------------------------------------------------- */

export type SurfaceMaterial = 'deck' | 'ice' | 'rubber' | 'grate';

export interface SurfaceFriction {
  /** Coulomb-ish friction coefficient. */
  mu: number;
  /** Acceleration multiplier for ground movement. */
  accelMult: number;
  /** True when skid sparks should be emitted while braking hard. */
  skidSparks: boolean;
}

/**
 * Standard deck `mu = 0.85`; icy/slick surfaces trade grip for visible skid
 * sparks; high-grip rubber and metal grates accelerate harder.
 */
export function surfaceFrictionFor(material: SurfaceMaterial): SurfaceFriction {
  switch (material) {
    case 'ice':
      return { mu: 0.16, accelMult: 0.62, skidSparks: true };
    case 'rubber':
      return { mu: 1.25, accelMult: 1.28, skidSparks: false };
    case 'grate':
      return { mu: 1.05, accelMult: 1.16, skidSparks: true };
    case 'deck':
    default:
      return { mu: 0.85, accelMult: 1.0, skidSparks: false };
  }
}

/**
 * Braking deceleration from friction, px/s^2, for a given normal force scale.
 * `normalScale` is ~1 on flat ground and lower on slopes.
 */
export function frictionDecelPxS2(
  mu: number,
  gravityPxS2: number,
  normalScale = 1
): number {
  return Math.max(0, mu) * Math.max(0, gravityPxS2) * Math.max(0, normalScale);
}

/**
 * Emit skid sparks only when actually braking hard on a low-grip surface, so icy
 * slides read clearly without spamming particles on every step.
 */
export function shouldEmitSkidSparks(
  surface: SurfaceFriction,
  speedPxS: number,
  braking: boolean
): boolean {
  if (!surface.skidSparks || !braking) return false;
  return speedPxS > 180;
}
