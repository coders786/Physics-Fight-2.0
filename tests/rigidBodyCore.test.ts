import { describe, expect, it } from 'vitest';
import {
  applyQuadraticDrag,
  advanceSettleCounter,
  BAUMGARTE_BIAS,
  blendRestitution,
  boxMomentOfInertia,
  CCD_DISPLACEMENT_FRACTION,
  combineRestitution,
  computeCcdSubsteps,
  discMomentOfInertia,
  isRestingVelocity,
  MATTER_DEFAULT_POSITION_DAMPEN,
  MATTER_TICKS_PER_SEC,
  MAX_CCD_SUBSTEPS,
  MAX_POSITIONAL_PUSH_PX_PER_TICK,
  pxPerSecToStep,
  quadraticDragForce,
  radPerSecToStep,
  referenceInertia,
  resolveDegenerateNormal,
  resolvePositionDampen,
  SETTLE_TICKS,
  SLEEP_ANGULAR_RAD_S,
  SLEEP_LINEAR_PX_S,
  sleepMotionThreshold,
  solveContactImpulse,
  solvePositionalSeparation,
  SLOP_PX,
  stepToPxPerSec,
  stepToRadPerSec,
  sweptAabbToi,
} from '../src/systems/RigidBodyCore';

describe('Matter unit conversions', () => {
  it('round-trips px/s through step units', () => {
    for (const v of [0, 6, 340, 480, 1050, 2280]) {
      expect(stepToPxPerSec(pxPerSecToStep(v))).toBeCloseTo(v, 9);
    }
  });

  it('matches the calibration asserted by PhysicsTuning (v=10 ⇔ 600 px/s)', () => {
    expect(stepToPxPerSec(10)).toBeCloseTo(600, 9);
    expect(stepToPxPerSec(17.5)).toBeCloseTo(1050, 9);
  });

  it('round-trips rad/s', () => {
    for (const w of [0, 0.08, 1, 12]) {
      expect(stepToRadPerSec(radPerSecToStep(w))).toBeCloseTo(w, 9);
    }
  });

  it('is NaN-safe', () => {
    expect(pxPerSecToStep(NaN)).toBe(0);
    expect(stepToPxPerSec(NaN)).toBe(0);
    expect(radPerSecToStep(Infinity)).toBe(0);
  });

  it('uses a 60Hz base tick', () => {
    expect(MATTER_TICKS_PER_SEC).toBe(60);
  });
});

describe('slop + Baumgarte positional stabilisation', () => {
  it('uses the specified 0.5px slop', () => {
    expect(SLOP_PX).toBe(0.5);
  });

  it('keeps the Baumgarte bias inside the 0.25–0.35 band', () => {
    expect(BAUMGARTE_BIAS).toBeGreaterThanOrEqual(0.25);
    expect(BAUMGARTE_BIAS).toBeLessThanOrEqual(0.35);
  });

  it('derives a _positionDampen that achieves the bias at the shipped iterations', () => {
    // BattleScene sets positionIterations: 5 => positionDamping = clamp(20/5)=1,
    // so _positionDampen must equal the bias exactly.
    expect(resolvePositionDampen(5)).toBeCloseTo(BAUMGARTE_BIAS, 9);
  });

  it('compensates when positionIterations is high enough to attenuate damping', () => {
    // positionIterations 60 => positionDamping = 1/3, so dampen must triple.
    expect(resolvePositionDampen(60)).toBeCloseTo(BAUMGARTE_BIAS * 3, 9);
  });

  it('clamps the derived dampen to a legal 0..1 range', () => {
    expect(resolvePositionDampen(200)).toBeLessThanOrEqual(1);
    expect(resolvePositionDampen(0)).toBeGreaterThanOrEqual(0);
    expect(resolvePositionDampen(NaN)).toBeGreaterThanOrEqual(0);
    expect(resolvePositionDampen(-4)).toBeGreaterThanOrEqual(0);
  });

  it('records the shipped Matter default it is replacing', () => {
    expect(MATTER_DEFAULT_POSITION_DAMPEN).toBe(0.9);
  });
});

