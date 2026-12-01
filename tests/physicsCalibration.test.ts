/**
 * Calibration invariants for the physics/combat rework.
 *
 * These tests guard numbers that were *derived*, not chosen — the recalibrated
 * archetype masses and the `knockbackGlobalScale` that keeps launch distances
 * matching the pre-recalibration feel. They read the live catalog so the bounds
 * stay honest if a designer edits a mass later.
 *
 * Everything here is DOM-free: `catalog.ts` and `types.ts` import nothing.
 */
import { describe, expect, it } from 'vitest';

import { SHAPES } from '../src/data/catalog';
import {
  computeWeightScaledKnockback,
  knockbackVector,
} from '../src/systems/CombatFeel';
import { getPhysicsTuning } from '../src/systems/PhysicsTuning';
import {
  CCD_DISPLACEMENT_FRACTION,
  computeCcdSubsteps,
  MAX_CCD_SUBSTEPS,
} from '../src/systems/RigidBodyCore';
import type { FighterClass } from '../src/types';

/**
 * Masses as they were before the recalibration (captured from the base commit of
 * this branch). The launch feel that shipped with those masses is the reference
 * the new global scale is solved against.
 */
const PRE_RECALIBRATION_MASS: Record<string, number> = {
  square: 4.3,
  anvil: 5.0,
  pentagon: 5.2,
  octagon: 5.1,
  cross: 4.4,
  triangle: 2.8,
  crescent: 2.9,
  diamond: 2.7,
  lightning: 2.75,
  shuriken_body: 2.8,
  circle: 2.9,
  slime: 3.0,
  capsule: 3.3,
  donut: 3.4,
  ghost: 2.65,
  hexagon: 3.5,
  cog: 3.8,
  heart: 3.1,
  crystal: 3.25,
  star: 3.2,
};

/** Reference mass and global scale of the pre-recalibration power-law solver. */
const LEGACY_REFERENCE_MASS = 3.6;
const LEGACY_GLOBAL_SCALE = 0.10;

/** Archetype mass bands the recalibrated roster must stay inside. */
const CLASS_BANDS: Record<FighterClass, [number, number]> = {
  heavy: [1.2, 2.0],
  speed: [0.7, 1.0],
  bounce: [0.7, 1.0],
  tech: [0.95, 1.2],
};

function legacyLaunch(targetMass: number, weaponKnockback: number): number {
  // The deprecated power-law solver: scale * (ref/mass)^exponent * knockback.
  const exponent = getPhysicsTuning().massInertiaExponent;
  return (
    LEGACY_GLOBAL_SCALE *
    Math.pow(LEGACY_REFERENCE_MASS / targetMass, exponent) *
    weaponKnockback
  );
}

function modernLaunch(targetMass: number, weaponKnockback: number): number {
  const { magnitude } = computeWeightScaledKnockback({
    weaponBaseKnockback: weaponKnockback,
    weaponKnockbackScaling: weaponKnockback,
    missingHpRatio: 0,
    targetMass,
  });
  const v = knockbackVector(
    magnitude * getPhysicsTuning().knockbackGlobalScale,
    1,
    0
  );
  return Math.hypot(v.x, v.y);
}

