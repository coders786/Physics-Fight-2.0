/**
 * Strict Fixed-Timestep Physics Accumulator (pure, deterministic, unit-testable).
 *
 * Why this exists
 * ---------------
 * Variable-delta simulation makes jump height, knockback distance and collision
 * accuracy drift with the display refresh rate: a 144Hz player jumps measurably
 * differently from a 60Hz one, and a single long frame (tab switch, GC pause,
 * shader compile hitch) can tunnel a fighter straight through a platform.
 *
 * This module decouples the *simulation* rate from the *render* rate:
 *   - Simulation always advances in exact `fixedDtSec` increments.
 *   - The render frame delta is clamped to `maxFrameDeltaSec` so a hitch can
 *     never request an unbounded number of catch-up substeps ("spiral of death").
 *   - `maxSubsteps` is a second, harder ceiling on catch-up work per frame.
 *   - The leftover accumulator is exposed as `alpha` in [0, 1) so the renderer
 *     can linearly interpolate transforms between the previous and current
 *     physics pose, which keeps motion smooth at any display Hz.
 *
 * The core maths lives in the side-effect free `advanceFixedTimestep()` so it can
 * be exercised directly by Node/Vitest without Phaser, a DOM, or a browser.
 */

/** Simulation step used by the battle scene: 90Hz fixed physics. */
export const FIXED_DT_SEC = 1 / 90;

/**
 * Hard clamp on a single incoming render frame delta, in seconds.
 * Anything above this (alt-tab, breakpoint, driver stall) is *discarded* rather
 * than simulated, which is what prevents the spiral of death.
 */
export const MAX_FRAME_DELTA_SEC = 0.05;

/** Maximum number of fixed substeps that may run inside one render frame. */
export const MAX_SUBSTEPS = 3;

/**
 * Display refresh rates that land inside this window (in seconds) are snapped to
 * the exact fixed step. Real 60/90/120/144Hz frames jitter by a few hundred
 * microseconds; without snapping, that jitter slowly walks the accumulator and
 * produces a periodic dropped/extra substep (visible as micro-stutter).
 */
export const SNAP_WINDOW_SEC = 0.0012;

export interface FixedTimestepConfig {
  /** Length of one simulation step, in seconds. */
  readonly fixedDtSec: number;
  /** Incoming render deltas larger than this are clamped down to it. */
  readonly maxFrameDeltaSec: number;
  /** Hard ceiling on substeps executed per render frame. */
  readonly maxSubsteps: number;
  /** Half-width of the refresh-rate snap window, in seconds. */
  readonly snapWindowSec: number;
}

export const DEFAULT_FIXED_TIMESTEP_CONFIG: Readonly<FixedTimestepConfig> =
  Object.freeze({
    fixedDtSec: FIXED_DT_SEC,
    maxFrameDeltaSec: MAX_FRAME_DELTA_SEC,
    maxSubsteps: MAX_SUBSTEPS,
    snapWindowSec: SNAP_WINDOW_SEC,
  });

export interface FixedTimestepState {
  /** Seconds of simulated time that have been banked but not yet consumed. */
  readonly accumulatorSec: number;
}

export interface FixedTimestepFrameResult {
  /** Updated banked time; feed this back in as the next call's `state`. */
  readonly accumulatorSec: number;
  /** How many fixed substeps the renderer must execute this frame (>= 0). */
  readonly steps: number;
  /**
   * Interpolation blend factor in [0, 1) for rendering transforms:
   * `visual = previousPose + (currentPose - previousPose) * alpha`.
   */
  readonly alpha: number;
  /** The frame delta actually used after clamping/snapping, in seconds. */
  readonly consumedDeltaSec: number;
  /** True when the raw delta exceeded `maxFrameDeltaSec` and was clamped. */
  readonly wasClamped: boolean;
  /**
   * True when the substep ceiling (not the accumulator) ended the loop, i.e. the
   * simulation intentionally fell behind and shed work to stay responsive.
   */
  readonly saturated: boolean;
}

/**
 * Snap a delta that is within `snapWindowSec` of an exact multiple of the fixed
 * step onto that multiple, absorbing refresh-rate jitter.
 */
export function snapDeltaToFixedStep(
  deltaSec: number,
  config: FixedTimestepConfig = DEFAULT_FIXED_TIMESTEP_CONFIG
): number {
  const dt = config.fixedDtSec;
  if (!(dt > 0) || !Number.isFinite(deltaSec) || deltaSec <= 0) return deltaSec;
  const steps = deltaSec / dt;
  const nearest = Math.round(steps);
  if (nearest >= 1 && Math.abs(steps - nearest) * dt <= config.snapWindowSec) {
    return nearest * dt;
  }
  return deltaSec;
}

/**
 * Pure single-frame advance of the fixed-timestep accumulator.
 *
 * @param state          Previous accumulator state.
 * @param rawFrameDeltaSec Elapsed wall-clock time of this render frame, in seconds.
 * @param config         Tuning; defaults to 90Hz / 0.05s clamp / 3 substeps.
 */
