/**
 * Multi-Layer Hyper-Stylized Vector + 32-Bit Pixel-Art Hybrid Combat Aura Engine.
 *
 * Every non-'none' AuraId generates:
 *  1) `aura_sigil_${id}`  (136x48 logical / 272x96 QHD): 2.5D perspective ground shockwave / rune mandala
 *  2) `aura_shroud_${id}` (148x152 logical / 296x304 QHD): Full-body energy mantle / wings / blades / accretion disk
 *  3) `aura_mote_${id}`   (28x28 logical / 56x56 QHD): Orbiting / rising foreground & background motes
 */

import Phaser from 'phaser';
import { AuraId } from '../types';

const INK = '#070914';

const BAYER_4X4: readonly number[] = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

type MakeHDFn = (
  scene: Phaser.Scene,
  key: string,
  w: number,
  h: number,
  drawFn: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
) => void;

function fillBayerBand(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  colTop: string,
  colBot: string,
  px = 2.0
): void {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const cols = Math.max(1, Math.ceil(w / px));
  const rows = Math.max(1, Math.ceil(h / px));
  for (let ry = 0; ry < rows; ry++) {
    const t = rows <= 1 ? 0.5 : ry / (rows - 1);
    const bRow = (ry & 3) * 4;
    for (let rx = 0; rx < cols; rx++) {
      const thresh = (BAYER_4X4[bRow + (rx & 3)] + 0.5) / 16;
      ctx.fillStyle = t > thresh ? colBot : colTop;
      ctx.fillRect(x0 + rx * px, y0 + ry * px, px + 0.15, px + 0.15);
    }
  }
}

function drawPixelStar(
  ctx: CanvasRenderingContext2D,
  gx: number,
  gy: number,
  arm = 4,
  core = '#ffffff',
  halo = '#fef08a',
  p = 1.4
): void {
  ctx.fillStyle = halo;
  ctx.fillRect(gx - arm * p, gy - p * 0.5, arm * 2 * p, p);
  ctx.fillRect(gx - p * 0.5, gy - arm * p, p, arm * 2 * p);
  ctx.fillStyle = core;
  ctx.fillRect(gx - p, gy - p, p * 2, p * 2);
}

/**
 * Draws a 2.5D foreshortened ground shockwave / arcane rune mandala (`136x48`).
 */
function buildGroundSigil(
  scene: Phaser.Scene,
  makeHD: MakeHDFn,
  id: AuraId,
  outerCss: string,
  innerCss: string,
  glowCss: string,
  style: 'shockwave' | 'mandala' | 'hex' | 'vortex'
): void {
  makeHD(scene, `aura_sigil_${id}`, 136, 48, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2 + 1;

    // Soft ground ambient glow
    const rg = ctx.createRadialGradient(cx, cy, 4, cx, cy, 62);
    rg.addColorStop(0, glowCss);
    rg.addColorStop(0.65, outerCss + '44');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, 0.34);
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(0, 0, 62, 0, Math.PI * 2);
    ctx.fill();

    // Inked outer & inner perspective rings
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5.4;
    ctx.beginPath();
    ctx.arc(0, 0, 56, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = outerCss;
    ctx.lineWidth = 2.8;
    ctx.stroke();

    ctx.strokeStyle = innerCss;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(0, 0, 41, 0, Math.PI * 2);
    ctx.stroke();

    if (style === 'mandala') {
      // Inscribed 6-point sacred hexagram + pixel rune nodes
      for (let tri = 0; tri < 2; tri++) {
        ctx.beginPath();
        for (let i = 0; i < 3; i++) {
          const a = (i * Math.PI * 2) / 3 + (tri * Math.PI) / 3;
          const px = Math.cos(a) * 52;
          const py = Math.sin(a) * 52;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.strokeStyle = innerCss;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(Math.cos(a) * 48 - 2.2, Math.sin(a) * 48 - 2.2, 4.4, 4.4);
      }
    } else if (style === 'hex') {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const px = Math.cos(a) * 48;
        const py = Math.sin(a) * 48;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = innerCss;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    } else if (style === 'vortex') {
      // Spiral accretion / void arms
      for (let arm = 0; arm < 4; arm++) {
        const baseA = (arm * Math.PI) / 2;
        ctx.beginPath();
        for (let t = 0; t <= 1; t += 0.1) {
          const a = baseA + t * 1.8;
          const r = 16 + t * 40;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (t === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = arm % 2 === 0 ? innerCss : outerCss;
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }
    } else {
      // Supersonic Ki shockwave radial spikes!
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 34, Math.sin(a) * 34);
        ctx.lineTo(Math.cos(a) * 61, Math.sin(a) * 61);
        ctx.strokeStyle = i % 2 === 0 ? '#ffffff' : outerCss;
        ctx.lineWidth = i % 2 === 0 ? 2.4 : 1.8;
        ctx.stroke();
      }
    }
    ctx.restore();
  });
}