describe('recalibrated archetype masses', () => {
  it('covers every shape and has no leftovers from the old scale', () => {
    expect(SHAPES.length).toBe(20);
    for (const spec of SHAPES) {
      expect(PRE_RECALIBRATION_MASS[spec.id]).toBeTypeOf('number');
      expect(spec.mass).toBeLessThan(PRE_RECALIBRATION_MASS[spec.id]);
    }
  });

  it('keeps every shape inside its archetype band', () => {
    for (const spec of SHAPES) {
      const [lo, hi] = CLASS_BANDS[spec.archetypeClass];
      expect(spec.mass, `${spec.id} (${spec.archetypeClass})`).toBeGreaterThanOrEqual(lo);
      expect(spec.mass, `${spec.id} (${spec.archetypeClass})`).toBeLessThanOrEqual(hi);
    }
  });

  it('lowers every mass onto the new scale', () => {
    const ratios = SHAPES.map(
      (spec) => spec.mass / PRE_RECALIBRATION_MASS[spec.id]
    );
    for (const r of ratios) {
      expect(r).toBeGreaterThan(0.2);
      expect(r).toBeLessThan(0.4);
    }
    // NOT a uniform multiply: the rescale targeted archetype bands, so per-shape
    // factors legitimately span ~0.26 (TORUS) .. ~0.34 (VALKYRIE). Only the mean
    // lands on the headline 0.309 figure.
    const oldMean =
      Object.values(PRE_RECALIBRATION_MASS).reduce((a, b) => a + b, 0) /
      SHAPES.length;
    const newMean = SHAPES.reduce((a, s) => a + s.mass, 0) / SHAPES.length;
    expect(newMean / oldMean).toBeCloseTo(0.309, 2);
  });

  it('preserves relative weight order within each archetype', () => {
    // Members of a class were rescaled as a group, so no shape leapfrogged a
    // classmate. Ties are allowed (all five TECH shapes now share 1.05).
    const byClass = new Map<FighterClass, typeof SHAPES>();
    for (const spec of SHAPES) {
      const list = byClass.get(spec.archetypeClass) ?? [];
      list.push(spec);
      byClass.set(spec.archetypeClass, list);
    }
    for (const [cls, list] of byClass) {
      const sortedOld = [...list].sort(
        (a, b) => PRE_RECALIBRATION_MASS[a.id] - PRE_RECALIBRATION_MASS[b.id]
      );
      for (let i = 1; i < sortedOld.length; i++) {
        expect(
          sortedOld[i].mass,
          `${cls}: ${sortedOld[i - 1].id} vs ${sortedOld[i].id}`
        ).toBeGreaterThanOrEqual(sortedOld[i - 1].mass);
      }
    }
  });

  it('keeps the archetypes strictly separated by weight', () => {
    const massesOf = (cls: FighterClass): number[] =>
      SHAPES.filter((s) => s.archetypeClass === cls).map((s) => s.mass);
    const heavy = massesOf('heavy');
    const tech = massesOf('tech');
    const speed = massesOf('speed');
    const bounce = massesOf('bounce');
    // Heavy > tech > speed/bounce, so momentum duels and body checks read in the
    // intended direction for every possible pairing.
    expect(Math.min(...heavy)).toBeGreaterThan(Math.max(...tech));
    expect(Math.min(...tech)).toBeGreaterThan(Math.max(...speed));
    expect(Math.min(...tech)).toBeGreaterThan(Math.max(...bounce));
  });

  it('keeps TORUS (donut) a BOUNCE-class body and BLOCKY (square) a HEAVY body', () => {
    const donut = SHAPES.find((s) => s.id === 'donut')!;
    const square = SHAPES.find((s) => s.id === 'square')!;
    expect(donut.archetypeClass).toBe('bounce');
    expect(square.archetypeClass).toBe('heavy');
    // Heavy must still out-mass bounce for the momentum duel to read correctly.
    expect(square.mass).toBeGreaterThan(donut.mass);
  });
});

