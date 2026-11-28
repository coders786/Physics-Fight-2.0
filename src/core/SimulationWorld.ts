import RAPIER from '@dimforge/rapier2d-compat';
import {
  EntityManager,
  LAYER_DEBRIS_CHUNK,
  LAYER_FIGHTER_ENEMY,
  LAYER_FIGHTER_PLAYER,
  LAYER_HEAVY_PROP,
  LAYER_PICKUP_POD,
  LAYER_PROJECTILE,
  LAYER_SHARP_SHARD,
  LAYER_WORLD_BLOCKS,
  LAYER_WORLD_STATIC,
  makeInteractionGroups,
  type DestructibleJointRecord,
  type EntityId,
  type EntityRecord,
  type WeaponSlotState
} from './EntityManager';
import { EventBus } from './EventBus';
import { SeededPRNG } from './SeededPRNG';
import { createEmptyCommandFrame, type CommandFrame } from './CommandFrame';
import type { ISimulationWorld } from './SimulationContext';
import { SHAPE_REGISTRY, PLAYER_PALETTES, type SubShapeDef } from '../registries/ShapeRegistry';
import { MATERIAL_REGISTRY } from '../registries/MaterialRegistry';
import { WEAPON_REGISTRY } from '../registries/WeaponRegistry';
import { PROP_REGISTRY, PROJECTILE_REGISTRY } from '../registries/PropRegistry';
import { ENEMY_REGISTRY } from '../registries/EnemyRegistry';
import { PICKUP_REGISTRY } from '../registries/PickupRegistry';
import { ARENA_REGISTRY, type ArenaDef } from '../registries/ArenaRegistry';
import { CollisionDamageSystem } from '../physics/CollisionDamageSystem';
import { JointStressSystem } from '../physics/JointStressSystem';
import { VoronoiFractureSystem, getDebrisInteractionGroups } from '../physics/VoronoiFractureSystem';
import { AerodynamicsSystem } from '../physics/AerodynamicsSystem';
import { FluidBuoyancySystem } from '../physics/FluidBuoyancySystem';
import { ElectromagnetismSystem } from '../physics/ElectromagnetismSystem';
import { MaterialChemistry } from '../physics/MaterialChemistry';
import { BlastOcclusionSystem, type BlastParams } from '../physics/BlastOcclusionSystem';
import { SoftBodyLatticeSystem } from '../physics/SoftBodyLatticeSystem';
import { SHAPE_ABILITY_ACTIVATE, SHAPE_ABILITY_TICK } from '../behaviors/ShapeAbilityHandlers';
import { WEAPON_FIRE_HANDLERS } from '../behaviors/WeaponFireHandlers';
import { ProjectileAndPropSystem } from '../behaviors/ProjectileBehaviors';
import { PickupSystem } from '../behaviors/PickupHandlers';
import { ENEMY_AI_MACHINES, destroyEnemyWithChildren } from '../behaviors/EnemyAIStateMachines';
import { ModeController, createModeRuntimeState, type ModeRuntimeState } from '../behaviors/ModeControllers';

export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.05;
export const PIXELS_PER_METER = 40.0;

let rapierInitialized = false;

export async function ensureRapierInitialized(): Promise<typeof RAPIER> {
  if (!rapierInitialized) {
    await RAPIER.init();
    rapierInitialized = true;
  }
  return RAPIER;
}

export interface FighterSlotConfig {
  playerIndex: number;
  teamId: number;
  shapeId: string;
  weaponId: string;
  isBot: boolean;
}

export interface PedestalEntity {
  id: number;
  weaponId: string;
  x: number;
  y: number;
  cooldownTimer: number;
}

export interface SimulationStateSnapshot {
  tick: number;
  rngState: number;
  fighters: Array<{
    id: number;
    playerIndex: number;
    x: number;
    y: number;
    angle: number;
    vx: number;
    vy: number;
    hp: number;
    energy: number;
    alive: boolean;
  }>;
}

export class SimulationWorld implements ISimulationWorld {
  public readonly rapier: typeof RAPIER;
  public physicsWorld: RAPIER.World;
  public eventQueue: RAPIER.EventQueue;
  public readonly entities: EntityManager;
  public readonly events: EventBus;
  public readonly rng: SeededPRNG;
  public tick = 0;
  public readonly fixedDt = FIXED_DT;
  public hitstopTicks = 0;
  public gravityY = 24.0;
  public arenaWidthM = 32.0;
  public arenaHeightM = 18.0;
  public killY = 20.0;
  public currentArenaDef: ArenaDef | null = null;
  public modeState: ModeRuntimeState;
  public pedestals: PedestalEntity[] = [];

  private commandFrames = new Map<EntityId, CommandFrame>();
  private collisionDamageSystem = new CollisionDamageSystem();
  private jointStressSystem = new JointStressSystem();
  private voronoiFractureSystem = new VoronoiFractureSystem();
  private aerodynamicsSystem = new AerodynamicsSystem();
  private fluidBuoyancySystem = new FluidBuoyancySystem();
  private electromagnetismSystem = new ElectromagnetismSystem();
  private materialChemistry = new MaterialChemistry();
  private blastOcclusionSystem = new BlastOcclusionSystem();
  private softBodyLatticeSystem = new SoftBodyLatticeSystem();
  private projectileSystem = new ProjectileAndPropSystem();
  private pickupSystem = new PickupSystem();
  private modeController = new ModeController();

  private accumulator = 0;
  private roundSpawnConfigs: FighterSlotConfig[] = [];

  constructor(seed = 42, modeId = 'versus_duel') {
    if (!rapierInitialized) {
      throw new Error('Call await ensureRapierInitialized() before constructing SimulationWorld.');
    }
    this.rapier = RAPIER;
    this.rng = new SeededPRNG(seed);
    this.entities = new EntityManager();
    this.events = new EventBus();
    this.eventQueue = new RAPIER.EventQueue(true);
    this.physicsWorld = this.createConfiguredRapierWorld(0, this.gravityY);
    this.modeState = createModeRuntimeState(modeId);
  }

  private createConfiguredRapierWorld(gx: number, gy: number): RAPIER.World {
    const w = new RAPIER.World({ x: gx, y: gy });
    w.numSolverIterations = 8;
    w.numInternalPgsIterations = 4;
    w.integrationParameters.normalizedAllowedLinearError = 0.002;
    w.integrationParameters.contact_natural_frequency = 45.0;
    return w;
  }

  public getCommandFrame(entityId: EntityId): CommandFrame | undefined {
    return this.commandFrames.get(entityId);
  }

  public setCommandFrame(entityId: EntityId, cmd: CommandFrame): void {
    this.commandFrames.set(entityId, cmd);
  }

  public getHandleCounts(): { bodies: number; colliders: number; joints: number } {
    return {
      bodies: this.physicsWorld.bodies.len(),
      colliders: this.physicsWorld.colliders.len(),
      joints: this.physicsWorld.impulseJoints.len()
    };
  }

  public resetArena(): void {
    this.entities.resetAll(this.physicsWorld);
    this.commandFrames.clear();
    this.pedestals = [];
    this.events.clear();
    this.eventQueue.clear();
    this.hitstopTicks = 0;
    this.tick = 0;
    this.accumulator = 0;
  }

  public dispose(): void {
    this.resetArena();
    this.eventQueue.free();
    this.physicsWorld.free();
  }

