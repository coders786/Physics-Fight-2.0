/**
 * Pillar 9 — Real `LAUNCHED!! K.O.!!` ragdoll trajectory, and weapon-pickup
 * hazard interaction.
 *
 * The reported defect: a lethal blow popped `LAUNCHED!! K.O.!!` and exploded the
 * defeated fighter **in place on the floor**, so the "LAUNCHED" callout was a lie
 * — nothing was launched. This module is the dedicated `KO_LAUNCHING` state
 * machine that makes the launch real before the K.O. burst is allowed to fire.
 *
 * Pure and DOM-free; speeds px/s, angular rates rad/s, times ms.
 */

/* -------------------------------------------------------------------------- */
/*  KO launch                                                                  */
/* -------------------------------------------------------------------------- */

/** Guaranteed minimum launch speed along the lethal hit vector, px/s. */
export const KO_MIN_LAUNCH_PX_S = 680;

/** Upward bias applied to the lethal hit vector (screen-space, -y is up). */
export const KO_LAUNCH_UPWARD_BIAS = -0.35;

/** Rapid ragdoll spin, rad/s (sign alternates per fighter slot). */
export const KO_RAGDOLL_OMEGA = 14;

/** `KO_LAUNCHING` phase duration bounds, ms. */
export const KO_LAUNCH_MIN_MS = 650;
export const KO_LAUNCH_MAX_MS = 1100;

/**
 * High-energy bounce threshold, px/s. Wall/floor impacts above this count toward
 * the dramatic-finisher bounce budget; softer taps do not.
 */
export const KO_BOUNCE_ENERGY_PX_S = 330;

/** Bounces required before the finisher pop is allowed. */
export const KO_FINISHER_BOUNCES = 2;

/** Friction retention while launched — brakes are off so the body really flies. */
export const KO_LAUNCH_FRICTION_RETENTION = 1.0;

export interface KoLaunchInput {
  /** Lethal hit direction (need not be normalised). */
  hitVecX: number;
  hitVecY: number;
  /** Actual launch speed the killing blow would have produced, px/s. */
  incomingSpeedPxS: number;
  /** Fighter slot, used to deterministically pick the ragdoll spin sign. */
  slot: number;
}

export interface KoLaunch {
  vx: number;
  vy: number;
  speedPxS: number;
  omega: number;
  /** Friction multiplier to apply while launched. */
  frictionRetention: number;
  /** Duration of the `KO_LAUNCHING` phase, ms. */
  phaseMs: number;
  /** True when the guaranteed minimum impulse had to be applied. */
  boostedToMinimum: boolean;
}

/**
 * On `hp <= 0`, guarantee a real launch: at least `KO_MIN_LAUNCH_PX_S` along the
 * lethal hit vector biased upward, friction brakes disabled, and rapid ragdoll
 * spin enabled.
 */
export function computeKoLaunch(input: KoLaunchInput): KoLaunch {
  const incoming = Number.isFinite(input.incomingSpeedPxS)
    ? Math.max(0, input.incomingSpeedPxS)
    : 0;

  // Normalise the lethal hit vector, then add the upward bias as a screen-space
  // offset so even a perfectly flat horizontal kill pops the body off the floor
  // instead of grinding it along the ground.
  let dx: number;
  let dy: number;
  const rawLen = Math.hypot(input.hitVecX, input.hitVecY);
  if (rawLen <= 1e-9) {
    dx = 0;
    dy = -1;
  } else {
    dx = input.hitVecX / rawLen;
    dy = input.hitVecY / rawLen + KO_LAUNCH_UPWARD_BIAS;
  }
  const len = Math.hypot(dx, dy);
  if (len > 1e-9) {
    dx /= len;
    dy /= len;
  }

  const boosted = incoming < KO_MIN_LAUNCH_PX_S;
  const speed = Math.max(KO_MIN_LAUNCH_PX_S, incoming);

  // Spin sign alternates by slot so two simultaneous KOs don't mirror each other.
  const spinSign = (Math.round(input.slot) % 2 === 0 ? 1 : -1) || 1;

  // Longer phase when the body is travelling faster: it needs the time to cross
  // the arena and bounce.
  const t = Math.min(1, (speed - KO_MIN_LAUNCH_PX_S) / 900);
  const phaseMs = Math.round(
    KO_LAUNCH_MIN_MS + t * (KO_LAUNCH_MAX_MS - KO_LAUNCH_MIN_MS)
  );

  return {
    vx: dx * speed,
    vy: dy * speed,
    speedPxS: speed,
    omega: spinSign * KO_RAGDOLL_OMEGA,
    frictionRetention: KO_LAUNCH_FRICTION_RETENTION,
    phaseMs,
    boostedToMinimum: boosted,
  };
}

/** Mutable state carried through the `KO_LAUNCHING` phase. */
export interface KoLaunchState {
  phase: 'idle' | 'launching' | 'finished';
  remainingMs: number;
  bounces: number;
  crossedBlastZone: boolean;
}

export function initialKoState(): KoLaunchState {
  return { phase: 'idle', remainingMs: 0, bounces: 0, crossedBlastZone: false };
}

export interface KoBounceInput {
  /** Impact speed normal to the surface, px/s. */
  normalSpeedPxS: number;
}

/**
 * Register a wall/floor/ceiling ricochet during the launch. Only high-energy
 * impacts count toward the finisher budget, so a body gently scraping a ledge
 * doesn't shortcut the dramatic exit.
 */
