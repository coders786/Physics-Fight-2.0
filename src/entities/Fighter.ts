import Phaser from 'phaser';
import { sound } from '../audio/SoundEngine';
import { getAuraSpec, getShapeSpec, WEAPONS } from '../data/catalog';
import {
  getColoredShapeTexture,
  getHandTexture,
  HD_SCALE,
} from '../gfx/ProceduralTextures';
import { JuiceManager } from '../systems/JuiceManager';
import {
  applyDirectionalInfluence,
  computeHitstopMs,
  computeHitstunMs,
  computeWeightScaledKnockback,
  knockbackVector,
  TECH_WINDOW_MS,
} from '../systems/CombatFeel';
import {
  getPhysicsTuning,
  isStunlockCapped,
  PHYSICS_GUARDRAILS,
  resolveConsecutiveHitstun,
  shouldGrantCrushIFrames,
  stepRealVelocityDamping,
} from '../systems/PhysicsTuning';
import {
  pxPerSecToStep,
  SLOP_PX,
  stepToPxPerSec,
} from '../systems/RigidBodyCore';
import {
  beginKoLaunch,
  initialKoState,
  registerKoBounce,
  resolveKoFinish,
  type KoFinish,
  type KoLaunch,
  type KoLaunchState,
} from '../systems/KoLaunch';
import {
  GUARD_BREAK_STAGGER_MS,
  PARRY_HITSTOP_MS,
  PARRY_WINDOW_MS,
  resolveParryMelee,
  resolveShieldBlock,
  shouldAwardGuardReward,
  SHIELD_ENERGY_PER_IMPULSE,
  type ShieldThreat,
} from '../systems/GuardPhysics';
import {
  advanceCoyote,
  advanceJumpBuffer,
  computeWallKickImpulse,
  isWallKickEligible,
  shouldEmitSkidSparks,
  surfaceFrictionFor,
  WALL_KICK_COOLDOWN_MS,
  type SurfaceMaterial,
} from '../systems/GroundPhysics';
import { formatDamagePopup } from '../systems/UiText';
import {
  DamageCauseEvent,
  FighterLoadout,
  FighterMatchStats,
  PlayerInputState,
  ShapeSpec,
  WeaponId,
} from '../types';
import { ExpressiveRig } from './ExpressiveRig';
import { TRAUMA_PERFECT_PARRY } from '../systems/CameraRig';
import {
  CONTACT_SHADOW_FADE_HEIGHT_PX,
  contactShadowFactor,
} from '../gfx/StageDepth';
import type { ArenaId } from '../types';
import { biomeKitForArena } from '../gfx/BiomeKits';
import { cssToHex } from '../systems/UiText';

export class Fighter {
  public readonly slot: number;
  public readonly name: string;
  public readonly team: number;
  public readonly isHuman: boolean;
  public readonly isBoss: boolean;
  public readonly isMinion: boolean;
  public readonly spec: ShapeSpec;
  public loadout: FighterLoadout;

  public body: MatterJS.BodyType;
  public rig: ExpressiveRig;

  // 3-Bar Core System + Overdrive Rage!
  public maxHp: number;
  public hp: number;
  public displayHp: number;
  public maxStamina: number;
  public stamina: number;

  public weaponId: WeaponId | null = null;
  public weaponCharge = 0;
  public maxWeaponCharge = 100;
  public weaponReloadDelayMs = 0;

  public overdriveCharge = 0;
  public overdriveMs = 0;

  // Combat & Physics States
  public alive = true;
  public shieldActive = false;
  public shieldStartupMs = 0;
  public maxShieldHp = 100;
  public shieldHp = 100;
  public shieldRegenDelayMs = 0;
  public shieldBrokenCooldownMs = 0;
  public syrupSlowMs = 0;
  public meleeComboStep = 0;
  public meleeComboResetMs = 0;
  public lastMoveX = 0;
  public lastMoveY = 0;
  public meteorSlamming = false;
  public aimAngle = 0;
  public aimX = 1;
  public aimY = 0;
  public aimClutchActive = false;
  private customPitchHoldMs = 0;
  public stunMs = 0;
  public slipSpinMs = 0;
  public frozenMs = 0;
  public magnetizedMs = 0;
  public pancakedMs = 0;
  public dashInvulnMs = 0;
  public dashHitCooldownMs = 0;
  public dashCooldownMs = 0;
  public attackCooldownMs = 0;
  public portalCooldownMs = 0;
  public wallSlamCooldownMs = 0;
  /**
   * Milliseconds since the tech input was last pressed, or `null` when the buffer
   * has expired. Read by the wall-slam branch in `BattleScene` and fed straight
   * into `resolveSurfaceSlam` as `msSinceTechInput`.
   */
  public techInputAgeMs: number | null = null;
  /**
   * `KO_LAUNCHING` state machine (pillar 9). A lethal blow no longer pops
   * `LAUNCHED!! K.O.!!` in place on the floor: the body is genuinely launched,
   * flies the arena, and the clean K.O. burst only fires once this resolves.
   */
  public koLaunch: KoLaunchState = initialKoState();
  /** Callout held back until the launch resolves. */
  public koReasonWord = 'KO!!';
  /** Previous ragdoll velocity (Matter steps), for ricochet detection. */
  private koPrevVx = 0;
  private koPrevVy = 0;
  /** Guard-broken stagger from being perfectly parried: `canAttack = false`. */
  public guardBrokenMs = 0;
  /**
   * Remaining live window of the current melee swing (pillar 4). Two rival
   * fighters whose swing windows overlap in contact resolve a `CLANG!!` clash
   * instead of both attacks silently trading through each other.
   */
  public meleeSwingMs = 0;
  /** Weapon-tip swing speed in px/s, the momentum term for a clash. */
  public meleeSwingSpeedPxS = 0;
  /** Mass of the swung weapon, the other momentum term. */
  public meleeWeaponMass = 1;
  /** One clash per pair of swings, so a single exchange can't rattle repeatedly. */
  public clashCooldownMs = 0;
  /** Throttles skid-spark emission while braking across a low-grip surface. */
  private skidSparkCooldownMs = 0;
  /**
   * True when Fire/Interact was pressed on the most recent tick. Latched here so
   * `WeaponSystem` can tell a shield *catch* from a plain *deflect* when parrying
   * a thrown weapon, without needing the input state plumbed through (pillar 6).
   */
  public fireOrInteractLatch = false;
  /** Ms since the shield was raised, driving the 130ms perfect-parry window. */
  public shieldRaisedMs = 0;
  public wallSlideNormalX = 0;
  /** Per-wall cooldown for `WALL KICK!`, so one ledge cannot re-trigger endlessly. */
  public wallKickCooldownMs = 0;
  /** Vertical extent of the surface currently being wall-probed, in px. */
  public wallContactHeightPx = 0;
  /** Result of this tick's strict geometric wall-kick eligibility test. */
  public wallKickEligible = false;
  /**
   * Milliseconds of hitstun actually served in the current unbroken chain. Decays
   * whenever a tick passes without stun, so `maxConsecutiveHitstunMs` (900) caps
   * the *chain* rather than the fighter's whole life.
   */
  public hitstunServedMs = 0;
  /** Consecutive stun ticks, used to detect an inescapable lock. */
  public consecutiveStunTicks = 0;
  /**
   * Remaining invulnerability from a wall/hazard pin (pillar 10). A fighter
   * crushed between two solids, or hit repeatedly by a hazard they cannot leave,
   * gets brief i-frames so the pin cannot become an unavoidable damage loop.
   */
  public invulnerableMs = 0;
  /** Hazard/blast hits absorbed inside the current pin window. */
  private hazardHitsInWindow = 0;
  /** Rolling window that `hazardHitsInWindow` counts inside, ms. */
  private hazardWindowMs = 0;
  /** Ms since this fighter last performed a `WALL KICK!` (per-wall cooldown). */
  public wallKickTimerMs = Infinity;
  /** True when something overhead is pinning this fighter down. */
  public overheadContact = false;
  public inWater = false;
  private waterSplashCooldownMs = 0;
  private wallDustTimerMs = 0;
  public lastAttackerSlot: number | null = null;
  public lastDamageCause = '';
  public onDamageTaken?: (ev: DamageCauseEvent) => void;
  /**
   * Emitted on every landed hit so the battle scene can run a real hitstop freeze.
   *
   * Carries the victim, the attacker (when known) and a freeze duration derived
   * from impact energy. This replaces the old write-only `BattleScene.hitstopMs`
   * accumulator, which was fed by a dozen call sites and decayed every frame but
   * never actually gated the simulation, input or rendering.
   */
  public onImpactFreeze?: (
    victim: Fighter,
    attacker: Fighter | null,
    durationMs: number
  ) => void;
  public onIceSurface = false;
  public surfaceHazardCooldownMs = 0;
  public inRestZone = false;
  public scaleMultiplier = 1;
  public hitReactionTimerMs = 0;
  private knockAfterimageTimerMs = 0;

  public stats: FighterMatchStats;

  private static nextDmgEventId = 1;
  private scene: Phaser.Scene;
  private juice: JuiceManager;
  private jumpCount = 0;
  private coyoteMs = 0;
  private sweatTimerMs = 0;
  private smokeTimerMs = 0;
  private smokeColorHex = 0xffffff;
  private heroBeacon: Phaser.GameObjects.Image | null = null;
  private hurtArc: Phaser.GameObjects.Image | null = null;
  private hurtArcTimerMs = 0;
  private rimHalo: Phaser.GameObjects.Image | null = null;
  private contactShadow: Phaser.GameObjects.Image | null = null;
  private pitchHoldMs = 0;
  private jumpBufferMs = 0;
  private variableJumpActive = false;
  private ghostHoldMs = 0;
  private wasGroundedAnim = true;
  private stepDustMs = 0;
  private peakFallVy = 0;
  public prevX = 0;
  public prevY = 0;
  public prevAngle = 0;

  // Zero-Batch-Break SHARED_ATLAS GPU Quad Overhead HUD!
  private hudRoot: Phaser.GameObjects.Container;
  private barBg: Phaser.GameObjects.Image;
  private hpLagBar: Phaser.GameObjects.Image;
  private hpFillBar: Phaser.GameObjects.Image;
  private stamFillBar: Phaser.GameObjects.Image;
  private manaFillBar: Phaser.GameObjects.Image;
  private nameLabel: Phaser.GameObjects.Text;
  /** Pillar 6 — arena this fighter was spawned into (for material-matched dust). */
  private arenaId: ArenaId | null = null;
  /** Memoised biome dust tint; the kit is immutable for the life of a match. */
  private cachedDustTint: number | undefined = undefined;
  private cachedDustResolved = false;
  private lastLabelStr = '';
  private hurtFloatTxt: Phaser.GameObjects.Text | null = null;

  constructor(
    scene: Phaser.Scene,
    juice: JuiceManager,
    opts: {
      slot: number;
      name: string;
      team: number;
      isHuman: boolean;
      x: number;
      y: number;
      loadout: FighterLoadout;
      isBoss?: boolean;
      isMinion?: boolean;
      existingStats?: FighterMatchStats;
      /**
       * Pillar 6 — the arena this fighter is spawned into, so landing dust can be
       * material-matched to the surface. Passed in rather than read back off the
       * scene because `scene` is typed as a bare `Phaser.Scene`, which has no
       * `arena` member.
       */
      arenaId?: ArenaId;
    }
  ) {
    this.scene = scene;
    this.juice = juice;
    this.slot = opts.slot;
    this.name = opts.name;
    this.team = opts.team;
    this.isHuman = opts.isHuman;
    this.isBoss = Boolean(opts.isBoss);
    this.isMinion = Boolean(opts.isMinion);
    this.loadout = { ...opts.loadout };
    this.spec = getShapeSpec(opts.loadout.shape);
    this.arenaId = opts.arenaId ?? null;

    if (this.isBoss) {
      this.maxHp = 560;
      this.maxStamina = 180;
    } else if (this.isMinion) {
      this.maxHp = 44;
      this.maxStamina = 80;
    } else {
      this.maxHp = this.spec.maxHp;
      this.maxStamina = this.spec.maxStamina;
    }

    this.hp = this.maxHp;
    this.displayHp = this.maxHp;
    this.stamina = this.maxStamina;

    this.stats = opts.existingStats ?? {
      slot: opts.slot,
      name: opts.name,
      colorHex: opts.loadout.colorHex,
      roundWins: 0,
      kos: 0,
      damageDealt: 0,
      damageTaken: 0,
      pianosDropped: 0,
      portalsUsed: 0,
      weaponsThrown: 0,
      blocksDone: 0,
    };

    this.body = this.createGeometricMatterBody(opts.x, opts.y);
    (this.body as unknown as { fighterRef?: Fighter }).fighterRef = this;
    if (this.body.parts) {
      for (const part of this.body.parts) {
        (part as unknown as { fighterRef?: Fighter }).fighterRef = this;
      }
    }

    this.setAimAngle(opts.x > 1300 ? Math.PI : 0);
    this.prevX = opts.x;
    this.prevY = opts.y;
    this.prevAngle = 0;

    if (scene.textures.exists('fx_contact_shadow')) {
      this.contactShadow = scene.add
        .image(opts.x, opts.y + 30, 'fx_contact_shadow')
        .setScale(HD_SCALE * (this.isBoss ? 1.85 : 1.05))
        .setAlpha(0.75)
        .setDepth(5.8);
    }

    const rCol = (this.loadout.colorHex >> 16) & 0xff;
    const gCol = (this.loadout.colorHex >> 8) & 0xff;
    const bCol = this.loadout.colorHex & 0xff;
    const bodyLum = rCol * 0.299 + gCol * 0.587 + bCol * 0.114;
    if (scene.textures.exists('fx_rim_halo') && (bodyLum < 95 || this.isHuman)) {
      this.rimHalo = scene.add
        .image(opts.x, opts.y, 'fx_rim_halo')
        .setScale(HD_SCALE * (this.isBoss ? 1.7 : 0.92))
        .setAlpha(bodyLum < 95 ? 0.72 : 0.34)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(18.5);
      if (scene.game.renderer.type === Phaser.WEBGL) {
        this.rimHalo.setTint(
          this.isHuman
            ? opts.slot === 0
              ? 0x00f5d4
              : 0xffd32a
            : 0xdff9fb
        );
      }
    }

    this.rig = new ExpressiveRig(
      scene,
      opts.x,
      opts.y,
      this.loadout,
      this.isBoss,
      this.isHuman
    );

    if (this.isHuman) {
      this.heroBeacon = scene.add
        .image(opts.x, opts.y + 30, 'ui_p1_beacon')
        .setTint(opts.slot === 0 ? 0x00f5d4 : 0xffd32a)
        .setScale(HD_SCALE)
        .setAlpha(0.88)
        .setDepth(18);
      this.hurtArc = scene.add
        .image(opts.x, opts.y, 'ui_hurt_arc')
        .setScale(HD_SCALE)
        .setAlpha(0)
        .setDepth(39);
    }

    this.prevX = opts.x;
    this.prevY = opts.y;
    this.prevAngle = 0;

    const w = this.isBoss ? 116 : this.isMinion ? 44 : this.isHuman ? 64 : 50;
    this.hudRoot = scene.add
      .container(opts.x, opts.y)
      .setDepth(this.isHuman ? 39 : 36)
      .setAlpha(this.isHuman || this.isBoss ? 1 : 0.78);

    this.barBg = scene.add
      .image(-w / 2 - 2, -2, 'ui_bar_dark')
      .setOrigin(0, 0)
      .setDisplaySize(w + 4, 17)
      .setAlpha(0.88);

    this.hpLagBar = scene.add
      .image(-w / 2, 0, 'ui_bar_white')
      .setOrigin(0, 0)
      .setDisplaySize(w, 5);

    this.hpFillBar = scene.add
      .image(-w / 2, 0, 'ui_bar_green')
      .setOrigin(0, 0)
      .setDisplaySize(w, 5);

    this.stamFillBar = scene.add
      .image(-w / 2, 6, 'ui_bar_gold')
      .setOrigin(0, 0)
      .setDisplaySize(w, 3.5);

    this.manaFillBar = scene.add
      .image(-w / 2, 10.5, 'ui_bar_cyan')
      .setOrigin(0, 0)
      .setDisplaySize(w, 3.5)
      .setVisible(false);

    this.nameLabel = scene.add
      .text(0, -13, this.name, {
        fontFamily: '"Trebuchet MS", "Segoe UI", sans-serif',
        fontSize: this.isBoss ? '15px' : '12px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#0d1020',
        strokeThickness: 4,
        resolution: 2,
      })
      .setOrigin(0.5);
    this.lastLabelStr = this.name;

    this.hudRoot.add([
      this.barBg,
      this.hpLagBar,
      this.hpFillBar,
      this.stamFillBar,
      this.manaFillBar,
      this.nameLabel,
    ]);
  }