  public loadArena(arenaOrId: string | ArenaDef): void {
    const arena = typeof arenaOrId === 'string' ? ARENA_REGISTRY[arenaOrId] : arenaOrId;
    if (!arena) throw new Error(`Unknown arena: ${String(arenaOrId)}`);

    this.resetArena();
    this.currentArenaDef = arena;
    this.arenaWidthM = arena.widthM;
    this.arenaHeightM = arena.heightM;
    this.gravityY = arena.gravityY;
    this.killY = arena.killY;
    this.physicsWorld.gravity = { x: 0, y: arena.gravityY };

    // Spawn fluid volumes
    const fluidList: number[] = [];
    for (const fl of arena.fluids) {
      const fid = this.entities.allocVolumeId();
      this.entities.fluidVolumes.set(fid, {
        id: fid,
        fluidType: fl.fluidType,
        x: fl.x,
        y: fl.y,
        width: fl.width,
        height: fl.height,
        surfaceY: fl.y - fl.height * 0.5,
        targetSurfaceY: fl.y - fl.height * 0.5,
        density: fl.fluidType === 'magma' ? 2.8 : fl.fluidType === 'slime' ? 1.3 : 1.0,
        viscosity: fl.fluidType === 'magma' ? 6.0 : fl.fluidType === 'slime' ? 9.5 : 2.5,
        waveHeights: new Float32Array(32),
        waveVelocities: new Float32Array(32),
        floodgateCount: fl.floodgateCount ?? 0,
        draining: false
      });
      fluidList.push(fid);
    }

    // Spawn wind fields
    for (const wf of arena.winds) {
      const wid = this.entities.allocVolumeId();
      this.entities.windFields.set(wid, {
        id: wid,
        x: wf.x,
        y: wf.y,
        width: wf.width,
        height: wf.height,
        dirX: wf.dirX,
        dirY: wf.dirY,
        forceN: wf.forceN,
        remainingSec: -1,
        ownerId: null
      });
    }

    // Spawn blocks (recording index for joint linking!)
    const spawnedBlocks: Array<EntityRecord | null> = [];
    for (const b of arena.blocks) {
      const poolId =
        b.floodgatePoolIndex !== undefined && fluidList[b.floodgatePoolIndex] !== undefined
          ? fluidList[b.floodgatePoolIndex]
          : null;
      const rec = this.spawnBlock({
        materialId: b.materialId,
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        angle: b.angle ?? 0,
        isStatic: b.isStatic ?? false,
        isConveyor: b.isConveyor ?? false,
        conveyorSpeed: b.conveyorSpeed ?? 0,
        isSpringPad: b.isSpringPad ?? false,
        springImpulse: b.springImpulse ?? 22,
        isFloodgate: b.isFloodgate ?? false,
        floodgatePoolId: poolId,
        isCoreCrystal: b.isCoreCrystal ?? false,
        coreTeamId: b.coreTeamId ?? null,
        teamId: b.teamId ?? null
      });
      spawnedBlocks.push(rec);
    }

    // Spawn arena structural joints
    for (const j of arena.joints) {
      const entB = spawnedBlocks[j.blockIndexB];
      if (!entB) continue;

      let entA = j.blockIndexA >= 0 ? spawnedBlocks[j.blockIndexA] : null;
      let anchorA = { x: j.anchorA[0], y: j.anchorA[1] };

      if (j.blockIndexA < 0) {
        // Create static anchor block at anchorA world coordinates
        entA = this.spawnBlock({
          materialId: 'steel_girder',
          x: j.anchorA[0],
          y: j.anchorA[1],
          width: 0.5,
          height: 0.5,
          isStatic: true
        });
        anchorA = { x: 0, y: 0 };
      }
      if (!entA) continue;

      const anchorB = { x: j.anchorB[0], y: j.anchorB[1] };
      const jData =
        j.jointType === 'rope'
          ? RAPIER.JointData.rope(j.restLength ?? 4.0, anchorA, anchorB)
          : RAPIER.JointData.revolute(anchorA, anchorB);

      const jrec = this.createDestructibleJoint({
        entityA: entA.id,
        entityB: entB.id,
        jointType: j.jointType,
        jointData: jData,
        restLength: j.restLength ?? 0,
        springStiffness: j.stiffness ?? 260,
        breakForce: j.breakForce ?? 220,
        maxStretchM: j.maxStretchM ?? 1.2,
        anchorLocalA: anchorA,
        anchorLocalB: anchorB,
        color: j.jointType === 'rope' ? '#9C7850' : '#AD7244'
      });
      if (jrec && j.jointType === 'bridge') {
        jrec.joint.setContactsEnabled(false);
      }
    }

    // Spawn arena props
    for (const pr of arena.props) {
      this.spawnProp({ propId: pr.propId, x: pr.x, y: pr.y });
    }

    // Spawn weapon pedestals
    for (let i = 0; i < arena.pedestals.length; i++) {
      const ped = arena.pedestals[i];
      this.pedestals.push({
        id: i + 1,
        weaponId: ped.weaponId,
        x: ped.x,
        y: ped.y,
        cooldownTimer: 0
      });
    }
  }

  public startMatch(
    arenaOrId: string | ArenaDef,
    modeId: string,
    players: Array<Partial<FighterSlotConfig> & { playerIndex: number; teamId: number; shapeId: string }>,
    roundsToWin = 3
  ): void {
    this.modeState = createModeRuntimeState(modeId, roundsToWin);
    this.roundSpawnConfigs = players.map((p) => ({
      playerIndex: p.playerIndex,
      teamId: p.teamId,
      shapeId: p.shapeId,
      weaponId: p.weaponId ?? 'p9_pistol',
      isBot: p.isBot ?? false
    }));
    this.startRound(arenaOrId);
  }

  private startRound(arenaOrId: string | ArenaDef): void {
    this.loadArena(arenaOrId);
    const arena = this.currentArenaDef!;
    for (let i = 0; i < this.roundSpawnConfigs.length; i++) {
      const cfg = this.roundSpawnConfigs[i];
      const sp = arena.spawnPoints[i % arena.spawnPoints.length] ?? [8 + i * 4, 10];
      const f = this.spawnFighter({
        playerIndex: cfg.playerIndex,
        teamId: cfg.teamId,
        shapeId: cfg.shapeId,
        x: sp[0],
        y: sp[1],
        weaponId: cfg.weaponId,
        isBot: cfg.isBot
      });
      if (f.fighter) {
        f.fighter.roundsWon = this.modeState.roundsWonByPlayer.get(cfg.playerIndex) ?? 0;
        f.fighter.score = this.modeState.scoresByPlayer.get(cfg.playerIndex) ?? 0;
      }
    }

    if (this.modeState.modeId === 'geo_gauntlet') {
      this.modeController.spawnGauntletWave(this, this.modeState.waveNumber);
    }
  }

  public spawnFighter(params: {
    playerIndex: number;
    teamId: number;
    shapeId: string;
    x: number;
    y: number;
    weaponId?: string;
    isBot?: boolean;
  }): EntityRecord {
    const shape = SHAPE_REGISTRY[params.shapeId] ?? SHAPE_REGISTRY.hex_cube;
    const palette = PLAYER_PALETTES[params.playerIndex % PLAYER_PALETTES.length];
    const id = this.entities.allocId();

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(params.x, params.y)
      .setCcdEnabled(true)
      .setLinearDamping(0.25)
      .setAngularDamping(0.35);

    const body = this.physicsWorld.createRigidBody(bodyDesc);
    const groups = makeInteractionGroups(
      LAYER_FIGHTER_PLAYER,
      LAYER_WORLD_STATIC |
        LAYER_WORLD_BLOCKS |
        LAYER_FIGHTER_PLAYER |
        LAYER_FIGHTER_ENEMY |
        LAYER_PROJECTILE |
        LAYER_HEAVY_PROP |
        LAYER_PICKUP_POD |
        LAYER_SHARP_SHARD
    );

    const colliders: RAPIER.Collider[] = [];
    const perPartMass = shape.baseMassKg / Math.max(1, shape.subShapes.length);
    for (const sub of shape.subShapes) {
      const colDesc = this.buildColliderDesc(sub, shape.friction, shape.restitution, perPartMass, groups);
      if (colDesc) {
        colDesc
          .setActiveEvents(
            RAPIER.ActiveEvents.COLLISION_EVENTS | RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS
          )
          .setContactForceEventThreshold(0.1);
        colliders.push(this.physicsWorld.createCollider(colDesc, body));
      }
    }

    // Apply asymmetric center of mass if specified (e.g. Tetra-L)
    if (shape.centerOfMassOffset[0] !== 0 || shape.centerOfMassOffset[1] !== 0) {
      body.setAdditionalMassProperties(
        0.05,
        { x: shape.centerOfMassOffset[0], y: shape.centerOfMassOffset[1] },
        0.15 * shape.inertiaScale,
        true
      );
    }

    const startWeaponId = params.weaponId ?? 'p9_pistol';
    const startWeapon = WEAPON_REGISTRY[startWeaponId] ?? WEAPON_REGISTRY.p9_pistol;
    const primarySlot: WeaponSlotState = {
      weaponId: startWeapon.id,
      ammo: startWeapon.maxAmmo,
      maxAmmo: startWeapon.maxAmmo,
      reloadTimer: 0,
      cooldownTimer: 0,
      chargeTimer: 0,
      spreadAccum: 0,
      recoilOffset: 0,
      continuousHeatTimer: 0,
      polaritySign: 1,
      staffNextPropId: 'granite_boulder',
      portalNextSlot: 'A'
    };

    const rec: EntityRecord = {
      id,
      kind: 'fighter',
      body,
      colliders,
      baseMassKg: shape.baseMassKg,
      baseGravityScale: 1.0,
      layerMembership: LAYER_FIGHTER_PLAYER,
      layerFilter: groups & 0xffff,
      transform: {
        prevX: params.x,
        prevY: params.y,
        prevAngle: 0,
        currX: params.x,
        currY: params.y,
        currAngle: 0
      },
      lastPeakImpact: 0,
      portalCooldown: 0,
      soundProfile: 'steel',
      colorPrimary: palette.primary,
      colorHighlight: palette.highlight,
      colorShadow: palette.shadow,
      patternId: palette.patternId,
      chemistry: {
        heat: 0,
        frost: 0,
        chargeSign: 0,
        conductive: false,
        flammable: false,
        magneticSusceptibility: 0,
        opticalReflectivity: 0,
        statuses: new Map()
      },
      fighter: {
        playerIndex: params.playerIndex,
        teamId: params.teamId,
        shapeId: shape.id,
        isBot: params.isBot ?? false,
        alive: true,
        hp: shape.maxHp,
        maxHp: shape.maxHp,
        ghostHp: shape.maxHp,
        ghostHoldTimer: 0,
        shieldHp: 0,
        shieldTimer: 0,
        energy: 3.0,
        maxEnergy: 3.0,
        facingX: params.playerIndex % 2 === 0 ? 1 : -1,
        aimX: params.playerIndex % 2 === 0 ? 1 : -1,
        aimY: 0,
        grounded: false,
        wallContactDir: 0,
        coyoteTimer: 0,
        jumpBufferTimer: 0,
        dashTimer: 0,
        dashCooldown: 0,
        dashDirX: 1,
        dashDirY: 0,
        ragdollTimer: 0,
        abilityCooldown: 0,
        abilityActiveTimer: 0,
        abilityAuxTimer: 0,
        spawnGraceTimer: 0.4,
        trappedInCageId: null,
        cageRattleCooldown: 0,
        grabbedPropId: null,
        tetherJointId: null,
        tetherTargetId: null,
        harpoonProjectileId: null,
        flailChainIds: [],
        flailBallId: null,
        capturedProjectiles: [],
        squashX: 1.0,
        squashVel: 0,
        expression: 'IDLE',
        blinkTimer: 0,
        nextBlinkInterval: 3.0,
        flashTimer: 0,
        crushAccumSec: 0,
        isCrushed: false,
        wallClingTimer: 0,
        wallClingNormalX: 0,
        wallClingNormalY: 0,
        scaleMultiplier: 1.0,
        activeWeaponIndex: 0,
        weapons: [primarySlot, null],
        activeBuffs: new Map(),
        roundsWon: 0,
        score: 0,
        kills: 0,
        onboardingDone: new Set()
      }
    };

    this.entities.registerEntity(rec);
    this.commandFrames.set(id, createEmptyCommandFrame());

    if (startWeapon.id === 'wrecking_flail') {
      this.attachWreckingFlail(rec);
    }

    return rec;
  }

