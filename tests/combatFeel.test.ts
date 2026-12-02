import { describe, expect, it } from 'vitest';
import { pxPerSecToStep } from '../src/systems/RigidBodyCore';
import {
  applyDirectionalInfluence,
  BUMPER_CHIP_MAX,
  BUMPER_CHIP_MIN,
  BUMPER_CLASH_PX_S,
  BUMPER_PAIR_COOLDOWN_MS,
  bumperClashChipDamage,
  computeHitstopMs,
  computeHitstunMs,
  computeWeightScaledKnockback,
  DI_MAX_DEGREES,
  hitstopShakeOffset,
  HITSTUN_MAX_MS,
  HITSTOP_MAX_MS,
  HITSTOP_MIN_MS,
  isTechTimed,
  KNOCKBACK_MASS_COEFF,
  KNOCKBACK_MASS_OFFSET,
  knockbackVector,
  momentumDuelWinner,
  resolveSurfaceSlam,
  shouldTriggerBumperClash,
  SLAM_CHIP_MAX,
  SLAM_CHIP_MIN,
  SLAM_RESTITUTION,
  SLAM_TRIGGER_PX_S,
  TECH_ABSORB_RATIO,
  TECH_RECOVERY_MS,
  TECH_WINDOW_MS,
} from '../src/systems/CombatFeel';

describe('weight-scaled knockback solver', () => {
  it('implements (base + scaling*missingHp) / (mass*0.65 + 0.35) exactly', () => {
    const r = computeWeightScaledKnockback({
      weaponBaseKnockback: 20,
      weaponKnockbackScaling: 10,
      missingHpRatio: 0.5,
      targetMass: 1.6,
    });
    expect(r.massDivisor).toBeCloseTo(1.6 * 0.65 + 0.35, 9);
    expect(r.magnitude).toBeCloseTo(25 / r.massDivisor, 9);
  });

  it('exposes the specified coefficients', () => {
    expect(KNOCKBACK_MASS_COEFF).toBe(0.65);
    expect(KNOCKBACK_MASS_OFFSET).toBe(0.35);
  });

  it('makes HEAVY tankier against a light jab without being un-launchable', () => {
    const mk = (mass: number, hp: number) =>
      computeWeightScaledKnockback({
        weaponBaseKnockback: 9,
        weaponKnockbackScaling: 6,
        missingHpRatio: hp,
        targetMass: mass,
      }).magnitude;

    const heavy = 1.75;
    const light = 0.75;

    // Light jab at full HP: heavy barely moves relative to light.
    expect(mk(heavy, 0)).toBeLessThan(mk(light, 0));
    // ...but heavy is still launchable at low HP (not immune).
    expect(mk(heavy, 1)).toBeGreaterThan(0);
    // And the low-HP heavy launch exceeds the full-HP heavy launch.
    expect(mk(heavy, 1)).toBeGreaterThan(mk(heavy, 0));
    // Light fighters get knocked away cleanly even at full HP.
    expect(mk(light, 0)).toBeGreaterThan(mk(heavy, 0) * 1.5);
  });

  it('grows monotonically with missing HP', () => {
    let prev = -1;
    for (let hp = 0; hp <= 1.0001; hp += 0.1) {
      const m = computeWeightScaledKnockback({
        weaponBaseKnockback: 15,
        weaponKnockbackScaling: 12,
        missingHpRatio: hp,
        targetMass: 1.05,
      }).magnitude;
      expect(m).toBeGreaterThanOrEqual(prev);
      prev = m;
    }
  });

  it('never divides by zero for a zero-mass target', () => {
    const r = computeWeightScaledKnockback({
      weaponBaseKnockback: 10,
      weaponKnockbackScaling: 0,
      missingHpRatio: 0,
      targetMass: 0,
    });
    expect(r.massDivisor).toBe(KNOCKBACK_MASS_OFFSET);
    expect(Number.isFinite(r.magnitude)).toBe(true);
    expect(r.magnitude).toBeCloseTo(10 / 0.35, 9);
  });

  it('clamps missingHpRatio and honours the extra multiplier', () => {
    const base = computeWeightScaledKnockback({
      weaponBaseKnockback: 10,
      weaponKnockbackScaling: 5,
      missingHpRatio: 5,
      targetMass: 1,
    });
    expect(base.magnitude).toBeCloseTo(15 / 1, 9);

    const doubled = computeWeightScaledKnockback({
      weaponBaseKnockback: 10,
      weaponKnockbackScaling: 5,
      missingHpRatio: 0.5,
      targetMass: 1,
      extraMultiplier: 2,
    });
    const single = computeWeightScaledKnockback({
      weaponBaseKnockback: 10,
      weaponKnockbackScaling: 5,
      missingHpRatio: 0.5,
      targetMass: 1,
    });
    expect(doubled.magnitude).toBeCloseTo(single.magnitude * 2, 9);
  });

  it('is NaN-safe', () => {
    const r = computeWeightScaledKnockback({
      weaponBaseKnockback: NaN,
      weaponKnockbackScaling: NaN,
      missingHpRatio: NaN,
      targetMass: NaN,
    });
    expect(Number.isFinite(r.magnitude)).toBe(true);
    expect(r.magnitude).toBe(0);
  });

  it('builds a launch vector of exactly the requested magnitude', () => {
    const v = knockbackVector(500, 3, 4);
    expect(Math.hypot(v.x, v.y)).toBeCloseTo(500, 9);
    expect(v.x / v.y).toBeCloseTo(3 / 4, 9);
  });

  it('falls back to +X for a zero direction', () => {
    expect(knockbackVector(300, 0, 0)).toEqual({ x: 300, y: 0 });
  });
});

