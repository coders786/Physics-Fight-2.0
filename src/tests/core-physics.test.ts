import { beforeAll, describe, expect, it } from 'vitest';
import { createEmptyCommandFrame } from '../core/CommandFrame';
import type { EntityRecord } from '../core/EntityManager';
import {
  ensureRapierInitialized,
  FIXED_DT,
  SimulationWorld,
  type FighterSlotConfig
} from '../core/SimulationWorld';
import type { ArenaDef } from '../registries/ArenaRegistry';

function makeArena(overrides: Partial<ArenaDef> & { id: string }): ArenaDef {
  return {
    displayName: overrides.id,
    biomeId: 'dusk_teal',
    widthM: 32,
    heightM: 18,
    gravityY: 24,
    killY: 21,
    spawnPoints: [
      [8, 11.5],
      [24, 11.5]
    ],
    blocks: [],
    joints: [],
    fluids: [],
    winds: [],
    props: [],
    pedestals: [],
    ...overrides
  } as ArenaDef;
}

function fighterByIndex(world: SimulationWorld, playerIndex: number): EntityRecord {
  const found = Array.from(world.entities.entities.values()).find(
    (e) => e.fighter?.playerIndex === playerIndex
  );
  if (!found) throw new Error(`No fighter for playerIndex ${playerIndex}`);
  return found;
}

beforeAll(async () => {
  await ensureRapierInitialized();
});

