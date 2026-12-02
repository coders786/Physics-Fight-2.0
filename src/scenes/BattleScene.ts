import Phaser from 'phaser';
import { sound } from '../audio/SoundEngine';
import {
  ARENAS,
  COLORS,
  PhysicsEventMeta,
  RIVAL_CHAMPIONS,
} from '../data/catalog';
import { Fighter } from '../entities/Fighter';
import { HD_SCALE, packProceduralCanvas } from '../gfx/ProceduralTextures';
import { poki } from '../services/poki';
import { storage } from '../services/storage';
import { AIController } from '../systems/AIController';
import { ArenaBuilder, BuiltArena } from '../systems/ArenaBuilder';
import { FixedTimestepAccumulator } from '../systems/FixedTimestep';
import { InputManager } from '../systems/InputManager';
import { JuiceManager } from '../systems/JuiceManager';
import { getPhysicsTuning } from '../systems/PhysicsTuning';
import { TrajectorySight } from '../systems/TrajectorySight';
import { WeaponSystem } from '../systems/WeaponSystem';
import {
  addTrauma,
  decayTrauma,
  initialTrauma,
  MAX_ZOOM,
  resolveCameraFrame,
  resolveZoomFloor,
  shakeMultiplierFor,
  traumaOffset,
  TRAUMA_KO_LAUNCH,
  TRAUMA_PERFECT_PARRY,
  TRAUMA_WALL_SPLAT,
  traumaForExplosion,
  type CameraTarget,
  type TraumaState,
} from '../systems/CameraRig';
import { getShakePreset } from '../systems/AccessibilitySettings';
import { graphicsBudget } from '../systems/GraphicsQuality';
import { biomeKitForArena } from '../gfx/BiomeKits';
import {
  AMBIENT_GLOW_ALPHA,
  AMBIENT_GLOW_RADIUS_PX,
  VIGNETTE_INNER_RATIO,
  VIGNETTE_STRENGTH,
} from '../gfx/StageDepth';
import {
  ArenaId,
  DamageCauseEvent,
  FighterLoadout,
  FighterMatchStats,
  MatchConfig,
  PlayerInputState,
  RivalChampionSpec,
} from '../types';
import {
  NO_ONE_WAY_DROP,
  advanceOneWayDrop,
  isPassingThrough,
  oneWayCollisionState,
  oneWaySurfaceUnderFighter,
  setCollisionMask,
  shouldBeginDropThrough,
  type OneWayFighterState,
  type OneWayTickResult,
} from '../systems/OneWayPlatforms';
import {
  bumperClashChipDamage,
  hitstopShakeOffset,
  momentumDuelWinner,
  resolveSurfaceSlam,
  shouldTriggerBumperClash,
  BUMPER_CLASH_RESTITUTION,
  HITSTOP_MAX_MS,
  HITSTOP_MIN_MS,
} from '../systems/CombatFeel';
import {
  computeCcdSubsteps,
  pxPerSecToStep,
  resolveDegenerateNormal,
  resolvePositionDampen,
  SLOP_PX,
  solvePositionalSeparation,
  stepToPxPerSec,
} from '../systems/RigidBodyCore';
import { computeKoLaunch, crossedBlastZone } from '../systems/KoLaunch';
import { resolveMeleeClash } from '../systems/WeaponPhysics';
import {
  shouldAwardGuardReward,
  SHIELD_THREAT_RANGE_EXPLOSION_PX,
  type ShieldThreat,
} from '../systems/GuardPhysics';
import {
  clampOmega,
  clampToTerminalVelocity,
} from '../systems/PhysicsTuning';

/**
 * Order-independent key for a fighter pair, so a per-pair cooldown is shared by
 * both directions of the same matchup.
 */
function bumperPairKey(slotA: number, slotB: number): string {
  return slotA < slotB ? `${slotA}:${slotB}` : `${slotB}:${slotA}`;
}

/**
 * Matter solver iteration counts. `positionIterations` also determines Matter's
 * internal `positionDamping = clamp(20 / positionIterations, 0, 1)`, so the two
 * must be kept in step with `resolvePositionDampen` below.
 */
const POSITION_ITERATIONS = 5;
const VELOCITY_ITERATIONS = 4;

export interface MatchSummaryData {
  winnerTitle: string;
  winnerColorCss: string;
  coinsEarned: number;
  awards: { title: string; holder: string; detail: string }[];
  standings: FighterMatchStats[];
  isBossRaid: boolean;
  victory: boolean;
  lastPlayerKoCause?: string;
}

export class BattleScene extends Phaser.Scene {
  public matchConfig!: MatchConfig;
  public fighters: Fighter[] = [];
  public recentPlayerDamage: DamageCauseEvent[] = [];
  private surfaceTickCooldown = new Map<number, number>();
  /**
   * Per-fighter one-way (`--------`) catwalk drop state.
   *
   * Keyed by fighter rather than by slot so a respawned fighter cannot inherit a drop
   * window opened before it died. Cleared whenever a new arena is built, because
   * surface ids are assigned in build order and are only meaningful for that layout.
   */
  private oneWayDropState = new Map<
    Fighter,
    { state: OneWayFighterState; prevBottomY: number }
  >();
  public arena!: BuiltArena;
  public inputMgr!: InputManager;
  public juice!: JuiceManager;
  public weapons!: WeaponSystem;
  public trajectorySight!: TrajectorySight;
  public activeEvent: PhysicsEventMeta | null = null;
  public roundNumber = 1;
  public isPaused = false;
  public roundEnding = false;
  public matchEnded = false;

  private ai = new AIController();
  private arenaOrder: ArenaId[] = [];
  private persistentStats = new Map<number, FighterMatchStats>();
  private weaponDropTimerMs = 3600;
  private eventRemainingMs = 0;
  private pianoRainTickMs = 0;
  private hitstopMs = 0;
  /**
   * Per-pair BUMPER RING clash timestamps (`this.time.now`), keyed by
   * `bumperPairKey`. Deliberately separate from `wallSlamCooldownMs`, which is a
   * single field shared by wall slams, spring pads, pendulums and props and so
   * let unrelated events suppress each other.
   */
  private bumperPairLastClashAt = new Map<string, number>();
  /** Fighters currently frozen by hitstop (partial freeze: attacker + victim). */
  private hitstopFrozen = new Set<Fighter>();
  /** Total duration of the active hitstop, for the shake envelope. */
  private hitstopTotalMs = 0;
  /**
   * Transform snapshot per frozen combatant, captured at freeze start and
   * restored after every physics substep so the pair holds perfectly still while
   * the rest of the world keeps simulating.
   */
  /**
   * Short-lived explosion threat points, so a blast can legitimately trigger a
   * guard reward for its whole visible duration instead of only on frame 1.
   */
  private activeBlastThreats: { x: number; y: number; remainingMs: number }[] = [];

  private hitstopState = new Map<
    Fighter,
    { x: number; y: number; angle: number; vx: number; vy: number; omega: number }
  >();

  /**
   * Clear all per-impact transient state. Called on init, on every round start,
   * and when a K.O. begins (the slow-mo keeps simulating, so nothing may stay
   * frozen or carry a stale cooldown into the next round).
   */
  private resetImpactState(): void {
    this.hitstopMs = 0;
    this.hitstopTotalMs = 0;
    this.hitstopFrozen.clear();
    this.hitstopState.clear();
    this.bumperPairLastClashAt.clear();
    this.activeBlastThreats.length = 0;
  }

  /** Register an explosion as a guard-reward-eligible threat for `ms`. */
  public addBlastThreat(x: number, y: number, ms = 220): void {
    // Bounded, and oldest-first eviction keeps this allocation-free in practice.
    if (this.activeBlastThreats.length >= 12) this.activeBlastThreats.shift();
    this.activeBlastThreats.push({ x, y, remainingMs: ms });
  }

  /**
   * Begin (or extend) a hitstop freeze on exactly two combatants.
   *
   * Partial freeze by design: the camera, hazards, projectiles, pendulums and
   * every other fighter keep simulating, so the world never stalls — only the
   * attacker and the victim hold still for the impact beat. Their pre-freeze
   * velocity is preserved in the snapshot so they resume exactly where the hit
   * left off rather than being re-launched on release.
   */
  private beginHitstop(
    victim: Fighter,
    attacker: Fighter | null,
    durationMs: number
  ): void {
    if (this.roundEnding || this.matchEnded || this.isPaused) return;
    const ms = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0;
    if (ms <= 0) return;

    const freeze = (f: Fighter | null): void => {
      if (!f || !f.alive || f.isMinion) return;
      if (!this.hitstopFrozen.has(f)) {
        this.hitstopState.set(f, {
          x: f.body.position.x,
          y: f.body.position.y,
          angle: f.body.angle,
          vx: f.body.velocity.x,
          vy: f.body.velocity.y,
          omega: f.body.angularVelocity,
        });
        this.hitstopFrozen.add(f);
      }
    };
    freeze(victim);
    freeze(attacker);
    if (this.hitstopFrozen.size === 0) return;

    // Extending an in-flight freeze restarts the shake envelope from full
    // amplitude, which reads as a fresh impact rather than a stutter.
    this.hitstopMs = Math.max(this.hitstopMs, ms);
    this.hitstopTotalMs = this.hitstopMs;
  }
  /**
   * Strict fixed-timestep physics clock: 90Hz simulation steps, incoming frame
   * delta clamped to 0.05s, at most 3 catch-up substeps per render frame, and a
   * sub-frame interpolation alpha for rendering. Lives in a pure, unit-tested
   * module (`systems/FixedTimestep`) instead of inline millisecond arithmetic so
   * jump height, knockback distance and collision accuracy stay identical on
   * 60Hz, 90Hz, 120Hz, 144Hz and ProMotion/VRR displays — and so a long hitch can
   * never spiral into an unbounded catch-up loop.
   */
  private readonly physicsClock = new FixedTimestepAccumulator();
  private bufferedPresses = new Map<
    number,
    {
      jump: boolean;
      airJump: boolean;
      attack: boolean;
      dash: boolean;
      throwW: boolean;
      shield: boolean;
    }
  >();
  private windDir = 1;
  private camFocusX = 1300;
  private camFocusY = 540;
  private camZoom = 1.0;
  /**
   * Pillar 2 — trauma accumulator. Render-only: it is never read by physics,
   * hitbox or aiming code, which is what keeps a shake from desyncing a combo.
   */
  private camTrauma: TraumaState = initialTrauma();
  /**
   * The **unshaken** world rect at the logic camera focus/zoom.
   *
   * Culling and the offscreen radar must read this rather than `cam.worldView`,
   * because `cam.worldView` now includes the shake offset — and a ±26px jitter on
   * the view rect is enough to flip an edge fighter to "off screen" and spawn a
   * phantom radar arrow mid-explosion.
   */
  /** Pillar 4 — screen-space edge vignette, resized on scale changes. */
  private vignetteOverlay: Phaser.GameObjects.Image | null = null;
  public readonly cameraLogicView = new Phaser.Geom.Rectangle(
    1300 - 640,
    540 - 360,
    1280,
    720
  );
  private roundFinishTimer: Phaser.Time.TimerEvent | null = null;
  private postStepQueue: (() => void)[] = [];
  private cloudSaveUsed = new Set<number>();
  private skimSparkCdMs = 0;

  constructor() {
    super({
      key: 'BattleScene',
      physics: {
        matter: {
          gravity: { x: 0, y: getPhysicsTuning().gravityY },
          enableSleeping: false,
          positionIterations: POSITION_ITERATIONS,
          velocityIterations: VELOCITY_ITERATIONS,
          // Baumgarte positional stabilisation. Matter computes
          //   positionDamping = clamp(20 / positionIterations, 0, 1)
          // and scales the positional impulse by
          //   Resolver._positionDampen * positionDamping.
          // At 5 iterations the clamp saturates at 1, so `_positionDampen` IS the
          // effective bias: Phaser assigns it from this config value, taking it
          // from the shipped 0.9 down to the requested 0.3 band. That trades a
          // little penetration recovery speed for far less resting jitter.
          positionDampen: resolvePositionDampen(POSITION_ITERATIONS),
          autoUpdate: false,
        },
      },
    });
  }

  init(data: { matchConfig?: MatchConfig }): void {
    this.matchConfig = data.matchConfig ?? {
      mode: 'duel_1v1',
      humanCount: 1,
      totalFighters: 2,
      roundsToWin: 5,
    };
    this.roundNumber = 1;
    this.isPaused = false;
    this.roundEnding = false;
    this.matchEnded = false;
    this.resetImpactState();
    this.persistentStats.clear();

    this.arenaOrder = Phaser.Utils.Array.Shuffle(ARENAS.map((a) => a.id));
  }

