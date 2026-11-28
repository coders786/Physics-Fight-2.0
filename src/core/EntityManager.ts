import type RAPIER from '@dimforge/rapier2d-compat';

export type EntityId = number;

// Collision bitmasks (Section 3.1)
export const LAYER_WORLD_STATIC = 0x0001;
export const LAYER_WORLD_BLOCKS = 0x0002;
export const LAYER_FIGHTER_PLAYER = 0x0004;
export const LAYER_FIGHTER_ENEMY = 0x0008;
export const LAYER_PROJECTILE = 0x0010;
export const LAYER_HEAVY_PROP = 0x0020;
export const LAYER_PICKUP_POD = 0x0040;
export const LAYER_DEBRIS_CHUNK = 0x0080;
export const LAYER_SHARP_SHARD = 0x0100;
export const LAYER_SENSOR_VOLUME = 0x0200;

export const ALL_SOLID_WORLD =
  LAYER_WORLD_STATIC | LAYER_WORLD_BLOCKS | LAYER_HEAVY_PROP;

export function makeInteractionGroups(membership: number, filter: number): number {
  return (((membership & 0xffff) * 65536) + (filter & 0xffff)) >>> 0;
}

export type EntityKind =
  | 'fighter'
  | 'enemy'
  | 'boss_part'
  | 'block'
  | 'prop'
  | 'projectile'
  | 'pickup'
  | 'debris'
  | 'static_wall'
  | 'fluid_sensor'
  | 'wind_sensor'
  | 'portal_sensor'
  | 'crown'
  | 'upgrade_pedestal';

export type ExpressionState =
  | 'IDLE'
  | 'AIM'
  | 'DASH'
  | 'LOW_HP'
  | 'DIZZY'
  | 'CRUSHED'
  | 'VICTORY'
  | 'DEAD';

export interface ActiveStatusInstance {
  statusId: string;
  stacks: number;
  active: boolean;
  remainingSec: number;
  sourceId: number | null;
  tickAccum: number;
}

export interface WeaponSlotState {
  weaponId: string;
  ammo: number;
  maxAmmo: number;
  reloadTimer: number;
  cooldownTimer: number;
  chargeTimer: number;
  spreadAccum: number;
  recoilOffset: number;
  continuousHeatTimer: number;
  polaritySign: 1 | -1;
  staffNextPropId: string;
  portalNextSlot: 'A' | 'B';
}

export interface FighterState {
  playerIndex: number;
  teamId: number;
  shapeId: string;
  isBot: boolean;
  alive: boolean;
  hp: number;
  maxHp: number;
  ghostHp: number;
  ghostHoldTimer: number;
  shieldHp: number;
  shieldTimer: number;
  energy: number;
  maxEnergy: number;
  facingX: number;
  aimX: number;
  aimY: number;
  grounded: boolean;
  wallContactDir: -1 | 0 | 1;
  coyoteTimer: number;
  jumpBufferTimer: number;
  dashTimer: number;
  dashCooldown: number;
  dashDirX: number;
  dashDirY: number;
  ragdollTimer: number;
  abilityCooldown: number;
  abilityActiveTimer: number;
  abilityAuxTimer: number;
  spawnGraceTimer: number;
  trappedInCageId: number | null;
  cageRattleCooldown: number;
  grabbedPropId: number | null;
  tetherJointId: number | null;
  tetherTargetId: number | null;
  harpoonProjectileId: number | null;
  flailChainIds: number[];
  flailBallId: number | null;
  capturedProjectiles: number[];
  squashX: number;
  squashVel: number;
  expression: ExpressionState;
  blinkTimer: number;
  nextBlinkInterval: number;
  flashTimer: number;
  crushAccumSec: number;
  isCrushed: boolean;
  wallClingTimer: number;
  wallClingNormalX: number;
  wallClingNormalY: number;
  scaleMultiplier: number;
  activeWeaponIndex: 0 | 1;
  weapons: [WeaponSlotState, WeaponSlotState | null];
  activeBuffs: Map<string, number>;
  roundsWon: number;
  score: number;
  kills: number;
  onboardingDone: Set<string>;
}