describe('velocity sleep / resting thresholds', () => {
  it('maps 6 px/s and 0.08 rad/s into Matter motion units', () => {
    const lin = pxPerSecToStep(SLEEP_LINEAR_PX_S);
    const ang = radPerSecToStep(SLEEP_ANGULAR_RAD_S);
    expect(sleepMotionThreshold()).toBeCloseTo(lin * lin + ang * ang, 12);
  });

  it('is far stricter than Matter shipped default of 0.08', () => {
    // Matter's default 0.08 motion corresponds to ~17 px/s; the spec wants 6.
    expect(sleepMotionThreshold()).toBeLessThan(0.08);
    expect(stepToPxPerSec(Math.sqrt(0.08))).toBeGreaterThan(SLEEP_LINEAR_PX_S);
  });

  it('sleeps a grounded body below both thresholds', () => {
    expect(
      isRestingVelocity({
        vx: pxPerSecToStep(3),
        vy: pxPerSecToStep(2),
        omega: radPerSecToStep(0.02),
        grounded: true,
      })
    ).toBe(true);
  });

  it('never sleeps an airborne body, however slow', () => {
    expect(
      isRestingVelocity({ vx: 0, vy: 0, omega: 0, grounded: false })
    ).toBe(false);
  });

  it('stays awake above any one threshold', () => {
    const base = { grounded: true, omega: radPerSecToStep(0.02) };
    expect(
      isRestingVelocity({ ...base, vx: pxPerSecToStep(7), vy: 0 })
    ).toBe(false);
    expect(
      isRestingVelocity({ ...base, vx: 0, vy: pxPerSecToStep(7) })
    ).toBe(false);
    expect(
      isRestingVelocity({
        grounded: true,
        vx: pxPerSecToStep(1),
        vy: pxPerSecToStep(1),
        omega: radPerSecToStep(0.09),
      })
    ).toBe(false);
  });

  it('treats the boundary as awake (strict inequality)', () => {
    expect(
      isRestingVelocity({
        vx: pxPerSecToStep(SLEEP_LINEAR_PX_S),
        vy: 0,
        omega: 0,
        grounded: true,
      })
    ).toBe(false);
    expect(
      isRestingVelocity({
        vx: 0,
        vy: 0,
        omega: radPerSecToStep(SLEEP_ANGULAR_RAD_S),
        grounded: true,
      })
    ).toBe(false);
  });

  it('is NaN-safe', () => {
    expect(
      isRestingVelocity({ vx: NaN, vy: NaN, omega: NaN, grounded: true })
    ).toBe(true);
  });
});

describe('settle counter (anti micro-vibration)', () => {
  it('counts up to the settle threshold then saturates', () => {
    let c = 0;
    for (let i = 0; i < SETTLE_TICKS + 3; i++) c = advanceSettleCounter(c, true);
    expect(c).toBe(SETTLE_TICKS);
  });

  it('requires consecutive qualifying ticks', () => {
    let c = advanceSettleCounter(0, true);
    c = advanceSettleCounter(c, true);
    expect(c).toBe(2);
    c = advanceSettleCounter(c, false);
    expect(c).toBe(0);
    c = advanceSettleCounter(c, true);
    expect(c).toBe(1);
  });

  it('is NaN-safe', () => {
    expect(advanceSettleCounter(NaN, true)).toBe(1);
    expect(advanceSettleCounter(-5, true)).toBe(1);
  });
});