  private getBaseFriction(): number {
    if (this.spec.id === 'circle' || this.spec.id === 'donut') return 0.045;
    if (this.spec.id === 'cog') return 0.18;
    if (this.spec.id === 'anvil' || this.spec.id === 'square') return 0.14;
    return 0.105;
  }

  private getEffectiveBounce(): number {
    if (this.isBoss) return 0.24;
    if (this.spec.archetypeClass === 'bounce') {
      return this.spec.bounce * 0.9;
    }
    return this.spec.bounce * 0.72;
  }

  private createGeometricMatterBody(
    x: number,
    y: number
  ): MatterJS.BodyType {
    const bodies = this.scene.matter.bodies;
    const bodyApi = this.scene.matter.body;
    const effBounce = this.getEffectiveBounce();
    const baseOpts: MatterJS.IChamferableBodyDefinition = {
      restitution: effBounce,
      friction: this.getBaseFriction(),
      frictionAir: this.spec.id === 'ghost' ? 0.02 : 0.0105,
      // Penetration tolerance for positional correction. Matter ships 0.05; the
      // requested 0.5px lets resting contacts settle inside a small band instead
      // of being pushed apart every tick, which is what produces the buzz.
      slop: SLOP_PX,
      label: `fighter_${this.slot}`,
    };

    const makeAlignedPoly = (
      sides: number,
      rad: number,
      rotOffset = -Math.PI / 2
    ): MatterJS.BodyType => {
      const verts: MatterJS.Vector[] = [];
      for (let i = 0; i < sides; i++) {
        const a = rotOffset + (i * Math.PI * 2) / sides;
        verts.push({ x: Math.cos(a) * rad, y: Math.sin(a) * rad });
      }
      const poly = bodies.fromVertices(x, y, [verts], baseOpts);
      if (poly.parts) {
        for (const p of poly.parts) {
          p.restitution = baseOpts.restitution ?? 0.5;
          p.friction = baseOpts.friction ?? 0.09;
          p.frictionAir = baseOpts.frictionAir ?? 0.015;
        }
      }
      return poly;
    };

    const makeCompound = (parts: MatterJS.BodyType[]): MatterJS.BodyType => {
      for (const p of parts) {
        p.restitution = baseOpts.restitution ?? 0.5;
        p.friction = baseOpts.friction ?? 0.09;
      }
      const comp = bodyApi.create({
        ...baseOpts,
        parts,
      });
      if (comp.parts) {
        for (const p of comp.parts) {
          p.restitution = baseOpts.restitution ?? 0.5;
          p.friction = baseOpts.friction ?? 0.09;
          p.frictionAir = baseOpts.frictionAir ?? 0.015;
        }
      }
      return comp;
    };

    let b: MatterJS.BodyType;
    if (this.isBoss) {
      b = makeAlignedPoly(8, 68, Math.PI / 8);
      // Recalibrated onto the archetype mass scale (was 13 on the old ~3.2x
      // heavier roster scale); keeps the boss ~3.7x a HEAVY fighter.
      bodyApi.setMass(b, 4.02);
      b.slop = SLOP_PX;
      this.scene.matter.world.add(b);
      return b;
    }

    const s = this.isMinion ? 0.78 : 1;
    switch (this.loadout.shape) {
      case 'square':
        b = bodies.rectangle(x, y, 56 * s, 56 * s, {
          ...baseOpts,
          chamfer: { radius: 8 * s },
        });
        break;
      case 'anvil': {
        // True 3-part Blacksmith Anvil Compound Body (horned top + forged waist + heavy wide foot)
        const topHorn = bodies.rectangle(x - 2 * s, y - 17 * s, 60 * s, 15 * s, {
          chamfer: { radius: 4 * s },
        });
        const waist = bodies.rectangle(x, y, 32 * s, 20 * s);
        const heavyFoot = bodies.rectangle(x, y + 18 * s, 58 * s, 14 * s, {
          chamfer: { radius: 4 * s },
        });
        b = makeCompound([waist, topHorn, heavyFoot]);
        break;
      }
      case 'pentagon':
        b = makeAlignedPoly(5, 33 * s, -Math.PI / 2);
        break;
      case 'octagon':
        b = makeAlignedPoly(8, 33 * s, Math.PI / 8);
        break;
      case 'cross': {
        // True Non-Convex '+' Crusader Cross Compound Body (4 physical ledge-hooking arms!)
        const hBar = bodies.rectangle(x, y, 62 * s, 26 * s, {
          chamfer: { radius: 5 * s },
        });
        const vBar = bodies.rectangle(x, y, 26 * s, 62 * s, {
          chamfer: { radius: 5 * s },
        });
        b = makeCompound([hBar, vBar]);
        break;
      }
      case 'triangle':
        b = makeAlignedPoly(3, 35 * s, -Math.PI / 2);
        break;
      case 'crescent': {
        // True 3-Part Aerodynamic Boomerang Crescent Compound Body
        const spine = bodies.rectangle(x - 9 * s, y, 26 * s, 44 * s, {
          chamfer: { radius: 10 * s },
        });
        const topWing = bodies.rectangle(x + 7 * s, y - 16 * s, 32 * s, 15 * s, {
          angle: 0.36,
          chamfer: { radius: 5 * s },
        });
        const botWing = bodies.rectangle(x + 7 * s, y + 16 * s, 32 * s, 15 * s, {
          angle: -0.36,
          chamfer: { radius: 5 * s },
        });
        b = makeCompound([spine, topWing, botWing]);
        break;
      }
      case 'diamond':
        b = makeAlignedPoly(4, 34 * s, -Math.PI / 2);
        break;
      case 'lightning': {
        // True 2-Part Jagged Z-Bolt Compound Body
        const upperBolt = bodies.rectangle(x + 4 * s, y - 12 * s, 34 * s, 28 * s, {
          angle: -0.38,
          chamfer: { radius: 4 * s },
        });
        const lowerBolt = bodies.rectangle(x - 4 * s, y + 12 * s, 34 * s, 28 * s, {
          angle: -0.38,
          chamfer: { radius: 4 * s },
        });
        b = makeCompound([upperBolt, lowerBolt]);
        break;
      }
      case 'shuriken_body': {
        // True 4-Blade Ninja Star Compound Body
        const bladeH = bodies.rectangle(x, y, 66 * s, 20 * s, {
          chamfer: { radius: 5 * s },
        });
        const bladeV = bodies.rectangle(x, y, 20 * s, 66 * s, {
          chamfer: { radius: 5 * s },
        });
        b = makeCompound([bladeH, bladeV]);
        break;
      }
      case 'circle':
        b = bodies.circle(x, y, 29 * s, baseOpts);
        break;
      case 'donut':
        b = bodies.circle(x, y, 30.5 * s, baseOpts);
        break;
      case 'slime': {
        // Squishy Rounded-Belly Jelly Dome (central lowest contact point = 0 lever-arm bounce loss!)
        const gelCore = bodies.circle(x, y + 1 * s, 26.5 * s);
        const leftCheek = bodies.circle(x - 13 * s, y + 4 * s, 16.5 * s);
        const rightCheek = bodies.circle(x + 13 * s, y + 4 * s, 16.5 * s);
        b = makeCompound([gelCore, leftCheek, rightCheek]);
        break;
      }
      case 'capsule':
        b = bodies.rectangle(x, y, 44 * s, 60 * s, {
          ...baseOpts,
          chamfer: { radius: 20 * s },
        });
        break;
      case 'ghost':
        b = bodies.rectangle(x, y, 52 * s, 56 * s, {
          ...baseOpts,
          chamfer: { radius: [24 * s, 24 * s, 10 * s, 10 * s] },
        });
        break;
      case 'hexagon':
        b = makeAlignedPoly(6, 32 * s, -Math.PI / 2);
        break;
      case 'cog': {
        // High-Grip Toothed Clockwork Gear Compound Body
        const bar0 = bodies.rectangle(x, y, 64 * s, 22 * s, { chamfer: { radius: 3 * s } });
        const bar90 = bodies.rectangle(x, y, 22 * s, 64 * s, { chamfer: { radius: 3 * s } });
        const bar45 = bodies.rectangle(x, y, 62 * s, 20 * s, { angle: Math.PI / 4, chamfer: { radius: 3 * s } });
        const bar135 = bodies.rectangle(x, y, 62 * s, 20 * s, { angle: -Math.PI / 4, chamfer: { radius: 3 * s } });
        b = makeCompound([bar0, bar90, bar45, bar135]);
        break;
      }
      case 'heart': {
        // Twin-Lobe Valkyrie Heart Compound Body
        const leftLobe = bodies.circle(x - 12 * s, y - 8 * s, 17 * s);
        const rightLobe = bodies.circle(x + 12 * s, y - 8 * s, 17 * s);
        const lowerPoint = bodies.polygon(x, y + 9 * s, 3, 24 * s, {
          angle: Math.PI / 2,
          chamfer: { radius: 4 * s },
        });
        b = makeCompound([lowerPoint, leftLobe, rightLobe]);
        break;
      }
      case 'crystal': {
        const cVerts: MatterJS.Vector[] = [
          { x: 0, y: -34 * s },
          { x: 22 * s, y: -18 * s },
          { x: 24 * s, y: 13 * s },
          { x: 0, y: 34 * s },
          { x: -24 * s, y: 13 * s },
          { x: -22 * s, y: -18 * s },
        ];
        b = bodies.fromVertices(x, y, [cVerts], baseOpts);
        break;
      }
      case 'star':
      default: {
        // True 5-Point Star Compound Body (central core + 5 angled star spikes!)
        const starParts: MatterJS.BodyType[] = [bodies.circle(x, y, 18 * s)];
        for (let k = 0; k < 5; k++) {
          const ang = -Math.PI / 2 + (k * Math.PI * 2) / 5;
          starParts.push(
            bodies.polygon(
              x + Math.cos(ang) * 16 * s,
              y + Math.sin(ang) * 16 * s,
              3,
              15 * s,
              { angle: ang + Math.PI, chamfer: { radius: 2.5 * s } }
            )
          );
        }
        b = makeCompound(starParts);
        break;
      }
    }

    bodyApi.setMass(
      b,
      this.spec.mass * (this.isMinion ? 0.65 : 1)
    );
    // Compound parents do not inherit `slop` from their parts, so set it on the
    // assembled body too.
    b.slop = SLOP_PX;
    this.scene.matter.world.add(b);
    return b;
  }

  get x(): number {
    return this.body.position.x;
  }

  get y(): number {
    return this.body.position.y;
  }

  /**
   * True Geometric Convex-Part & Donut-Hole Hitbox Test!
   * Tests exact distance from (cx, cy) to every convex part polygon of this Fighter's
   * compound Matter.js body (plus Donut's hollow center hole), avoiding bloated circle hitboxes.
   */
  public intersectsCircleGeometric(
    cx: number,
    cy: number,
    radius: number
  ): boolean {
    if (!this.alive) return false;
    const pad = Math.max(0, radius);
    const b = this.body.bounds;
    if (
      cx + pad < b.min.x ||
      cx - pad > b.max.x ||
      cy + pad < b.min.y ||
      cy - pad > b.max.y
    ) {
      return false;
    }

    // Donut hollow center hole: small precise shots aimed dead-center pass cleanly through!
    if (this.loadout.shape === 'donut' && !this.isBoss) {
      const s = (this.isMinion ? 0.78 : 1) * this.scaleMultiplier;
      const distCenter = Math.hypot(cx - this.x, cy - this.y);
      const outerR = 30.5 * s;
      const innerHoleR = 9.2 * s;
      if (distCenter + pad < innerHoleR) {
        return false;
      }
      return distCenter <= outerR + pad;
    }

    const parts =
      this.body.parts && this.body.parts.length > 1
        ? this.body.parts.slice(1)
        : [this.body];
    const rSq = pad * pad;

    for (let pIdx = 0; pIdx < parts.length; pIdx++) {
      const part = parts[pIdx];
      const pb = part.bounds;
      if (
        cx + pad < pb.min.x ||
        cx - pad > pb.max.x ||
        cy + pad < pb.min.y ||
        cy - pad > pb.max.y
      ) {
        continue;
      }
      const verts = part.vertices;
      if (!verts || verts.length < 3) continue;

      let inside = true;
      let minDistSq = Infinity;
      const n = verts.length;
      for (let i = 0; i < n; i++) {
        const v1 = verts[i];
        const v2 = verts[(i + 1) % n];
        const ex = v2.x - v1.x;
        const ey = v2.y - v1.y;
        const px = cx - v1.x;
        const py = cy - v1.y;
        // Matter.js vertices wind clockwise in screen space (y-down): cross < 0 is outside
        if (ex * py - ey * px < 0) {
          inside = false;
        }
        const lenSq = ex * ex + ey * ey;
        const t =
          lenSq > 1e-6
            ? Math.max(0, Math.min(1, (px * ex + py * ey) / lenSq))
            : 0;
        const dx = px - ex * t;
        const dy = py - ey * t;
        const dSq = dx * dx + dy * dy;
        if (dSq < minDistSq) minDistSq = dSq;
      }
      if (inside || minDistSq <= rSq) {
        return true;
      }
    }
    return false;
  }

  setAimAngle(rad: number): void {
    const wrapped = Number.isFinite(rad) ? Phaser.Math.Angle.Wrap(rad) : 0;
    this.aimAngle = wrapped;
    this.aimX = Math.cos(wrapped);
    this.aimY = Math.sin(wrapped);
  }

