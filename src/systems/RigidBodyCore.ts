/**
 * Rigid-body physics core (pure, DOM-free, unit-testable).
 *
 * Matter.js remains the integrator and collision solver — this module supplies
 * the numerically explicit pieces the game layers on top of it, plus the unit
 * conversions that make "px/s" and "Matter units per step" impossible to confuse.
 *
 * ── Unit convention ──────────────────────────────────────────────────────────
 * Matter normalises `body.velocity` to a 60 Hz base delta, so a velocity of
 * `10` means `600 px/s`. This matches the calibration already asserted in
 * `PhysicsTuning` (`maxFighterSpeedStep: 11.0` ⇔ `660 px/s`). Everything in
 * this file is explicit about which unit it takes and returns.
 *
 * Note that `maxFighterSpeedStep` only clamps the additive impulse applied by
 * `Fighter.takeHit`. Several arena and clash effects write velocity directly and
 * are clamped to a looser ±32 steps (≈1,920 px/s) — see `BattleScene
 * .computeStepSubsteps`, which accounts for that ceiling when deciding whether a
 * tick needs subdividing.
 */

/** Milliseconds in one Matter base tick (60 Hz). */
export const MATTER_BASE_TICK_MS = 1000 / 60;

/** Ticks per second used to convert between px/s and Matter units/step. */
export const MATTER_TICKS_PER_SEC = 60;

/** Convert a speed in px/s to Matter units per step. */
export function pxPerSecToStep(v: number): number {
  return Number.isFinite(v) ? v / MATTER_TICKS_PER_SEC : 0;
}

/** Convert a speed in Matter units per step to px/s. */
export function stepToPxPerSec(v: number): number {
  return Number.isFinite(v) ? v * MATTER_TICKS_PER_SEC : 0;
}

/** Convert an angular speed in rad/s to Matter radians per step. */
export function radPerSecToStep(w: number): number {
  return Number.isFinite(w) ? w / MATTER_TICKS_PER_SEC : 0;
}

/** Convert an angular speed in Matter radians per step to rad/s. */
export function stepToRadPerSec(w: number): number {
  return Number.isFinite(w) ? w * MATTER_TICKS_PER_SEC : 0;
}

/* -------------------------------------------------------------------------- */
/*  Pillar 1 — slop, Baumgarte stabilisation, resting sleep                    */
/* -------------------------------------------------------------------------- */

/**
 * Allowed penetration before positional correction engages, in pixels.
 * Written to `body.slop` (a genuine per-body Matter property, default 0.05).
 */
export const SLOP_PX = 0.5;

/**
 * Baumgarte positional bias. Matter's effective positional damping is
 * `Resolver._positionDampen * clamp(20 / engine.positionIterations, 0, 1)`;
 * with the shipped `positionIterations: 5` the clamp saturates at 1, so the
 * effective bias is `0.9`. We expose the target separately and derive the
 * `_positionDampen` value that achieves it, rather than mutating iterations.
 */
export const BAUMGARTE_BIAS = 0.3;

/** Matter's shipped positional dampen, for deriving the override. */
export const MATTER_DEFAULT_POSITION_DAMPEN = 0.9;

/**
 * Hard ceiling on how far a single tick may push a body out of penetration, in
 * pixels. Prevents the explosive "pop apart" artefact when a body spawns deep
 * inside geometry or is teleported by `setPosition`.
 */
export const MAX_POSITIONAL_PUSH_PX_PER_TICK = 6;

/**
 * Derive the `Resolver._positionDampen` value that yields `BAUMGARTE_BIAS`
 * given the engine's `positionIterations`.
 *
 * Matter computes `positionDamping = clamp(20 / positionIterations, 0, 1)` and
 * then scales the positional impulse by `_positionDampen * positionDamping`.
 */
export function resolvePositionDampen(positionIterations: number): number {
  const iters = Number.isFinite(positionIterations) ? positionIterations : 5;
  const safe = Math.max(1, iters);
  const damping = Math.min(1, Math.max(0, 20 / safe));
  if (damping <= 0) return BAUMGARTE_BIAS;
  const dampen = BAUMGARTE_BIAS / damping;
  return Math.min(1, Math.max(0, dampen));
}

/** Resting linear sleep threshold in px/s. */
export const SLEEP_LINEAR_PX_S = 6;

/** Resting angular sleep threshold in rad/s. */
export const SLEEP_ANGULAR_RAD_S = 0.08;