describe('CCD substep sizing', () => {
  it('uses 0.45 * min(width, height) as the per-substep budget', () => {
    expect(CCD_DISPLACEMENT_FRACTION).toBe(0.45);
    // A 64x64 fighter: budget = 28.8px.
    expect(computeCcdSubsteps(28.8, 64, 64)).toBe(1);
    expect(computeCcdSubsteps(28.9, 64, 64)).toBe(2);
    expect(computeCcdSubsteps(57.6, 64, 64)).toBe(2);
    expect(computeCcdSubsteps(57.7, 64, 64)).toBe(3);
  });

  it('keys off the SMALLER extent, not the average', () => {
    // A thin 8x120 projectile: budget = 0.45*8 = 3.6px, so 36px of travel would
    // want 10 substeps and is clamped to the ceiling.
    expect(Math.ceil(36 / (CCD_DISPLACEMENT_FRACTION * 8))).toBe(10);
    expect(computeCcdSubsteps(36, 8, 120)).toBe(MAX_CCD_SUBSTEPS);
    expect(MAX_CCD_SUBSTEPS).toBe(8);
  });

  it('never exceeds the substep ceiling', () => {
    expect(computeCcdSubsteps(1e9, 4, 4)).toBe(MAX_CCD_SUBSTEPS);
  });

  it('returns 1 substep when nothing moves or the body is degenerate', () => {
    expect(computeCcdSubsteps(0, 64, 64)).toBe(1);
    // Displacement is treated as a magnitude: travelling 50px in -X still needs
    // ceil(50 / (0.45*64)) = 2 substeps.
    expect(computeCcdSubsteps(-50, 64, 64)).toBe(2);
    expect(computeCcdSubsteps(500, 0, 64)).toBe(MAX_CCD_SUBSTEPS);
    expect(computeCcdSubsteps(NaN, 64, 64)).toBe(1);
  });
});

describe('swept AABB time-of-impact (anti-tunneling)', () => {
  // A thin 22px platform, the exact geometry projectiles tunnelled through.
  const platform = { x: 100, y: 200, width: 400, height: 22 };
  const bullet = { x: 2, y: 2 };

  it('detects a fast body that would tunnel past a thin platform in one step', () => {
    // Moving 900px straight down through a 22px platform: a discrete step would
    // land far below it and never register a hit.
    const r = sweptAabbToi({ x: 300, y: 0 }, { x: 0, y: 900 }, bullet, platform);
    expect(r.hit).toBe(true);
    expect(r.toi).toBeGreaterThan(0);
    expect(r.toi).toBeLessThan(1);
    expect(r.normalY).toBeCloseTo(-1, 9); // struck the top face
    expect(r.normalX).toBeCloseTo(0, 9);
  });

  it('reports the correct time of impact', () => {
    // Expanded top face is y = 200 - 2 = 198. Starting at y=0 moving 900 =>
    // toi = 198/900 = 0.22.
    const r = sweptAabbToi({ x: 300, y: 0 }, { x: 0, y: 900 }, bullet, platform);
    expect(r.toi).toBeCloseTo(198 / 900, 9);
  });

  it('misses when the sweep passes clear of the rect', () => {
    expect(sweptAabbToi({ x: 900, y: 0 }, { x: 0, y: 900 }, bullet, platform).hit).toBe(
      false
    );
    expect(sweptAabbToi({ x: 300, y: 0 }, { x: 0, y: 100 }, bullet, platform).hit).toBe(
      false
    );
  });

  it('returns the correct face normal for each direction of approach', () => {
    const fromLeft = sweptAabbToi({ x: 0, y: 211 }, { x: 900, y: 0 }, bullet, platform);
    expect(fromLeft.hit).toBe(true);
    expect(fromLeft.normalX).toBeCloseTo(-1, 9);
    expect(fromLeft.normalY).toBeCloseTo(0, 9);

    const fromRight = sweptAabbToi({ x: 600, y: 211 }, { x: -900, y: 0 }, bullet, platform);
    expect(fromRight.normalX).toBeCloseTo(1, 9);

    const fromBelow = sweptAabbToi({ x: 300, y: 400 }, { x: 0, y: -900 }, bullet, platform);
    expect(fromBelow.normalY).toBeCloseTo(1, 9);
  });

  it('handles a diagonal sweep, reporting the face actually struck first', () => {
    const r = sweptAabbToi({ x: 0, y: 0 }, { x: 600, y: 600 }, bullet, platform);
    expect(r.hit).toBe(true);
    // Exactly one axis should own the normal.
    expect(Math.abs(r.normalX) + Math.abs(r.normalY)).toBe(1);
  });

  it('accounts for the mover half-extents (Minkowski expansion)', () => {
    const fat = { x: 30, y: 30 };
    const thin = { x: 1, y: 1 };
    // With a 30px half-extent the effective top face is y=170, so impact is
    // earlier than with a 1px half-extent (y=199).
    const tFat = sweptAabbToi({ x: 300, y: 0 }, { x: 0, y: 900 }, fat, platform);
    const tThin = sweptAabbToi({ x: 300, y: 0 }, { x: 0, y: 900 }, thin, platform);
    expect(tFat.toi).toBeLessThan(tThin.toi);
  });

  it('reports an already-overlapping start as toi 0 with no normal', () => {
    const r = sweptAabbToi({ x: 300, y: 211 }, { x: 0, y: 10 }, bullet, platform);
    expect(r.hit).toBe(true);
    expect(r.toi).toBe(0);
    expect(r.normalX).toBeCloseTo(0, 9);
    expect(r.normalY).toBeCloseTo(0, 9);
  });

  it('handles motion parallel to a slab it is outside of', () => {
    // Travelling purely horizontally above the platform: never enters.
    expect(
      sweptAabbToi({ x: 0, y: 0 }, { x: 900, y: 0 }, bullet, platform).hit
    ).toBe(false);
  });

  it('handles motion parallel to a slab it is inside of', () => {
    const r = sweptAabbToi({ x: 150, y: 211 }, { x: 900, y: 0 }, bullet, platform);
    expect(r.hit).toBe(true);
  });

  it('is NaN-safe', () => {
    expect(
      sweptAabbToi({ x: NaN, y: 0 }, { x: 0, y: 900 }, bullet, platform).hit
    ).toBe(false);
    expect(
      sweptAabbToi({ x: 0, y: 0 }, { x: NaN, y: 900 }, bullet, platform).hit
    ).toBe(false);
  });
});