/**
 * Helper to draw a cel-inked roaring Shonen/Oni flame crown (`nSpikes` sculpted flame tongues)
 * filled with a Bayer pixel micro-dither gradient + inner white-hot core!
 */
function drawSculptedFlameShroud(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerTopCss: string,
  outerBotCss: string,
  innerCss: string,
  spiky = false
): void {
  const buildPath = (scale: number) => {
    const pts: [number, number][] = spiky
      ? [
          [0, 52], [-34, 42], [-56, 22], [-42, 10], [-64, -8], [-44, -14],
          [-58, -38], [-34, -32], [-40, -60], [-16, -44], [0, -72],
          [16, -44], [40, -60], [34, -32], [58, -38], [44, -14],
          [64, -8], [42, 10], [56, 22], [34, 42],
        ]
      : [
          [0, 50], [-32, 42], [-52, 18], [-44, -2], [-56, -24],
          [-34, -28], [-38, -54], [-14, -42], [0, -68],
          [14, -42], [38, -54], [34, -28], [56, -24],
          [44, -2], [52, 18], [32, 42],
        ];
    ctx.beginPath();
    pts.forEach(([px, py], i) => {
      const x = cx + px * scale;
      const y = cy + py * scale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
  };

  ctx.save();
  buildPath(1.0);
  ctx.save();
  ctx.clip();
  fillBayerBand(ctx, cx - 68, cy - 74, 136, 130, outerTopCss, outerBotCss, 2.2);
  ctx.restore();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.2;
  ctx.stroke();

  // Inner white-hot secondary corona!
  buildPath(0.72);
  ctx.fillStyle = innerCss;
  ctx.globalAlpha = 0.88;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

export function generateAllMultiLayerAuraAssets(
  scene: Phaser.Scene,
  makeHD: MakeHDFn
): void {
  // 1) Ground Sigils for all 15 active Combat Auras
  buildGroundSigil(scene, makeHD, 'ember_flame', '#ff7f50', '#ffd32a', 'rgba(255,127,80,0.45)', 'shockwave');
  buildGroundSigil(scene, makeHD, 'frost_snow', '#74f2ff', '#ffffff', 'rgba(116,242,255,0.42)', 'hex');
  buildGroundSigil(scene, makeHD, 'volt_sparks', '#ffd32a', '#00f5d4', 'rgba(255,211,42,0.45)', 'shockwave');
  buildGroundSigil(scene, makeHD, 'sakura_petals', '#ff85a2', '#ffeaa7', 'rgba(255,133,162,0.42)', 'vortex');
  buildGroundSigil(scene, makeHD, 'shadow_void', '#9b5de5', '#00f5d4', 'rgba(155,93,229,0.48)', 'vortex');
  buildGroundSigil(scene, makeHD, 'starlight_idol', '#ffd32a', '#ffffff', 'rgba(255,211,42,0.45)', 'mandala');
  buildGroundSigil(scene, makeHD, 'cyber_matrix', '#a3ff12', '#00f5d4', 'rgba(163,255,18,0.42)', 'hex');
  buildGroundSigil(scene, makeHD, 'crimson_oni', '#ff2a55', '#facc15', 'rgba(255,42,85,0.48)', 'vortex');
  buildGroundSigil(scene, makeHD, 'emerald_alchemy', '#10b981', '#fef08a', 'rgba(16,185,129,0.45)', 'mandala');
  buildGroundSigil(scene, makeHD, 'astral_runes', '#facc15', '#38bdf8', 'rgba(250,204,21,0.48)', 'mandala');
  buildGroundSigil(scene, makeHD, 'prismatic_glitch', '#00f5d4', '#ff2a85', 'rgba(0,245,212,0.45)', 'hex');
  buildGroundSigil(scene, makeHD, 'ki_supernova', '#ffd32a', '#74f2ff', 'rgba(255,211,42,0.55)', 'shockwave');
  buildGroundSigil(scene, makeHD, 'seraph_wings', '#fef08a', '#74f2ff', 'rgba(254,240,138,0.52)', 'mandala');
  buildGroundSigil(scene, makeHD, 'phantom_blades', '#00f5d4', '#facc15', 'rgba(0,245,212,0.48)', 'mandala');
  buildGroundSigil(scene, makeHD, 'black_hole', '#a855f7', '#f97316', 'rgba(168,85,247,0.55)', 'vortex');

  // 2) New Mote Sprites for the 4 New Mythic Auras (`28x28` logical / `56x56` QHD)
  // Saiyan Overdrive Ki Spark + Levitating Stone Shard
  makeHD(scene, 'aura_mote_ki_supernova', 28, 28, (ctx) => {
    ctx.fillStyle = '#fef08a';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(14, 2);
    ctx.lineTo(20, 11);
    ctx.lineTo(26, 14);
    ctx.lineTo(18, 18);
    ctx.lineTo(14, 26);
    ctx.lineTo(10, 18);
    ctx.lineTo(2, 14);
    ctx.lineTo(8, 11);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    drawPixelStar(ctx, 14, 14, 3, '#ffffff', '#74f2ff', 1.1);
  });

  // Seraphim Radiant Feather Pinion
  makeHD(scene, 'aura_mote_seraph_wings', 28, 28, (ctx) => {
    const fg = ctx.createLinearGradient(6, 4, 22, 24);
    fg.addColorStop(0, '#ffffff');
    fg.addColorStop(0.6, '#fef08a');
    fg.addColorStop(1, '#38bdf8');
    ctx.fillStyle = fg;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(22, 3);
    ctx.quadraticCurveTo(24, 16, 8, 25);
    ctx.quadraticCurveTo(6, 12, 22, 3);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(20, 5);
    ctx.lineTo(9, 23);
    ctx.stroke();
  });

  // Sovereign Spectral Spirit Dagger
  makeHD(scene, 'aura_mote_phantom_blades', 28, 28, (ctx) => {
    ctx.save();
    ctx.translate(14, 14);
    ctx.rotate(-Math.PI / 4);
    ctx.fillStyle = '#74f2ff';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.lineTo(3, -3.5);
    ctx.lineTo(12, 0);
    ctx.lineTo(3, 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#facc15';
    ctx.fillRect(-5, -5, 3, 10);
    ctx.restore();
  });

  // Singularity Accretion Quasar Mote
  makeHD(scene, 'aura_mote_black_hole', 28, 28, (ctx) => {
    ctx.fillStyle = '#090714';
    ctx.strokeStyle = '#f97316';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(14, 14, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(14, 14, 12, 4, -0.4, 0, Math.PI * 2);
    ctx.stroke();
  });

  // 3) Full-Body Hyper-Stylized Back Shrouds (`148x152` logical / `296x304` QHD)
  // ---- A. Blazing Ember (`ember_flame`) ----
  makeHD(scene, 'aura_shroud_ember_flame', 148, 152, (ctx, w, h) => {
    drawSculptedFlameShroud(ctx, w / 2, h / 2 + 8, '#ff4757', '#ff9f1a', '#fef08a', false);
  });

  // ---- B. Sub-Zero Gale (`frost_snow`) ----
  makeHD(scene, 'aura_shroud_frost_snow', 148, 152, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2 + 6;
    // 8 radiating translucent diamond glacier spires!
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI + 0.22 + (i / 7) * (Math.PI - 0.44);
      const len = i === 3 || i === 4 ? 68 : i % 2 === 0 ? 58 : 50;
      ctx.save();
      ctx.translate(cx, cy + 6);
      ctx.rotate(a + Math.PI / 2);
      const ig = ctx.createLinearGradient(0, -len, 0, 0);
      ig.addColorStop(0, '#ffffff');
      ig.addColorStop(0.45, '#74f2ff');
      ig.addColorStop(1, '#0284c7');
      ctx.fillStyle = ig;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(0, -len);
      ctx.lineTo(10, -18);
      ctx.lineTo(0, 0);
      ctx.lineTo(-10, -18);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    drawPixelStar(ctx, cx - 34, cy - 36, 3.5, '#ffffff', '#74f2ff', 1.3);
    drawPixelStar(ctx, cx + 34, cy - 36, 3.5, '#ffffff', '#74f2ff', 1.3);
  });

  // ---- C. Overcharge Arc (`volt_sparks`) ----
  makeHD(scene, 'aura_shroud_volt_sparks', 148, 152, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2 + 4;
    // Electric plasma halo + 8 jagged Tesla lightning bolts!
    const pg = ctx.createRadialGradient(cx, cy, 18, cx, cy, 62);
    pg.addColorStop(0, 'rgba(0, 245, 212, 0.42)');
    pg.addColorStop(0.65, 'rgba(255, 211, 42, 0.26)');
    pg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.arc(cx, cy, 62, 0, Math.PI * 2);
    ctx.fill();

    for (let b = 0; b < 8; b++) {
      const a = (b * Math.PI) / 4 - 0.2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(22, 0);
      ctx.lineTo(34, -8);
      ctx.lineTo(44, 6);
      ctx.lineTo(58, -6);
      ctx.lineTo(68, 2);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5.4;
      ctx.lineJoin = 'miter';
      ctx.stroke();
      ctx.strokeStyle = b % 2 === 0 ? '#fef08a' : '#00f5d4';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.restore();
    }
  });

  // ---- D. Sakura Breeze (`sakura_petals`) ----
  makeHD(scene, 'aura_shroud_sakura_petals', 148, 152, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2 + 4;
    // Sweeping ukiyo-e rose-gold wind ribbons + 5-petal giant spirit blossom silhouette
    for (let p = 0; p < 5; p++) {
      const a = (p * Math.PI * 2) / 5 - Math.PI / 2;
      ctx.save();
      ctx.translate(cx + Math.cos(a) * 26, cy + Math.sin(a) * 26);
      ctx.rotate(a + Math.PI / 2);
      ctx.fillStyle = 'rgba(255, 133, 162, 0.72)';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(0, 14);
      ctx.bezierCurveTo(-22, -6, -16, -34, 0, -24);
      ctx.bezierCurveTo(16, -34, 22, -6, 0, 14);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  });

  // ---- E. Abyssal Wisp (`shadow_void`) ----
  makeHD(scene, 'aura_shroud_shadow_void', 148, 152, (ctx, w, h) => {
    drawSculptedFlameShroud(ctx, w / 2, h / 2 + 8, '#3b0764', '#090714', '#a855f7', true);
  });

  // ---- F. Supernova Halo (`starlight_idol`) ----
  makeHD(scene, 'aura_shroud_starlight_idol', 148, 152, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2 + 2;
    // 12-point golden prism starburst + twin concert halo rings!
    ctx.fillStyle = '#fde047';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    for (let i = 0; i < 24; i++) {
      const r = i % 2 === 0 ? 64 : 34;
      const a = (i * Math.PI) / 12;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, cy, 44, 0, Math.PI * 2);
    ctx.stroke();
  });

  // ---- G. Neon Matrix (`cyber_matrix`) ----
  makeHD(scene, 'aura_shroud_cyber_matrix', 148, 152, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2 + 2;
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 2;
      const px = cx + Math.cos(a) * 60;
      const py = cy + Math.sin(a) * 60;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.save();
    ctx.clip();
    fillBayerBand(ctx, cx - 60, cy - 60, 120, 120, 'rgba(163,255,18,0.48)', 'rgba(0,245,212,0.34)', 2.5);
    // Cascading pixel data columns
    for (let col = -48; col <= 48; col += 12) {
      ctx.fillStyle = '#a3ff12';
      ctx.fillRect(cx + col, cy - 52 + ((Math.abs(col) * 3) % 24), 4, 22);
    }
    ctx.restore();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.2;
    ctx.stroke();
    ctx.strokeStyle = '#a3ff12';
    ctx.lineWidth = 2.0;
    ctx.stroke();
    ctx.restore();
  });

  // ---- H. Bloodmoon Oni (`crimson_oni`) ----
  makeHD(scene, 'aura_shroud_crimson_oni', 148, 152, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2 + 6;
    // Blazing scarlet Bloodmoon disc behind fighter + ukiyo-e black/crimson demon flames + spirit Oni horns!
    const mg = ctx.createRadialGradient(cx, cy - 16, 8, cx, cy - 16, 48);
    mg.addColorStop(0, '#fecdd3');
    mg.addColorStop(0.5, '#e11d48');
    mg.addColorStop(1, '#4c0519');
    ctx.fillStyle = mg;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(cx, cy - 14, 48, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Twin towering spectral black-and-gold Oni spirit horns rising from the aura!
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#090b18';
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx + side * 26, cy - 18);
      ctx.quadraticCurveTo(cx + side * 64, cy - 36, cx + side * 46, cy - 72);
      ctx.quadraticCurveTo(cx + side * 34, cy - 44, cx + side * 14, cy - 28);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    drawSculptedFlameShroud(ctx, cx, cy + 8, '#ff2a55', '#090b18', '#facc15', false);
  });

  // ---- I. Alchemist Vitae (`emerald_alchemy`) ----
  makeHD(scene, 'aura_shroud_emerald_alchemy', 148, 152, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2 + 2;
    // Sacred golden-emerald Philosopher's transmutation circle + 6 floating emerald spires!
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5.4;
    ctx.beginPath();
    ctx.arc(cx, cy, 54, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 2;
      const gx = cx + Math.cos(a) * 54;
      const gy = cy + Math.sin(a) * 54;
      ctx.fillStyle = '#34d399';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(gx, gy - 11);
      ctx.lineTo(gx + 7, gy);
      ctx.lineTo(gx, gy + 11);
      ctx.lineTo(gx - 7, gy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  });

  // ---- J. Chronos Sigils (`astral_runes`) ----
  makeHD(scene, 'aura_shroud_astral_runes', 148, 152, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2 + 2;
    // Giant 24K golden horology astrolabe wheel + 12 clockwork degree spokes + star compass!
    for (const rad of [58, 46]) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5.2;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = rad === 58 ? '#facc15' : '#38bdf8';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = i % 3 === 0 ? 3.0 : 1.6;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 44, cy + Math.sin(a) * 44);
      ctx.lineTo(cx + Math.cos(a) * (i % 3 === 0 ? 66 : 58), cy + Math.sin(a) * (i % 3 === 0 ? 66 : 58));
      ctx.stroke();
    }
  });

  // ---- K. Hyper-Prism (`prismatic_glitch`) ----
  makeHD(scene, 'aura_shroud_prismatic_glitch', 148, 152, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2 + 4;
    // Twin crystalline holographic prism wings + chromatic RGB glitch bars!
    const cols = ['#00f5d4', '#ff2a85', '#facc15'];
    for (const side of [-1, 1]) {
      for (let shard = 0; shard < 3; shard++) {
        ctx.save();
        ctx.translate(cx + side * 18, cy + 4 - shard * 8);
        ctx.rotate(side * (-0.42 - shard * 0.28));
        ctx.fillStyle = cols[shard];
        ctx.globalAlpha = 0.84;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(side * 46, -18);
        ctx.lineTo(side * 52, 2);
        ctx.lineTo(side * 22, 12);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.stroke();
        ctx.restore();
      }
    }
  });

  // ---- L. NEW GOD-TIER: Saiyan Overdrive (`ki_supernova`) ----
  makeHD(scene, 'aura_shroud_ki_supernova', 148, 152, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2 + 8;
    // Iconic spiky golden-white Ki mantle + crackling electric-cyan bio-lightning arcs!
    drawSculptedFlameShroud(ctx, cx, cy, '#fef08a', '#f59e0b', '#ffffff', true);

    // Bio-electric cyan lightning bolts crackling across the golden Ki shroud!
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.2;
    const arcs: [number, number][][] = [
      [[-46, -18], [-32, -32], [-42, -46], [-22, -58]],
      [[44, -12], [30, -28], [46, -42], [24, -56]],
      [[-38, 22], [-52, 6], [-34, -4]],
      [[38, 22], [52, 6], [34, -4]],
    ];
    for (const arc of arcs) {
      ctx.beginPath();
      arc.forEach(([ax, ay], idx) => (idx === 0 ? ctx.moveTo(cx + ax, cy + ay) : ctx.lineTo(cx + ax, cy + ay)));
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4.2;
      ctx.stroke();
      ctx.strokeStyle = '#00f5d4';
      ctx.lineWidth = 2.0;
      ctx.stroke();
    }
  });

  // ---- M. NEW GOD-TIER: Seraphim Six-Wing (`seraph_wings`) ----
  makeHD(scene, 'aura_shroud_seraph_wings', 148, 152, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2 + 6;
    // Radiant golden Archangel crown halo above head
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5.2;
    ctx.beginPath();
    ctx.ellipse(cx, cy - 52, 26, 7.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // 6-Winged Archangel Pinions (Upper swept skyward, Middle wide regal span, Lower guardian sweep!)
    for (const side of [-1, 1]) {
      const wings: { y0: number; xTip: number; yTip: number; xMid: number; yMid: number; col: string }[] = [
        { y0: -14, xTip: 64, yTip: -54, xMid: 42, yMid: -48, col: '#fef9c3' },
        { y0: 0, xTip: 70, yTip: -14, xMid: 52, yMid: 10, col: '#ffffff' },
        { y0: 14, xTip: 56, yTip: 34, xMid: 34, yMid: 38, col: '#bae6fd' },
      ];
      for (const wg of wings) {
        const grad = ctx.createLinearGradient(cx, cy + wg.y0, cx + side * wg.xTip, cy + wg.yTip);
        grad.addColorStop(0, '#facc15');
        grad.addColorStop(0.45, wg.col);
        grad.addColorStop(1, '#38bdf8');
        ctx.fillStyle = grad;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(cx + side * 14, cy + wg.y0);
        ctx.quadraticCurveTo(cx + side * wg.xMid, cy + wg.yTip - 6, cx + side * wg.xTip, cy + wg.yTip);
        ctx.quadraticCurveTo(cx + side * (wg.xTip - 10), cy + wg.yMid, cx + side * 16, cy + wg.y0 + 12);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
    drawPixelStar(ctx, cx, cy - 62, 4.0, '#ffffff', '#fef08a', 1.3);
  });

  // ---- N. NEW GOD-TIER: Sovereign Blades (`phantom_blades`) ----
  makeHD(scene, 'aura_shroud_phantom_blades', 148, 152, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2 + 8;
    // Regal fan of 6 levitating spectral pixel-forged spirit swords behind shoulders!
    const angles = [-1.18, -0.74, -0.32, 0.32, 0.74, 1.18];
    for (const ang of angles) {
      ctx.save();
      ctx.translate(cx, cy + 4);
      ctx.rotate(ang);

      // Blade fuller & diamond tip
      const bg = ctx.createLinearGradient(0, -70, 0, -24);
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(0.5, '#00f5d4');
      bg.addColorStop(1, '#0284c7');
      ctx.fillStyle = bg;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(0, -72);
      ctx.lineTo(6.2, -56);
      ctx.lineTo(4.8, -28);
      ctx.lineTo(-4.8, -28);
      ctx.lineTo(-6.2, -56);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Golden crossguard + glowing fuller pixel line
      ctx.fillStyle = '#facc15';
      ctx.fillRect(-8.5, -30, 17, 4.2);
      ctx.strokeRect(-8.5, -30, 17, 4.2);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-1.1, -62, 2.2, 28);
      ctx.restore();
    }
  });

  // ---- O. NEW GOD-TIER: Singularity Horizon (`black_hole`) ----
  makeHD(scene, 'aura_shroud_black_hole', 148, 152, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2 + 2;
    // Gravitational-lensing violet outer halo
    const gHalo = ctx.createRadialGradient(cx, cy, 24, cx, cy, 66);
    gHalo.addColorStop(0, '#f97316');
    gHalo.addColorStop(0.45, 'rgba(168, 85, 247, 0.65)');
    gHalo.addColorStop(1, 'rgba(9, 7, 20, 0)');
    ctx.fillStyle = gHalo;
    ctx.beginPath();
    ctx.arc(cx, cy, 66, 0, Math.PI * 2);
    ctx.fill();

    // Obsidian Singularity Event Horizon + fiery photon ring!
    ctx.fillStyle = '#05040d';
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.arc(cx, cy, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Tilted relativistic accretion disk sweeping across the horizon!
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.32);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 8.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, 68, 16, 0, 0, Math.PI * 2);
    ctx.stroke();

    const diskG = ctx.createLinearGradient(-68, 0, 68, 0);
    diskG.addColorStop(0, '#c084fc');
    diskG.addColorStop(0.35, '#fef08a');
    diskG.addColorStop(0.7, '#f97316');
    diskG.addColorStop(1, '#a855f7');
    ctx.strokeStyle = diskG;
    ctx.lineWidth = 4.6;
    ctx.stroke();
    ctx.restore();

    drawPixelStar(ctx, cx - 48, cy + 16, 3.5, '#ffffff', '#fef08a', 1.2);
    drawPixelStar(ctx, cx + 48, cy - 16, 3.5, '#ffffff', '#c084fc', 1.2);
  });
}
