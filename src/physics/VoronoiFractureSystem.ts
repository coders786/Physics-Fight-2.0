import type { ISimulationWorld } from '../core/SimulationContext';
import {
  LAYER_DEBRIS_CHUNK,
  LAYER_FIGHTER_ENEMY,
  LAYER_FIGHTER_PLAYER,
  LAYER_SHARP_SHARD,
  LAYER_WORLD_BLOCKS,
  LAYER_WORLD_STATIC,
  makeInteractionGroups,
  type EntityRecord
} from '../core/EntityManager';
import { MATERIAL_REGISTRY } from '../registries/MaterialRegistry';

export function computePolygonArea(verts: Array<[number, number]>): number {
  let sum = 0;
  const n = verts.length;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = verts[i];
    const [x1, y1] = verts[(i + 1) % n];
    sum += x0 * y1 - x1 * y0;
  }
  return Math.abs(sum) * 0.5;
}

export function computePolygonCentroid(verts: Array<[number, number]>): [number, number] {
  let signedArea = 0;
  let cx = 0;
  let cy = 0;
  const n = verts.length;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = verts[i];
    const [x1, y1] = verts[(i + 1) % n];
    const a = x0 * y1 - x1 * y0;
    signedArea += a;
    cx += (x0 + x1) * a;
    cy += (y0 + y1) * a;
  }
  signedArea *= 0.5;
  if (Math.abs(signedArea) < 1e-6) {
    let ax = 0;
    let ay = 0;
    for (let i = 0; i < n; i++) {
      ax += verts[i][0];
      ay += verts[i][1];
    }
    return [ax / n, ay / n];
  }
  return [cx / (6 * signedArea), cy / (6 * signedArea)];
}

function normalizeAngle(a: number): number {
  let r = a;
  while (r < 0) r += Math.PI * 2;
  while (r >= Math.PI * 2) r -= Math.PI * 2;
  return r;
}

function rayIntersectSegment(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): [number, number] | null {
  const sx = bx - ax;
  const sy = by - ay;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-8) return null;
  const qpx = ax - ox;
  const qpy = ay - oy;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * dy - qpy * dx) / denom;
  if (t >= 0 && u >= -1e-4 && u <= 1.0001) {
    return [ox + t * dx, oy + t * dy];
  }
  return null;
}

export class VoronoiFractureSystem {
  public static readonly MAX_DEBRIS_POOL = 160;

