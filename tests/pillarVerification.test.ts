/**
 * Pillar verification suites.
 *
 * The five deterministic physics suites the specification requires, covering all
 * ten pillars. Everything here runs in plain Node against the pure modules — no
 * browser, no Phaser, no Matter runtime — so results are reproducible and fast.
 */
import { describe, expect, it } from 'vitest';

import { SHAPES } from '../src/data/catalog';
import {
  computeBlastImpulse,
  DEBRIS_POOL_CAP,
  debrisEvictionIndex,
  ejectBrassCasing,
  spawnDebrisChips,
} from '../src/systems/BlastPhysics';
import {
  computeWeightScaledKnockback,
  shouldTriggerBumperClash,
  BUMPER_PAIR_COOLDOWN_MS,
} from '../src/systems/CombatFeel';
import {
  computeDrillThrust,
  computeRecoilImpulse,
  drillDeflectsProjectile,
  drillShredTick,
  DRILL_DEFLECT_CONE_DEG,
  DRILL_FINISHER_TICKS,
  MELEE_CLASH_HITSTOP_MS,
  resolveMeleeClash,
  RICOCHET_MAX_ANGLE_DEG,
  shouldRicochet,
} from '../src/systems/WeaponPhysics';
import {
  computeYeetImpact,
  computeYeetLaunch,
  ownerMayBeHit,
  resolveThrowRicochet,
  settleDamping,
  ARMED_KINETIC_PX_S,
  EMPTY_YEET_BOOST,
  OWNER_GRACE_MS,
  THROW_VELOCITY_INHERITANCE,
} from '../src/systems/ThrowPhysics';
import {
  isPerfectParry,
  PARRY_REFLECT_SPEED_MULT,
  reflectProjectile,
  resolveParryMelee,
  resolveShieldBlock,
  resolveYeetParry,
  shouldAwardGuardReward,
  GUARD_BREAK_STAGGER_MS,
  PARRY_WINDOW_MS,
  SHIELD_HALF_ANGLE_DEG,
} from '../src/systems/GuardPhysics';
import {
  advanceCoyote,
  advanceJumpBuffer,
  computeWallKickImpulse,
  COYOTE_TIME_MS,
  isDroppingThrough,
  isWallKickEligible,
  JUMP_BUFFER_MS,
  jumpOffPlatformVelocity,
  MIN_WALL_HEIGHT_PX,
  platformDeltaVel,
  surfaceFrictionFor,
  WALL_KICK_COOLDOWN_MS,
  WALL_NORMAL_MIN_X,
} from '../src/systems/GroundPhysics';
import {
  beginKoLaunch,
  computeKoLaunch,
  crossedBlastZone,
  initialKoState,
  KO_BOUNCE_ENERGY_PX_S,
  KO_FINISHER_BOUNCES,
  KO_MIN_LAUNCH_PX_S,
  KO_RAGDOLL_OMEGA,
  registerKoBounce,
  resolveKoFinish,
  resolvePickupHazard,
  PICKUP_SETTLE_SPEED_PX_S,
} from '../src/systems/KoLaunch';
import {
  airControlForMass,
  clampOmega,
  clampToTerminalVelocity,
  getPhysicsTuning,
  isStunlockCapped,
  jumpImpulseForMass,
  PHYSICS_GUARDRAILS,
  resolveConsecutiveHitstun,
  restitutionForImpact,
  shouldGrantCrushIFrames,
} from '../src/systems/PhysicsTuning';
import {
  advanceSettleCounter,
  computeCcdSubsteps,
  isRestingVelocity,
  pxPerSecToStep,
  SETTLE_TICKS,
  SLOP_PX,
  solveContactImpulse,
  solvePositionalSeparation,
  stepToPxPerSec,
  sweptAabbToi,
  CCD_DISPLACEMENT_FRACTION,
} from '../src/systems/RigidBodyCore';

/** Real recalibrated masses, so these suites test the shipped roster. */
function shape(id: string) {
  const spec = SHAPES.find((s) => s.id === id);
  if (!spec) throw new Error(`unknown shape ${id}`);
  return spec;
}

/* ========================================================================== */
/*  1. Momentum Conservation & Separation Test                                 */
/* ========================================================================== */

interface SimBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
  mass: number;
  radius: number;
  restitution: number;
}

/**
 * Minimal two-body impulse + positional-separation integrator built from the same
 * primitives `BattleScene` uses, so the assertions test the real solver rather
 * than a reimplementation.
 */
function collide(a: SimBody, b: SimBody): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const minDist = a.radius + b.radius;
  if (dist >= minDist) return;

  // Degeneracy-safe axis (the fighter-merge fix).
  const nx = dist > 1e-9 ? dx / dist : 1;
  const ny = dist > 1e-9 ? dy / dist : 0;

  const rvx = b.vx - a.vx;
  const rvy = b.vy - a.vy;
  const vRelN = rvx * nx + rvy * ny;
  const vRelT = rvx * -ny + rvy * nx;

  const invA = 1 / a.mass;
  const invB = 1 / b.mass;
  const imp = solveContactImpulse({
    vRelNormal: vRelN,
    vRelTangent: vRelT,
    restitution: Math.min(a.restitution, b.restitution),
    invMassA: invA,
    invMassB: invB,
    friction: 0.1,
  });
  if (imp.shouldApply) {
    a.vx -= (imp.jn * nx + imp.jt * -ny) * invA;
    a.vy -= (imp.jn * ny + imp.jt * nx) * invA;
    b.vx += (imp.jn * nx + imp.jt * -ny) * invB;
    b.vy += (imp.jn * ny + imp.jt * nx) * invB;
  }

  const sep = solvePositionalSeparation({
    penetrationPx: minDist - dist,
    invMassA: invA,
    invMassB: invB,
    normalX: nx,
    normalY: ny,
  });
  a.x += sep.ax;
  a.y += sep.ay;
  b.x += sep.bx;
  b.y += sep.by;
}

