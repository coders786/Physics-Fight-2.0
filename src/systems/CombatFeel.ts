/**
 * Combat-feel physics layer (pure, DOM-free, unit-testable).
 *
 * Fighting-game responsiveness on top of the rigid-body simulation: weight-scaled
 * knockback, real hitstop, directional influence, teching, and wall/floor slams.
 *
 * Every threshold here is expressed in **px/s** (not Matter units per step) so the
 * numbers in the design spec are readable verbatim; convert with
 * `RigidBodyCore.pxPerSecToStep` at the call boundary.
 */
import { stepToPxPerSec } from './RigidBodyCore';

/* -------------------------------------------------------------------------- */
/*  Weight-scaled knockback                                                    */
/* -------------------------------------------------------------------------- */

export interface KnockbackInput {
  /** Weapon's authored base knockback. */
  weaponBaseKnockback: number;
  /** Per-weapon growth applied against the target's missing-HP ratio. */
  weaponKnockbackScaling: number;
  /** 0 at full HP, 1 at zero HP. */
  missingHpRatio: number;
  /** Target mass in the new archetype scale. */
  targetMass: number;
  /** Optional per-hit multiplier (crit, dash-cancel, curling, etc). */
  extraMultiplier?: number;
}

/**
 * Mass denominator coefficients: `targetMass * 0.65 + 0.35`.
 *
 * The `+ 0.35` offset keeps the divisor strictly positive and prevents a very
 * light body from becoming infinitely launchable, while `0.65` preserves a real
 * mass gradient so HEAVY fighters still shrug off light jabs.
 */
export const KNOCKBACK_MASS_COEFF = 0.65;
export const KNOCKBACK_MASS_OFFSET = 0.35;

export interface KnockbackResult {
  /** Launch magnitude in the same unit as the weapon's knockback. */
  magnitude: number;
  /** The mass divisor actually used, exposed for telemetry/tests. */
  massDivisor: number;
}

/**
 * Balanced weight-scaled launch impulse:
 *
 *   (weaponBaseKnockback + weaponKnockbackScaling * missingHpRatio)
 *   -------------------------------------------------------------
 *              (targetMass * 0.65 + 0.35)
 */
export function computeWeightScaledKnockback(
  input: KnockbackInput
): KnockbackResult {
  const base = Number.isFinite(input.weaponBaseKnockback)
    ? Math.max(0, input.weaponBaseKnockback)
    : 0;
  const scaling = Number.isFinite(input.weaponKnockbackScaling)
    ? Math.max(0, input.weaponKnockbackScaling)
    : 0;
  const missing = Number.isFinite(input.missingHpRatio)
    ? Math.min(1, Math.max(0, input.missingHpRatio))
    : 0;
  const mass = Number.isFinite(input.targetMass)
    ? Math.max(0, input.targetMass)
    : 0;
  const extra = Number.isFinite(input.extraMultiplier ?? NaN)
    ? Math.max(0, input.extraMultiplier as number)
    : 1;

  const massDivisor = mass * KNOCKBACK_MASS_COEFF + KNOCKBACK_MASS_OFFSET;
  const safeDivisor = massDivisor > 1e-6 ? massDivisor : KNOCKBACK_MASS_OFFSET;
  const magnitude = ((base + scaling * missing) / safeDivisor) * extra;

  return { magnitude, massDivisor: safeDivisor };
}

/**
 * Directional launch vector from a magnitude plus a unit-ish direction.
 * The direction is normalised so magnitude is the only thing that scales.
 */
export function knockbackVector(
  magnitude: number,
  dirX: number,
  dirY: number
): { x: number; y: number } {
  const m = Number.isFinite(magnitude) ? Math.max(0, magnitude) : 0;
  const len = Math.hypot(dirX, dirY);
  if (len <= 1e-9) return { x: m, y: 0 };
  return { x: (dirX / len) * m, y: (dirY / len) * m };
}