  private buildColliderDesc(
    sub: SubShapeDef,
    friction: number,
    restitution: number,
    mass: number,
    groups: number
  ): RAPIER.ColliderDesc | null {
    let desc: RAPIER.ColliderDesc | null = null;
    if (sub.type === 'circle') {
      desc = RAPIER.ColliderDesc.ball(sub.radius ?? 0.5);
    } else if (sub.type === 'capsule') {
      desc = RAPIER.ColliderDesc.capsule(sub.halfHeight ?? 0.34, sub.radius ?? 0.38);
    } else if (sub.type === 'cuboid') {
      desc = RAPIER.ColliderDesc.cuboid(sub.halfWidth ?? 0.5, sub.halfHeight ?? 0.5);
    } else if (sub.type === 'polygon' && sub.vertices && sub.vertices.length >= 3) {
      const flat = new Float32Array(sub.vertices.length * 2);
      for (let i = 0; i < sub.vertices.length; i++) {
        flat[i * 2] = sub.vertices[i][0];
        flat[i * 2 + 1] = sub.vertices[i][1];
      }
      desc = RAPIER.ColliderDesc.convexHull(flat);
    }
    if (!desc) return null;
    if (sub.offset) desc.setTranslation(sub.offset[0], sub.offset[1]);
    if (sub.angle !== undefined) desc.setRotation(sub.angle);
    desc.setFriction(friction);
    desc.setRestitution(restitution);
    desc.setMass(mass);
    desc.setCollisionGroups(groups);
    return desc;
  }

  public spawnBlock(params: {
    materialId: string;
    x: number;
    y: number;
    width: number;
    height: number;
    angle?: number;
    isStatic?: boolean;
    isConveyor?: boolean;
    conveyorSpeed?: number;
    isSpringPad?: boolean;
    springImpulse?: number;
    isFloodgate?: boolean;
    floodgatePoolId?: number | null;
    isCoreCrystal?: boolean;
    coreTeamId?: number | null;
    teamId?: number | null;
    upgradeId?: string | null;
  }): EntityRecord | null {
    if (params.materialId === 'slime_cube' && !params.isStatic) {
      this.softBodyLatticeSystem.spawnSlimeLattice(
        this,
        params.x,
        params.y,
        params.width,
        params.height
      );
      return null;
    }

    const mat = MATERIAL_REGISTRY[params.materialId] ?? MATERIAL_REGISTRY.pine_wood;
    const id = this.entities.allocId();
    const isStatic = params.isStatic ?? false;
    const hw = params.width * 0.5;
    const hh = params.height * 0.5;
    const area = params.width * params.height;
    const mass = isStatic ? 0 : Math.max(0.1, area * mat.density);

    const bodyDesc = (isStatic ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic())
      .setTranslation(params.x, params.y)
      .setRotation(params.angle ?? 0);

    const membership = isStatic ? LAYER_WORLD_STATIC : LAYER_WORLD_BLOCKS;
    const groups = makeInteractionGroups(
      membership,
      LAYER_WORLD_STATIC |
        LAYER_WORLD_BLOCKS |
        LAYER_FIGHTER_PLAYER |
        LAYER_FIGHTER_ENEMY |
        LAYER_PROJECTILE |
        LAYER_HEAVY_PROP |
        LAYER_PICKUP_POD |
        LAYER_DEBRIS_CHUNK |
        LAYER_SHARP_SHARD
    );

    const body = this.physicsWorld.createRigidBody(bodyDesc);
    const colDesc = RAPIER.ColliderDesc.cuboid(hw, hh)
      .setFriction(mat.friction)
      .setRestitution(mat.restitution)
      .setCollisionGroups(groups)
      .setActiveEvents(
        RAPIER.ActiveEvents.COLLISION_EVENTS | RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS
      )
      .setContactForceEventThreshold(0.1);
    if (!isStatic) {
      colDesc.setMass(mass);
    }
    const col = this.physicsWorld.createCollider(colDesc, body);

    const vertices: Array<[number, number]> = [
      [-hw, -hh],
      [hw, -hh],
      [hw, hh],
      [-hw, hh]
    ];

    const rec: EntityRecord = {
      id,
      kind: 'block',
      body,
      colliders: [col],
      baseMassKg: mass,
      baseGravityScale: 1.0,
      layerMembership: membership,
      layerFilter: groups & 0xffff,
      transform: {
        prevX: params.x,
        prevY: params.y,
        prevAngle: params.angle ?? 0,
        currX: params.x,
        currY: params.y,
        currAngle: params.angle ?? 0
      },
      lastPeakImpact: 0,
      portalCooldown: 0,
      soundProfile: mat.soundProfile,
      colorPrimary: mat.colorPrimary,
      colorHighlight: mat.colorHighlight,
      colorShadow: mat.colorShadow,
      patternId: mat.id,
      chemistry: {
        heat: 0,
        frost: 0,
        chargeSign: 0,
        conductive: mat.conductive,
        flammable: mat.flammable,
        magneticSusceptibility: mat.magneticSusceptibility,
        opticalReflectivity: mat.opticalReflectivity,
        statuses: new Map()
      },
      block: {
        materialId: mat.id,
        width: params.width,
        height: params.height,
        vertices,
        hp: params.isCoreCrystal ? 200 : mat.maxHp,
        maxHp: params.isCoreCrystal ? 200 : mat.maxHp,
        isStatic,
        isConveyor: params.isConveyor ?? false,
        conveyorSpeed: params.conveyorSpeed ?? 0,
        isSpringPad: params.isSpringPad ?? false,
        springImpulse: params.springImpulse ?? 22,
        isFloodgate: params.isFloodgate ?? false,
        floodgatePoolId: params.floodgatePoolId ?? null,
        isCoreCrystal: params.isCoreCrystal ?? false,
        coreTeamId: params.coreTeamId ?? null,
        teamId: params.teamId ?? null,
        upgradeId: params.upgradeId ?? null,
        seed: id * 7919,
        flashTimer: 0,
        crushAccumSec: 0
      }
    };

    this.entities.registerEntity(rec);
    return rec;
  }

  public spawnProp(params: {
    propId: string;
    x: number;
    y: number;
    vx?: number;
    vy?: number;
    angvel?: number;
    ownerId?: EntityId | null;
  }): EntityRecord | null {
    const def = PROP_REGISTRY[params.propId];
    if (!def) return null;

    const id = this.entities.allocId();
    const isHeavy = def.massKg >= 2.0;
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(params.x, params.y)
      .setLinvel(params.vx ?? 0, params.vy ?? 0)
      .setAngvel(params.angvel ?? 0)
      .setCcdEnabled(isHeavy || def.id === 'green_orb');

    const body = this.physicsWorld.createRigidBody(bodyDesc);
    const groups = makeInteractionGroups(
      LAYER_HEAVY_PROP,
      LAYER_WORLD_STATIC |
        LAYER_WORLD_BLOCKS |
        LAYER_FIGHTER_PLAYER |
        LAYER_FIGHTER_ENEMY |
        LAYER_PROJECTILE |
        LAYER_HEAVY_PROP |
        LAYER_PICKUP_POD
    );

    const colDesc =
      def.shapeType === 'circle'
        ? RAPIER.ColliderDesc.ball(def.radius)
        : RAPIER.ColliderDesc.cuboid(def.width * 0.5, def.height * 0.5);

    colDesc
      .setMass(def.massKg)
      .setFriction(def.friction)
      .setRestitution(def.restitution)
      .setCollisionGroups(groups)
      .setActiveEvents(
        RAPIER.ActiveEvents.COLLISION_EVENTS | RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS
      )
      .setContactForceEventThreshold(0.1);

    const col = this.physicsWorld.createCollider(colDesc, body);

    const rec: EntityRecord = {
      id,
      kind: def.id === 'gravity_crown' ? 'crown' : 'prop',
      body,
      colliders: [col],
      baseMassKg: def.massKg,
      baseGravityScale: 1.0,
      layerMembership: LAYER_HEAVY_PROP,
      layerFilter: groups & 0xffff,
      transform: {
        prevX: params.x,
        prevY: params.y,
        prevAngle: 0,
        currX: params.x,
        currY: params.y,
        currAngle: 0
      },
      lastPeakImpact: 0,
      portalCooldown: 0,
      soundProfile: def.soundProfile,
      colorPrimary: def.colorPrimary,
      colorHighlight: def.colorHighlight,
      colorShadow: def.colorShadow,
      patternId: def.id,
      chemistry: {
        heat: 0,
        frost: 0,
        chargeSign: 0,
        conductive: def.conductive,
        flammable: false,
        magneticSusceptibility: def.magneticSusceptibility,
        opticalReflectivity: 0,
        statuses: new Map()
      },
      prop: {
        propId: def.id,
        ownerId: params.ownerId ?? null,
        hp: def.hp,
        maxHp: def.hp,
        radius: def.radius,
        width: def.width,
        height: def.height,
        lifetime: 0,
        maxLifetime: def.maxLifetime,
        bounceCount: 0,
        trappedEntityId: null,
        trappedTimer: 0,
        armTimer: 0,
        armed: false,
        detonateTimer: 0,
        isSingularityActive: false,
        singularityTimer: 0,
        isStickyGel: def.id === 'sticky_gel_pad',
        isSpiderMine: def.id === 'spider_mine',
        stuckToEntityId: null,
        portalPairId: null,
        isNitro: false,
        isCrown: def.id === 'gravity_crown',
        flashTimer: 0
      }
    };

    if (def.id === 'sticky_gel_pad') {
      body.setBodyType(RAPIER.RigidBodyType.Fixed, true);
    }

    this.entities.registerEntity(rec);
    return rec;
  }

