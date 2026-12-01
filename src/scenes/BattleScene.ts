import Phaser from 'phaser';
import { sound } from '../audio/SoundEngine';
import {
  ARENAS,
  COLORS,
  PhysicsEventMeta,
  RIVAL_CHAMPIONS,
} from '../data/catalog';
import { Fighter } from '../entities/Fighter';
import { HD_SCALE } from '../gfx/ProceduralTextures';
import { poki } from '../services/poki';
import { storage } from '../services/storage';
import { AIController } from '../systems/AIController';
import { ArenaBuilder, BuiltArena } from '../systems/ArenaBuilder';
import { InputManager } from '../systems/InputManager';
import { JuiceManager } from '../systems/JuiceManager';
import { getPhysicsTuning } from '../systems/PhysicsTuning';
import { TrajectorySight } from '../systems/TrajectorySight';
import { WeaponSystem } from '../systems/WeaponSystem';
import {
  ArenaId,
  DamageCauseEvent,
  FighterLoadout,
  FighterMatchStats,
  MatchConfig,
  PlayerInputState,
  RivalChampionSpec,
} from '../types';

export interface MatchSummaryData {
  winnerTitle: string;
  winnerColorCss: string;
  coinsEarned: number;
  awards: { title: string; holder: string; detail: string }[];
  standings: FighterMatchStats[];
  isBossRaid: boolean;
  victory: boolean;
  lastPlayerKoCause?: string;
}

export class BattleScene extends Phaser.Scene {
  public matchConfig!: MatchConfig;
  public fighters: Fighter[] = [];
  public recentPlayerDamage: DamageCauseEvent[] = [];
  private surfaceTickCooldown = new Map<number, number>();
  public arena!: BuiltArena;
  public inputMgr!: InputManager;
  public juice!: JuiceManager;
  public weapons!: WeaponSystem;
  public trajectorySight!: TrajectorySight;
  public activeEvent: PhysicsEventMeta | null = null;
  public roundNumber = 1;
  public isPaused = false;
  public roundEnding = false;
  public matchEnded = false;

  private ai = new AIController();
  private arenaOrder: ArenaId[] = [];
  private persistentStats = new Map<number, FighterMatchStats>();
  private weaponDropTimerMs = 3600;
  private eventRemainingMs = 0;
  private pianoRainTickMs = 0;
  private hitstopMs = 0;
  private physicsAccMs = 0;
  private bufferedPresses = new Map<
    number,
    {
      jump: boolean;
      airJump: boolean;
      attack: boolean;
      dash: boolean;
      throwW: boolean;
      shield: boolean;
    }
  >();
  private windDir = 1;
  private camFocusX = 1300;
  private camFocusY = 540;
  private camZoom = 1.0;
  private roundFinishTimer: Phaser.Time.TimerEvent | null = null;
  private postStepQueue: (() => void)[] = [];
  private cloudSaveUsed = new Set<number>();
  private skimSparkCdMs = 0;

  constructor() {
    super({
      key: 'BattleScene',
      physics: {
        matter: {
          gravity: { x: 0, y: getPhysicsTuning().gravityY },
          enableSleeping: false,
          positionIterations: 5,
          velocityIterations: 4,
          autoUpdate: false,
        },
      },
    });
  }

  init(data: { matchConfig?: MatchConfig }): void {
    this.matchConfig = data.matchConfig ?? {
      mode: 'duel_1v1',
      humanCount: 1,
      totalFighters: 2,
      roundsToWin: 5,
    };
    this.roundNumber = 1;
    this.isPaused = false;
    this.roundEnding = false;
    this.matchEnded = false;
    this.hitstopMs = 0;
    this.persistentStats.clear();

    this.arenaOrder = Phaser.Utils.Array.Shuffle(ARENAS.map((a) => a.id));
  }

  create(): void {
    poki.gameplayStart();
    sound.startBgm(false);

    this.juice = new JuiceManager(this);
    this.inputMgr = new InputManager(this);
    this.weapons = new WeaponSystem(this, this.juice);
    this.trajectorySight = new TrajectorySight(this);
    const onCollisionStart = (event: {
      pairs: { bodyA: MatterJS.BodyType; bodyB: MatterJS.BodyType }[];
    }) => {
      if (this.roundEnding || this.matchEnded) return;
      for (const pair of event.pairs) {
        const bA = pair.bodyA;
        const bB = pair.bodyB;
        if (!bA || !bB) continue;
        // Queue physics/combat mutations so Matter's pair solver NEVER mutates mid-iteration!
        this.postStepQueue.push(() => this.handleMatterPair(bA, bB));
      }
    };
    this.matter.world.on('collisionstart', onCollisionStart);

    this.events.once('shutdown', () => {
      this.matter.world?.off('collisionstart', onCollisionStart);
      this.trajectorySight?.destroy();
      this.cleanupCurrentRound();
    });

    this.weapons.onHitstop = (ms: number) => {
      if (!this.roundEnding && !this.isPaused) {
        this.hitstopMs = Math.max(this.hitstopMs, ms);
      }
    };

    if (this.scene.isSleeping('UIScene')) {
      this.scene.wake('UIScene');
      const ui = this.scene.get('UIScene') as Phaser.Scene & {
        bindBattle?: (b: BattleScene) => void;
      };
      ui.bindBattle?.(this);
    } else if (!this.scene.isActive('UIScene')) {
      this.scene.launch('UIScene', { battle: this });
    } else {
      const ui = this.scene.get('UIScene') as Phaser.Scene & {
        bindBattle?: (b: BattleScene) => void;
      };
      ui.bindBattle?.(this);
    }

    this.startRound();
  }

