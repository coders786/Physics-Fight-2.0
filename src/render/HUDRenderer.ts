import type { SimulationWorld } from '../core/SimulationWorld';
import { PLAYER_PALETTES, SHAPE_REGISTRY } from '../registries/ShapeRegistry';
import { WEAPON_REGISTRY } from '../registries/WeaponRegistry';

export class HUDRenderer {
  private ghostHp = new Map<number, number>();

  public render(ctx: CanvasRenderingContext2D, world: SimulationWorld, dt: number): void {
    ctx.clearRect(0, 0, 1280, 720);

    // Collect fighters sorted by playerIndex
    const fighters = Array.from(world.entities.entities.values())
      .filter((e) => e.fighter !== undefined)
      .sort((a, b) => (a.fighter!.playerIndex ?? 0) - (b.fighter!.playerIndex ?? 0));

    for (const ent of fighters) {
      const f = ent.fighter!;
      const idx = f.playerIndex;
      const prevGhost = this.ghostHp.get(idx) ?? f.hp;
      const nextGhost = prevGhost > f.hp ? Math.max(f.hp, prevGhost - 38 * dt) : f.hp;
      this.ghostHp.set(idx, nextGhost);

      const isRight = idx === 1 || idx === 3;
      const isBottom = idx >= 2;
      const cardX = isRight ? 1260 - 252 : 20;
      const cardY = isBottom ? 632 : 16;

      this.drawPlayerCard(ctx, ent, cardX, cardY, isRight, nextGhost);
    }

    // Top Center Mode Telemetry Pill
    this.drawModeHeader(ctx, world);

    // Boss HP Bar at bottom center if boss exists
    const boss = Array.from(world.entities.entities.values()).find(
      (e) => e.enemy && e.enemy.isBoss
    );
    if (boss?.enemy && boss.block) {
      this.drawBossBar(ctx, boss.enemy.archetypeId, boss.block.hp, boss.block.maxHp);
    }
  }

  private drawPlayerCard(
    ctx: CanvasRenderingContext2D,
    ent: import('../core/EntityManager').EntityRecord,
    x: number,
    y: number,
    alignRight: boolean,
    ghostHp: number
  ): void {
    const f = ent.fighter!;
    const pal = PLAYER_PALETTES[f.playerIndex % PLAYER_PALETTES.length];
    const shape = SHAPE_REGISTRY[f.shapeId] ?? SHAPE_REGISTRY.hex_cube;
    const slot = f.weapons[f.activeWeaponIndex];
    const weapon = (slot ? WEAPON_REGISTRY[slot.weaponId] : undefined) ?? WEAPON_REGISTRY.p9_pistol;

    ctx.save();
    // Backdrop card
    ctx.fillStyle = 'rgba(20, 24, 31, 0.78)';
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, 252, 72, 10);
    ctx.fill();
    ctx.stroke();