  equipWeapon(wid: WeaponId): void {
    this.weaponId = wid;
    const wSpec = WEAPONS[wid];
    this.maxWeaponCharge = wSpec.maxCharge;
    this.weaponCharge = wSpec.maxCharge;
    this.rig.setWeapon(wid);
    this.rig.triggerSquash(1.25, 0.8, 170);
    if (this.isHuman) {
      sound.playPickup();
      this.juice.comicPopup(this.x, this.y - 38, `+ ${wSpec.name}`, '#ffeaa7', 15);
    }
  }

  clearWeapon(): void {
    this.weaponId = null;
    this.weaponCharge = 0;
    this.rig.setWeapon(null);
  }

  public applyMaterialToAllParts(
    friction: number,
    frictionAir: number,
    restitution: number
  ): void {
    this.body.friction = friction;
    this.body.frictionAir = frictionAir;
    this.body.restitution = restitution;
    if (this.body.parts) {
      for (const p of this.body.parts) {
        p.friction = friction;
        p.frictionAir = frictionAir;
        p.restitution = restitution;
      }
    }
  }

  public setRestitutionAllParts(restitution: number): void {
    this.body.restitution = restitution;
    if (this.body.parts) {
      for (const p of this.body.parts) {
        p.restitution = restitution;
      }
    }
  }

  freezeIntoIcePuck(durationMs = 2100): void {
    if (!this.alive) return;
    this.frozenMs = Math.max(this.frozenMs, durationMs);
    this.shieldActive = false;
    this.applyMaterialToAllParts(0.0005, 0.0012, 0.96);
    this.rig.setExpression('hurt');
    this.rig.triggerSquash(1.18, 0.88, 160);
    sound.playGlassCrack();
    this.juice.comicPopup(this.x, this.y - 36, 'ICE PUCK!!', '#48dbfb', 24);
    this.juice.impactBurst(this.x, this.y, 0x48dbfb, 10);
  }

  magnetize(durationMs = 4200): void {
    if (!this.alive) return;
    this.magnetizedMs = Math.max(this.magnetizedMs, durationMs);
    this.rig.triggerSquash(1.22, 0.84, 170);
    this.juice.comicPopup(this.x, this.y - 38, 'MAGNETIZED!!', '#ff4757', 25);
    this.juice.impactBurst(this.x, this.y, 0xff4757, 10);
  }

  pancakeSquash(durationMs = 800): void {
    if (!this.alive) return;
    this.pancakedMs = Math.max(this.pancakedMs, durationMs);
    this.stunMs = Math.max(this.stunMs, 420);
    this.rig.setExpression('dizzy');
  }

  addOverdrive(amount: number): void {
    if (this.isMinion || !this.alive || this.overdriveMs > 0) return;
    const novaMult = this.loadout.shape === 'star' ? 1.3 : 1.0;
    this.overdriveCharge += amount * novaMult;
    if (this.overdriveCharge >= 85) {
      this.overdriveCharge = 0;
      this.overdriveMs = 6500;
      this.stamina = this.maxStamina;
      this.rig.triggerSquash(1.38, 0.72, 240);
      sound.playUnlock();
      this.juice.comicPopup(this.x, this.y - 42, 'OVERDRIVE!!', '#ffd32a', 28);
      this.juice.impactBurst(this.x, this.y, 0xffd32a, 12);
    }
  }

  setGiantMode(enabled: boolean): void {
    if (this.isBoss || this.isMinion || !this.alive) return;
    const target = enabled ? 1.35 : 1.0;
    if (Math.abs(this.scaleMultiplier - target) < 0.05) return;
    const ratio = target / this.scaleMultiplier;
    this.scaleMultiplier = target;
    this.scene.matter.body.scale(this.body, ratio, ratio);
    this.rig.triggerSquash(target * 1.18, target * 0.84, 220);
  }

  public capturePrevPose(): void {
    // A launched ragdoll is dead but still flying, so it must keep interpolating.
    if (!this.alive && !this.koLaunching) return;
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevAngle = this.body.angle;
  }

  public syncInterpolatedVisuals(
    alpha: number,
    camZoom = 1,
    shadowSurfaceY: number | null = null
  ): void {
    if (!this.alive && !this.koLaunching) return;
    const teleported = Math.hypot(this.x - this.prevX, this.y - this.prevY) > 120;
    const k = teleported ? 1 : Phaser.Math.Clamp(alpha, 0, 1);
    const rx = this.prevX + (this.x - this.prevX) * k;
    const ry = this.prevY + (this.y - this.prevY) * k;
    const rAng = teleported
      ? this.body.angle
      : this.prevAngle + Phaser.Math.Angle.Wrap(this.body.angle - this.prevAngle) * k;
    this.rig.root.setPosition(rx, ry);
    this.rig.bodyVisual.setRotation(rAng);
    const yOffset = this.isBoss ? -98 : -54 * this.scaleMultiplier;
    const invZoom = Phaser.Math.Clamp(1 / Math.max(0.45, camZoom), 1.0, 1.38);
    this.hudRoot.setPosition(rx, ry + yOffset * invZoom).setScale(invZoom);
    if (this.heroBeacon) {
      this.heroBeacon.setPosition(rx, ry + 30 * this.scaleMultiplier);
    }
    if (this.rimHalo) {
      this.rimHalo
        .setPosition(rx, ry)
        .setScale(HD_SCALE * (this.isBoss ? 1.7 : 0.92) * this.scaleMultiplier);
    }
    if (this.contactShadow) {
      if (shadowSurfaceY !== null) {
        const dist = Math.max(0, shadowSurfaceY - ry);
        // Pillar 4 — the shadow fades out entirely by 180px above the surface (was
        // 260px, which left a faint patch under a fighter at jump apex and muddied
        // the airborne read). Shares the constant with the audit suite.
        const shrink =
          dist >= CONTACT_SHADOW_FADE_HEIGHT_PX ? 0 : contactShadowFactor(dist);
        this.contactShadow
          .setVisible(shrink > 0)
          .setPosition(rx, shadowSurfaceY - 2)
          .setScale(
            HD_SCALE * (this.isBoss ? 1.85 : 1.05) * shrink * this.scaleMultiplier,
            HD_SCALE * shrink
          )
          .setAlpha(0.74 * shrink);
      } else {
        this.contactShadow.setVisible(false);
      }
    }
  }

  /**
   * Pillar 6 — landing dust colour for the surface this fighter is standing on.
   *
   * Resolved from the arena's biome art kit. Cached per arena id because the kit is
   * immutable for the life of a match and this runs on every landing frame.
   */
  private materialDustTint(): number | undefined {
    if (!this.cachedDustResolved) {
      this.cachedDustResolved = true;
      if (this.arenaId) {
        this.cachedDustTint = cssToHex(biomeKitForArena(this.arenaId).dust.colors[0]);
      }
    }
    return this.cachedDustTint;
  }

  public probeGroundSupport(
    fastQuery?: (
      x: number,
      y: number
    ) => {
      hit: boolean;
      slopeAngle: number;
      supportVx: number;
      normalX: number;
      /** Top face of the contacted solid when it is a one-way catwalk, else null. */
      oneWayTopY?: number | null;
      /** Id of the contacted one-way catwalk, else null. */
      oneWaySurfaceId?: number | null;
    }
  ): {
    grounded: boolean;
    /**
     * Top face of the one-way catwalk this probe contacted, or null.
     *
     * Grounding is decided twice in this game — here, and physically by Matter
     * collision. A one-way deck must be suppressed in both or the fighter falls
     * through while `isGrounded()` still reads true, so the surface identity has to
     * travel out with the result for `BattleScene` to run the same pure predicate
     * that sets the collision mask.
     */
    supportOneWayTopY: number | null;
    /** Id of the contacted one-way catwalk, or null. See `SupportQueryHit`. */
    supportOneWaySurfaceId: number | null;
    supportVx: number;
    supportVy: number;
    slopeAngle: number;
    supportBody: MatterJS.BodyType | null;
  } {
    if (!this.alive) {
      return {
        grounded: false,
        supportVx: 0,
        supportVy: 0,
        slopeAngle: 0,
        supportBody: null,
        supportOneWayTopY: null,
        supportOneWaySurfaceId: null,
      };
    }
    const bottomY = this.body.bounds.max.y;
    const halfSpan = Math.max(
      8,
      (this.body.bounds.max.x - this.body.bounds.min.x) * 0.34
    );
    const sampleXs = [this.x, this.x - halfSpan, this.x + halfSpan];
    const sampleYs = [bottomY + 3.5, bottomY + 9.5];

    if (fastQuery) {
      for (let yi = 0; yi < sampleYs.length; yi++) {
        const sy = sampleYs[yi];
        for (let xi = 0; xi < sampleXs.length; xi++) {
          const sx = sampleXs[xi];
          const q = fastQuery(sx, sy);
          if (q.hit) {
            return {
              grounded: true,
              supportVx: q.supportVx,
              supportVy: 0,
              slopeAngle: q.slopeAngle,
              supportBody: null,
              supportOneWayTopY: q.oneWayTopY ?? null,
              supportOneWaySurfaceId: q.oneWaySurfaceId ?? null,
            };
          }
        }
      }
      return {
        grounded: false,
        supportVx: 0,
        supportVy: 0,
        slopeAngle: 0,
        supportBody: null,
        supportOneWayTopY: null,
        supportOneWaySurfaceId: null,
      };
    }

    for (const sy of sampleYs) {
      for (const sx of sampleXs) {
        if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
        const bodies = this.scene.matter.intersectPoint(
          sx,
          sy
        ) as MatterJS.BodyType[];
        for (const rawOther of bodies) {
          const other = rawOther.parent ?? rawOther;
          if (
            other !== this.body &&
            rawOther.parent !== this.body &&
            !rawOther.isSensor &&
            other.label !== 'weapon_pickup' &&
            other.label !== 'thrown_weapon'
          ) {
            // Compute exact tangential velocity v = v_cm + omega x r at contact point (sx, bottomY)!
            const rx = sx - other.position.x;
            const ry = bottomY - other.position.y;
            const omega = other.angularVelocity || 0;
            const svx = (other.velocity?.x || 0) - omega * ry;
            const svy = (other.velocity?.y || 0) + omega * rx;
            const slope =
              other.label === 'seesaw_plank' ||
              other.label === 'boat_deck' ||
              other.label === 'boat_roof' ||
              other.label === 'boat_nest'
                ? Phaser.Math.Angle.Wrap(other.angle || 0)
                : 0;
            return {
              grounded: true,
              supportVx: Phaser.Math.Clamp(svx, -26, 26),
              supportVy: Phaser.Math.Clamp(svy, -22, 22),
              slopeAngle: slope,
              supportBody: other,
              // No fast box here, so the identity is read off the tag ArenaBuilder
              // put on the body — same answer as the fast-box path, second route in.
              supportOneWaySurfaceId:
                (rawOther as unknown as { oneWaySurfaceId?: number }).oneWaySurfaceId ?? null,
              supportOneWayTopY:
                (rawOther as unknown as { oneWaySurfaceId?: number }).oneWaySurfaceId !==
                undefined
                  ? rawOther.bounds.min.y
                  : null,
            };
          }
        }
      }
    }
    return {
      supportOneWayTopY: null,
      supportOneWaySurfaceId: null,
      grounded: false,
      supportVx: 0,
      supportVy: 0,
      slopeAngle: 0,
      supportBody: null,
    };
  }

  /**
   * Probe for a wall on either side, reporting both the kick direction and the
   * **vertical extent of the contacted solid**.
   *
   * The height is what makes pillar 7's thin-ledge rejection possible: the fast
   * support-query path previously returned only a normal, so a 20px floating
   * ledge's side edge was indistinguishable from a 400px wall and `WALL KICK!`
   * re-triggered endlessly underneath it.
   */
  public probeWallContact(
    fastQuery?: (
      x: number,
      y: number
    ) => {
      hit: boolean;
      slopeAngle: number;
      supportVx: number;
      normalX: number;
      boxHeightPx: number;
    }
  ): { normalX: number; heightPx: number } {
    const NONE = { normalX: 0, heightPx: 0 };
    if (!this.alive || this.isBoss) return NONE;
    const midY = this.y;
    const upperY = this.y - 12;
    const leftNear = this.body.bounds.min.x - 5.5;
    const rightNear = this.body.bounds.max.x + 5.5;
    if (fastQuery) {
      const lMid = fastQuery(leftNear, midY);
      const lUp = fastQuery(leftNear, upperY);
      if (lMid.hit && lUp.hit) {
        return { normalX: 1, heightPx: Math.max(lMid.boxHeightPx, lUp.boxHeightPx) };
      }
      const rMid = fastQuery(rightNear, midY);
      const rUp = fastQuery(rightNear, upperY);
      if (rMid.hit && rUp.hit) {
        return { normalX: -1, heightPx: Math.max(rMid.boxHeightPx, rUp.boxHeightPx) };
      }
      return NONE;
    }
    const leftFar = this.body.bounds.min.x - 11.5;
    const rightFar = this.body.bounds.max.x + 11.5;

    const wallHeightAt = (px: number, py: number): number => {
      if (!Number.isFinite(px) || !Number.isFinite(py)) return 0;
      const hits = this.scene.matter.intersectPoint(px, py) as MatterJS.BodyType[];
      let best = 0;
      for (const h of hits) {
        const root = h.parent ?? h;
        if (
          root !== this.body &&
          !h.isSensor &&
          root.isStatic &&
          root.label !== 'spring_pad' &&
          root.label !== 'pinball_bumper'
        ) {
          const bw = root.bounds.max.x - root.bounds.min.x;
          const bh = root.bounds.max.y - root.bounds.min.y;
          // True vertical wall or thick ledge flank
          if (bh >= 42 || bw <= bh * 1.5) best = Math.max(best, bh);
        }
      }
      return best;
    };

    const leftH = Math.max(
      wallHeightAt(leftNear, midY),
      wallHeightAt(leftNear, upperY),
      wallHeightAt(leftFar, midY)
    );
    if (leftH > 0) return { normalX: 1, heightPx: leftH }; // wall on left -> kick right
    const rightH = Math.max(
      wallHeightAt(rightNear, midY),
      wallHeightAt(rightNear, upperY),
      wallHeightAt(rightFar, midY)
    );
    if (rightH > 0) return { normalX: -1, heightPx: rightH }; // wall on right -> kick left
    return NONE;
  }

  isGrounded(): boolean {
    return this.probeGroundSupport().grounded;
  }