export interface EnemyAIState {
  archetypeId: string;
  isBoss: boolean;
  bossId: string | null;
  phase: number;
  state: string;
  stateTimer: number;
  targetEntityId: number | null;
  telegraphTimer: number;
  telegraphDuration: number;
  telegraphX: number;
  telegraphY: number;
  attachedJointId: number | null;
  orbitPropIds: number[];
  childEntityIds: number[];
  parentBossId: number | null;
  partRole: string | null;
  invulnerable: boolean;
}

export interface BlockState {
  materialId: string;
  width: number;
  height: number;
  vertices: Array<[number, number]>; // local meters
  hp: number;
  maxHp: number;
  isStatic: boolean;
  isConveyor: boolean;
  conveyorSpeed: number;
  isSpringPad: boolean;
  springImpulse: number;
  isFloodgate: boolean;
  floodgatePoolId: number | null;
  isCoreCrystal: boolean;
  coreTeamId: number | null;
  teamId: number | null;
  upgradeId: string | null;
  seed: number;
  flashTimer: number;
  crushAccumSec: number;
}

export interface PropState {
  propId: string;
  ownerId: number | null;
  hp: number;
  maxHp: number;
  radius: number;
  width: number;
  height: number;
  lifetime: number;
  maxLifetime: number;
  bounceCount: number;
  trappedEntityId: number | null;
  trappedTimer: number;
  armTimer: number;
  armed: boolean;
  detonateTimer: number;
  isSingularityActive: boolean;
  singularityTimer: number;
  isStickyGel: boolean;
  isSpiderMine: boolean;
  stuckToEntityId: number | null;
  portalPairId: number | null;
  isNitro: boolean;
  isCrown: boolean;
  flashTimer: number;
}

export interface ProjectileState {
  projectileId: string;
  weaponId: string;
  ownerId: number;
  damage: number;
  blockDamage: number;
  impulse: number;
  radius: number;
  speed: number;
  pierceLeft: number;
  bouncesLeft: number;
  age: number;
  maxAge: number;
  gravityScale: number;
  accel: number;
  maxSpeed: number;
  behaviorId: string;
  statusId: string | null;
  statusAmount: number;
  explosionRadius: number;
  explosionDamage: number;
  explosionImpulse: number;
  color: string;
  trailColor: string;
  capturedByTorusId: number | null;
  capturedOrbitAngle: number;
  hitEntities: Set<number>;
  lastBounceTick: number;
}

export interface PickupState {
  pickupId: string;
  parachuteOpen: boolean;
  age: number;
  maxAge: number;
  radius: number;
}

export interface DebrisState {
  materialId: string;
  vertices: Array<[number, number]>;
  isSharpShard: boolean;
  sharpTimer: number;
  fadeTimer: number;
  maxFadeTimer: number;
  settledTicks: number;
  color: string;
  innerColor: string;
}

export interface ChemistryState {
  heat: number; // 0..100
  frost: number; // 0..100
  chargeSign: -1 | 0 | 1; // magnetic polarity
  conductive: boolean;
  flammable: boolean;
  magneticSusceptibility: number;
  opticalReflectivity: number;
  statuses: Map<string, ActiveStatusInstance>;
}

export interface TransformSnapshot {
  prevX: number;
  prevY: number;
  prevAngle: number;
  currX: number;
  currY: number;
  currAngle: number;
}

export interface EntityRecord {
  id: EntityId;
  kind: EntityKind;
  body: RAPIER.RigidBody;
  colliders: RAPIER.Collider[];
  baseMassKg: number;
  baseGravityScale: number;
  layerMembership: number;
  layerFilter: number;
  transform: TransformSnapshot;
  lastPeakImpact: number;
  portalCooldown: number;
  soundProfile: string;
  colorPrimary: string;
  colorHighlight: string;
  colorShadow: string;
  patternId: string;
  chemistry: ChemistryState;
  fighter?: FighterState;
  enemy?: EnemyAIState;
  block?: BlockState;
  prop?: PropState;
  projectile?: ProjectileState;
  pickup?: PickupState;
  debris?: DebrisState;
}

