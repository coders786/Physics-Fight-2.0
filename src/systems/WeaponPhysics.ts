/**
 * Pillar 4 — Realistic Weapon Physics.
 *
 * Directional recoil conservation, authentic ballistics/drag/ricochet rules,
 * melee weapon-vs-weapon clash resolution, and the `TECTONIC TUNNEL DRILL`
 * continuous-thrust / multi-tick-shred / projectile-deflect model.
 *
 * Pure and DOM-free (no Phaser, no Matter) so every rule is deterministically
 * unit-testable in Node. Call sites convert between px/s and Matter step units
 * with `RigidBodyCore.pxPerSecToStep` / `stepToPxPerSec`.
 */

import type { WeaponId } from '../types';

/* -------------------------------------------------------------------------- */
/*  Recoil classification                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Recoil archetype. Derived from the weapon's identity rather than a new catalog
 * field, so `WeaponSpec` stays untouched and no save/loadout data migrates.
 *
 * The catalog's `recoil` sign is meaningful and is preserved: **negative recoil
 * is a melee pull-in** (the weapon drags the fighter toward the swing), positive
 * recoil is a gun kick pushing the shooter backwards along `-aimDir`.
 */
export type RecoilClass = 'micro' | 'boost' | 'sustained' | 'melee';

/** Explicit per-weapon classification covering all 38 weapons. */
const RECOIL_CLASS: Record<string, RecoilClass> = {
  // ── Melee pull-in (negative authored recoil) ──────────────────────────────
  staff: 'melee',
  gauntlet: 'melee',
  grapple: 'melee',
  drill: 'melee',
  katana_gun: 'melee',
  sword: 'melee',
  saber: 'melee',
  katana: 'melee',
  boxing: 'melee',
  aegis_shield: 'melee',
  axe: 'melee',
  lollipop: 'melee',
  // ── Light pistols / SMGs / utility: crisp micro-kick ──────────────────────
  pistol: 'micro',
  smart_rifle: 'micro',
  cards: 'micro',
  portal: 'micro',
  shuriken: 'micro',
  magnet: 'micro',
  ice_ray: 'micro',
  tesla: 'micro',
  flamethrower: 'micro',
  boomerang_blade: 'micro',
  spring_boxing: 'micro',
  mage_staff: 'micro',
  // ── Shotguns / bazookas / railguns: recoil-boost territory ────────────────
  shotgun: 'boost',
  rocket: 'boost',
  banana: 'boost',
  gravity_bomb: 'boost',
  laser: 'boost',
  shock_cannon: 'boost',
  blackhole: 'boost',
  meteor_staff: 'boost',
  piano: 'boost',
  homing_pod: 'boost',
  hammer: 'boost',
  buzzsaw: 'boost',
  cryo_bomb: 'boost',
  // ── Rotary gatling: sustained push, never throws the player off-screen ────
  minigun: 'sustained',
};

/**
 * Per-class calibration: the authored `|recoil|` span observed in the catalog is
 * normalised and re-mapped into the requested px/s band. Keeping the span here
 * (rather than hardcoding each weapon's output) means a designer retuning one
 * weapon's recoil moves it smoothly within the band instead of off a cliff.
 */
export interface RecoilBand {
  /** Authorised `|recoil|` range this band spans. */
  recoilMin: number;
  recoilMax: number;
  /** Resulting impulse speed range, in px/s. */
  pxPerSecMin: number;
  pxPerSecMax: number;
}

export const RECOIL_BANDS: Record<RecoilClass, RecoilBand> = {
  // Light pistols/SMGs: crisp micro-kick.
  micro: { recoilMin: 1.2, recoilMax: 4.5, pxPerSecMin: 15, pxPerSecMax: 45 },
  // Shotguns/bazookas/railguns: exhilarating mid-air recoil boosting, enough to
  // shotgun-jump.
  boost: { recoilMin: 2.5, recoilMax: 10.5, pxPerSecMin: 140, pxPerSecMax: 260 },
  // Gatling: steady push that cannot throw a player uncontrollably off-screen.
  sustained: { recoilMin: 2.4, recoilMax: 2.4, pxPerSecMin: 34, pxPerSecMax: 34 },
  // Melee pull-in along +aimDir (toward the swing), scaled by authored weight.
  melee: { recoilMin: 2.8, recoilMax: 10.5, pxPerSecMin: 25, pxPerSecMax: 90 },
};