/* -------------------------------------------------------------------------- */
/*  Hitstop                                                                    */
/* -------------------------------------------------------------------------- */

/** Minimum hitstop, in ms. */
export const HITSTOP_MIN_MS = 25;

/** Maximum hitstop, in ms. */
export const HITSTOP_MAX_MS = 95;

/**
 * Impact energy above which hitstop saturates at `HITSTOP_MAX_MS`.
 * Energy is `damage + impulse`, where impulse is the launch magnitude in px/s.
 */
export const HITSTOP_SATURATION_ENERGY = 900;

/**
 * Scale hitstop freeze frames proportionally to impact energy, clamped to
 * 25–95ms. Light pokes get a crisp 25ms tick; smash-tier launches get the full
 * 95ms beat so the impact reads.
 */
export function computeHitstopMs(
  damage: number,
  impulseMagnitudePxS: number
): number {
  const dmg = Number.isFinite(damage) ? Math.max(0, damage) : 0;
  const imp = Number.isFinite(impulseMagnitudePxS)
    ? Math.max(0, impulseMagnitudePxS)
    : 0;
  const energy = dmg + imp;
  const t = Math.min(1, energy / HITSTOP_SATURATION_ENERGY);
  return Math.round(
    HITSTOP_MIN_MS + (HITSTOP_MAX_MS - HITSTOP_MIN_MS) * t
  );
}

/**
 * Per-frame vibration amplitude (px) applied to a frozen combatant during
 * hitstop, decaying to zero as the freeze releases.
 */
export function hitstopShakeOffset(
  remainingMs: number,
  totalMs: number,
  amplitudePx = 2.2,
  seed = 0
): { x: number; y: number } {
  const total = Number.isFinite(totalMs) && totalMs > 0 ? totalMs : 1;
  const rem = Number.isFinite(remainingMs) ? Math.max(0, remainingMs) : 0;
  const t = Math.min(1, rem / total);
  const amp = Number.isFinite(amplitudePx) ? Math.max(0, amplitudePx) : 0;
  const s = Number.isFinite(seed) ? seed : 0;
  // Deterministic pseudo-random from the remaining time so the shake is stable
  // frame-to-frame rather than flickering with Math.random().
  const jitter = (k: number) => {
    const v = Math.sin((rem + s) * 12.9898 + k * 78.233) * 43758.5453;
    return (v - Math.floor(v)) * 2 - 1;
  };
  return { x: jitter(1) * amp * t, y: jitter(2) * amp * t };
}

/* -------------------------------------------------------------------------- */
/*  Directional Influence (DI)                                                 */
/* -------------------------------------------------------------------------- */

/** Maximum launch-trajectory deflection from DI, in degrees. */
export const DI_MAX_DEGREES = 18;

/**
 * Above this launch speed, DI authority fades so a genuine smash hit cannot be
 * steered out of — DI rewards survival on medium launches, not escaping kill
 * shots.
 *
 * Calibrated against the game's terminal velocity cap: `maxFighterSpeedStep`
 * is 11 Matter units/step = 660 px/s, so the falloff band sits inside the range
 * launches can actually reach rather than above it.
 */
export const DI_FALLOFF_START_PX_S = 420;

/** Launch speed at which DI authority has decayed to its floor (= the cap). */
export const DI_FALLOFF_END_PX_S = 660;

/** Residual DI authority retained even on the biggest launches. */
export const DI_MIN_AUTHORITY = 0.25;

/**
 * Rotate a launch vector toward the held input direction by up to
 * `DI_MAX_DEGREES`, with authority fading on very hard launches.
 *
 * Only the component of the input **perpendicular** to the launch curves the
 * trajectory — pushing directly along or against the launch does not steer,
 * which is what keeps DI from becoming a free speed boost or brake.
 */