  public spawnProjectile(params: {
    projectileId: string;
    weaponId: string;
    ownerId: EntityId;
    x: number;
    y: number;
    dirX: number;
    dirY: number;
    speedOverride?: number;
    statusOverride?: string | null;
  }): EntityRecord | null {
    const def = PROJECTILE_REGISTRY[params.projectileId];
    if (!def) return null;

    const id = this.entities.allocId();
    const len = Math.hypot(params.dirX, params.dirY) || 1;
    const ux = params.dirX / len;
    const uy = params.dirY / len;
    const speed = params.speedOverride ?? def.speed;
    const angle = Math.atan2(uy, ux);

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(params.x, params.y)
      .setRotation(angle)
      .setLinvel(ux * speed, uy * speed)
      .setGravityScale(def.gravityScale)
      .setCcdEnabled(speed > 12.0 || def.behaviorId === 'rail_piercer');

    const body = this.physicsWorld.createRigidBody(bodyDesc);
    const groups = makeInteractionGroups(
      LAYER_PROJECTILE,
      LAYER_WORLD_STATIC |
        LAYER_WORLD_BLOCKS |
        LAYER_FIGHTER_PLAYER |
        LAYER_FIGHTER_ENEMY |
        LAYER_HEAVY_PROP |
        LAYER_PICKUP_POD
    );

    const colDesc = RAPIER.ColliderDesc.ball(def.radius)
      .setMass(def.massKg)
      .setFriction(0.05)
      .setRestitution(def.restitution)
      .setCollisionGroups(groups)
      .setActiveEvents(
        RAPIER.ActiveEvents.COLLISION_EVENTS | RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS
      )
      .setContactForceEventThreshold(0.05);

    const col = this.physicsWorld.createCollider(colDesc, body);

    const rec: EntityRecord = {
      id,
      kind: 'projectile',
      body,
      colliders: [col],
      baseMassKg: def.massKg,
      baseGravityScale: def.gravityScale,
      layerMembership: LAYER_PROJECTILE,
      layerFilter: groups & 0xffff,
      transform: {
        prevX: params.x,
        prevY: params.y,
        prevAngle: angle,
        currX: params.x,
        currY: params.y,
        currAngle: angle
      },
      lastPeakImpact: 0,
      portalCooldown: 0,
      soundProfile: 'steel',
      colorPrimary: def.color,
      colorHighlight: '#FFFFFF',
      colorShadow: def.trailColor,
      patternId: 'projectile',
      chemistry: {
        heat: 0,
        frost: 0,
        chargeSign: 0,
        conductive: false,
        flammable: false,
        magneticSusceptibility: def.id === 'saw_disc' ? 1.0 : 0.0,
        opticalReflectivity: 0,
        statuses: new Map()
      },
      projectile: {
        projectileId: def.id,
        weaponId: params.weaponId,
        ownerId: params.ownerId,
        damage: def.damage,
        blockDamage: def.blockDamage,
        impulse: def.impulse,
        radius: def.radius,
        speed,
        pierceLeft: def.pierceCount,
        bouncesLeft: def.bounceCount,
        age: 0,
        maxAge: def.maxAgeSec,
        gravityScale: def.gravityScale,
        accel: def.accel,
        maxSpeed: def.maxSpeed,
        behaviorId: def.behaviorId,
        statusId: params.statusOverride !== undefined ? params.statusOverride : def.statusId,
        statusAmount: def.statusAmount,
        explosionRadius: def.explosionRadius,
        explosionDamage: def.explosionDamage,
        explosionImpulse: def.explosionImpulse,
        color: def.color,
        trailColor: def.trailColor,
        capturedByTorusId: null,
        capturedOrbitAngle: 0,
        hitEntities: new Set(),
        lastBounceTick: -10
      }
    };

    this.entities.registerEntity(rec);
    return rec;
  }

  public spawnDebrisPolygon(params: {
    materialId: string;
    x: number;
    y: number;
    vx: number;
    vy: number;
    angvel: number;
    vertices: Array<[number, number]>;
    massKg: number;
    isSharpShard: boolean;
    color: string;
    innerColor: string;
  }): EntityRecord | null {
    if (params.vertices.length < 3) return null;
    const flat = new Float32Array(params.vertices.length * 2);
    for (let i = 0; i < params.vertices.length; i++) {
      flat[i * 2] = params.vertices[i][0];
      flat[i * 2 + 1] = params.vertices[i][1];
    }
    const hull = RAPIER.ColliderDesc.convexHull(flat);
    if (!hull) return null;

    const id = this.entities.allocId();
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(params.x, params.y)
      .setLinvel(params.vx, params.vy)
      .setAngvel(params.angvel);
    const body = this.physicsWorld.createRigidBody(bodyDesc);
    const groups = getDebrisInteractionGroups(params.isSharpShard);
    hull.setMass(params.massKg).setFriction(0.6).setRestitution(0.25).setCollisionGroups(groups);
    const col = this.physicsWorld.createCollider(hull, body);

    const rec: EntityRecord = {
      id,
      kind: 'debris',
      body,
      colliders: [col],
      baseMassKg: params.massKg,
      baseGravityScale: 1.0,
      layerMembership: params.isSharpShard ? 0x0100 : 0x0080,
      layerFilter: groups & 0xffff,
      transform: {
        prevX: params.x,
        prevY: params.y,
        prevAngle: 0,
        currX: params.x,
        currY: params.y,
        currAngle: 0
      },
      lastPeakImpact: 0,
      portalCooldown: 0,
      soundProfile: 'wood',
      colorPrimary: params.color,
      colorHighlight: params.innerColor,
      colorShadow: '#14181F',
      patternId: 'debris',
      chemistry: {
        heat: 0,
        frost: 0,
        chargeSign: 0,
        conductive: false,
        flammable: false,
        magneticSusceptibility: 0,
        opticalReflectivity: 0,
        statuses: new Map()
      },
      debris: {
        materialId: params.materialId,
        vertices: params.vertices,
        isSharpShard: params.isSharpShard,
        sharpTimer: params.isSharpShard ? 0.45 : 0,
        fadeTimer: 3.5,
        maxFadeTimer: 3.5,
        settledTicks: 0,
        color: params.color,
        innerColor: params.innerColor
      }
    };

    this.entities.registerEntity(rec);
    return rec;
  }

  public spawnPickup(pickupId: string, x: number, y: number): EntityRecord | null {
    const def = PICKUP_REGISTRY[pickupId];
    if (!def) return null;

    const id = this.entities.allocId();
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, y)
      .setGravityScale(0.35)
      .setLinearDamping(1.2);
    const body = this.physicsWorld.createRigidBody(bodyDesc);
    const groups = makeInteractionGroups(
      LAYER_PICKUP_POD,
      LAYER_WORLD_STATIC | LAYER_WORLD_BLOCKS | LAYER_FIGHTER_PLAYER | LAYER_PROJECTILE
    );
    const colDesc = RAPIER.ColliderDesc.cuboid(0.425, 0.25)
      .setMass(0.6)
      .setFriction(0.6)
      .setRestitution(0.25)
      .setCollisionGroups(groups);
    const col = this.physicsWorld.createCollider(colDesc, body);