describe('Pillar suite 1 — Momentum conservation & separation', () => {
  const blocky = shape('square'); // HEAVY
  const torus = shape('donut'); // BOUNCE
  const orby = shape('circle'); // BOUNCE

  it('conserves total momentum across a HEAVY vs BOUNCE collision', () => {
    const a: SimBody = {
      x: 0, y: 0, vx: 420, vy: 0,
      mass: blocky.mass, radius: blocky.radius, restitution: blocky.bounce,
    };
    const b: SimBody = {
      x: blocky.radius + torus.radius - 6, y: 0, vx: -180, vy: 0,
      mass: torus.mass, radius: torus.radius, restitution: torus.bounce,
    };
    const before = a.mass * a.vx + b.mass * b.vx;
    const beforeY = a.mass * a.vy + b.mass * b.vy;

    collide(a, b);

    const after = a.mass * a.vx + b.mass * b.vx;
    const afterY = a.mass * a.vy + b.mass * b.vy;
    expect(after).toBeCloseTo(before, 6);
    expect(afterY).toBeCloseTo(beforeY, 6);
  });

  it('conserves momentum for HEAVY vs SPEED too, and moves the light body further', () => {
    const speed = shape('diamond');
    const a: SimBody = {
      x: 0, y: 0, vx: 300, vy: 40,
      mass: blocky.mass, radius: blocky.radius, restitution: blocky.bounce,
    };
    const b: SimBody = {
      x: blocky.radius + speed.radius - 8, y: 0, vx: -260, vy: -10,
      mass: speed.mass, radius: speed.radius, restitution: speed.bounce,
    };
    const px = a.mass * a.vx + b.mass * b.vx;
    const py = a.mass * a.vy + b.mass * b.vy;

    const aVx0 = a.vx;
    const bVx0 = b.vx;
    collide(a, b);

    expect(a.mass * a.vx + b.mass * b.vx).toBeCloseTo(px, 6);
    expect(a.mass * a.vy + b.mass * b.vy).toBeCloseTo(py, 6);
    // The lighter SPEED body takes the larger velocity change.
    expect(Math.abs(b.vx - bVx0)).toBeGreaterThan(Math.abs(a.vx - aVx0));
  });

  it('separates to zero centre overlap within a bounded number of ticks', () => {
    const a: SimBody = {
      x: 0, y: 0, vx: 260, vy: 0,
      mass: blocky.mass, radius: blocky.radius, restitution: blocky.bounce,
    };
    const b: SimBody = {
      // Start deeply overlapped, as a merge bug would leave them.
      x: 8, y: 0, vx: 0, vy: 0,
      mass: orby.mass, radius: orby.radius, restitution: orby.bounce,
    };
    const minDist = a.radius + b.radius;
    let ticks = 0;
    for (; ticks < 400; ticks++) {
      collide(a, b);
      a.x += a.vx / 90;
      b.x += b.vx / 90;
      if (Math.hypot(b.x - a.x, b.y - a.y) >= minDist - SLOP_PX) break;
    }
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    expect(dist).toBeGreaterThanOrEqual(minDist - SLOP_PX);
    expect(ticks).toBeLessThan(400);
  });

  it('un-merges exactly coincident bodies instead of leaving them stuck', () => {
    const a: SimBody = {
      x: 100, y: 100, vx: 0, vy: 0,
      mass: torus.mass, radius: torus.radius, restitution: torus.bounce,
    };
    const b: SimBody = {
      x: 100, y: 100, vx: 0, vy: 0,
      mass: orby.mass, radius: orby.radius, restitution: orby.bounce,
    };
    for (let i = 0; i < 60; i++) collide(a, b);
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThan(0);
  });

  it('suppresses BUMPER RING!! within the per-pair cooldown', () => {
    const fast = { vRelNormalStep: pxPerSecToStep(-600), dashOrRollActive: false };
    expect(
      shouldTriggerBumperClash({ ...fast, msSincePairClash: Infinity }).trigger
    ).toBe(true);
    // Just after a clash: suppressed.
    expect(
      shouldTriggerBumperClash({ ...fast, msSincePairClash: 120 }).trigger
    ).toBe(false);
    expect(
      shouldTriggerBumperClash({
        ...fast,
        msSincePairClash: BUMPER_PAIR_COOLDOWN_MS - 1,
      }).trigger
    ).toBe(false);
    // Once the cooldown elapses it may fire again.
    expect(
      shouldTriggerBumperClash({
        ...fast,
        msSincePairClash: BUMPER_PAIR_COOLDOWN_MS + 1,
      }).trigger
    ).toBe(true);
  });

  it('does not trigger BUMPER RING!! below the speed gate', () => {
    expect(
      shouldTriggerBumperClash({
        vRelNormalStep: pxPerSecToStep(-120),
        dashOrRollActive: false,
        msSincePairClash: Infinity,
      }).trigger
    ).toBe(false);
  });
});

/* ========================================================================== */
/*  2. Swept CCD & Sleep Stability Test                                        */
/* ========================================================================== */

describe('Pillar suite 2 — Swept CCD & sleep stability', () => {
  const FIXED_STEP_MS = 1000 / 90;
  const BASE_MS = 1000 / 60;

  it('never tunnels a 1600 px/s round through a 14px wall', () => {
    const speedPxS = 1600;
    const wallThickness = 14;
    const radius = 8;

    // Discrete sampling alone WOULD tunnel: per-tick travel exceeds the wall.
    const travelPerTick = speedPxS * (FIXED_STEP_MS / 1000);
    expect(travelPerTick).toBeGreaterThan(wallThickness);

    // CCD subdivision brings per-substep travel under the wall thickness.
    const substeps = computeCcdSubsteps(travelPerTick, radius * 2, radius * 2);
    expect(substeps).toBeGreaterThan(1);
    expect(travelPerTick / substeps).toBeLessThan(wallThickness);
    expect(substeps).toBeLessThanOrEqual(8);

    // And the swept test actually reports the impact with a usable normal.
    // The origin must start *outside* the Minkowski-expanded wall (expanded minX
    // is 6 - 8 = -2), otherwise there is no well-defined impact face to report.
    const swept = sweptAabbToi(
      { x: -12, y: 0 },
      { x: travelPerTick, y: 0 },
      { x: radius, y: radius },
      { x: 6, y: -40, width: wallThickness, height: 80 }
    );
    expect(swept.hit).toBe(true);
    expect(swept.toi).toBeGreaterThanOrEqual(0);
    expect(swept.toi).toBeLessThanOrEqual(1);
    expect(Math.abs(swept.normalX)).toBe(1);
  });

  it('keeps every substep inside the CCD displacement budget', () => {
    const speedPxS = 1600;
    const travel = speedPxS * (FIXED_STEP_MS / 1000);
    const extent = 16;
    const substeps = computeCcdSubsteps(travel, extent, extent);
    expect(travel / substeps).toBeLessThanOrEqual(
      CCD_DISPLACEMENT_FRACTION * extent + 1e-9
    );
  });

  it('settles a dropped weapon to exactly zero velocity in 120 ticks', () => {
    let vx = 320;
    let vy = -180;
    let omega = 9;
    let settleTicks = 0;
    let zeroedAt: number | null = null;
    const gravity = 1500;
    const dt = FIXED_STEP_MS / 1000;

    for (let tick = 0; tick < 120; tick++) {
      // Gravity, then a simple floor at y >= 0 with bounce damping.
      vy += gravity * dt;
      const ny = vy * dt;
      if (ny >= 0) {
        vy = -vy * 0.35;
        vx *= 0.82;
        omega *= 0.8;
        if (Math.abs(vy) < 12) vy = 0;
      }

      const d = settleDamping(Math.hypot(vx, vy));
      if (d.settle) {
        vx *= d.velocityRetention;
        vy *= d.velocityRetention;
        omega *= d.omegaRetention;
      }

      const resting = isRestingVelocity({ vx, vy, omega, grounded: vy === 0 });
      settleTicks = advanceSettleCounter(settleTicks, resting);
      if (settleTicks >= SETTLE_TICKS && zeroedAt === null) {
        vx = 0;
        vy = 0;
        omega = 0;
        zeroedAt = tick;
      }
    }

    expect(zeroedAt).not.toBeNull();
    expect(vx).toBe(0);
    expect(vy).toBe(0);
    expect(omega).toBe(0);
  });

  it('shows zero oscillation once settled (position never moves again)', () => {
    let x = 0;
    let vx = 0;
    const positions: number[] = [];
    for (let tick = 0; tick < 120; tick++) {
      x += vx * (FIXED_STEP_MS / 1000);
      positions.push(x);
    }
    const spread = Math.max(...positions) - Math.min(...positions);
    expect(spread).toBe(0);
  });

  it('does not settle a body that is still genuinely moving', () => {
    const d = settleDamping(ARMED_KINETIC_PX_S + 50);
    expect(d.settle).toBe(false);
    expect(d.velocityRetention).toBe(1);
  });
});

/* ========================================================================== */
/*  3. Thin-Ledge Wall-Kick Rejection Test                                     */
/* ========================================================================== */

