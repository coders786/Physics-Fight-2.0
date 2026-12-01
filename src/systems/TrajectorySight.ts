import Phaser from 'phaser';
import { WEAPONS } from '../data/catalog';
import { Fighter } from '../entities/Fighter';
import { HD_SCALE } from '../gfx/ProceduralTextures';
import { BuiltArena } from './ArenaBuilder';
import { WeaponSystem } from './WeaponSystem';

const NUM_BEADS = 12;

interface PlayerSightPool {
  primaryShadowBeam: Phaser.GameObjects.Image;
  primaryBeam: Phaser.GameObjects.Image;
  secondaryShadowBeam: Phaser.GameObjects.Image;
  secondaryBeam: Phaser.GameObjects.Image;
  verticalDropBeam: Phaser.GameObjects.Image;
  beads: Phaser.GameObjects.Image[];
  bounceRing: Phaser.GameObjects.Image;
  pianoTarget: Phaser.GameObjects.Image;
  lockDiamond: Phaser.GameObjects.Image;
  reticle: Phaser.GameObjects.Image;
  reloadBg: Phaser.GameObjects.Image;
  reloadFill: Phaser.GameObjects.Image;
  statusLabel: Phaser.GameObjects.Text;
  lastStatusStr: string;
}

/**
 * Zero-Batch-Break High-Contrast Tactical Sightline & Reticle System.
 * - Uses 100% SHARED_ATLAS `Image` quads (`ui_bar_white`, `ui_aim_reticle`, `ui_aim_dot`) — ZERO `Rectangle` WebGL pipeline flushes!
 * - Dual-layer dark-backed laser sightline so you NEVER lose track of your aim on any stage background.
 * - Zero per-degree `setText()` WebGL texture uploads!
 */
