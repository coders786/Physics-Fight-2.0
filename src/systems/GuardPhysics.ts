/**
 * Pillar 6 — `PERFECT PARRY!!`, `AEGIS SHIELD` and `AEGIS ROLL!` physics.
 *
 * Fixes two reported defects:
 *  - **Phantom `AEGIS ROLL!` in empty air.** Guard rewards were granted on shield
 *    activation alone. Here every reward is gated on an *active* threat actually
 *    intersecting the shield arc, so empty-space popups are impossible by
 *    construction.
 *  - **Parried attacker still landing a counter-hit ~0.7s later.** A timed parry
 *    now inflicts a real guard-broken stagger on the attacker plus a strong
 *    outward impulse, so the defender reliably wins frame advantage.
 *
 * Pure and DOM-free; speeds are px/s.
 */

/* -------------------------------------------------------------------------- */
/*  Shield arc geometry                                                        */
/* -------------------------------------------------------------------------- */

/** What can legitimately trigger a guard reward. */
export type ThreatKind = 'projectile' | 'melee' | 'explosion' | 'thrown';

export interface ShieldThreat {
  kind: ThreatKind;
  x: number;
  y: number;
  /** False for spent/expired hitboxes — never awards a reward. */
  active: boolean;
}

/** Sustained Directional Aegis guards a front arc of ~210° (half-angle 105°). */
export const SHIELD_HALF_ANGLE_DEG = 105;

/**
 * A threat further away than this has not intersected anything yet, so it cannot
 * award a guard reward. Sized to the largest active hitbox reach in the game.
 */
export const SHIELD_THREAT_RANGE_PX = 190;

/** Blast radii are large, so explosions are tested at a wider range. */
export const SHIELD_THREAT_RANGE_EXPLOSION_PX = 340;

export interface GuardAwardInput {
  fighterX: number;
  fighterY: number;
  /** Unit vector the shield is facing. */
  shieldNormalX: number;
  shieldNormalY: number;
  /** `null` when nothing is threatening the fighter this frame. */
  threat: ShieldThreat | null;
  halfAngleDeg?: number;
  /** Override the proximity test range. */
  rangePx?: number;
}

export interface GuardAward {
  award: boolean;
  /** Why the reward was refused — surfaced in tests so regressions are legible. */
  reason:
    | 'awarded'
    | 'no-threat'
    | 'inactive-threat'
    | 'outside-arc'
    | 'out-of-range';
  /** Signed angle from the shield normal to the threat, degrees. */
  angleDeg: number;
  distancePx: number;
}

/**
 * Strict shield-arc intersection test:
 * `dot(toThreat, shieldNormal) > cos(shieldHalfAngle)` **and** the threat is
 * active **and** it is within reach.
 *
 * This is the whole phantom-trigger fix: with no threat, or an inactive one, or
 * one behind the fighter, or one across the arena, nothing is awarded.
 */
