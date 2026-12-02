/**
 * Pillar 5 — interactive biome physics elements: pure state machines.
 *
 * Every element the brief specifies is modelled here as a deterministic,
 * allocation-free function of `(state, dt)`, with the spec numbers as named
 * constants. `ArenaBuilder` owns the Matter bodies and sprites; this module owns
 * the *rules*, which is what makes them unit-testable in Node without a scene, a
 * canvas or a physics world.
 *
 * Audit note that shaped this file: `seesaws`, `bumpers`, `springPads` and
 * `pendulums` were already declared on `BuiltArena` and consumed by
 * `querySupportAt`, `isSolidAt`, `damageAtRadius` and the update loop — but nothing
 * in the codebase ever pushed into them. Four of the six elements the brief asks
 * for were dead plumbing, not tuned-but-present. The breakable glass/deck machinery
 * (`GlassPanel`, `DestructiblePlatform`) genuinely exists and only needed its
 * timers corrected.
 */

/* -------------------------------------------------------------------------- */
/*  Shared                                                                     */
/* -------------------------------------------------------------------------- */

/** Gravity used by the torque model, matching `DEFAULT_PHYSICS_TUNING.gravityY`. */
export const STAGE_GRAVITY = 1.04;

export function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

/* -------------------------------------------------------------------------- */
/*  Zero-G containment pockets                                                 */
/* -------------------------------------------------------------------------- */

/** Inside a pocket gravity is scaled to 0.38x. */
export const ZERO_G_GRAVITY_SCALE = 0.38;

/** Extra air-jumps granted while inside a pocket. */
export const ZERO_G_BONUS_AIR_JUMPS = 1;

/** Weapons inside a pocket float: their ballistic gravity is scaled by this. */
export const ZERO_G_WEAPON_GRAVITY_SCALE = 0.38;

export interface ZeroGPocket {
  x: number;
  y: number;
  /** Circumradius of the hexagonal field, px. */
  radius: number;
}

/**
 * Is a point inside a hexagonal containment field?
 *
 * Modelled as a circle of the field's circumradius: a regular hexagon's inradius is
 * `r * cos(30deg) = 0.866r`, so a circle test is the slightly generous reading and
 * never rejects a fighter who is visually inside the glow. Exact hexagon rejection
 * would make the boundary feel arbitrary against a soft-edged translucent field.
 */
export function insideZeroGPocket(p: ZeroGPocket, x: number, y: number): boolean {
  const dx = x - p.x;
  const dy = y - p.y;
  return dx * dx + dy * dy <= p.radius * p.radius;
}

/**
 * Gravity multiplier at a point given the pocket set.
 *
 * Returns 1 outside every pocket. Overlapping pockets do not stack below the floor
 * — two fields overlapping must not produce 0.14x gravity and a fighter who never
 * comes back down.
 */
export function gravityScaleAt(pockets: ZeroGPocket[], x: number, y: number): number {
  for (const p of pockets) {
    if (insideZeroGPocket(p, x, y)) return ZERO_G_GRAVITY_SCALE;
  }
  return 1;
}

/* -------------------------------------------------------------------------- */
/*  Magma geysers / thermal updrafts                                           */
/* -------------------------------------------------------------------------- */

/**
 * Telegraph duration before eruption, seconds.
 *
 * The vent rumbles, glows gold and pushes rising warning bubbles for this long.
 * Long enough to read and react to at 60fps, short enough to stay a threat.
 */
export const GEYSER_TELEGRAPH_S = 1.4;

/** Eruption duration, seconds. */
export const GEYSER_ERUPTION_S = 0.9;

/** Cooldown between eruptions, seconds. */
export const GEYSER_COOLDOWN_S = 4.2;

/** Upward launch speed applied to a fighter caught in the column, px/s. */
export const GEYSER_LAUNCH_PX_S = 1180;

/** Weaker lift for weapons and debris so they do not out-fly the fighters. */
export const GEYSER_DEBRIS_LAUNCH_PX_S = 820;