  private handleMatterPair(
    bodyA: MatterJS.BodyType,
    bodyB: MatterJS.BodyType
  ): void {
    if (this.roundEnding || this.matchEnded) return;
    const resolveFighter = (b: MatterJS.BodyType): Fighter | undefined =>
      (b as unknown as { fighterRef?: Fighter }).fighterRef ??
      (b.parent as unknown as { fighterRef?: Fighter } | undefined)?.fighterRef;

    const fA = resolveFighter(bodyA);
    const fB = resolveFighter(bodyB);

    // 1. High-Speed Dash-Ram Tackle between rival fighters!
    if (fA && fB && fA.alive && fB.alive && fA.team !== fB.team) {
      if (fA.dashInvulnMs > 0 && fA.dashHitCooldownMs <= 0 && fB.dashInvulnMs <= 0) {
        fA.dashHitCooldownMs = 300;
        const spearMult =
          fA.loadout.shape === 'triangle'
            ? 1.85
            : fA.loadout.shape === 'shuriken_body'
            ? 1.45
            : 1.0;
        sound.playHeavyHit();
        this.hitstopMs = Math.max(this.hitstopMs, 34);
        const died = fB.takeHit({
          damage: Math.round(22 * spearMult),
          knockX: Math.sign(fB.x - fA.x || 1) * 22 * spearMult,
          knockY: -10,
          attacker: fA,
          comicWord:
            fA.loadout.shape === 'triangle'
              ? 'SPEAR RAM!!'
              : fA.loadout.shape === 'shuriken_body'
              ? 'BUZZ SLASH!!'
              : 'RAMMED!!',
        });
        if (died) this.handleElimination(fB, fA, 'TRAMPLED!!');
      } else if (fB.dashInvulnMs > 0 && fB.dashHitCooldownMs <= 0 && fA.dashInvulnMs <= 0) {
        fB.dashHitCooldownMs = 300;
        const spearMult =
          fB.loadout.shape === 'triangle'
            ? 1.85
            : fB.loadout.shape === 'shuriken_body'
            ? 1.45
            : 1.0;
        sound.playHeavyHit();
        this.hitstopMs = Math.max(this.hitstopMs, 34);
        const died = fA.takeHit({
          damage: Math.round(22 * spearMult),
          knockX: Math.sign(fA.x - fB.x || 1) * 22 * spearMult,
          knockY: -10,
          attacker: fB,
          comicWord:
            fB.loadout.shape === 'triangle'
              ? 'SPEAR RAM!!'
              : fB.loadout.shape === 'shuriken_body'
              ? 'BUZZ SLASH!!'
              : 'RAMMED!!',
        });
        if (died) this.handleElimination(fA, fB, 'TRAMPLED!!');
      } else if (
        (fA.loadout.shape === 'donut' || fB.loadout.shape === 'donut') &&
        fA.wallSlamCooldownMs <= 0 &&
        fB.wallSlamCooldownMs <= 0
      ) {
        // TORUS PASSIVE (BUMPER RING): Pinball Bumper Counter rebound!
        const torus = fA.loadout.shape === 'donut' ? fA : fB;
        const otherF = torus === fA ? fB : fA;
        torus.wallSlamCooldownMs = 320;
        otherF.wallSlamCooldownMs = 320;
        const dx = otherF.x - torus.x;
        const dy = otherF.y - torus.y;
        const dist = Math.hypot(dx, dy) || 1;
        sound.playJump();
        torus.rig.triggerSquash(1.28, 0.78, 160);
        this.juice.comicPopup(torus.x, torus.y - 34, 'BUMPER RING!!', '#ffd32a', 22);
        this.matter.body.setVelocity(otherF.body, {
          x: Phaser.Math.Clamp((dx / dist) * 19, -32, 32),
          y: Phaser.Math.Clamp((dy / dist) * 14 - 7, -32, 32),
        });
      } else {
        // Real Newtonian Mass-Conserving Body-Check & Ice-Puck Curling Domino Transfer!
        const relVx = fA.body.velocity.x - fB.body.velocity.x;
        const relVy = fA.body.velocity.y - fB.body.velocity.y;
        const relSpd = Math.hypot(relVx, relVy);
        const pA = Math.hypot(fA.body.velocity.x, fA.body.velocity.y) * fA.body.mass;
        const pB = Math.hypot(fB.body.velocity.x, fB.body.velocity.y) * fB.body.mass;
        const fast = pA >= pB ? fA : fB;
        const slow = fast === fA ? fB : fA;
        const isCurling = fast.frozenMs > 0;
        if (
          relSpd > (isCurling ? 11.5 : 17.5) &&
          fA.wallSlamCooldownMs <= 0 &&
          fB.wallSlamCooldownMs <= 0 &&
          (isCurling || slow.slot !== fast.lastAttackerSlot)
        ) {
          const mFast = fast.body.mass;
          const mSlow = Math.max(1.5, slow.body.mass);
          const massRatio = Phaser.Math.Clamp(mFast / mSlow, 0.42, 2.25);

          fast.wallSlamCooldownMs = 260;
          slow.wallSlamCooldownMs = 280;
          sound.playBonk();

          // Newton's 3rd Law: transfer momentum from fast -> slow & recoil fast inversely by mass!
          const nx = (slow.x - fast.x) / (Math.hypot(slow.x - fast.x, slow.y - fast.y) || 1);
          const ny = (slow.y - fast.y) / (Math.hypot(slow.x - fast.x, slow.y - fast.y) || 1);
          const postFastScale = Phaser.Math.Clamp((mFast - 0.85 * mSlow) / (mFast + mSlow), -0.55, 0.65);
          this.matter.body.setVelocity(fast.body, {
            x: Phaser.Math.Clamp(fast.body.velocity.x * postFastScale - nx * 3.5, -32, 32),
            y: Phaser.Math.Clamp(fast.body.velocity.y * postFastScale - ny * 3.5 - 2, -32, 32),
          });

          const died = slow.takeHit({
            damage: Math.round((isCurling ? 18 : 13) * massRatio),
            knockX: fast.body.velocity.x * 0.88 * massRatio + nx * 8 * massRatio,
            knockY: fast.body.velocity.y * 0.55 * massRatio - 7.5,
            attacker: fast,
            comicWord: isCurling ? 'CURLING STRIKE!!' : 'BODY CHECK!!',
            hitPointX: (fast.x + slow.x) * 0.5,
            hitPointY: (fast.y + slow.y) * 0.5,
          });
          if (died) this.handleElimination(slow, fast, 'DOMINO KO!!');
        }
      }
      return;
    }

    // Crates, Barrels & Thrown Weapons also bounce off Super-Spring Pads!
    if (
      (bodyA.label === 'spring_pad' || bodyB.label === 'spring_pad') &&
      !fA &&
      !fB
    ) {
      const dyn = bodyA.label === 'spring_pad' ? bodyB : bodyA;
      if (!dyn.isStatic) {
        this.matter.body.setVelocity(dyn, {
          x: Phaser.Math.Clamp(dyn.velocity.x * 1.1, -28, 28),
          y: -23.5,
        });
      }
      return;
    }

    const fighter = fA ?? fB;
    const other = fA ? bodyB : bodyA;
    if (!fighter || !fighter.alive) return;

    // 2. High-Velocity Wall-Slam Bonus Damage when knocked into walls/floors!
    if (
      other.label === 'arena_wall' &&
      fighter.loadout.shape === 'slime' &&
      fighter.stunMs <= 40 &&
      fighter.wallSlamCooldownMs <= 0 &&
      Math.hypot(fighter.body.velocity.x, fighter.body.velocity.y) > 12.5
    ) {
      // BLOOP PASSIVE (GEL BOING): Elastic super-gel bounce burst!
      fighter.wallSlamCooldownMs = 360;
      sound.playJump();
      fighter.rig.triggerSquash(1.32, 0.72, 160);
      this.juice.impactBurst(fighter.x, fighter.y, 0x2ed573, 7);
      this.juice.comicPopup(fighter.x, fighter.y - 30, 'GEL BOING!', '#2ed573', 19);
    }

    if (
      other.label === 'arena_wall' &&
      fighter.stunMs > 40 &&
      fighter.wallSlamCooldownMs <= 0
    ) {
      const spd = Math.hypot(fighter.body.velocity.x, fighter.body.velocity.y);
      if (spd > 16.5) {
        fighter.wallSlamCooldownMs = 450;
        sound.playBonk();
        this.juice.shake(0.012, 110);
        this.juice.impactBurst(fighter.x, fighter.y, 0xffffff, 8);
        const died = fighter.takeHit({
          damage: 14,
          knockX: -fighter.body.velocity.x * 0.25,
          knockY: -4,
          bypassShield: true,
          comicWord: 'WALL SLAM!!',
          sourceLabel: 'HIGH-SPEED WALL SLAM',
          sourceIconKey: 'ui_ico_hazard_rubble',
          hitPointX: other.position.x,
          hitPointY: other.position.y,
        });
        if (died) {
          this.handleElimination(fighter, null, 'SPLATTERED!!');
          return;
        }
      }
    }

    // 3. Glass Bridge & Destructible Platform heavy impact wear!
    if (other.label === 'glass_panel' || other.label === 'destructible_platform') {
      const impact = Math.hypot(fighter.body.velocity.x, fighter.body.velocity.y);
      if (impact > 9.5 || fighter.meteorSlamming) {
        this.arena?.damageAtRadius(
          fighter.x,
          other.position.y,
          56,
          fighter.meteorSlamming ? 54 : impact * 1.45
        );
      }
    }

    // 4. Turbo Pinball Bumper Bounce!
    if (other.label === 'pinball_bumper') {
      sound.playJump();
      if (fighter.isHuman) {
        this.juice.comicPopup(fighter.x, fighter.y - 26, 'BOING!!', '#ffbe0b', 20);
      }
      const dx = fighter.x - other.position.x;
      const dy = fighter.y - other.position.y;
      const d = Math.hypot(dx, dy) || 1;
      this.matter.body.setVelocity(fighter.body, {
        x: Phaser.Math.Clamp((dx / d) * 21, -34, 34),
        y: Phaser.Math.Clamp((dy / d) * 19 - 4, -34, 34),
      });
    }

    // 5. Super-Spring Trampoline Launchpad!
    if (other.label === 'spring_pad') {
      sound.playJump();
      if (fighter.isHuman) {
        this.juice.comicPopup(fighter.x, fighter.y - 30, 'SPRING!!', '#48dbfb', 20);
      }
      const spRef = (other as unknown as { springRef?: { sprite: Phaser.GameObjects.Image } }).springRef;
      if (spRef?.sprite?.active) {
        spRef.sprite.setScale(1.25 * HD_SCALE, 0.52 * HD_SCALE);
        this.tweens.add({
          targets: spRef.sprite,
          scaleX: HD_SCALE,
          scaleY: HD_SCALE,
          duration: 210,
          ease: 'Elastic.easeOut',
        });
      }
      this.matter.body.setVelocity(fighter.body, {
        x: Phaser.Math.Clamp(fighter.body.velocity.x * 1.15, -32, 32),
        y: -26.5,
      });
      this.matter.body.setAngularVelocity(
        fighter.body,
        (fighter.body.velocity.x >= 0 ? 1 : -1) * 0.34
      );
    }

    // 6. Swinging or Chain-Snapped Spiked Magma Wrecking-Ball Clobber!
    if (other.label === 'wrecking_ball') {
      const ballSpd = Math.hypot(
        other.velocity.x - fighter.body.velocity.x,
        other.velocity.y - fighter.body.velocity.y
      );
      if (ballSpd > 5.2 && fighter.wallSlamCooldownMs <= 0) {
        fighter.wallSlamCooldownMs = 360;
        sound.playHeavyHit();
        this.hitstopMs = Math.max(this.hitstopMs, 36);
        const dx = fighter.x - other.position.x;
        const dy = fighter.y - other.position.y;
        const d = Math.hypot(dx, dy) || 1;
        const dmg = Phaser.Math.Clamp(Math.round(ballSpd * 2.1), 16, 42);
        const died = fighter.takeHit({
          damage: dmg,
          knockX: (dx / d) * 26,
          knockY: (dy / d) * 20 - 8,
          comicWord: 'WRECKED!!',
          sourceLabel: 'WRECKING BALL',
          sourceIconKey: 'ui_ico_hazard_rubble',
          spinTorque: 0.48 * Math.sign(dx || 1),
          hitPointX: other.position.x,
          hitPointY: other.position.y,
        });
        if (died) this.handleElimination(fighter, null, 'DEMOLISHED!!');
      }
    }

    // 6B. Falling Rubble Boulders from Destroyed Platforms (Environmental Cause & Effect!)
    if (other.label === 'falling_rubble') {
      const rubSpd = Math.hypot(other.velocity.x, other.velocity.y);
      if (rubSpd > 5.0 && fighter.wallSlamCooldownMs <= 0) {
        fighter.wallSlamCooldownMs = 320;
        sound.playHeavyHit();
        const dmg = Phaser.Math.Clamp(Math.round(rubSpd * 2.1), 18, 34);
        const died = fighter.takeHit({
          damage: dmg,
          knockX: Math.sign(fighter.x - other.position.x || 1) * 16,
          knockY: 8,
          comicWord: 'RUBBLE CRUSH!!',
          sourceLabel: 'FALLING RUBBLE',
          sourceIconKey: 'ui_ico_hazard_rubble',
          hitPointX: other.position.x,
          hitPointY: other.position.y,
        });
        if (died) this.handleElimination(fighter, null, 'CRUSHED!!');
      }
    }

    // 7. High-Velocity Prop Bowling (Crate / Barrel hurled into fighter — Mass & Lever-Arm Spin!)
    if (other.label === 'prop_crate' || other.label === 'prop_barrel') {
      const propSpd = Math.hypot(other.velocity.x, other.velocity.y);
      if (propSpd > 11.5 && fighter.wallSlamCooldownMs <= 0) {
        fighter.wallSlamCooldownMs = 340;
        sound.playBonk();
        const died = fighter.takeHit({
          damage: Math.round(propSpd * 1.35),
          knockX: other.velocity.x * 1.15,
          knockY: other.velocity.y * 0.45 - 8.5,
          comicWord: 'BOWLED!!',
          sourceLabel: other.label === 'prop_barrel' ? 'HURLED TNT BARREL' : 'FLYING CRATE',
          sourceIconKey: other.label === 'prop_barrel' ? 'ui_ico_hazard_tnt' : 'ui_ico_hazard_rubble',
          hitPointX: other.position.x,
          hitPointY: other.position.y,
        });
        // Equal-and-opposite rebound on the crate/barrel!
        this.matter.body.setVelocity(other, {
          x: -other.velocity.x * 0.42,
          y: -Math.abs(other.velocity.y) * 0.35 - 4,
        });
        if (died) this.handleElimination(fighter, null, 'STRIKE!!');
      }
    }
  }