    // Shape Portrait Badge
    const badgeX = alignRight ? x + 224 : x + 28;
    const badgeY = y + 36;
    ctx.fillStyle = pal.primary;
    ctx.strokeStyle = '#14181F';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(badgeX, badgeY, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#14181F';
    ctx.font = '800 11px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`P${f.playerIndex + 1}`, badgeX, badgeY + 4);

    // Bars area
    const barX = alignRight ? x + 14 : x + 58;
    const hpW = 180;
    const hpPct = Math.max(0, Math.min(1, f.hp / f.maxHp));
    const ghostPct = Math.max(0, Math.min(1, ghostHp / f.maxHp));

    // Name + Shape
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 11px Inter, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${shape.displayName}${f.isBot ? ' [AI]' : ''}`, barX, y + 16);

    // HP Bar Track
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(barX, y + 21, hpW, 14);
    // White trailing Ghost HP
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(barX, y + 21, hpW * ghostPct, 14);
    // Active HP
    ctx.fillStyle = hpPct > 0.35 ? pal.primary : '#EF4444';
    ctx.fillRect(barX, y + 21, hpW * hpPct, 14);

    // Cyan Shield overlay
    if (f.shieldHp > 0) {
      const shPct = Math.min(1, f.shieldHp / 45);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.8)';
      ctx.fillRect(barX, y + 21, hpW * shPct, 5);
    }
    ctx.strokeStyle = '#14181F';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(barX, y + 21, hpW, 14);

    // 3 Kinetic Energy Pips (3 x 56 px)
    for (let p = 0; p < 3; p++) {
      const pipX = barX + p * 62;
      const fill = Math.max(0, Math.min(1, f.energy - p));
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(pipX, y + 39, 56, 7);
      ctx.fillStyle = fill >= 1 ? '#FACC15' : '#38BDF8';
      ctx.fillRect(pipX, y + 39, 56 * fill, 7);
    }

    // Active Weapon & Ammo + Score Diamonds
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '600 11px Inter, system-ui, sans-serif';
    const ammoLeft = slot ? slot.ammo : 0;
    const ammoText =
      slot && slot.reloadTimer > 0 ? 'RELOAD' : ammoLeft < 0 ? 'INF' : `${ammoLeft}`;
    ctx.fillText(`${weapon.displayName} [${ammoText}]`, barX, y + 61);

    const wins = f.roundsWon;
    for (let d = 0; d < 3; d++) {
      const dx = barX + hpW - 10 - d * 14;
      const dy = y + 57;
      ctx.fillStyle = d < wins ? '#FACC15' : '#334155';
      ctx.beginPath();
      ctx.moveTo(dx, dy - 5);
      ctx.lineTo(dx + 5, dy);
      ctx.lineTo(dx, dy + 5);
      ctx.lineTo(dx - 5, dy);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  private drawModeHeader(ctx: CanvasRenderingContext2D, world: SimulationWorld): void {
    const ms = world.modeState;
    let label = '';
    if (ms.modeId === 'versus_duel') {
      const rem = Math.max(0, Math.ceil(90 - ms.roundElapsedSec));
      label = ms.suddenDeathActive ? 'SUDDEN DEATH · METEOR PIANOS!' : `VERSUS · ${rem}s`;
    } else if (ms.modeId === 'geo_gauntlet') {
      const gauntletScore = ms.scoresByPlayer.get(0) ?? 0;
      label = `GAUNTLET · WAVE ${ms.waveNumber} · SCORE ${gauntletScore.toFixed(0)}`;
    } else if (ms.modeId === 'titan_takedown') {
      label = `TITAN TAKEDOWN · STAGE ${Math.min(3, ms.bossStageIndex + 1)} / 3`;
    } else if (ms.modeId === 'structure_derby') {
      label = `STRUCTURE DERBY · ${Math.ceil(ms.roundElapsedSec)}s`;
    } else if (ms.modeId === 'king_of_crown') {
      const c0 = ms.scoresByPlayer.get(0) ?? 0;
      const c1 = ms.scoresByPlayer.get(1) ?? 0;
      label = `CROWN HOLD · P1 ${(c0 / 10).toFixed(0)}s | P2 ${(c1 / 10).toFixed(0)}s`;
    } else {
      label = 'ARENA FORGE & SANDBOX';
    }

    ctx.save();
    ctx.fillStyle = ms.suddenDeathActive ? 'rgba(225, 29, 72, 0.88)' : 'rgba(20, 24, 31, 0.82)';
    ctx.strokeStyle = ms.suddenDeathActive ? '#FDE047' : 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(480, 14, 320, 32, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '800 13px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, 640, 35);
    ctx.restore();
  }

  private drawBossBar(ctx: CanvasRenderingContext2D, archetype: string, hp: number, maxHp: number): void {
    const pct = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
    const title =
      archetype === 'the_architect'
        ? 'TITAN I: THE ARCHITECT'
        : archetype === 'twin_gyro_colossi'
          ? 'TITAN II: TWIN GYRO COLOSSI'
          : 'TITAN III: THE LEVIATHAN PRISM';

    ctx.save();
    ctx.fillStyle = 'rgba(20, 24, 31, 0.88)';
    ctx.strokeStyle = '#C084FC';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(360, 666, 560, 36, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#E2E8F0';
    ctx.font = '800 11px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, 640, 681);

    ctx.fillStyle = '#1E1B4B';
    ctx.fillRect(380, 687, 520, 9);
    ctx.fillStyle = '#EC4899';
    ctx.fillRect(380, 687, 520 * pct, 9);
    ctx.restore();
  }
}