  update(
    dt: number,
    input: PlayerInputState,
    opts: {
      manaRateMult: number;
      windForceX: number;
      supportQuery?: (
        x: number,
        y: number
      ) => {
        hit: boolean;
        slopeAngle: number;
        supportVx: number;
        normalX: number;
        boxHeightPx: number;
      };
      /**
       * Nearest active threat intersecting this fighter's shield arc, or null.
       * Provided by `BattleScene`; guard rewards are refused without it, which is
       * what eliminates phantom `AEGIS ROLL!` popups in empty air.
       */
      queryShieldThreat?: (f: Fighter) => ShieldThreat | null;
      onAttack: (f: Fighter) => void;
      onThrowWeapon: (f: Fighter) => void;
      onMeteorLand?: (f: Fighter) => void;
    }
  ): void {
    if (!this.alive) {
      // Pillar 9: a defeated fighter is not deleted on the spot. The body keeps
      // flying as a ragdoll until it leaves the arena, ricochets twice at speed,
      // or the phase timer expires — and only THEN does the clean K.O. burst fire.
      this.updateKoRagdoll(dt);
      return;
    }

    this.stunMs = Math.max(0, this.stunMs - dt);
    this.hitReactionTimerMs = Math.max(0, this.hitReactionTimerMs - dt);

    // ── Tech input buffer ────────────────────────────────────────────────────
    // The shield/parry button doubles as the tech button (the conventional
    // platform-fighter mapping), so no new keybinding is introduced and nothing
    // can conflict with the existing `S`-is-crouch-only routing.
    //
    // Stamped here, unconditionally and *before* the frozen/slip/stun branching
    // further down, because a tech has to be registerable while the fighter is
    // still in hitstun: that is the only state in which a wall slam can occur
    // (`stunMs > 40`), and the shield code path lives in the `else` of that
    // branch chain, so buffering it there would make teching unreachable.
    //
    // Uses the raw press edge, so the buffer still fills when the shield itself is
    // broken or on cooldown — being guard-broken should not also cost you the
    // ability to tech the resulting launch.
    if (input.shieldPressed) this.techInputAgeMs = 0;
    if (this.techInputAgeMs !== null) {
      this.techInputAgeMs += dt;
      // Expire it, so a stale press can never tech a much later slam.
      if (this.techInputAgeMs > TECH_WINDOW_MS) this.techInputAgeMs = null;
    }
    this.knockAfterimageTimerMs = Math.max(0, this.knockAfterimageTimerMs - dt);
    this.slipSpinMs = Math.max(0, this.slipSpinMs - dt);
    const wasFrozen = this.frozenMs > 0;
    this.frozenMs = Math.max(0, this.frozenMs - dt);
    if (wasFrozen && this.frozenMs <= 0) {
      this.applyMaterialToAllParts(
        this.getBaseFriction(),
        this.spec.id === 'ghost' ? 0.02 : 0.012,
        this.getEffectiveBounce()
      );
      this.juice.impactBurst(this.x, this.y, 0x74f2ff, 8);
    }
    this.magnetizedMs = Math.max(0, this.magnetizedMs - dt);
    const wasPancaked = this.pancakedMs > 0;
    this.pancakedMs = Math.max(0, this.pancakedMs - dt);
    if (wasPancaked && this.pancakedMs <= 0) {
      this.rig.triggerSquash(0.84, 1.24, 180);
    }
    this.dashInvulnMs = Math.max(0, this.dashInvulnMs - dt);
    this.dashHitCooldownMs = Math.max(0, this.dashHitCooldownMs - dt);
    this.dashCooldownMs = Math.max(0, this.dashCooldownMs - dt);
    this.attackCooldownMs = Math.max(0, this.attackCooldownMs - dt);
    this.weaponReloadDelayMs = Math.max(0, this.weaponReloadDelayMs - dt);
    this.portalCooldownMs = Math.max(0, this.portalCooldownMs - dt);
    this.wallSlamCooldownMs = Math.max(0, this.wallSlamCooldownMs - dt);
    this.guardBrokenMs = Math.max(0, this.guardBrokenMs - dt);
    this.meleeSwingMs = Math.max(0, this.meleeSwingMs - dt);
    this.clashCooldownMs = Math.max(0, this.clashCooldownMs - dt);
    this.wallKickCooldownMs = Math.max(0, this.wallKickCooldownMs - dt);
    this.wallKickTimerMs = Math.min(
      Number.MAX_SAFE_INTEGER,
      this.wallKickTimerMs + dt
    );

    this.invulnerableMs = Math.max(0, this.invulnerableMs - dt);
    this.hazardWindowMs = Math.max(0, this.hazardWindowMs - dt);
    if (this.hazardWindowMs <= 0) this.hazardHitsInWindow = 0;

    // ── Pillar 10: anti-stunlock accounting ───────────────────────────────────
    // The served-time budget only accrues while the fighter is genuinely locked,
    // and decays twice as fast once they are free, so a fighter who escapes is
    // never permanently weakened by history.
    if (this.stunMs > 0) {
      this.hitstunServedMs += dt;
      this.consecutiveStunTicks += 1;
    } else {
      this.hitstunServedMs = Math.max(0, this.hitstunServedMs - dt * 2);
      if (this.hitstunServedMs <= 0) this.consecutiveStunTicks = 0;
    }
    // A fighter who has served the full chain budget without any escape window is
    // being locked; hand control back (pillar 10's recovery-window guarantee).
    if (isStunlockCapped(this.hitstunServedMs)) {
      this.stunMs = Math.min(this.stunMs, 60);
      this.hitstunServedMs = 0;
      this.consecutiveStunTicks = 0;
    }
    if (this.shieldActive) {
      this.shieldRaisedMs += dt;
    } else {
      this.shieldRaisedMs = 0;
    }
    this.overdriveMs = Math.max(0, this.overdriveMs - dt);
    this.shieldStartupMs = Math.max(0, this.shieldStartupMs - dt);
    this.shieldRegenDelayMs = Math.max(0, this.shieldRegenDelayMs - dt);
    this.shieldBrokenCooldownMs = Math.max(0, this.shieldBrokenCooldownMs - dt);
    this.syrupSlowMs = Math.max(0, this.syrupSlowMs - dt);
    if (this.meleeComboResetMs > 0) {
      this.meleeComboResetMs = Math.max(0, this.meleeComboResetMs - dt);
      if (this.meleeComboResetMs <= 0) this.meleeComboStep = 0;
    }
    this.lastMoveX = input.moveX;
    this.fireOrInteractLatch = input.attackPressed || input.throwPressed;
    this.lastMoveY = input.moveY;

    this.ghostHoldMs = Math.max(0, this.ghostHoldMs - dt);
    if (this.displayHp > this.hp) {
      if (this.ghostHoldMs <= 0) {
        this.displayHp = Math.max(this.hp, this.displayHp - dt * 0.085);
      }
    } else {
      this.displayHp = this.hp;
    }

    // Pillar 7: 110ms jump buffer (was a hardcoded 155ms). A shorter buffer
    // keeps the "press just before landing" forgiveness while stopping a stale
    // press from firing a jump long after the player meant it.
    this.jumpBufferMs = advanceJumpBuffer(
      this.jumpBufferMs,
      input.jumpPressed,
      dt
    );

    this.waterSplashCooldownMs = Math.max(0, this.waterSplashCooldownMs - dt);
    this.wallDustTimerMs = Math.max(0, this.wallDustTimerMs - dt);

    const groundInfo = this.probeGroundSupport(opts.supportQuery);
    const grounded = groundInfo.grounded;
    const wallContact = !grounded
      ? this.probeWallContact(opts.supportQuery)
      : { normalX: 0, heightPx: 0 };
    this.wallSlideNormalX = wallContact.normalX;
    this.wallContactHeightPx = wallContact.heightPx;
    // Something solid directly overhead pins the fighter down, so a wall kick
    // would just slam them back into the ceiling.
    this.overheadContact = opts.supportQuery
      ? opts.supportQuery(this.x, this.y - (this.isBoss ? 96 : 52)).hit
      : false;

    // ── Pillar 10: wall-pin detection ─────────────────────────────────────────
    // Solid contact on BOTH opposing sides at the body's centre means the fighter
    // is being crushed — squeezed into a gap narrower than they are, or pinned
    // against a wall by a moving platform. There is no escape input for that, so
    // it must not be allowed to become a free damage loop.
    let crushedBetweenSurfaces = false;
    if (opts.supportQuery) {
      const halfW = (this.body.bounds.max.x - this.body.bounds.min.x) * 0.5;
      const leftSolid = opts.supportQuery(this.x - halfW - 3, this.y).hit;
      const rightSolid = opts.supportQuery(this.x + halfW + 3, this.y).hit;
      crushedBetweenSurfaces = leftSolid && rightSolid;
    }
    if (
      shouldGrantCrushIFrames({
        crushedBetweenSurfaces,
        hazardHitsInWindow: this.hazardHitsInWindow,
        activeIFramesMs: this.invulnerableMs,
      })
    ) {
      this.invulnerableMs = PHYSICS_GUARDRAILS.crushIFramesMs;
      this.hazardHitsInWindow = 0;
      this.juice.comicPopup(this.x, this.y - 46, 'PINNED!', '#74f2ff', 17);
    }
    this.wallKickEligible = isWallKickEligible({
      normalX: wallContact.normalX,
      normalY: 0,
      wallHeightPx: wallContact.heightPx,
      fighterHeightPx: this.isBoss ? 136 : this.spec.radius * 2,
      grounded,
      overheadContact: this.overheadContact,
      msSinceWallKick: this.wallKickTimerMs,
      pressingIntoWall:
        wallContact.normalX !== 0 &&
        input.moveX * wallContact.normalX < -0.22,
    }).eligible;
    if (grounded) {
      const footY = this.y + (this.isBoss ? 58 : 28);
      if (!this.wasGroundedAnim && this.peakFallVy > 5.2) {
        const landIntensity = Math.min(1, (this.peakFallVy - 5.2) / 14);
        // Pillar 6 — squash-and-stretch scaled by impact speed, plus material-matched
        // dust: the colour comes from the arena's biome kit, so a landing on orbital
        // titanium throws grey sparks while one on forge basalt throws embers.
        this.rig.triggerSquash(1 + 0.18 * landIntensity, 1 - 0.18 * landIntensity, 110);
        const dustTint = this.materialDustTint();
        this.juice.dustPuff(this.x - 14, footY, -1, 0.72 + landIntensity * 0.35, dustTint);
        this.juice.dustPuff(this.x + 14, footY, 1, 0.72 + landIntensity * 0.35, dustTint);
      }
      this.peakFallVy = 0;
      if (Math.abs(this.body.velocity.x) > 4.2) {
        this.stepDustMs -= dt;
        if (this.stepDustMs <= 0) {
          this.stepDustMs = 175;
          const runDir = Math.sign(this.body.velocity.x);
          this.juice.dustPuff(this.x - runDir * 12, footY, -runDir * 0.7, 0.62);
        }
      } else {
        this.stepDustMs = 0;
      }
      if (this.meteorSlamming) {
        this.meteorSlamming = false;
        opts.onMeteorLand?.(this);
      }
      // Pillar 7: 95ms coyote window (was a hardcoded 165ms), which is tight
      // enough to feel like a genuine "walked off the ledge" save rather than a
      // free double jump.
      this.coyoteMs = advanceCoyote(this.coyoteMs, true, dt);
      this.jumpCount = 0;
      this.variableJumpActive = false;
    } else {
      this.peakFallVy = Math.max(this.peakFallVy, this.body.velocity.y);
      this.coyoteMs = advanceCoyote(this.coyoteMs, false, dt);
      // Variable Short-Hop: releasing jump key early while ascending trims upward velocity!
      if (
        this.variableJumpActive &&
        input.jumpHeld === false &&
        this.body.velocity.y < -4.5
      ) {
        this.variableJumpActive = false;
        this.scene.matter.body.setVelocity(this.body, {
          x: this.body.velocity.x,
          y: this.body.velocity.y * 0.66,
        });
      }
      // Crisp Platform-Fighter Asymmetric Gravity:
      // - Gentle hang-time float near jump apex (|vy| < 2.6) for effortless platforming & aiming!
      // - Snappy fast-fall acceleration once descending (vy > 1.8) so jumps never feel floaty/mushy!
      if (!this.inWater && !this.meteorSlamming && this.loadout.shape !== 'ghost') {
        const curVy = this.body.velocity.y;
        const dtGrav = Math.min(2.5, Math.max(0.25, dt / 16.6667));
        if (Math.abs(curVy) < 2.6) {
          this.scene.matter.body.applyForce(this.body, this.body.position, {
            x: 0,
            y: -0.00028 * this.body.mass * dtGrav,
          });
        } else if (curVy > 1.8 && curVy < 16.4) {
          this.scene.matter.body.setVelocity(this.body, {
            x: this.body.velocity.x,
            y: Math.min(16.4, curVy + 0.24 * dtGrav),
          });
        }
      }
      // Airborne Upright Gyro Stabilization for non-rolling polygons so faces/aim stay readable & landings stick cleanly!
      if (
        this.stunMs <= 0 &&
        this.slipSpinMs <= 0 &&
        this.loadout.shape !== 'circle' &&
        this.loadout.shape !== 'donut' &&
        this.loadout.shape !== 'shuriken_body'
      ) {
        const wrapAng = Phaser.Math.Angle.Wrap(this.body.angle);
        this.scene.matter.body.setAngularVelocity(
          this.body,
          this.body.angularVelocity * 0.84 - wrapAng * 0.055
        );
      }
    }
    this.wasGroundedAnim = grounded;

    if (!grounded && this.loadout.shape === 'ghost' && !this.meteorSlamming) {
      // PHANTOM PASSIVE (PHASE SHIFT): Floaty spectral spirit lift!
      this.scene.matter.body.applyForce(this.body, this.body.position, {
        x: 0,
        y: -0.00022 * this.body.mass,
      });
    }

    if (opts.windForceX !== 0) {
      this.scene.matter.body.applyForce(this.body, this.body.position, {
        x: opts.windForceX * this.body.mass,
        y: 0,
      });
    }

    const dtSec = dt / 1000;
    const rageSpeedMult = this.overdriveMs > 0 ? 1.22 : 1.0;

    if (this.frozenMs > 0) {
      this.shieldActive = false;
      this.rig.setExpression('hurt');
      // Frozen fighter is encased in frictionless ice — slight wiggle to break free faster!
      if (Math.abs(input.moveX) > 0.4 || input.jumpPressed) {
        this.frozenMs = Math.max(0, this.frozenMs - dt * 0.65);
      }
    } else if (this.slipSpinMs > 0) {
      this.shieldActive = false;
      this.rig.setExpression('dizzy');
      this.scene.matter.body.setAngularVelocity(this.body, 0.42);
    } else if (this.stunMs > 0) {
      this.shieldActive = false;
      this.rig.setExpression(this.stunMs > 350 ? 'dizzy' : 'hurt');
    } else {
      this.aimClutchActive = Boolean(input.aimClutch);
      this.customPitchHoldMs = Math.max(0, this.customPitchHoldMs - dt);

      // Keep aimAngle synced if aimX/aimY was mutated externally (e.g. scripted setups/AI)
      if (Math.hypot(this.aimX, this.aimY) > 0.05) {
        this.aimAngle = Math.atan2(this.aimY, this.aimX);
      }

      if (!this.isHuman) {
        if (Math.hypot(input.aimX, input.aimY) > 0.22) {
          this.setAimAngle(Math.atan2(input.aimY, input.aimX));
        } else if (Math.abs(input.moveX) > 0.15) {
          this.setAimAngle(input.moveX >= 0 ? 0 : Math.PI);
        }
      } else {
        // =====================================================================
        // PURE-KEYBOARD FAST S-CURVE + 8-WAY TURRET SNAP AIMING (0% MAGNETISM!)
        // =====================================================================
        const aimMag = Math.hypot(input.aimX, input.aimY);
        const pitchRate = input.aimPitchRate ?? 0;
        const slewMult = this.loadout.shape === 'crystal' ? 1.28 : 1.0;
        const vernierMult = input.aimClutch ? 0.48 : 1.0;

        if (input.directAim && aimMag > 0.18) {
          this.setAimAngle(Math.atan2(input.aimY, input.aimX));
          this.customPitchHoldMs = 900;
          this.pitchHoldMs = 0;
        } else if (Math.abs(pitchRate) > 0.05) {
          // Fast-Ramp Pitch Keys (R/Q Up, T/V Down): crisp 2.6 rad/s micro-tap (0-75ms) -> 13.5 rad/s fast sweep!
          this.pitchHoldMs = Math.min(300, this.pitchHoldMs + dt);
          const accelT = Phaser.Math.Clamp((this.pitchHoldMs - 75) / 110, 0, 1);
          const smoothS = accelT * accelT * (3 - 2 * accelT);
          const angularVel = (2.6 + smoothS * 10.9) * slewMult * vernierMult;
          const side = Math.cos(this.aimAngle) >= -0.02 ? 1 : -1;
          this.setAimAngle(this.aimAngle + pitchRate * side * angularVel * dtSec);
          this.customPitchHoldMs = 2200;
          if (Math.abs(input.aimX) > 0.25 && Math.sign(input.aimX) !== side) {
            this.setAimAngle(Math.PI - this.aimAngle);
          }
        } else {
          this.pitchHoldMs = 0;
          if (input.turretSnap && aimMag > 0.15) {
            // NEAR-INSTANT 8-Way Key-Direction Snap (~11-16ms even across full 180° reversal; vernier-slowed only if Shift/C held!)
            const targetAng = Math.atan2(input.aimY, input.aimX);
            const snapVel = input.aimClutch ? 12.0 : 185.0;
            this.setAimAngle(
              Phaser.Math.Angle.RotateTo(
                this.aimAngle,
                targetAng,
                snapVel * slewMult * dtSec
              )
            );
            // Short 115ms release memory so pressing pure Left/Right (A/D or Left/Right) immediately snaps level!
            const isDedicatedTurret =
              Math.abs(input.aimX - input.moveX) > 0.1 ||
              Math.abs(input.aimY - input.moveY) > 0.1;
            this.customPitchHoldMs = isDedicatedTurret ? 650 : 115;
          } else if (input.aimClutch && aimMag > 0.15) {
            // Vernier Sniper Aim-Lock (Shift / C / Num0)
            if (Math.abs(input.aimX) < 0.15 && Math.abs(input.aimY) > 0.15) {
              const side = Math.cos(this.aimAngle) >= -0.02 ? 1 : -1;
              this.setAimAngle(
                this.aimAngle +
                  Math.sign(input.aimY) * side * 2.55 * slewMult * dtSec
              );
            } else {
              const targetAng = Math.atan2(input.aimY, input.aimX);
              this.setAimAngle(
                Phaser.Math.Angle.RotateTo(
                  this.aimAngle,
                  targetAng,
                  7.5 * slewMult * dtSec
                )
              );
            }
            this.customPitchHoldMs = 2600;
          } else if (aimMag > 0.15) {
            if (Math.abs(input.aimX) > 0.15 && Math.abs(input.aimY) > 0.15) {
              // Diagonal movement chord (W+D / W+A / S+D / S+A): near-instant snap to true 45° diagonal!
              const targetAng = Math.atan2(input.aimY, input.aimX);
              this.setAimAngle(
                Phaser.Math.Angle.RotateTo(
                  this.aimAngle,
                  targetAng,
                  165.0 * slewMult * dtSec
                )
              );
              this.customPitchHoldMs = 115;
            } else if (Math.abs(input.aimX) > 0.15) {
              const curSide = Math.cos(this.aimAngle) >= 0 ? 1 : -1;
              if (Math.sign(input.aimX) !== curSide) {
                // Mirror horizontally while preserving deliberate barrel pitch!
                this.setAimAngle(Math.PI - this.aimAngle);
              }
              if (this.customPitchHoldMs <= 0) {
                // Near-instant snap to crisp horizontal left/right when pressing A or D!
                const horizAng = input.aimX >= 0 ? 0 : Math.PI;
                this.setAimAngle(
                  Phaser.Math.Angle.RotateTo(
                    this.aimAngle,
                    horizAng,
                    145.0 * slewMult * dtSec
                  )
                );
              }
            }
            // Pure W (Jump) or pure S (Crouch/Shield) WITHOUT Aim-Clutch or Turret NEVER hijacks aim into the ceiling/floor!
          }
        }
      }

      // =====================================================================
      // OVERHAULED DIRECTIONAL AEGIS SHIELD + PERFECT PARRY + SPOT-DODGE CANCEL
      // =====================================================================
      const wantsShield =
        this.shieldBrokenCooldownMs <= 0 &&
        this.shieldHp > 3 &&
        (Boolean(input.explicitShield) || (input.crouchShield && grounded)) &&
        !input.jumpPressed &&
        !input.dashPressed;

      if (wantsShield) {
        if (!this.shieldActive) {
          // Pillar 6: a timed parry is the first 130ms of shield activation.
          this.shieldStartupMs = PARRY_WINDOW_MS;
          sound.playShieldBlock();
          this.rig.triggerSquash(1.18, 0.82, 115);
        }
        this.shieldActive = true;
        this.shieldRegenDelayMs = 580;
        const passiveHoldDrain = this.loadout.shape === 'octagon' ? 3.5 : 5.5;
        this.shieldHp = Math.max(0, this.shieldHp - passiveHoldDrain * dtSec);
        // Stamina still recovers gently while shielding since Aegis uses dedicated shieldHp!
        this.stamina = Math.min(this.maxStamina, this.stamina + 16 * dtSec);
        this.rig.setExpression('shield');
        this.scene.matter.body.setVelocity(this.body, {
          x: this.body.velocity.x * (grounded ? 0.76 : 0.96),
          y: this.body.velocity.y,
        });
        if (this.shieldHp <= 0.5) {
          this.triggerGuardBreak();
        }
      } else {
        const justDroppedForDodge = this.shieldActive && input.dashPressed;
        this.shieldActive = false;
        if (this.shieldRegenDelayMs <= 0 && this.shieldBrokenCooldownMs <= 0) {
          const aegisRegen = (this.inRestZone ? 38 : 24) * rageSpeedMult;
          this.shieldHp = Math.min(
            this.maxShieldHp,
            this.shieldHp + aegisRegen * dtSec
          );
        }
        const stamRegen = (this.inRestZone ? 54 : 30) * rageSpeedMult;
        this.stamina = Math.min(
          this.maxStamina,
          this.stamina + stamRegen * dtSec
        );

        // Out-of-Shield Spot-Dodge / Shield-Roll bonus invulnerability!
        //
        // Pillar 6 fix: this previously fired on shield-drop + dash alone, so
        // rolling in completely empty air still awarded `AEGIS ROLL!` and bonus
        // i-frames — the reported phantom trigger. The reward now requires an
        // active threat actually intersecting the shield arc. The ordinary dash
        // is untouched; only the *bonus* needs something real to dodge.
        if (justDroppedForDodge && this.dashCooldownMs <= 0) {
          const threat = opts.queryShieldThreat?.(this) ?? null;
          const guard = shouldAwardGuardReward({
            fighterX: this.x,
            fighterY: this.y,
            shieldNormalX: this.aimX,
            shieldNormalY: this.aimY,
            threat,
          });
          if (guard.award) {
            this.dashInvulnMs = Math.max(this.dashInvulnMs, 285);
            this.juice.comicPopup(
              this.x,
              this.y - 30,
              'AEGIS ROLL!',
              '#74f2ff',
              18
            );
          }
        }

        // Surface-relative horizontal acceleration + slope gravity + airborne momentum conservation!
        const dtStep = Math.min(3, Math.max(0.2, dt / 16.667));
        const syrupMult = this.syrupSlowMs > 0 ? 0.68 : 1.0;
        // ── Pillar 7: material-dependent ground friction ──────────────────────
        // Ice was the only surface with any traction model, and it was a single
        // hardcoded pair of literals. `surfaceFrictionFor` now supplies a real
        // Coulomb-ish coefficient plus a matching acceleration multiplier, so a
        // frozen sheet both slides further AND accelerates more sluggishly,
        // while the default deck keeps its exact authored feel (accelMult 1.0).
        // `rubber` and `grate` are resolved here too and are ready for any arena
        // that reports them; today's `SurfaceHazardKind` only distinguishes ice.
        const surfaceMat: SurfaceMaterial = this.onIceSurface ? 'ice' : 'deck';
        const surfaceFric = surfaceFrictionFor(surfaceMat);
        const moveMax =
          (this.isBoss ? 6.2 : this.spec.speed) *
          (this.isMinion ? 0.85 : 1) *
          rageSpeedMult *
          syrupMult *
          (this.inWater ? 0.72 : 1.0) *
          (grounded ? surfaceFric.accelMult : 1.0);
        const surfVx = grounded ? groundInfo.supportVx : 0;
        const slopePush = grounded
          ? Math.sin(groundInfo.slopeAngle) * 0.54 * dtStep
          : 0;
        const curVx = this.body.velocity.x;
        const apexBoost =
          !grounded && Math.abs(this.body.velocity.y) < 2.8 ? 1.28 : 1.0;
        const accel = (grounded ? 0.45 : 0.31) * apexBoost;

        if (Math.abs(input.moveX) > 0.08) {
          const targetVx = surfVx + input.moveX * moveMax;
          // Preserve high-speed airborne blast / recoil / bunny-hop momentum when pressing with velocity!
          const sameAirDir =
            !grounded &&
            Math.sign(curVx) === Math.sign(input.moveX) &&
            Math.abs(curVx) > Math.abs(targetVx);
          const nextVx = sameAirDir
            ? curVx
            : Phaser.Math.Linear(curVx, targetVx, accel) + slopePush;
          this.scene.matter.body.setVelocity(this.body, {
            x: nextVx,
            y: this.body.velocity.y,
          });
          if (
            this.loadout.shape === 'circle' ||
            this.loadout.shape === 'donut'
          ) {
            this.scene.matter.body.setAngularVelocity(
              this.body,
              input.moveX * 0.28
            );
          }
        } else if (grounded) {
          // Brake relative to the moving/rocking platform surface (or SKATE if standing on Frozen Ice Sheet!)
          const relVx = curVx - surfVx;
          // Per-tick velocity retention derived from the friction coefficient:
          // the deck's mu 0.85 reproduces the authored 0.80 retention exactly,
          // and ice's mu 0.16 lands at ~0.96 (a long, readable slide).
          const brakeDecay = Phaser.Math.Clamp(
            1 - surfaceFric.mu * 0.235,
            0.5,
            0.99
          );
          const nextVx = surfVx + relVx * brakeDecay + slopePush;
          this.scene.matter.body.setVelocity(this.body, {
            x: nextVx,
            y: this.body.velocity.y,
          });

          // Skid sparks when braking hard across a low-grip surface.
          this.skidSparkCooldownMs = Math.max(0, this.skidSparkCooldownMs - dt);
          if (
            this.skidSparkCooldownMs <= 0 &&
            shouldEmitSkidSparks(
              surfaceFric,
              stepToPxPerSec(Math.abs(relVx)),
              true
            )
          ) {
            this.skidSparkCooldownMs = 90;
            this.juice.impactBurst(
              this.x - Math.sign(relVx) * 12,
              this.y + 20,
              surfaceMat === 'ice' ? 0x74f2ff : 0xffd32a,
              4
            );
          }
        }

        // Tactile Wall-Slide Friction when pressing against a vertical wall while falling!
        const pressingIntoWall =
          !grounded &&
          this.wallSlideNormalX !== 0 &&
          input.moveX * this.wallSlideNormalX < -0.22 &&
          this.body.velocity.y > 2.2 &&
          !this.meteorSlamming;
        if (pressingIntoWall) {
          const slideCap = this.loadout.shape === 'cog' ? 2.1 : 3.4;
          this.scene.matter.body.setVelocity(this.body, {
            x: this.body.velocity.x,
            y: Math.min(this.body.velocity.y, slideCap),
          });
          if (this.wallDustTimerMs <= 0) {
            this.wallDustTimerMs = 110;
            this.juice.impactBurst(
              this.x - this.wallSlideNormalX * 24,
              this.y + 8,
              0xdfe4ea,
              3
            );
          }
        }

        // BOOMER PASSIVE (AERO GLIDE): Hold Up while falling in midair for smooth boomerang gliding!
        if (
          !grounded &&
          this.loadout.shape === 'crescent' &&
          input.moveY < -0.35 &&
          this.body.velocity.y > 2.6 &&
          !this.meteorSlamming
        ) {
          this.scene.matter.body.setVelocity(this.body, {
            x: this.body.velocity.x * 1.015,
            y: 2.6,
          });
        }

        // Fast-fall / Dive control when holding Down in midair!
        if (!grounded && input.moveY > 0.65 && !this.meteorSlamming) {
          this.scene.matter.body.setVelocity(this.body, {
            x: this.body.velocity.x,
            y: Math.max(this.body.velocity.y, 11),
          });
        }

        // Mid-Air METEOR SLAM (Hold Down + Press Dash in midair — so Down+Shoot always fires cleanly!)
        if (
          !grounded &&
          input.moveY > 0.55 &&
          input.dashPressed &&
          !this.meteorSlamming &&
          this.stamina >= 18
        ) {
          this.stamina -= 18;
          this.meteorSlamming = true;
          this.dashCooldownMs = 360;
          this.scene.matter.body.setVelocity(this.body, {
            x: this.body.velocity.x * 0.4,
            y: 25,
          });
          this.rig.setExpression('fierce');
          this.rig.triggerSquash(0.68, 1.45, 220);
          sound.playDash();
          this.juice.comicPopup(this.x, this.y - 28, 'DIVE!!', '#ff9f43', 22);
        } else {
          // Snappy Ground Jump + Reliable Air Double-Jump + Wall-Kick + Water Thrash!
          // ZERO stamina lockout on jumps so jumping & double-jumping NEVER fail mid-fight!
          const maxJumps = this.loadout.shape === 'shuriken_body' ? 3 : 2;
          // Pillar 7: gated on the strict geometric test, not merely on "a solid
          // was touching my side". Thin floating ledges and one-way shelves are
          // rejected by height, grounded and overhead-pinned states are rejected,
          // and the 180ms per-wall cooldown stops endless re-triggering.
          const canWallJump =
            !grounded && this.coyoteMs <= 0 && this.wallKickEligible;
          const canWaterThrash = !grounded && this.inWater;
          const allowAir = input.airJumpAllowed !== false;
          const canJump =
            canWallJump ||
            canWaterThrash ||
            this.coyoteMs > 0 ||
            (allowAir && this.jumpCount < maxJumps);

          const wantsBufferedJump =
            this.jumpBufferMs > 0 &&
            (grounded || this.coyoteMs > 0 || canWallJump);
          if ((input.jumpPressed || wantsBufferedJump) && canJump) {
            this.jumpBufferMs = 0;
            this.variableJumpActive = true;
            if (canWallJump) {
              this.stamina = Math.max(0, this.stamina - 4);
              const jf = (this.isBoss ? 15.8 : this.spec.jumpForce) * 0.98;
              // Authentic diagonal vault: cleanly outward AND upward, rather than
              // the near-horizontal nudge that left fighters stuck against the
              // ledge. The fighter's own per-class jump force is kept as a floor
              // so HEAVY shapes don't lose wall-kick height.
              const kick = computeWallKickImpulse(this.wallSlideNormalX);
              const kickX = pxPerSecToStep(kick.vx);
              const kickY = -Math.max(jf, pxPerSecToStep(Math.abs(kick.vy)));
              this.wallKickTimerMs = 0;
              this.wallKickCooldownMs = WALL_KICK_COOLDOWN_MS;
              this.scene.matter.body.setVelocity(this.body, {
                x: kickX,
                y: kickY,
              });
              this.scene.matter.body.setAngularVelocity(
                this.body,
                this.wallSlideNormalX * 0.24
              );
              this.jumpCount = Math.min(this.jumpCount, 1); // grants recovery air-jump after wall kick!
              this.rig.triggerSquash(0.7, 1.36, 185);
              this.juice.impactBurst(
                this.x - this.wallSlideNormalX * 24,
                this.y,
                0x70e1f5,
                6
              );
              this.juice.comicPopup(this.x, this.y - 30, 'WALL KICK!', '#70e1f5', 19);
              sound.playJump();
            } else if (canWaterThrash) {
              this.stamina = Math.max(0, this.stamina - 5);
              const jf = (this.isBoss ? 15.2 : this.spec.jumpForce) * 0.94;
              this.scene.matter.body.setVelocity(this.body, {
                x: this.body.velocity.x * 1.05,
                y: -jf,
              });
              this.rig.triggerSquash(0.74, 1.32, 180);
              this.juice.impactBurst(this.x, this.y + 16, 0x48dbfb, 7);
              sound.playJump();
            } else {
              const isAirJump = this.coyoteMs <= 0 && this.jumpCount > 0;
              if (isAirJump) {
                this.stamina = Math.max(0, this.stamina - 6);
              }
              this.coyoteMs = 0;
              this.jumpCount++;
              const deckBoostY =
                !isAirJump && grounded && groundInfo.supportVy < -0.5
                  ? groundInfo.supportVy * 0.65
                  : 0;
              const jf =
                (this.isBoss ? 16.0 : this.spec.jumpForce) *
                (isAirJump ? 0.95 : 1);
              const redirectVx =
                isAirJump && Math.abs(input.moveX) > 0.2
                  ? Phaser.Math.Linear(
                      this.body.velocity.x,
                      input.moveX * this.spec.speed,
                      0.65
                    )
                  : this.body.velocity.x;
              this.scene.matter.body.setVelocity(this.body, {
                x: redirectVx,
                y: -jf + deckBoostY,
              });
              if (isAirJump && this.loadout.shape === 'shuriken_body') {
                this.scene.matter.body.setAngularVelocity(
                  this.body,
                  (this.aimX >= 0 ? 1 : -1) * 0.38
                );
              }
              this.rig.triggerSquash(0.72, 1.34, 180);
              const jumpFootY = this.y + (this.isBoss ? 58 : 28);
              this.juice.dustPuff(
                this.x - 10,
                jumpFootY,
                -0.8,
                isAirJump ? 0.65 : 0.85
              );
              this.juice.dustPuff(
                this.x + 10,
                jumpFootY,
                0.8,
                isAirJump ? 0.65 : 0.85
              );
              sound.playJump();
            }
          }

          // Anime Burst Dash + Body-Slam Tackle!
          if (
            input.dashPressed &&
            this.dashCooldownMs <= 0 &&
            this.stamina >= 24
          ) {
            this.stamina -= 24;
            const isVolt = this.loadout.shape === 'lightning';
            const isPhantom = this.loadout.shape === 'ghost';
            const isKunoichi = this.loadout.shape === 'shuriken_body';
            this.dashCooldownMs = isVolt ? 330 : 440;
            this.dashInvulnMs = isPhantom ? 430 : 260;

            const dLen = Math.hypot(this.aimX, this.aimY) || 1;
            const dx = this.aimX / dLen;
            const dy = this.aimY / dLen;
            const dashSpeedMult = isVolt ? 1.26 : 1.0;

            this.scene.matter.body.setVelocity(this.body, {
              x: dx * 17.2 * dashSpeedMult,
              y: dy * 11.4 * dashSpeedMult - 2.0,
            });
            if (isKunoichi) {
              this.scene.matter.body.setAngularVelocity(
                this.body,
                (dx >= 0 ? 1 : -1) * 0.38
              );
            }
            if (isVolt) {
              this.juice.impactBurst(this.x, this.y, 0x74f2ff, 8);
            }
            this.rig.setExpression('fierce');
            this.rig.triggerSquash(1.42, 0.68, 190);
            sound.playDash();

            const tex = getColoredShapeTexture(
              this.scene,
              this.loadout.shape,
              this.loadout.colorHex,
              this.isBoss,
              false,
              this.loadout.skin,
              this.loadout.accentColorHex
            );
            const auraSpec = getAuraSpec(this.loadout.aura);
            const dashCol =
              this.loadout.aura && this.loadout.aura !== 'none'
                ? auraSpec.dashHex
                : this.loadout.colorHex;
            if (this.loadout.aura && this.loadout.aura !== 'none') {
              this.juice.impactBurst(this.x, this.y, auraSpec.colorHex, 5);
            }
            for (let i = 0; i < 3; i++) {
              this.scene.time.delayedCall(i * 42, () => {
                if (this.alive) {
                  this.juice.dashAfterimage(
                    this.x,
                    this.y,
                    tex,
                    dashCol,
                    this.body.angle,
                    this.scaleMultiplier
                  );
                }
              });
            }
          }

          // YEET Throw Weapon
          if (input.throwPressed) {
            opts.onThrowWeapon(this);
          }

          // Attack / Shoot
          if (
            (input.attackPressed ||
              (input.attackHeld &&
                (this.weaponId === 'laser' ||
                  this.weaponId === 'staff' ||
                  this.weaponId === 'ice_ray' ||
                  this.weaponId === 'tesla' ||
                  this.weaponId === 'flamethrower' ||
                  this.weaponId === 'drill' ||
                  this.weaponId === 'smart_rifle' ||
                  this.weaponId === 'minigun' ||
                  this.weaponId === 'boxing' ||
                  this.weaponId === 'sword' ||
                  this.weaponId === 'saber' ||
                  this.weaponId === 'katana' ||
                  this.weaponId === 'mage_staff'))) &&
            this.attackCooldownMs <= 0 &&
            // Perfectly parried attackers are guard-broken: `canAttack = false`
            // for the stagger duration, so the defender reliably wins the frame
            // advantage instead of being counter-hit 0.7s later.
            this.guardBrokenMs <= 0
          ) {
            this.rig.setExpression('fierce');
            opts.onAttack(this);
          } else if (this.dashInvulnMs <= 0) {
            // Preserve 1.0s physical hit-reaction expression phases ('hurt' -> 'fierce' -> 'idle')!
            if (this.hitReactionTimerMs > 540) {
              this.rig.setExpression('hurt');
            } else if (this.hitReactionTimerMs > 120) {
              this.rig.setExpression('fierce');
            } else {
              this.rig.setExpression('idle');
            }
          }
        }
      }
    }

    // Real Newtonian/Aerodynamic Drag, Magnus Lift & Ground Skid Friction (runs unconditionally, even during stunMs > 0!)
    if (this.frozenMs <= 0) {
      const tuning = getPhysicsTuning();
      const dtAero = Math.min(3, Math.max(0.2, dt / 16.667));
      const omega = this.body.angularVelocity;
      let vx = this.body.velocity.x;
      let vy = this.body.velocity.y;
      if (!grounded && Math.abs(omega) > 0.08) {
        const magK = 0.012 * dtAero;
        const nvx = vx - vy * omega * magK;
        const nvy = vy + vx * omega * magK;
        vx = nvx;
        vy = nvy;
      }
      const inHitStagger = this.stunMs > 0 || this.hitReactionTimerMs > 450;
      const damped = stepRealVelocityDamping(
        vx,
        vy,
        dtSec,
        grounded,
        this.onIceSurface,
        inHitStagger
      );
      this.scene.matter.body.setVelocity(this.body, {
        x: damped.vx,
        y: damped.vy,
      });

      // Ground skid dust puffs when sliding back from a heavy blow!
      if (
        damped.skidding &&
        (this.stunMs > 0 || this.hitReactionTimerMs > 300) &&
        this.stepDustMs <= 0
      ) {
        this.stepDustMs = 85;
        const footY = this.y + (this.isBoss ? 58 : 28);
        this.juice.dustPuff(this.x, footY, -Math.sign(damped.vx), 0.78);
      }

      if (this.loadout.shape !== 'circle' && this.loadout.shape !== 'donut') {
        const springPower = grounded
          ? this.loadout.shape === 'capsule' || this.loadout.shape === 'anvil'
            ? 0.12
            : 0.072
          : 0.022;
        const damp = grounded ? 0.82 : 0.94;
        const angleDiff = Phaser.Math.Angle.Wrap(-this.body.angle);
        this.scene.matter.body.setAngularVelocity(
          this.body,
          Phaser.Math.Clamp(
            omega * damp + angleDiff * springPower,
            -tuning.maxSpinRadPerStep,
            tuning.maxSpinRadPerStep
          )
        );
      }
    }

    // Recharge Weapon Mana / Battery / Refill bar AFTER reload delay completes!
    if (this.weaponId) {
      const wSpec = WEAPONS[this.weaponId];
      if (
        this.weaponReloadDelayMs <= 0 &&
        wSpec.rechargePerSec > 0 &&
        this.weaponCharge < this.maxWeaponCharge
      ) {
        const mult =
          this.spec.manaBonus *
          (this.inRestZone ? 1.75 : 1) *
          (this.overdriveMs > 0 ? 1.65 : 1) *
          opts.manaRateMult;
        this.weaponCharge = Math.min(
          this.maxWeaponCharge,
          this.weaponCharge + wSpec.rechargePerSec * mult * dtSec
        );
      }
    }

    if (this.stamina < 22) {
      this.sweatTimerMs -= dt;
      if (this.sweatTimerMs <= 0) {
        this.sweatTimerMs = 680;
        this.juice.spawnSweatDrop(this.x, this.y);
      }
    }

    // Grounded knockback smoke + chromatic silhouette ghost afterimages during heavy blows!
    const launchSpd = Math.hypot(this.body.velocity.x, this.body.velocity.y);
    if (launchSpd > 9.5 && (this.stunMs > 0 || this.frozenMs > 0 || this.hitReactionTimerMs > 450)) {
      this.smokeTimerMs -= dt;
      if (this.smokeTimerMs <= 0) {
        this.smokeTimerMs = 48;
        this.juice.knockbackSmoke(this.x, this.y, this.smokeColorHex);
      }
      if (launchSpd > 10.5 && this.knockAfterimageTimerMs <= 0) {
        this.knockAfterimageTimerMs = 68;
        const tex = getColoredShapeTexture(
          this.scene,
          this.loadout.shape,
          this.loadout.colorHex,
          this.isBoss,
          false,
          this.loadout.skin,
          this.loadout.accentColorHex
        );
        this.juice.dashAfterimage(
          this.x,
          this.y,
          tex,
          this.smokeColorHex,
          this.body.angle,
          this.scaleMultiplier
        );
      }
    }

    this.rig.update(
      dt,
      this.x,
      this.y,
      this.body.angle,
      this.aimX,
      this.aimY,
      this.hp / this.maxHp,
      this.shieldActive,
      this.shieldActive
        ? this.shieldHp / this.maxShieldHp
        : this.stamina / this.maxStamina,
      (this.isMinion ? 0.78 : 1) * this.scaleMultiplier,
      this.overdriveMs > 0,
      this.frozenMs > 0,
      this.magnetizedMs > 0,
      this.pancakedMs > 0,
      this.isHuman
    );

    this.updateOverheadHud();
  }