/** Classify a weapon. Unknown ids fall back from the authored recoil sign. */
export function classifyRecoil(
  weaponId: WeaponId | string,
  authoredRecoil: number
): RecoilClass {
  const explicit = RECOIL_CLASS[weaponId];
  if (explicit) return explicit;
  // Defensive fallback: negative authored recoil has always meant melee pull-in.
  return authoredRecoil < 0 ? 'melee' : 'micro';
}

/** Normalise an authored recoil magnitude into its class band, 0..1. */
function bandT(cls: RecoilClass, recoilMag: number): number {
  const band = RECOIL_BANDS[cls];
  const span = band.recoilMax - band.recoilMin;
  if (span <= 1e-6) return 0;
  const t = (recoilMag - band.recoilMin) / span;
  return Math.min(1, Math.max(0, t));
}

/**
 * Recoil impulse speed for one shot, in px/s, before mass scaling.
 * Monotonic in the authored recoil within a class, and always inside the band.
 */
export function recoilSpeedPxS(
  cls: RecoilClass,
  authoredRecoil: number
): number {
  const band = RECOIL_BANDS[cls];
  const mag = Number.isFinite(authoredRecoil) ? Math.abs(authoredRecoil) : 0;
  const t = bandT(cls, mag);
  return band.pxPerSecMin + t * (band.pxPerSecMax - band.pxPerSecMin);
}

export interface RecoilImpulseInput {
  weaponId: WeaponId | string;
  /** Catalog `recoil`; sign selects push-back vs melee pull-in. */
  authoredRecoil: number;
  /** Unit aim direction (already normalised by the caller). */
  aimX: number;
  aimY: number;
  /** Shooter mass on the recalibrated archetype scale. */
  fighterMass: number;
  isBoss?: boolean;
  grounded?: boolean;
}

export interface RecoilImpulse {
  /** Velocity delta to apply, in px/s. */
  vx: number;
  vy: number;
  cls: RecoilClass;
  /** Pre-mass impulse speed in px/s, for HUD/debug and tests. */
  speedPxS: number;
  /** True when sustained-fire air-cap damping was applied. */
  damped: boolean;
}

/**
 * Horizontal air-cap for sustained (gatling) fire, in px/s. Prevents the steady
 * push from accelerating a player off-screen while airborne.
 */
export const SUSTAINED_AIR_CAP_PX_S = 150;

/**
 * Grounded friction retention applied to a sustained push, so micro-slides are
 * resisted by floor friction instead of skating the shooter backwards.
 */
export const SUSTAINED_GROUND_RETENTION = 0.45;

/** Boss bodies are far heavier, so they shrug off recoil. */
const BOSS_RECOIL_SCALE = 0.35;

/**
 * Momentum-conserving recoil: `F_recoil = -aimDir * (weaponRecoil / fighterMass)`.
 *
 * The mass divisor is the physical part — a nimble lightweight rocket-jumps off a
 * shotgun while a heavy anvil plants firm. The per-class band is the *feel* part,
 * so the two are composed: the band sets the reference impulse at the roster mean
 * mass, and the actual mass then scales it.
 */