  private handleMeteorLand(fighter: Fighter): void {
    const isAnvil = fighter.loadout.shape === 'anvil';
    const isSquare = fighter.loadout.shape === 'square';
    const shockRadius = isAnvil ? 230 : isSquare ? 168 : 125;
    const slamDamage = isAnvil ? 35 : 28;
    const slamKnock = isAnvil ? 31 : 26;
    sound.playHeavyHit();
    this.juice.shake(isAnvil ? 0.025 : 0.018, isAnvil ? 230 : 180);
    this.juice.impactBurst(
      fighter.x,
      fighter.y + 20,
      fighter.loadout.colorHex,
      isAnvil ? 16 : 12
    );
    this.juice.comicPopup(
      fighter.x,
      fighter.y - 36,
      isAnvil ? 'FORGE SLAM!!' : 'METEOR SLAM!!',
      isAnvil ? '#ffd32a' : '#ff9f43',
      isAnvil ? 30 : 26
    );

    this.weapons.meleeHitCircle(
      fighter,
      fighter.x,
      fighter.y + 12,
      shockRadius,
      slamDamage,
      slamKnock,
      0,
      -0.95,
      isAnvil ? 'ANVIL CRUSH!!' : 'LAUNCHED!!',
      this.fighters,
      this.arena,
      (victim, atk, word) => this.handleElimination(victim, atk, word),
      38
    );
  }

  private recordDamageCause(ev: DamageCauseEvent, victimIsHuman = true): void {
    if (!victimIsHuman) return;
    this.recentPlayerDamage.unshift(ev);
    if (this.recentPlayerDamage.length > 5) {
      this.recentPlayerDamage.length = 5;
    }
    this.events.emit('player-damaged', ev);
  }

