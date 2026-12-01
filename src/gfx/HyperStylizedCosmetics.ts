/**
 * Hyper-Realistic Stylized Vector + 32-Bit Pixel-Art Hybrid Cosmetics Engine.
 *
 * Art Direction & Craft Inspirations:
 * - Guilty Gear / Hades cel-vector ink contours + Non-Metallic Metal (NMM) horizon-split specular bands
 * - Blasphemous / Sea of Stars / Dead Cells / Metal Slug 32-bit Ordered 4x4 Bayer pixel micro-dithering,
 *   stepped pixel filigree, subsurface scattering (SSS) jade/gemstone caustics, and crisp pixel glint crosses.
 */

import Phaser from 'phaser';
import {
  computeGeometricHatAnchor,
  drawShapeCrestEmblem,
  drawShapeMatchedSeatCollar,
  getShapeCrownGeometry,
  traceShapeContourSpan,
} from './HatGeometryEngine';
import {
  EyeStyleId,
  HandStyleId,
  HatId,
  ShapeId,
  SkinPatternId,
} from '../types';

const INK = '#070914';

const BAYER_4X4: readonly number[] = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

function hexToRgb(hex: number): [number, number, number] {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

function shadeHexCss(hex: number, mult: number, lift = 0): string {
  const [r, g, b] = hexToRgb(hex);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `rgb(${clamp(r * mult + lift)},${clamp(g * mult + lift)},${clamp(b * mult + lift)})`;
}

/**
 * Stamps crisp Ordered 4x4 Bayer pixel micro-dithering across a rectangular region
 * (caller clips to any smooth vector contour first!).
 */
function fillBayerPixelBand(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  colA: string,
  colB: string,
  pxSize = 1.5
): void {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const cols = Math.max(1, Math.ceil(w / pxSize));
  const rows = Math.max(1, Math.ceil(h / pxSize));
  for (let ry = 0; ry < rows; ry++) {
    const t = rows <= 1 ? 0.5 : ry / (rows - 1);
    const bRow = (ry & 3) * 4;
    for (let rx = 0; rx < cols; rx++) {
      const thresh = (BAYER_4X4[bRow + (rx & 3)] + 0.5) / 16;
      ctx.fillStyle = t > thresh ? colB : colA;
      ctx.fillRect(x0 + rx * pxSize, y0 + ry * pxSize, pxSize + 0.15, pxSize + 0.15);
    }
  }
}

/**
 * Crisp 32-bit pixel-art 4-point specular glint cross.
 */
function drawPixelGlint(
  ctx: CanvasRenderingContext2D,
  gx: number,
  gy: number,
  arm = 3,
  coreCol = '#ffffff',
  haloCol = 'rgba(255,255,255,0.55)',
  p = 1.2
): void {
  ctx.fillStyle = haloCol;
  ctx.fillRect(gx - arm * p, gy - p * 0.5, arm * 2 * p, p);
  ctx.fillRect(gx - p * 0.5, gy - arm * p, p, arm * 2 * p);
  ctx.fillStyle = coreCol;
  ctx.fillRect(gx - p, gy - p, p * 2, p * 2);
}

/**
 * Faceted refractive gemstone cabochon (dark upper refractive crown + bright lower subsurface caustic + pixel glint).
 */
function drawFacetedGem(
  ctx: CanvasRenderingContext2D,
  gx: number,
  gy: number,
  rx: number,
  ry: number,
  deepCss: string,
  midCss: string,
  causticCss: string,
  lineW = 1.8
): void {
  ctx.save();
  const gg = ctx.createLinearGradient(gx, gy - ry, gx, gy + ry);
  gg.addColorStop(0, deepCss);
  gg.addColorStop(0.52, midCss);
  gg.addColorStop(1, causticCss);
  ctx.fillStyle = gg;
  ctx.strokeStyle = INK;
  ctx.lineWidth = lineW;
  ctx.beginPath();
  ctx.moveTo(gx, gy - ry);
  ctx.lineTo(gx + rx, gy);
  ctx.lineTo(gx, gy + ry);
  ctx.lineTo(gx - rx, gy);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Inner table facet
  ctx.fillStyle = causticCss;
  ctx.globalAlpha = 0.65;
  ctx.beginPath();
  ctx.moveTo(gx, gy + ry * 0.72);
  ctx.lineTo(gx + rx * 0.54, gy + ry * 0.08);
  ctx.lineTo(gx - rx * 0.54, gy + ry * 0.08);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  drawPixelGlint(ctx, gx - rx * 0.28, gy - ry * 0.34, 2.2, '#ffffff', causticCss, 1.0);
  ctx.restore();
}

// ============================================================================
// 1. HYPER-STYLIZED HULL SKINS (Vector NMM + Bayer Pixel Micro-Dither)
// ============================================================================
export function drawHyperStylizedSkinOverlay(
  ctx: CanvasRenderingContext2D,
  skin: SkinPatternId,
  cx: number,
  cy: number,
  rSpan: number,
  colorHex: number,
  accentHex: number,
  isBoss: boolean
): boolean {
  const sc = isBoss ? 1.85 : 1;
  const accentCss = shadeHexCss(accentHex, 1.05, 10);
  const accentBright = shadeHexCss(accentHex, 1.32, 52);
  const accentDeep = shadeHexCss(accentHex, 0.48, 0);
  const baseDeep = shadeHexCss(colorHex, 0.38, 0);

  switch (skin) {
    case 'damascus_steel': {
      // Forged Wootz Damascus folded carbon-steel topographic ripples + NMM chrome specular band!
      ctx.save();
      fillBayerPixelBand(
        ctx,
        cx - rSpan * 1.25,
        cy - rSpan * 1.25,
        rSpan * 2.5,
        rSpan * 2.5,
        'rgba(10, 14, 26, 0.42)',
        'rgba(30, 41, 59, 0.22)',
        2 * sc
      );

      for (let ring = 0; ring < 7; ring++) {
        const yOff = (-32 + ring * 10.5) * sc;
        ctx.beginPath();
        for (let sx = -48; sx <= 48; sx += 4) {
          const wave =
            Math.sin(sx * 0.14 + ring * 0.85) * 5.2 +
            Math.cos(sx * 0.27 - ring * 1.1) * 2.4;
          const px = cx + sx * sc;
          const py = cy + yOff + wave * sc;
          if (sx === -48) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = ring % 2 === 0 ? accentCss : 'rgba(7, 9, 20, 0.78)';
        ctx.lineWidth = (ring % 2 === 0 ? 2.4 : 3.1) * sc;
        ctx.stroke();

        if (ring % 2 === 0) {
          ctx.strokeStyle = accentBright;
          ctx.globalAlpha = 0.65;
          ctx.lineWidth = 0.95 * sc;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }

      // Diagonal NMM mirror-specular anvil flash across upper-left -> lower-right
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.52);
      const nmm = ctx.createLinearGradient(0, -14 * sc, 0, 14 * sc);
      nmm.addColorStop(0, 'rgba(255,255,255,0)');
      nmm.addColorStop(0.45, 'rgba(255,255,255,0.42)');
      nmm.addColorStop(0.52, 'rgba(7,9,20,0.35)');
      nmm.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = nmm;
      ctx.fillRect(-52 * sc, -14 * sc, 104 * sc, 28 * sc);
      ctx.restore();

      drawPixelGlint(ctx, cx - 18 * sc, cy - 18 * sc, 3, '#ffffff', accentBright, 1.3 * sc);
      drawPixelGlint(ctx, cx + 20 * sc, cy + 15 * sc, 2.5, '#ffffff', accentCss, 1.2 * sc);
      ctx.restore();
      return true;
    }

    case 'kintsugi_porcelain': {
      // Royal glazed ceramic sheen + 24K hammered pixel-gold kintsugi fracture seams!
      ctx.save();
      const glaze = ctx.createRadialGradient(
        cx - 14 * sc,
        cy - 18 * sc,
        3 * sc,
        cx,
        cy,
        48 * sc
      );
      glaze.addColorStop(0, 'rgba(255, 255, 255, 0.36)');
      glaze.addColorStop(0.55, 'rgba(241, 245, 249, 0.10)');
      glaze.addColorStop(1, 'rgba(7, 10, 24, 0.36)');
      ctx.fillStyle = glaze;
      ctx.fillRect(cx - rSpan * 1.3, cy - rSpan * 1.3, rSpan * 2.6, rSpan * 2.6);

      const seams: [number, number][][] = [
        [[-38, -24], [-18, -14], [-6, -18], [8, -10], [24, -22], [40, -18]],
        [[-6, -18], [-12, 4], [-22, 18], [-36, 26]],
        [[8, -10], [14, 10], [6, 22], [22, 34]],
        [[14, 10], [34, 14]],
      ];

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // Dark ceramic fracture bed
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4.2 * sc;
      for (const s of seams) {
        ctx.beginPath();
        s.forEach(([px, py], i) =>
          i === 0 ? ctx.moveTo(cx + px * sc, cy + py * sc) : ctx.lineTo(cx + px * sc, cy + py * sc)
        );
        ctx.stroke();
      }
      // 24K gold lacquer fill
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.5 * sc;
      for (const s of seams) {
        ctx.beginPath();
        s.forEach(([px, py], i) =>
          i === 0 ? ctx.moveTo(cx + px * sc, cy + py * sc) : ctx.lineTo(cx + px * sc, cy + py * sc)
        );
        ctx.stroke();
      }
      // Pixel-stepped white-gold specular beads along kintsugi joints
      for (const [gx, gy] of [[-18, -14], [-6, -18], [8, -10], [14, 10], [-12, 4], [6, 22]]) {
        ctx.fillStyle = '#fef9c3';
        ctx.fillRect(cx + (gx - 1.6) * sc, cy + (gy - 1.6) * sc, 3.2 * sc, 3.2 * sc);
        ctx.fillStyle = accentBright;
        ctx.fillRect(cx + (gx + 2.2) * sc, cy + (gy - 2.6) * sc, 1.8 * sc, 1.8 * sc);
      }
      drawPixelGlint(ctx, cx + 8 * sc, cy - 10 * sc, 3.2, '#ffffff', '#fef08a', 1.2 * sc);
      ctx.restore();
      return true;
    }

    case 'stained_cathedral': {
      // Gothic leaded-iron rose-window vector tracery + Bayer-dithered jewel glass panes!
      ctx.save();
      const jewelCols = [
        ['#e11d48', '#fb7185'],
        ['#0284c7', '#38bdf8'],
        ['#059669', '#34d399'],
        ['#d97706', '#facc15'],
        [accentDeep, accentBright],
        ['#7c3aed', '#c084fc'],
      ];

      for (let sector = 0; sector < 8; sector++) {
        const a0 = (sector * Math.PI) / 4;
        const a1 = a0 + Math.PI / 4;
        const [cDark, cLight] = jewelCols[sector % jewelCols.length];
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, 48 * sc, a0, a1);
        ctx.closePath();
        ctx.clip();
        fillBayerPixelBand(
          ctx,
          cx - 48 * sc,
          cy - 48 * sc,
          96 * sc,
          96 * sc,
          cDark,
          cLight,
          2.2 * sc
        );
        ctx.restore();
      }

      // Clear central face medallion so eyes remain 100% readable!
      ctx.fillStyle = baseDeep;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.arc(cx, cy - 2 * sc, 17 * sc, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      // Leaded iron Gothic ribs + concentric rose-window rings
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6 * sc;
      for (let sector = 0; sector < 8; sector++) {
        const a = (sector * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 17 * sc, cy - 2 * sc + Math.sin(a) * 17 * sc);
        ctx.lineTo(cx + Math.cos(a) * 48 * sc, cy + Math.sin(a) * 48 * sc);
        ctx.stroke();
      }
      for (const rad of [17, 32]) {
        ctx.beginPath();
        ctx.arc(cx, cy - (rad === 17 ? 2 : 0) * sc, rad * sc, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = accentBright;
      ctx.lineWidth = 1.0 * sc;
      ctx.beginPath();
      ctx.arc(cx, cy - 2 * sc, 17.5 * sc, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      return true;
    }

    case 'mecha_gundam': {
      // Hard-surface Valkyrie Mecha titanium armor plates, panel lines, pixel rivets & twin chest vents!
      ctx.save();
      // Upper titanium shoulder cowl + lower armored waist skirt
      ctx.fillStyle = 'rgba(241, 245, 249, 0.28)';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.0 * sc;
      ctx.beginPath();
      ctx.moveTo(cx - 44 * sc, cy - 16 * sc);
      ctx.lineTo(cx - 18 * sc, cy - 24 * sc);
      ctx.lineTo(cx + 18 * sc, cy - 24 * sc);
      ctx.lineTo(cx + 44 * sc, cy - 16 * sc);
      ctx.lineTo(cx + 44 * sc, cy - 42 * sc);
      ctx.lineTo(cx - 44 * sc, cy - 42 * sc);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Lower mecha reactor chest & twin golden louvers below face
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.beginPath();
      ctx.moveTo(cx - 38 * sc, cy + 12 * sc);
      ctx.lineTo(cx - 14 * sc, cy + 8 * sc);
      ctx.lineTo(cx + 14 * sc, cy + 8 * sc);
      ctx.lineTo(cx + 38 * sc, cy + 12 * sc);
      ctx.lineTo(cx + 34 * sc, cy + 38 * sc);
      ctx.lineTo(cx - 34 * sc, cy + 38 * sc);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Twin pixel-stepped yellow exhaust vents + central glowing cyan reactor diamond!
      for (const side of [-1, 1]) {
        const vx = cx + side * 20 * sc - 7 * sc;
        for (let bar = 0; bar < 3; bar++) {
          ctx.fillStyle = '#facc15';
          ctx.fillRect(vx, cy + (14 + bar * 5) * sc, 14 * sc, 2.8 * sc);
        }
      }
      drawFacetedGem(
        ctx,
        cx,
        cy + 21 * sc,
        6.5 * sc,
        8.5 * sc,
        '#0369a1',
        accentCss,
        '#e0f2fe',
        1.8 * sc
      );

      // Pixel micro-rivets along shoulder bevels
      ctx.fillStyle = accentBright;
      for (const rx of [-30, -22, 22, 30]) {
        ctx.fillRect(cx + rx * sc, cy - 29 * sc, 2.2 * sc, 2.2 * sc);
      }
      ctx.restore();
      return true;
    }

    case 'iridescent_pearl': {
      // Thin-film holographic interference bands + Bayer pixel micro-dither + prism sparkles!
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.42);
      const holoStops: [string, string][] = [
        ['rgba(56, 189, 248, 0.52)', 'rgba(244, 114, 182, 0.52)'],
        ['rgba(244, 114, 182, 0.52)', 'rgba(250, 204, 21, 0.48)'],
        ['rgba(250, 204, 21, 0.48)', 'rgba(52, 211, 153, 0.48)'],
        ['rgba(52, 211, 153, 0.48)', 'rgba(167, 139, 250, 0.52)'],
      ];
      const bandH = 22 * sc;
      for (let b = 0; b < holoStops.length; b++) {
        fillBayerPixelBand(
          ctx,
          -52 * sc,
          (-44 + b * 22) * sc,
          104 * sc,
          bandH,
          holoStops[b][0],
          holoStops[b][1],
          2.0 * sc
        );
      }
      // Mirror-white NMM horizon ribbon
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillRect(-52 * sc, -18 * sc, 104 * sc, 5 * sc);
      ctx.restore();

      drawPixelGlint(ctx, cx - 20 * sc, cy - 19 * sc, 3.5, '#ffffff', '#74f2ff', 1.25 * sc);
      drawPixelGlint(ctx, cx + 22 * sc, cy - 12 * sc, 2.8, '#ffffff', '#ff85a2', 1.15 * sc);
      drawPixelGlint(ctx, cx - 14 * sc, cy + 21 * sc, 3.0, '#ffffff', '#fef08a', 1.2 * sc);
      return true;
    }

    case 'celestial_runes': {
      // Engraved golden astrolabe rings + pixel-stepped constellation sigils & subsurface mana glow!
      ctx.save();
      ctx.fillStyle = 'rgba(10, 12, 32, 0.44)';
      ctx.fillRect(cx - rSpan * 1.3, cy - rSpan * 1.3, rSpan * 2.6, rSpan * 2.6);

      // Outer & inner golden astrolabe degree rings
      ctx.strokeStyle = accentBright;
      ctx.lineWidth = 1.8 * sc;
      ctx.beginPath();
      ctx.arc(cx, cy, 31 * sc, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = accentCss;
      ctx.lineWidth = 1.2 * sc;
      ctx.beginPath();
      ctx.arc(cx, cy, 24 * sc, 0, Math.PI * 2);
      ctx.stroke();

      // 8 pixel-stepped arcane rune ticks around the ring
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const rx = cx + Math.cos(a) * 27.5 * sc;
        const ry = cy + Math.sin(a) * 27.5 * sc;
        ctx.fillStyle = i % 2 === 0 ? '#fef08a' : '#74f2ff';
        ctx.fillRect(rx - 2 * sc, ry - 2 * sc, 4 * sc, 4 * sc);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(rx - 0.8 * sc, ry - 0.8 * sc, 1.6 * sc, 1.6 * sc);
      }
      ctx.restore();
      return true;
    }

    default:
      return false;
  }
}

// ============================================================================
// 2. HYPER-STYLIZED EYES (4 Styles × Live Expressions)
// ============================================================================
export function drawHyperStylizedEyes(
  ctx: CanvasRenderingContext2D,
  style: EyeStyleId,
  cx: number,
  ey: number,
  sep: number,
  fierce: boolean
): boolean {
  switch (style) {
    case 'sharingan_tomoe': {
      // Hyper-detailed scarlet kinetic iris + orbital ring + 3 razor vector-pixel tomoe crests!
      [-sep, sep].forEach((ox) => {
        const ex = cx + ox;
        // Crisp sclera rim
        ctx.fillStyle = '#f8fafc';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(ex, ey, 7.2, 7.8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Deep glowing crimson iris with Bayer-like dual tone
        const rg = ctx.createRadialGradient(ex, ey + 1, 1, ex, ey, 6.2);
        rg.addColorStop(0, '#ff4d6d');
        rg.addColorStop(0.65, '#e11d48');
        rg.addColorStop(1, '#7f1d1d');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(ex, ey, 5.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Thin ink kinetic orbital ring + 3 curved tomoe at 120°
        ctx.strokeStyle = INK;
        ctx.lineWidth = 0.95;
        ctx.beginPath();
        ctx.arc(ex, ey, 3.7, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = INK;
        for (let t = 0; t < 3; t++) {
          const a = (t * Math.PI * 2) / 3 - (fierce ? 0.35 : 0.85);
          const tx = ex + Math.cos(a) * 3.7;
          const ty = ey + Math.sin(a) * 3.7;
          ctx.beginPath();
          ctx.arc(tx, ty, 1.25, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.quadraticCurveTo(
            ex + Math.cos(a - 0.45) * 4.7,
            ey + Math.sin(a - 0.45) * 4.7,
            ex + Math.cos(a - 0.75) * 3.2,
            ey + Math.sin(a - 0.75) * 3.2
          );
          ctx.stroke();
        }

        // Obsidian pupil + pixel glass catchlight
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(ex, ey, 1.75, 0, Math.PI * 2);
        ctx.fill();
        drawPixelGlint(ctx, ex - 2.1, ey - 2.4, 1.8, '#ffffff', '#fecdd3', 1.0);
      });
      return true;
    }

    case 'mecha_hud': {
      // Dual hexagonal holographic targeting visors + pixel scanlines & lock-on reticle!
      [-sep, sep].forEach((ox) => {
        const ex = cx + ox;
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          const px = ex + Math.cos(a) * 8.2;
          const py = ey + Math.sin(a) * 6.8;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = '#04131d';
        ctx.fill();
        ctx.save();
        ctx.clip();
        fillBayerPixelBand(ctx, ex - 9, ey - 7, 18, 14, '#042f2e', '#0891b2', 1.6);
        ctx.restore();
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // Neon cyan inner hex rim + pixel targeting diamond
        ctx.strokeStyle = fierce ? '#facc15' : '#00f5d4';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(ex - 4.2, ey - 3.2, 8.4, 6.4);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(ex - 1.4, ey - 1.4, 2.8, 2.8);
        ctx.restore();
      });
      return true;
    }

    case 'celestial_eclipse': {
      // Obsidian void iris rimmed by a blazing 24K solar-eclipse corona + 4-point pixel star!
      [-sep, sep].forEach((ox) => {
        const ex = cx + ox;
        ctx.fillStyle = '#090b1a';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(ex, ey, 7.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Blazing solar corona ring
        const cg = ctx.createRadialGradient(ex, ey, 2.4, ex, ey, 6.6);
        cg.addColorStop(0, '#090b1a');
        cg.addColorStop(0.48, '#090b1a');
        cg.addColorStop(0.66, '#fef08a');
        cg.addColorStop(0.86, '#f59e0b');
        cg.addColorStop(1, '#78350f');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(ex, ey, 6.4, 0, Math.PI * 2);
        ctx.fill();

        drawPixelGlint(ctx, ex + (fierce ? 1.2 : 0), ey - 0.5, 3.2, '#ffffff', '#fef08a', 1.05);
      });
      return true;
    }

    case 'emerald_serpent': {
      // Refracting jewel-emerald draconic eyes + golden limbal ring + razor vertical slit pupil!
      [-sep, sep].forEach((ox, idx) => {
        const ex = cx + ox;
        const tilt = idx === 0 ? 0.14 : -0.14;
        ctx.save();
        ctx.translate(ex, ey);
        ctx.rotate(tilt);

        const eg = ctx.createLinearGradient(0, -7, 0, 7);
        eg.addColorStop(0, '#064e3b');
        eg.addColorStop(0.5, '#10b981');
        eg.addColorStop(1, '#a7f3d0');
        ctx.fillStyle = eg;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(0, 0, 7.4, 6.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Golden limbal ring
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.ellipse(0, 0, 5.4, 4.6, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Vertical draconic slit pupil
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.moveTo(0, -5.0);
        ctx.quadraticCurveTo(1.9, 0, 0, 5.0);
        ctx.quadraticCurveTo(-1.9, 0, 0, -5.0);
        ctx.fill();

        drawPixelGlint(ctx, -2.2, -2.0, 1.8, '#ffffff', '#fef08a', 1.0);
        ctx.restore();
      });
      return true;
    }

    default:
      return false;
  }
}

// ============================================================================
// 3. HYPER-STYLIZED GAUNTLETS / HANDS (36x36 Logical / 72x72 QHD)
// ============================================================================
export function drawHyperStylizedHand(
  ctx: CanvasRenderingContext2D,
  style: HandStyleId,
  cx: number,
  cy: number
): boolean {
  switch (style) {
    case 'damascus_gauntlet': {
      // Articulated Gothic fluted steel plate gauntlet + NMM chrome specular + 24K gold cuff!
      const steel = ctx.createLinearGradient(cx - 12, cy - 11, cx + 12, cy + 11);
      steel.addColorStop(0, '#f8fafc');
      steel.addColorStop(0.38, '#94a3b8');
      steel.addColorStop(0.52, '#1e293b');
      steel.addColorStop(0.78, '#cbd5e1');
      steel.addColorStop(1, '#475569');
      ctx.fillStyle = steel;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(cx - 12, cy - 7.5);
      ctx.lineTo(cx + 5, cy - 10.5);
      ctx.lineTo(cx + 13.5, cy - 5);
      ctx.lineTo(cx + 13.5, cy + 5);
      ctx.lineTo(cx + 5, cy + 10.5);
      ctx.lineTo(cx - 12, cy + 7.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Articulated plate lame grooves + golden wrist guard
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.6;
      for (const lx of [-2, 4]) {
        ctx.beginPath();
        ctx.moveTo(cx + lx, cy - 9);
        ctx.lineTo(cx + lx + 2, cy);
        ctx.lineTo(cx + lx, cy + 9);
        ctx.stroke();
      }
      ctx.fillStyle = '#facc15';
      ctx.fillRect(cx - 11.5, cy - 6.5, 4.2, 13);
      ctx.strokeRect(cx - 11.5, cy - 6.5, 4.2, 13);
      drawPixelGlint(ctx, cx + 2, cy - 5, 2.2, '#ffffff', '#e2e8f0', 1.0);
      return true;
    }

    case 'jade_talon': {
      // Translucent subsurface-scattered celadon jade dragon claw + 24K gold filigree cuff!
      const jade = ctx.createRadialGradient(cx + 2, cy + 2, 1.5, cx, cy, 13);
      jade.addColorStop(0, '#a7f3d0');
      jade.addColorStop(0.55, '#10b981');
      jade.addColorStop(1, '#064e3b');
      ctx.fillStyle = jade;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(cx - 11, cy - 7.5);
      ctx.lineTo(cx + 5, cy - 9.5);
      ctx.lineTo(cx + 15, cy - 6);
      ctx.lineTo(cx + 7, cy - 2);
      ctx.lineTo(cx + 15.5, cy + 0.5);
      ctx.lineTo(cx + 7, cy + 3.5);
      ctx.lineTo(cx + 14, cy + 7.5);
      ctx.lineTo(cx + 4, cy + 9.5);
      ctx.lineTo(cx - 11, cy + 7.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 24K gold cuff + ruby stud
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.roundRect(cx - 11.5, cy - 7.5, 5.5, 15, 2);
      ctx.fill();
      ctx.stroke();
      drawPixelGlint(ctx, cx + 1, cy - 3.5, 2.2, '#ffffff', '#a7f3d0', 1.0);
      return true;
    }

    case 'plasma_knuckle': {
      // Heavy gunmetal exo-fist + pixel-dithered incandescent cyan arc-reactor core!
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.7;
      ctx.beginPath();
      ctx.roundRect(cx - 11.5, cy - 10.5, 23, 21, 5.5);
      ctx.fill();
      ctx.stroke();

      // Twin front shock prongs
      ctx.fillStyle = '#94a3b8';
      for (const py of [-6.5, 2.5]) {
        ctx.fillRect(cx + 9.5, cy + py, 4.5, 4);
        ctx.strokeRect(cx + 9.5, cy + py, 4.5, 4);
      }

      // Glowing pixel-dithered cyan arc-reactor chamber
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, 5.6, 0, Math.PI * 2);
      ctx.clip();
      fillBayerPixelBand(ctx, cx - 6, cy - 6, 12, 12, '#0284c7', '#74f2ff', 1.5);
      ctx.restore();
      ctx.strokeStyle = '#00f5d4';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 5.6, 0, Math.PI * 2);
      ctx.stroke();
      drawPixelGlint(ctx, cx, cy, 2.5, '#ffffff', '#74f2ff', 1.0);
      return true;
    }

    case 'runic_hand': {
      // Sculpted obsidian monolith hand bound in 24K gold rune bands & violet sigil knuckles!
      ctx.fillStyle = '#141229';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.7;
      ctx.beginPath();
      ctx.moveTo(cx - 11, cy - 8.5);
      ctx.lineTo(cx + 8, cy - 10);
      ctx.lineTo(cx + 13, cy - 4);
      ctx.lineTo(cx + 13, cy + 4);
      ctx.lineTo(cx + 8, cy + 10);
      ctx.lineTo(cx - 11, cy + 8.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Golden rune band + 3 glowing pixel knuckle gems
      ctx.fillStyle = '#facc15';
      ctx.fillRect(cx - 4, cy - 9, 3.6, 18);
      for (const ky of [-5, 0, 5]) {
        ctx.fillStyle = '#c084fc';
        ctx.fillRect(cx + 6.5, cy + ky - 1.5, 3.2, 3.0);
      }
      drawPixelGlint(ctx, cx - 2.2, cy, 2.2, '#ffffff', '#fef08a', 1.0);
      return true;
    }

    default:
      return false;
  }
}

// ============================================================================
// 4. HYPER-STYLIZED HEADGEAR / HELMETS (84x56 Logical / 168x112 QHD, baseY = 40)
// ============================================================================
export function drawHyperStylizedHat(
  ctx: CanvasRenderingContext2D,
  hat: HatId,
  cx: number,
  baseY: number,
  drawCrownShadow: (halfW: number, drop?: number) => void,
  shape: ShapeId | 'boss_octa' = 'square'
): boolean {
  const geom = getShapeCrownGeometry(shape);
  const anchor = computeGeometricHatAnchor(shape, hat);
  const tx = cx + anchor.x;

  // Shape-conformed crown clip: hat only renders above the wearer's exact crown contour!
  // This makes every hat perfectly settle onto any silhouette with zero penetration.
  const crownClipHalfW = 44;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(tx - crownClipHalfW, baseY + 44);
  ctx.lineTo(tx - crownClipHalfW, baseY - 44);
  traceShapeContourSpan(ctx, tx, baseY, crownClipHalfW, geom, 1, 8, true);
  ctx.lineTo(tx + crownClipHalfW, baseY + 44);
  ctx.closePath();
  ctx.clip();
  switch (hat) {
    case 'valkyrie_wings': {
      drawCrownShadow(24, 3.8);

      // Swept multi-pinion alabaster & silver-cyan Valkyrie wings flanking left & right,
      // tilted by the shape's side-wall facet angle for per-shape conformity!
      for (const side of [-1, 1] as const) {
        ctx.save();
        ctx.translate(tx, baseY);
        ctx.rotate(side * geom.sideWallTiltRad * 0.5);
        const wg = ctx.createLinearGradient(side * 14, 0, side * 39, -28);
        wg.addColorStop(0, '#cbd5e1');
        wg.addColorStop(0.55, '#f8fafc');
        wg.addColorStop(1, '#74f2ff');
        ctx.fillStyle = wg;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.4;

        // 3 layered feather pinions per wing
        for (let p = 0; p < 3; p++) {
          const yLift = p * 6.5;
          const xSpan = 37 - p * 4;
          ctx.beginPath();
          ctx.moveTo(side * 15, -3 - p * 2.5);
          ctx.quadraticCurveTo(
            side * (24 + p * 2),
            -22 + yLift,
            side * xSpan,
            -29 + yLift
          );
          ctx.quadraticCurveTo(
            side * (xSpan - 4),
            -12 + yLift * 0.65,
            side * 16,
            1 - p * 2
          );
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }

      // Forged 24K NMM golden Nordic brow diadem hugging the brow line!
      const dg = ctx.createLinearGradient(tx - 22, baseY - 12, tx + 22, baseY + 4);
      dg.addColorStop(0, '#fef9c3');
      dg.addColorStop(0.4, '#facc15');
      dg.addColorStop(0.75, '#b45309');
      dg.addColorStop(1, '#fef08a');
      ctx.fillStyle = dg;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(tx - 22, baseY + 2.5);
      ctx.lineTo(tx - 18, baseY - 7);
      ctx.lineTo(tx - 7, baseY - 5);
      ctx.lineTo(tx, baseY - 16);
      ctx.lineTo(tx + 7, baseY - 5);
      ctx.lineTo(tx + 18, baseY - 7);
      ctx.lineTo(tx + 22, baseY + 2.5);
      ctx.quadraticCurveTo(tx, baseY - 1.5, tx - 22, baseY + 2.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Faceted royal sapphire center cabochon with shape crest emblem!
      drawFacetedGem(ctx, tx, baseY - 5.5, 4.4, 5.8, '#1e3a8a', '#2563eb', '#93c5fd', 1.8);
      drawShapeCrestEmblem(ctx, shape, tx, baseY - 5.5, 3.4, '#fef08a', INK);

      // Shape-matched seat collar so wings seat flush on every crown topology!
      drawShapeMatchedSeatCollar(ctx, tx, baseY, 24, geom, '#facc15', INK);
      ctx.restore();
      return true;
    }

    case 'oni_mask': {
      drawCrownShadow(23, 4.0);

      // Twin curved ivory-and-gold-ringed Oni bull horns rising from temples,
      // flared by the shape's side-wall tilt for per-shape conformity!
      for (const side of [-1, 1] as const) {
        ctx.save();
        ctx.translate(tx, baseY);
        ctx.rotate(side * geom.sideWallTiltRad * 0.5);
        const hg = ctx.createLinearGradient(side * 14, -6, side * 28, -32);
        hg.addColorStop(0, '#d6d3d1');
        hg.addColorStop(0.55, '#fef3c7');
        hg.addColorStop(1, '#44403c');
        ctx.fillStyle = hg;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(side * 13, -6);
        ctx.quadraticCurveTo(side * 30, -14, side * 27, -32);
        ctx.quadraticCurveTo(side * 19, -21, side * 7, -11);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Gold horn collar ring
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(side * 11, -8);
        ctx.lineTo(side * 18, -12);
        ctx.stroke();
        ctx.restore();
      }

      // Lacquered vermilion-crimson Oni war-visor crest with Bayer pixel lacquer shading
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(tx - 23, baseY + 3.5);
      ctx.quadraticCurveTo(tx - 22, baseY - 17, tx, baseY - 19);
      ctx.quadraticCurveTo(tx + 22, baseY - 17, tx + 23, baseY + 3.5);
      ctx.quadraticCurveTo(tx, baseY - 1.5, tx - 23, baseY + 3.5);
      ctx.closePath();
      ctx.save();
      ctx.clip();
      fillBayerPixelBand(ctx, tx - 24, baseY - 20, 48, 25, '#7f1d1d', '#ef4444', 1.8);
      ctx.restore();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.7;
      ctx.stroke();

      // Sculpted 24K gold demon brow ridge + third-eye gem + twin ivory fangs at temples!
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(tx - 16, baseY - 5);
      ctx.quadraticCurveTo(tx - 6, baseY - 11, tx, baseY - 6);
      ctx.quadraticCurveTo(tx + 6, baseY - 11, tx + 16, baseY - 5);
      ctx.stroke();

      for (const side of [-1, 1]) {
        ctx.fillStyle = '#fefce8';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(tx + side * 16, baseY + 0.5);
        ctx.lineTo(tx + side * 19, baseY + 7.5);
        ctx.lineTo(tx + side * 21.5, baseY + 1.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      drawFacetedGem(ctx, tx, baseY - 11.5, 3.2, 4.4, '#78350f', '#facc15', '#fef9c3', 1.6);
      drawShapeCrestEmblem(ctx, shape, tx, baseY - 11.5, 2.8, '#fefce8', INK);
      ctx.restore();

      // Shape-matched seat collar so the brow-visor grips cleanly on every crown!
      drawShapeMatchedSeatCollar(ctx, tx, baseY, 23, geom, '#facc15', INK);
      ctx.restore();
      return true;
    }

    case 'kitsune_mask': {
      drawCrownShadow(22, 3.6);

      // Shrine crimson braided silk cord hugging brow
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5.4;
      ctx.beginPath();
      ctx.moveTo(tx - 23, baseY + 3);
      ctx.quadraticCurveTo(tx, baseY - 2, tx + 23, baseY + 3);
      ctx.stroke();
      ctx.strokeStyle = '#e11d48';
      ctx.lineWidth = 2.8;
      ctx.stroke();

      // Porcelain-white & vermilion Cyber-Kitsune fox crest with tall pointed fox ears!
      for (const side of [-1, 1] as const) {
        ctx.fillStyle = '#f8fafc';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(tx + side * 6, baseY - 12);
        ctx.lineTo(tx + side * 22, baseY - 31);
        ctx.lineTo(tx + side * 21, baseY - 6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Vermilion inner ear flame
        ctx.fillStyle = '#f43f5e';
        ctx.beginPath();
        ctx.moveTo(tx + side * 10, baseY - 12);
        ctx.lineTo(tx + side * 19, baseY - 25);
        ctx.lineTo(tx + side * 18, baseY - 9);
        ctx.closePath();
        ctx.fill();
      }

      // Sculpted porcelain fox crown dome
      const pg = ctx.createLinearGradient(0, baseY - 20, 0, baseY + 3);
      pg.addColorStop(0, '#ffffff');
      pg.addColorStop(0.75, '#f1f5f9');
      pg.addColorStop(1, '#cbd5e1');
      ctx.fillStyle = pg;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(tx - 21, baseY + 1.5);
      ctx.quadraticCurveTo(tx - 18, baseY - 18, tx, baseY - 19);
      ctx.quadraticCurveTo(tx + 18, baseY - 18, tx + 21, baseY + 1.5);
      ctx.quadraticCurveTo(tx, baseY + 4.2, tx - 21, baseY + 1.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Glowing neon-cyan cyber fox eye-slits + vermilion sun seal + golden shrine bell!
      ctx.strokeStyle = '#00f5d4';
      ctx.lineWidth = 2.2;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(tx + side * 5, baseY - 5);
        ctx.quadraticCurveTo(tx + side * 10, baseY - 9, tx + side * 15, baseY - 6);
        ctx.stroke();
      }
      ctx.fillStyle = '#e11d48';
      ctx.beginPath();
      ctx.arc(tx, baseY - 11.5, 3.0, 0, Math.PI * 2);
      ctx.fill();
      drawPixelGlint(ctx, tx, baseY - 11.5, 2.0, '#ffffff', '#fecdd3', 0.9);
      drawShapeCrestEmblem(ctx, shape, tx, baseY - 11.5, 2.6, '#ffffff', INK);

      // Shape-matched seat collar so the brow cord grips cleanly on every crown!
      drawShapeMatchedSeatCollar(ctx, tx, baseY, 22, geom, '#e11d48', INK);
      ctx.restore();
      return true;
    }

    case 'plague_alchemist': {
      drawCrownShadow(27, 4.2);

      // Wide cordovan-leather brim underside
      ctx.fillStyle = '#1c1917';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(tx, baseY + 0.8, 31, 5.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Stitched dark leather alchemist crown with Bayer pixel grain
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(tx - 19, baseY);
      ctx.lineTo(tx - 14, baseY - 26);
      ctx.quadraticCurveTo(tx, baseY - 30, tx + 14, baseY - 26);
      ctx.lineTo(tx + 19, baseY);
      ctx.closePath();
      ctx.save();
      ctx.clip();
      fillBayerPixelBand(ctx, tx - 20, baseY - 30, 40, 31, '#44403c', '#1c1917', 1.8);
      ctx.restore();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.restore();

      // Crimson leather band + glowing emerald elixir phial tucked on left + twin brass alchemist goggles!
      ctx.fillStyle = '#7f1d1d';
      ctx.fillRect(tx - 18.5, baseY - 10, 37, 7.5);
      ctx.strokeRect(tx - 18.5, baseY - 10, 37, 7.5);

      // Emerald potion phial on side of hatband
      ctx.fillStyle = '#10b981';
      ctx.beginPath();
      ctx.roundRect(tx - 21, baseY - 17, 5.5, 11, 2);
      ctx.fill();
      ctx.stroke();
      drawPixelGlint(ctx, tx - 18.2, baseY - 13, 1.8, '#ffffff', '#6ee7b7', 0.9);

      // Twin brass-rimmed emerald alchemist lenses resting on the brow band!
      for (const gx of [tx - 7.5, tx + 7.5]) {
        ctx.fillStyle = '#d97706';
        ctx.beginPath();
        ctx.arc(gx, baseY - 7.5, 5.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        const lg = ctx.createRadialGradient(gx - 1, baseY - 8.5, 0.8, gx, baseY - 7.5, 4.2);
        lg.addColorStop(0, '#ecfdf5');
        lg.addColorStop(0.45, '#10b981');
        lg.addColorStop(1, '#064e3b');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(gx, baseY - 7.5, 3.9, 0, Math.PI * 2);
      ctx.fill();
      }
      drawShapeCrestEmblem(ctx, shape, tx, baseY - 7.5, 3.2, '#d97706', INK);

      // Shape-matched seat collar so the alchemist brim seats flush on every crown!
      drawShapeMatchedSeatCollar(ctx, tx, baseY, 27, geom, '#7f1d1d', INK);
      ctx.restore();
      return true;
    }

    // =========================================================================
    // V10 EXPANDED 14 MULTI-STYLE HATS (Realistic, Stylized, Vector, 256-Bit)
    // =========================================================================

    case 'leather_aviator': {
      // REALISTIC: Stitched cordovan bomber cap + cream shearling flaps + brass amber goggles!
      drawCrownShadow(23, 3.8);
      const lg = ctx.createLinearGradient(tx - 22, baseY - 22, tx + 22, baseY + 6);
      lg.addColorStop(0, '#9a5228');
      lg.addColorStop(0.48, '#6b3417');
      lg.addColorStop(1, '#3b1909');
      ctx.fillStyle = lg;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(tx - 22, baseY + 2);
      ctx.quadraticCurveTo(tx - 23, baseY - 19, tx, baseY - 21);
      ctx.quadraticCurveTo(tx + 23, baseY - 19, tx + 22, baseY + 2);
      ctx.lineTo(tx + 23, baseY + 10);
      ctx.lineTo(tx + 16, baseY + 8);
      ctx.quadraticCurveTo(tx, baseY - 1, tx - 16, baseY + 8);
      ctx.lineTo(tx - 23, baseY + 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Stitched leather panel seams
      ctx.strokeStyle = 'rgba(253, 224, 171, 0.45)';
      ctx.setLineDash([2.2, 2.2]);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(tx - 7, baseY - 19);
      ctx.quadraticCurveTo(tx - 9, baseY - 9, tx - 8, baseY - 1);
      ctx.moveTo(tx + 7, baseY - 19);
      ctx.quadraticCurveTo(tx + 9, baseY - 9, tx + 8, baseY - 1);
      ctx.stroke();
      ctx.setLineDash([]);

      // Warm cream shearling fleece brow roll
      const sg = ctx.createLinearGradient(0, baseY - 6, 0, baseY + 3);
      sg.addColorStop(0, '#fefce8');
      sg.addColorStop(0.65, '#fde68a');
      sg.addColorStop(1, '#d6b47c');
      ctx.fillStyle = sg;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.3;
      ctx.beginPath();
      ctx.roundRect(tx - 19, baseY - 5.5, 38, 7.2, 3.6);
      ctx.fill();
      ctx.stroke();

      // Brushed brass bridge + twin amber-tinted glass aviator goggles on upper crown
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(tx - 19, baseY - 11);
      ctx.lineTo(tx + 19, baseY - 11);
      ctx.stroke();
      for (const gx of [tx - 8.5, tx + 8.5]) {
        ctx.fillStyle = '#d97706';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.ellipse(gx, baseY - 11.5, 6.8, 5.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        const ag = ctx.createLinearGradient(gx - 4, baseY - 15, gx + 4, baseY - 8);
        ag.addColorStop(0, '#fef08a');
        ag.addColorStop(0.5, '#f59e0b');
        ag.addColorStop(1, '#78350f');
        ctx.fillStyle = ag;
        ctx.beginPath();
        ctx.ellipse(gx, baseY - 11.5, 4.8, 3.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.78)';
        ctx.fillRect(gx - 3, baseY - 13.8, 3.2, 1.5);
      }
      drawShapeCrestEmblem(ctx, shape, tx, baseY - 11.5, 3.0, '#d97706', INK);

      // Shape-matched seat collar so the aviator clamps cleanly on every crown!
      drawShapeMatchedSeatCollar(ctx, tx, baseY, 23, geom, '#6b3417', INK);
      ctx.restore();
      return true;
    }

    case 'beret_tactical': {
      // REALISTIC: Sculpted crimson spec-ops wool beret with realistic fold & silver flash insignia!
      drawCrownShadow(22, 3.6);
      const bg = ctx.createLinearGradient(tx - 24, baseY - 22, tx + 26, baseY + 2);
      bg.addColorStop(0, '#fb7185');
      bg.addColorStop(0.35, '#e11d48');
      bg.addColorStop(0.78, '#9f1239');
      bg.addColorStop(1, '#4c0519');
      ctx.fillStyle = bg;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(tx - 21, baseY - 1);
      ctx.bezierCurveTo(tx - 26, baseY - 19, tx - 2, baseY - 24, tx + 18, baseY - 17);
      ctx.bezierCurveTo(tx + 30, baseY - 12, tx + 28, baseY - 1, tx + 21, baseY + 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Realistic wool drape crease
      ctx.strokeStyle = 'rgba(76, 5, 25, 0.55)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(tx + 2, baseY - 11);
      ctx.quadraticCurveTo(tx + 14, baseY - 9, tx + 21, baseY - 3);
      ctx.stroke();

      // Fitted matte-black leather headband
      ctx.fillStyle = '#18181b';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(tx - 21.5, baseY + 2.4);
      ctx.quadraticCurveTo(tx, baseY - 1.4, tx + 21.5, baseY + 2.4);
      ctx.lineTo(tx + 21, baseY - 3.2);
      ctx.quadraticCurveTo(tx, baseY - 6.8, tx - 21, baseY - 3.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Brushed silver spec-ops shield flash + gold star over left brow
      drawFacetedGem(ctx, tx - 9, baseY - 9.5, 4.6, 5.8, '#334155', '#cbd5e1', '#ffffff', 1.8);
      drawPixelGlint(ctx, tx - 9, baseY - 10, 2.2, '#fef08a', '#facc15', 0.95);
      drawShapeCrestEmblem(ctx, shape, tx - 9, baseY - 9.5, 2.4, '#cbd5e1', INK);

      // Shape-matched seat collar so the beret headband grips cleanly on every crown!
      drawShapeMatchedSeatCollar(ctx, tx, baseY, 22, geom, '#e11d48', INK);
      ctx.restore();
      return true;
    }

    case 'cowboy_stetson': {
      // REALISTIC: Wide-swept saddle-tan felt Stetson with cattleman pinch & silver buckle!
      drawCrownShadow(29, 4.4);
      const fg = ctx.createLinearGradient(tx - 20, baseY - 27, tx + 20, baseY + 3);
      fg.addColorStop(0, '#f3c68f');
      fg.addColorStop(0.45, '#c68642');
      fg.addColorStop(0.85, '#8d5524');
      fg.addColorStop(1, '#5c3310');

      // Cattleman pinched crown
      ctx.fillStyle = fg;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(tx - 18.5, baseY);
      ctx.lineTo(tx - 14.5, baseY - 23);
      ctx.quadraticCurveTo(tx - 8, baseY - 27, tx, baseY - 21.5);
      ctx.quadraticCurveTo(tx + 8, baseY - 27, tx + 14.5, baseY - 23);
      ctx.lineTo(tx + 18.5, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Pinched side dimples
      ctx.fillStyle = 'rgba(72, 36, 10, 0.32)';
      for (const sx of [-7.5, 7.5]) {
        ctx.beginPath();
        ctx.ellipse(tx + sx, baseY - 15.5, 3.6, 5.5, sx < 0 ? 0.2 : -0.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Dark cordovan leather hatband + engraved sterling silver buckle
      ctx.fillStyle = '#3b1909';
      ctx.fillRect(tx - 18, baseY - 7.5, 36, 5.5);
      ctx.strokeRect(tx - 18, baseY - 7.5, 36, 5.5);
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.4;
      ctx.fillRect(tx - 4.5, baseY - 8.2, 9, 6.8);
      ctx.strokeRect(tx - 4.5, baseY - 8.2, 9, 6.8);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(tx - 1.8, baseY - 6.0, 3.6, 2.4);

      // Swept frontier Stetson brim curving up at outer wings!
      ctx.fillStyle = fg;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.7;
      ctx.beginPath();
      ctx.moveTo(tx - 35, baseY - 5.5);
      ctx.quadraticCurveTo(tx - 18, baseY + 3.8, tx, baseY + 2.2);
      ctx.quadraticCurveTo(tx + 18, baseY + 3.8, tx + 35, baseY - 5.5);
      ctx.quadraticCurveTo(tx + 22, baseY + 6.8, tx, baseY + 5.4);
      ctx.quadraticCurveTo(tx - 22, baseY + 6.8, tx - 35, baseY - 5.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      drawShapeCrestEmblem(ctx, shape, tx, baseY - 6.5, 3.0, '#facc15', INK);

      // Shape-matched seat collar so the Stetson brim seats flush on every crown!
      drawShapeMatchedSeatCollar(ctx, tx, baseY, 29, geom, '#c68642', INK);
      ctx.restore();
      return true;
    }

    case 'steampunk_tophat': {
      // REALISTIC: Tall brushed-mahogany & riveted copper Victorian stovepipe + brass gauge & cogs!
      drawCrownShadow(26, 4.0);
      const tg = ctx.createLinearGradient(tx - 18, baseY - 33, tx + 18, baseY);
      tg.addColorStop(0, '#7c3f23');
      tg.addColorStop(0.32, '#4a2515');
      tg.addColorStop(0.7, '#29150c');
      tg.addColorStop(1, '#5c2d18');
      ctx.fillStyle = tg;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(tx - 16.5, baseY);
      ctx.lineTo(tx - 19.5, baseY - 31);
      ctx.quadraticCurveTo(tx, baseY - 34.5, tx + 19.5, baseY - 31);
      ctx.lineTo(tx + 16.5, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Riveted copper band + interlocking brass clockwork gear & steam pressure gauge!
      const cg = ctx.createLinearGradient(tx - 17, 0, tx + 17, 0);
      cg.addColorStop(0, '#fed7aa');
      cg.addColorStop(0.45, '#d97706');
      cg.addColorStop(1, '#78350f');
      ctx.fillStyle = cg;
      ctx.fillRect(tx - 17, baseY - 10, 34, 8);
      ctx.strokeRect(tx - 17, baseY - 10, 34, 8);

      // Brass gear on right + pressure gauge on left
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(tx + 9.5, baseY - 14, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#29150c';
      ctx.beginPath();
      ctx.arc(tx + 9.5, baseY - 14, 2.0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fefce8';
      ctx.beginPath();
      ctx.arc(tx - 8.5, baseY - 14.5, 5.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(tx - 8.5, baseY - 14.5);
      ctx.lineTo(tx - 6, baseY - 17);
      ctx.stroke();

      // Rolled Victorian brim
      ctx.fillStyle = '#29150c';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(tx, baseY + 1.2, 26, 4.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      drawShapeCrestEmblem(ctx, shape, tx, baseY - 14, 2.8, '#facc15', INK);

      // Shape-matched seat collar so the tophat brim seats flush on every crown!
      drawShapeMatchedSeatCollar(ctx, tx, baseY, 26, geom, '#4a2515', INK);
      ctx.restore();
      return true;
    }

    case 'propeller_beanie': {
      // STYLIZED: Vivid multi-panel primary-color retro beanie + brass mast + rotor hub!
      drawCrownShadow(21, 3.6);
      // Left crimson panel, center gold panel, right cobalt panel
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.moveTo(tx - 20, baseY);
      ctx.quadraticCurveTo(tx - 20, baseY - 19, tx, baseY - 20);
      ctx.lineTo(tx - 7, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#3b82f6';
      ctx.beginPath();
      ctx.moveTo(tx + 20, baseY);
      ctx.quadraticCurveTo(tx + 20, baseY - 19, tx, baseY - 20);
      ctx.lineTo(tx + 7, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(tx - 8, baseY);
      ctx.quadraticCurveTo(tx - 8, baseY - 19, tx, baseY - 20.5);
      ctx.quadraticCurveTo(tx + 8, baseY - 19, tx + 8, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Ribbed emerald-cyan knit cuff
      ctx.fillStyle = '#10b981';
      ctx.beginPath();
      ctx.roundRect(tx - 21, baseY - 4.5, 42, 6.8, 3.2);
      ctx.fill();
      ctx.stroke();

      // Brass spindle mast + subtle static blade silhouette (animated live in ExpressiveRig!)
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(tx - 2.2, baseY - 28, 4.4, 8.5);
      ctx.strokeRect(tx - 2.2, baseY - 28, 4.4, 8.5);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.beginPath();
      ctx.ellipse(tx, baseY - 28.5, 18, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(tx, baseY - 28.5, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      drawShapeCrestEmblem(ctx, shape, tx, baseY - 4.5, 2.6, '#facc15', INK);

      // Shape-matched seat collar so the beanie cuff grips cleanly on every crown!
      drawShapeMatchedSeatCollar(ctx, tx, baseY, 21, geom, '#10b981', INK);
      ctx.restore();
      return true;
    }

    case 'inferno_crown': {
      // STYLIZED MYTHIC: Jagged obsidian demon-emperor circlet with roaring solar-fire spires!
      drawCrownShadow(23, 4.0);
      // Inner roaring solar-fire aura behind obsidian crown
      const fg = ctx.createLinearGradient(0, baseY - 35, 0, baseY - 4);
      fg.addColorStop(0, '#fef9c3');
      fg.addColorStop(0.42, '#fb923c');
      fg.addColorStop(0.85, '#dc2626');
      fg.addColorStop(1, '#7f1d1d');
      ctx.fillStyle = fg;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.3;
      ctx.beginPath();
      ctx.moveTo(tx - 18, baseY - 4);
      ctx.quadraticCurveTo(tx - 24, baseY - 22, tx - 12, baseY - 31);
      ctx.lineTo(tx - 6, baseY - 19);
      ctx.quadraticCurveTo(tx, baseY - 38, tx + 1, baseY - 35);
      ctx.lineTo(tx + 7, baseY - 19);
      ctx.quadraticCurveTo(tx + 22, baseY - 30, tx + 18, baseY - 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Jagged blackened-obsidian circlet with glowing magma veins
      ctx.fillStyle = '#18181b';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(tx - 22, baseY + 2.5);
      ctx.lineTo(tx - 20, baseY - 14);
      ctx.lineTo(tx - 11, baseY - 6);
      ctx.lineTo(tx, baseY - 20);
      ctx.lineTo(tx + 11, baseY - 6);
      ctx.lineTo(tx + 20, baseY - 14);
      ctx.lineTo(tx + 22, baseY + 2.5);
      ctx.quadraticCurveTo(tx, baseY - 1.5, tx - 22, baseY + 2.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Molten magma vein trim + solar ruby core
      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(tx - 18, baseY - 2);
      ctx.lineTo(tx - 11, baseY - 4.5);
      ctx.lineTo(tx, baseY - 14);
      ctx.lineTo(tx + 11, baseY - 4.5);
      ctx.lineTo(tx + 18, baseY - 2);
      ctx.stroke();
      drawFacetedGem(ctx, tx, baseY - 6.5, 4.4, 5.8, '#991b1b', '#f97316', '#fef08a', 1.8);
      drawShapeCrestEmblem(ctx, shape, tx, baseY - 6.5, 2.8, '#f97316', INK);

      // Shape-matched seat collar so the obsidian circlet seats flush on every crown!
      drawShapeMatchedSeatCollar(ctx, tx, baseY, 23, geom, '#7f1d1d', INK);
      ctx.restore();
      return true;
    }

    case 'glacial_diadem': {
      // STYLIZED MYTHIC: Subsurface-scattered permafrost crystal spires + platinum frost brow!
      drawCrownShadow(22, 3.8);
      const spires: [number, number, number, number][] = [
        [-17, -19, 5.5, -0.26],
        [-9, -27, 6.2, -0.12],
        [0, -34, 7.4, 0],
        [9, -27, 6.2, 0.12],
        [17, -19, 5.5, 0.26],
      ];
      for (const [ox, topY, halfW, tilt] of spires) {
        ctx.save();
        ctx.translate(tx + ox, baseY - 3);
        ctx.rotate(tilt);
        const ig = ctx.createLinearGradient(0, topY + 3, 0, 2);
        ig.addColorStop(0, '#ffffff');
        ig.addColorStop(0.38, '#7dd3fc');
        ig.addColorStop(0.78, '#0284c7');
        ig.addColorStop(1, '#1e3a8a');
        ctx.fillStyle = ig;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-halfW, 2);
        ctx.lineTo(-halfW * 0.55, topY * 0.65);
        ctx.lineTo(0, topY);
        ctx.lineTo(halfW * 0.55, topY * 0.65);
        ctx.lineTo(halfW, 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Inner refractive crystal facet line
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(0, topY + 2);
        ctx.lineTo(0, 0);
        ctx.stroke();
        ctx.restore();
      }

      // Forged platinum-silver frost diadem band
      const pg = ctx.createLinearGradient(tx - 21, 0, tx + 21, 0);
      pg.addColorStop(0, '#f8fafc');
      pg.addColorStop(0.5, '#bae6fd');
      pg.addColorStop(1, '#475569');
      ctx.fillStyle = pg;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(tx - 21.5, baseY + 2.5);
      ctx.quadraticCurveTo(tx, baseY - 3.5, tx + 21.5, baseY + 2.5);
      ctx.lineTo(tx + 20, baseY - 4);
      ctx.quadraticCurveTo(tx, baseY - 8.5, tx - 20, baseY - 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      drawFacetedGem(ctx, tx, baseY - 3.5, 4.2, 5.4, '#0369a1', '#38bdf8', '#ffffff', 1.7);
      drawPixelGlint(ctx, tx, baseY - 30, 2.6, '#ffffff', '#7dd3fc', 1.0);
      drawShapeCrestEmblem(ctx, shape, tx, baseY - 3.5, 2.6, '#bae6fd', INK);

      // Shape-matched seat collar so the platinum diadem seats flush on every crown!
      drawShapeMatchedSeatCollar(ctx, tx, baseY, 22, geom, '#475569', INK);
      ctx.restore();
      return true;
    }

    case 'astral_orrery': {
      // STYLIZED MYTHIC: Sacred celestial astrolabe crown with miniature golden sun + tilted rings!
      drawCrownShadow(21, 3.6);
      // Tilted brass astrolabe ellipse behind & around floating sun core
      ctx.save();
      ctx.translate(tx, baseY - 21);
      ctx.rotate(-0.22);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4.4;
      ctx.beginPath();
      ctx.ellipse(0, 0, 24, 7.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.1;
      ctx.stroke();
      ctx.restore();

      // Floating miniature golden sun sphere above crown
      const sg = ctx.createRadialGradient(tx - 2, baseY - 23, 1, tx, baseY - 21, 8.5);
      sg.addColorStop(0, '#ffffff');
      sg.addColorStop(0.45, '#fde047');
      sg.addColorStop(1, '#d97706');
      ctx.fillStyle = sg;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(tx, baseY - 21, 7.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      drawPixelGlint(ctx, tx - 2, baseY - 23, 2.4, '#ffffff', '#fef08a', 1.0);

      // Deep indigo & 24K gold celestial brow sanctuary circlet
      ctx.fillStyle = '#1e1b4b';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(tx - 21, baseY + 2.5);
      ctx.lineTo(tx - 18, baseY - 8);
      ctx.lineTo(tx - 8, baseY - 4.5);
      ctx.lineTo(tx, baseY - 12);
      ctx.lineTo(tx + 8, baseY - 4.5);
      ctx.lineTo(tx + 18, baseY - 8);
      ctx.lineTo(tx + 21, baseY + 2.5);
      ctx.quadraticCurveTo(tx, baseY - 1.5, tx - 21, baseY + 2.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      drawShapeCrestEmblem(ctx, shape, tx, baseY + 2.5, 2.6, '#facc15', INK);

      // Shape-matched seat collar so the astrolabe circlet seats flush on every crown!
      drawShapeMatchedSeatCollar(ctx, tx, baseY, 21, geom, '#1e1b4b', INK);
      ctx.restore();
      return true;
    }

    case 'vector_visor': {
      // VECTOR: Razor-clean geometric hard-surface obsidian & cyan-laser HUD visor!
      drawCrownShadow(22, 3.2);
      // Matte-obsidian chamfered brow chassis
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(tx - 24, baseY - 6);
      ctx.lineTo(tx - 17, baseY - 13);
      ctx.lineTo(tx + 17, baseY - 13);
      ctx.lineTo(tx + 24, baseY - 6);
      ctx.lineTo(tx + 22, baseY + 5);
      ctx.lineTo(tx + 15, baseY + 2);
      ctx.lineTo(tx - 15, baseY + 2);
      ctx.lineTo(tx - 22, baseY + 5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Razor-sharp glowing cyan-to-magenta hard-light wrap lens
      const vg = ctx.createLinearGradient(tx - 21, baseY - 8, tx + 21, baseY + 4);
      vg.addColorStop(0, '#00f5d4');
      vg.addColorStop(0.55, '#0ea5e9');
      vg.addColorStop(1, '#ec4899');
      ctx.fillStyle = vg;
      ctx.beginPath();
      ctx.moveTo(tx - 21, baseY - 4.5);
      ctx.lineTo(tx - 14, baseY - 8.5);
      ctx.lineTo(tx + 14, baseY - 8.5);
      ctx.lineTo(tx + 21, baseY - 4.5);
      ctx.lineTo(tx + 18, baseY + 3.8);
      ctx.lineTo(tx + 4, baseY + 1.2);
      ctx.lineTo(tx, baseY + 4.0);
      ctx.lineTo(tx - 4, baseY + 1.2);
      ctx.lineTo(tx - 18, baseY + 3.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Crisp geometric diagonal specular slash + HUD chevrons
      ctx.fillStyle = 'rgba(255,255,255,0.82)';
      ctx.beginPath();
      ctx.moveTo(tx - 12, baseY - 7.5);
      ctx.lineTo(tx - 6, baseY - 7.5);
      ctx.lineTo(tx - 10, baseY + 1.5);
      ctx.lineTo(tx - 15, baseY + 1.5);
      ctx.closePath();
      ctx.fill();
      drawShapeCrestEmblem(ctx, shape, tx, baseY + 4.0, 2.4, '#00f5d4', INK);

      // Shape-matched seat collar so the hard-light visor grips cleanly on every crown!
      drawShapeMatchedSeatCollar(ctx, tx, baseY, 22, geom, '#0ea5e9', INK);
      ctx.restore();
      return true;
    }

    case 'mecha_v_crest': {
      // VECTOR: Iconic Gundam-style white-titanium & cobalt mecha forehead unit + gold V-fin blades!
      drawCrownShadow(22, 3.6);
      // Cobalt & white-titanium armored forehead cowl
      ctx.fillStyle = '#1d4ed8';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(tx - 22, baseY + 2.5);
      ctx.lineTo(tx - 19, baseY - 12);
      ctx.lineTo(tx, baseY - 16);
      ctx.lineTo(tx + 19, baseY - 12);
      ctx.lineTo(tx + 22, baseY + 2.5);
      ctx.lineTo(tx, baseY - 1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Swept razor-geometric 24K gold V-antenna blades!
      const ag = ctx.createLinearGradient(tx - 34, baseY - 34, tx + 34, baseY - 8);
      ag.addColorStop(0, '#fef9c3');
      ag.addColorStop(0.45, '#facc15');
      ag.addColorStop(1, '#d97706');
      ctx.fillStyle = ag;
      for (const side of [-1, 1] as const) {
        ctx.beginPath();
        ctx.moveTo(tx + side * 3, baseY - 9);
        ctx.lineTo(tx + side * 35, baseY - 31);
        ctx.lineTo(tx + side * 29, baseY - 20);
        ctx.lineTo(tx + side * 15, baseY - 12);
        ctx.lineTo(tx + side * 24, baseY - 14);
        ctx.lineTo(tx + side * 6, baseY - 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Central white-titanium pentagon sensor housing + glowing emerald main camera!
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(tx, baseY - 19);
      ctx.lineTo(tx + 6.5, baseY - 12);
      ctx.lineTo(tx + 4.5, baseY - 2);
      ctx.lineTo(tx - 4.5, baseY - 2);
      ctx.lineTo(tx - 6.5, baseY - 12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      drawFacetedGem(ctx, tx, baseY - 9.5, 3.4, 4.8, '#065f46', '#10b981', '#a7f3d0', 1.6);
      drawShapeCrestEmblem(ctx, shape, tx, baseY - 9.5, 2.6, '#a7f3d0', INK);

      // Shape-matched seat collar so the mecha cowl clamps cleanly on every crown!
      drawShapeMatchedSeatCollar(ctx, tx, baseY, 22, geom, '#1d4ed8', INK);
      ctx.restore();
      return true;
    }

    case 'holo_cyber_halo': {
      // VECTOR MYTHIC: Floating segmented hard-light cyan & magenta geometric halo + diamond nodes!
      // Subtle cyan projection glow on crown
      const hg = ctx.createRadialGradient(tx, baseY - 20, 4, tx, baseY - 20, 30);
      hg.addColorStop(0, 'rgba(0, 245, 212, 0.34)');
      hg.addColorStop(0.6, 'rgba(236, 72, 153, 0.16)');
      hg.addColorStop(1, 'rgba(0, 245, 212, 0)');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.ellipse(tx, baseY - 20, 31, 14, 0, 0, Math.PI * 2);
      ctx.fill();

      // Outer chamfered segmented hard-light octagon halo
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5.4;
      ctx.beginPath();
      ctx.ellipse(tx, baseY - 21, 25, 7.2, 0, 0, Math.PI * 2);
      ctx.stroke();

      const lg = ctx.createLinearGradient(tx - 26, 0, tx + 26, 0);
      lg.addColorStop(0, '#00f5d4');
      lg.addColorStop(0.5, '#ffffff');
      lg.addColorStop(1, '#ff2a85');
      ctx.strokeStyle = lg;
      ctx.lineWidth = 2.8;
      ctx.stroke();

      // 4 floating geometric hard-light emitter diamonds around the halo
      for (const [dx, dy, col] of [
        [-27, -21, '#00f5d4'],
        [27, -21, '#ff2a85'],
        [0, -29.5, '#ffffff'],
        [0, -12.5, '#74f2ff'],
      ] as const) {
        ctx.fillStyle = col;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(tx + dx, baseY + dy - 4);
        ctx.lineTo(tx + dx + 3.5, baseY + dy);
        ctx.lineTo(tx + dx, baseY + dy + 4);
        ctx.lineTo(tx + dx - 3.5, baseY + dy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      drawShapeCrestEmblem(ctx, shape, tx, baseY - 21, 3.0, '#ffffff', INK);

      // Shape-matched seat collar so the hard-light halo floats cleanly above every crown!
      drawShapeMatchedSeatCollar(ctx, tx, baseY, 25, geom, '#00f5d4', INK);
      ctx.restore();
      return true;
    }

    case 'pixel_knight': {
      // PIXEL_256: Authentic stepped 2px pixel-grid crusader great-helm + crimson pixel plume!
      drawCrownShadow(21, 3.6);
      const P = 2;
      const pxRect = (gx: number, gy: number, gw: number, gh: number, col: string) => {
        ctx.fillStyle = col;
        ctx.fillRect(Math.round(tx + gx * P), Math.round(baseY + gy * P), gw * P, gh * P);
      };
      // Stepped crimson pixel plume arcing off top of helm
      pxRect(-3, -17, 6, 2, INK);
      pxRect(-2, -16, 5, 2, '#ef4444');
      pxRect(1, -15, 6, 2, '#dc2626');
      pxRect(4, -13, 5, 3, '#991b1b');
      pxRect(-1, -17, 3, 1, '#fda4af');

      // Stepped dark-ink outer silhouette of crusader helm
      pxRect(-10, -12, 20, 14, INK);
      pxRect(-8, -14, 16, 2, INK);
      // Bayer-dithered brushed steel helm dome
      fillBayerPixelBand(ctx, tx - 9 * P, baseY - 13 * P, 18 * P, 14 * P, '#cbd5e1', '#64748b', P);
      // Bright steel highlight column on left
      pxRect(-7, -12, 3, 11, '#f8fafc');
      // 24K brass pixel cross-guard on faceplate & brow
      pxRect(-9, -6, 18, 2, '#facc15');
      pxRect(-1, -12, 2, 12, '#facc15');
      pxRect(-1, -6, 2, 2, '#fef9c3');
      // Dark iron visor eye-slits
      pxRect(-7, -4, 5, 2, INK);
      pxRect(2, -4, 5, 2, INK);
      drawShapeCrestEmblem(ctx, shape, tx, baseY - 4, 3.0, '#f8fafc', INK);

      // Shape-matched seat collar so the great-helm seats flush on every crown!
      drawShapeMatchedSeatCollar(ctx, tx, baseY, 21, geom, '#cbd5e1', INK);
      ctx.restore();
      return true;
    }

    case 'pixel_arcade_king': {
      // PIXEL_256 RARE: Chunky 256-bit arcade-cabinet neon-violet & 24K gold pixel crown + coin LED!
      drawCrownShadow(22, 3.8);
      const P = 2;
      const pxRect = (gx: number, gy: number, gw: number, gh: number, col: string) => {
        ctx.fillStyle = col;
        ctx.fillRect(Math.round(tx + gx * P), Math.round(baseY + gy * P), gw * P, gh * P);
      };
      // Stepped 5-prong pixel crown outline
      pxRect(-11, -9, 22, 11, INK);
      pxRect(-11, -14, 4, 5, INK);
      pxRect(-5, -12, 3, 3, INK);
      pxRect(-2, -16, 4, 7, INK);
      pxRect(2, -12, 3, 3, INK);
      pxRect(7, -14, 4, 5, INK);

      // 256-bit Bayer gold crown body
      fillBayerPixelBand(ctx, tx - 10 * P, baseY - 8 * P, 20 * P, 9 * P, '#fde047', '#ca8a04', P);
      pxRect(-10, -13, 2, 5, '#fef08a');
      pxRect(-1, -15, 2, 7, '#fef08a');
      pxRect(8, -13, 2, 5, '#eab308');

      // Arcade neon-violet pixel band + glowing cyan/magenta pixel LEDs + 1UP coin slot!
      pxRect(-10, -4, 20, 3, '#3b0764');
      pxRect(-8, -3, 2, 2, '#00f5d4');
      pxRect(6, -3, 2, 2, '#ff2a85');
      pxRect(-2, -6, 4, 5, INK);
      pxRect(-1, -5, 2, 3, '#00f5d4');
      pxRect(-10, -15, 2, 2, '#ff2a85');
      pxRect(-1, -17, 2, 2, '#00f5d4');
      pxRect(8, -15, 2, 2, '#ff2a85');
      drawShapeCrestEmblem(ctx, shape, tx, baseY - 6, 3.0, '#fde047', INK);

      // Shape-matched seat collar so the arcade pixel crown seats flush on every crown!
      drawShapeMatchedSeatCollar(ctx, tx, baseY, 22, geom, '#3b0764', INK);
      ctx.restore();
      return true;
    }

    case 'pixel_glitch_god': {
      // PIXEL_256 MYTHIC: Reality-tearing RGB-split sovereign pixel crown + corrupted scanlines!
      drawCrownShadow(22, 3.8);
      const P = 2;
      const pxRect = (gx: number, gy: number, gw: number, gh: number, col: string) => {
        ctx.fillStyle = col;
        ctx.fillRect(Math.round(tx + gx * P), Math.round(baseY + gy * P), gw * P, gh * P);
      };
      // Offset RGB chromatic ghost crowns (-2px cyan left, +2px magenta right!)
      pxRect(-13, -12, 5, 9, 'rgba(0, 245, 212, 0.78)');
      pxRect(-3, -17, 4, 12, 'rgba(0, 245, 212, 0.72)');
      pxRect(9, -12, 5, 9, 'rgba(255, 42, 133, 0.78)');
      pxRect(0, -16, 4, 11, 'rgba(255, 42, 133, 0.72)');

      // Obsidian void core pixel crown
      pxRect(-11, -10, 22, 12, INK);
      pxRect(-10, -14, 3, 5, INK);
      pxRect(-2, -18, 4, 9, INK);
      pxRect(7, -14, 3, 5, INK);

      fillBayerPixelBand(ctx, tx - 10 * P, baseY - 9 * P, 20 * P, 10 * P, '#1e1b4b', '#090d16', P);
      // White-hot reality-rift pixel spires & scanline tears
      pxRect(-9, -13, 2, 8, '#00f5d4');
      pxRect(-1, -17, 2, 12, '#ffffff');
      pxRect(7, -13, 2, 8, '#ff2a85');
      // Horizontal glitch scanline tears
      pxRect(-14, -7, 8, 1, '#00f5d4');
      pxRect(6, -5, 9, 1, '#ff2a85');
      pxRect(-5, -3, 10, 1, '#fde047');
      // Floating corrupted pixel blocks above spires
      pxRect(-12, -17, 2, 2, '#00f5d4');
      pxRect(10, -17, 2, 2, '#ff2a85');
      pxRect(0, -20, 2, 2, '#ffffff');
      drawShapeCrestEmblem(ctx, shape, tx, baseY - 6, 3.0, '#ffffff', INK);

      // Shape-matched seat collar so the glitch-god crown seats flush on every crown!
      drawShapeMatchedSeatCollar(ctx, tx, baseY, 22, geom, '#1e1b4b', INK);
      ctx.restore();
      return true;
    }

    default:
      return false;
  }
}

// ============================================================================
// 5. HYPER-STYLIZED AURA MOTE SPRITES (28x28 Logical / 56x56 QHD)
// ============================================================================
export function generateHyperStylizedAuraMotes(
  scene: Phaser.Scene,
  makeHD: (
    scene: Phaser.Scene,
    key: string,
    w: number,
    h: number,
    drawFn: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
  ) => void
): void {
  // 1. Bloodmoon Oni Scarlet Ukiyo-e Spirit Flame
  makeHD(scene, 'aura_mote_crimson_oni', 28, 28, (ctx) => {
    ctx.beginPath();
    ctx.moveTo(14, 2);
    ctx.bezierCurveTo(24, 8, 24, 21, 14, 26);
    ctx.bezierCurveTo(4, 21, 5, 10, 11, 6);
    ctx.quadraticCurveTo(13, 10, 14, 2);
    ctx.fillStyle = '#e11d48';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Inner obsidian demon-ink core + gold rim
    ctx.beginPath();
    ctx.arc(14, 16, 4.6, 0, Math.PI * 2);
    ctx.fillStyle = '#090b18';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = '#facc15';
    ctx.stroke();
    drawPixelGlint(ctx, 14, 8, 1.8, '#ffffff', '#fda4af', 1.0);
  });

  // 2. Alchemist Vitae Faceted Emerald Crystal Shard
  makeHD(scene, 'aura_mote_emerald_alchemy', 28, 28, (ctx) => {
    drawFacetedGem(ctx, 14, 14, 8.5, 11.5, '#064e3b', '#10b981', '#a7f3d0', 2.0);
  });

  // 3. Chronos Sigils 24K Astrolabe Rune Ring
  makeHD(scene, 'aura_mote_astral_runes', 28, 28, (ctx) => {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.arc(14, 14, 9.5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(14 + Math.cos(a) * 9.5 - 1.5, 14 + Math.sin(a) * 9.5 - 1.5, 3, 3);
    }
    drawPixelGlint(ctx, 14, 14, 3.2, '#ffffff', '#38bdf8', 1.1);
  });

  // 4. Hyper-Prism Refracting RGB Holo Octahedron
  makeHD(scene, 'aura_mote_prismatic_glitch', 28, 28, (ctx) => {
    // Chromatic offset ghost facets
    ctx.fillStyle = '#00f5d4';
    ctx.fillRect(4, 12, 5, 4);
    ctx.fillStyle = '#ff2a85';
    ctx.fillRect(19, 12, 5, 4);
    drawFacetedGem(ctx, 14, 14, 8.0, 10.5, '#7c3aed', '#ec4899', '#74f2ff', 2.0);
  });

  // 5. Animated Hat Overlay & Micro-Mote Sprites (zero-GC live motion on animated hats!)
  makeHD(scene, 'hat_fx_propeller', 52, 14, (ctx) => {
    // Twin-blade crimson & gold spinner + chrome hub cap
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.0;
    const lg = ctx.createLinearGradient(2, 7, 50, 7);
    lg.addColorStop(0, '#ef4444');
    lg.addColorStop(0.45, '#fde047');
    lg.addColorStop(0.55, '#fde047');
    lg.addColorStop(1, '#38bdf8');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.ellipse(14, 7, 12, 3.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(38, 7, 12, 3.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(26, 7, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });

  makeHD(scene, 'hat_fx_orrery_ring', 64, 24, (ctx) => {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.ellipse(32, 12, 27, 7.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    // Orbiting twin pearl moons
    for (const [mx, my, col] of [
      [5, 12, '#74f2ff'],
      [59, 12, '#fef08a'],
    ] as const) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(mx, my, 3.0, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  makeHD(scene, 'hat_fx_holo_ring', 64, 22, (ctx) => {
    ctx.setLineDash([7, 4]);
    ctx.strokeStyle = '#00f5d4';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(32, 11, 27, 6.8, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ff2a85';
    ctx.fillRect(4, 9, 4, 4);
    ctx.fillStyle = '#00f5d4';
    ctx.fillRect(56, 9, 4, 4);
  });

  makeHD(scene, 'hat_fx_flame_tongue', 20, 26, (ctx) => {
    const fg = ctx.createLinearGradient(10, 2, 10, 24);
    fg.addColorStop(0, '#ffffff');
    fg.addColorStop(0.38, '#fde047');
    fg.addColorStop(0.75, '#f97316');
    fg.addColorStop(1, '#dc2626');
    ctx.fillStyle = fg;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(10, 2);
    ctx.bezierCurveTo(18, 9, 18, 20, 10, 24);
    ctx.bezierCurveTo(2, 20, 2, 9, 10, 2);
    ctx.fill();
    ctx.stroke();
  });

  makeHD(scene, 'hat_fx_glitch_shard', 24, 10, (ctx) => {
    ctx.fillStyle = '#00f5d4';
    ctx.fillRect(1, 1, 14, 4);
    ctx.fillStyle = '#ff2a85';
    ctx.fillRect(9, 5, 14, 4);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(6, 3, 10, 3);
  });

  makeHD(scene, 'hat_fx_spark_mote', 16, 16, (ctx) => {
    drawPixelGlint(ctx, 8, 8, 3.2, '#ffffff', 'rgba(255,255,255,0.75)', 1.25);
  });
}