  triggerGuardBreak(): void {
    this.shieldActive = false;
    this.shieldHp = 0;
    this.shieldBrokenCooldownMs = 2400;
    this.stunMs = 1220;
    sound.playGlassCrack();
    this.juice.comicPopup(this.x, this.y - 34, 'GUARD CRUSH!!', '#ff4757', 27);
    this.juice.impactBurst(this.x, this.y, 0x00f5d4, 14);
  }

  takeHit(opts: {
    damage: number;
    knockX: number;
    knockY: number;
    attacker?: Fighter | null;
    bypassShield?: boolean;
    shieldDamageMult?: number;
    comicWord?: string;
    spinTorque?: number;
    hitPointX?: number;
    hitPointY?: number;
    sourceLabel?: string;
    sourceIconKey?: string;
  }): boolean {
    if (!this.alive || this.dashInvulnMs > 0) return false;
    // Pillar 10: pin i-frames. Bypasses nothing else — a normal clean hit still
    // lands the moment the window expires.
    if (this.invulnerableMs > 0) return false;
    // Hazards and blasts arrive with `bypassShield`; three of them inside one
    // window means the fighter is pinned inside something they cannot leave.
    if (opts.bypassShield) {
      if (this.hazardWindowMs <= 0) this.hazardHitsInWindow = 0;
      this.hazardHitsInWindow += 1;
      this.hazardWindowMs = 900;
    }

    if (this.shieldActive && !opts.bypassShield) {
      // Frame-1 190ms Perfect Parry guards 360°; sustained Directional Aegis guards front ~210° arc!
      let blockedByArc = true;
      if (this.shieldStartupMs <= 0) {
        const srcX = opts.hitPointX ?? opts.attacker?.x;
        const srcY = opts.hitPointY ?? opts.attacker?.y;
        if (
          srcX !== undefined &&
          srcY !== undefined &&
          Math.hypot(srcX - this.x, srcY - this.y) > 16
        ) {
          const incomingAng = Math.atan2(srcY - this.y, srcX - this.x);
          const angDiff = Math.abs(
            Phaser.Math.Angle.Wrap(incomingAng - this.aimAngle)
          );
          // Attacks striking directly into the exposed back (>118 deg off shield angle) cross-up!
          if (angDiff > 2.06) {
            blockedByArc = false;
          }
        }
      }

      if (blockedByArc) {
        this.stats.blocksDone++;
        if (this.shieldStartupMs > 0) {
          // PERFECT PARRY!! Zero shield loss, +24 Aegis restore, Overdrive surge & attacker counter-stun!
          this.shieldStartupMs = 0;
          this.shieldHp = Math.min(this.maxShieldHp, this.shieldHp + 24);
          this.stamina = Math.min(this.maxStamina, this.stamina + 18);
          this.addOverdrive(28);
          if (this.loadout.shape === 'cross') {
            this.hp = Math.min(this.maxHp, this.hp + 14);
            this.displayHp = Math.max(this.displayHp, this.hp);
            this.juice.comicPopup(this.x, this.y - 62, '+14 HOLY MEND!', '#2ed573', 20);
          }
          sound.playUnlock();
          // Pillar 2 — PERFECT PARRY!!: +0.30 trauma plus a tiny 1.04x zoom-punch,
          // so a read-and-punish moment physically snaps the frame without coming
          // anywhere near the 0.75 of a K.O. launch.
          this.juice.trauma(TRAUMA_PERFECT_PARRY, { zoomPunch: true });
          this.juice.parryGlareFlash(this.x, this.y, 0xffd32a);
          this.juice.impactBurst(this.x, this.y, 0xffd32a, 12);
          this.juice.comicPopup(
            this.x,
            this.y - 34,
            'PERFECT PARRY!!',
            '#ffd32a',
            26
          );
          if (
            opts.attacker &&
            opts.attacker.alive &&
            Math.hypot(opts.attacker.x - this.x, opts.attacker.y - this.y) < 145
          ) {
            // Pillar 6: strong outward impulse (420-560 px/s away from the
            // defender) plus a 0.60s guard-broken stagger. The old fixed 560ms
            // stun with a knock-derived pushback let the attacker recover and
            // land a counter-hit, which is the reported bug.
            const counter = resolveParryMelee({
              defenderX: this.x,
              defenderY: this.y,
              attackerX: opts.attacker.x,
              attackerY: opts.attacker.y,
              attackMomentum:
                opts.attacker.spec.mass *
                stepToPxPerSec(
                  Math.hypot(
                    opts.attacker.body.velocity.x,
                    opts.attacker.body.velocity.y
                  )
                ),
            });
            opts.attacker.stunMs = Math.max(
              opts.attacker.stunMs,
              counter.staggerMs
            );
            opts.attacker.guardBrokenMs = Math.max(
              opts.attacker.guardBrokenMs,
              GUARD_BREAK_STAGGER_MS
            );
            this.scene.matter.body.setVelocity(opts.attacker.body, {
              x: Phaser.Math.Clamp(
                pxPerSecToStep(counter.dirX * counter.pushbackPxS),
                -32,
                32
              ),
              y: Phaser.Math.Clamp(
                pxPerSecToStep(counter.dirY * counter.pushbackPxS) - 4,
                -32,
                32
              ),
            });
            this.scene.matter.body.setAngularVelocity(opts.attacker.body, 0);
          }
          // Crisp 75ms parry hitstop on the two combatants only.
          this.onImpactFreeze?.(
            this,
            opts.attacker ?? null,
            PARRY_HITSTOP_MS
          );
          return false;
        }

        const breakerMult = opts.shieldDamageMult ?? 1.0;
        const aegisArmor = this.loadout.shape === 'octagon' ? 0.72 : 1.0;
        const shieldLoss = Math.max(
          8,
          opts.damage * 0.65 * breakerMult * aegisArmor
        );

        // ── Pillar 6: a shield is not an immovable brick wall ──────────────────
        // The block used to slam the defender to `knockX * 0.24 / knockY * 0.16`,
        // a fixed push-through that ignored both the shield's facing and the
        // incoming angle. `resolveShieldBlock` resolves the contact properly: the
        // defender slides *along* the shield face at 0.45x the tangential impulse
        // (braced to 0.55x of that when grounded) and only the normal component
        // is absorbed, so a glancing blow skids sideways instead of stopping dead.
        const impulseXPxS = stepToPxPerSec(opts.knockX);
        const impulseYPxS = stepToPxPerSec(opts.knockY);
        const impulseMag = Math.hypot(impulseXPxS, impulseYPxS);
        const block = resolveShieldBlock({
          impulseX: impulseXPxS,
          impulseY: impulseYPxS,
          shieldNormalX: this.aimX,
          shieldNormalY: this.aimY,
          shieldEnergy: this.shieldHp,
          // Calibrated so `energySpent` reproduces the authored damage-based
          // shield loss exactly: the physical slide is added without rebalancing
          // how long a guard lasts.
          energyCostPerImpulse:
            impulseMag > 1e-6
              ? shieldLoss / impulseMag
              : SHIELD_ENERGY_PER_IMPULSE,
          grounded: this.isGrounded(),
        });
        this.shieldHp = Math.max(0, this.shieldHp - shieldLoss);
        this.shieldRegenDelayMs = 780;
        sound.playShieldBlock();
        this.juice.impactBurst(
          this.x + this.aimX * 26,
          this.y + this.aimY * 26,
          breakerMult >= 2.0 ? 0xff9f43 : 0x00f5d4,
          7
        );
        this.juice.comicPopup(
          this.x,
          this.y - 30,
          breakerMult >= 2.0 ? 'HEAVY GUARD!' : 'AEGIS BLOCK!',
          breakerMult >= 2.0 ? '#ffbe0b' : '#00f5d4',
          20
        );
        // Tangential slide plus a heavily damped normal push.
        this.scene.matter.body.setVelocity(this.body, {
          x: Phaser.Math.Clamp(
            pxPerSecToStep(block.slideX) + opts.knockX * 0.1,
            -32,
            32
          ),
          y: Phaser.Math.Clamp(
            pxPerSecToStep(block.slideY) + opts.knockY * 0.08,
            -32,
            32
          ),
        });
        if (block.brokeShield || this.shieldHp <= 0) {
          this.triggerGuardBreak();
        }
        return false;
      } else {
        // Rear Cross-Up pierced behind Directional Aegis!
        this.shieldActive = false;
        this.juice.comicPopup(this.x, this.y - 54, 'CROSS-UP!!', '#ff6b81', 21);
      }
    }

    // Passive Vanguard Front Armor when wielding Bastion Tower Shield (`aegis_shield`)!
    let passiveTowerMitigation = 1.0;
    if (this.weaponId === 'aegis_shield' && !opts.bypassShield) {
      const srcX = opts.hitPointX ?? opts.attacker?.x;
      const srcY = opts.hitPointY ?? opts.attacker?.y;
      if (srcX !== undefined && srcY !== undefined) {
        const inc = Math.atan2(srcY - this.y, srcX - this.x);
        if (Math.abs(Phaser.Math.Angle.Wrap(inc - this.aimAngle)) <= 1.25) {
          passiveTowerMitigation = 0.55;
          sound.playShieldBlock();
        }
      }
    }

    const overdriveMult =
      opts.attacker && opts.attacker.overdriveMs > 0 ? 1.32 : 1.0;
    const finalDamage = opts.damage * overdriveMult * passiveTowerMitigation;

    this.smokeColorHex = opts.attacker
      ? opts.attacker.loadout.colorHex
      : this.loadout.colorHex;

    if (opts.attacker && opts.attacker.slot !== this.slot) {
      this.lastAttackerSlot = opts.attacker.slot;
      opts.attacker.stats.damageDealt += finalDamage;
      opts.attacker.addOverdrive(finalDamage * 0.85);
    }

    const tuning = getPhysicsTuning();
    this.stats.damageTaken += finalDamage;
    this.addOverdrive(finalDamage * 0.65);
    this.ghostHoldMs = 260;
    this.hp = Math.max(0, this.hp - finalDamage);
    // Pillar 10: cap the CHAIN, not the fighter. Once 900ms of hitstun has been
    // served back-to-back the remaining ask truncates to 0, so no combination of
    // attacks — including the drill's rapid grind ticks — can hold a player down
    // indefinitely.
    this.stunMs = Math.max(
      this.stunMs,
      resolveConsecutiveHitstun(
        Phaser.Math.Clamp(
          tuning.hitStunBaseMs + finalDamage * tuning.hitStunPerDamageMs,
          155,
          tuning.hitStunMaxMs
        ),
        this.hitstunServedMs
      )
    );
    this.hitReactionTimerMs = Math.max(
      this.hitReactionTimerMs,
      tuning.hitReactionDurationMs
    );

    // Newtonian / Grounded Mass-Proportional Knockback Impulse (p = J / m)!
    const cryoSlapMult = this.frozenMs > 0 ? 1.38 : 1.0;
    const armorMult =
      this.loadout.shape === 'octagon'
        ? 0.78
        : this.loadout.shape === 'pentagon'
          ? 0.84
          : 1.0;
    const skyAssassinMult =
      opts.attacker &&
      opts.attacker.loadout.shape === 'diamond' &&
      !opts.attacker.isGrounded()
        ? 1.15
        : 1.0;
    const extraMult =
      overdriveMult * cryoSlapMult * armorMult * skyAssassinMult;
    // Boss damage mass on the recalibrated scale (was 10.0 on the old scale).
    const effectiveMass = this.isBoss ? 3.09 : this.spec.mass;
    const hpRatioAfterHit = Phaser.Math.Clamp(this.hp / this.maxHp, 0, 1);

    if (this.frozenMs > 0 && finalDamage >= 26) {
      this.frozenMs = Math.min(this.frozenMs, 550);
      sound.playGlassCrack();
      this.juice.impactBurst(this.x, this.y, 0x74f2ff, 12);
    }

    // Balanced weight-scaled launch impulse:
    //   (base + base * scaling * missingHp) / (targetMass * 0.65 + 0.35)
    // so HEAVY fighters shrug off light jabs without becoming un-launchable at
    // low HP, and light SPEED/BOUNCE fighters get knocked away cleanly.
    //
    // The soft-knee compression is applied to the RAW weapon magnitude exactly as
    // the previous solver did — it is one of the "capped safely" stability clamps
    // that stops an extreme authored knockback from crossing the arena in one hit.
    const rawDirMag = Math.hypot(opts.knockX, opts.knockY);
    const kneedMag = rawDirMag > 26 ? 26 + (rawDirMag - 26) * 0.58 : rawDirMag;
    const kneeRatio = rawDirMag > 0.001 ? kneedMag / rawDirMag : 1;
    const kbSolved = computeWeightScaledKnockback({
      weaponBaseKnockback: rawDirMag * kneeRatio,
      weaponKnockbackScaling:
        rawDirMag * kneeRatio * tuning.damageKnockbackScaling,
      missingHpRatio: Phaser.Math.Clamp(1 - hpRatioAfterHit, 0, 1),
      targetMass: effectiveMass,
      extraMultiplier: extraMult,
    });
    const launchVec = knockbackVector(
      kbSolved.magnitude * tuning.knockbackGlobalScale,
      opts.knockX,
      opts.knockY
    );
    let rawVx = launchVec.x;
    let rawVy = launchVec.y;

    // Survival Directional Influence (DI): up to ±18° of perpendicular trajectory
    // bend, with authority fading across 420–660 px/s so DI rewards skilled
    // survival and upper-corner escape without overriding a massive smash hit.
    // The launch vector is in Matter step units; DI reasons in px/s.
    const rawMag = Math.hypot(rawVx, rawVy);
    const diLen = Math.hypot(this.lastMoveX, this.lastMoveY);
    if (rawMag > 1.5 && diLen > 0.35 && Number.isFinite(rawMag)) {
      const di = applyDirectionalInfluence(
        stepToPxPerSec(rawVx),
        stepToPxPerSec(rawVy),
        this.lastMoveX / diLen,
        this.lastMoveY / diLen
      );
      if (Math.abs(di.appliedDegrees) > 0.5) {
        rawVx = pxPerSecToStep(di.x);
        rawVy = pxPerSecToStep(di.y);
        this.juice.diStreak(this.x, this.y, Math.atan2(di.y, di.x));
      }
    }

    // Real Newtonian Impulse: knockback ADDS to existing momentum (F = dp/dt),
    // never replaces it. Fighters preserve their velocity and get knocked
    // further with each successive hit — just like real physics.
    const preVx = this.body.velocity.x;
    const preVy = this.body.velocity.y;
    const maxStep = tuning.maxFighterSpeedStep;
    const nextVx = Phaser.Math.Clamp(preVx + rawVx, -maxStep, maxStep);
    const nextVy = Phaser.Math.Clamp(preVy + rawVy, -maxStep, maxStep);

    this.scene.matter.body.setVelocity(this.body, {
      x: Number.isFinite(nextVx) ? nextVx : 0,
      y: Number.isFinite(nextVy) ? nextVy : -4,
    });

    // Physical Off-Center Contact Torque (tau = r x J / I) with realistic spin cap!
    let computedTorque = opts.spinTorque !== undefined ? opts.spinTorque * 0.45 : undefined;
    if (
      computedTorque === undefined &&
      opts.hitPointX !== undefined &&
      opts.hitPointY !== undefined
    ) {
      const rx = opts.hitPointX - this.x;
      const ry = opts.hitPointY - this.y;
      const crossRJ = (rx * rawVy - ry * rawVx) / (this.isBoss ? 220 : 95);
      // Reference mass comes from tuning (was a hard-coded 3.6 on the old mass
      // scale). Because both the reference and `effectiveMass` were rescaled by
      // the same 0.309 factor, the resulting spin is unchanged.
      computedTorque = crossRJ * (tuning.referenceMass / effectiveMass);
    }
    const maxSpin = tuning.maxSpinRadPerStep;
    const rawSpin =
      this.body.angularVelocity * 0.35 +
      (computedTorque ??
        (Math.sign(rawVx || 1) * 0.12 + (Math.random() - 0.5) * 0.06));
    this.scene.matter.body.setAngularVelocity(
      this.body,
      Number.isFinite(rawSpin)
        ? Phaser.Math.Clamp(rawSpin, -maxSpin, maxSpin)
        : 0.12
    );

    // Hitstun also scales with launch magnitude, not only damage, so a heavy
    // launch always commits even when the damage number is small (body checks,
    // slams). Still capped by the shipped `hitStunMaxMs` so no hit can produce an
    // unbreakable zero-counterplay stunlock.
    const launchHitstunMs = computeHitstunMs(
      stepToPxPerSec(Math.hypot(rawVx, rawVy))
    );
    this.stunMs = Math.max(
      this.stunMs,
      resolveConsecutiveHitstun(
        Math.min(launchHitstunMs, tuning.hitStunMaxMs),
        this.hitstunServedMs
      )
    );

    // Real hitstop: freeze frames proportional to impact energy (damage + impulse),
    // clamped to 25–95ms. The battle scene freezes only these two combatants; the
    // camera, hazards, projectiles and everyone else keep simulating.
    this.onImpactFreeze?.(
      this,
      opts.attacker ?? null,
      computeHitstopMs(finalDamage, stepToPxPerSec(Math.hypot(rawVx, rawVy)))
    );

    this.rig.triggerHitFlash();
    const reactionIntensity = Phaser.Math.Clamp(
      0.38 + finalDamage / 72,
      0.42,
      1.32
    );
    this.rig.triggerImpactReaction(
      opts.knockX,
      opts.knockY,
      reactionIntensity,
      tuning.hitReactionDurationMs
    );

    // Resolve crystal-clear Damage Attribution (WHAT hit me, WHO fired it, and FROM WHERE!)
    const roundedDmg = Math.max(1, Math.round(finalDamage));
    const resolvedSourceLabel =
      opts.sourceLabel ??
      (opts.attacker?.weaponId
        ? WEAPONS[opts.attacker.weaponId].name
        : opts.attacker
        ? 'MELEE STRIKE'
        : opts.comicWord
        ? opts.comicWord.replace(/!+/g, '').trim()
        : 'ARENA HAZARD');
    const resolvedIconKey =
      opts.sourceIconKey ??
      (opts.attacker?.weaponId
        ? `weapon_${opts.attacker.weaponId}`
        : opts.attacker
        ? getHandTexture(this.scene, opts.attacker.loadout.handStyle)
        : 'ui_ico_hazard_tnt');
    const srcX = opts.hitPointX ?? opts.attacker?.x;
    const srcY = opts.hitPointY ?? opts.attacker?.y;

    this.lastDamageCause = opts.attacker && opts.attacker.slot !== this.slot
      ? `${resolvedSourceLabel} (${opts.attacker.name})`
      : resolvedSourceLabel;

    if (this.isHuman) {
      // 1. Flash Directional Red Threat Arc pointing directly toward what hit you!
      if (this.hurtArc && srcX !== undefined && srcY !== undefined) {
        const threatAng = Math.atan2(srcY - this.y, srcX - this.x);
        this.hurtArc
          .setPosition(this.x, this.y)
          .setRotation(threatAng)
          .setAlpha(0.96);
        this.hurtArcTimerMs = 520;

        // Subtle crisp 180ms threat-origin tracer if hit from range (> 90px away)
        const distSrc = Math.hypot(srcX - this.x, srcY - this.y);
        if (distSrc > 90 && distSrc < 900) {
          const tracer = this.scene.add
            .image(
              (srcX + this.x) * 0.5,
              (srcY + this.y) * 0.5,
              'ui_bar_red'
            )
            .setDisplaySize(distSrc, 2.8)
            .setAlpha(0.68)
            .setRotation(threatAng)
            .setDepth(37);
          this.scene.tweens.add({
            targets: tracer,
            alpha: 0,
            scaleY: 0.2,
            duration: 210,
            onComplete: () => tracer.destroy(),
          });
        }
      }

      // 2. Clean single non-stacking above-head damage pill (zero center-screen clutter!)
      if (!this.hurtFloatTxt || !this.hurtFloatTxt.active) {
        this.hurtFloatTxt = this.scene.add
          .text(this.x, this.y - 68, '', {
            fontFamily: '"Trebuchet MS", sans-serif',
            fontSize: '15px',
            fontStyle: 'bold',
            color: '#ff6b81',
            stroke: '#090b18',
            strokeThickness: 4.5,
            resolution: 2,
          })
          .setOrigin(0.5)
          .setDepth(52);
      }
      this.scene.tweens.killTweensOf(this.hurtFloatTxt);
      // Crisp world popup: a bare value (`-9`) or value + short combat verb
      // (`-22 RAMMED!`, `-10 DRILLED!`). Weapon names are never truncated into
      // this pill — that used to render `-9 • JUMBO SWIRL L`. Full attribution
      // lives in the HUD `LAST HIT` log, which is fed by `onDamageTaken` below.
      this.hurtFloatTxt
        .setText(formatDamagePopup(roundedDmg, opts.comicWord))
        .setPosition(this.x, this.y - 68)
        .setAlpha(1)
        .setScale(1.08);
      this.scene.tweens.add({
        targets: this.hurtFloatTxt,
        y: this.y - 92,
        scaleX: 1,
        scaleY: 1,
        alpha: 0,
        duration: 580,
        ease: 'Cubic.easeOut',
      });

      // 3. Emit to Live Personal Damage Breakdown Ticker under P1 HUD!
      this.onDamageTaken?.({
        id: Fighter.nextDmgEventId++,
        victimSlot: this.slot,
        amount: roundedDmg,
        sourceLabel: resolvedSourceLabel,
        attackerName:
          opts.attacker && opts.attacker.slot !== this.slot
            ? opts.attacker.name
            : undefined,
        iconKey: resolvedIconKey,
        accentHex: opts.attacker?.loadout.colorHex ?? 0xff4757,
        sourceX: srcX,
        sourceY: srcY,
        isKo: this.hp <= 0,
      });
    } else if (opts.attacker?.isHuman || finalDamage >= 44) {
      // Only pop comic words on AI bots when a HUMAN player landed the hit (eliminates AI-vs-AI text spam!)
      if (opts.comicWord) {
        this.juice.comicPopup(
          this.x,
          this.y - 38,
          formatDamagePopup(roundedDmg, opts.comicWord),
          finalDamage >= 34 ? '#ff4757' : '#ffd32a',
          finalDamage >= 34 ? 25 : 19
        );
      }
    }

    const humanInvolved = Boolean(this.isHuman || opts.attacker?.isHuman);
    this.juice.impactBurst(
      this.x,
      this.y,
      this.loadout.colorHex,
      humanInvolved ? (finalDamage >= 30 ? 10 : 6) : 3
    );

    return this.hp <= 0;
  }