describe('impulse-based collision resolution', () => {
  it('applies j = -(1+e)*vRelN / (invMassA + invMassB)', () => {
    const r = solveContactImpulse({
      vRelNormal: -600,
      vRelTangent: 0,
      restitution: 0.5,
      invMassA: 1 / 1.6,
      invMassB: 1 / 0.8,
      friction: 0,
    });
    const expected = (1.5 * 600) / (1 / 1.6 + 1 / 0.8);
    expect(r.shouldApply).toBe(true);
    expect(r.jn).toBeCloseTo(expected, 9);
  });

  it('does not apply an impulse to bodies that are already separating', () => {
    for (const v of [0, 1, 600]) {
      const r = solveContactImpulse({
        vRelNormal: v,
        vRelTangent: 0,
        restitution: 0.5,
        invMassA: 1,
        invMassB: 1,
        friction: 0.3,
      });
      expect(r.shouldApply).toBe(false);
      expect(r.jn).toBe(0);
    }
  });

  it('gives a heavier body a smaller velocity response and conserves momentum', () => {
    // Note the impulse SCALAR is legitimately larger for a heavy pair: more
    // impulse is needed to produce the same delta-v. The physically meaningful
    // invariants are the per-body velocity change and momentum conservation.
    const invHeavy = 1 / 1.75;
    const invLight = 1 / 0.75;
    const r = solveContactImpulse({
      vRelNormal: -600,
      vRelTangent: 0,
      restitution: 0.5,
      invMassA: invHeavy,
      invMassB: invLight,
      friction: 0,
    });

    const dvA = r.jn * invHeavy;
    const dvB = r.jn * invLight;

    // The light body (B) is launched further than the heavy body (A) is recoiled.
    expect(dvB).toBeGreaterThan(dvA);

    // Newton's 3rd law / momentum conservation: m*Δv is equal and opposite.
    expect(1.75 * dvA).toBeCloseTo(0.75 * dvB, 9);

    // And a purely heavy pair needs a bigger impulse scalar than a purely light
    // one for the same relative closing speed.
    const heavyPair = solveContactImpulse({
      vRelNormal: -600,
      vRelTangent: 0,
      restitution: 0.5,
      invMassA: invHeavy,
      invMassB: invHeavy,
      friction: 0,
    });
    const lightPair = solveContactImpulse({
      vRelNormal: -600,
      vRelTangent: 0,
      restitution: 0.5,
      invMassA: invLight,
      invMassB: invLight,
      friction: 0,
    });
    expect(heavyPair.jn).toBeGreaterThan(lightPair.jn);
  });

  it('reverses the relative normal velocity by (1+e) for an equal-mass pair', () => {
    const e = 0.55;
    const inv = 1 / 1.2;
    const r = solveContactImpulse({
      vRelNormal: -600,
      vRelTangent: 0,
      restitution: e,
      invMassA: inv,
      invMassB: inv,
      friction: 0,
    });
    // ΔvRelN = jn * (invA + invB); closing at -600 must leave at +600*e.
    const dvRel = r.jn * (inv + inv);
    expect(-600 + dvRel).toBeCloseTo(600 * e, 9);
  });

  it('clamps friction to the Coulomb cone ±mu*j', () => {
    const common = {
      vRelNormal: -600,
      restitution: 0.5,
      invMassA: 1,
      invMassB: 1,
      friction: 0.3,
    };
    const r = solveContactImpulse({ ...common, vRelTangent: -100000 });
    expect(r.jt).toBeCloseTo(0.3 * r.jn, 9);

    const r2 = solveContactImpulse({ ...common, vRelTangent: 100000 });
    expect(r2.jt).toBeCloseTo(-0.3 * r2.jn, 9);
  });

  it('lets small tangential speed stay inside the cone uncapped', () => {
    const r = solveContactImpulse({
      vRelNormal: -600,
      vRelTangent: -1,
      restitution: 0.5,
      invMassA: 1,
      invMassB: 1,
      friction: 0.9,
    });
    expect(Math.abs(r.jt)).toBeLessThan(0.9 * r.jn);
    expect(r.jt).toBeCloseTo(1 / 2, 9);
  });

  it('produces no friction when mu is zero', () => {
    const r = solveContactImpulse({
      vRelNormal: -600,
      vRelTangent: -500,
      restitution: 0.5,
      invMassA: 1,
      invMassB: 1,
      friction: 0,
    });
    expect(r.jt).toBe(0);
  });

  it('handles two immovable bodies without dividing by zero', () => {
    const r = solveContactImpulse({
      vRelNormal: -600,
      vRelTangent: 0,
      restitution: 0.5,
      invMassA: 0,
      invMassB: 0,
      friction: 0.3,
    });
    expect(r.shouldApply).toBe(false);
    expect(Number.isFinite(r.jn)).toBe(true);
  });

  it('clamps restitution into 0..1', () => {
    const e2 = solveContactImpulse({
      vRelNormal: -600,
      vRelTangent: 0,
      restitution: 5,
      invMassA: 1,
      invMassB: 1,
      friction: 0,
    });
    const e1 = solveContactImpulse({
      vRelNormal: -600,
      vRelTangent: 0,
      restitution: 1,
      invMassA: 1,
      invMassB: 1,
      friction: 0,
    });
    expect(e2.jn).toBeCloseTo(e1.jn, 9);
  });
});

