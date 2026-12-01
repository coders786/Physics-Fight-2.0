/**
 * Tunable Real-Physics & Motion-FX Simulation Parameters (`V10` Overhaul).
 *
 * Physical Reference Scale:
 *   - 1 Fighter (~64px diameter) ≈ 1.52 meters => ~42 px / meter.
 *   - Matter.js `body.velocity` is normalized per 60Hz base-delta (`16.6667ms`),
 *     so `v = 10` corresponds to `600 px/s` (`~14.3 m/s` ≈ `32 mph`), whereas the
 *     legacy `v = 38` cap corresponded to `2,280 px/s` (`~54.3 m/s` ≈ `121.5 mph`!).
 *
 * Exposed on `globalThis.__pf2Physics` for real-time video-stream telemetry & tuning.
 */
export interface PhysicsTuningConfig {
  /** Pixels per physical meter (used for telemetry & drag scaling). */
  pxPerMeter: number;
  /** Matter.js vertical gravity (default 0.94 -> grounded, readable arcs vs twitchy 1.12). */
  gravityY: number;
  /** Global multiplier on raw weapon/hazard knockback velocities (drastically lowers launch distance!). */
  knockbackGlobalScale: number;
  /** Additional knockback growth at 0% HP (0.28 = +28% max instead of runaway +85%!). */
  damageKnockbackScaling: number;
  /** Reference mass (kg-equivalent) for Newtonian momentum transfer (J / m). */
  referenceMass: number;
  /** Exponent on (referenceMass / targetMass) so heavy shapes feel genuinely planted. */
  massInertiaExponent: number;
  /** Hard terminal velocity cap in Matter units/step (17.5 = 1,050 px/s ≈ 25 m/s instead of 2,280 px/s!). */
  maxFighterSpeedStep: number;
  /** Horizontal run speed multiplier (0.82 = deliberate, weighty footwork). */
  runSpeedScale: number;
  /** Jump impulse multiplier (0.88 = controlled jump height matching gravityY=0.94). */
  jumpForceScale: number;
  /** Dash burst velocity multiplier (0.74 = crisp tactical burst without screen-crossing teleport). */
  dashImpulseScale: number;
  /** Ground acceleration lerp factor per step (0.26 = tangible mass build-up). */
  groundTractionAccel: number;
  /** Ground braking / boot-skid retention per step on normal floors (0.78 = crisp planted stop & skid). */
  groundSkidRetention: number;
  /** Ground braking retention while sliding/reeling from a hit on solid ground (tactile boot-skid!). */
  hitGroundSkidRetention: number;
  /** Linear aerodynamic drag per second in mid-air (damps floaty drift). */
  airLinearDragPerSec: number;
  /** Quadratic aerodynamic drag coefficient (F_d ~ -c * |v| * v) curbing extreme knockback spikes! */
  airQuadraticDrag: number;
  /** Coefficient of restitution `e` (0..1) for body-check momentum transfer. */
  bodyCollisionRestitution: number;
  /** Prominent visual hit-reaction duration in milliseconds (1000ms = full 1.0s!). */
  hitReactionDurationMs: number;
  /** Base control hitstun in ms (kept shorter than visual 1.0s reaction so combat stays responsive!). */
  hitStunBaseMs: number;
  /** Extra control hitstun per point of post-armor damage. */
  hitStunPerDamageMs: number;
  /** Maximum control hitstun cap (ms) so hits feel weighty without infinite stunlocks. */
  hitStunMaxMs: number;
  /** Global projectile speed multiplier (0.74 = readable dodges, parries, & ribbon trails!). */
  projectileSpeedScale: number;
  /** Global particle/VFX initial speed multiplier (0.36 = eliminates "120mph" flying clutter!). */
  vfxSpeedScale: number;
  /** Default exponential air-drag decay rate (1/sec) applied to VFX sparks & plumes. */
  vfxDefaultDragPerSec: number;
  /** Minimum fighter speed (px/s) that automatically sheds faint momentum afterimages when launched. */
  launchAfterimageThresholdPxS: number;
  /** Maximum angular velocity (rad/step) so knocked fighters don't pinwheel uncontrollably. */
  maxSpinRadPerStep: number;
}

export const DEFAULT_PHYSICS_TUNING: Readonly<PhysicsTuningConfig> = Object.freeze({
  pxPerMeter: 42,
  gravityY: 1.04,
  // Recalibrated for the weight-scaled solver's rational mass divisor
  // (targetMass * 0.65 + 0.35) on the new archetype mass scale.
  //
  // Derived numerically, not guessed: for each of the 20 shapes we solve for the
  // G that makes the new solver reproduce the *pre-recalibration* launch exactly,
  //   G_shape = 0.10 * (3.6 / oldMass) ^ 0.78 * (0.65 * newMass + 0.35)
  // which spans 0.0964 (TORUS) .. 0.1160 (VALKYRIE). The two mass curves have
  // different shapes, so no single G matches all 20; 0.1062 is the minimax
  // optimum, holding the worst per-shape launch deviation to 9.25% with a +1.58%
  // mean bias. `tests/physicsCalibration.test.ts` pins that bound.
  knockbackGlobalScale: 0.1062,
  damageKnockbackScaling: 0.28,
  referenceMass: 1.11,
  massInertiaExponent: 0.78,
  maxFighterSpeedStep: 11.0,
  runSpeedScale: 0.82,
  jumpForceScale: 0.88,
  dashImpulseScale: 0.74,
  groundTractionAccel: 0.26,
  groundSkidRetention: 0.78,
  hitGroundSkidRetention: 0.84,
  airLinearDragPerSec: 0.85,
  airQuadraticDrag: 0.0042,
  bodyCollisionRestitution: 0.58,
  hitReactionDurationMs: 1000,
  hitStunBaseMs: 165,
  hitStunPerDamageMs: 4.4,
  hitStunMaxMs: 560,
  projectileSpeedScale: 0.74,
  vfxSpeedScale: 0.36,
  vfxDefaultDragPerSec: 5.8,
  launchAfterimageThresholdPxS: 540,
  maxSpinRadPerStep: 0.28,
});