    const rec: EntityRecord = {
      id,
      kind: 'pickup',
      body,
      colliders: [col],
      baseMassKg: 0.6,
      baseGravityScale: 0.35,
      layerMembership: LAYER_PICKUP_POD,
      layerFilter: groups & 0xffff,
      transform: { prevX: x, prevY: y, prevAngle: 0, currX: x, currY: y, currAngle: 0 },
      lastPeakImpact: 0,
      portalCooldown: 0,
      soundProfile: 'steel',
      colorPrimary: '#F2F5FA',
      colorHighlight: def.glowColor,
      colorShadow: '#A2B0C4',
      patternId: pickupId,
      chemistry: {
        heat: 0,
        frost: 0,
        chargeSign: 0,
        conductive: false,
        flammable: false,
        magneticSusceptibility: 0,
        opticalReflectivity: 0,
        statuses: new Map()
      },
      pickup: {
        pickupId,
        parachuteOpen: true,
        age: 0,
        maxAge: 24.0,
        radius: 0.48
      }
    };
    this.entities.registerEntity(rec);
    return rec;
  }

  public spawnEnemy(archetypeId: string, x: number, y: number): EntityRecord | null {
    const def = ENEMY_REGISTRY[archetypeId];
    if (!def) return null;

    const id = this.entities.allocId();
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, y)
      .setCcdEnabled(def.isBoss || def.id === 'gyro_roller');
    const body = this.physicsWorld.createRigidBody(bodyDesc);

    const groups = makeInteractionGroups(
      LAYER_FIGHTER_ENEMY,
      LAYER_WORLD_STATIC |
        LAYER_WORLD_BLOCKS |
        LAYER_FIGHTER_PLAYER |
        LAYER_FIGHTER_ENEMY |
        LAYER_PROJECTILE |
        LAYER_HEAVY_PROP
    );

    const colDesc =
      def.shapeType === 'circle' || def.shapeType === 'octagon'
        ? RAPIER.ColliderDesc.ball(def.radius)
        : RAPIER.ColliderDesc.cuboid(def.width * 0.5, def.height * 0.5);

    colDesc
      .setMass(def.massKg)
      .setFriction(0.6)
      .setRestitution(def.id === 'gyro_roller' ? 0.85 : 0.25)
      .setCollisionGroups(groups)
      .setActiveEvents(
        RAPIER.ActiveEvents.COLLISION_EVENTS | RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS
      )
      .setContactForceEventThreshold(0.1);

    const col = this.physicsWorld.createCollider(colDesc, body);

    const rec: EntityRecord = {
      id,
      kind: 'enemy',
      body,
      colliders: [col],
      baseMassKg: def.massKg,
      baseGravityScale: 1.0,
      layerMembership: LAYER_FIGHTER_ENEMY,
      layerFilter: groups & 0xffff,
      transform: { prevX: x, prevY: y, prevAngle: 0, currX: x, currY: y, currAngle: 0 },
      lastPeakImpact: 0,
      portalCooldown: 0,
      soundProfile: def.soundProfile,
      colorPrimary: def.colorPrimary,
      colorHighlight: def.colorHighlight,
      colorShadow: def.colorShadow,
      patternId: def.id,
      chemistry: {
        heat: 0,
        frost: 0,
        chargeSign: 0,
        conductive: def.conductive,
        flammable: false,
        magneticSusceptibility: def.magneticSusceptibility,
        opticalReflectivity: def.id === 'leviathan_prism' ? 0.9 : 0,
        statuses: new Map()
      },
      block: {
        materialId: 'steel_girder',
        width: def.width,
        height: def.height,
        vertices: [
          [-def.width * 0.5, -def.height * 0.5],
          [def.width * 0.5, -def.height * 0.5],
          [def.width * 0.5, def.height * 0.5],
          [-def.width * 0.5, def.height * 0.5]
        ],
        hp: def.hp,
        maxHp: def.hp,
        isStatic: false,
        isConveyor: false,
        conveyorSpeed: 0,
        isSpringPad: false,
        springImpulse: 0,
        isFloodgate: false,
        floodgatePoolId: null,
        isCoreCrystal: false,
        coreTeamId: null,
        teamId: null,
        upgradeId: null,
        seed: id * 131,
        flashTimer: 0,
        crushAccumSec: 0
      },
      enemy: {
        archetypeId: def.id,
        isBoss: def.isBoss,
        bossId: def.isBoss ? def.id : null,
        phase: 1,
        state: 'init',
        stateTimer: 0.6,
        targetEntityId: null,
        telegraphTimer: 0,
        telegraphDuration: 0.5,
        telegraphX: x,
        telegraphY: y,
        attachedJointId: null,
        orbitPropIds: [],
        childEntityIds: [],
        parentBossId: null,
        partRole: null,
        invulnerable: false
      }
    };

    this.entities.registerEntity(rec);
    return rec;
  }

  public createDestructibleJoint(params: {
    entityA: EntityId;
    entityB: EntityId;
    jointType: DestructibleJointRecord['jointType'];
    jointData: RAPIER.JointData;
    restLength: number;
    springStiffness: number;
    breakForce: number;
    maxStretchM: number;
    anchorLocalA: { x: number; y: number };
    anchorLocalB: { x: number; y: number };
    color: string;
    maxLifetime?: number;
  }): DestructibleJointRecord | null {
    const entA = this.entities.entities.get(params.entityA);
    const entB = this.entities.entities.get(params.entityB);
    if (!entA || !entB) return null;

    const joint = this.physicsWorld.createImpulseJoint(params.jointData, entA.body, entB.body, true);
    const jid = this.entities.allocJointId();
    const jrec: DestructibleJointRecord = {
      id: jid,
      joint,
      entityA: params.entityA,
      entityB: params.entityB,
      jointType: params.jointType,
      restLength: params.restLength,
      springStiffness: params.springStiffness,
      breakForce: params.breakForce,
      maxStretchM: params.maxStretchM,
      stressRatio: 0,
      anchorLocalA: params.anchorLocalA,
      anchorLocalB: params.anchorLocalB,
      color: params.color,
      electrified: false,
      maxLifetime: params.maxLifetime ?? -1,
      age: 0
    };
    this.entities.joints.set(jid, jrec);
    return jrec;
  }

  public applyStatus(
    targetId: EntityId,
    statusId: string,
    amount: number,
    sourceId: EntityId | null
  ): void {
    this.materialChemistry.applyStatus(this, targetId, statusId, amount, sourceId);
  }

  public triggerExplosion(params: BlastParams): void {
    this.blastOcclusionSystem.executeExplosion(this, params);
  }

  public damageEntity(
    targetId: EntityId,
    amount: number,
    attackerId: EntityId | null,
    cause: string,
    hitX?: number,
    hitY?: number
  ): void {
    const target = this.entities.entities.get(targetId);
    if (!target || amount <= 0) return;

    const pos = target.body.translation();
    const hx = hitX ?? pos.x;
    const hy = hitY ?? pos.y;

    // Status damage multiplier (e.g. CRYO_BRITTLE 1.80x!)
    let mult = 1.0;
    for (const inst of target.chemistry.statuses.values()) {
      if (inst.active && inst.statusId === 'CRYO_BRITTLE') mult *= 1.8;
      if (inst.active && inst.statusId === 'ELECTRIFIED') mult *= 1.15;
      if (inst.active && inst.statusId === 'OVERCHARGED') mult *= 0.9;
    }
    const finalDmg = amount * mult;

    if (target.fighter) {
      const f = target.fighter;
      if (!f.alive) return;
      if (f.spawnGraceTimer > 0 && cause !== 'out_of_bounds') return;

      let rem = finalDmg;
      if (f.shieldHp > 0) {
        const absorbed = Math.min(f.shieldHp, rem);
        f.shieldHp -= absorbed;
        rem -= absorbed;
      }

      if (rem > 0) {
        if (f.hp === f.ghostHp) {
          f.ghostHoldTimer = 0.25;
        }
        f.hp = Math.max(0, f.hp - rem);
        f.flashTimer = 0.06;
      }

      this.events.emit({
        type: 'EntityDamaged',
        entityId: target.id,
        attackerId,
        amount: finalDmg,
        x: hx,
        y: hy,
        isCrit: mult > 1.2 || finalDmg >= 25,
        cause
      });

      if (f.hp <= 0) {
        f.alive = false;
        f.expression = 'DEAD';
        f.trappedInCageId = null;
        if (f.tetherJointId !== null) {
          this.entities.removeJoint(this.physicsWorld, f.tetherJointId);
          f.tetherJointId = null;
        }
        this.events.emit({
          type: 'EntityKilled',
          entityId: target.id,
          killerId: attackerId,
          x: pos.x,
          y: pos.y,
          kind: 'fighter'
        });
        this.events.emit({
          type: 'CameraTrauma',
          amount: 0.45,
          hitstopTicks: 4,
          killFlash: true
        });
      }
      return;
    }

    if (target.enemy && target.block) {
      target.block.hp -= finalDmg;
      target.block.flashTimer = 0.06;
      this.events.emit({
        type: 'EntityDamaged',
        entityId: target.id,
        attackerId,
        amount: finalDmg,
        x: hx,
        y: hy,
        isCrit: mult > 1.2,
        cause
      });
      if (target.block.hp <= 0) {
        destroyEnemyWithChildren(this, target);
        this.events.emit({
          type: 'EntityKilled',
          entityId: target.id,
          killerId: attackerId,
          x: pos.x,
          y: pos.y,
          kind: target.enemy.isBoss ? 'boss' : 'enemy'
        });
        if (target.enemy.isBoss) {
          this.events.emit({ type: 'CameraTrauma', amount: 0.65, hitstopTicks: 5, killFlash: true });
        }
        this.entities.destroyEntity(this.physicsWorld, target.id);
      }
      return;
    }

    if (target.block && target.block.maxHp > 0 && !target.block.isStatic) {
      target.block.hp -= finalDmg;
      target.block.flashTimer = 0.06;
      if (target.block.hp <= 0) {
        // Nitro Barrel Explosion
        if (target.block.materialId === 'nitro_barrel') {
          this.entities.destroyEntity(this.physicsWorld, target.id);
          this.triggerExplosion({
            x: pos.x,
            y: pos.y,
            radius: 4.2,
            maxDamage: 52,
            maxImpulse: 24,
            sourceEntityId: target.id,
            ownerId: attackerId,
            heatAmount: 75,
            applyDaze: true,
            style: 'fire',
            color: '#FF6B2B'
          });
          return;
        }

        // Hydro-Dam Floodgate shattered -> Drain reservoir torrent!
        if (target.block.isFloodgate && target.block.floodgatePoolId !== null) {
          const pool = this.entities.fluidVolumes.get(target.block.floodgatePoolId);
          if (pool) pool.draining = true;
        }

        // Geo-Gauntlet Upgrade Pedestal shattered -> Apply upgrade to attacker!
        if (target.block.upgradeId && attackerId !== null) {
          const att = this.entities.entities.get(attackerId);
          if (att?.fighter) {
            if (target.block.upgradeId === 'upgrade_hp') {
              att.fighter.maxHp += 30;
              att.fighter.hp = Math.min(att.fighter.maxHp, att.fighter.hp + 45);
            } else if (target.block.upgradeId === 'upgrade_energy') {
              att.fighter.maxEnergy += 1;
              att.fighter.energy = att.fighter.maxEnergy;
            } else if (target.block.upgradeId === 'upgrade_fire_rate') {
              att.fighter.activeBuffs.set('overcharge_energy', 12.0);
            }
          }
        }

        this.voronoiFractureSystem.fractureBlock(this, target, hx, hy);
        this.entities.destroyEntity(this.physicsWorld, target.id);
      }
      return;
    }

    if (target.prop && target.prop.maxHp > 0) {
      target.prop.hp -= finalDmg;
      target.prop.flashTimer = 0.06;
      if (target.prop.hp <= 0) {
        if (target.prop.propId === 'containment_cage' && target.prop.trappedEntityId !== null) {
          const victim = this.entities.entities.get(target.prop.trappedEntityId);
          if (victim?.fighter) victim.fighter.trappedInCageId = null;
        }
        this.events.emit({
          type: 'ParticleBurst',
          x: pos.x,
          y: pos.y,
          vx: 0,
          vy: -2.0,
          count: 12,
          color: target.colorPrimary,
          sizePx: 4,
          lifeSec: 0.4,
          spreadRad: Math.PI * 2,
          emissive: false,
          gravityMul: 0.9
        });
        this.entities.destroyEntity(this.physicsWorld, target.id);
      }
    }
  }

  public stepFixed(dt = FIXED_DT): void {
    // Capture previous transforms for render interpolation
    for (const ent of this.entities.entities.values()) {
      const p = ent.body.translation();
      const a = ent.body.rotation();
      ent.transform.prevX = ent.transform.currX;
      ent.transform.prevY = ent.transform.currY;
      ent.transform.prevAngle = ent.transform.currAngle;
      ent.transform.currX = p.x;
      ent.transform.currY = p.y;
      ent.transform.currAngle = a;
    }

    // Deterministic Hitstop freeze
    if (this.hitstopTicks > 0) {
      this.hitstopTicks -= 1;
      return;
    }

    this.tick++;

    // 1. Update Fighters (movement, gyro, dash, abilities, weapons, grab/throw)
    this.updateFighters(dt);

    // 2. Update Enemies & Multi-body Bosses
    this.updateEnemies(dt);

    // 3. Pre-step physics forces (Aerodynamics, Fluids, Electromagnetism)
    this.aerodynamicsSystem.update(this, dt);
    this.fluidBuoyancySystem.update(this, dt);
    this.electromagnetismSystem.update(this, dt);

    // 4. Step Rapier Physics World
    this.physicsWorld.timestep = dt;
    this.physicsWorld.step(this.eventQueue);

    // Update currTransform post-step
    for (const ent of this.entities.entities.values()) {
      const p = ent.body.translation();
      const a = ent.body.rotation();
      ent.transform.currX = p.x;
      ent.transform.currY = p.y;
      ent.transform.currAngle = a;
      if (ent.portalCooldown > 0) {
        ent.portalCooldown = Math.max(0, ent.portalCooldown - dt);
      }
      if (ent.block && ent.block.flashTimer > 0) {
        ent.block.flashTimer = Math.max(0, ent.block.flashTimer - dt);
      }
    }

    // 5. Post-step physics & gameplay systems
    this.collisionDamageSystem.processStep(this, dt);
    this.jointStressSystem.update(this, dt);
    this.projectileSystem.update(this, dt);
    this.materialChemistry.update(this, dt);
    this.voronoiFractureSystem.tickDebris(this, dt);
    this.pickupSystem.update(this, dt);
    this.updatePedestals(dt);
    this.checkKillBounds();

    // 6. Mode Ruleset Update
    const modeRes = this.modeController.update(this, this.modeState, dt);
    if (modeRes.requestResetRound && this.currentArenaDef) {
      this.startRound(this.currentArenaDef);
    }
  }

  public advanceFrame(rawDeltaSec: number): number {
    const clamped = Math.min(MAX_FRAME_DT, Math.max(0, rawDeltaSec));
    this.accumulator += clamped;
    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < 3) {
      this.stepFixed(FIXED_DT);
      this.accumulator -= FIXED_DT;
      steps++;
    }
    return this.accumulator / FIXED_DT;
  }

  private updateFighters(dt: number): void {
    for (const ent of this.entities.entities.values()) {
      const f = ent.fighter;
      if (!f) continue;

      // Trailing ghost HP drain
      if (f.ghostHp > f.hp) {
        if (f.ghostHoldTimer > 0) {
          f.ghostHoldTimer -= dt;
        } else {
          f.ghostHp = Math.max(f.hp, f.ghostHp - 45.0 * dt);
        }
      } else {
        f.ghostHp = f.hp;
      }

      if (f.flashTimer > 0) f.flashTimer = Math.max(0, f.flashTimer - dt);
      if (f.spawnGraceTimer > 0) f.spawnGraceTimer = Math.max(0, f.spawnGraceTimer - dt);

      // Squash & stretch spring
      const sqForce = (1.0 - f.squashX) * 280.0 - f.squashVel * 18.0;
      f.squashVel += sqForce * dt;
      f.squashX = Math.max(0.65, Math.min(1.45, f.squashX + f.squashVel * dt));

      // Blink timer
      if (f.blinkTimer > 0) {
        f.blinkTimer -= dt;
      } else {
        f.nextBlinkInterval -= dt;
        if (f.nextBlinkInterval <= 0) {
          f.blinkTimer = 0.11;
          f.nextBlinkInterval = this.rng.range(2.6, 4.4);
        }
      }

      if (!f.alive) {
        f.expression = 'DEAD';
        continue;
      }

      const shape = SHAPE_REGISTRY[f.shapeId] ?? SHAPE_REGISTRY.hex_cube;
      const cmd = this.commandFrames.get(ent.id) ?? createEmptyCommandFrame();
      const pos = ent.body.translation();
      const vel = ent.body.linvel();

      // Onboarding badges tracker
      if (Math.abs(cmd.moveX) > 0.1) f.onboardingDone.add('move');
      if (cmd.jumpPressed) f.onboardingDone.add('jump');
      if (cmd.dashPressed) f.onboardingDone.add('dash');
      if (cmd.shootPressed || cmd.shootHeld) f.onboardingDone.add('shoot');
      if (cmd.specialPressed) f.onboardingDone.add('special');
      if (cmd.swapGrabPressed) f.onboardingDone.add('grab');

      // Cooldowns & Energy regen
      const isOvercharged = f.activeBuffs.has('overcharge_energy');
      const isChrono = f.activeBuffs.has('chrono_haste');
      const isElectrified = ent.chemistry.statuses.get('ELECTRIFIED')?.active ?? false;
      const isCryo = ent.chemistry.statuses.get('CRYO_BRITTLE')?.active ?? false;
      const isDazed = ent.chemistry.statuses.get('ACOUSTIC_DAZED')?.active ?? false;

      const energyRegen = isOvercharged ? 0.65 * 2.5 : 0.65;
      f.energy = Math.min(f.maxEnergy, f.energy + energyRegen * dt);
      if (f.dashCooldown > 0) f.dashCooldown = Math.max(0, f.dashCooldown - dt);
      if (f.abilityCooldown > 0) f.abilityCooldown = Math.max(0, f.abilityCooldown - dt);
      if (f.ragdollTimer > 0) f.ragdollTimer = Math.max(0, f.ragdollTimer - dt);
      if (f.cageRattleCooldown > 0) f.cageRattleCooldown = Math.max(0, f.cageRattleCooldown - dt);

      // Update Aim Vector
      if (cmd.hasExplicitAim) {
        const dx = cmd.aimX - pos.x;
        const dy = cmd.aimY - pos.y;
        const d = Math.hypot(dx, dy);
        if (d > 1e-4) {
          f.aimX = dx / d;
          f.aimY = dy / d;
        }
      } else if (Math.abs(cmd.aimX) > 0.05 || Math.abs(cmd.aimY) > 0.05) {
        const d = Math.hypot(cmd.aimX, cmd.aimY);
        f.aimX = cmd.aimX / d;
        f.aimY = cmd.aimY / d;
      } else if (Math.abs(cmd.moveX) > 0.1 || Math.abs(cmd.moveY) > 0.1) {
        const ax = Math.abs(cmd.moveX) > 0.1 ? Math.sign(cmd.moveX) : 0;
        const ay = Math.abs(cmd.moveY) > 0.1 ? Math.sign(cmd.moveY) : 0;
        const d = Math.hypot(ax, ay) || 1;
        f.aimX = ax / d;
        f.aimY = ay / d;
      }
      if (isDazed) {
        const wobble = Math.sin(this.tick * 0.45) * 0.17;
        const cosW = Math.cos(wobble);
        const sinW = Math.sin(wobble);
        const nx = f.aimX * cosW - f.aimY * sinW;
        const ny = f.aimX * sinW + f.aimY * cosW;
        f.aimX = nx;
        f.aimY = ny;
      }
      if (Math.abs(cmd.moveX) > 0.1) {
        f.facingX = Math.sign(cmd.moveX);
      }

      // Containment Cage Trapped Escape Guarantee (3 Dash/Shoot rattles @ 0.22s CD)
      if (f.trappedInCageId !== null) {
        if ((cmd.dashPressed || cmd.shootPressed) && f.cageRattleCooldown <= 0) {
          f.cageRattleCooldown = 0.22;
          this.damageEntity(f.trappedInCageId, 22, ent.id, 'cage_rattle', pos.x, pos.y);
          const cage = this.entities.entities.get(f.trappedInCageId);
          if (cage) {
            cage.body.applyImpulse({ x: this.rng.range(-3, 3), y: -4.0 }, true);
          }
        }
        f.expression = 'CRUSHED';
        continue;
      }

      // Ground & Wall contact probes
      f.grounded = false;
      f.wallContactDir = 0;
      const probeDist = shape.boundingRadius + 0.16;
      const rayFilter = makeInteractionGroups(
        0xffff,
        LAYER_WORLD_STATIC | LAYER_WORLD_BLOCKS | LAYER_HEAVY_PROP
      );

      for (const ox of [-0.28, 0, 0.28]) {
        const rDown = new RAPIER.Ray({ x: pos.x + ox, y: pos.y }, { x: 0, y: 1 });
        const hitDown = this.physicsWorld.castRay(rDown, probeDist, true, undefined, rayFilter, undefined, ent.body);
        if (hitDown) {
          f.grounded = true;
          break;
        }
      }
      const rLeft = new RAPIER.Ray({ x: pos.x, y: pos.y }, { x: -1, y: 0 });
      if (this.physicsWorld.castRay(rLeft, probeDist, true, undefined, rayFilter, undefined, ent.body)) {
        f.wallContactDir = -1;
      }
      const rRight = new RAPIER.Ray({ x: pos.x, y: pos.y }, { x: 1, y: 0 });
      if (this.physicsWorld.castRay(rRight, probeDist, true, undefined, rayFilter, undefined, ent.body)) {
        f.wallContactDir = 1;
      }

      if (f.grounded) f.coyoteTimer = 0.10;
      else f.coyoteTimer = Math.max(0, f.coyoteTimer - dt);

      if (cmd.jumpPressed) f.jumpBufferTimer = 0.12;
      else f.jumpBufferTimer = Math.max(0, f.jumpBufferTimer - dt);

      // Star-Shuriken TALON_CLING wall hang
      if (
        shape.passiveTraitId === 'TALON_CLING' &&
        !f.grounded &&
        f.wallContactDir !== 0 &&
        Math.sign(cmd.moveX) === f.wallContactDir &&
        f.wallClingTimer < 2.5
      ) {
        f.wallClingTimer += dt;
        ent.body.setLinvel({ x: 0, y: Math.min(0, vel.y) * 0.2 }, true);
      } else if (f.grounded) {
        f.wallClingTimer = 0;
      }

      // Movement & Torque Rolling
      let speedMult = 1.0;
      if (isChrono) speedMult *= 1.45;
      if (isCryo) speedMult *= 0.60;
      if (ent.chemistry.statuses.get('POLYMER_WELDED')?.active) speedMult *= 0.35;

      const maxSpd = shape.maxGroundSpeed * speedMult;
      const accel = shape.moveAcceleration * speedMult * (f.grounded ? 1.0 : shape.airControlFactor);

      if (f.dashTimer > 0) {
        f.dashTimer -= dt;
      } else if (Math.abs(cmd.moveX) > 0.05) {
        if (shape.passiveTraitId === 'ROLLING_TORQUE' || shape.passiveTraitId === 'GEAR_TRACTION') {
          ent.body.applyTorqueImpulse(cmd.moveX * 28.0 * dt, true);
        }
        if (cmd.moveX * vel.x < maxSpd) {
          ent.body.applyImpulse({ x: cmd.moveX * accel * ent.body.mass() * dt, y: 0 }, true);
        }
      } else if (f.grounded) {
        // Crisp horizontal stop damping on ground
        ent.body.applyImpulse({ x: -vel.x * ent.body.mass() * 8.0 * dt, y: 0 }, true);
      }

      // Jump & Wall Jump
      if (f.jumpBufferTimer > 0) {
        const jumpMult = isCryo ? 0.8 : 1.0;
        if (f.coyoteTimer > 0) {
          f.jumpBufferTimer = 0;
          f.coyoteTimer = 0;
          ent.body.setLinvel({ x: vel.x, y: 0 }, true);
          ent.body.applyImpulse({ x: 0, y: -shape.jumpImpulse * jumpMult }, true);
          f.squashX = 0.78;
        } else if (f.wallContactDir !== 0) {
          f.jumpBufferTimer = 0;
          const [wx, wy] = shape.wallJumpImpulse;
          ent.body.setLinvel({ x: 0, y: 0 }, true);
          ent.body.applyImpulse({ x: -f.wallContactDir * wx * jumpMult, y: -wy * jumpMult }, true);
          f.squashX = 0.78;
        }
      }

      // Dash (also snaps POLYMER_WELDED glue!)
      if (cmd.dashPressed && f.dashCooldown <= 0 && f.energy >= shape.dashEnergyCost) {
        if (ent.chemistry.statuses.has('POLYMER_WELDED')) {
          ent.chemistry.statuses.delete('POLYMER_WELDED');
          this.materialChemistry.releasePolymerWeldJoints(this, ent.id);
        }
        f.energy -= shape.dashEnergyCost;
        f.dashTimer = shape.dashDurationSec;
        f.dashCooldown = (isChrono ? 0.25 : 0.50) * (isElectrified ? 1.4 : 1.0);
        f.ragdollTimer = 0.45;
        const dashDirX = Math.abs(cmd.moveX) > 0.1 ? Math.sign(cmd.moveX) : f.aimX;
        const dashDirY = Math.abs(cmd.moveY) > 0.1 ? Math.sign(cmd.moveY) * 0.5 : f.aimY * 0.3;
        const dl = Math.hypot(dashDirX, dashDirY) || 1;
        f.dashDirX = dashDirX / dl;
        f.dashDirY = dashDirY / dl;
        ent.body.setLinvel({ x: 0, y: 0 }, true);
        ent.body.applyImpulse(
          {
            x: f.dashDirX * shape.dashImpulse * (isOvercharged ? 1.35 : 1.0),
            y: f.dashDirY * shape.dashImpulse * (isOvercharged ? 1.35 : 1.0) - 2.0
          },
          true
        );
        this.events.emit({ type: 'AudioCue', cueId: 'whoosh', x: pos.x, y: pos.y, intensity: 0.75, pitchMul: 1.2 });
      }

      // Active Self-Righting PID Gyro vs Ragdoll & Gyroscopic Spin Stability (Section 3.2)
      if (shape.gyroStiffness > 0) {
        const ang = ent.body.rotation();
        const angVel = ent.body.angvel();
        if (Math.abs(angVel) > 15.0) {
          ent.body.setAngularDamping(2.8);
        } else {
          ent.body.setAngularDamping(0.35);
        }
        const e = Math.atan2(Math.sin(0 - ang), Math.cos(0 - ang));
        const effStiff = f.ragdollTimer > 0 ? shape.gyroStiffness * 0.06 : shape.gyroStiffness;
        const torque = Math.max(-32.0, Math.min(32.0, e * effStiff - angVel * shape.gyroDamping));
        ent.body.applyTorqueImpulse(torque * dt, true);
      }

      // Signature Shape Ability (Q / I / RMB)
      if (cmd.specialPressed && f.abilityCooldown <= 0 && f.energy >= shape.abilityEnergyCost) {
        const actFn = SHAPE_ABILITY_ACTIVATE[shape.abilityId];
        if (actFn) {
          f.energy -= shape.abilityEnergyCost;
          f.abilityCooldown = shape.abilityCooldownSec;
          actFn(this, ent, cmd);
        }
      }
      const tickFn = SHAPE_ABILITY_TICK[shape.abilityId];
      if (tickFn) {
        tickFn(this, ent, dt, cmd);
      }

      // Swap / Grab-Throw (F / K / Y)
      this.updateGrabAndSwap(ent, cmd);

      // Weapon Firing / Reloading / Cooldowns
      this.updateFighterWeapons(ent, cmd, dt);

      // Expression state machine (8-state)
      if (f.isCrushed) f.expression = 'CRUSHED';
      else if (isDazed || f.ragdollTimer > 0.15) f.expression = 'DIZZY';
      else if (f.dashTimer > 0) f.expression = 'DASH';
      else if (f.hp <= f.maxHp * 0.3) f.expression = 'LOW_HP';
      else if (cmd.shootHeld || cmd.shootPressed) f.expression = 'AIM';
      else f.expression = 'IDLE';
    }
  }

  private updateGrabAndSwap(ent: EntityRecord, cmd: CommandFrame): void {
    const f = ent.fighter!;
    const p = ent.body.translation();

    // Update carried prop position via spring-like target hold
    if (f.grabbedPropId !== null) {
      const grabbed = this.entities.entities.get(f.grabbedPropId);
      if (!grabbed) {
        f.grabbedPropId = null;
      } else {
        const holdX = p.x + f.aimX * 1.1;
        const holdY = p.y + f.aimY * 1.1;
        const gp = grabbed.body.translation();
        grabbed.body.setLinvel({ x: (holdX - gp.x) * 18, y: (holdY - gp.y) * 18 }, true);

        // Throw carried prop on Shoot or Swap/Grab!
        if (cmd.shootPressed || cmd.swapGrabPressed) {
          grabbed.body.setLinvel({ x: f.aimX * 19.0, y: f.aimY * 19.0 }, true);
          f.grabbedPropId = null;
          return;
        }
        return;
      }
    }

    if (!cmd.swapGrabPressed) return;

    // If Polarity Inductor is active, toggle polarity N <-> S when not near a pedestal
    const activeSlot = f.weapons[f.activeWeaponIndex];
    if (activeSlot?.weaponId === 'polarity_inductor' && cmd.moveY >= -0.2) {
      let nearPedestal = false;
      for (const ped of this.pedestals) {
        if (Math.hypot(ped.x - p.x, ped.y - p.y) <= 1.6) {
          nearPedestal = true;
          break;
        }
      }
      if (!nearPedestal) {
        activeSlot.polaritySign = activeSlot.polaritySign === 1 ? -1 : 1;
        return;
      }
    }

    // Release harpoon if attached
    if (f.harpoonProjectileId !== null) {
      for (const [jid, jrec] of Array.from(this.entities.joints)) {
        if (jrec.jointType === 'harpoon' && (jrec.entityA === ent.id || jrec.entityB === ent.id)) {
          this.entities.removeJoint(this.physicsWorld, jid);
        }
      }
      f.harpoonProjectileId = null;
      return;
    }

    // Check weapon pedestal vs loose prop grab (Down + F prioritizes prop grab!)
    let bestPedestal: PedestalEntity | null = null;
    let bestPedDist = 1.6;
    if (cmd.moveY <= 0.4) {
      for (const ped of this.pedestals) {
        if (ped.cooldownTimer > 0) continue;
        const d = Math.hypot(ped.x - p.x, ped.y - p.y);
        if (d <= bestPedDist) {
          bestPedDist = d;
          bestPedestal = ped;
        }
      }
    }

    let bestProp: EntityRecord | null = null;
    let bestPropDist = 1.6;
    for (const cand of this.entities.entities.values()) {
      if (cand.id === ent.id || cand.body.isFixed() || cand.kind === 'debris' || cand.kind === 'projectile') continue;
      if (cand.kind !== 'prop' && cand.kind !== 'block') continue;
      if (cand.baseMassKg > 9.0) continue;
      const cp = cand.body.translation();
      const d = Math.hypot(cp.x - p.x, cp.y - p.y);
      if (d <= bestPropDist) {
        bestPropDist = d;
        bestProp = cand;
      }
    }

    if (bestPedestal && (!bestProp || cmd.moveY <= 0.4)) {
      this.equipWeapon(ent, bestPedestal.weaponId);
      bestPedestal.cooldownTimer = 3.0;
    } else if (bestProp) {
      f.grabbedPropId = bestProp.id;
    } else if (f.weapons[1] !== null) {
      f.activeWeaponIndex = f.activeWeaponIndex === 0 ? 1 : 0;
    }
  }

  public equipWeapon(ent: EntityRecord, weaponId: string): void {
    const f = ent.fighter;
    const def = WEAPON_REGISTRY[weaponId];
    if (!f || !def) return;

    const newSlot: WeaponSlotState = {
      weaponId: def.id,
      ammo: def.maxAmmo,
      maxAmmo: def.maxAmmo,
      reloadTimer: 0,
      cooldownTimer: 0,
      chargeTimer: 0,
      spreadAccum: 0,
      recoilOffset: 0,
      continuousHeatTimer: 0,
      polaritySign: 1,
      staffNextPropId: 'granite_boulder',
      portalNextSlot: 'A'
    };

    if (f.weapons[1] === null && f.weapons[0].weaponId !== def.id) {
      f.weapons[1] = newSlot;
      f.activeWeaponIndex = 1;
    } else {
      f.weapons[f.activeWeaponIndex] = newSlot;
    }

    if (def.id === 'wrecking_flail') {
      this.attachWreckingFlail(ent);
    }
  }

  private attachWreckingFlail(ent: EntityRecord): void {
    const f = ent.fighter!;
    if (f.flailBallId !== null && this.entities.entities.has(f.flailBallId)) return;
    const p = ent.body.translation();
    let prevBody = ent.body;
    let prevId = ent.id;
    const chainCount = 4;
    for (let i = 0; i < chainCount; i++) {
      const cy = p.y + (i + 1) * 0.35;
      const link = this.spawnBlock({
        materialId: 'steel_girder',
        x: p.x,
        y: cy,
        width: 0.14,
        height: 0.32,
        isStatic: false
      });
      if (!link) continue;
      link.body.setLinearDamping(0.5);
      const jData = RAPIER.JointData.revolute({ x: 0, y: i === 0 ? 0.3 : 0.16 }, { x: 0, y: -0.16 });
      const jrec = this.createDestructibleJoint({
        entityA: prevId,
        entityB: link.id,
        jointType: 'flail',
        jointData: jData,
        restLength: 0.35,
        springStiffness: 0,
        breakForce: 9999,
        maxStretchM: 3.0,
        anchorLocalA: { x: 0, y: i === 0 ? 0.3 : 0.16 },
        anchorLocalB: { x: 0, y: -0.16 },
        color: '#3C434F'
      });
      if (jrec) jrec.joint.setContactsEnabled(false);
      f.flailChainIds.push(link.id);
      prevBody = link.body;
      prevId = link.id;
    }
    const ball = this.spawnProp({
      propId: 'granite_boulder',
      x: p.x,
      y: p.y + (chainCount + 1) * 0.35,
      ownerId: ent.id
    });
    if (ball && prevBody) {
      ball.colorPrimary = '#232830';
      ball.colorHighlight = '#5D6D7E';
      const jData = RAPIER.JointData.revolute({ x: 0, y: 0.16 }, { x: 0, y: -0.55 });
      const jrec = this.createDestructibleJoint({
        entityA: prevId,
        entityB: ball.id,
        jointType: 'flail',
        jointData: jData,
        restLength: 0.5,
        springStiffness: 0,
        breakForce: 9999,
        maxStretchM: 3.0,
        anchorLocalA: { x: 0, y: 0.16 },
        anchorLocalB: { x: 0, y: -0.55 },
        color: '#232830'
      });
      if (jrec) jrec.joint.setContactsEnabled(false);
      f.flailBallId = ball.id;
    }
  }

  private updateFighterWeapons(ent: EntityRecord, cmd: CommandFrame, dt: number): void {
    const f = ent.fighter!;
    const slot = f.weapons[f.activeWeaponIndex];
    if (!slot) return;
    const weapon = WEAPON_REGISTRY[slot.weaponId];
    if (!weapon) return;

    const isOver = f.activeBuffs.has('overcharge_energy');
    const isChrono = f.activeBuffs.has('chrono_haste');
    const rateMult = (isOver ? 1.4 : 1.0) * (isChrono ? 1.3 : 1.0);
    const reloadMult = isOver ? 1.5 : 1.0;

    if (slot.cooldownTimer > 0) slot.cooldownTimer = Math.max(0, slot.cooldownTimer - dt * rateMult);
    slot.recoilOffset *= Math.pow(0.001, dt);
    if (!cmd.shootHeld) {
      slot.spreadAccum = Math.max(0, slot.spreadAccum - (4.5 / 0.35) * dt);
    }

    if (slot.reloadTimer > 0) {
      slot.reloadTimer -= dt * reloadMult;
      if (slot.reloadTimer <= 0) {
        slot.reloadTimer = 0;
        slot.ammo = slot.maxAmmo;
      }
      return;
    }

    const wantsFire =
      weapon.fireMode === 'semi'
        ? cmd.shootPressed
        : weapon.fireMode === 'auto' || weapon.fireMode === 'continuous'
          ? cmd.shootHeld || cmd.shootPressed
          : cmd.shootHeld;

    if (weapon.fireMode === 'hold_charge') {
      if (cmd.shootHeld) {
        slot.chargeTimer = Math.min(weapon.maxChargeSec, slot.chargeTimer + dt);
        if (weapon.firePatternId === 'gravity_tether_beam' || weapon.firePatternId === 'winch_harpoon_fire') {
          if (f.energy >= weapon.energyCost * dt) {
            f.energy -= weapon.energyCost * dt;
            const fn = WEAPON_FIRE_HANDLERS[weapon.firePatternId];
            if (fn) fn(this, ent, slot, weapon, f.aimX, f.aimY, cmd);
          }
        }
        return;
      } else if (slot.chargeTimer > 0) {
        // Release trigger!
        if (weapon.firePatternId === 'gravity_tether_beam' && f.tetherTargetId !== null) {
          const t = this.entities.entities.get(f.tetherTargetId);
          if (t && !t.body.isFixed()) {
            t.body.applyImpulse({ x: f.aimX * 13.0, y: f.aimY * 13.0 - 2.0 }, true);
          }
          f.tetherTargetId = null;
        } else {
          const fn = WEAPON_FIRE_HANDLERS[weapon.firePatternId];
          if (fn) fn(this, ent, slot, weapon, f.aimX, f.aimY, cmd);
        }
        slot.chargeTimer = 0;
        return;
      }
      return;
    }

    if (!wantsFire) return;
    if (slot.cooldownTimer > 0) return;

    if (slot.maxAmmo > 0 && slot.ammo <= 0) {
      slot.reloadTimer = weapon.reloadDurationSec;
      return;
    }
    if (weapon.energyCost > 0 && f.energy < weapon.energyCost) return;

    const handler = WEAPON_FIRE_HANDLERS[weapon.firePatternId];
    if (!handler) return;

    if (weapon.energyCost > 0) f.energy -= weapon.energyCost;
    if (slot.maxAmmo > 0) {
      slot.ammo--;
      if (slot.ammo <= 0) {
        slot.reloadTimer = weapon.reloadDurationSec;
      }
    }
    slot.cooldownTimer = weapon.fireCooldownSec;
    handler(this, ent, slot, weapon, f.aimX, f.aimY, cmd);
  }

  private updateEnemies(dt: number): void {
    for (const ent of this.entities.entities.values()) {
      if (!ent.enemy) continue;
      const def = ENEMY_REGISTRY[ent.enemy.archetypeId];
      if (!def) continue;
      const fn = ENEMY_AI_MACHINES[def.aiMachineId];
      if (fn) fn(this, ent, dt);
    }
  }

  private updatePedestals(dt: number): void {
    for (const ped of this.pedestals) {
      if (ped.cooldownTimer > 0) ped.cooldownTimer = Math.max(0, ped.cooldownTimer - dt);
    }
  }

  private checkKillBounds(): void {
    const toDestroy: EntityId[] = [];
    for (const ent of this.entities.entities.values()) {
      if (ent.body.isFixed()) continue;
      const p = ent.body.translation();
      if (p.y > this.killY || p.x < -8 || p.x > this.arenaWidthM + 8) {
        if (ent.fighter && ent.fighter.alive) {
          this.damageEntity(ent.id, 9999, null, 'out_of_bounds', p.x, p.y);
        } else if (ent.kind !== 'fighter') {
          toDestroy.push(ent.id);
        }
      }
    }
    for (const id of toDestroy) {
      this.entities.destroyEntity(this.physicsWorld, id);
    }
  }

  public getSnapshot(): SimulationStateSnapshot {
    const fighters: SimulationStateSnapshot['fighters'] = [];
    for (const ent of this.entities.entities.values()) {
      if (!ent.fighter) continue;
      const p = ent.body.translation();
      const v = ent.body.linvel();
      fighters.push({
        id: ent.id,
        playerIndex: ent.fighter.playerIndex,
        x: p.x,
        y: p.y,
        angle: ent.body.rotation(),
        vx: v.x,
        vy: v.y,
        hp: ent.fighter.hp,
        energy: ent.fighter.energy,
        alive: ent.fighter.alive
      });
    }
    fighters.sort((a, b) => a.playerIndex - b.playerIndex);
    return {
      tick: this.tick,
      rngState: this.rng.getState(),
      fighters
    };
  }
}