export function advanceFixedTimestep(
  state: FixedTimestepState,
  rawFrameDeltaSec: number,
  config: FixedTimestepConfig = DEFAULT_FIXED_TIMESTEP_CONFIG
): FixedTimestepFrameResult {
  const dt = config.fixedDtSec;

  // Degenerate configuration guard: never divide by zero, never hang.
  if (!(dt > 0) || !Number.isFinite(dt)) {
    return {
      accumulatorSec: 0,
      steps: 0,
      alpha: 0,
      consumedDeltaSec: 0,
      wasClamped: false,
      saturated: false,
    };
  }

  // Non-finite deltas (NaN from a paused clock, Infinity from a stalled tab)
  // are treated as "no time passed" rather than poisoning the accumulator.
  const raw = Number.isFinite(rawFrameDeltaSec) ? Math.max(0, rawFrameDeltaSec) : 0;

  const wasClamped = raw > config.maxFrameDeltaSec;
  const clamped = wasClamped ? config.maxFrameDeltaSec : raw;
  const consumedDeltaSec = snapDeltaToFixedStep(clamped, config);

  // The accumulator can never hold more than one frame's worth of debt, so a
  // sustained low-FPS period degrades gracefully instead of compounding.
  const maxAccumulator = dt * config.maxSubsteps;
  const before = Number.isFinite(state.accumulatorSec)
    ? Math.min(Math.max(0, state.accumulatorSec), maxAccumulator)
    : 0;

  // `demanded` is the uncapped total the frame asked us to simulate. It is
  // tracked separately from the capped accumulator because the cap is what
  // *prevents* the spiral of death: any demand above it is deliberately shed,
  // and `saturated` reports that shedding for telemetry.
  const demanded = before + consumedDeltaSec;
  let acc = Math.min(demanded, maxAccumulator);

  let steps = 0;
  // Half-microstep epsilon avoids floating-point dust leaving a substep un-run
  // when the accumulator is *exactly* at a step boundary.
  const epsilon = dt * 0.0005;
  while (acc + epsilon >= dt && steps < config.maxSubsteps) {
    acc -= dt;
    steps += 1;
  }
  if (acc < 0) acc = 0;

  // Saturated = more than one whole step of demanded simulation could not run.
  const saturated = demanded > steps * dt + dt + epsilon;

  return {
    accumulatorSec: acc,
    steps,
    alpha: Math.min(1, Math.max(0, acc / dt)),
    consumedDeltaSec,
    wasClamped,
    saturated,
  };
}

/**
 * Stateful convenience wrapper around {@link advanceFixedTimestep} for scenes
 * that prefer an object over threading state manually.
 */
export class FixedTimestepAccumulator {
  private accSec = 0;
  private readonly config: FixedTimestepConfig;
  /** Total substeps executed over the lifetime of this accumulator (telemetry). */
  public totalSteps = 0;
  /** How many frames had to shed substeps because of the ceiling (telemetry). */
  public saturatedFrames = 0;
  /** How many frames arrived with a delta over the clamp (telemetry). */
  public clampedFrames = 0;

  constructor(config: Partial<FixedTimestepConfig> = {}) {
    this.config = Object.freeze({
      ...DEFAULT_FIXED_TIMESTEP_CONFIG,
      ...config,
    });
  }

  get fixedDtSec(): number {
    return this.config.fixedDtSec;
  }

  get fixedDtMs(): number {
    return this.config.fixedDtSec * 1000;
  }

  get accumulatorSec(): number {
    return this.accSec;
  }

  get alpha(): number {
    return Math.min(1, Math.max(0, this.accSec / this.config.fixedDtSec));
  }

  /**
   * Advance by a frame delta expressed in **milliseconds** (Phaser's
   * `update(time, delta)` contract) and report how many fixed substeps to run.
   */
  advanceMs(rawDeltaMs: number): FixedTimestepFrameResult {
    const result = advanceFixedTimestep(
      { accumulatorSec: this.accSec },
      (Number.isFinite(rawDeltaMs) ? Math.max(0, rawDeltaMs) : 0) / 1000,
      this.config
    );
    this.accSec = result.accumulatorSec;
    this.totalSteps += result.steps;
    if (result.saturated) this.saturatedFrames += 1;
    if (result.wasClamped) this.clampedFrames += 1;
    return result;
  }

  /** Zero the banked time (round start, unpause, scene wake). */
  reset(): void {
    this.accSec = 0;
  }

  /** Full telemetry reset, including the lifetime counters. */
  resetAll(): void {
    this.reset();
    this.totalSteps = 0;
    this.saturatedFrames = 0;
    this.clampedFrames = 0;
  }
}

/** Linear interpolation helper used for sub-frame pose rendering. */
export function lerpPose(previous: number, current: number, alpha: number): number {
  if (!Number.isFinite(previous) || !Number.isFinite(current)) return current;
  const a = Math.min(1, Math.max(0, Number.isFinite(alpha) ? alpha : 0));
  return previous + (current - previous) * a;
}

/** Shortest-arc angle interpolation (radians) so spins never take the long way. */
export function lerpAngle(
  previous: number,
  current: number,
  alpha: number
): number {
  if (!Number.isFinite(previous) || !Number.isFinite(current)) return current;
  const twoPi = Math.PI * 2;
  let delta = (current - previous) % twoPi;
  if (delta > Math.PI) delta -= twoPi;
  if (delta < -Math.PI) delta += twoPi;
  const a = Math.min(1, Math.max(0, Number.isFinite(alpha) ? alpha : 0));
  return previous + delta * a;
}