  create(): void {
    poki.gameplayStart();
    sound.startBgm(false);

    this.juice = new JuiceManager(this);
    this.inputMgr = new InputManager(this);
    this.weapons = new WeaponSystem(this, this.juice);

    // Pillar 2 — route every `juice.shake()` call (21 across BattleScene and
    // WeaponSystem) into the trauma accumulator instead of Phaser's random
    // `cameras.main.shake`, so all screen shake is smooth continuous noise and is
    // applied purely to the render transform.
    this.juice.onTrauma = (amount, opts) => this.addCameraTrauma(amount, opts);
    this.trajectorySight = new TrajectorySight(this);
    const onCollisionStart = (event: {
      pairs: { bodyA: MatterJS.BodyType; bodyB: MatterJS.BodyType }[];
    }) => {
      if (this.roundEnding || this.matchEnded) return;
      for (const pair of event.pairs) {
        const bA = pair.bodyA;
        const bB = pair.bodyB;
        if (!bA || !bB) continue;
        // Queue physics/combat mutations so Matter's pair solver NEVER mutates mid-iteration!
        this.postStepQueue.push(() => this.handleMatterPair(bA, bB));
      }
    };
    this.matter.world.on('collisionstart', onCollisionStart);

    this.events.once('shutdown', () => {
      this.matter.world?.off('collisionstart', onCollisionStart);
      this.trajectorySight?.destroy();
      this.cleanupCurrentRound();
    });

    // WeaponSystem fires this for heavy impacts (explosions, supernovas, big
    // melee connects). The damage itself already routed through
    // `Fighter.takeHit`, so the combatant pair is frozen by the time this lands;
    // here we extend the beat toward the designer-authored duration, re-clamped
    // into the 25–95ms band so a stray large value can never stall the fight.
    this.weapons.onBlastThreat = (x: number, y: number, ms: number) => {
      this.addBlastThreat(x, y, ms);
    };
    this.weapons.onHitstop = (ms: number) => {
      if (this.roundEnding || this.isPaused) return;
      if (this.hitstopFrozen.size === 0) return;
      const clamped = Math.min(HITSTOP_MAX_MS, Math.max(HITSTOP_MIN_MS, ms));
      this.hitstopMs = Math.max(this.hitstopMs, clamped);
      this.hitstopTotalMs = Math.max(this.hitstopTotalMs, clamped);
    };

    if (this.scene.isSleeping('UIScene')) {
      this.scene.wake('UIScene');
      const ui = this.scene.get('UIScene') as Phaser.Scene & {
        bindBattle?: (b: BattleScene) => void;
      };
      ui.bindBattle?.(this);
    } else if (!this.scene.isActive('UIScene')) {
      this.scene.launch('UIScene', { battle: this });
    } else {
      const ui = this.scene.get('UIScene') as Phaser.Scene & {
        bindBattle?: (b: BattleScene) => void;
      };
      ui.bindBattle?.(this);
    }

    this.startRound();
  }

  /**
   * Effective collision radius of a fighter, matching the scale factors used
   * elsewhere for minions and bosses.
   */
  private fighterRadius(f: Fighter): number {
    const base = Number.isFinite(f.spec.radius) && f.spec.radius > 0 ? f.spec.radius : 32;
    return base * (f.isMinion ? 0.78 : 1) * (f.isBoss ? 1.7 : 1);
  }

  /**
   * Hard minimum positional separation between two fighters, split by inverse
   * mass so a heavy body shoves a light one further (heavy Blocky pushes light
   * Torus, not the reverse).
   *
   * `normalX/normalY` must point from `a` toward `b`. Penetration inside the
   * `SLOP_PX` band is ignored so resting contacts are left alone, and the push is
   * clamped per tick by `solvePositionalSeparation`, so a deep overlap resolves
   * over several ticks instead of exploding the pair apart.
   */
  private separateFighterPair(
    a: Fighter,
    b: Fighter,
    normalX: number,
    normalY: number
  ): void {
    if (!a.alive || !b.alive) return;
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    // 0.9 of the summed radii: enough to stop two fighters ever sharing a centre
    // pixel, while still permitting the slight visual overlap round/polygonal
    // silhouettes need to look like they are actually touching.
    const minDist =
      (this.fighterRadius(a) + this.fighterRadius(b)) * 0.9 - SLOP_PX;
    const penetration = minDist - dist;
    if (penetration <= 0) return;

    const sep = solvePositionalSeparation({
      penetrationPx: penetration,
      invMassA: a.body.inverseMass,
      invMassB: b.body.inverseMass,
      normalX,
      normalY,
    });
    if (!sep.applied) return;

    // `Body.setPosition` preserves velocity by adjusting `positionPrev`, so this
    // separates the pair without injecting any spurious momentum.
    this.matter.body.setPosition(a.body, { x: a.x + sep.ax, y: a.y + sep.ay });
    this.matter.body.setPosition(b.body, { x: b.x + sep.bx, y: b.y + sep.by });
  }

