/**
 * Exact-Dimension 2x QHD Vector + Pixel-Art Hybrid UI Surface Engine.
 *
 * Eliminates all blurry non-uniform `.setDisplaySize()` 9-slice stretching across
 * MenuScene, LockerScene, and UIScene. Every panel, card, pill, HUD plate, and CTA
 * button is rendered at its exact logical `(w, h)` (2x Retina supersampled) and cached
 * by key for zero runtime GC.
 */

import Phaser from 'phaser';
import { HD_SCALE, UHD_SS } from './ProceduralTextures';

const INK = '#050712';

const BAYER_4X4: readonly number[] = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

function hexRgb(hex: number): [number, number, number] {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

function rgbCss(hex: number, mult = 1, lift = 0, alpha = 1): string {
  const [r, g, b] = hexRgb(hex);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  if (alpha < 1) {
    return `rgba(${c(r * mult + lift)},${c(g * mult + lift)},${c(b * mult + lift)},${alpha})`;
  }
  return `rgb(${c(r * mult + lift)},${c(g * mult + lift)},${c(b * mult + lift)})`;
}

function getOrBuildExactTex(
  scene: Phaser.Scene,
  key: string,
  logicalW: number,
  logicalH: number,
  drawFn: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): string {
  if (scene.textures.exists(key)) return key;
  const pw = Math.max(4, Math.round(logicalW * UHD_SS));
  const ph = Math.max(4, Math.round(logicalH * UHD_SS));
  const tex = scene.textures.createCanvas(key, pw, ph);
  if (!tex) return 'ui_bar_panel';
  const ctx = tex.getContext();
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, pw, ph);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(UHD_SS, UHD_SS);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  drawFn(ctx, logicalW, logicalH);
  ctx.restore();
  tex.refresh();
  tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
  return key;
}

export type UIPanelVariant = 'panel' | 'card' | 'pill' | 'hud' | 'recessed' | 'modal';