  private startRound(): void {
    this.cleanupCurrentRound();
    this.surfaceTickCooldown.clear();
    this.recentPlayerDamage = [];
    this.roundEnding = false;
    this.activeEvent = null;
    this.hitstopMs = 0;
    this.physicsAccMs = 0;
    this.bufferedPresses.clear();
    this.matter.world.engine.timing.timeScale = 1;
    this.matter.world.setGravity(0, getPhysicsTuning().gravityY);
    this.ai.reset();

    const arenaId: ArenaId =
      this.matchConfig.mode === 'boss_raid'
        ? 'boss_citadel'
        : this.roundNumber === 1 &&
          this.matchConfig.selectedArena &&
          this.matchConfig.selectedArena !== 'random'
        ? this.matchConfig.selectedArena
        : this.arenaOrder[(this.roundNumber - 1) % this.arenaOrder.length];

    const builder = new ArenaBuilder(this, this.juice);
    this.arena = builder.build(
      arenaId,
      (bx, by) => {
        this.weapons.triggerExplosion(
          bx,
          by,
          185,
          44,
          null,
          this.fighters,
          this.arena,
          (victim, atk, word) => this.handleElimination(victim, atk, word)
        );
      },
      this.matchConfig.totalFighters
    );

    const save = storage.get();
    const spawns = this.arena.spawnPoints;
    const usedColors = new Set<number>([save.p1Loadout.colorHex]);
    if (this.matchConfig.humanCount >= 2) {
      usedColors.add(save.p2Loadout.colorHex);
    }
    if (this.matchConfig.humanCount >= 3 && save.p3Loadout) {
      usedColors.add(save.p3Loadout.colorHex);
    }
    if (this.matchConfig.humanCount >= 4 && save.p4Loadout) {
      usedColors.add(save.p4Loadout.colorHex);
    }

    const pickRivalForSlot = (slot: number): RivalChampionSpec => {
      const seedOffset =
        (save.matchesPlayed * 3 + slot * 5 + (this.matchConfig.mode === 'boss_raid' ? 2 : 0)) %
        RIVAL_CHAMPIONS.length;
      // Prefer a Champion whose shape differs from P1!
      for (let step = 0; step < RIVAL_CHAMPIONS.length; step++) {
        const cand = RIVAL_CHAMPIONS[(seedOffset + step) % RIVAL_CHAMPIONS.length];
        if (cand.loadout.shape !== save.p1Loadout.shape) {
          return cand;
        }
      }
      return RIVAL_CHAMPIONS[seedOffset];
    };

    const count = this.matchConfig.totalFighters;
    for (let i = 0; i < count; i++) {
      const isHuman = i < this.matchConfig.humanCount;
      const isRaid = this.matchConfig.mode === 'boss_raid';

      let loadout: FighterLoadout;
      let name: string;
      if (i === 0) {
        loadout = { ...save.p1Loadout };
        name = 'P1';
      } else if (i === 1 && this.matchConfig.humanCount >= 2) {
        loadout = { ...save.p2Loadout };
        name = 'P2';
      } else if (i === 2 && this.matchConfig.humanCount >= 3) {
        loadout = { ...(save.p3Loadout ?? save.p1Loadout) };
        name = 'P3';
      } else if (i === 3 && this.matchConfig.humanCount >= 4) {
        loadout = { ...(save.p4Loadout ?? save.p2Loadout) };
        name = 'P4';
      } else {
        const champ = pickRivalForSlot(i);
        let rivalColor = champ.loadout.colorHex;
        if (usedColors.has(rivalColor)) {
          const fallback = COLORS.find((c) => !usedColors.has(c.hex));
          if (fallback) rivalColor = fallback.hex;
        }
        usedColors.add(rivalColor);
        loadout = { ...champ.loadout, colorHex: rivalColor };
        name = isRaid ? `★${champ.name}` : champ.name;
      }

      const team = isRaid ? 0 : i;
      const sp = spawns[i % spawns.length];

      const f = new Fighter(this, this.juice, {
        slot: i,
        name,
        team,
        isHuman,
        x: sp.x,
        y: sp.y,
        loadout,
        existingStats: this.persistentStats.get(i),
      });
      f.onDamageTaken = (ev) => this.recordDamageCause(ev, f.isHuman);
      this.persistentStats.set(i, f.stats);
      this.fighters.push(f);
    }

    if (this.matchConfig.mode === 'boss_raid') {
      const boss = new Fighter(this, this.juice, {
        slot: 99,
        name: 'EMPEROR OCTA',
        team: 99,
        isHuman: false,
        isBoss: true,
        x: this.arena.bossSpawn.x,
        y: this.arena.bossSpawn.y,
        loadout: {
          shape: 'hexagon',
          colorHex: 0x9b5de5,
          eyeStyle: 'demon',
          handStyle: 'shadow_claw',
          hat: 'crown',
        },
      });
      if (this.matchConfig.totalFighters >= 4) {
        boss.maxHp = 760;
        boss.hp = 760;
        boss.displayHp = 760;
      }
      boss.equipWeapon('gauntlet');
      this.fighters.push(boss);
    }

    // Spawn 5 ready-to-grab iconic weapons across the scrolling stage right away!
    for (const wsp of this.arena.weaponSpawns) {
      this.weapons.spawnStagePickup(wsp.x, wsp.y);
    }

    this.weaponDropTimerMs = 4200;

    // Snap scrolling camera straight onto active human fighter(s) at round start!
    const startHumans = this.fighters.filter((f) => f.isHuman && f.alive);
    if (startHumans.length >= 2) {
      let minHX = Infinity;
      let maxHX = -Infinity;
      let minHY = Infinity;
      let maxHY = -Infinity;
      for (const hf of startHumans) {
        if (hf.x < minHX) minHX = hf.x;
        if (hf.x > maxHX) maxHX = hf.x;
        if (hf.y < minHY) minHY = hf.y;
        if (hf.y > maxHY) maxHY = hf.y;
      }
      this.camFocusX = (minHX + maxHX) * 0.5;
      this.camFocusY = (minHY + maxHY) * 0.5 - 24;
      const spanX = Math.max(580, maxHX - minHX + 380);
      const spanY = Math.max(360, maxHY - minHY + 310);
      const bz = this.computeBaseZoom();
      this.camZoom = Phaser.Math.Clamp(
        Math.min(this.scale.width / spanX, this.scale.height / spanY),
        bz * (this.matchConfig.totalFighters >= 3 ? 0.54 : 0.62),
        bz * 1.04
      );
      this.cameras.main.setZoom(this.camZoom);
      this.cameras.main.centerOn(this.camFocusX, this.camFocusY);
    } else if (this.fighters[0]) {
      const p1 = this.fighters[0];
      this.camFocusX = p1.x;
      this.camFocusY = p1.y - 30;
      this.camZoom = this.computeBaseZoom();
      this.cameras.main.setZoom(this.camZoom);
      this.cameras.main.centerOn(this.camFocusX, this.camFocusY);
    }
    this.arena.parallaxRig.update(this.cameras.main, 0, 16.67);

    this.events.emit('round-started', {
      round: this.roundNumber,
      arenaName: this.arena.meta.name,
      arenaSub: this.arena.meta.subtitle,
    });
  }

  private summonBossMinions(boss: Fighter): void {
    const activeMinions = this.fighters.filter(
      (f) => f.isMinion && f.alive
    ).length;
    if (activeMinions >= 3) return;

    const toSpawn = Math.min(2, 3 - activeMinions);
    this.juice.comicPopup(boss.x, boss.y - 84, 'ARISE, MINIONS!!', '#a55eea', 28);
    sound.playPortalWarp();

    for (let i = 0; i < toSpawn; i++) {
      const mx = Phaser.Math.Clamp(
        boss.x + (i === 0 ? -180 : 180),
        320,
        2280
      );
      const my = boss.y - 45;
      this.juice.impactBurst(mx, my, 0xa55eea, 10);

      const minion = new Fighter(this, this.juice, {
        slot: 200 + Math.floor(Math.random() * 9000),
        name: 'MINION',
        team: 99,
        isHuman: false,
        isMinion: true,
        x: mx,
        y: my,
        loadout: {
          shape: i % 2 === 0 ? 'triangle' : 'circle',
          colorHex: 0xff6b81,
          eyeStyle: 'googly',
          handStyle: 'shadow_claw',
          hat: 'none',
        },
      });
      if (Math.random() < 0.55) minion.equipWeapon('staff');
      this.fighters.push(minion);
    }
  }

  private triggerBossSpecial(boss: Fighter, enemies: Fighter[]): void {
    if (Math.random() < 0.5 && enemies.length > 0) {
      const pick = enemies[Math.floor(Math.random() * enemies.length)];
      this.weapons.summonSkyPiano(pick.x, boss);
    } else {
      const bossArsenal = [
        'axe',
        'gauntlet',
        'sword',
        'laser',
        'hammer',
        'blackhole',
        'shotgun',
      ] as const;
      const nextW = bossArsenal[Math.floor(Math.random() * bossArsenal.length)];
      boss.equipWeapon(nextW);
    }
  }

  private endPhysicsEvent(): void {
    if (!this.activeEvent) return;
    this.activeEvent = null;
    this.matter.world.setGravity(0, getPhysicsTuning().gravityY);
    for (const f of this.fighters) {
      if (!f.alive) continue;
      f.setRestitutionAllParts(f.isBoss ? 0.3 : f.spec.bounce);
      f.setGiantMode(false);
    }
    this.events.emit('physics-event', null);
  }