  /** True while the `KO_LAUNCHING` ragdoll phase is in flight. */
  public get koLaunching(): boolean {
    return this.koLaunch.phase === 'launching';
  }

  /**
   * Pillar 9: begin a real `LAUNCHED!! K.O.!!` trajectory.
   *
   * The lethal blow's own momentum is preserved and, when it was too weak to read
   * as a launch, boosted to the 680 px/s floor with a -0.35 upward bias so the
   * body arcs off instead of crumpling. The ragdoll spins at 14 rad/s (sign
   * alternating by slot, so two KOs never look identical) and flies for 650-1100ms
   * scaled by launch speed.
   */
  public startKoLaunch(launch: KoLaunch, reasonWord: string): void {
    if (!this.alive) return;
    this.alive = false;
    this.hp = 0;
    this.koReasonWord = reasonWord;
    this.koLaunch = beginKoLaunch(launch);
    this.koPrevVx = this.body.velocity.x;
    this.koPrevVy = this.body.velocity.y;

    this.scene.matter.body.setVelocity(this.body, {
      x: Phaser.Math.Clamp(pxPerSecToStep(launch.vx), -32, 32),
      y: Phaser.Math.Clamp(pxPerSecToStep(launch.vy), -32, 32),
    });
    this.scene.matter.body.setAngularVelocity(
      this.body,
      pxPerSecToStep(launch.omega)
    );
    // Friction retention 1.0: the body skids and ricochets instead of sticking.
    if (launch.frictionRetention !== 1) {
      this.body.friction *= launch.frictionRetention;
    }

    // The flying body is no longer a combatant: no HUD, no guard, no reactions.
    this.shieldActive = false;
    this.stunMs = 0;
    this.frozenMs = 0;
    this.slipSpinMs = 0;
    this.hudRoot.setVisible(false);
    this.heroBeacon?.setVisible(false);
    this.hurtArc?.setVisible(false);
    this.rimHalo?.setVisible(false);
    this.contactShadow?.setVisible(false);
    this.hurtFloatTxt?.setVisible(false);

    // Held-back callout, so the words match what the body is actually doing.
    this.juice.comicPopup(
      this.x,
      this.y - 24,
      launch.boostedToMinimum ? 'LAUNCHED!!' : 'K.O. LAUNCH!!',
      '#ff4757',
      this.isBoss ? 46 : 34
    );
    sound.playKoSlowMo();
  }