export function computeRecoilImpulse(input: RecoilImpulseInput): RecoilImpulse {
  const cls = classifyRecoil(input.weaponId, input.authoredRecoil);
  const speed = recoilSpeedPxS(cls, input.authoredRecoil);

  // Unit aim direction; fall back to +x if the caller passed a degenerate vector.
  const len = Math.hypot(input.aimX, input.aimY);
  const ax = len > 1e-9 ? input.aimX / len : 1;
  const ay = len > 1e-9 ? input.aimY / len : 0;

  // Newtonian mass scaling, clamped so an extreme archetype can't invert feel.
  const mass = Number.isFinite(input.fighterMass)
    ? Math.max(0.2, input.fighterMass)
    : 1;
  const massScale = input.isBoss
    ? BOSS_RECOIL_SCALE
    : Math.min(1.52, Math.max(0.58, 1.08 / mass));

  // Melee weapons pull the fighter *toward* the swing; guns kick backwards.
  const sign = cls === 'melee' ? 1 : -1;
  let vx = sign * ax * speed * massScale;
  let vy = sign * ay * speed * massScale * 0.92;

  let damped = false;
  if (cls === 'sustained') {
    // Steady push: bleed off horizontal air speed above the cap, and let ground
    // friction resist the micro-slide rather than accumulating it shot after shot.
    if (input.grounded) {
      vx *= SUSTAINED_GROUND_RETENTION;
      damped = true;
    } else if (Math.abs(vx) > SUSTAINED_AIR_CAP_PX_S) {
      vx = Math.sign(vx) * SUSTAINED_AIR_CAP_PX_S;
      damped = true;
    }
  }

  return { vx, vy, cls, speedPxS: speed, damped };
}

/**
 * Procedural weapon-sprite spring kickback parameters. Purely visual and driven
 * independently of the hitbox, so a strong kick can never break aiming.
 */
export interface SpriteKickback {
  /** Rearward offset along `-aimDir`, in px. */
  offsetX: number;
  offsetY: number;
  /** Damped-spring recovery duration, ms. */
  recoverMs: number;
  /** Spring stiffness for the recovery sweep. */
  stiffness: number;
}

export function computeSpriteKickback(
  cls: RecoilClass,
  speedPxS: number,
  aimX: number,
  aimY: number
): SpriteKickback {
  const len = Math.hypot(aimX, aimY);
  const ax = len > 1e-9 ? aimX / len : 1;
  const ay = len > 1e-9 ? aimY / len : 0;
  // Normalise the band into a 2..13px visual snap; melee snaps forward instead.
  const band = RECOIL_BANDS[cls];
  const t =
    band.pxPerSecMax > band.pxPerSecMin
      ? (speedPxS - band.pxPerSecMin) / (band.pxPerSecMax - band.pxPerSecMin)
      : 0;
  const px = 2 + Math.min(1, Math.max(0, t)) * 11;
  const dir = cls === 'melee' ? 1 : -1;
  return {
    offsetX: dir * ax * px,
    offsetY: dir * ay * px,
    recoverMs: cls === 'boost' ? 150 : 95,
    stiffness: cls === 'boost' ? 0.22 : 0.34,
  };
}

/* -------------------------------------------------------------------------- */
/*  Ballistics, drag & ricochet                                                */
/* -------------------------------------------------------------------------- */

/** Explicit physical attributes for a ballistic projectile. */
export interface BallisticSpec {
  /** Projectile mass, on the same archetype scale as fighters. */
  mass: number;
  /** Muzzle speed, px/s. */
  speedPxS: number;
  /** Gravity multiplier; 0 for lasers/beams, 1 for true parabolic arcs. */
  gravityScale: number;
  /** Quadratic air drag coefficient (see `RigidBodyCore.quadraticDragForce`). */
  airDrag: number;
  maxBounces: number;
  restitution: number;
  /** Knockback impulse transferred on impact, px/s per unit of target mass. */
  impactImpulse: number;
}

/**
 * Arcing munitions get true parabolic flight; kinetic slugs fly flat and fast.
 * `kind` is a coarse grouping so the defaults stay reviewable in one place.
 */
export function defaultBallistics(
  kind: 'arc' | 'kinetic' | 'beam',
  overrides: Partial<BallisticSpec> = {}
): BallisticSpec {
  const base: Record<'arc' | 'kinetic' | 'beam', BallisticSpec> = {
    // Grenades, cluster bananas, anvils, cannonballs: heavy, slow, full gravity.
    arc: {
      mass: 1.6,
      speedPxS: 620,
      gravityScale: 1,
      airDrag: 0.0016,
      maxBounces: 4,
      restitution: 0.42,
      impactImpulse: 210,
    },
    // Bullets, slugs, railgun rounds: light, very fast, negligible drop.
    kinetic: {
      mass: 0.25,
      speedPxS: 1500,
      gravityScale: 0.06,
      airDrag: 0.00035,
      maxBounces: 2,
      restitution: 0.55,
      impactImpulse: 320,
    },
    // Lasers/beams: no drop, no drag, no bounce.
    beam: {
      mass: 0.05,
      speedPxS: 2400,
      gravityScale: 0,
      airDrag: 0,
      maxBounces: 0,
      restitution: 0,
      impactImpulse: 90,
    },
  };
  return { ...base[kind], ...overrides };
}