  public handleElimination(
    victim: Fighter,
    attacker: Fighter | null,
    word = 'KO!!'
  ): void {
    if (!victim.alive || this.roundEnding || this.matchEnded) return;

    let killer = attacker;
    if (!killer && victim.lastAttackerSlot !== null) {
      killer =
        this.fighters.find((f) => f.slot === victim.lastAttackerSlot) ?? null;
    }
    if (killer && killer.slot !== victim.slot) {
      killer.stats.kos++;
      killer.addOverdrive(35);
      // VALKYRIE PASSIVE (KO SIPHON): Restores +24 HP burst on scoring a KO!
      if (killer.alive && killer.loadout.shape === 'heart') {
        killer.hp = Math.min(killer.maxHp, killer.hp + 24);
        killer.displayHp = Math.max(killer.displayHp, killer.hp);
        this.juice.impactBurst(killer.x, killer.y, 0xff6b81, 10);
        this.juice.comicPopup(killer.x, killer.y - 44, '+24 KO SIPHON!', '#ff6b81', 21);
      }
    }

    const koX = victim.x;
    const koY = victim.y;
    victim.eliminate(word);

    if (victim.isMinion) {
      sound.playBonk();
      return;
    }

    sound.playHeavyHit();
    this.juice.shake(0.02, 230);
    if (this.arena?.parallaxRig) {
      this.arena.parallaxRig.disturbAt(koX, koY, 0);
      this.arena.parallaxRig.triggerCauseEffectSurge(0.95);
    }

    this.checkRoundEndConditions(koX, koY);
  }

  private checkRoundEndConditions(koX: number, koY: number): void {
    if (this.roundEnding || this.matchEnded) return;

    if (this.matchConfig.mode === 'boss_raid') {
      const boss = this.fighters.find((f) => f.isBoss);
      const livingAllies = this.fighters.filter(
        (f) => f.team === 0 && f.alive
      );

      if (boss && !boss.alive) {
        this.triggerSlowMoRoundFinish(koX, koY, () => {
          this.finishBossRaid(true);
        });
      } else if (livingAllies.length === 0) {
        this.triggerSlowMoRoundFinish(koX, koY, () => {
          this.finishBossRaid(false);
        });
      }
      return;
    }

    const survivors = this.fighters.filter((f) => !f.isMinion && f.alive);
    if (survivors.length <= 1) {
      const winner = survivors[0] ?? null;
      if (winner) {
        winner.stats.roundWins++;
        winner.rig.setExpression('happy');
      }

      this.triggerSlowMoRoundFinish(
        winner ? winner.x : koX,
        winner ? winner.y : koY,
        () => {
          if (
            winner &&
            winner.stats.roundWins >= this.matchConfig.roundsToWin
          ) {
            this.finishTournament(winner);
          } else {
            this.roundNumber++;
            this.startRound();
          }
        }
      );
    }
  }

  private triggerSlowMoRoundFinish(
    focusX: number,
    focusY: number,
    afterCb: () => void
  ): void {
    this.roundEnding = true;
    this.hitstopMs = 0;
    sound.playKoSlowMo();
    this.matter.world.engine.timing.timeScale = 0.24;

    this.juice.comicPopup(focusX, focusY - 42, 'K.O.!!', '#ffd32a', 54);

    this.tweens.add({
      targets: this,
      camFocusX: focusX,
      camFocusY: focusY,
      camZoom: this.computeBaseZoom() * 1.28,
      duration: 580,
      ease: 'Cubic.easeOut',
    });

    this.roundFinishTimer?.remove(false);
    this.roundFinishTimer = this.time.delayedCall(1450, () => {
      this.roundFinishTimer = null;
      if (!this.sys.isActive() || this.matchEnded) return;
      this.matter.world.engine.timing.timeScale = 1;
      afterCb();
    });
  }

  private finishBossRaid(victory: boolean): void {
    this.matchEnded = true;
    poki.gameplayStop();
    if (victory) {
      poki.happyTime(1.0);
      sound.playWinFanfare();
      storage.get().bossesDefeated++;
    }
    storage.get().matchesPlayed++;

    const coins = victory ? 160 : 45;
    storage.addCoins(coins);

    const allyStats = Array.from(this.persistentStats.values());
    const lastFatal = this.recentPlayerDamage[0];
    const summary: MatchSummaryData = {
      winnerTitle: victory ? 'EMPEROR OCTA DEFEATED!' : 'SQUAD WIPED OUT!',
      winnerColorCss: victory ? '#2ed573' : '#ff4757',
      coinsEarned: coins,
      awards: this.computeFunnyAwards(allyStats),
      standings: allyStats,
      isBossRaid: true,
      victory,
      lastPlayerKoCause:
        !victory && lastFatal
          ? `LAST HIT TAKEN: -${lastFatal.amount} HP • ${lastFatal.sourceLabel}${lastFatal.attackerName ? ` (${lastFatal.attackerName})` : ''}`
          : undefined,
    };
    this.events.emit('match-finished', summary);
  }

  private finishTournament(champion: Fighter): void {
    this.matchEnded = true;
    poki.gameplayStop();
    poki.happyTime(0.85);
    sound.playWinFanfare();

    storage.get().matchesPlayed++;
    const humanWon = champion.isHuman;
    const coins = humanWon ? 120 : 50;
    storage.addCoins(coins);

    const standings = Array.from(this.persistentStats.values()).sort(
      (a, b) => b.roundWins - a.roundWins || b.kos - a.kos
    );

    const lastFatal = this.recentPlayerDamage[0];
    const summary: MatchSummaryData = {
      winnerTitle: `${champion.name} WINS THE CROWN!`,
      winnerColorCss: `#${champion.loadout.colorHex
        .toString(16)
        .padStart(6, '0')}`,
      coinsEarned: coins,
      awards: this.computeFunnyAwards(standings),
      standings,
      isBossRaid: false,
      victory: humanWon,
      lastPlayerKoCause:
        !humanWon && lastFatal
          ? `LAST HIT TAKEN: -${lastFatal.amount} HP • ${lastFatal.sourceLabel}${lastFatal.attackerName ? ` (${lastFatal.attackerName})` : ''}`
          : undefined,
    };
    this.events.emit('match-finished', summary);
  }

  private computeFunnyAwards(
    stats: FighterMatchStats[]
  ): { title: string; holder: string; detail: string }[] {
    const awards: { title: string; holder: string; detail: string }[] = [];
    if (stats.length === 0) return awards;

    const byDamage = [...stats].sort((a, b) => b.damageDealt - a.damageDealt)[0];
    awards.push({
      title: 'HEAVY HITTER',
      holder: byDamage.name,
      detail: `${Math.max(1, Math.round(byDamage.damageDealt))} DMG dealt`,
    });

    const byPiano = [...stats].sort(
      (a, b) => b.pianosDropped - a.pianosDropped
    )[0];
    const byBlock = [...stats].sort((a, b) => b.blocksDone - a.blocksDone)[0];
    const byKo = [...stats].sort((a, b) => b.kos - a.kos)[0];
    if (byPiano.pianosDropped > 0) {
      awards.push({
        title: 'MOZART MENACE',
        holder: byPiano.name,
        detail: `${byPiano.pianosDropped} Pianos dropped`,
      });
    } else if (byBlock.blocksDone > 0) {
      awards.push({
        title: 'PARRY MASTER',
        holder: byBlock.name,
        detail: `${byBlock.blocksDone} Hits parried`,
      });
    } else {
      awards.push({
        title: 'KO MACHINE',
        holder: byKo.name,
        detail: `${byKo.kos} Knockouts`,
      });
    }

    const byYeet = [...stats].sort(
      (a, b) =>
        b.weaponsThrown + b.portalsUsed - (a.weaponsThrown + a.portalsUsed)
    )[0];
    if (byYeet.weaponsThrown + byYeet.portalsUsed > 0) {
      awards.push({
        title: 'CHAOS TRICKSTER',
        holder: byYeet.name,
        detail: `${byYeet.weaponsThrown} Yeets • ${byYeet.portalsUsed} Portals`,
      });
    } else {
      const byTank = [...stats].sort((a, b) => b.damageTaken - a.damageTaken)[0];
      awards.push({
        title: 'TOUGH COOKIE',
        holder: byTank.name,
        detail: `${Math.max(1, Math.round(byTank.damageTaken))} DMG tanked`,
      });
    }

    return awards;
  }

  public setPausedState(paused: boolean): void {
    this.isPaused = paused;
    if (paused) {
      this.matter.pause();
      poki.gameplayStop();
    } else {
      this.matter.resume();
      poki.gameplayStart();
    }
  }

