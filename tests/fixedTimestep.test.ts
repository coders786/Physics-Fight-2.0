import { describe, expect, it } from 'vitest';
import {
  advanceFixedTimestep,
  DEFAULT_FIXED_TIMESTEP_CONFIG,
  FIXED_DT_SEC,
  FixedTimestepAccumulator,
  lerpAngle,
  lerpPose,
  MAX_FRAME_DELTA_SEC,
  MAX_SUBSTEPS,
  snapDeltaToFixedStep,
} from '../src/systems/FixedTimestep';

const DT_MS = FIXED_DT_SEC * 1000;

describe('fixed timestep constants', () => {
  it('runs the simulation at 90Hz', () => {
    expect(FIXED_DT_SEC).toBeCloseTo(1 / 90, 12);
    expect(DT_MS).toBeCloseTo(1000 / 90, 9);
  });

  it('clamps a single frame delta to 0.05s', () => {
    expect(MAX_FRAME_DELTA_SEC).toBe(0.05);
  });

  it('caps catch-up substeps', () => {
    expect(MAX_SUBSTEPS).toBe(3);
    expect(DEFAULT_FIXED_TIMESTEP_CONFIG.maxSubsteps).toBe(3);
  });
});

describe('advanceFixedTimestep clamping', () => {
  it('discards frame time beyond the 0.05s clamp instead of simulating it', () => {
    const result = advanceFixedTimestep({ accumulatorSec: 0 }, 5.0);
    expect(result.wasClamped).toBe(true);
    // 0.05s of banked time can only fund 3 substeps (0.0333s) — the ceiling.
    expect(result.consumedDeltaSec).toBeCloseTo(MAX_FRAME_DELTA_SEC, 12);
    expect(result.steps).toBe(MAX_SUBSTEPS);
    expect(result.saturated).toBe(true);
  });

  it('never exceeds the substep ceiling no matter how large the delta', () => {
    for (const delta of [0.05, 0.1, 0.5, 1, 10, 1000, Number.MAX_SAFE_INTEGER]) {
      const result = advanceFixedTimestep({ accumulatorSec: 0 }, delta);
      expect(result.steps).toBeLessThanOrEqual(MAX_SUBSTEPS);
    }
  });

  it('cannot spiral: sustained 1 FPS never grows the accumulator without bound', () => {
    const clock = new FixedTimestepAccumulator();
    let maxAcc = 0;
    for (let i = 0; i < 600; i++) {
      clock.advanceMs(1000); // 1 frame per second for 10 minutes
      maxAcc = Math.max(maxAcc, clock.accumulatorSec);
    }
    expect(maxAcc).toBeLessThanOrEqual(DT_MS * MAX_SUBSTEPS * 0.001 + 1e-9);
    // Every frame shed work rather than compounding debt.
    expect(clock.saturatedFrames).toBe(600);
    expect(clock.clampedFrames).toBe(600);
  });

  it('treats NaN and negative deltas as no elapsed time', () => {
    expect(advanceFixedTimestep({ accumulatorSec: 0 }, NaN).steps).toBe(0);
    expect(advanceFixedTimestep({ accumulatorSec: 0 }, -50).steps).toBe(0);
    expect(advanceFixedTimestep({ accumulatorSec: NaN }, 0).accumulatorSec).toBe(0);
  });

  it('bounds a pre-existing accumulator that is already over budget', () => {
    const result = advanceFixedTimestep({ accumulatorSec: 999 }, 0);
    expect(result.steps).toBe(MAX_SUBSTEPS);
    expect(result.accumulatorSec).toBeLessThanOrEqual(FIXED_DT_SEC * MAX_SUBSTEPS);
  });
});

describe('refresh-rate snapping', () => {
  it('snaps a jittery 90Hz frame onto the exact fixed step', () => {
    const nominal = DT_MS;
    for (const jitter of [-0.9, -0.4, 0, 0.4, 0.9]) {
      const snapped = snapDeltaToFixedStep((nominal + jitter) / 1000);
      expect(snapped).toBeCloseTo(FIXED_DT_SEC, 12);
    }
  });

  it('leaves a genuinely off-nominal delta alone', () => {
    const snapped = snapDeltaToFixedStep((DT_MS + 4) / 1000);
    expect(Math.abs(snapped - FIXED_DT_SEC)).toBeGreaterThan(0.001);
  });
});