/** Column half-width, px. */
export const GEYSER_COLUMN_HALF_WIDTH_PX = 78;

/** Column height above the vent, px. */
export const GEYSER_COLUMN_HEIGHT_PX = 520;

export type GeyserPhase = 'dormant' | 'telegraph' | 'erupting';

export interface GeyserState {
  phase: GeyserPhase;
  /** Seconds elapsed in the current phase. */
  elapsedS: number;
  /** Deterministic per-vent offset so a row of geysers does not pulse in unison. */
  seedS: number;
}

export function initialGeyser(seedS = 0): GeyserState {
  return { phase: 'dormant', elapsedS: 0, seedS };
}

/**
 * Advance a geyser.
 *
 * Strictly a three-phase cycle — dormant -> telegraph -> erupting -> dormant — with
 * no randomness in the *timing*, because an eruption a player cannot predict from
 * the telegraph is not a hazard, it is a coin flip. The previous implementation was
 * removed entirely for being invisible ("Zero invisible air currents/geysers");
 * this one is loud for a full 1.4s before it does anything.
 */
export function stepGeyser(state: GeyserState, dtS: number): GeyserState {
  const dt = Math.max(0, Number.isFinite(dtS) ? dtS : 0);
  const elapsed = state.elapsedS + dt;
  switch (state.phase) {
    case 'dormant':
      if (elapsed >= GEYSER_COOLDOWN_S) {
        return { ...state, phase: 'telegraph', elapsedS: 0 };
      }
      return { ...state, elapsedS: elapsed };
    case 'telegraph':
      if (elapsed >= GEYSER_TELEGRAPH_S) {
        return { ...state, phase: 'erupting', elapsedS: 0 };
      }
      return { ...state, elapsedS: elapsed };
    case 'erupting':
      if (elapsed >= GEYSER_ERUPTION_S) {
        return { ...state, phase: 'dormant', elapsedS: 0 };
      }
      return { ...state, elapsedS: elapsed };
    default:
      return { ...state, elapsedS: 0 };
  }
}

/** 0..1 telegraph progress, for driving the rumble/glow/bubble warning. */
export function geyserTelegraphProgress(state: GeyserState): number {
  return state.phase === 'telegraph' ? clamp(state.elapsedS / GEYSER_TELEGRAPH_S, 0, 1) : 0;
}

export interface GeyserVolume {
  x: number;
  y: number;
  halfWidthPx: number;
  heightPx: number;
}

/** The dangerous column volume while erupting, or null when it is safe. */
export function geyserColumn(state: GeyserState, ventX: number, ventY: number): GeyserVolume | null {
  if (state.phase !== 'erupting') return null;
  return {
    x: ventX,
    y: ventY,
    halfWidthPx: GEYSER_COLUMN_HALF_WIDTH_PX,
    heightPx: GEYSER_COLUMN_HEIGHT_PX,
  };
}

/** Is a point inside an erupting column? */
export function insideGeyserColumn(vol: GeyserVolume, x: number, y: number): boolean {
  return (
    Math.abs(x - vol.x) <= vol.halfWidthPx &&
    y <= vol.y &&
    y >= vol.y - vol.heightPx
  );
}

/* -------------------------------------------------------------------------- */
/*  Tilting physics seesaw bridges                                             */
/* -------------------------------------------------------------------------- */

/** Tilt clamp, ±22 degrees in radians. */
export const SEESAW_MAX_TILT_RAD = (22 * Math.PI) / 180;

/** Angular spring stiffness pulling the plank back to level when unoccupied. */
export const SEESAW_SPRING_STIFFNESS = 26;

/** Angular damping, so the plank settles instead of ringing forever. */
export const SEESAW_DAMPING = 5.4;

/** Maximum angular velocity, rad/s, to keep the plank readable and non-tunnelling. */
export const SEESAW_MAX_ANGULAR_VEL = 3.4;