  private handleMatterPair(
    bodyA: MatterJS.BodyType,
    bodyB: MatterJS.BodyType
  ): void {
    if (this.roundEnding || this.matchEnded) return;
    const resolveFighter = (b: MatterJS.BodyType): Fighter | undefined =>
      (b as unknown as { fighterRef?: Fighter }).fighterRef ??
      (b.parent as unknown as { fighterRef?: Fighter } | undefined)?.fighterRef;

    const fA = resolveFighter(bodyA);
    const fB = resolveFighter(bodyB);

    // 1. High-Speed Dash-Ram Tackle between rival fighters!
    if (fA && fB && fA.alive && fB.alive && fA.team !== fB.team) {
      // Degeneracy-safe contact axis for the whole fighter-vs-fighter path, plus
      // an unconditional positional separation.
      //
      // This is the structural fix for fighters collapsing onto identical
      // coordinates: the normal used to be computed *inside* individual branches
      // as `(d / (dist || 1))`, which yields a (0,0) axis precisely when the two
      // centres coincide — the one case that needs separating most. With a zero
      // normal every impulse term below multiplied out to nothing, so a merged
      // pair had no force capable of un-merging it and re-fired `collisionstart`
      // indefinitely.
      const pairNormal = resolveDegenerateNormal(
        fB.x - fA.x,
        fB.y - fA.y,
        fB.slot > fA.slot ? 1 : -1
      );
      this.separateFighterPair(fA, fB, pairNormal.x, pairNormal.y);

      // ── Pillar 4: melee clash ───────────────────────────────────────────────
      // Two rival fighters whose live swing windows overlap in contact CLANG
      // instead of both attacks trading through each other. Both take a symmetric
      // momentum-conserving rebound along the contact axis, the exchange freezes
      // for 55ms, golden sparks pop at the midpoint, and follow-through damage is
      // cancelled on both sides. The heavier `weaponMass * tipSpeed` swing breaks
      // the lighter one and leaves it staggered.
      if (
        fA.meleeSwingMs > 0 &&
        fB.meleeSwingMs > 0 &&
        fA.clashCooldownMs <= 0 &&
        fB.clashCooldownMs <= 0
      ) {
        const clash = resolveMeleeClash({
          massA: fA.meleeWeaponMass,
          swingSpeedA: fA.meleeSwingSpeedPxS,
          massB: fB.meleeWeaponMass,
          swingSpeedB: fB.meleeSwingSpeedPxS,
        });
        if (clash.clash) {
          const nLen = Math.hypot(pairNormal.x, pairNormal.y) || 1;
          const cnx = pairNormal.x / nLen;
          const cny = pairNormal.y / nLen;
          const pushStep = pxPerSecToStep(clash.clangPush);
          // Symmetric: A recoils away from B and vice versa.
          this.matter.body.setVelocity(fA.body, {
            x: Phaser.Math.Clamp(fA.body.velocity.x - cnx * pushStep, -32, 32),
            y: Phaser.Math.Clamp(fA.body.velocity.y - cny * pushStep, -32, 32),
          });
          this.matter.body.setVelocity(fB.body, {
            x: Phaser.Math.Clamp(fB.body.velocity.x + cnx * pushStep, -32, 32),
            y: Phaser.Math.Clamp(fB.body.velocity.y + cny * pushStep, -32, 32),
          });

          const midX = (fA.x + fB.x) * 0.5;
          const midY = (fA.y + fB.y) * 0.5;
          this.juice.impactBurst(midX, midY, clash.sparkTint, 13);
          this.juice.spawnShockwaveRing({
            x: midX,
            y: midY,
            tint: clash.sparkTint,
            startScale: 0.22,
            endScale: 1.35,
            durationMs: 210,
            depth: 31,
          });
          this.juice.comicPopup(
            midX,
            midY - 34,
            clash.winner === 0 ? 'CLANG!!' : 'BLADE BREAK!!',
            '#ffd32a',
            28
          );
          this.juice.shake(0.016, 150);
          sound.playClash();
          this.beginHitstop(fA, fB, clash.hitstopMs);

          if (clash.cancelFollowThrough) {
            // Both swings are spent: no follow-through damage from either side.
            fA.meleeSwingMs = 0;
            fB.meleeSwingMs = 0;
          }
          fA.clashCooldownMs = 280;
          fB.clashCooldownMs = 280;
          if (clash.winner !== 0) {
            const loser = clash.winner === 1 ? fB : fA;
            const winner = clash.winner === 1 ? fA : fB;
            loser.stunMs = Math.max(loser.stunMs, 190);
            loser.attackCooldownMs = Math.max(loser.attackCooldownMs, 240);
            winner.addOverdrive(6);
            this.juice.comicPopup(
              loser.x,
              loser.y - 52,
              'OUTMUSCLED!',
              '#ff9f43',
              18
            );
          }
          return;
        }
      }

      if (fA.dashInvulnMs > 0 && fA.dashHitCooldownMs <= 0 && fB.dashInvulnMs <= 0) {
        fA.dashHitCooldownMs = 300;
        const spearMult =
          fA.loadout.shape === 'triangle'
            ? 1.85
            : fA.loadout.shape === 'shuriken_body'
            ? 1.45
            : 1.0;
        sound.playHeavyHit();
        this.hitstopMs = Math.max(this.hitstopMs, 34);
        const died = fB.takeHit({
          damage: Math.round(22 * spearMult),
          knockX: Math.sign(fB.x - fA.x || 1) * 22 * spearMult,
          knockY: -10,
          attacker: fA,
          comicWord:
            fA.loadout.shape === 'triangle'
              ? 'SPEAR RAM!!'
              : fA.loadout.shape === 'shuriken_body'
              ? 'BUZZ SLASH!!'
              : 'RAMMED!!',
        });
        if (died) this.handleElimination(fB, fA, 'TRAMPLED!!');
      } else if (fB.dashInvulnMs > 0 && fB.dashHitCooldownMs <= 0 && fA.dashInvulnMs <= 0) {
        fB.dashHitCooldownMs = 300;
        const spearMult =
          fB.loadout.shape === 'triangle'
            ? 1.85
            : fB.loadout.shape === 'shuriken_body'
            ? 1.45
            : 1.0;
        sound.playHeavyHit();
        this.hitstopMs = Math.max(this.hitstopMs, 34);
        const died = fA.takeHit({
          damage: Math.round(22 * spearMult),
          knockX: Math.sign(fA.x - fB.x || 1) * 22 * spearMult,
          knockY: -10,
          attacker: fB,
          comicWord:
            fB.loadout.shape === 'triangle'
              ? 'SPEAR RAM!!'
              : fB.loadout.shape === 'shuriken_body'
              ? 'BUZZ SLASH!!'
              : 'RAMMED!!',
        });
        if (died) this.handleElimination(fA, fB, 'TRAMPLED!!');
      } else if (fA.loadout.shape === 'donut' || fB.loadout.shape === 'donut') {
        // ── TORUS PASSIVE (BUMPER RING): pinball bumper counter-rebound ──────
        // Reworked to fire only on a genuine heavy clash. The old branch had no
        // speed test at all, so *any* contact between TORUS and an enemy fired it
        // on every `collisionstart` (~3/s during a sustained grapple) — the
        // reported BUMPER RING spam. It also gated on `wallSlamCooldownMs`, a
        // field shared with wall slams, spring pads, pendulums and props, so
        // unrelated events suppressed each other unpredictably.
        const torus = fA.loadout.shape === 'donut' ? fA : fB;
        const otherF = torus === fA ? fB : fA;

        // Degeneracy-safe contact axis. The old `(dx / (dist || 1))` collapsed to
        // (0,0) once the two bodies became coincident, leaving no separating
        // force whatsoever — the root cause of fighters merging onto one pixel.
        const n = resolveDegenerateNormal(
          otherF.x - torus.x,
          otherF.y - torus.y,
          otherF.slot > torus.slot ? 1 : -1
        );

        const relVx = otherF.body.velocity.x - torus.body.velocity.x;
        const relVy = otherF.body.velocity.y - torus.body.velocity.y;
        // Negative along torus→other means the pair is still approaching.
        const vRelNormal = relVx * n.x + relVy * n.y;

        const pairKey = bumperPairKey(torus.slot, otherF.slot);
        const lastClash = this.bumperPairLastClashAt.get(pairKey);
        const clash = shouldTriggerBumperClash({
          vRelNormalStep: vRelNormal,
          // AEGIS ROLL shares `dashInvulnMs` with the dash, so one test covers
          // both active-movement states.
          dashOrRollActive: torus.dashInvulnMs > 0 || otherF.dashInvulnMs > 0,
          msSincePairClash:
            lastClash === undefined ? Infinity : this.time.now - lastClash,
        });
        if (!clash.trigger) {
          // Low-speed jostling: still push the pair apart, but no callout, no
          // rebound and no chip damage.
          this.separateFighterPair(torus, otherF, n.x, n.y);
          return;
        }
        this.bumperPairLastClashAt.set(pairKey, this.time.now);

        const torusSpeed = Math.hypot(
          torus.body.velocity.x,
          torus.body.velocity.y
        );
        const otherSpeed = Math.hypot(
          otherF.body.velocity.x,
          otherF.body.velocity.y
        );
        const torusWonDuel =
          momentumDuelWinner(
            torus.body.mass,
            torusSpeed,
            otherF.body.mass,
            otherSpeed
          ) === 'a';

        sound.playJump();
        torus.rig.triggerSquash(1.28, 0.78, 160);
        this.juice.comicPopup(torus.x, torus.y - 34, 'BUMPER RING!!', '#ffd32a', 22);

        // One pooled expanding shockwave ring at the contact midpoint.
        this.juice.spawnShockwaveRing({
          x: (torus.x + otherF.x) * 0.5,
          y: (torus.y + otherF.y) * 0.5,
          tint: 0xffd32a,
          startScale: 0.35,
          endScale: 1.5,
          startAlpha: 0.85,
          durationMs: 300,
        });

        // Amplified elastic rebound along the true contact normal: proportional
        // to how hard the pair actually collided, with a floor that preserves the
        // pinball pop and a cap that keeps it launchable-but-fair.
        const rebound = Phaser.Math.Clamp(
          Math.max(BUMPER_CLASH_RESTITUTION * Math.abs(vRelNormal), 16),
          0,
          30
        );
        this.matter.body.setVelocity(otherF.body, {
          x: Phaser.Math.Clamp(n.x * rebound, -32, 32),
          y: Phaser.Math.Clamp(n.y * rebound * 0.74 - 7, -32, 32),
        });

        // Impact chip damage ONLY when a high-speed dash/slam wins the momentum
        // duel, so ordinary body contact is no longer a free damage source.
        const chip = bumperClashChipDamage({
          winnerIsDashOrSlam: torus.dashInvulnMs > 0,
          wonMomentumDuel: torusWonDuel,
          winnerSpeedPxS: stepToPxPerSec(torusSpeed),
        });
        if (chip > 0) {
          const died = otherF.takeHit({
            damage: chip,
            knockX: n.x * 6,
            knockY: n.y * 4 - 3,
            attacker: torus,
            comicWord: 'BUMPER RING!!',
            hitPointX: (torus.x + otherF.x) * 0.5,
            hitPointY: (torus.y + otherF.y) * 0.5,
          });
          if (died) this.handleElimination(otherF, torus, 'BUMPER KO!!');
        }

        this.separateFighterPair(torus, otherF, n.x, n.y);
      } else {
        // Real Newtonian Mass-Conserving Body-Check & Ice-Puck Curling Domino Transfer!
        const relVx = fA.body.velocity.x - fB.body.velocity.x;
        const relVy = fA.body.velocity.y - fB.body.velocity.y;
        const relSpd = Math.hypot(relVx, relVy);
        const pA = Math.hypot(fA.body.velocity.x, fA.body.velocity.y) * fA.body.mass;
        const pB = Math.hypot(fB.body.velocity.x, fB.body.velocity.y) * fB.body.mass;
        const fast = pA >= pB ? fA : fB;
        const slow = fast === fA ? fB : fA;
        const isCurling = fast.frozenMs > 0;
        if (
          relSpd > (isCurling ? 11.5 : 17.5) &&
          fA.wallSlamCooldownMs <= 0 &&
          fB.wallSlamCooldownMs <= 0 &&
          (isCurling || slow.slot !== fast.lastAttackerSlot)
        ) {
          const mFast = fast.body.mass;
          // Floor tracks the recalibrated mass scale (roster mean 1.08).
          const mSlow = Math.max(0.46, slow.body.mass);
          const massRatio = Phaser.Math.Clamp(mFast / mSlow, 0.42, 2.25);

          fast.wallSlamCooldownMs = 260;
          slow.wallSlamCooldownMs = 280;
          sound.playBonk();

          // Newton's 3rd Law: transfer momentum from fast -> slow & recoil fast
          // inversely by mass. Oriented fast→slow and degeneracy-safe (see the
          // `pairNormal` note above).
          const contact = resolveDegenerateNormal(
            slow.x - fast.x,
            slow.y - fast.y,
            slow.slot > fast.slot ? 1 : -1
          );
          const nx = contact.x;
          const ny = contact.y;
          const postFastScale = Phaser.Math.Clamp((mFast - 0.85 * mSlow) / (mFast + mSlow), -0.55, 0.65);
          this.matter.body.setVelocity(fast.body, {
            x: Phaser.Math.Clamp(fast.body.velocity.x * postFastScale - nx * 3.5, -32, 32),
            y: Phaser.Math.Clamp(fast.body.velocity.y * postFastScale - ny * 3.5 - 2, -32, 32),
          });

          const died = slow.takeHit({
            damage: Math.round((isCurling ? 18 : 13) * massRatio),
            knockX: fast.body.velocity.x * 0.88 * massRatio + nx * 8 * massRatio,
            knockY: fast.body.velocity.y * 0.55 * massRatio - 7.5,
            attacker: fast,
            comicWord: isCurling ? 'CURLING STRIKE!!' : 'BODY CHECK!!',
            hitPointX: (fast.x + slow.x) * 0.5,
            hitPointY: (fast.y + slow.y) * 0.5,
          });
          if (died) this.handleElimination(slow, fast, 'DOMINO KO!!');
        }
      }
      return;
    }

    // Crates, Barrels & Thrown Weapons also bounce off Super-Spring Pads!
    if (
      (bodyA.label === 'spring_pad' || bodyB.label === 'spring_pad') &&
      !fA &&
      !fB
    ) {
      const dyn = bodyA.label === 'spring_pad' ? bodyB : bodyA;
      if (!dyn.isStatic) {
        this.matter.body.setVelocity(dyn, {
          x: Phaser.Math.Clamp(dyn.velocity.x * 1.1, -28, 28),
          y: -23.5,
        });
      }
      return;
    }

    const fighter = fA ?? fB;
    const other = fA ? bodyB : bodyA;
    if (!fighter || !fighter.alive) return;

    // 2. High-Velocity Wall-Slam Bonus Damage when knocked into walls/floors!
    if (
      other.label === 'arena_wall' &&
      fighter.loadout.shape === 'slime' &&
      fighter.stunMs <= 40 &&
      fighter.wallSlamCooldownMs <= 0 &&
      Math.hypot(fighter.body.velocity.x, fighter.body.velocity.y) > 12.5
    ) {
      // BLOOP PASSIVE (GEL BOING): Elastic super-gel bounce burst!
      fighter.wallSlamCooldownMs = 360;
      sound.playJump();
      fighter.rig.triggerSquash(1.32, 0.72, 160);
      this.juice.impactBurst(fighter.x, fighter.y, 0x2ed573, 7);
      this.juice.comicPopup(fighter.x, fighter.y - 30, 'GEL BOING!', '#2ed573', 19);
    }

    if (
      other.label === 'arena_wall' &&
      fighter.stunMs > 40 &&
      fighter.wallSlamCooldownMs <= 0
    ) {
      const spd = Math.hypot(fighter.body.velocity.x, fighter.body.velocity.y);
      if (spd > 16.5) {
        // Normal of the surface being slammed into, degeneracy-safe. `arena_wall`
        // covers floors and ceilings as well as side walls, so the normal is taken
        // from the actual fighter→surface direction rather than assuming a side.
        const surf = resolveDegenerateNormal(
          other.position.x - fighter.x,
          other.position.y - fighter.y,
          fighter.slot % 2 === 0 ? 1 : -1
        );
        const normalStep =
          fighter.body.velocity.x * surf.x + fighter.body.velocity.y * surf.y;
        const slam = resolveSurfaceSlam({
          normalSpeedPxS: stepToPxPerSec(Math.abs(normalStep)),
          msSinceTechInput: fighter.techInputAgeMs,
          inHitstunOrLaunch: fighter.stunMs > 40,
        });

        if (slam.slam && slam.tech) {
          // ── TECH!! — the launch is absorbed instead of eaten ───────────────
          // No damage, rebound cut to `1 - TECH_ABSORB_RATIO` of the incoming
          // normal speed, tumble cancelled, and a short recovery window so the
          // player is actionable again rather than eating the full stun.
          fighter.techInputAgeMs = null;
          fighter.wallSlamCooldownMs = 450;
          fighter.stunMs = Math.max(0, fighter.stunMs - slam.recoveryMs);
          // `normalStep` is positive while moving INTO the surface (the normal
          // points fighter→surface). Cancel that component entirely so the
          // tangential slide is preserved, then pop back out along -n at the
          // tech's reduced restitution (1 - TECH_ABSORB_RATIO = 0.25). Clamping
          // at 0 keeps this sign-safe if the pair has already started separating.
          const intoSurface = Math.max(0, normalStep);
          const reboundStep = intoSurface * slam.restitution;
          const absorb = intoSurface + reboundStep;
          this.matter.body.setVelocity(fighter.body, {
            x: fighter.body.velocity.x - surf.x * absorb,
            y: fighter.body.velocity.y - surf.y * absorb,
          });
          if (slam.cancelTumble) {
            this.matter.body.setAngularVelocity(fighter.body, 0);
          }
          sound.playShieldBlock();
          this.juice.shake(0.006, 70);
          this.juice.impactBurst(fighter.x, fighter.y, 0x48dbfb, 10);
          this.juice.comicPopup(
            fighter.x,
            fighter.y - 30,
            'TECH!!',
            '#48dbfb',
            28
          );
          fighter.rig.triggerSquash(1.16, 0.86, 120);
          return;
        }

        fighter.wallSlamCooldownMs = 450;
        sound.playBonk();
        // Pillar 2 — heavy wall-splat: +0.40 trauma, kicked back along the surface
        // normal so the frame lurches away from the wall the fighter just hit.
        this.juice.trauma(TRAUMA_WALL_SPLAT, {
          kickDirX: surf.x,
          kickDirY: surf.y,
        });
        this.juice.impactBurst(fighter.x, fighter.y, 0xffffff, 8);
        // NOTE: `slam.chipDamage` is deliberately NOT stacked on top here. This
        // branch already authors flat slam damage (14) which is the shipped
        // balance; adding kinetic chip on top would silently raise wall-slam
        // lethality. The chip value remains used by its own unit tests and is
        // available if the flat damage is ever replaced by the kinetic model.
        const died = fighter.takeHit({
          damage: 14,
          knockX: -fighter.body.velocity.x * 0.25,
          knockY: -4,
          bypassShield: true,
          comicWord: 'WALL SLAM!!',
          sourceLabel: 'HIGH-SPEED WALL SLAM',
          sourceIconKey: 'ui_ico_hazard_rubble',
          hitPointX: other.position.x,
          hitPointY: other.position.y,
        });
        if (died) {
          this.handleElimination(fighter, null, 'SPLATTERED!!');
          return;
        }
      }
    }

    // 3. Glass Bridge & Destructible Platform heavy impact wear!
    if (other.label === 'glass_panel' || other.label === 'destructible_platform') {
      const impact = Math.hypot(fighter.body.velocity.x, fighter.body.velocity.y);
      if (impact > 9.5 || fighter.meteorSlamming) {
        this.arena?.damageAtRadius(
          fighter.x,
          other.position.y,
          56,
          fighter.meteorSlamming ? 54 : impact * 1.45
        );
      }
    }

    // 4. Turbo Pinball Bumper Bounce!
    if (other.label === 'pinball_bumper') {
      sound.playJump();
      if (fighter.isHuman) {
        this.juice.comicPopup(fighter.x, fighter.y - 26, 'BOING!!', '#ffbe0b', 20);
      }
      const dx = fighter.x - other.position.x;
      const dy = fighter.y - other.position.y;
      const d = Math.hypot(dx, dy) || 1;
      this.matter.body.setVelocity(fighter.body, {
        x: Phaser.Math.Clamp((dx / d) * 21, -34, 34),
        y: Phaser.Math.Clamp((dy / d) * 19 - 4, -34, 34),
      });
    }

    // 5. Super-Spring Trampoline Launchpad!
    if (other.label === 'spring_pad') {
      sound.playJump();
      if (fighter.isHuman) {
        this.juice.comicPopup(fighter.x, fighter.y - 30, 'SPRING!!', '#48dbfb', 20);
      }
      const spRef = (other as unknown as { springRef?: { sprite: Phaser.GameObjects.Image } }).springRef;
      if (spRef?.sprite?.active) {
        spRef.sprite.setScale(1.25 * HD_SCALE, 0.52 * HD_SCALE);
        this.tweens.add({
          targets: spRef.sprite,
          scaleX: HD_SCALE,
          scaleY: HD_SCALE,
          duration: 210,
          ease: 'Elastic.easeOut',
        });
      }
      this.matter.body.setVelocity(fighter.body, {
        x: Phaser.Math.Clamp(fighter.body.velocity.x * 1.15, -32, 32),
        y: -26.5,
      });
      this.matter.body.setAngularVelocity(
        fighter.body,
        (fighter.body.velocity.x >= 0 ? 1 : -1) * 0.34
      );
    }

    // 6. Swinging or Chain-Snapped Spiked Magma Wrecking-Ball Clobber!
    if (other.label === 'wrecking_ball') {
      const ballSpd = Math.hypot(
        other.velocity.x - fighter.body.velocity.x,
        other.velocity.y - fighter.body.velocity.y
      );
      if (ballSpd > 5.2 && fighter.wallSlamCooldownMs <= 0) {
        fighter.wallSlamCooldownMs = 360;
        sound.playHeavyHit();
        this.hitstopMs = Math.max(this.hitstopMs, 36);
        const dx = fighter.x - other.position.x;
        const dy = fighter.y - other.position.y;
        const d = Math.hypot(dx, dy) || 1;
        const dmg = Phaser.Math.Clamp(Math.round(ballSpd * 2.1), 16, 42);
        const died = fighter.takeHit({
          damage: dmg,
          knockX: (dx / d) * 26,
          knockY: (dy / d) * 20 - 8,
          comicWord: 'WRECKED!!',
          sourceLabel: 'WRECKING BALL',
          sourceIconKey: 'ui_ico_hazard_rubble',
          spinTorque: 0.48 * Math.sign(dx || 1),
          hitPointX: other.position.x,
          hitPointY: other.position.y,
        });
        if (died) this.handleElimination(fighter, null, 'DEMOLISHED!!');
      }
    }

    // 6B. Falling Rubble Boulders from Destroyed Platforms (Environmental Cause & Effect!)
    if (other.label === 'falling_rubble') {
      const rubSpd = Math.hypot(other.velocity.x, other.velocity.y);
      if (rubSpd > 5.0 && fighter.wallSlamCooldownMs <= 0) {
        fighter.wallSlamCooldownMs = 320;
        sound.playHeavyHit();
        const dmg = Phaser.Math.Clamp(Math.round(rubSpd * 2.1), 18, 34);
        const died = fighter.takeHit({
          damage: dmg,
          knockX: Math.sign(fighter.x - other.position.x || 1) * 16,
          knockY: 8,
          comicWord: 'RUBBLE CRUSH!!',
          sourceLabel: 'FALLING RUBBLE',
          sourceIconKey: 'ui_ico_hazard_rubble',
          hitPointX: other.position.x,
          hitPointY: other.position.y,
        });
        if (died) this.handleElimination(fighter, null, 'CRUSHED!!');
      }
    }

    // 7. High-Velocity Prop Bowling (Crate / Barrel hurled into fighter — Mass & Lever-Arm Spin!)
    if (other.label === 'prop_crate' || other.label === 'prop_barrel') {
      const propSpd = Math.hypot(other.velocity.x, other.velocity.y);
      if (propSpd > 11.5 && fighter.wallSlamCooldownMs <= 0) {
        fighter.wallSlamCooldownMs = 340;
        sound.playBonk();
        const died = fighter.takeHit({
          damage: Math.round(propSpd * 1.35),
          knockX: other.velocity.x * 1.15,
          knockY: other.velocity.y * 0.45 - 8.5,
          comicWord: 'BOWLED!!',
          sourceLabel: other.label === 'prop_barrel' ? 'HURLED TNT BARREL' : 'FLYING CRATE',
          sourceIconKey: other.label === 'prop_barrel' ? 'ui_ico_hazard_tnt' : 'ui_ico_hazard_rubble',
          hitPointX: other.position.x,
          hitPointY: other.position.y,
        });
        // Equal-and-opposite rebound on the crate/barrel!
        this.matter.body.setVelocity(other, {
          x: -other.velocity.x * 0.42,
          y: -Math.abs(other.velocity.y) * 0.35 - 4,
        });
        if (died) this.handleElimination(fighter, null, 'STRIKE!!');
      }
    }
  }