describe('restitution combination', () => {
  it('takes the minimum by default', () => {
    expect(combineRestitution(0.12, 0.85)).toBe(0.12);
    expect(combineRestitution(0.85, 0.12)).toBe(0.12);
  });

  it('blends by weight when a bouncer is airborne', () => {
    // BOUNCE-class dominates: weight 0.8 toward the bouncy body.
    expect(blendRestitution(0.85, 0.12, 0.8)).toBeCloseTo(0.85 * 0.8 + 0.12 * 0.2, 9);
    expect(blendRestitution(0.85, 0.12, 0)).toBeCloseTo(0.12, 9);
    expect(blendRestitution(0.85, 0.12, 1)).toBeCloseTo(0.85, 9);
  });

  it('clamps inputs', () => {
    expect(combineRestitution(-1, 2)).toBe(0);
    expect(blendRestitution(NaN, 0.5, 0.5)).toBeCloseTo(0.25, 9);
  });
});

describe('positional separation (the fighter-merge fix)', () => {
  it('splits the push by inverse mass so heavy shoves light further', () => {
    const r = solvePositionalSeparation({
      penetrationPx: 10,
      invMassA: 1 / 1.75,
      invMassB: 1 / 0.75,
      normalX: 1,
      normalY: 0,
    });
    expect(r.applied).toBe(true);
    // B is lighter => moves more.
    expect(Math.abs(r.bx)).toBeGreaterThan(Math.abs(r.ax));
    // Opposite directions along the normal.
    expect(Math.sign(r.ax)).toBe(-1);
    expect(Math.sign(r.bx)).toBe(1);
  });

  it('conserves the total push between the two bodies', () => {
    const r = solvePositionalSeparation({
      penetrationPx: 8,
      invMassA: 1 / 1.6,
      invMassB: 1 / 0.8,
      normalX: 0.6,
      normalY: 0.8,
    });
    const totalA = Math.hypot(r.ax, r.ay);
    const totalB = Math.hypot(r.bx, r.by);
    expect(totalA + totalB).toBeLessThanOrEqual(MAX_POSITIONAL_PUSH_PX_PER_TICK + 1e-9);
  });

  it('ignores penetration inside the slop band', () => {
    const r = solvePositionalSeparation({
      penetrationPx: SLOP_PX * 0.5,
      invMassA: 1,
      invMassB: 1,
      normalX: 1,
      normalY: 0,
    });
    expect(r.applied).toBe(false);
    expect(r.ax).toBe(0);
  });

  it('starts separating exactly at the slop boundary', () => {
    expect(
      solvePositionalSeparation({
        penetrationPx: SLOP_PX + 0.001,
        invMassA: 1,
        invMassB: 1,
        normalX: 1,
        normalY: 0,
      }).applied
    ).toBe(true);
  });

  it('clamps a single-tick push for a deep overlap', () => {
    const r = solvePositionalSeparation({
      penetrationPx: 5000,
      invMassA: 1,
      invMassB: 1,
      normalX: 1,
      normalY: 0,
      percent: 1,
    });
    expect(Math.hypot(r.ax, r.ay) + Math.hypot(r.bx, r.by)).toBeLessThanOrEqual(
      MAX_POSITIONAL_PUSH_PX_PER_TICK + 1e-9
    );
  });

  it('normalises a non-unit normal', () => {
    const r = solvePositionalSeparation({
      penetrationPx: 10,
      invMassA: 1,
      invMassB: 0,
      normalX: 3,
      normalY: 4,
      percent: 1,
    });
    const len = Math.hypot(r.ax, r.ay);
    expect(len).toBeLessThanOrEqual(MAX_POSITIONAL_PUSH_PX_PER_TICK + 1e-9);
  });

  it('does nothing when both bodies are immovable or the normal is zero', () => {
    expect(
      solvePositionalSeparation({
        penetrationPx: 10,
        invMassA: 0,
        invMassB: 0,
        normalX: 1,
        normalY: 0,
      }).applied
    ).toBe(false);
    expect(
      solvePositionalSeparation({
        penetrationPx: 10,
        invMassA: 1,
        invMassB: 1,
        normalX: 0,
        normalY: 0,
      }).applied
    ).toBe(false);
  });
});