/**
 * Torque per unit of `r_x * mass`, i.e. the global scale on `tau = r_x * m * g`.
 *
 * Calibrated against the spring, not chosen freely: at equilibrium the tilt is
 * `torque / SEESAW_SPRING_STIFFNESS`, so this constant sets how heavy a load at how
 * long an arm saturates the +/-22 degree stop. At 0.01 a 4.0-mass anvil standing at
 * the end of a 240px arm produces `240 * 4 * 1.04 * 0.01 = 9.98` torque, i.e.
 * `9.98 / 26 = 0.384 rad` — exactly the clamp. A normal 1.08-mass fighter at 200px
 * gets about 5 degrees, which is a readable lean without feeling like ice.
 *
 * The previous 0.0016 was roughly 6x too weak: the same anvil tilted only 3.5
 * degrees, so the plank never visibly responded to weight and the element read as
 * decoration rather than physics.
 */
export const SEESAW_TORQUE_SCALE = 0.01;

/**
 * Torque from one load standing on the plank: `tau = r_x * mass * g`.
 *
 * `r_x` is the signed horizontal offset from the pivot, so a fighter on the left
 * drives the plank one way and a fighter on the right the other; two equal fighters
 * at equal offsets cancel exactly, which is the whole point of a seesaw.
 */
export function seesawTorque(opts: {
  offsetX: number;
  mass: number;
  gravity?: number;
}): number {
  const g = opts.gravity ?? STAGE_GRAVITY;
  const r = Number.isFinite(opts.offsetX) ? opts.offsetX : 0;
  const m = Math.max(0, Number.isFinite(opts.mass) ? opts.mass : 0);
  return r * m * g * SEESAW_TORQUE_SCALE;
}

export interface SeesawState {
  /** Current tilt, radians, clamped to ±SEESAW_MAX_TILT_RAD. */
  angle: number;
  /** Angular velocity, rad/s. */
  omega: number;
}

export function initialSeesaw(): SeesawState {
  return { angle: 0, omega: 0 };
}

/**
 * Advance a seesaw by one step.
 *
 * Semi-implicit Euler: torque (from the loads) plus a centring spring plus damping
 * update `omega` first, then `omega` updates `angle`. Integrating velocity before
 * position is what keeps the spring stable at a 90Hz physics step without needing a
 * tiny timestep — explicit Euler would overshoot and ring at this stiffness.
 *
 * The spring only meaningfully centres the plank when it is unoccupied, because a
 * standing load's torque dominates it; that is the specified behaviour ("spring
 * centering when unoccupied") and it falls out of the relative magnitudes rather
 * than needing a special case.
 */
export function stepSeesaw(
  state: SeesawState,
  opts: { torque: number; dtS: number; occupied: boolean }
): SeesawState {
  const dt = clamp(Number.isFinite(opts.dtS) ? opts.dtS : 0, 0, 1 / 20);
  const torque = Number.isFinite(opts.torque) ? opts.torque : 0;

  const spring = -SEESAW_SPRING_STIFFNESS * state.angle;
  const damp = -SEESAW_DAMPING * state.omega;
  let omega = state.omega + (torque + spring + damp) * dt;
  omega = clamp(omega, -SEESAW_MAX_ANGULAR_VEL, SEESAW_MAX_ANGULAR_VEL);

  let angle = state.angle + omega * dt;
  if (angle > SEESAW_MAX_TILT_RAD) {
    angle = SEESAW_MAX_TILT_RAD;
    omega = Math.min(0, omega); // kill inward velocity at the stop
  } else if (angle < -SEESAW_MAX_TILT_RAD) {
    angle = -SEESAW_MAX_TILT_RAD;
    omega = Math.max(0, omega);
  }
  return { angle, omega };
}

/**
 * Footing bias: the tangential acceleration a fighter feels standing on a tilted
 * plank, px/s^2. Sign follows the tilt, so a fighter must actively walk uphill.
 */
export function seesawFootingBias(angle: number, gravity = STAGE_GRAVITY): number {
  return Math.sin(clamp(angle, -SEESAW_MAX_TILT_RAD, SEESAW_MAX_TILT_RAD)) * gravity * 420;
}

/* -------------------------------------------------------------------------- */
/*  Breakable glass / cracked slag bridges                                     */
/* -------------------------------------------------------------------------- */