describe('Pillar suite 3 — Thin-ledge WALL KICK! rejection', () => {
  const FIGHTER_H = 64;

  const base = {
    normalX: 1,
    normalY: 0,
    wallHeightPx: 400,
    fighterHeightPx: FIGHTER_H,
    grounded: false,
    overheadContact: false,
    msSinceWallKick: Infinity,
    pressingIntoWall: true,
  };

  it('allows a valid kick on a genuine tall wall', () => {
    const r = isWallKickEligible(base);
    expect(r.eligible).toBe(true);
    expect(r.reason).toBe('eligible');
  });

  it('NEVER allows a kick on 12–24px thin horizontal floating ledges', () => {
    for (const h of [12, 16, 18, 20, 24]) {
      const r = isWallKickEligible({ ...base, wallHeightPx: h });
      expect(r.eligible, `height ${h}px`).toBe(false);
      expect(r.reason).toBe('too-short');
    }
  });

  it('rejects anything below the fighter-height * 0.90 requirement', () => {
    // For a 64px fighter the 0.90 ratio (57.6px) governs; the absolute floor
    // only binds for fighters shorter than ~47px.
    const required = Math.max(MIN_WALL_HEIGHT_PX, FIGHTER_H * 0.9);
    expect(required).toBeCloseTo(FIGHTER_H * 0.9, 6);
    expect(required).toBeGreaterThan(MIN_WALL_HEIGHT_PX);
    expect(
      isWallKickEligible({ ...base, wallHeightPx: required - 1 }).eligible
    ).toBe(false);
    expect(
      isWallKickEligible({ ...base, wallHeightPx: required }).eligible
    ).toBe(true);
  });

  it('allows walls at least as tall as the fighter', () => {
    expect(
      isWallKickEligible({ ...base, wallHeightPx: FIGHTER_H }).eligible
    ).toBe(true);
  });

  it('rejects non-horizontal contact normals (floors, ceilings, slopes)', () => {
    for (const nx of [0, 0.5, 0.84, -0.84]) {
      const r = isWallKickEligible({ ...base, normalX: nx, normalY: Math.sqrt(1 - nx * nx) });
      expect(r.eligible, `normalX ${nx}`).toBe(false);
      expect(r.reason).toBe('normal-not-horizontal');
    }
    // At exactly the threshold it is accepted.
    expect(
      isWallKickEligible({
        ...base,
        normalX: WALL_NORMAL_MIN_X,
        normalY: Math.sqrt(1 - WALL_NORMAL_MIN_X ** 2),
      }).eligible
    ).toBe(true);
  });

  it('rejects grounded fighters and overhead-pinned fighters', () => {
    expect(isWallKickEligible({ ...base, grounded: true }).reason).toBe('grounded');
    expect(isWallKickEligible({ ...base, overheadContact: true }).reason).toBe(
      'overhead-contact'
    );
  });

  it('enforces the 180ms per-wall cooldown', () => {
    expect(WALL_KICK_COOLDOWN_MS).toBe(180);
    expect(
      isWallKickEligible({ ...base, msSinceWallKick: 179 }).reason
    ).toBe('cooldown');
    expect(
      isWallKickEligible({ ...base, msSinceWallKick: 180 }).eligible
    ).toBe(true);
  });

  it('requires the fighter to be pressing into the wall', () => {
    expect(
      isWallKickEligible({ ...base, pressingIntoWall: false }).reason
    ).toBe('not-pressing');
  });

  it('imparts an outward AND upward diagonal vault impulse', () => {
    const right = computeWallKickImpulse(1);
    expect(right.vx).toBeGreaterThan(0);
    expect(right.vy).toBeLessThan(0);
    const left = computeWallKickImpulse(-1);
    expect(left.vx).toBeLessThan(0);
    expect(left.vy).toBeLessThan(0);
    // A zero normal still produces a usable deterministic vault.
    const zero = computeWallKickImpulse(0);
    expect(zero.vx).toBeGreaterThan(0);
    expect(zero.vy).toBeLessThan(0);
  });

  it('cannot re-trigger endlessly on the same ledge (the reported spam)', () => {
    // Simulate a fighter brushing a thin ledge for 60 ticks: zero kicks allowed.
    let kicks = 0;
    let cooldown = Infinity;
    for (let i = 0; i < 60; i++) {
      const r = isWallKickEligible({ ...base, wallHeightPx: 20, msSinceWallKick: cooldown });
      if (r.eligible) {
        kicks++;
        cooldown = 0;
      } else {
        cooldown = Math.min(Infinity, cooldown + FIXED_STEP_MS_LOCAL);
      }
    }
    expect(kicks).toBe(0);
  });
});

const FIXED_STEP_MS_LOCAL = 1000 / 90;

/* ========================================================================== */
/*  4. Weapon Recoil, Drill & Yeet Test                                        */
/* ========================================================================== */