describe('resolveDegenerateNormal — the coincident-fighter bug', () => {
  it('normalises a valid axis', () => {
    const n = resolveDegenerateNormal(3, 4);
    expect(n.x).toBeCloseTo(0.6, 9);
    expect(n.y).toBeCloseTo(0.8, 9);
  });

  it('never returns a zero vector when bodies are exactly coincident', () => {
    // This is the regression: (dx / (dist || 1)) collapsed to (0,0) and left two
    // merged fighters with no separating force, permanently stuck.
    for (const sign of [1, -1]) {
      const n = resolveDegenerateNormal(0, 0, sign);
      expect(Math.hypot(n.x, n.y)).toBeCloseTo(1, 9);
      expect(n.x).toBe(sign);
    }
  });

  it('falls back deterministically for sub-epsilon and NaN axes', () => {
    expect(Math.hypot(...Object.values(resolveDegenerateNormal(1e-12, 0)))).toBeCloseTo(1, 9);
    expect(Math.hypot(...Object.values(resolveDegenerateNormal(NaN, NaN)))).toBeCloseTo(1, 9);
  });

  it('always yields a unit vector for arbitrary inputs', () => {
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [-7, 3],
      [1e-9, -1e-9],
      [500, 500],
    ]) {
      const n = resolveDegenerateNormal(dx, dy);
      expect(Math.hypot(n.x, n.y)).toBeCloseTo(1, 6);
    }
  });
});

