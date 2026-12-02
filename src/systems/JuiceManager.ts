import Phaser from 'phaser';
import { HD_SCALE } from '../gfx/ProceduralTextures';
import { getPhysicsTuning } from './PhysicsTuning';
import { graphicsBudget, type GraphicsBudget } from './GraphicsQuality';

interface ActiveVfxSprite {
  spr: Phaser.GameObjects.Image;
  vx: number;
  vy: number;
  vr: number;
  gravity: number;
  drag: number;
  ageMs: number;
  lifeMs: number;
  startScaleX: number;
  startScaleY: number;
  endScaleX: number;
  endScaleY: number;
  startAlpha: number;
  flipbookKeys?: string[];
  lastFlipIdx?: number;
}

/**
 * Ultra ceilings. These are the *upper bound* the pools are ever allowed to grow
 * to; the live cap comes from the graphics preset (pillar 8), so a Battery Saver
 * device runs a strictly smaller budget without any call site changing.
 */
const MAX_ACTIVE_VFX = 185;
const MAX_ACTIVE_POPUPS = 2;
/** Ceiling on simultaneously expanding shockwave rings (also the free-list cap). */
const MAX_ACTIVE_RINGS = 12;

/**
 * Phaser `shake()` intensity that maps to full (1.0) trauma.
 *
 * Chosen from the loudest intensity actually authored in the codebase — the anvil
 * meteor slam at 0.025 — so no existing call site can saturate the trauma curve and
 * the quieter ones (shield tap 0.006, wall bonk 0.012) land proportionally lower.
 */
export const SHAKE_INTENSITY_FULL_TRAUMA = 0.025;

export class JuiceManager {
  private scene: Phaser.Scene;
  /**
   * Live VFX budget for the active graphics preset (pillar 8).
   *
   * Read through a getter rather than snapshotted once at construction, because the
   * player can change preset mid-match from the pause menu and the caps must follow
   * on the very next effect instead of after a scene restart.
   */
  private get budget(): GraphicsBudget {
    return graphicsBudget();
  }

  private activePopups = 0;
  private vfx: ActiveVfxSprite[] = [];
  private spritePool: Phaser.GameObjects.Image[] = [];
  private popups: Phaser.GameObjects.Text[] = [];
  private popupFreePool: Phaser.GameObjects.Text[] = [];
  private lastMinorPopupAtMs = -9999;
  /** Recycled expanding shockwave rings (see `spawnShockwaveRing`). */
  private ringFreePool: Phaser.GameObjects.Image[] = [];
  private activeRings = 0;
  public onGlarePulse?: (amount: number, tint?: number) => void;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  private spawnVfx(opts: {
    x: number;
    y: number;
    tex: string;
    frame?: string;
    vx: number;
    vy: number;
    vr?: number;
    gravity?: number;
    drag?: number;
    unscaledVel?: boolean;
    lifeMs: number;
    startScale: number;
    endScale: number;
    scaleXMult?: number;
    scaleYMult?: number;
    startAlpha?: number;
    depth?: number;
    tint?: number;
    flipY?: boolean;
    rot?: number;
    blendMode?: Phaser.BlendModes | number;
    rawScale?: boolean;
    flipbookKeys?: string[];
  }): void {
    if (!Number.isFinite(opts.x) || !Number.isFinite(opts.y)) return;
    const isWebGL = this.scene.game.renderer.type === Phaser.WEBGL;
    const tuning = getPhysicsTuning();

    // Zero-allocation pooled sprite acquisition (recycles inactive or oldest quad!)
    let spr: Phaser.GameObjects.Image;
    if (this.vfx.length >= Math.min(MAX_ACTIVE_VFX, this.budget.maxActiveVfx)) {
      const oldest = this.vfx.shift()!;
      spr = oldest.spr;
      spr.setTexture(opts.tex, opts.frame);
      spr.clearTint();
    } else {
      let pooled: Phaser.GameObjects.Image | undefined;
      while (this.spritePool.length > 0) {
        const cand = this.spritePool.pop()!;
        if (cand && cand.scene === this.scene) {
          pooled = cand;
          break;
        }
      }
      if (pooled) {
        spr = pooled;
        spr.setActive(true);
        spr.setTexture(opts.tex, opts.frame);
        spr.clearTint();
      } else {
        spr = this.scene.add.image(opts.x, opts.y, opts.tex, opts.frame);
      }
    }

    const sxMult = opts.scaleXMult ?? 1;
    const syMult = opts.scaleYMult ?? 1;
    const unitScale = opts.rawScale ? 1 : HD_SCALE;
    const s0x = opts.startScale * unitScale * sxMult;
    const s0y = opts.startScale * unitScale * syMult;
    const s1x = opts.endScale * unitScale * sxMult;
    const s1y = opts.endScale * unitScale * syMult;

    spr
      .setPosition(opts.x, opts.y)
      .setScale(s0x, s0y)
      .setFlipY(Boolean(opts.flipY))
      .setAlpha(opts.startAlpha ?? 1)
      .setRotation(opts.rot ?? 0)
      .setDepth(opts.depth ?? 46)
      .setBlendMode(
        isWebGL ? opts.blendMode ?? Phaser.BlendModes.NORMAL : Phaser.BlendModes.NORMAL
      )
      .setVisible(true);

    if (opts.tint !== undefined && isWebGL) {
      spr.setTint(opts.tint);
    }

    const hasMotion = Math.abs(opts.vx) + Math.abs(opts.vy) > 1;
    const velScale = opts.unscaledVel ? 1 : Math.max(0.45, tuning.vfxSpeedScale * 1.45);
    const effDrag =
      opts.drag !== undefined
        ? opts.drag
        : hasMotion
          ? tuning.vfxDefaultDragPerSec
          : 0;

    this.vfx.push({
      spr,
      vx: opts.vx * velScale,
      vy: opts.vy * velScale,
      vr: (opts.vr ?? 0) * velScale,
      gravity: (opts.gravity ?? 0) * Math.max(0.55, velScale),
      drag: effDrag,
      ageMs: 0,
      lifeMs: Math.max(40, opts.lifeMs),
      startScaleX: s0x,
      startScaleY: s0y,
      endScaleX: s1x,
      endScaleY: s1y,
      startAlpha: opts.startAlpha ?? 1,
      flipbookKeys: opts.flipbookKeys,
      lastFlipIdx: 0,
    });
  }