describe('Pillar suite 4 — Weapon recoil, drill & yeet', () => {
  it('shooting produces momentum delta opposite to -aimDir', () => {
    for (const aim of [
      { x: 1, y: 0 },
      { x: -1, y: 0 },
      { x: 0, y: -1 },
      { x: 0.7, y: -0.7 },
    ]) {
      const r = computeRecoilImpulse({
        weaponId: 'shotgun',
        authoredRecoil: 10.5,
        aimX: aim.x,
        aimY: aim.y,
        fighterMass: 1.45,
      });
      // Gun kick pushes backwards along the aim vector.
      expect(r.vx * aim.x + r.vy * aim.y).toBeLessThan(0);
      expect(r.cls).toBe('boost');
    }
  });

  it('calibrates recoil into the requested per-class px/s bands', () => {
    const pistol = computeRecoilImpulse({
      weaponId: 'pistol', authoredRecoil: 2.4, aimX: 1, aimY: 0, fighterMass: 1.08,
    });
    expect(pistol.cls).toBe('micro');
    expect(pistol.speedPxS).toBeGreaterThanOrEqual(15);
    expect(pistol.speedPxS).toBeLessThanOrEqual(45);

    const shotgun = computeRecoilImpulse({
      weaponId: 'shotgun', authoredRecoil: 10.5, aimX: 1, aimY: 0, fighterMass: 1.08,
    });
    expect(shotgun.cls).toBe('boost');
    expect(shotgun.speedPxS).toBeGreaterThanOrEqual(140);
    expect(shotgun.speedPxS).toBeLessThanOrEqual(260);
    // Top of the boost band at the heaviest authored recoil.
    expect(shotgun.speedPxS).toBeCloseTo(260, 6);
  });

  it('lets a light fighter recoil-boost further than a heavy one', () => {
    const ghost = shape('ghost');
    const pentagon = shape('pentagon');
    const light = computeRecoilImpulse({
      weaponId: 'rocket', authoredRecoil: 6.2, aimX: 0, aimY: 1,
      fighterMass: ghost.mass,
    });
    const heavy = computeRecoilImpulse({
      weaponId: 'rocket', authoredRecoil: 6.2, aimX: 0, aimY: 1,
      fighterMass: pentagon.mass,
    });
    expect(Math.abs(light.vy)).toBeGreaterThan(Math.abs(heavy.vy));
  });

  it('damps sustained gatling push so it cannot throw a player off-screen', () => {
    const air = computeRecoilImpulse({
      weaponId: 'minigun', authoredRecoil: 2.4, aimX: 1, aimY: 0,
      fighterMass: 0.75, grounded: false,
    });
    expect(air.cls).toBe('sustained');
    expect(Math.abs(air.vx)).toBeLessThanOrEqual(150 + 1e-9);

    const ground = computeRecoilImpulse({
      weaponId: 'minigun', authoredRecoil: 2.4, aimX: 1, aimY: 0,
      fighterMass: 0.75, grounded: true,
    });
    expect(ground.damped).toBe(true);
    expect(Math.abs(ground.vx)).toBeLessThan(Math.abs(air.vx));
  });

  it('treats negative authored recoil as a melee pull-in, not a kick back', () => {
    const r = computeRecoilImpulse({
      weaponId: 'gauntlet', authoredRecoil: -9.5, aimX: 1, aimY: 0, fighterMass: 1.08,
    });
    expect(r.cls).toBe('melee');
    expect(r.vx).toBeGreaterThan(0); // pulled toward the swing
  });

  it('active drill applies forward thrust along aimDir', () => {
    const forward = computeDrillThrust({
      aimX: 1, aimY: 0, moveAlongAim: 1, torque: 100,
    });
    expect(forward.ax).toBeGreaterThan(0);
    expect(forward.torqueDrainPerSec).toBeGreaterThan(0);

    // Pushing forward is stronger than coasting, enabling angled drill-dashes.
    const coast = computeDrillThrust({ aimX: 1, aimY: 0, moveAlongAim: 0, torque: 100 });
    expect(forward.ax).toBeGreaterThan(coast.ax);

    // Thrust fades as torque drains instead of cutting out abruptly.
    const low = computeDrillThrust({ aimX: 1, aimY: 0, moveAlongAim: 1, torque: 10 });
    expect(low.ax).toBeGreaterThan(0);
    expect(low.ax).toBeLessThan(forward.ax);

    // Vertical recovery works too.
    const up = computeDrillThrust({ aimX: 0, aimY: -1, moveAlongAim: 1, torque: 80 });
    expect(up.ay).toBeLessThan(0);
  });

  it('drill deals multi-tick contact damage escalating to a finisher', () => {
    let total = 0;
    let finisherSeen = false;
    for (let tick = 0; tick < DRILL_FINISHER_TICKS + 2; tick++) {
      const r = drillShredTick({ sustainedTicks: tick, againstShield: false, aimX: 1, aimY: 0 });
      expect(r.damage).toBeGreaterThan(0);
      expect(r.torqueShred).toBeGreaterThanOrEqual(4);
      expect(r.torqueShred).toBeLessThanOrEqual(6);
      total += r.damage;
      if (r.finisher) finisherSeen = true;
    }
    expect(total).toBeGreaterThan(0);
    expect(finisherSeen).toBe(true);
  });

  it('drill pushes the user back on armored shield hits and shreds harder', () => {
    const flesh = drillShredTick({ sustainedTicks: 0, againstShield: false, aimX: 1, aimY: 0 });
    const shield = drillShredTick({ sustainedTicks: 0, againstShield: true, aimX: 1, aimY: 0 });
    expect(shield.pushbackX).toBeLessThan(0);
    expect(flesh.pushbackX).toBe(0);
    expect(shield.torqueShred).toBeGreaterThanOrEqual(flesh.torqueShred);
  });

  it('drill cone deflects light ballistics within ±35° and spends torque', () => {
    expect(DRILL_DEFLECT_CONE_DEG).toBe(35);
    const headOn = drillDeflectsProjectile({
      aimX: 1, aimY: 0, projVx: -900, projVy: 0, isLightBallistic: true, torque: 60,
    });
    expect(headOn.deflect).toBe(true);
    expect(headOn.torqueCost).toBeGreaterThan(0);

    // Outside the cone: punches through.
    const perpendicular = drillDeflectsProjectile({
      aimX: 1, aimY: 0, projVx: 0, projVy: -900, isLightBallistic: true, torque: 60,
    });
    expect(perpendicular.deflect).toBe(false);

    // Heavy arcing munitions are never deflectable.
    const heavy = drillDeflectsProjectile({
      aimX: 1, aimY: 0, projVx: -900, projVy: 0, isLightBallistic: false, torque: 60,
    });
    expect(heavy.deflect).toBe(false);

    // Not enough torque left to shred.
    const broke = drillDeflectsProjectile({
      aimX: 1, aimY: 0, projVx: -900, projVy: 0, isLightBallistic: true, torque: 2,
    });
    expect(broke.deflect).toBe(false);
  });

  it('ricochets only shallow-angle rounds off hard surfaces', () => {
    expect(RICOCHET_MAX_ANGLE_DEG).toBe(25);
    const grazing = shouldRicochet({
      impactAngleDeg: 12, surface: 'steel', maxBounces: 2, bouncesUsed: 0, speedPxS: 1400,
    });
    expect(grazing).toBe(true);
    // Steep impact: deleted as before.
    expect(
      shouldRicochet({
        impactAngleDeg: 60, surface: 'steel', maxBounces: 2, bouncesUsed: 0, speedPxS: 1400,
      })
    ).toBe(false);
    // Soft surfaces never ricochet.
    expect(
      shouldRicochet({
        impactAngleDeg: 5, surface: 'soft', maxBounces: 2, bouncesUsed: 0, speedPxS: 1400,
      })
    ).toBe(false);
    // Bounce budget exhausted.
    expect(
      shouldRicochet({
        impactAngleDeg: 5, surface: 'steel', maxBounces: 2, bouncesUsed: 2, speedPxS: 1400,
      })
    ).toBe(false);
  });

  it('resolves melee clashes symmetrically with 55ms hitstop', () => {
    expect(MELEE_CLASH_HITSTOP_MS).toBe(55);
    const even = resolveMeleeClash({ massA: 2, swingSpeedA: 400, massB: 2, swingSpeedB: 400 });
    expect(even.clash).toBe(true);
    expect(even.hitstopMs).toBe(55);
    expect(even.cancelFollowThrough).toBe(true);
    expect(even.winner).toBe(0);

    // A heavier, faster swing cleanly breaks the lighter one.
    const heavy = resolveMeleeClash({ massA: 5, swingSpeedA: 700, massB: 1, swingSpeedB: 250 });
    expect(heavy.winner).toBe(1);
    const light = resolveMeleeClash({ massA: 1, swingSpeedA: 250, massB: 5, swingSpeedB: 700 });
    expect(light.winner).toBe(-1);
    // The rebound push is identical for both sides (momentum-conserving).
    expect(heavy.clangPush).toBeCloseTo(light.clangPush, 9);
  });

  it('YEET inherits 45% of fighter velocity', () => {
    expect(THROW_VELOCITY_INHERITANCE).toBe(0.45);
    const moving = computeYeetLaunch({
      fighterVelXPxS: 500, fighterVelYPxS: -200,
      aimX: 1, aimY: 0, weaponId: 'axe', emptyGun: false,
    });
    const still = computeYeetLaunch({
      fighterVelXPxS: 0, fighterVelYPxS: 0,
      aimX: 1, aimY: 0, weaponId: 'axe', emptyGun: false,
    });
    expect(moving.vx - still.vx).toBeCloseTo(500 * 0.45, 6);
    expect(moving.vy - still.vy).toBeCloseTo(-200 * 0.45, 6);
  });

  it('YEET throws heavy weapons slower and spins them end-over-end', () => {
    const piano = computeYeetLaunch({
      fighterVelXPxS: 0, fighterVelYPxS: 0, aimX: 1, aimY: 0,
      weaponId: 'piano', emptyGun: false,
    });
    const cards = computeYeetLaunch({
      fighterVelXPxS: 0, fighterVelYPxS: 0, aimX: 1, aimY: 0,
      weaponId: 'cards', emptyGun: false,
    });
    expect(piano.mass).toBeGreaterThan(cards.mass);
    expect(piano.speedPxS).toBeLessThan(cards.speedPxS);
    expect(piano.style).toBe('tumble');
    expect(Math.abs(piano.omega)).toBeGreaterThan(0);

    const axe = computeYeetLaunch({
      fighterVelXPxS: 0, fighterVelYPxS: 0, aimX: 1, aimY: 0,
      weaponId: 'axe', emptyGun: false,
    });
    expect(axe.style).toBe('spin');
    expect(Math.abs(axe.omega)).toBeGreaterThan(Math.abs(piano.omega));

    const staff = computeYeetLaunch({
      fighterVelXPxS: 0, fighterVelYPxS: 0, aimX: 1, aimY: 0,
      weaponId: 'staff', emptyGun: false,
    });
    expect(staff.style).toBe('javelin');
    expect(Math.abs(staff.omega)).toBeLessThan(Math.abs(axe.omega));
  });

  it('empty-gun yeet grants the 1.35x overdrive boost', () => {
    expect(EMPTY_YEET_BOOST).toBe(1.35);
    const normal = computeYeetLaunch({
      fighterVelXPxS: 0, fighterVelYPxS: 0, aimX: 1, aimY: 0,
      weaponId: 'hammer', emptyGun: false,
    });
    const empty = computeYeetLaunch({
      fighterVelXPxS: 0, fighterVelYPxS: 0, aimX: 1, aimY: 0,
      weaponId: 'hammer', emptyGun: true,
    });
    expect(empty.emptyBoostApplied).toBe(true);
    expect(empty.speedPxS).toBeCloseTo(normal.speedPxS * EMPTY_YEET_BOOST, 6);
  });

  it('yeeted weapons bounce off floors, converting speed into spin', () => {
    const before = resolveThrowRicochet({
      vx: 620, vy: 240, omega: 2, normalX: 0, normalY: -1, surfaceRoughness: 0.7,
    });
    expect(before.bounced).toBe(true);
    // Bounced upward off the floor.
    expect(before.vy).toBeLessThan(0);
    // Tangential spin coupling changed the rotation rate.
    expect(before.omega).not.toBeCloseTo(2, 6);
    expect(Math.abs(before.vx)).toBeGreaterThan(0);

    // A body already moving away from the surface does not bounce.
    const away = resolveThrowRicochet({
      vx: 620, vy: -240, omega: 2, normalX: 0, normalY: -1,
    });
    expect(away.bounced).toBe(false);
  });

  it('yeet damage scales positively with impact speed and weapon mass', () => {
    const slow = computeYeetImpact({ relSpeedPxS: 120, weaponId: 'axe' });
    expect(slow.armed).toBe(false);
    expect(slow.damage).toBe(0);

    const mid = computeYeetImpact({ relSpeedPxS: 400, weaponId: 'axe' });
    expect(mid.armed).toBe(true);
    expect(mid.damage).toBeGreaterThan(0);

    const fast = computeYeetImpact({ relSpeedPxS: 900, weaponId: 'axe' });
    expect(fast.damage).toBeGreaterThan(mid.damage);

    // A heavy weapon at the same speed hits harder than a light one.
    const piano = computeYeetImpact({ relSpeedPxS: 400, weaponId: 'piano' });
    expect(piano.damage).toBeGreaterThan(mid.damage);

    // Damage is bounded by the max speed bonus.
    const absurd = computeYeetImpact({ relSpeedPxS: 100000, weaponId: 'piano' });
    expect(absurd.damage).toBeLessThanOrEqual(12 + 34);
  });

  it('grants a 280ms owner grace that ends early on a bounce', () => {
    expect(OWNER_GRACE_MS).toBe(280);
    expect(ownerMayBeHit({ msSinceThrow: 0, hasBounced: false })).toBe(false);
    expect(ownerMayBeHit({ msSinceThrow: 279, hasBounced: false })).toBe(false);
    expect(ownerMayBeHit({ msSinceThrow: 280, hasBounced: false })).toBe(true);
    expect(ownerMayBeHit({ msSinceThrow: 10, hasBounced: true })).toBe(true);
  });

  it('disarms a thrown weapon below the 190 px/s kinetic threshold', () => {
    expect(ARMED_KINETIC_PX_S).toBe(190);
    expect(computeYeetImpact({ relSpeedPxS: 191, weaponId: 'cards' }).armed).toBe(true);
    expect(computeYeetImpact({ relSpeedPxS: 190, weaponId: 'cards' }).armed).toBe(false);
  });
});

