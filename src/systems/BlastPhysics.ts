/**
 * Pillar 8 — Radial blast shockwaves, explosive falloff & dynamic debris.
 *
 * One deterministic radial impulse solver shared by every explosive in the game
 * (bazookas, cluster bananas, TNT, meteors, heavy slams) instead of each weapon
 * hand-rolling its own falloff. Also covers blast coupling into loose bodies and
 * the pooled debris budget.
 *
 * Pure and DOM-free; distances px, speeds px/s.
 */

/* -------------------------------------------------------------------------- */
/*  Radial impulse solver                                                      */
/* -------------------------------------------------------------------------- */

/** Falloff exponent: inverse-linear-ish with a slightly steeper tail. */
export const BLAST_FALLOFF_EXPONENT = 1.35;

/**
 * Upward lift bias added to the radial direction before normalising, so
 * explosions pop grounded targets off the floor instead of grinding them
 * sideways into platform friction. Screen-space: -y is up.
 */
export const BLAST_LIFT_BIAS_Y = -0.25;

/** Shielding toward the blast reduces knockback and damage by this fraction. */
export const BLAST_SHIELD_REDUCTION = 0.65;

/** What a blast can push. */
export type BlastTargetKind =
  | 'fighter'
  | 'droppedWeapon'
  | 'grenade'
  | 'debris';

export interface BlastTarget {
  x: number;
  y: number;
  mass: number;
  kind: BlastTargetKind;
  /** True when resting on the ground (enables the lift bias). */
  grounded?: boolean;
  /** True when the target's shield faces the blast centre. */
  shieldTowardBlast?: boolean;
}

export interface BlastImpulse {
  /** False when out of radius — nothing is applied. */
  affected: boolean;
  /** Unit impulse direction (already includes the lift bias). */
  dirX: number;
  dirY: number;
  /** 0..1 smooth falloff at this distance. */
  falloff: number;
  distancePx: number;
  /** Velocity delta to apply, px/s, after mass and shield scaling. */
  vx: number;
  vy: number;
  /** Damage multiplier at this distance (0..1), after shield reduction. */
  damageRatio: number;
}

export interface BlastInput {
  blastX: number;
  blastY: number;
  blastRadius: number;
  /** Impulse speed at the centre, px/s, before mass scaling. */
  strengthPxS: number;
  target: BlastTarget;
  /** Reference mass for the mass divisor (roster mean on the new scale). */
  referenceMass?: number;
}

/**
 * Single deterministic radial solver.
 *
 * - `d` is blast centre → body centre; targets beyond `blastRadius` are skipped
 *   entirely (no impulse, no damage).
 * - `falloff = (1 - d/R)^1.35`, smooth and monotonic.
 * - `dir = normalize(bodyPos - blastCenter + (0, -0.25))` when grounded, giving
 *   the upward pop; airborne targets take the pure radial direction so a mid-air
 *   blast doesn't mysteriously lift them further.
 * - Shielding toward the blast cuts knockback and damage by 65%.
 * - Loose dropped weapons, live grenades and debris are pushed by the same solver,
 *   so an explosion scatters weapons across the arena.
 */
export function computeBlastImpulse(input: BlastInput): BlastImpulse {
  const miss: BlastImpulse = {
    affected: false,
    dirX: 0,
    dirY: 0,
    falloff: 0,
    distancePx: Infinity,
    vx: 0,
    vy: 0,
    damageRatio: 0,
  };

  const R = Number.isFinite(input.blastRadius) ? Math.max(0, input.blastRadius) : 0;
  if (R <= 0) return miss;

  const dx = input.target.x - input.blastX;
  const dy = input.target.y - input.blastY;
  const d = Math.hypot(dx, dy);
  if (d > R) return { ...miss, distancePx: d };

  const t = 1 - d / R;
  const falloff = Math.pow(Math.max(0, t), BLAST_FALLOFF_EXPONENT);

  // Lift bias only for grounded targets; airborne bodies take the pure radial dir.
  const biasY = input.target.grounded ? BLAST_LIFT_BIAS_Y : 0;
  let dirX = dx;
  let dirY = dy + biasY;
  const dirLen = Math.hypot(dirX, dirY);
  if (dirLen <= 1e-9) {
    // Dead centre: push straight up deterministically rather than returning a
    // zero vector that would leave the target untouched by a direct hit.
    dirX = 0;
    dirY = -1;
  } else {
    dirX /= dirLen;
    dirY /= dirLen;
  }

  const shielded = input.target.shieldTowardBlast === true;
  const shieldMult = shielded ? 1 - BLAST_SHIELD_REDUCTION : 1;

  // Momentum-conserving mass scaling: light targets fly further. Debris and
  // dropped weapons use their own mass directly.
  const ref = input.referenceMass ?? 1.08;
  const mass = Number.isFinite(input.target.mass)
    ? Math.max(0.05, input.target.mass)
    : ref;
  const massScale = Math.min(1.6, Math.max(0.4, ref / mass));

  const speed =
    Number.isFinite(input.strengthPxS) ? Math.max(0, input.strengthPxS) : 0;
  const impulse = speed * falloff * massScale * shieldMult;

  return {
    affected: true,
    dirX,
    dirY,
    falloff,
    distancePx: d,
    vx: dirX * impulse,
    vy: dirY * impulse,
    damageRatio: falloff * shieldMult,
  };
}

