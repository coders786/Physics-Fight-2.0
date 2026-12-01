/**
 * Pillar 5 — Rigid-body `YEET` throwing, angular spin & ricochet physics.
 *
 * Turns `YEET` from a weak drop into an authentic kinetic weapon: velocity
 * inheritance, mass-dependent throw speed, end-over-end vs javelin spin,
 * true rigid-body ricochets with tangential spin coupling, KE-scaled impact
 * damage, empty-gun overdrive, owner grace, and a kinetic arming threshold.
 *
 * Pure and DOM-free; all speeds are px/s and all angular rates rad/s. Call sites
 * convert to Matter step units with `RigidBodyCore.pxPerSecToStep`.
 */

import type { WeaponId } from '../types';

/* -------------------------------------------------------------------------- */
/*  Per-weapon physical attributes                                             */
/* -------------------------------------------------------------------------- */

/**
 * Thrown mass per weapon, on the same scale as fighter archetype masses
 * (roster mean ≈ 1.08). `WeaponSpec` has no mass field, so the table lives here
 * rather than forcing a catalog migration.
 */
const WEAPON_MASS: Record<string, number> = {
  piano: 6.0, // JET GRAND PIANO
  hammer: 5.0, // 100-TON SQUEAKY MALLET
  gravity_bomb: 4.0, // SEISMIC ANVIL MORTAR
  aegis_shield: 3.2, // BASTION TOWER SHIELD
  blackhole: 2.8, // SINGULARITY CANNON
  gauntlet: 2.6, // TITAN PISTON GAUNTLET
  axe: 2.4, // EXECUTIONER BATTLE-AXE
  rocket: 2.2, // ACME STICKY ROCKET
  meteor_staff: 2.0, // SOLAR FLARE SCEPTER
  shotgun: 2.0, // DOOMSTICK SHOTGUN
  staff: 1.6, // PIXEL BO-STAFF
  mage_staff: 1.6, // ASTRAL MAGE STAFF
  magnet: 1.5, // ACME SUPER-MAGNET
  hammer_alt: 1.5,
  buzzsaw: 1.3, // NEON HECKSAW LAUNCHER
  spring_boxing: 1.2, // ACME EXTENDO-PUNCH
  lollipop: 0.9, // SWIRL-POP JUMBO LOLLIPOP
  pistol: 0.9, // PEACEMAKER SIX-SHOOTER
  smart_rifle: 0.9, // MK-14 TRACKER SMART-CARBINE
  minigun: 1.8, // GAU-8 VULCAN ROTARY GATLING
  shuriken: 0.5, // CYBER CHAKRA SAW
  cards: 0.3, // GAMBIT RAZOR DECK
};

/** Default thrown mass for anything not explicitly listed. */
export const DEFAULT_WEAPON_MASS = 1.0;

export function weaponThrowMass(weaponId: WeaponId | string): number {
  const m = WEAPON_MASS[weaponId];
  return m === undefined ? DEFAULT_WEAPON_MASS : m;
}

/**
 * How a thrown weapon rotates in flight.
 * - `spin`: axes/saws/hammers tumble end-over-end at a high rate.
 * - `javelin`: staffs/spears fly point-first with aerodynamic alignment torque.
 * - `tumble`: everything else, a modest unstable rotation.
 */
export type ThrowStyle = 'spin' | 'javelin' | 'tumble';

const THROW_STYLE: Record<string, ThrowStyle> = {
  axe: 'spin',
  hammer: 'spin',
  buzzsaw: 'spin',
  shuriken: 'spin',
  boomerang_blade: 'spin',
  gauntlet: 'spin',
  staff: 'javelin',
  mage_staff: 'javelin',
  meteor_staff: 'javelin',
  grapple: 'javelin',
  lollipop: 'javelin',
};

export function weaponThrowStyle(weaponId: WeaponId | string): ThrowStyle {
  return THROW_STYLE[weaponId] ?? 'tumble';
}

/* -------------------------------------------------------------------------- */
/*  Tunables                                                                   */
/* -------------------------------------------------------------------------- */

