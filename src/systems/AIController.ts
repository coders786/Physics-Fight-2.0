import { Fighter } from '../entities/Fighter';
import { PlayerInputState, WeaponId } from '../types';
import { BuiltArena } from './ArenaBuilder';
import { WeaponSystem } from './WeaponSystem';

export class AIController {
  private bossSummonTimerMs = 4500;
  private bossSpecialTimerMs = 2900;
  private decisionJitter = new Map<number, number>();

  reset(): void {
    this.bossSummonTimerMs = 4200;
    this.bossSpecialTimerMs = 2800;
    this.decisionJitter.clear();
  }

  computeInput(
    me: Fighter,
    dt: number,
    fighters: Fighter[],
    arena: BuiltArena,
    weapons: WeaponSystem,
    callbacks?: {
      onBossSummonMinions?: (boss: Fighter) => void;
      onBossSpecial?: (boss: Fighter, enemies: Fighter[]) => void;
    }
  ): PlayerInputState {
    const empty: PlayerInputState = {
      moveX: 0,
      moveY: 0,
      aimX: me.aimX,
      aimY: me.aimY,
      jumpPressed: false,
      crouchShield: false,
      attackPressed: false,
      attackHeld: false,
      dashPressed: false,
      throwPressed: false,
    };
    if (!me.alive) return empty;

    const enemies: Fighter[] = [];
    for (let i = 0; i < fighters.length; i++) {
      const f = fighters[i];
      if (f.alive && f.team !== me.team) enemies.push(f);
    }
    if (enemies.length === 0) return empty;

    if (me.isBoss) {
      const rageMult = me.hp < me.maxHp * 0.5 ? 1.42 : 1.0;
      this.bossSummonTimerMs -= dt * rageMult;
      this.bossSpecialTimerMs -= dt * rageMult;

      if (this.bossSummonTimerMs <= 0) {
        this.bossSummonTimerMs = 8200;
        callbacks?.onBossSummonMinions?.(me);
      }
      if (this.bossSpecialTimerMs <= 0) {
        this.bossSpecialTimerMs = 3800;
        callbacks?.onBossSpecial?.(me, enemies);
      }
    }

    // 1. Emergency hazard / abyss recovery toward nearest platform!
    if (arena.hazardY !== null && me.y > arena.hazardY - 210) {
      const safeCenter = 1300;
      const dirToCenter = Math.sign(safeCenter - me.x) || 1;
      return {
        moveX: dirToCenter,
        moveY: -1,
        aimX: dirToCenter,
        aimY: -0.8,
        jumpPressed: me.body.velocity.y > -2.5,
        crouchShield: false,
        attackPressed: false,
        attackHeld: false,
        dashPressed: me.y > arena.hazardY - 145 && me.stamina >= 24,
        throwPressed: false,
      };
    }

    // 2. Find nearest enemy (VALKYRIE 'heart' biases toward low-HP targets for +24 KO SIPHON!)
    const myShape = me.loadout.shape;
    let targetEnemy = enemies[0];
    let bestScore = Infinity;
    for (const e of enemies) {
      const lowHpBias =
        myShape === 'heart' && e.hp / e.maxHp < 0.45 ? 0.62 : 1.0;
      const d =
        Math.hypot(e.x - me.x, e.y - me.y) *
        (e.isHuman ? 0.85 : 1.0) *
        lowHpBias;
      if (d < bestScore) {
        bestScore = d;
        targetEnemy = e;
      }
    }

    let goalX = targetEnemy.x;
    let goalY = targetEnemy.y;

    // Actively grab nearby weapons when unarmed!
    if (!me.weaponId && !me.isBoss && !me.isMinion && weapons.pickups.length > 0) {
      let nearestPodDist = 680;
      for (const pk of weapons.pickups) {
        if (pk.thrownHotMs > 0) continue;
        const d = Math.hypot(
          pk.body.position.x - me.x,
          pk.body.position.y - me.y
        );
        if (d < nearestPodDist) {
          nearestPodDist = d;
          goalX = pk.body.position.x;
          goalY = pk.body.position.y;
        }
      }
    }

    if (!me.isBoss && !me.isMinion && me.hp < me.maxHp * 0.25) {
      let bestHealDist = Infinity;
      for (const z of arena.restZones) {
        if (!z.healsHp) continue;
        const d = Math.hypot(z.x - me.x, z.y - me.y);
        if (d < bestHealDist) {
          bestHealDist = d;
          goalX = z.x;
          goalY = z.y;
        }
      }
    }

    const dx = targetEnemy.x - me.x;
    const dy = targetEnemy.y - me.y;
    const dist = Math.hypot(dx, dy) || 1;

    const aimX = dx / dist;
    const aimY = (dy - 10) / dist;

    const rangedWeapons: WeaponId[] = [
      'shotgun',
      'laser',
      'portal',
      'piano',
      'banana',
      'blackhole',
      'shuriken',
      'grapple',
      'magnet',
      'ice_ray',
      'tesla',
      'buzzsaw',
      'rocket',
      'flamethrower',
      'gravity_bomb',
      'boomerang_blade',
      'cryo_bomb',
      'shock_cannon',
      'spring_boxing',
      'meteor_staff',
      'homing_pod',
      'smart_rifle',
      'minigun',
      'katana_gun',
    ];
    const isRanged = me.weaponId ? rangedWeapons.includes(me.weaponId) : false;
    const desiredDist = isRanged
      ? myShape === 'crystal'
        ? 345
        : 280
      : me.isBoss
      ? 120
      : 62;

    let moveX = 0;
    const toGoalX = goalX - me.x;
    if (goalX !== targetEnemy.x) {
      moveX = Math.abs(toGoalX) > 22 ? Math.sign(toGoalX) : 0;
    } else if (dist > desiredDist + 24) {
      moveX = Math.sign(dx);
    } else if (isRanged && dist < 135) {
      moveX = -Math.sign(dx);
    }

    if (!arena.enclosed) {
      if (me.x < 210 && moveX < 0) moveX = 1;
      if (me.x > 2390 && moveX > 0) moveX = -1;
    }

    const prevCooldown = this.decisionJitter.get(me.slot) ?? 0;
    const nextCd = prevCooldown - dt;
    let jumpPressed = false;
    let attackPressed = false;
    let dashPressed = false;
    let crouchShield = false;
    let throwPressed = false;
    let moveY = 0;

    const isSlamArchetype = myShape === 'anvil' || myShape === 'square';
    const isParryArchetype = myShape === 'cross' || myShape === 'octagon';
    const isRamArchetype =
      myShape === 'triangle' ||
      myShape === 'shuriken_body' ||
      myShape === 'lightning';

    // Jump up to higher platforms, leap gaps, or hop for Heavy Forge/Meteor Slam!
    if (goalY < me.y - 62 && Math.random() < 0.14) {
      jumpPressed = true;
    } else if (Math.abs(toGoalX) > 260 && me.isGrounded() && Math.random() < 0.05) {
      jumpPressed = true;
    } else if (
      isSlamArchetype &&
      dist < 130 &&
      me.isGrounded() &&
      me.stamina > 42 &&
      Math.random() < 0.07
    ) {
      jumpPressed = true;
    }

    // BOOMER ('crescent') Aero Glide when falling in midair!
    if (
      myShape === 'crescent' &&
      !me.isGrounded() &&
      me.body.velocity.y > 3.2 &&
      Math.abs(toGoalX) > 95
    ) {
      moveY = -0.9;
    }

    // IRONCLAD ('anvil') & BLOCKY ('square') aerial FORGE SLAM / METEOR SLAM!
    if (
      !me.isBoss &&
      isSlamArchetype &&
      !me.isGrounded() &&
      me.y < targetEnemy.y - 64 &&
      Math.abs(dx) < 118 &&
      me.stamina >= 24 &&
      Math.random() < 0.25
    ) {
      moveY = 1;
      attackPressed = true;
    }

    const parryChance = isParryArchetype ? 0.42 : 0.22;
    if (
      !me.isBoss &&
      dist < 122 &&
      (targetEnemy.attackCooldownMs > 110 || targetEnemy.dashInvulnMs > 0) &&
      me.stamina > 38 &&
      Math.random() < parryChance
    ) {
      crouchShield = true;
      moveY = 1;
    }

    if (nextCd <= 0) {
      this.decisionJitter.set(me.slot, 125 + Math.random() * 165);
      const attackRange = isRanged ? 740 : me.isBoss ? 165 : 112;
      if (dist <= attackRange && !crouchShield) {
        attackPressed = true;
      }
      if (
        isRamArchetype &&
        dist > 85 &&
        dist < 260 &&
        me.stamina > 36 &&
        Math.random() < 0.48
      ) {
        dashPressed = true;
      } else if (dist > 220 && dist < 560 && me.stamina > 45 && Math.random() < 0.3) {
        dashPressed = true;
      }
      if (
        me.weaponId &&
        me.weaponCharge < 18 &&
        dist < 420 &&
        Math.random() < 0.38
      ) {
        throwPressed = true;
      }
    } else {
      this.decisionJitter.set(me.slot, nextCd);
    }

    return {
      moveX,
      moveY,
      aimX,
      aimY,
      jumpPressed,
      crouchShield,
      attackPressed,
      attackHeld:
        attackPressed &&
        (me.weaponId === 'laser' ||
          me.weaponId === 'staff' ||
          me.weaponId === 'ice_ray' ||
          me.weaponId === 'tesla'),
      dashPressed,
      throwPressed,
    };
  }
}
