import type { ISimulationWorld } from '../core/SimulationContext';
import type { EntityId, EntityRecord } from '../core/EntityManager';
import { REGULAR_ENEMY_LIST } from '../registries/EnemyRegistry';
import { PICKUP_LIST } from '../registries/PickupRegistry';

export interface ModeRuntimeState {
  modeId: string;
  roundNumber: number;
  roundElapsedSec: number;
  suddenDeathActive: boolean;
  suddenDeathTickTimer: number;
  pickupDropTimer: number;
  waveNumber: number;
  waveState: 'combat' | 'upgrade_choice';
  sharedStocks: number;
  bossStageIndex: number;
  crownCarrierId: EntityId | null;
  crownEntityId: EntityId | null;
  roundEndTimer: number;
  winnerPlayerIndex: number | null;
  matchFinished: boolean;
  scoresByPlayer: Map<number, number>;
  roundsWonByPlayer: Map<number, number>;
  roundsToWin: number;
}

export function createModeRuntimeState(modeId: string, roundsToWin = 3): ModeRuntimeState {
  return {
    modeId,
    roundNumber: 1,
    roundElapsedSec: 0,
    suddenDeathActive: false,
    suddenDeathTickTimer: 0,
    pickupDropTimer: 8.0,
    waveNumber: 1,
    waveState: 'combat',
    sharedStocks: 3,
    bossStageIndex: 0,
    crownCarrierId: null,
    crownEntityId: null,
    roundEndTimer: 0,
    winnerPlayerIndex: null,
    matchFinished: false,
    scoresByPlayer: new Map(),
    roundsWonByPlayer: new Map(),
    roundsToWin
  };
}

export class ModeController {
  public update(world: ISimulationWorld, state: ModeRuntimeState, dt: number): { requestResetRound: boolean } {
    if (state.matchFinished) {
      return { requestResetRound: false };
    }

    if (state.roundEndTimer > 0) {
      state.roundEndTimer -= dt;
      if (state.roundEndTimer <= 0) {
        state.roundNumber++;
        return { requestResetRound: true };
      }
      return { requestResetRound: false };
    }

    state.roundElapsedSec += dt;

    // Periodic Supply Pod drop in active combat modes
    if (state.modeId !== 'arena_forge') {
      state.pickupDropTimer -= dt;
      if (state.pickupDropTimer <= 0) {
        state.pickupDropTimer = world.rng.range(10.0, 15.0);
        const pod = world.rng.pick(PICKUP_LIST);
        const dropX = world.rng.range(5.0, Math.max(8.0, world.arenaWidthM - 5.0));
        world.spawnPickup(pod.id, dropX, 1.8);
      }
    }

    // Dispatch by mode
    if (state.modeId === 'versus_duel') {
      this.tickVersusDuel(world, state, dt);
    } else if (state.modeId === 'geo_gauntlet') {
      this.tickGeoGauntlet(world, state);
    } else if (state.modeId === 'titan_takedown') {
      this.tickTitanTakedown(world, state);
    } else if (state.modeId === 'structure_derby') {
      this.tickStructureDerby(world, state);
    } else if (state.modeId === 'king_of_crown') {
      this.tickKingOfCrown(world, state, dt);
    } else if (state.modeId === 'arena_forge') {
      this.tickArenaForge(world);
    }

    return { requestResetRound: false };
  }

  private getFighters(world: ISimulationWorld): EntityRecord[] {
    const out: EntityRecord[] = [];
    for (const ent of world.entities.entities.values()) {
      if (ent.fighter) out.push(ent);
    }
    return out;
  }

  private tickVersusDuel(world: ISimulationWorld, state: ModeRuntimeState, dt: number): void {
    // Sudden Death at t >= 55s: Meteor Pianos + shrinking border hazard
    if (!state.suddenDeathActive && state.roundElapsedSec >= 55.0) {
      state.suddenDeathActive = true;
      world.events.emit({ type: 'ModeSignal', signal: 'sudden_death', payload: { active: true } });
    }
    if (state.suddenDeathActive) {
      state.suddenDeathTickTimer -= dt;
      if (state.suddenDeathTickTimer <= 0) {
        state.suddenDeathTickTimer = 2.6;
        const dropX = world.rng.range(4.0, Math.max(8.0, world.arenaWidthM - 4.0));
        world.spawnProp({ propId: 'grand_piano', x: dropX, y: 1.0, vx: 0, vy: 8.0, ownerId: null });
      }
    }

    const fighters = this.getFighters(world);
    if (fighters.length < 2) return;
    const alive = fighters.filter((f) => f.fighter!.alive);

    if (alive.length <= 1) {
      if (alive.length === 1) {
        const idx = alive[0].fighter!.playerIndex;
        const wins = (state.roundsWonByPlayer.get(idx) ?? 0) + 1;
        state.roundsWonByPlayer.set(idx, wins);
        alive[0].fighter!.roundsWon = wins;
        alive[0].fighter!.expression = 'VICTORY';
        if (wins >= state.roundsToWin) {
          state.winnerPlayerIndex = idx;
          state.matchFinished = true;
          return;
        }
      }
      state.roundEndTimer = 2.2;
    }
  }