/** Reference throw speed; divided by `sqrt(mass)` so heavy weapons leave slower. */
export const BASE_THROW_SPEED_PX_S = 700;

/** Fraction of the thrower's own velocity inherited by the thrown weapon. */
export const THROW_VELOCITY_INHERITANCE = 0.45;

/** Throw speed clamp, so an ultra-light weapon can't leave the screen instantly. */
export const THROW_SPEED_MIN_PX_S = 240;
export const THROW_SPEED_MAX_PX_S = 900;

/** End-over-end spin rate for `spin` style, rad/s. */
export const SPIN_RATE_END_OVER_END = 16.5;
/** Modest unstable rotation for `tumble` style, rad/s. */
export const SPIN_RATE_TUMBLE = 7.5;
/** Javelin-style initial rate, rad/s (alignment torque does the real work). */
export const SPIN_RATE_JAVELIN = 2.2;

/**
 * Aerodynamic alignment torque gain for javelin throws: rotates the weapon toward
 * its velocity vector so it flies point-first.
 */
export const JAVELIN_ALIGN_GAIN = 9.0;

/** Owner-collision grace window, ms. Ends early if the weapon bounces. */
export const OWNER_GRACE_MS = 280;

/** Below this impact speed a thrown weapon is no longer lethal and settles. */
export const ARMED_KINETIC_PX_S = 190;

/** Empty-gun (0% charge) yeet overdrive velocity multiplier. */
export const EMPTY_YEET_BOOST = 1.35;

/** KE damage model. */
export const YEET_BASE_DAMAGE = 12;
export const YEET_MAX_SPEED_BONUS = 34;
export const YEET_KE_FACTOR = 0.021;

/** Restitution band for thrown-weapon ricochets. */
export const THROW_RESTITUTION_MIN = 0.45;
export const THROW_RESTITUTION_MAX = 0.7;

/* -------------------------------------------------------------------------- */
/*  Launch                                                                     */
/* -------------------------------------------------------------------------- */

export interface YeetLaunchInput {
  fighterVelXPxS: number;
  fighterVelYPxS: number;
  aimX: number;
  aimY: number;
  weaponId: WeaponId | string;
  /** True when the weapon was thrown at 0% remaining charge. */
  emptyGun: boolean;
}

export interface YeetLaunch {
  vx: number;
  vy: number;
  speedPxS: number;
  /** Initial angular velocity, rad/s. */
  omega: number;
  style: ThrowStyle;
  mass: number;
  emptyBoostApplied: boolean;
}

/**
 * `v_yeet = fighter.vel * 0.45 + aimDir * (baseThrowSpeed / sqrt(weaponMass))`
 * with `omega = sign(aimDir.x || 1) * spinRate`.
 *
 * Axes/saws/hammers spin end-over-end; staffs/spears throw javelin-style and get
 * aerodynamic alignment torque along velocity instead of a fast tumble.
 */
export function computeYeetLaunch(input: YeetLaunchInput): YeetLaunch {
  const mass = weaponThrowMass(input.weaponId);
  const style = weaponThrowStyle(input.weaponId);

  const len = Math.hypot(input.aimX, input.aimY);
  const ax = len > 1e-9 ? input.aimX / len : 1;
  const ay = len > 1e-9 ? input.aimY / len : 0;

  const boost = input.emptyGun ? EMPTY_YEET_BOOST : 1;
  const raw = (BASE_THROW_SPEED_PX_S / Math.sqrt(Math.max(0.05, mass))) * boost;
  const throwSpeed = Math.min(THROW_SPEED_MAX_PX_S, Math.max(THROW_SPEED_MIN_PX_S, raw));

  const vx = input.fighterVelXPxS * THROW_VELOCITY_INHERITANCE + ax * throwSpeed;
  const vy = input.fighterVelYPxS * THROW_VELOCITY_INHERITANCE + ay * throwSpeed;

  // `sign(aimDir.x || 1)` — a straight vertical throw still spins clockwise.
  const spinSign = Math.sign(ax) || 1;
  const rate =
    style === 'spin'
      ? SPIN_RATE_END_OVER_END
      : style === 'javelin'
        ? SPIN_RATE_JAVELIN
        : SPIN_RATE_TUMBLE;

  return {
    vx,
    vy,
    speedPxS: Math.hypot(vx, vy),
    omega: spinSign * rate,
    style,
    mass,
    emptyBoostApplied: boost !== 1,
  };
}