/**
 * Convenience pass over a list of targets, skipping anything outside the radius.
 * Returned in the same order as the input for deterministic tests.
 */
export function computeBlastField(
  input: Omit<BlastInput, 'target'>,
  targets: BlastTarget[]
): BlastImpulse[] {
  return targets.map((target) => computeBlastImpulse({ ...input, target }));
}

/* -------------------------------------------------------------------------- */
/*  Pooled dynamic debris                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Hard cap on simultaneously live pooled debris bodies. Above this the pool
 * recycles the oldest particle, so heavy combat stays physically alive without
 * dropping FPS.
 */
export const DEBRIS_POOL_CAP = 48;

/** Brass casings ejected per firearm shot. */
export const BRASS_CASINGS_PER_SHOT = 1;

export type DebrisKind = 'brass' | 'wood' | 'metal' | 'spark';

export interface DebrisSpawn {
  kind: DebrisKind;
  vx: number;
  vy: number;
  omega: number;
  lifetimeMs: number;
  restitution: number;
  /** px; drives floor bounce and pool cost. */
  sizePx: number;
}

/**
 * Eject a spent brass casing out of a firearm with spin and floor bounce.
 *
 * `sideX` is the ejection side (usually the opposite of the aim direction). The
 * casing leaves with an upward-ish arc so it visibly tumbles and skitters.
 */
export function ejectBrassCasing(opts: {
  sideX: number;
  shooterVyPxS?: number;
  spinSign?: number;
}): DebrisSpawn {
  const side = Math.sign(opts.sideX) || 1;
  const inherit = opts.shooterVyPxS ?? 0;
  return {
    kind: 'brass',
    // Fixed ejection speed: no RNG in the physics layer, so replays and tests
    // stay deterministic. Per-casing variation is the renderer's job.
    vx: side * 95,
    vy: -165 + inherit * 0.25,
    omega: (opts.spinSign ?? side) * 13.5,
    lifetimeMs: 1500,
    restitution: 0.42,
    sizePx: 5,
  };
}

/** Shattered wood/metal chips from a destroyed platform or prop. */
export function spawnDebrisChips(
  kind: 'wood' | 'metal',
  count: number,
  burstSpeedPxS: number
): DebrisSpawn[] {
  const n = Math.max(0, Math.min(DEBRIS_POOL_CAP, Math.round(count)));
  const out: DebrisSpawn[] = [];
  for (let i = 0; i < n; i++) {
    // Deterministic even spread around the burst rather than RNG, so tests and
    // replays stay reproducible.
    const a = (i / Math.max(1, n)) * Math.PI * 2;
    const speed = burstSpeedPxS * (0.55 + 0.45 * ((i % 3) / 2));
    out.push({
      kind,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed - burstSpeedPxS * 0.35,
      omega: ((i % 2) * 2 - 1) * (7 + (i % 4) * 2.5),
      lifetimeMs: kind === 'metal' ? 1250 : 900,
      restitution: kind === 'metal' ? 0.5 : 0.28,
      sizePx: kind === 'metal' ? 6 : 8,
    });
  }
  return out;
}

/**
 * Pool admission: when the cap is reached the oldest live debris is recycled.
 * Returns the index to evict, or -1 when there is room.
 */
export function debrisEvictionIndex(
  liveCount: number,
  cap: number = DEBRIS_POOL_CAP
): number {
  if (liveCount < cap) return -1;
  return 0; // ring-buffer style: oldest slot
}