  private handleMeteorLand(fighter: Fighter): void {
    const isAnvil = fighter.loadout.shape === 'anvil';
    const isSquare = fighter.loadout.shape === 'square';
    const shockRadius = isAnvil ? 230 : isSquare ? 168 : 125;
    const slamDamage = isAnvil ? 35 : 28;
    const slamKnock = isAnvil ? 31 : 26;
    sound.playHeavyHit();
    this.juice.shake(isAnvil ? 0.025 : 0.018, isAnvil ? 230 : 180);
    this.juice.impactBurst(
      fighter.x,
      fighter.y + 20,
      fighter.loadout.colorHex,
      isAnvil ? 16 : 12
    );
    this.juice.comicPopup(
      fighter.x,
      fighter.y - 36,
      isAnvil ? 'FORGE SLAM!!' : 'METEOR SLAM!!',
      isAnvil ? '#ffd32a' : '#ff9f43',
      isAnvil ? 30 : 26
    );

    this.weapons.meleeHitCircle(
      fighter,
      fighter.x,
      fighter.y + 12,
      shockRadius,
      slamDamage,
      slamKnock,
      0,
      -0.95,
      isAnvil ? 'ANVIL CRUSH!!' : 'LAUNCHED!!',
      this.fighters,
      this.arena,
      (victim, atk, word) => this.handleElimination(victim, atk, word),
      38
    );
  }

  private recordDamageCause(ev: DamageCauseEvent, victimIsHuman = true): void {
    if (!victimIsHuman) return;
    this.recentPlayerDamage.unshift(ev);
    if (this.recentPlayerDamage.length > 5) {
      this.recentPlayerDamage.length = 5;
    }
    this.events.emit('player-damaged', ev);
  }

  private startRound(): void {
    this.cleanupCurrentRound();
    this.surfaceTickCooldown.clear();
    this.recentPlayerDamage = [];
    this.roundEnding = false;
    this.activeEvent = null;
    this.resetImpactState();
    this.physicsClock.reset();
    this.bufferedPresses.clear();
    this.matter.world.engine.timing.timeScale = 1;
    this.matter.world.setGravity(0, getPhysicsTuning().gravityY);
    this.ai.reset();

    const arenaId: ArenaId =
      this.matchConfig.mode === 'boss_raid'
        ? 'boss_citadel'
        : this.roundNumber === 1 &&
          this.matchConfig.selectedArena &&
          this.matchConfig.selectedArena !== 'random'
        ? this.matchConfig.selectedArena
        : this.arenaOrder[(this.roundNumber - 1) % this.arenaOrder.length];

    const builder = new ArenaBuilder(this, this.juice);
    // One-way surface ids are assigned in build order, so an in-flight drop window
    // from the previous arena would key onto the wrong catwalk.
    this.oneWayDropState.clear();
    this.arena = builder.build(
      arenaId,
      (bx, by) => {
        // Pillar 2 — explosions add 0.35-0.65 trauma scaled by blast radius, so a
        // barrel pops the frame while a Solar Supernova genuinely rocks it.
        this.addCameraTrauma(traumaForExplosion(185));
        this.weapons.triggerExplosion(
          bx,
          by,
          185,
          44,
          null,
          this.fighters,
          this.arena,
          (victim, atk, word) => this.handleElimination(victim, atk, word)
        );
      },
      this.matchConfig.totalFighters
    );

    this.createStageDepthOverlays();

    const save = storage.get();
    const spawns = this.arena.spawnPoints;
    const usedColors = new Set<number>([save.p1Loadout.colorHex]);
    if (this.matchConfig.humanCount >= 2) {
      usedColors.add(save.p2Loadout.colorHex);
    }
    if (this.matchConfig.humanCount >= 3 && save.p3Loadout) {
      usedColors.add(save.p3Loadout.colorHex);
    }
    if (this.matchConfig.humanCount >= 4 && save.p4Loadout) {
      usedColors.add(save.p4Loadout.colorHex);
    }

    const pickRivalForSlot = (slot: number): RivalChampionSpec => {
      const seedOffset =
        (save.matchesPlayed * 3 + slot * 5 + (this.matchConfig.mode === 'boss_raid' ? 2 : 0)) %
        RIVAL_CHAMPIONS.length;
      // Prefer a Champion whose shape differs from P1!
      for (let step = 0; step < RIVAL_CHAMPIONS.length; step++) {
        const cand = RIVAL_CHAMPIONS[(seedOffset + step) % RIVAL_CHAMPIONS.length];
        if (cand.loadout.shape !== save.p1Loadout.shape) {
          return cand;
        }
      }
      return RIVAL_CHAMPIONS[seedOffset];
    };

    const count = this.matchConfig.totalFighters;
    for (let i = 0; i < count; i++) {
      const isHuman = i < this.matchConfig.humanCount;
      const isRaid = this.matchConfig.mode === 'boss_raid';

      let loadout: FighterLoadout;
      let name: string;
      if (i === 0) {
        loadout = { ...save.p1Loadout };
        name = 'P1';
      } else if (i === 1 && this.matchConfig.humanCount >= 2) {
        loadout = { ...save.p2Loadout };
        name = 'P2';
      } else if (i === 2 && this.matchConfig.humanCount >= 3) {
        loadout = { ...(save.p3Loadout ?? save.p1Loadout) };
        name = 'P3';
      } else if (i === 3 && this.matchConfig.humanCount >= 4) {
        loadout = { ...(save.p4Loadout ?? save.p2Loadout) };
        name = 'P4';
      } else {
        const champ = pickRivalForSlot(i);
        let rivalColor = champ.loadout.colorHex;
        if (usedColors.has(rivalColor)) {
          const fallback = COLORS.find((c) => !usedColors.has(c.hex));
          if (fallback) rivalColor = fallback.hex;
        }
        usedColors.add(rivalColor);
        loadout = { ...champ.loadout, colorHex: rivalColor };
        name = isRaid ? `★${champ.name}` : champ.name;
      }

      const team = isRaid ? 0 : i;
      const sp = spawns[i % spawns.length];

      const f = new Fighter(this, this.juice, {
        slot: i,
        name,
        team,
        isHuman,
        x: sp.x,
        y: sp.y,
        loadout,
        existingStats: this.persistentStats.get(i),
        arenaId: this.arena.meta.id,
      });
      f.onDamageTaken = (ev) => this.recordDamageCause(ev, f.isHuman);
      f.onImpactFreeze = (victim, attacker, durationMs) =>
        this.beginHitstop(victim, attacker, durationMs);
      this.persistentStats.set(i, f.stats);
      this.fighters.push(f);
    }

    if (this.matchConfig.mode === 'boss_raid') {
      const boss = new Fighter(this, this.juice, {
        slot: 99,
        name: 'EMPEROR OCTA',
        team: 99,
        isHuman: false,
        isBoss: true,
        x: this.arena.bossSpawn.x,
        y: this.arena.bossSpawn.y,
        loadout: {
          shape: 'hexagon',
          colorHex: 0x9b5de5,
          eyeStyle: 'demon',
          handStyle: 'shadow_claw',
          hat: 'crown',
        },
        arenaId: this.arena.meta.id,
      });
      if (this.matchConfig.totalFighters >= 4) {
        boss.maxHp = 760;
        boss.hp = 760;
        boss.displayHp = 760;
      }
      boss.equipWeapon('gauntlet');
      this.fighters.push(boss);
    }

    // Spawn 5 ready-to-grab iconic weapons across the scrolling stage right away!
    for (const wsp of this.arena.weaponSpawns) {
      this.weapons.spawnStagePickup(wsp.x, wsp.y);
    }

    this.weaponDropTimerMs = 4200;

    // Snap scrolling camera straight onto active human fighter(s) at round start!
    const startHumans = this.fighters.filter((f) => f.isHuman && f.alive);
    if (startHumans.length >= 2) {
      let minHX = Infinity;
      let maxHX = -Infinity;
      let minHY = Infinity;
      let maxHY = -Infinity;
      for (const hf of startHumans) {
        if (hf.x < minHX) minHX = hf.x;
        if (hf.x > maxHX) maxHX = hf.x;
        if (hf.y < minHY) minHY = hf.y;
        if (hf.y > maxHY) maxHY = hf.y;
      }
      this.camFocusX = (minHX + maxHX) * 0.5;
      this.camFocusY = (minHY + maxHY) * 0.5 - 24;
      const spanX = Math.max(580, maxHX - minHX + 380);
      const spanY = Math.max(360, maxHY - minHY + 310);
      const bz = this.computeBaseZoom();
      this.camZoom = Phaser.Math.Clamp(
        Math.min(this.scale.width / spanX, this.scale.height / spanY),
        bz * (this.matchConfig.totalFighters >= 3 ? 0.54 : 0.62),
        bz * 1.04
      );
      this.cameras.main.setZoom(this.camZoom);
      this.cameras.main.centerOn(this.camFocusX, this.camFocusY);
    } else if (this.fighters[0]) {
      const p1 = this.fighters[0];
      this.camFocusX = p1.x;
      this.camFocusY = p1.y - 30;
      this.camZoom = this.computeBaseZoom();
      this.cameras.main.setZoom(this.camZoom);
      this.cameras.main.centerOn(this.camFocusX, this.camFocusY);
    }
    this.arena.parallaxRig.update(this.cameras.main, 0, 16.67);

    this.events.emit('round-started', {
      round: this.roundNumber,
      arenaName: this.arena.meta.name,
      arenaSub: this.arena.meta.subtitle,
      // Pillar 7 — the banner needs the id, not just the display name, to print the
      // active biome physics callout.
      arenaId: this.arena.meta.id,
    });
  }

  private summonBossMinions(boss: Fighter): void {
    const activeMinions = this.fighters.filter(
      (f) => f.isMinion && f.alive
    ).length;
    if (activeMinions >= 3) return;

    const toSpawn = Math.min(2, 3 - activeMinions);
    this.juice.comicPopup(boss.x, boss.y - 84, 'ARISE, MINIONS!!', '#a55eea', 28);
    sound.playPortalWarp();

    for (let i = 0; i < toSpawn; i++) {
      const mx = Phaser.Math.Clamp(
        boss.x + (i === 0 ? -180 : 180),
        320,
        2280
      );
      const my = boss.y - 45;
      this.juice.impactBurst(mx, my, 0xa55eea, 10);

      const minion = new Fighter(this, this.juice, {
        slot: 200 + Math.floor(Math.random() * 9000),
        name: 'MINION',
        team: 99,
        isHuman: false,
        isMinion: true,
        x: mx,
        y: my,
        loadout: {
          shape: i % 2 === 0 ? 'triangle' : 'circle',
          colorHex: 0xff6b81,
          eyeStyle: 'googly',
          handStyle: 'shadow_claw',
          hat: 'none',
        },
      });
      if (Math.random() < 0.55) minion.equipWeapon('staff');
      this.fighters.push(minion);
    }
  }