/** Heavy impacts or explosions required to shatter. */
export const BREAKABLE_HEAVY_HITS = 3;

/** Ground slams required to shatter (a slam counts as 1.5 heavy hits). */
export const BREAKABLE_GROUND_SLAMS = 2;

/** Reform telegraph before the bridge comes back, seconds. */
export const BREAKABLE_REFORM_TELEGRAPH_S = 2;

/** Total time from shatter to fully regenerated, seconds. */
export const BREAKABLE_REGENERATE_S = 11;

/**
 * The shipped code used 6.5s (destructible decks) and 6.8s (glass panels) with a
 * 1.4s telegraph window. Both are corrected here; these constants are the single
 * source of truth `ArenaBuilder` now reads.
 */
export const BREAKABLE_REBUILD_MS = BREAKABLE_REGENERATE_S * 1000;
export const BREAKABLE_TELEGRAPH_MS = BREAKABLE_REFORM_TELEGRAPH_S * 1000;

export type BreakablePhase = 'intact' | 'shattered' | 'reforming';

export interface BreakableState {
  phase: BreakablePhase;
  /** Accumulated heavy-hit damage; slams contribute 1.5. */
  hits: number;
  /** Milliseconds since shattering. */
  elapsedMs: number;
}

export function initialBreakable(): BreakableState {
  return { phase: 'intact', hits: 0, elapsedMs: 0 };
}

/**
 * Register an impact. Returns the new state, shattering when the threshold is met.
 *
 * `groundSlam` contributes 1.5 hits so that exactly 2 slams (3.0) shatter a bridge
 * tuned for 3 heavy hits, matching both numbers in the spec with one accumulator.
 */
export function hitBreakable(state: BreakableState, opts: { groundSlam?: boolean } = {}): BreakableState {
  if (state.phase !== 'intact') return state;
  const hits = state.hits + (opts.groundSlam ? BREAKABLE_HEAVY_HITS / BREAKABLE_GROUND_SLAMS : 1);
  if (hits >= BREAKABLE_HEAVY_HITS) {
    return { phase: 'shattered', hits, elapsedMs: 0 };
  }
  return { ...state, hits };
}

/** Advance a shattered bridge through its reform telegraph to regeneration. */
export function stepBreakable(state: BreakableState, dtMs: number): BreakableState {
  if (state.phase === 'intact') return state;
  const dt = Math.max(0, Number.isFinite(dtMs) ? dtMs : 0);
  const elapsed = state.elapsedMs + dt;
  if (elapsed >= BREAKABLE_REBUILD_MS) {
    return { phase: 'intact', hits: 0, elapsedMs: 0 };
  }
  const phase: BreakablePhase =
    elapsed >= BREAKABLE_REBUILD_MS - BREAKABLE_TELEGRAPH_MS ? 'reforming' : 'shattered';
  return { ...state, phase, elapsedMs: elapsed };
}

/** 0..1 progress through the reform telegraph, for the hologram/magma fill-in. */
export function breakableReformProgress(state: BreakableState): number {
  if (state.phase !== 'reforming') return 0;
  const windowMs = BREAKABLE_TELEGRAPH_MS;
  const into = state.elapsedMs - (BREAKABLE_REBUILD_MS - windowMs);
  return clamp(into / Math.max(1, windowMs), 0, 1);
}

/* -------------------------------------------------------------------------- */
/*  Kinetic bumper pads / astral rune jump pads                                */
/* -------------------------------------------------------------------------- */

/** Squash-and-rebound spring animation duration, ms. */
export const BUMPER_SQUASH_MS = 140;

/** Launch speed imparted to a fighter, px/s. */
export const BUMPER_LAUNCH_PX_S = 1020;

/** Yeeted weapons keep a little less, so a pad cannot out-throw a fighter. */
export const BUMPER_WEAPON_LAUNCH_PX_S = 900;

/** Peak squash on the pad sprite (scaleX / scaleY). */
export const BUMPER_SQUASH_X = 1.26;
export const BUMPER_SQUASH_Y = 0.62;