describe('simulation rate is refresh-rate independent', () => {
  const simulate = (frameDeltaMs: number, frames: number) => {
    const clock = new FixedTimestepAccumulator();
    for (let i = 0; i < frames; i++) clock.advanceMs(frameDeltaMs);
    return clock;
  };

  it('runs the same number of 90Hz steps in one second at 60Hz, 90Hz, 120Hz and 144Hz', () => {
    const rates: [number, number][] = [
      [1000 / 60, 60],
      [1000 / 90, 90],
      [1000 / 120, 120],
      [1000 / 144, 144],
    ];
    const stepCounts = rates.map(([delta, frames]) => simulate(delta, frames).totalSteps);

    // One second of wall clock must fund exactly 90 fixed steps at every rate,
    // otherwise jump height and knockback distance would differ per display.
    for (const count of stepCounts) {
      expect(count).toBe(90);
    }
    expect(new Set(stepCounts).size).toBe(1);
  });

  it('keeps total simulated time within one substep of wall clock over 10s at 60Hz', () => {
    const clock = simulate(1000 / 60, 600);
    const simulatedSec = clock.totalSteps * FIXED_DT_SEC;
    expect(Math.abs(simulatedSec - 10)).toBeLessThanOrEqual(FIXED_DT_SEC * MAX_SUBSTEPS);
  });
});

describe('interpolation alpha', () => {
  it('stays inside [0, 1)', () => {
    const clock = new FixedTimestepAccumulator();
    for (const delta of [1, 5, 11, 16.7, 33, 50, 120]) {
      const r = clock.advanceMs(delta);
      expect(r.alpha).toBeGreaterThanOrEqual(0);
      expect(r.alpha).toBeLessThanOrEqual(1);
    }
  });

  it('reports alpha 0 immediately after an exact step boundary', () => {
    const r = advanceFixedTimestep({ accumulatorSec: 0 }, FIXED_DT_SEC);
    expect(r.steps).toBe(1);
    expect(r.alpha).toBeCloseTo(0, 9);
  });

  it('reports alpha 0.5 half way between steps', () => {
    const r = advanceFixedTimestep({ accumulatorSec: 0 }, FIXED_DT_SEC * 1.5);
    expect(r.steps).toBe(1);
    expect(r.alpha).toBeCloseTo(0.5, 9);
  });
});

describe('pose interpolation helpers', () => {
  it('lerps positions', () => {
    expect(lerpPose(0, 10, 0)).toBe(0);
    expect(lerpPose(0, 10, 0.5)).toBe(5);
    expect(lerpPose(0, 10, 1)).toBe(10);
    expect(lerpPose(0, 10, 5)).toBe(10);
    expect(lerpPose(0, NaN, 0.5)).toBeNaN();
  });

  it('lerps angles along the shortest arc', () => {
    // Crossing the -PI/PI boundary must not spin the long way round.
    const a = lerpAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.5);
    expect(Math.abs(a)).toBeGreaterThan(Math.PI - 0.15);
    expect(lerpAngle(0, Math.PI, 0.5)).toBeCloseTo(Math.PI / 2, 9);
  });
});

describe('determinism', () => {
  it('produces identical step counts for identical delta sequences', () => {
    const deltas = [16.7, 16.6, 17.1, 16.8, 33.4, 8.2, 16.7];
    const run = () => {
      const clock = new FixedTimestepAccumulator();
      return deltas.map((d) => clock.advanceMs(d).steps).join(',');
    };
    expect(run()).toBe(run());
  });

  it('reset clears banked time but keeps lifetime telemetry separate', () => {
    const clock = new FixedTimestepAccumulator();
    clock.advanceMs(20); // leaves a partial step banked (20ms is not a 90Hz multiple)
    expect(clock.accumulatorSec).toBeGreaterThan(0);
    clock.reset();
    expect(clock.accumulatorSec).toBe(0);
    expect(clock.totalSteps).toBeGreaterThan(0);
    clock.resetAll();
    expect(clock.totalSteps).toBe(0);
  });
});