describe('hitstop scaling', () => {
  it('stays inside 25–95ms', () => {
    expect(HITSTOP_MIN_MS).toBe(25);
    expect(HITSTOP_MAX_MS).toBe(95);
    for (const [dmg, imp] of [
      [0, 0],
      [1, 0],
      [50, 5000],
      [9999, 99999],
    ]) {
      const ms = computeHitstopMs(dmg, imp);
      expect(ms).toBeGreaterThanOrEqual(HITSTOP_MIN_MS);
      expect(ms).toBeLessThanOrEqual(HITSTOP_MAX_MS);
    }
  });

  it('gives a light poke the minimum beat', () => {
    expect(computeHitstopMs(0, 0)).toBe(HITSTOP_MIN_MS);
    // A small but non-zero impact sits just above the floor, still crisp.
    expect(computeHitstopMs(5, 50)).toBeLessThanOrEqual(30);
    expect(computeHitstopMs(5, 50)).toBeGreaterThan(HITSTOP_MIN_MS);
  });

  it('saturates at the maximum for smash-tier impacts', () => {
    expect(computeHitstopMs(40, 2000)).toBe(HITSTOP_MAX_MS);
  });

  it('grows monotonically with impact energy', () => {
    let prev = 0;
    for (let imp = 0; imp <= 1200; imp += 50) {
      const ms = computeHitstopMs(12, imp);
      expect(ms).toBeGreaterThanOrEqual(prev);
      prev = ms;
    }
  });

  it('is NaN-safe', () => {
    expect(computeHitstopMs(NaN, NaN)).toBe(HITSTOP_MIN_MS);
  });

  it('shakes hardest at the start of the freeze and settles to zero', () => {
    const start = hitstopShakeOffset(95, 95);
    const end = hitstopShakeOffset(0, 95);
    expect(Math.hypot(start.x, start.y)).toBeGreaterThan(0);
    expect(end.x).toBeCloseTo(0, 9);
    expect(end.y).toBeCloseTo(0, 9);
  });

  it('produces a deterministic shake (no Math.random)', () => {
    const a = hitstopShakeOffset(50, 95, 2.2, 7);
    const b = hitstopShakeOffset(50, 95, 2.2, 7);
    expect(a).toEqual(b);
  });
});