/**
 * Matter's sleep test is `motion = speed² + angularSpeed²` in per-step units,
 * compared against `Sleeping._motionSleepThreshold` (shipped default 0.08, which
 * corresponds to ~17 px/s — far looser than the requested 6 px/s).
 *
 * This returns the `motion` value implied by the requested thresholds so the
 * settle pass and any Matter sleep configuration agree exactly.
 */
export function sleepMotionThreshold(): number {
  const lin = pxPerSecToStep(SLEEP_LINEAR_PX_S);
  const ang = radPerSecToStep(SLEEP_ANGULAR_RAD_S);
  return lin * lin + ang * ang;
}

export interface SettleSample {
  /** Velocity in Matter units per step. */
  vx: number;
  vy: number;
  /** Angular velocity in Matter radians per step. */
  omega: number;
  /** Whether the body is resting on ground/support. */
  grounded: boolean;
}

/**
 * True when a grounded body is moving slowly enough that it should be treated
 * as resting. Fixes the micro-vibration / buzzing weapon pickups: a body that
 * satisfies this for `SETTLE_TICKS` consecutive ticks has its residual velocity
 * zeroed instead of being allowed to jitter against the platform forever.
 */
export function isRestingVelocity(s: SettleSample): boolean {
  if (!s.grounded) return false;
  const vx = Number.isFinite(s.vx) ? s.vx : 0;
  const vy = Number.isFinite(s.vy) ? s.vy : 0;
  const w = Number.isFinite(s.omega) ? s.omega : 0;
  const lin = pxPerSecToStep(SLEEP_LINEAR_PX_S);
  const ang = radPerSecToStep(SLEEP_ANGULAR_RAD_S);
  return Math.abs(vx) < lin && Math.abs(vy) < lin && Math.abs(w) < ang;
}

/** Consecutive qualifying ticks required before residual velocity is zeroed. */
export const SETTLE_TICKS = 4;

/**
 * Advance a settle counter. Returns the new counter; once it reaches
 * `SETTLE_TICKS` the caller should zero the body's velocity and reset to
 * `SETTLE_TICKS` (saturated) so it stays settled.
 */
export function advanceSettleCounter(prev: number, resting: boolean): number {
  if (!resting) return 0;
  const p = Number.isFinite(prev) && prev > 0 ? prev : 0;
  return Math.min(SETTLE_TICKS, p + 1);
}

/* -------------------------------------------------------------------------- */
/*  Pillar 1 — swept CCD                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Fraction of a body's smallest extent that may be traversed in one substep
 * before continuous collision detection kicks in.
 */
export const CCD_DISPLACEMENT_FRACTION = 0.45;

/** Hard ceiling on CCD substeps, mirroring the projectile path already shipped. */
export const MAX_CCD_SUBSTEPS = 8;

/**
 * How many substeps a displacement needs so that no single substep moves further
 * than `CCD_DISPLACEMENT_FRACTION * min(width, height)`.
 */