  update(dt: number): void {
    const dtSec = Math.min(0.05, Math.max(0, dt / 1000));
    for (let i = this.vfx.length - 1; i >= 0; i--) {
      const p = this.vfx[i];
      p.ageMs += dt;
      if (p.ageMs >= p.lifeMs || !p.spr.active) {
        if (p.spr && p.spr.scene === this.scene) {
          p.spr.setVisible(false).setActive(false).setFlipY(false).clearTint();
          if (this.spritePool.length < Math.min(MAX_ACTIVE_VFX, this.budget.maxActiveVfx)) {
            this.spritePool.push(p.spr);
          } else {
            p.spr.destroy();
          }
        }
        const last = this.vfx.length - 1;
        if (i !== last) this.vfx[i] = this.vfx[last];
        this.vfx.pop();
        continue;
      }
      const t = p.ageMs / p.lifeMs;
      if (p.flipbookKeys && p.flipbookKeys.length > 1) {
        const idx = Math.min(
          p.flipbookKeys.length - 1,
          Math.floor(t * p.flipbookKeys.length)
        );
        if (idx !== p.lastFlipIdx && this.scene.textures.exists(p.flipbookKeys[idx])) {
          p.lastFlipIdx = idx;
          p.spr.setTexture(p.flipbookKeys[idx]);
        }
      }
      if (p.drag > 0) {
        const damp = Math.exp(-p.drag * dtSec);
        p.vx *= damp;
        p.vy *= damp;
        p.vr *= damp;
      }
      p.vy += p.gravity * dtSec;
      p.spr.x += p.vx * dtSec;
      p.spr.y += p.vy * dtSec;
      p.spr.rotation += p.vr * dtSec;
      const sx = p.startScaleX + (p.endScaleX - p.startScaleX) * t;
      const sy = p.startScaleY + (p.endScaleY - p.startScaleY) * t;
      p.spr.setScale(sx, sy);
      // Smooth ease-out alpha curve so smears & sparks stay crisp then feather out!
      p.spr.setAlpha(p.startAlpha * (1 - t * t));
    }
  }