  public fractureBlock(
    world: ISimulationWorld,
    blockEntity: EntityRecord,
    hitWorldX: number,
    hitWorldY: number
  ): void {
    const block = blockEntity.block;
    if (!block) return;

    const mat = MATERIAL_REGISTRY[block.materialId];
    if (!mat || !mat.shatterable || mat.fractureChunkCount <= 0) return;

    const area = computePolygonArea(block.vertices);
    if (area <= 0.12) return; // Section 3.5 pre-condition: prevent infinite micro-sharding

    const pos = blockEntity.body.translation();
    const angle = blockEntity.body.rotation();
    const cosA = Math.cos(-angle);
    const sinA = Math.sin(-angle);
    const dxWorld = hitWorldX - pos.x;
    const dyWorld = hitWorldY - pos.y;
    let seedX = dxWorld * cosA - dyWorld * sinA;
    let seedY = dxWorld * sinA + dyWorld * cosA;

    // Clamp seed inside polygon interior (shrink toward centroid 0,0)
    seedX = Math.max(-block.width * 0.32, Math.min(block.width * 0.32, seedX));
    seedY = Math.max(-block.height * 0.32, Math.min(block.height * 0.32, seedY));

    const chunkCount = mat.fractureChunkCount;
    const verts = block.vertices;
    const nVerts = verts.length;

    // Precompute angles of polygon corners around seed
    const cornerAngles = verts.map(([vx, vy]) =>
      normalizeAngle(Math.atan2(vy - seedY, vx - seedX))
    );

    // Build radial split angles
    const rayAngles: number[] = [];
    const baseOffset = world.rng.range(0, Math.PI * 2);
    for (let i = 0; i < chunkCount; i++) {
      const jitter = world.rng.range(-0.18, 0.18) * ((Math.PI * 2) / chunkCount);
      rayAngles.push(normalizeAngle(baseOffset + (i * Math.PI * 2) / chunkCount + jitter));
    }
    rayAngles.sort((a, b) => a - b);

    // Find ray intersection on boundary for each angle
    const boundaryPts: Array<[number, number] | null> = [];
    for (let i = 0; i < chunkCount; i++) {
      const theta = rayAngles[i];
      const rx = Math.cos(theta);
      const ry = Math.sin(theta);
      let hitPt: [number, number] | null = null;
      let bestDistSq = Infinity;
      for (let e = 0; e < nVerts; e++) {
        const [ax, ay] = verts[e];
        const [bx, by] = verts[(e + 1) % nVerts];
        const pt = rayIntersectSegment(seedX, seedY, rx, ry, ax, ay, bx, by);
        if (pt) {
          const dsq = (pt[0] - seedX) ** 2 + (pt[1] - seedY) ** 2;
          if (dsq < bestDistSq && dsq > 1e-6) {
            bestDistSq = dsq;
            hitPt = pt;
          }
        }
      }
      boundaryPts.push(hitPt);
    }

    const rawChunks: Array<{ localVerts: Array<[number, number]>; centroid: [number, number]; area: number }> = [];

    for (let i = 0; i < chunkCount; i++) {
      const a0 = rayAngles[i];
      const a1 = rayAngles[(i + 1) % chunkCount];
      const p0 = boundaryPts[i];
      const p1 = boundaryPts[(i + 1) % chunkCount];
      if (!p0 || !p1) continue;

      const sectorVerts: Array<[number, number]> = [[seedX, seedY], p0];

      // Gather polygon corners strictly between a0 and a1 (counter-clockwise)
      const cornersInSector: Array<{ ang: number; pt: [number, number] }> = [];
      const span = a1 > a0 ? a1 - a0 : Math.PI * 2 - a0 + a1;
      for (let c = 0; c < nVerts; c++) {
        const ca = cornerAngles[c];
        const rel = ca >= a0 ? ca - a0 : Math.PI * 2 - a0 + ca;
        if (rel > 1e-4 && rel < span - 1e-4) {
          cornersInSector.push({ ang: rel, pt: verts[c] });
        }
      }
      cornersInSector.sort((u, v) => u.ang - v.ang);
      for (const c of cornersInSector) {
        sectorVerts.push(c.pt);
      }
      sectorVerts.push(p1);

      const cArea = computePolygonArea(sectorVerts);
      if (cArea < 0.008) continue;
      const centroid = computePolygonCentroid(sectorVerts);
      const centered: Array<[number, number]> = sectorVerts.map(([vx, vy]) => [
        vx - centroid[0],
        vy - centroid[1]
      ]);
      rawChunks.push({ localVerts: centered, centroid, area: cArea });
    }

    if (rawChunks.length === 0) return;

    const originalMass = blockEntity.baseMassKg > 0 ? blockEntity.baseMassKg : area * mat.density;
    const targetTotalMass = originalMass * 0.85;
    let totalChunkArea = 0;
    for (const c of rawChunks) totalChunkArea += c.area;

    const parentVel = blockEntity.body.linvel();
    const parentAng = blockEntity.body.angvel();
    const isSharp = mat.fractureMode === 'glass_shards';
    const cosW = Math.cos(angle);
    const sinW = Math.sin(angle);

    for (const chunk of rawChunks) {
      const chunkMass = Math.max(0.02, targetTotalMass * (chunk.area / totalChunkArea));
      const worldOffsetX = chunk.centroid[0] * cosW - chunk.centroid[1] * sinW;
      const worldOffsetY = chunk.centroid[0] * sinW + chunk.centroid[1] * cosW;
      const wx = pos.x + worldOffsetX;
      const wy = pos.y + worldOffsetY;

      const outDx = wx - hitWorldX;
      const outDy = wy - hitWorldY;
      const outLen = Math.hypot(outDx, outDy) || 1;
      const burstSpeed = world.rng.range(2.5, 7.5);
      const vx = parentVel.x + (outDx / outLen) * burstSpeed;
      const vy = parentVel.y + (outDy / outLen) * burstSpeed - 1.2;
      const angvel = parentAng + world.rng.range(-8.0, 8.0);

      world.spawnDebrisPolygon({
        materialId: mat.id,
        x: wx,
        y: wy,
        vx,
        vy,
        angvel,
        vertices: chunk.localVerts,
        massKg: chunkMass,
        isSharpShard: isSharp,
        color: mat.colorPrimary,
        innerColor: mat.colorInner
      });
    }

    world.events.emit({
      type: 'BlockFractured',
      entityId: blockEntity.id,
      materialId: mat.id,
      x: pos.x,
      y: pos.y,
      chunkCount: rawChunks.length
    });
  }