/** One explicit ballistic integration step (semi-implicit Euler), in px. */
export interface BallisticStepResult {
  vx: number;
  vy: number;
  dx: number;
  dy: number;
}

export function stepBallistics(
  vx: number,
  vy: number,
  spec: BallisticSpec,
  gravityPxS2: number,
  dtSec: number
): BallisticStepResult {
  const dt = Number.isFinite(dtSec) ? Math.max(0, dtSec) : 0;
  const g = Number.isFinite(gravityPxS2) ? gravityPxS2 : 0;
  // Quadratic drag opposes motion and scales with speed^2.
  const speed = Math.hypot(vx, vy);
  const dragMag = spec.airDrag * speed * speed;
  const dragX = speed > 1e-9 ? (-vx / speed) * dragMag : 0;
  const dragY = speed > 1e-9 ? (-vy / speed) * dragMag : 0;

  const nvx = vx + (dragX / Math.max(0.05, spec.mass)) * dt;
  const nvy = vy + (g * spec.gravityScale + dragY / Math.max(0.05, spec.mass)) * dt;
  return { vx: nvx, vy: nvy, dx: nvx * dt, dy: nvy * dt };
}

/** Maximum grazing incidence, in degrees, that still permits a ricochet. */
export const RICOCHET_MAX_ANGLE_DEG = 25;

/** Surface kinds that can produce a hard-surface ricochet. */
export type RicochetSurface = 'steel' | 'shield' | 'soft' | 'hazard';

/**
 * Shallow-angle hard-surface ricochet rule.
 *
 * Only eligible ballistic rounds grazing steel walls or shields at
 * `impactAngle <= 25°` survive; everything else is deleted on contact as before.
 * `impactAngleDeg` is measured from the surface plane (0° = perfectly grazing).
 */
export function shouldRicochet(opts: {
  impactAngleDeg: number;
  surface: RicochetSurface;
  /** Rounds with `maxBounces <= 0` (beams) never ricochet. */
  maxBounces: number;
  bouncesUsed: number;
  speedPxS: number;
  /** Below this a round has no energy left to skip off anything. */
  minSpeedPxS?: number;
}): boolean {
  const minSpeed = opts.minSpeedPxS ?? 240;
  if (opts.surface !== 'steel' && opts.surface !== 'shield') return false;
  if (opts.maxBounces <= 0) return false;
  if (opts.bouncesUsed >= opts.maxBounces) return false;
  const angle = Number.isFinite(opts.impactAngleDeg)
    ? Math.abs(opts.impactAngleDeg)
    : 90;
  if (angle > RICOCHET_MAX_ANGLE_DEG) return false;
  return Math.abs(opts.speedPxS) >= minSpeed;
}

/** Incidence angle from the surface plane, in degrees, for a velocity + normal. */
export function impactAngleFromPlaneDeg(
  vx: number,
  vy: number,
  normalX: number,
  normalY: number
): number {
  const vLen = Math.hypot(vx, vy);
  const nLen = Math.hypot(normalX, normalY);
  if (vLen <= 1e-9 || nLen <= 1e-9) return 90;
  const cosToNormal = Math.abs((vx * normalX + vy * normalY) / (vLen * nLen));
  // Angle to the normal -> angle to the plane.
  const toNormalDeg = (Math.acos(Math.min(1, Math.max(-1, cosToNormal))) * 180) / Math.PI;
  return Math.abs(90 - toNormalDeg);
}