  private triggerBossSpecial(boss: Fighter, enemies: Fighter[]): void {
    if (Math.random() < 0.5 && enemies.length > 0) {
      const pick = enemies[Math.floor(Math.random() * enemies.length)];
      this.weapons.summonSkyPiano(pick.x, boss);
    } else {
      const bossArsenal = [
        'axe',
        'gauntlet',
        'sword',
        'laser',
        'hammer',
        'blackhole',
        'shotgun',
      ] as const;
      const nextW = bossArsenal[Math.floor(Math.random() * bossArsenal.length)];
      boss.equipWeapon(nextW);
    }
  }

  private endPhysicsEvent(): void {
    if (!this.activeEvent) return;
    this.activeEvent = null;
    this.matter.world.setGravity(0, getPhysicsTuning().gravityY);
    for (const f of this.fighters) {
      if (!f.alive) continue;
      f.setRestitutionAllParts(f.isBoss ? 0.3 : f.spec.bounce);
      f.setGiantMode(false);
    }
    this.events.emit('physics-event', null);
  }

  public handleElimination(
    victim: Fighter,
    attacker: Fighter | null,
    word = 'KO!!'
  ): void {
    if (!victim.alive || this.roundEnding || this.matchEnded) return;

    let killer = attacker;
    if (!killer && victim.lastAttackerSlot !== null) {
      killer =
        this.fighters.find((f) => f.slot === victim.lastAttackerSlot) ?? null;
    }
    if (killer && killer.slot !== victim.slot) {
      killer.stats.kos++;
      killer.addOverdrive(35);
      // VALKYRIE PASSIVE (KO SIPHON): Restores +24 HP burst on scoring a KO!
      if (killer.alive && killer.loadout.shape === 'heart') {
        killer.hp = Math.min(killer.maxHp, killer.hp + 24);
        killer.displayHp = Math.max(killer.displayHp, killer.hp);
        this.juice.impactBurst(killer.x, killer.y, 0xff6b81, 10);
        this.juice.comicPopup(killer.x, killer.y - 44, '+24 KO SIPHON!', '#ff6b81', 21);
      }
    }

    const koX = victim.x;
    const koY = victim.y;

    if (victim.isMinion) {
      // Swarm units pop immediately; a ragdoll flight per minion would be noise.
      victim.eliminate(word);
      sound.playBonk();
      return;
    }

    // ── Pillar 9: real `LAUNCHED!! K.O.!!` trajectory ─────────────────────────
    // The killing blow has already written its impulse into the body, so that
    // momentum IS the launch vector. `computeKoLaunch` guarantees a readable
    // minimum (680 px/s, biased upward) when the lethal hit was too soft to
    // launch, and picks the ragdoll spin deterministically from the slot. The
    // clean K.O. burst is deferred until the flight resolves.
    const launch = computeKoLaunch({
      hitVecX: victim.body.velocity.x,
      hitVecY: victim.body.velocity.y,
      incomingSpeedPxS: stepToPxPerSec(
        Math.hypot(victim.body.velocity.x, victim.body.velocity.y)
      ),
      slot: victim.slot,
    });
    victim.startKoLaunch(launch, word);
    // Pillar 2 — K.O.!! launch: the loudest event in the game (+0.75 trauma),
    // kicked along the launch impulse so the frame snaps the way the body flies.
    this.juice.trauma(TRAUMA_KO_LAUNCH, {
      kickDirX: launch.vx ?? 0,
      kickDirY: launch.vy ?? 0,
    });

    sound.playHeavyHit();
    if (this.arena?.parallaxRig) {
      this.arena.parallaxRig.disturbAt(koX, koY, 0);
      this.arena.parallaxRig.triggerCauseEffectSurge(0.95);
    }

    this.checkRoundEndConditions(koX, koY);
  }

  private checkRoundEndConditions(koX: number, koY: number): void {
    if (this.roundEnding || this.matchEnded) return;

    if (this.matchConfig.mode === 'boss_raid') {
      const boss = this.fighters.find((f) => f.isBoss);
      const livingAllies = this.fighters.filter(
        (f) => f.team === 0 && f.alive
      );

      if (boss && !boss.alive) {
        this.triggerSlowMoRoundFinish(koX, koY, () => {
          this.finishBossRaid(true);
        });
      } else if (livingAllies.length === 0) {
        this.triggerSlowMoRoundFinish(koX, koY, () => {
          this.finishBossRaid(false);
        });
      }
      return;
    }

    const survivors = this.fighters.filter((f) => !f.isMinion && f.alive);
    if (survivors.length <= 1) {
      const winner = survivors[0] ?? null;
      if (winner) {
        winner.stats.roundWins++;
        winner.rig.setExpression('happy');
      }

      this.triggerSlowMoRoundFinish(
        winner ? winner.x : koX,
        winner ? winner.y : koY,
        () => {
          if (
            winner &&
            winner.stats.roundWins >= this.matchConfig.roundsToWin
          ) {
            this.finishTournament(winner);
          } else {
            this.roundNumber++;
            this.startRound();
          }
        }
      );
    }
  }

  private triggerSlowMoRoundFinish(
    focusX: number,
    focusY: number,
    afterCb: () => void
  ): void {
    this.roundEnding = true;
    // The K.O. slow-mo keeps simulating, so no combatant may stay frozen.
    this.resetImpactState();
    sound.playKoSlowMo();
    this.matter.world.engine.timing.timeScale = 0.24;

    this.juice.comicPopup(focusX, focusY - 42, 'K.O.!!', '#ffd32a', 54);

    this.tweens.add({
      targets: this,
      camFocusX: focusX,
      camFocusY: focusY,
      camZoom: this.computeBaseZoom() * 1.28,
      duration: 580,
      ease: 'Cubic.easeOut',
    });

    this.roundFinishTimer?.remove(false);
    this.roundFinishTimer = this.time.delayedCall(1450, () => {
      this.roundFinishTimer = null;
      if (!this.sys.isActive() || this.matchEnded) return;
      this.matter.world.engine.timing.timeScale = 1;
      afterCb();
    });
  }

  private finishBossRaid(victory: boolean): void {
    this.matchEnded = true;
    poki.gameplayStop();
    if (victory) {
      poki.happyTime(1.0);
      sound.playWinFanfare();
      storage.get().bossesDefeated++;
    }
    storage.get().matchesPlayed++;

    const coins = victory ? 160 : 45;
    storage.addCoins(coins);

    const allyStats = Array.from(this.persistentStats.values());
    const lastFatal = this.recentPlayerDamage[0];
    const summary: MatchSummaryData = {
      winnerTitle: victory ? 'EMPEROR OCTA DEFEATED!' : 'SQUAD WIPED OUT!',
      winnerColorCss: victory ? '#2ed573' : '#ff4757',
      coinsEarned: coins,
      awards: this.computeFunnyAwards(allyStats),
      standings: allyStats,
      isBossRaid: true,
      victory,
      lastPlayerKoCause:
        !victory && lastFatal
          ? `LAST HIT TAKEN: -${lastFatal.amount} HP • ${lastFatal.sourceLabel}${lastFatal.attackerName ? ` (${lastFatal.attackerName})` : ''}`
          : undefined,
    };
    this.events.emit('match-finished', summary);
  }

  private finishTournament(champion: Fighter): void {
    this.matchEnded = true;
    poki.gameplayStop();
    poki.happyTime(0.85);
    sound.playWinFanfare();

    storage.get().matchesPlayed++;
    const humanWon = champion.isHuman;
    const coins = humanWon ? 120 : 50;
    storage.addCoins(coins);

    const standings = Array.from(this.persistentStats.values()).sort(
      (a, b) => b.roundWins - a.roundWins || b.kos - a.kos
    );

    const lastFatal = this.recentPlayerDamage[0];
    const summary: MatchSummaryData = {
      winnerTitle: `${champion.name} WINS THE CROWN!`,
      winnerColorCss: `#${champion.loadout.colorHex
        .toString(16)
        .padStart(6, '0')}`,
      coinsEarned: coins,
      awards: this.computeFunnyAwards(standings),
      standings,
      isBossRaid: false,
      victory: humanWon,
      lastPlayerKoCause:
        !humanWon && lastFatal
          ? `LAST HIT TAKEN: -${lastFatal.amount} HP • ${lastFatal.sourceLabel}${lastFatal.attackerName ? ` (${lastFatal.attackerName})` : ''}`
          : undefined,
    };
    this.events.emit('match-finished', summary);
  }

  private computeFunnyAwards(
    stats: FighterMatchStats[]
  ): { title: string; holder: string; detail: string }[] {
    const awards: { title: string; holder: string; detail: string }[] = [];
    if (stats.length === 0) return awards;

    const byDamage = [...stats].sort((a, b) => b.damageDealt - a.damageDealt)[0];
    awards.push({
      title: 'HEAVY HITTER',
      holder: byDamage.name,
      detail: `${Math.max(1, Math.round(byDamage.damageDealt))} DMG dealt`,
    });

    const byPiano = [...stats].sort(
      (a, b) => b.pianosDropped - a.pianosDropped
    )[0];
    const byBlock = [...stats].sort((a, b) => b.blocksDone - a.blocksDone)[0];
    const byKo = [...stats].sort((a, b) => b.kos - a.kos)[0];
    if (byPiano.pianosDropped > 0) {
      awards.push({
        title: 'MOZART MENACE',
        holder: byPiano.name,
        detail: `${byPiano.pianosDropped} Pianos dropped`,
      });
    } else if (byBlock.blocksDone > 0) {
      awards.push({
        title: 'PARRY MASTER',
        holder: byBlock.name,
        detail: `${byBlock.blocksDone} Hits parried`,
      });
    } else {
      awards.push({
        title: 'KO MACHINE',
        holder: byKo.name,
        detail: `${byKo.kos} Knockouts`,
      });
    }

    const byYeet = [...stats].sort(
      (a, b) =>
        b.weaponsThrown + b.portalsUsed - (a.weaponsThrown + a.portalsUsed)
    )[0];
    if (byYeet.weaponsThrown + byYeet.portalsUsed > 0) {
      awards.push({
        title: 'CHAOS TRICKSTER',
        holder: byYeet.name,
        detail: `${byYeet.weaponsThrown} Yeets • ${byYeet.portalsUsed} Portals`,
      });
    } else {
      const byTank = [...stats].sort((a, b) => b.damageTaken - a.damageTaken)[0];
      awards.push({
        title: 'TOUGH COOKIE',
        holder: byTank.name,
        detail: `${Math.max(1, Math.round(byTank.damageTaken))} DMG tanked`,
      });
    }

    return awards;
  }

  public setPausedState(paused: boolean): void {
    this.isPaused = paused;
    if (paused) {
      this.matter.pause();
      poki.gameplayStop();
    } else {
      this.matter.resume();
      poki.gameplayStart();
    }
  }

  public restartMatch(): void {
    this.cleanupCurrentRound();
    this.scene.restart({ matchConfig: this.matchConfig });
  }

  public exitToMenu(): void {
    this.cleanupCurrentRound();
    if (this.scene.isActive('UIScene')) {
      this.scene.sleep('UIScene');
    }
    this.scene.start('MenuScene');
  }

  private cleanupCurrentRound(): void {
    this.postStepQueue = [];
    this.roundFinishTimer?.remove(false);
    this.roundFinishTimer = null;
    this.weapons?.clearAll();
    this.juice?.clearAll();
    this.fighters.forEach((f) => f.destroy());
    this.fighters = [];
    this.arena?.destroy();
  }

  private latchHumanInputs(): Map<number, PlayerInputState> {
    const map = new Map<number, PlayerInputState>();
    const hc = this.matchConfig.humanCount;
    for (const f of this.fighters) {
      if (!f.alive || !f.isHuman) continue;
      const pIdx = Math.min(3, Math.max(0, f.slot)) as 0 | 1 | 2 | 3;
      const raw = this.inputMgr.readPlayerInput(pIdx, hc === 1);
      const buf = this.bufferedPresses.get(f.slot) ?? {
        jump: false,
        airJump: false,
        attack: false,
        dash: false,
        throwW: false,
        shield: false,
      };
      if (raw.jumpPressed) buf.jump = true;
      if (raw.jumpPressed && raw.airJumpAllowed) buf.airJump = true;
      if (raw.attackPressed) buf.attack = true;
      if (raw.dashPressed) buf.dash = true;
      if (raw.throwPressed) buf.throwW = true;
      if (raw.shieldPressed) buf.shield = true;
      this.bufferedPresses.set(f.slot, buf);
      map.set(f.slot, raw);
    }
    return map;
  }