/**
 * Aerodynamic alignment torque for javelin-style throws: rotates the weapon
 * toward its velocity vector so it stays point-first. Returns a rad/s^2 torque.
 */
export function javelinAlignmentTorque(
  angleRad: number,
  vx: number,
  vy: number
): number {
  const speed = Math.hypot(vx, vy);
  if (speed <= 1e-6) return 0;
  const target = Math.atan2(vy, vx);
  // Shortest signed angular difference, wrapped to -PI..PI.
  let diff = target - angleRad;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff * JAVELIN_ALIGN_GAIN;
}

/* -------------------------------------------------------------------------- */
/*  Ricochet & tangential spin coupling                                        */
/* -------------------------------------------------------------------------- */

export interface ThrowRicochetInput {
  vx: number;
  vy: number;
  omega: number;
  normalX: number;
  normalY: number;
  /** 0 = perfectly smooth, 1 = very rough. Drives speed<->spin conversion. */
  surfaceRoughness?: number;
  restitution?: number;
  /** Radius of the thrown body, px — sets how spin maps to surface speed. */
  radiusPx?: number;
}

export interface ThrowRicochet {
  vx: number;
  vy: number;
  omega: number;
  /** True when the impact was energetic enough to count as a real ricochet. */
  bounced: boolean;
  impactSpeedPxS: number;
}

/** Tangential speed <-> spin coupling coefficient. */
const SPIN_COUPLING = 0.34;

/**
 * True rigid-body bounce off floors, walls and tilted platforms.
 *
 * Resolves the normal component with restitution (0.45–0.70) and couples the
 * tangential component with spin: a weapon skidding along the floor converts
 * horizontal speed into `omega`, and a back-spinning weapon kicking a wall
 * converts `omega` back into tangential speed. That coupling is what makes thrown
 * weapons visibly tumble, skitter and ricochet around cover.
 */
export function resolveThrowRicochet(input: ThrowRicochetInput): ThrowRicochet {
  const nLen = Math.hypot(input.normalX, input.normalY);
  if (nLen <= 1e-9) {
    return {
      vx: input.vx,
      vy: input.vy,
      omega: input.omega,
      bounced: false,
      impactSpeedPxS: Math.hypot(input.vx, input.vy),
    };
  }
  const nx = input.normalX / nLen;
  const ny = input.normalY / nLen;
  // Tangent is the normal rotated 90°.
  const tx = -ny;
  const ty = nx;

  const vn = input.vx * nx + input.vy * ny;
  const vt = input.vx * tx + input.vy * ty;
  const impactSpeed = Math.hypot(input.vx, input.vy);

  // Only a body actually moving into the surface bounces.
  if (vn >= 0) {
    return {
      vx: input.vx,
      vy: input.vy,
      omega: input.omega,
      bounced: false,
      impactSpeedPxS: impactSpeed,
    };
  }

  const e = Math.min(
    THROW_RESTITUTION_MAX,
    Math.max(
      THROW_RESTITUTION_MIN,
      input.restitution === undefined ? 0.55 : input.restitution
    )
  );
  const rough = Math.min(1, Math.max(0, input.surfaceRoughness ?? 0.5));
  const radius = Math.max(4, input.radiusPx ?? 19);

  // Surface speed of the contact point relative to the ground: tangential
  // velocity plus the contribution from spin.
  const contactSpeed = vt + input.omega * radius;

  // Friction impulse opposes relative contact motion, converting some of it into
  // spin (or taking spin out and adding tangential speed).
  const frictionImpulse = -contactSpeed * rough * SPIN_COUPLING;
  const newVt = vt + frictionImpulse;
  // Spin change from the same impulse, scaled by radius (I ~ m r^2 for a rod-ish
  // body, so omega changes by impulse / r).
  const newOmega = input.omega + (frictionImpulse * rough) / radius;

  const newVn = -vn * e;
  return {
    vx: nx * newVn + tx * newVt,
    vy: ny * newVn + ty * newVt,
    omega: newOmega,
    bounced: true,
    impactSpeedPxS: impactSpeed,
  };
}