/** Perfect mirror reflection `R = V - 2 * dot(V, N) * N`. */
export function reflectVector(
  vx: number,
  vy: number,
  normalX: number,
  normalY: number
): { x: number; y: number } {
  const nLen = Math.hypot(normalX, normalY);
  if (nLen <= 1e-9) return { x: vx, y: vy };
  const nx = normalX / nLen;
  const ny = normalY / nLen;
  const dot = vx * nx + vy * ny;
  return { x: vx - 2 * dot * nx, y: vy - 2 * dot * ny };
}

/**
 * Bounce with energy loss: reflect, then scale the normal component by
 * restitution and the tangential component by surface friction.
 */
export function resolveBounce(opts: {
  vx: number;
  vy: number;
  normalX: number;
  normalY: number;
  restitution: number;
  /** Tangential retention; 1 = frictionless, 0 = full grip. */
  tangentialFriction?: number;
}): { vx: number; vy: number; normalSpeedPxS: number } {
  const nLen = Math.hypot(opts.normalX, opts.normalY);
  if (nLen <= 1e-9) {
    return { vx: opts.vx, vy: opts.vy, normalSpeedPxS: 0 };
  }
  const nx = opts.normalX / nLen;
  const ny = opts.normalY / nLen;
  const vn = opts.vx * nx + opts.vy * ny;
  const tx = opts.vx - vn * nx;
  const ty = opts.vy - vn * ny;
  const e = Math.min(1, Math.max(0, opts.restitution));
  const retain = opts.tangentialFriction === undefined ? 0.92 : Math.min(1, Math.max(0, opts.tangentialFriction));
  return {
    vx: tx * retain - vn * e * nx,
    vy: ty * retain - vn * e * ny,
    normalSpeedPxS: Math.abs(vn),
  };
}

/**
 * Kinetic impulse transferred into a target (fighter OR loose dropped weapon) by
 * a high-velocity slug. Momentum-conserving, so light targets fly further.
 */
export function transferKineticImpulse(opts: {
  projectileMass: number;
  impactSpeedPxS: number;
  targetMass: number;
  dirX: number;
  dirY: number;
  /** 0..1 inelasticity; 1 = perfectly inelastic (slug sticks). */
  stickiness?: number;
}): { vx: number; vy: number } {
  const len = Math.hypot(opts.dirX, opts.dirY);
  const dx = len > 1e-9 ? opts.dirX / len : 1;
  const dy = len > 1e-9 ? opts.dirY / len : 0;
  const mp = Math.max(0, opts.projectileMass);
  const mt = Math.max(0.05, opts.targetMass);
  const stick = opts.stickiness === undefined ? 0.35 : Math.min(1, Math.max(0, opts.stickiness));
  // 1D collision: transferred dv = (1+e) * mp/(mp+mt) * v, with e = 1-stickiness.
  const e = 1 - stick;
  const dv = ((1 + e) * mp * Math.abs(opts.impactSpeedPxS)) / (mp + mt);
  return { vx: dx * dv, vy: dy * dv };
}

/* -------------------------------------------------------------------------- */
/*  Melee weapon-vs-weapon clash                                               */
/* -------------------------------------------------------------------------- */

/** Hitstop applied to both fighters on a resolved melee clash, in ms. */
export const MELEE_CLASH_HITSTOP_MS = 55;

export interface ClashInput {
  massA: number;
  /** Swing speed of A's weapon tip, px/s. */
  swingSpeedA: number;
  massB: number;
  swingSpeedB: number;
}

export interface ClashResult {
  clash: boolean;
  /** Symmetric mutual rebound impulse magnitude, px/s. */
  clangPush: number;
  hitstopMs: number;
  /** `1` when A breaks B's attack, `-1` when B breaks A's, `0` for an even trade. */
  winner: 1 | -1 | 0;
  /** Follow-through damage is cancelled on a clash. */
  cancelFollowThrough: boolean;
  /** Midpoint spark colour hint: gold for a clean clang. */
  sparkTint: number;
}

/** Momentum (`weaponMass * swingSpeed`) margin that counts as a clean break. */
const CLASH_BREAK_MARGIN = 0.18;

/**
 * Resolve two intersecting melee swings.
 *
 * Both fighters get a symmetric mutual rebound, 55ms of hitstop, golden sparks at
 * the midpoint, and follow-through damage is cancelled. The weighting is slightly
 * toward the higher `weaponMass * swingSpeed`, so a heavy attack cleanly breaks a
 * lighter one instead of trading evenly every time.
 */
