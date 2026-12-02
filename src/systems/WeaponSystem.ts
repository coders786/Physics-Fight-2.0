import Phaser from 'phaser';
import { sound } from '../audio/SoundEngine';
import { WEAPON_LIST, WEAPONS } from '../data/catalog';
import { Fighter } from '../entities/Fighter';
import { HD_SCALE } from '../gfx/ProceduralTextures';
import { WeaponId } from '../types';
import { BuiltArena } from './ArenaBuilder';
import { JuiceManager } from './JuiceManager';
import { getPhysicsTuning } from './PhysicsTuning';

export interface DroppedPickup {
  weaponId: WeaponId;
  body: MatterJS.BodyType;
  container: Phaser.GameObjects.Container;
  parachuteImg: Phaser.GameObjects.Image | null;
  dropShadowImg?: Phaser.GameObjects.Image | null;
  thrownBySlot: number | null;
  thrownHotMs: number;
  ttlMs: number;
  removed?: boolean;
  /** Consecutive ticks this pickup has been under the resting thresholds. */
  settleTicks?: number;
  /** True once its residual velocity has been zeroed and it is holding still. */
  settled?: boolean;
  /** Previous tick velocity (Matter steps), for ricochet detection. */
  prevVx?: number;
  prevVy?: number;
  /** True once this thrown weapon has bounced off any surface. */
  hasBounced?: boolean;
  /** Ms since the throw, driving the owner-collision grace window. */
  thrownAtMs?: number;
  /** Thrown mass, cached so KE damage and spin coupling stay consistent. */
  throwMass?: number;
  /** `javelin` throws get aerodynamic alignment torque along velocity. */
  throwStyle?: 'spin' | 'javelin' | 'tumble';
}

/**
 * Rounds light enough for a spinning drill cone to shred (pillar 4).
 *
 * Everything else — rockets, mortar shells, grenades, pianos, meteors, buzzsaws,
 * harpoons — is a heavy or arcing munition that punches straight through the
 * bore, so the drill answers bullets without answering the whole arsenal.
 */
/**
 * Coarse ballistic grouping per projectile kind (pillar 4), used to pick the
 * restitution/energy model for a bounce. Arcing munitions are heavy and lose a
 * lot of energy per impact; kinetic slugs are fast and skip; beams do not bounce
 * at all.
 */
const BALLISTIC_CLASS: Partial<Record<ProjectileKind, 'arc' | 'kinetic' | 'beam'>> = {
  pellet: 'kinetic',
  vulcan_slug: 'kinetic',
  smart_dart: 'kinetic',
  razor_card: 'kinetic',
  laser: 'beam',
  astral_bolt: 'beam',
  portal_shot: 'kinetic',
  ice_bolt: 'kinetic',
  harpoon: 'kinetic',
  katana_wave: 'beam',
  banana_lob: 'arc',
  rocket: 'arc',
  fireball: 'arc',
  mortar_shell: 'arc',
  cryo_grenade: 'arc',
  shock_orb: 'arc',
  solar_meteor: 'arc',
  jet_piano: 'arc',
  micro_missile: 'arc',
  magnet_orb: 'arc',
  gale_glaive: 'kinetic',
  shuriken: 'kinetic',
  buzzsaw: 'kinetic',
};

const LIGHT_BALLISTIC_KINDS: ReadonlySet<ProjectileKind> = new Set([
  'pellet',
  'vulcan_slug',
  'smart_dart',
  'razor_card',
  'laser',
  'astral_bolt',
  'ice_bolt',
]);

/** One pooled debris chip (pillar 8). */
export interface DebrisPiece {
  img: Phaser.GameObjects.Image;
  x: number;
  y: number;
  /** px/s. */
  vx: number;
  vy: number;
  /** rad/s. */
  omega: number;
  angle: number;
  ttlMs: number;
  restitution: number;
  kind: DebrisKind;
}

/** One live TECTONIC TUNNEL DRILL bore (pillar 4). */
export interface DrillSession {
  slot: number;
  /** Frozen aim axis for the whole bore, so the tunnel stays straight. */
  aimX: number;
  aimY: number;
  elapsedMs: number;
  tickAccumMs: number;
  /** Contact-shred ticks resolved so far; the 6th is the finisher ram. */
  ticks: number;
  durationMs: number;
  knockback: number;
  structuralMult: number;
}

export interface Projectile {
  kind: ProjectileKind;
  owner: Fighter;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  knockback: number;
  bouncesLeft: number;
  /** Authored bounces already consumed, so the ricochet budget is exact. */
  bouncesUsed?: number;
  ageMs: number;
  maxAgeMs: number;
  portalCooldownMs: number;
  slingshotBoosted: boolean;
  prismSplitDone?: boolean;
  latchedVictim?: Fighter;
  latchedFuseMs?: number;
  homingTurnRate?: number;
  homingConeRad?: number;
  piercesLeft?: number;
  hitSlots?: number[];
  trailTickMs: number;
  portalColor?: 'blue' | 'orange';
  sprite: Phaser.GameObjects.Image;
  glowSprite?: Phaser.GameObjects.Image;
  cableLine?: Phaser.GameObjects.Image;
  thrusterSprite?: Phaser.GameObjects.Image;
  baseScale?: number;
  animFrame?: 0 | 1;
  phaseUntilY?: number;
  coronaTickMs?: number;
}

interface FallingPiano {
  owner: Fighter | null;
  body: MatterJS.BodyType;
  sprite: Phaser.GameObjects.Image;
  beamImg: Phaser.GameObjects.Image;
  shadowImg?: Phaser.GameObjects.Image;
  smashed: boolean;
  ageMs: number;
  prevVy: number;
}

interface BananaHazard {
  x: number;
  y: number;
  vy: number;
  sprite: Phaser.GameObjects.Image;
  ttlMs: number;
  armedMs: number;
}

export interface VortexOrb {
  owner: Fighter;
  x: number;
  y: number;
  vx: number;
  vy: number;
  sprite: Phaser.GameObjects.Image;
  ageMs: number;
  durationMs: number;
  isQuasar: boolean;
  absorbedCount: number;
  portalCooldownMs: number;
}

interface ActivePortal {
  color: 'blue' | 'orange';
  x: number;
  y: number;
  sprite: Phaser.GameObjects.Image;
  ttlMs: number;
}

const MAX_PROJECTILES = 52;
const MAX_VORTICES = 4;
const MAX_PICKUPS = 10;
const MAX_PIANOS = 5;
const MAX_BANANAS = 10;

function safeClamp(
  val: number,
  min: number,
  max: number,
  fallback = 0
): number {
  if (!Number.isFinite(val)) return fallback;
  return val < min ? min : val > max ? max : val;
}

interface ActiveGrappleTether {
  owner: Fighter;
  anchorX: number;
  anchorY: number;
  ropeLen: number;
  ttlMs: number;
  cableLine: Phaser.GameObjects.Image;
}

// Projectile → weapon attribution lives in a pure, Phaser-free module so the
// HUD labels can be unit-tested in plain Node. Re-exported here unchanged so
// every existing `from './WeaponSystem'` import site keeps working.
import { resolveProjectileAttribution } from './ProjectileAttribution';
import {
  advanceSettleCounter,
  isRestingVelocity,
  pxPerSecToStep,
  SETTLE_TICKS,
  SLOP_PX,
  stepToPxPerSec,
} from './RigidBodyCore';
import {
  computeDrillThrust,
  computeRecoilImpulse,
  computeSpriteKickback,
  defaultBallistics,
  drillDeflectsProjectile,
  drillShredTick,
  DRILL_FINISHER_TICKS,
  DRILL_TICK_INTERVAL_MS,
  impactAngleFromPlaneDeg,
  resolveBounce,
  shouldRicochet,
  type RicochetSurface,
} from './WeaponPhysics';
import {
  computeYeetImpact,
  computeYeetLaunch,
  javelinAlignmentTorque,
  ownerMayBeHit,
  resolveThrowRicochet,
  settleDamping,
  weaponThrowMass,
} from './ThrowPhysics';
import {
  deflectThrownWeapon,
  PARRY_HITSTOP_MS,
  reflectProjectile,
  resolveYeetParry,
} from './GuardPhysics';
import {
  BLAST_SHIELD_REDUCTION,
  BRASS_CASINGS_PER_SHOT,
  computeBlastImpulse,
  debrisEvictionIndex,
  DEBRIS_POOL_CAP,
  ejectBrassCasing,
  spawnDebrisChips,
  type DebrisKind,
  type DebrisSpawn,
} from './BlastPhysics';
import { SHIELD_HALF_ANGLE_DEG } from './GuardPhysics';
import { resolvePickupHazard } from './KoLaunch';
import type { ProjectileKind } from './ProjectileAttribution';
export {
  ALL_PROJECTILE_KINDS,
  getProjectileAttributionTable,
  PROJECTILE_SOURCE_WEAPON,
  resolveProjectileAttribution,
  UNATTRIBUTED_PROJECTILE_LABEL,
} from './ProjectileAttribution';
export type { ProjectileAttribution, ProjectileKind } from './ProjectileAttribution';

export class WeaponSystem {
  private scene: Phaser.Scene;
  private juice: JuiceManager;
  public onHitstop?: (ms: number) => void;
  /**
   * Pillar 8/6 handoff: every explosion announces itself so `BattleScene` can
   * register a live blast threat. The AEGIS auto-guard only rolls toward a
   * *registered, in-range* threat, which is what stops the phantom
   * `AEGIS ROLL!` popups that fired with nothing actually incoming.
   */
  public onBlastThreat?: (x: number, y: number, ms: number) => void;

  public pickups: DroppedPickup[] = [];
  public projectiles: Projectile[] = [];
  /**
   * Live TECTONIC TUNNEL DRILL bore sessions (pillar 4).
   *
   * The drill used to be a single instantaneous `meleeHitCircle` burst: one 76px
   * damage check, ~30% of the torque bar spent with almost no propulsion, and no
   * way to shred through a shield or a bridge. A session instead runs a bounded
   * continuous bore — jet thrust along the aim axis, torque drained per second,
   * and a contact-shred tick every 90ms escalating into a finisher ram.
   */
  public activeDrills: DrillSession[] = [];
  /**
   * Pooled dynamic debris (pillar 8): brass casings, metal and wood chips.
   *
   * These are integrated by hand rather than as Matter bodies on purpose. A real
   * dynamic body per chip would shove fighters and eat solver time, and a sensor
   * body gets no collision response at all so it falls straight through the
   * floor. Manual integration keeps the deterministic descriptors from
   * `BlastPhysics` (fixed ejection speed, spin, restitution, lifetime) while
   * staying physically inert — debris can never change the outcome of a fight.
   */
  public debris: DebrisPiece[] = [];
  /**
   * Set when a pickup is consumed by a hazard, so `BattleScene` can immediately
   * cycle a fresh sky drop elsewhere instead of waiting out the 10.5s timer.
   * Consumed (cleared) by the scene.
   */
  public weaponRespawnRequested = false;
  public vortices: VortexOrb[] = [];
  private grappleTethers: ActiveGrappleTether[] = [];
  private pianos: FallingPiano[] = [];
  private bananas: BananaHazard[] = [];
  private bluePortal: ActivePortal | null = null;
  private orangePortal: ActivePortal | null = null;
  private nextPortalColor: 'blue' | 'orange' = 'blue';
  private pendingTimers: Phaser.Time.TimerEvent[] = [];
  private pendingBeams: Phaser.GameObjects.Image[] = [];

  constructor(scene: Phaser.Scene, juice: JuiceManager) {
    this.scene = scene;
    this.juice = juice;
  }

  private destroyProjectileVisuals(p: Projectile): void {
    p.sprite.destroy();
    if (p.glowSprite) {
      p.glowSprite.destroy();
    }
    if (p.cableLine) {
      p.cableLine.destroy();
    }
    if (p.thrusterSprite) {
      p.thrusterSprite.destroy();
    }
  }

  private trimOldestPickupIfNeeded(): void {
    while (this.pickups.length >= MAX_PICKUPS) {
      const old = this.pickups.shift()!;
      if (!old.removed) {
        old.removed = true;
        this.scene.matter.world.remove(old.body);
        old.dropShadowImg?.destroy();
        old.container.destroy(true);
      }
    }
  }