export function applyDirectionalInfluence(
  launchX: number,
  launchY: number,
  inputX: number,
  inputY: number
): { x: number; y: number; appliedDegrees: number } {
  const lx = Number.isFinite(launchX) ? launchX : 0;
  const ly = Number.isFinite(launchY) ? launchY : 0;
  const speed = Math.hypot(lx, ly);
  if (speed <= 1e-6) return { x: lx, y: ly, appliedDegrees: 0 };

  const ix = Number.isFinite(inputX) ? inputX : 0;
  const iy = Number.isFinite(inputY) ? inputY : 0;
  const inputLen = Math.hypot(ix, iy);
  if (inputLen <= 1e-6) return { x: lx, y: ly, appliedDegrees: 0 };

  const ux = lx / speed;
  const uy = ly / speed;
  const nux = ix / inputLen;
  const nuy = iy / inputLen;

  // Signed perpendicular component of the input relative to the launch axis.
  const cross = ux * nuy - uy * nux;
  if (Math.abs(cross) <= 1e-6) return { x: lx, y: ly, appliedDegrees: 0 };

  // Authority fades on very hard launches.
  let authority = 1;
  if (speed > DI_FALLOFF_START_PX_S) {
    const t = Math.min(
      1,
      (speed - DI_FALLOFF_START_PX_S) /
        Math.max(1, DI_FALLOFF_END_PX_S - DI_FALLOFF_START_PX_S)
    );
    authority = 1 - (1 - DI_MIN_AUTHORITY) * t;
  }

  // Full deflection only when the input is exactly perpendicular.
  const maxRad = (DI_MAX_DEGREES * Math.PI) / 180;
  const rad = maxRad * Math.min(1, Math.abs(cross)) * authority * Math.sign(cross);

  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: lx * cos - ly * sin,
    y: lx * sin + ly * cos,
    appliedDegrees: (rad * 180) / Math.PI,
  };
}

/* -------------------------------------------------------------------------- */
/*  Hitstun                                                                    */
/* -------------------------------------------------------------------------- */

/** Multiplier from launch magnitude (px/s) to hitstun (ms). */
export const HITSTUN_FACTOR_MS_PER_PX_S = 0.11;

/** Base hitstun so even a zero-knockback hit still staggers briefly. */
export const HITSTUN_BASE_MS = 90;

/** Hard hitstun cap so no hit can produce an unbreakable stunlock. */
export const HITSTUN_MAX_MS = 620;

/**
 * Hitstun that scales with launch magnitude and is hard-capped, so players can
 * never be trapped in an infinite zero-counterplay stunlock but real launches
 * still commit.
 */
export function computeHitstunMs(knockbackMagnitudePxS: number): number {
  const mag = Number.isFinite(knockbackMagnitudePxS)
    ? Math.max(0, knockbackMagnitudePxS)
    : 0;
  return Math.min(
    HITSTUN_MAX_MS,
    Math.round(HITSTUN_BASE_MS + mag * HITSTUN_FACTOR_MS_PER_PX_S)
  );
}

/* -------------------------------------------------------------------------- */
/*  Teching, wall-splat and floor-bounce                                       */
/* -------------------------------------------------------------------------- */

/** A tech must be input this many ms before surface impact. */
export const TECH_WINDOW_MS = 120;

/** Fraction of rebound velocity absorbed by a successful tech. */
export const TECH_ABSORB_RATIO = 0.75;

/** Brief recovery granted after a successful tech, in ms. */
export const TECH_RECOVERY_MS = 120;

/** Impact speed (px/s) at or above which a wall/floor slam triggers. */
export const SLAM_TRIGGER_PX_S = 480;

/** Restitution applied to a missed-tech slam bounce. */
export const SLAM_RESTITUTION = 0.55;

/** Chip-damage coefficient on slam speed excess. */
export const SLAM_CHIP_PER_PX_S = 0.018;

/** Minimum slam chip damage. */
export const SLAM_CHIP_MIN = 2;