/* -------------------------------------------------------------------------- */
/*  Kinetic impact scaling                                                     */
/* -------------------------------------------------------------------------- */

export interface YeetImpactInput {
  /** Relative closing speed at impact, px/s. */
  relSpeedPxS: number;
  weaponId: WeaponId | string;
  /** Override mass for exotic thrown bodies (pianos, anvils spawned by weapons). */
  massOverride?: number;
}

export interface YeetImpact {
  damage: number;
  /** Knockback magnitude to apply, px/s. */
  knockbackPxS: number;
  /** True while above the arming threshold — lethal. */
  armed: boolean;
  /** True when the empty-gun bonus impact callout applies. */
  kineticSmash: boolean;
}

/**
 * `damage = baseYeetDmg + clamp(0, maxSpeedBonus, |vRel| * weaponMass * factor)`
 *
 * Rewards high-speed dash-throws (`E` → `Q`) and heavy anvil/piano/mallet throws
 * alike: light weapons need speed, heavy weapons need less of it.
 */
export function computeYeetImpact(input: YeetImpactInput): YeetImpact {
  const mass =
    input.massOverride === undefined
      ? weaponThrowMass(input.weaponId)
      : Math.max(0.05, input.massOverride);
  const speed = Number.isFinite(input.relSpeedPxS)
    ? Math.max(0, input.relSpeedPxS)
    : 0;

  const armed = speed > ARMED_KINETIC_PX_S;
  const rawBonus = speed * mass * YEET_KE_FACTOR;
  const bonus = Math.min(YEET_MAX_SPEED_BONUS, Math.max(0, rawBonus));
  const damage = armed ? Math.round(YEET_BASE_DAMAGE + bonus) : 0;

  return {
    damage,
    // Knockback scales with momentum, not just damage, so a piano shove reads.
    knockbackPxS: armed ? Math.min(760, speed * 0.42 + mass * 34) : 0,
    armed,
    kineticSmash: armed && speed > 620,
  };
}

/* -------------------------------------------------------------------------- */
/*  Owner grace & settling                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Whether a thrown weapon may currently hurt its own owner.
 *
 * The grace window ends on whichever comes first: a bounce, or `OWNER_GRACE_MS`
 * elapsing. Until then the thrower is immune so a point-blank yeet never
 * self-damages.
 */
export function ownerMayBeHit(opts: {
  msSinceThrow: number;
  hasBounced: boolean;
}): boolean {
  if (opts.hasBounced) return true;
  return opts.msSinceThrow >= OWNER_GRACE_MS;
}

/**
 * Sleep-damping applied once a thrown weapon drops below the armed threshold, so
 * it settles smoothly into a pickable drop instead of buzzing on the platform.
 * Returns the velocity/omega retention factors for one tick.
 */
export function settleDamping(speedPxS: number): {
  settle: boolean;
  velocityRetention: number;
  omegaRetention: number;
} {
  if (speedPxS > ARMED_KINETIC_PX_S) {
    return { settle: false, velocityRetention: 1, omegaRetention: 1 };
  }
  // Progressive damping: the slower it goes, the harder it is bled off, which
  // avoids an audible "stop" while still guaranteeing convergence.
  const t = Math.min(1, speedPxS / Math.max(1, ARMED_KINETIC_PX_S));
  return {
    settle: true,
    velocityRetention: 0.62 + 0.28 * t,
    omegaRetention: 0.55 + 0.3 * t,
  };
}