  public restartMatch(): void {
    this.cleanupCurrentRound();
    this.scene.restart({ matchConfig: this.matchConfig });
  }

  public exitToMenu(): void {
    this.cleanupCurrentRound();
    if (this.scene.isActive('UIScene')) {
      this.scene.sleep('UIScene');
    }
    this.scene.start('MenuScene');
  }

  private cleanupCurrentRound(): void {
    this.postStepQueue = [];
    this.roundFinishTimer?.remove(false);
    this.roundFinishTimer = null;
    this.weapons?.clearAll();
    this.juice?.clearAll();
    this.fighters.forEach((f) => f.destroy());
    this.fighters = [];
    this.arena?.destroy();
  }

  private latchHumanInputs(): Map<number, PlayerInputState> {
    const map = new Map<number, PlayerInputState>();
    const hc = this.matchConfig.humanCount;
    for (const f of this.fighters) {
      if (!f.alive || !f.isHuman) continue;
      const pIdx = Math.min(3, Math.max(0, f.slot)) as 0 | 1 | 2 | 3;
      const raw = this.inputMgr.readPlayerInput(pIdx, hc === 1);
      const buf = this.bufferedPresses.get(f.slot) ?? {
        jump: false,
        airJump: false,
        attack: false,
        dash: false,
        throwW: false,
        shield: false,
      };
      if (raw.jumpPressed) buf.jump = true;
      if (raw.jumpPressed && raw.airJumpAllowed) buf.airJump = true;
      if (raw.attackPressed) buf.attack = true;
      if (raw.dashPressed) buf.dash = true;
      if (raw.throwPressed) buf.throwW = true;
      if (raw.shieldPressed) buf.shield = true;
      this.bufferedPresses.set(f.slot, buf);
      map.set(f.slot, raw);
    }
    return map;
  }

  update(time: number, dt: number): void {
    if (this.isPaused || this.matchEnded || !this.arena) return;

    const safeDt = Math.min(Math.max(0.5, dt), 50);

    // Safely flush deferred Matter collision actions outside Matter's solver loop!
    if (this.postStepQueue.length > 0) {
      const queued = this.postStepQueue;
      this.postStepQueue = [];
      for (const fn of queued) {
        if (this.roundEnding || this.matchEnded) break;
        fn();
      }
    }

    // Read & latch human inputs EVERY render frame so presses & mouse aim are instant!
    const currentHumanInputs = this.latchHumanInputs();

    this.juice.update(safeDt);

    // Non-freezing micro-hitstop decay (never freezes VSync simulation or camera!)
    if (this.hitstopMs > 0) {
      this.hitstopMs = Math.max(0, this.hitstopMs - safeDt);
    }
    if (!this.roundEnding && this.matter.world.engine.timing.timeScale !== 1) {
      this.matter.world.engine.timing.timeScale = 1;
    }

    // Unified Fixed-90Hz (11.1111ms) Deterministic Accumulator (max 33.33ms debt / 3 substeps)
    // + Sub-Frame Pose Interpolation across 60Hz, 90Hz, 120Hz, 144Hz & ProMotion/VRR displays!
    const FIXED_90HZ_MS = 1000 / 90;
    const clampedDt = Math.min(safeDt, FIXED_90HZ_MS * 3);
    const snappedDt =
      clampedDt >= 10.2 && clampedDt <= 12.1 ? FIXED_90HZ_MS : clampedDt;
    this.physicsAccMs = Math.min(
      FIXED_90HZ_MS * 3,
      this.physicsAccMs + snappedDt
    );

    let stepsRun = 0;
    while (this.physicsAccMs + 0.0005 >= FIXED_90HZ_MS && stepsRun < 3) {
      this.physicsAccMs = Math.max(0, this.physicsAccMs - FIXED_90HZ_MS);
      stepsRun++;
      this.runFixedSimulationStep(time, FIXED_90HZ_MS, currentHumanInputs);
      if (this.roundEnding || this.matchEnded) break;
    }

    const interpAlpha = Phaser.Math.Clamp(
      this.physicsAccMs / FIXED_90HZ_MS,
      0,
      1
    );

    for (const f of this.fighters) {
      if (!f.alive) continue;
      f.syncInterpolatedVisuals(
        interpAlpha,
        this.camZoom,
        this.arena.projectShadowY(f.x, f.y)
      );
    }

    this.trajectorySight.update(time, this.fighters, this.arena);
    this.updateScrollingCamera(safeDt);
  }