export class TrajectorySight {
  private scene: Phaser.Scene;
  private pools: PlayerSightPool[] = [];

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    for (let i = 0; i < 4; i++) {
      this.pools.push(this.createPool());
    }
  }

  private createPool(): PlayerSightPool {
    const primaryShadowBeam = this.scene.add
      .image(0, 0, 'ui_bar_dark')
      .setOrigin(0, 0.5)
      .setAlpha(0.76)
      .setDepth(23.8)
      .setVisible(false);

    const primaryBeam = this.scene.add
      .image(0, 0, 'ui_bar_cyan')
      .setOrigin(0, 0.5)
      .setAlpha(0.92)
      .setDepth(24)
      .setVisible(false);

    const secondaryShadowBeam = this.scene.add
      .image(0, 0, 'ui_bar_dark')
      .setOrigin(0, 0.5)
      .setAlpha(0.62)
      .setDepth(23.8)
      .setVisible(false);

    const secondaryBeam = this.scene.add
      .image(0, 0, 'ui_bar_gold')
      .setOrigin(0, 0.5)
      .setAlpha(0.8)
      .setDepth(24)
      .setVisible(false);

    const verticalDropBeam = this.scene.add
      .image(0, 0, 'ui_bar_gold')
      .setOrigin(0.5, 1)
      .setAlpha(0.36)
      .setDepth(23.5)
      .setVisible(false);

    const beads: Phaser.GameObjects.Image[] = [];
    for (let b = 0; b < NUM_BEADS; b++) {
      beads.push(
        this.scene.add
          .image(0, 0, 'ui_aim_dot')
          .setScale(HD_SCALE)
          .setDepth(25)
          .setVisible(false)
      );
    }

    const bounceRing = this.scene.add
      .image(0, 0, 'ui_bounce_ring')
      .setScale(HD_SCALE * 0.96)
      .setDepth(26)
      .setVisible(false);

    const pianoTarget = this.scene.add
      .image(0, 0, 'ui_piano_target')
      .setScale(HD_SCALE * 1.08)
      .setDepth(26)
      .setVisible(false);

    const lockDiamond = this.scene.add
      .image(
        0,
        0,
        this.scene.textures.exists('ui_lock_diamond')
          ? 'ui_lock_diamond'
          : 'ui_piano_target'
      )
      .setScale(HD_SCALE * 1.15)
      .setDepth(38.5)
      .setVisible(false);

    const reticle = this.scene.add
      .image(0, 0, 'ui_aim_reticle')
      .setScale(HD_SCALE * 1.08)
      .setDepth(39)
      .setVisible(false);

    const reloadBg = this.scene.add
      .image(0, 0, 'ui_bar_dark')
      .setAlpha(0.92)
      .setDisplaySize(34, 5.5)
      .setDepth(39.5)
      .setVisible(false);

    const reloadFill = this.scene.add
      .image(0, 0, 'ui_bar_cyan')
      .setOrigin(0, 0.5)
      .setTint(0x00f5d4)
      .setAlpha(0.98)
      .setDisplaySize(30, 3.2)
      .setDepth(39.6)
      .setVisible(false);

    const statusLabel = this.scene.add
      .text(0, 0, '', {
        fontFamily: '"Trebuchet MS", "Segoe UI", sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#050712',
        strokeThickness: 3.5,
        resolution: 2,
      })
      .setOrigin(0.5)
      .setDepth(40)
      .setVisible(false);

    return {
      primaryShadowBeam,
      primaryBeam,
      secondaryShadowBeam,
      secondaryBeam,
      verticalDropBeam,
      beads,
      bounceRing,
      pianoTarget,
      lockDiamond,
      reticle,
      reloadBg,
      reloadFill,
      statusLabel,
      lastStatusStr: '',
    };
  }

  private hidePool(pool: PlayerSightPool): void {
    pool.primaryShadowBeam.setVisible(false);
    pool.primaryBeam.setVisible(false);
    pool.secondaryShadowBeam.setVisible(false);
    pool.secondaryBeam.setVisible(false);
    pool.verticalDropBeam.setVisible(false);
    for (let i = 0; i < pool.beads.length; i++) pool.beads[i].setVisible(false);
    pool.bounceRing.setVisible(false);
    pool.pianoTarget.setVisible(false);
    pool.lockDiamond.setVisible(false);
    pool.reticle.setVisible(false);
    pool.reloadBg.setVisible(false);
    pool.reloadFill.setVisible(false);
    pool.statusLabel.setVisible(false);
  }

  private drawContrastBeam(
    shadow: Phaser.GameObjects.Image,
    core: Phaser.GameObjects.Image,
    x: number,
    y: number,
    len: number,
    ang: number,
    tint: number,
    coreWidth = 3.0,
    alpha = 0.88
  ): void {
    const safeLen = Math.max(4, len);
    shadow
      .setVisible(true)
      .setPosition(x, y)
      .setDisplaySize(safeLen, coreWidth + 3.2)
      .setRotation(ang)
      .setAlpha(alpha * 0.76);
    const coreTex =
      tint === 0xff4757
        ? 'ui_bar_red'
        : tint === 0xffd32a
        ? 'ui_bar_gold'
        : 'ui_bar_cyan';
    if (core.texture.key !== coreTex) core.setTexture(coreTex);
    core
      .setVisible(true)
      .setPosition(x, y)
      .setDisplaySize(safeLen, coreWidth)
      .setRotation(ang)
      .setTint(tint)
      .setAlpha(alpha);
  }

  private isSolidTerrainAt(
    arena: BuiltArena,
    x: number,
    y: number,
    ignoreCrates = false
  ): boolean {
    if (arena.isSolidAt(x, y, ignoreCrates)) return true;
    for (let i = 0; i < arena.pendulums.length; i++) {
      const pb = arena.pendulums[i].ballBody.position;
      if (Math.hypot(x - pb.x, y - pb.y) <= 34) return true;
    }
    return false;
  }

  private computeNormalAt(
    arena: BuiltArena,
    hitX: number,
    hitY: number,
    vx: number,
    vy: number,
    ignoreCrates = false
  ): { nx: number; ny: number } {
    const probe = 10;
    const solidL = this.isSolidTerrainAt(arena, hitX - probe, hitY, ignoreCrates);
    const solidR = this.isSolidTerrainAt(arena, hitX + probe, hitY, ignoreCrates);
    const solidU = this.isSolidTerrainAt(arena, hitX, hitY - probe, ignoreCrates);
    const solidD = this.isSolidTerrainAt(arena, hitX, hitY + probe, ignoreCrates);

    const nx = (solidL ? 1 : 0) - (solidR ? 1 : 0);
    const ny = (solidU ? 1 : 0) - (solidD ? 1 : 0);
    const len = Math.hypot(nx, ny);
    if (len > 0.01) {
      return { nx: nx / len, ny: ny / len };
    }
    const vLen = Math.hypot(vx, vy) || 1;
    return { nx: -vx / vLen, ny: -vy / vLen };
  }

  private raycastSegment(
    arena: BuiltArena,
    fighters: Fighter[],
    owner: Fighter,
    startX: number,
    startY: number,
    dirX: number,
    dirY: number,
    maxDist: number,
    ignoreCrates = false
  ): {
    endX: number;
    endY: number;
    dist: number;
    hitTerrain: boolean;
    hitEnemy: Fighter | null;
  } {
    // Check closest enemy cylinder intersection along ray first!
    let closestEnemyDist = maxDist + 1;
    let closestEnemy: Fighter | null = null;
    for (let i = 0; i < fighters.length; i++) {
      const e = fighters[i];
      if (!e.alive || e === owner || e.team === owner.team) continue;
      const toX = e.x - startX;
      const toY = e.y - startY;
      const proj = toX * dirX + toY * dirY;
      const hitR = e.isBoss ? 64 : 31;
      if (proj > 8 && proj < closestEnemyDist) {
        const perpSq = toX * toX + toY * toY - proj * proj;
        if (perpSq <= hitR * hitR) {
          const entry = Math.max(8, proj - Math.sqrt(Math.max(0, hitR * hitR - perpSq)));
          if (entry < closestEnemyDist) {
            closestEnemyDist = entry;
            closestEnemy = e;
          }
        }
      }
    }

    const step = 16;
    let dist = 0;
    while (dist < maxDist) {
      dist = Math.min(maxDist, dist + step);
      if (closestEnemy && dist >= closestEnemyDist) {
        return {
          endX: startX + dirX * closestEnemyDist,
          endY: startY + dirY * closestEnemyDist,
          dist: closestEnemyDist,
          hitTerrain: false,
          hitEnemy: closestEnemy,
        };
      }
      const px = startX + dirX * dist;
      const py = startY + dirY * dist;
      if (this.isSolidTerrainAt(arena, px, py, ignoreCrates)) {
        let lo = dist - step;
        let hi = dist;
        for (let r = 0; r < 3; r++) {
          const mid = (lo + hi) * 0.5;
          if (
            this.isSolidTerrainAt(
              arena,
              startX + dirX * mid,
              startY + dirY * mid,
              ignoreCrates
            )
          ) {
            hi = mid;
          } else {
            lo = mid;
          }
        }
        if (closestEnemy && closestEnemyDist <= lo) {
          return {
            endX: startX + dirX * closestEnemyDist,
            endY: startY + dirY * closestEnemyDist,
            dist: closestEnemyDist,
            hitTerrain: false,
            hitEnemy: closestEnemy,
          };
        }
        return {
          endX: startX + dirX * lo,
          endY: startY + dirY * lo,
          dist: lo,
          hitTerrain: true,
          hitEnemy: null,
        };
      }
    }
    return {
      endX: startX + dirX * maxDist,
      endY: startY + dirY * maxDist,
      dist: maxDist,
      hitTerrain: false,
      hitEnemy: null,
    };
  }

  update(time: number, fighters: Fighter[], arena: BuiltArena): void {
    const humans: Fighter[] = [];
    for (let i = 0; i < fighters.length; i++) {
      if (fighters[i].isHuman) humans.push(fighters[i]);
    }

    for (let idx = 0; idx < this.pools.length; idx++) {
      const pool = this.pools[idx];
      const f = humans[idx];
      if (
        !f ||
        !f.alive ||
        f.shieldActive ||
        f.stunMs > 0 ||
        f.frozenMs > 0 ||
        f.slipSpinMs > 0
      ) {
        this.hidePool(pool);
        continue;
      }

      this.hidePool(pool);

      const rawAng = f.aimAngle;
      const rawNx = Math.cos(rawAng);
      const rawNy = Math.sin(rawAng);
      const coneAssist = WeaponSystem.resolveConeAssistedAim(
        f,
        rawNx,
        rawNy,
        fighters,
        arena
      );
      const nx = coneAssist.nx;
      const ny = coneAssist.ny;
      const ang = Math.atan2(ny, nx);
      const wid = f.weaponId;
      const PLAYER_TINTS = [0x00f5d4, 0xffd32a, 0xff6bcb, 0x2ed573];
      const playerSignatureTint = PLAYER_TINTS[idx] ?? 0x00f5d4;
      const weaponTint = wid ? WEAPONS[wid].color : playerSignatureTint;

      const muzzleX = f.x + nx * 42;
      const muzzleY = f.y + ny * 42;
      let reticleX = muzzleX + nx * 185;
      let reticleY = muzzleY + ny * 185;
      let lockedEnemy: Fighter | null = coneAssist.target;

      // ---------------------------------------------------------------------
      // CASE 1: RICOCHET & HITSCAN WEAPONS — Dual-Contrast Laser + 1-Bounce Bank Beam!
      // ---------------------------------------------------------------------
      if (
        wid === 'laser' ||
        wid === 'pistol' ||
        wid === 'buzzsaw' ||
        wid === 'shuriken' ||
        wid === 'ice_ray'
      ) {
        const ignoreCrates = wid === 'buzzsaw';
        const hit1 = this.raycastSegment(
          arena,
          fighters,
          f,
          muzzleX,
          muzzleY,
          nx,
          ny,
          wid === 'pistol' ? 680 : 480,
          ignoreCrates
        );
        lockedEnemy = hit1.hitEnemy ?? lockedEnemy;

        this.drawContrastBeam(
          pool.primaryShadowBeam,
          pool.primaryBeam,
          muzzleX,
          muzzleY,
          hit1.dist,
          ang,
          weaponTint,
          3.0,
          f.aimClutchActive ? 0.95 : 0.84
        );

        if (hit1.hitTerrain) {
          pool.bounceRing
            .setVisible(true)
            .setPosition(hit1.endX, hit1.endY)
            .setTint(weaponTint)
            .setRotation(time * 0.004);

          const norm = this.computeNormalAt(
            arena,
            hit1.endX + nx * 6,
            hit1.endY + ny * 6,
            nx,
            ny,
            ignoreCrates
          );
          const dot = nx * norm.nx + ny * norm.ny;
          let rvx = nx - 2 * dot * norm.nx;
          let rvy = ny - 2 * dot * norm.ny;
          if (wid === 'buzzsaw' && norm.ny < -0.5) {
            rvy *= 0.42;
          }
          const rLen = Math.hypot(rvx, rvy) || 1;
          rvx /= rLen;
          rvy /= rLen;

          const hit2 = this.raycastSegment(
            arena,
            fighters,
            f,
            hit1.endX + norm.nx * 5,
            hit1.endY + norm.ny * 5,
            rvx,
            rvy,
            240,
            ignoreCrates
          );
          if (!lockedEnemy && hit2.hitEnemy) {
            lockedEnemy = hit2.hitEnemy;
          }
          this.drawContrastBeam(
            pool.secondaryShadowBeam,
            pool.secondaryBeam,
            hit1.endX,
            hit1.endY,
            hit2.dist,
            Math.atan2(rvy, rvx),
            wid === 'laser' ? 0xff6bcb : weaponTint,
            2.4,
            0.72
          );

          reticleX =
            hit1.dist > 65 ? muzzleX + nx * Math.min(220, hit1.dist) : hit2.endX;
          reticleY =
            hit1.dist > 65 ? muzzleY + ny * Math.min(220, hit1.dist) : hit2.endY;
        } else if (hit1.hitEnemy) {
          reticleX = hit1.endX;
          reticleY = hit1.endY;
        } else {
          reticleX = muzzleX + nx * 220;
          reticleY = muzzleY + ny * 220;
        }
      }
      // ---------------------------------------------------------------------
      // CASE 2: BALLISTIC GRAVITY WEAPONS — High-Contrast Parabolic Bead Arc!
      // ---------------------------------------------------------------------
      else if (
        wid === 'banana' ||
        wid === 'blackhole' ||
        wid === 'gravity_bomb' ||
        wid === 'cryo_bomb' ||
        wid === 'flamethrower'
      ) {
        const prismVelMult = f.loadout.shape === 'crystal' ? 1.16 : 1.0;
        let sx = f.x + nx * (wid === 'blackhole' ? 54 : 44);
        let sy = f.y + ny * (wid === 'blackhole' ? 54 : 44);

        // Short muzzle direction stem so initial launch angle is crystal-clear!
        this.drawContrastBeam(
          pool.primaryShadowBeam,
          pool.primaryBeam,
          muzzleX,
          muzzleY,
          56,
          ang,
          weaponTint,
          2.6,
          0.78
        );

        const vx =
          (wid === 'blackhole'
            ? nx * 9.2
            : wid === 'gravity_bomb' || wid === 'cryo_bomb'
            ? nx * 18.8
            : wid === 'flamethrower'
            ? nx * 18.5
            : nx * 16.5) * prismVelMult;
        let vy =
          (wid === 'blackhole'
            ? ny * 9.2
            : wid === 'gravity_bomb'
            ? ny * 17.5 - 5.2
            : wid === 'cryo_bomb'
            ? ny * 18 - 4.5
            : wid === 'flamethrower'
            ? ny * 18.5 - 1.5
            : ny * 15 - 5.8) * prismVelMult;
        const grav =
          wid === 'blackhole' ? 0 : wid === 'flamethrower' ? 0.22 : 0.43;
        const stepFrames =
          wid === 'blackhole' ? 4.5 : wid === 'flamethrower' ? 2.2 : 3.2;

        let lastX = sx;
        let lastY = sy;
        for (let b = 0; b < NUM_BEADS; b++) {
          for (let s = 0; s < 3; s++) {
            vy += grav * (stepFrames / 3);
            sx += vx * (stepFrames / 3);
            sy += vy * (stepFrames / 3);
          }
          const bead = pool.beads[b];
          bead
            .setVisible(true)
            .setPosition(sx, sy)
            .setTint(weaponTint)
            .setAlpha(0.95 - b * 0.05)
            .setScale(HD_SCALE * (1.08 - b * 0.032));
          lastX = sx;
          lastY = sy;

          // Check enemy hit along ballistic arc
          for (let ei = 0; ei < fighters.length; ei++) {
            const ef = fighters[ei];
            if (!ef.alive || ef === f || ef.team === f.team) continue;
            if (Math.hypot(sx - ef.x, sy - ef.y) <= (ef.isBoss ? 66 : 34)) {
              lockedEnemy = ef;
              break;
            }
          }
          if (lockedEnemy) break;

          if (this.isSolidTerrainAt(arena, sx, sy)) {
            pool.bounceRing
              .setVisible(true)
              .setPosition(sx, sy)
              .setTint(weaponTint)
              .setRotation(time * 0.003);
            break;
          }
        }
        reticleX = lastX;
        reticleY = lastY;
      }
      // ---------------------------------------------------------------------
      // CASE 3: SHOTGUN — Twin Spread Cone + Center Sightline!
      // ---------------------------------------------------------------------
      else if (wid === 'shotgun') {
        const coneRange = 225;
        this.drawContrastBeam(
          pool.primaryShadowBeam,
          pool.primaryBeam,
          muzzleX,
          muzzleY,
          coneRange,
          ang - 0.18,
          weaponTint,
          2.4,
          0.76
        );
        this.drawContrastBeam(
          pool.secondaryShadowBeam,
          pool.secondaryBeam,
          muzzleX,
          muzzleY,
          coneRange,
          ang + 0.18,
          weaponTint,
          2.4,
          0.76
        );
        const centerHit = this.raycastSegment(
          arena,
          fighters,
          f,
          muzzleX,
          muzzleY,
          nx,
          ny,
          coneRange
        );
        lockedEnemy = centerHit.hitEnemy;
        for (let b = 0; b < 4; b++) {
          const d = 44 + b * 38;
          if (d >= centerHit.dist) break;
          pool.beads[b]
            .setVisible(true)
            .setPosition(muzzleX + nx * d, muzzleY + ny * d)
            .setTint(0xffffff)
            .setAlpha(0.9 - b * 0.14)
            .setScale(HD_SCALE * 0.88);
        }
        reticleX = centerHit.hitEnemy
          ? centerHit.endX
          : muzzleX + nx * Math.min(185, centerHit.dist);
        reticleY = centerHit.hitEnemy
          ? centerHit.endY
          : muzzleY + ny * Math.min(185, centerHit.dist);
      }
      // ---------------------------------------------------------------------
      // CASE 4A: 360° AIMED JET GRAND PIANO — Heavy Rail Sight!
      // ---------------------------------------------------------------------
      else if (wid === 'piano') {
        const startX = f.x + nx * 56;
        const startY = f.y + ny * 56;
        const hit = this.raycastSegment(
          arena,
          fighters,
          f,
          startX,
          startY,
          nx,
          ny,
          490,
          true
        );
        lockedEnemy = hit.hitEnemy;
        this.drawContrastBeam(
          pool.primaryShadowBeam,
          pool.primaryBeam,
          startX,
          startY,
          hit.dist,
          ang,
          0xffd32a,
          3.8,
          0.88
        );
        pool.pianoTarget
          .setVisible(true)
          .setPosition(hit.endX, hit.endY)
          .setRotation(ang)
          .setScale(HD_SCALE * (1.0 + Math.sin(time * 0.01) * 0.06));
        const retDist = hit.hitEnemy ? hit.dist : Math.min(215, hit.dist);
        reticleX = startX + nx * retDist;
        reticleY = startY + ny * retDist;
      }
      // ---------------------------------------------------------------------
      // CASE 4B: SOLAR METEOR STAFF — Sky Drop Bullseye!
      // ---------------------------------------------------------------------
      else if (wid === 'meteor_staff') {
        const dropX = WeaponSystem.computePianoDropX(f, nx, ny, arena);
        let landY = Math.min(f.y + 120, (arena.hazardY ?? 840) - 24);
        for (
          let py = Math.max(80, f.y - 260);
          py < (arena.hazardY ?? 880);
          py += 16
        ) {
          if (this.isSolidTerrainAt(arena, dropX, py, true)) {
            landY = py - 6;
            break;
          }
        }
        pool.pianoTarget
          .setVisible(true)
          .setPosition(dropX, landY)
          .setScale(HD_SCALE * (1.08 + Math.sin(time * 0.008) * 0.06));
        pool.verticalDropBeam
          .setVisible(true)
          .setPosition(dropX, landY)
          .setDisplaySize(4, Math.max(120, landY - (arena.bounds.minY - 40)));

        this.drawContrastBeam(
          pool.primaryShadowBeam,
          pool.primaryBeam,
          muzzleX,
          muzzleY,
          135,
          ang,
          0xffd32a,
          2.6,
          0.82
        );
        reticleX = f.x + nx * 165;
        reticleY = f.y + ny * 165;
      }
      // ---------------------------------------------------------------------
      // CASE 4C: SMART SEEKER / HOMING POD & TRACKER SMART-CARBINE!
      // ---------------------------------------------------------------------
      else if (wid === 'homing_pod' || wid === 'smart_rifle') {
        const cone = wid === 'homing_pod' ? 1.75 : 0.88;
        const maxDist = wid === 'homing_pod' ? 840 : 760;
        const seekerLock = WeaponSystem.findLockOnTarget(
          f,
          muzzleX,
          muzzleY,
          nx,
          ny,
          fighters,
          cone,
          maxDist
        );
        if (seekerLock) {
          lockedEnemy = seekerLock;
          const lockTint = wid === 'smart_rifle' ? 0x2ed573 : 0xff4757;
          pool.lockDiamond
            .setVisible(true)
            .setPosition(seekerLock.x, seekerLock.y)
            .setTint(lockTint)
            .setRotation(Math.sin(time * 0.006) * 0.18)
            .setScale(HD_SCALE * (1.28 + Math.sin(time * 0.016) * 0.1));

          // Quadratic Bezier guided intercept beads from muzzle -> forward tangent -> locked rival!
          const distToLock = Math.hypot(seekerLock.x - muzzleX, seekerLock.y - muzzleY);
          const ctrlDist = Math.min(220, distToLock * 0.48);
          const cxCtrl = muzzleX + nx * ctrlDist;
          const cyCtrl = muzzleY + ny * ctrlDist;
          for (let b = 0; b < NUM_BEADS; b++) {
            const t = (b + 1) / (NUM_BEADS + 1);
            const omt = 1 - t;
            const bx = omt * omt * muzzleX + 2 * omt * t * cxCtrl + t * t * seekerLock.x;
            const by = omt * omt * muzzleY + 2 * omt * t * cyCtrl + t * t * seekerLock.y;
            pool.beads[b]
              .setVisible(true)
              .setPosition(bx, by)
              .setTint(lockTint)
              .setAlpha(0.55 + t * 0.42)
              .setScale(HD_SCALE * (0.82 + t * 0.25));
          }
          this.drawContrastBeam(
            pool.primaryShadowBeam,
            pool.primaryBeam,
            muzzleX,
            muzzleY,
            Math.min(135, distToLock * 0.45),
            ang,
            lockTint,
            2.8,
            0.9
          );
          reticleX = muzzleX + nx * Math.min(185, distToLock * 0.6);
          reticleY = muzzleY + ny * Math.min(185, distToLock * 0.6);
        } else {
          const hit = this.raycastSegment(
            arena,
            fighters,
            f,
            muzzleX,
            muzzleY,
            nx,
            ny,
            460
          );
          lockedEnemy = hit.hitEnemy;
          this.drawContrastBeam(
            pool.primaryShadowBeam,
            pool.primaryBeam,
            muzzleX,
            muzzleY,
            hit.dist,
            ang,
            weaponTint,
            2.8,
            0.85
          );
          reticleX = muzzleX + nx * Math.min(hit.dist, 215);
          reticleY = muzzleY + ny * Math.min(hit.dist, 215);
        }
      }
      // ---------------------------------------------------------------------
      // CASE 5: LINEAR BALLISTIC / ROCKET / HARPOON / PORTAL / TESLA / VULCAN / GUNBLADE!
      // ---------------------------------------------------------------------
      else if (
        wid === 'portal' ||
        wid === 'grapple' ||
        wid === 'rocket' ||
        wid === 'magnet' ||
        wid === 'tesla' ||
        wid === 'boomerang_blade' ||
        wid === 'shock_cannon' ||
        wid === 'minigun' ||
        wid === 'katana_gun' ||
        wid === 'cards' ||
        wid === 'mage_staff'
      ) {
        const maxDist =
          wid === 'grapple'
            ? 370
            : wid === 'cards'
            ? 395
            : wid === 'mage_staff'
            ? 435
            : wid === 'tesla'
            ? 315
            : wid === 'magnet'
            ? 285
            : wid === 'shock_cannon' || wid === 'katana_gun'
            ? 355
            : wid === 'minigun'
            ? 520
            : 440;
        const hit = this.raycastSegment(
          arena,
          fighters,
          f,
          muzzleX,
          muzzleY,
          nx,
          ny,
          maxDist
        );
        lockedEnemy = hit.hitEnemy ?? lockedEnemy;
        this.drawContrastBeam(
          pool.primaryShadowBeam,
          pool.primaryBeam,
          muzzleX,
          muzzleY,
          hit.dist,
          ang,
          weaponTint,
          3.0,
          f.aimClutchActive ? 0.95 : 0.86
        );

        if (hit.hitTerrain) {
          pool.bounceRing
            .setVisible(true)
            .setPosition(hit.endX, hit.endY)
            .setTint(weaponTint)
            .setRotation(time * 0.005);
        }
        const retDist = hit.hitEnemy ? hit.dist : Math.min(hit.dist, 215);
        reticleX = muzzleX + nx * retDist;
        reticleY = muzzleY + ny * retDist;
      }
      // ---------------------------------------------------------------------
      // CASE 6: MELEE / UNARMED DIRECTIONAL STRIKE SIGHTLINE!
      // ---------------------------------------------------------------------
      else {
        const reach =
          wid === 'spring_boxing'
            ? 200
            : wid === 'katana'
            ? 156
            : wid === 'gauntlet' || wid === 'axe'
            ? 148
            : wid === 'saber'
            ? 140
            : wid === 'sword' || wid === 'lollipop' || wid === 'staff' || wid === 'hammer' || wid === 'drill'
            ? 132
            : wid === 'aegis_shield'
            ? 116
            : wid === 'boxing'
            ? 96
            : 108;
        const hit = this.raycastSegment(
          arena,
          fighters,
          f,
          muzzleX * 0.4 + f.x * 0.6,
          muzzleY * 0.4 + f.y * 0.6,
          nx,
          ny,
          reach
        );
        lockedEnemy = hit.hitEnemy ?? lockedEnemy;
        this.drawContrastBeam(
          pool.primaryShadowBeam,
          pool.primaryBeam,
          f.x + nx * 30,
          f.y + ny * 30,
          Math.max(24, reach - 30),
          ang,
          playerSignatureTint,
          2.6,
          0.78
        );
        reticleX = f.x + nx * reach;
        reticleY = f.y + ny * reach;
      }

      // High-Contrast Illuminated Bullseye Reticle + Instant Target Lock Feedback!
      const lockPulse = lockedEnemy
        ? 1.22 + Math.sin(time * 0.018) * 0.06
        : f.aimClutchActive
        ? 1.18
        : 1.08;
      const reticleTint = lockedEnemy
        ? 0xff4757
        : f.aimClutchActive
        ? 0xffd32a
        : playerSignatureTint;

      const retTex =
        idx === 1 && this.scene.textures.exists('ui_aim_reticle_p2')
          ? 'ui_aim_reticle_p2'
          : 'ui_aim_reticle';
      if (pool.reticle.texture.key !== retTex) {
        pool.reticle.setTexture(retTex);
      }
      pool.reticle
        .setVisible(true)
        .setPosition(reticleX, reticleY)
        .setTint(reticleTint)
        .setScale(HD_SCALE * lockPulse)
        .setRotation(f.aimClutchActive ? Math.PI * 0.25 : 0);

      if (wid) {
        const wSpec = WEAPONS[wid];
        const effCost =
          f.loadout.shape === 'cog' ? wSpec.costPerUse * 0.78 : wSpec.costPerUse;
        const ready =
          f.weaponCharge + 0.01 >= effCost && f.attackCooldownMs <= 0;
        const frac = Phaser.Math.Clamp(
          f.weaponCharge / Math.max(1, f.maxWeaponCharge),
          0.06,
          1
        );
        const fillTex = !ready
          ? 'ui_bar_red'
          : idx === 1
          ? 'ui_bar_gold'
          : 'ui_bar_cyan';
        if (pool.reloadFill.texture.key !== fillTex) {
          pool.reloadFill.setTexture(fillTex);
        }
        pool.reloadBg.setVisible(true).setPosition(reticleX, reticleY + 23);
        pool.reloadFill
          .setVisible(true)
          .setPosition(reticleX - 15, reticleY + 23)
          .setDisplaySize(30 * frac, 3.2)
          .setTint(ready ? playerSignatureTint : 0xff4757);
      }

      // Zero-churn static state tag ONLY for 2P ID, Sniper Clutch, or Target Lock (never per-degree!)
      const statusTag = lockedEnemy
        ? humans.length >= 2
          ? `P${idx + 1} LOCK`
          : 'LOCK'
        : f.aimClutchActive
        ? humans.length >= 2
          ? `P${idx + 1} SNIPE`
          : 'SNIPE'
        : humans.length >= 2
        ? `P${idx + 1}`
        : '';

      if (statusTag) {
        if (statusTag !== pool.lastStatusStr) {
          pool.lastStatusStr = statusTag;
          pool.statusLabel.setText(statusTag);
        }
        pool.statusLabel
          .setVisible(true)
          .setColor(
            lockedEnemy
              ? '#ff6b81'
              : f.aimClutchActive || idx === 1
              ? '#ffd32a'
              : '#70ffff'
          )
          .setPosition(reticleX, reticleY - 25);
      }
    }
  }

  destroy(): void {
    for (const p of this.pools) {
      p.primaryShadowBeam.destroy();
      p.primaryBeam.destroy();
      p.secondaryShadowBeam.destroy();
      p.secondaryBeam.destroy();
      p.verticalDropBeam.destroy();
      p.beads.forEach((b) => b.destroy());
      p.bounceRing.destroy();
      p.pianoTarget.destroy();
      p.lockDiamond.destroy();
      p.reticle.destroy();
      p.reloadBg.destroy();
      p.reloadFill.destroy();
      p.statusLabel.destroy();
    }
    this.pools = [];
  }
}