  /**
   * Advance the ragdoll: count high-energy ricochets, keep the sprite glued to the
   * tumbling body, and resolve the launch.
   */
  public updateKoRagdoll(dt: number): void {
    if (!this.koLaunching) return;

    // ── Ricochet counting ─────────────────────────────────────────────────────
    // Matter resolves the bounce itself; a sign flip on an axis means a contact
    // was just resolved on that axis, so that axis carries the impact normal and
    // the pre-flip speed on it is the normal speed. Only impacts above
    // KO_BOUNCE_ENERGY_PX_S (330) count, so scraping a ledge can't shortcut the
    // dramatic exit.
    const cvx = this.body.velocity.x;
    const cvy = this.body.velocity.y;
    if (this.koPrevVx * cvx < 0 && Math.abs(this.koPrevVx) > 0.4) {
      const before = this.koLaunch.bounces;
      this.koLaunch = registerKoBounce(this.koLaunch, {
        normalSpeedPxS: stepToPxPerSec(Math.abs(this.koPrevVx)),
      });
      if (this.koLaunch.bounces > before) {
        this.juice.impactBurst(this.x, this.y, 0xff6b81, 8);
        sound.playBonk();
      }
    } else if (this.koPrevVy * cvy < 0 && Math.abs(this.koPrevVy) > 0.4) {
      const before = this.koLaunch.bounces;
      this.koLaunch = registerKoBounce(this.koLaunch, {
        normalSpeedPxS: stepToPxPerSec(Math.abs(this.koPrevVy)),
      });
      if (this.koLaunch.bounces > before) {
        this.juice.impactBurst(this.x, this.y, 0xff6b81, 8);
        sound.playBonk();
      }
    }
    this.koPrevVx = cvx;
    this.koPrevVy = cvy;

    // ── Resolve the phase ─────────────────────────────────────────────────────
    const res = resolveKoFinish(this.koLaunch, dt);
    this.koLaunch = res.state;
    if (res.finish.finish) {
      this.finishKoLaunch(res.finish.reason);
      return;
    }

    // ── Keep the rig glued to the tumbling body ───────────────────────────────
    this.rig.update(
      dt,
      this.x,
      this.y,
      this.body.angle,
      this.aimX,
      this.aimY,
      0,
      false,
      0,
      (this.isMinion ? 0.78 : 1) * this.scaleMultiplier,
      false,
      false,
      false,
      false,
      this.isHuman
    );
  }