/** Maximum slam chip damage. */
export const SLAM_CHIP_MAX = 12;

/**
 * True when a shield/dash press landed inside the tech window before impact.
 * `msSinceInput` is how long ago the tech input occurred.
 */
export function isTechTimed(msSinceInput: number | null): boolean {
  if (msSinceInput === null || !Number.isFinite(msSinceInput)) return false;
  return msSinceInput >= 0 && msSinceInput <= TECH_WINDOW_MS;
}

export interface SlamInput {
  /** Impact speed along the surface normal, in px/s. */
  normalSpeedPxS: number;
  /** `msSinceTechInput`, or null when no tech input was buffered. */
  msSinceTechInput: number | null;
  /** Launch speed used for hitstun-derived slam eligibility. */
  inHitstunOrLaunch: boolean;
}

export interface SlamResult {
  /** Whether a slam event happened at all (speed threshold met). */
  slam: boolean;
  /** Whether the player tech'd it. */
  tech: boolean;
  /** Chip damage, only on a missed tech. */
  chipDamage: number;
  /** Restitution to apply to the rebound. */
  restitution: number;
  /** Recovery ms granted on a successful tech. */
  recoveryMs: number;
  /** Whether tumble should be cancelled (successful tech). */
  cancelTumble: boolean;
}

/**
 * Resolve a wall-splat / floor-bounce against a possible tech.
 *
 * A tech absorbs `TECH_ABSORB_RATIO` of rebound velocity, cancels tumble and
 * grants `TECH_RECOVERY_MS`. A missed tech bounces at `SLAM_RESTITUTION` and
 * takes `clamp(2, 12, speedExcess * 0.018)` kinetic chip damage.
 */
export function resolveSurfaceSlam(input: SlamInput): SlamResult {
  const speed = Number.isFinite(input.normalSpeedPxS)
    ? Math.abs(input.normalSpeedPxS)
    : 0;

  if (!input.inHitstunOrLaunch || speed < SLAM_TRIGGER_PX_S) {
    return {
      slam: false,
      tech: false,
      chipDamage: 0,
      restitution: SLAM_RESTITUTION,
      recoveryMs: 0,
      cancelTumble: false,
    };
  }

  if (isTechTimed(input.msSinceTechInput)) {
    return {
      slam: true,
      tech: true,
      chipDamage: 0,
      restitution: 1 - TECH_ABSORB_RATIO,
      recoveryMs: TECH_RECOVERY_MS,
      cancelTumble: true,
    };
  }

  const excess = speed - SLAM_TRIGGER_PX_S;
  const chip = Math.min(
    SLAM_CHIP_MAX,
    Math.max(SLAM_CHIP_MIN, excess * SLAM_CHIP_PER_PX_S)
  );
  return {
    slam: true,
    tech: false,
    chipDamage: Math.round(chip),
    restitution: SLAM_RESTITUTION,
    recoveryMs: 0,
    cancelTumble: false,
  };
}

/* -------------------------------------------------------------------------- */
/*  BUMPER RING!! — TORUS passive rework                                       */
/* -------------------------------------------------------------------------- */

/**
 * Relative normal collision speed required for a true heavy clash, in px/s.
 * Below this, contact is ordinary jostling and must not fire the callout.
 */
export const BUMPER_CLASH_PX_S = 340;

/** Per-pair cooldown for the bumper clash callout, in ms. */
export const BUMPER_PAIR_COOLDOWN_MS = 750;

/** Chip damage band awarded only when a high-speed dash/slam wins the duel. */
export const BUMPER_CHIP_MIN = 2;
export const BUMPER_CHIP_MAX = 6;

/**
 * Elasticity applied on a genuine bumper clash — a pinball rebound, deliberately
 * livelier than the ordinary body restitution.
 */
export const BUMPER_CLASH_RESTITUTION = 0.82;