  private runFixedSimulationStep(
    time: number,
    stepMs: number,
    humanInputs: Map<number, PlayerInputState>
  ): void {
    for (const f of this.fighters) {
      if (f.alive) f.capturePrevPose();
    }

    this.arena.update(time, stepMs);

    if (!this.roundEnding) {
      this.weaponDropTimerMs -= stepMs;
      if (this.weaponDropTimerMs <= 0) {
        this.weaponDropTimerMs = 10500;
        if (this.weapons.pickups.length < 3) {
          const rx = Phaser.Math.Clamp(
            this.camFocusX + Phaser.Math.Between(-420, 420),
            340,
            2260
          );
          this.weapons.spawnSkyDrop(rx, this.arena.enclosed ? 165 : 20);
        }
      }

      // Only tick manually/scripted active physics events — no random unprompted piano-rain chaos!
      if (this.activeEvent) {
        this.eventRemainingMs -= stepMs;
        if (this.activeEvent.id === 'piano_rain') {
          this.pianoRainTickMs -= stepMs;
          if (this.pianoRainTickMs <= 0) {
            this.pianoRainTickMs = 1450;
            const px = Phaser.Math.Clamp(
              this.camFocusX + Phaser.Math.Between(-500, 500),
              280,
              2320
            );
            this.weapons.summonSkyPiano(px, null);
          }
        }
        if (this.eventRemainingMs <= 0) {
          this.endPhysicsEvent();
        }
      }
    }

    const manaMult = this.activeEvent?.id === 'giant_overdrive' ? 2.5 : 1.0;
    const windX =
      this.activeEvent?.id === 'wind_storm' ? 0.0019 * this.windDir : 0;
    this.arena.parallaxRig.setWind(windX * 500);

    // Boss Citadel Tactical Mechanic: Shattering side Reactor Pylons weakens Emperor Octa's armor!
    let brokenPylons = 0;
    const pylons = this.arena.reactorPylons;
    for (let pi = 0; pi < pylons.length; pi++) {
      if (pylons[pi].destroyed) brokenPylons++;
    }

    const fCount = this.fighters.length;
    for (let fi = 0; fi < fCount; fi++) {
      const f = this.fighters[fi];
      if (!f || !f.alive) continue;

      if (f.isBoss && brokenPylons > 0 && f.overdriveMs <= 0) {
        // Subtle crackling feedback when Pylons are down
        f.stamina = Math.min(f.stamina, f.maxStamina * (1 - brokenPylons * 0.22));
      }

      f.inRestZone = false;
      for (const rz of this.arena.restZones) {
        if (
          Math.abs(f.x - rz.x) <= rz.w / 2 &&
          Math.abs(f.y - rz.y) <= rz.h / 2 &&
          rz.charge > 4
        ) {
          f.inRestZone = true;
          if (rz.healsHp && f.hp < f.maxHp) {
            const healAmt = 10.5 * (stepMs / 1000);
            f.hp = Math.min(f.maxHp, f.hp + healAmt);
            rz.charge = Math.max(0, rz.charge - healAmt * 2.1);
          }
          break;
        }
      }

      // Ocean Hydrodynamic Buoyancy OR Non-Newtonian Viscous Bio-Slime Vat Physics!
      const surfY = this.arena.getWaterSurfaceY(f.x, time);
      if (surfY !== null) {
        const subDepth = f.y + (f.isBoss ? 58 : 28) - surfY;
        if (subDepth > 0) {
          const isSlime = this.arena.isNonNewtonianSlime;
          // Non-Newtonian Bio-Slime: high-speed impact (Meteor Slam / spike!) rebounds elastically sky-high!
          if (isSlime && !f.inWater && (f.body.velocity.y > 13.5 || f.meteorSlamming)) {
            f.meteorSlamming = false;
            const bounceVy = -Math.min(23.5, Math.max(16.5, f.body.velocity.y * 1.12));
            this.matter.body.setVelocity(f.body, {
              x: f.body.velocity.x * 1.05,
              y: bounceVy,
            });
            f.rig.triggerSquash(1.38, 0.66, 200);
            this.juice.liquidSplashPlume(f.x, surfY, 'slime');
            this.juice.comicPopup(f.x, surfY - 26, 'SLIME BOUNCE!!', '#2ed573', 21);
            sound.playJump();
            f.inWater = false;
          } else {
            if (!f.inWater && f.body.velocity.y > 3.2) {
              this.juice.liquidSplashPlume(
                f.x,
                surfY,
                isSlime ? 'slime' : 'ocean'
              );
              if (f.isHuman) {
                this.juice.comicPopup(
                  f.x,
                  surfY - 18,
                  isSlime ? 'GOO VAT!' : 'SPLASH!',
                  isSlime ? '#2ed573' : '#74f2ff',
                  18
                );
              }
            }
            f.inWater = true;
            const subFrac = Phaser.Math.Clamp(subDepth / 62, 0, 1.15);
            const densityMult = Phaser.Math.Clamp(3.8 / f.spec.mass, 0.65, 1.38);
            this.matter.body.applyForce(f.body, f.body.position, {
              x: Math.cos(f.x * 0.0095 + time * 0.0032) * 0.00018 * f.body.mass,
              y: -subFrac * (isSlime ? 0.00195 : 0.00168) * densityMult * f.body.mass,
            });
            if (f.body.velocity.y > 1.8) {
              this.matter.body.setVelocity(f.body, {
                x: f.body.velocity.x * (isSlime ? 0.86 : 0.92),
                y: f.body.velocity.y * (isSlime ? 0.78 : 0.84),
              });
            }
          }
        } else {
          f.inWater = false;
        }
      } else {
        f.inWater = false;
      }

      // Environmental Surface Scars: Ice Skating, Ember Scorch & Electrified Floor!
      const surf = this.arena.getSurfaceAt(f.x, f.y + (f.isBoss ? 56 : 30));
      f.onIceSurface = surf === 'ice';
      const prevSurfCd = Math.max(
        0,
        (this.surfaceTickCooldown.get(f.slot) ?? 0) - stepMs
      );
      this.surfaceTickCooldown.set(f.slot, prevSurfCd);
      if (
        (surf === 'fire' || surf === 'shock') &&
        prevSurfCd <= 0 &&
        f.isGrounded() &&
        f.dashInvulnMs <= 0
      ) {
        this.surfaceTickCooldown.set(f.slot, 740);
        const diedSurf = f.takeHit({
          damage: surf === 'fire' ? 8 : 9,
          knockX: 0,
          knockY: surf === 'shock' ? -7.5 : -4.5,
          bypassShield: true,
          comicWord: surf === 'fire' ? 'SINGED!' : 'ZAPPED!',
          sourceLabel: surf === 'fire' ? 'SCORCHED FLOOR' : 'SHOCKED FLOOR',
          sourceIconKey:
            surf === 'fire' ? 'ui_ico_hazard_fire' : 'ui_ico_hazard_shock',
          hitPointX: f.x,
          hitPointY: f.y + 24,
        });
        if (diedSurf) {
          this.handleElimination(
            f,
            null,
            surf === 'fire' ? 'ROASTED!!' : 'FRIED!!'
          );
          continue;
        }
      }

      // Stage Tactical Flow Forces (Lava Thermal Updrafts, Ocean Geysers & Sakura Wind Slipstreams!)
      const flow = this.arena.getFlowForceAt(f.x, f.y, time);
      if ((flow.fx !== 0 || flow.fy !== 0) && !f.meteorSlamming && !f.isGrounded()) {
        const aeroMult =
          f.loadout.shape === 'crescent' || f.loadout.shape === 'ghost'
            ? 1.75
            : 1.05;
        this.matter.body.applyForce(f.body, f.body.position, {
          x: flow.fx * aeroMult * f.body.mass,
          y: flow.fy * aeroMult * f.body.mass,
        });
      }

      let stepInput: PlayerInputState;
      if (f.isHuman) {
        const base =
          humanInputs.get(f.slot) ??
          this.inputMgr.readPlayerInput(
            Math.min(3, Math.max(0, f.slot)) as 0 | 1 | 2 | 3,
            this.matchConfig.humanCount === 1
          );
        const buf = this.bufferedPresses.get(f.slot);
        stepInput = {
          ...base,
          jumpPressed: Boolean(buf?.jump),
          airJumpAllowed: Boolean(buf?.airJump),
          attackPressed: Boolean(buf?.attack),
          dashPressed: Boolean(buf?.dash),
          throwPressed: Boolean(buf?.throwW),
          shieldPressed: Boolean(buf?.shield),
        };
        if (buf) {
          buf.jump = false;
          buf.airJump = false;
          buf.attack = false;
          buf.dash = false;
          buf.throwW = false;
          buf.shield = false;
        }
      } else {
        stepInput = this.ai.computeInput(
          f,
          stepMs,
          this.fighters,
          this.arena,
          this.weapons,
          {
            onBossSummonMinions: (boss) => this.summonBossMinions(boss),
            onBossSpecial: (boss, enemies) =>
              this.triggerBossSpecial(boss, enemies),
          }
        );
      }

      f.update(stepMs, stepInput, {
        manaRateMult: manaMult,
        windForceX: windX,
        supportQuery: this.arena.querySupportAt,
        onAttack: (who) =>
          this.weapons.performAttack(
            who,
            this.fighters,
            this.arena,
            (victim, atk, word) => this.handleElimination(victim, atk, word)
          ),
        onThrowWeapon: (who) => this.weapons.throwWeapon(who, this.arena),
        onMeteorLand: (who) => this.handleMeteorLand(who),
      });

      if (stepInput.dashPressed && f.dashInvulnMs > 0) {
        this.arena.parallaxRig.disturbAt(f.x, f.y, f.body.velocity.x);
        // Neon Glass Skyway Hydroplane Strips (#153): +28% dash speed on outer rain-slick sky-decks!
        if (
          this.arena.meta.id === 'glass_bridge' &&
          (f.x < 940 || f.x > 1660) &&
          Math.abs(f.y - 620) < 95
        ) {
          this.matter.body.setVelocity(f.body, {
            x: Phaser.Math.Clamp(f.body.velocity.x * 1.28, -32, 32),
            y: f.body.velocity.y,
          });
          this.juice.impactBurst(f.x, f.y + 22, 0x00f5d4, 6);
        }
      }

      // Sakura Wind-Citadel Pink Cloud Cushion Banks (#157): one upward cloud-puff save on outer flanks!
      if (
        this.arena.meta.id === 'sky_shrine' &&
        f.alive &&
        !this.cloudSaveUsed.has(f.slot) &&
        f.y > 700 &&
        f.body.velocity.y > 2.5 &&
        (f.x < 480 || f.x > 2120)
      ) {
        this.cloudSaveUsed.add(f.slot);
        this.matter.body.setVelocity(f.body, {
          x: f.body.velocity.x * 0.72 + (f.x < 1300 ? 4.5 : -4.5),
          y: -20.5,
        });
        f.rig.triggerSquash(1.32, 0.72, 180);
        this.juice.impactBurst(f.x, f.y + 18, 0xff9ff3, 10);
        this.juice.comicPopup(f.x, f.y - 28, 'CLOUD CUSHION SAVE!', '#ff9ff3', 20);
        sound.playJump();
      }

      if (f.isBoss && f.alive && f.y < 165) {
        this.matter.body.setPosition(f.body, { x: f.x, y: 165 });
        if (f.body.velocity.y < 0) {
          this.matter.body.setVelocity(f.body, {
            x: f.body.velocity.x,
            y: 1.5,
          });
        }
      }

      if (
        (this.arena.hazardY !== null && f.y > this.arena.hazardY) ||
        f.x < this.arena.bounds.minX - 180 ||
        f.x > this.arena.bounds.maxX + 180 ||
        f.y > this.arena.bounds.maxY + 140
      ) {
        const isLava = this.arena.hazardType === 'lava';
        const isOcean = this.arena.hazardType === 'ocean';
        if (this.arena.hazardY !== null && f.y > this.arena.hazardY) {
          this.juice.liquidSplashPlume(
            f.x,
            this.arena.hazardY - 12,
            this.arena.isNonNewtonianSlime
              ? 'slime'
              : isLava
              ? 'magma'
              : 'ocean'
          );
        }
        const word = this.arena.isNonNewtonianSlime
          ? 'DISSOLVED!!'
          : isLava
          ? 'SIZZLED!!'
          : isOcean
          ? 'SPLASHED!!'
          : 'RING OUT!!';
        if (f.isHuman) {
          this.recordDamageCause(
            {
              id: Math.floor(Math.random() * 1e9),
              victimSlot: f.slot,
              amount: Math.max(1, Math.round(f.hp)),
              sourceLabel: this.arena.isNonNewtonianSlime
                ? 'BIO-SLIME VAT'
                : isLava
                ? 'MOLTEN LAVA PIT'
                : isOcean
                ? 'ABYSSAL OCEAN'
                : 'STAGE RING-OUT',
              attackerName: 'STAGE',
              iconKey: isLava ? 'ui_ico_hazard_fire' : 'ui_ico_hazard_tnt',
              accentHex: this.arena.isNonNewtonianSlime ? 0x2ed573 : 0xff4757,
              isKo: true,
            },
            true
          );
        }
        this.handleElimination(f, null, word);
      }
    }

    // Low-skimming projectile wake sparks/droplets over fluid surfaces (#197)
    const fluidSurfY =
      this.arena.waterLevelY ??
      (this.arena.hazardType === 'lava' || this.arena.hazardType === 'ocean'
        ? this.arena.hazardY
        : null);
    if (this.skimSparkCdMs > 0) {
      this.skimSparkCdMs = Math.max(0, this.skimSparkCdMs - stepMs);
    } else if (fluidSurfY !== null && this.weapons.projectiles.length > 0) {
      for (let pi = 0; pi < this.weapons.projectiles.length; pi++) {
        const pr = this.weapons.projectiles[pi];
        if (
          pr.y >= fluidSurfY - 30 &&
          pr.y <= fluidSurfY + 8 &&
          Math.hypot(pr.vx, pr.vy) > 420
        ) {
          this.skimSparkCdMs = 55;
          const wakeCol = this.arena.isNonNewtonianSlime
            ? 0x2ed573
            : this.arena.hazardType === 'lava'
              ? 0xff9f43
              : 0x74f2ff;
          this.juice.impactBurst(pr.x, fluidSurfY - 4, wakeCol, 4);
          this.arena.parallaxRig.disturbAt(pr.x, fluidSurfY, pr.vx * 0.03);
          break;
        }
      }
    }

    this.weapons.update(
      time,
      stepMs,
      this.fighters,
      this.arena,
      (victim, atk, word) => this.handleElimination(victim, atk, word)
    );

    // Fixed 90Hz deterministic Matter.js step!
    this.matter.world.step(stepMs);
  }

