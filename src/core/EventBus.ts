export interface Vec2 {
  x: number;
  y: number;
}

export type GameEvent =
  | {
      type: 'CollisionImpact';
      entityA: number;
      entityB: number;
      x: number;
      y: number;
      nx: number;
      ny: number;
      impactSpeed: number;
      impulse: number;
      damageA: number;
      damageB: number;
      soundProfileA: string;
      soundProfileB: string;
      massA: number;
      massB: number;
    }
  | {
      type: 'JointSnapped';
      jointId: number;
      jointType: string;
      x: number;
      y: number;
    }
  | {
      type: 'Explosion';
      x: number;
      y: number;
      radius: number;
      maxDamage: number;
      maxImpulse: number;
      sourceEntityId: number | null;
      ownerId: number | null;
      color: string;
      style: 'fire' | 'singularity' | 'sonic' | 'shock' | 'cluster';
    }
  | {
      type: 'AnchorSlam';
      entityId: number;
      x: number;
      y: number;
      radius: number;
    }
  | {
      type: 'Repulsor';
      entityId: number;
      x: number;
      y: number;
      radius: number;
    }
  | {
      type: 'SingularityBurst';
      x: number;
      y: number;
      radius: number;
    }
  | {
      type: 'PortalTeleport';
      entityId: number;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
    }
  | {
      type: 'EntityDamaged';
      entityId: number;
      attackerId: number | null;
      amount: number;
      x: number;
      y: number;
      isCrit: boolean;
      cause: string;
    }
  | {
      type: 'EntityKilled';
      entityId: number;
      killerId: number | null;
      x: number;
      y: number;
      kind: 'fighter' | 'enemy' | 'boss' | 'block' | 'prop';
    }
  | {
      type: 'BlockFractured';
      entityId: number;
      materialId: string;
      x: number;
      y: number;
      chunkCount: number;
    }
  | {
      type: 'WeaponFired';
      shooterId: number;
      weaponId: string;
      x: number;
      y: number;
      dirX: number;
      dirY: number;
      muzzleFlashStyle: string;
    }
  | {
      type: 'BeamTrace';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color: string;
      widthPx: number;
      durationSec: number;
      style: 'laser' | 'lightning' | 'plasma' | 'sonic' | 'tether';
    }
  | {
      type: 'PickupCollected';
      collectorId: number;
      pickupId: string;
      x: number;
      y: number;
    }
  | {
      type: 'StatusReaction';
      entityId: number;
      reactionId: string;
      x: number;
      y: number;
    }
  | {
      type: 'FluidSplash';
      fluidType: 'water' | 'magma' | 'slime';
      x: number;
      y: number;
      intensity: number;
    }
  | {
      type: 'AudioCue';
      cueId: string;
      x: number;
      y: number;
      intensity: number;
      pitchMul: number;
    }
  | {
      type: 'ParticleBurst';
      x: number;
      y: number;
      vx: number;
      vy: number;
      count: number;
      color: string;
      sizePx: number;
      lifeSec: number;
      spreadRad: number;
      emissive: boolean;
      gravityMul: number;
    }
  | {
      type: 'CameraTrauma';
      amount: number;
      hitstopTicks: number;
      killFlash: boolean;
    }
  | {
      type: 'ModeSignal';
      signal: string;
      payload: Record<string, number | string | boolean>;
    };

export class EventBus {
  private queue: GameEvent[] = [];
  private listeners = new Map<GameEvent['type'], Array<(ev: GameEvent) => void>>();
  public history: GameEvent[] = [];
  private recordHistory = false;

  public setRecordHistory(enabled: boolean): void {
    this.recordHistory = enabled;
    if (!enabled) this.history = [];
  }

  public emit(event: GameEvent): void {
    this.queue.push(event);
    if (this.recordHistory) {
      this.history.push(event);
    }
    const list = this.listeners.get(event.type);
    if (list) {
      for (let i = 0; i < list.length; i++) {
        list[i](event);
      }
    }
  }

  public on<T extends GameEvent['type']>(
    type: T,
    handler: (ev: Extract<GameEvent, { type: T }>) => void
  ): () => void {
    let list = this.listeners.get(type);
    if (!list) {
      list = [];
      this.listeners.set(type, list);
    }
    const wrapped = handler as (ev: GameEvent) => void;
    list.push(wrapped);
    return () => {
      const arr = this.listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(wrapped);
      if (idx >= 0) arr.splice(idx, 1);
    };
  }

  public drain(): GameEvent[] {
    if (this.queue.length === 0) return [];
    const out = this.queue;
    this.queue = [];
    return out;
  }

  public clear(): void {
    this.queue.length = 0;
    this.history.length = 0;
  }
}