describe('Physics Fight v3.0 Core Verification Suite (Tests 01-06)', () => {
  it('TEST 01 — Deterministic replay across 300 ticks', () => {
    const runReplay = (): string => {
      const world = new SimulationWorld(0xdeadbeef, 'versus_duel');
      world.startMatch(
        makeArena({
          id: 'replay',
          spawnPoints: [
            [10, 11.5],
            [22, 11.5]
          ],
          blocks: [
            { materialId: 'steel_girder', x: 16, y: 14.5, width: 24, height: 1, isStatic: true }
          ]
        }),
        'versus_duel',
        [
          { playerIndex: 0, shapeId: 'hex_cube', isBot: false, teamId: 0 },
          { playerIndex: 1, shapeId: 'orb_sphere', isBot: false, teamId: 1 }
        ]
      );

      const p0 = fighterByIndex(world, 0).id;
      const p1 = fighterByIndex(world, 1).id;

      for (let t = 0; t < 300; t++) {
        const c0 = createEmptyCommandFrame();
        c0.moveX = t < 80 ? 1 : -0.5;
        c0.jumpPressed = t === 20 || t === 120;
        c0.dashPressed = t === 45;
        c0.shootPressed = t % 25 === 0;
        c0.specialPressed = t === 90;

        const c1 = createEmptyCommandFrame();
        c1.moveX = -1;
        c1.shootPressed = t % 30 === 0;

        world.setCommandFrame(p0, c0);
        world.setCommandFrame(p1, c1);
        world.stepFixed(FIXED_DT);
      }

      return JSON.stringify(world.getSnapshot());
    };

    const h1 = runReplay();
    const h2 = runReplay();
    expect(h1).toBe(h2);
    expect(h1.length).toBeGreaterThan(20);
  });

  it('TEST 02 — Voronoi fracture spawns debris and conserves mass within bounds', () => {
    const world = new SimulationWorld(1234, 'arena_forge');
    world.loadArena(
      makeArena({
        id: 'fracture',
        blocks: [
          { materialId: 'steel_girder', x: 16, y: 15, width: 20, height: 1, isStatic: true },
          { materialId: 'pine_wood', x: 16, y: 12, width: 3.0, height: 2.0, isStatic: false }
        ]
      })
    );

    const wood = Array.from(world.entities.entities.values()).find(
      (e) => e.block?.materialId === 'pine_wood'
    )!;
    expect(wood).toBeDefined();
    const origMass = wood.body.mass();
    expect(origMass).toBeGreaterThan(0);

    world.damageEntity(wood.id, 500, null, 'test', 16, 12);

    const debris = Array.from(world.entities.entities.values()).filter((e) => e.debris);
    // pine_wood declares fractureChunkCount 5 with a 2-chunk tolerance band
    expect(debris.length).toBeGreaterThanOrEqual(3);
    expect(debris.length).toBeLessThanOrEqual(8);

    const totalDebrisMass = debris.reduce((acc, d) => acc + d.body.mass(), 0);
    expect(totalDebrisMass).toBeGreaterThan(0);
    expect(totalDebrisMass).toBeLessThanOrEqual(origMass * 1.05 + 0.05);

    for (const d of debris) {
      expect(Number.isFinite(d.body.translation().x)).toBe(true);
      expect(Number.isFinite(d.body.translation().y)).toBe(true);
    }
  });

  it('TEST 03 — Opposing-vector crush applies crush damage and stays finite', () => {
    const world = new SimulationWorld(555, 'versus_duel');
    world.startMatch(
      makeArena({
        id: 'crush',
        spawnPoints: [[13.1, 12.6]],
        blocks: [
          { materialId: 'steel_girder', x: 16, y: 14, width: 24, height: 1, isStatic: true },
          { materialId: 'steel_girder', x: 12.0, y: 11.5, width: 1.0, height: 4.0, isStatic: true },
          { materialId: 'steel_girder', x: 15.2, y: 12.5, width: 3.0, height: 2.5, isStatic: false }
        ]
      }),
      'versus_duel',
      [{ playerIndex: 0, shapeId: 'hex_cube', isBot: false, teamId: 0 }]
    );

    const fighter = fighterByIndex(world, 0);
    const ram = Array.from(world.entities.entities.values()).find(
      (e) => e.block && !e.block.isStatic
    )!;
    expect(ram).toBeDefined();
    const initHp = fighter.fighter!.hp;

    let sawCrush = false;
    for (let t = 0; t < 40; t++) {
      ram.body.applyImpulse({ x: -160, y: 0 }, true);
      world.stepFixed(FIXED_DT);
      for (const ev of world.events.drain()) {
        if (ev.type === 'EntityDamaged' && ev.cause === 'crush') sawCrush = true;
      }
    }

    expect(sawCrush).toBe(true);
    expect(fighter.fighter!.hp).toBeLessThan(initHp);
    expect(Number.isFinite(fighter.body.translation().x)).toBe(true);
  });

  it('TEST 04 — Torus-ring hollow bypass lets a center-line projectile pass unharmed', () => {
    const world = new SimulationWorld(777, 'arena_forge');
    world.startMatch(
      makeArena({ id: 'torus', spawnPoints: [[16, 9]] }),
      'arena_forge',
      [{ playerIndex: 0, shapeId: 'torus_ring', isBot: false, teamId: 0 }]
    );

    const torus = fighterByIndex(world, 0);
    torus.body.setGravityScale(0, true);
    torus.body.setLinvel({ x: 0, y: 0 }, true);
    const startHp = torus.fighter!.hp;

    const proj = world.spawnProjectile({
      projectileId: 'pistol_bullet',
      weaponId: 'p9_pistol',
      ownerId: 999999,
      x: 12,
      y: 9,
      dirX: 1,
      dirY: 0,
      speedOverride: 30
    });
    expect(proj).not.toBeNull();

    for (let t = 0; t < 20; t++) {
      torus.body.setTranslation({ x: 16, y: 9 }, true);
      torus.body.setLinvel({ x: 0, y: 0 }, true);
      torus.body.setRotation(0, true);
      world.stepFixed(FIXED_DT);
      world.events.drain();
    }

    expect(torus.fighter!.hp).toBe(startHp);
  });

  it('TEST 05 — Portal pair teleports a projectile and conserves exit speed', () => {
    const world = new SimulationWorld(888, 'arena_forge');
    world.loadArena(makeArena({ id: 'portal' }));

    world.entities.portals.set(1, {
      ownerId: 1,
      portalA: { entityId: null, x: 18, y: 9, normalX: -1, normalY: 0, active: true, lifetime: 30 },
      portalB: { entityId: null, x: 8, y: 14, normalX: 0, normalY: -1, active: true, lifetime: 30 }
    });

    const orb = world.spawnProjectile({
      projectileId: 'pistol_bullet',
      weaponId: 'p9_pistol',
      ownerId: 999999,
      x: 17.7,
      y: 9,
      dirX: 1,
      dirY: 0,
      speedOverride: 20
    })!;
    expect(orb).not.toBeNull();
    orb.body.setGravityScale(0, true);

    let teleported = false;
    for (let t = 0; t < 12 && !teleported; t++) {
      world.stepFixed(FIXED_DT);
      for (const ev of world.events.drain()) {
        if (ev.type === 'PortalTeleport') teleported = true;
      }
    }

    expect(teleported).toBe(true);
    const p = orb.body.translation();
    const v = orb.body.linvel();
    expect(p.x).toBeLessThan(10);
    // Down is +Y, so an upward exit reads as a strongly negative vy
    expect(v.y).toBeLessThan(-15);
    expect(Math.hypot(v.x, v.y)).toBeGreaterThan(15);
  });

  it('TEST 06 — Containment cage softlock escape via repeated dash rattles', () => {
    const world = new SimulationWorld(999, 'versus_duel');
    world.startMatch(
      makeArena({
        id: 'cage',
        spawnPoints: [[16, 13.5]],
        blocks: [
          { materialId: 'steel_girder', x: 16, y: 15, width: 24, height: 1, isStatic: true }
        ]
      }),
      'versus_duel',
      [{ playerIndex: 0, shapeId: 'hex_cube', isBot: false, teamId: 0 }]
    );

    const fighter = fighterByIndex(world, 0);
    const cage = world.spawnProp({ propId: 'containment_cage', x: 16, y: 13.5 })!;
    expect(cage).not.toBeNull();
    cage.prop!.trappedEntityId = fighter.id;
    fighter.fighter!.trappedInCageId = cage.id;

    // Cage hp 65, each rattle deals 22 on a 0.22s cooldown -> 3 rattles breaks it
    for (let t = 0; t < 90; t++) {
      const c = createEmptyCommandFrame();
      c.dashPressed = t % 8 === 0;
      world.setCommandFrame(fighter.id, c);
      world.stepFixed(FIXED_DT);
      world.events.drain();
      if (fighter.fighter!.trappedInCageId === null) break;
    }

    expect(fighter.fighter!.trappedInCageId).toBeNull();
    expect(world.entities.entities.has(cage.id)).toBe(false);
  });

  it('sanity — slot config type is exported for menu wiring', () => {
    const slots: FighterSlotConfig[] = [
      { playerIndex: 0, teamId: 0, shapeId: 'hex_cube', weaponId: 'p9_pistol', isBot: false }
    ];
    expect(slots[0].shapeId).toBe('hex_cube');
  });
});