describe('Directional Influence', () => {
  it('never deflects more than ±18°', () => {
    expect(DI_MAX_DEGREES).toBe(18);
    for (let deg = 0; deg < 360; deg += 7) {
      const rad = (deg * Math.PI) / 180;
      const launchX = Math.cos(rad) * 700;
      const launchY = Math.sin(rad) * 700;
      for (let ideg = 0; ideg < 360; ideg += 13) {
        const irad = (ideg * Math.PI) / 180;
        const r = applyDirectionalInfluence(
          launchX,
          launchY,
          Math.cos(irad),
          Math.sin(irad)
        );
        expect(Math.abs(r.appliedDegrees)).toBeLessThanOrEqual(DI_MAX_DEGREES + 1e-9);
      }
    }
  });

  it('preserves launch speed (DI curves, it does not boost or brake)', () => {
    const r = applyDirectionalInfluence(600, 200, 0, -1);
    expect(Math.hypot(r.x, r.y)).toBeCloseTo(Math.hypot(600, 200), 9);
  });

  it('deflects maximally when input is exactly perpendicular', () => {
    // 300 px/s is below DI_FALLOFF_START_PX_S (420), so authority is full.
    const r = applyDirectionalInfluence(300, 0, 0, 1);
    expect(r.appliedDegrees).toBeCloseTo(DI_MAX_DEGREES, 9);
    // Curved upward, speed preserved.
    expect(r.y).toBeGreaterThan(0);
    expect(r.x).toBeGreaterThan(0);
  });

  it('does nothing when pushing directly along or against the launch', () => {
    expect(applyDirectionalInfluence(700, 0, 1, 0).appliedDegrees).toBe(0);
    expect(applyDirectionalInfluence(700, 0, -1, 0).appliedDegrees).toBe(0);
  });

  it('curves in the direction the player held', () => {
    expect(applyDirectionalInfluence(700, 0, 0, 1).appliedDegrees).toBeGreaterThan(0);
    expect(applyDirectionalInfluence(700, 0, 0, -1).appliedDegrees).toBeLessThan(0);
  });

  it('reduces authority on massive smash hits', () => {
    // The falloff band is 420..660 px/s, matching the 11 step/s terminal cap.
    const medium = applyDirectionalInfluence(300, 0, 0, 1);
    const huge = applyDirectionalInfluence(660, 0, 0, 1);
    expect(Math.abs(huge.appliedDegrees)).toBeLessThan(
      Math.abs(medium.appliedDegrees)
    );
    expect(Math.abs(huge.appliedDegrees)).toBeGreaterThan(0);
  });

  it('fades authority monotonically across the falloff band', () => {
    let prev = DI_MAX_DEGREES + 1;
    for (let speed = 300; speed <= 900; speed += 30) {
      const deg = Math.abs(applyDirectionalInfluence(speed, 0, 0, 1).appliedDegrees);
      expect(deg, `${speed} px/s`).toBeLessThanOrEqual(prev + 1e-9);
      prev = deg;
    }
  });

  it('saturates at the terminal velocity cap rather than diverging', () => {
    const atCap = Math.abs(applyDirectionalInfluence(660, 0, 0, 1).appliedDegrees);
    const beyond = Math.abs(applyDirectionalInfluence(5000, 0, 0, 1).appliedDegrees);
    expect(beyond).toBeCloseTo(atCap, 9);
    expect(atCap).toBeCloseTo(DI_MAX_DEGREES * 0.25, 9);
  });

  it('retains a floor of authority so DI is never fully dead', () => {
    const r = applyDirectionalInfluence(1e6, 0, 0, 1);
    expect(r.appliedDegrees).toBeGreaterThan(DI_MAX_DEGREES * 0.2);
  });

  it('is a no-op for zero launch or zero input', () => {
    expect(applyDirectionalInfluence(0, 0, 1, 0)).toEqual({
      x: 0,
      y: 0,
      appliedDegrees: 0,
    });
    expect(applyDirectionalInfluence(500, 0, 0, 0).appliedDegrees).toBe(0);
  });

  it('is NaN-safe', () => {
    const r = applyDirectionalInfluence(NaN, NaN, NaN, NaN);
    expect(Number.isFinite(r.x)).toBe(true);
    expect(Number.isFinite(r.y)).toBe(true);
    expect(r.appliedDegrees).toBe(0);
  });
});

describe('hitstun', () => {
  it('scales with launch magnitude and is hard-capped', () => {
    expect(computeHitstunMs(0)).toBeLessThan(computeHitstunMs(600));
    expect(computeHitstunMs(1e6)).toBe(HITSTUN_MAX_MS);
    expect(computeHitstunMs(600)).toBeLessThan(HITSTUN_MAX_MS);
  });

  it('cannot produce an infinite stunlock', () => {
    for (const mag of [0, 100, 480, 900, 2000, 1e9]) {
      expect(computeHitstunMs(mag)).toBeLessThanOrEqual(HITSTUN_MAX_MS);
    }
  });

  it('is NaN-safe and never negative', () => {
    expect(computeHitstunMs(NaN)).toBeGreaterThanOrEqual(0);
    expect(computeHitstunMs(-500)).toBeGreaterThanOrEqual(0);
  });
});