  private computeBaseZoom(): number {
    const vw = this.scale.width || 1280;
    const vh = this.scale.height || 720;
    // Panoramic 1080p grand-arena framing: wider horizon view while keeping fighters crisp & readable!
    const fitScale = Math.min(vw / 1420, vh / 800);
    return Phaser.Math.Clamp(fitScale, 0.62, 1.56);
  }

  private updateScrollingCamera(dt = 16.6667): void {
    const cam = this.cameras.main;
    if (!this.roundEnding) {
      const baseZoom = this.computeBaseZoom();
      let trackedCount = 0;
      let aliveHumanCount = 0;
      let soleHuman: Fighter | null = null;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let humanMinX = Infinity;
      let humanMaxX = -Infinity;
      let humanMinY = Infinity;
      let humanMaxY = -Infinity;

      for (let i = 0; i < this.fighters.length; i++) {
        const f = this.fighters[i];
        if (!f.alive || f.isMinion) continue;
        trackedCount++;
        const rx = f.rig.root.x;
        const ry = f.rig.root.y;
        if (f.isHuman) {
          aliveHumanCount++;
          soleHuman = f;
          if (rx < humanMinX) humanMinX = rx;
          if (rx > humanMaxX) humanMaxX = rx;
          if (ry - 45 < humanMinY) humanMinY = ry - 45;
          if (ry + 45 > humanMaxY) humanMaxY = ry + 45;
        }
        if (rx < minX) minX = rx;
        if (rx > maxX) maxX = rx;
        if (ry - 45 < minY) minY = ry - 45;
        if (ry + 45 > maxY) maxY = ry + 45;
      }

      if (trackedCount > 0) {
        minY = Math.min(minY, 305);
        maxY = Math.max(maxY, 748);

        const isGrandArena =
          this.matchConfig.mode === 'boss_raid' ||
          this.matchConfig.totalFighters >= 3 ||
          aliveHumanCount >= 2;
        const effectiveSpanX =
          aliveHumanCount >= 2
            ? Math.max(maxX - minX, humanMaxX - humanMinX + 420)
            : maxX - minX;
        const spanX = Math.max(1180, effectiveSpanX + (isGrandArena ? 640 : 540));
        const spanY = Math.max(660, maxY - minY + 300);
        const minZoomMult = aliveHumanCount >= 2 ? 0.44 : isGrandArena ? 0.48 : 0.58;
        const targetZoom = Phaser.Math.Clamp(
          Math.min(this.scale.width / spanX, this.scale.height / spanY),
          baseZoom * minZoomMult,
          baseZoom * 1.0
        );

        let midX = (minX + maxX) * 0.5;
        let midY = (minY + maxY) * 0.5 - 12;
        if (aliveHumanCount >= 2) {
          // Keep 2+ human couch/dual-keyboard players centered inside camera bounds!
          midX = Phaser.Math.Linear(midX, (humanMinX + humanMaxX) * 0.5, 0.65);
          midY = Phaser.Math.Linear(midY, (humanMinY + humanMaxY) * 0.5 - 14, 0.45);
        } else if (aliveHumanCount === 1 && soleHuman) {
          midX = Phaser.Math.Linear(
            midX,
            soleHuman.rig.root.x + soleHuman.body.velocity.x * 4.2,
            0.22
          );
          midY = Phaser.Math.Linear(midY, soleHuman.rig.root.y - 16, 0.16);
        }

        const halfW = (this.scale.width * 0.5) / targetZoom;
        const halfH = (this.scale.height * 0.5) / targetZoom;
        const clampMinX = this.arena.bounds.minX + Math.min(360, halfW * 0.5);
        const clampMaxX = this.arena.bounds.maxX - Math.min(360, halfW * 0.5);
        if (clampMinX <= clampMaxX) {
          midX = Phaser.Math.Clamp(midX, clampMinX, clampMaxX);
        }
        midY = Phaser.Math.Clamp(
          midY,
          this.arena.bounds.minY + Math.min(260, halfH * 0.45),
          (this.arena.hazardY ?? this.arena.bounds.maxY) - 110
        );

        // Exponential time-step-independent camera damping (silky at 60Hz, 120Hz & 144Hz!)
        const panAlphaX = 1 - Math.exp(-dt * 0.0095);
        const panAlphaY = 1 - Math.exp(-dt * 0.0082);
        const zoomAlpha = 1 - Math.exp(-dt * 0.0062);

        this.camFocusX = Phaser.Math.Linear(this.camFocusX, midX, panAlphaX);
        this.camFocusY = Phaser.Math.Linear(this.camFocusY, midY, panAlphaY);
        this.camZoom = Phaser.Math.Linear(this.camZoom, targetZoom, zoomAlpha);
      }
    }

    cam.setZoom(this.camZoom);
    cam.centerOn(this.camFocusX, this.camFocusY);
    this.arena.cullToCamera(cam.worldView, 220);
    this.arena.parallaxRig.update(cam, this.time.now, dt);
  }
}