  update(time: number, dt: number): void {
    if (this.isPaused || this.matchEnded || !this.arena) return;

    const safeDt = Math.min(Math.max(0.5, dt), 50);

    // Safely flush deferred Matter collision actions outside Matter's solver loop!
    if (this.postStepQueue.length > 0) {
      const queued = this.postStepQueue;
      this.postStepQueue = [];
      for (const fn of queued) {
        if (this.roundEnding || this.matchEnded) break;
        fn();
      }
    }

    // Read & latch human inputs EVERY render frame so presses & mouse aim are instant!
    const currentHumanInputs = this.latchHumanInputs();

    this.juice.update(safeDt);

    // NOTE: hitstop is no longer decayed here against the render delta. It is a
    // real freeze now, decayed inside the fixed simulation step so the beat lasts
    // a deterministic number of 90Hz ticks at any refresh rate. See the hitstop
    // block at the end of `runFixedSimulationStep`.
    if (!this.roundEnding && this.matter.world.engine.timing.timeScale !== 1) {
      this.matter.world.engine.timing.timeScale = 1;
    }

    // Strict fixed-timestep simulation: bank the (clamped, refresh-rate-snapped)
    // frame delta, run as many exact 90Hz substeps as the budget allows, then
    // hand the leftover to the renderer as an interpolation alpha.
    const frame = this.physicsClock.advanceMs(safeDt);
    const stepMs = this.physicsClock.fixedDtMs;

    let stepsRun = 0;
    for (; stepsRun < frame.steps; stepsRun++) {
      this.runFixedSimulationStep(time, stepMs, currentHumanInputs);
      // A round/match transition must short-circuit the remaining substeps so we
      // never simulate into a scene that has already begun tearing down.
      if (this.roundEnding || this.matchEnded) break;
    }

    const interpAlpha = frame.alpha;

    for (const f of this.fighters) {
      if (!f.alive) continue;
      f.syncInterpolatedVisuals(
        interpAlpha,
        this.camZoom,
        this.arena.projectShadowY(f.x, f.y)
      );
      // Directional vibration on the frozen combatants during hitstop. Applied to
      // the visual rig only, after the interpolation sync, so the pinned physics
      // body is never perturbed and no collision is disturbed by the shake.
      if (this.hitstopMs > 0 && this.hitstopFrozen.has(f)) {
        const shake = hitstopShakeOffset(this.hitstopMs, this.hitstopTotalMs);
        f.rig.root.x += shake.x;
        f.rig.root.y += shake.y;
      }
    }

    this.trajectorySight.update(time, this.fighters, this.arena);
    this.updateScrollingCamera(safeDt);
  }

  /**
   * Substeps needed for this tick so that no fast dynamic body travels further
   * than `CCD_DISPLACEMENT_FRACTION` of its own smallest extent in one go.
   *
   * Matter stores velocity in px per 60Hz base-delta, so the distance actually
   * covered by one `stepMs` tick is `|v| * (stepMs / 16.667)`.
   *
   * Scans only the bodies that can reach the extreme authored velocities —
   * fighters (which includes minions and bosses) and weapon pickups. Deliberately
   * allocation-free: this runs on every fixed tick at 90Hz, so `Composite
   * .allBodies` (which builds a fresh array) is not an option here.
   */
  /**
   * Pillar 10 guardrail: clamp every fighter inside the terminal-velocity and
   * angular-speed ceilings, once per fixed tick.
   *
   * This exists because the ceiling cannot be enforced at each call site: the
   * loosest direct `setVelocity` clamps in this file are ±32 Matter steps
   * (= 1,920 px/s), which is *above* the 1,650 px/s combat cap, and recoil, yeet,
   * blast and parry impulses all stack on top of whatever velocity a fighter
   * already had. A single post-write pass bounds the result regardless of which
   * system produced it, so no body can ever glitch out of the simulation.
   *
   * The K.O. launch phase is exempted to the higher 2,200 px/s ceiling so the
   * ragdoll can genuinely fly the arena.
   */
  private enforceTerminalVelocity(): void {
    for (const f of this.fighters) {
      if (!f.alive) continue;
      const ko = f.koLaunch.phase === 'launching';
      const v = clampToTerminalVelocity(
        stepToPxPerSec(f.body.velocity.x),
        stepToPxPerSec(f.body.velocity.y),
        ko
      );
      if (v.clamped) {
        this.matter.body.setVelocity(f.body, {
          x: pxPerSecToStep(v.vx),
          y: pxPerSecToStep(v.vy),
        });
      }
      // Angular clamp is in rad/s; Matter's angularVelocity is rad per base tick.
      const omegaRadS = stepToPxPerSec(f.body.angularVelocity);
      const clampedOmega = clampOmega(omegaRadS);
      if (clampedOmega !== omegaRadS) {
        this.matter.body.setAngularVelocity(
          f.body,
          pxPerSecToStep(clampedOmega)
        );
      }
    }
  }

  /**
   * Nearest active threat that could legitimately intersect `f`'s shield arc, or
   * `null` when nothing is there.
   *
   * Feeds `GuardPhysics.shouldAwardGuardReward`, which is the whole fix for the
   * reported phantom `AEGIS ROLL!` in empty air: guard rewards were previously
   * granted on shield-drop + dash alone, with no threat test whatsoever. Now
   * every reward requires an actual projectile, kinetic thrown weapon, explosion
   * or incoming enemy body within reach.
   */
  private queryShieldThreat(f: Fighter): ShieldThreat | null {
    let best: ShieldThreat | null = null;
    let bestDist = Infinity;

    const consider = (
      kind: ShieldThreat['kind'],
      x: number,
      y: number,
      active: boolean
    ): void => {
      if (!active) return;
      const d = Math.hypot(x - f.x, y - f.y);
      const range =
        kind === 'explosion'
          ? SHIELD_THREAT_RANGE_EXPLOSION_PX
          : Math.max(190, f.isBoss ? 260 : 190);
      if (d > range || d >= bestDist) return;
      bestDist = d;
      best = { kind, x, y, active: true };
    };

    // Enemy projectiles in flight.
    for (const p of this.weapons.projectiles) {
      if (p.owner === f || p.owner.team === f.team) continue;
      consider('projectile', p.x, p.y, p.ageMs <= p.maxAgeMs);
    }

    // Kinetic thrown weapons still armed (above the arming speed threshold).
    for (const pk of this.weapons.pickups) {
      if (!pk || pk.removed || pk.thrownBySlot === f.slot) continue;
      const spd = stepToPxPerSec(
        Math.hypot(pk.body.velocity.x, pk.body.velocity.y)
      );
      consider('thrown', pk.body.position.x, pk.body.position.y, spd > 190);
    }

    // Incoming enemy bodies: a dash/roll ram, or a fighter closing at speed.
    for (const o of this.fighters) {
      if (o === f || !o.alive || o.team === f.team) continue;
      const dx = f.x - o.x;
      const dy = f.y - o.y;
      const d = Math.hypot(dx, dy);
      if (d > 210) continue;
      const closing =
        d > 1e-6 &&
        (stepToPxPerSec(o.body.velocity.x) * (dx / d) +
          stepToPxPerSec(o.body.velocity.y) * (dy / d)) >
          120;
      consider('melee', o.x, o.y, o.dashInvulnMs > 0 || closing);
    }

    // Active blast markers (explosions register a short-lived threat point).
    for (const b of this.activeBlastThreats) {
      consider('explosion', b.x, b.y, b.remainingMs > 0);
    }

    return best;
  }

  private computeStepSubsteps(stepMs: number): number {
    const deltaScale = stepMs / (1000 / 60);
    let needed = 1;

    const consider = (body: MatterJS.BodyType | undefined): void => {
      if (!body || body.isStatic || body.isSleeping) return;
      const b = body.bounds;
      const w = b.max.x - b.min.x;
      const h = b.max.y - b.min.y;
      const disp =
        Math.hypot(body.velocity.x, body.velocity.y) * deltaScale;
      const n = computeCcdSubsteps(disp, w, h);
      if (n > needed) needed = n;
    };

    for (const f of this.fighters) {
      if (f.alive) consider(f.body);
    }
    for (const pk of this.weapons.pickups) {
      if (pk && !pk.removed) consider(pk.body);
    }
    return needed;
  }

  /**
   * Resolve one-way (`--------`) drop-through catwalks for one fighter for one tick.
   *
   * Returns the per-catwalk resolution for this tick, or null when the arena has no
   * catwalks at all — in which case nothing is touched and the 18 shipped arenas never
   * enter this path.
   *
   * The caller must feed the SAME result into the support query, because grounding in
   * this game is decided twice and independently: physically by Matter collision, and
   * logically by `ArenaBuilder.querySupportAt`, which is what
   * `Fighter.probeGroundSupport` reports as `grounded`. Suppressing only one of the two
   * gives a fighter that falls through a deck while `isGrounded()` still returns true,
   * leaving jump, dash, shield and the coyote-time window all reading ground that is
   * not there. Suppression is per catwalk id, not blanket, so the deck being dropped
   * through goes non-solid while the one below it stays put.
   */
  private resolveOneWayPlatforms(
    f: Fighter,
    input: PlayerInputState,
    nowMs: number
  ): OneWayTickResult | null {
    const surfaces = this.arena.oneWaySurfaces;
    if (surfaces.length === 0) return null;

    const body = f.body;
    const bottomY = body.bounds.max.y;
    const halfW = (body.bounds.max.x - body.bounds.min.x) * 0.5;
    if (!Number.isFinite(bottomY) || !Number.isFinite(halfW)) return null;

    let rec = this.oneWayDropState.get(f);
    if (!rec) {
      rec = { state: NO_ONE_WAY_DROP, prevBottomY: bottomY };
      this.oneWayDropState.set(f, rec);
    }

    // A drop starts only on a deliberate down+jump. Probing ground support costs six
    // sample points against every solid box, so it is gated on the press rather than
    // run every tick — which also means a plain jump is never even considered here and
    // can never be silently eaten on a solid deck.
    const downHeld = (input.moveY ?? 0) > 0.5 || input.crouchShield === true;
    if (downHeld && input.jumpPressed) {
      const support = f.probeGroundSupport(this.arena.querySupportAt);
      const standing = oneWaySurfaceUnderFighter({
        surfaces,
        fighterX: f.x,
        fighterHalfW: halfW,
        supportSurfaceId: support.supportOneWaySurfaceId,
        supportTopY: support.supportOneWayTopY,
      });
      if (
        standing !== null &&
        shouldBeginDropThrough({
          grounded: support.grounded,
          jumpPressed: input.jumpPressed,
          moveY: input.moveY,
          crouchShield: input.crouchShield,
          standingSurface: standing,
          state: rec.state,
        })
      ) {
        rec.state = { dropSurfaceId: standing.id, dropStartedAtMs: nowMs };
      }
    }

    const r = oneWayCollisionState({
      surfaces,
      fighterX: f.x,
      fighterHalfW: halfW,
      prevBottomY: rec.prevBottomY,
      bottomY,
      velY: body.velocity.y,
      state: rec.state,
      nowMs,
    });

    setCollisionMask(body, r.mask);
    // Prune a finished window so a stale id cannot suppress the same surface again on
    // a later, unrelated pass.
    rec.state = advanceOneWayDrop(rec.state, r.stillDropping);
    rec.prevBottomY = bottomY;
    return r;
  }