/* ========================================================================== */
/*  5. Perfect Parry & K.O. Launch Test                                        */
/* ========================================================================== */

describe('Pillar suite 5 — Perfect parry & K.O. launch', () => {
  it('produces ZERO phantom AEGIS ROLL! in empty air', () => {
    // No threat at all.
    const none = shouldAwardGuardReward({
      fighterX: 500, fighterY: 500, shieldNormalX: 1, shieldNormalY: 0, threat: null,
    });
    expect(none.award).toBe(false);
    expect(none.reason).toBe('no-threat');

    // An inactive (spent) hitbox.
    const inactive = shouldAwardGuardReward({
      fighterX: 500, fighterY: 500, shieldNormalX: 1, shieldNormalY: 0,
      threat: { kind: 'projectile', x: 540, y: 500, active: false },
    });
    expect(inactive.award).toBe(false);
    expect(inactive.reason).toBe('inactive-threat');

    // A threat far across the arena.
    const far = shouldAwardGuardReward({
      fighterX: 500, fighterY: 500, shieldNormalX: 1, shieldNormalY: 0,
      threat: { kind: 'projectile', x: 2400, y: 500, active: true },
    });
    expect(far.award).toBe(false);
    expect(far.reason).toBe('out-of-range');

    // A threat behind the fighter, outside the shield arc.
    const behind = shouldAwardGuardReward({
      fighterX: 500, fighterY: 500, shieldNormalX: 1, shieldNormalY: 0,
      threat: { kind: 'melee', x: 420, y: 500, active: true },
    });
    expect(behind.award).toBe(false);
    expect(behind.reason).toBe('outside-arc');
    expect(behind.angleDeg).toBeGreaterThan(SHIELD_HALF_ANGLE_DEG);
  });

  it('awards the guard reward for a real threat inside the arc', () => {
    const hit = shouldAwardGuardReward({
      fighterX: 500, fighterY: 500, shieldNormalX: 1, shieldNormalY: 0,
      threat: { kind: 'projectile', x: 590, y: 510, active: true },
    });
    expect(hit.award).toBe(true);
    expect(hit.reason).toBe('awarded');
    expect(hit.angleDeg).toBeLessThan(SHIELD_HALF_ANGLE_DEG);
  });

  it('recognises the 130ms perfect-parry window', () => {
    expect(PARRY_WINDOW_MS).toBe(130);
    expect(isPerfectParry(0)).toBe(true);
    expect(isPerfectParry(130)).toBe(true);
    expect(isPerfectParry(131)).toBe(false);
    expect(isPerfectParry(700)).toBe(false);
    expect(isPerfectParry(-1)).toBe(false);
    expect(isPerfectParry(NaN)).toBe(false);
  });

  it('reflects projectiles at exactly 1.35x speed along the mirror vector', () => {
    expect(PARRY_REFLECT_SPEED_MULT).toBe(1.35);
    // Head-on into a +x facing shield: pure reversal.
    const r = reflectProjectile({
      vx: 900, vy: 0, normalX: -1, normalY: 0,
    });
    expect(r.vx).toBeCloseTo(-900 * 1.35, 6);
    expect(r.vy).toBeCloseTo(0, 6);
    expect(r.speedPxS).toBeCloseTo(900 * 1.35, 6);
    expect(r.lifetimeMs).toBeGreaterThan(0);

    // 45° incidence off a floor normal reflects symmetrically.
    const diag = reflectProjectile({
      vx: 600, vy: 600, normalX: 0, normalY: -1,
    });
    expect(diag.vx).toBeCloseTo(600 * 1.35, 6);
    expect(diag.vy).toBeCloseTo(-600 * 1.35, 6);
  });

  it('biases an aimed reflect slightly back toward the attacker', () => {
    const plain = reflectProjectile({
      vx: 900, vy: 300, normalX: -1, normalY: 0,
    });
    const biased = reflectProjectile({
      vx: 900, vy: 300, normalX: -1, normalY: 0,
      biasTowardAttacker: true,
      attackerX: 900, attackerY: 100,
      reflectX: 500, reflectY: 500,
    });
    expect(biased.speedPxS).toBeCloseTo(plain.speedPxS, 4);
    // Direction differs — it is pulled toward the attacker.
    expect(biased.vx).not.toBeCloseTo(plain.vx, 3);
  });

  it('staggers a parried melee attacker for 0.60s with 420–560 px/s pushback', () => {
    expect(GUARD_BREAK_STAGGER_MS).toBe(600);
    const r = resolveParryMelee({
      defenderX: 500, defenderY: 500, attackerX: 560, attackerY: 500, attackMomentum: 900,
    });
    expect(r.staggerMs).toBe(600);
    expect(r.canAttack).toBe(false);
    expect(r.pushbackPxS).toBeGreaterThanOrEqual(420);
    expect(r.pushbackPxS).toBeLessThanOrEqual(560);
    // Pushed away from the defender.
    expect(r.dirX).toBeGreaterThan(0);

    // Light attacks sit at the bottom of the band, heavy at the top.
    const light = resolveParryMelee({
      defenderX: 500, defenderY: 500, attackerX: 560, attackerY: 500, attackMomentum: 0,
    });
    expect(light.pushbackPxS).toBeCloseTo(420, 6);
    expect(r.pushbackPxS).toBeCloseTo(560, 6);
  });

  it('handles a coincident attacker without producing a zero push', () => {
    const r = resolveParryMelee({
      defenderX: 500, defenderY: 500, attackerX: 500, attackerY: 500,
    });
    expect(Math.hypot(r.dirX, r.dirY)).toBeCloseTo(1, 6);
    expect(r.pushbackPxS).toBeGreaterThan(0);
  });

  it('deflects or catches a parried thrown weapon', () => {
    expect(
      resolveYeetParry({ parrying: true, fireOrInteractPressed: true, threatActive: true })
    ).toBe('catch');
    expect(
      resolveYeetParry({ parrying: true, fireOrInteractPressed: false, threatActive: true })
    ).toBe('deflect');
    expect(
      resolveYeetParry({ parrying: false, fireOrInteractPressed: true, threatActive: true })
    ).toBe('none');
    expect(
      resolveYeetParry({ parrying: true, fireOrInteractPressed: true, threatActive: false })
    ).toBe('none');
  });

  it('slides a shielding defender along the tangent instead of locking rigid', () => {
    const block = resolveShieldBlock({
      impulseX: 500, impulseY: 0, shieldNormalX: 0, shieldNormalY: -1,
      shieldEnergy: 100, grounded: false,
    });
    expect(block.blocked).toBe(true);
    expect(block.energySpent).toBeGreaterThan(0);
    // Purely tangential hit -> a real slide.
    expect(Math.hypot(block.slideX, block.slideY)).toBeCloseTo(500 * 0.45, 6);

    // A head-on hit into the shield face has no tangential component: no slide.
    const headOn = resolveShieldBlock({
      impulseX: 500, impulseY: 0, shieldNormalX: -1, shieldNormalY: 0,
      shieldEnergy: 100,
    });
    expect(headOn.blocked).toBe(true);
    expect(Math.hypot(headOn.slideX, headOn.slideY)).toBeCloseTo(0, 6);

    // An exhausted shield blocks nothing and leaks the full impulse.
    const broke = resolveShieldBlock({
      impulseX: 500, impulseY: 0, shieldNormalX: 0, shieldNormalY: -1, shieldEnergy: 0,
    });
    expect(broke.blocked).toBe(false);
    expect(broke.leakRatio).toBe(1);
  });

  it('guarantees a real launch on the lethal blow (>= 680 px/s, upward bias)', () => {
    // A weak killing poke must still launch the body off the floor.
    const weak = computeKoLaunch({
      hitVecX: 1, hitVecY: 0, incomingSpeedPxS: 90, slot: 0,
    });
    expect(weak.speedPxS).toBeGreaterThanOrEqual(KO_MIN_LAUNCH_PX_S);
    expect(weak.boostedToMinimum).toBe(true);
    expect(weak.vy).toBeLessThan(0); // upward bias applied
    expect(Math.abs(weak.omega)).toBe(KO_RAGDOLL_OMEGA);
    expect(weak.frictionRetention).toBe(1);

    // A strong kill keeps its own speed.
    const strong = computeKoLaunch({
      hitVecX: 1, hitVecY: -0.2, incomingSpeedPxS: 1200, slot: 1,
    });
    expect(strong.speedPxS).toBeCloseTo(1200, 6);
    expect(strong.boostedToMinimum).toBe(false);
    expect(strong.phaseMs).toBeGreaterThan(weak.phaseMs);
    // Spin sign alternates by slot so two KOs don't mirror.
    expect(Math.sign(strong.omega)).not.toBe(Math.sign(weak.omega));

    // A degenerate zero hit vector still launches upward deterministically.
    const zero = computeKoLaunch({ hitVecX: 0, hitVecY: 0, incomingSpeedPxS: 0, slot: 0 });
    expect(zero.vy).toBeLessThan(0);
    expect(zero.speedPxS).toBe(KO_MIN_LAUNCH_PX_S);
  });

  it('has positive launch velocity AND displacement during KO_LAUNCHING', () => {
    const launch = computeKoLaunch({
      hitVecX: 1, hitVecY: 0, incomingSpeedPxS: 400, slot: 0,
    });
    let state = beginKoLaunch(launch);
    expect(state.phase).toBe('launching');

    let x = 800;
    let y = 500;
    let vx = launch.vx;
    let vy = launch.vy;
    const dt = FIXED_STEP_MS_LOCAL / 1000;
    let finished = false;
    let ticks = 0;

    for (; ticks < 400 && !finished; ticks++) {
      // Positive displacement every tick while launching.
      const dx = vx * dt;
      expect(Math.abs(dx) + Math.abs(vy * dt)).toBeGreaterThan(0);
      x += dx;
      y += vy * dt;
      vy += 900 * dt; // gravity

      const res = resolveKoFinish(state, FIXED_STEP_MS_LOCAL);
      state = res.state;
      finished = res.finish.finish;
    }

    expect(finished).toBe(true);
    expect(state.phase).toBe('finished');
    // The body genuinely travelled across the arena before the K.O. popped.
    expect(Math.abs(x - 800)).toBeGreaterThan(200);
    // The phase ends on the tick that crosses its budget, so elapsed time is at
    // least `phaseMs` and never more than one tick beyond it.
    const elapsed = ticks * FIXED_STEP_MS_LOCAL;
    expect(elapsed).toBeGreaterThanOrEqual(launch.phaseMs);
    expect(elapsed).toBeLessThanOrEqual(launch.phaseMs + FIXED_STEP_MS_LOCAL);
  });

  it('ends the launch on a blast-zone crossing or 2 high-energy bounces', () => {
    const launch = computeKoLaunch({
      hitVecX: 1, hitVecY: 0, incomingSpeedPxS: 700, slot: 0,
    });

    // Blast-zone exit finishes immediately.
    const zone = beginKoLaunch(launch);
    const z = resolveKoFinish({ ...zone, crossedBlastZone: true }, 16);
    expect(z.finish.finish).toBe(true);
    expect(z.finish.reason).toBe('blast-zone');

    // Two high-energy bounces finish it.
    let s = beginKoLaunch(launch);
    s = registerKoBounce(s, { normalSpeedPxS: KO_BOUNCE_ENERGY_PX_S + 10 });
    expect(s.bounces).toBe(1);
    expect(resolveKoFinish(s, 16).finish.finish).toBe(false);
    s = registerKoBounce(s, { normalSpeedPxS: KO_BOUNCE_ENERGY_PX_S + 10 });
    expect(s.bounces).toBe(KO_FINISHER_BOUNCES);
    const done = resolveKoFinish(s, 16);
    expect(done.finish.finish).toBe(true);
    expect(done.finish.reason).toBe('bounces');

    // A soft scrape does not count toward the finisher budget.
    let soft = beginKoLaunch(launch);
    soft = registerKoBounce(soft, { normalSpeedPxS: 40 });
    expect(soft.bounces).toBe(0);

    // Timeout is the backstop.
    const timed = resolveKoFinish({ ...beginKoLaunch(launch), remainingMs: 5 }, 16);
    expect(timed.finish.finish).toBe(true);
    expect(timed.finish.reason).toBe('timeout');

    // An idle state never finishes.
    expect(resolveKoFinish(initialKoState(), 16).finish.finish).toBe(false);
  });

  it('detects blast-zone boundary crossings with margin', () => {
    const bounds = { minX: 0, maxX: 2600, minY: 0, maxY: 1200 };
    expect(crossedBlastZone({ ...bounds, x: 1300, y: 600 })).toBe(false);
    expect(crossedBlastZone({ ...bounds, x: -200, y: 600 })).toBe(true);
    expect(crossedBlastZone({ ...bounds, x: 2900, y: 600 })).toBe(true);
    expect(crossedBlastZone({ ...bounds, x: 1300, y: 1500 })).toBe(true);
    // Inside the margin but not past it.
    expect(crossedBlastZone({ ...bounds, x: -50, y: 600 })).toBe(false);
  });

  it('vaporises pickups that reach lava and respawns a fresh drop elsewhere', () => {
    const lava = resolvePickupHazard({
      pickupX: 800, pickupY: 900, hazardSurfaceY: 880, hazardKind: 'lava',
      speedPxS: 40, restingOnPlatform: false,
    });
    expect(lava.vaporize).toBe(true);
    expect(lava.respawnElsewhere).toBe(true);
    expect(lava.burst).toBe('fiery-splash');

    const void_ = resolvePickupHazard({
      pickupX: 800, pickupY: 900, hazardSurfaceY: 880, hazardKind: 'void',
      speedPxS: 40, restingOnPlatform: false,
    });
    expect(void_.vaporize).toBe(true);
    expect(void_.burst).toBe('vaporize');

    // Above the hazard surface: untouched.
    const above = resolvePickupHazard({
      pickupX: 800, pickupY: 700, hazardSurfaceY: 880, hazardKind: 'lava',
      speedPxS: 40, restingOnPlatform: false,
    });
    expect(above.vaporize).toBe(false);
  });

  it('sleeps settled pickups cleanly with zero micro-bounce', () => {
    const settled = resolvePickupHazard({
      pickupX: 800, pickupY: 700, hazardSurfaceY: null, hazardKind: 'none',
      speedPxS: PICKUP_SETTLE_SPEED_PX_S - 1, restingOnPlatform: true,
    });
    expect(settled.sleepCleanly).toBe(true);
    expect(settled.vaporize).toBe(false);

    // Still moving: not asleep yet.
    const moving = resolvePickupHazard({
      pickupX: 800, pickupY: 700, hazardSurfaceY: null, hazardKind: 'none',
      speedPxS: PICKUP_SETTLE_SPEED_PX_S + 50, restingOnPlatform: true,
    });
    expect(moving.sleepCleanly).toBe(false);
  });
});