  private pushProjectile(p: Projectile): void {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      this.destroyProjectileVisuals(p);
      return;
    }
    const tuning = getPhysicsTuning();
    const prismVelMult = p.owner?.loadout.shape === 'crystal' ? 1.12 : 1.0;
    const speedScale =
      p.kind === 'harpoon'
        ? 0.92
        : p.kind === 'solar_meteor'
          ? 0.82
          : tuning.projectileSpeedScale;
    const maxProjStep = p.kind === 'harpoon' ? 28 : 24.5;
    p.vx = safeClamp(p.vx * prismVelMult * speedScale, -maxProjStep, maxProjStep, 10);
    p.vy = safeClamp(p.vy * prismVelMult * speedScale, -maxProjStep, maxProjStep, 0);
    // Boost projectile scale & attach high-contrast highlight halo!
    const scaleBoost =
      p.kind === 'solar_meteor'
        ? 1.85
        : p.kind === 'jet_piano'
          ? 1.08
          : 1.24;
    p.baseScale = (p.baseScale ?? p.sprite.scaleX) * scaleBoost;
    p.sprite.setScale(p.baseScale);
    p.animFrame = 0;
    if (!p.glowSprite && this.scene.textures.exists('fx_proj_glow')) {
      const glowTint =
        p.kind === 'solar_meteor'
          ? 0xffaa00
          : p.kind === 'laser' || p.kind === 'ice_bolt' || p.kind === 'katana_wave'
            ? 0x74f2ff
            : p.kind === 'fireball' || p.kind === 'rocket' || p.kind === 'micro_missile'
              ? 0xff7f50
              : p.kind === 'portal_shot' || p.kind === 'shock_orb' || p.kind === 'smart_dart'
                ? 0x00f5d4
                : 0xffd32a;
      p.glowSprite = this.scene.add
        .image(p.x, p.y, 'fx_proj_glow')
        .setTint(glowTint)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setAlpha(p.kind === 'solar_meteor' ? 0.85 : 0.46)
        .setScale(
          p.kind === 'solar_meteor'
            ? 2.45
            : p.kind === 'rocket' || p.kind === 'katana_wave'
              ? 1.05
              : 0.72
        )
        .setDepth((p.sprite.depth || 28) - 0.5);
    }
    if (
      (p.kind === 'rocket' || p.kind === 'jet_piano') &&
      !p.thrusterSprite &&
      this.scene.textures.exists('fx_thruster_0')
    ) {
      p.thrusterSprite = this.scene.add
        .image(p.x, p.y, 'fx_thruster_0')
        .setScale(HD_SCALE * (p.kind === 'jet_piano' ? 1.35 : 1.05))
        .setDepth(26);
    }
    while (this.projectiles.length >= MAX_PROJECTILES) {
      const oldest = this.projectiles.shift()!;
      this.destroyProjectileVisuals(oldest);
    }
    this.projectiles.push(p);
  }

  static computePianoDropX(
    fighter: Fighter,
    nx: number,
    _ny: number,
    arena: BuiltArena,
    allFighters?: Fighter[]
  ): number {
    let targetX: number;
    if (fighter.isHuman) {
      // Pure manual 360° WASD distance control (ZERO enemy magnetism!):
      // Tilting barrel steeper drops Piano close (135px); leveling barrel throws it up to 465px!
      const side = nx >= -0.001 ? 1 : -1;
      const reach = 135 + Math.abs(nx) * 330;
      targetX = fighter.x + side * reach;
    } else {
      targetX = fighter.x + nx * 290;
      let bestEnemyDist = 680;
      if (allFighters) {
        for (const e of allFighters) {
          if (e.alive && e.team !== fighter.team) {
            const d = Math.hypot(e.x - fighter.x, e.y - fighter.y);
            if (
              d < bestEnemyDist &&
              Math.sign(e.x - fighter.x) === Math.sign(nx || 1)
            ) {
              bestEnemyDist = d;
              targetX = e.x + e.body.velocity.x * 12;
            }
          }
        }
      }
    }
    return Phaser.Math.Clamp(
      targetX,
      arena.bounds.minX + 140,
      arena.bounds.maxX - 140
    );
  }

  spawnStagePickup(x: number, y: number, forcedWeapon?: WeaponId): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    this.trimOldestPickupIfNeeded();

    const wid =
      forcedWeapon ??
      WEAPON_LIST[Math.floor(Math.random() * WEAPON_LIST.length)].id;

    const body = this.scene.matter.bodies.rectangle(x, y, 42, 42, {
      restitution: 0.48,
      friction: 0.35,
      frictionAir: 0.018,
      label: 'weapon_pickup',
    });
    this.scene.matter.world.add(body);

    const container = this.scene.add.container(x, y).setDepth(22);
    const podBg = this.scene.add
      .image(0, 6, 'prop_weapon_pod')
      .setScale(0.88 * HD_SCALE);
    const glow = this.scene.add
      .image(0, 0, 'p_ring')
      .setTint(WEAPONS[wid].color)
      .setScale(0.58 * HD_SCALE)
      .setAlpha(0.72);
    const icon = this.scene.add
      .image(0, -2, `weapon_${wid}`)
      .setScale(0.94 * HD_SCALE);
    container.add([podBg, glow, icon]);

    this.pickups.push({
      weaponId: wid,
      body,
      container,
      parachuteImg: null,
      thrownBySlot: null,
      thrownHotMs: 0,
      ttlMs: 32000,
    });
  }

  spawnSkyDrop(x: number, y = 40, forcedWeapon?: WeaponId): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    this.trimOldestPickupIfNeeded();

    const wid =
      forcedWeapon ??
      WEAPON_LIST[Math.floor(Math.random() * WEAPON_LIST.length)].id;

    const body = this.scene.matter.bodies.rectangle(x, y, 44, 44, {
      restitution: 0.4,
      friction: 0.3,
      frictionAir: 0.034,
      label: 'weapon_pickup',
    });
    this.scene.matter.world.add(body);

    const container = this.scene.add.container(x, y).setDepth(22);
    const parachute = this.scene.add
      .image(0, -34, 'prop_parachute')
      .setScale(1.05 * HD_SCALE);
    const podBg = this.scene.add
      .image(0, 0, 'prop_weapon_pod')
      .setScale(0.92 * HD_SCALE);
    const icon = this.scene.add
      .image(0, 0, `weapon_${wid}`)
      .setScale(0.74 * HD_SCALE);
    container.add([parachute, podBg, icon]);

    container.setScale(0.2);
    this.scene.tweens.add({
      targets: container,
      scaleX: 1,
      scaleY: 1,
      duration: 240,
      ease: 'Back.easeOut',
    });

    const dropShadowImg = this.scene.textures.exists('fx_contact_shadow')
      ? this.scene.add
          .image(x, y + 80, 'fx_contact_shadow')
          .setTint(WEAPONS[wid].color)
          .setVisible(false)
          .setDepth(6.1)
      : null;

    this.pickups.push({
      weaponId: wid,
      body,
      container,
      parachuteImg: parachute,
      dropShadowImg,
      thrownBySlot: null,
      thrownHotMs: 0,
      ttlMs: 26000,
    });
  }

  throwWeapon(fighter: Fighter, arena?: BuiltArena): void {
    if (!fighter.alive) return;

    const len = Math.hypot(fighter.aimX, fighter.aimY) || 1;
    const nx = fighter.aimX / len;
    const ny = fighter.aimY / len;
    const aimAng = Math.atan2(ny, nx);

    // Unarmed Aimed Prop Kick: launch nearby Crate or TNT Barrel along exact aimAngle!
    if (!fighter.weaponId) {
      if (!arena) return;
      let bestProp = null as BuiltArena['props'][number] | null;
      let bestDist = 92;
      for (const pr of arena.props) {
        if (pr.destroyed) continue;
        const d = Math.hypot(
          pr.body.position.x - fighter.x,
          pr.body.position.y - fighter.y
        );
        if (d < bestDist) {
          bestDist = d;
          bestProp = pr;
        }
      }
      if (bestProp) {
        fighter.rig.triggerPunchTween(false);
        sound.playPunch();
        this.juice.meleeSlashArc(
          fighter.x + nx * 42,
          fighter.y + ny * 42,
          aimAng,
          0xffd32a,
          0.95
        );
        this.scene.matter.body.setVelocity(bestProp.body, {
          x: safeClamp(nx * 24.5, -34, 34),
          y: safeClamp(ny * 24.5 - 1.4, -34, 34),
        });
        this.scene.matter.body.setAngularVelocity(
          bestProp.body,
          0.38 * Math.sign(nx || 1)
        );
        this.juice.comicPopup(
          bestProp.body.position.x,
          bestProp.body.position.y - 30,
          'PROP KICK!!',
          '#ffd32a',
          21
        );
      }
      return;
    }

    this.trimOldestPickupIfNeeded();

    const wid = fighter.weaponId;
    const hadCharge = fighter.weaponCharge > 10;
    fighter.clearWeapon();
    fighter.stats.weaponsThrown++;
    fighter.rig.triggerPunchTween(false);
    sound.playDash();

    const sx = fighter.x + nx * 44;
    const sy = fighter.y + ny * 44;

    // Pillar 5: `v_yeet = fighter.vel * 0.45 + aimDir * (baseThrowSpeed /
    // sqrt(weaponMass))`, with mass-appropriate spin. Axes/saws/hammers spin
    // end-over-end; staffs/spears throw javelin-style and get aerodynamic
    // alignment torque along velocity instead (applied in the pickup loop).
    const launch = computeYeetLaunch({
      fighterVelXPxS: stepToPxPerSec(fighter.body.velocity.x),
      fighterVelYPxS: stepToPxPerSec(fighter.body.velocity.y),
      aimX: nx,
      aimY: ny,
      weaponId: wid,
      emptyGun: !hadCharge,
    });

    const body = this.scene.matter.bodies.rectangle(sx, sy, 38, 28, {
      // Restitution inside the spec's 0.45-0.70 ricochet band.
      restitution: 0.55,
      friction: 0.22,
      frictionAir: 0.006,
      angle: aimAng,
      slop: SLOP_PX,
      label: 'thrown_weapon',
    });
    this.scene.matter.world.add(body);
    this.scene.matter.body.setVelocity(body, {
      x: safeClamp(pxPerSecToStep(launch.vx), -36, 36),
      y: safeClamp(pxPerSecToStep(launch.vy), -36, 36),
    });
    // Matter's angularVelocity is rad per 60Hz base tick, the same per-second ->
    // per-tick conversion the linear helpers use.
    this.scene.matter.body.setAngularVelocity(body, pxPerSecToStep(launch.omega));

    const container = this.scene.add.container(sx, sy).setDepth(24);
    const icon = this.scene.add
      .image(0, 0, `weapon_${wid}`)
      .setFlipY(nx < 0)
      .setScale(1.0 * HD_SCALE);
    container.add(icon);
    container.setRotation(aimAng);

    // An exhausted finite weapon gets the overdrive callout alongside its 1.35x
    // velocity boost.
    this.juice.comicPopup(
      fighter.x,
      fighter.y - 28,
      launch.emptyBoostApplied ? 'EMPTY YEET!!' : 'YEET!!',
      launch.emptyBoostApplied ? '#ffd32a' : '#ffffff',
      24
    );

    this.pickups.push({
      weaponId: wid,
      body,
      container,
      parachuteImg: null,
      thrownBySlot: fighter.slot,
      thrownHotMs: 950,
      ttlMs: hadCharge ? 14000 : 2500,
      prevVx: body.velocity.x,
      prevVy: body.velocity.y,
      hasBounced: false,
      thrownAtMs: 0,
      throwMass: launch.mass,
      throwStyle: launch.style,
    });
  }

  performAttack(
    fighter: Fighter,
    allFighters: Fighter[],
    arena: BuiltArena,
    onEliminateCheck: (
      victim: Fighter,
      attacker: Fighter | null,
      word?: string
    ) => void
  ): void {
    if (!fighter.alive) return;
    const rawLen = Math.hypot(fighter.aimX, fighter.aimY) || 1;
    const rawNx = fighter.aimX / rawLen;
    const rawNy = fighter.aimY / rawLen;
    const assisted = WeaponSystem.resolveConeAssistedAim(
      fighter,
      rawNx,
      rawNy,
      allFighters,
      arena
    );
    const nx = assisted.nx;
    const ny = assisted.ny;

    if (!fighter.weaponId) {
      fighter.attackCooldownMs = 240;
      fighter.rig.triggerPunchTween(false);
      sound.playPunch();

      this.scene.matter.body.setVelocity(fighter.body, {
        x: safeClamp(fighter.body.velocity.x + nx * 5.8, -32, 32),
        y: safeClamp(fighter.body.velocity.y - 1.6, -32, 32),
      });

      const hx = fighter.x + nx * (fighter.isBoss ? 92 : 54);
      const hy = fighter.y + ny * (fighter.isBoss ? 92 : 54);
      const punchAng = Math.atan2(ny, nx);
      this.juice.meleeSlashArc(
        fighter.x + nx * (fighter.isBoss ? 58 : 34),
        fighter.y + ny * (fighter.isBoss ? 58 : 34),
        punchAng,
        fighter.slot === 0 ? 0x00f5d4 : 0xffd32a,
        fighter.isBoss ? 1.55 : 0.98
      );
      this.meleeHitCircle(
        fighter,
        hx,
        hy,
        fighter.isBoss ? 72 : 48,
        fighter.isBoss ? 22 : 11,
        fighter.isBoss ? 18 : 12,
        nx,
        ny - 0.28,
        'POW!!',
        allFighters,
        arena,
        onEliminateCheck
      );
      return;
    }

    const wid = fighter.weaponId;
    const wSpec = WEAPONS[wid];
    // GEARHEAD PASSIVE (OVERCLOCK): -22% weapon ammo/battery cost per shot!
    const effectiveCost =
      fighter.loadout.shape === 'cog' ? wSpec.costPerUse * 0.78 : wSpec.costPerUse;

    if (fighter.weaponCharge + 0.01 < effectiveCost) {
      sound.playDryFire();
      this.juice.comicPopup(
        fighter.x,
        fighter.y - 28,
        wSpec.barType === 'ammo' ? 'OUT OF AMMO! YEET IT!' : 'RELOADING!',
        '#ff9f43',
        16
      );
      sound.playDryFire();
      fighter.attackCooldownMs = 220;
      if (wSpec.barType === 'ammo' && wSpec.rechargePerSec === 0) {
        this.throwWeapon(fighter, arena);
      }
      return;
    }

    fighter.weaponCharge = Math.max(0, fighter.weaponCharge - effectiveCost);
    fighter.attackCooldownMs = wSpec.cooldownMs;
    const baseReloadDelay = wSpec.reloadDelayMs ?? 650;
    const magDepletedBonus = fighter.weaponCharge < effectiveCost ? 480 : 0;
    fighter.weaponReloadDelayMs = Math.max(
      fighter.weaponReloadDelayMs,
      baseReloadDelay + magDepletedBonus
    );

    // Pillar 4: directional recoil conservation, `F = -aimDir * (recoil / mass)`.
    //
    // Previously the raw authored `recoil` was applied directly in Matter *step*
    // units, so a shotgun (10.5) kicked at ~630 px/s and even a pistol (2.4) at
    // ~144 px/s — far outside the intended feel bands. `computeRecoilImpulse`
    // classifies the weapon and maps it into the requested px/s band (micro 15-45
    // for pistols/SMGs; boost 140-260 for shotguns/bazookas/railguns, so
    // recoil-boosting and shotgun-jumps read; sustained for gatlings with an
    // air-cap and ground-friction damping so they never throw a player
    // off-screen), then applies the Newtonian mass divisor.
    const recoil =
      wSpec.recoil !== 0
        ? computeRecoilImpulse({
            weaponId: fighter.weaponId ?? wid,
            authoredRecoil: wSpec.recoil,
            aimX: nx,
            aimY: ny,
            fighterMass: fighter.spec.mass,
            isBoss: fighter.isBoss,
            grounded: fighter.isGrounded(),
          })
        : null;

    // Crisp spring-driven gun kickback, muzzle climb & breech stretch on every
    // weapon fire. Driven from the *calibrated* impulse so the visual kick tracks
    // the real physics, and resolved entirely inside the rig — independent of the
    // hitbox, so a strong kick can never break aiming.
    const kick = recoil
      ? computeSpriteKickback(recoil.cls, recoil.speedPxS, nx, ny)
      : null;
    fighter.rig.triggerGunRecoil(
      Phaser.Math.Clamp(
        kick ? 0.8 + Math.hypot(kick.offsetX, kick.offsetY) * 0.075 : 0.8,
        0.8,
        1.75
      )
    );

    if (recoil) {
      // Firearms eject a spent casing; melee and boost-jump tools do not. Driven
      // from the recoil classification so there is exactly one hook rather than
      // one per weapon branch.
      if (
        recoil.cls === 'micro' ||
        recoil.cls === 'boost' ||
        recoil.cls === 'sustained'
      ) {
        const casings: DebrisSpawn[] = [];
        for (let c = 0; c < BRASS_CASINGS_PER_SHOT; c++) {
          casings.push(
            ejectBrassCasing({
              // Casings throw to the side opposite the aim, perpendicular to it.
              sideX: -ny >= 0 ? 1 : -1,
              shooterVyPxS: stepToPxPerSec(fighter.body.velocity.y),
              spinSign: nx >= 0 ? 1 : -1,
            })
          );
        }
        this.spawnDebris(
          fighter.x - nx * 8,
          fighter.y - 6,
          casings
        );
      }
      // Pillar 4: stamp the live melee swing window so two rival swings meeting
      // in contact can resolve a clash. Tip speed falls off with the square root
      // of weapon mass (a heavier weapon is slower to swing), so the momentum
      // product `mass * tipSpeed` grows as `sqrt(mass)` — which is exactly why a
      // heavy axe cleanly breaks a light card fan instead of trading evenly.
      if (recoil.cls === 'melee') {
        const wMass = weaponThrowMass(fighter.weaponId ?? wid);
        fighter.meleeSwingMs = 165;
        fighter.meleeWeaponMass = wMass;
        fighter.meleeSwingSpeedPxS = 780 / Math.sqrt(Math.max(0.15, wMass));
      }
      // Momentum-conserving delta-v on the shooter.
      this.scene.matter.body.setVelocity(fighter.body, {
        x: safeClamp(
          fighter.body.velocity.x + pxPerSecToStep(recoil.vx),
          -34,
          34
        ),
        y: safeClamp(
          fighter.body.velocity.y + pxPerSecToStep(recoil.vy),
          -34,
          34
        ),
      });
    }

    switch (wid) {
      case 'staff': {
        fighter.rig.triggerPunchTween(true);
        sound.playDash();
        this.deflectProjectilesNear(fighter, 110);

        // POLE-VAULT! Swing downward against solid terrain or a prop to launch sky-high!
        if (ny > 0.35) {
          const probeX = fighter.x + nx * 42;
          const probeY = fighter.y + ny * 68;
          const nearGround = (
            this.scene.matter.intersectPoint(
              probeX,
              probeY
            ) as MatterJS.BodyType[]
          ).some((b) => b !== fighter.body && !b.isSensor);
          if (nearGround || fighter.isGrounded()) {
            this.scene.matter.body.setVelocity(fighter.body, {
              x: safeClamp(fighter.body.velocity.x + nx * 9, -30, 30),
              y: -20.5,
            });
            fighter.rig.triggerSquash(0.7, 1.38, 200);
            this.juice.impactBurst(probeX, probeY, 0xffd32a, 7);
            this.juice.comicPopup(
              fighter.x,
              fighter.y - 34,
              'POLE VAULT!!',
              '#ffd32a',
              23
            );
          }
        }

        this.meleeHitCircle(
          fighter,
          fighter.x + nx * 64,
          fighter.y + ny * 64,
          76,
          wSpec.damage,
          wSpec.knockback,
          nx,
          ny - 0.35,
          'WHACK!!',
          allFighters,
          arena,
          onEliminateCheck
        );
        break;
      }

      case 'gauntlet': {
        const gStep = fighter.meleeComboStep;
        fighter.meleeComboStep = (gStep + 1) % 3;
        fighter.meleeComboResetMs = 1100;
        fighter.rig.triggerMeleeAnimation('gauntlet', gStep);
        sound.playHeavyHit();
        this.juice.shake(0.015, 145);
        this.juice.subtleMeleeSlash(
          fighter.x + nx * 56,
          fighter.y + ny * 56,
          Math.atan2(ny, nx),
          0xffbe0b,
          1.12
        );
        this.juice.impactBurst(
          fighter.x + nx * 68,
          fighter.y + ny * 68,
          0xffd32a,
          8
        );
        this.meleeHitCircle(
          fighter,
          fighter.x + nx * 70,
          fighter.y + ny * 70,
          88,
          wSpec.damage,
          wSpec.knockback,
          nx,
          ny - 0.38,
          'PISTON CRUSH!!',
          allFighters,
          arena,
          onEliminateCheck,
          42,
          wSpec.shieldDamageMult ?? 2.6,
          'TITAN PISTON GAUNTLET',
          'weapon_gauntlet'
        );
        break;
      }

      case 'sword': {
        // Subtle 3-beat Katana cadence: 0 = Draw Cut, 1 = Rising Reverse Slash, 2 = Iai Lunge Thrust!
        const step = fighter.meleeComboStep % 3;
        fighter.meleeComboStep = (step + 1) % 3;
        fighter.meleeComboResetMs = 880;
        fighter.rig.triggerMeleeAnimation('sword', step);
        sound.playClash();
        // Physical Cause-and-Effect: active katana arc slices incoming enemy projectiles!
        this.deflectProjectilesNear(fighter, 108);

        const lungeBoost = step === 2 ? 6.8 : 2.9;
        this.scene.matter.body.setVelocity(fighter.body, {
          x: safeClamp(fighter.body.velocity.x + nx * lungeBoost, -30, 30),
          y: safeClamp(
            fighter.body.velocity.y + (step === 1 ? -3.2 : ny * 1.4),
            -28,
            28
          ),
        });

        const reach = step === 2 ? 78 : 66;
        const radius = step === 2 ? 64 : 72;
        const dmg = step === 2 ? Math.round(wSpec.damage * 1.24) : wSpec.damage;
        const kb = step === 2 ? wSpec.knockback * 1.22 : wSpec.knockback;
        const liftY = step === 1 ? ny - 0.56 : ny - 0.24;
        const slashTint = step === 2 ? 0xaef6ff : 0xdff9fb;
        this.juice.weaponSmear(
          fighter.x + nx * (reach * 0.72),
          fighter.y + ny * (reach * 0.72),
          Math.atan2(ny, nx) + (step === 1 ? -0.18 : 0),
          step === 2 ? 'thrust' : 'crescent',
          slashTint,
          step === 2 ? 1.15 : 0.98,
          step === 1
        );
        arena.severChainNear(
          fighter.x + nx * reach,
          fighter.y + ny * reach,
          radius
        );
        this.meleeHitCircle(
          fighter,
          fighter.x + nx * reach,
          fighter.y + ny * reach,
          radius,
          dmg,
          kb,
          nx,
          liftY,
          step === 2 ? 'IAI THRUST!!' : step === 1 ? 'CROSS CUT!' : 'CLEAN CUT!',
          allFighters,
          arena,
          onEliminateCheck,
          step === 2 ? 30 : 18,
          wSpec.shieldDamageMult ?? 1.15,
          'AETHER KATANA',
          'weapon_sword'
        );
        break;
      }

      case 'boxing': {
        // Rapid 1-2-3 Pugilist Combination: 0 = Snap Jab (+weave), 1 = Straight Cross, 2 = Chin Uppercut!
        const step = fighter.meleeComboStep % 3;
        fighter.meleeComboStep = (step + 1) % 3;
        fighter.meleeComboResetMs = 760;
        fighter.rig.triggerMeleeAnimation('boxing', step);
        sound.playPunch();

        if (step === 0) {
          // Subtle head-slip weave i-frames on opening jab!
          fighter.dashInvulnMs = Math.max(fighter.dashInvulnMs, 90);
        }
        const footworkStep = step === 2 ? 5.6 : 3.2;
        this.scene.matter.body.setVelocity(fighter.body, {
          x: safeClamp(fighter.body.velocity.x + nx * footworkStep, -28, 28),
          y: safeClamp(
            fighter.body.velocity.y + (step === 2 ? -5.8 : -0.8),
            -28,
            28
          ),
        });

        const isUppercut = step === 2;
        const reach = isUppercut ? 56 : 52;
        const dmg = isUppercut
          ? Math.round(wSpec.damage * 1.48)
          : step === 1
          ? Math.round(wSpec.damage * 1.15)
          : wSpec.damage;
        const kb = isUppercut ? wSpec.knockback * 1.55 : wSpec.knockback;
        fighter.attackCooldownMs = isUppercut ? 275 : wSpec.cooldownMs;

        this.juice.subtleMeleeSlash(
          fighter.x + nx * 44,
          fighter.y + ny * 44 + (step === 0 ? -5 : 4),
          Math.atan2(isUppercut ? -0.85 : ny, nx),
          isUppercut ? 0xffbe0b : 0xff6b6b,
          isUppercut ? 0.94 : 0.72
        );
        this.meleeHitCircle(
          fighter,
          fighter.x + nx * reach,
          fighter.y + ny * reach + (isUppercut ? -10 : 0),
          isUppercut ? 62 : 54,
          dmg,
          kb,
          nx * (isUppercut ? 0.55 : 1),
          isUppercut ? -1.05 : ny - 0.18,
          isUppercut ? 'KO UPPERCUT!!' : step === 1 ? 'CROSS!' : 'JAB!',
          allFighters,
          arena,
          onEliminateCheck,
          isUppercut ? 34 : 14,
          wSpec.shieldDamageMult ?? 1.25,
          'COMBO BOXING GLOVES',
          'weapon_boxing'
        );
        break;
      }

      case 'aegis_shield': {
        // Armored Vanguard Shield Bash: blocks frontal hits DURING lunge + concusses enemies!
        const step = fighter.meleeComboStep % 3;
        fighter.meleeComboStep = (step + 1) % 3;
        fighter.meleeComboResetMs = 950;
        fighter.rig.triggerMeleeAnimation('aegis_shield', step);
        sound.playShieldBlock();
        this.deflectProjectilesNear(fighter, 102);

        // Active frontal guard frames during the ram!
        fighter.shieldActive = true;
        fighter.shieldStartupMs = Math.max(fighter.shieldStartupMs, 145);
        this.scene.matter.body.setVelocity(fighter.body, {
          x: safeClamp(fighter.body.velocity.x + nx * 10.5, -30, 30),
          y: safeClamp(fighter.body.velocity.y + ny * 3.2 - 1.5, -26, 26),
        });

        const bashX = fighter.x + nx * 58;
        const bashY = fighter.y + ny * 58;
        this.juice.subtleMeleeSlash(
          bashX,
          bashY,
          Math.atan2(ny, nx),
          0x48dbfb,
          0.95
        );
        for (const target of allFighters) {
          if (
            target.alive &&
            target.team !== fighter.team &&
            target.intersectsCircleGeometric(bashX, bashY, 68)
          ) {
            target.stunMs = Math.max(target.stunMs, 340);
          }
        }
        this.meleeHitCircle(
          fighter,
          bashX,
          bashY,
          68,
          wSpec.damage,
          wSpec.knockback,
          nx,
          ny - 0.28,
          'AEGIS BASH!!',
          allFighters,
          arena,
          onEliminateCheck,
          28,
          wSpec.shieldDamageMult ?? 2.1,
          'BASTION TOWER SHIELD',
          'weapon_aegis_shield'
        );
        break;
      }

      case 'axe': {
        // Heavy 3-beat Guillotine Labrys: devastating Guard-Crusher on ground, Meteor Spike in midair!
        const step = fighter.meleeComboStep % 3;
        fighter.meleeComboStep = (step + 1) % 3;
        fighter.meleeComboResetMs = 1150;
        fighter.rig.triggerMeleeAnimation('axe', step);
        sound.playHeavyHit();

        const airborneSpike = !fighter.isGrounded() && ny > 0.2;
        const t = this.scene.time.delayedCall(26, () => {
          if (!fighter.alive || !this.scene.sys.isActive()) return;
          const hx = fighter.x + nx * 70;
          const hy = fighter.y + ny * 70;
          this.juice.shake(0.017, 160);
          this.juice.subtleMeleeSlash(
             fighter.x + nx * 58,
            fighter.y + ny * 58,
            Math.atan2(ny, nx),
            0xff7675,
            1.22
          );
          arena.severChainNear(hx, hy, 92);
          this.meleeHitCircle(
            fighter,
            hx,
            hy,
            84,
            wSpec.damage,
            wSpec.knockback,
            nx,
            airborneSpike ? 0.92 : ny - 0.36,
            airborneSpike ? 'METEOR CLEAVE!!' : 'GUILLOTINE!!',
            allFighters,
            arena,
            onEliminateCheck,
            40,
            wSpec.shieldDamageMult ?? 2.8,
            'EXECUTIONER LABRYS',
            'weapon_axe'
          );
        });
        this.pendingTimers.push(t);
        break;
      }

      case 'pistol': {
        // Crisp Hitscan Duelist Sidearm: instant geometric raycast + shallow-angle stone ricochet!
        const step = fighter.meleeComboStep % 6;
        fighter.meleeComboStep = (step + 1) % 6;
        fighter.meleeComboResetMs = 1400;
        fighter.rig.triggerMeleeAnimation('pistol', step % 3);
        sound.playGunshot(false);
        this.juice.brassShellEject(fighter.x, fighter.y, nx);
        this.fireHitscanPistol(
          fighter,
          nx,
          ny,
          wSpec.damage,
          wSpec.knockback,
          wSpec.shieldDamageMult ?? 1.05,
          allFighters,
          arena,
          onEliminateCheck
        );
        break;
      }

      case 'cards': {
        // Subtle Gambits Wrist-Flick: fans 3 razor-edged steel playing cards that lodge into stone!
        const step = fighter.meleeComboStep % 3;
        fighter.meleeComboStep = (step + 1) % 3;
        fighter.meleeComboResetMs = 820;
        fighter.rig.triggerMeleeAnimation('cards', step);
        sound.playDash();

        const baseAng = Math.atan2(ny, nx);
        const fanOffsets = [-0.105, 0, 0.105];
        for (let ci = 0; ci < fanOffsets.length; ci++) {
          const cAng = baseAng + fanOffsets[ci];
          const cvx = Math.cos(cAng) * 24.5;
          const cvy = Math.sin(cAng) * 24.5;
          const mx = fighter.x + Math.cos(cAng) * 40;
          const my = fighter.y + Math.sin(cAng) * 40;
          const spr = this.scene.add
            .image(mx, my, 'proj_razor_card')
            .setScale(0.92 * HD_SCALE)
            .setRotation(cAng)
            .setDepth(26);
          this.pushProjectile({
            kind: 'razor_card',
            owner: fighter,
            x: mx,
            y: my,
            vx: cvx,
            vy: cvy,
            radius: 12,
            damage: ci === 1 ? wSpec.damage : Math.round(wSpec.damage * 0.72),
            knockback: wSpec.knockback,
            bouncesLeft: 0,
            ageMs: 0,
            maxAgeMs: 1150,
            portalCooldownMs: 0,
            slingshotBoosted: false,
            trailTickMs: 0,
            sprite: spr,
          });
        }
        break;
      }

      case 'lollipop': {
        // Elastic Sugar-Bonk: massive springy knockback + sticky Sugar-Syrup movement slow!
        const step = fighter.meleeComboStep % 3;
        fighter.meleeComboStep = (step + 1) % 3;
        fighter.meleeComboResetMs = 960;
        fighter.rig.triggerMeleeAnimation('lollipop', step);
        sound.playSqueakyHammer();

        const hx = fighter.x + nx * 66;
        const hy = fighter.y + ny * 66;
        this.juice.subtleMeleeSlash(
          fighter.x + nx * 54,
          fighter.y + ny * 54,
          Math.atan2(ny, nx),
          0xff78c4,
          1.08
        );
        this.juice.impactBurst(hx, hy, 0xff78c4, 7);
        for (const target of allFighters) {
          if (
            target.alive &&
            target.team !== fighter.team &&
            target.intersectsCircleGeometric(hx, hy, 78)
          ) {
            target.syrupSlowMs = Math.max(target.syrupSlowMs, 1950);
          }
        }
        this.meleeHitCircle(
          fighter,
          hx,
          hy,
          78,
          wSpec.damage,
          wSpec.knockback,
          nx,
          ny - 0.44,
          'SUGAR BONK!!',
          allFighters,
          arena,
          onEliminateCheck,
          30,
          wSpec.shieldDamageMult ?? 1.25,
          'JUMBO SWIRL LOLLIPOP',
          'weapon_lollipop'
        );
        break;
      }

      case 'saber': {
        // Fluid 3-beat Duelist Saber: 0 = Figure-8 Sweep, 1 = Rising Riposte, 2 = Plasma Fleche!
        const step = fighter.meleeComboStep % 3;
        fighter.meleeComboStep = (step + 1) % 3;
        fighter.meleeComboResetMs = 860;
        fighter.rig.triggerMeleeAnimation('saber', step);
        sound.playClash();
        this.deflectProjectilesNear(fighter, 114);

        const lunge = step === 2 ? 7.8 : 4.1;
        this.scene.matter.body.setVelocity(fighter.body, {
          x: safeClamp(fighter.body.velocity.x + nx * lunge, -30, 30),
          y: safeClamp(
            fighter.body.velocity.y + (step === 1 ? -3.6 : ny * 1.6),
            -28,
            28
          ),
        });

        const reach = step === 2 ? 76 : 64;
        const radius = step === 2 ? 66 : 70;
        const dmg = step === 2 ? Math.round(wSpec.damage * 1.28) : wSpec.damage;
        const kb = step === 2 ? wSpec.knockback * 1.24 : wSpec.knockback;
        this.juice.weaponSmear(
          fighter.x + nx * (reach * 0.74),
          fighter.y + ny * (reach * 0.74),
          Math.atan2(ny, nx) + (step === 1 ? -0.22 : 0.12),
          step === 2 ? 'thrust' : 'crescent',
          0x00f5d4,
          step === 2 ? 1.18 : 1.0,
          step === 1
        );
        this.juice.impactBurst(
          fighter.x + nx * reach,
          fighter.y + ny * reach,
          0x74f2ff,
          4
        );
        this.meleeHitCircle(
          fighter,
          fighter.x + nx * reach,
          fighter.y + ny * reach,
          radius,
          dmg,
          kb,
          nx,
          step === 1 ? ny - 0.52 : ny - 0.24,
          step === 2 ? 'PLASMA FLECHE!!' : step === 1 ? 'SABER RIPOSTE!' : 'SABER SWEEP!',
          allFighters,
          arena,
          onEliminateCheck,
          step === 2 ? 26 : 16,
          wSpec.shieldDamageMult ?? 1.65,
          'AETHER PLASMA SABER',
          'weapon_saber'
        );
        break;
      }

      case 'katana': {
        // Ronin Iaijutsu Katana: 0 = Nukitsuke Draw, 1 = Kesa-Giri Cleave, 2 = Invulnerable Iai Flash-Step!
        const step = fighter.meleeComboStep % 3;
        fighter.meleeComboStep = (step + 1) % 3;
        fighter.meleeComboResetMs = 920;
        fighter.rig.triggerMeleeAnimation('katana', step);
        sound.playClash();
        this.deflectProjectilesNear(fighter, 118);

        const isFlashStep = step === 2;
        if (isFlashStep) {
          fighter.dashInvulnMs = Math.max(fighter.dashInvulnMs, 210);
          this.scene.matter.body.setVelocity(fighter.body, {
            x: safeClamp(fighter.body.velocity.x * 0.35 + nx * 14.5, -32, 32),
            y: safeClamp(fighter.body.velocity.y * 0.35 + ny * 6.5 - 1.4, -28, 28),
          });
          this.juice.hitscanTracer(
            fighter.x,
            fighter.y,
            fighter.x + nx * 112,
            fighter.y + ny * 112,
            0xff6b81
          );
        } else {
          this.scene.matter.body.setVelocity(fighter.body, {
            x: safeClamp(fighter.body.velocity.x + nx * 3.4, -30, 30),
            y: safeClamp(fighter.body.velocity.y + ny * 1.5 - 0.8, -28, 28),
          });
        }

        const reach = isFlashStep ? 74 : 70;
        const dmg = isFlashStep ? Math.round(wSpec.damage * 1.36) : wSpec.damage;
        const kb = isFlashStep ? wSpec.knockback * 1.28 : wSpec.knockback;
        this.juice.weaponSmear(
          fighter.x + nx * (isFlashStep ? 68 : 52),
          fighter.y + ny * (isFlashStep ? 68 : 52),
          Math.atan2(ny, nx) + (step === 1 ? 0.2 : -0.1),
          isFlashStep ? 'thrust' : step === 1 ? 'cleave' : 'crescent',
          isFlashStep ? 0xff6b81 : 0xf1f5f9,
          isFlashStep ? 1.26 : 1.04,
          step === 1
        );
        arena.severChainNear(
          fighter.x + nx * reach,
          fighter.y + ny * reach,
          isFlashStep ? 78 : 72
        );
        this.meleeHitCircle(
          fighter,
          fighter.x + nx * reach,
          fighter.y + ny * reach,
          isFlashStep ? 78 : 72,
          dmg,
          kb,
          nx,
          ny - 0.3,
          isFlashStep ? 'IAI FLASH!!' : step === 1 ? 'KESA-GIRI!' : 'NUKITSUKE!',
          allFighters,
          arena,
          onEliminateCheck,
          isFlashStep ? 34 : 20,
          wSpec.shieldDamageMult ?? 1.35,
          'RONIN IAI KATANA',
          'weapon_katana'
        );
        break;
      }

      case 'mage_staff': {
        // Astral Mage Staff: physical close-range Arcane Repulsion Ring + guided Astral Starbolt!
        const step = fighter.meleeComboStep % 3;
        fighter.meleeComboStep = (step + 1) % 3;
        fighter.meleeComboResetMs = 1050;
        fighter.rig.triggerMeleeAnimation('mage_staff', step);
        sound.playPortalWarp();

        const tipX = fighter.x + nx * 52;
        const tipY = fighter.y + ny * 52;
        this.juice.impactBurst(tipX, tipY, 0xa55eea, 6);
        this.juice.subtleMeleeSlash(
          tipX,
          tipY,
          Math.atan2(ny, nx),
          0xd980fa,
          0.88
        );

        // Close-range cause & effect: Arcane Repulsion pulse peels rushdown foes off the mage!
        this.meleeHitCircle(
          fighter,
          tipX,
          tipY,
          64,
          Math.round(wSpec.damage * 0.55),
          wSpec.knockback * 0.78,
          nx,
          ny - 0.32,
          'ARCANE PULSE!',
          allFighters,
          arena,
          onEliminateCheck,
          14,
          wSpec.shieldDamageMult ?? 1.4,
          'ASTRAL MAGE STAFF',
          'weapon_mage_staff'
        );

        // Launch guided faceted Astral Starbolt with gentle arcane homing!
        const boltSpr = this.scene.add
          .image(tipX, tipY, 'proj_astral_bolt')
          .setScale(0.96 * HD_SCALE)
          .setDepth(27);
        this.pushProjectile({
          kind: 'astral_bolt',
          owner: fighter,
          x: tipX,
          y: tipY,
          vx: nx * 19.5,
          vy: ny * 19.5,
          radius: 16,
          damage: wSpec.damage,
          knockback: wSpec.knockback,
          bouncesLeft: 1,
          ageMs: 0,
          maxAgeMs: 1450,
          portalCooldownMs: 0,
          slingshotBoosted: false,
          homingTurnRate: 1.55,
          homingConeRad: 0.52,
          trailTickMs: 0,
          sprite: boltSpr,
        });
        break;
      }

      case 'hammer': {
        fighter.rig.triggerPunchTween(true);
        sound.playSqueakyHammer();
        const initHx = fighter.x + nx * 66;
        const initHy = fighter.y + ny * 66;
        for (const target of allFighters) {
          if (
            target.alive &&
            target.team !== fighter.team &&
            target.intersectsCircleGeometric(initHx, initHy, 88)
          ) {
            target.pancakeSquash(950);
          }
        }
        const t = this.scene.time.delayedCall(22, () => {
          if (!fighter.alive || !this.scene.sys.isActive()) return;
          sound.playHeavyHit();
          this.juice.shake(0.021, 195);
          const hx = fighter.x + nx * 66;
          const hy = fighter.y + ny * 66;
          for (const target of allFighters) {
            if (
              target.alive &&
              target.team !== fighter.team &&
              target.intersectsCircleGeometric(hx, hy, 88)
            ) {
              target.pancakeSquash(950);
            }
          }
          this.meleeHitCircle(
            fighter,
            hx,
            hy,
            88,
            wSpec.damage,
            wSpec.knockback,
            nx,
            ny - 0.44,
            'PANCAKED!!',
            allFighters,
            arena,
            onEliminateCheck,
            48
          );
        });
        this.pendingTimers.push(t);
        break;
      }

      case 'shotgun': {
        fighter.rig.triggerPunchTween(false);
        sound.playGunshot(true);
        this.juice.shake(0.015, 135);
        this.juice.brassShellEject(fighter.x, fighter.y, nx);

        const baseAng = Math.atan2(ny, nx);
        this.juice.muzzleFlash(
          fighter.x + nx * 48,
          fighter.y + ny * 48,
          baseAng,
          0xff9f43
        );
        for (let i = 0; i < 6; i++) {
          const offset = (i - 2.5) * 0.105;
          const ang = baseAng + offset;
          const sx = fighter.x + Math.cos(ang) * 44;
          const sy = fighter.y + Math.sin(ang) * 44;
          const spr = this.scene.add
            .image(sx, sy, 'fx_shell_pellet')
            .setScale(HD_SCALE)
            .setRotation(ang)
            .setDepth(26);

          this.pushProjectile({
            kind: 'pellet',
            owner: fighter,
            x: sx,
            y: sy,
            vx: Math.cos(ang) * 25,
            vy: Math.sin(ang) * 25,
            radius: 9,
            damage: 9,
            knockback: 9.5,
            bouncesLeft: 1,
            ageMs: 0,
            maxAgeMs: 700,
            portalCooldownMs: 0,
            slingshotBoosted: false,
            trailTickMs: 0,
            sprite: spr,
          });
        }
        break;
      }

      case 'laser': {
        fighter.rig.triggerPunchTween(false);
        sound.playLaser();
        const sx = fighter.x + nx * 44;
        const sy = fighter.y + ny * 44;
        const ang = Math.atan2(ny, nx);
        this.juice.muzzleFlash(sx, sy, ang, 0x70ffff);
        const spr = this.scene.add
          .image(sx, sy, 'fx_laser_bolt')
          .setScale(HD_SCALE)
          .setRotation(ang)
          .setDepth(26);

        this.pushProjectile({
          kind: 'laser',
          owner: fighter,
          x: sx,
          y: sy,
          vx: nx * 24.5,
          vy: ny * 24.5,
          radius: 10,
          damage: wSpec.damage,
          knockback: wSpec.knockback,
          bouncesLeft: fighter.loadout.shape === 'hexagon' ? 7 : 5,
          ageMs: 0,
          maxAgeMs: 2200,
          portalCooldownMs: 0,
          slingshotBoosted: false,
          prismSplitDone: false,
          trailTickMs: 0,
          sprite: spr,
        });
        break;
      }

      case 'portal': {
        fighter.rig.triggerPunchTween(false);
        sound.playPortalWarp();
        const pCol = this.nextPortalColor;
        this.nextPortalColor = pCol === 'blue' ? 'orange' : 'blue';

        const sx = fighter.x + nx * 44;
        const sy = fighter.y + ny * 44;
        const pAng = Math.atan2(ny, nx);
        this.juice.muzzleFlash(
          sx,
          sy,
          pAng,
          pCol === 'blue' ? 0x00d8ff : 0xff9f43
        );
        const portalTex =
          pCol === 'blue' ? 'fx_portal_bolt_blue' : 'fx_portal_bolt_orange';
        const spr = this.scene.add
          .image(
            sx,
            sy,
            this.scene.textures.exists(portalTex) ? portalTex : 'p_ring'
          )
          .setScale(HD_SCALE * 1.08)
          .setRotation(pAng)
          .setDepth(26);

        this.pushProjectile({
          kind: 'portal_shot',
          owner: fighter,
          x: sx,
          y: sy,
          vx: nx * 21.5,
          vy: ny * 21.5,
          radius: 12,
          damage: wSpec.damage,
          knockback: wSpec.knockback,
          bouncesLeft: 0,
          ageMs: 0,
          maxAgeMs: 620,
          portalCooldownMs: 0,
          slingshotBoosted: false,
          trailTickMs: 0,
          portalColor: pCol,
          sprite: spr,
        });
        break;
      }

      case 'piano': {
        // 360° Aimed Rocket-Propelled 88-Key Concert Grand Piano! Fires straight along exact aimAngle!
        fighter.rig.triggerPunchTween(true);
        fighter.stats.pianosDropped++;
        const pAng = Math.atan2(ny, nx);
        const sx = fighter.x + nx * 58;
        const sy = fighter.y + ny * 58;
        sound.playPianoDropWhistle();
        sound.playGunshot(true);
        this.juice.muzzleFlash(sx, sy, pAng, 0xffd32a);
        this.juice.onGlarePulse?.(0.65, 0xffd32a);
        this.juice.shake(0.016, 150);

        const spr = this.scene.add
          .image(sx, sy, 'prop_grand_piano')
          .setScale(0.76 * HD_SCALE)
          .setFlipY(nx < 0)
          .setRotation(pAng)
          .setDepth(28);

        this.pushProjectile({
          kind: 'jet_piano',
          owner: fighter,
          x: sx,
          y: sy,
          vx: nx * 20.5,
          vy: ny * 20.5,
          radius: 30,
          damage: wSpec.damage,
          knockback: wSpec.knockback,
          bouncesLeft: 1, // Bounces off 45° Slime & Pinball Ricochet Bank Walls!
          ageMs: 0,
          maxAgeMs: 2500,
          portalCooldownMs: 0,
          slingshotBoosted: false,
          trailTickMs: 0,
          sprite: spr,
        });
        break;
      }

      case 'banana': {
        fighter.rig.triggerPunchTween(false);
        sound.playJump();
        for (const spread of [-0.18, 0, 0.18]) {
          const ang = Math.atan2(ny, nx) + spread;
          const sx = fighter.x + Math.cos(ang) * 42;
          const sy = fighter.y + Math.sin(ang) * 42;
          const spr = this.scene.add
            .image(sx, sy, 'prop_banana_peel')
            .setScale(HD_SCALE)
            .setDepth(25);
          this.pushProjectile({
            kind: 'banana_lob',
            owner: fighter,
            x: sx,
            y: sy,
            vx: Math.cos(ang) * 16.5,
            vy: Math.sin(ang) * 15 - 5.8,
            radius: 14,
            damage: wSpec.damage,
            knockback: wSpec.knockback,
            bouncesLeft: 1,
            ageMs: 0,
            maxAgeMs: 980,
            portalCooldownMs: 0,
            slingshotBoosted: false,
            trailTickMs: 0,
            sprite: spr,
          });
        }
        break;
      }

      case 'blackhole': {
        fighter.rig.triggerPunchTween(false);
        sound.playPortalWarp();
        const sx = fighter.x + nx * 54;
        const sy = fighter.y + ny * 54;

        while (this.vortices.length >= MAX_VORTICES) {
          const oldest = this.vortices.shift()!;
          oldest.sprite.destroy();
        }

        const spr = this.scene.add
          .image(sx, sy, 'fx_vortex')
          .setDepth(27)
          .setScale(0.75 * HD_SCALE);

        this.vortices.push({
          owner: fighter,
          x: sx,
          y: sy,
          vx: nx * 9.2,
          vy: ny * 9.2,
          sprite: spr,
          ageMs: 0,
          durationMs: 2500,
          isQuasar: false,
          absorbedCount: 0,
          portalCooldownMs: 0,
        });
        break;
      }

      case 'shuriken': {
        fighter.rig.triggerPunchTween(false);
        sound.playDash();
        const sx = fighter.x + nx * 46;
        const sy = fighter.y + ny * 46;
        const spr = this.scene.add
          .image(sx, sy, 'weapon_shuriken')
          .setScale(1.12 * HD_SCALE)
          .setDepth(26);
        this.pushProjectile({
          kind: 'shuriken',
          owner: fighter,
          x: sx,
          y: sy,
          vx: nx * 21.5,
          vy: ny * 21.5,
          radius: 18,
          damage: wSpec.damage,
          knockback: wSpec.knockback,
          bouncesLeft: 2,
          ageMs: 0,
          maxAgeMs: 1750,
          portalCooldownMs: 0,
          slingshotBoosted: false,
          trailTickMs: 0,
          sprite: spr,
        });
        break;
      }

      case 'grapple': {
        fighter.rig.triggerPunchTween(false);
        sound.playHarpoon();
        const sx = fighter.x + nx * 46;
        const sy = fighter.y + ny * 46;
        const ang = Math.atan2(ny, nx);
        const spr = this.scene.add
          .image(sx, sy, 'fx_harpoon_head')
          .setScale(1.15 * HD_SCALE)
          .setRotation(ang)
          .setDepth(27);
        const cable = this.scene.add
          .image(sx, sy, 'ui_bar_gold')
          .setDisplaySize(10, 3.5)
          .setAlpha(0.92)
          .setDepth(25);

        this.pushProjectile({
          kind: 'harpoon',
          owner: fighter,
          x: sx,
          y: sy,
          vx: nx * 29,
          vy: ny * 29,
          radius: 14,
          damage: wSpec.damage,
          knockback: wSpec.knockback,
          bouncesLeft: 0,
          ageMs: 0,
          maxAgeMs: 620,
          portalCooldownMs: 0,
          slingshotBoosted: false,
          trailTickMs: 0,
          sprite: spr,
          cableLine: cable,
        });
        break;
      }

      case 'magnet': {
        fighter.rig.triggerPunchTween(false);
        sound.playMagnetPulse();
        const sx = fighter.x + nx * 48;
        const sy = fighter.y + ny * 48;

        // Immediate junkyard yank cone: pulls nearby crates & TNT barrels straight toward your aim line!
        for (const prop of [...arena.props]) {
          if (!prop || prop.destroyed) continue;
          const dx = prop.body.position.x - fighter.x;
          const dy = prop.body.position.y - fighter.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 30 && dist < 420) {
            const targetX = fighter.x + nx * 170;
            const targetY = fighter.y + ny * 170;
            const pullAng = Math.atan2(
              targetY - prop.body.position.y,
              targetX - prop.body.position.x
            );
            this.scene.matter.body.setVelocity(prop.body, {
              x: safeClamp(
                prop.body.velocity.x + Math.cos(pullAng) * 14,
                -28,
                28
              ),
              y: safeClamp(
                prop.body.velocity.y + Math.sin(pullAng) * 14 - 3,
                -28,
                28
              ),
            });
          }
        }

        const mAng = Math.atan2(ny, nx);
        this.juice.muzzleFlash(sx, sy, mAng, 0xff4757);
        const spr = this.scene.add
          .image(
            sx,
            sy,
            this.scene.textures.exists('fx_magnet_orb') ? 'fx_magnet_orb' : 'p_ring'
          )
          .setScale(HD_SCALE * 1.06)
          .setDepth(26);

        this.pushProjectile({
          kind: 'magnet_orb',
          owner: fighter,
          x: sx,
          y: sy,
          vx: nx * 20,
          vy: ny * 20,
          radius: 18,
          damage: wSpec.damage,
          knockback: wSpec.knockback,
          bouncesLeft: 1,
          ageMs: 0,
          maxAgeMs: 920,
          portalCooldownMs: 0,
          slingshotBoosted: false,
          trailTickMs: 0,
          sprite: spr,
        });
        break;
      }

      case 'ice_ray': {
        fighter.rig.triggerPunchTween(false);
        sound.playFreezeRay();
        const sx = fighter.x + nx * 46;
        const sy = fighter.y + ny * 46;
        const ang = Math.atan2(ny, nx);
        this.juice.muzzleFlash(sx, sy, ang, 0x74f2ff);
        const spr = this.scene.add
          .image(sx, sy, 'fx_ice_bolt')
          .setScale(1.15 * HD_SCALE)
          .setRotation(ang)
          .setDepth(26);

        this.pushProjectile({
          kind: 'ice_bolt',
          owner: fighter,
          x: sx,
          y: sy,
          vx: nx * 25,
          vy: ny * 25,
          radius: 13,
          damage: wSpec.damage,
          knockback: wSpec.knockback,
          bouncesLeft: 2,
          ageMs: 0,
          maxAgeMs: 1200,
          portalCooldownMs: 0,
          slingshotBoosted: false,
          trailTickMs: 0,
          sprite: spr,
        });
        break;
      }

      case 'tesla': {
        fighter.rig.triggerPunchTween(false);
        sound.playTeslaZap();
        this.fireTeslaChainLightning(
          fighter,
          nx,
          ny,
          wSpec.damage,
          wSpec.knockback,
          allFighters,
          arena,
          onEliminateCheck
        );
        break;
      }

      case 'buzzsaw': {
        fighter.rig.triggerPunchTween(false);
        sound.playDash();
        const sx = fighter.x + nx * 48;
        const sy = fighter.y + ny * 48;
        const ang = Math.atan2(ny, nx);
        this.juice.muzzleFlash(sx, sy, ang, 0xff2e93);

        const spr = this.scene.add
          .image(sx, sy, 'fx_buzzsaw')
          .setScale(1.08 * HD_SCALE)
          .setDepth(27);

        this.pushProjectile({
          kind: 'buzzsaw',
          owner: fighter,
          x: sx,
          y: sy,
          vx: nx * 21.5,
          vy: ny * 19.5 - 2,
          radius: 21,
          damage: wSpec.damage,
          knockback: wSpec.knockback,
          bouncesLeft: 6,
          ageMs: 0,
          maxAgeMs: 2800,
          portalCooldownMs: 0,
          slingshotBoosted: false,
          trailTickMs: 0,
          sprite: spr,
        });
        break;
      }

      case 'rocket': {
        fighter.rig.triggerPunchTween(false);
        sound.playGunshot(true);
        const sx = fighter.x + nx * 48;
        const sy = fighter.y + ny * 48;
        const ang = Math.atan2(ny, nx);
        this.juice.muzzleFlash(sx, sy, ang, 0xff5e00);
        this.juice.shake(0.013, 120);

        const spr = this.scene.add
          .image(sx, sy, 'fx_rocket')
          .setScale(1.12 * HD_SCALE)
          .setRotation(ang)
          .setDepth(27);

        this.pushProjectile({
          kind: 'rocket',
          owner: fighter,
          x: sx,
          y: sy,
          vx: nx * 15.5,
          vy: ny * 15.5,
          radius: 16,
          damage: wSpec.damage,
          knockback: wSpec.knockback,
          bouncesLeft: 0,
          ageMs: 0,
          maxAgeMs: 2100,
          portalCooldownMs: 0,
          slingshotBoosted: false,
          homingTurnRate: 1.85,
          homingConeRad: 0.44,
          trailTickMs: 0,
          sprite: spr,
        });
        break;
      }

      case 'flamethrower': {
        fighter.rig.triggerPunchTween(false);
        sound.playDash();
        const spread = (Math.random() - 0.5) * 0.22;
        const ang = Math.atan2(ny, nx) + spread;
        const sx = fighter.x + Math.cos(ang) * 46;
        const sy = fighter.y + Math.sin(ang) * 46;
        const spr = this.scene.add
          .image(sx, sy, 'fx_fireball')
          .setScale(1.18 * HD_SCALE)
          .setRotation(ang)
          .setDepth(26);
        this.pushProjectile({
          kind: 'fireball',
          owner: fighter,
          x: sx,
          y: sy,
          vx: Math.cos(ang) * 18.5,
          vy: Math.sin(ang) * 18.5 - 1.5,
          radius: 16,
          damage: wSpec.damage,
          knockback: wSpec.knockback,
          bouncesLeft: 1,
          ageMs: 0,
          maxAgeMs: 680,
          portalCooldownMs: 0,
          slingshotBoosted: false,
          trailTickMs: 0,
          sprite: spr,
        });
        break;
      }

      case 'drill': {
        fighter.rig.triggerPunchTween(true);
        fighter.dashInvulnMs = Math.max(fighter.dashInvulnMs, 220);
        sound.playHeavyHit();
        const cx = fighter.x + nx * 56;
        const cy = fighter.y + ny * 56;
        // Tectonic Auger deals 2.6x structural platform & glass demolition + snaps pendulum chains!
        arena.severChainNear(cx, cy, 74);
        arena.damageAtRadius(cx, cy, 86, wSpec.damage * 2.6);
        this.juice.impactBurst(cx, cy, 0xfeca57, 8);
        // Begin a continuous bore instead of resolving everything in one instant.
        this.activeDrills = this.activeDrills.filter((d) => d.slot !== fighter.slot);
        this.activeDrills.push({
          slot: fighter.slot,
          aimX: nx,
          aimY: ny,
          elapsedMs: 0,
          tickAccumMs: 0,
          ticks: 0,
          durationMs: DRILL_FINISHER_TICKS * DRILL_TICK_INTERVAL_MS,
          knockback: wSpec.knockback,
          structuralMult: 2.6,
        });
        break;
      }

      case 'gravity_bomb': {
        fighter.rig.triggerPunchTween(false);
        sound.playGunshot(true);
        const sx = fighter.x + nx * 46;
        const sy = fighter.y + ny * 46;
        const launchAng = Math.atan2(ny * 17.5 - 5.2, nx * 18.5);
        this.juice.muzzleFlash(sx, sy, launchAng, 0xff9f43);
        this.juice.brassShellEject(fighter.x, fighter.y, nx);
        // Realistic 40mm thumper recoil kick
        this.scene.matter.body.setVelocity(fighter.body, {
          x: safeClamp(fighter.body.velocity.x - nx * 3.6, -34, 34),
          y: safeClamp(fighter.body.velocity.y - ny * 2.4, -34, 34),
        });
        const spr = this.scene.add
          .image(sx, sy, 'fx_mortar_shell')
          .setScale(1.14 * HD_SCALE)
          .setRotation(launchAng)
          .setDepth(27);
        this.pushProjectile({
          kind: 'mortar_shell',
          owner: fighter,
          x: sx,
          y: sy,
          vx: nx * 18.5,
          vy: ny * 17.5 - 5.2,
          radius: 17,
          damage: wSpec.damage,
          knockback: wSpec.knockback,
          bouncesLeft: 0,
          ageMs: 0,
          maxAgeMs: 2200,
          portalCooldownMs: 0,
          slingshotBoosted: false,
          trailTickMs: 0,
          sprite: spr,
        });
        break;
      }

      case 'boomerang_blade': {
        fighter.rig.triggerPunchTween(false);
        sound.playDash();
        this.deflectProjectilesNear(fighter, 95);
        const sx = fighter.x + nx * 48;
        const sy = fighter.y + ny * 48;
        const spr = this.scene.add
          .image(sx, sy, 'fx_gale_glaive')
          .setScale(1.08 * HD_SCALE)
          .setDepth(26);
        this.pushProjectile({
          kind: 'gale_glaive',
          owner: fighter,
          x: sx,
          y: sy,
          vx: nx * 23,
          vy: ny * 23,
          radius: 22,
          damage: wSpec.damage,
          knockback: wSpec.knockback,
          bouncesLeft: 2,
          ageMs: 0,
          maxAgeMs: 1850,
          portalCooldownMs: 0,
          slingshotBoosted: false,
          trailTickMs: 0,
          sprite: spr,
        });
        break;
      }

      case 'cryo_bomb': {
        fighter.rig.triggerPunchTween(false);
        sound.playLaser();
        const sx = fighter.x + nx * 44;
        const sy = fighter.y + ny * 44;
        const launchAng = Math.atan2(ny * 18 - 4.5, nx * 19);
        this.juice.muzzleFlash(sx, sy, launchAng, 0x74f2ff);
        this.juice.brassShellEject(fighter.x, fighter.y, nx);
        this.scene.matter.body.setVelocity(fighter.body, {
          x: safeClamp(fighter.body.velocity.x - nx * 3.2, -34, 34),
          y: safeClamp(fighter.body.velocity.y - ny * 2.0, -34, 34),
        });
        const spr = this.scene.add
          .image(sx, sy, 'fx_cryo_grenade')
          .setScale(1.12 * HD_SCALE)
          .setRotation(launchAng)
          .setDepth(26);
        this.pushProjectile({
          kind: 'cryo_grenade',
          owner: fighter,
          x: sx,
          y: sy,
          vx: nx * 19,
          vy: ny * 18 - 4.5,
          radius: 15,
          damage: wSpec.damage,
          knockback: wSpec.knockback,
          bouncesLeft: 0,
          ageMs: 0,
          maxAgeMs: 1900,
          portalCooldownMs: 0,
          slingshotBoosted: false,
          trailTickMs: 0,
          sprite: spr,
        });
        break;
      }

      case 'shock_cannon': {
        fighter.rig.triggerPunchTween(false);
        sound.playLaser();
        const sx = fighter.x + nx * 50;
        const sy = fighter.y + ny * 50;
        const spr = this.scene.add
          .image(sx, sy, 'fx_shock_orb')
          .setScale(1.1 * HD_SCALE)
          .setDepth(27);
        this.pushProjectile({
          kind: 'shock_orb',
          owner: fighter,
          x: sx,
          y: sy,
          vx: nx * 13.5,
          vy: ny * 13.5,
          radius: 22,
          damage: wSpec.damage,
          knockback: wSpec.knockback,
          bouncesLeft: 2,
          ageMs: 0,
          maxAgeMs: 2100,
          portalCooldownMs: 0,
          slingshotBoosted: false,
          trailTickMs: 0,
          sprite: spr,
        });
        break;
      }

      case 'spring_boxing': {
        fighter.rig.triggerPunchTween(false);
        sound.playJump();
        const reach = 198;
        const endX = fighter.x + nx * reach;
        const endY = fighter.y + ny * reach;

        // Visual telescoping spring + ruby boxing glove flash (zero Rectangle batch breaks!)
        const beam = this.scene.add
          .image(
            (fighter.x + endX) * 0.5,
            (fighter.y + endY) * 0.5,
            'ui_bar_white'
          )
          .setDisplaySize(reach, 10)
          .setTint(0xdfe4ea)
          .setAlpha(0.92)
          .setRotation(Math.atan2(ny, nx))
          .setDepth(25);
        const fist = this.scene.add
          .image(endX, endY, 'weapon_spring_boxing')
          .setScale(1.1 * HD_SCALE)
          .setRotation(Math.atan2(ny, nx))
          .setDepth(27);
        this.scene.tweens.add({
          targets: [beam, fist],
          alpha: 0,
          duration: 180,
          onComplete: () => {
            beam.destroy();
            fist.destroy();
          },
        });

        // Wall-Vault Spring Recoil if punched into solid terrain!
        const wallProbe = this.scene.matter.intersectPoint(
          fighter.x + nx * 130,
          fighter.y + ny * 130
        ) as MatterJS.BodyType[];
        if (wallProbe.some((b) => b.isStatic)) {
          this.scene.matter.body.setVelocity(fighter.body, {
            x: safeClamp(-nx * 23, -34, 34),
            y: safeClamp(-ny * 21 - 4, -34, 34),
          });
          this.juice.impactBurst(fighter.x + nx * 110, fighter.y + ny * 110, 0x2ed573, 6);
        }

        // Hit all enemies along the 200px spring beam!
        for (const stepFrac of [0.5, 0.82, 1.0]) {
          this.meleeHitCircle(
            fighter,
            fighter.x + nx * reach * stepFrac,
            fighter.y + ny * reach * stepFrac,
            46,
            wSpec.damage,
            wSpec.knockback,
            nx,
            ny - 0.18,
            'SPRING KO!!',
            allFighters,
            arena,
            onEliminateCheck,
            34
          );
        }
        break;
      }

      case 'meteor_staff': {
        fighter.rig.triggerPunchTween(false);
        sound.playPianoDropWhistle();
        this.juice.onGlarePulse?.(0.65, 0xffbe0b);

        // Lock orbital Solar Flare onto nearest rival in aimed direction (or fallback manual drop X)!
        let lockX = WeaponSystem.computePianoDropX(
          fighter,
          nx,
          ny,
          arena,
          allFighters
        );
        let lockY = fighter.y;
        let bestScore = Infinity;
        for (const ef of allFighters) {
          if (!ef.alive || ef.team === fighter.team) continue;
          const dxE = ef.x - fighter.x;
          const inAimHalf = dxE * (nx >= 0 ? 1 : -1) >= -40;
          const distE = Math.hypot(dxE, ef.y - fighter.y);
          const score = inAimHalf ? distE : distE + 650;
          if (score < bestScore) {
            bestScore = score;
            lockX = ef.x + ef.body.velocity.x * 14;
            lockY = ef.y;
          }
        }
        lockX = safeClamp(
          lockX,
          arena.bounds.minX + 140,
          arena.bounds.maxX - 140,
          1300
        );

        const spawnY = arena.enclosed ? arena.bounds.minY + 138 : -50;
        const rawSpawnX = lockX - (nx >= 0 ? 135 : -135);
        const spawnX = safeClamp(
          rawSpawnX,
          arena.bounds.minX + 140,
          arena.bounds.maxX - 140,
          lockX
        );
        const mAng = Math.atan2(lockY - spawnY, lockX - spawnX);

        // Pre-hit Solar Flare Trajectory Warning Beam!
        const warnLine = this.scene.add
          .image(
            (spawnX + lockX) * 0.5,
            (spawnY + lockY) * 0.5,
            'ui_bar_white'
          )
          .setDisplaySize(Math.hypot(lockX - spawnX, lockY - spawnY), 7)
          .setTint(0xff9f1a)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setAlpha(0.72)
          .setRotation(mAng)
          .setDepth(21);
        this.scene.tweens.add({
          targets: warnLine,
          alpha: 0,
          duration: 420,
          onComplete: () => warnLine.destroy(),
        });

        const spr = this.scene.add
          .image(spawnX, spawnY, 'fx_solar_meteor')
          .setScale(1.32 * HD_SCALE)
          .setDepth(29);
        this.pushProjectile({
          kind: 'solar_meteor',
          owner: fighter,
          x: spawnX,
          y: spawnY,
          vx: Math.cos(mAng) * 23.5,
          vy: Math.sin(mAng) * 23.5,
          radius: 44,
          damage: wSpec.damage,
          knockback: wSpec.knockback,
          bouncesLeft: 0,
          ageMs: 0,
          maxAgeMs: 2800,
          portalCooldownMs: 0,
          slingshotBoosted: false,
          trailTickMs: 0,
          phaseUntilY: lockY - 40,
          coronaTickMs: 120,
          sprite: spr,
        });
        break;
      }

      case 'homing_pod': {
        fighter.rig.triggerPunchTween(false);
        sound.playGunshot(true);
        this.juice.shake(0.012, 110);
        const baseAng = Math.atan2(ny, nx);
        // Bias salvo loft slightly skyward when firing near-level on ground so bottom missile never clips floor!
        const loftBias = fighter.isGrounded() && Math.abs(ny) < 0.35 ? -0.14 : 0;
        const fanOffsets = [-0.22 + loftBias, loftBias, 0.16 + loftBias];

        fanOffsets.forEach((fanOff, idx) => {
          const launchMissile = () => {
            if (!fighter.alive || !this.scene.sys?.isActive()) return;
            const liveAng = idx === 0 ? baseAng + fanOff : fighter.aimAngle + fanOff;
            const lx = Math.cos(liveAng);
            const ly = Math.sin(liveAng);
            const sx = fighter.x + lx * 48;
            const sy = fighter.y + ly * 48 + (idx - 1) * 5;
            if (idx > 0) sound.playDash();
            this.juice.muzzleFlash(sx, sy, liveAng, 0xff4757);
            this.juice.knockbackSmoke(fighter.x - lx * 26, fighter.y - ly * 18, 0xcbd5e1);

            const spr = this.scene.add
              .image(
                sx,
                sy,
                this.scene.textures.exists('fx_micro_missile')
                  ? 'fx_micro_missile'
                  : 'fx_rocket'
              )
              .setScale(1.08 * HD_SCALE)
              .setRotation(liveAng)
              .setDepth(27);

            this.pushProjectile({
              kind: 'micro_missile',
              owner: fighter,
              x: sx,
              y: sy,
              vx: lx * 15.5,
              vy: ly * 15.5,
              radius: 14,
              damage: wSpec.damage,
              knockback: wSpec.knockback,
              bouncesLeft: 0,
              ageMs: 0,
              maxAgeMs: 2250,
              portalCooldownMs: 0,
              slingshotBoosted: false,
              homingTurnRate: 6.4,
              homingConeRad: 1.75,
              trailTickMs: 0,
              sprite: spr,
            });
          };
          if (idx === 0) launchMissile();
          else this.scene.time.delayedCall(idx * 62, launchMissile);
        });
        break;
      }

      case 'smart_rifle': {
        fighter.rig.triggerPunchTween(false);
        sound.playLaser();
        const baseAng = Math.atan2(ny, nx);
        // Smart-optic pre-lead: gently snap initial muzzle departure up to 14° toward locked target!
        const lockTarget = WeaponSystem.findLockOnTarget(
          fighter,
          fighter.x,
          fighter.y,
          nx,
          ny,
          allFighters,
          0.85,
          760
        );
        let fireAng = baseAng;
        if (lockTarget) {
          const toAng = Math.atan2(lockTarget.y - fighter.y, lockTarget.x - fighter.x);
          fireAng = Phaser.Math.Angle.RotateTo(baseAng, toAng, 0.24);
        }
        const fx = Math.cos(fireAng);
        const fy = Math.sin(fireAng);
        const sx = fighter.x + fx * 50;
        const sy = fighter.y + fy * 50;

        this.juice.muzzleFlash(sx, sy, fireAng, 0x2ed573);
        this.juice.brassShellEject(fighter.x + fx * 14, fighter.y - 6, fx || 1);

        const spr = this.scene.add
          .image(sx, sy, 'fx_bullet_slug')
          .setScale(1.12 * HD_SCALE)
          .setTint(0x7bed9f)
          .setRotation(fireAng)
          .setDepth(27);

        this.pushProjectile({
          kind: 'smart_dart',
          owner: fighter,
          x: sx,
          y: sy,
          vx: fx * 24.5,
          vy: fy * 24.5,
          radius: 12,
          damage: wSpec.damage,
          knockback: wSpec.knockback,
          bouncesLeft: 1,
          ageMs: 0,
          maxAgeMs: 1450,
          portalCooldownMs: 0,
          slingshotBoosted: false,
          homingTurnRate: 5.2,
          homingConeRad: 0.88,
          trailTickMs: 0,
          sprite: spr,
        });
        break;
      }

      case 'minigun': {
        fighter.rig.triggerPunchTween(false);
        sound.playGunshot(false);
        this.juice.shake(0.006, 55);
        const jitter = (Math.random() - 0.5) * 0.095;
        const fireAng = Math.atan2(ny, nx) + jitter;
        const fx = Math.cos(fireAng);
        const fy = Math.sin(fireAng);
        const barrelOffset = ((Math.floor(this.scene.time.now / 45) % 3) - 1) * 5;
        const sx = fighter.x + fx * 54 - fy * barrelOffset;
        const sy = fighter.y + fy * 54 + fx * barrelOffset;

        this.juice.muzzleFlash(sx, sy, fireAng, 0xffbe0b);
        this.juice.brassShellEject(fighter.x + fx * 16, fighter.y + 4, fx || 1);

        // Jetpack-style controllable mid-air hover lift when firing Vulcan downward!
        if (!fighter.isGrounded() && fy > 0.32) {
          this.scene.matter.body.setVelocity(fighter.body, {
            x: safeClamp(fighter.body.velocity.x - fx * 1.6, -24, 24),
            y: safeClamp(Math.min(fighter.body.velocity.y - fy * 3.8, 2.5), -18, 24),
          });
        }

        const spr = this.scene.add
          .image(sx, sy, 'fx_bullet_slug')
          .setScale(1.18 * HD_SCALE)
          .setRotation(fireAng)
          .setDepth(27);

        this.pushProjectile({
          kind: 'vulcan_slug',
          owner: fighter,
          x: sx,
          y: sy,
          vx: fx * 31.0,
          vy: fy * 31.0,
          radius: 11,
          damage: wSpec.damage,
          knockback: wSpec.knockback,
          bouncesLeft: 0,
          ageMs: 0,
          maxAgeMs: 980,
          portalCooldownMs: 0,
          slingshotBoosted: false,
          homingTurnRate: 1.65,
          homingConeRad: 0.30,
          trailTickMs: 0,
          sprite: spr,
        });
        break;
      }

      case 'katana_gun': {
        fighter.rig.triggerPunchTween(true);
        fighter.dashInvulnMs = Math.max(fighter.dashInvulnMs, 190);
        sound.playGunshot(true);
        const slashAng = Math.atan2(ny, nx);
        const cx = fighter.x + nx * 56;
        const cy = fighter.y + ny * 56;

        this.juice.muzzleFlash(cx, cy, slashAng, 0x70e1f5);
        this.juice.brassShellEject(fighter.x + nx * 18, fighter.y - 4, nx || 1);
        arena.severChainNear(cx, cy, 72);

        // IAIDO BULLET PARRY! Reflects incoming enemy projectiles right back at the shooter!
        for (const p of this.projectiles) {
          if (p.owner.team === fighter.team) continue;
          if (Math.hypot(p.x - cx, p.y - cy) <= 92) {
            const spd = Math.max(22, Math.hypot(p.vx, p.vy) * 1.25);
            p.owner = fighter;
            p.vx = nx * spd;
            p.vy = ny * spd;
            p.damage = Math.round(p.damage * 1.35);
            p.ageMs = 0;
            sound.playShieldBlock();
            this.juice.comicPopup(p.x, p.y - 22, 'IAIDO PARRY!!', '#70e1f5', 22);
          }
        }

        // Close-quarters folded-steel katana cleave
        this.meleeHitCircle(
          fighter,
          cx,
          cy,
          72,
          Math.round(wSpec.damage * 0.55),
          wSpec.knockback * 0.65,
          nx,
          ny - 0.15,
          'ZAN!!',
          allFighters,
          arena,
          onEliminateCheck,
          28
        );

        // Piercing Sonic Crescent Revolver-Wave!
        const spr = this.scene.add
          .image(
            cx,
            cy,
            this.scene.textures.exists('fx_crescent_slash')
              ? 'fx_crescent_slash'
              : 'fx_laser_bolt'
          )
          .setScale(1.16 * HD_SCALE)
          .setRotation(slashAng)
          .setDepth(28);

        this.pushProjectile({
          kind: 'katana_wave',
          owner: fighter,
          x: cx,
          y: cy,
          vx: nx * 24.0,
          vy: ny * 24.0,
          radius: 24,
          damage: wSpec.damage,
          knockback: wSpec.knockback,
          bouncesLeft: 0,
          ageMs: 0,
          maxAgeMs: 1050,
          portalCooldownMs: 0,
          slingshotBoosted: false,
          homingTurnRate: 2.15,
          homingConeRad: 0.38,
          piercesLeft: 2,
          hitSlots: [],
          trailTickMs: 0,
          sprite: spr,
        });
        break;
      }
    }
  }

  static resolveConeAssistedAim(
    owner: Fighter,
    rawNx: number,
    rawNy: number,
    fighters: Fighter[],
    arena: BuiltArena
  ): { nx: number; ny: number; target: Fighter | null } {
    const wid = owner.weaponId;
    // Never pull terrain-targeted Grapple Slingshots or Warp Portals away from walls!
    if (wid === 'grapple' || wid === 'portal') {
      return { nx: rawNx, ny: rawNy, target: null };
    }

    const isMelee =
      !wid ||
      wid === 'sword' ||
      wid === 'saber' ||
      wid === 'katana' ||
      wid === 'boxing' ||
      wid === 'aegis_shield' ||
      wid === 'axe' ||
      wid === 'gauntlet' ||
      wid === 'lollipop' ||
      wid === 'staff' ||
      wid === 'hammer' ||
      wid === 'drill' ||
      wid === 'spring_boxing';

    // Slight, natural auto-aim assist (~16.5 deg ranged / ~19.5 deg melee) with gentle angular pull!
    const maxCone = isMelee ? 0.34 : 0.29;
    const maxRange = isMelee ? 235 : 960;
    const cand = WeaponSystem.findLockOnTarget(
      owner,
      owner.x,
      owner.y,
      rawNx,
      rawNy,
      fighters,
      maxCone,
      maxRange
    );
    if (!cand) return { nx: rawNx, ny: rawNy, target: null };

    // Verify unobstructed line-of-sight against static terrain so shots never curve into walls!
    const dx = cand.x - owner.x;
    const dy = cand.y - owner.y;
    const dist = Math.hypot(dx, dy) || 1;
    for (let s = 42; s < dist - 24; s += 32) {
      const px = owner.x + (dx / dist) * s;
      const py = owner.y + (dy / dist) * s;
      if (arena.isSolidAt(px, py, true)) {
        return { nx: rawNx, ny: rawNy, target: null };
      }
    }

    const baseAng = Math.atan2(rawNy, rawNx);
    const targetAng = Math.atan2(dy, dx);
    const diff = Phaser.Math.Angle.Wrap(targetAng - baseAng);
    const pullStrength = isMelee ? 0.56 : 0.62;
    const clampedNudge = Phaser.Math.Clamp(diff * pullStrength, -0.22, 0.22);
    const blended = baseAng + clampedNudge;
    return { nx: Math.cos(blended), ny: Math.sin(blended), target: cand };
  }

  private fireHitscanPistol(
    shooter: Fighter,
    nx: number,
    ny: number,
    damage: number,
    knockback: number,
    shieldDamageMult: number,
    allFighters: Fighter[],
    arena: BuiltArena,
    onEliminateCheck: (
      victim: Fighter,
      attacker: Fighter | null,
      word?: string
    ) => void
  ): void {
    const startX = shooter.x + nx * 42;
    const startY = shooter.y + ny * 42;
    const maxRange = 940;

    const castRay = (
      ox: number,
      oy: number,
      dx: number,
      dy: number,
      range: number
    ): {
      endX: number;
      endY: number;
      hitEnemy: Fighter | null;
      hitSolid: boolean;
    } => {
      let bestDist = range;
      let hitSolid = false;
      for (let d = 14; d <= range; d += 12) {
        const sx = ox + dx * d;
        const sy = oy + dy * d;
        if (arena.isSolidAt(sx, sy, false)) {
          bestDist = d;
          hitSolid = true;
          break;
        }
      }
      let hitEnemy: Fighter | null = null;
      for (const f of allFighters) {
        if (!f.alive || f === shooter || f.team === shooter.team) continue;
        const tx = f.x - ox;
        const ty = f.y - oy;
        const proj = tx * dx + ty * dy;
        const hitR = f.isBoss ? 66 : 33;
        if (proj > 6 && proj < bestDist) {
          const perpSq = tx * tx + ty * ty - proj * proj;
          if (perpSq <= hitR * hitR) {
            bestDist = Math.max(8, proj - Math.sqrt(Math.max(0, hitR * hitR - perpSq)));
            hitEnemy = f;
            hitSolid = false;
          }
        }
      }
      return {
        endX: ox + dx * bestDist,
        endY: oy + dy * bestDist,
        hitEnemy,
        hitSolid,
      };
    };

    const seg1 = castRay(startX, startY, nx, ny, maxRange);
    this.juice.hitscanTracer(startX, startY, seg1.endX, seg1.endY, 0xfff3b0);

    if (seg1.hitEnemy) {
      const target = seg1.hitEnemy;
      // Frame-1 Perfect Parry reflects even a hitscan pistol round right back at the duelist!
      if (target.shieldActive && target.shieldStartupMs > 0) {
        target.takeHit({
          damage,
          knockX: nx * knockback,
          knockY: ny * knockback - 4,
          attacker: shooter,
          hitPointX: seg1.endX,
          hitPointY: seg1.endY,
        });
        const rx = target.aimX || -nx;
        const ry = target.aimY || -ny;
        this.juice.hitscanTracer(
          seg1.endX,
          seg1.endY,
          shooter.x,
          shooter.y,
          0xffd32a
        );
        const reflDied = shooter.takeHit({
          damage: Math.round(damage * 1.35),
          knockX: safeClamp(rx * knockback * 1.35, -34, 34),
          knockY: safeClamp(ry * knockback - 5, -34, 34),
          attacker: target,
          comicWord: 'PARRY RICOCHET!!',
          sourceLabel: 'PARRY RICOCHET',
          sourceIconKey: 'weapon_pistol',
          hitPointX: seg1.endX,
          hitPointY: seg1.endY,
        });
        if (reflDied) onEliminateCheck(shooter, target, 'OUTDRAWN!!');
        return;
      }

      this.juice.impactBurst(seg1.endX, seg1.endY, 0xfff3b0, 6);
      const died = target.takeHit({
        damage,
        knockX: safeClamp(nx * knockback, -34, 34),
        knockY: safeClamp(ny * knockback - 4.2, -34, 34),
        attacker: shooter,
        shieldDamageMult,
        comicWord: 'DEADEYE!!',
        sourceLabel: 'SILVER DUELIST PISTOL',
        sourceIconKey: 'weapon_pistol',
        hitPointX: seg1.endX,
        hitPointY: seg1.endY,
      });
      if (died) onEliminateCheck(target, shooter, 'HIGH NOON!!');
      return;
    }

    if (seg1.hitSolid) {
      arena.damageAtRadius(seg1.endX, seg1.endY, 34, damage);
      this.juice.impactBurst(seg1.endX, seg1.endY, 0xffeaa7, 5);
      // Cause-and-effect shallow-angle stone ricochet!
      const p = 10;
      const nrmX =
        (arena.isSolidAt(seg1.endX - p, seg1.endY, true) ? 1 : 0) -
        (arena.isSolidAt(seg1.endX + p, seg1.endY, true) ? 1 : 0);
      const nrmY =
        (arena.isSolidAt(seg1.endX, seg1.endY - p, true) ? 1 : 0) -
        (arena.isSolidAt(seg1.endX, seg1.endY + p, true) ? 1 : 0);
      const nLen = Math.hypot(nrmX, nrmY);
      if (nLen > 0.01) {
        const nnx = nrmX / nLen;
        const nny = nrmY / nLen;
        const dot = nx * nnx + ny * nny;
        // Grazing / bank angle ricochets cleanly off stone/steel!
        if (Math.abs(dot) < 0.84) {
          const rdx = nx - 2 * dot * nnx;
          const rdy = ny - 2 * dot * nny;
          const ox2 = seg1.endX + nnx * 8;
          const oy2 = seg1.endY + nny * 8;
          const seg2 = castRay(ox2, oy2, rdx, rdy, 460);
          this.juice.hitscanTracer(ox2, oy2, seg2.endX, seg2.endY, 0xffd32a);
          if (seg2.hitEnemy) {
            const died = seg2.hitEnemy.takeHit({
              damage: Math.round(damage * 1.15),
              knockX: safeClamp(rdx * knockback * 1.1, -34, 34),
              knockY: safeClamp(rdy * knockback - 5, -34, 34),
              attacker: shooter,
              shieldDamageMult,
              comicWord: 'BANK SHOT!!',
              sourceLabel: 'SILVER DUELIST PISTOL',
              sourceIconKey: 'weapon_pistol',
              hitPointX: seg2.endX,
              hitPointY: seg2.endY,
            });
            if (died) onEliminateCheck(seg2.hitEnemy, shooter, 'BANK SHOT!!');
          }
        }
      }
    }
  }

  static findLockOnTarget(
    owner: Fighter,
    originX: number,
    originY: number,
    dirX: number,
    dirY: number,
    fighters: Fighter[],
    maxConeRad = 0.9,
    maxRange = 780
  ): Fighter | null {
    const baseAng = Math.atan2(dirY, dirX);
    let best: Fighter | null = null;
    let bestScore = Infinity;
    for (const f of fighters) {
      if (!f.alive || f.team === owner.team || f === owner) continue;
      const dx = f.x - originX;
      const dy = f.y - originY;
      const dist = Math.hypot(dx, dy);
      if (dist < 12 || dist > maxRange) continue;
      const dAng = Math.abs(Phaser.Math.Angle.Wrap(Math.atan2(dy, dx) - baseAng));
      if (dAng > maxConeRad) continue;
      const score = dist * (0.45 + (dAng / Math.max(0.15, maxConeRad)) * 0.95);
      if (score < bestScore) {
        bestScore = score;
        best = f;
      }
    }
    return best;
  }

  private fireTeslaChainLightning(
    caster: Fighter,
    nx: number,
    ny: number,
    baseDamage: number,
    baseKnock: number,
    allFighters: Fighter[],
    arena: BuiltArena,
    onEliminateCheck: (
      victim: Fighter,
      attacker: Fighter | null,
      word?: string
    ) => void
  ): void {
    type ChainNode =
      | { kind: 'fighter'; ref: Fighter; x: number; y: number }
      | {
          kind: 'pendulum';
          body: MatterJS.BodyType;
          x: number;
          y: number;
        }
      | {
          kind: 'barrel';
          x: number;
          y: number;
        };

    const visitedFighters = new Set<number>();
    const visitedBodies = new Set<number>();

    let curX = caster.x + nx * 46;
    let curY = caster.y + ny * 46;
    let searchDirX = nx;
    let searchDirY = ny;
    let anyHit = false;

    for (let hop = 0; hop < 4; hop++) {
      const maxRange = hop === 0 ? 310 : 250;
      let best: ChainNode | null = null;
      let bestScore = Infinity;

      // Candidate 1: Enemy fighters
      for (const f of allFighters) {
        if (!f.alive || f.team === caster.team || visitedFighters.has(f.slot)) {
          continue;
        }
        const dx = f.x - curX;
        const dy = f.y - curY;
        const d = Math.hypot(dx, dy);
        if (d > maxRange) continue;
        if (hop === 0) {
          const dot = (dx / (d || 1)) * searchDirX + (dy / (d || 1)) * searchDirY;
          const minDot = caster.isHuman ? 0.68 : -0.15;
          if (dot < minDot) continue;
        }
        if (d < bestScore) {
          bestScore = d;
          best = { kind: 'fighter', ref: f, x: f.x, y: f.y };
        }
      }

      // Candidate 2: Conductive metal swinging Wrecking Balls (lightning relays!!)
      for (const pd of arena.pendulums) {
        if (visitedBodies.has(pd.ballBody.id)) continue;
        const bx = pd.ballBody.position.x;
        const by = pd.ballBody.position.y;
        const d = Math.hypot(bx - curX, by - curY);
        if (d <= maxRange && d * 1.08 < bestScore) {
          bestScore = d * 1.08;
          best = { kind: 'pendulum', body: pd.ballBody, x: bx, y: by };
        }
      }

      // Candidate 3: Explosive TNT Barrels!
      for (const pr of [...arena.props]) {
        if (
          !pr ||
          pr.destroyed ||
          pr.kind !== 'barrel' ||
          visitedBodies.has(pr.body.id)
        ) {
          continue;
        }
        const bx = pr.body.position.x;
        const by = pr.body.position.y;
        const d = Math.hypot(bx - curX, by - curY);
        if (d <= maxRange && d * 1.05 < bestScore) {
          bestScore = d * 1.05;
          visitedBodies.add(pr.body.id);
          best = { kind: 'barrel', x: bx, y: by };
        }
      }

      if (!best) {
        if (hop === 0) {
          const missX = curX + searchDirX * 240;
          const missY = curY + searchDirY * 240;
          this.juice.electricArc(curX, curY, missX, missY, 0x70ffff);
          this.juice.impactBurst(missX, missY, 0x70ffff, 5);
        }
        break;
      }

      anyHit = true;
      this.juice.electricArc(curX, curY, best.x, best.y, 0x70ffff);
      this.juice.impactBurst(best.x, best.y, 0x70ffff, 7);

      const dirLen = Math.hypot(best.x - curX, best.y - curY) || 1;
      const hx = (best.x - curX) / dirLen;
      const hy = (best.y - curY) / dirLen;

      if (best.kind === 'fighter') {
        visitedFighters.add(best.ref.slot);
        const falloff = Math.max(0.65, 1 - hop * 0.12);
        const died = best.ref.takeHit({
          damage: Math.round(baseDamage * falloff),
          knockX: safeClamp(hx * baseKnock, -32, 32),
          knockY: safeClamp(hy * baseKnock - 5, -32, 32),
          attacker: caster,
          comicWord: hop > 0 ? 'CHAIN ZAP!!' : 'SHOCKED!!',
          spinTorque: 0.36 * Math.sign(hx || 1),
        });
        best.ref.stunMs = Math.max(best.ref.stunMs, 310);
        if (died) onEliminateCheck(best.ref, caster, 'ELECTROCUTED!!');
      } else if (best.kind === 'pendulum') {
        visitedBodies.add(best.body.id);
        this.scene.matter.body.applyForce(best.body, best.body.position, {
          x: safeClamp(hx * 0.16, -0.25, 0.25),
          y: -0.05,
        });
        this.juice.comicPopup(best.x, best.y - 34, 'ARC RELAY!!', '#70ffff', 20);
      } else if (best.kind === 'barrel') {
        arena.damageAtRadius(best.x, best.y, 44, 60);
      }

      searchDirX = hx;
      searchDirY = hy;
      curX = best.x;
      curY = best.y;
    }

    if (anyHit) {
      this.juice.shake(0.012, 110);
      this.onHitstop?.(22);
    }
  }

  public summonSkyPiano(targetX: number, owner: Fighter | null): void {
    if (!Number.isFinite(targetX) || this.pianos.length >= MAX_PIANOS) return;
    sound.playPianoDropWhistle();

    const beam = this.scene.add
      .image(targetX, 380, 'ui_bar_red')
      .setDisplaySize(76, 900)
      .setAlpha(0.24)
      .setDepth(17);
    this.pendingBeams.push(beam);

    this.juice.comicPopup(targetX, 240, 'PIANO INCOMING!!', '#ff4757', 22);

    const t = this.scene.time.delayedCall(260, () => {
      const bIdx = this.pendingBeams.indexOf(beam);
      if (bIdx >= 0) this.pendingBeams.splice(bIdx, 1);
      if (!this.scene.sys.isActive() || this.pianos.length >= MAX_PIANOS) {
        beam.destroy();
        return;
      }
      const body = this.scene.matter.bodies.rectangle(targetX, -90, 108, 72, {
        restitution: 0.25,
        friction: 0.4,
        // Scaled with the recalibrated mass scale so the piano stays ~27x a
        // fighter rather than becoming an unstoppable 3x-heavier boulder.
        density: 0.003709,
        label: 'falling_piano',
      });
      this.scene.matter.world.add(body);
      this.scene.matter.body.setVelocity(body, { x: 0, y: 26 });

      const sprite = this.scene.add
        .image(targetX, -90, 'prop_grand_piano')
        .setScale(HD_SCALE)
        .setDepth(29);
      const shadowImg = this.scene.textures.exists('fx_contact_shadow')
        ? this.scene.add
            .image(targetX, 600, 'fx_contact_shadow')
            .setTint(0xff4757)
            .setAlpha(0)
            .setDepth(6.2)
        : undefined;

      this.pianos.push({
        owner,
        body,
        sprite,
        beamImg: beam,
        shadowImg,
        smashed: false,
        ageMs: 0,
        prevVy: 26,
      });
    });
    this.pendingTimers.push(t);
  }

  public triggerExplosion(
    cx: number,
    cy: number,
    radius: number,
    damage: number,
    owner: Fighter | null,
    allFighters: Fighter[],
    arena: BuiltArena,
    onEliminateCheck: (
      victim: Fighter,
      attacker: Fighter | null,
      word?: string
    ) => void,
    customSourceLabel?: string,
    customIconKey?: string
  ): void {
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;
    const isSolarSupernova = customSourceLabel === 'SOLAR FLARE SCEPTER';
    sound.playExplosion();
    if (isSolarSupernova) {
      this.juice.supernovaExplosion(cx, cy, radius);
      this.juice.comicPopup(cx, cy - 36, 'SOLAR SUPERNOVA!!', '#ffd32a', 32);
      this.onHitstop?.(55);
    } else {
      this.juice.shake(0.022, 220);
      this.juice.aiExplosionBurst(cx, cy, radius);
      this.juice.impactBurst(cx, cy, 0xff5e00, 10);
      this.juice.comicPopup(cx, cy - 30, 'KABOOM!!', '#ff4757', 30);
      this.onHitstop?.(38);
    }

    // Expanding blast radius ring so players clearly see exact shockwave
    // perimeter! Served from JuiceManager's ring pool — no per-explosion
    // Image allocation/destroy churn during TNT chains and supernovas.
    this.juice.spawnShockwaveRing({
      x: cx,
      y: cy,
      tint: isSolarSupernova ? 0xffd32a : 0xff6b81,
      startScale: 0.28 * HD_SCALE,
      endScale: (radius / 26) * HD_SCALE,
      startAlpha: 0.92,
      durationMs: isSolarSupernova ? 330 : 260,
      depth: 32,
    });

    // Announce the blast so shields can react to it (pillar 6/8).
    this.onBlastThreat?.(cx, cy, isSolarSupernova ? 340 : 220);

    // Pooled metal chips torn off the blast centre (pillar 8). Deterministic
    // descriptors, admitted through the 48-piece pool cap.
    this.spawnDebris(
      cx,
      cy,
      spawnDebrisChips('metal', isSolarSupernova ? 10 : 6, isSolarSupernova ? 460 : 330)
    );

    arena.damageAtRadius(cx, cy, radius, damage);
    arena.applySurfaceZone(
      cx,
      cy + 16,
      Math.min(isSolarSupernova ? 235 : 185, radius * 1.08),
      'fire'
    );
    arena.parallaxRig?.disturbAt(cx, cy, isSolarSupernova ? 36 : 26);
    arena.parallaxRig?.pulseGlare(isSolarSupernova ? 1.0 : 0.75);

    // Shockwave blast impulse also hurls loose weapon pickups across the stage!
    // Pillar 8: the SAME solver as fighters, so a piano (mass 6.0) barely shifts
    // while a shuriken (0.5) sails across the arena. Previously every pickup took
    // an identical mass-independent shove.
    const blastR = radius + (isSolarSupernova ? 130 : 65);
    const blastStrengthPxS = (isSolarSupernova ? 32 : 26) * 60;
    for (const pk of this.pickups) {
      if (!pk || pk.removed) continue;
      const pkImp = computeBlastImpulse({
        blastX: cx,
        blastY: cy,
        blastRadius: blastR,
        strengthPxS: blastStrengthPxS,
        target: {
          x: pk.body.position.x,
          y: pk.body.position.y,
          mass: pk.throwMass ?? weaponThrowMass(pk.weaponId),
          kind: 'droppedWeapon',
          grounded: Boolean(pk.settled),
        },
        referenceMass: getPhysicsTuning().referenceMass,
      });
      if (!pkImp.affected) continue;
      this.scene.matter.body.setVelocity(pk.body, {
        x: safeClamp(pk.body.velocity.x + pxPerSecToStep(pkImp.vx), -22, 22),
        y: safeClamp(pk.body.velocity.y + pxPerSecToStep(pkImp.vy), -22, 22),
      });
    }

    for (const f of [...allFighters]) {
      if (!f.alive) continue;
      if (owner && f.team === owner.team && f.slot !== owner.slot) continue;
      const isSelfBlast = Boolean(owner && f.slot === owner.slot);
      if (isSolarSupernova && isSelfBlast) continue;
      if (f.intersectsCircleGeometric(cx, cy, radius)) {
        const dist = Math.hypot(f.x - cx, f.y - cy);
        // ── Pillar 8: one deterministic radial solver for every blast ──────────
        // Falloff was a linear ramp with a hard 0.45 floor, so damage arrived
        // near-flat across the whole radius and a graze hurt nearly as much as a
        // direct hit. It is now `(1 - d/R)^1.35`, which grades properly. Grounded
        // targets take the -0.25 lift bias (the visible "pop"); airborne ones take
        // the pure radial direction so a mid-air blast doesn't mysteriously lift
        // them further; a dead-centre hit pushes straight up instead of resolving
        // to a zero vector.
        const toBlastLen = Math.hypot(cx - f.x, cy - f.y) || 1;
        const aimLen = Math.hypot(f.aimX, f.aimY) || 1;
        const facingDot =
          ((cx - f.x) * f.aimX + (cy - f.y) * f.aimY) / (toBlastLen * aimLen);
        // A raised shield actually facing the blast centre eats 65% of it.
        const shieldTowardBlast =
          f.shieldActive &&
          facingDot >= Math.cos((SHIELD_HALF_ANGLE_DEG * Math.PI) / 180);
        const blast = computeBlastImpulse({
          blastX: cx,
          blastY: cy,
          blastRadius: blastR,
          strengthPxS: blastStrengthPxS,
          target: {
            x: f.x,
            y: f.y,
            mass: f.spec.mass,
            kind: 'fighter',
            grounded: f.isGrounded(),
            shieldTowardBlast,
          },
          referenceMass: getPhysicsTuning().referenceMass,
        });
        let falloff = blast.falloff;
        // Line-of-sight solid-wall occlusion (#096: 0.25x muffled splash behind thick cover, except Solar Supernova!)
        let occluded = false;
        if (!isSolarSupernova && dist > 52 && arena.isSolidAt) {
          const mx1 = cx + (f.x - cx) * 0.45;
          const my1 = cy + (f.y - cy) * 0.45;
          const mx2 = cx + (f.x - cx) * 0.7;
          const my2 = cy + (f.y - cy) * 0.7;
          if (arena.isSolidAt(mx1, my1) && arena.isSolidAt(mx2, my2)) {
            falloff *= 0.25;
            occluded = true;
          }
        }
        const shieldMult = shieldTowardBlast ? 1 - BLAST_SHIELD_REDUCTION : 1;
        const knockPower = isSolarSupernova ? 32 : 26;
        const died = f.takeHit({
          damage: damage * falloff * shieldMult,
          // Direction and grading come from the solver; the magnitude stays in the
          // authored step scale so `takeHit`'s own weight scaling is not applied
          // twice (the solver's mass divisor is deliberately bypassed here).
          knockX: safeClamp(
            blast.dirX * knockPower * falloff * shieldMult,
            -34,
            34
          ),
          knockY: safeClamp(
            blast.dirY * knockPower * falloff * shieldMult,
            -34,
            34
          ),
          attacker: owner,
          bypassShield: true,
          shieldDamageMult: isSolarSupernova ? 2.4 : 1.5,
          comicWord: isSolarSupernova
            ? 'SUPERNOVA!!'
            : occluded
              ? 'COVER -75%!'
              : shieldTowardBlast
                ? 'BLAST BLOCKED!'
                : isSelfBlast
                  ? 'SELF BLAST!'
                  : 'BLASTED!!',
          sourceLabel:
            customSourceLabel ??
            (isSelfBlast
              ? 'SELF BLAST'
              : owner?.weaponId === 'rocket'
                ? 'STICKY ROCKET'
                : owner
                  ? 'EXPLOSION'
                  : 'TNT BARREL'),
          sourceIconKey:
            customIconKey ??
            (owner?.weaponId === 'rocket' ? 'weapon_rocket' : 'ui_ico_hazard_tnt'),
          hitPointX: cx,
          hitPointY: cy,
        });
        if (died) {
          onEliminateCheck(
            f,
            owner,
            isSolarSupernova ? 'VAPORIZED BY THE SUN!!' : 'OBLITERATED!!'
          );
        }
      }
    }
  }

  /**
   * Admit debris descriptors into the pool, recycling the oldest chip once the
   * 48-piece cap is reached so heavy combat stays physically alive without
   * dropping frames.
   */
  private spawnDebris(
    x: number,
    y: number,
    spawns: DebrisSpawn[]
  ): void {
    for (const sp of spawns) {
      const evict = debrisEvictionIndex(this.debris.length, DEBRIS_POOL_CAP);
      if (evict >= 0) this.retireDebris(evict);

      const key =
        sp.kind === 'brass'
          ? 'fx_brass_casing'
          : sp.kind === 'spark'
            ? 'p_spark'
            : 'p_shard';
      if (!this.scene.textures.exists(key)) continue;
      const tint =
        sp.kind === 'wood' ? 0xb5793a : sp.kind === 'spark' ? 0xffd32a : 0xffffff;
      const img = this.scene.add
        .image(x, y, key)
        .setScale((sp.sizePx / 12) * HD_SCALE)
        .setTint(tint)
        .setDepth(21);
      this.debris.push({
        img,
        x,
        y,
        vx: sp.vx,
        vy: sp.vy,
        omega: sp.omega,
        angle: 0,
        ttlMs: sp.lifetimeMs,
        restitution: sp.restitution,
        kind: sp.kind,
      });
    }
  }

  private retireDebris(index: number): void {
    const piece = this.debris[index];
    if (!piece) return;
    piece.img.destroy();
    this.debris.splice(index, 1);
  }

  /** Integrate debris: gravity, spin, and an energy-losing floor bounce. */
  private updateDebris(safeDt: number, arena: BuiltArena): void {
    if (this.debris.length === 0) return;
    const dtSec = safeDt / 1000;
    // Matches the fighter arc: a ~520 px/s jump apexes in roughly 0.4s.
    const GRAVITY_PX_S2 = 1400;

    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      if (!d) {
        this.debris.splice(i, 1);
        continue;
      }
      d.ttlMs -= safeDt;
      if (d.ttlMs <= 0) {
        this.retireDebris(i);
        continue;
      }

      d.vy += GRAVITY_PX_S2 * dtSec;
      d.x += d.vx * dtSec;
      d.y += d.vy * dtSec;
      d.angle += d.omega * dtSec;

      // Floor bounce loses energy per the descriptor's restitution, so chips
      // skitter and settle instead of bouncing forever.
      const support = arena.querySupportAt(d.x, d.y + 2);
      if (support.hit && d.vy > 0) {
        d.y = support.hit ? d.y - 1 : d.y;
        d.vy = -d.vy * d.restitution;
        d.vx *= 0.72;
        d.omega *= 0.6;
        if (Math.abs(d.vy) < 40) d.vy = 0;
      }

      d.img.setPosition(d.x, d.y);
      d.img.setRotation(d.angle);
      // Fade out over the last third of the lifetime.
      const fadeStart = d.kind === 'brass' ? 500 : 300;
      if (d.ttlMs < fadeStart) {
        d.img.setAlpha(Math.max(0, d.ttlMs / fadeStart));
      }
    }
  }

  /**
   * Advance every live drill bore: jet thrust, torque drain, contact-shred ticks
   * and the finisher ram.
   *
   * Thrust is `computeDrillThrust` (2600 px/s^2 scaled by forward input and a
   * torque-based fade), which is what makes angled drill-dashes and genuine air
   * recovery possible. Torque is spent *continuously* (34/s faded) rather than in
   * one wasted burst, and each 90ms tick shreds 4-6 torque off the target (6
   * against an armored shield) with a 42 px/s micro-pull that drags them into the
   * spinning tip so the grind sustains. Tick 6 is the finisher: no pull, 22
   * damage, full knockback.
   */
  private updateDrillSessions(
    safeDt: number,
    fighters: Fighter[],
    arena: BuiltArena,
    onEliminateCheck: (
      victim: Fighter,
      attacker: Fighter | null,
      word?: string
    ) => void
  ): void {
    if (this.activeDrills.length === 0) return;
    const dtSec = safeDt / 1000;

    for (let i = this.activeDrills.length - 1; i >= 0; i--) {
      const d = this.activeDrills[i];
      if (!d) {
        this.activeDrills.splice(i, 1);
        continue;
      }
      const f = fighters.find((x) => x.slot === d.slot);
      if (!f || !f.alive || f.weaponId !== 'drill') {
        this.activeDrills.splice(i, 1);
        continue;
      }

      d.elapsedMs += safeDt;
      d.tickAccumMs += safeDt;

      const aimLen = Math.hypot(d.aimX, d.aimY) || 1;
      const ax = d.aimX / aimLen;
      const ay = d.aimY / aimLen;

      // ── Jet thrust + continuous torque drain ────────────────────────────────
      const moveAlongAim = f.lastMoveX * ax + f.lastMoveY * ay;
      const thrust = computeDrillThrust({
        aimX: ax,
        aimY: ay,
        moveAlongAim,
        torque: f.weaponCharge,
        torqueMax: f.maxWeaponCharge,
      });
      f.weaponCharge = Math.max(
        0,
        f.weaponCharge - thrust.torqueDrainPerSec * dtSec
      );
      this.scene.matter.body.setVelocity(f.body, {
        x: safeClamp(
          f.body.velocity.x + pxPerSecToStep(thrust.ax * dtSec),
          -34,
          34
        ),
        y: safeClamp(
          f.body.velocity.y + pxPerSecToStep(thrust.ay * dtSec),
          -34,
          34
        ),
      });

      // ── Contact-shred ticks ─────────────────────────────────────────────────
      while (
        d.tickAccumMs >= DRILL_TICK_INTERVAL_MS &&
        d.ticks < DRILL_FINISHER_TICKS
      ) {
        d.tickAccumMs -= DRILL_TICK_INTERVAL_MS;

        const tipX = f.x + ax * 56;
        const tipY = f.y + ay * 56;
        const tipRadius = d.ticks + 1 >= DRILL_FINISHER_TICKS ? 76 : 40;

        // Detect an armored shield in the cone BEFORE resolving the tick, because
        // grinding one costs more torque and shoves the driller back.
        let againstShield = false;
        for (const t of fighters) {
          if (t === f || !t.alive || t.team === f.team) continue;
          const dist = Math.hypot(t.x - tipX, t.y - tipY);
          if (dist > tipRadius + (t.isBoss ? 60 : t.spec.radius)) continue;
          if (t.shieldActive) againstShield = true;
        }

        const tick = drillShredTick({
          sustainedTicks: d.ticks,
          againstShield,
          aimX: ax,
          aimY: ay,
        });
        d.ticks += 1;

        // Structural demolition keeps running for the whole bore, so the drill
        // genuinely tunnels through bridges and snaps pendulum chains.
        arena.severChainNear(tipX, tipY, 74);
        arena.damageAtRadius(tipX, tipY, 62, tick.damage * d.structuralMult);

        // Shred torque off everything caught in the tip.
        for (const t of fighters) {
          if (t === f || !t.alive || t.team === f.team) continue;
          const dist = Math.hypot(t.x - tipX, t.y - tipY);
          if (dist > tipRadius + (t.isBoss ? 60 : t.spec.radius)) continue;
          t.weaponCharge = Math.max(0, t.weaponCharge - tick.torqueShred);
        }

        // Armored shields shove the driller back off the tip.
        if (tick.pushbackX !== 0 || tick.pushbackY !== 0) {
          this.scene.matter.body.setVelocity(f.body, {
            x: safeClamp(
              f.body.velocity.x + pxPerSecToStep(tick.pushbackX * dtSec * 8),
              -34,
              34
            ),
            y: safeClamp(
              f.body.velocity.y + pxPerSecToStep(tick.pushbackY * dtSec * 8),
              -34,
              34
            ),
          });
        }

        this.juice.impactBurst(tipX, tipY, 0xfeca57, tick.finisher ? 14 : 5);
        if (tick.finisher) sound.playHeavyHit();

        if (tick.finisher) {
          // Finisher ram: full knockback launch along the bore axis.
          this.meleeHitCircle(
            f,
            tipX,
            tipY,
            tipRadius,
            tick.damage,
            d.knockback,
            ax,
            ay - 0.15,
            'DRILLED!!',
            fighters,
            arena,
            onEliminateCheck,
            32
          );
        } else {
          // Grind tick: micro-pull DRAGS the target into the tip (negative
          // knockback along the aim axis) so the bore sustains contact.
          this.meleeHitCircle(
            f,
            tipX,
            tipY,
            tipRadius,
            tick.damage,
            -pxPerSecToStep(Math.hypot(tick.pullX, tick.pullY)) * 2.2,
            ax,
            ay,
            'GRIND!',
            fighters,
            arena,
            onEliminateCheck,
            12
          );
        }
      }

      // Bore ends on the finisher, on timeout, or when the torque bar runs dry.
      if (
        d.ticks >= DRILL_FINISHER_TICKS ||
        d.elapsedMs >= d.durationMs ||
        f.weaponCharge <= 0
      ) {
        this.activeDrills.splice(i, 1);
      }
    }
  }

  public meleeHitCircle(
    attacker: Fighter,
    cx: number,
    cy: number,
    radius: number,
    damage: number,
    knockback: number,
    dirX: number,
    dirY: number,
    word: string,
    allFighters: Fighter[],
    arena: BuiltArena,
    onEliminateCheck: (
      victim: Fighter,
      attacker: Fighter | null,
      word?: string
    ) => void,
    hitstopMs = 24,
    shieldDamageMult = 1.0,
    sourceLabel?: string,
    sourceIconKey?: string
  ): void {
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;
    arena.damageAtRadius(cx, cy, radius, damage);
    if (
      attacker.weaponId === 'drill' ||
      attacker.weaponId === 'buzzsaw' ||
      attacker.weaponId === 'shuriken' ||
      attacker.weaponId === 'sword' ||
      attacker.weaponId === 'saber' ||
      attacker.weaponId === 'katana' ||
      attacker.weaponId === 'axe'
    ) {
      arena.severChainNear(cx, cy, radius + 16);
    }

    let landed = false;
    for (const target of [...allFighters]) {
      if (!target.alive || target.team === attacker.team) continue;
      if (target.intersectsCircleGeometric(cx, cy, radius)) {
        landed = true;
        // Simultaneous Melee Clash: if target just swung back within 130ms, trigger epic CLANG rebound!
        const targetJustSwung =
          (!target.weaponId ||
            target.weaponId === 'sword' ||
            target.weaponId === 'saber' ||
            target.weaponId === 'katana' ||
            target.weaponId === 'axe') &&
          target.attackCooldownMs > 125 &&
          !attacker.isBoss;
        if (targetJustSwung) {
          sound.playClash();
          const midX = (attacker.x + target.x) * 0.5;
          const midY = (attacker.y + target.y) * 0.5;
          this.juice.parryGlareFlash(midX, midY, 0xffd32a);
          this.juice.comicPopup(midX, midY - 34, 'MELEE CLASH!!', '#ffd32a', 24);
          this.scene.matter.body.setVelocity(attacker.body, {
            x: safeClamp(-dirX * 14, -28, 28),
            y: -6,
          });
          this.scene.matter.body.setVelocity(target.body, {
            x: safeClamp(dirX * 14, -28, 28),
            y: -6,
          });
          continue;
        }
        const leverY = Phaser.Math.Clamp((cy - target.y) / 36, -1, 1);
        const torque =
          (0.32 + Math.abs(leverY) * 0.28) * Math.sign(dirX || 1);
        const died = target.takeHit({
          damage,
          knockX: safeClamp(dirX * knockback, -38, 38),
          knockY: safeClamp(dirY * knockback - 4, -38, 38),
          attacker,
          shieldDamageMult,
          comicWord: word,
          sourceLabel,
          sourceIconKey,
          spinTorque: torque,
          hitPointX: attacker.x,
          hitPointY: attacker.y,
        });
        if (died) onEliminateCheck(target, attacker, word);
      }
    }
    if (landed && hitstopMs > 0) {
      this.onHitstop?.(hitstopMs);
    }
  }

  private deflectProjectilesNear(fighter: Fighter, radius: number): void {
    for (const p of this.projectiles) {
      if (p.owner.team === fighter.team) continue;
      if (Math.hypot(p.x - fighter.x, p.y - fighter.y) <= radius) {
        p.owner = fighter;
        p.vx = safeClamp(-p.vx * 1.3, -34, 34);
        p.vy = safeClamp(-p.vy * 1.3, -34, 34);
        sound.playShieldBlock();
        this.juice.comicPopup(p.x, p.y - 18, 'DEFLECT!!', '#ffd32a', 21);
      }
    }
  }

  private openPortalAt(color: 'blue' | 'orange', x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (color === 'blue' && this.bluePortal) {
      this.bluePortal.sprite.destroy();
    }
    if (color === 'orange' && this.orangePortal) {
      this.orangePortal.sprite.destroy();
    }

    const sprite = this.scene.add
      .image(x, y, `fx_portal_${color}`)
      .setDepth(19)
      .setScale(0.2 * HD_SCALE);

    this.scene.tweens.add({
      targets: sprite,
      scaleX: HD_SCALE,
      scaleY: HD_SCALE,
      duration: 200,
      ease: 'Back.easeOut',
    });

    const portal: ActivePortal = {
      color,
      x,
      y,
      sprite,
      ttlMs: 14000,
    };

    if (color === 'blue') this.bluePortal = portal;
    else this.orangePortal = portal;
  }

  private computeSurfaceNormal(
    x: number,
    y: number,
    fallbackVx: number,
    fallbackVy: number
  ): { nx: number; ny: number } {
    const isSolid = (px: number, py: number) => {
      if (!Number.isFinite(px) || !Number.isFinite(py)) return false;
      const bodies = this.scene.matter.intersectPoint(
        px,
        py
      ) as MatterJS.BodyType[];
      return bodies.some(
        (b) =>
          b.isStatic ||
          b.label === 'seesaw_plank' ||
          b.label === 'wrecking_ball'
      );
    };

    const probe = 7;
    const solidR = isSolid(x + probe, y) ? 1 : 0;
    const solidL = isSolid(x - probe, y) ? 1 : 0;
    const solidD = isSolid(x, y + probe) ? 1 : 0;
    const solidU = isSolid(x, y - probe) ? 1 : 0;

    const gx = solidL - solidR;
    const gy = solidU - solidD;
    const len = Math.hypot(gx, gy);
    if (len > 0.01) {
      return { nx: gx / len, ny: gy / len };
    }
    const vLen = Math.hypot(fallbackVx, fallbackVy) || 1;
    return { nx: -fallbackVx / vLen, ny: -fallbackVy / vLen };
  }

  update(
    time: number,
    dt: number,
    fighters: Fighter[],
    arena: BuiltArena,
    onEliminateCheck: (
      victim: Fighter,
      attacker: Fighter | null,
      word?: string
    ) => void
  ): void {
    const safeDt = Math.min(50, Math.max(0.1, dt));
    const dtStep = safeDt / 16.667;

    // Continuous drill bores (pillar 4) resolve before projectiles so a spinning
    // tip can deflect a round on the same tick it is fired into.
    this.updateDrillSessions(safeDt, fighters, arena, onEliminateCheck);
    this.updateDebris(safeDt, arena);

    // -----------------------------------------------------------------------
    // 0a. Magnetized Fighter Junkyard Attractor!
    // Any fighter hit by the ACME Super-Magnet yanks crates, TNT barrels,
    // swinging wrecking balls, and enemy projectiles straight onto THEMSELVES!
    // -----------------------------------------------------------------------
    for (const mf of fighters) {
      if (!mf.alive || mf.magnetizedMs <= 0) continue;
      for (const prop of [...arena.props]) {
        if (!prop || prop.destroyed) continue;
        const dx = mf.x - prop.body.position.x;
        const dy = mf.y - prop.body.position.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 22 && dist < 380) {
          const pull = (1 - dist / 380) * 0.0088;
          this.scene.matter.body.applyForce(prop.body, prop.body.position, {
            x: safeClamp((dx / dist) * pull, -0.055, 0.055),
            y: safeClamp((dy / dist) * pull - 0.004, -0.055, 0.055),
          });
        }
      }
      for (const pd of arena.pendulums) {
        const dx = mf.x - pd.ballBody.position.x;
        const dy = mf.y - pd.ballBody.position.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 24 && dist < 380) {
          const pull = (1 - dist / 380) * 0.022;
          this.scene.matter.body.applyForce(
            pd.ballBody,
            pd.ballBody.position,
            {
              x: safeClamp((dx / dist) * pull, -0.1, 0.1),
              y: safeClamp((dy / dist) * pull, -0.1, 0.1),
            }
          );
        }
      }
    }

    // -----------------------------------------------------------------------
    // 0b. Singularity Merger Check! Two colliding Black Holes fuse into a QUASAR!
    // -----------------------------------------------------------------------
    for (let i = this.vortices.length - 1; i >= 0; i--) {
      for (let j = i - 1; j >= 0; j--) {
        const a = this.vortices[i];
        const b = this.vortices[j];
        if (!a || !b) continue;
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < 125) {
          b.isQuasar = true;
          b.x = (a.x + b.x) * 0.5;
          b.y = (a.y + b.y) * 0.5;
          b.vx = (a.vx + b.vx) * 0.35;
          b.vy = (a.vy + b.vy) * 0.35;
          b.durationMs = Math.max(b.durationMs, b.ageMs + 2200);
          b.sprite.setTexture('fx_quasar').setScale(1.2 * HD_SCALE);
          sound.playUnlock();
          this.juice.shake(0.02, 180);
          this.juice.comicPopup(
            b.x,
            b.y - 44,
            'QUASAR MERGE!!',
            '#ffd32a',
            28
          );
          a.sprite.destroy();
          this.vortices.splice(i, 1);
          break;
        }
      }
    }

    // -----------------------------------------------------------------------
    // 1. Update Pickups & Thrown Weapons!
    // -----------------------------------------------------------------------
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      if (!pk || pk.removed) {
        this.pickups.splice(i, 1);
        continue;
      }
      pk.ttlMs -= safeDt;
      pk.thrownHotMs = Math.max(0, pk.thrownHotMs - safeDt);
      pk.thrownAtMs = (pk.thrownAtMs ?? 0) + safeDt;

      // ── Pillar 5: surface ricochets with tangential spin coupling ──────────
      // Matter resolves the bounce with its own restitution, but the spec wants
      // thrown weapons to visibly convert horizontal speed into spin and back,
      // so they tumble, skitter and ricochet into opponents around cover. A sign
      // flip on an axis means Matter just resolved a contact on that axis, so
      // that axis is the contact normal; the bounce is then re-resolved through
      // the throw solver inside the 0.45-0.70 restitution band.
      {
        const pvx = pk.prevVx ?? pk.body.velocity.x;
        const pvy = pk.prevVy ?? pk.body.velocity.y;
        const cvx = pk.body.velocity.x;
        const cvy = pk.body.velocity.y;
        const flippedX = pvx * cvx < 0 && Math.abs(pvx) > 0.6;
        const flippedY = pvy * cvy < 0 && Math.abs(pvy) > 0.6;
        if (flippedX || flippedY) {
          // Normal points back the way the weapon came.
          const nnx = flippedX ? -Math.sign(pvx) : 0;
          const nny = flippedY ? -Math.sign(pvy) : 0;
          const ric = resolveThrowRicochet({
            vx: stepToPxPerSec(pvx),
            vy: stepToPxPerSec(pvy),
            omega: stepToPxPerSec(pk.body.angularVelocity),
            normalX: nnx,
            normalY: nny,
            restitution: 0.55,
            surfaceRoughness: 0.55,
            radiusPx: 19,
          });
          if (ric.bounced) {
            pk.hasBounced = true;
            this.scene.matter.body.setVelocity(pk.body, {
              x: safeClamp(pxPerSecToStep(ric.vx), -36, 36),
              y: safeClamp(pxPerSecToStep(ric.vy), -36, 36),
            });
            this.scene.matter.body.setAngularVelocity(
              pk.body,
              pxPerSecToStep(ric.omega)
            );
          }
        }
        pk.prevVx = pk.body.velocity.x;
        pk.prevVy = pk.body.velocity.y;
      }

      // Javelin-style throws align point-first along their velocity vector.
      if (pk.throwStyle === 'javelin' && !pk.settled) {
        const align = javelinAlignmentTorque(
          pk.body.angle,
          pk.body.velocity.x,
          pk.body.velocity.y
        );
        if (Math.abs(align) > 1e-4) {
          const dtSec = Math.min(0.05, safeDt / 1000);
          this.scene.matter.body.setAngularVelocity(
            pk.body,
            safeClamp(pk.body.angularVelocity + align * dtSec, -32, 32)
          );
        }
      }

      // ── Pillar 9: pickups must be resolved against hazards, not just floors ─
      // A weapon sinking into magma/lava/acid/void ignites and hands off to the
      // spawner for a fresh drop elsewhere, instead of hovering and buzzing over
      // the hazard.
      {
        // `BuiltArena` exposes a flat `hazardY` plus `hazardType`. Note `ocean` is
        // deliberately NOT a destroy hazard: pickups float on water via the
        // buoyancy pass above, so only lava and the abyss consume them.
        const hazY = arena.hazardY;
        const hazKind: 'lava' | 'acid' | 'void' | 'none' =
          hazY === null || arena.hazardType === 'none' || arena.hazardType === 'ocean'
            ? 'none'
            : arena.hazardType === 'abyss'
              ? 'void'
              : 'lava';
        const pkSpeedPxS = stepToPxPerSec(
          Math.hypot(pk.body.velocity.x, pk.body.velocity.y)
        );
        const haz = resolvePickupHazard({
          pickupX: pk.body.position.x,
          pickupY: pk.body.position.y,
          hazardSurfaceY: hazY ?? null,
          hazardKind: hazKind,
          speedPxS: pkSpeedPxS,
          restingOnPlatform: Boolean(pk.settled),
        });
        if (haz.vaporize) {
          if (haz.burst === 'fiery-splash') {
            this.juice.impactBurst(pk.body.position.x, pk.body.position.y, 0xff9f43, 14);
            sound.playExplosion();
          } else {
            this.juice.impactBurst(pk.body.position.x, pk.body.position.y, 0x9b59ff, 12);
            sound.playPortalWarp();
          }
          this.juice.comicPopup(
            pk.body.position.x,
            pk.body.position.y - 26,
            haz.burst === 'fiery-splash' ? 'INCINERATED!' : 'VAPORIZED!',
            haz.burst === 'fiery-splash' ? '#ff9f43' : '#9b59ff',
            18
          );
          pk.removed = true;
          pk.body && this.scene.matter.world.remove(pk.body);
          pk.container.destroy();
          pk.parachuteImg?.destroy();
          pk.dropShadowImg?.destroy();
          this.pickups.splice(i, 1);
          // Cycle a fresh drop elsewhere so the arena never runs dry.
          this.weaponRespawnRequested = true;
          continue;
        }
      }

      // ── Resting settle: kill the micro-vibration on landed pickups ──────────
      // A dropped weapon resting on a platform was re-corrected by Matter's
      // positional solver every tick, and the container faithfully synced that
      // sub-pixel jitter into a visible buzz (the vibrating pickup reported in
      // Round 3). Once the body has stayed under the sleep thresholds
      // (|vx|,|vy| < 6 px/s and |omega| < 0.08 rad/s) for SETTLE_TICKS
      // consecutive steps, its residual velocity is zeroed once and rotation
      // stops being re-synced.
      //
      // Zeroing ONCE rather than every tick is what makes this safe: a pickup
      // caught mid-air at the apex of its arc immediately re-accelerates under
      // gravity, drops back below the settle count, and never hovers.
      pk.body.slop = SLOP_PX;
      const pkResting = isRestingVelocity({
        vx: pk.body.velocity.x,
        vy: pk.body.velocity.y,
        omega: pk.body.angularVelocity,
        grounded: true,
      });
      pk.settleTicks = advanceSettleCounter(pk.settleTicks ?? 0, pkResting);
      if (pk.settleTicks >= SETTLE_TICKS) {
        if (!pk.settled) {
          pk.settled = true;
          this.scene.matter.body.setVelocity(pk.body, { x: 0, y: 0 });
          this.scene.matter.body.setAngularVelocity(pk.body, 0);
        }
      } else if (pk.settled) {
        pk.settled = false;
      } else if (pk.hasBounced) {
        // Below the arming threshold a thrown weapon is no longer lethal and
        // bleeds off smoothly into a pickable drop rather than buzzing to a stop.
        const damp = settleDamping(
          stepToPxPerSec(Math.hypot(pk.body.velocity.x, pk.body.velocity.y))
        );
        if (damp.settle) {
          this.scene.matter.body.setVelocity(pk.body, {
            x: pk.body.velocity.x * damp.velocityRetention,
            y: pk.body.velocity.y * damp.velocityRetention,
          });
          this.scene.matter.body.setAngularVelocity(
            pk.body,
            pk.body.angularVelocity * damp.omegaRetention
          );
        }
      }

      pk.container.setPosition(pk.body.position.x, pk.body.position.y);
      // Buoyant weapon pickups float on Ocean waves & parachutes ride Lava thermal updrafts!
      const pkSurfY = arena.getWaterSurfaceY(pk.body.position.x, time);
      if (pkSurfY !== null && pk.body.position.y + 16 > pkSurfY) {
        const sub = Phaser.Math.Clamp((pk.body.position.y + 16 - pkSurfY) / 32, 0, 1.1);
        this.scene.matter.body.applyForce(pk.body, pk.body.position, {
          x: 0,
          y: -sub * 0.002 * pk.body.mass,
        });
        this.scene.matter.body.setVelocity(pk.body, {
          x: pk.body.velocity.x * 0.92,
          y: pk.body.velocity.y * 0.85,
        });
      }
      const pkUpdraft = arena.getThermalUpdraft(pk.body.position.x, pk.body.position.y);
      if (pkUpdraft > 0.05 && pk.parachuteImg) {
        this.scene.matter.body.applyForce(pk.body, pk.body.position, {
          x: 0,
          y: -0.0005 * pkUpdraft * pk.body.mass,
        });
      }

      if (pk.parachuteImg) {
        if (pk.dropShadowImg) {
          const floorY = arena.projectShadowY(
            pk.body.position.x,
            Math.max(160, pk.body.position.y)
          );
          if (floorY !== null && pk.body.position.y < floorY - 12) {
            const prox = Phaser.Math.Clamp(1 - (floorY - pk.body.position.y) / 620, 0.25, 1);
            pk.dropShadowImg
              .setVisible(true)
              .setPosition(pk.body.position.x, floorY - 2)
              .setScale(HD_SCALE * (0.55 + prox * 0.65), HD_SCALE * 0.85)
              .setAlpha(0.32 + prox * 0.45);
          } else {
            pk.dropShadowImg.setVisible(false);
          }
        }
        if (Math.abs(pk.body.velocity.y) < 0.45 && pk.ttlMs < 24800) {
          pk.parachuteImg.destroy();
          pk.parachuteImg = null;
          pk.dropShadowImg?.destroy();
          pk.dropShadowImg = null;
          pk.body.frictionAir = 0.015;
        }
      } else if (!pk.settled) {
        pk.container.setRotation(pk.body.angle);
      }

      const speed = Math.hypot(pk.body.velocity.x, pk.body.velocity.y);
      let consumed = false;

      for (const f of [...fighters]) {
        if (!f.alive || f.isMinion) continue;
        const dist = Math.hypot(
          f.x - pk.body.position.x,
          f.y - pk.body.position.y
        );

        // ── Pillar 5: kinetic impact scaling + owner grace ────────────────────
        // Damage was a flat 26 gated on a hardcoded 5.5-step (~330 px/s) speed,
        // and the owner was *permanently* immune. Now damage and knockback scale
        // with impact speed and weapon mass, the weapon stays lethal only down to
        // the 190 px/s arming threshold, and the owner is protected by a 280ms
        // grace window that ends early on a bounce (so a point-blank yeet never
        // self-damages, but a weapon ricocheting back later can).
        const relSpeedPxS = stepToPxPerSec(
          Math.hypot(
            pk.body.velocity.x - f.body.velocity.x,
            pk.body.velocity.y - f.body.velocity.y
          )
        );
        const impact = computeYeetImpact({
          relSpeedPxS,
          weaponId: pk.weaponId,
          massOverride: pk.throwMass,
        });
        const isOwner = pk.thrownBySlot === f.slot;
        const ownerAllowed = ownerMayBeHit({
          msSinceThrow: pk.thrownAtMs ?? 0,
          hasBounced: Boolean(pk.hasBounced),
        });
        if (
          pk.thrownHotMs > 0 &&
          impact.armed &&
          (!isOwner || ownerAllowed) &&
          dist < (f.isBoss ? 78 : 46)
        ) {
          // ── Pillar 6: parrying a thrown weapon deflects or catches it ───────
          // A YEETed weapon previously ignored shields completely — it flew
          // straight through a raised AEGIS and connected anyway. Inside the
          // perfect-parry window the defender now either catches it (Fire/Interact
          // pressed) or deflects it straight back at its owner.
          const yeetParry = resolveYeetParry({
            parrying: f.shieldActive && f.shieldStartupMs > 0,
            fireOrInteractPressed: f.fireOrInteractLatch,
            threatActive: impact.armed,
          });
          if (yeetParry === 'catch' && !isOwner) {
            // Caught clean: the throw is disarmed and parked as an inert pickup
            // at the catcher's feet, ready to be picked up and used.
            pk.thrownHotMs = 0;
            pk.hasBounced = true;
            this.scene.matter.body.setVelocity(pk.body, { x: 0, y: 0 });
            this.scene.matter.body.setAngularVelocity(pk.body, 0);
            this.scene.matter.body.setPosition(pk.body, {
              x: f.x + (f.aimX >= 0 ? 26 : -26),
              y: f.y + 18,
            });
            f.addOverdrive(14);
            f.shieldStartupMs = 0;
            this.onHitstop?.(PARRY_HITSTOP_MS);
            this.juice.parryGlareFlash(f.x, f.y, 0xffd32a);
            this.juice.impactBurst(f.x, f.y, 0xffd32a, 12);
            this.juice.comicPopup(f.x, f.y - 40, 'CAUGHT!!', '#ffd32a', 26);
            sound.playUnlock();
            break;
          }
          if (yeetParry === 'deflect' && !isOwner) {
            const thrown = fighters.find((x) => x.slot === pk.thrownBySlot);
            const back = deflectThrownWeapon({
              vx: pk.body.velocity.x,
              vy: pk.body.velocity.y,
              ownerX: thrown?.x ?? pk.body.position.x - pk.body.velocity.x * 10,
              ownerY: thrown?.y ?? pk.body.position.y - pk.body.velocity.y * 10,
              weaponX: pk.body.position.x,
              weaponY: pk.body.position.y,
            });
            // Ownership flips, so the counter-throw can now hit whoever threw it.
            pk.thrownBySlot = f.slot;
            pk.thrownHotMs = 950;
            pk.hasBounced = true;
            pk.thrownAtMs = 0;
            this.scene.matter.body.setVelocity(pk.body, {
              x: safeClamp(back.vx, -36, 36),
              y: safeClamp(back.vy, -36, 36),
            });
            f.shieldStartupMs = 0;
            f.addOverdrive(9);
            this.onHitstop?.(PARRY_HITSTOP_MS);
            this.juice.parryGlareFlash(f.x, f.y, 0x00f5d4);
            this.juice.impactBurst(f.x, f.y, 0x00f5d4, 11);
            this.juice.comicPopup(f.x, f.y - 40, 'DEFLECTED!!', '#00f5d4', 26);
            sound.playClash();
            break;
          }

          const attacker =
            fighters.find((x) => x.slot === pk.thrownBySlot) ?? null;
          if (!attacker || attacker.team !== f.team || isOwner) {
            sound.playBonk();
            const died = f.takeHit({
              damage: impact.damage,
              knockX: safeClamp(pk.body.velocity.x * 1.25, -34, 34),
              knockY: safeClamp(pk.body.velocity.y * 0.9 - 5, -34, 34),
              attacker: isOwner ? null : attacker,
              comicWord: impact.kineticSmash ? 'KINETIC SMASH!!' : 'BONK!!',
              spinTorque: 0.42,
            });
            this.onHitstop?.(30);
            pk.thrownHotMs = 0;
            this.scene.matter.body.setVelocity(pk.body, {
              x: -pk.body.velocity.x * 0.4,
              y: -6,
            });
            if (died) onEliminateCheck(f, isOwner ? null : attacker, 'YEETED!!');
            break;
          }
        }

        if (
          pk.thrownHotMs <= 0 &&
          !f.isBoss &&
          dist < 56 &&
          (!f.weaponId || f.weaponCharge < 20 || f.shieldActive)
        ) {
          f.equipWeapon(pk.weaponId);
          consumed = true;
          break;
        }
      }

      if (
        consumed ||
        pk.ttlMs <= 0 ||
        (arena.hazardY !== null && pk.body.position.y > arena.hazardY + 70)
      ) {
        pk.removed = true;
        this.scene.matter.world.remove(pk.body);
        pk.dropShadowImg?.destroy();
        pk.container.destroy(true);
        this.pickups.splice(i, 1);
      }
    }

    // -----------------------------------------------------------------------
    // 2. Projectile-vs-Projectile Mid-Air Clash ("CLANG!!")
    // -----------------------------------------------------------------------
    for (let i = 0; i < this.projectiles.length; i++) {
      const a = this.projectiles[i];
      if (!a || a.kind === 'pellet' || a.kind === 'harpoon') continue;
      for (let j = i + 1; j < this.projectiles.length; j++) {
        const b = this.projectiles[j];
        if (
          !b ||
          b.kind === 'pellet' ||
          b.kind === 'harpoon' ||
          a.owner.team === b.owner.team
        ) {
          continue;
        }
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d > 0.1 && d <= a.radius + b.radius + 6) {
          const nx = (a.x - b.x) / d;
          const ny = (a.y - b.y) / d;
          const spdA = Math.hypot(a.vx, a.vy);
          const spdB = Math.hypot(b.vx, b.vy);
          a.vx = nx * Math.max(18, spdA);
          a.vy = ny * Math.max(18, spdA);
          b.vx = -nx * Math.max(18, spdB);
          b.vy = -ny * Math.max(18, spdB);
          sound.playShieldBlock();
          this.juice.impactBurst(
            (a.x + b.x) * 0.5,
            (a.y + b.y) * 0.5,
            0xffd32a,
            6
          );
          this.juice.comicPopup(
            (a.x + b.x) * 0.5,
            (a.y + b.y) * 0.5 - 16,
            'CLANG!!',
            '#ffd32a',
            20
          );
        }
      }
    }

    // -----------------------------------------------------------------------
    // 3. Update Projectiles + Orbital Slingshots + Harpoons + Prism Lasers!
    // -----------------------------------------------------------------------
    const spawnedDaughters: Projectile[] = [];

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!p) continue;
      p.ageMs += safeDt;
      p.portalCooldownMs = Math.max(0, p.portalCooldownMs - safeDt);
      p.trailTickMs -= safeDt;

      // ── Pillar 4: the spinning drill cone shreds incoming light ballistics ───
      // A live bore deflects rounds arriving inside its front ±35° cone, at a
      // small torque cost per deflect. Heavy arcing munitions (rockets, mortars,
      // grenades, pianos, meteors) are explicitly NOT deflectable — they punch
      // straight through, so the drill is a bullet answer and not an answer to
      // everything.
      if (this.activeDrills.length > 0) {
        for (const d of this.activeDrills) {
          const df = fighters.find((x) => x.slot === d.slot);
          if (!df || !df.alive) continue;
          if (df.team === p.owner.team) continue;
          const tipX = df.x + d.aimX * 56;
          const tipY = df.y + d.aimY * 56;
          if (Math.hypot(p.x - tipX, p.y - tipY) > 62) continue;
          const defl = drillDeflectsProjectile({
            aimX: d.aimX,
            aimY: d.aimY,
            projVx: p.vx,
            projVy: p.vy,
            isLightBallistic: LIGHT_BALLISTIC_KINDS.has(p.kind),
            torque: df.weaponCharge,
          });
          if (!defl.deflect) continue;
          df.weaponCharge = Math.max(0, df.weaponCharge - defl.torqueCost);
          // Shred the round: send it back along the mirror of the cone axis.
          const refl = reflectProjectile({
            vx: p.vx,
            vy: p.vy,
            normalX: d.aimX,
            normalY: d.aimY,
            biasTowardAttacker: true,
            attackerX: p.owner.x,
            attackerY: p.owner.y,
            reflectX: p.x,
            reflectY: p.y,
          });
          p.owner = df;
          p.vx = safeClamp(refl.vx, -36, 36);
          p.vy = safeClamp(refl.vy, -36, 36);
          p.damage = Math.max(1, Math.round(p.damage * 0.6));
          p.ageMs = 0;
          p.hitSlots = [];
          this.juice.impactBurst(p.x, p.y, 0xfeca57, 7);
          this.juice.comicPopup(p.x, p.y - 20, 'SHRED!', '#feca57', 17);
          sound.playClash();
          break;
        }
      }

      // Magnetized fighters bend enemy bullets toward themselves!
      for (const mf of fighters) {
        if (
          !mf.alive ||
          mf.magnetizedMs <= 0 ||
          mf.team === p.owner.team ||
          p.kind === 'harpoon'
        ) {
          continue;
        }
        const dx = mf.x - p.x;
        const dy = mf.y - p.y;
        const d = Math.hypot(dx, dy);
        if (d > 16 && d < 320) {
          const homing = (1 - d / 320) * 1.15;
          p.vx = safeClamp(p.vx + (dx / d) * homing * dtStep, -36, 36);
          p.vy = safeClamp(p.vy + (dy / d) * homing * dtStep, -36, 36);
        }
      }

      // Gravitational lensing & orbital bullet bending around EVERY active Black Hole / Quasar!
      for (const v of this.vortices) {
        const dx = v.x - p.x;
        const dy = v.y - p.y;
        const dist = Math.hypot(dx, dy);
        const pullRadius = v.isQuasar ? 440 : 340;
        if (dist > 18 && dist < pullRadius) {
          const nx = dx / dist;
          const ny = dy / dist;
          const tx = -ny;
          const ty = nx;
          const strength = (v.isQuasar ? 2.6 : 1.75) * (1 - dist / pullRadius);
          p.vx = safeClamp(
            p.vx + (nx * 1.15 + tx * 0.68) * strength * dtStep,
            -36,
            36
          );
          p.vy = safeClamp(
            p.vy + (ny * 1.15 + ty * 0.68) * strength * dtStep,
            -36,
            36
          );
          if (!p.slingshotBoosted) {
            p.slingshotBoosted = true;
            p.damage = Math.round(p.damage * 1.35);
            p.knockback *= 1.25;
            p.maxAgeMs += 450;
          }
          if (p.trailTickMs <= 0) {
            p.trailTickMs = 45;
            this.juice.plasmaTrail(
              p.x,
              p.y,
              p.vx,
              p.vy,
              v.isQuasar ? 0xffd32a : 0xa55eea
            );
          }
        } else if (
          dist <= 18 &&
          p.kind !== 'portal_shot' &&
          p.kind !== 'harpoon'
        ) {
          v.absorbedCount = Math.min(12, v.absorbedCount + 1);
          p.ageMs = p.maxAgeMs + 1;
        }
      }

      // Smart Proportional-Navigation Homing & Aerodynamic Seeker Guidance!
      if (p.homingTurnRate && p.homingTurnRate > 0 && !p.latchedVictim) {
        const curSpd = Math.hypot(p.vx, p.vy);
        if (curSpd > 2) {
          const curAng = Math.atan2(p.vy, p.vx);
          const target = WeaponSystem.findLockOnTarget(
            p.owner,
            p.x,
            p.y,
            p.vx / curSpd,
            p.vy / curSpd,
            fighters,
            p.homingConeRad ?? 0.85,
            p.kind === 'micro_missile' ? 860 : 720
          );
          if (target) {
            // Lead moving targets slightly for realistic proportional navigation!
            const tLead = Math.min(8, Math.hypot(target.x - p.x, target.y - p.y) / Math.max(12, curSpd) * 0.35);
            const aimTx = target.x + (target.body?.velocity.x ?? 0) * tLead;
            const aimTy = target.y + (target.body?.velocity.y ?? 0) * tLead;
            const desiredAng = Math.atan2(aimTy - p.y, aimTx - p.x);
            const nextAng = Phaser.Math.Angle.RotateTo(
              curAng,
              desiredAng,
              p.homingTurnRate * (safeDt / 1000)
            );
            const nextSpd =
              p.kind === 'micro_missile'
                ? Math.min(25.5, curSpd + 0.38 * dtStep)
                : curSpd;
            p.vx = Math.cos(nextAng) * nextSpd;
            p.vy = Math.sin(nextAng) * nextSpd;
            p.sprite.setRotation(nextAng);
          } else if (p.kind === 'micro_missile') {
            const nextSpd = Math.min(24.5, curSpd + 0.28 * dtStep);
            p.vx = Math.cos(curAng) * nextSpd;
            p.vy = Math.sin(curAng) * nextSpd;
          }
        }
      }

      if (p.kind === 'micro_missile' && p.trailTickMs <= 0) {
        p.trailTickMs = 42;
        this.juice.knockbackSmoke(p.x - p.vx * 0.45, p.y - p.vy * 0.45, 0xe2e8f0);
      } else if (
        (p.kind === 'smart_dart' ||
          p.kind === 'katana_wave' ||
          p.kind === 'astral_bolt') &&
        p.trailTickMs <= 0
      ) {
        p.trailTickMs = 44;
        this.juice.plasmaTrail(
          p.x,
          p.y,
          p.vx,
          p.vy,
          p.kind === 'smart_dart'
            ? 0x2ed573
            : p.kind === 'astral_bolt'
            ? 0xd980fa
            : 0x70e1f5
        );
      }

      if (p.kind === 'banana_lob') {
        p.vy = safeClamp(p.vy + 0.44 * dtStep, -34, 34);
        p.sprite.rotation += 0.25 * dtStep;
      } else if (p.kind === 'shuriken') {
        p.sprite.rotation += 0.52 * dtStep;
        if (p.ageMs > 340 && p.owner.alive) {
          const ax = (p.owner.x - p.x) * 0.003;
          const ay = (p.owner.y - p.y) * 0.003;
          p.vx = safeClamp(p.vx + ax * dtStep * 16, -28, 28);
          p.vy = safeClamp(p.vy + ay * dtStep * 16, -28, 28);
          // Boomerang catch! Regain ammo when catching your own returning shuriken!
          if (
            p.ageMs > 460 &&
            Math.hypot(p.owner.x - p.x, p.owner.y - p.y) < 42
          ) {
            if (p.owner.weaponId === 'shuriken') {
              p.owner.weaponCharge = Math.min(
                p.owner.maxWeaponCharge,
                p.owner.weaponCharge + 12
              );
            }
            sound.playPickup();
            this.juice.comicPopup(
              p.owner.x,
              p.owner.y - 30,
              'CAUGHT!!',
              '#dfe4ea',
              19
            );
            this.destroyProjectileVisuals(p);
            this.projectiles.splice(i, 1);
            continue;
          }
        }
      } else if (p.kind === 'magnet_orb') {
        p.sprite.rotation += 0.35 * dtStep;
      } else if (p.kind === 'razor_card') {
        p.vy = safeClamp(p.vy + 0.032 * dtStep, -34, 34);
        p.sprite.rotation += 0.42 * dtStep;
      } else if (p.kind === 'astral_bolt') {
        p.sprite.rotation += 0.28 * dtStep;
      } else if (p.kind === 'buzzsaw') {
        p.vy = safeClamp(p.vy + 0.19 * dtStep, -34, 34);
        p.sprite.rotation += 0.72 * dtStep;
        arena.severChainNear(p.x, p.y, 28);
      } else if (p.kind === 'pellet') {
        // Realistic supersonic aerodynamic drag + slight ballistic gravity drop on copper-jacketed slugs!
        const drag = Math.pow(0.994, dtStep);
        p.vx *= drag;
        p.vy = safeClamp(p.vy * drag + 0.055 * dtStep, -36, 36);
      } else if (p.kind === 'fireball') {
        p.vy = safeClamp(p.vy + 0.22 * dtStep, -30, 30);
        p.sprite.setRotation(Math.atan2(p.vy, p.vx));
      } else if (p.kind === 'mortar_shell' || p.kind === 'cryo_grenade') {
        p.vy = safeClamp(p.vy + 0.42 * dtStep, -34, 34);
        p.sprite.setRotation(Math.atan2(p.vy, p.vx));
        if (p.trailTickMs <= 0) {
          p.trailTickMs = 52;
          this.juice.knockbackSmoke(
            p.x - p.vx * 0.4,
            p.y - p.vy * 0.4,
            p.kind === 'cryo_grenade' ? 0x74f2ff : 0xcbd5e1
          );
        }
      } else if (p.kind === 'gale_glaive') {
        p.sprite.rotation += 0.62 * dtStep;
        arena.severChainNear(p.x, p.y, 30);
        if (p.ageMs > 310 && p.owner.alive) {
          const ax = (p.owner.x - p.x) * 0.0034;
          const ay = (p.owner.y - p.y) * 0.0034;
          p.vx = safeClamp(p.vx + ax * dtStep * 16, -29, 29);
          p.vy = safeClamp(p.vy + ay * dtStep * 16, -29, 29);
          if (p.ageMs > 440 && Math.hypot(p.owner.x - p.x, p.owner.y - p.y) < 44) {
            if (p.owner.weaponId === 'boomerang_blade') {
              p.owner.weaponCharge = Math.min(p.owner.maxWeaponCharge, p.owner.weaponCharge + 14);
            }
            this.destroyProjectileVisuals(p);
            this.projectiles.splice(i, 1);
            continue;
          }
        }
      } else if (p.kind === 'shock_orb') {
        p.sprite.rotation += 0.18 * dtStep;
      } else if (p.kind === 'jet_piano') {
        // Full 360° Rocket-Propelled Grand Piano flight vector along exact aimAngle!
        const pAng = Math.atan2(p.vy, p.vx);
        p.sprite.setFlipY(p.vx < 0).setRotation(pAng);
        arena.severChainNear(p.x, p.y, 38);
        if (p.trailTickMs <= 0) {
          p.trailTickMs = 34;
          const pSpd = Math.hypot(p.vx, p.vy) || 1;
          const ux = p.vx / pSpd;
          const uy = p.vy / pSpd;
          const tailX = p.x - ux * 42;
          const tailY = p.y - uy * 42;
          this.juice.plasmaTrail(tailX, tailY, -p.vx * 0.32, -p.vy * 0.32, 0xff9f1a);
        }
      } else if (p.kind === 'solar_meteor') {
        p.sprite.rotation += 0.22 * dtStep;
        if (p.glowSprite) {
          p.glowSprite
            .setScale(2.35 + Math.sin(p.ageMs * 0.025) * 0.35)
            .setAlpha(0.84 + Math.sin(p.ageMs * 0.035) * 0.14);
        }
        p.coronaTickMs = (p.coronaTickMs ?? 0) - safeDt;
        if (p.coronaTickMs <= 0) {
          p.coronaTickMs = 175;
          // Scorching Solar Corona Radiation Burn while descending through the air!
          for (const ef of fighters) {
            if (!ef.alive || ef.team === p.owner.team) continue;
            if (ef.intersectsCircleGeometric(p.x, p.y, 102)) {
              const died = ef.takeHit({
                damage: 16,
                knockX: Math.sign(ef.x - p.x || 1) * 9,
                knockY: -5,
                attacker: p.owner,
                comicWord: 'SOLAR SEAR!',
                sourceLabel: 'SOLAR FLARE SCEPTER',
                sourceIconKey: 'weapon_meteor_staff',
                hitPointX: p.x,
                hitPointY: p.y,
              });
              this.juice.impactBurst(ef.x, ef.y, 0xffbe0b, 6);
              if (died) onEliminateCheck(ef, p.owner, 'SOLAR FLARE KO!!');
            }
          }
        }
      } else if (p.kind === 'rocket') {
        if (p.latchedVictim) {
          // STICKY ACME ROCKET!! Carries victim wildly sky-high with roaring thruster plumes, then BOOMS!
          p.latchedFuseMs = (p.latchedFuseMs ?? 600) - safeDt;
          if (!p.latchedVictim.alive || p.latchedFuseMs <= 0) {
            const ex = p.latchedVictim.alive ? p.latchedVictim.x : p.x;
            const ey = p.latchedVictim.alive ? p.latchedVictim.y : p.y;
            const rOwner = p.owner;
            this.destroyProjectileVisuals(p);
            this.projectiles.splice(i, 1);
            this.triggerExplosion(
              ex,
              ey,
              175,
              WEAPONS.rocket.damage,
              rOwner,
              fighters,
              arena,
              onEliminateCheck
            );
            continue;
          }
          const lv = p.latchedVictim;
          this.scene.matter.body.setVelocity(lv.body, {
            x: safeClamp(
              lv.body.velocity.x + Math.sin(p.ageMs * 0.03) * 1.4,
              -28,
              28
            ),
            y: safeClamp(lv.body.velocity.y - 1.95 * dtStep, -32, 20),
          });
          this.scene.matter.body.setAngularVelocity(lv.body, 0.38);
          p.x = lv.x;
          p.y = lv.y + 18;
          p.sprite.setPosition(p.x, p.y).setRotation(-Math.PI / 2);
          if (p.thrusterSprite) {
            const tf: 0 | 1 = ((Math.floor(p.ageMs / 50) & 1) as 0 | 1);
            if (p.animFrame !== tf) {
              p.animFrame = tf;
              p.thrusterSprite.setTexture(`fx_thruster_${tf}`);
            }
            p.thrusterSprite
              .setPosition(p.x, p.y + 24)
              .setRotation(-Math.PI / 2);
          }
          if (p.trailTickMs <= 0) {
            p.trailTickMs = 32;
            this.juice.knockbackSmoke(p.x, p.y + 14, 0xff9f43);
            this.juice.plasmaTrail(p.x, p.y + 10, 0, -18, 0xff3f34);
          }
          continue;
        } else {
          // Real Solid-Fuel Rocket Booster Acceleration (ramps smoothly from 15.5 up to 29.0)!
          const rSpd = Math.hypot(p.vx, p.vy) || 1;
          if (rSpd < 29) {
            const nextSpd = Math.min(29, rSpd + 0.58 * dtStep);
            p.vx = (p.vx / rSpd) * nextSpd;
            p.vy = (p.vy / rSpd) * nextSpd;
          }
          if (p.trailTickMs <= 0) {
            p.trailTickMs = 34;
            this.juice.knockbackSmoke(
              p.x - p.vx * 0.55,
              p.y - p.vy * 0.55,
              0xff9f43
            );
          }
        }
      }

      // Stage Tactical Flow Zones (Lava Updrafts, Ocean Geysers, Sakura Slipstreams) curve physical shots!
      if (
        p.kind === 'banana_lob' ||
        p.kind === 'ice_bolt' ||
        p.kind === 'pellet' ||
        p.kind === 'shuriken' ||
        p.kind === 'fireball' ||
        p.kind === 'gale_glaive'
      ) {
        const flow = arena.getFlowForceAt(p.x, p.y, time);
        if (flow.fx !== 0 || flow.fy !== 0) {
          p.vx += flow.fx * 920 * dtStep;
          p.vy += flow.fy * 920 * dtStep;
        }
      }

      // Swept Continuous Collision Detection (CCD) Sub-Stepping (<= 6.5px per substep)
      // Prevents fast lasers/pellets/rockets from tunneling through 22-26px platforms
      // AND prevents multi-bounce lasers from stepping deep inside thin planks!
      const frameStartX = p.x;
      const frameStartY = p.y;
      const totalDx = p.vx * dtStep;
      const totalDy = p.vy * dtStep;
      const stepDist = Math.hypot(totalDx, totalDy);
      const ccdSteps = Math.min(8, Math.max(1, Math.ceil(stepDist / 6.5)));
      const subDx = totalDx / ccdSteps;
      const subDy = totalDy / ccdSteps;
      let hitSolid = false;
      let hitPropBody: MatterJS.BodyType | null = null;
      let preHitX = p.x;
      let preHitY = p.y;

      for (let cs = 0; cs < ccdSteps; cs++) {
        preHitX = p.x;
        preHitY = p.y;
        p.x += subDx;
        p.y += subDy;

        // Solar Flare Sun phases cleanly past upper catwalks until reaching target altitude!
        if (
          p.kind === 'solar_meteor' &&
          p.phaseUntilY !== undefined &&
          p.y < p.phaseUntilY &&
          p.x > arena.bounds.minX + 125 &&
          p.x < arena.bounds.maxX - 125 &&
          (!arena.enclosed || p.y > arena.bounds.minY + 125)
        ) {
          continue;
        }

        // Fast AABB pre-check avoids 90%+ of Matter broadphase scans in open air!
        let nearPendulum = false;
        for (let pi = 0; pi < arena.pendulums.length; pi++) {
          const pb = arena.pendulums[pi].ballBody;
          if (Math.abs(p.x - pb.position.x) < 42 && Math.abs(p.y - pb.position.y) < 42) {
            nearPendulum = true;
            break;
          }
        }
        if (!arena.isSolidAt(p.x, p.y, false) && !nearPendulum) {
          continue;
        }

        const hitBodies = this.scene.matter.intersectPoint(
          p.x,
          p.y
        ) as MatterJS.BodyType[];
        for (const hb of hitBodies) {
          if (hb.label === 'prop_crate' || hb.label === 'prop_barrel') {
            if (p.kind !== 'harpoon') {
              arena.damageAtRadius(p.x, p.y, p.radius + 14, p.damage);
            }
            if (
              (p.kind === 'buzzsaw' && hb.label === 'prop_crate') ||
              p.kind === 'jet_piano' ||
              p.kind === 'solar_meteor'
            ) {
              this.juice.impactBurst(
                p.x,
                p.y,
                p.kind === 'jet_piano' || p.kind === 'solar_meteor' ? 0xffd32a : 0xff2e93,
                5
              );
              continue;
            }
            hitSolid = true;
            hitPropBody = hb;
            break;
          }
          if (
            hb.isStatic ||
            hb.label === 'seesaw_plank' ||
            hb.label === 'wrecking_ball'
          ) {
            hitSolid = true;
            break;
          }
        }
        if (hitSolid) break;
      }

      if (
        !Number.isFinite(p.x) ||
        !Number.isFinite(p.y) ||
        p.x < arena.bounds.minX - 300 ||
        p.x > arena.bounds.maxX + 300 ||
        p.y < arena.bounds.minY - 300 ||
        p.y > arena.bounds.maxY + 300
      ) {
        this.destroyProjectileVisuals(p);
        this.projectiles.splice(i, 1);
        continue;
      }

      p.sprite.setPosition(p.x, p.y);
      if (p.glowSprite) {
        p.glowSprite.setPosition(p.x, p.y);
      }
      const flightAng = Math.atan2(p.vy, p.vx);
      if (
        p.kind === 'laser' ||
        p.kind === 'pellet' ||
        p.kind === 'harpoon' ||
        p.kind === 'ice_bolt' ||
        p.kind === 'rocket' ||
        p.kind === 'portal_shot'
      ) {
        p.sprite.setRotation(flightAng);
      }

      // Crisp Launch Squash-and-Stretch (0..90ms) + Live 55ms 2-Frame Flipbooks + Afterburners!
      const bScale = p.baseScale ?? HD_SCALE;
      if (
        p.ageMs < 90 &&
        (p.kind === 'laser' ||
          p.kind === 'pellet' ||
          p.kind === 'ice_bolt' ||
          p.kind === 'fireball' ||
          p.kind === 'portal_shot' ||
          p.kind === 'harpoon')
      ) {
        const stretch = 1 + (1 - p.ageMs / 90) * 0.34;
        const squash = 1 - (1 - p.ageMs / 90) * 0.18;
        p.sprite.setScale(bScale * stretch, bScale * squash);
      } else if (p.kind !== 'jet_piano') {
        p.sprite.setScale(bScale);
      }

      const flipBit: 0 | 1 = (Math.floor(p.ageMs / 55) & 1) as 0 | 1;
      if (p.animFrame !== flipBit) {
        p.animFrame = flipBit;
        if (p.kind === 'laser' && this.scene.textures.exists('fx_laser_bolt_1')) {
          p.sprite.setTexture(flipBit === 0 ? 'fx_laser_bolt' : 'fx_laser_bolt_1');
        } else if (p.kind === 'fireball' && this.scene.textures.exists('fx_fireball_1')) {
          p.sprite.setTexture(flipBit === 0 ? 'fx_fireball' : 'fx_fireball_1');
        } else if (p.kind === 'shock_orb' && this.scene.textures.exists('fx_shock_orb_1')) {
          p.sprite.setTexture(flipBit === 0 ? 'fx_shock_orb' : 'fx_shock_orb_1');
        }
        if (p.thrusterSprite && this.scene.textures.exists('fx_thruster_1')) {
          p.thrusterSprite.setTexture(`fx_thruster_${flipBit}`);
        }
      }

      if (p.thrusterSprite) {
        const tailDist = p.kind === 'jet_piano' ? 40 : 28;
        p.thrusterSprite
          .setPosition(
            p.x - Math.cos(flightAng) * tailDist,
            p.y - Math.sin(flightAng) * tailDist
          )
          .setRotation(flightAng);
      }

      // Stationary Aerodynamic Wake-Ribbon Segments on High-Speed Projectiles & Solar Meteor!
      if (
        p.trailTickMs <= 0 &&
        (p.kind === 'laser' ||
          p.kind === 'pellet' ||
          p.kind === 'ice_bolt' ||
          p.kind === 'fireball' ||
          p.kind === 'solar_meteor' ||
          p.kind === 'katana_wave' ||
          p.kind === 'smart_dart' ||
          p.kind === 'vulcan_slug' ||
          p.kind === 'astral_bolt')
      ) {
        p.trailTickMs = p.kind === 'solar_meteor' ? 24 : 36;
        const tCol =
          p.kind === 'solar_meteor'
            ? 0xff9f1a
            : p.kind === 'laser' || p.kind === 'smart_dart'
              ? 0x00d8ff
              : p.kind === 'pellet' || p.kind === 'vulcan_slug'
                ? 0xffd32a
                : p.kind === 'ice_bolt'
                  ? 0x74f2ff
                  : p.kind === 'katana_wave'
                    ? 0xff4757
                    : p.kind === 'astral_bolt'
                      ? 0xc084fc
                      : 0xff6348;
        this.juice.spawnRibbonSegment(
          frameStartX,
          frameStartY,
          p.x,
          p.y,
          tCol,
          p.kind === 'solar_meteor' ? 1.85 : p.kind === 'katana_wave' ? 1.25 : 0.78
        );
      }

      // Live tensioned Grapple Harpoon cable between owner & harpoon head!
      if (p.cableLine) {
        if (!p.owner.alive) {
          p.ageMs = p.maxAgeMs + 1;
        } else {
          const ox = p.owner.x;
          const oy = p.owner.y;
          const cdx = p.x - ox;
          const cdy = p.y - oy;
          const clen = Math.hypot(cdx, cdy);
          p.cableLine.setPosition((ox + p.x) * 0.5, (oy + p.y) * 0.5);
          p.cableLine.setDisplaySize(Math.max(4, clen), 3.5);
          p.cableLine.setRotation(Math.atan2(cdy, cdx));
        }
      }

      // Safe Cooldown-Guarded Portal Warp
      if (
        this.bluePortal &&
        this.orangePortal &&
        p.portalCooldownMs <= 0 &&
        p.kind !== 'harpoon'
      ) {
        const vLen = Math.hypot(p.vx, p.vy) || 1;
        const dirX = p.vx / vLen;
        const dirY = p.vy / vLen;
        if (Math.hypot(p.x - this.bluePortal.x, p.y - this.bluePortal.y) < 34) {
          p.portalCooldownMs = 200;
          p.x = this.orangePortal.x + dirX * 48;
          p.y = this.orangePortal.y + dirY * 48;
          sound.playPortalWarp();
        } else if (
          Math.hypot(p.x - this.orangePortal.x, p.y - this.orangePortal.y) < 34
        ) {
          p.portalCooldownMs = 200;
          p.x = this.bluePortal.x + dirX * 48;
          p.y = this.bluePortal.y + dirY * 48;
          sound.playPortalWarp();
        }
      }

      let remove = p.ageMs >= p.maxAgeMs;

      // Pinball Bumper Trick-Shot Ricochet (#168): projectiles & Jet Pianos bounce off bumpers!
      if (!remove && p.kind !== 'harpoon') {
        for (let bi = 0; bi < arena.bumpers.length; bi++) {
          const bmp = arena.bumpers[bi];
          const dxB = p.x - bmp.x;
          const dyB = p.y - bmp.y;
          const distB = Math.hypot(dxB, dyB);
          const minSep = bmp.r + Math.max(8, p.radius * 0.65);
          if (distB > 0.1 && distB <= minSep) {
            const bnx = dxB / distB;
            const bny = dyB / distB;
            const dotB = p.vx * bnx + p.vy * bny;
            if (dotB < 0) {
              const spd = Math.min(34, Math.hypot(p.vx, p.vy) * 1.15);
              const rx = p.vx - 2 * dotB * bnx;
              const ry = p.vy - 2 * dotB * bny;
              const rLen = Math.hypot(rx, ry) || 1;
              p.vx = (rx / rLen) * spd;
              p.vy = (ry / rLen) * spd;
              p.x = bmp.x + bnx * (minSep + 3);
              p.y = bmp.y + bny * (minSep + 3);
              p.sprite.setRotation(Math.atan2(p.vy, p.vx));
              this.juice.impactBurst(p.x, p.y, 0xffd32a, 5);
              sound.playLaser();
            }
            break;
          }
        }
      }

      if (!remove) {

        if (hitSolid) {
          if (p.kind === 'harpoon') {
            if (hitPropBody && p.owner.alive) {
              // Harpoon hooked a Crate or TNT Barrel — YANK IT toward you!!
              const pullAng = Math.atan2(
                p.owner.y - hitPropBody.position.y,
                p.owner.x - hitPropBody.position.x
              );
              this.scene.matter.body.setVelocity(hitPropBody, {
                x: safeClamp(Math.cos(pullAng) * 22, -32, 32),
                y: safeClamp(Math.sin(pullAng) * 20 - 5, -32, 32),
              });
              sound.playHarpoon();
              this.juice.impactBurst(p.x, p.y, 0xff9f43, 7);
              this.juice.comicPopup(p.x, p.y - 24, 'HOOKED!!', '#ff9f43', 22);
            } else if (p.owner.alive) {
              // Harpoon anchored into solid wall/ceiling/wrecking ball — SLINGSHOT ZIP + PENDULUM TETHER!!
              const zipAng = Math.atan2(p.y - p.owner.y, p.x - p.owner.x);
              this.scene.matter.body.setVelocity(p.owner.body, {
                x: safeClamp(Math.cos(zipAng) * 26.5, -34, 34),
                y: safeClamp(Math.sin(zipAng) * 23.5 - 5.5, -34, 34),
              });
              // Attach live unilateral elastic pendulum tether when anchored above/ahead!
              if (p.y < p.owner.y - 20) {
                const initDist = Math.hypot(p.x - p.owner.x, p.y - p.owner.y);
                const tetherLine = this.scene.add
                  .image((p.x + p.owner.x) * 0.5, (p.y + p.owner.y) * 0.5, 'p_pixel')
                  .setTint(0xffbe0b)
                  .setAlpha(0.92)
                  .setDepth(24);
                this.grappleTethers.push({
                  owner: p.owner,
                  anchorX: p.x,
                  anchorY: p.y,
                  ropeLen: Math.max(85, initDist * 0.72),
                  ttlMs: 460,
                  cableLine: tetherLine,
                });
              }
              p.owner.dashInvulnMs = Math.max(p.owner.dashInvulnMs, 240);
              p.owner.rig.triggerSquash(1.38, 0.7, 190);
              sound.playDash();
              this.juice.impactBurst(p.x, p.y, 0xff9f43, 8);
              this.juice.comicPopup(
                p.owner.x,
                p.owner.y - 34,
                'SLINGSHOT!!',
                '#ff9f43',
                24
              );
            }
            remove = true;
          } else if (p.kind === 'portal_shot' && p.portalColor) {
            this.openPortalAt(
              p.portalColor,
              p.x - p.vx * 1.4,
              p.y - p.vy * 1.4
            );
            remove = true;
          } else if (p.kind === 'banana_lob') {
            this.spawnBananaHazard(p.x, p.y - 12);
            remove = true;
          } else if (p.kind === 'jet_piano') {
            sound.playPianoCrash();
            this.juice.shake(0.024, 220);
            this.juice.pianoKeysExplosion(p.x, p.y);
            this.onHitstop?.(40);
            arena.damageAtRadius(p.x, p.y, 132, p.damage * 1.3);
            for (const f of [...fighters]) {
              if (!f.alive || f.team === p.owner.team) continue;
              if (f.intersectsCircleGeometric(p.x, p.y, 118)) {
                f.pancakeSquash(780);
                const died = f.takeHit({
                  damage: Math.round(p.damage * 0.72),
                  knockX: Math.sign(f.x - p.x || p.vx || 1) * 24,
                  knockY: -14,
                  attacker: p.owner,
                  comicWord: 'FORTISSIMO!!',
                  sourceLabel: 'JET GRAND PIANO',
                  sourceIconKey: 'weapon_piano',
                  hitPointX: p.x,
                  hitPointY: p.y,
                });
                if (died) onEliminateCheck(f, p.owner, 'SYMPHONY KO!!');
              }
            }
            remove = true;
          } else if (
            p.kind === 'rocket' ||
            p.kind === 'mortar_shell' ||
            p.kind === 'solar_meteor' ||
            p.kind === 'micro_missile'
          ) {
            // Mortar & Solar Meteor deal massive structural bridge demolition!
            if (p.kind === 'mortar_shell' || p.kind === 'solar_meteor') {
              arena.damageAtRadius(
                p.x,
                p.y,
                p.kind === 'solar_meteor' ? 195 : 130,
                p.damage * 1.45
              );
            } else if (p.kind === 'micro_missile') {
              arena.damageAtRadius(p.x, p.y, 82, p.damage * 0.9);
            }
            this.triggerExplosion(
              p.x,
              p.y,
              p.kind === 'solar_meteor'
                ? 225
                : p.kind === 'mortar_shell'
                  ? 158
                  : p.kind === 'micro_missile'
                    ? 104
                    : 168,
              p.damage,
              p.owner,
              fighters,
              arena,
              onEliminateCheck,
              p.kind === 'solar_meteor' ? 'SOLAR FLARE SCEPTER' : undefined,
              p.kind === 'solar_meteor' ? 'weapon_meteor_staff' : undefined
            );
            remove = true;
          } else if (p.kind === 'cryo_grenade') {
            sound.playGlassCrack();
            this.juice.impactBurst(p.x, p.y, 0x74f2ff, 10);
            arena.applySurfaceZone(p.x, p.y + 8, 195, 'ice');
            for (const f of [...fighters]) {
              if (!f.alive || f.team === p.owner.team) continue;
              if (Math.hypot(f.x - p.x, f.y - p.y) <= 135) {
                const died = f.takeHit({
                  damage: p.damage,
                  knockX: Math.sign(f.x - p.x || 1) * 18,
                  knockY: -12,
                  attacker: p.owner,
                  comicWord: 'FLASH FREEZE!!',
                  sourceLabel: 'GLACIER GRENADE',
                  sourceIconKey: 'weapon_cryo_bomb',
                  hitPointX: p.x,
                  hitPointY: p.y,
                });
                if (f.alive) f.freezeIntoIcePuck(1950);
                if (died) onEliminateCheck(f, p.owner, 'SHATTERED!!');
              }
            }
            remove = true;
          } else if (p.bouncesLeft > 0) {
            if (p.kind === 'fireball') {
              arena.applySurfaceZone(preHitX, preHitY + 8, 115, 'fire');
            } else if (p.kind === 'shock_orb') {
              arena.applySurfaceZone(preHitX, preHitY + 8, 145, 'shock');
            } else if (p.kind === 'ice_bolt') {
              arena.applySurfaceZone(preHitX, preHitY + 8, 110, 'ice');
            }
            // Reflect cleanly from exact pre-penetration CCD contact point (preHitX, preHitY)!
            const { nx, ny } = this.computeSurfaceNormal(
              preHitX,
              preHitY,
              p.vx,
              p.vy
            );
            // ── Pillar 4: energy-losing bounce, and true grazing ricochets ─────
            // The old reflect was a lossless perfect mirror (`v - 2*dot*n`), so a
            // round bounced forever at full speed and every incidence angle
            // behaved identically. Bounces now resolve through the ballistic
            // restitution for the round's class, and a fast round grazing a hard
            // surface within 25 degrees of the plane SKIPS: near-frictionless
            // tangentially, with its energy retained and sparks at the contact.
            const bouncesUsed = p.bouncesUsed ?? 0;
            const ballistics = defaultBallistics(
              BALLISTIC_CLASS[p.kind] ?? 'kinetic'
            );
            const speedPxS = stepToPxPerSec(Math.hypot(p.vx, p.vy));
            // A hazard zone (fire/ice/shock) is not a hard steel surface, so it
            // never produces a skip.
            const surfaceKind: RicochetSurface = arena.getSurfaceAt?.(
              preHitX,
              preHitY
            )
              ? 'hazard'
              : 'steel';
            const grazed = shouldRicochet({
              impactAngleDeg: impactAngleFromPlaneDeg(p.vx, p.vy, nx, ny),
              surface: surfaceKind,
              maxBounces: bouncesUsed + p.bouncesLeft,
              bouncesUsed,
              speedPxS,
            });
            const bounce = resolveBounce({
              vx: stepToPxPerSec(p.vx),
              vy: stepToPxPerSec(p.vy),
              normalX: nx,
              normalY: ny,
              // A grazing skip keeps almost all of its energy; a steep impact
              // loses it per the round's class restitution.
              restitution: grazed
                ? Math.max(ballistics.restitution, 0.86)
                : ballistics.restitution,
              tangentialFriction: grazed ? 0.99 : 0.92,
            });
            p.bouncesLeft--;
            p.bouncesUsed = bouncesUsed + 1;
            p.vx = safeClamp(pxPerSecToStep(bounce.vx), -36, 36);
            p.vy = safeClamp(pxPerSecToStep(bounce.vy), -36, 36);
            if (grazed) {
              this.juice.impactBurst(preHitX, preHitY, 0xffd32a, 5);
              sound.playBonk();
            }
            if (p.kind === 'buzzsaw') {
              // Hecksaw grinds fast horizontally along floors with hot magenta sparks!
              if (ny < -0.5) {
                p.vy = safeClamp(p.vy * 0.55 - 3.2, -24, 24);
                p.vx = safeClamp(Math.sign(p.vx || 1) * Math.max(19, Math.abs(p.vx)), -32, 32);
              }
              this.juice.impactBurst(preHitX, preHitY, 0xff2e93, 5);
            }
            p.x = preHitX + nx * 4.5;
            p.y = preHitY + ny * 4.5;
            sound.playLaser();

            // PRISM SPLIT! First wall ricochet splits a Laser into twin refracted beams!
            if (
              p.kind === 'laser' &&
              !p.prismSplitDone &&
              this.projectiles.length + spawnedDaughters.length <
                MAX_PROJECTILES - 2
            ) {
              p.prismSplitDone = true;
              const refAng = Math.atan2(p.vy, p.vx);
              const splitAng = refAng + 0.24;
              const spd = Math.hypot(p.vx, p.vy);
              p.vx = Math.cos(refAng - 0.14) * spd;
              p.vy = Math.sin(refAng - 0.14) * spd;

              const dSpr = this.scene.add
                .image(p.x, p.y, 'fx_laser_bolt')
                .setScale(0.9 * HD_SCALE)
                .setTint(0xff6bcb)
                .setRotation(splitAng)
                .setDepth(26);
              spawnedDaughters.push({
                kind: 'laser',
                owner: p.owner,
                x: p.x,
                y: p.y,
                vx: Math.cos(splitAng) * spd,
                vy: Math.sin(splitAng) * spd,
                radius: 9,
                damage: Math.round(p.damage * 0.72),
                knockback: p.knockback * 0.85,
                bouncesLeft: Math.min(3, p.bouncesLeft),
                ageMs: 0,
                maxAgeMs: 1300,
                portalCooldownMs: 0,
                slingshotBoosted: p.slingshotBoosted,
                prismSplitDone: true,
                trailTickMs: 0,
                sprite: dSpr,
              });
              this.juice.impactBurst(p.x, p.y, 0xff6bcb, 5);
            }
          } else {
            if (p.kind === 'vulcan_slug' || p.kind === 'katana_wave') {
              arena.damageAtRadius(p.x, p.y, 56, p.damage * 1.25);
            }
            if (p.kind === 'fireball') {
              arena.applySurfaceZone(p.x, p.y + 8, 125, 'fire');
            } else if (p.kind === 'ice_bolt') {
              arena.applySurfaceZone(p.x, p.y + 8, 120, 'ice');
            } else if (p.kind === 'shock_orb') {
              arena.applySurfaceZone(p.x, p.y + 8, 155, 'shock');
            }
            if (p.kind === 'razor_card') {
              // Cause-and-effect: razor steel playing card lodges half-way into stone/timber before fading!
              const stuck = this.scene.add
                .image(p.x, p.y, 'proj_razor_card')
                .setScale((p.baseScale ?? 0.9 * HD_SCALE) * 0.88)
                .setRotation(Math.atan2(p.vy, p.vx))
                .setDepth(18);
              this.scene.tweens.add({
                targets: stuck,
                alpha: 0,
                delay: 520,
                duration: 260,
                onComplete: () => stuck.destroy(),
              });
            }
            this.juice.impactBurst(
              p.x,
              p.y,
              p.kind === 'ice_bolt'
                ? 0x70ffff
                : p.kind === 'fireball'
                ? 0xff6348
                : p.kind === 'razor_card'
                ? 0xffd32a
                : 0x48dbfb,
              4
            );
            remove = true;
          }
        }
      }

      if (!remove) {
        for (const f of [...fighters]) {
          if (!f.alive || f.team === p.owner.team) continue;
          const hitDirect = f.intersectsCircleGeometric(p.x, p.y, p.radius);
          const hitMuzzleSweep =
            !hitDirect &&
            p.ageMs <= dt + 2 &&
            p.owner.alive &&
            f.intersectsCircleGeometric(
              (p.owner.x + p.x) * 0.5,
              (p.owner.y + p.y) * 0.5,
              p.radius
            );
          if (hitDirect || hitMuzzleSweep) {
            if (p.kind === 'jet_piano') {
              sound.playPianoCrash();
              this.juice.shake(0.025, 240);
              this.juice.pianoKeysExplosion(p.x, p.y);
              this.onHitstop?.(45);
              arena.damageAtRadius(p.x, p.y, 128, p.damage);
              f.pancakeSquash(920);
              const died = f.takeHit({
                damage: p.damage,
                knockX: Math.sign(p.vx || 1) * p.knockback,
                knockY: -13,
                attacker: p.owner,
                bypassShield: true,
                comicWord: 'PIANO CRUSH!!',
                sourceLabel: 'JET GRAND PIANO',
                sourceIconKey: 'weapon_piano',
                spinTorque: 0.45 * Math.sign(p.vx || 1),
                hitPointX: p.x,
                hitPointY: p.y,
              });
              if (died) onEliminateCheck(f, p.owner, 'FLAT NOTE!!');
              remove = true;
              break;
            }

            if (p.kind === 'harpoon') {
              // GET OVER HERE!! Distance-calibrated yank pulls enemy right into melee combo range!
              const dxO = p.owner.x - f.x;
              const dyO = p.owner.y - f.y;
              const yankAng = Math.atan2(dyO, dxO);
              const yankMag = safeClamp(Math.hypot(dxO, dyO) * 0.072, 14, 22);
              const died = f.takeHit({
                damage: p.damage,
                knockX: safeClamp(Math.cos(yankAng) * yankMag, -36, 36),
                knockY: safeClamp(Math.sin(yankAng) * (yankMag * 0.85) - 4.5, -36, 36),
                attacker: p.owner,
                bypassShield: true,
                comicWord: 'YANKED!!',
                spinTorque: -0.35 * Math.sign(Math.cos(yankAng) || 1),
              });
              if (died) onEliminateCheck(f, p.owner, 'HARPOONED!!');
              remove = true;
              break;
            }

            if (p.kind === 'rocket' && !p.latchedVictim) {
              // STICKY ACME ROCKET!! Latches onto victim's back, fires skyward thrusters, then BOOMS!
              p.latchedVictim = f;
              p.latchedFuseMs = 640;
              f.stunMs = Math.max(f.stunMs, 660);
              sound.playPianoDropWhistle();
              this.juice.impactBurst(f.x, f.y, 0xff5e00, 8);
              this.juice.comicPopup(f.x, f.y - 36, 'STRAPPED!!', '#ff9f43', 25);
              break;
            }

            if (
              p.kind === 'mortar_shell' ||
              p.kind === 'solar_meteor' ||
              p.kind === 'cryo_grenade' ||
              p.kind === 'micro_missile'
            ) {
              if (p.kind === 'cryo_grenade') {
                arena.applySurfaceZone(f.x, f.y + 24, 195, 'ice');
                const died = f.takeHit({
                  damage: p.damage,
                  knockX: Math.sign(p.vx || 1) * 19,
                  knockY: -13,
                  attacker: p.owner,
                  comicWord: 'FLASH FREEZE!!',
                  sourceLabel: 'GLACIER GRENADE',
                  sourceIconKey: 'weapon_cryo_bomb',
                  hitPointX: p.x,
                  hitPointY: p.y,
                });
                if (f.alive) f.freezeIntoIcePuck(2000);
                if (died) onEliminateCheck(f, p.owner, 'SHATTERED!!');
              } else {
                this.triggerExplosion(
                  p.x,
                  p.y,
                  p.kind === 'solar_meteor'
                    ? 225
                    : p.kind === 'micro_missile'
                      ? 104
                      : 158,
                  p.damage,
                  p.owner,
                  fighters,
                  arena,
                  onEliminateCheck,
                  p.kind === 'solar_meteor' ? 'SOLAR FLARE SCEPTER' : undefined,
                  p.kind === 'solar_meteor' ? 'weapon_meteor_staff' : undefined
                );
              }
              remove = true;
              break;
            }

            if (p.hitSlots && p.hitSlots.includes(f.slot)) {
              continue;
            }

            const spd = Math.hypot(p.vx, p.vy) || 1;
            // Pillar 6: PERFECT PARRY reflection. Parrying a projectile inside the
            // 130ms window (was 190ms) reflects it along the true mirror vector
            // `R = V - 2*dot(V,N)*N` at 1.35x speed, biased slightly back toward
            // the attacker, with the owner flipped and lifetime refreshed. The
            // previous version redirected along the defender's own aim at 1.42x,
            // which discarded the incoming angle entirely.
            if (f.shieldActive && f.shieldStartupMs > 0) {
              f.takeHit({
                damage: p.damage,
                knockX: (p.vx / spd) * p.knockback,
                knockY: (p.vy / spd) * p.knockback,
                attacker: p.owner,
                hitPointX: p.x,
                hitPointY: p.y,
              });
              // Preserve a 55ms multi-shot parry grace window so full Shotgun / 3-Card bursts reflect cleanly!
              f.shieldStartupMs = Math.max(f.shieldStartupMs, 55);
              // Shield normal is the direction the defender faces.
              const refl = reflectProjectile({
                // Projectile velocities are stored in Matter step units here, so
                // the mirror is computed in those units and stays consistent.
                vx: p.vx,
                vy: p.vy,
                normalX: f.aimX,
                normalY: f.aimY,
                biasTowardAttacker: Boolean(p.owner && p.owner.alive),
                attackerX: p.owner?.x,
                attackerY: p.owner?.y,
                reflectX: p.x,
                reflectY: p.y,
              });
              const rLen = Math.hypot(refl.vx, refl.vy) || 1;
              const rx = refl.vx / rLen;
              const ry = refl.vy / rLen;
              const reflSpd = safeClamp(rLen, 16, 36);
              p.owner = f;
              p.vx = rx * reflSpd;
              p.vy = ry * reflSpd;
              p.x = f.x + rx * 42;
              p.y = f.y + ry * 42;
              p.damage = Math.round(p.damage * 1.35);
              // Refreshed lifetime so the counter-shot can actually reach its target.
              p.ageMs = 0;
              p.maxAgeMs = Math.max(p.maxAgeMs, refl.lifetimeMs);
              p.bouncesLeft = Math.max(p.bouncesLeft, 1);
              p.hitSlots = [];
              p.sprite.setTint(0xffd32a).setRotation(Math.atan2(p.vy, p.vx));
              this.juice.comicPopup(
                f.x,
                f.y - 56,
                'PARRY REFLECT!!',
                '#ffd32a',
                22
              );
              break;
            }

            const leverSpin =
              Phaser.Math.Clamp((p.y - f.y) / 30, -1, 1) * 0.36;
            const { label: pLabel, iconKey: pIcon } =
              resolveProjectileAttribution(p.kind);
            const died = f.takeHit({
              damage: p.damage,
              knockX: safeClamp((p.vx / spd) * p.knockback, -36, 36),
              knockY: safeClamp(
                (p.vy / spd) * p.knockback -
                  (p.kind === 'gale_glaive'
                    ? 9.5
                    : p.kind === 'astral_bolt'
                    ? 8.5
                    : 3.5),
                -36,
                36
              ),
              attacker: p.owner,
              sourceLabel: pLabel,
              sourceIconKey: pIcon,
              hitPointX: p.x,
              hitPointY: p.y,
              comicWord: p.slingshotBoosted
                ? 'ORBIT SHOT!!'
                : p.kind === 'smart_dart'
                ? 'LOCKED!!'
                : p.kind === 'vulcan_slug'
                ? 'BRRRT!!'
                : p.kind === 'katana_wave'
                ? 'IAIDO!!'
                : p.kind === 'astral_bolt'
                ? 'STARBOLT!!'
                : p.kind === 'buzzsaw'
                ? 'SHREDDED!!'
                : p.kind === 'ice_bolt'
                ? 'FROST!!'
                : p.kind === 'fireball'
                ? 'SCORCHED!!'
                : p.kind === 'gale_glaive'
                ? 'TEMPEST!!'
                : p.kind === 'shock_orb'
                ? 'JOLTED!!'
                : p.kind === 'magnet_orb'
                ? 'POLARIZED!!'
                : p.kind === 'laser'
                ? 'ZAP!!'
                : p.kind === 'shuriken'
                ? 'SLASH!!'
                : 'BANG!!',
              spinTorque: p.kind === 'buzzsaw' ? 0.52 : leverSpin,
            });
            if (p.piercesLeft && p.piercesLeft > 0) {
              p.piercesLeft--;
              p.hitSlots = p.hitSlots ?? [];
              p.hitSlots.push(f.slot);
              if (died) onEliminateCheck(f, p.owner, 'SEVERED!!');
              continue;
            }
            if (p.kind === 'fireball') {
              arena.applySurfaceZone(f.x, f.y + 24, 115, 'fire');
            } else if (p.kind === 'shock_orb') {
              arena.applySurfaceZone(f.x, f.y + 24, 145, 'shock');
            }
            if (p.kind === 'ice_bolt' && f.alive) {
              f.freezeIntoIcePuck(2200);
            } else if (p.kind === 'magnet_orb' && f.alive) {
              f.magnetize(4400);
            } else if (p.kind === 'banana_lob') {
              f.slipSpinMs = 950;
              sound.playSlip();
            } else if (p.kind === 'portal_shot' && p.portalColor) {
              this.openPortalAt(p.portalColor, p.x, p.y);
            }
            if (died) onEliminateCheck(f, p.owner, 'SNIPED!!');
            remove = true;
            break;
          }
        }
      }

      if (p.kind === 'portal_shot' && p.ageMs >= p.maxAgeMs && p.portalColor) {
        this.openPortalAt(p.portalColor, p.x, p.y);
      }
      if (p.kind === 'banana_lob' && p.ageMs >= p.maxAgeMs && !remove) {
        this.spawnBananaHazard(p.x, p.y);
        remove = true;
      }

      if (remove) {
        this.destroyProjectileVisuals(p);
        this.projectiles.splice(i, 1);
      }
    }

    for (const dp of spawnedDaughters) {
      this.pushProjectile(dp);
    }

    // -----------------------------------------------------------------------
    // 4. Falling Grand Pianos!
    // -----------------------------------------------------------------------
    for (let i = this.pianos.length - 1; i >= 0; i--) {
      const pn = this.pianos[i];
      if (!pn) continue;
      pn.ageMs += safeDt;
      pn.sprite.setPosition(pn.body.position.x, pn.body.position.y);
      pn.sprite.setRotation(pn.body.angle);
      if (pn.shadowImg) {
        const floorY = arena.projectShadowY(pn.body.position.x, Math.max(180, pn.body.position.y));
        if (floorY !== null && pn.body.position.y < floorY) {
          const prox = Phaser.Math.Clamp(1 - (floorY - pn.body.position.y) / 680, 0.15, 1);
          pn.shadowImg
            .setVisible(true)
            .setPosition(pn.body.position.x, floorY - 2)
            .setScale(HD_SCALE * (0.65 + prox * 1.25), HD_SCALE * (0.75 + prox * 0.45))
            .setAlpha(0.35 + prox * 0.58);
        } else {
          pn.shadowImg.setVisible(false);
        }
      }

      if (!pn.smashed) {
        const directCrushedSlots = new Set<number>();
        for (const f of [...fighters]) {
          if (!f.alive) continue;
          if (pn.owner && f.slot === pn.owner.slot && pn.ageMs < 350) continue;
          const dxP = Math.abs(f.x - pn.body.position.x);
          const dyP = Math.abs(f.y - pn.body.position.y);
          if (
            dxP < (f.isBoss ? 108 : 82) &&
            dyP < (f.isBoss ? 104 : 78) &&
            (pn.body.velocity.y > 4 || pn.prevVy > 4)
          ) {
            directCrushedSlots.add(f.slot);
            f.pancakeSquash(950);
            const died = f.takeHit({
              damage: 58,
              knockX: (f.x >= pn.body.position.x ? 1 : -1) * 28,
              knockY: -16,
              attacker: pn.owner,
              bypassShield: true,
              comicWord: 'PIANO CRUSH!!',
              sourceLabel: 'SKY GRAND PIANO',
              sourceIconKey: 'weapon_piano',
              spinTorque: 0.48,
              hitPointX: pn.body.position.x,
              hitPointY: pn.body.position.y,
            });
            if (died) onEliminateCheck(f, pn.owner, 'FLAT NOTE!!');
            pn.smashed = true;
          }
        }

        if ((pn.ageMs > 180 && pn.body.speed < 3.5) || pn.ageMs > 2300) {
          pn.smashed = true;
        }

        if (pn.smashed) {
          const px = pn.body.position.x;
          const py = pn.body.position.y;
          sound.playPianoCrash();
          this.juice.shake(0.025, 250);
          this.juice.pianoKeysExplosion(px, py);
          this.onHitstop?.(45);
          arena.damageAtRadius(px, py, 132, 54);

          for (const f of [...fighters]) {
            if (!f.alive || directCrushedSlots.has(f.slot)) continue;
            const d = Math.hypot(f.x - px, f.y - py);
            if (d < 132) {
              const died = f.takeHit({
                damage: 24,
                knockX: Math.sign(f.x - px || 1) * 22,
                knockY: -15,
                attacker: pn.owner,
                comicWord: 'FORTISSIMO!!',
                sourceLabel: 'PIANO SHOCKWAVE',
                sourceIconKey: 'weapon_piano',
                hitPointX: px,
                hitPointY: py,
              });
              if (died) onEliminateCheck(f, pn.owner, 'SYMPHONY KO!!');
            }
          }

          pn.beamImg.destroy();
          pn.shadowImg?.destroy();
          this.scene.matter.world.remove(pn.body);
          pn.sprite.destroy();
          this.pianos.splice(i, 1);
        } else {
          pn.prevVy = pn.body.velocity.y;
        }
      }
    }

    // Update Active Overhead Grapple Pendulum Swing Tethers (Unilateral Centripetal Rope Physics!)
    for (let i = this.grappleTethers.length - 1; i >= 0; i--) {
      const gt = this.grappleTethers[i];
      gt.ttlMs -= safeDt;
      if (!gt.owner.alive || gt.ttlMs <= 0 || gt.owner.y <= gt.anchorY + 14) {
        gt.cableLine.destroy();
        this.grappleTethers.splice(i, 1);
        continue;
      }
      const dx = gt.anchorX - gt.owner.x;
      const dy = gt.anchorY - gt.owner.y;
      const dist = Math.hypot(dx, dy) || 1;
      gt.ropeLen = Math.max(72, gt.ropeLen - 0.16 * safeDt);
      if (dist > gt.ropeLen) {
        // Unilateral rope constraint: cancel outward radial velocity & apply Hookean centripetal pull!
        const rx = dx / dist;
        const ry = dy / dist;
        const stretch = dist - gt.ropeLen;
        const vx = gt.owner.body.velocity.x;
        const vy = gt.owner.body.velocity.y;
        const outwardVel = -(vx * rx + vy * ry);
        const pull = Math.min(7.5, stretch * 0.085 + Math.max(0, outwardVel) * 0.68);
        this.scene.matter.body.setVelocity(gt.owner.body, {
          x: safeClamp(vx + rx * pull, -34, 34),
          y: safeClamp(vy + ry * pull, -34, 34),
        });
      }
      gt.cableLine.setPosition(
        (gt.owner.x + gt.anchorX) * 0.5,
        (gt.owner.y + gt.anchorY) * 0.5
      );
      gt.cableLine.setDisplaySize(Math.max(4, dist), 3.6);
      gt.cableLine.setRotation(Math.atan2(dy, dx));
    }

    // -----------------------------------------------------------------------
    // 5. Banana Peel Hazards!
    // -----------------------------------------------------------------------
    for (let i = this.bananas.length - 1; i >= 0; i--) {
      const b = this.bananas[i];
      if (!b) continue;
      b.ttlMs -= safeDt;
      b.armedMs = Math.max(0, b.armedMs - safeDt);

      if (!arena.isSolidAt(b.x, b.y + 12, true)) {
        b.vy = Math.min(14, b.vy + 0.48 * dtStep);
        b.y += b.vy * dtStep;
      } else {
        b.vy = 0;
      }
      b.sprite.setPosition(b.x, b.y);

      let triggered = false;
      if (b.armedMs <= 0) {
        for (const f of [...fighters]) {
          if (!f.alive) continue;
          if (Math.hypot(f.x - b.x, f.y - b.y) < (f.isBoss ? 72 : 38)) {
            sound.playSlip();
            f.slipSpinMs = 1150;
            this.scene.matter.body.setVelocity(f.body, {
              x: (f.body.velocity.x >= 0 ? 1 : -1) * 18,
              y: -17.5,
            });
            this.juice.comicPopup(f.x, f.y - 30, 'WHOOPSIE!!', '#ffd32a', 26);
            triggered = true;
            break;
          }
        }
      }

      if (
        triggered ||
        b.ttlMs <= 0 ||
        (arena.hazardY !== null && b.y > arena.hazardY)
      ) {
        b.sprite.destroy();
        this.bananas.splice(i, 1);
      }
    }

    // -----------------------------------------------------------------------
    // 6. Relativistic Black Hole & Quasar Singularities!
    // -----------------------------------------------------------------------
    for (let i = this.vortices.length - 1; i >= 0; i--) {
      const v = this.vortices[i];
      if (!v) continue;
      v.ageMs += safeDt;
      v.portalCooldownMs = Math.max(0, v.portalCooldownMs - safeDt);
      v.vx *= 0.96;
      v.vy *= 0.96;
      v.x = safeClamp(
        v.x + v.vx * dtStep,
        arena.bounds.minX + 60,
        arena.bounds.maxX - 60,
        1300
      );
      v.y = safeClamp(
        v.y + v.vy * dtStep,
        arena.bounds.minY + 60,
        arena.bounds.maxY - 60,
        480
      );

      if (this.bluePortal && this.orangePortal && v.portalCooldownMs <= 0) {
        if (Math.hypot(v.x - this.bluePortal.x, v.y - this.bluePortal.y) < 42) {
          v.portalCooldownMs = 450;
          v.x = this.orangePortal.x;
          v.y = this.orangePortal.y;
          sound.playPortalWarp();
        } else if (
          Math.hypot(v.x - this.orangePortal.x, v.y - this.orangePortal.y) < 42
        ) {
          v.portalCooldownMs = 450;
          v.x = this.bluePortal.x;
          v.y = this.bluePortal.y;
          sound.playPortalWarp();
        }
      }

      const baseScale = (v.isQuasar ? 1.24 : 0.98) * HD_SCALE;
      v.sprite.setPosition(v.x, v.y);
      v.sprite.setRotation(time * (v.isQuasar ? 0.014 : 0.009));
      v.sprite.setScale(baseScale + Math.sin(time * 0.02) * 0.08);

      const pullRange = v.isQuasar ? 440 : 340;
      const forceMult = v.isQuasar ? 1.55 : 1.0;

      for (const prop of [...arena.props]) {
        if (!prop || prop.destroyed) continue;
        const dx = v.x - prop.body.position.x;
        const dy = v.y - prop.body.position.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 18 && dist < pullRange) {
          const nx = dx / dist;
          const ny = dy / dist;
          const fMag = (1 - dist / pullRange) * 0.0075 * forceMult;
          this.scene.matter.body.applyForce(prop.body, prop.body.position, {
            x: safeClamp((nx - ny * 0.35) * fMag, -0.05, 0.05),
            y: safeClamp((ny + nx * 0.35) * fMag, -0.05, 0.05),
          });
        }
      }

      for (const pd of arena.pendulums) {
        const dx = v.x - pd.ballBody.position.x;
        const dy = v.y - pd.ballBody.position.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 20 && dist < pullRange) {
          const fMag = (1 - dist / pullRange) * 0.025 * forceMult;
          this.scene.matter.body.applyForce(
            pd.ballBody,
            pd.ballBody.position,
            {
              x: safeClamp((dx / dist) * fMag, -0.12, 0.12),
              y: safeClamp((dy / dist) * fMag, -0.12, 0.12),
            }
          );
        }
      }

      for (const pn of this.pianos) {
        if (pn.smashed) continue;
        const dx = v.x - pn.body.position.x;
        const dy = v.y - pn.body.position.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 20 && dist < pullRange) {
          this.scene.matter.body.setVelocity(pn.body, {
            x: safeClamp(pn.body.velocity.x + (dx / dist) * 1.4, -28, 28),
            y: safeClamp(pn.body.velocity.y + (dy / dist) * 0.8, -28, 32),
          });
        }
      }

      for (const f of [...fighters]) {
        if (!f.alive || f.slot === v.owner.slot) continue;
        const dx = v.x - f.x;
        const dy = v.y - f.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 18 && dist < pullRange) {
          const nx = dx / dist;
          const ny = dy / dist;
          const pull =
            (1 - dist / pullRange) * 0.0082 * forceMult * f.body.mass;
          this.scene.matter.body.applyForce(f.body, f.body.position, {
            x: safeClamp((nx - ny * 0.28) * pull, -0.18, 0.18),
            y: safeClamp((ny + nx * 0.28) * pull, -0.18, 0.18),
          });
          this.scene.matter.body.setAngularVelocity(
            f.body,
            safeClamp(f.body.angularVelocity + 0.025, -0.65, 0.65)
          );
        }
      }

      if (v.ageMs >= v.durationMs) {
        const vx = v.x;
        const vy = v.y;
        const isQ = v.isQuasar;
        const absorbed = v.absorbedCount;
        const owner = v.owner;

        v.sprite.destroy();
        this.vortices.splice(i, 1);

        this.triggerExplosion(
          vx,
          vy,
          isQ ? 235 : 178,
          isQ ? 62 : WEAPONS.blackhole.damage,
          owner,
          fighters,
          arena,
          onEliminateCheck
        );

        const burstCount = isQ ? 8 : Math.min(6, absorbed);
        for (let b = 0; b < burstCount; b++) {
          const ang = (b / burstCount) * Math.PI * 2;
          const sx = vx + Math.cos(ang) * 28;
          const sy = vy + Math.sin(ang) * 28;
          const spr = this.scene.add
            .image(sx, sy, 'fx_laser_bolt')
            .setScale(HD_SCALE)
            .setRotation(ang)
            .setTint(0xffd32a)
            .setDepth(26);
          this.pushProjectile({
            kind: 'laser',
            owner,
            x: sx,
            y: sy,
            vx: Math.cos(ang) * 23,
            vy: Math.sin(ang) * 23,
            radius: 10,
            damage: 16,
            knockback: 18,
            bouncesLeft: 2,
            ageMs: 0,
            maxAgeMs: 1100,
            portalCooldownMs: 0,
            slingshotBoosted: true,
            prismSplitDone: true,
            trailTickMs: 0,
            sprite: spr,
          });
        }
      }
    }

    // -----------------------------------------------------------------------
    // 7. Linked Portals!
    // -----------------------------------------------------------------------
    [this.bluePortal, this.orangePortal].forEach((pt) => {
      if (!pt) return;
      pt.ttlMs -= safeDt;
      pt.sprite.setScale((1 + Math.sin(time * 0.01) * 0.06) * HD_SCALE);

      if (pt.ttlMs <= 0) {
        pt.sprite.destroy();
        if (pt.color === 'blue') this.bluePortal = null;
        else this.orangePortal = null;
      }
    });

    if (this.bluePortal && this.orangePortal) {
      for (const f of [...fighters]) {
        if (!f.alive || f.portalCooldownMs > 0) continue;
        if (Math.hypot(f.x - this.bluePortal.x, f.y - this.bluePortal.y) < 46) {
          this.teleportFighter(f, this.orangePortal);
        } else if (
          Math.hypot(f.x - this.orangePortal.x, f.y - this.orangePortal.y) < 46
        ) {
          this.teleportFighter(f, this.bluePortal);
        }
      }
    }
  }

  private teleportFighter(f: Fighter, dest: ActivePortal): void {
    f.portalCooldownMs = 680;
    f.stats.portalsUsed++;
    sound.playPortalWarp();
    this.scene.matter.body.setPosition(f.body, {
      x: dest.x,
      y: dest.y,
    });
    this.scene.matter.body.setVelocity(f.body, {
      x: safeClamp(f.body.velocity.x * 1.2, -34, 34),
      y: safeClamp(Math.min(f.body.velocity.y, -7), -34, 34),
    });
    this.juice.impactBurst(dest.x, dest.y, 0x00d2d3, 7);
    this.juice.comicPopup(dest.x, dest.y - 32, 'WARP!!', '#00ffff', 23);
  }

  private spawnBananaHazard(x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    while (this.bananas.length >= MAX_BANANAS) {
      const old = this.bananas.shift()!;
      old.sprite.destroy();
    }
    const sprite = this.scene.add
      .image(x, y, 'prop_banana_peel')
      .setScale(HD_SCALE)
      .setDepth(21);
    this.bananas.push({
      x,
      y,
      vy: 0,
      sprite,
      ttlMs: 14000,
      armedMs: 240,
    });
  }

  clearAll(): void {
    this.pendingTimers.forEach((t) => t.remove(false));
    this.pendingTimers = [];
    this.pendingBeams.forEach((b) => b.destroy());
    this.pendingBeams = [];

    this.pickups.forEach((p) => {
      if (!p.removed) {
        p.removed = true;
        this.scene.matter?.world?.remove(p.body);
        p.dropShadowImg?.destroy();
        p.container.destroy(true);
      }
    });
    this.pickups = [];

    this.projectiles.forEach((p) => this.destroyProjectileVisuals(p));
    this.projectiles = [];

    // Pooled debris and live drill bores must not survive a round reset, or the
    // next round starts with orphaned chips and a phantom spinning tip.
    for (let i = this.debris.length - 1; i >= 0; i--) this.retireDebris(i);
    this.debris = [];
    this.activeDrills = [];

    this.pianos.forEach((p) => {
      this.scene.matter?.world?.remove(p.body);
      p.sprite.destroy();
      p.beamImg.destroy();
      p.shadowImg?.destroy();
    });
    this.pianos = [];

    this.bananas.forEach((b) => b.sprite.destroy());
    this.bananas = [];

    this.vortices.forEach((v) => v.sprite.destroy());
    this.vortices = [];

    this.grappleTethers.forEach((gt) => gt.cableLine.destroy());
    this.grappleTethers = [];

    this.bluePortal?.sprite.destroy();
    this.orangePortal?.sprite.destroy();
    this.bluePortal = null;
    this.orangePortal = null;
  }
}