export function shouldAwardGuardReward(input: GuardAwardInput): GuardAward {
  const half = input.halfAngleDeg ?? SHIELD_HALF_ANGLE_DEG;
  const empty: GuardAward = {
    award: false,
    reason: 'no-threat',
    angleDeg: 180,
    distancePx: Infinity,
  };
  if (!input.threat) return empty;
  if (!input.threat.active) {
    return { ...empty, reason: 'inactive-threat' };
  }

  const dx = input.threat.x - input.fighterX;
  const dy = input.threat.y - input.fighterY;
  const dist = Math.hypot(dx, dy);
  const range =
    input.rangePx ??
    (input.threat.kind === 'explosion'
      ? SHIELD_THREAT_RANGE_EXPLOSION_PX
      : SHIELD_THREAT_RANGE_PX);
  if (dist > range) {
    return { ...empty, reason: 'out-of-range', distancePx: dist };
  }

  const nLen = Math.hypot(input.shieldNormalX, input.shieldNormalY);
  if (nLen <= 1e-9 || dist <= 1e-9) {
    return { ...empty, reason: 'outside-arc', distancePx: dist };
  }
  const nx = input.shieldNormalX / nLen;
  const ny = input.shieldNormalY / nLen;
  const cos = (dx * nx + dy * ny) / dist;
  const angleDeg =
    (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;

  // cos(halfAngle) comparison, expressed via the angle for readable diagnostics.
  if (angleDeg > half) {
    return { award: false, reason: 'outside-arc', angleDeg, distancePx: dist };
  }
  return { award: true, reason: 'awarded', angleDeg, distancePx: dist };
}

/* -------------------------------------------------------------------------- */
/*  Perfect parry timing                                                       */
/* -------------------------------------------------------------------------- */

/** A timed parry is the first 130ms of shield activation. */
export const PARRY_WINDOW_MS = 130;

/** Crisp hitstop on a successful perfect parry. */
export const PARRY_HITSTOP_MS = 75;

/** Guard-broken stagger inflicted on a parried melee attacker. */
export const GUARD_BREAK_STAGGER_MS = 600;

/** Outward impulse band applied to a parried attacker, px/s. */
export const PARRY_PUSHBACK_MIN_PX_S = 420;
export const PARRY_PUSHBACK_MAX_PX_S = 560;

/** Reflected projectile speed multiplier. */
export const PARRY_REFLECT_SPEED_MULT = 1.35;

/** How strongly a reflected projectile is biased back toward its attacker. */
export const PARRY_REFLECT_ATTACKER_BIAS = 0.28;

/** Lifetime granted to a reflected projectile, ms. */
export const PARRY_REFLECT_LIFETIME_MS = 2600;

/** Shield-hold knockback slide: fraction of the hit impulse kept, along tangent. */
export const SHIELD_SLIDE_IMPULSE_RATIO = 0.45;

export function isPerfectParry(msSinceShieldActivation: number): boolean {
  if (!Number.isFinite(msSinceShieldActivation)) return false;
  return (
    msSinceShieldActivation >= 0 && msSinceShieldActivation <= PARRY_WINDOW_MS
  );
}

/* -------------------------------------------------------------------------- */
/*  Projectile reflection                                                      */
/* -------------------------------------------------------------------------- */

export interface ReflectInput {
  vx: number;
  vy: number;
  /** Shield/surface normal at the reflection point. */
  normalX: number;
  normalY: number;
  /** When true, bias the mirror vector slightly back toward the attacker. */
  biasTowardAttacker?: boolean;
  attackerX?: number;
  attackerY?: number;
  reflectX?: number;
  reflectY?: number;
  speedMult?: number;
}

export interface ReflectResult {
  vx: number;
  vy: number;
  speedPxS: number;
  /** Lifetime to grant the reflected round. */
  lifetimeMs: number;
}

/**
 * Mirror reflection `R = V - 2 * dot(V, N) * N` at `1.35x` speed, optionally
 * biased slightly toward the attacker so an aimed parry feels like a counter-shot
 * rather than a random deflection. Owner flip and lifetime refresh are the call
 * site's job; the refreshed lifetime is returned here.
 */
export function reflectProjectile(input: ReflectInput): ReflectResult {
  const nLen = Math.hypot(input.normalX, input.normalY);
  if (nLen <= 1e-9) {
    return {
      vx: -input.vx,
      vy: -input.vy,
      speedPxS: Math.hypot(input.vx, input.vy),
      lifetimeMs: PARRY_REFLECT_LIFETIME_MS,
    };
  }
  const nx = input.normalX / nLen;
  const ny = input.normalY / nLen;
  const dot = input.vx * nx + input.vy * ny;
  let rx = input.vx - 2 * dot * nx;
  let ry = input.vy - 2 * dot * ny;

  const mult = input.speedMult ?? PARRY_REFLECT_SPEED_MULT;
  rx *= mult;
  ry *= mult;

  if (
    input.biasTowardAttacker &&
    input.attackerX !== undefined &&
    input.attackerY !== undefined &&
    input.reflectX !== undefined &&
    input.reflectY !== undefined
  ) {
    const bx = input.attackerX - input.reflectX;
    const by = input.attackerY - input.reflectY;
    const bLen = Math.hypot(bx, by);
    const rLen = Math.hypot(rx, ry);
    if (bLen > 1e-9 && rLen > 1e-9) {
      const bias = Math.min(1, Math.max(0, PARRY_REFLECT_ATTACKER_BIAS));
      // Blend the *directions*, then restore the reflected speed. Blending the
      // vectors directly would shorten the result whenever the two directions
      // diverge, quietly cancelling the 1.35x speed guarantee.
      const mixX = (rx / rLen) * (1 - bias) + (bx / bLen) * bias;
      const mixY = (ry / rLen) * (1 - bias) + (by / bLen) * bias;
      const mixLen = Math.hypot(mixX, mixY);
      if (mixLen > 1e-9) {
        rx = (mixX / mixLen) * rLen;
        ry = (mixY / mixLen) * rLen;
      }
    }
  }

  return {
    vx: rx,
    vy: ry,
    speedPxS: Math.hypot(rx, ry),
    lifetimeMs: PARRY_REFLECT_LIFETIME_MS,
  };
}

/* -------------------------------------------------------------------------- */
/*  Melee / body-slam parry                                                    */
/* -------------------------------------------------------------------------- */

export interface ParryMeleeInput {
  defenderX: number;
  defenderY: number;
  attackerX: number;
  attackerY: number;
  /**
   * Incoming attack momentum (`weaponMass * swingSpeed`), used to place the
   * pushback inside the 420–560 px/s band: heavier swings get shoved harder.
   */
  attackMomentum?: number;
}

export interface ParryMeleeResult {
  /** Unit vector pointing away from the defender. */
  dirX: number;
  dirY: number;
  pushbackPxS: number;
  staggerMs: number;
  /** Attacker cannot attack for the stagger duration. */
  canAttack: boolean;
}

/**
 * Strong outward impulse pushback away from the defender plus a 0.60s
 * guard-broken stagger, so the defender reliably wins the frame-advantage
 * exchange instead of being counter-hit 0.7s later.
 */
export function resolveParryMelee(input: ParryMeleeInput): ParryMeleeResult {
  let dx = input.attackerX - input.defenderX;
  let dy = input.attackerY - input.defenderY;
  const len = Math.hypot(dx, dy);
  if (len <= 1e-9) {
    // Coincident: pick a deterministic outward axis rather than producing a
    // zero-length push that would leave the attacker glued to the defender.
    dx = 1;
    dy = 0;
  } else {
    dx /= len;
    dy /= len;
  }

  // Heavier incoming momentum -> harder shove, clamped inside the spec band.
  const p = Number.isFinite(input.attackMomentum)
    ? Math.max(0, input.attackMomentum as number)
    : 0;
  const t = Math.min(1, p / 900);
  const pushback =
    PARRY_PUSHBACK_MIN_PX_S + t * (PARRY_PUSHBACK_MAX_PX_S - PARRY_PUSHBACK_MIN_PX_S);

  return {
    dirX: dx,
    dirY: dy,
    pushbackPxS: pushback,
    staggerMs: GUARD_BREAK_STAGGER_MS,
    canAttack: false,
  };
}

/* -------------------------------------------------------------------------- */
/*  Yeeted-weapon parry: deflect or catch                                      */
/* -------------------------------------------------------------------------- */

export type YeetParryOutcome = 'deflect' | 'catch' | 'none';

/**
 * A parried thrown weapon either deflects cleanly back toward the thrower, or is
 * caught mid-air when the defender is pressing Fire/Interact during the parry.
 */
export function resolveYeetParry(opts: {
  parrying: boolean;
  fireOrInteractPressed: boolean;
  threatActive: boolean;
}): YeetParryOutcome {
  if (!opts.parrying || !opts.threatActive) return 'none';
  return opts.fireOrInteractPressed ? 'catch' : 'deflect';
}

/**
 * Deflect a thrown weapon straight back at its owner, preserving most of its
 * energy so the counter-throw stays threatening.
 */
export function deflectThrownWeapon(opts: {
  vx: number;
  vy: number;
  ownerX: number;
  ownerY: number;
  weaponX: number;
  weaponY: number;
  retention?: number;
}): { vx: number; vy: number } {
  const retain = Math.min(1.2, Math.max(0.2, opts.retention ?? 0.92));
  let dx = opts.ownerX - opts.weaponX;
  let dy = opts.ownerY - opts.weaponY;
  const len = Math.hypot(dx, dy);
  if (len <= 1e-9) {
    // No usable direction back to the owner: mirror the incoming velocity.
    return { vx: -opts.vx * retain, vy: -opts.vy * retain };
  }
  dx /= len;
  dy /= len;
  const speed = Math.hypot(opts.vx, opts.vy) * retain;
  return { vx: dx * speed, vy: dy * speed };
}

/* -------------------------------------------------------------------------- */
/*  Shield hold: energy cost & knockback slide                                 */
/* -------------------------------------------------------------------------- */

export interface ShieldBlockInput {
  /** Incoming hit impulse, px/s (already mass-scaled by the caller). */
  impulseX: number;
  impulseY: number;
  /** Shield facing normal. */
  shieldNormalX: number;
  shieldNormalY: number;
  /** Current shield energy, 0..max. */
  shieldEnergy: number;
  /** Energy cost per unit of absorbed impulse. */
  energyCostPerImpulse?: number;
  grounded?: boolean;
}

export interface ShieldBlockResult {
  blocked: boolean;
  /** Slide velocity applied to the defender, px/s (along the surface tangent). */
  slideX: number;
  slideY: number;
  energySpent: number;
  /** True when the block emptied the shield (guard break follows). */
  brokeShield: boolean;
  /** Fraction of the incoming impulse that leaked through as damage. */
  leakRatio: number;
}

/** Energy cost per px/s of absorbed impulse. */
export const SHIELD_ENERGY_PER_IMPULSE = 0.055;

/** Grounded defenders brace and slide less. */
export const SHIELD_GROUND_SLIDE_RETENTION = 0.55;

/**
 * Holding `AEGIS SHIELD` blocks incoming hits at the cost of shield energy and
 * applies a realistic knockback slide — `0.45x` the hit impulse along the surface
 * tangent — plus physical deflection of glancing shots, instead of locking the
 * fighter rigidly like an immovable brick wall.
 */
export function resolveShieldBlock(input: ShieldBlockInput): ShieldBlockResult {
  const nLen = Math.hypot(input.shieldNormalX, input.shieldNormalY);
  const impulse = Math.hypot(input.impulseX, input.impulseY);

  if (input.shieldEnergy <= 0 || nLen <= 1e-9 || impulse <= 1e-9) {
    return {
      blocked: false,
      slideX: 0,
      slideY: 0,
      energySpent: 0,
      brokeShield: input.shieldEnergy <= 0,
      leakRatio: 1,
    };
  }

  const nx = input.shieldNormalX / nLen;
  const ny = input.shieldNormalY / nLen;
  // Tangent: slide happens *along* the shield face, not through it.
  const tx = -ny;
  const ty = nx;
  const tangential = input.impulseX * tx + input.impulseY * ty;

  const costPer = input.energyCostPerImpulse ?? SHIELD_ENERGY_PER_IMPULSE;
  const energySpent = Math.min(input.shieldEnergy, impulse * costPer);
  const blocked = energySpent >= impulse * costPer - 1e-6;
  const leakRatio = blocked ? 0 : 1 - energySpent / (impulse * costPer);

  // Keep the full impulse magnitude's tangential component, scaled by the spec's
  // 0.45 slide ratio; a partially-absorbed block slides proportionally less.
  const slideMag = Math.abs(tangential) * SHIELD_SLIDE_IMPULSE_RATIO * (1 - leakRatio);
  const slideSign = Math.sign(tangential) || 1;
  const retention = input.grounded ? SHIELD_GROUND_SLIDE_RETENTION : 1;

  return {
    blocked,
    slideX: tx * slideSign * slideMag * retention,
    slideY: ty * slideSign * slideMag * retention,
    energySpent,
    brokeShield: input.shieldEnergy - energySpent <= 0.5,
    leakRatio,
  };
}