  private tickGeoGauntlet(world: ISimulationWorld, state: ModeRuntimeState): void {
    const fighters = this.getFighters(world);
    const aliveFighters = fighters.filter((f) => f.fighter!.alive);
    if (fighters.length > 0 && aliveFighters.length === 0) {
      state.matchFinished = true;
      return;
    }

    let enemyCount = 0;
    let pedestalCount = 0;
    for (const ent of world.entities.entities.values()) {
      if (ent.enemy) enemyCount++;
      if (ent.block?.upgradeId) pedestalCount++;
    }

    if (state.waveState === 'combat' && enemyCount === 0) {
      // Spawn 3 Glass Upgrade Pedestals!
      state.waveState = 'upgrade_choice';
      const upgrades = ['upgrade_hp', 'upgrade_energy', 'upgrade_fire_rate'];
      const cx = world.arenaWidthM * 0.5;
      for (let i = 0; i < 3; i++) {
        const b = world.spawnBlock({
          materialId: 'tempered_glass',
          x: cx + (i - 1) * 4.2,
          y: 8.5,
          width: 1.4,
          height: 1.4,
          isStatic: false,
          upgradeId: upgrades[i]
        });
        if (b) b.body.setGravityScale(0.05, true);
      }
    } else if (state.waveState === 'upgrade_choice' && pedestalCount < 3) {
      // A pedestal was shattered -> clear remaining & start next wave!
      for (const ent of Array.from(world.entities.entities.values())) {
        if (ent.block?.upgradeId) {
          world.entities.destroyEntity(world.physicsWorld, ent.id);
        }
      }
      state.waveNumber++;
      state.waveState = 'combat';
      this.spawnGauntletWave(world, state.waveNumber);
    }
  }

  public spawnGauntletWave(world: ISimulationWorld, wave: number): void {
    if (wave % 5 === 0) {
      const bossIds = ['the_architect', 'twin_gyro_colossi', 'leviathan_prism'];
      const bid = bossIds[Math.floor(wave / 5 - 1) % bossIds.length];
      world.spawnEnemy(bid, world.arenaWidthM * 0.5, 5.5);
      return;
    }
    let budget = 4 + Math.floor(wave * 2.4);
    let guard = 0;
    while (budget > 0 && guard < 20) {
      guard++;
      const pick = world.rng.pick(REGULAR_ENEMY_LIST);
      if (pick.costWeight <= budget) {
        budget -= pick.costWeight;
        const ex = world.rng.range(4.0, Math.max(8.0, world.arenaWidthM - 4.0));
        world.spawnEnemy(pick.id, ex, 4.5);
      } else {
        budget--;
        world.spawnEnemy('swarm_mite', world.rng.range(4.0, world.arenaWidthM - 4.0), 4.5);
      }
    }
  }

  private tickTitanTakedown(world: ISimulationWorld, state: ModeRuntimeState): void {
    const fighters = this.getFighters(world);
    for (const fEnt of fighters) {
      if (!fEnt.fighter!.alive && state.sharedStocks > 0) {
        state.sharedStocks--;
        fEnt.fighter!.alive = true;
        fEnt.fighter!.hp = fEnt.fighter!.maxHp;
        fEnt.fighter!.spawnGraceTimer = 2.0;
        fEnt.body.setTranslation({ x: world.arenaWidthM * 0.5, y: 6.0 }, true);
        fEnt.body.setLinvel({ x: 0, y: 0 }, true);
      }
    }
    const alive = fighters.filter((f) => f.fighter!.alive);
    if (fighters.length > 0 && alive.length === 0 && state.sharedStocks <= 0) {
      state.matchFinished = true;
      return;
    }

    let bossCount = 0;
    for (const ent of world.entities.entities.values()) {
      if (ent.enemy?.isBoss) bossCount++;
    }
    if (bossCount === 0) {
      const bossIds = ['the_architect', 'twin_gyro_colossi', 'leviathan_prism'];
      if (state.bossStageIndex >= bossIds.length) {
        state.winnerPlayerIndex = alive[0]?.fighter?.playerIndex ?? 0;
        state.matchFinished = true;
        return;
      }
      world.spawnEnemy(bossIds[state.bossStageIndex], world.arenaWidthM * 0.5, 5.5);
      state.bossStageIndex++;
    }
  }