  private runFixedSimulationStep(
    time: number,
    stepMs: number,
    humanInputs: Map<number, PlayerInputState>
  ): void {
    for (const f of this.fighters) {
      // A launched ragdoll is dead but still in flight, so it must keep posing.
      if (f.alive || f.koLaunching) f.capturePrevPose();
    }

    this.arena.update(time, stepMs);

    if (!this.roundEnding) {
      this.weaponDropTimerMs -= stepMs;
      // A pickup consumed by lava/abyss asks for an immediate replacement drop
      // elsewhere rather than waiting out the full timer (pillar 9).
      if (this.weapons.weaponRespawnRequested) {
        this.weapons.weaponRespawnRequested = false;
        this.weaponDropTimerMs = Math.min(this.weaponDropTimerMs, 900);
      }
      if (this.weaponDropTimerMs <= 0) {
        this.weaponDropTimerMs = 10500;
        if (this.weapons.pickups.length < 3) {
          const rx = Phaser.Math.Clamp(
            this.camFocusX + Phaser.Math.Between(-420, 420),
            340,
            2260
          );
          this.weapons.spawnSkyDrop(rx, this.arena.enclosed ? 165 : 20);
        }
      }

      // Only tick manually/scripted active physics events — no random unprompted piano-rain chaos!
      if (this.activeEvent) {
        this.eventRemainingMs -= stepMs;
        if (this.activeEvent.id === 'piano_rain') {
          this.pianoRainTickMs -= stepMs;
          if (this.pianoRainTickMs <= 0) {
            this.pianoRainTickMs = 1450;
            const px = Phaser.Math.Clamp(
              this.camFocusX + Phaser.Math.Between(-500, 500),
              280,
              2320
            );
            this.weapons.summonSkyPiano(px, null);
          }
        }
        if (this.eventRemainingMs <= 0) {
          this.endPhysicsEvent();
        }
      }
    }

    const manaMult = this.activeEvent?.id === 'giant_overdrive' ? 2.5 : 1.0;
    const windX =
      this.activeEvent?.id === 'wind_storm' ? 0.0019 * this.windDir : 0;
    this.arena.parallaxRig.setWind(windX * 500);

    // Boss Citadel Tactical Mechanic: Shattering side Reactor Pylons weakens Emperor Octa's armor!
    let brokenPylons = 0;
    const pylons = this.arena.reactorPylons;
    for (let pi = 0; pi < pylons.length; pi++) {
      if (pylons[pi].destroyed) brokenPylons++;
    }

    const fCount = this.fighters.length;
    for (let fi = 0; fi < fCount; fi++) {
      const f = this.fighters[fi];
      if (!f || !f.alive) continue;

      if (f.isBoss && brokenPylons > 0 && f.overdriveMs <= 0) {
        // Subtle crackling feedback when Pylons are down
        f.stamina = Math.min(f.stamina, f.maxStamina * (1 - brokenPylons * 0.22));
      }

      f.inRestZone = false;
      for (const rz of this.arena.restZones) {
        if (
          Math.abs(f.x - rz.x) <= rz.w / 2 &&
          Math.abs(f.y - rz.y) <= rz.h / 2 &&
          rz.charge > 4
        ) {
          f.inRestZone = true;
          if (rz.healsHp && f.hp < f.maxHp) {
            const healAmt = 10.5 * (stepMs / 1000);
            f.hp = Math.min(f.maxHp, f.hp + healAmt);
            rz.charge = Math.max(0, rz.charge - healAmt * 2.1);
          }
          break;
        }
      }

      // Ocean Hydrodynamic Buoyancy OR Non-Newtonian Viscous Bio-Slime Vat Physics!
      const surfY = this.arena.getWaterSurfaceY(f.x, time);
      if (surfY !== null) {
        const subDepth = f.y + (f.isBoss ? 58 : 28) - surfY;
        if (subDepth > 0) {
          const isSlime = this.arena.isNonNewtonianSlime;
          // Non-Newtonian Bio-Slime: high-speed impact (Meteor Slam / spike!) rebounds elastically sky-high!
          if (isSlime && !f.inWater && (f.body.velocity.y > 13.5 || f.meteorSlamming)) {
            f.meteorSlamming = false;
            const bounceVy = -Math.min(23.5, Math.max(16.5, f.body.velocity.y * 1.12));
            this.matter.body.setVelocity(f.body, {
              x: f.body.velocity.x * 1.05,
              y: bounceVy,
            });
            f.rig.triggerSquash(1.38, 0.66, 200);
            this.juice.liquidSplashPlume(f.x, surfY, 'slime');
            this.juice.comicPopup(f.x, surfY - 26, 'SLIME BOUNCE!!', '#2ed573', 21);
            sound.playJump();
            f.inWater = false;
          } else {
            if (!f.inWater && f.body.velocity.y > 3.2) {
              this.juice.liquidSplashPlume(
                f.x,
                surfY,
                isSlime ? 'slime' : 'ocean'
              );
              if (f.isHuman) {
                this.juice.comicPopup(
                  f.x,
                  surfY - 18,
                  isSlime ? 'GOO VAT!' : 'SPLASH!',
                  isSlime ? '#2ed573' : '#74f2ff',
                  18
                );
              }
            }
            f.inWater = true;
            const subFrac = Phaser.Math.Clamp(subDepth / 62, 0, 1.15);
            // Dimensionless buoyancy ratio: the 1.17 reference tracks the
            // recalibrated mass scale so per-shape behaviour is preserved.
            const densityMult = Phaser.Math.Clamp(1.17 / f.spec.mass, 0.65, 1.38);
            this.matter.body.applyForce(f.body, f.body.position, {
              x: Math.cos(f.x * 0.0095 + time * 0.0032) * 0.00018 * f.body.mass,
              y: -subFrac * (isSlime ? 0.00195 : 0.00168) * densityMult * f.body.mass,
            });
            if (f.body.velocity.y > 1.8) {
              this.matter.body.setVelocity(f.body, {
                x: f.body.velocity.x * (isSlime ? 0.86 : 0.92),
                y: f.body.velocity.y * (isSlime ? 0.78 : 0.84),
              });
            }
          }
        } else {
          f.inWater = false;
        }
      } else {
        f.inWater = false;
      }

      // Environmental Surface Scars: Ice Skating, Ember Scorch & Electrified Floor!
      const surf = this.arena.getSurfaceAt(f.x, f.y + (f.isBoss ? 56 : 30));
      f.onIceSurface = surf === 'ice';
      const prevSurfCd = Math.max(
        0,
        (this.surfaceTickCooldown.get(f.slot) ?? 0) - stepMs
      );
      this.surfaceTickCooldown.set(f.slot, prevSurfCd);
      if (
        (surf === 'fire' || surf === 'shock') &&
        prevSurfCd <= 0 &&
        f.isGrounded() &&
        f.dashInvulnMs <= 0
      ) {
        this.surfaceTickCooldown.set(f.slot, 740);
        const diedSurf = f.takeHit({
          damage: surf === 'fire' ? 8 : 9,
          knockX: 0,
          knockY: surf === 'shock' ? -7.5 : -4.5,
          bypassShield: true,
          comicWord: surf === 'fire' ? 'SINGED!' : 'ZAPPED!',
          sourceLabel: surf === 'fire' ? 'SCORCHED FLOOR' : 'SHOCKED FLOOR',
          sourceIconKey:
            surf === 'fire' ? 'ui_ico_hazard_fire' : 'ui_ico_hazard_shock',
          hitPointX: f.x,
          hitPointY: f.y + 24,
        });
        if (diedSurf) {
          this.handleElimination(
            f,
            null,
            surf === 'fire' ? 'ROASTED!!' : 'FRIED!!'
          );
          continue;
        }
      }

      // Stage Tactical Flow Forces (Lava Thermal Updrafts, Ocean Geysers & Sakura Wind Slipstreams!)
      const flow = this.arena.getFlowForceAt(f.x, f.y, time);
      if ((flow.fx !== 0 || flow.fy !== 0) && !f.meteorSlamming && !f.isGrounded()) {
        const aeroMult =
          f.loadout.shape === 'crescent' || f.loadout.shape === 'ghost'
            ? 1.75
            : 1.05;
        this.matter.body.applyForce(f.body, f.body.position, {
          x: flow.fx * aeroMult * f.body.mass,
          y: flow.fy * aeroMult * f.body.mass,
        });
      }

      let stepInput: PlayerInputState;
      if (f.isHuman) {
        const base =
          humanInputs.get(f.slot) ??
          this.inputMgr.readPlayerInput(
            Math.min(3, Math.max(0, f.slot)) as 0 | 1 | 2 | 3,
            this.matchConfig.humanCount === 1
          );
        const buf = this.bufferedPresses.get(f.slot);
        stepInput = {
          ...base,
          jumpPressed: Boolean(buf?.jump),
          airJumpAllowed: Boolean(buf?.airJump),
          attackPressed: Boolean(buf?.attack),
          dashPressed: Boolean(buf?.dash),
          throwPressed: Boolean(buf?.throwW),
          shieldPressed: Boolean(buf?.shield),
        };
        if (buf) {
          buf.jump = false;
          buf.airJump = false;
          buf.attack = false;
          buf.dash = false;
          buf.throwW = false;
          buf.shield = false;
        }
      } else {
        stepInput = this.ai.computeInput(
          f,
          stepMs,
          this.fighters,
          this.arena,
          this.weapons,
          {
            onBossSummonMinions: (boss) => this.summonBossMinions(boss),
            onBossSpecial: (boss, enemies) =>
              this.triggerBossSpecial(boss, enemies),
          }
        );
      }

      // One decision, two consumers: the collision mask (inside) and the support
      // query (below) must agree, per catwalk, or the fighter falls through a deck
      // while still reading it as ground.
      const oneWay = this.resolveOneWayPlatforms(f, stepInput, time);
      const arenaSupportQuery = this.arena.querySupportAt;
      const stepSupportQuery =
        oneWay === null || oneWay.passThroughIds.length === 0
          ? arenaSupportQuery
          : (x: number, y: number) => {
              const q = arenaSupportQuery(x, y);
              // Suppress only the catwalks this fighter is passing through. Ordinary
              // geometry — and the next catwalk down — still supports it, so a drop
              // off one ledge lands on the next instead of falling out of the stage.
              if (q.hit && isPassingThrough(oneWay, q.oneWaySurfaceId)) {
                return {
                  hit: false,
                  slopeAngle: 0,
                  supportVx: 0,
                  normalX: 0,
                  boxHeightPx: 0,
                  oneWayTopY: null,
                  oneWaySurfaceId: null,
                };
              }
              return q;
            };

      f.update(stepMs, stepInput, {
        manaRateMult: manaMult,
        windForceX: windX,
        supportQuery: stepSupportQuery,
        queryShieldThreat: (who) => this.queryShieldThreat(who),
        onAttack: (who) =>
          this.weapons.performAttack(
            who,
            this.fighters,
            this.arena,
            (victim, atk, word) => this.handleElimination(victim, atk, word)
          ),
        onThrowWeapon: (who) => this.weapons.throwWeapon(who, this.arena),
        onMeteorLand: (who) => this.handleMeteorLand(who),
      });

      if (stepInput.dashPressed && f.dashInvulnMs > 0) {
        this.arena.parallaxRig.disturbAt(f.x, f.y, f.body.velocity.x);
        // Neon Glass Skyway Hydroplane Strips (#153): +28% dash speed on outer rain-slick sky-decks!
        if (
          this.arena.meta.id === 'glass_bridge' &&
          (f.x < 940 || f.x > 1660) &&
          Math.abs(f.y - 620) < 95
        ) {
          this.matter.body.setVelocity(f.body, {
            x: Phaser.Math.Clamp(f.body.velocity.x * 1.28, -32, 32),
            y: f.body.velocity.y,
          });
          this.juice.impactBurst(f.x, f.y + 22, 0x00f5d4, 6);
        }
      }

      // Sakura Wind-Citadel Pink Cloud Cushion Banks (#157): one upward cloud-puff save on outer flanks!
      if (
        this.arena.meta.id === 'sky_shrine' &&
        f.alive &&
        !this.cloudSaveUsed.has(f.slot) &&
        f.y > 700 &&
        f.body.velocity.y > 2.5 &&
        (f.x < 480 || f.x > 2120)
      ) {
        this.cloudSaveUsed.add(f.slot);
        this.matter.body.setVelocity(f.body, {
          x: f.body.velocity.x * 0.72 + (f.x < 1300 ? 4.5 : -4.5),
          y: -20.5,
        });
        f.rig.triggerSquash(1.32, 0.72, 180);
        this.juice.impactBurst(f.x, f.y + 18, 0xff9ff3, 10);
        this.juice.comicPopup(f.x, f.y - 28, 'CLOUD CUSHION SAVE!', '#ff9ff3', 20);
        sound.playJump();
      }

      if (f.isBoss && f.alive && f.y < 165) {
        this.matter.body.setPosition(f.body, { x: f.x, y: 165 });
        if (f.body.velocity.y < 0) {
          this.matter.body.setVelocity(f.body, {
            x: f.body.velocity.x,
            y: 1.5,
          });
        }
      }

      if (
        (this.arena.hazardY !== null && f.y > this.arena.hazardY) ||
        f.x < this.arena.bounds.minX - 180 ||
        f.x > this.arena.bounds.maxX + 180 ||
        f.y > this.arena.bounds.maxY + 140
      ) {
        const isLava = this.arena.hazardType === 'lava';
        const isOcean = this.arena.hazardType === 'ocean';
        if (this.arena.hazardY !== null && f.y > this.arena.hazardY) {
          this.juice.liquidSplashPlume(
            f.x,
            this.arena.hazardY - 12,
            this.arena.isNonNewtonianSlime
              ? 'slime'
              : isLava
              ? 'magma'
              : 'ocean'
          );
        }
        const word = this.arena.isNonNewtonianSlime
          ? 'DISSOLVED!!'
          : isLava
          ? 'SIZZLED!!'
          : isOcean
          ? 'SPLASHED!!'
          : 'RING OUT!!';
        if (f.isHuman) {
          this.recordDamageCause(
            {
              id: Math.floor(Math.random() * 1e9),
              victimSlot: f.slot,
              amount: Math.max(1, Math.round(f.hp)),
              sourceLabel: this.arena.isNonNewtonianSlime
                ? 'BIO-SLIME VAT'
                : isLava
                ? 'MOLTEN LAVA PIT'
                : isOcean
                ? 'ABYSSAL OCEAN'
                : 'STAGE RING-OUT',
              attackerName: 'STAGE',
              iconKey: isLava ? 'ui_ico_hazard_fire' : 'ui_ico_hazard_tnt',
              accentHex: this.arena.isNonNewtonianSlime ? 0x2ed573 : 0xff4757,
              isKo: true,
            },
            true
          );
        }
        this.handleElimination(f, null, word);
      }
    }

    // Low-skimming projectile wake sparks/droplets over fluid surfaces (#197)
    const fluidSurfY =
      this.arena.waterLevelY ??
      (this.arena.hazardType === 'lava' || this.arena.hazardType === 'ocean'
        ? this.arena.hazardY
        : null);
    if (this.skimSparkCdMs > 0) {
      this.skimSparkCdMs = Math.max(0, this.skimSparkCdMs - stepMs);
    } else if (fluidSurfY !== null && this.weapons.projectiles.length > 0) {
      for (let pi = 0; pi < this.weapons.projectiles.length; pi++) {
        const pr = this.weapons.projectiles[pi];
        if (
          pr.y >= fluidSurfY - 30 &&
          pr.y <= fluidSurfY + 8 &&
          Math.hypot(pr.vx, pr.vy) > 420
        ) {
          this.skimSparkCdMs = 55;
          const wakeCol = this.arena.isNonNewtonianSlime
            ? 0x2ed573
            : this.arena.hazardType === 'lava'
              ? 0xff9f43
              : 0x74f2ff;
          this.juice.impactBurst(pr.x, fluidSurfY - 4, wakeCol, 4);
          this.arena.parallaxRig.disturbAt(pr.x, fluidSurfY, pr.vx * 0.03);
          break;
        }
      }
    }

    this.weapons.update(
      time,
      stepMs,
      this.fighters,
      this.arena,
      (victim, atk, word) => this.handleElimination(victim, atk, word)
    );

    // Fixed 90Hz deterministic Matter.js step, with CCD gated on actual need.
    //
    // At 90Hz a full-size fighter travels at most ~21.3px per substep even at the
    // extreme authored ±32-step clamps (bumper rebound, body check, hydroplane
    // strips, spring pads) against a ~58px minimum extent — comfortably inside
    // `CCD_DISPLACEMENT_FRACTION`, so `computeStepSubsteps` returns 1 and this
    // costs one allocation-free pass over a handful of bodies. Only the smaller
    // bodies (minions at radius × 0.78, weapon pickups) can exceed the budget at
    // those same extreme velocities; when that happens the tick is subdivided so
    // nothing tunnels through a thin platform.
    for (let i = this.activeBlastThreats.length - 1; i >= 0; i--) {
      this.activeBlastThreats[i].remainingMs -= stepMs;
      if (this.activeBlastThreats[i].remainingMs <= 0) {
        this.activeBlastThreats.splice(i, 1);
      }
    }

    // Bound every body inside the pillar-10 guardrails before stepping.
    this.enforceTerminalVelocity();

    const substeps = this.computeStepSubsteps(stepMs);
    if (substeps <= 1) {
      this.matter.world.step(stepMs);
    } else {
      const subMs = stepMs / substeps;
      for (let i = 0; i < substeps; i++) this.matter.world.step(subMs);
    }

    // ── Pillar 9: advance every `KO_LAUNCHING` ragdoll ───────────────────────
    // This runs after `world.step` and deliberately outside the fighter loop
    // (which skips dead bodies) and outside every `roundEnding` gate, because a
    // KO is exactly what sets `roundEnding` — without this pass the launched body
    // would hang frozen in mid-air and never be cleaned up.
    for (const f of this.fighters) {
      if (!f.koLaunching) continue;
      // Leaving the playable bounds is the dramatic ring-out exit.
      if (
        !f.koLaunch.crossedBlastZone &&
        crossedBlastZone({
          x: f.x,
          y: f.y,
          minX: this.arena.bounds.minX,
          maxX: this.arena.bounds.maxX,
          minY: this.arena.bounds.minY,
          maxY: this.arena.bounds.maxY,
        })
      ) {
        f.koLaunch.crossedBlastZone = true;
      }
      f.updateKoRagdoll(stepMs);
    }

    // ── Hitstop: hold the frozen combatants still for the impact beat ─────────
    // Only the attacker and victim are pinned; the camera, hazards, projectiles,
    // pendulums and every other fighter keep simulating normally. Decay is driven
    // by the fixed step rather than the render delta, so the freeze lasts a
    // deterministic number of simulation ticks at any refresh rate.
    if (this.hitstopMs > 0) {
      if (this.hitstopFrozen.size > 0) {
        for (const f of this.hitstopFrozen) {
          const st = this.hitstopState.get(f);
          if (!st || !f.alive) continue;
          // Restoring the transform (instead of zeroing velocity) pins the pair
          // while gravity and everything else carry on. Writing the snapshot
          // velocity back afterwards means the launch resumes exactly where the
          // hit left off, rather than being re-applied on release.
          this.matter.body.setPosition(f.body, { x: st.x, y: st.y }, false);
          this.matter.body.setAngle(f.body, st.angle, false);
          this.matter.body.setVelocity(f.body, { x: st.vx, y: st.vy });
          this.matter.body.setAngularVelocity(f.body, st.omega);
        }
      }
      this.hitstopMs = Math.max(0, this.hitstopMs - stepMs);
      if (this.hitstopMs <= 0) {
        this.hitstopFrozen.clear();
        this.hitstopState.clear();
      }
    }
  }