export interface BumperClashInput {
  /** Relative normal speed in Matter units per step (as read off the bodies). */
  vRelNormalStep: number;
  /** True when either fighter is in an active dash or roll. */
  dashOrRollActive: boolean;
  /** Milliseconds since this specific pair last clashed (Infinity if never). */
  msSincePairClash: number;
}

export interface BumperClashResult {
  trigger: boolean;
  /** Relative normal speed in px/s, for telemetry. */
  vRelNormalPxS: number;
  reason: 'below-speed' | 'cooldown' | 'ok';
}

/**
 * BUMPER RING!! now fires only on a genuine heavy clash: either the relative
 * normal speed clears `BUMPER_CLASH_PX_S`, or an active dash/roll is involved —
 * and never more often than once per `BUMPER_PAIR_COOLDOWN_MS` for the same
 * pair.
 *
 * Previously the branch had no speed test at all, so any contact between TORUS
 * and an enemy fired it on every `collisionstart` (≈3/s during a grapple), which
 * is the reported callout spam.
 */
export function shouldTriggerBumperClash(
  input: BumperClashInput
): BumperClashResult {
  const step = Number.isFinite(input.vRelNormalStep)
    ? input.vRelNormalStep
    : 0;
  const pxS = Math.abs(stepToPxPerSec(step));
  const dash = Boolean(input.dashOrRollActive);

  const heavy = pxS >= BUMPER_CLASH_PX_S || dash;
  if (!heavy) {
    return { trigger: false, vRelNormalPxS: pxS, reason: 'below-speed' };
  }

  const since = Number.isFinite(input.msSincePairClash)
    ? input.msSincePairClash
    : Infinity;
  if (since < BUMPER_PAIR_COOLDOWN_MS) {
    return { trigger: false, vRelNormalPxS: pxS, reason: 'cooldown' };
  }

  return { trigger: true, vRelNormalPxS: pxS, reason: 'ok' };
}

/**
 * Momentum duel: `massA * speedA > massB * speedB`. The winner is the fighter
 * carrying more linear momentum into the clash.
 */
export function momentumDuelWinner(
  massA: number,
  speedA: number,
  massB: number,
  speedB: number
): 'a' | 'b' | 'tie' {
  const mA = Number.isFinite(massA) ? Math.max(0, massA) : 0;
  const mB = Number.isFinite(massB) ? Math.max(0, massB) : 0;
  const sA = Number.isFinite(speedA) ? Math.abs(speedA) : 0;
  const sB = Number.isFinite(speedB) ? Math.abs(speedB) : 0;
  const pA = mA * sA;
  const pB = mB * sB;
  if (Math.abs(pA - pB) < 1e-9) return 'tie';
  return pA > pB ? 'a' : 'b';
}

/**
 * Impact chip damage for a bumper clash: `2–6`, awarded **only** when a
 * high-speed dash/slam wins the momentum duel. Low-speed jostling does no
 * damage, so body contact stops being a free chip-damage source.
 */
export function bumperClashChipDamage(opts: {
  winnerIsDashOrSlam: boolean;
  wonMomentumDuel: boolean;
  winnerSpeedPxS: number;
}): number {
  if (!opts.winnerIsDashOrSlam || !opts.wonMomentumDuel) return 0;
  const speed = Number.isFinite(opts.winnerSpeedPxS)
    ? Math.max(0, opts.winnerSpeedPxS)
    : 0;
  // Scale across the clash band so a bare-minimum dash chips 2 and a full-speed
  // slam chips 6.
  const t = Math.min(
    1,
    Math.max(0, (speed - BUMPER_CLASH_PX_S) / BUMPER_CLASH_PX_S)
  );
  const chip =
    BUMPER_CHIP_MIN + (BUMPER_CHIP_MAX - BUMPER_CHIP_MIN) * t;
  return Math.round(
    Math.min(BUMPER_CHIP_MAX, Math.max(BUMPER_CHIP_MIN, chip))
  );
}