export interface DestructibleJointRecord {
  id: number;
  joint: RAPIER.ImpulseJoint;
  entityA: EntityId;
  entityB: EntityId;
  jointType: 'bridge' | 'rope' | 'polymer_weld' | 'tether' | 'harpoon' | 'mite_bite' | 'boss_link' | 'flail';
  restLength: number;
  springStiffness: number;
  breakForce: number;
  maxStretchM: number;
  stressRatio: number;
  anchorLocalA: { x: number; y: number };
  anchorLocalB: { x: number; y: number };
  color: string;
  electrified: boolean;
  maxLifetime: number;
  age: number;
}

export interface FluidVolume {
  id: number;
  fluidType: 'water' | 'magma' | 'slime';
  x: number; // center X
  y: number; // center Y
  width: number;
  height: number;
  surfaceY: number;
  targetSurfaceY: number;
  density: number;
  viscosity: number;
  waveHeights: Float32Array; // 32 nodes
  waveVelocities: Float32Array; // 32 nodes
  floodgateCount: number;
  draining: boolean;
}

export interface WindField {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  dirX: number;
  dirY: number;
  forceN: number;
  remainingSec: number; // -1 = permanent arena turbine
  ownerId: number | null;
}

export interface PortalEndpoint {
  entityId: EntityId | null;
  x: number;
  y: number;
  normalX: number;
  normalY: number;
  active: boolean;
  lifetime: number;
}

export interface PortalPair {
  ownerId: number;
  portalA: PortalEndpoint;
  portalB: PortalEndpoint;
}

export interface SoftBodyLattice {
  id: number;
  nodeIds: [EntityId, EntityId, EntityId, EntityId];
  jointIds: number[];
  width: number;
  height: number;
  color: string;
}

export class EntityManager {
  private nextId = 1;
  private nextJointId = 1;
  private nextVolumeId = 1;
  public entities = new Map<EntityId, EntityRecord>();
  public bodyHandleToEntity = new Map<number, EntityId>();
  public colliderHandleToEntity = new Map<number, EntityId>();
  public joints = new Map<number, DestructibleJointRecord>();
  public fluidVolumes = new Map<number, FluidVolume>();
  public windFields = new Map<number, WindField>();
  public portals = new Map<number, PortalPair>();
  public softBodies = new Map<number, SoftBodyLattice>();
  public debrisQueue: EntityId[] = [];
  public pairDamageCooldowns = new Map<number, number>(); // key = min*1e6 + max -> tick

  public allocId(): EntityId {
    return this.nextId++;
  }

  public allocJointId(): number {
    return this.nextJointId++;
  }

  public allocVolumeId(): number {
    return this.nextVolumeId++;
  }

  public registerEntity(record: EntityRecord): void {
    this.entities.set(record.id, record);
    this.bodyHandleToEntity.set(record.body.handle, record.id);
    for (let i = 0; i < record.colliders.length; i++) {
      this.colliderHandleToEntity.set(record.colliders[i].handle, record.id);
    }
    if (record.kind === 'debris') {
      this.debrisQueue.push(record.id);
    }
  }

  public registerAdditionalCollider(entityId: EntityId, collider: RAPIER.Collider): void {
    const rec = this.entities.get(entityId);
    if (!rec) return;
    rec.colliders.push(collider);
    this.colliderHandleToEntity.set(collider.handle, entityId);
  }

  public getByColliderHandle(handle: number): EntityRecord | undefined {
    const id = this.colliderHandleToEntity.get(handle);
    return id !== undefined ? this.entities.get(id) : undefined;
  }

  public getByBodyHandle(handle: number): EntityRecord | undefined {
    const id = this.bodyHandleToEntity.get(handle);
    return id !== undefined ? this.entities.get(id) : undefined;
  }