  public tickDebris(world: ISimulationWorld, dt: number): void {
    // Enforce global pool cap (160)
    while (world.entities.debrisQueue.length > VoronoiFractureSystem.MAX_DEBRIS_POOL) {
      const oldestId = world.entities.debrisQueue[0];
      world.entities.destroyEntity(world.physicsWorld, oldestId);
    }

    const toDestroy: number[] = [];
    for (const id of world.entities.debrisQueue) {
      const rec = world.entities.entities.get(id);
      if (!rec || !rec.debris) continue;
      const d = rec.debris;

      if (d.isSharpShard) {
        d.sharpTimer -= dt;
        if (d.sharpTimer <= 0) {
          d.isSharpShard = false;
          // Degrade collision layer from SHARP_SHARD to harmless DEBRIS_CHUNK
          const newFilter = LAYER_WORLD_STATIC | LAYER_WORLD_BLOCKS;
          const groups = makeInteractionGroups(LAYER_DEBRIS_CHUNK, newFilter);
          for (const col of rec.colliders) {
            col.setCollisionGroups(groups);
          }
        } else {
          // Check sharp shard hits against fighters while moving > 10 m/s
          const vel = rec.body.linvel();
          const spd = Math.hypot(vel.x, vel.y);
          if (spd > 10.0) {
            for (const col of rec.colliders) {
              world.physicsWorld.contactPairsWith(col, (otherCol) => {
                const other = world.entities.getByColliderHandle(otherCol.handle);
                if (other && other.fighter && other.fighter.alive) {
                  const key = Math.min(rec.id, other.id) * 1000000 + Math.max(rec.id, other.id);
                  const lastTick = world.entities.pairDamageCooldowns.get(key) ?? -999;
                  if (world.tick - lastTick >= 20) {
                    world.entities.pairDamageCooldowns.set(key, world.tick);
                    world.damageEntity(other.id, 5, null, 'sharp_shard');
                    world.applyStatus(other.id, 'LACERATED_SHARD', 100, null);
                  }
                }
              });
            }
          }
        }
      }

      d.fadeTimer -= dt;
      if (d.fadeTimer <= 0) {
        toDestroy.push(id);
      }
    }

    for (let i = 0; i < toDestroy.length; i++) {
      world.entities.destroyEntity(world.physicsWorld, toDestroy[i]);
    }
  }
}

export function getDebrisInteractionGroups(isSharpShard: boolean): number {
  if (isSharpShard) {
    return makeInteractionGroups(
      LAYER_SHARP_SHARD,
      LAYER_WORLD_STATIC | LAYER_WORLD_BLOCKS | LAYER_FIGHTER_PLAYER | LAYER_FIGHTER_ENEMY
    );
  }
  return makeInteractionGroups(LAYER_DEBRIS_CHUNK, LAYER_WORLD_STATIC | LAYER_WORLD_BLOCKS);
}