describe('knockbackGlobalScale preserves launch feel', () => {
  it('is within the derived minimax bound of the legacy solver', () => {
    const tuning = getPhysicsTuning();
    expect(tuning.knockbackGlobalScale).toBeCloseTo(0.1062, 4);

    // Worst per-shape deviation across the whole roster at full health.
    let worst = 0;
    for (const spec of SHAPES) {
      const legacy = legacyLaunch(PRE_RECALIBRATION_MASS[spec.id], 20);
      const modern = modernLaunch(spec.mass, 20);
      worst = Math.max(worst, Math.abs(modern / legacy - 1));
    }
    // The two mass curves differ in shape, so no single G matches all 20 exactly;
    // 0.1062 is the minimax optimum. Anything above ~10% means the scale drifted.
    expect(worst).toBeLessThan(0.11);
  });

  it('is a better fit than the naive midpoints either side of it', () => {
    const worstFor = (g: number): number => {
      let worst = 0;
      for (const spec of SHAPES) {
        const legacy = legacyLaunch(PRE_RECALIBRATION_MASS[spec.id], 20);
        const { magnitude } = computeWeightScaledKnockback({
          weaponBaseKnockback: 20,
          weaponKnockbackScaling: 20,
          missingHpRatio: 0,
          targetMass: spec.mass,
        });
        worst = Math.max(worst, Math.abs((magnitude * g) / legacy - 1));
      }
      return worst;
    };
    const chosen = worstFor(getPhysicsTuning().knockbackGlobalScale);
    expect(chosen).toBeLessThan(worstFor(0.1));
    expect(chosen).toBeLessThan(worstFor(0.108));
    expect(chosen).toBeLessThan(worstFor(0.115));
  });

  it('launches heavier shapes less far than lighter ones', () => {
    const heavy = SHAPES.find((s) => s.id === 'pentagon')!;
    const light = SHAPES.find((s) => s.id === 'ghost')!;
    expect(modernLaunch(heavy.mass, 20)).toBeLessThan(
      modernLaunch(light.mass, 20)
    );
  });

  it('still ramps launch with missing HP on the new mass scale', () => {
    const spec = SHAPES.find((s) => s.id === 'square')!;
    const atFull = computeWeightScaledKnockback({
      weaponBaseKnockback: 20,
      weaponKnockbackScaling: 20,
      missingHpRatio: 0,
      targetMass: spec.mass,
    });
    const atLow = computeWeightScaledKnockback({
      weaponBaseKnockback: 20,
      weaponKnockbackScaling: 20,
      missingHpRatio: 0.9,
      targetMass: spec.mass,
    });
    expect(atLow.magnitude).toBeGreaterThan(atFull.magnitude);
    // The rational divisor is what makes mass matter at all.
    expect(atFull.massDivisor).toBeCloseTo(spec.mass * 0.65 + 0.35, 6);
  });
});

describe('recalibrated reference mass', () => {
  it('matches the mean of the new roster rather than the old one', () => {
    const mean =
      SHAPES.reduce((sum, s) => sum + s.mass, 0) / SHAPES.length;
    expect(getPhysicsTuning().referenceMass).toBeCloseTo(mean, 1);
    expect(mean).toBeLessThan(1.3);
  });

  it('leaves the spin torque reference equivalent to the legacy constant', () => {
    // Fighter torque uses `referenceMass / effectiveMass`; rescaling both by the
    // same factor must leave spin unchanged.
    const ratio = 0.309;
    const legacy = LEGACY_REFERENCE_MASS / 3.4;
    const modern = getPhysicsTuning().referenceMass / (3.4 * ratio);
    expect(modern).toBeCloseTo(legacy, 1);
  });
});

/* -------------------------------------------------------------------------- */
/*  Tunneling margin at the shipped 90 Hz fixed step                           */
/* -------------------------------------------------------------------------- */

/**
 * `BattleScene.computeStepSubsteps` gates CCD on real need. These tests pin the
 * arithmetic that makes that gate cheap: at 90 Hz, the velocities the game
 * actually authors never require subdivision for a full-size fighter, so the
 * common path stays a single `world.step`.
 *
 * Scale factors mirror `BattleScene.fighterRadius` / `Fighter.createGeometric
 * MatterBody` (minion 0.78, boss 1.7).
 */
const MINION_SCALE = 0.78;
const BOSS_SCALE = 1.7;
const BOSS_RADIUS = 68;
const FIXED_STEP_MS = 1000 / 90;
const MATTER_BASE_MS = 1000 / 60;