export function resolveMeleeClash(input: ClashInput): ClashResult {
  const safe = (v: number): number => (Number.isFinite(v) ? Math.max(0, v) : 0);
  const pA = safe(input.massA) * safe(input.swingSpeedA);
  const pB = safe(input.massB) * safe(input.swingSpeedB);

  if (pA <= 1e-6 && pB <= 1e-6) {
    return {
      clash: false,
      clangPush: 0,
      hitstopMs: 0,
      winner: 0,
      cancelFollowThrough: false,
      sparkTint: 0xffd32a,
    };
  }

  // Symmetric rebound: the geometric mean keeps the push identical for both sides
  // (momentum-conserving) while still scaling with how hard the two swings met.
  const clangPush = Math.min(340, 60 + Math.sqrt(pA * pB) * 0.42);

  const total = pA + pB;
  const margin = total > 0 ? Math.abs(pA - pB) / total : 0;
  let winner: 1 | -1 | 0 = 0;
  if (margin >= CLASH_BREAK_MARGIN) winner = pA > pB ? 1 : -1;

  return {
    clash: true,
    clangPush,
    hitstopMs: MELEE_CLASH_HITSTOP_MS,
    winner,
    cancelFollowThrough: true,
    sparkTint: 0xffd32a,
  };
}

/* -------------------------------------------------------------------------- */
/*  TECTONIC TUNNEL DRILL                                                      */
/* -------------------------------------------------------------------------- */

/** Continuous contact-shred tick interval while the drill spins, in ms. */
export const DRILL_TICK_INTERVAL_MS = 90;

/** Half-angle of the drill's projectile-shredding cone, in degrees. */
export const DRILL_DEFLECT_CONE_DEG = 35;

/** Torque spent per shredded projectile. */
export const DRILL_DEFLECT_TORQUE_COST = 6;

/** Torque shredded per contact tick (spec: -4 to -6, heavier targets cost more). */
export const DRILL_SHRED_PER_TICK_MIN = 4;
export const DRILL_SHRED_PER_TICK_MAX = 6;

/**
 * Sustained ticks before the drill escalates to its finisher ram burst.
 */
export const DRILL_FINISHER_TICKS = 6;

/** Jet-bore thrust acceleration along `aimDir`, px/s^2. */
export const DRILL_THRUST_ACCEL_PX_S2 = 2600;

/** Extra thrust multiplier while pushing forward (into the aim direction). */
export const DRILL_FORWARD_THRUST_MULT = 1.45;

/** Pushback applied to the driller when the tip meets an armored shield. */
export const DRILL_SHIELD_PUSHBACK_PX_S = 190;

export interface DrillThrustInput {
  aimX: number;
  aimY: number;
  /** Player's movement input projected onto the aim axis, -1..1. */
  moveAlongAim: number;
  /** Current torque, 0..100. Thrust fades as torque drains. */
  torque: number;
  torqueMax?: number;
}

/**
 * Continuous directional jet-bore thrust. Stronger when pushing forward, which is
 * what enables angled drill-dashes and genuine horizontal/vertical air recovery
 * (the old one-shot burst wasted ~30% of torque with minimal propulsion).
 */
export function computeDrillThrust(input: DrillThrustInput): {
  ax: number;
  ay: number;
  torqueDrainPerSec: number;
} {
  const len = Math.hypot(input.aimX, input.aimY);
  const ax = len > 1e-9 ? input.aimX / len : 1;
  const ay = len > 1e-9 ? input.aimY / len : 0;

  const max = input.torqueMax ?? 100;
  const torqueRatio = Math.min(1, Math.max(0, input.torque / Math.max(1, max)));
  // Thrust fades smoothly with torque so the drill never cuts out abruptly.
  const fade = 0.35 + 0.65 * torqueRatio;

  const forward = Math.min(1, Math.max(-1, input.moveAlongAim));
  // Pushing forward boosts; pushing backward still flies but weaker (recovery).
  const mult = forward >= 0 ? 1 + forward * (DRILL_FORWARD_THRUST_MULT - 1) : 1 + forward * 0.45;

  const accel = DRILL_THRUST_ACCEL_PX_S2 * fade * mult;
  return {
    ax: ax * accel,
    ay: ay * accel,
    // Draining torque is what powers the thrust, so spend it continuously rather
    // than in one wasted burst.
    torqueDrainPerSec: 34 * fade,
  };
}