export interface BumperPadState {
  /** Milliseconds since the pad was last triggered; >= BUMPER_SQUASH_MS means idle. */
  sinceTriggerMs: number;
  /** Pad facing, radians. 0 = straight up, +/-PI/2 = sideways. */
  angle: number;
}

export function initialBumperPad(angle = 0): BumperPadState {
  return { sinceTriggerMs: BUMPER_SQUASH_MS, angle };
}

export function triggerBumperPad(state: BumperPadState): BumperPadState {
  return { ...state, sinceTriggerMs: 0 };
}

export function stepBumperPad(state: BumperPadState, dtMs: number): BumperPadState {
  const dt = Math.max(0, Number.isFinite(dtMs) ? dtMs : 0);
  return { ...state, sinceTriggerMs: state.sinceTriggerMs + dt };
}

/**
 * Squash-and-rebound scale for the pad sprite.
 *
 * A raised cosine over `BUMPER_SQUASH_MS`: snaps to peak squash on contact and
 * eases back to rest, so the pad visibly *loads* and *releases* instead of popping
 * between two states. Returns exactly 1 once the animation is over.
 */
export function bumperSquash(state: BumperPadState): { x: number; y: number } {
  if (state.sinceTriggerMs >= BUMPER_SQUASH_MS) return { x: 1, y: 1 };
  const t = clamp(state.sinceTriggerMs / BUMPER_SQUASH_MS, 0, 1);
  // A full cosine period gives the 0 -> 1 -> 0 envelope a squash-and-rebound needs:
  // peak compression at the midpoint, back to rest at t = 1. Using a half period
  // (`1 - cos(pi*t)`) would ramp monotonically to peak and hold there, so the pad
  // would squash on contact and never spring back.
  const env = (1 - Math.cos(2 * Math.PI * t)) * 0.5;
  return {
    x: 1 + (BUMPER_SQUASH_X - 1) * env,
    y: 1 - (1 - BUMPER_SQUASH_Y) * env,
  };
}

/**
 * Launch velocity from a pad, along its facing.
 *
 * `preserve` blends the incoming velocity in so a fast dash off a pad keeps some of
 * its momentum instead of being reset to a canned vector.
 */
export function bumperLaunchVelocity(
  state: BumperPadState,
  opts: { incomingVx?: number; incomingVy?: number; isWeapon?: boolean; preserve?: number } = {}
): { vx: number; vy: number } {
  const speed = opts.isWeapon ? BUMPER_WEAPON_LAUNCH_PX_S : BUMPER_LAUNCH_PX_S;
  const a = state.angle;
  const dirX = Math.sin(a);
  const dirY = -Math.cos(a);
  const k = clamp(opts.preserve ?? 0.25, 0, 1);
  return {
    vx: dirX * speed + (opts.incomingVx ?? 0) * k,
    vy: dirY * speed + (opts.incomingVy ?? 0) * k,
  };
}

/**
 * Sample the readable dotted trajectory arc the pad previews.
 *
 * Pure ballistic integration at a fixed sample step with no drag, because the arc is
 * a *preview*: it must match what the fighter will approximately do, and it must be
 * cheap enough to redraw every frame from a pooled buffer.
 */