/** Distance a Matter velocity covers in one fixed tick, in px. */
function displacementPerTick(velocityStep: number): number {
  return Math.abs(velocityStep) * (FIXED_STEP_MS / MATTER_BASE_MS);
}

/** Loosest velocity any `setVelocity` clamp in BattleScene can author. */
const MAX_AUTHORED_VELOCITY_STEP = 32;

describe('CCD gate at 90 Hz', () => {
  it('needs no subdivision at the global fighter speed cap', () => {
    const cap = getPhysicsTuning().maxFighterSpeedStep;
    const disp = displacementPerTick(cap);
    for (const spec of SHAPES) {
      const extent = spec.radius * 2;
      expect(
        computeCcdSubsteps(disp, extent, extent),
        `${spec.id} at the speed cap`
      ).toBe(1);
    }
  });

  it('needs no subdivision for full-size fighters even at the extreme authored clamp', () => {
    // Bumper rebound, body check, hydroplane strips and spring pads all clamp to
    // ±32 steps (~1,920 px/s), nearly 3x the takeHit cap. A full-size fighter
    // still stays inside the CCD budget, which is why the gate normally returns 1.
    const disp = displacementPerTick(MAX_AUTHORED_VELOCITY_STEP);
    for (const spec of SHAPES) {
      const extent = spec.radius * 2;
      expect(
        computeCcdSubsteps(disp, extent, extent),
        `${spec.id} at ±32 steps`
      ).toBe(1);
      expect(disp).toBeLessThan(CCD_DISPLACEMENT_FRACTION * extent);
    }
  });

  it('needs no subdivision for the boss at any authored velocity', () => {
    const extent = BOSS_RADIUS * BOSS_SCALE * 2;
    expect(
      computeCcdSubsteps(
        displacementPerTick(MAX_AUTHORED_VELOCITY_STEP),
        extent,
        extent
      )
    ).toBe(1);
  });

  it('subdivides for minions at the extreme clamp, but stays bounded', () => {
    // The one real case: a minion's smaller extent puts it just over budget at
    // ±32 steps, so the tick subdivides. Bounded well under the ceiling.
    let worst = 1;
    for (const spec of SHAPES) {
      const extent = spec.radius * MINION_SCALE * 2;
      const n = computeCcdSubsteps(
        displacementPerTick(MAX_AUTHORED_VELOCITY_STEP),
        extent,
        extent
      );
      expect(n).toBeGreaterThan(0);
      expect(n).toBeLessThanOrEqual(MAX_CCD_SUBSTEPS);
      worst = Math.max(worst, n);
    }
    expect(worst).toBe(2);
  });

  it('grows monotonically with speed and clamps at the substep ceiling', () => {
    const extent = 29 * MINION_SCALE * 2;
    const speeds = [11, 32, 64, 200, 1000, 1e6];
    let prevN = 0;
    let prevV = 0;
    for (const v of speeds) {
      const n = computeCcdSubsteps(displacementPerTick(v), extent, extent);
      expect(n, `v=${v}`).toBeGreaterThanOrEqual(1);
      expect(n, `v=${v}`).toBeLessThanOrEqual(MAX_CCD_SUBSTEPS);
      expect(
        n,
        `v=${v} needs ${n} substeps but slower v=${prevV} needed ${prevN}`
      ).toBeGreaterThanOrEqual(prevN);
      prevN = n;
      prevV = v;
    }
    // Absurd speeds saturate at the ceiling rather than subdividing forever.
    expect(
      computeCcdSubsteps(displacementPerTick(1000), extent, extent)
    ).toBe(MAX_CCD_SUBSTEPS);
  });

  it('fails safe on a degenerate zero-extent body', () => {
    expect(computeCcdSubsteps(5, 0, 0)).toBe(MAX_CCD_SUBSTEPS);
    expect(computeCcdSubsteps(0, 40, 40)).toBe(1);
  });
});