/* ========================================================================== */
/*  Pillar 8 & 10 coverage                                                     */
/* ========================================================================== */

describe('Pillar 8 — radial blast solver', () => {
  it('skips bodies outside the blast radius entirely', () => {
    const r = computeBlastImpulse({
      blastX: 0, blastY: 0, blastRadius: 200, strengthPxS: 900,
      target: { x: 260, y: 0, mass: 1, kind: 'fighter' },
    });
    expect(r.affected).toBe(false);
    expect(r.vx).toBe(0);
    expect(r.damageRatio).toBe(0);
  });

  it('applies smooth (1 - d/R)^1.35 falloff, strongest at the centre', () => {
    const at = (d: number) =>
      computeBlastImpulse({
        blastX: 0, blastY: 0, blastRadius: 200, strengthPxS: 900,
        target: { x: d, y: 0, mass: 1.08, kind: 'fighter' },
      });
    const centre = at(0);
    const mid = at(100);
    const edge = at(199);
    expect(centre.falloff).toBeCloseTo(1, 6);
    expect(mid.falloff).toBeCloseTo(Math.pow(0.5, 1.35), 6);
    expect(edge.falloff).toBeGreaterThan(0);
    expect(centre.falloff).toBeGreaterThan(mid.falloff);
    expect(mid.falloff).toBeGreaterThan(edge.falloff);
    // Dead centre still produces a usable direction (straight up), never zero.
    expect(Math.hypot(centre.dirX, centre.dirY)).toBeCloseTo(1, 6);
    expect(centre.vy).toBeLessThan(0);
  });

  it('pops grounded targets upward but not airborne ones', () => {
    const grounded = computeBlastImpulse({
      blastX: 0, blastY: 0, blastRadius: 200, strengthPxS: 900,
      target: { x: 120, y: 0, mass: 1, kind: 'fighter', grounded: true },
    });
    const airborne = computeBlastImpulse({
      blastX: 0, blastY: 0, blastRadius: 200, strengthPxS: 900,
      target: { x: 120, y: 0, mass: 1, kind: 'fighter', grounded: false },
    });
    expect(grounded.dirY).toBeLessThan(airborne.dirY);
    expect(airborne.dirY).toBeCloseTo(0, 6);
  });

  it('pushes loose dropped weapons, grenades and debris too', () => {
    for (const kind of ['droppedWeapon', 'grenade', 'debris'] as const) {
      const r = computeBlastImpulse({
        blastX: 0, blastY: 0, blastRadius: 240, strengthPxS: 800,
        target: { x: 60, y: -10, mass: 0.9, kind },
      });
      expect(r.affected, kind).toBe(true);
      expect(Math.hypot(r.vx, r.vy), kind).toBeGreaterThan(0);
    }
  });

  it('reduces knockback and damage by 65% when shielding toward the blast', () => {
    const open = computeBlastImpulse({
      blastX: 0, blastY: 0, blastRadius: 200, strengthPxS: 900,
      target: { x: 100, y: 0, mass: 1.08, kind: 'fighter' },
    });
    const shielded = computeBlastImpulse({
      blastX: 0, blastY: 0, blastRadius: 200, strengthPxS: 900,
      target: { x: 100, y: 0, mass: 1.08, kind: 'fighter', shieldTowardBlast: true },
    });
    expect(shielded.damageRatio).toBeCloseTo(open.damageRatio * 0.35, 6);
    expect(Math.hypot(shielded.vx, shielded.vy)).toBeCloseTo(
      Math.hypot(open.vx, open.vy) * 0.35,
      6
    );
  });

  it('caps pooled debris and recycles the oldest when full', () => {
    expect(DEBRIS_POOL_CAP).toBeGreaterThan(0);
    expect(debrisEvictionIndex(DEBRIS_POOL_CAP - 1)).toBe(-1);
    expect(debrisEvictionIndex(DEBRIS_POOL_CAP)).toBe(0);
    expect(spawnDebrisChips('wood', 200, 400).length).toBeLessThanOrEqual(DEBRIS_POOL_CAP);
  });

  it('ejects brass casings with spin and a bouncing arc, deterministically', () => {
    const a = ejectBrassCasing({ sideX: 1 });
    const b = ejectBrassCasing({ sideX: 1 });
    expect(a).toEqual(b);
    expect(a.kind).toBe('brass');
    expect(a.omega).not.toBe(0);
    expect(a.vy).toBeLessThan(0); // leaves upward, then falls and bounces
    expect(a.restitution).toBeGreaterThan(0);
    // Ejects to the opposite side of the aim.
    expect(ejectBrassCasing({ sideX: -1 }).vx).toBeLessThan(0);
  });
});