  /** The launch resolved: now — and only now — the clean K.O. burst fires. */
  private finishKoLaunch(reason: KoFinish['reason']): void {
    if (reason === 'blast-zone') {
      // Flew clean out of the arena, so the dramatic exit gets the big burst.
      this.juice.impactBurst(this.x, this.y, 0xffd32a, 22);
      this.juice.spawnShockwaveRing({
        x: this.x,
        y: this.y,
        tint: 0xffd32a,
        startScale: 0.4,
        endScale: 3.1,
        durationMs: 420,
      });
      sound.playExplosion();
    }
    this.eliminate(
      reason === 'blast-zone' ? 'BLASTED OUT!!' : this.koReasonWord
    );
  }

  eliminate(reasonWord = 'KO!!'): void {
    if (!this.alive) return;
    this.alive = false;
    this.hp = 0;

    const auraSpec = getAuraSpec(this.loadout.aura);
    const shatterCol =
      this.loadout.aura && this.loadout.aura !== 'none'
        ? auraSpec.koHex
        : this.loadout.colorHex;
    this.juice.shatterFighter(
      this.x,
      this.y,
      shatterCol,
      this.isBoss
    );
    if (this.loadout.aura && this.loadout.aura !== 'none') {
      this.juice.impactBurst(this.x, this.y, auraSpec.colorHex, 14);
    }
    this.juice.comicPopup(
      this.x,
      this.y - 24,
      reasonWord,
      '#ff4757',
      this.isBoss ? 46 : 34
    );

    this.scene.matter.world.remove(this.body);
    this.rig.root.setVisible(false);
    this.hudRoot.setVisible(false);
    this.heroBeacon?.setVisible(false);
    this.hurtArc?.setVisible(false);
    this.rimHalo?.setVisible(false);
    this.contactShadow?.setVisible(false);
    this.hurtFloatTxt?.setVisible(false);
  }

  private updateOverheadHud(): void {
    const yOffset = this.isBoss ? -98 : -58 * this.scaleMultiplier;
    this.hudRoot.setPosition(this.x, this.y + yOffset);

    if (this.heroBeacon) {
      const pulse = 1 + Math.sin(this.scene.time.now * 0.008) * 0.07;
      this.heroBeacon
        .setPosition(this.x, this.y + 30 * this.scaleMultiplier)
        .setScale(HD_SCALE * pulse * this.scaleMultiplier);
    }
    if (this.hurtArc && this.hurtArcTimerMs > 0) {
      this.hurtArcTimerMs = Math.max(0, this.hurtArcTimerMs - 16.67);
      this.hurtArc
        .setPosition(this.x, this.y)
        .setAlpha((this.hurtArcTimerMs / 520) * 0.95);
    }

    const pLabel = `P${this.slot + 1}`;
    const baseDisplayName = this.isHuman
      ? this.name === pLabel
        ? `★ ${pLabel}`
        : `★ ${pLabel} • ${this.name}`
      : this.name;
    const nextStr =
      this.frozenMs > 0
        ? `${baseDisplayName} • ICE`
        : this.magnetizedMs > 0
        ? `${baseDisplayName} • MAG`
        : this.overdriveMs > 0
        ? `${baseDisplayName} • RAGE`
        : this.inRestZone && this.hp < this.maxHp - 1
        ? `${baseDisplayName} +HP`
        : baseDisplayName;
    if (nextStr !== this.lastLabelStr) {
      this.lastLabelStr = nextStr;
      this.nameLabel.setText(nextStr);
      const humanCol =
        this.slot === 0
          ? '#00f5d4'
          : this.slot === 1
            ? '#74f2ff'
            : this.slot === 2
              ? '#ffd32a'
              : '#ff9ff3';
      this.nameLabel.setColor(
        this.frozenMs > 0
          ? '#74f2ff'
          : this.magnetizedMs > 0
          ? '#ff6b81'
          : this.overdriveMs > 0
          ? '#ffd32a'
          : this.inRestZone && this.hp < this.maxHp - 1
          ? '#7bed9f'
          : this.isHuman
          ? humanCol
          : '#e2e8f0'
      );
    }

    const w = this.isBoss ? 116 : this.isMinion ? 44 : this.isHuman ? 64 : 50;
    const hpRatio = Phaser.Math.Clamp(this.hp / this.maxHp, 0, 1);
    const lagRatio = Phaser.Math.Clamp(this.displayHp / this.maxHp, 0, 1);
    const stamRatio = Phaser.Math.Clamp(this.stamina / this.maxStamina, 0, 1);

    this.hpLagBar.setDisplaySize(Math.max(0.5, w * lagRatio), 5);
    const hpTex = hpRatio > 0.35 ? 'ui_bar_green' : 'ui_bar_red';
    if (this.hpFillBar.texture.key !== hpTex) {
      this.hpFillBar.setTexture(hpTex);
    }
    this.hpFillBar.setDisplaySize(Math.max(0.5, w * hpRatio), 5);
    this.stamFillBar.setDisplaySize(Math.max(0.5, w * stamRatio), 3.5);

    if (this.weaponId) {
      const wSpec = WEAPONS[this.weaponId];
      const cRatio = Phaser.Math.Clamp(
        this.weaponCharge / this.maxWeaponCharge,
        0,
        1
      );
      const isReloading =
        this.weaponReloadDelayMs > 0 && this.weaponCharge < wSpec.costPerUse;
      const manaTex = isReloading ? 'ui_bar_gold' : 'ui_bar_cyan';
      if (this.manaFillBar.texture.key !== manaTex) {
        this.manaFillBar.setTexture(manaTex);
      }
      this.manaFillBar.setVisible(true);
      this.manaFillBar
        .setTint(isReloading ? 0xff9f43 : wSpec.color)
        .setAlpha(isReloading ? 0.78 : 1);
      this.manaFillBar.setDisplaySize(
        Math.max(2, w * (isReloading ? Math.max(cRatio, 0.18) : cRatio)),
        3.5
      );
    } else {
      this.manaFillBar.setVisible(false);
    }
  }

  destroy(): void {
    if (this.alive) {
      this.alive = false;
      this.scene.matter?.world?.remove(this.body);
    }
    this.rig.destroy();
    this.hudRoot.destroy(true);
    this.heroBeacon?.destroy();
    this.hurtArc?.destroy();
    this.rimHalo?.destroy();
    this.contactShadow?.destroy();
    this.hurtFloatTxt?.destroy();
  }
}