export function getExactPanelTex(
  scene: Phaser.Scene,
  w: number,
  h: number,
  accentHex: number,
  variant: UIPanelVariant = 'card'
): string {
  const rw = Math.round(w);
  const rh = Math.round(h);
  const key = `ui_qhd_pnl_${variant}_${rw}x${rh}_${accentHex.toString(16)}`;
  return getOrBuildExactTex(scene, key, rw, rh, (ctx, lw, lh) => {
    const pad = 1.6;
    const iw = lw - pad * 2;
    const ih = lh - pad * 2;
    const rad =
      variant === 'pill'
        ? Math.min(ih * 0.48, 13)
        : variant === 'hud'
        ? 10
        : variant === 'card'
        ? 12
        : variant === 'recessed'
        ? 12
        : 16;

    // 1. Deep obsidian-indigo glass body
    const bg = ctx.createLinearGradient(0, pad, 0, lh - pad);
    if (variant === 'recessed') {
      bg.addColorStop(0, '#070a17');
      bg.addColorStop(0.5, '#0c1126');
      bg.addColorStop(1, '#121938');
    } else if (variant === 'modal') {
      bg.addColorStop(0, '#1a234a');
      bg.addColorStop(0.35, '#101631');
      bg.addColorStop(1, '#080b19');
    } else if (variant === 'hud') {
      bg.addColorStop(0, 'rgba(24, 32, 66, 0.95)');
      bg.addColorStop(1, 'rgba(10, 14, 30, 0.96)');
    } else {
      bg.addColorStop(0, '#1e2752');
      bg.addColorStop(0.42, '#121836');
      bg.addColorStop(1, '#0a0e22');
    }

    ctx.beginPath();
    ctx.roundRect(pad, pad, iw, ih, rad);
    ctx.fillStyle = bg;
    ctx.fill();

    // 2. Subtle Bayer micro-dither top sheen + accent crown glow
    ctx.save();
    ctx.clip();
    if (variant !== 'recessed') {
      const glowH = Math.min(34, ih * 0.36);
      const crownGlow = ctx.createLinearGradient(0, pad, 0, pad + glowH);
      crownGlow.addColorStop(0, rgbCss(accentHex, 1.05, 18, variant === 'card' ? 0.18 : 0.13));
      crownGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = crownGlow;
      ctx.fillRect(pad, pad, iw, glowH);

      // Ordered pixel stipple accent along top 12px for crisp hybrid texture
      const stippleH = Math.min(12, ih * 0.22);
      const px = 2;
      const cols = Math.min(220, Math.ceil(iw / px));
      const rows = Math.ceil(stippleH / px);
      ctx.fillStyle = 'rgba(255,255,255,0.035)';
      for (let ry = 0; ry < rows; ry++) {
        const bRow = (ry & 3) * 4;
        for (let rx = 0; rx < cols; rx++) {
          if (ry / Math.max(1, rows) < (BAYER_4X4[bRow + (rx & 3)] + 0.5) / 16 * 0.45) {
            ctx.fillRect(pad + rx * px, pad + ry * px, px, px);
          }
        }
      }
    }

    // Left accent bar on HUD fighter plates!
    if (variant === 'hud') {
      ctx.fillStyle = rgbCss(accentHex, 1.1, 16);
      ctx.fillRect(pad, pad, 4.5, ih);
    }
    ctx.restore();

    // 3. Outer crisp vector ink contour
    ctx.beginPath();
    ctx.roundRect(pad, pad, iw, ih, rad);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // 4. Uniform inner luminous accent rim!
    const rimIn = pad + 1.5;
    ctx.beginPath();
    ctx.roundRect(rimIn, rimIn, iw - 3.0, ih - 3.0, Math.max(3, rad - 1.5));
    ctx.strokeStyle =
      variant === 'recessed'
        ? rgbCss(accentHex, 0.85, 0, 0.45)
        : rgbCss(accentHex, 1.08, 16, variant === 'panel' ? 0.82 : 0.92);
    ctx.lineWidth = variant === 'panel' ? 1.8 : 1.65;
    ctx.stroke();

    // 5. Crisp top-edge glass specular highlight
    if (variant !== 'recessed' && iw > 28) {
      ctx.beginPath();
      ctx.moveTo(pad + rad + 4, pad + 3.0);
      ctx.lineTo(lw - pad - rad - 4, pad + 3.0);
      ctx.strokeStyle = 'rgba(255,255,255,0.24)';
      ctx.lineWidth = 1.0;
      ctx.stroke();
    }
  });
}

export function uiPanel(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number,
  accentHex: number,
  variant: UIPanelVariant = 'card'
): Phaser.GameObjects.Image {
  const key = getExactPanelTex(scene, w, h, accentHex, variant);
  return scene.add.image(x, y, key).setScale(HD_SCALE);
}

export type UIButtonVariant = 'cta' | 'tab_active' | 'tab_idle' | 'chip' | 'pill';