const liveTuning: PhysicsTuningConfig = { ...DEFAULT_PHYSICS_TUNING };

export function getPhysicsTuning(): PhysicsTuningConfig {
  return liveTuning;
}

export function patchPhysicsTuning(patch: Partial<PhysicsTuningConfig>): PhysicsTuningConfig {
  Object.assign(liveTuning, patch);
  return liveTuning;
}

export function resetPhysicsTuning(): PhysicsTuningConfig {
  Object.assign(liveTuning, DEFAULT_PHYSICS_TUNING);
  return liveTuning;
}

/**
 * Computes physically grounded Newtonian knockback delta-V (`dvx`, `dvy` in Matter units/step)
 * from raw impulse inputs, fighter mass, and remaining HP ratio.
 *
 * @deprecated Superseded by `CombatFeel.computeWeightScaledKnockback`, which is
 * now the live solver on the `Fighter.takeHit` path and uses the rational mass
 * divisor `(targetMass * 0.65 + 0.35)` instead of this power-law
 * `(referenceMass / targetMass) ^ massInertiaExponent` model. Retained because it
 * is the calibration reference the current `knockbackGlobalScale` (0.108) was
 * derived against, and so the two mass curves can still be A/B compared. Do not
 * add new call sites.
 */
export function computeGroundedKnockback(
  rawKnockX: number,
  rawKnockY: number,
  targetMass: number,
  hpRatioAfterHit: number,
  extraMultiplier = 1.0
): { vx: number; vy: number } {
  const t = liveTuning;
  // Floor is expressed on the recalibrated archetype mass scale (HEAVY 1.45-1.75,
  // TECH 1.05, SPEED 0.80-0.90, BOUNCE 0.75-0.88), where 1.11 is the roster mean.
  const safeMass = Math.max(0.5, Number.isFinite(targetMass) ? targetMass : t.referenceMass);
  const massFactor = Math.pow(t.referenceMass / safeMass, t.massInertiaExponent);
  const hurtScale = 1 + (1 - Math.max(0, Math.min(1, hpRatioAfterHit))) * t.damageKnockbackScaling;
  const scale = t.knockbackGlobalScale * massFactor * hurtScale * extraMultiplier;

  // Compress extreme vertical pops slightly more on small hits so fights stay on deck!
  const rawMag = Math.hypot(rawKnockX, rawKnockY);
  const softKnee = rawMag > 26 ? 26 + (rawMag - 26) * 0.58 : rawMag;
  const magRatio = rawMag > 0.001 ? softKnee / rawMag : 1;

  const vx = rawKnockX * magRatio * scale;
  const vy = rawKnockY * magRatio * scale;
  const maxStep = t.maxFighterSpeedStep;
  const outMag = Math.hypot(vx, vy);
  if (outMag > maxStep) {
    const k = maxStep / outMag;
    return { vx: vx * k, vy: vy * k };
  }
  return { vx, vy };
}

/**
 * Applies continuous aerodynamic drag (linear + quadratic) and grounded boot-skid friction
 * to a fighter velocity vector over `dtSec` seconds.
 */
export function stepRealVelocityDamping(
  vx: number,
  vy: number,
  dtSec: number,
  grounded: boolean,
  onIce: boolean,
  inHitStagger: boolean
): { vx: number; vy: number; skidding: boolean } {
  const t = liveTuning;
  const safeDt = Math.max(0.001, Math.min(0.05, dtSec));
  let nx = Number.isFinite(vx) ? vx : 0;
  let ny = Number.isFinite(vy) ? vy : 0;

  // 1. Quadratic + linear air drag: dv/dt = -(c1 + c2 * |v|) * v
  const speed = Math.hypot(nx, ny);
  if (speed > 0.05) {
    const aeroRate = t.airLinearDragPerSec + t.airQuadraticDrag * speed * 60;
    const damp = Math.exp(-aeroRate * safeDt);
    nx *= damp;
    ny *= damp;
  }

  // 2. Grounded traction / boot-skid friction during hit-stagger or overspeed
  let skidding = false;
  if (grounded && !onIce) {
    const stepCount = safeDt * 60;
    if (inHitStagger && Math.abs(nx) > 0.6) {
      nx *= Math.pow(t.hitGroundSkidRetention, stepCount);
      skidding = Math.abs(nx) > 2.4;
    }
  }

  // 3. Enforce terminal velocity cap
  const postSpd = Math.hypot(nx, ny);
  if (postSpd > t.maxFighterSpeedStep) {
    const cap = t.maxFighterSpeedStep / postSpd;
    nx *= cap;
    ny *= cap;
  }

  return { vx: nx, vy: ny, skidding };
}

// Expose live tuning handle on globalThis for automated video-stream calibration!
try {
  (globalThis as Record<string, unknown>).__pf2Physics = {
    get: getPhysicsTuning,
    patch: patchPhysicsTuning,
    reset: resetPhysicsTuning,
  };
} catch {
  // Ignore read-only globalThis environments
}
