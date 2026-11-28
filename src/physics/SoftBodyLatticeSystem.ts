import type { ISimulationWorld } from '../core/SimulationContext';
import {
  LAYER_WORLD_BLOCKS,
  LAYER_WORLD_STATIC,
  LAYER_FIGHTER_PLAYER,
  LAYER_FIGHTER_ENEMY,
  LAYER_HEAVY_PROP,
  LAYER_PROJECTILE,
  makeInteractionGroups,
  type EntityId,
  type EntityRecord
} from '../core/EntityManager';

export class SoftBodyLatticeSystem {
  public spawnSlimeLattice(
    world: ISimulationWorld,
    cx: number,
    cy: number,
    width: number,
    height: number
  ): void {
    const halfW = Math.max(0.35, width * 0.35);
    const halfH = Math.max(0.35, height * 0.35);
    const nodeR = Math.min(halfW, halfH) * 0.68;

    const offsets: Array<[number, number]> = [
      [-halfW, -halfH],
      [halfW, -halfH],
      [halfW, halfH],
      [-halfW, halfH]
    ];

    const groups = makeInteractionGroups(
      LAYER_WORLD_BLOCKS,
      LAYER_WORLD_STATIC |
        LAYER_WORLD_BLOCKS |
        LAYER_FIGHTER_PLAYER |
        LAYER_FIGHTER_ENEMY |
        LAYER_HEAVY_PROP |
        LAYER_PROJECTILE
    );

    const nodes: EntityRecord[] = [];
    for (let i = 0; i < 4; i++) {
      const [ox, oy] = offsets[i];
      const id = world.entities.allocId();
      const bodyDesc = world.rapier.RigidBodyDesc.dynamic()
        .setTranslation(cx + ox, cy + oy)
        .setLinearDamping(1.2)
        .setAngularDamping(2.0);
      const body = world.physicsWorld.createRigidBody(bodyDesc);
      const colDesc = world.rapier.ColliderDesc.ball(nodeR)
        .setMass(0.35)
        .setFriction(0.75)
        .setRestitution(0.95)
        .setCollisionGroups(groups)
        .setActiveEvents(
          world.rapier.ActiveEvents.COLLISION_EVENTS |
            world.rapier.ActiveEvents.CONTACT_FORCE_EVENTS
        )
        .setContactForceEventThreshold(0.1);
      const col = world.physicsWorld.createCollider(colDesc, body);

      const rec: EntityRecord = {
        id,
        kind: 'block',
        body,
        colliders: [col],
        baseMassKg: 0.35,
        baseGravityScale: 1.0,
        layerMembership: LAYER_WORLD_BLOCKS,
        layerFilter: groups & 0xffff,
        transform: {
          prevX: cx + ox,
          prevY: cy + oy,
          prevAngle: 0,
          currX: cx + ox,
          currY: cy + oy,
          currAngle: 0
        },
        lastPeakImpact: 0,
        portalCooldown: 0,
        soundProfile: 'rubber',
        colorPrimary: '#3AE87C',
        colorHighlight: '#91FFB8',
        colorShadow: '#1B9C4D',
        patternId: 'dots',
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
        block: {
          materialId: 'slime_cube',
          width: nodeR * 2,
          height: nodeR * 2,
          vertices: [
            [-nodeR, -nodeR],
            [nodeR, -nodeR],
            [nodeR, nodeR],
            [-nodeR, nodeR]
          ],
          hp: -1,
          maxHp: -1,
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
          seed: id,
          flashTimer: 0,
          crushAccumSec: 0
        }
      };

      world.entities.registerEntity(rec);
      nodes.push(rec);
    }

    // Connect 6 crossed SpringJoints (perimeter 4 + diagonals 2)
    const pairs: Array<[number, number]> = [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [0, 2],
      [1, 3]
    ];
    const jointIds: number[] = [];
    for (const [ia, ib] of pairs) {
      const a = nodes[ia];
      const b = nodes[ib];
      const pa = a.body.translation();
      const pb = b.body.translation();
      const restLen = Math.hypot(pb.x - pa.x, pb.y - pa.y);
      const jData = world.rapier.JointData.spring(
        restLen,
        180.0,
        4.5,
        { x: 0, y: 0 },
        { x: 0, y: 0 }
      );
      const jrec = world.createDestructibleJoint({
        entityA: a.id,
        entityB: b.id,
        jointType: 'bridge',
        jointData: jData,
        restLength: restLen,
        springStiffness: 180.0,
        breakForce: 99999,
        maxStretchM: 99,
        anchorLocalA: { x: 0, y: 0 },
        anchorLocalB: { x: 0, y: 0 },
        color: '#3AE87C'
      });
      if (jrec) {
        jrec.joint.setContactsEnabled(false);
        jointIds.push(jrec.id);
      }
    }

    const latticeId = world.entities.allocVolumeId();
    world.entities.softBodies.set(latticeId, {
      id: latticeId,
      nodeIds: [nodes[0].id, nodes[1].id, nodes[2].id, nodes[3].id] as [
        EntityId,
        EntityId,
        EntityId,
        EntityId
      ],
      jointIds,
      width,
      height,
      color: '#3AE87C'
    });
  }
}