export function getExactButtonTex(
  scene: Phaser.Scene,
  w: number,
  h: number,
  colorHex: number,
  variant: UIButtonVariant = 'cta'
): string {
  const rw = Math.round(w);
  const rh = Math.round(h);
  const key = `ui_qhd_btn_${variant}_${rw}x${rh}_${colorHex.toString(16)}`;
  return getOrBuildExactTex(scene, key, rw, rh, (ctx, lw, lh) => {
    const pad = 1.6;
    const iw = lw - pad * 2;
    const ih = lh - pad * 2;
    const rad =
      variant === 'pill' || variant === 'chip'
        ? Math.min(ih * 0.46, 11)
        : variant === 'cta'
        ? 11
        : 9;

    if (variant === 'cta' || variant === 'tab_active') {
      // 3D Arcade Sculpted Button: dark ink contour + lower bevel lip + vivid NMM body + top gloss!
      ctx.beginPath();
      ctx.roundRect(pad, pad, iw, ih, rad);
      ctx.fillStyle = rgbCss(colorHex, 0.52, 0);
      ctx.fill();

      const faceH = ih - (variant === 'cta' ? 4.2 : 2.6);
      const fg = ctx.createLinearGradient(0, pad, 0, pad + faceH);
      fg.addColorStop(0, rgbCss(colorHex, 1.16, 34));
      fg.addColorStop(0.52, rgbCss(colorHex, 1.0, 4));
      fg.addColorStop(1, rgbCss(colorHex, 0.82, 0));

      ctx.beginPath();
      ctx.roundRect(pad + 0.8, pad + 0.8, iw - 1.6, faceH, Math.max(3, rad - 0.8));
      ctx.fillStyle = fg;
      ctx.fill();

      // Glossy top NMM highlight ribbon
      ctx.beginPath();
      ctx.roundRect(pad + 4, pad + 2.4, iw - 8, Math.max(4, faceH * 0.34), Math.max(2, rad - 3));
      ctx.fillStyle = 'rgba(255, 255, 255, 0.26)';
      ctx.fill();

      // Outer ink border + crisp inner bright rim
      ctx.beginPath();
      ctx.roundRect(pad, pad, iw, ih, rad);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.roundRect(pad + 1.5, pad + 1.5, iw - 3, faceH - 1.2, Math.max(3, rad - 1.5));
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    } else {
      // Sleek dark glass pill / idle tab / chip with crisp colored neon rim!
      const bg = ctx.createLinearGradient(0, pad, 0, lh - pad);
      bg.addColorStop(0, '#202956');
      bg.addColorStop(1, '#0e132b');
      ctx.beginPath();
      ctx.roundRect(pad, pad, iw, ih, rad);
      ctx.fillStyle = bg;
      ctx.fill();

      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.stroke();

      ctx.beginPath();
      ctx.roundRect(pad + 1.4, pad + 1.4, iw - 2.8, ih - 2.8, Math.max(3, rad - 1.4));
      ctx.strokeStyle = rgbCss(colorHex, 1.08, 16, variant === 'tab_idle' ? 0.68 : 0.9);
      ctx.lineWidth = 1.6;
      ctx.stroke();

      if (iw > 24) {
        ctx.beginPath();
        ctx.moveTo(pad + rad + 3, pad + 2.8);
        ctx.lineTo(lw - pad - rad - 3, pad + 2.8);
        ctx.strokeStyle = 'rgba(255,255,255,0.2)';
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }
    }
  });
}

export function uiButton(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number,
  colorHex: number,
  variant: UIButtonVariant = 'cta'
): Phaser.GameObjects.Image {
  const key = getExactButtonTex(scene, w, h, colorHex, variant);
  return scene.add.image(x, y, key).setScale(HD_SCALE);
}

/**
 * Flush rounded top crown banner for Main Menu Mode Cards (`1v1 DUEL`, `PARTY BRAWL`, `BOSS RAID CO-OP`).
 */
export function uiCardCrown(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number,
  colorHex: number
): Phaser.GameObjects.Image {
  const rw = Math.round(w);
  const rh = Math.round(h);
  const key = `ui_qhd_crown_${rw}x${rh}_${colorHex.toString(16)}`;
  getOrBuildExactTex(scene, key, rw, rh, (ctx, lw, lh) => {
    const pad = 1.5;
    const iw = lw - pad * 2;
    const ih = lh - pad * 2;
    const fg = ctx.createLinearGradient(0, pad, 0, lh - pad);
    fg.addColorStop(0, rgbCss(colorHex, 1.18, 32));
    fg.addColorStop(0.55, rgbCss(colorHex, 1.0, 4));
    fg.addColorStop(1, rgbCss(colorHex, 0.78, 0));

    ctx.beginPath();
    ctx.roundRect(pad, pad, iw, ih, [11, 11, 7, 7]);
    ctx.fillStyle = fg;
    ctx.fill();

    // Glossy top sheen
    ctx.beginPath();
    ctx.roundRect(pad + 4, pad + 2.2, iw - 8, ih * 0.36, [8, 8, 3, 3]);
    ctx.fillStyle = 'rgba(255,255,255,0.24)';
    ctx.fill();

    ctx.beginPath();
    ctx.roundRect(pad, pad, iw, ih, [11, 11, 7, 7]);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.stroke();
  });
  return scene.add.image(x, y, key).setScale(HD_SCALE);
}