export function registerKoBounce(
  state: KoLaunchState,
  input: KoBounceInput
): KoLaunchState {
  if (state.phase !== 'launching') return state;
  const speed = Number.isFinite(input.normalSpeedPxS)
    ? Math.abs(input.normalSpeedPxS)
    : 0;
  if (speed < KO_BOUNCE_ENERGY_PX_S) return state;
  return { ...state, bounces: state.bounces + 1 };
}

export interface KoFinish {
  /** True when the clean `K.O.!!` burst may fire and the point be awarded. */
  finish: boolean;
  reason: 'timeout' | 'blast-zone' | 'bounces' | 'in-flight';
}

/**
 * The launch ends — and only then may `K.O.!!` pop — when the body crosses an
 * outer Blast Zone boundary, completes `KO_FINISHER_BOUNCES` high-energy bounces,
 * or the phase timer runs out.
 */
export function resolveKoFinish(
  state: KoLaunchState,
  dtMs: number
): { state: KoLaunchState; finish: KoFinish } {
  if (state.phase !== 'launching') {
    return { state, finish: { finish: false, reason: 'in-flight' } };
  }

  if (state.crossedBlastZone) {
    return {
      state: { ...state, phase: 'finished', remainingMs: 0 },
      finish: { finish: true, reason: 'blast-zone' },
    };
  }
  if (state.bounces >= KO_FINISHER_BOUNCES) {
    return {
      state: { ...state, phase: 'finished', remainingMs: 0 },
      finish: { finish: true, reason: 'bounces' },
    };
  }

  const remaining = state.remainingMs - (Number.isFinite(dtMs) ? Math.max(0, dtMs) : 0);
  if (remaining <= 0) {
    return {
      state: { ...state, phase: 'finished', remainingMs: 0 },
      finish: { finish: true, reason: 'timeout' },
    };
  }
  return {
    state: { ...state, remainingMs: remaining },
    finish: { finish: false, reason: 'in-flight' },
  };
}

/** Begin the launch phase from a freshly computed `KoLaunch`. */
export function beginKoLaunch(launch: KoLaunch): KoLaunchState {
  return {
    phase: 'launching',
    remainingMs: launch.phaseMs,
    bounces: 0,
    crossedBlastZone: false,
  };
}

/**
 * Blast-zone test: has the launched body left the playable arena bounds?
 * Margin lets the body visibly exit before the explosion, rather than popping
 * exactly on the boundary line.
 */
export function crossedBlastZone(opts: {
  x: number;
  y: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  marginPx?: number;
}): boolean {
  const m = opts.marginPx ?? 120;
  return (
    opts.x < opts.minX - m ||
    opts.x > opts.maxX + m ||
    opts.y < opts.minY - m ||
    opts.y > opts.maxY + m
  );
}

/* -------------------------------------------------------------------------- */
/*  Weapon pickups over lava / hazards                                         */
/* -------------------------------------------------------------------------- */

export type HazardKind = 'lava' | 'acid' | 'void' | 'none';

/**
 * Micro-bounce speed below which a settled weapon is considered at rest on a
 * platform, so it enters its sleeping state cleanly instead of buzzing.
 */
export const PICKUP_SETTLE_SPEED_PX_S = 26;

export interface PickupHazardInput {
  pickupY: number;
  pickupX: number;
  /** Surface Y of the hazard at this x, or null where there is none. */
  hazardSurfaceY: number | null;
  hazardKind: HazardKind;
  speedPxS: number;
  restingOnPlatform: boolean;
}

export interface PickupHazardResult {
  /** True when the pickup should be destroyed with a fiery splash/vaporize burst. */
  vaporize: boolean;
  /** True when the spawner should cycle a fresh drop elsewhere. */
  respawnElsewhere: boolean;
  /** True when the pickup should be pinned into its clean sleeping state. */
  sleepCleanly: boolean;
  /** Particle burst flavour for the destroy effect. */
  burst: 'fiery-splash' | 'vaporize' | 'none';
}

/**
 * Weapon pickups must be resolved against **both** platforms and hazards.
 *
 * Settled weapons on a platform enter a sleeping state with zero micro-bounce;
 * weapons that reach magma/lava/acid/void ignite with a fiery splash or vaporize
 * burst and cleanly hand off to the arena weapon spawner to cycle a fresh drop
 * elsewhere (fixing the reported hovering/buzzing pickups over lava).
 */
export function resolvePickupHazard(input: PickupHazardInput): PickupHazardResult {
  const none: PickupHazardResult = {
    vaporize: false,
    respawnElsewhere: false,
    sleepCleanly: false,
    burst: 'none',
  };

  // Hazard test first: a pickup sinking into lava is destroyed regardless of
  // whether a platform is also nearby.
  if (input.hazardKind !== 'none' && Number.isFinite(input.hazardSurfaceY as number)) {
    const surfaceY = input.hazardSurfaceY as number;
    if (input.pickupY >= surfaceY) {
      const fiery = input.hazardKind === 'lava' || input.hazardKind === 'acid';
      return {
        vaporize: true,
        respawnElsewhere: true,
        sleepCleanly: false,
        burst: fiery ? 'fiery-splash' : 'vaporize',
      };
    }
  }

  // Resting on a platform and slow enough: sleep cleanly, zero micro-bounce.
  if (input.restingOnPlatform && input.speedPxS <= PICKUP_SETTLE_SPEED_PX_S) {
    return { ...none, sleepCleanly: true };
  }

  return none;
}