describe('teching, wall-splat and floor-bounce', () => {
  it('accepts a tech inside the 120ms window only', () => {
    expect(TECH_WINDOW_MS).toBe(120);
    expect(isTechTimed(0)).toBe(true);
    expect(isTechTimed(119)).toBe(true);
    expect(isTechTimed(120)).toBe(true);
    expect(isTechTimed(121)).toBe(false);
    expect(isTechTimed(null)).toBe(false);
    expect(isTechTimed(-1)).toBe(false);
    expect(isTechTimed(NaN)).toBe(false);
  });

  it('does nothing below the 480 px/s slam threshold', () => {
    expect(SLAM_TRIGGER_PX_S).toBe(480);
    const r = resolveSurfaceSlam({
      normalSpeedPxS: 479,
      msSinceTechInput: 10,
      inHitstunOrLaunch: true,
    });
    expect(r.slam).toBe(false);
    expect(r.chipDamage).toBe(0);
  });

  it('does nothing when not in hitstun or launch, however fast', () => {
    const r = resolveSurfaceSlam({
      normalSpeedPxS: 2000,
      msSinceTechInput: 10,
      inHitstunOrLaunch: false,
    });
    expect(r.slam).toBe(false);
  });

  it('rewards a timed tech: absorbs 75%, cancels tumble, grants 120ms recovery', () => {
    const r = resolveSurfaceSlam({
      normalSpeedPxS: 900,
      msSinceTechInput: 40,
      inHitstunOrLaunch: true,
    });
    expect(r.slam).toBe(true);
    expect(r.tech).toBe(true);
    expect(r.chipDamage).toBe(0);
    expect(r.cancelTumble).toBe(true);
    expect(r.recoveryMs).toBe(TECH_RECOVERY_MS);
    expect(r.restitution).toBeCloseTo(1 - TECH_ABSORB_RATIO, 9);
  });

  it('punishes a missed tech with a bounce and clamped chip damage', () => {
    const r = resolveSurfaceSlam({
      normalSpeedPxS: 900,
      msSinceTechInput: 500,
      inHitstunOrLaunch: true,
    });
    expect(r.slam).toBe(true);
    expect(r.tech).toBe(false);
    expect(r.cancelTumble).toBe(false);
    expect(r.restitution).toBe(SLAM_RESTITUTION);
    expect(r.chipDamage).toBeGreaterThan(0);
  });

  it('clamps chip damage to 2..12', () => {
    expect(SLAM_CHIP_MIN).toBe(2);
    expect(SLAM_CHIP_MAX).toBe(12);
    const atThreshold = resolveSurfaceSlam({
      normalSpeedPxS: 481,
      msSinceTechInput: null,
      inHitstunOrLaunch: true,
    });
    expect(atThreshold.chipDamage).toBeGreaterThanOrEqual(SLAM_CHIP_MIN);

    const extreme = resolveSurfaceSlam({
      normalSpeedPxS: 100000,
      msSinceTechInput: null,
      inHitstunOrLaunch: true,
    });
    expect(extreme.chipDamage).toBeLessThanOrEqual(SLAM_CHIP_MAX);
  });

  it('computes chip as clamp(2, 12, speedExcess * 0.018)', () => {
    // excess 300px/s * 0.018 = 5.4 => rounds to 5
    const r = resolveSurfaceSlam({
      normalSpeedPxS: 780,
      msSinceTechInput: null,
      inHitstunOrLaunch: true,
    });
    expect(r.chipDamage).toBe(5);
  });

  it('never chips on a successful tech regardless of speed', () => {
    for (const speed of [481, 900, 5000, 1e6]) {
      expect(
        resolveSurfaceSlam({
          normalSpeedPxS: speed,
          msSinceTechInput: 0,
          inHitstunOrLaunch: true,
        }).chipDamage
      ).toBe(0);
    }
  });

  it('is NaN-safe', () => {
    const r = resolveSurfaceSlam({
      normalSpeedPxS: NaN,
      msSinceTechInput: NaN,
      inHitstunOrLaunch: true,
    });
    expect(r.slam).toBe(false);
    expect(Number.isFinite(r.chipDamage)).toBe(true);
  });
});