export function bumperTrajectoryArc(
  state: BumperPadState,
  opts: { originX: number; originY: number; samples?: number; stepS?: number }
): { x: number; y: number }[] {
  const samples = Math.max(2, Math.floor(opts.samples ?? 14));
  const step = Math.max(1 / 240, opts.stepS ?? 0.075);
  const v = bumperLaunchVelocity(state);
  const g = STAGE_GRAVITY * 42 * 60 * step; // px per step^2, matching the engine's px/m
  const out: { x: number; y: number }[] = [];
  let x = opts.originX;
  let y = opts.originY;
  let vy = v.vy;
  for (let i = 0; i < samples; i++) {
    x += v.vx * step;
    vy += g;
    y += vy * step;
    out.push({ x, y });
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  Swinging chain-suspended anvil platforms                                   */
/* -------------------------------------------------------------------------- */

/** Chain segment count drawn between the anchor and the girder. */
export const CHAIN_SEGMENTS = 7;

/** Sway clamp, radians (~14 degrees) — beyond this the girder stops being landable. */
export const CHAIN_MAX_SWAY_RAD = (14 * Math.PI) / 180;

/** Pendulum stiffness and damping for the sway spring. */
export const CHAIN_STIFFNESS = 9.5;
export const CHAIN_DAMPING = 1.7;

/** Sway impulse from a landing, per unit of impact speed (px/s). */
export const CHAIN_LAND_IMPULSE = 0.0011;

/** Sway impulse from a blast, per unit of blast radius (px). */
export const CHAIN_BLAST_IMPULSE = 0.0042;

export interface ChainPlatformState {
  /** Sway angle from vertical, radians. */
  angle: number;
  omega: number;
}

export function initialChainPlatform(): ChainPlatformState {
  return { angle: 0, omega: 0 };
}

/** Signed sway impulse from an event at a horizontal offset from the anchor. */
export function chainImpulse(opts: {
  kind: 'land' | 'dash' | 'blast';
  offsetX: number;
  speedPxS?: number;
  blastRadiusPx?: number;
}): number {
  const sign = Math.sign(opts.offsetX) || 1;
  switch (opts.kind) {
    case 'land':
      return sign * CHAIN_LAND_IMPULSE * Math.max(0, opts.speedPxS ?? 0) * 0.06;
    case 'dash':
      return sign * CHAIN_LAND_IMPULSE * 46;
    case 'blast':
      return sign * CHAIN_BLAST_IMPULSE * Math.max(0, opts.blastRadiusPx ?? 0) * 0.35;
    default:
      return 0;
  }
}

/** Advance the sway spring. Same semi-implicit Euler as the seesaw. */
export function stepChainPlatform(state: ChainPlatformState, dtS: number): ChainPlatformState {
  const dt = clamp(Number.isFinite(dtS) ? dtS : 0, 0, 1 / 20);
  const accel = -CHAIN_STIFFNESS * state.angle - CHAIN_DAMPING * state.omega;
  const omega = clamp(state.omega + accel * dt, -6, 6);
  let angle = state.angle + omega * dt;
  if (angle > CHAIN_MAX_SWAY_RAD) {
    angle = CHAIN_MAX_SWAY_RAD;
    return { angle, omega: Math.min(0, omega) };
  }
  if (angle < -CHAIN_MAX_SWAY_RAD) {
    angle = -CHAIN_MAX_SWAY_RAD;
    return { angle, omega: Math.max(0, omega) };
  }
  return { angle, omega };
}

/**
 * Moving-platform momentum transferred to a rider: the girder's tangential
 * velocity at the rider's offset from the anchor, px/s.
 */
export function chainRiderVelocity(
  state: ChainPlatformState,
  opts: { anchorX: number; anchorY: number; riderX: number; chainLengthPx: number }
): { vx: number; vy: number } {
  const dx = opts.riderX - opts.anchorX;
  // Tangential direction of a pendulum at this angle, scaled by omega * r.
  const r = Math.max(1, opts.chainLengthPx);
  const v = state.omega * r;
  return { vx: v * Math.cos(state.angle), vy: v * Math.sin(state.angle) * 0.35 };
}

/** Evenly spaced chain link positions, for the visible segmented anchor chain. */
export function chainLinkPositions(opts: {
  anchorX: number;
  anchorY: number;
  angle: number;
  lengthPx: number;
  segments?: number;
}): { x: number; y: number }[] {
  const n = Math.max(2, Math.floor(opts.segments ?? CHAIN_SEGMENTS));
  const out: { x: number; y: number }[] = [];
  const ca = Math.sin(opts.angle);
  const cb = Math.cos(opts.angle);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push({
      x: opts.anchorX + ca * opts.lengthPx * t,
      y: opts.anchorY + cb * opts.lengthPx * t,
    });
  }
  return out;
}
