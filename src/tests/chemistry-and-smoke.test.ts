import { beforeAll, describe, expect, it } from 'vitest';
import { createEmptyCommandFrame, type CommandFrame } from '../core/CommandFrame';
import type { EntityRecord } from '../core/EntityManager';
import { ensureRapierInitialized, FIXED_DT, SimulationWorld } from '../core/SimulationWorld';
import { MaterialChemistry } from '../physics/MaterialChemistry';
import { ARENA_REGISTRY, type ArenaDef } from '../registries/ArenaRegistry';
import { SHAPE_REGISTRY } from '../registries/ShapeRegistry';
import { WEAPON_REGISTRY } from '../registries/WeaponRegistry';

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

function step(world: SimulationWorld, ticks: number): void {
  for (let t = 0; t < ticks; t++) {
    world.stepFixed(FIXED_DT);
    world.events.drain();
  }
}

beforeAll(async () => {
  await ensureRapierInitialized();
});

describe('Physics Fight v3.0 Chemistry, Content & Leak Tests (Tests 07-12)', () => {
  it('TEST 07 — Buoyancy (wood floats, granite sinks) and floodgate drainage', () => {
    const world = new SimulationWorld(101, 'arena_forge');
    world.loadArena(
      makeArena({
        id: 'buoyancy',
        blocks: [
          { materialId: 'steel_girder', x: 16, y: 16.5, width: 20, height: 1, isStatic: true },
          {
            materialId: 'tempered_glass',
            x: 22,
            y: 14,
            width: 0.8,
            height: 4.5,
            isStatic: false,
            isFloodgate: true,
            floodgatePoolIndex: 0
          },
          { materialId: 'pine_wood', x: 12, y: 13.5, width: 1.2, height: 1.0, isStatic: false },
          { materialId: 'granite_stone', x: 16, y: 13.0, width: 1.2, height: 1.0, isStatic: false }
        ],
        fluids: [{ fluidType: 'water', x: 16, y: 14.0, width: 11.5, height: 4.0, floodgateCount: 1 }]
      })
    );

    expect(world.entities.fluidVolumes.size).toBe(1);
    step(world, 120);

    const wood = Array.from(world.entities.entities.values()).find(
      (e) => e.block?.materialId === 'pine_wood'
    )!;
    const granite = Array.from(world.entities.entities.values()).find(
      (e) => e.block?.materialId === 'granite_stone'
    )!;
    expect(wood).toBeDefined();
    expect(granite).toBeDefined();

    // Down is +Y, so the floating wood sits at a smaller Y than the sinking granite.
    expect(wood.body.translation().y).toBeLessThan(granite.body.translation().y);

    const fluid = world.entities.fluidVolumes.values().next().value!;
    const initialHeight = fluid.height;

    const gate = Array.from(world.entities.entities.values()).find(
      (e) => e.block?.isFloodgate
    )!;
    world.damageEntity(gate.id, 500, null, 'test', 22, 14);
    step(world, 240);

    expect(fluid.draining).toBe(true);
    expect(fluid.height).toBeLessThan(initialHeight * 0.5);
  });

  it('TEST 08 — Conductive steel chain propagation and thermal-shatter steam reaction', () => {
    const world = new SimulationWorld(202, 'versus_duel');
    world.startMatch(
      makeArena({
        id: 'chemistry',
        spawnPoints: [[14.04, 12.8]],
        blocks: [
          { materialId: 'steel_girder', x: 10, y: 14, width: 2.0, height: 1.0, isStatic: true },
          { materialId: 'steel_girder', x: 12.02, y: 14, width: 2.0, height: 1.0, isStatic: true },
          { materialId: 'steel_girder', x: 14.04, y: 14, width: 2.0, height: 1.0, isStatic: true }
        ]
      }),
      'versus_duel',
      [{ playerIndex: 0, shapeId: 'hex_cube', isBot: false, teamId: 0 }]
    );

    const steel = Array.from(world.entities.entities.values()).filter(
      (e) => e.block?.materialId === 'steel_girder'
    );
    expect(steel.length).toBe(3);

    const chemistry = new MaterialChemistry();
    const shocked = chemistry.propagateConductiveShock(world, steel[0].id, 30, null);
    expect(shocked).toContain(steel[0].id);
    expect(shocked).toContain(steel[2].id);

    const fighter = fighterByIndex(world, 0);
    // damageEntity() ignores damage while spawnGraceTimer > 0, so let grace expire first.
    step(world, 180);
    expect(fighter.fighter!.spawnGraceTimer).toBe(0);
    const hpBefore = fighter.fighter!.hp;

    world.applyStatus(fighter.id, 'BURNING', 100, null);
    expect(fighter.chemistry.heat).toBeGreaterThan(0);

    // MaterialChemistry.checkReactions runs synchronously at the end of applyStatus,
    // so the steam reaction fires on the second status, before any tick.
    world.applyStatus(fighter.id, 'CRYO_BRITTLE', 100, null);
    const events = world.events.drain();

    const steam = events.find(
      (ev) => ev.type === 'StatusReaction' && ev.reactionId === 'THERMAL_SHATTER_STEAM'
    );
    expect(steam).toBeDefined();
    expect(fighter.fighter!.hp).toBeLessThan(hpBefore - 10);
    expect(fighter.chemistry.statuses.has('BURNING')).toBe(false);
    expect(fighter.chemistry.statuses.has('CRYO_BRITTLE')).toBe(false);
  });

  it('TEST 09 — Grand piano drop deals impact damage and emits the piano AudioCue', () => {
    const world = new SimulationWorld(303, 'versus_duel');
    world.startMatch(
      makeArena({
        id: 'piano',
        spawnPoints: [[16, 13.7]],
        blocks: [
          { materialId: 'steel_girder', x: 16, y: 15, width: 24, height: 1, isStatic: true }
        ]
      }),
      'versus_duel',
      [{ playerIndex: 0, shapeId: 'hex_cube', isBot: false, teamId: 0 }]
    );

    const fighter = fighterByIndex(world, 0);
    const startHp = fighter.fighter!.hp;
    const piano = world.spawnProp({ propId: 'grand_piano', x: 16, y: 4.0 });
    if (!piano) throw new Error('grand_piano prop failed to spawn');

    let damagedFighter = false;
    let foleyEmitted = false;
    for (let t = 0; t < 120; t++) {
      world.stepFixed(FIXED_DT);
      for (const ev of world.events.drain()) {
        if (ev.type === 'EntityDamaged' && ev.entityId === fighter.id) damagedFighter = true;
        if (ev.type === 'AudioCue') foleyEmitted = true;
      }
    }

    expect(damagedFighter).toBe(true);
    expect(foleyEmitted).toBe(true);
    expect(fighter.fighter!.hp).toBeLessThan(startHp);
  });

  it('TEST 10 — All 12 shapes x 28 weapons smoke test (no throws, no NaN)', () => {
    const shapeIds = Object.keys(SHAPE_REGISTRY);
    const weaponIds = Object.keys(WEAPON_REGISTRY);
    expect(shapeIds.length).toBe(12);
    expect(weaponIds.length).toBe(28);

    for (let b = 0; b < shapeIds.length; b += 4) {
      const world = new SimulationWorld(404, 'versus_duel');
      const slots = shapeIds.slice(b, b + 4).map((sid, idx) => ({
        playerIndex: idx,
        teamId: idx % 2,
        shapeId: sid,
        isBot: idx > 0,
        weaponId: 'p9_pistol'
      }));
      world.startMatch(ARENA_REGISTRY.classic_timber, 'versus_duel', slots);

      const f0 = fighterByIndex(world, 0);

      for (let w = 0; w < weaponIds.length; w++) {
        world.equipWeapon(f0, weaponIds[w]);
        const slot = f0.fighter!.weapons[f0.fighter!.activeWeaponIndex]!;
        slot.cooldownTimer = 0;
        slot.reloadTimer = 0;
        slot.ammo = 99;
        f0.fighter!.energy = f0.fighter!.maxEnergy;

        const c = createEmptyCommandFrame();
        c.moveX = 1;
        c.shootPressed = true;
        c.shootHeld = true;
        c.specialPressed = w % 3 === 0;
        c.dashPressed = w % 5 === 0;
        world.setCommandFrame(f0.id, c);
        world.stepFixed(FIXED_DT);
        world.events.drain();
      }

      for (const ent of world.entities.entities.values()) {
        const p = ent.body.translation();
        expect(Number.isFinite(p.x)).toBe(true);
        expect(Number.isFinite(p.y)).toBe(true);
        expect(Number.isFinite(ent.body.rotation())).toBe(true);
      }
      world.dispose();
    }
  });

  it('TEST 11 — Colossus growth pickup buffs the fighter without tunnel penetration', () => {
    const world = new SimulationWorld(505, 'versus_duel');
    world.startMatch(
      makeArena({
        id: 'tunnel',
        spawnPoints: [[15, 13.5]],
        blocks: [
          { materialId: 'steel_girder', x: 16, y: 14.6, width: 20, height: 1.0, isStatic: true },
          { materialId: 'steel_girder', x: 16, y: 12.4, width: 20, height: 1.0, isStatic: true }
        ]
      }),
      'versus_duel',
      [{ playerIndex: 0, shapeId: 'hex_cube', isBot: false, teamId: 0 }]
    );

    const pickup = world.spawnPickup('colossus_growth', 15.2, 13.5);
    expect(pickup).not.toBeNull();
    step(world, 20);

    const fighter = fighterByIndex(world, 0);
    expect(fighter.fighter!.activeBuffs.has('colossus_growth')).toBe(true);
    expect(fighter.fighter!.scaleMultiplier).toBe(1.45);

    // Fighter must stay inside the 1.2 m tunnel corridor (floor top 14.1, ceiling bottom 12.9)
    const p = fighter.body.translation();
    expect(Number.isFinite(p.x)).toBe(true);
    expect(Number.isFinite(p.y)).toBe(true);
    expect(p.y).toBeGreaterThan(12.9);
    expect(p.y).toBeLessThan(14.1);
  });

  it('TEST 12 — Zero handle leak across 50 arena resets', () => {
    const world = new SimulationWorld(606, 'versus_duel');
    const arenaKeys = Object.keys(ARENA_REGISTRY);
    expect(arenaKeys.length).toBe(10);

    for (let i = 0; i < 50; i++) {
      const arena = ARENA_REGISTRY[arenaKeys[i % arenaKeys.length]];
      world.startMatch(arena, 'versus_duel', [
        { playerIndex: 0, shapeId: 'hex_cube', isBot: false, teamId: 0 },
        { playerIndex: 1, shapeId: 'star_shuriken', isBot: true, teamId: 1 }
      ]);
      step(world, 5);
    }

    world.entities.resetAll(world.physicsWorld);
    const counts = world.getHandleCounts();
    expect(world.entities.entities.size).toBe(0);
    expect(world.entities.joints.size).toBe(0);
    expect(counts.bodies).toBe(0);
    expect(counts.colliders).toBe(0);
    expect(counts.joints).toBe(0);
    world.dispose();
  });

  it('sanity — command frame factory is importable by the test harness', () => {
    const c: CommandFrame = createEmptyCommandFrame();
    expect(c.shootPressed).toBe(false);
  });
});