describe('BUMPER RING!! rework (TORUS passive)', () => {
  const stepFor = (pxS: number) => pxPerSecToStep(pxS);

  it('uses the 340 px/s heavy-clash threshold and a 0.75s per-pair cooldown', () => {
    expect(BUMPER_CLASH_PX_S).toBe(340);
    expect(BUMPER_PAIR_COOLDOWN_MS).toBe(750);
  });

  it('does NOT fire on low-speed jostling (the reported spam)', () => {
    for (const pxS of [0, 10, 100, 339]) {
      const r = shouldTriggerBumperClash({
        vRelNormalStep: stepFor(pxS),
        dashOrRollActive: false,
        msSincePairClash: Infinity,
      });
      expect(r.trigger, `${pxS} px/s`).toBe(false);
      expect(r.reason).toBe('below-speed');
    }
  });

  it('fires once the relative normal speed clears the threshold', () => {
    const r = shouldTriggerBumperClash({
      vRelNormalStep: stepFor(341),
      dashOrRollActive: false,
      msSincePairClash: Infinity,
    });
    expect(r.trigger).toBe(true);
    expect(r.reason).toBe('ok');
    expect(r.vRelNormalPxS).toBeCloseTo(341, 6);
  });

  it('fires on an active dash/roll clash even below the speed threshold', () => {
    const r = shouldTriggerBumperClash({
      vRelNormalStep: stepFor(120),
      dashOrRollActive: true,
      msSincePairClash: Infinity,
    });
    expect(r.trigger).toBe(true);
  });

  it('respects the per-pair cooldown', () => {
    const r = shouldTriggerBumperClash({
      vRelNormalStep: stepFor(900),
      dashOrRollActive: false,
      msSincePairClash: 320,
    });
    expect(r.trigger).toBe(false);
    expect(r.reason).toBe('cooldown');
  });

  it('re-fires once the cooldown has elapsed', () => {
    const r = shouldTriggerBumperClash({
      vRelNormalStep: stepFor(900),
      dashOrRollActive: false,
      msSincePairClash: 750,
    });
    expect(r.trigger).toBe(true);
  });

  it('cannot fire more than ~1.3 times per second per pair', () => {
    // Simulate sustained contact at 90Hz for 3 seconds with the cooldown applied.
    let last = Infinity;
    let fires = 0;
    for (let t = 0; t <= 3000; t += 1000 / 90) {
      const r = shouldTriggerBumperClash({
        vRelNormalStep: stepFor(900),
        dashOrRollActive: false,
        msSincePairClash: last === Infinity ? Infinity : t - last,
      });
      if (r.trigger) {
        fires += 1;
        last = t;
      }
    }
    expect(fires).toBeLessThanOrEqual(Math.ceil(3000 / BUMPER_PAIR_COOLDOWN_MS) + 1);
    expect(fires).toBeGreaterThanOrEqual(3);
  });

  it('is NaN-safe', () => {
    expect(
      shouldTriggerBumperClash({
        vRelNormalStep: NaN,
        dashOrRollActive: false,
        msSincePairClash: NaN,
      }).trigger
    ).toBe(false);
  });
});

describe('momentum duel and clash chip damage', () => {
  it('awards the duel to the higher mass*speed', () => {
    expect(momentumDuelWinner(1.75, 400, 0.75, 400)).toBe('a');
    expect(momentumDuelWinner(0.75, 400, 1.75, 400)).toBe('b');
    expect(momentumDuelWinner(1, 100, 1, 100)).toBe('tie');
  });

  it('lets a fast light body beat a slow heavy one', () => {
    expect(momentumDuelWinner(0.8, 1200, 1.7, 300)).toBe('a');
  });

  it('uses speed magnitude, not sign', () => {
    expect(momentumDuelWinner(1, -900, 1, 100)).toBe('a');
  });

  it('chips 2–6 only when a dash/slam wins the duel', () => {
    expect(BUMPER_CHIP_MIN).toBe(2);
    expect(BUMPER_CHIP_MAX).toBe(6);
    expect(
      bumperClashChipDamage({
        winnerIsDashOrSlam: true,
        wonMomentumDuel: true,
        winnerSpeedPxS: BUMPER_CLASH_PX_S,
      })
    ).toBe(BUMPER_CHIP_MIN);
    expect(
      bumperClashChipDamage({
        winnerIsDashOrSlam: true,
        wonMomentumDuel: true,
        winnerSpeedPxS: BUMPER_CLASH_PX_S * 2,
      })
    ).toBe(BUMPER_CHIP_MAX);
  });

  it('awards NO chip damage for ordinary body contact', () => {
    expect(
      bumperClashChipDamage({
        winnerIsDashOrSlam: false,
        wonMomentumDuel: true,
        winnerSpeedPxS: 2000,
      })
    ).toBe(0);
    expect(
      bumperClashChipDamage({
        winnerIsDashOrSlam: true,
        wonMomentumDuel: false,
        winnerSpeedPxS: 2000,
      })
    ).toBe(0);
  });

  it('clamps chip damage into the band', () => {
    for (const speed of [0, 100, 340, 1000, 1e6, NaN]) {
      const chip = bumperClashChipDamage({
        winnerIsDashOrSlam: true,
        wonMomentumDuel: true,
        winnerSpeedPxS: speed,
      });
      expect(chip).toBeGreaterThanOrEqual(BUMPER_CHIP_MIN);
      expect(chip).toBeLessThanOrEqual(BUMPER_CHIP_MAX);
    }
  });
});