export function computeCcdSubsteps(
  displacementPx: number,
  widthPx: number,
  heightPx: number
): number {
  const d = Number.isFinite(displacementPx) ? Math.abs(displacementPx) : 0;
  if (d <= 0) return 1;
  const w = Number.isFinite(widthPx) ? Math.abs(widthPx) : 0;
  const h = Number.isFinite(heightPx) ? Math.abs(heightPx) : 0;
  const minExtent = Math.min(w, h);
  // A degenerate (zero-extent) body gives no budget to bound travel per substep,
  // so fail safe at the ceiling rather than letting a point-like body tunnel.
  if (minExtent <= 0) return MAX_CCD_SUBSTEPS;
  const budget = CCD_DISPLACEMENT_FRACTION * minExtent;
  return Math.min(MAX_CCD_SUBSTEPS, Math.max(1, Math.ceil(d / budget)));
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface SweptResult {
  hit: boolean;
  /** Time of impact in [0, 1] along the displacement, or 1 when no hit. */
  toi: number;
  normalX: number;
  normalY: number;
}

const NO_HIT: SweptResult = { hit: false, toi: 1, normalX: 0, normalY: 0 };

/**
 * Swept AABB time-of-impact via the slab method against a **Minkowski-expanded**
 * static AABB: the static rect is grown by the moving body's half-extents and the
 * mover is treated as a point. This is the standard ray-vs-Minkowski formulation
 * and is exact for axis-aligned boxes.
 *
 * `origin` is the mover's centre, `displacement` its travel this step, and
 * `halfExtents` the mover's half width/height.
 */
export function sweptAabbToi(
  origin: Vec2,
  displacement: Vec2,
  halfExtents: Vec2,
  staticRect: Rect
): SweptResult {
  if (
    !Number.isFinite(origin.x) ||
    !Number.isFinite(origin.y) ||
    !Number.isFinite(displacement.x) ||
    !Number.isFinite(displacement.y)
  ) {
    return NO_HIT;
  }

  const hx = Math.max(0, Number.isFinite(halfExtents.x) ? halfExtents.x : 0);
  const hy = Math.max(0, Number.isFinite(halfExtents.y) ? halfExtents.y : 0);

  // Minkowski-expanded slab bounds.
  const minX = staticRect.x - hx;
  const minY = staticRect.y - hy;
  const maxX = staticRect.x + staticRect.width + hx;
  const maxY = staticRect.y + staticRect.height + hy;

  let tEnter = 0;
  let tExit = 1;
  let nx = 0;
  let ny = 0;

  const axis = (o: number, d: number, lo: number, hi: number, axisX: number, axisY: number): boolean => {
    if (Math.abs(d) < 1e-12) {
      // Parallel to this slab: either wholly outside (never hits) or wholly inside.
      return o >= lo && o <= hi;
    }
    let t0 = (lo - o) / d;
    let t1 = (hi - o) / d;
    let sign = -1;
    if (t0 > t1) {
      const tt = t0;
      t0 = t1;
      t1 = tt;
      sign = 1;
    }
    if (t0 > tEnter) {
      tEnter = t0;
      nx = axisX * sign;
      ny = axisY * sign;
    }
    tExit = Math.min(tExit, t1);
    return tEnter <= tExit;
  };

  if (!axis(origin.x, displacement.x, minX, maxX, 1, 0)) return NO_HIT;
  if (!axis(origin.y, displacement.y, minY, maxY, 0, 1)) return NO_HIT;

  // Already overlapping at t=0 counts as a hit at toi 0 with no useful normal;
  // callers fall back to the penetration normal in that case.
  if (tEnter < 0) return { hit: true, toi: 0, normalX: 0, normalY: 0 };
  if (tEnter > 1) return NO_HIT;

  return { hit: true, toi: tEnter, normalX: nx, normalY: ny };
}

/* -------------------------------------------------------------------------- */
/*  Pillar 2 — impulse resolution, friction, positional separation             */
/* -------------------------------------------------------------------------- */

export interface ImpulseInput {
  /** Relative normal speed (vB - vA)·n, in px/s. Negative means approaching. */
  vRelNormal: number;
  /** Relative tangential speed, in px/s. */
  vRelTangent: number;
  restitution: number;
  invMassA: number;
  invMassB: number;
  /** Coulomb friction coefficient. */
  friction: number;
}

export interface ImpulseResult {
  /** Normal impulse scalar (>= 0 when it should be applied). */
  jn: number;
  /** Tangential (friction) impulse scalar, already clamped to ±mu*jn. */
  jt: number;
  /** Whether the bodies are approaching and an impulse is warranted. */
  shouldApply: boolean;
}

/**
 * Standard 2D impulse solve for two non-rotating contact points:
 *   j = -(1 + e) * vRelN / (invMassA + invMassB)
 * with Coulomb friction clamped to ±mu * j along the tangent.
 */
export function solveContactImpulse(input: ImpulseInput): ImpulseResult {
  const invSum =
    Math.max(0, input.invMassA) + Math.max(0, input.invMassB);
  if (invSum <= 0) return { jn: 0, jt: 0, shouldApply: false };

  const vRelN = Number.isFinite(input.vRelNormal) ? input.vRelNormal : 0;
  // Separating already: no impulse.
  if (vRelN >= 0) return { jn: 0, jt: 0, shouldApply: false };

  const e = Math.min(1, Math.max(0, Number.isFinite(input.restitution) ? input.restitution : 0));
  const jn = (-(1 + e) * vRelN) / invSum;

  const vRelT = Number.isFinite(input.vRelTangent) ? input.vRelTangent : 0;
  const mu = Math.max(0, Number.isFinite(input.friction) ? input.friction : 0);
  let jt = -vRelT / invSum;
  const maxFriction = mu * jn;
  if (jt > maxFriction) jt = maxFriction;
  else if (jt < -maxFriction) jt = -maxFriction;

  return { jn, jt, shouldApply: true };
}

/**
 * Combined restitution. Uses `min(eA, eB)` by default — the physically standard
 * choice, which stops a bouncy body from making a heavy one springy. Callers
 * pass an explicit weighted average when a BOUNCE-class fighter is airborne.
 */
export function combineRestitution(eA: number, eB: number): number {
  const a = Number.isFinite(eA) ? Math.min(1, Math.max(0, eA)) : 0;
  const b = Number.isFinite(eB) ? Math.min(1, Math.max(0, eB)) : 0;
  return Math.min(a, b);
}

/**
 * Weighted restitution blend, used when a BOUNCE-class fighter is airborne or
 * rolling and should dominate the elasticity of the pair.
 */
export function blendRestitution(
  eA: number,
  eB: number,
  weightA: number
): number {
  const a = Number.isFinite(eA) ? Math.min(1, Math.max(0, eA)) : 0;
  const b = Number.isFinite(eB) ? Math.min(1, Math.max(0, eB)) : 0;
  const w = Number.isFinite(weightA) ? Math.min(1, Math.max(0, weightA)) : 0.5;
  return a * w + b * (1 - w);
}

export interface SeparationInput {
  /** Penetration depth in px (positive when overlapping). */
  penetrationPx: number;
  invMassA: number;
  invMassB: number;
  normalX: number;
  normalY: number;
  /** Baumgarte-style correction percentage per tick. */
  percent?: number;
}

export interface SeparationResult {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  applied: boolean;
}

/**
 * Hard minimum positional separation, split by inverse mass so a heavy body
 * shoves a light one further. Penetration within `SLOP_PX` is ignored, and the
 * per-tick push is clamped to `MAX_POSITIONAL_PUSH_PX_PER_TICK` so a deep
 * overlap resolves over several ticks instead of exploding.
 */
export function solvePositionalSeparation(
  input: SeparationInput
): SeparationResult {
  const invA = Math.max(0, Number.isFinite(input.invMassA) ? input.invMassA : 0);
  const invB = Math.max(0, Number.isFinite(input.invMassB) ? input.invMassB : 0);
  const invSum = invA + invB;
  if (invSum <= 0) {
    return { ax: 0, ay: 0, bx: 0, by: 0, applied: false };
  }

  const pen = Number.isFinite(input.penetrationPx) ? input.penetrationPx : 0;
  const excess = pen - SLOP_PX;
  if (excess <= 0) {
    return { ax: 0, ay: 0, bx: 0, by: 0, applied: false };
  }

  const percent = Number.isFinite(input.percent ?? NaN)
    ? Math.min(1, Math.max(0, input.percent as number))
    : BAUMGARTE_BIAS;

  const nx = Number.isFinite(input.normalX) ? input.normalX : 0;
  const ny = Number.isFinite(input.normalY) ? input.normalY : 0;
  const nLen = Math.hypot(nx, ny);
  if (nLen <= 1e-9) {
    return { ax: 0, ay: 0, bx: 0, by: 0, applied: false };
  }
  const ux = nx / nLen;
  const uy = ny / nLen;

  const total = Math.min(MAX_POSITIONAL_PUSH_PX_PER_TICK, percent * excess);
  const shareA = total * (invA / invSum);
  const shareB = total * (invB / invSum);

  // A moves against the normal, B along it.
  return {
    ax: -ux * shareA,
    ay: -uy * shareA,
    bx: ux * shareB,
    by: uy * shareB,
    applied: true,
  };
}

/**
 * Normalise a separation axis, with a **deterministic** fallback.
 *
 * This fixes the fighter-merge bug: the body-check computed its normal as
 * `(dx / (dist || 1))`, so when two fighters became exactly coincident the
 * normal collapsed to `(0, 0)` and no separating force was ever applied — they
 * stayed merged forever. A zero-length axis now falls back to the horizontal
 * axis pointing from A to B using the slot ordering supplied by the caller, so
 * coincident bodies are always pushed apart.
 */
export function resolveDegenerateNormal(
  dx: number,
  dy: number,
  fallbackSignX = 1
): Vec2 {
  const x = Number.isFinite(dx) ? dx : 0;
  const y = Number.isFinite(dy) ? dy : 0;
  const len = Math.hypot(x, y);
  if (len > 1e-6) return { x: x / len, y: y / len };
  const sign = fallbackSignX >= 0 ? 1 : -1;
  return { x: sign, y: 0 };
}

/* -------------------------------------------------------------------------- */
/*  Pillar 1 — quadratic air drag                                             */
/* -------------------------------------------------------------------------- */

export interface DragInput {
  /** Air density (kg/m³). */
  rho: number;
  /** Dimensionless drag coefficient. */
  cd: number;
  /** Frontal area (m²). */
  area: number;
  /** Speed in px/s. */
  speedPxS: number;
}

/**
 * Quadratic aerodynamic drag magnitude: `F = 0.5 * rho * Cd * A * |v| * v`.
 * Returned as a positive magnitude in px/s²-equivalent deceleration when divided
 * by mass; capped by the caller so an extreme launch cannot produce a NaN or an
 * instantly-zeroed velocity.
 */
export function quadraticDragForce(d: DragInput): number {
  const rho = Number.isFinite(d.rho) ? Math.max(0, d.rho) : 0;
  const cd = Number.isFinite(d.cd) ? Math.max(0, d.cd) : 0;
  const area = Number.isFinite(d.area) ? Math.max(0, d.area) : 0;
  const v = Number.isFinite(d.speedPxS) ? d.speedPxS : 0;
  return 0.5 * rho * cd * area * Math.abs(v) * v;
}

/** Safe upper bound on drag deceleration (px/s²) to avoid over-damping spikes. */
export const MAX_DRAG_DECEL_PX_S2 = 4200;

/**
 * Apply quadratic drag to a velocity vector over `dtSec`, returning the damped
 * vector. Clamped so drag can never reverse the direction of travel or exceed
 * `MAX_DRAG_DECEL_PX_S2`.
 */
export function applyQuadraticDrag(
  vx: number,
  vy: number,
  dtSec: number,
  dragCoeffPerPx: number,
  mass: number
): Vec2 {
  const x = Number.isFinite(vx) ? vx : 0;
  const y = Number.isFinite(vy) ? vy : 0;
  const dt = Number.isFinite(dtSec) ? Math.min(0.05, Math.max(0, dtSec)) : 0;
  const c = Number.isFinite(dragCoeffPerPx) ? Math.max(0, dragCoeffPerPx) : 0;
  const m = Number.isFinite(mass) && mass > 0 ? mass : 1;
  if (dt <= 0 || c <= 0) return { x, y };

  const speed = Math.hypot(x, y);
  if (speed < 1e-6) return { x, y };

  // a = F/m, F = c * |v| * v  =>  decel magnitude = c * speed^2 / m
  const decel = Math.min(MAX_DRAG_DECEL_PX_S2, (c * speed * speed) / m);
  const dv = Math.min(speed, decel * dt); // never reverse direction
  const k = (speed - dv) / speed;
  return { x: x * k, y: y * k };
}

/* -------------------------------------------------------------------------- */
/*  Pillar 2 — mass / inertia derivation                                       */
/* -------------------------------------------------------------------------- */

/** Box moment of inertia: I = (1/12) * m * (w² + h²). */
export function boxMomentOfInertia(
  mass: number,
  widthPx: number,
  heightPx: number
): number {
  const m = Math.max(0, Number.isFinite(mass) ? mass : 0);
  const w = Math.max(0, Number.isFinite(widthPx) ? widthPx : 0);
  const h = Math.max(0, Number.isFinite(heightPx) ? heightPx : 0);
  return (m * (w * w + h * h)) / 12;
}

/** Disc / ring moment of inertia about its centre: I = (1/2) * m * r². */
export function discMomentOfInertia(mass: number, radiusPx: number): number {
  const m = Math.max(0, Number.isFinite(mass) ? mass : 0);
  const r = Math.max(0, Number.isFinite(radiusPx) ? radiusPx : 0);
  return 0.5 * m * r * r;
}

/**
 * Reference inertia for a fighter, chosen by whether its silhouette is boxy or
 * round. Provided for telemetry and for validating Matter's geometry-derived
 * inertia — Matter computes the exact compound inertia itself, which is strictly
 * more accurate than either closed form, so these are used as sanity bounds
 * rather than being written back onto the body.
 */
export function referenceInertia(
  archetype: 'box' | 'disc',
  mass: number,
  widthPx: number,
  heightPx: number
): number {
  if (archetype === 'disc') {
    return discMomentOfInertia(mass, Math.max(widthPx, heightPx) * 0.5);
  }
  return boxMomentOfInertia(mass, widthPx, heightPx);
}