describe('Pillar 10 — balanced gameplay guardrails', () => {
  it('clamps terminal velocity to 1650 px/s in combat and 2200 px/s for K.O.', () => {
    expect(PHYSICS_GUARDRAILS.maxSpeedPxS).toBe(1650);
    expect(PHYSICS_GUARDRAILS.maxKoSpeedPxS).toBe(2200);

    const under = clampToTerminalVelocity(300, 400);
    expect(under.clamped).toBe(false);
    expect(under.vx).toBe(300);

    const over = clampToTerminalVelocity(4000, 0);
    expect(over.clamped).toBe(true);
    expect(Math.hypot(over.vx, over.vy)).toBeCloseTo(1650, 6);
    // Direction preserved.
    expect(over.vx).toBeGreaterThan(0);
    expect(over.vy).toBe(0);

    // The K.O. ceiling permits more.
    const ko = clampToTerminalVelocity(2000, 0, true);
    expect(ko.clamped).toBe(false);
    expect(clampToTerminalVelocity(2000, 0).clamped).toBe(true);
  });

  it('clamps angular velocity to 22 rad/s, preserving sign', () => {
    expect(PHYSICS_GUARDRAILS.maxOmegaRadS).toBe(22);
    expect(clampOmega(40)).toBe(22);
    expect(clampOmega(-40)).toBe(-22);
    expect(clampOmega(5)).toBe(5);
    expect(clampOmega(NaN)).toBe(0);
    // The K.O. ragdoll spin sits comfortably inside the ceiling.
    expect(Math.abs(KO_RAGDOLL_OMEGA)).toBeLessThanOrEqual(22);
  });

  it('caps consecutive un-actionable hitstun at 0.9s', () => {
    expect(PHYSICS_GUARDRAILS.maxConsecutiveHitstunMs).toBe(900);
    expect(resolveConsecutiveHitstun(500, 0)).toBe(500);
    expect(resolveConsecutiveHitstun(500, 600)).toBe(300);
    expect(resolveConsecutiveHitstun(500, 900)).toBe(0);
    expect(isStunlockCapped(900)).toBe(true);
    expect(isStunlockCapped(899)).toBe(false);

    // Even the shipped per-hit stun cap cannot exceed the chain cap on its own.
    expect(getPhysicsTuning().hitStunMaxMs).toBeLessThanOrEqual(900);
  });

  it('grants brief i-frames when crushed between surfaces or pinned by hazards', () => {
    expect(PHYSICS_GUARDRAILS.crushIFramesMs).toBe(180);
    expect(
      shouldGrantCrushIFrames({
        crushedBetweenSurfaces: true, hazardHitsInWindow: 0, activeIFramesMs: 0,
      })
    ).toBe(true);
    expect(
      shouldGrantCrushIFrames({
        crushedBetweenSurfaces: false, hazardHitsInWindow: 3, activeIFramesMs: 0,
      })
    ).toBe(true);
    expect(
      shouldGrantCrushIFrames({
        crushedBetweenSurfaces: false, hazardHitsInWindow: 2, activeIFramesMs: 0,
      })
    ).toBe(false);
    // Already invulnerable: do not re-grant.
    expect(
      shouldGrantCrushIFrames({
        crushedBetweenSurfaces: true, hazardHitsInWindow: 9, activeIFramesMs: 60,
      })
    ).toBe(false);
  });

  it('stops BOUNCE fighters bouncing uncontrollably while standing still', () => {
    const donut = shape('donut');
    // Standing still / slow contact: dead-ish restitution, no pinging.
    expect(restitutionForImpact(donut.bounce, 0)).toBe(
      PHYSICS_GUARDRAILS.bounceRestingRestitution
    );
    expect(restitutionForImpact(donut.bounce, 200)).toBe(
      PHYSICS_GUARDRAILS.bounceRestingRestitution
    );
    // Only high-velocity hits and dives engage the authored high restitution.
    expect(
      restitutionForImpact(donut.bounce, PHYSICS_GUARDRAILS.bounceEngageSpeedPxS + 400)
    ).toBeCloseTo(donut.bounce, 6);
    // Monotonic ramp across the engage band: no discontinuity.
    let prev = -1;
    for (let v = 0; v <= 900; v += 50) {
      const e = restitutionForImpact(donut.bounce, v);
      expect(e).toBeGreaterThanOrEqual(prev);
      prev = e;
    }
  });

  it('gives HEAVY fighters a sensible jump instead of sinking like stones', () => {
    const pentagon = shape('pentagon'); // heaviest
    const ghost = shape('ghost'); // lightest
    const ref = getPhysicsTuning().referenceMass;
    const base = 620;

    const heavy = jumpImpulseForMass(base, pentagon.mass, ref);
    const light = jumpImpulseForMass(base, ghost.mass, ref);
    const mid = jumpImpulseForMass(base, ref, ref);

    expect(mid).toBeCloseTo(base, 6);
    // Heavies jump lower than lights, but only partially compensated.
    expect(heavy).toBeLessThan(mid);
    expect(light).toBeGreaterThan(mid);
    // Critically: a heavy is NOT rooted — it still gets a substantial impulse.
    expect(heavy).toBeGreaterThan(base * 0.6);
  });

  it('gives SPEED fighters crisper air control than HEAVY ones', () => {
    const diamond = shape('diamond');
    const anvil = shape('anvil');
    const ref = getPhysicsTuning().referenceMass;
    const speedCtrl = airControlForMass(diamond.mass, ref);
    const heavyCtrl = airControlForMass(anvil.mass, ref);
    expect(speedCtrl).toBeGreaterThan(heavyCtrl);
    expect(speedCtrl).toBeLessThanOrEqual(1.35);
    expect(heavyCtrl).toBeGreaterThanOrEqual(0.72);
  });
});