  comicPopup(
    x: number,
    y: number,
    word: string,
    color = '#ffd32a',
    fontSize = 24
  ): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !this.scene.sys.isActive()) {
      return;
    }
    const now = this.scene.time.now;
    const isMajor = fontSize >= 28 || word.includes('KO') || word.includes('PARRY');
    if (!isMajor && now - this.lastMinorPopupAtMs < 550) {
      return;
    }
    if (!isMajor) {
      this.lastMinorPopupAtMs = now;
    }
    // Retire oldest popup into the reusable pool (#014) so rapid hits never allocate/GC!
    while (this.popups.length >= Math.min(MAX_ACTIVE_POPUPS, this.budget.maxActivePopups)) {
      const oldest = this.popups.shift();
      if (oldest && oldest.active) {
        this.scene.tweens.killTweensOf(oldest);
        oldest.setVisible(false).setAlpha(0);
        if (this.popupFreePool.length < 8) {
          this.popupFreePool.push(oldest);
        } else {
          oldest.destroy();
        }
        this.activePopups = Math.max(0, this.activePopups - 1);
      }
    }

    // Spatial anti-overlap de-clustering: stagger nearby active popups cleanly upward!
    let adjX = x;
    let adjY = y;
    for (let pass = 0; pass < 5; pass++) {
      const clash = this.popups.some(
        (other) =>
          other.active &&
          other.visible &&
          Math.abs(other.x - adjX) < 152 &&
          (Math.abs(other.y - adjY) < 34 || Math.abs(other.y - (adjY - 36)) < 34)
      );
      if (!clash) break;
      adjY -= 34;
      adjX += pass % 2 === 0 ? 22 : -22;
    }

    this.activePopups++;

    let txt = this.popupFreePool.pop();
    while (txt && !txt.active) {
      txt = this.popupFreePool.pop();
    }
    if (txt) {
      txt
        .setText(word)
        .setFontSize(fontSize)
        .setColor(color)
        .setPosition(adjX, adjY)
        .setVisible(true)
        .setAlpha(1)
        .setScale(0.25)
        .setRotation(Phaser.Math.FloatBetween(-0.14, 0.14));
    } else {
      txt = this.scene.add
        .text(adjX, adjY, word, {
          fontFamily: 'Impact, "Arial Black", "Trebuchet MS", sans-serif',
          fontSize: `${fontSize}px`,
          fontStyle: 'bold',
          color,
          stroke: '#0d1020',
          strokeThickness: 6,
          resolution: 2,
        })
        .setOrigin(0.5)
        .setDepth(55)
        .setScale(0.25)
        .setRotation(Phaser.Math.FloatBetween(-0.14, 0.14));
    }

    const activeTxt = txt;
    this.popups.push(activeTxt);

    this.scene.tweens.add({
      targets: activeTxt,
      scaleX: 1.1,
      scaleY: 1.1,
      y: adjY - 36,
      duration: 195,
      ease: 'Back.easeOut',
      onComplete: () => {
        if (!activeTxt.active || !activeTxt.visible || !this.scene.sys.isActive()) return;
        this.scene.tweens.add({
          targets: activeTxt,
          alpha: 0,
          y: adjY - 62,
          scaleX: 0.78,
          scaleY: 0.78,
          delay: 110,
          duration: 185,
          ease: 'Quad.easeIn',
          onComplete: () => {
            this.activePopups = Math.max(0, this.activePopups - 1);
            const idx = this.popups.indexOf(activeTxt);
            if (idx >= 0) this.popups.splice(idx, 1);
            if (activeTxt.active) {
              activeTxt.setVisible(false);
              if (this.popupFreePool.length < 8) {
                this.popupFreePool.push(activeTxt);
              } else {
                activeTxt.destroy();
              }
            }
          },
        });
      },
    });
  }

  knockbackSmoke(x: number, y: number, colorHex: number): void {
    this.spawnVfx({
      x: x + (Math.random() - 0.5) * 12,
      y: y + (Math.random() - 0.5) * 12,
      tex: 'p_smoke',
      vx: (Math.random() - 0.5) * 24,
      vy: -12 - Math.random() * 18,
      vr: (Math.random() - 0.5) * 2.8,
      lifeMs: 440,
      startScale: 0.95,
      endScale: 1.72,
      startAlpha: 0.85,
      depth: 17,
      tint: colorHex,
    });
  }

  muzzleFlash(
    x: number,
    y: number,
    angleRad: number,
    tintHex = 0xffd32a
  ): void {
    const cx = Math.cos(angleRad);
    const sy = Math.sin(angleRad);
    const hasCone = this.scene.textures.exists('fx_muzzle_cone');
    // 1. Bold directional multi-spike gun muzzle blast cone!
    this.spawnVfx({
      x: x + cx * 24,
      y: y + sy * 24,
      tex: hasCone ? 'fx_muzzle_cone' : 'fx_muzzle_flash',
      vx: cx * 48,
      vy: sy * 48,
      lifeMs: 135,
      startScale: 1.25,
      endScale: 1.72,
      startAlpha: 0.98,
      depth: 48.5,
      tint: tintHex,
      rot: angleRad,
    });
    // 2. Soft bloom highlight halo at barrel tip!
    if (this.scene.textures.exists('fx_proj_glow')) {
      this.spawnVfx({
        x: x + cx * 10,
        y: y + sy * 10,
        tex: 'fx_proj_glow',
        vx: 0,
        vy: 0,
        lifeMs: 120,
        startScale: 1.05,
        endScale: 1.85,
        startAlpha: 0.72,
        depth: 47.5,
        tint: tintHex,
        rawScale: true,
      });
    }
    // 3. Crisp axial muzzle pressure wave!
    this.spawnVfx({
      x: x + cx * 8,
      y: y + sy * 8,
      tex: 'p_ring',
      vx: cx * 24,
      vy: sy * 24,
      lifeMs: 140,
      startScale: 0.24,
      endScale: 0.96,
      scaleXMult: 0.46,
      scaleYMult: 1.18,
      startAlpha: 0.86,
      depth: 47,
      tint: tintHex,
      rot: angleRad,
    });
    // 4. Spinning brass / energy shell casing ejecting upward & backward out of the breech!
    if (this.scene.textures.exists('fx_shell_casing')) {
      const ejectSide = cx >= 0 ? -1 : 1;
      this.spawnVfx({
        x: x - cx * 14,
        y: y - sy * 14 - 4,
        tex: 'fx_shell_casing',
        vx: ejectSide * (85 + Math.random() * 55) - cx * 45,
        vy: -165 - Math.random() * 75,
        vr: ejectSide * (14 + Math.random() * 8),
        gravity: 680,
        lifeMs: 460,
        startScale: 1.05,
        endScale: 0.85,
        startAlpha: 0.96,
        depth: 46,
        rot: angleRad,
      });
    }
  }

  /**
   * Landing / skid dust puff.
   *
   * Pillar 6 — `tint` makes the puff material-matched: metallic grey sparks on
   * steel, stone-and-gold dust on astral marble, hot ember puffs on basalt. Callers
   * read the colour from the arena's `BiomeArtKit.dust` rather than picking one, so
   * the feedback always agrees with the surface the fighter actually landed on.
   * Omitting it keeps the previous neutral dust for the many non-landing call sites.
   */
  dustPuff(x: number, y: number, dirX = 0, scale = 0.85, tint?: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const hasPxDust = this.scene.textures.exists('px_dust_0');
    this.spawnVfx({
      x,
      y,
      tex: hasPxDust ? 'px_dust_0' : 'p_smoke',
      flipbookKeys: hasPxDust
        ? ['px_dust_0', 'px_dust_1', 'px_dust_2']
        : undefined,
      vx: dirX * 42 + (Math.random() - 0.5) * 16,
      vy: -16 - Math.random() * 14,
      lifeMs: 260,
      startScale: scale * 0.72,
      endScale: scale * 1.18,
      startAlpha: 0.95,
      depth: 29,
      tint,
    });
  }

  diStreak(x: number, y: number, launchAngleRad: number): void {
    this.spawnVfx({
      x,
      y,
      tex: 'fx_plasma_trail',
      vx: Math.cos(launchAngleRad) * 75,
      vy: Math.sin(launchAngleRad) * 75,
      lifeMs: 320,
      startScale: 1.35,
      endScale: 0.45,
      scaleXMult: 4.2,
      scaleYMult: 1.8,
      startAlpha: 0.98,
      depth: 49,
      tint: 0x00e5ff,
      rot: launchAngleRad,
    });
  }

  meleeSlashArc(
    x: number,
    y: number,
    angleRad: number,
    tintHex = 0x00f5d4,
    scale = 1.15
  ): void {
    const slashKey = this.scene.textures.exists('fx_slash_arc')
      ? 'fx_slash_arc'
      : this.scene.textures.exists('fx_melee_arc')
      ? 'fx_melee_arc'
      : null;
    if (!slashKey) return;
    const cx = Math.cos(angleRad);
    const sy = Math.sin(angleRad);
    const smearKey = this.scene.textures.exists('fx_smear_crescent')
      ? 'fx_smear_crescent'
      : slashKey;
    this.spawnVfx({
      x: x + cx * 8,
      y: y + sy * 8,
      tex: smearKey,
      vx: cx * 18,
      vy: sy * 18,
      drag: 9.5,
      unscaledVel: true,
      lifeMs: 155,
      startScale: scale * 0.92,
      endScale: scale * 1.16,
      startAlpha: 0.94,
      depth: 48.5,
      tint: tintHex,
      rot: angleRad,
      blendMode: Phaser.BlendModes.ADD,
    });
    if (this.scene.textures.exists('fx_proj_glow')) {
      this.spawnVfx({
        x: x + cx * 22,
        y: y + sy * 22,
        tex: 'fx_proj_glow',
        vx: cx * 12,
        vy: sy * 12,
        drag: 10,
        unscaledVel: true,
        lifeMs: 135,
        startScale: scale * 0.95,
        endScale: scale * 1.35,
        startAlpha: 0.42,
        depth: 47.5,
        tint: tintHex,
        blendMode: Phaser.BlendModes.ADD,
        rawScale: true,
      });
    }
  }

  /**
   * Bespoke weapon-archetype motion smear (crescent blade sweep, heavy cleave, or Mach thrust).
   */
  weaponSmear(
    x: number,
    y: number,
    angleRad: number,
    kind: 'crescent' | 'cleave' | 'thrust',
    tintHex = 0x74f2ff,
    scale = 1.0,
    flipY = false
  ): void {
    const tex =
      kind === 'cleave' && this.scene.textures.exists('fx_smear_cleave')
        ? 'fx_smear_cleave'
        : kind === 'thrust' && this.scene.textures.exists('fx_smear_thrust')
          ? 'fx_smear_thrust'
          : this.scene.textures.exists('fx_smear_crescent')
            ? 'fx_smear_crescent'
            : 'fx_slash_arc';
    const cx = Math.cos(angleRad);
    const sy = Math.sin(angleRad);
    const fwd = kind === 'thrust' ? 24 : 10;
    this.spawnVfx({
      x: x + cx * fwd,
      y: y + sy * fwd,
      tex,
      vx: cx * (kind === 'thrust' ? 34 : 14),
      vy: sy * (kind === 'thrust' ? 34 : 14),
      drag: 11,
      unscaledVel: true,
      lifeMs: kind === 'cleave' ? 175 : 135,
      startScale: scale * 0.92,
      endScale: scale * (kind === 'thrust' ? 1.18 : 1.12),
      startAlpha: 0.95,
      depth: 48.6,
      tint: tintHex,
      flipY,
      rot: angleRad,
      blendMode: Phaser.BlendModes.ADD,
    });
  }

  /**
   * Subtle, crisp silver-white tapered blade/fist motion trail for non-projectile weapons.
   */
  subtleMeleeSlash(
    x: number,
    y: number,
    angleRad: number,
    tintHex = 0xe2e8f0,
    scale = 0.88
  ): void {
    const tex = this.scene.textures.exists('fx_smear_crescent')
      ? 'fx_smear_crescent'
      : this.scene.textures.exists('fx_subtle_slash')
        ? 'fx_subtle_slash'
        : 'fx_slash_arc';
    const cx = Math.cos(angleRad);
    const sy = Math.sin(angleRad);
    this.spawnVfx({
      x: x + cx * 10,
      y: y + sy * 10,
      tex,
      vx: cx * 14,
      vy: sy * 14,
      drag: 10,
      unscaledVel: true,
      lifeMs: 125,
      startScale: scale * 0.78,
      endScale: scale * 0.98,
      startAlpha: 0.82,
      depth: 47.8,
      tint: tintHex,
      rot: angleRad,
      blendMode: Phaser.BlendModes.ADD,
    });
  }

  /**
   * Instant supersonic hitscan revolver tracer beam between (x0, y0) and (x1, y1).
   */
  hitscanTracer(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    tintHex = 0xffbe0b
  ): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist < 4) return;
    const ang = Math.atan2(dy, dx);
    const mx = (x0 + x1) * 0.5;
    const my = (y0 + y1) * 0.5;
    const tex = this.scene.textures.exists('fx_hitscan_beam')
      ? 'fx_hitscan_beam'
      : 'ui_bar_white';
    const img = this.scene.add
      .image(mx, my, tex)
      .setOrigin(0.5, 0.5)
      .setDisplaySize(dist, 9)
      .setRotation(ang)
      .setTint(tintHex)
      .setAlpha(0.95)
      .setDepth(48.2);
    this.scene.tweens.add({
      targets: img,
      alpha: 0,
      scaleY: 0.15,
      duration: 130,
      ease: 'Quad.easeOut',
      onComplete: () => img.destroy(),
    });
  }

  parryGlareFlash(x: number, y: number, tintHex = 0x00f5d4): void {
    this.onGlarePulse?.(0.95, tintHex);
    this.aiSlashBurst(x, y, 0, 1.15, tintHex);
    if (this.scene.textures.exists('proc_fx_anamorphic')) {
      this.spawnVfx({
        x,
        y,
        tex: 'proc_fx_anamorphic',
        vx: 0,
        vy: 0,
        lifeMs: 115,
        startScale: 0.95,
        endScale: 1.75,
        startAlpha: 0.92,
        depth: 51,
        tint: tintHex,
        blendMode: Phaser.BlendModes.ADD,
        rawScale: true,
      });
    }
    this.spawnVfx({
      x,
      y,
      tex: 'p_ring',
      vx: 0,
      vy: 0,
      lifeMs: 240,
      startScale: 0.35,
      endScale: 2.1,
      startAlpha: 0.96,
      depth: 50,
      tint: tintHex,
    });
  }

  liquidSplashPlume(
    x: number,
    y: number,
    kind: 'magma' | 'ocean' | 'slime' = 'magma'
  ): void {
    const colorHex =
      kind === 'slime' ? 0x2ed573 : kind === 'ocean' ? 0x48dbfb : 0xff6b2b;
    this.onGlarePulse?.(0.75, colorHex);
    const useSlimeDrop =
      kind === 'slime' && this.scene.textures.exists('px_slime_drop');
    for (let i = 0; i < 9; i++) {
      const spread = (i / 8 - 0.5) * 1.15;
      const ang = -Math.PI * 0.5 + spread;
      const spd = 240 + Math.random() * 280;
      this.spawnVfx({
        x: x + spread * 26,
        y,
        tex: useSlimeDrop ? 'px_slime_drop' : 'p_spark',
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        vr: (Math.random() - 0.5) * 6,
        gravity: 680,
        lifeMs: 520,
        startScale: useSlimeDrop ? 0.95 : 1.45,
        endScale: 0.2,
        startAlpha: 0.96,
        depth: 49,
        tint: useSlimeDrop ? undefined : colorHex,
      });
    }
    this.impactBurst(x, y - 10, colorHex, 8);
  }

  aiExplosionBurst(x: number, y: number, radius = 140): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    this.onGlarePulse?.(Math.min(1.0, radius / 180), 0xff8c42);
    if (!this.scene.textures.exists('px_expl_0')) return;
    const targetScale = Math.max(0.65, Math.min(2.15, (radius * 1.65) / 130));
    this.spawnVfx({
      x,
      y,
      tex: 'px_expl_0',
      flipbookKeys: ['px_expl_0', 'px_expl_1', 'px_expl_2', 'px_expl_3'],
      vx: 0,
      vy: -12,
      vr: (Math.random() - 0.5) * 0.9,
      lifeMs: 360,
      startScale: targetScale * 0.72,
      endScale: targetScale * 1.24,
      startAlpha: 1,
      depth: 48,
      rot: Math.random() * Math.PI * 2,
    });
  }

  aiSlashBurst(x: number, y: number, rot?: number, scale = 0.85, tint?: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (!this.scene.textures.exists('px_hit_slash_0')) return;
    this.spawnVfx({
      x,
      y,
      tex: 'px_hit_slash_0',
      flipbookKeys: ['px_hit_slash_0', 'px_hit_slash_1', 'px_hit_slash_2'],
      vx: 0,
      vy: 0,
      vr: 0.75,
      lifeMs: 210,
      startScale: scale * 0.75,
      endScale: scale * 1.18,
      startAlpha: 1,
      depth: 48,
      rot: rot ?? Math.random() * Math.PI * 2,
      tint,
    });
  }

  aiElectricBurst(x: number, y: number, scale = 0.88, tint = 0x74f2ff): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    this.aiSlashBurst(x, y, Math.random() * Math.PI * 2, scale, tint);
    this.spawnVfx({
      x,
      y,
      tex: 'p_ring',
      vx: 0,
      vy: 0,
      lifeMs: 210,
      startScale: 0.25,
      endScale: 1.45,
      startAlpha: 0.94,
      depth: 48,
      tint: 0xfff200,
    });
  }

  impactBurst(x: number, y: number, colorHex = 0xffd32a, count = 8): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;

    if (count >= 6) {
      this.aiSlashBurst(
        x,
        y,
        Math.random() * Math.PI * 2,
        Math.min(0.72, 0.36 + count * 0.025)
      );
    }

    this.spawnVfx({
      x,
      y,
      tex: 'p_ring',
      vx: 0,
      vy: 0,
      lifeMs: 230,
      startScale: 0.22,
      endScale: 1.48,
      startAlpha: 0.92,
      depth: 45,
      tint: colorHex,
    });

    const capped = Math.min(10, count);
    for (let i = 0; i < capped; i++) {
      const ang = (i / capped) * Math.PI * 2 + Math.random() * 0.45;
      const spd = 140 + Math.random() * 270;
      this.spawnVfx({
        x,
        y,
        tex: 'p_spark',
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 40,
        vr: (Math.random() - 0.5) * 10,
        gravity: 440,
        lifeMs: 220 + Math.random() * 170,
        startScale: 1.08,
        endScale: 0.1,
        depth: 46,
        tint: colorHex,
        rot: ang,
      });
    }
  }

  electricArc(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    colorHex = 0x74f2ff
  ): void {
    if (
      !Number.isFinite(x1) ||
      !Number.isFinite(y1) ||
      !Number.isFinite(x2) ||
      !Number.isFinite(y2)
    ) {
      return;
    }
    const segs = 4;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const totalLen = Math.hypot(dx, dy);
    if (totalLen < 4) return;
    const perpX = -dy / totalLen;
    const perpY = dx / totalLen;

    let prevX = x1;
    let prevY = y1;
    for (let i = 1; i <= segs; i++) {
      const t = i / segs;
      const jitter =
        i < segs ? (Math.random() - 0.5) * Math.min(34, totalLen * 0.24) : 0;
      const nx = x1 + dx * t + perpX * jitter;
      const ny = y1 + dy * t + perpY * jitter;
      const sdx = nx - prevX;
      const sdy = ny - prevY;
      const segLen = Math.hypot(sdx, sdy);
      const midX = (prevX + nx) * 0.5;
      const midY = (prevY + ny) * 0.5;
      const ang = Math.atan2(sdy, sdx);

      this.spawnVfx({
        x: midX,
        y: midY,
        tex: 'fx_plasma_trail',
        vx: 0,
        vy: 0,
        lifeMs: 175,
        startScale: 1,
        endScale: 0.45,
        scaleXMult: Math.max(0.4, segLen / 24),
        scaleYMult: 1.35,
        startAlpha: 0.96,
        depth: 47,
        tint: colorHex,
        rot: ang,
      });
      prevX = nx;
      prevY = ny;
    }
    this.aiElectricBurst(x2, y2, 0.46, colorHex);
  }

  brassShellEject(x: number, y: number, facingX: number): void {
    const useBrass = this.scene.textures.exists('fx_brass_casing');
    this.spawnVfx({
      x,
      y: y - 6,
      tex: useBrass ? 'fx_brass_casing' : 'fx_shell_pellet',
      vx: -Math.sign(facingX || 1) * (115 + Math.random() * 85),
      vy: -215 - Math.random() * 85,
      vr: (Math.random() - 0.5) * 28,
      gravity: 880,
      lifeMs: 650,
      startScale: 1.0,
      endScale: 0.85,
      depth: 45,
      tint: useBrass ? undefined : 0xffd32a,
    });
  }

  plasmaTrail(
    x: number,
    y: number,
    vx: number,
    vy: number,
    colorHex = 0xa55eea
  ): void {
    const tex = this.scene.textures.exists('fx_ribbon_seg')
      ? 'fx_ribbon_seg'
      : 'fx_plasma_trail';
    this.spawnVfx({
      x,
      y,
      tex,
      vx: -vx * 0.08,
      vy: -vy * 0.08,
      drag: 9.0,
      unscaledVel: true,
      lifeMs: 185,
      startScale: 1.05,
      endScale: 0.22,
      scaleXMult: 1.35,
      scaleYMult: 0.85,
      startAlpha: 0.78,
      depth: 24,
      tint: colorHex,
      rot: Math.atan2(vy, vx),
      blendMode: Phaser.BlendModes.ADD,
    });
  }

  /**
   * Stationary aerodynamic wake-ribbon segment connecting (x0,y0)->(x1,y1) for zero-jitter projectile trails!
   */
  spawnRibbonSegment(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    colorHex = 0x74f2ff,
    widthScale = 0.85
  ): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist < 2.5 || dist > 180) return;
    const tex = this.scene.textures.exists('fx_ribbon_seg')
      ? 'fx_ribbon_seg'
      : 'fx_plasma_trail';
    const lenMult = Math.max(0.45, (dist + 6) / 48);
    this.spawnVfx({
      x: (x0 + x1) * 0.5,
      y: (y0 + y1) * 0.5,
      tex,
      vx: 0,
      vy: 0,
      drag: 0,
      unscaledVel: true,
      lifeMs: 175,
      startScale: 1,
      endScale: 0.32,
      scaleXMult: lenMult,
      scaleYMult: widthScale,
      startAlpha: 0.76,
      depth: 24,
      tint: colorHex,
      rot: Math.atan2(dy, dx),
      blendMode: Phaser.BlendModes.ADD,
    });
  }

  /**
   * Colossal Solar Flare Supernova blast for the 92-damage Solar Flare Scepter!
   */
  supernovaExplosion(x: number, y: number, radius = 215): void {
    this.onGlarePulse?.(1.0, 0xffbe0b);
    this.aiExplosionBurst(x, y, radius);
    if (this.scene.textures.exists('fx_proj_glow')) {
      this.spawnVfx({
        x,
        y,
        tex: 'fx_proj_glow',
        vx: 0,
        vy: 0,
        lifeMs: 420,
        startScale: 1.6,
        endScale: 4.8,
        startAlpha: 0.92,
        depth: 49,
        tint: 0xff9f1a,
        blendMode: Phaser.BlendModes.ADD,
        rawScale: true,
      });
    }
    for (const [endSc, tint, life] of [
      [3.4, 0xffffff, 240],
      [4.2, 0xffd32a, 340],
      [4.9, 0xff3f34, 430],
    ] as const) {
      this.spawnVfx({
        x,
        y,
        tex: 'p_ring',
        vx: 0,
        vy: 0,
        lifeMs: life,
        startScale: 0.35,
        endScale: endSc,
        startAlpha: 0.96,
        depth: 50,
        tint,
        blendMode: Phaser.BlendModes.ADD,
      });
    }
    this.impactBurst(x, y, 0xffd32a, 12);
    this.shake(0.022, 260);
  }

  pianoKeysExplosion(x: number, y: number): void {
    this.aiExplosionBurst(x, y, 130);
    this.aiSlashBurst(x, y, 0, 0.68);
    for (let i = 0; i < 12; i++) {
      const ang = -Math.PI * (0.12 + Math.random() * 0.76);
      const spd = 190 + Math.random() * 320;
      this.spawnVfx({
        x,
        y,
        tex: 'p_piano_key',
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        vr: (Math.random() - 0.5) * 14,
        gravity: 740,
        lifeMs: 760,
        startScale: 1.15,
        endScale: 0.45,
        depth: 48,
      });
    }
  }

  shatterFighter(x: number, y: number, colorHex: number, isBoss = false): void {
    const n = isBoss ? 18 : 11;
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 200 + Math.random() * (isBoss ? 440 : 280);
      this.spawnVfx({
        x,
        y,
        tex: 'p_shard',
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 60,
        vr: (Math.random() - 0.5) * 15,
        gravity: 580,
        lifeMs: 680,
        startScale: isBoss ? 1.45 : 1.0,
        endScale: 0.15,
        depth: 52,
        tint: colorHex,
      });
    }
    this.impactBurst(x, y, colorHex, isBoss ? 12 : 8);
    this.aiExplosionBurst(x, y, isBoss ? 210 : 125);
  }

  dashAfterimage(
    x: number,
    y: number,
    texKey: string,
    colorHex: number,
    rot: number,
    scale = 1
  ): void {
    this.spawnVfx({
      x,
      y,
      tex: texKey,
      vx: 0,
      vy: 0,
      drag: 0,
      unscaledVel: true,
      lifeMs: 185,
      startScale: scale * 0.98,
      endScale: scale * 0.72,
      startAlpha: 0.36,
      depth: 15,
      tint: colorHex,
      rot,
      blendMode: Phaser.BlendModes.ADD,
    });
  }

  spawnSweatDrop(x: number, y: number): void {
    this.spawnVfx({
      x: x + 22,
      y: y - 24,
      tex: 'p_sweat',
      vx: 18,
      vy: 45,
      gravity: 220,
      lifeMs: 320,
      startScale: 0.85,
      endScale: 0.5,
      startAlpha: 0.95,
      depth: 42,
    });
  }

  /**
   * Pillar 2 — trauma shake hook.
   *
   * `BattleScene` installs this and owns the trauma accumulator, because shake must
   * be applied to the *render transform only*. Keeping the state there is what
   * guarantees physics, hitboxes and aiming never see a shake offset.
   */
  public onTrauma?: (
    amount: number,
    opts?: { kickDirX?: number; kickDirY?: number; zoomPunch?: boolean }
  ) => void;

  /**
   * Add screen trauma directly, in trauma units (0..1, see `CameraRig`).
   *
   * Prefer this over `shake()` for the events the brief calibrates by name:
   * explosions, `PERFECT PARRY!!`, heavy wall-splats and `K.O.!!` launches.
   */
  trauma(
    amount: number,
    opts: { kickDirX?: number; kickDirY?: number; zoomPunch?: boolean } = {}
  ): void {
    this.onTrauma?.(amount, opts);
  }

  /**
   * Legacy shake entry point, retained so the 21 existing call sites across
   * `BattleScene` and `WeaponSystem` keep working unchanged.
   *
   * This no longer calls Phaser's `cameras.main.shake`. That implementation samples
   * `Math.random()` every frame, which reads as a jagged strobe and — worse — shakes
   * `cam.worldView` itself, so a hard hit could jitter the cull rect and flip a
   * fighter to "off screen" and spawn a phantom radar arrow. Trauma is smooth
   * continuous noise applied purely at render time.
   *
   * `intensity` was authored in Phaser's units (roughly 0.006 for a shield tap up to
   * 0.025 for an anvil meteor slam), so it is mapped onto trauma against the loudest
   * value actually used in the codebase. `duration` is intentionally ignored: trauma
   * owns its own decay curve, and honouring a per-call duration would let a short
   * call truncate a big jolt that is still settling.
   */
  shake(intensity = 0.012, _duration = 140): void {
    const t = Math.max(0, Math.min(1, intensity / SHAKE_INTENSITY_FULL_TRAUMA));
    if (t > 0) this.trauma(t);
  }

  /**
   * Pooled expanding shockwave ring.
   *
   * Blast perimeters used to allocate a fresh `Image`, run one tween, then
   * `destroy()` on every single explosion. During a TNT chain, a Solar Supernova
   * or a piano barrage that is dozens of create/destroy cycles per second inside
   * the combat loop — exactly the allocation churn that shows up as GC hitches.
   * Rings are now recycled from a bounded free list, so steady-state combat runs
   * with zero ring allocation.
   */
  spawnShockwaveRing(opts: {
    x: number;
    y: number;
    tint?: number;
    startScale: number;
    endScale: number;
    startAlpha?: number;
    durationMs?: number;
    depth?: number;
    textureKey?: string;
  }): Phaser.GameObjects.Image | null {
    if (!Number.isFinite(opts.x) || !Number.isFinite(opts.y)) return null;
    if (!this.scene.sys.isActive()) return null;

    const key = opts.textureKey ?? 'p_ring';
    if (!this.scene.textures.exists(key)) return null;

    let ring = this.ringFreePool.pop();
    while (ring && !ring.active) ring = this.ringFreePool.pop();

    if (!ring) {
      if (this.activeRings >= Math.min(MAX_ACTIVE_RINGS, this.budget.maxActiveRings)) return null;
      ring = this.scene.add.image(opts.x, opts.y, key);
    } else {
      ring.setTexture(key);
    }
    this.activeRings++;

    const startAlpha = opts.startAlpha ?? 0.92;
    const durationMs = Math.max(40, opts.durationMs ?? 260);

    ring
      .setPosition(opts.x, opts.y)
      .setTint(opts.tint ?? 0xffffff)
      .setAlpha(startAlpha)
      .setScale(opts.startScale)
      .setRotation(0)
      .setDepth(opts.depth ?? 32)
      .setVisible(true)
      .setBlendMode(Phaser.BlendModes.NORMAL);

    this.scene.tweens.killTweensOf(ring);
    this.scene.tweens.add({
      targets: ring,
      scaleX: opts.endScale,
      scaleY: opts.endScale,
      alpha: 0,
      duration: durationMs,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.activeRings = Math.max(0, this.activeRings - 1);
        if (!ring || !ring.active) return;
        this.scene.tweens.killTweensOf(ring);
        ring.setVisible(false).setAlpha(0);
        if (this.ringFreePool.length < Math.min(MAX_ACTIVE_RINGS, this.budget.maxActiveRings)) {
          this.ringFreePool.push(ring);
        } else {
          ring.destroy();
        }
      },
    });

    return ring;
  }

  clearAll(): void {
    for (const p of this.vfx) {
      p.spr.destroy();
    }
    this.vfx = [];
    for (const s of this.spritePool) {
      s.destroy();
    }
    this.spritePool = [];
    for (const t of this.popups) {
      t.destroy();
    }
    this.popups = [];
    for (const t of this.popupFreePool) {
      t.destroy();
    }
    this.popupFreePool = [];
    this.activePopups = 0;
    for (const r of this.ringFreePool) {
      r.destroy();
    }
    this.ringFreePool = [];
    this.activeRings = 0;
  }
}