  private computeBaseZoom(): number {
    const vw = this.scale.width || 1280;
    const vh = this.scale.height || 720;
    // Panoramic 1080p grand-arena framing: wider horizon view while keeping fighters crisp & readable!
    const fitScale = Math.min(vw / 1420, vh / 800);
    return Phaser.Math.Clamp(fitScale, 0.62, 1.56);
  }

  /**
   * Pillar 4 — depth value separation: a soft radial ambient glow behind the central
   * combat deck plus a screen-space edge vignette.
   *
   * Both are **pre-baked** radial-gradient textures created once here and then only
   * repositioned, never re-rasterised — pillar 8 forbids per-frame `ctx.shadowBlur`,
   * and a gradient sprite is the cheap equivalent. The glow is a world object placed
   * behind the decks; the vignette is `scrollFactor(0)` so it stays glued to the
   * screen while the camera pans across a multi-zone arena.
   *
   * The glow is what fixes the reported dark-fighter invisibility against the
   * near-black clear colour: it guarantees a mid-tone backdrop behind the brawl, so
   * a near-black silhouette and a bright one both have contrast to read against at
   * every zoom level.
   */
  private createStageDepthOverlays(): void {
    const budget = graphicsBudget();
    const kit = biomeKitForArena(this.arena.meta.id);

    if (budget.ambientGlow) {
      const glowKey = `pf2_ambient_glow_${kit.id}`;
      if (!this.textures.exists(glowKey)) {
        const size = AMBIENT_GLOW_RADIUS_PX * 2;
        packProceduralCanvas(this, glowKey, size, size, (ctx, w, h) => {
          const g = ctx.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, w * 0.5);
          g.addColorStop(0, kit.atmosphere.ambientGlow);
          g.addColorStop(0.55, kit.atmosphere.ambientGlow);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.globalAlpha = 1;
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
        });
      }
      // Centre it on the main brawl deck, not on the arena bounds: bounds include
      // the blast zone, so their centre sits above the actual fighting.
      const deck = this.arena.spawnPoints[0];
      const glowX = deck ? deck.x : (this.arena.bounds.minX + this.arena.bounds.maxX) * 0.5;
      const glowY = deck ? deck.y : (this.arena.bounds.minY + this.arena.bounds.maxY) * 0.5;
      this.add
        .image(glowX, glowY, glowKey)
        .setDepth(-44)
        .setAlpha(kit.atmosphere.ambientGlowAlpha * AMBIENT_GLOW_ALPHA * 2)
        .setBlendMode(Phaser.BlendModes.ADD);
    }

    if (budget.vignette) {
      const vigKey = 'pf2_edge_vignette';
      if (!this.textures.exists(vigKey)) {
        packProceduralCanvas(this, vigKey, 256, 256, (ctx, w, h) => {
          const g = ctx.createRadialGradient(
            w * 0.5,
            h * 0.5,
            w * VIGNETTE_INNER_RATIO * 0.5,
            w * 0.5,
            h * 0.5,
            w * 0.5 * Math.SQRT2
          );
          g.addColorStop(0, 'rgba(0,0,0,0)');
          g.addColorStop(1, `rgba(0,0,0,${VIGNETTE_STRENGTH})`);
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
        });
      }
      this.vignetteOverlay = this.add
        .image(0, 0, vigKey)
        .setOrigin(0, 0)
        .setScrollFactor(0)
        .setDepth(1200)
        .setAlpha(1);
    }
  }

  /**
   * Pillar 2 — add screen trauma, in trauma units (0..1).
   *
   * Safe to call from anywhere that has the scene (juice hook, weapon callbacks,
   * elimination handler). The offset is resolved and applied inside
   * `updateScrollingCamera`, exclusively to the render transform.
   */
  public addCameraTrauma(
    amount: number,
    opts: { kickDirX?: number; kickDirY?: number; zoomPunch?: boolean } = {}
  ): void {
    this.camTrauma = addTrauma(this.camTrauma, amount, opts);
  }

  /**
   * Pillar 2 — Smash-style bounding camera with lookahead, plus decoupled trauma
   * shake applied exclusively to the final render transform.
   *
   * Everything in `CameraRig` is pure, so this method is only a translator: it
   * gathers targets, calls `resolveCameraFrame`, and then splits the result into
   *
   *   - **logic camera** (`camFocusX/Y`, `camZoom`, `cameraLogicView`) — what
   *     culling and the offscreen-indicator math consume, and therefore what
   *     physics, hitboxes and aiming see. Never shaken.
   *   - **render camera** (`cam.setZoom`/`centerOn`/`rotation`) — the logic camera
   *     plus the trauma offset. Shaken.
   *
   * That split is the whole point: the previous implementation used Phaser's
   * built-in `cameras.main.shake`, which perturbs `cam.worldView` itself, so a
   * hard hit could flip a fighter to "off screen" and spawn a phantom radar arrow
   * while also jittering the cull rect. Shake now cannot touch logic at all.
   */
  private updateScrollingCamera(dt = 16.6667): void {
    const cam = this.cameras.main;
    const viewW = this.scale.width || 1280;
    const viewH = this.scale.height || 720;

    if (!this.roundEnding) {
      const baseZoom = this.computeBaseZoom();
      const targets: CameraTarget[] = [];
      let aliveHumanCount = 0;

      for (let i = 0; i < this.fighters.length; i++) {
        const f = this.fighters[i];
        if (!f.alive || f.isMinion) continue;
        if (f.isHuman) aliveHumanCount++;
        const launched = !f.alive || f.koLaunching;
        targets.push({
          x: f.rig.root.x,
          y: f.rig.root.y,
          halfW: 34,
          halfH: 45,
          vx: stepToPxPerSec(f.body.velocity.x),
          vy: stepToPxPerSec(f.body.velocity.y),
          aimX: f.lastMoveX,
          aimY: f.lastMoveY,
          // Humans are what the player is watching, so they hold the frame; a
          // launched body gets a subtle bonus so big KOs stay in shot.
          weight: f.isHuman ? 1.5 : 1,
          launched,
        });
      }

      // Subtle weighting toward nearby thrown weapons: only projectiles close to a
      // tracked fighter pull the frame, so a stray shot across the arena does not
      // drag the camera away from the brawl.
      const projectiles = this.weapons?.projectiles;
      if (projectiles && targets.length > 0) {
        for (let i = 0; i < projectiles.length; i++) {
          const pr = projectiles[i];
          if (!pr) continue;
          let nearest = Infinity;
          for (const t of targets) {
            const d = Math.hypot(pr.x - t.x, pr.y - t.y);
            if (d < nearest) nearest = d;
          }
          if (nearest > 420) continue;
          targets.push({
            x: pr.x,
            y: pr.y,
            halfW: pr.radius,
            halfH: pr.radius,
            vx: pr.vx,
            vy: pr.vy,
            weight: 0.35,
          });
        }
      }

      if (targets.length > 0) {
        const grand =
          this.matchConfig.mode === 'boss_raid' ||
          this.matchConfig.totalFighters >= 3 ||
          aliveHumanCount >= 2;

        const frame = resolveCameraFrame({
          targets,
          viewW,
          viewH,
          prevFocusX: this.camFocusX,
          prevFocusY: this.camFocusY,
          prevZoom: this.camZoom,
          dtMs: dt,
          // The floor drops only as far as the bounding box genuinely requires, so
          // nobody is ever cropped out of frame on a wide 4-player arena.
          minZoom: resolveZoomFloor({
            targets,
            viewW,
            viewH,
            baseZoom,
            grand,
          }),
          maxZoom: baseZoom * MAX_ZOOM,
          clamp: {
            minX: this.arena.bounds.minX,
            maxX: this.arena.bounds.maxX,
            minY: this.arena.bounds.minY,
            maxY: this.arena.hazardY ?? this.arena.bounds.maxY,
          },
        });

        this.camFocusX = frame.focusX;
        this.camFocusY = frame.focusY;
        this.camZoom = frame.zoom;
      }
    }

    // Trauma advances even while a round is ending, so a KO on the final hit still
    // gets its full rumble instead of freezing mid-jolt.
    this.camTrauma = decayTrauma(this.camTrauma, dt);
    const shake = traumaOffset(this.camTrauma, {
      multiplier: shakeMultiplierFor(getShakePreset()),
    });

    // --- render transform (shaken) ---
    cam.setZoom(this.camZoom * shake.zoom);
    cam.centerOn(this.camFocusX + shake.x, this.camFocusY + shake.y);
    cam.setRotation(shake.angle);

    // Pillar 4 — keep the screen-space vignette covering the viewport. Setting a
    // display size on an existing image is a transform, not a re-rasterisation, so
    // this stays inside the pre-baked-texture budget from pillar 8.
    if (this.vignetteOverlay) {
      this.vignetteOverlay.setDisplaySize(viewW, viewH);
    }

    // --- logic view (never shaken) ---
    const halfW = viewW * 0.5 / Math.max(1e-6, this.camZoom);
    const halfH = viewH * 0.5 / Math.max(1e-6, this.camZoom);
    this.cameraLogicView.setTo(
      this.camFocusX - halfW,
      this.camFocusY - halfH,
      halfW * 2,
      halfH * 2
    );

    this.arena.cullToCamera(this.cameraLogicView, 220);
    this.arena.parallaxRig.update(cam, this.time.now, dt);
  }
}