  private tickStructureDerby(world: ISimulationWorld, state: ModeRuntimeState): void {
    // Check Core Crystals
    let team0Core = false;
    let team1Core = false;
    let totalCores = 0;
    for (const ent of world.entities.entities.values()) {
      if (ent.block?.isCoreCrystal) {
        totalCores++;
        if (ent.block.coreTeamId === 0) team0Core = true;
        if (ent.block.coreTeamId === 1) team1Core = true;
      }
    }
    if (totalCores > 0 && (!team0Core || !team1Core)) {
      const winTeam = team0Core ? 0 : 1;
      const idx = winTeam;
      const wins = (state.roundsWonByPlayer.get(idx) ?? 0) + 1;
      state.roundsWonByPlayer.set(idx, wins);
      if (wins >= state.roundsToWin) {
        state.winnerPlayerIndex = idx;
        state.matchFinished = true;
      } else {
        state.roundEndTimer = 2.2;
      }
    } else {
      // Fallback to Duel survival if no crystals present
      this.tickVersusDuel(world, state, 1 / 60);
    }
  }

  private tickKingOfCrown(world: ISimulationWorld, state: ModeRuntimeState, dt: number): void {
    // Spawn Gravity Crown at center if missing
    if (state.crownEntityId === null || !world.entities.entities.has(state.crownEntityId)) {
      const crown = world.spawnProp({
        propId: 'gravity_crown',
        x: world.arenaWidthM * 0.5,
        y: 6.0,
        ownerId: null
      });
      if (crown) state.crownEntityId = crown.id;
    }

    const crownEnt = state.crownEntityId ? world.entities.entities.get(state.crownEntityId) : undefined;
    if (!crownEnt) return;

    const cp = crownEnt.body.translation();
    // If carrier took big hit (>= 14 N*s impulse / ragdoll), knock Crown flying!
    if (state.crownCarrierId !== null) {
      const carrier = world.entities.entities.get(state.crownCarrierId);
      if (!carrier || !carrier.fighter || !carrier.fighter.alive || carrier.fighter.ragdollTimer > 0.3) {
        state.crownCarrierId = null;
        crownEnt.body.setLinvel({ x: world.rng.range(-6, 6), y: -10 }, true);
      } else {
        const fp = carrier.body.translation();
        crownEnt.body.setTranslation({ x: fp.x, y: fp.y - 0.95 }, true);
        crownEnt.body.setLinvel(carrier.body.linvel(), true);
        const pIdx = carrier.fighter.playerIndex;
        const sc = (state.scoresByPlayer.get(pIdx) ?? 0) + 10.0 * dt;
        state.scoresByPlayer.set(pIdx, sc);
        carrier.fighter.score = sc;
        if (sc >= 100.0) {
          state.winnerPlayerIndex = pIdx;
          state.matchFinished = true;
        }
      }
    } else {
      // Check touch to pick up Crown
      for (const fEnt of this.getFighters(world)) {
        if (!fEnt.fighter!.alive || fEnt.fighter!.ragdollTimer > 0.1) continue;
        const fp = fEnt.body.translation();
        if (Math.hypot(fp.x - cp.x, fp.y - cp.y) <= 1.1) {
          state.crownCarrierId = fEnt.id;
          break;
        }
      }
    }
  }

  private tickArenaForge(world: ISimulationWorld): void {
    // Auto-respawn fallen players in Sandbox/Forge mode
    for (const fEnt of this.getFighters(world)) {
      if (!fEnt.fighter!.alive) {
        fEnt.fighter!.alive = true;
        fEnt.fighter!.hp = fEnt.fighter!.maxHp;
        fEnt.fighter!.ghostHp = fEnt.fighter!.maxHp;
        fEnt.fighter!.energy = fEnt.fighter!.maxEnergy;
        fEnt.fighter!.spawnGraceTimer = 1.5;
        fEnt.body.setTranslation({ x: world.arenaWidthM * 0.5, y: 6.0 }, true);
        fEnt.body.setLinvel({ x: 0, y: 0 }, true);
      }
    }
  }
}