  public removeJoint(rapierWorld: RAPIER.World, jointId: number): boolean {
    const jrec = this.joints.get(jointId);
    if (!jrec) return false;
    this.joints.delete(jointId);
    try {
      if (jrec.joint.isValid()) {
        rapierWorld.removeImpulseJoint(jrec.joint, true);
      }
    } catch {
      // Joint already invalidated by body removal
    }
    return true;
  }

  public destroyEntity(rapierWorld: RAPIER.World, entityId: EntityId): boolean {
    const rec = this.entities.get(entityId);
    if (!rec) return false;

    // 1. Clean up any joints attached to this entity BEFORE removing RigidBody
    const toRemoveJoints: number[] = [];
    for (const [jid, jrec] of this.joints) {
      if (jrec.entityA === entityId || jrec.entityB === entityId) {
        toRemoveJoints.push(jid);
      }
    }
    for (let i = 0; i < toRemoveJoints.length; i++) {
      this.removeJoint(rapierWorld, toRemoveJoints[i]);
    }

    // 2. Release references in Fighters / Props / Enemies
    if (rec.kind === 'prop' && rec.prop?.trappedEntityId !== null && rec.prop?.trappedEntityId !== undefined) {
      const victim = this.entities.get(rec.prop.trappedEntityId);
      if (victim?.fighter && victim.fighter.trappedInCageId === entityId) {
        victim.fighter.trappedInCageId = null;
      }
    }

    for (const other of this.entities.values()) {
      if (other.fighter) {
        if (other.fighter.grabbedPropId === entityId) other.fighter.grabbedPropId = null;
        if (other.fighter.tetherTargetId === entityId) other.fighter.tetherTargetId = null;
        if (other.fighter.harpoonProjectileId === entityId) other.fighter.harpoonProjectileId = null;
        if (other.fighter.trappedInCageId === entityId) other.fighter.trappedInCageId = null;
        const capIdx = other.fighter.capturedProjectiles.indexOf(entityId);
        if (capIdx >= 0) other.fighter.capturedProjectiles.splice(capIdx, 1);
      }
      if (other.enemy) {
        if (other.enemy.targetEntityId === entityId) other.enemy.targetEntityId = null;
        const orbIdx = other.enemy.orbitPropIds.indexOf(entityId);
        if (orbIdx >= 0) other.enemy.orbitPropIds.splice(orbIdx, 1);
      }
    }

    // 3. Remove collider & body handle mappings
    for (let i = 0; i < rec.colliders.length; i++) {
      this.colliderHandleToEntity.delete(rec.colliders[i].handle);
    }
    this.bodyHandleToEntity.delete(rec.body.handle);
    this.entities.delete(entityId);

    if (rec.kind === 'debris') {
      const idx = this.debrisQueue.indexOf(entityId);
      if (idx >= 0) this.debrisQueue.splice(idx, 1);
    }

    // 4. Remove RigidBody from Rapier world
    try {
      if (rapierWorld.bodies.contains(rec.body.handle)) {
        rapierWorld.removeRigidBody(rec.body);
      }
    } catch {
      // Safe fallback
    }

    return true;
  }

  public resetAll(rapierWorld: RAPIER.World): void {
    const allJointIds = Array.from(this.joints.keys());
    for (let i = 0; i < allJointIds.length; i++) {
      this.removeJoint(rapierWorld, allJointIds[i]);
    }
    const allEntityIds = Array.from(this.entities.keys());
    for (let i = 0; i < allEntityIds.length; i++) {
      this.destroyEntity(rapierWorld, allEntityIds[i]);
    }
    this.entities.clear();
    this.bodyHandleToEntity.clear();
    this.colliderHandleToEntity.clear();
    this.joints.clear();
    this.fluidVolumes.clear();
    this.windFields.clear();
    this.portals.clear();
    this.softBodies.clear();
    this.debrisQueue.length = 0;
    this.pairDamageCooldowns.clear();
    this.nextId = 1;
    this.nextJointId = 1;
    this.nextVolumeId = 1;
  }
}