describe('quadratic air drag', () => {
  it('follows F = 0.5 * rho * Cd * A * |v| * v', () => {
    expect(quadraticDragForce({ rho: 1.225, cd: 0.47, area: 0.5, speedPxS: 100 })).toBeCloseTo(
      0.5 * 1.225 * 0.47 * 0.5 * 100 * 100,
      6
    );
  });

  it('scales with the square of speed', () => {
    const a = quadraticDragForce({ rho: 1, cd: 1, area: 1, speedPxS: 100 });
    const b = quadraticDragForce({ rho: 1, cd: 1, area: 1, speedPxS: 200 });
    expect(b).toBeCloseTo(a * 4, 6);
  });

  it('preserves sign for reversed travel', () => {
    // 0.5 * 1 * 1 * 1 * |v| * v = 0.5 * 100 * (-100) = -5000
    expect(quadraticDragForce({ rho: 1, cd: 1, area: 1, speedPxS: -100 })).toBeCloseTo(
      -5000,
      6
    );
  });

  it('never reverses the direction of travel', () => {
    for (const dt of [0.001, 0.016, 0.05]) {
      const r = applyQuadraticDrag(-500, 300, dt, 0.9, 1.2);
      expect(Math.sign(r.x)).toBe(-1);
      expect(Math.sign(r.y)).toBe(1);
    }
  });

  it('monotonically reduces speed without overshooting to negative', () => {
    let vx = 2000;
    let vy = 0;
    let prev = Math.hypot(vx, vy);
    for (let i = 0; i < 400; i++) {
      const r = applyQuadraticDrag(vx, vy, 1 / 90, 0.0042, 1.6);
      vx = r.x;
      vy = r.y;
      const s = Math.hypot(vx, vy);
      expect(s).toBeLessThanOrEqual(prev + 1e-9);
      prev = s;
    }
    expect(prev).toBeGreaterThanOrEqual(0);
  });

  it('lets an extreme launch decay rather than glide linearly forever', () => {
    let vx = 4000;
    for (let i = 0; i < 90; i++) {
      vx = applyQuadraticDrag(vx, 0, 1 / 90, 0.0042, 1.6).x;
    }
    // After one second of quadratic drag the speed must have dropped markedly.
    expect(Math.abs(vx)).toBeLessThan(4000 * 0.75);
  });

  it('is a no-op for zero drag, zero dt or NaN', () => {
    expect(applyQuadraticDrag(100, 0, 0.016, 0, 1)).toEqual({ x: 100, y: 0 });
    expect(applyQuadraticDrag(100, 0, 0, 0.5, 1)).toEqual({ x: 100, y: 0 });
    expect(applyQuadraticDrag(NaN, NaN, 0.016, 0.5, 1)).toEqual({ x: 0, y: 0 });
  });
});

describe('moment of inertia helpers', () => {
  it('computes the box formula I = (1/12) m (w² + h²)', () => {
    expect(boxMomentOfInertia(1.6, 64, 64)).toBeCloseTo((1.6 * (64 * 64 * 2)) / 12, 9);
  });

  it('computes the disc formula I = (1/2) m r²', () => {
    expect(discMomentOfInertia(0.85, 30)).toBeCloseTo(0.5 * 0.85 * 900, 9);
  });

  it('selects by archetype', () => {
    expect(referenceInertia('box', 1.6, 60, 60)).toBeCloseTo(boxMomentOfInertia(1.6, 60, 60), 9);
    expect(referenceInertia('disc', 0.85, 60, 60)).toBeCloseTo(discMomentOfInertia(0.85, 30), 9);
  });

  it('is non-negative and NaN-safe', () => {
    expect(boxMomentOfInertia(NaN, 64, 64)).toBe(0);
    expect(discMomentOfInertia(1, NaN)).toBe(0);
    expect(boxMomentOfInertia(-5, 64, 64)).toBe(0);
  });
});