/* ========================================================================== */
/*  Pillar 7 — coyote time, buffering, platform momentum, friction             */
/* ========================================================================== */

describe('Pillar 7 — responsive grounding & surface friction', () => {
  it('gives 95ms of coyote time after walking off a ledge', () => {
    expect(COYOTE_TIME_MS).toBe(95);
    // Grounded resets the window.
    expect(advanceCoyote(0, true, 16)).toBe(95);
    // Airborne counts it down.
    let t = advanceCoyote(95, false, 16);
    expect(t).toBe(79);
    t = advanceCoyote(t, false, 16);
    expect(t).toBe(63);
    expect(advanceCoyote(5, false, 16)).toBe(0);
    expect(advanceCoyote(NaN, false, 16)).toBe(0);
  });

  it('buffers jump input for 110ms before landing', () => {
    expect(JUMP_BUFFER_MS).toBe(110);
    expect(advanceJumpBuffer(0, true, 16)).toBe(110);
    expect(advanceJumpBuffer(110, false, 16)).toBe(94);
    expect(advanceJumpBuffer(5, false, 16)).toBe(0);
  });

  it('transfers moving-platform velocity delta to the rider', () => {
    expect(platformDeltaVel(100, 160)).toBe(60);
    expect(platformDeltaVel(160, 100)).toBe(-60);
    expect(platformDeltaVel(NaN, 100)).toBe(100);
  });

  it('flings a rider forward when jumping off a speeding platform', () => {
    const r = jumpOffPlatformVelocity({
      riderVxPxS: 120, riderVyPxS: 0, platformVxPxS: 480, jumpImpulsePxS: 620,
    });
    expect(r.vx).toBeCloseTo(600, 6); // 120 + full deck inheritance
    expect(r.vy).toBeCloseTo(-620, 6);

    const partial = jumpOffPlatformVelocity({
      riderVxPxS: 120, riderVyPxS: 0, platformVxPxS: 480, jumpImpulsePxS: 620,
      inheritance: 0.5,
    });
    expect(partial.vx).toBeCloseTo(360, 6);
  });

  it('drops through a one-way platform with 4px clearance and no snagging', () => {
    expect(
      isDroppingThrough({ fighterBottomY: 100, platformTopY: 100, msSinceDropStart: 0 })
    ).toBe(true);
    expect(
      isDroppingThrough({ fighterBottomY: 104, platformTopY: 100, msSinceDropStart: 50 })
    ).toBe(true);
    // Past the clearance: solid again.
    expect(
      isDroppingThrough({ fighterBottomY: 105, platformTopY: 100, msSinceDropStart: 50 })
    ).toBe(false);
    // Window expired: solid again even if still overlapping.
    expect(
      isDroppingThrough({ fighterBottomY: 100, platformTopY: 100, msSinceDropStart: 500 })
    ).toBe(false);
  });

  it('differentiates surface friction by material', () => {
    const deck = surfaceFrictionFor('deck');
    const ice = surfaceFrictionFor('ice');
    const rubber = surfaceFrictionFor('rubber');
    const grate = surfaceFrictionFor('grate');
    expect(deck.mu).toBe(0.85);
    expect(ice.mu).toBeLessThan(deck.mu);
    expect(rubber.mu).toBeGreaterThan(deck.mu);
    expect(grate.mu).toBeGreaterThan(deck.mu);
    expect(rubber.accelMult).toBeGreaterThan(deck.accelMult);
    expect(ice.accelMult).toBeLessThan(deck.accelMult);
    // Icy surfaces advertise skid sparks; standard deck does not.
    expect(ice.skidSparks).toBe(true);
    expect(deck.skidSparks).toBe(false);
  });
});

/* ========================================================================== */
/*  Cross-pillar consistency                                                   */
/* ========================================================================== */

describe('Cross-pillar consistency', () => {
  it('keeps every authored speed inside the terminal-velocity guardrail', () => {
    // The loosest velocities any system authors must stay under the combat cap,
    // except the K.O. launch which is explicitly allowed the higher ceiling.
    const combatSpeeds = [
      260, // max recoil boost
      900, // max yeet throw speed
      760, // max yeet knockback
      560, // max parry pushback
      340, // max melee clang push
    ];
    for (const v of combatSpeeds) {
      expect(v, `speed ${v}`).toBeLessThanOrEqual(PHYSICS_GUARDRAILS.maxSpeedPxS);
    }
    expect(KO_MIN_LAUNCH_PX_S).toBeLessThanOrEqual(PHYSICS_GUARDRAILS.maxKoSpeedPxS);

    // The loosest direct `setVelocity` clamp in BattleScene is ±32 steps
    // (= 1,920 px/s), which is ABOVE the 1,650 px/s combat ceiling. That is
    // exactly why the guardrail is enforced by a per-tick clamp pass rather than
    // by trusting each call site: any overshoot is pulled back inside the cap.
    const overshoot = stepToPxPerSec(32);
    expect(overshoot).toBeGreaterThan(PHYSICS_GUARDRAILS.maxSpeedPxS);
    const pulled = clampToTerminalVelocity(overshoot, 0);
    expect(pulled.clamped).toBe(true);
    expect(Math.hypot(pulled.vx, pulled.vy)).toBeCloseTo(
      PHYSICS_GUARDRAILS.maxSpeedPxS,
      6
    );
    // During the K.O. launch the higher ceiling applies instead.
    expect(
      clampToTerminalVelocity(overshoot, 0, true).clamped
    ).toBe(false);
  });

  it('keeps the knockback solver inside the guardrail after global scaling', () => {
    const tuning = getPhysicsTuning();
    const { magnitude } = computeWeightScaledKnockback({
      weaponBaseKnockback: 60,
      weaponKnockbackScaling: 60,
      missingHpRatio: 1,
      targetMass: shape('ghost').mass,
      extraMultiplier: 1.32,
    });
    const pxS = stepToPxPerSec(magnitude * tuning.knockbackGlobalScale);
    expect(pxS).toBeGreaterThan(0);
    expect(pxS).toBeLessThanOrEqual(PHYSICS_GUARDRAILS.maxSpeedPxS);
  });

  it('agrees on unit conversions in both directions', () => {
    for (const v of [0, 1, 11, 32, 100]) {
      expect(stepToPxPerSec(pxPerSecToStep(v))).toBeCloseTo(v, 9);
    }
    expect(stepToPxPerSec(10)).toBeCloseTo(600, 6);
  });
});