/**
 * One contact-shred tick against a target.
 *
 * Returns the micro-pull/stagger, the torque shredded off the target, and whether
 * this tick completes the finisher ram burst.
 */
export function drillShredTick(opts: {
  sustainedTicks: number;
  /** True when the tip is grinding an armored shield rather than flesh. */
  againstShield: boolean;
  aimX: number;
  aimY: number;
}): {
  damage: number;
  torqueShred: number;
  pullX: number;
  pullY: number;
  pushbackX: number;
  pushbackY: number;
  finisher: boolean;
} {
  const len = Math.hypot(opts.aimX, opts.aimY);
  const ax = len > 1e-9 ? opts.aimX / len : 1;
  const ay = len > 1e-9 ? opts.aimY / len : 0;

  const finisher = opts.sustainedTicks + 1 >= DRILL_FINISHER_TICKS;
  // Heavier shred against armored shields (the drill is working harder).
  const shred = opts.againstShield
    ? DRILL_SHRED_PER_TICK_MAX
    : DRILL_SHRED_PER_TICK_MIN +
      (DRILL_SHRED_PER_TICK_MAX - DRILL_SHRED_PER_TICK_MIN) *
        Math.min(1, opts.sustainedTicks / DRILL_FINISHER_TICKS);

  return {
    // Cumulative grind damage, escalating into the finisher ram.
    damage: finisher ? 22 : 4,
    torqueShred: Math.round(shred * 10) / 10,
    // Micro-pull drags the target into the spinning tip so the grind sustains.
    pullX: ax * (finisher ? 0 : 42),
    pullY: ay * (finisher ? 0 : 42) - (finisher ? 0 : 8),
    // Armored shield hits shove the user back slightly.
    pushbackX: opts.againstShield ? -ax * DRILL_SHIELD_PUSHBACK_PX_S : 0,
    pushbackY: opts.againstShield ? -ay * DRILL_SHIELD_PUSHBACK_PX_S : 0,
    finisher,
  };
}

/**
 * Does the spinning drill cone shred/deflect an incoming light ballistic round?
 *
 * The cone is the front `±DRILL_DEFLECT_CONE_DEG` around `aimDir`. Heavy rounds
 * (grenades, mortars, anvils) are explicitly not deflectable — only light
 * ballistics — and each deflect costs a small torque chunk.
 */
export function drillDeflectsProjectile(opts: {
  aimX: number;
  aimY: number;
  /** Direction the projectile is travelling (points at the driller). */
  projVx: number;
  projVy: number;
  /** Light ballistics only; heavy arcing munitions punch straight through. */
  isLightBallistic: boolean;
  torque: number;
}): { deflect: boolean; torqueCost: number } {
  if (!opts.isLightBallistic) return { deflect: false, torqueCost: 0 };
  if (opts.torque < DRILL_DEFLECT_TORQUE_COST) return { deflect: false, torqueCost: 0 };

  const aimLen = Math.hypot(opts.aimX, opts.aimY);
  const projLen = Math.hypot(opts.projVx, opts.projVy);
  if (aimLen <= 1e-9 || projLen <= 1e-9) return { deflect: false, torqueCost: 0 };

  // The projectile must be arriving from within the front cone, i.e. its
  // *incoming* direction (-v) points roughly along aimDir.
  const cos =
    ((-opts.projVx / projLen) * opts.aimX + (-opts.projVy / projLen) * opts.aimY) /
    aimLen;
  const angleDeg =
    (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
  if (angleDeg > DRILL_DEFLECT_CONE_DEG) return { deflect: false, torqueCost: 0 };
  return { deflect: true, torqueCost: DRILL_DEFLECT_TORQUE_COST };
}
