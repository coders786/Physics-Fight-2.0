import type RAPIER from '@dimforge/rapier2d-compat';
import type { EntityId, EntityManager, EntityRecord, DestructibleJointRecord } from './EntityManager';
import type { EventBus } from './EventBus';
import type { SeededPRNG } from './SeededPRNG';
import type { CommandFrame } from './CommandFrame';

export interface ISimulationWorld {
  readonly rapier: typeof RAPIER;
  readonly physicsWorld: RAPIER.World;
  readonly eventQueue: RAPIER.EventQueue;
  readonly entities: EntityManager;
  readonly events: EventBus;
  readonly rng: SeededPRNG;
  readonly tick: number;
  readonly fixedDt: number;
  hitstopTicks: number;
  gravityY: number;
  arenaWidthM: number;
  arenaHeightM: number;
  killY: number;

  damageEntity(
    targetId: EntityId,
    amount: number,
    attackerId: EntityId | null,
    cause: string,
    hitX?: number,
    hitY?: number
  ): void;

  applyStatus(
    targetId: EntityId,
    statusId: string,
    amount: number,
    sourceId: EntityId | null
  ): void;

  triggerExplosion(params: {
    x: number;
    y: number;
    radius: number;
    maxDamage: number;
    maxImpulse: number;
    sourceEntityId: EntityId | null;
    ownerId: EntityId | null;
    heatAmount?: number;
    applyDaze?: boolean;
    style?: 'fire' | 'singularity' | 'sonic' | 'shock' | 'cluster';
    color?: string;
  }): void;

  spawnProjectile(params: {
    projectileId: string;
    weaponId: string;
    ownerId: EntityId;
    x: number;
    y: number;
    dirX: number;
    dirY: number;
    speedOverride?: number;
    statusOverride?: string | null;
  }): EntityRecord | null;

  spawnProp(params: {
    propId: string;
    x: number;
    y: number;
    vx?: number;
    vy?: number;
    angvel?: number;
    ownerId?: EntityId | null;
  }): EntityRecord | null;

  spawnBlock(params: {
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
  }): EntityRecord | null;

  spawnDebrisPolygon(params: {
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
  }): EntityRecord | null;

  spawnPickup(pickupId: string, x: number, y: number): EntityRecord | null;

  spawnEnemy(archetypeId: string, x: number, y: number): EntityRecord | null;

  createDestructibleJoint(params: {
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
  }): DestructibleJointRecord | null;

  getCommandFrame(entityId: EntityId): CommandFrame | undefined;
}
