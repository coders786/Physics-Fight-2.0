import Phaser from 'phaser';
import { ArenaId } from '../types';
import { packProceduralCanvas } from './ProceduralTextures';
import { SAFE_BRACKET_PROFILE, biomeKitForArena } from './BiomeKits';

const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

export interface HybridStagePalette {
  isEnclosed: boolean;
  skyTop: [number, number, number];
  skyMid: [number, number, number];
  skyBot: [number, number, number];
  vistaFill: string;
  vistaMid: string;
  vistaRim: string;
  conduitDark: string;
  conduitMid: string;
  conduitRim: string;
  foundDark: string;
  foundMid: string;
  accentHex: string;
  accentSecondary: string;
  wispTop: string;
  wispBot: string;
  fluidKind: 'none' | 'slime' | 'magma' | 'ocean';
  moteKind: 'petal' | 'ember' | 'spark' | 'bubble';
  moteTint: number;
}

export function getHybridStagePalette(arenaId: ArenaId): HybridStagePalette {
  switch (arenaId) {
    case 'flat_dojo':
      return {
        isEnclosed: false,
        skyTop: [10, 14, 36],
        skyMid: [28, 22, 58],
        skyBot: [58, 28, 66],
        vistaFill: '#12112a',
        vistaMid: '#231e46',
        vistaRim: '#70a1ff',
        conduitDark: '#17122b',
        conduitMid: '#2c2044',
        conduitRim: '#ff9f43',
        foundDark: '#120d20',
        foundMid: '#291a2e',
        accentHex: '#ffd32a',
        accentSecondary: '#ff6b81',
        wispTop: '#453268',
        wispBot: '#25193d',
        fluidKind: 'none',
        moteKind: 'petal',
        moteTint: 0xffb8d0,
      };
    case 'lava_pit':
      return {
        isEnclosed: true,
        skyTop: [14, 7, 14],
        skyMid: [32, 11, 18],
        skyBot: [64, 18, 20],
        vistaFill: '#14080e',
        vistaMid: '#2b1119',
        vistaRim: '#ff6348',
        conduitDark: '#180a11',
        conduitMid: '#33151e',
        conduitRim: '#ff9f1a',
        foundDark: '#12070c',
        foundMid: '#291118',
        accentHex: '#ff7f50',
        accentSecondary: '#ffd32a',
        wispTop: '#3d1921',
        wispBot: '#1d0b11',
        fluidKind: 'magma',
        moteKind: 'ember',
        moteTint: 0xff9f43,
      };
    case 'ocean_boat':
      return {
        isEnclosed: false,
        skyTop: [7, 19, 38],
        skyMid: [14, 42, 74],
        skyBot: [24, 68, 104],
        vistaFill: '#08182b',
        vistaMid: '#133152',
        vistaRim: '#74f2ff',
        conduitDark: '#0b1e34',
        conduitMid: '#183a5e',
        conduitRim: '#48dbfb',
        foundDark: '#081626',
        foundMid: '#142e4a',
        accentHex: '#ffd32a',
        accentSecondary: '#74f2ff',
        wispTop: '#234c75',
        wispBot: '#112945',
        fluidKind: 'ocean',
        moteKind: 'spark',
        moteTint: 0x74f2ff,
      };
    case 'glass_bridge':
      return {
        isEnclosed: false,
        skyTop: [7, 10, 30],
        skyMid: [16, 26, 62],
        skyBot: [30, 48, 96],
        vistaFill: '#0a1029',
        vistaMid: '#172452',
        vistaRim: '#00f5d4',
        conduitDark: '#0d1533',
        conduitMid: '#1d2d5e',
        conduitRim: '#70e1f5',
        foundDark: '#090f24',
        foundMid: '#162247',
        accentHex: '#00f5d4',
        accentSecondary: '#ff6b81',
        wispTop: '#213368',
        wispBot: '#111b3d',
        fluidKind: 'none',
        moteKind: 'spark',
        moteTint: 0x74f2ff,
      };
    case 'ricochet_cage':
      return {
        isEnclosed: true,
        skyTop: [9, 10, 26],
        skyMid: [19, 20, 48],
        skyBot: [32, 30, 72],
        vistaFill: '#0c0d22',
        vistaMid: '#1b1d45',
        vistaRim: '#ffd32a',
        conduitDark: '#10122b',
        conduitMid: '#232654',
        conduitRim: '#00f5d4',
        foundDark: '#0b0c1e',
        foundMid: '#191b3d',
        accentHex: '#ffd32a',
        accentSecondary: '#00f5d4',
        wispTop: '#262859',
        wispBot: '#141536',
        fluidKind: 'none',
        moteKind: 'spark',
        moteTint: 0xffd32a,
      };
    case 'box_warehouse':
      return {
        isEnclosed: true,
        skyTop: [7, 18, 22],
        skyMid: [13, 34, 38],
        skyBot: [20, 54, 48],
        vistaFill: '#09171b',
        vistaMid: '#143036',
        vistaRim: '#2ed573',
        conduitDark: '#0c1d22',
        conduitMid: '#193a40',
        conduitRim: '#7bed9f',
        foundDark: '#081417',
        foundMid: '#132a2e',
        accentHex: '#2ed573',
        accentSecondary: '#ffd32a',
        wispTop: '#1d453f',
        wispBot: '#0e2424',
        fluidKind: 'slime',
        moteKind: 'bubble',
        moteTint: 0x7bed9f,
      };
    case 'sky_shrine':
      return {
        isEnclosed: false,
        skyTop: [15, 10, 40],
        skyMid: [38, 22, 68],
        skyBot: [68, 34, 84],
        vistaFill: '#150d29',
        vistaMid: '#2b1b4d',
        vistaRim: '#ff9ff3',
        conduitDark: '#1b1133',
        conduitMid: '#36215c',
        conduitRim: '#74f2ff',
        foundDark: '#130b24',
        foundMid: '#281845',
        accentHex: '#74f2ff',
        accentSecondary: '#ffd32a',
        wispTop: '#4c2c66',
        wispBot: '#29163d',
        fluidKind: 'none',
        moteKind: 'petal',
        moteTint: 0xff9ff3,
      };
    case 'boss_citadel':
      return {
        isEnclosed: true,
        skyTop: [10, 5, 20],
        skyMid: [28, 9, 38],
        skyBot: [56, 14, 38],
        vistaFill: '#11061c',
        vistaMid: '#260e38',
        vistaRim: '#ff4757',
        conduitDark: '#160824',
        conduitMid: '#301145',
        conduitRim: '#00d2d3',
        foundDark: '#0e0517',
        foundMid: '#220b30',
        accentHex: '#ff4757',
        accentSecondary: '#00f5d4',
        wispTop: '#3b1330',
        wispBot: '#1c0819',
        fluidKind: 'magma',
        moteKind: 'ember',
        moteTint: 0xff4757,
      };

    // =========================================================================
    // V11 EXPANDED ARENA PALETTES — Cause & Effect Biome Staging
    // =========================================================================
    case 'enclosed_sky':
      return {
        isEnclosed: true,
        skyTop: [2, 4, 12],
        skyMid: [10, 16, 38],
        skyBot: [20, 28, 58],
        vistaFill: '#080c1c',
        vistaMid: '#141c42',
        vistaRim: '#74f2ff',
        conduitDark: '#0c1428',
        conduitMid: '#1a2a52',
        conduitRim: '#00f5d4',
        foundDark: '#060914',
        foundMid: '#101830',
        accentHex: '#74f2ff',
        accentSecondary: '#48dbfb',
        wispTop: '#252a4a',
        wispBot: '#101428',
        fluidKind: 'none',
        moteKind: 'spark',
        moteTint: 0x74f2ff,
      };
    case 'floating_isles':
      return {
        isEnclosed: false,
        skyTop: [5, 6, 18],
        skyMid: [16, 22, 52],
        skyBot: [30, 40, 86],
        vistaFill: '#0b1028',
        vistaMid: '#1a2452',
        vistaRim: '#00f5d4',
        conduitDark: '#0d1430',
        conduitMid: '#1d2a5e',
        conduitRim: '#48dbfb',
        foundDark: '#080c1c',
        foundMid: '#141c42',
        accentHex: '#00f5d4',
        accentSecondary: '#74f2ff',
        wispTop: '#213368',
        wispBot: '#111b3d',
        fluidKind: 'none',
        moteKind: 'petal',
        moteTint: 0x00f5d4,
      };
    case 'clockwork_spire':
      return {
        isEnclosed: true,
        skyTop: [16, 12, 6],
        skyMid: [36, 26, 14],
        skyBot: [62, 44, 24],
        vistaFill: '#1a140c',
        vistaMid: '#362818',
        vistaRim: '#facc15',
        conduitDark: '#161008',
        conduitMid: '#2e2214',
        conduitRim: '#d97706',
        foundDark: '#120c06',
        foundMid: '#241a0e',
        accentHex: '#facc15',
        accentSecondary: '#d97706',
        wispTop: '#3a2c16',
        wispBot: '#1c140a',
        fluidKind: 'none',
        moteKind: 'spark',
        moteTint: 0xfacc15,
      };
    case 'ancient_ruins':
      return {
        isEnclosed: false,
        skyTop: [10, 8, 14],
        skyMid: [24, 20, 30],
        skyBot: [40, 34, 50],
        vistaFill: '#100c14',
        vistaMid: '#221c28',
        vistaRim: '#ffd32a',
        conduitDark: '#141018',
        conduitMid: '#28202c',
        conduitRim: '#b8860b',
        foundDark: '#0c0a0e',
        foundMid: '#1c161e',
        accentHex: '#ffd32a',
        accentSecondary: '#f4a460',
        wispTop: '#2a2228',
        wispBot: '#141016',
        fluidKind: 'none',
        moteKind: 'spark',
        moteTint: 0xffd32a,
      };
    case 'moon_bay':
      return {
        isEnclosed: false,
        skyTop: [4, 5, 9],
        skyMid: [14, 16, 26],
        skyBot: [24, 28, 44],
        vistaFill: '#080a14',
        vistaMid: '#161a2c',
        vistaRim: '#bae6fd',
        conduitDark: '#0c0e18',
        conduitMid: '#1a1e30',
        conduitRim: '#48dbfb',
        foundDark: '#06080c',
        foundMid: '#10121c',
        accentHex: '#48dbfb',
        accentSecondary: '#bae6fd',
        wispTop: '#1c1e2e',
        wispBot: '#0c0e16',
        fluidKind: 'none',
        moteKind: 'bubble',
        moteTint: 0xbae6fd,
      };
    case 'solar_flare':
      return {
        isEnclosed: false,
        skyTop: [24, 10, 2],
        skyMid: [52, 22, 6],
        skyBot: [80, 34, 10],
        vistaFill: '#2a0a02',
        vistaMid: '#4a1a08',
        vistaRim: '#ff5e00',
        conduitDark: '#180804',
        conduitMid: '#2e1408',
        conduitRim: '#ff9f1a',
        foundDark: '#100602',
        foundMid: '#1c0e06',
        accentHex: '#ff5e00',
        accentSecondary: '#ffbe0b',
        wispTop: '#3a1806',
        wispBot: '#1c0c04',
        fluidKind: 'magma',
        moteKind: 'ember',
        moteTint: 0xff5e00,
      };
    case 'void_station':
      return {
        isEnclosed: true,
        skyTop: [0, 0, 4],
        skyMid: [4, 6, 14],
        skyBot: [10, 16, 32],
        vistaFill: '#020408',
        vistaMid: '#080c1c',
        vistaRim: '#70e1f5',
        conduitDark: '#060812',
        conduitMid: '#0e1628',
        conduitRim: '#48dbfb',
        foundDark: '#020406',
        foundMid: '#080c18',
        accentHex: '#70e1f5',
        accentSecondary: '#48dbfb',
        wispTop: '#101428',
        wispBot: '#060810',
        fluidKind: 'none',
        moteKind: 'spark',
        moteTint: 0x70e1f5,
      };
    case 'earth_core':
      return {
        isEnclosed: true,
        skyTop: [14, 6, 2],
        skyMid: [32, 14, 4],
        skyBot: [56, 22, 8],
        vistaFill: '#160602',
        vistaMid: '#2e1206',
        vistaRim: '#ff9f43',
        conduitDark: '#100604',
        conduitMid: '#220a08',
        conduitRim: '#ff5e00',
        foundDark: '#0a0402',
        foundMid: '#160804',
        accentHex: '#ff9f43',
        accentSecondary: '#ff5e00',
        wispTop: '#2e1206',
        wispBot: '#160804',
        fluidKind: 'magma',
        moteKind: 'ember',
        moteTint: 0xff9f43,
      };
    case 'frost_peak':
      return {
        isEnclosed: false,
        skyTop: [2, 6, 12],
        skyMid: [10, 24, 48],
        skyBot: [22, 52, 90],
        vistaFill: '#08121c',
        vistaMid: '#162842',
        vistaRim: '#bae6fd',
        conduitDark: '#0c1626',
        conduitMid: '#1a304e',
        conduitRim: '#48dbfb',
        foundDark: '#080c14',
        foundMid: '#121c32',
        accentHex: '#bae6fd',
        accentSecondary: '#74f2ff',
        wispTop: '#1c3052',
        wispBot: '#0e1a30',
        fluidKind: 'none',
        moteKind: 'bubble',
        moteTint: 0xbae6fd,
      };
    case 'highway':
      return {
        isEnclosed: false,
        skyTop: [2, 4, 10],
        skyMid: [10, 14, 30],
        skyBot: [20, 28, 50],
        vistaFill: '#080c18',
        vistaMid: '#161e34',
        vistaRim: '#00f5d4',
        conduitDark: '#0c101c',
        conduitMid: '#1a2238',
        conduitRim: '#48dbfb',
        foundDark: '#06080e',
        foundMid: '#101424',
        accentHex: '#00f5d4',
        accentSecondary: '#48dbfb',
        wispTop: '#1c2640',
        wispBot: '#0c101c',
        fluidKind: 'none',
        moteKind: 'spark',
        moteTint: 0x00f5d4,
      };
    default:
      return {
        isEnclosed: true,
        skyTop: [10, 5, 20],
        skyMid: [28, 9, 38],
        skyBot: [56, 14, 38],
        vistaFill: '#11061c',
        vistaMid: '#260e38',
        vistaRim: '#ff4757',
        conduitDark: '#160824',
        conduitMid: '#301145',
        conduitRim: '#00d2d3',
        foundDark: '#0e0517',
        foundMid: '#220b30',
        accentHex: '#ff4757',
        accentSecondary: '#00f5d4',
        wispTop: '#3b1330',
        wispBot: '#1c0819',
        fluidKind: 'magma',
        moteKind: 'ember',
        moteTint: 0xff4757,
      };
  }
}

/**
 * Applies authentic 2x2 texel-snapped Ordered 4x4 Bayer Pixel-Art Dither & Posterization
 * to non-emissive interior pixels while keeping foreground-safe luminance clamping
 * so crisp vector ink outlines + 32-bit pixel-art surface texture coexist cleanly!
 */
function applyVectorPixelHybridPass(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  maxLum = 114,
  levels = 11,
  pxStep = 2
): void {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const stepScale = 255 / levels;

  for (let y = 0; y < h; y += pxStep) {
    const by = (y >> 1) & 3;
    for (let x = 0; x < w; x += pxStep) {
      const idx0 = (y * w + x) * 4;
      const a0 = d[idx0 + 3];
      if (a0 < 20) continue;

      let r = d[idx0];
      let g = d[idx0 + 1];
      let b = d[idx0 + 2];

      const bx = (x >> 1) & 3;
      const bayerNorm = BAYER_4X4[by][bx] / 16 - 0.5;
      const ditherAmt = bayerNorm * (stepScale * 0.72);

      r = Math.max(0, Math.min(255, Math.round((r + ditherAmt) / stepScale) * stepScale));
      g = Math.max(0, Math.min(255, Math.round((g + ditherAmt) / stepScale) * stepScale));
      b = Math.max(0, Math.min(255, Math.round((b + ditherAmt) / stepScale) * stepScale));

      const lum = r * 0.299 + g * 0.587 + b * 0.114;
      if (lum > maxLum) {
        const s = maxLum / lum;
        r = Math.round(r * s);
        g = Math.round(g * s);
        b = Math.round(b * s);
      }

      // Write uniform 2x2 pixel-art texel block where alpha matches
      for (let dy = 0; dy < pxStep && y + dy < h; dy++) {
        for (let dx = 0; dx < pxStep && x + dx < w; dx++) {
          const idx = ((y + dy) * w + (x + dx)) * 4;
          if (d[idx + 3] >= 20) {
            d[idx] = r;
            d[idx + 1] = g;
            d[idx + 2] = b;
          }
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** Snaps integer pixel-art rectangles onto a 2px texel grid. */
function pxRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color?: string
): void {
  if (color) ctx.fillStyle = color;
  const sx = Math.round(x / 2) * 2;
  const sy = Math.round(y / 2) * 2;
  const sw = Math.max(2, Math.round(w / 2) * 2);
  const sh = Math.max(2, Math.round(h / 2) * 2);
  ctx.fillRect(sx, sy, sw, sh);
}

/** Draws a crisp 32-bit pixel-art 4-point star cluster! */
function drawPixelStarCross(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  coreColor: string,
  haloColor: string,
  big = false
): void {
  const sx = Math.round(x / 2) * 2;
  const sy = Math.round(y / 2) * 2;
  ctx.fillStyle = haloColor;
  if (big) {
    ctx.fillRect(sx - 6, sy, 14, 2);
    ctx.fillRect(sx, sy - 6, 2, 14);
    ctx.fillRect(sx - 2, sy - 2, 6, 6);
  } else {
    ctx.fillRect(sx - 2, sy, 6, 2);
    ctx.fillRect(sx, sy - 2, 2, 6);
  }
  ctx.fillStyle = coreColor;
  ctx.fillRect(sx, sy, 2, 2);
}

/** Draws stepped pixel-art masonry courses inside an architectural region. */
function drawPixelMasonryCourses(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  mortarColor: string,
  highlightColor: string
): void {
  const rowH = 12;
  const brickW = 24;
  for (let ry = y; ry < y + h - 4; ry += rowH) {
    pxRect(ctx, x, ry, w, 2, mortarColor);
    const offset = ((Math.floor((ry - y) / rowH) & 1) * brickW) >> 1;
    for (let rx = x + offset; rx < x + w - 4; rx += brickW) {
      pxRect(ctx, rx, ry, 2, rowH, mortarColor);
      if (((rx + ry) & 3) === 0) {
        pxRect(ctx, rx + 4, ry + 2, 8, 2, highlightColor);
      }
    }
  }
}

/** Draws a pixel-stepped iron chain between two points. */
function drawPixelChain(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  sag: number,
  linkDark: string,
  linkLit: string
): void {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(4, Math.floor(dist / 10));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const cx = x0 + (x1 - x0) * t;
    const cy = y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * sag;
    pxRect(ctx, cx - 3, cy - 3, 6, 6, '#070914');
    pxRect(ctx, cx - 2, cy - 2, 4, 4, i % 2 === 0 ? linkLit : linkDark);
  }
}

// ============================================================================
// LAYER 0: OVERHEAD SKY OR SUBTERRANEAN CAVERN VAULT (960 x 540)
// ============================================================================
export function ensureStageSkyVaultLayer(
  scene: Phaser.Scene,
  arenaId: ArenaId
): string {
  const key = `bg_sky_opt_${arenaId}`;
  if (scene.textures.exists(key)) return key;
  const pal = getHybridStagePalette(arenaId);

  return packProceduralCanvas(scene, key, 960, 540, (ctx, w, h) => {
    // Base gradient
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    const [tr, tg, tb] = pal.skyTop;
    const [mr, mg, mb] = pal.skyMid;
    const [br, bg, bb] = pal.skyBot;
    grad.addColorStop(0, `rgb(${tr},${tg},${tb})`);
    grad.addColorStop(0.54, `rgb(${mr},${mg},${mb})`);
    grad.addColorStop(0.88, `rgb(${br},${bg},${bb})`);
    grad.addColorStop(1, `rgb(${Math.round(br * 0.55)},${Math.round(bg * 0.55)},${Math.round(bb * 0.6)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    if (!pal.isEnclosed) {
      // Outdoor atmospheric bands (horizon glow / aurora / storm wind)
      if (arenaId === 'sky_shrine') {
        // Gravitomagnetic Ley-Line Aurora Ribbons (the cosmic cause of island levitation!)
        for (let band = 0; band < 3; band++) {
          ctx.strokeStyle = band === 1 ? 'rgba(116,242,255,0.22)' : 'rgba(255,159,243,0.18)';
          ctx.lineWidth = 22 - band * 5;
          ctx.beginPath();
          for (let x = 0; x <= w; x += 24) {
            const ay = 92 + band * 44 + Math.sin(x * 0.011 + band * 1.4) * 26;
            if (x === 0) ctx.moveTo(x, ay);
            else ctx.lineTo(x, ay);
          }
          ctx.stroke();
        }
      } else if (arenaId === 'ocean_boat') {
        // Coastal storm-squall diagonal wind streaks across the upper sky
        ctx.strokeStyle = 'rgba(116,242,255,0.11)';
        ctx.lineWidth = 3;
        for (let i = 0; i < 16; i++) {
          const sx = (i * 68) % w;
          const sy = 26 + ((i * 37) % 190);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + 84, sy + 14);
          ctx.stroke();
        }
      } else if (arenaId === 'glass_bridge') {
        // Warm megacity light-pollution underglow rising logically from BELOW the cloud deck!
        const cityGlow = ctx.createLinearGradient(0, h * 0.55, 0, h);
        cityGlow.addColorStop(0, 'rgba(0,245,212,0)');
        cityGlow.addColorStop(0.7, 'rgba(0,210,211,0.16)');
        cityGlow.addColorStop(1, 'rgba(255,107,129,0.22)');
        ctx.fillStyle = cityGlow;
        ctx.fillRect(0, h * 0.55, w, h * 0.45);
      } else if (arenaId === 'floating_isles') {
        // Stratospheric cloud vortices & slow orbital drift ribbons (floating-isle cause: gravitite root buoyancy!)
        for (let band = 0; band < 3; band++) {
          ctx.strokeStyle = band === 1 ? 'rgba(0,245,212,0.20)' : 'rgba(72,219,251,0.16)';
          ctx.lineWidth = 20 - band * 5;
          ctx.beginPath();
          for (let x = 0; x <= w; x += 26) {
            const ay = 100 + band * 52 + Math.sin(x * 0.010 + band * 1.6) * 22;
            if (x === 0) ctx.moveTo(x, ay);
            else ctx.lineTo(x, ay);
          }
          ctx.stroke();
        }
      } else if (arenaId === 'ancient_ruins') {
        // Weathered megalithic silhouette bands & ruin monolith crests against twilight sky!
        ctx.fillStyle = 'rgba(16, 12, 20, 0.30)';
        for (let i = 0; i < 5; i++) {
          const mx = i * 192 + 40;
          ctx.beginPath();
          ctx.moveTo(mx, 120);
          ctx.lineTo(mx + 24, 84);
          ctx.lineTo(mx + 56, 108);
          ctx.lineTo(mx + 30, 160);
          ctx.lineTo(mx + 8, 142);
          ctx.closePath();
          ctx.fill();
        }
      } else if (arenaId === 'moon_bay') {
        // Lunar dust plumes drifting upward from crater floor into dark sky!
        ctx.fillStyle = 'rgba(72,219,251,0.10)';
        for (let i = 0; i < 6; i++) {
          const px = (i * 147) % w;
          const py = 40 + (i * 73) % 160;
          ctx.beginPath();
          ctx.ellipse(px, py, 14 + (i % 3) * 6, 52 + (i % 2) * 14, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (arenaId === 'solar_flare') {
        // Superheated solar prominence loops & coronal streamers across plasma sky!
        ctx.strokeStyle = 'rgba(255,94,0,0.24)';
        ctx.lineWidth = 4;
        for (let i = 0; i < 4; i++) {
          const sx = i * 240 + 60;
          ctx.beginPath();
          ctx.moveTo(sx, 60);
          ctx.bezierCurveTo(sx + 90, -30, sx + 180, 150, sx + 60, 110);
          ctx.stroke();
        }
        const flareGlow = ctx.createRadialGradient(w * 0.5, h * 0.15, 20, w * 0.5, h * 0.15, w * 0.5);
        flareGlow.addColorStop(0, 'rgba(255,190,11,0.28)');
        flareGlow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = flareGlow;
        ctx.fillRect(0, 0, w, h * 0.4);
      } else if (arenaId === 'frost_peak') {
        // Aurora sheets & glacial ice-crystal wind streaks across arctic sky!
        ctx.strokeStyle = 'rgba(186,230,253,0.22)';
        ctx.lineWidth = 3;
        for (let i = 0; i < 14; i++) {
          const sx = (i * 74) % w;
          const sy = 30 + ((i * 41) % 180);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + 78, sy + 16);
        }
        ctx.stroke();
      } else if (arenaId === 'highway') {
        // Neon light-trail streaks from elevated expressway traffic below!
        ctx.strokeStyle = 'rgba(0,245,212,0.14)';
        ctx.lineWidth = 3;
        for (let i = 0; i < 18; i++) {
          const sx = (i * 56) % w;
          const sy = 24 + ((i * 49) % 200);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + 92, sy + 12);
          ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(255,42,133,0.12)';
        for (let i = 0; i < 12; i++) {
          const sx = (i * 84) % w;
          const sy = 40 + ((i * 53) % 160);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + 70, sy - 10);
          ctx.stroke();
        }
      }

      applyVectorPixelHybridPass(ctx, w, h, 96, 12, 2);

      // Crisp 32-bit pixel star-crosses ONLY in outdoor upper sky!
      for (let s = 1; s <= 72; s++) {
        const sx = (((s * 173 + 29) * 53) % (w - 32)) + 16;
        const sy = (((s * 97 + 17) * 41) % Math.floor(h * 0.48)) + 12;
        if (s % 9 === 0) {
          drawPixelStarCross(ctx, sx, sy, '#f5fbff', 'rgba(140,210,255,0.45)', true);
        } else if (s % 3 === 0) {
          drawPixelStarCross(ctx, sx, sy, 'rgba(225,240,255,0.78)', 'rgba(130,175,235,0.28)', false);
        } else {
          pxRect(ctx, sx, sy, 2, 2, 'rgba(185,205,240,0.48)');
        }
      }
    } else {
      // =====================================================================
      // ENCLOSED / SUBTERRANEAN CAVERN OR FACILITY DOME (ZERO illogical stars/moon!)
      // =====================================================================
      if (arenaId === 'lava_pit' || arenaId === 'boss_citadel') {
        // Bottom-up convective magma radiance + jagged obsidian/basalt cavern ceiling stalactites!
        const upGlow = ctx.createRadialGradient(w * 0.5, h * 0.96, 30, w * 0.5, h * 0.85, w * 0.62);
        upGlow.addColorStop(0, arenaId === 'boss_citadel' ? 'rgba(220,38,85,0.34)' : 'rgba(235,75,24,0.34)');
        upGlow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = upGlow;
        ctx.fillRect(0, 0, w, h);

        // Jagged subterranean basalt ceiling vault + hanging stalactites
        ctx.fillStyle = '#0c050d';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(w, 0);
        ctx.lineTo(w, 96);
        const spikes = 16;
        for (let i = spikes; i >= 0; i--) {
          const sx = (i * w) / spikes;
          const sy = i % 2 === 0 ? 58 + ((i * 19) % 34) : 118 + ((i * 23) % 48);
          ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        ctx.fill();

        applyVectorPixelHybridPass(ctx, w, h, 96, 11, 2);

        // Crisp vector ceiling outline + glowing tectonic roof magma cracks
        ctx.strokeStyle = '#050308';
        ctx.lineWidth = 4;
        ctx.beginPath();
        for (let i = 0; i <= spikes; i++) {
          const sx = (i * w) / spikes;
          const sy = i % 2 === 0 ? 58 + ((i * 19) % 34) : 118 + ((i * 23) % 48);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();

        // Angled tectonic roof magma veins along cavern ceiling crevices
        ctx.strokeStyle = pal.accentHex;
        ctx.lineWidth = 3;
        for (const [vx0, vy0, vx1, vy1] of [
          [170, 18, 198, 56],
          [470, 14, 496, 62],
          [710, 20, 684, 58],
        ]) {
          ctx.beginPath();
          ctx.moveTo(vx0, vy0);
          ctx.lineTo((vx0 + vx1) * 0.5 + 8, (vy0 + vy1) * 0.5);
          ctx.lineTo(vx1, vy1);
          ctx.stroke();
        }
      } else if (arenaId === 'enclosed_sky') {
        // Shattering celestial orbs — fractured astral spheres drifting in sealed colosseum vault!
        ctx.fillStyle = '#060914';
        ctx.fillRect(0, 0, w, 116);
        for (const [ox, oy, rad, crack] of [
          [180, 52, 34, 1],
          [420, 40, 42, 0],
          [700, 60, 30, 1],
          [880, 34, 38, 0],
        ]) {
          ctx.beginPath();
          ctx.arc(ox, oy, rad, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(116,242,255,0.28)';
          ctx.fill();
          ctx.strokeStyle = '#00f5d4';
          ctx.lineWidth = 3;
          ctx.stroke();
          if (crack) {
            ctx.strokeStyle = '#74f2ff';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.moveTo(ox - rad, oy);
            ctx.lineTo(ox - rad * 0.5, oy - rad * 0.4);
            ctx.lineTo(ox, oy);
            ctx.lineTo(ox + rad * 0.5, oy + rad * 0.4);
            ctx.lineTo(ox + rad, oy);
            ctx.stroke();
          }
          // Shatter shards radiating outward
          ctx.fillStyle = 'rgba(116,242,255,0.14)';
          for (let s = 0; s < 4; s++) {
            const a = (s * Math.PI) / 2;
            pxRect(ctx, ox + Math.cos(a) * (rad + 4), oy + Math.sin(a) * (rad + 4) - 2, 6, 4);
          }
        }
        applyVectorPixelHybridPass(ctx, w, h, 98, 11, 2);
      } else if (arenaId === 'clockwork_spire') {
        // Gear constellation vault — brass gear silhouettes turning in the clockwork citadel sky!
        ctx.fillStyle = '#161008';
        ctx.fillRect(0, 0, w, 116);
        for (const [gx, gy, gr, teeth] of [
          [160, 44, 30, 8],
          [400, 32, 38, 10],
          [680, 48, 28, 6],
          [860, 40, 34, 8],
        ]) {
          ctx.beginPath();
          for (let t = 0; t < teeth; t++) {
            const a0 = (t * Math.PI * 2) / teeth;
            const a1 = ((t + 1) * Math.PI * 2) / teeth;
            const r0 = gr;
            const r1 = gr + 8;
            const x0 = gx + Math.cos(a0) * r0;
            const y0 = gy + Math.sin(a0) * r0;
            const x1 = gx + Math.cos(a1) * r0;
            const y1 = gy + Math.sin(a1) * r0;
            const xm = gx + Math.cos((a0 + a1) / 2) * r1;
            const ym = gy + Math.sin((a0 + a1) / 2) * r1;
            if (t === 0) ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
            ctx.lineTo(xm, ym);
          }
          ctx.closePath();
          ctx.fillStyle = '#3a2e1e';
          ctx.fill();
          ctx.strokeStyle = '#facc15';
          ctx.lineWidth = 3;
          ctx.stroke();
        }
        applyVectorPixelHybridPass(ctx, w, h, 98, 11, 2);
        // Piston conduit ribs along ceiling
        ctx.strokeStyle = '#d97706';
        ctx.lineWidth = 3;
        for (let px = 40; px < w; px += 180) {
          ctx.beginPath();
          ctx.moveTo(px, 24);
          ctx.lineTo(px + 6, 44);
          ctx.lineTo(px, 64);
          ctx.stroke();
        }
      } else if (arenaId === 'void_station') {
        // Debris ring vault — shattered orbital station fragments drifting in deep void!
        ctx.fillStyle = '#020408';
        ctx.fillRect(0, 0, w, 116);
        for (const [dx, dy, dr, tilt] of [
          [150, 46, 22, -0.4],
          [380, 38, 26, 0.3],
          [650, 52, 20, -0.2],
          [820, 44, 28, 0.5],
        ]) {
          ctx.save();
          ctx.translate(dx, dy);
          ctx.rotate(tilt);
          ctx.beginPath();
          ctx.ellipse(0, 0, dr, dr * 0.55, 0, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(112,225,245,0.20)';
          ctx.fill();
          ctx.strokeStyle = '#48dbfb';
          ctx.lineWidth = 2.5;
          ctx.stroke();
          ctx.restore();
          // Debris shards around ring
          ctx.fillStyle = 'rgba(112,225,245,0.12)';
          for (let s = 0; s < 3; s++) {
            const a = (s * Math.PI * 2) / 3;
            pxRect(ctx, dx + Math.cos(a) * (dr + 4), dy + Math.sin(a) * (dr * 0.55 + 2) - 2, 5, 3);
          }
        }
        applyVectorPixelHybridPass(ctx, w, h, 98, 11, 2);
      } else if (arenaId === 'earth_core') {
        // Magma convection vault — superheated plumes rising from planetary core!
        const upGlow = ctx.createRadialGradient(w * 0.5, h * 0.92, 20, w * 0.5, h * 0.82, w * 0.55);
        upGlow.addColorStop(0, 'rgba(255,159,26,0.30)');
        upGlow.addColorStop(0.5, 'rgba(255,94,0,0.14)');
        upGlow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = upGlow;
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#0a0402';
        ctx.fillRect(0, 0, w, 108);
        // Convective ceiling cracks & obsidian drips
        ctx.strokeStyle = '#ff9f43';
        ctx.lineWidth = 3;
        for (const [cx0, cy0, cx1, cy1] of [
          [120, 20, 160, 70],
          [360, 14, 390, 66],
          [620, 24, 580, 74],
        ]) {
          ctx.beginPath();
          ctx.moveTo(cx0, cy0);
          ctx.lineTo((cx0 + cx1) * 0.5 + 6, (cy0 + cy1) * 0.5);
          ctx.lineTo(cx1, cy1);
          ctx.stroke();
        }
        applyVectorPixelHybridPass(ctx, w, h, 98, 11, 2);
        ctx.strokeStyle = '#050308';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, 108);
        ctx.lineTo(w, 108);
        ctx.stroke();
      } else {
        // Reinforced Steel & Concrete Bunker / Bio-Containment Rib-Arch Ceiling!
        ctx.fillStyle = arenaId === 'box_warehouse' ? '#071316' : '#08091a';
        ctx.fillRect(0, 0, w, 108);

        for (let rx = 40; rx < w; rx += 160) {
          ctx.fillStyle = arenaId === 'box_warehouse' ? '#10262b' : '#141738';
          ctx.fillRect(rx, 0, 28, 124);
          // Overhead recessed industrial floodlight / vent grille
          pxRect(ctx, rx + 52, 24, 56, 14, '#050712');
          pxRect(
            ctx,
            rx + 56,
            28,
            48,
            6,
            arenaId === 'box_warehouse' ? '#2ed573' : '#00f5d4'
          );
        }

        applyVectorPixelHybridPass(ctx, w, h, 98, 11, 2);

        ctx.strokeStyle = '#050712';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, 108);
        ctx.lineTo(w, 108);
        ctx.stroke();
      }
    }
  });
}

// ============================================================================
// LAYER 1: FOCAL ENERGY / CELESTIAL / MECHANICAL SOURCE (260 x 260)
// ============================================================================
export function ensureStageFocalSourceLayer(
  scene: Phaser.Scene,
  arenaId: ArenaId
): string {
  const key = `px_moon_${arenaId}`;
  if (scene.textures.exists(key)) return key;
  const pal = getHybridStagePalette(arenaId);

  return packProceduralCanvas(scene, key, 260, 260, (ctx, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;

    if (arenaId === 'sky_shrine') {
      // Fractured Astral Eclipse Singularity Ring (gravitational cause of floating stones!)
      const cor = ctx.createRadialGradient(cx, cy, 44, cx, cy, 122);
      cor.addColorStop(0, 'rgba(116,242,255,0.48)');
      cor.addColorStop(0.5, 'rgba(255,159,243,0.24)');
      cor.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cor;
      ctx.beginPath();
      ctx.arc(cx, cy, 122, 0, Math.PI * 2);
      ctx.fill();

      applyVectorPixelHybridPass(ctx, w, h, 130, 10, 2);

      // Eclipsed obsidian core + crisp vector golden-cyan ring!
      ctx.fillStyle = '#090614';
      ctx.beginPath();
      ctx.arc(cx, cy, 54, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#74f2ff';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = '#ffd32a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 68, 0, Math.PI * 2);
      ctx.stroke();
    } else if (arenaId === 'lava_pit' || arenaId === 'ricochet_cage' || arenaId === 'box_warehouse' || arenaId === 'boss_citadel') {
      // Subterranean Aperture / Blast-Door Housing / Exhaust Duct / Core Conduit!
      const glow = ctx.createRadialGradient(cx, cy, 18, cx, cy, 116);
      glow.addColorStop(0, pal.accentHex + '66');
      glow.addColorStop(0.6, pal.conduitMid + '44');
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, 116, 0, Math.PI * 2);
      ctx.fill();

      // Heavy Armored Octagonal Aperture Frame
      ctx.fillStyle = pal.conduitMid;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + Math.PI / 8;
        const rx = cx + Math.cos(a) * 86;
        const ry = cy + Math.sin(a) * 86;
        if (i === 0) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      }
      ctx.closePath();
      ctx.fill();

      // Glowing inner core chamber
      ctx.fillStyle = '#080914';
      ctx.beginPath();
      ctx.arc(cx, cy, 58, 0, Math.PI * 2);
      ctx.fill();
      const innerG = ctx.createRadialGradient(cx, cy, 4, cx, cy, 54);
      innerG.addColorStop(0, pal.accentSecondary);
      innerG.addColorStop(0.55, pal.accentHex);
      innerG.addColorStop(1, '#090714');
      ctx.fillStyle = innerG;
      ctx.beginPath();
      ctx.arc(cx, cy, 50, 0, Math.PI * 2);
      ctx.fill();

      applyVectorPixelHybridPass(ctx, w, h, 118, 10, 2);

      // Vector ink rim + pixel rivets around collar
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 80, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 56, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI * 2) / 12;
        pxRect(
          ctx,
          cx + Math.cos(a) * 68 - 2,
          cy + Math.sin(a) * 68 - 2,
          4,
          4,
          pal.accentSecondary
        );
      }
    } else if (arenaId === 'enclosed_sky') {
      // Shattering Celestial Orb — fractured astral sphere at vault center (sealed colosseum cause!)
      const cor = ctx.createRadialGradient(cx, cy, 30, cx, cy, 116);
      cor.addColorStop(0, 'rgba(116,242,255,0.5)');
      cor.addColorStop(0.5, 'rgba(0,245,212,0.24)');
      cor.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cor;
      ctx.beginPath();
      ctx.arc(cx, cy, 116, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#090c1c';
      ctx.beginPath();
      ctx.arc(cx, cy, 50, 0, Math.PI * 2);
      ctx.fill();
      // Fracture cracks across orb face
      ctx.strokeStyle = '#00f5d4';
      ctx.lineWidth = 3;
      for (const [a0, a1] of [
        [0, Math.PI * 0.4], [Math.PI * 0.4, Math.PI * 0.9], [Math.PI * 0.9, Math.PI * 1.4],
      ]) {
        ctx.beginPath();
        ctx.arc(cx, cy, 46, a0, a1);
        ctx.stroke();
      }
      ctx.strokeStyle = '#74f2ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 64, 0, Math.PI * 2);
      ctx.stroke();
      applyVectorPixelHybridPass(ctx, w, h, 128, 10, 2);
    } else if (arenaId === 'floating_isles') {
      // Gravitite Root Monolith — floating island keystone at sky center (levitation cause!)
      const cor = ctx.createRadialGradient(cx, cy, 28, cx, cy, 114);
      cor.addColorStop(0, 'rgba(0,245,212,0.5)');
      cor.addColorStop(0.55, 'rgba(72,219,251,0.24)');
      cor.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cor;
      ctx.beginPath();
      ctx.arc(cx, cy, 114, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#141c42';
      ctx.beginPath();
      ctx.moveTo(cx - 34, cy + 38);
      ctx.lineTo(cx + 34, cy + 38);
      ctx.lineTo(cx + 12, cy - 42);
      ctx.lineTo(cx, cy - 56);
      ctx.lineTo(cx - 12, cy - 42);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#00f5d4';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(cx - 34, cy + 38);
      ctx.lineTo(cx + 34, cy + 38);
      ctx.lineTo(cx, cy - 56);
      ctx.lineTo(cx - 34, cy + 38);
      ctx.stroke();
      // Tether strands descending from island root
      ctx.strokeStyle = 'rgba(0,245,212,0.34)';
      ctx.lineWidth = 2;
      for (let t = 0; t < 5; t++) {
        const tx = cx + (t - 2) * 14;
        ctx.beginPath();
        ctx.moveTo(tx, cy + 40);
        ctx.lineTo(tx + (t - 2) * 3, cy + 78);
        ctx.stroke();
      }
      applyVectorPixelHybridPass(ctx, w, h, 128, 10, 2);
    } else if (arenaId === 'clockwork_spire') {
      // Gear Constellation — massive brass gear at sky center (clockwork cause!)
      const cor = ctx.createRadialGradient(cx, cy, 26, cx, cy, 112);
      cor.addColorStop(0, 'rgba(250,204,21,0.5)');
      cor.addColorStop(0.5, 'rgba(217,119,6,0.24)');
      cor.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cor;
      ctx.beginPath();
      ctx.arc(cx, cy, 112, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#241a0e';
      ctx.beginPath();
      ctx.arc(cx, cy, 48, 0, Math.PI * 2);
      ctx.fill();
      // Gear teeth around outer ring
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 3;
      for (let t = 0; t < 12; t++) {
        const a = (t * Math.PI * 2) / 12;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 54, cy + Math.sin(a) * 54);
        ctx.lineTo(cx + Math.cos(a) * 70, cy + Math.sin(a) * 70);
        ctx.stroke();
      }
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 62, 0, Math.PI * 2);
      ctx.stroke();
      applyVectorPixelHybridPass(ctx, w, h, 128, 10, 2);
    } else if (arenaId === 'ancient_ruins') {
      // Ruin Monolith — weathered megalith at sky center (ancient cause!)
      const cor = ctx.createRadialGradient(cx, cy, 32, cx, cy, 112);
      cor.addColorStop(0, 'rgba(255,211,42,0.45)');
      cor.addColorStop(0.5, 'rgba(184,134,11,0.24)');
      cor.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cor;
      ctx.beginPath();
      ctx.arc(cx, cy, 112, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1c161e';
      ctx.beginPath();
      ctx.moveTo(cx - 36, cy + 44);
      ctx.lineTo(cx + 36, cy + 44);
      ctx.lineTo(cx + 14, cy - 52);
      ctx.lineTo(cx, cy - 62);
      ctx.lineTo(cx - 14, cy - 52);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffd32a';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(cx - 36, cy + 44);
      ctx.lineTo(cx + 36, cy + 44);
      ctx.lineTo(cx, cy - 62);
      ctx.lineTo(cx - 36, cy + 44);
      ctx.stroke();
      // Weathered crack lines on monolith face
      ctx.strokeStyle = '#b8860b';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx - 8, cy - 10);
      ctx.lineTo(cx - 4, cy + 18);
      ctx.moveTo(cx + 6, cy - 14);
      ctx.lineTo(cx + 10, cy + 12);
      ctx.stroke();
      applyVectorPixelHybridPass(ctx, w, h, 128, 10, 2);
    } else if (arenaId === 'moon_bay') {
      // Cratered Lunar Moon — pockmarked grey disc at sky center (low-gravity cause!)
      ctx.fillStyle = '#080a14';
      ctx.beginPath();
      ctx.arc(cx, cy, 110, 0, Math.PI * 2);
      ctx.fill();
      const moonDisc = ctx.createRadialGradient(cx - 26, cy - 26, 4, cx + 26, cy + 26, 70);
      moonDisc.addColorStop(0, '#bae6fd');
      moonDisc.addColorStop(0.5, '#48dbfb');
      moonDisc.addColorStop(1, '#161a2c');
      ctx.fillStyle = moonDisc;
      ctx.beginPath();
      ctx.arc(cx, cy, 62, 0, Math.PI * 2);
      ctx.fill();
      // Lunar craters
      ctx.fillStyle = 'rgba(10, 16, 30, 0.55)';
      for (const [ox, oy, cr] of [[-18, -14, 14], [22, 10, 11], [-6, 22, 9], [28, -6, 7]]) {
        ctx.beginPath();
        ctx.arc(cx + ox, cy + oy, cr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = '#bae6fd';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, 62, 0, Math.PI * 2);
      ctx.stroke();
      applyVectorPixelHybridPass(ctx, w, h, 128, 10, 2);
    } else if (arenaId === 'solar_flare') {
      // Blazing Solar Flare — erupting sun with coronal loops at sky center (solar cause!)
      const cor = ctx.createRadialGradient(cx, cy, 22, cx, cy, 110);
      cor.addColorStop(0, 'rgba(255,255,220,0.9)');
      cor.addColorStop(0.45, 'rgba(255,94,0,0.55)');
      cor.addColorStop(0.85, 'rgba(180,30,0,0.24)');
      cor.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cor;
      ctx.beginPath();
      ctx.arc(cx, cy, 110, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2e1204';
      ctx.beginPath();
      ctx.arc(cx, cy, 46, 0, Math.PI * 2);
      ctx.fill();
      // Solar prominence loops
      ctx.strokeStyle = '#ff5e00';
      ctx.lineWidth = 3;
      for (const [a0, a1] of [[0.2, 1.1], [1.9, 2.8], [3.6, 4.5]]) {
        ctx.beginPath();
        ctx.arc(cx, cy, 60, a0, a1);
        ctx.stroke();
      }
      ctx.strokeStyle = '#ffd32a';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, 46, 0, Math.PI * 2);
      ctx.stroke();
      applyVectorPixelHybridPass(ctx, w, h, 130, 10, 2);
    } else if (arenaId === 'void_station') {
      // Orbital Debris Ring — shattered station halo with debris fragments at sky center (zero-g cause!)
      const cor = ctx.createRadialGradient(cx, cy, 24, cx, cy, 108);
      cor.addColorStop(0, 'rgba(112,225,245,0.45)');
      cor.addColorStop(0.5, 'rgba(72,219,251,0.24)');
      cor.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cor;
      ctx.beginPath();
      ctx.arc(cx, cy, 108, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#080c1c';
      ctx.beginPath();
      ctx.arc(cx, cy, 42, 0, Math.PI * 2);
      ctx.fill();
      // Debris ring around station core
      ctx.strokeStyle = '#48dbfb';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 70, 30, 0.35, 0, Math.PI * 2);
      ctx.stroke();
      // Debris shards on ring
      ctx.fillStyle = 'rgba(112,225,245,0.28)';
      for (let s = 0; s < 6; s++) {
        const a = (s * Math.PI * 2) / 6;
        ctx.fillRect(cx + Math.cos(a) * 70 - 3, cy + Math.sin(a) * 30 - 3, 6, 6);
      }
      ctx.strokeStyle = '#70e1f5';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 42, 0, Math.PI * 2);
      ctx.stroke();
      applyVectorPixelHybridPass(ctx, w, h, 128, 10, 2);
    } else if (arenaId === 'earth_core') {
      // Magma Convection Core — glowing volcanic plug at sky center (magma cause!)
      const cor = ctx.createRadialGradient(cx, cy, 28, cx, cy, 108);
      cor.addColorStop(0, 'rgba(255,255,220,0.6)');
      cor.addColorStop(0.5, 'rgba(255,159,26,0.34)');
      cor.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cor;
      ctx.beginPath();
      ctx.arc(cx, cy, 108, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#160804';
      ctx.beginPath();
      ctx.moveTo(cx - 38, cy + 40);
      ctx.lineTo(cx + 38, cy + 40);
      ctx.lineTo(cx + 16, cy - 48);
      ctx.lineTo(cx, cy - 56);
      ctx.lineTo(cx - 16, cy - 48);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ff9f43';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(cx - 38, cy + 40);
      ctx.lineTo(cx + 38, cy + 40);
      ctx.lineTo(cx, cy - 56);
      ctx.lineTo(cx - 38, cy + 40);
      ctx.stroke();
      // Magma veins on plug face
      ctx.strokeStyle = '#ff5e00';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx - 12, cy - 8);
      ctx.lineTo(cx, cy + 10);
      ctx.moveTo(cx + 8, cy - 14);
      ctx.lineTo(cx + 14, cy + 8);
      ctx.stroke();
      applyVectorPixelHybridPass(ctx, w, h, 128, 10, 2);
    } else if (arenaId === 'frost_peak') {
      // Glacial Ice Monolith — refracting glacier spire at sky center (frost cause!)
      const cor = ctx.createRadialGradient(cx, cy, 30, cx, cy, 108);
      cor.addColorStop(0, 'rgba(255,255,255,0.55)');
      cor.addColorStop(0.5, 'rgba(186,230,253,0.28)');
      cor.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cor;
      ctx.beginPath();
      ctx.arc(cx, cy, 108, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#121c32';
      ctx.beginPath();
      ctx.moveTo(cx - 34, cy + 42);
      ctx.lineTo(cx + 34, cy + 42);
      ctx.lineTo(cx + 10, cy - 50);
      ctx.lineTo(cx, cy - 58);
      ctx.lineTo(cx - 10, cy - 50);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#bae6fd';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(cx - 34, cy + 42);
      ctx.lineTo(cx + 34, cy + 42);
      ctx.lineTo(cx, cy - 58);
      ctx.lineTo(cx - 34, cy + 42);
      ctx.stroke();
      // Frost fracture lines
      ctx.strokeStyle = '#74f2ff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx - 6, cy - 12);
      ctx.lineTo(cx - 2, cy + 16);
      ctx.moveTo(cx + 8, cy - 10);
      ctx.lineTo(cx + 12, cy + 14);
      ctx.stroke();
      applyVectorPixelHybridPass(ctx, w, h, 128, 10, 2);
    } else if (arenaId === 'highway') {
      // Neon Beacon — glowing expressway light-tower at sky center (neon cause!)
      const cor = ctx.createRadialGradient(cx, cy, 26, cx, cy, 108);
      cor.addColorStop(0, 'rgba(255,255,255,0.7)');
      cor.addColorStop(0.45, 'rgba(0,245,212,0.45)');
      cor.addColorStop(0.85, 'rgba(255,42,133,0.24)');
      cor.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cor;
      ctx.beginPath();
      ctx.arc(cx, cy, 108, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0c1424';
      ctx.beginPath();
      ctx.arc(cx, cy, 40, 0, Math.PI * 2);
      ctx.fill();
      // Neon light tubes
      ctx.strokeStyle = '#00f5d4';
      ctx.lineWidth = 4;
      for (const [a0, a1] of [[0, Math.PI * 0.5], [Math.PI, Math.PI * 1.5]]) {
        ctx.beginPath();
        ctx.arc(cx, cy, 50, a0, a1);
        ctx.stroke();
      }
      ctx.strokeStyle = '#ff2a85';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, 58, Math.PI * 0.25, Math.PI * 0.75);
      ctx.stroke();
      ctx.strokeStyle = '#48dbfb';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 40, 0, Math.PI * 2);
      ctx.stroke();
      applyVectorPixelHybridPass(ctx, w, h, 128, 10, 2);
    } else {
      // Outdoor Sun / Storm Moon / Stratospheric Beacon with Pixel-Dithered Corona!
      const cor = ctx.createRadialGradient(cx, cy, 42, cx, cy, 118);
      cor.addColorStop(0, pal.accentHex + '55');
      cor.addColorStop(0.55, pal.accentSecondary + '24');
      cor.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cor;
      ctx.beginPath();
      ctx.arc(cx, cy, 118, 0, Math.PI * 2);
      ctx.fill();

      const disc = ctx.createLinearGradient(cx - 48, cy - 58, cx + 48, cy + 58);
      disc.addColorStop(0, '#ffffff');
      disc.addColorStop(0.28, pal.accentSecondary);
      disc.addColorStop(0.85, pal.accentHex);
      ctx.fillStyle = disc;
      ctx.beginPath();
      ctx.arc(cx, cy, 62, 0, Math.PI * 2);
      ctx.fill();

      // Pixel-art maria craters or horizontal sunset cloud slice bands
      ctx.fillStyle = 'rgba(15, 16, 38, 0.34)';
      if (arenaId === 'flat_dojo') {
        pxRect(ctx, cx - 58, cy + 18, 116, 8);
        pxRect(ctx, cx - 46, cy + 34, 92, 6);
      } else {
        for (const [ox, oy, cr] of [
          [18, -16, 12],
          [-22, 14, 15],
          [8, 24, 9],
        ]) {
          ctx.beginPath();
          ctx.arc(cx + ox, cy + oy, cr, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      applyVectorPixelHybridPass(ctx, w, h, 134, 11, 2);

      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, 62, 0, Math.PI * 2);
      ctx.stroke();
    }
  });
}

// ============================================================================
// LAYER 2: FAR GEOLOGICAL / SKYLINE SOURCE VISTA (960 x 280, Seamless Wrap!)
// ============================================================================
export function ensureStageFarVistaLayer(
  scene: Phaser.Scene,
  arenaId: ArenaId
): string {
  const key = `px_horizon_${arenaId}`;
  if (scene.textures.exists(key)) return key;
  const pal = getHybridStagePalette(arenaId);

  return packProceduralCanvas(scene, key, 960, 280, (ctx, W, H) => {
    ctx.lineJoin = 'round';
    const g = ctx.createLinearGradient(0, 24, 0, H);
    g.addColorStop(0, pal.vistaMid);
    g.addColorStop(1, pal.vistaFill);

    if (arenaId === 'flat_dojo') {
      // Snow-capped Mt. Kurokami Caldera & wind-carved alpine ridgelines (seamless y=190 edges)
      const pts: [number, number][] = [
        [0, 190], [95, 142], [190, 164], [320, 44], [410, 44],
        [520, 152], [650, 88], [760, 148], [865, 116], [W, 190],
      ];
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (const [px, py] of pts) ctx.lineTo(px, py);
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.fill();

      // Stepped snow cap on Mt. Kurokami
      ctx.fillStyle = 'rgba(165, 185, 235, 0.48)';
      ctx.beginPath();
      ctx.moveTo(320, 44);
      ctx.lineTo(410, 44);
      ctx.lineTo(456, 102);
      ctx.lineTo(405, 88);
      ctx.lineTo(365, 108);
      ctx.lineTo(328, 86);
      ctx.lineTo(276, 102);
      ctx.closePath();
      ctx.fill();

      applyVectorPixelHybridPass(ctx, W, H, 100, 10, 2);

      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
        else ctx.lineTo(pts[i][0], pts[i][1]);
      }
      ctx.stroke();
    } else if (arenaId === 'lava_pit') {
      // Terraced Subterranean Ore-Quarry Walls & Tapped Volcanic Magma Veins!
      const pts: [number, number][] = [
        [0, 168], [80, 168], [110, 112], [220, 112], [260, 52],
        [370, 52], [415, 134], [560, 134], [610, 68], [735, 68],
        [780, 146], [890, 146], [W, 168],
      ];
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (const [px, py] of pts) ctx.lineTo(px, py);
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.fill();

      applyVectorPixelHybridPass(ctx, W, H, 96, 9, 2);

      // Glowing pixel-stepped tapped magma veins feeding downward!
      for (const vx of [314, 672]) {
        pxRect(ctx, vx - 6, 54, 12, 180, '#b33939');
        pxRect(ctx, vx - 2, 54, 4, 180, '#ff9f43');
      }

      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
        else ctx.lineTo(pts[i][0], pts[i][1]);
      }
      ctx.stroke();
    } else if (arenaId === 'ocean_boat') {
      // Coastal Basalt Headlands, Stone Fresnel Lighthouse & Distant Blockade Warships!
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, H);
      ctx.lineTo(0, 184);
      ctx.lineTo(130, 118);
      ctx.lineTo(245, 168);
      ctx.lineTo(540, 194);
      ctx.lineTo(680, 106);
      ctx.lineTo(810, 148);
      ctx.lineTo(W, 184);
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.fill();

      // Distant blockade frigate silhouettes on horizon (x=370)
      ctx.fillStyle = '#0b1d33';
      ctx.fillRect(344, 166, 68, 22);
      ctx.fillRect(362, 132, 4, 36);
      ctx.fillRect(386, 126, 4, 42);
      ctx.fillRect(352, 140, 22, 18);
      ctx.fillRect(376, 136, 24, 20);

      // Tall Fresnel Stone Lighthouse at x=680 (physical source of sweeping beam!)
      ctx.fillStyle = '#1b3f63';
      ctx.beginPath();
      ctx.moveTo(664, 114);
      ctx.lineTo(670, 42);
      ctx.lineTo(690, 42);
      ctx.lineTo(696, 114);
      ctx.closePath();
      ctx.fill();

      applyVectorPixelHybridPass(ctx, W, H, 102, 10, 2);

      // Lighthouse lantern room pixel glow
      pxRect(ctx, 672, 30, 16, 14, '#ffd32a');
      pxRect(ctx, 676, 34, 8, 6, '#ffffff');

      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 3.8;
      ctx.strokeRect(670, 30, 20, 84);
    } else if (arenaId === 'sky_shrine') {
      // Floating Monolith Archipelago with Gravitite Crystal Ore Root-Cones!
      // Bigger crystal ore vein = island floats HIGHER (strict physical cause & effect!)
      const islands = [
        { cx: 150, topY: 118, w: 132, rootH: 64 },
        { cx: 450, topY: 64, w: 184, rootH: 108 },
        { cx: 790, topY: 104, w: 148, rootH: 78 },
      ];
      for (const isl of islands) {
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(isl.cx - isl.w * 0.5, isl.topY + 18);
        ctx.lineTo(isl.cx - isl.w * 0.36, isl.topY);
        ctx.lineTo(isl.cx + isl.w * 0.36, isl.topY);
        ctx.lineTo(isl.cx + isl.w * 0.5, isl.topY + 18);
        ctx.lineTo(isl.cx + isl.w * 0.18, isl.topY + isl.rootH);
        ctx.lineTo(isl.cx, isl.topY + isl.rootH + 22);
        ctx.lineTo(isl.cx - isl.w * 0.18, isl.topY + isl.rootH);
        ctx.closePath();
        ctx.fill();
      }

      applyVectorPixelHybridPass(ctx, W, H, 104, 10, 2);

      // Glowing cyan Gravitite Ore Crystal Roots underneath each floating monolith!
      for (const isl of islands) {
        pxRect(ctx, isl.cx - 10, isl.topY + isl.rootH - 18, 20, 26, '#00a8ff');
        pxRect(ctx, isl.cx - 4, isl.topY + isl.rootH - 10, 8, 28, '#74f2ff');
        ctx.strokeStyle = '#070914';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(isl.cx - isl.w * 0.5, isl.topY + 18);
        ctx.lineTo(isl.cx - isl.w * 0.36, isl.topY);
        ctx.lineTo(isl.cx + isl.w * 0.36, isl.topY);
        ctx.lineTo(isl.cx + isl.w * 0.5, isl.topY + 18);
        ctx.lineTo(isl.cx, isl.topY + isl.rootH + 22);
        ctx.closePath();
        ctx.stroke();
      }
    } else if (arenaId === 'boss_citadel') {
      // Colossal Subterranean Gothic-Geometric Obsidian Buttress Colonnade!
      ctx.fillStyle = pal.vistaFill;
      ctx.fillRect(0, 96, W, H - 96);
      for (let bx = 36; bx < W; bx += 160) {
        ctx.fillStyle = pal.vistaMid;
        ctx.beginPath();
        ctx.moveTo(bx, H);
        ctx.lineTo(bx + 12, 42);
        ctx.lineTo(bx + 44, 22);
        ctx.lineTo(bx + 76, 42);
        ctx.lineTo(bx + 88, H);
        ctx.closePath();
        ctx.fill();
      }
      applyVectorPixelHybridPass(ctx, W, H, 96, 10, 2);
      for (let bx = 36; bx < W; bx += 160) {
        pxRect(ctx, bx + 40, 48, 8, 170, '#ff4757');
        ctx.strokeStyle = '#070914';
        ctx.lineWidth = 3.8;
        ctx.strokeRect(bx + 12, 42, 64, H - 42);
      }
    } else if (arenaId === 'ricochet_cage') {
      // Subterranean Armored Vault Zero Blast-Bulkheads, Recessed Ballistic Bays & Hazard Ribs!
      ctx.fillStyle = pal.vistaFill;
      ctx.fillRect(0, 28, W, H - 28);
      for (let bx = 24; bx < W; bx += 240) {
        // Recessed octagonal armored blast door bay
        ctx.fillStyle = pal.vistaMid;
        ctx.beginPath();
        ctx.moveTo(bx + 18, 44);
        ctx.lineTo(bx + 174, 44);
        ctx.lineTo(bx + 192, 64);
        ctx.lineTo(bx + 192, H - 12);
        ctx.lineTo(bx, H - 12);
        ctx.lineTo(bx, 64);
        ctx.closePath();
        ctx.fill();

        // Reinforced central vault lock cross-beam
        ctx.fillStyle = '#12162e';
        ctx.fillRect(bx + 26, 84, 140, 118);
      }

      applyVectorPixelHybridPass(ctx, W, H, 100, 10, 2);

      for (let bx = 24; bx < W; bx += 240) {
        // Hazard telemetry bars & crisp pixel rivets (ZERO outdoor apartment windows!)
        pxRect(ctx, bx + 38, 60, 116, 6, '#ffd32a');
        pxRect(ctx, bx + 84, 126, 24, 24, '#00f5d4');
        pxRect(ctx, bx + 90, 132, 12, 12, '#ffffff');
        ctx.strokeStyle = '#070914';
        ctx.lineWidth = 4;
        ctx.strokeRect(bx + 26, 84, 140, 118);
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 28);
      ctx.lineTo(W, 28);
      ctx.stroke();
    } else if (arenaId === 'box_warehouse') {
      // Indoor Mutagenic Bio-Refinery Bulkhead, Pressurized Distillation Columns & Catwalk Galleries!
      ctx.fillStyle = pal.vistaFill;
      ctx.fillRect(0, 32, W, H - 32);

      const silos = [
        [44, 52, 116],
        [236, 44, 132],
        [456, 58, 112],
        [648, 40, 136],
        [832, 62, 104],
      ];
      for (const [sx, sy, sw] of silos) {
        ctx.fillStyle = pal.vistaMid;
        ctx.beginPath();
        ctx.roundRect(sx, sy, sw, H - sy, 18);
        ctx.fill();
        // Horizontal reinforcement rings & overhead pipe manifold
        ctx.fillStyle = '#091f21';
        ctx.fillRect(sx + 10, sy + 42, sw - 20, 10);
        ctx.fillRect(sx + 10, sy + 108, sw - 20, 10);
      }
      // Connecting horizontal pressurized bio-conduit pipe across wall
      ctx.fillStyle = '#123836';
      ctx.fillRect(0, 148, W, 22);

      applyVectorPixelHybridPass(ctx, W, H, 100, 10, 2);

      for (const [sx, sy, sw] of silos) {
        // Vertical glowing emerald bio-gel sight-tube (not city windows!)
        pxRect(ctx, sx + sw * 0.5 - 6, sy + 24, 12, H - sy - 44, '#0c3b2e');
        pxRect(ctx, sx + sw * 0.5 - 4, sy + 56, 8, H - sy - 78, '#2ed573');
        ctx.strokeStyle = '#070914';
        ctx.lineWidth = 3.8;
        ctx.strokeRect(sx, sy, sw, H - sy);
      }
      pxRect(ctx, 0, 154, W, 6, '#2ed573');
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 148, W, 22);
    } else if (arenaId === 'enclosed_sky') {
      // Shattering Orb Fragments — fractured celestial sphere shards across sealed vault vista!
      ctx.fillStyle = pal.vistaFill;
      ctx.fillRect(0, 44, W, H - 44);
      for (const [fx, fy, fr, angle] of [
        [120, 78, 26, -0.3], [280, 92, 32, 0.4], [460, 68, 28, -0.2],
        [640, 84, 34, 0.5], [800, 72, 30, -0.4],
      ]) {
        ctx.save();
        ctx.translate(fx, fy);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(0, -fr);
        ctx.lineTo(fr * 0.6, fr * 0.6);
        ctx.lineTo(fr, 0);
        ctx.lineTo(fr * 0.6, -fr * 0.6);
        ctx.lineTo(0, -fr);
        ctx.closePath();
        ctx.fillStyle = 'rgba(116,242,255,0.3)';
        ctx.fill();
        ctx.strokeStyle = '#00f5d4';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
      }
      applyVectorPixelHybridPass(ctx, W, H, 100, 10, 2);
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 44);
      ctx.lineTo(W, 44);
      ctx.stroke();
    } else if (arenaId === 'floating_isles') {
      // Floating Island Silhouettes with Gravitite Tether Roots — levitation cause in distance!
      const islands = [
        { cx: 140, top: 96, w: 130, root: 52 },
        { cx: 440, top: 56, w: 170, root: 82 },
        { cx: 760, top: 88, w: 140, root: 64 },
      ];
      ctx.fillStyle = pal.vistaFill;
      ctx.fillRect(0, 60, W, H - 60);
      for (const isl of islands) {
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(isl.cx - isl.w * 0.5, isl.top + 14);
        ctx.lineTo(isl.cx - isl.w * 0.34, isl.top);
        ctx.lineTo(isl.cx + isl.w * 0.34, isl.top);
        ctx.lineTo(isl.cx + isl.w * 0.5, isl.top + 14);
        ctx.lineTo(isl.cx + isl.w * 0.16, isl.top + isl.root);
        ctx.lineTo(isl.cx, isl.top + isl.root + 18);
        ctx.lineTo(isl.cx - isl.w * 0.16, isl.top + isl.root);
        ctx.closePath();
        ctx.fill();
        // Gravitite tether root glowing below island
        pxRect(ctx, isl.cx - 8, isl.top + isl.root - 14, 16, 22, '#00a8ff');
        pxRect(ctx, isl.cx - 4, isl.top + isl.root - 8, 8, 24, '#74f2ff');
      }
      applyVectorPixelHybridPass(ctx, W, H, 104, 10, 2);
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 3.5;
      for (const isl of islands) {
        ctx.beginPath();
        ctx.moveTo(isl.cx - isl.w * 0.5, isl.top + 14);
        ctx.lineTo(isl.cx - isl.w * 0.34, isl.top);
        ctx.lineTo(isl.cx + isl.w * 0.34, isl.top);
        ctx.lineTo(isl.cx, isl.top + isl.root + 18);
        ctx.closePath();
        ctx.stroke();
      }
    } else if (arenaId === 'clockwork_spire') {
      // Gear Constellation — floating brass gears and cogs across clockwork vista!
      ctx.fillStyle = pal.vistaFill;
      ctx.fillRect(0, 48, W, H - 48);
      for (const [gx, gy, gr, teeth] of [
        [130, 78, 28, 8], [310, 64, 34, 10], [520, 86, 26, 6],
        [720, 70, 30, 8], [880, 80, 32, 10],
      ]) {
        ctx.beginPath();
        for (let t = 0; t < teeth; t++) {
          const a0 = (t * Math.PI * 2) / teeth;
          const a1 = ((t + 1) * Math.PI * 2) / teeth;
          const x0 = gx + Math.cos(a0) * gr;
          const y0 = gy + Math.sin(a0) * gr;
          const x1 = gx + Math.cos(a1) * gr;
          const y1 = gy + Math.sin(a1) * gr;
          const xm = gx + Math.cos((a0 + a1) / 2) * (gr + 7);
          const ym = gy + Math.sin((a0 + a1) / 2) * (gr + 7);
          if (t === 0) ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.lineTo(xm, ym);
        }
        ctx.closePath();
        ctx.fillStyle = '#2e2214';
        ctx.fill();
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      applyVectorPixelHybridPass(ctx, W, H, 100, 10, 2);
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 48);
      ctx.lineTo(W, 48);
      ctx.stroke();
    } else if (arenaId === 'ancient_ruins') {
      // Ruin Monoliths — weathered megalithic stone silhouettes across stellar abyss vista!
      ctx.fillStyle = pal.vistaFill;
      ctx.fillRect(0, 52, W, H - 52);
      const monoliths = [
        [90, 72, 100], [260, 84, 78], [440, 62, 116], [640, 90, 84], [820, 74, 100],
      ];
      for (const [mx, my, mw] of monoliths) {
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + mw * 0.4, my - 42);
        ctx.lineTo(mx + mw * 0.7, my);
        ctx.lineTo(mx + mw, my + 18);
        ctx.lineTo(mx + mw * 0.6, my + 52);
        ctx.lineTo(mx + mw * 0.4, my + 38);
        ctx.lineTo(mx, my + 24);
        ctx.closePath();
        ctx.fill();
      }
      applyVectorPixelHybridPass(ctx, W, H, 104, 10, 2);
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 3.5;
      for (const [mx, my, mw] of monoliths) {
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + mw * 0.4, my - 42);
        ctx.lineTo(mx + mw, my + 18);
        ctx.stroke();
      }
    } else if (arenaId === 'moon_bay') {
      // Lunar Monoliths — pockmarked crater rims and regolith monoliths across dark lunar vista!
      ctx.fillStyle = pal.vistaFill;
      ctx.fillRect(0, 48, W, H - 48);
      const craters = [
        [100, 78, 44], [280, 92, 38], [460, 68, 52], [660, 88, 42], [830, 74, 46],
      ];
      for (const [cx, cy, cr] of craters) {
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, cr, 0, Math.PI * 2);
        ctx.fill();
        // Crater shadow & rim highlight
        ctx.fillStyle = 'rgba(16, 26, 44, 0.45)';
        ctx.beginPath();
        ctx.arc(cx + 4, cy + 4, cr * 0.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#bae6fd';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(cx, cy, cr, 0, Math.PI * 0.6);
        ctx.stroke();
      }
      applyVectorPixelHybridPass(ctx, W, H, 100, 10, 2);
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 48);
      ctx.lineTo(W, 48);
      ctx.stroke();
    } else if (arenaId === 'solar_flare') {
      // Solar Prominence Arches — erupting plasma loops across superheated solar vista!
      ctx.fillStyle = pal.vistaFill;
      ctx.fillRect(0, 40, W, H - 40);
      ctx.strokeStyle = '#ff5e00';
      ctx.lineWidth = 4;
      for (const [sx, sy, archH] of [
        [100, 110, 70], [280, 96, 86], [480, 104, 76], [680, 90, 92], [860, 100, 80],
      ]) {
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(sx + archH * 0.5, sy - archH, sx + archH, sy);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,190,11,0.2)';
        ctx.fillRect(sx, sy - 4, archH, 4);
        ctx.fillStyle = pal.vistaFill;
      }
      applyVectorPixelHybridPass(ctx, W, H, 100, 10, 2);
      const flareGlow = ctx.createLinearGradient(0, 40, 0, H);
      flareGlow.addColorStop(0, 'rgba(255,94,0,0.18)');
      flareGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = flareGlow;
      ctx.fillRect(0, 0, W, 40);
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 40);
      ctx.lineTo(W, 40);
      ctx.stroke();
    } else if (arenaId === 'void_station') {
      // Orbital Debris Ring — shattered station fragments across deep-space vista!
      ctx.fillStyle = pal.vistaFill;
      ctx.fillRect(0, 52, W, H - 52);
      for (const [dx, dy, dr, tilt] of [
        [110, 72, 26, -0.3], [290, 84, 30, 0.4], [470, 66, 24, -0.2],
        [670, 88, 28, 0.5], [850, 72, 26, -0.4],
      ]) {
        ctx.save();
        ctx.translate(dx, dy);
        ctx.rotate(tilt);
        ctx.beginPath();
        ctx.ellipse(0, 0, dr, dr * 0.5, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(112,225,245,0.22)';
        ctx.fill();
        ctx.strokeStyle = '#48dbfb';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = 'rgba(112,225,245,0.16)';
        for (let s = 0; s < 4; s++) {
          const a = (s * Math.PI * 2) / 4;
          pxRect(ctx, dx + Math.cos(a) * (dr + 5), dy + Math.sin(a) * (dr * 0.5 + 3) - 2, 5, 3);
        }
      }
      applyVectorPixelHybridPass(ctx, W, H, 100, 10, 2);
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 52);
      ctx.lineTo(W, 52);
      ctx.stroke();
    } else if (arenaId === 'earth_core') {
      // Obsidian Buttresses & Magma Rivers — subterranean mantle vista!
      ctx.fillStyle = pal.vistaFill;
      ctx.fillRect(0, 48, W, H - 48);
      for (const [bx, by, bw] of [
        [40, 68, 90], [190, 60, 100], [380, 74, 86], [560, 56, 110], [760, 70, 94], [920, 62, 100],
      ]) {
        ctx.fillStyle = '#0a0402';
        ctx.beginPath();
        ctx.moveTo(bx, H);
        ctx.lineTo(bx, by + 18);
        ctx.lineTo(bx + 16, by);
        ctx.lineTo(bx + bw - 16, by);
        ctx.lineTo(bx + bw, by + 18);
        ctx.lineTo(bx + bw, H);
        ctx.closePath();
        ctx.fill();
        // Glowing magma river at base
        ctx.fillStyle = '#b33939';
        ctx.fillRect(bx + 4, H - 20, bw - 8, 14);
        ctx.fillStyle = '#ff7f50';
        ctx.fillRect(bx + 8, H - 16, bw - 16, 6);
      }
      applyVectorPixelHybridPass(ctx, W, H, 100, 10, 2);
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 3.8;
      ctx.beginPath();
      ctx.moveTo(0, 48);
      ctx.lineTo(W, 48);
      ctx.stroke();
    } else if (arenaId === 'frost_peak') {
      // Glacial Cliffs & Ice Monoliths — aurora-lit arctic vista!
      ctx.fillStyle = pal.vistaFill;
      ctx.fillRect(0, 48, W, H - 48);
      const glaciers = [
        [60, 80, 100], [220, 68, 116], [400, 86, 98], [600, 60, 124], [780, 78, 108], [940, 66, 96],
      ];
      for (const [gx, gy, gw] of glaciers) {
        ctx.fillStyle = '#1a2a3a';
        ctx.beginPath();
        ctx.moveTo(gx, gy + 36);
        ctx.lineTo(gx + gw * 0.3, gy);
        ctx.lineTo(gx + gw * 0.7, gy + 14);
        ctx.lineTo(gx + gw, gy + 36);
        ctx.lineTo(gx + gw * 0.55, gy + 62);
        ctx.lineTo(gx + gw * 0.4, gy + 52);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(186,230,253,0.18)';
        ctx.beginPath();
        ctx.moveTo(gx + gw * 0.15, gy + 10);
        ctx.lineTo(gx + gw * 0.35, gy + 10);
        ctx.lineTo(gx + gw * 0.25, gy + 24);
        ctx.closePath();
        ctx.fill();
      }
      applyVectorPixelHybridPass(ctx, W, H, 104, 10, 2);
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(0, 48);
      ctx.lineTo(W, 48);
      ctx.stroke();
    } else if (arenaId === 'highway') {
      // Elevated Neon Expressway — arcology tower and overpass silhouettes across night vista!
      ctx.fillStyle = pal.vistaFill;
      ctx.fillRect(0, 44, W, H - 44);
      const towers = [
        [18, 80, 104], [148, 38, 120], [290, 94, 98], [420, 28, 132], [590, 68, 110], [728, 44, 126],
      ];
      for (const [bx, by, bw] of towers) {
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(bx, H);
        ctx.lineTo(bx, by + 16);
        ctx.lineTo(bx + 16, by);
        ctx.lineTo(bx + bw - 16, by);
        ctx.lineTo(bx + bw, by + 16);
        ctx.lineTo(bx + bw, H);
        ctx.closePath();
        ctx.fill();
      }
      applyVectorPixelHybridPass(ctx, W, H, 100, 10, 2);
      // Neon light strips on towers
      ctx.fillStyle = '#00f5d4';
      for (const [bx, by, bw] of towers) {
        pxRect(ctx, bx + bw * 0.5 - 2, by + 20, 4, 40);
      }
      ctx.fillStyle = '#ff2a85';
      for (const [bx, by, bw] of towers) {
        pxRect(ctx, bx + bw * 0.5 + 6, by + 20, 4, 32);
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 3.8;
      for (const [bx, by, bw] of towers) {
        ctx.strokeRect(bx, by + 16, bw, H - by - 16);
      }
    } else {
      // Beveled Supertall Arcology Spires (glass_bridge) with crisp pixel window matrices!
      const towers = [
        [18, 84, 112],
        [156, 38, 128],
        [312, 98, 104],
        [444, 28, 140],
        [612, 72, 118],
        [758, 48, 132],
      ];
      for (const [bx, by, bw] of towers) {
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(bx, H);
        ctx.lineTo(bx, by + 16);
        ctx.lineTo(bx + 16, by);
        ctx.lineTo(bx + bw - 16, by);
        ctx.lineTo(bx + bw, by + 16);
        ctx.lineTo(bx + bw, H);
        ctx.closePath();
        ctx.fill();
      }

      applyVectorPixelHybridPass(ctx, W, H, 100, 10, 2);

      for (const [bx, by, bw] of towers) {
        // Crisp 2px pixel-art window / sight-gauge matrix + aviation warning beacon!
        pxRect(ctx, bx + bw * 0.5 - 2, by - 14, 4, 14, '#070914');
        pxRect(ctx, bx + bw * 0.5 - 2, by - 16, 4, 4, pal.accentSecondary);
        for (let wy = by + 24; wy < H - 20; wy += 18) {
          for (let wx = bx + 16; wx < bx + bw - 20; wx += 16) {
            if (((wx * 7 + wy * 3) % 5) !== 0) {
              pxRect(ctx, wx, wy, 6, 6, pal.accentHex);
            }
          }
        }
        ctx.strokeStyle = '#070914';
        ctx.lineWidth = 3.8;
        ctx.beginPath();
        ctx.moveTo(bx, H);
        ctx.lineTo(bx, by + 16);
        ctx.lineTo(bx + 16, by);
        ctx.lineTo(bx + bw - 16, by);
        ctx.lineTo(bx + bw, by + 16);
        ctx.lineTo(bx + bw, H);
        ctx.stroke();
      }
    }
  });
}

// ============================================================================
// LAYER 3: MIDGROUND CAUSE-AND-EFFECT CONDUITS & INFRASTRUCTURE (960 x 320)
// ============================================================================
export function ensureStageMidConduitLayer(
  scene: Phaser.Scene,
  arenaId: ArenaId
): string {
  const key = `vpx_L3_conduit_${arenaId}`;
  if (scene.textures.exists(key)) return key;
  const pal = getHybridStagePalette(arenaId);

  return packProceduralCanvas(scene, key, 960, 320, (ctx, W, H) => {
    ctx.lineJoin = 'round';

    if (arenaId === 'flat_dojo') {
      // Stepped Granite Monastery Retaining Walls, Stone Aqueduct Flume & Curved Pagoda Pavilions!
      ctx.fillStyle = pal.conduitDark;
      ctx.fillRect(0, 176, W, H - 176);
      drawPixelMasonryCourses(ctx, 0, 176, W, 140, '#0c0918', '#3c2d5c');

      for (const pxCenter of [240, 720]) {
        // 2-tier Sanctuary Pavilion anchored solidly onto the granite retaining terrace
        for (let t = 0; t < 2; t++) {
          const rw = 176 - t * 38;
          const ry = 136 - t * 44;
          const rx = pxCenter - rw * 0.5;
          ctx.fillStyle = pal.conduitMid;
          ctx.fillRect(rx + 18, ry, rw - 36, 44);
          ctx.fillStyle = '#1f1636';
          ctx.beginPath();
          ctx.moveTo(rx - 14, ry + 6);
          ctx.quadraticCurveTo(pxCenter, ry - 18, rx + rw + 14, ry + 6);
          ctx.closePath();
          ctx.fill();
        }
      }

      applyVectorPixelHybridPass(ctx, W, H, 104, 10, 2);

      // Warm pixel shoji-lantern windows & stone water spillway mouths at x=480
      for (const pxCenter of [240, 720]) {
        pxRect(ctx, pxCenter - 14, 148, 10, 18, '#ffd32a');
        pxRect(ctx, pxCenter + 4, 148, 10, 18, '#ffd32a');
        ctx.strokeStyle = '#070914';
        ctx.lineWidth = 4;
        ctx.strokeRect(pxCenter - 70, 136, 140, 40);
      }
      pxRect(ctx, 464, 172, 32, 16, '#070914');
      pxRect(ctx, 468, 176, 24, 12, '#70a1ff');
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 176);
      ctx.lineTo(W, 176);
      ctx.stroke();
    } else if (arenaId === 'lava_pit') {
      // Overhead Refractory Firebrick Magma Aqueduct Trough & Tilted Smelting Crucibles!
      // Physical cause: transports molten slag & pours it down spouts at x=240 and x=720!
      ctx.fillStyle = pal.conduitMid;
      ctx.fillRect(0, 96, W, 42);
      drawPixelMasonryCourses(ctx, 0, 96, W, 42, '#0d060a', '#4a1e28');

      // Arched viaduct piers supporting the magma aqueduct
      for (let ax = 0; ax <= W; ax += 240) {
        ctx.fillStyle = pal.conduitDark;
        ctx.fillRect(ax - 26, 138, 52, H - 138);
      }

      // Giant tilted iron smelting crucibles at x=240 & x=720
      for (const cxSpout of [240, 720]) {
        ctx.fillStyle = '#2e1824';
        ctx.beginPath();
        ctx.roundRect(cxSpout - 44, 48, 88, 56, 12);
        ctx.fill();
      }

      applyVectorPixelHybridPass(ctx, W, H, 104, 10, 2);

      // Glowing molten top channel + open spillway nozzles at x=240 & x=720!
      pxRect(ctx, 0, 92, W, 6, '#ff7f50');
      for (const cxSpout of [240, 720]) {
        drawPixelChain(ctx, cxSpout - 30, 4, cxSpout - 30, 52, 0, '#2a1d28', '#574254');
        drawPixelChain(ctx, cxSpout + 30, 4, cxSpout + 30, 52, 0, '#2a1d28', '#574254');
        pxRect(ctx, cxSpout - 14, 118, 28, 24, '#ff5e00');
        pxRect(ctx, cxSpout - 8, 120, 16, 22, '#ffd32a');
        ctx.strokeStyle = '#070914';
        ctx.lineWidth = 4;
        ctx.strokeRect(cxSpout - 44, 48, 88, 56);
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 96, W, 42);
    } else if (arenaId === 'ocean_boat') {
      // Arched Stone Breakwater Sea-Wall, Drydock Cranes & Taut Iron Harbor-Blockade Chains!
      ctx.fillStyle = pal.conduitMid;
      ctx.fillRect(0, 164, W, H - 164);
      drawPixelMasonryCourses(ctx, 0, 164, W, 156, '#071322', '#24527d');

      // Cut arched sea-sluice tunnels through breakwater
      ctx.globalCompositeOperation = 'destination-out';
      for (const archX of [160, 480, 800]) {
        ctx.beginPath();
        ctx.arc(archX, 260, 58, Math.PI, 0);
        ctx.lineTo(archX + 58, H);
        ctx.lineTo(archX - 58, H);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';

      // Crenellated sea-bastion turrets & wooden harbor cranes at x=320 & x=640
      for (const tx of [320, 640]) {
        ctx.fillStyle = pal.conduitDark;
        ctx.fillRect(tx - 34, 96, 68, 70);
      }

      applyVectorPixelHybridPass(ctx, W, H, 104, 10, 2);

      // Taut Harbor-Blockade Iron Chains slung between sea-towers!
      drawPixelChain(ctx, 0, 128, 320, 128, 22, '#162c46', '#48dbfb');
      drawPixelChain(ctx, 320, 128, 640, 128, 24, '#162c46', '#48dbfb');
      drawPixelChain(ctx, 640, 128, W, 128, 22, '#162c46', '#48dbfb');

      for (const tx of [320, 640]) {
        pxRect(ctx, tx - 8, 114, 16, 20, '#ffd32a');
        ctx.strokeStyle = '#070914';
        ctx.lineWidth = 4;
        ctx.strokeRect(tx - 34, 96, 68, 70);
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 164);
      ctx.lineTo(W, 164);
      ctx.stroke();
    } else if (arenaId === 'glass_bridge') {
      // Twin Diagrid Steel Megacolumns, Tuned-Mass-Damper & Cantilevered Box-Truss Outriggers!
      for (const colX of [180, 780]) {
        ctx.fillStyle = pal.conduitMid;
        ctx.fillRect(colX - 56, 18, 112, H - 18);
      }
      // Horizontal cantilevered steel skybridge truss connecting the twin towers
      ctx.fillStyle = pal.conduitDark;
      ctx.fillRect(0, 148, W, 38);

      applyVectorPixelHybridPass(ctx, W, H, 104, 10, 2);

      // Crisp vector X-bracing diagrid & cyan aircraft/structural status strips
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      for (const colX of [180, 780]) {
        ctx.strokeRect(colX - 56, 18, 112, H - 18);
        for (let y = 24; y < H - 36; y += 48) {
          ctx.beginPath();
          ctx.moveTo(colX - 54, y);
          ctx.lineTo(colX + 54, y + 48);
          ctx.moveTo(colX + 54, y);
          ctx.lineTo(colX - 54, y + 48);
          ctx.stroke();
        }
        pxRect(ctx, colX - 4, 32, 8, H - 48, '#00f5d4');
      }
      for (let tx = 0; tx < W; tx += 48) {
        ctx.beginPath();
        ctx.moveTo(tx, 148);
        ctx.lineTo(tx + 48, 186);
        ctx.moveTo(tx + 48, 148);
        ctx.lineTo(tx, 186);
        ctx.stroke();
      }
      ctx.strokeRect(0, 148, W, 38);
    } else if (arenaId === 'box_warehouse') {
      // Pressurized Bio-Refinery Pipe Bridges, Centrifugal Pumps & Slime Spillway Nozzles!
      ctx.fillStyle = pal.conduitMid;
      ctx.fillRect(0, 88, W, 34);
      for (const vatX of [240, 720]) {
        ctx.fillStyle = pal.conduitDark;
        ctx.beginPath();
        ctx.roundRect(vatX - 52, 34, 104, 176, 16);
        ctx.fill();
        ctx.fillStyle = '#185c3c';
        ctx.fillRect(vatX - 34, 62, 68, 96);
      }

      applyVectorPixelHybridPass(ctx, W, H, 104, 10, 2);

      for (const vatX of [240, 720]) {
        // Pixel sight-gauge meniscus + bubbles + open bottom discharge nozzle!
        pxRect(ctx, vatX - 34, 68, 68, 6, '#7bed9f');
        pxRect(ctx, vatX - 16, 118, 8, 8, '#7bed9f');
        pxRect(ctx, vatX + 10, 96, 10, 10, '#7bed9f');
        pxRect(ctx, vatX - 14, 206, 28, 18, '#2ed573');
        ctx.strokeStyle = '#070914';
        ctx.lineWidth = 4;
        ctx.strokeRect(vatX - 52, 34, 104, 176);
      }
      pxRect(ctx, 0, 100, W, 8, '#2ed573');
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 88, W, 34);
    } else if (arenaId === 'sky_shrine') {
      // Carved Marble Meridian Arches & Taut Golden Resonance Chains tethering drifting sanctums!
      for (const archX of [240, 720]) {
        ctx.fillStyle = pal.conduitMid;
        ctx.beginPath();
        ctx.arc(archX, 186, 92, Math.PI, 0);
        ctx.lineTo(archX + 92, 256);
        ctx.lineTo(archX + 58, 256);
        ctx.arc(archX, 186, 58, 0, Math.PI, true);
        ctx.lineTo(archX - 92, 256);
        ctx.closePath();
        ctx.fill();
      }

      applyVectorPixelHybridPass(ctx, W, H, 106, 10, 2);

      drawPixelChain(ctx, 0, 156, 240, 156, 18, '#6e5218', '#ffd32a');
      drawPixelChain(ctx, 240, 156, 720, 156, 28, '#6e5218', '#ffd32a');
      drawPixelChain(ctx, 720, 156, W, 156, 18, '#6e5218', '#ffd32a');

      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      for (const archX of [240, 720]) {
        ctx.beginPath();
        ctx.arc(archX, 186, 92, Math.PI, 0);
        ctx.stroke();
        pxRect(ctx, archX - 6, 86, 12, 16, '#74f2ff');
      }
    } else if (arenaId === 'enclosed_sky') {
      // Celestial Energy Rings — sealed colosseum power conduits linking floating orb fragments!
      ctx.fillStyle = pal.conduitMid;
      ctx.fillRect(0, 108, W, 40);
      for (const rx of [220, 480, 740]) {
        ctx.beginPath();
        ctx.arc(rx, 128, 44, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(116,242,255,0.18)';
        ctx.fill();
        ctx.strokeStyle = '#00f5d4';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      applyVectorPixelHybridPass(ctx, W, H, 104, 10, 2);
      // Orb-repair energy beams between rings
      ctx.strokeStyle = 'rgba(72,219,251,0.28)';
      ctx.lineWidth = 2;
      for (const [a, b] of [[220, 480], [480, 740]]) {
        ctx.beginPath();
        ctx.moveTo(a, 128);
        ctx.lineTo(b, 128);
        ctx.stroke();
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 108, W, 40);
    } else if (arenaId === 'floating_isles') {
      // Gravitite Tether Chains — chains linking drifting isles to central gravitite source!
      ctx.fillStyle = pal.conduitMid;
      ctx.fillRect(0, 128, W, 34);
      drawPixelChain(ctx, 0, 104, 240, 104, 16, '#1a2a52', '#48dbfb');
      drawPixelChain(ctx, 240, 104, 480, 104, 20, '#1a2a52', '#48dbfb');
      drawPixelChain(ctx, 480, 104, 720, 104, 16, '#1a2a52', '#48dbfb');
      drawPixelChain(ctx, 720, 104, W, 104, 20, '#1a2a52', '#48dbfb');
      applyVectorPixelHybridPass(ctx, W, H, 104, 10, 2);
      // Island anchor keystones
      for (const kx of [120, 360, 600, 840]) {
        pxRect(ctx, kx - 10, 68, 20, 40, '#00a8ff');
        pxRect(ctx, kx - 6, 82, 12, 26, '#74f2ff');
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 128);
      ctx.lineTo(W, 128);
      ctx.stroke();
    } else if (arenaId === 'clockwork_spire') {
      // Gear Train Conduits — meshing brass gears driving piston conduits across spire!
      ctx.fillStyle = pal.conduitMid;
      ctx.fillRect(0, 104, W, 38);
      for (const gx of [160, 440, 720]) {
        ctx.beginPath();
        ctx.arc(gx, 124, 26, 0, Math.PI * 2);
        ctx.fillStyle = '#2e2214';
        ctx.fill();
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 3;
        ctx.stroke();
        for (let t = 0; t < 8; t++) {
          const a = (t * Math.PI * 2) / 8;
          pxRect(ctx, gx + Math.cos(a) * 30 - 3, 124 + Math.sin(a) * 30 - 3, 6, 6, '#d97706');
        }
      }
      applyVectorPixelHybridPass(ctx, W, H, 104, 10, 2);
      // Piston struts between gears
      ctx.fillStyle = '#3a2e1e';
      for (const [a, b] of [[160, 440], [440, 720]]) {
        ctx.fillRect(a + 28, 112, b - a - 56, 10);
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 104, W, 38);
    } else if (arenaId === 'ancient_ruins') {
      // Ruin Arch Conduits — weathered stone arches and broken columns across midground!
      ctx.fillStyle = pal.conduitMid;
      ctx.fillRect(0, 136, W, 34);
      for (const ax of [140, 400, 660]) {
        ctx.fillStyle = '#28202c';
        ctx.beginPath();
        ctx.arc(ax, 136, 44, Math.PI, 0);
        ctx.lineTo(ax + 44, 210);
        ctx.lineTo(ax + 28, 210);
        ctx.arc(ax, 136, 28, 0, Math.PI, true);
        ctx.lineTo(ax - 44, 210);
        ctx.closePath();
        ctx.fill();
      }
      applyVectorPixelHybridPass(ctx, W, H, 106, 10, 2);
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 3.5;
      for (const ax of [140, 400, 660]) {
        ctx.beginPath();
        ctx.arc(ax, 136, 44, Math.PI, 0);
        ctx.stroke();
      }
    } else if (arenaId === 'moon_bay') {
      // Lunar Dust Conduits — regolith drift channels and low-gravity dust plumes!
      ctx.fillStyle = pal.conduitMid;
      ctx.fillRect(0, 144, W, 30);
      ctx.fillStyle = 'rgba(72,219,251,0.18)';
      for (let dx = 40; dx < W; dx += 180) {
        ctx.beginPath();
        ctx.moveTo(dx, 144);
        ctx.lineTo(dx + 12, 110);
        ctx.lineTo(dx + 28, 144);
        ctx.closePath();
        ctx.fill();
      }
      applyVectorPixelHybridPass(ctx, W, H, 102, 10, 2);
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 144);
      ctx.lineTo(W, 144);
      ctx.stroke();
    } else if (arenaId === 'solar_flare') {
      // Solar Flux Conduits — plasma channel loops carrying solar energy downward!
      ctx.fillStyle = pal.conduitMid;
      ctx.fillRect(0, 96, W, 44);
      ctx.fillStyle = '#2e1408';
      for (const sx of [160, 440, 720]) {
        ctx.beginPath();
        ctx.moveTo(sx - 14, 96);
        ctx.lineTo(sx + 14, 96);
        ctx.lineTo(sx + 8, 140);
        ctx.lineTo(sx - 8, 140);
        ctx.closePath();
        ctx.fill();
      }
      applyVectorPixelHybridPass(ctx, W, H, 104, 10, 2);
      // Glowing plasma fill inside conduits
      ctx.fillStyle = '#ff5e00';
      for (const sx of [160, 440, 720]) {
        pxRect(ctx, sx - 6, 102, 12, 32);
        pxRect(ctx, sx - 2, 106, 4, 24, '#ffd32a');
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 96, W, 44);
    } else if (arenaId === 'void_station') {
      // Orbital Truss Conduits — station framework rings and zero-g conduit bays!
      ctx.fillStyle = pal.conduitMid;
      ctx.fillRect(0, 120, W, 40);
      for (const bx of [140, 420, 700]) {
        ctx.fillStyle = '#0e1628';
        ctx.beginPath();
        ctx.roundRect(bx - 30, 44, 60, H - 44, 10);
        ctx.fill();
      }
      applyVectorPixelHybridPass(ctx, W, H, 104, 10, 2);
      // Ring conduit sections
      ctx.fillStyle = '#48dbfb';
      for (const bx of [140, 420, 700]) {
        pxRect(ctx, bx - 8, 58, 16, 62);
        pxRect(ctx, bx - 4, 66, 8, 46, '#70e1f5');
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 120, W, 40);
    } else if (arenaId === 'earth_core') {
      // Magma Convection Conduits — superheated magma channels feeding core forge!
      ctx.fillStyle = pal.conduitMid;
      ctx.fillRect(0, 100, W, 44);
      drawPixelMasonryCourses(ctx, 0, 100, W, 44, '#0d060a', '#4a1e28');
      for (const mx of [220, 500, 780]) {
        pxRect(ctx, mx - 6, 54, 12, H - 66, '#b33939');
        pxRect(ctx, mx - 2, 54, 4, H - 66, '#ff7f50');
      }
      applyVectorPixelHybridPass(ctx, W, H, 104, 10, 2);
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 100, W, 44);
    } else if (arenaId === 'frost_peak') {
      // Frost Conduit Pillars — ice-encased structural struts and glacial calving channels!
      ctx.fillStyle = pal.conduitMid;
      ctx.fillRect(0, 132, W, 36);
      for (const px of [160, 440, 720]) {
        ctx.fillStyle = '#1a304e';
        ctx.beginPath();
        ctx.moveTo(px - 24, 132);
        ctx.lineTo(px + 24, 132);
        ctx.lineTo(px + 10, 200);
        ctx.lineTo(px - 10, 200);
        ctx.closePath();
        ctx.fill();
      }
      applyVectorPixelHybridPass(ctx, W, H, 104, 10, 2);
      // Glacial calving fracture lines
      ctx.strokeStyle = '#bae6fd';
      ctx.lineWidth = 3;
      for (const px of [160, 440, 720]) {
        ctx.beginPath();
        ctx.moveTo(px - 8, 132);
        ctx.lineTo(px - 14, 164);
        ctx.moveTo(px + 8, 132);
        ctx.lineTo(px + 14, 166);
        ctx.stroke();
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 132);
      ctx.lineTo(W, 132);
      ctx.stroke();
    } else if (arenaId === 'highway') {
      // Neon Traffic Conduit Strips — glowing light-bar lanes above elevated expressway!
      ctx.fillStyle = pal.conduitMid;
      ctx.fillRect(0, 118, W, 42);
      for (let tx = 20; tx < W; tx += 120) {
        ctx.fillStyle = '#1a2238';
        ctx.fillRect(tx, 128, 90, 26);
        ctx.fillStyle = '#00f5d4';
        pxRect(ctx, tx + 6, 134, 14, 14);
        ctx.fillStyle = '#ff2a85';
        pxRect(ctx, tx + 46, 134, 14, 14);
      }
      applyVectorPixelHybridPass(ctx, W, H, 104, 10, 2);
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 118, W, 42);
    } else {
      // Ricochet Vault Hydraulic Pistons / Boss Citadel Core-Power Plasma Aqueducts!
      ctx.fillStyle = pal.conduitMid;
      ctx.fillRect(0, 118, W, 44);
      for (const pxCol of [160, 480, 800]) {
        ctx.fillStyle = pal.conduitDark;
        ctx.fillRect(pxCol - 38, 42, 76, H - 42);
      }

      applyVectorPixelHybridPass(ctx, W, H, 104, 10, 2);

      pxRect(ctx, 0, 134, W, 10, pal.conduitRim);
      for (const pxCol of [160, 480, 800]) {
        pxRect(ctx, pxCol - 6, 54, 12, H - 66, pal.accentHex);
        ctx.strokeStyle = '#070914';
        ctx.lineWidth = 4;
        ctx.strokeRect(pxCol - 38, 42, 76, H - 42);
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 118, W, 44);
    }
  });
}

// ============================================================================
// LAYER 4: NEAR SUB-STAGE LOAD-BEARING FOUNDATIONS & PHYSICAL REACTION (960 x 280)
// ============================================================================
export function ensureStageNearFoundationLayer(
  scene: Phaser.Scene,
  arenaId: ArenaId
): string {
  const key = `vpx_L4_found_${arenaId}`;
  if (scene.textures.exists(key)) return key;
  const pal = getHybridStagePalette(arenaId);

  return packProceduralCanvas(scene, key, 960, 280, (ctx, W, H) => {
    // Top load-bearing girder/lintel beam + periodic support piers / cables / crystal roots
    ctx.fillStyle = pal.foundMid;
    ctx.fillRect(0, 14, W, 32);

    for (let px = 120; px < W; px += 240) {
      if (arenaId === 'sky_shrine') {
        // Inverted Gravitite Ore Crystal Root-Clusters lifting the sanctuary from underneath!
        ctx.fillStyle = pal.foundMid;
        ctx.beginPath();
        ctx.moveTo(px - 48, 46);
        ctx.lineTo(px + 48, 46);
        ctx.lineTo(px + 18, 174);
        ctx.lineTo(px, 232);
        ctx.lineTo(px - 18, 174);
        ctx.closePath();
        ctx.fill();
      } else {
        // Structural Timber Trestles / Iron Foundry Piers / Wet Stone Pilings / Seismic Springs
        ctx.fillStyle = pal.foundDark;
        ctx.fillRect(px - 34, 46, 68, H - 46);
        // Diagonal cross-bracing struts
        ctx.strokeStyle = pal.foundMid;
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.moveTo(px - 34, 54);
        ctx.lineTo(px - 110, 146);
        ctx.moveTo(px + 34, 54);
        ctx.lineTo(px + 110, 146);
        ctx.stroke();
      }
    }

    applyVectorPixelHybridPass(ctx, W, H, 102, 10, 2);

    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 4;
    ctx.strokeRect(0, 14, W, 32);

    for (let px = 120; px < W; px += 240) {
      if (arenaId === 'sky_shrine') {
        pxRect(ctx, px - 8, 124, 16, 78, '#00a8ff');
        pxRect(ctx, px - 4, 144, 8, 72, '#74f2ff');
      } else if (arenaId === 'lava_pit' || arenaId === 'boss_citadel') {
        // Red-hot conductive thermal glow at base of piers where they meet the magma!
        pxRect(ctx, px - 32, H - 48, 64, 24, '#b33939');
        pxRect(ctx, px - 32, H - 24, 64, 24, '#ff7f50');
        ctx.strokeRect(px - 34, 46, 68, H - 46);
      } else if (arenaId === 'ocean_boat') {
        // Dark wet high-tide watermark & green barnacle band on harbor pilings!
        pxRect(ctx, px - 32, H - 56, 64, 22, '#0d3b38');
        pxRect(ctx, px - 32, H - 34, 64, 34, '#061322');
        ctx.strokeRect(px - 34, 46, 68, H - 46);
      } else if (arenaId === 'ricochet_cage') {
        // Heavy Seismic Coil-Spring ribs!
        for (let sy = 68; sy < H - 24; sy += 26) {
          pxRect(ctx, px - 38, sy, 76, 10, '#ffd32a');
        }
        ctx.strokeRect(px - 34, 46, 68, H - 46);
      } else if (arenaId === 'enclosed_sky') {
        // Celestial Strut — glowing crystal root column lifting sealed colosseum deck!
        pxRect(ctx, px - 4, 56, 8, H - 68, '#00f5d4');
        pxRect(ctx, px - 2, 72, 4, 40, '#74f2ff');
        ctx.strokeRect(px - 34, 46, 68, H - 46);
      } else if (arenaId === 'floating_isles') {
        // Gravitite Root Cluster — inverted crystal roots tethering floating isle decks!
        ctx.fillStyle = '#00a8ff';
        ctx.beginPath();
        ctx.moveTo(px - 28, 56);
        ctx.lineTo(px + 28, 56);
        ctx.lineTo(px + 10, 174);
        ctx.lineTo(px, 220);
        ctx.lineTo(px - 10, 174);
        ctx.closePath();
        ctx.fill();
        pxRect(ctx, px - 2, 122, 4, 68, '#74f2ff');
        ctx.strokeStyle = '#070914';
        ctx.lineWidth = 3;
        ctx.strokeRect(px - 34, 46, 68, H - 46);
      } else if (arenaId === 'clockwork_spire') {
        // Piston Drive Column — brass piston strut with gear crown at top!
        ctx.fillStyle = '#2e2214';
        ctx.fillRect(px - 30, 56, 60, H - 56);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(px - 10, 50, 20, 14);
        pxRect(ctx, px - 4, 64, 8, H - 76, '#d97706');
        ctx.strokeRect(px - 34, 46, 68, H - 46);
      } else if (arenaId === 'ancient_ruins') {
        // Weathered Stone Pilings — cracked megalith supports with lichen bands!
        ctx.fillStyle = '#28202c';
        ctx.fillRect(px - 30, 56, 60, H - 56);
        ctx.fillStyle = '#b8860b';
        pxRect(ctx, px - 30, 66, 60, 6);
        pxRect(ctx, px - 30, H - 30, 60, 6);
        ctx.strokeRect(px - 34, 46, 68, H - 46);
      } else if (arenaId === 'moon_bay') {
        // Lunar Regolith Piers — dust-covered stone supports with crater footings!
        ctx.fillStyle = '#1a1e30';
        ctx.fillRect(px - 30, 56, 60, H - 56);
        pxRect(ctx, px - 26, H - 34, 52, 12, '#0c0e18');
        pxRect(ctx, px - 4, 64, 8, H - 76, '#48dbfb');
        ctx.strokeRect(px - 34, 46, 68, H - 46);
      } else if (arenaId === 'solar_flare') {
        // Plasma Conduit Column — superheated magma-strut with solar flare bands!
        ctx.fillStyle = '#220a08';
        ctx.fillRect(px - 30, 56, 60, H - 56);
        pxRect(ctx, px - 4, 56, 8, H - 68, '#ff5e00');
        pxRect(ctx, px - 6, H - 40, 12, 20, '#ffd32a');
        ctx.strokeRect(px - 34, 46, 68, H - 46);
      } else if (arenaId === 'void_station') {
        // Orbital Truss Column — zero-g station framework with conduit rings!
        ctx.fillStyle = '#0e1628';
        ctx.fillRect(px - 30, 56, 60, H - 56);
        pxRect(ctx, px - 4, 64, 8, H - 76, '#48dbfb');
        for (let sy = 80; sy < H - 30; sy += 44) {
          pxRect(ctx, px - 34, sy, 68, 4, '#70e1f5');
        }
        ctx.strokeRect(px - 34, 46, 68, H - 46);
      } else if (arenaId === 'earth_core') {
        // Magma Convection Column — obsidian strut with glowing thermal veins!
        ctx.fillStyle = '#160804';
        ctx.fillRect(px - 30, 56, 60, H - 56);
        pxRect(ctx, px - 4, 56, 8, H - 68, '#ff9f43');
        pxRect(ctx, px - 8, H - 36, 16, 16, '#ff5e00');
        ctx.strokeRect(px - 34, 46, 68, H - 46);
      } else if (arenaId === 'frost_peak') {
        // Glacial Ice Column — frost-rimed strut with calving fracture bands!
        ctx.fillStyle = '#1a304e';
        ctx.fillRect(px - 30, 56, 60, H - 56);
        pxRect(ctx, px - 4, 56, 8, H - 68, '#bae6fd');
        pxRect(ctx, px - 10, H - 30, 20, 6, '#74f2ff');
        ctx.strokeRect(px - 34, 46, 68, H - 46);
      } else if (arenaId === 'highway') {
        // Neon Guardrail Column — steel strut with neon light-bar bands!
        ctx.fillStyle = '#1e2238';
        ctx.fillRect(px - 30, 56, 60, H - 56);
        pxRect(ctx, px - 4, 56, 8, H - 68, '#00f5d4');
        pxRect(ctx, px - 12, H - 26, 24, 8, '#ff2a85');
        ctx.strokeRect(px - 34, 46, 68, H - 46);
      } else {
        pxRect(ctx, px - 4, 56, 8, H - 68, pal.accentHex);
        ctx.strokeRect(px - 34, 46, 68, H - 46);
      }
    }
  });
}

// ============================================================================
// LAYER 6 DRIFT WISPS: LOGICAL ENVIRONMENT CLOUDS / FORGE SMOKE / VAPOR (340 x 104)
// ============================================================================
export function ensureStageAtmoWispTexture(
  scene: Phaser.Scene,
  arenaId: ArenaId
): string {
  const key = `px_cloud_${arenaId}`;
  if (scene.textures.exists(key)) return key;
  const pal = getHybridStagePalette(arenaId);

  return packProceduralCanvas(scene, key, 340, 104, (ctx, W, H) => {
    const puffs = [
      [64, 62, 28],
      [114, 48, 38],
      [174, 42, 42],
      [232, 52, 33],
      [276, 64, 23],
    ];
    const cg = ctx.createLinearGradient(0, 14, 0, H - 14);
    cg.addColorStop(0, pal.wispTop);
    cg.addColorStop(1, pal.wispBot);
    ctx.fillStyle = cg;
    for (const [px, py, pr] of puffs) {
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.roundRect(52, 58, 236, 26, 12);
    ctx.fill();

    applyVectorPixelHybridPass(ctx, W, H, 98, 8, 2);

    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 3.2;
    for (const [px, py, pr] of puffs) {
      ctx.beginPath();
      ctx.arc(px, py, pr, Math.PI * 1.04, Math.PI * 1.96);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(52, 84);
    ctx.lineTo(288, 84);
    ctx.stroke();
    void W;
  });
}

// ============================================================================
// LAYER 5: REAL MULTI-FRAME VECTOR + PIXEL-ART ANIMATED FX FLIPBOOKS!
// ============================================================================
export interface StageAnimatedFxPack {
  fallFrames: string[];
  arcFrames: string[];
  fireFrames: string[];
  rotorKey: string;
  beamKey: string;
}

export function ensureStageAnimatedFxPack(
  scene: Phaser.Scene,
  arenaId: ArenaId
): StageAnimatedFxPack {
  const pal = getHybridStagePalette(arenaId);

  // 1) 4-Frame Cascading Spillway Flipbook (Magma Chute / Bio-Slime Sluice / Gorge Waterfall)
  const streamKind =
    pal.fluidKind === 'magma'
      ? 'magma'
      : pal.fluidKind === 'slime'
        ? 'slime'
        : 'water';
  const fallFrames: string[] = [];
  for (let f = 0; f < 4; f++) {
    const k = `vpx_fx_stream_${streamKind}_${f}`;
    fallFrames.push(k);
    if (!scene.textures.exists(k)) {
      packProceduralCanvas(scene, k, 88, 260, (ctx, w, h) => {
        const cx = w * 0.5;
        const outerCol =
          streamKind === 'magma' ? '#eb2f06' : streamKind === 'slime' ? '#10ac84' : '#0984e3';
        const midCol =
          streamKind === 'magma' ? '#ff9f1a' : streamKind === 'slime' ? '#2ed573' : '#48dbfb';
        const coreCol =
          streamKind === 'magma' ? '#fff200' : streamKind === 'slime' ? '#c8ff8c' : '#dff9fb';

        // Crisp vector ink outer silhouette
        ctx.fillStyle = '#070914';
        ctx.fillRect(cx - 22, 0, 44, h - 18);
        ctx.fillStyle = outerCol;
        ctx.fillRect(cx - 18, 0, 36, h - 18);
        ctx.fillStyle = midCol;
        ctx.fillRect(cx - 12, 0, 24, h - 18);

        // Animated scrolling 2px pixel-art core ribbons & falling globs/crusts!
        const scrollY = f * 16;
        for (let y = -48; y < h - 24; y += 64) {
          const yy = y + scrollY;
          if (yy + 28 > 0 && yy < h - 22) {
            pxRect(ctx, cx - 6, Math.max(0, yy), 12, 26, coreCol);
            pxRect(ctx, cx - 14 + ((f & 1) * 18), Math.max(0, yy + 14), 8, 12, coreCol);
          }
        }

        // Animated pixel splash plume at the bottom where stream impacts the pool!
        for (let sp = 0; sp < 5; sp++) {
          const ang = -Math.PI * (0.18 + sp * 0.16);
          const dist = 14 + ((f * 7 + sp * 9) % 22);
          pxRect(
            ctx,
            cx + Math.cos(ang) * dist - 3,
            h - 22 + Math.sin(ang) * (dist * 0.55),
            6,
            6,
            sp % 2 === 0 ? coreCol : midCol
          );
        }
        pxRect(ctx, cx - 28, h - 22, 56, 12, midCol);
        pxRect(ctx, cx - 20, h - 18, 40, 8, coreCol);
      });
    }
  }

  // 2) 4-Frame Crackling High-Voltage / Astral Ley-Line / Core-Plasma Arc Flipbook!
  const arcFrames: string[] = [];
  for (let f = 0; f < 4; f++) {
    const k = `vpx_fx_arc_${arenaId}_${f}`;
    arcFrames.push(k);
    if (!scene.textures.exists(k)) {
      packProceduralCanvas(scene, k, 120, 190, (ctx, w, h) => {
        const cx = w * 0.5;
        const pts: [number, number][] = [[cx, 8]];
        for (let s = 1; s <= 6; s++) {
          const dir = (s + f) % 2 === 0 ? 1 : -1;
          const off = dir * (10 + ((s * 13 + f * 17) % 18));
          pts.push([s === 6 ? cx : cx + off, (s * (h - 16)) / 6 + 8]);
        }

        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#070914';
        ctx.lineWidth = 10;
        ctx.beginPath();
        pts.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
        ctx.stroke();

        ctx.strokeStyle = pal.accentHex;
        ctx.lineWidth = 6;
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // Pixel-art spark nodes at arc vertices
        for (let s = 1; s < pts.length - 1; s += 2) {
          pxRect(ctx, pts[s][0] - 4, pts[s][1] - 4, 8, 8, pal.accentSecondary);
        }
      });
    }
  }

  // 3) 4-Frame Pixel-Vector Roaring Brazier / Furnace Flame Flipbook!
  const fireFrames: string[] = [];
  for (let f = 0; f < 4; f++) {
    const k = `vpx_fx_fire_${f}`;
    fireFrames.push(k);
    if (!scene.textures.exists(k)) {
      packProceduralCanvas(scene, k, 64, 88, (ctx, w, h) => {
        const cx = w * 0.5;
        const sway = (f % 2 === 0 ? -1 : 1) * (3 + f);
        ctx.fillStyle = '#070914';
        ctx.beginPath();
        ctx.moveTo(cx - 20, h - 8);
        ctx.quadraticCurveTo(cx - 24, h * 0.5, cx + sway, 12 + (f % 2) * 6);
        ctx.quadraticCurveTo(cx + 24, h * 0.5, cx + 20, h - 8);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#ff5e00';
        ctx.beginPath();
        ctx.moveTo(cx - 16, h - 10);
        ctx.quadraticCurveTo(cx - 18, h * 0.52, cx + sway, 18 + (f % 2) * 5);
        ctx.quadraticCurveTo(cx + 18, h * 0.52, cx + 16, h - 10);
        ctx.closePath();
        ctx.fill();

        pxRect(ctx, cx - 8 + sway * 0.4, h - 38, 16, 26, '#ffd32a');
        pxRect(ctx, cx - 4 + sway * 0.4, h - 28, 8, 16, '#ffffff');
        pxRect(ctx, cx + sway, 6 + ((f * 7) % 10), 4, 4, '#ffd32a');
      });
    }
  }

  // 4) Rotating Turbine / Vault Gear / Astrolabe Ring!
  const rotorKey = `vpx_fx_rotor_${arenaId}`;
  if (!scene.textures.exists(rotorKey)) {
    packProceduralCanvas(scene, rotorKey, 148, 148, (ctx, w, h) => {
      const cx = w * 0.5;
      const cy = h * 0.5;
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.arc(cx, cy, 54, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = pal.accentHex;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(cx, cy, 54, 0, Math.PI * 2);
      ctx.stroke();

      const blades = arenaId === 'sky_shrine' ? 6 : 8;
      for (let i = 0; i < blades; i++) {
        const a = (i * Math.PI * 2) / blades;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(a);
        ctx.fillStyle = '#070914';
        ctx.fillRect(-5, 10, 10, 52);
        ctx.fillStyle = pal.conduitRim;
        ctx.fillRect(-3, 12, 6, 48);
        ctx.restore();
      }
      pxRect(ctx, cx - 8, cy - 8, 16, 16, '#070914');
      pxRect(ctx, cx - 4, cy - 4, 8, 8, pal.accentSecondary);
    });
  }

  // 5) Clean Volumetric Sweeping Lighthouse / Searchlight / Eclipse Beam!
  const beamKey = `vpx_fx_beam_${arenaId}`;
  if (!scene.textures.exists(beamKey)) {
    packProceduralCanvas(scene, beamKey, 220, 360, (ctx, w, h) => {
      const cx = w * 0.5;
      const lg = ctx.createLinearGradient(cx, 0, cx, h);
      lg.addColorStop(0, pal.accentSecondary + '66');
      lg.addColorStop(0.55, pal.accentHex + '28');
      lg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(cx - 12, 0);
      ctx.lineTo(cx + 12, 0);
      ctx.lineTo(cx + 98, h);
      ctx.lineTo(cx - 98, h);
      ctx.closePath();
      ctx.fill();
    });
  }

  return { fallFrames, arcFrames, fireFrames, rotorKey, beamKey };
}

// ============================================================================
// LAYER 4B: CONTINUOUS GROUND COURTYARD / ROOFTOP DECK / DEEP FLUID ABYSS BASIN
// Eliminates pillars ending in mid-air AND fluid strips cutting off over void!
// ============================================================================
export function ensureStageSubfloorDeckLayer(
  scene: Phaser.Scene,
  arenaId: ArenaId
): string {
  const key = `vpx_subfloor_deck_${arenaId}`;
  if (scene.textures.exists(key)) return key;
  const pal = getHybridStagePalette(arenaId);

  return packProceduralCanvas(scene, key, 960, 360, (ctx, W, H) => {
    if (pal.fluidKind === 'magma') {
      // Deep Volcanic Magma Mantle & Basalt Crust Basin (lava_pit / boss_citadel)
      const mg = ctx.createLinearGradient(0, 0, 0, H);
      mg.addColorStop(0, arenaId === 'boss_citadel' ? '#eb2f06' : '#f97316');
      mg.addColorStop(0.28, '#b91c1c');
      mg.addColorStop(0.62, '#450a0a');
      mg.addColorStop(1, '#09030a');
      ctx.fillStyle = mg;
      ctx.fillRect(0, 0, W, H);

      // Convective glowing magma veins & submerged basalt shelf blocks
      ctx.fillStyle = '#1c0b14';
      for (let bx = 0; bx < W; bx += 160) {
        ctx.beginPath();
        ctx.moveTo(bx, H);
        ctx.lineTo(bx + 18, 128 + ((bx * 7) % 36));
        ctx.lineTo(bx + 138, 136 + ((bx * 11) % 32));
        ctx.lineTo(bx + 160, H);
        ctx.closePath();
        ctx.fill();
      }
      applyVectorPixelHybridPass(ctx, W, H, 128, 12, 2);

      for (let bx = 40; bx < W; bx += 160) {
        pxRect(ctx, bx + 36, 42, 68, 10, '#ffd32a');
        pxRect(ctx, bx + 52, 84, 44, 6, '#ff7f50');
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 132);
      for (let bx = 0; bx <= W; bx += 160) {
        ctx.lineTo(bx + 80, 118);
        ctx.lineTo(bx + 160, 132);
      }
      ctx.stroke();
    } else if (pal.fluidKind === 'ocean') {
      // Deep Abyssal Ocean Trench & Submerged Harbor Stone Seawall Footings
      const og = ctx.createLinearGradient(0, 0, 0, H);
      og.addColorStop(0, '#0984e3');
      og.addColorStop(0.26, '#065299');
      og.addColorStop(0.64, '#04294f');
      og.addColorStop(1, '#020c1b');
      ctx.fillStyle = og;
      ctx.fillRect(0, 0, W, H);

      // Submerged harbor masonry footings & caustic light shafts
      ctx.fillStyle = 'rgba(116, 242, 255, 0.14)';
      for (let sx = 60; sx < W; sx += 240) {
        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx + 54, 0);
        ctx.lineTo(sx + 108, 220);
        ctx.lineTo(sx - 24, 220);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = '#081d34';
      ctx.fillRect(0, 210, W, H - 210);
      drawPixelMasonryCourses(ctx, 0, 210, W, H - 210, '#040e1c', '#14385c');

      applyVectorPixelHybridPass(ctx, W, H, 124, 12, 2);
      for (let rx = 24; rx < W; rx += 120) {
        pxRect(ctx, rx, 24 + ((rx * 3) % 32), 48, 4, '#74f2ff');
      }
    } else if (pal.fluidKind === 'slime') {
      // Deep Reinforced Bio-Containment Vat Floor & Glowing Mutagenic Gel Depth
      const sg = ctx.createLinearGradient(0, 0, 0, H);
      sg.addColorStop(0, '#2ed573');
      sg.addColorStop(0.25, '#10ac84');
      sg.addColorStop(0.58, '#084c3a');
      sg.addColorStop(1, '#041714');
      ctx.fillStyle = sg;
      ctx.fillRect(0, 0, W, H);

      // Heavy steel containment basin floor at y = 168
      ctx.fillStyle = '#0c2424';
      ctx.fillRect(0, 168, W, H - 168);
      for (let hx = 0; hx < W; hx += 64) {
        ctx.fillStyle = (hx / 64) % 2 === 0 ? '#eab308' : '#111827';
        ctx.fillRect(hx, 168, 64, 14);
      }

      applyVectorPixelHybridPass(ctx, W, H, 126, 12, 2);

      for (let bx = 64; bx < W; bx += 160) {
        pxRect(ctx, bx, 38, 12, 12, '#c8ff8c');
        pxRect(ctx, bx + 44, 78, 8, 8, '#7bed9f');
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 168, W, 14);
    } else if (arenaId === 'sky_shrine') {
      // Deep Stratified Twilight Cloud-Sea & Ley-Line Aurora Abyss below floating islands!
      const cg = ctx.createLinearGradient(0, 0, 0, H);
      cg.addColorStop(0, 'rgba(36, 20, 64, 0.0)');
      cg.addColorStop(0.22, '#231442');
      cg.addColorStop(0.58, '#160c2e');
      cg.addColorStop(1, '#080514');
      ctx.fillStyle = cg;
      ctx.fillRect(0, 0, W, H);

      // Billowing 256-bit cloud-sea strata
      ctx.fillStyle = '#311b59';
      for (let cx = 0; cx <= W; cx += 96) {
        ctx.beginPath();
        ctx.arc(cx, 88 + ((cx * 7) % 22), 62, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#1b0f36';
      ctx.fillRect(0, 108, W, H - 108);

      applyVectorPixelHybridPass(ctx, W, H, 114, 12, 2);

      ctx.strokeStyle = '#74f2ff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 32) {
        const ly = 148 + Math.sin(x * 0.013) * 14;
        if (x === 0) ctx.moveTo(x, ly);
        else ctx.lineTo(x, ly);
      }
      ctx.stroke();
    } else if (arenaId === 'flat_dojo') {
      // Solid Carved Granite Monastery Courtyard Terrace & Flagstone Foundation!
      const tg = ctx.createLinearGradient(0, 0, 0, H);
      tg.addColorStop(0, '#3a2b52');
      tg.addColorStop(0.14, '#261c3a');
      tg.addColorStop(0.55, '#171126');
      tg.addColorStop(1, '#090713');
      ctx.fillStyle = tg;
      ctx.fillRect(0, 0, W, H);

      // Top dressed granite curb & flagstone courses where temple columns seat!
      ctx.fillStyle = '#4c3a69';
      ctx.fillRect(0, 0, W, 24);
      drawPixelMasonryCourses(ctx, 0, 24, W, 196, '#0d0919', '#3f305c');

      applyVectorPixelHybridPass(ctx, W, H, 116, 12, 2);

      pxRect(ctx, 0, 4, W, 4, '#ffd32a');
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 0, W, 24);
    } else if (arenaId === 'glass_bridge') {
      // Supertall Skyscraper Rooftop Atrium Structural Truss Deck & Illuminated Plaza!
      const rg = ctx.createLinearGradient(0, 0, 0, H);
      rg.addColorStop(0, '#1e293b');
      rg.addColorStop(0.18, '#0f172a');
      rg.addColorStop(1, '#050814');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = '#334155';
      ctx.fillRect(0, 0, W, 26);

      applyVectorPixelHybridPass(ctx, W, H, 118, 12, 2);

      // Cyan LED deck seam + steel X-truss bays underneath penthouse deck
      pxRect(ctx, 0, 6, W, 4, '#00f5d4');
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 0, W, 26);
      for (let tx = 0; tx < W; tx += 96) {
        ctx.strokeRect(tx, 26, 96, 92);
        ctx.beginPath();
        ctx.moveTo(tx, 26);
        ctx.lineTo(tx + 96, 118);
        ctx.moveTo(tx + 96, 26);
        ctx.lineTo(tx, 118);
        ctx.stroke();
        pxRect(ctx, tx + 42, 66, 12, 12, '#00d2d3');
      }
    } else if (arenaId === 'enclosed_sky') {
      // Sealed Colosseum Subfloor — celestial crystal pavement under sealed vault floor!
      const sg = ctx.createLinearGradient(0, 0, 0, H);
      sg.addColorStop(0, '#141c42');
      sg.addColorStop(0.22, '#0c1428');
      sg.addColorStop(1, '#060914');
      ctx.fillStyle = sg;
      ctx.fillRect(0, 0, W, H);
      // Celestial crystal tile grid
      ctx.fillStyle = '#00f5d4';
      for (let tx = 0; tx < W; tx += 96) {
        pxRect(ctx, tx, 4, 88, 10);
      }
      applyVectorPixelHybridPass(ctx, W, H, 116, 12, 2);
      // Orb fragment shards embedded in floor
      ctx.fillStyle = 'rgba(116,242,255,0.3)';
      for (let fx = 48; fx < W; fx += 160) {
        ctx.beginPath();
        ctx.moveTo(fx, 44);
        ctx.lineTo(fx + 12, 28);
        ctx.lineTo(fx + 24, 44);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 0, W, 14);
    } else if (arenaId === 'floating_isles') {
      // Drifting Isle Keel Bedrock — inverted rock root strata below floating platforms!
      const kg = ctx.createLinearGradient(0, 0, 0, H);
      kg.addColorStop(0, '#3d3a4e');
      kg.addColorStop(0.22, '#2d2a3e');
      kg.addColorStop(1, '#1d1a2e');
      ctx.fillStyle = kg;
      ctx.fillRect(0, 0, W, H);
      // Inverted keel rock strata
      ctx.fillStyle = '#3d3a4e';
      for (let bx = 0; bx < W; bx += 160) {
        ctx.beginPath();
        ctx.moveTo(bx, H);
        ctx.lineTo(bx + 20, 118 + ((bx * 7) % 30));
        ctx.lineTo(bx + 136, 126 + ((bx * 11) % 28));
        ctx.lineTo(bx + 160, H);
        ctx.closePath();
        ctx.fill();
      }
      applyVectorPixelHybridPass(ctx, W, H, 116, 12, 2);
      // Glowing gravitite root tips
      ctx.fillStyle = '#00f5d4';
      for (let bx = 40; bx < W; bx += 160) {
        pxRect(ctx, bx + 36, 42, 68, 8);
        pxRect(ctx, bx + 52, 82, 44, 4, '#74f2ff');
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 132);
      for (let bx = 0; bx <= W; bx += 160) {
        ctx.lineTo(bx + 80, 118);
        ctx.lineTo(bx + 160, 132);
      }
      ctx.stroke();
    } else if (arenaId === 'clockwork_spire') {
      // Clockwork Mechanism Bedrock — brass gear strata and piston bedrock below spire!
      const cg = ctx.createLinearGradient(0, 0, 0, H);
      cg.addColorStop(0, '#362818');
      cg.addColorStop(0.22, '#2e2214');
      cg.addColorStop(1, '#1a140c');
      ctx.fillStyle = cg;
      ctx.fillRect(0, 0, W, H);
      // Gear tooth strata along floor
      ctx.fillStyle = '#2e2214';
      for (let bx = 0; bx < W; bx += 64) {
        ctx.beginPath();
        ctx.moveTo(bx, H);
        ctx.lineTo(bx + 16, 110);
        ctx.lineTo(bx + 48, 110);
        ctx.lineTo(bx + 64, H);
        ctx.closePath();
        ctx.fill();
      }
      applyVectorPixelHybridPass(ctx, W, H, 116, 12, 2);
      // Brass gear cogs embedded in bedrock
      ctx.fillStyle = '#facc15';
      for (let bx = 32; bx < W; bx += 128) {
        pxRect(ctx, bx + 24, 36, 16, 10);
        pxRect(ctx, bx + 28, 44, 8, 6, '#d97706');
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 0, W, 18);
    } else if (arenaId === 'ancient_ruins') {
      // Ruin Foundation Bedrock — weathered megalith foundation courses below temple ruins!
      const rg = ctx.createLinearGradient(0, 0, 0, H);
      rg.addColorStop(0, '#221c28');
      rg.addColorStop(0.18, '#1c161e');
      rg.addColorStop(1, '#100c14');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, W, H);
      drawPixelMasonryCourses(ctx, 0, 22, W, 180, '#0c0a0e', '#2a2228');
      applyVectorPixelHybridPass(ctx, W, H, 116, 12, 2);
      // Weathered stone lintel bands
      ctx.fillStyle = '#b8860b';
      for (let bx = 0; bx < W; bx += 120) {
        pxRect(ctx, bx, 4, 48, 6);
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 0, W, 18);
    } else if (arenaId === 'moon_bay') {
      // Lunar Regolith Bedrock — cratered moon dust and regolith strata below crater floor!
      const lg = ctx.createLinearGradient(0, 0, 0, H);
      lg.addColorStop(0, '#161a2c');
      lg.addColorStop(0.18, '#0c0e18');
      lg.addColorStop(1, '#080a14');
      ctx.fillStyle = lg;
      ctx.fillRect(0, 0, W, H);
      // Cratered regolith strata
      ctx.fillStyle = '#161a2c';
      for (let bx = 0; bx < W; bx += 128) {
        ctx.beginPath();
        ctx.arc(bx + 64, 88 + ((bx * 5) % 24), 52, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#0c0e18';
      ctx.fillRect(0, 112, W, H - 112);
      applyVectorPixelHybridPass(ctx, W, H, 116, 12, 2);
      // Lunar dust settlement ridges
      ctx.fillStyle = '#48dbfb';
      for (let bx = 24; bx < W; bx += 120) {
        pxRect(ctx, bx, 24 + ((bx * 3) % 30), 48, 3);
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 0, W, 18);
    } else if (arenaId === 'solar_flare') {
      // Solar Mantle Bedrock — superheated plasma crust over solar core!
      const mg = ctx.createLinearGradient(0, 0, 0, H);
      mg.addColorStop(0, '#4a1a08');
      mg.addColorStop(0.28, '#2e1204');
      mg.addColorStop(0.62, '#160602');
      mg.addColorStop(1, '#0a0402');
      ctx.fillStyle = mg;
      ctx.fillRect(0, 0, W, H);
      // Convective magma veins
      ctx.fillStyle = '#1c0b14';
      for (let bx = 0; bx < W; bx += 160) {
        ctx.beginPath();
        ctx.moveTo(bx, H);
        ctx.lineTo(bx + 18, 128 + ((bx * 7) % 34));
        ctx.lineTo(bx + 138, 136 + ((bx * 11) % 30));
        ctx.lineTo(bx + 160, H);
        ctx.closePath();
        ctx.fill();
      }
      applyVectorPixelHybridPass(ctx, W, H, 128, 12, 2);
      // Solar flare eruptions on crust
      ctx.fillStyle = '#ffd32a';
      for (let bx = 40; bx < W; bx += 160) {
        pxRect(ctx, bx + 36, 42, 68, 10);
        pxRect(ctx, bx + 52, 84, 44, 6, '#ff5e00');
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 132);
      for (let bx = 0; bx <= W; bx += 160) {
        ctx.lineTo(bx + 80, 118);
        ctx.lineTo(bx + 160, 132);
      }
      ctx.stroke();
    } else if (arenaId === 'void_station') {
      // Void Station Subfloor — zero-g habitat ring deck plating over deep space!
      const vg = ctx.createLinearGradient(0, 0, 0, H);
      vg.addColorStop(0, '#080c1c');
      vg.addColorStop(0.18, '#060812');
      vg.addColorStop(1, '#020408');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);
      // Deck plating grid
      ctx.fillStyle = '#0e1628';
      for (let hx = 0; hx < W; hx += 64) {
        ctx.fillStyle = (hx / 64) % 2 === 0 ? '#eab308' : '#080c1c';
        ctx.fillRect(hx, 0, 64, 16);
      }
      drawPixelMasonryCourses(ctx, 0, 22, W, 180, '#060810', '#141c42');
      applyVectorPixelHybridPass(ctx, W, H, 116, 12, 2);
      // Reactor conduit floor strips
      ctx.fillStyle = '#48dbfb';
      for (let rx = 24; rx < W; rx += 120) {
        pxRect(ctx, rx, 24 + ((rx * 3) % 30), 48, 3);
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 0, W, 18);
    } else if (arenaId === 'earth_core') {
      // Earth Core Mantle Bedrock — molten magma basin over planetary core!
      const cg = ctx.createLinearGradient(0, 0, 0, H);
      cg.addColorStop(0, '#2e1206');
      cg.addColorStop(0.28, '#160804');
      cg.addColorStop(0.62, '#0a0402');
      cg.addColorStop(1, '#050202');
      ctx.fillStyle = cg;
      ctx.fillRect(0, 0, W, H);
      // Submerged obsidian shelf blocks
      ctx.fillStyle = '#1c0b14';
      for (let bx = 0; bx < W; bx += 160) {
        ctx.beginPath();
        ctx.moveTo(bx, H);
        ctx.lineTo(bx + 18, 128 + ((bx * 7) % 36));
        ctx.lineTo(bx + 138, 136 + ((bx * 11) % 32));
        ctx.lineTo(bx + 160, H);
        ctx.closePath();
        ctx.fill();
      }
      applyVectorPixelHybridPass(ctx, W, H, 128, 12, 2);
      // Glowing magma convection cells
      for (let bx = 40; bx < W; bx += 160) {
        pxRect(ctx, bx + 36, 42, 68, 10, '#ffd32a');
        pxRect(ctx, bx + 52, 84, 44, 6, '#ff5e00');
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 132);
      for (let bx = 0; bx <= W; bx += 160) {
        ctx.lineTo(bx + 80, 118);
        ctx.lineTo(bx + 160, 132);
      }
      ctx.stroke();
    } else if (arenaId === 'frost_peak') {
      // Glacial Bedrock — ice-strata and permafrost layers below glacier summit!
      const fg = ctx.createLinearGradient(0, 0, 0, H);
      fg.addColorStop(0, '#1e3a5a');
      fg.addColorStop(0.22, '#12243a');
      fg.addColorStop(1, '#08121c');
      ctx.fillStyle = fg;
      ctx.fillRect(0, 0, W, H);
      // Ice strata layers
      ctx.fillStyle = '#1a2a3a';
      ctx.fillRect(0, 0, W, 24);
      drawPixelMasonryCourses(ctx, 0, 24, W, 196, '#060a14', '#1c3052');
      applyVectorPixelHybridPass(ctx, W, H, 116, 12, 2);
      // Frost crystal seams
      ctx.fillStyle = '#bae6fd';
      for (let bx = 0; bx < W; bx += 96) {
        pxRect(ctx, bx, 4, 44, 5);
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 0, W, 24);
    } else if (arenaId === 'highway') {
      // Elevated Highway Subfloor — steel deck plating under neon expressway!
      const hg = ctx.createLinearGradient(0, 0, 0, H);
      hg.addColorStop(0, '#2e2e3e');
      hg.addColorStop(0.18, '#1e1e2e');
      hg.addColorStop(1, '#0c0c14');
      ctx.fillStyle = hg;
      ctx.fillRect(0, 0, W, H);
      // Steel deck plating
      ctx.fillStyle = '#2e2e3e';
      ctx.fillRect(0, 0, W, 24);
      for (let hx = 0; hx < W; hx += 80) {
        ctx.fillStyle = (hx / 80) % 2 === 0 ? '#eab308' : '#1e1e2e';
        ctx.fillRect(hx, 0, 80, 14);
      }
      applyVectorPixelHybridPass(ctx, W, H, 116, 12, 2);
      // Neon lane dividers on deck
      ctx.fillStyle = '#00f5d4';
      for (let bx = 0; bx < W; bx += 120) {
        pxRect(ctx, bx, 6, 40, 3);
      }
      ctx.fillStyle = '#ff2a85';
      for (let bx = 60; bx < W; bx += 120) {
        pxRect(ctx, bx, 6, 40, 3);
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 0, W, 24);
    } else {
      // Ricochet Cage Sub-Vault Shock-Absorber Bedrock & Armored Bunker Subfloor!
      const vg = ctx.createLinearGradient(0, 0, 0, H);
      vg.addColorStop(0, '#252b4d');
      vg.addColorStop(0.18, '#161a33');
      vg.addColorStop(1, '#070914');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);

      for (let hx = 0; hx < W; hx += 48) {
        ctx.fillStyle = (hx / 48) % 2 === 0 ? '#eab308' : '#111827';
        ctx.fillRect(hx, 0, 48, 18);
      }
      drawPixelMasonryCourses(ctx, 0, 22, W, 180, '#080a16', '#2c345c');
      applyVectorPixelHybridPass(ctx, W, H, 116, 12, 2);

      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 0, W, 18);
    }
  });
}

// ============================================================================
// LAYER 7: SUPPORTIVE FOREGROUND FRAMING SILL (960 x 190, Depth 36, 1.12x Parallax)
// Naturally frames lower structural transitions without ever touching combat!
// ============================================================================
export function ensureStageForegroundFramingLayer(
  scene: Phaser.Scene,
  arenaId: ArenaId
): string {
  const key = `vpx_L7_fg_frame_${arenaId}`;
  if (scene.textures.exists(key)) return key;
  const pal = getHybridStagePalette(arenaId);

  return packProceduralCanvas(scene, key, 960, 190, (ctx, W, H) => {
    // Grounding dark bottom vignette sill
    ctx.fillStyle = '#060813';
    ctx.fillRect(0, 108, W, H - 108);

    if (arenaId === 'flat_dojo' || arenaId === 'sky_shrine') {
      // Carved Temple Stone Balustrade, Bonsai Pine Silhouettes & Warm Stone Lanterns!
      ctx.fillStyle = arenaId === 'sky_shrine' ? '#1f1238' : '#1d1630';
      ctx.fillRect(0, 84, W, 32);
      for (let bx = 48; bx < W; bx += 160) {
        // Carved stone tōrō lantern post on balustrade
        ctx.fillStyle = '#2b2144';
        ctx.fillRect(bx - 14, 42, 28, 44);
        ctx.beginPath();
        ctx.moveTo(bx - 24, 44);
        ctx.lineTo(bx, 24);
        ctx.lineTo(bx + 24, 44);
        ctx.closePath();
        ctx.fill();

        // Sweeping wind-bent bonsai pine bough silhouette
        ctx.fillStyle = '#110d20';
        ctx.beginPath();
        ctx.arc(bx + 76, 82, 28, Math.PI, 0);
        ctx.arc(bx + 98, 88, 22, Math.PI, 0);
        ctx.fill();
      }
      applyVectorPixelHybridPass(ctx, W, H, 110, 12, 2);

      for (let bx = 48; bx < W; bx += 160) {
        pxRect(ctx, bx - 6, 48, 12, 14, arenaId === 'sky_shrine' ? '#74f2ff' : '#ffd32a');
        ctx.strokeStyle = '#05060f';
        ctx.lineWidth = 3.5;
        ctx.strokeRect(bx - 14, 42, 28, 44);
      }
      ctx.strokeStyle = '#05060f';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 84, W, 32);
    } else if (arenaId === 'lava_pit' || arenaId === 'boss_citadel') {
      // Foreground Foundry Blast-Shield Catwalk Railing, Riveted Slag Pipes & Ember Vents!
      ctx.fillStyle = '#180a12';
      ctx.fillRect(0, 82, W, 36);
      for (let px = 36; px < W; px += 192) {
        ctx.fillStyle = '#29121e';
        ctx.beginPath();
        ctx.moveTo(px, 82);
        ctx.lineTo(px + 14, 34);
        ctx.lineTo(px + 42, 34);
        ctx.lineTo(px + 56, 82);
        ctx.closePath();
        ctx.fill();
      }
      applyVectorPixelHybridPass(ctx, W, H, 112, 12, 2);

      pxRect(ctx, 0, 92, W, 6, pal.accentHex);
      for (let px = 36; px < W; px += 192) {
        pxRect(ctx, px + 22, 46, 12, 22, pal.accentSecondary);
      }
      ctx.strokeStyle = '#050308';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 82, W, 36);
    } else if (arenaId === 'ocean_boat') {
      // Foreground Harbor Breakwater Coping, Cast-Iron Bollards & Sea-Spray Crest!
      ctx.fillStyle = '#091f38';
      ctx.fillRect(0, 86, W, 34);
      for (let bx = 72; bx < W; bx += 240) {
        ctx.fillStyle = '#142f4d';
        ctx.fillRect(bx - 16, 48, 32, 40);
        ctx.fillRect(bx - 22, 44, 44, 10);
      }
      applyVectorPixelHybridPass(ctx, W, H, 112, 12, 2);
      pxRect(ctx, 0, 86, W, 4, '#74f2ff');
      ctx.strokeStyle = '#040b17';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 86, W, 34);
    } else if (arenaId === 'enclosed_sky') {
      // Sealed Colosseum Parapet — celestial crystal balustrade under sealed vault!
      ctx.fillStyle = '#0c1428';
      ctx.fillRect(0, 84, W, 34);
      for (let bx = 48; bx < W; bx += 160) {
        ctx.fillStyle = '#1a2a52';
        ctx.fillRect(bx - 14, 42, 28, 44);
        ctx.beginPath();
        ctx.moveTo(bx - 24, 44);
        ctx.lineTo(bx, 24);
        ctx.lineTo(bx + 24, 44);
        ctx.closePath();
        ctx.fill();
      }
      applyVectorPixelHybridPass(ctx, W, H, 112, 12, 2);
      // Celestial crystal lanterns
      for (let bx = 48; bx < W; bx += 160) {
        pxRect(ctx, bx - 6, 48, 12, 14, '#00f5d4');
        pxRect(ctx, bx - 2, 52, 4, 6, '#74f2ff');
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 3.5;
      ctx.strokeRect(0, 84, W, 34);
    } else if (arenaId === 'floating_isles') {
      // Drifting Isle Coping — rock-root balustrade with tether chain drapes!
      ctx.fillStyle = '#2d2a3e';
      ctx.fillRect(0, 86, W, 32);
      for (let bx = 48; bx < W; bx += 160) {
        ctx.fillStyle = '#3d3a4e';
        ctx.fillRect(bx - 14, 46, 28, 42);
        ctx.fillStyle = '#00f5d4';
        pxRect(ctx, bx - 4, 50, 4, 34);
      }
      applyVectorPixelHybridPass(ctx, W, H, 112, 12, 2);
      // Tether chain drapes between coping posts
      ctx.strokeStyle = '#48dbfb';
      ctx.lineWidth = 2;
      for (let bx = 48; bx < W - 160; bx += 160) {
        ctx.beginPath();
        ctx.moveTo(bx + 14, 86);
        ctx.lineTo(bx + 14 + 160, 86);
        ctx.stroke();
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 86, W, 32);
    } else if (arenaId === 'clockwork_spire') {
      // Clockwork Parapet — brass gear coping with piston-cylinder posts!
      ctx.fillStyle = '#2e2214';
      ctx.fillRect(0, 84, W, 34);
      for (let bx = 40; bx < W; bx += 192) {
        ctx.fillStyle = '#3a2e1e';
        ctx.fillRect(bx, 48, 46, 38);
        ctx.fillStyle = '#facc15';
        pxRect(ctx, bx + 10, 56, 26, 6);
        ctx.beginPath();
        ctx.arc(bx + 23, 54, 6, 0, Math.PI * 2);
        ctx.fill();
      }
      applyVectorPixelHybridPass(ctx, W, H, 112, 12, 2);
      pxRect(ctx, 0, 90, W, 4, '#d97706');
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 3.5;
      ctx.strokeRect(0, 84, W, 34);
    } else if (arenaId === 'ancient_ruins') {
      // Ruin Parapet — weathered stone balustrade with carved monolith posts!
      ctx.fillStyle = '#28202c';
      ctx.fillRect(0, 86, W, 32);
      for (let bx = 48; bx < W; bx += 160) {
        ctx.fillStyle = '#3d342c';
        ctx.fillRect(bx - 14, 44, 28, 44);
        ctx.fillStyle = '#b8860b';
        pxRect(ctx, bx - 4, 50, 4, 34);
      }
      applyVectorPixelHybridPass(ctx, W, H, 112, 12, 2);
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 86, W, 32);
    } else if (arenaId === 'moon_bay') {
      // Lunar Parapet — regolith coping with low-gravity dust plumes at edge!
      ctx.fillStyle = '#1a1e30';
      ctx.fillRect(0, 86, W, 34);
      for (let bx = 72; bx < W; bx += 240) {
        ctx.fillStyle = '#2e2e38';
        ctx.fillRect(bx - 16, 48, 32, 40);
        pxRect(ctx, bx - 8, 52, 4, 32, '#48dbfb');
      }
      applyVectorPixelHybridPass(ctx, W, H, 112, 12, 2);
      pxRect(ctx, 0, 86, W, 4, '#bae6fd');
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 86, W, 34);
    } else if (arenaId === 'solar_flare') {
      // Solar Flare Parapet — plasma-glow coping with erupting prominence bands!
      ctx.fillStyle = '#220a08';
      ctx.fillRect(0, 82, W, 36);
      for (let px = 36; px < W; px += 192) {
        ctx.fillStyle = '#3e1a08';
        ctx.beginPath();
        ctx.moveTo(px, 82);
        ctx.lineTo(px + 14, 34);
        ctx.lineTo(px + 42, 34);
        ctx.lineTo(px + 56, 82);
        ctx.closePath();
        ctx.fill();
      }
      applyVectorPixelHybridPass(ctx, W, H, 112, 12, 2);
      pxRect(ctx, 0, 92, W, 6, '#ff5e00');
      ctx.strokeStyle = '#050308';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 82, W, 36);
    } else if (arenaId === 'void_station') {
      // Void Station Parapet — zero-g deck plating with conduit ring bands!
      ctx.fillStyle = '#0e1628';
      ctx.fillRect(0, 84, W, 34);
      for (let gx = 40; gx < W; gx += 192) {
        ctx.fillStyle = '#1a2a3a';
        ctx.fillRect(gx, 48, 46, 36);
        pxRect(ctx, gx + 10, 56, 26, 6, '#48dbfb');
        pxRect(ctx, gx + 14, 60, 18, 4, '#70e1f5');
      }
      applyVectorPixelHybridPass(ctx, W, H, 112, 12, 2);
      pxRect(ctx, 0, 90, W, 4, '#48dbfb');
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 3.5;
      ctx.strokeRect(0, 84, W, 34);
    } else if (arenaId === 'earth_core') {
      // Magma Parapet — obsidian coping with glowing thermal vein bands!
      ctx.fillStyle = '#160804';
      ctx.fillRect(0, 82, W, 36);
      for (let px = 36; px < W; px += 192) {
        ctx.fillStyle = '#22161a';
        ctx.beginPath();
        ctx.moveTo(px, 82);
        ctx.lineTo(px + 14, 34);
        ctx.lineTo(px + 42, 34);
        ctx.lineTo(px + 56, 82);
        ctx.closePath();
        ctx.fill();
      }
      applyVectorPixelHybridPass(ctx, W, H, 112, 12, 2);
      pxRect(ctx, 0, 92, W, 6, '#ff9f43');
      ctx.strokeStyle = '#050308';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 82, W, 36);
    } else if (arenaId === 'frost_peak') {
      // Glacial Parapet — ice-rimed coping with frost calving bands!
      ctx.fillStyle = '#1a304e';
      ctx.fillRect(0, 86, W, 34);
      for (let bx = 40; bx < W; bx += 192) {
        ctx.fillStyle = '#2a3a4a';
        ctx.fillRect(bx, 48, 46, 36);
        pxRect(ctx, bx + 10, 56, 26, 6, '#bae6fd');
        pxRect(ctx, bx + 14, 60, 18, 4, '#74f2ff');
      }
      applyVectorPixelHybridPass(ctx, W, H, 112, 12, 2);
      pxRect(ctx, 0, 90, W, 4, '#bae6fd');
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 3.5;
      ctx.strokeRect(0, 84, W, 34);
    } else if (arenaId === 'highway') {
      // Neon Highway Parapet — guardrail coping with neon light-bar bands!
      ctx.fillStyle = '#1e1e2e';
      ctx.fillRect(0, 84, W, 34);
      for (let gx = 40; gx < W; gx += 192) {
        ctx.fillStyle = '#2e2e3e';
        ctx.fillRect(gx, 48, 46, 36);
        pxRect(ctx, gx + 10, 56, 26, 6, '#00f5d4');
        pxRect(ctx, gx + 14, 60, 18, 4, '#ff2a85');
      }
      applyVectorPixelHybridPass(ctx, W, H, 112, 12, 2);
      pxRect(ctx, 0, 90, W, 4, '#00f5d4');
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 3.5;
      ctx.strokeRect(0, 84, W, 34);
    } else {
      // Cyberpunk / Aegis Lab / Bio-Foundry Foreground Safety Parapet, Cable Conduits & Beacons!
      ctx.fillStyle = '#0e1729';
      ctx.fillRect(0, 84, W, 34);
      for (let gx = 40; gx < W; gx += 192) {
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(gx, 48, 46, 36);
      }
      applyVectorPixelHybridPass(ctx, W, H, 112, 12, 2);

      pxRect(ctx, 0, 90, W, 4, pal.accentHex);
      for (let gx = 40; gx < W; gx += 192) {
        pxRect(ctx, gx + 10, 56, 26, 8, pal.accentSecondary);
        ctx.strokeStyle = '#050712';
        ctx.lineWidth = 3.5;
        ctx.strokeRect(gx, 48, 46, 36);
      }
      ctx.strokeStyle = '#050712';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 84, W, 34);
    }
  });
}

// ============================================================================
// PLATFORM CAUSE-AND-EFFECT SUPPORT PACK (256-Bit Pixel + Vector Hybrid)
// Provides Plinth Footings, Column Capitals, Tier Struts & Active Levitation Pods!
// ============================================================================
export interface StagePlatformSupportPack {
  plinthKey: string;
  capitalKey: string;
  tierStrutKey: string;
  levPodKey: string;
  levPulseFrames: [string, string];
  islandKeelKey: string;
}

export function ensureStagePlatformSupportPack(
  scene: Phaser.Scene,
  arenaId: ArenaId
): StagePlatformSupportPack {
  const pal = getHybridStagePalette(arenaId);

  // 1) Heavy Bolted / Carved Column Base Plinth (112 x 44)
  const plinthKey = `vpx_sup_plinth_${arenaId}`;
  if (!scene.textures.exists(plinthKey)) {
    packProceduralCanvas(scene, plinthKey, 112, 44, (ctx, w, h) => {
      ctx.fillStyle = pal.foundMid;
      ctx.beginPath();
      ctx.moveTo(18, 4);
      ctx.lineTo(w - 18, 4);
      ctx.lineTo(w - 6, h - 4);
      ctx.lineTo(6, h - 4);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = pal.conduitMid;
      ctx.fillRect(10, h - 16, w - 20, 12);

      applyVectorPixelHybridPass(ctx, w, h, 124, 12, 2);

      pxRect(ctx, 24, 10, w - 48, 4, pal.accentHex);
      for (const rx of [18, w - 22]) {
        pxRect(ctx, rx, h - 12, 4, 4, pal.accentSecondary);
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(18, 4);
      ctx.lineTo(w - 18, 4);
      ctx.lineTo(w - 6, h - 4);
      ctx.lineTo(6, h - 4);
      ctx.closePath();
      ctx.stroke();
    });
  }

  // 2) Load-Bearing Column Capital / Under-Deck Corbel Bracket (112 x 36)
  //
  // Pillar 3 — this bracket used to be a downward-tapering trapezoid
  // (`(6,4) -> (w-6,4) -> (w-20,h-4) -> (20,h-4)`), i.e. 100px wide at the top
  // narrowing to 72px at the bottom. Mounted under every deck column in every
  // arena, that taper read as a row of `▼` spikes hanging beneath platforms that
  // fighters walk straight through unharmed — the exact defect reported on Void
  // Station, Astral Vault and Earth Core Mantle.
  //
  // It is now a machined corbel: **vertical sides** with only a symmetric 45-degree
  // corner chamfer. Biomes differ in colour, trim, chevrons and rivets, never in
  // silhouette, so no kit can drift back into a wedge. `isSpikeFreeBracket` in
  // `BiomeKits.ts` pins this and the arena audit suite asserts it fleet-wide.
  const capitalKey = `vpx_sup_capital_${arenaId}`;
  if (!scene.textures.exists(capitalKey)) {
    const kit = biomeKitForArena(arenaId);
    const bp = SAFE_BRACKET_PROFILE;
    const ti = bp.topInset;
    const bi = bp.bottomInset;
    const ch = bp.chamfer;
    packProceduralCanvas(scene, capitalKey, bp.width, bp.height, (ctx, w, h) => {
      const top = 4;
      const bot = h - 4;
      // Vertical-sided outline with 45-degree chamfers cut into the bottom corners.
      const trace = (): void => {
        ctx.beginPath();
        ctx.moveTo(ti, top);
        ctx.lineTo(w - ti, top);
        ctx.lineTo(w - bi, bot - ch);
        ctx.lineTo(w - bi - ch, bot);
        ctx.lineTo(bi + ch, bot);
        ctx.lineTo(bi, bot - ch);
        ctx.closePath();
      };

      ctx.fillStyle = pal.conduitMid;
      trace();
      ctx.fill();

      applyVectorPixelHybridPass(ctx, w, h, 124, 12, 2);

      // Top bearing plate: the surface the deck actually rests on.
      pxRect(ctx, ti + 6, top + 4, w - (ti + 6) * 2, 4, kit.edgeTrim);

      // Recessed safety chevrons in the corners, orbital and industrial kits only.
      if (kit.chevron) {
        ctx.fillStyle = kit.chevron;
        for (const dir of [-1, 1]) {
          const cx = dir < 0 ? ti + 12 : w - ti - 12;
          ctx.beginPath();
          ctx.moveTo(cx - 5, top + 12);
          ctx.lineTo(cx + 5, top + 12);
          ctx.lineTo(cx, top + 21);
          ctx.closePath();
          ctx.fill();
        }
      }

      // Riveted struts, only for kits that specify a spacing.
      if (kit.rivetSpacingPx > 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        for (let rx = ti + 16; rx < w - ti - 10; rx += kit.rivetSpacingPx) {
          ctx.fillRect(rx, bot - 12, 3, 3);
        }
      }

      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 3.5;
      trace();
      ctx.stroke();
    });
  }

  // 3) Slender Inter-Deck Structural Strut / Ship Stanchion / Hydraulic Hanger (44 x 200)
  const tierStrutKey = `vpx_sup_strut_${arenaId}`;
  if (!scene.textures.exists(tierStrutKey)) {
    packProceduralCanvas(scene, tierStrutKey, 44, 200, (ctx, w, h) => {
      const cx = w * 0.5;
      ctx.fillStyle = arenaId === 'ocean_boat' ? '#5c3818' : pal.foundDark;
      ctx.fillRect(cx - 12, 0, 24, h);
      ctx.fillStyle = arenaId === 'ocean_boat' ? '#8c5828' : pal.conduitMid;
      ctx.fillRect(cx - 7, 0, 14, h);

      applyVectorPixelHybridPass(ctx, w, h, 120, 12, 2);

      pxRect(ctx, cx - 2, 8, 4, h - 16, arenaId === 'ocean_boat' ? '#ffd32a' : pal.accentHex);
      for (let y = 18; y < h - 12; y += 36) {
        pxRect(ctx, cx - 12, y, 24, 6, '#070914');
      }
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 3.4;
      ctx.strokeRect(cx - 12, 2, 24, h - 4);
    });
  }

  // 4) Stage-Authentic Active Levitation / Repulsor / Cloud-Seal / Foundry Cradle Pod (184 x 82)
  const levPodKey = `vpx_sup_levpod_${arenaId}`;
  if (!scene.textures.exists(levPodKey)) {
    packProceduralCanvas(scene, levPodKey, 184, 82, (ctx, w, h) => {
      const cx = w * 0.5;
      if (arenaId === 'flat_dojo' || arenaId === 'sky_shrine') {
        // Fantasy Cloud-Seal / Sacred Shrine Stone Keel + GlowingJade/Gravitite Levitation Crystal!
        ctx.fillStyle = arenaId === 'flat_dojo' ? '#4a2b38' : '#2d1e4a';
        ctx.beginPath();
        ctx.moveTo(14, 4);
        ctx.lineTo(w - 14, 4);
        ctx.lineTo(w - 34, 34);
        ctx.lineTo(cx + 22, 54);
        ctx.lineTo(cx, 74);
        ctx.lineTo(cx - 22, 54);
        ctx.lineTo(34, 34);
        ctx.closePath();
        ctx.fill();

        // Hanging white/gold Ofuda rune talismans on left & right
        ctx.fillStyle = '#fef3c7';
        ctx.fillRect(36, 18, 10, 26);
        ctx.fillRect(w - 46, 18, 10, 26);

        // Glowing central levitation crystal
        ctx.fillStyle = arenaId === 'flat_dojo' ? '#ffd32a' : '#74f2ff';
        ctx.beginPath();
        ctx.moveTo(cx, 20);
        ctx.lineTo(cx + 14, 46);
        ctx.lineTo(cx, 72);
        ctx.lineTo(cx - 14, 46);
        ctx.closePath();
        ctx.fill();

        applyVectorPixelHybridPass(ctx, w, h, 140, 12, 2);

        pxRect(ctx, cx - 4, 32, 8, 28, '#ffffff');
        ctx.strokeStyle = '#070914';
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.moveTo(14, 4);
        ctx.lineTo(w - 14, 4);
        ctx.lineTo(w - 34, 34);
        ctx.lineTo(cx, 74);
        ctx.lineTo(34, 34);
        ctx.closePath();
        ctx.stroke();
      } else if (arenaId === 'lava_pit' || arenaId === 'boss_citadel') {
        // Forged Obsidian/Iron Dwarven Stabilizer Manifold with Twin Thermal Jet Nozzles!
        ctx.fillStyle = '#2b1620';
        ctx.beginPath();
        ctx.moveTo(12, 4);
        ctx.lineTo(w - 12, 4);
        ctx.lineTo(w - 26, 38);
        ctx.lineTo(26, 38);
        ctx.closePath();
        ctx.fill();

        for (const nx of [cx - 42, cx + 42]) {
          ctx.fillStyle = '#3d2230';
          ctx.beginPath();
          ctx.moveTo(nx - 18, 34);
          ctx.lineTo(nx + 18, 34);
          ctx.lineTo(nx + 12, 62);
          ctx.lineTo(nx - 12, 62);
          ctx.closePath();
          ctx.fill();
        }
        applyVectorPixelHybridPass(ctx, w, h, 134, 12, 2);

        for (const nx of [cx - 42, cx + 42]) {
          pxRect(ctx, nx - 8, 54, 16, 10, pal.accentHex);
          pxRect(ctx, nx - 4, 56, 8, 8, '#ffd32a');
          ctx.strokeStyle = '#070914';
          ctx.lineWidth = 3.2;
          ctx.strokeRect(nx - 15, 34, 30, 26);
        }
        pxRect(ctx, cx - 22, 14, 44, 8, pal.accentSecondary);
        ctx.strokeStyle = '#070914';
        ctx.lineWidth = 3.5;
        ctx.strokeRect(18, 4, w - 36, 32);
      } else {
        // Sci-Fi Twin Aero-Plasma Anti-Grav Repulsor Nacelles (glass_bridge / ricochet_cage / box_warehouse)
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.moveTo(10, 4);
        ctx.lineTo(w - 10, 4);
        ctx.lineTo(w - 24, 32);
        ctx.lineTo(24, 32);
        ctx.closePath();
        ctx.fill();

        for (const side of [-1, 1]) {
          const nx = cx + side * 46;
          ctx.fillStyle = '#334155';
          ctx.beginPath();
          ctx.moveTo(nx - 20, 26);
          ctx.lineTo(nx + 20, 26);
          ctx.lineTo(nx + 14, 56);
          ctx.lineTo(nx - 14, 56);
          ctx.closePath();
          ctx.fill();
        }

        applyVectorPixelHybridPass(ctx, w, h, 138, 12, 2);

        for (const side of [-1, 1]) {
          const nx = cx + side * 46;
          pxRect(ctx, nx - 10, 48, 20, 8, pal.accentHex);
          pxRect(ctx, nx - 6, 50, 12, 6, '#ffffff');
          ctx.strokeStyle = '#070914';
          ctx.lineWidth = 3.2;
          ctx.strokeRect(nx - 17, 26, 34, 28);
        }
        pxRect(ctx, cx - 26, 12, 52, 6, pal.accentSecondary);
        ctx.strokeStyle = '#070914';
        ctx.lineWidth = 3.5;
        ctx.strokeRect(16, 4, w - 32, 26);
      }
    });
  }

  // 5) 2-Frame Animated Downward Repulsor / Cloud-Seal / Magma-Jet Plume (`160 x 72`)
  const levPulseFrames: [string, string] = [
    `vpx_sup_levpulse_${arenaId}_0`,
    `vpx_sup_levpulse_${arenaId}_1`,
  ];
  for (let f = 0; f < 2; f++) {
    const k = levPulseFrames[f];
    if (!scene.textures.exists(k)) {
      packProceduralCanvas(scene, k, 160, 72, (ctx, w, h) => {
        const cx = w * 0.5;
        if (arenaId === 'flat_dojo' || arenaId === 'sky_shrine') {
          // Concentric levitating rune halo + spiral cloud-qi ring!
          const rOuter = f === 0 ? 44 : 50;
          ctx.strokeStyle = arenaId === 'flat_dojo' ? '#ffd32a' : '#74f2ff';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.ellipse(cx, 22, rOuter, 10, 0, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(cx, 38 + f * 4, rOuter * 0.62, 6, 0, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          // Twin Mach shock-diamond thruster exhaust plumes!
          for (const nx of [cx - 44, cx + 44]) {
            const len = f === 0 ? 42 : 54;
            const g = ctx.createLinearGradient(nx, 4, nx, 4 + len);
            g.addColorStop(0, '#ffffff');
            g.addColorStop(0.38, pal.accentHex);
            g.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.moveTo(nx - 11, 4);
            ctx.lineTo(nx + 11, 4);
            ctx.lineTo(nx, 4 + len);
            ctx.closePath();
            ctx.fill();
            pxRect(ctx, nx - 4, 14 + f * 6, 8, 6, '#ffffff');
          }
        }
        void h;
      });
    }
  }

  // 6) Large Inverted Floating-Island Bedrock Keel for `sky_shrine` Main Decks (320 x 190)
  const islandKeelKey = `vpx_sup_island_keel_${arenaId}`;
  if (!scene.textures.exists(islandKeelKey)) {
    packProceduralCanvas(scene, islandKeelKey, 320, 190, (ctx, w, h) => {
      const cx = w * 0.5;
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#3d2866');
      g.addColorStop(0.55, '#22143d');
      g.addColorStop(1, '#110924');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(w - 12, 0);
      ctx.lineTo(w - 36, 56);
      ctx.lineTo(cx + 68, 122);
      ctx.lineTo(cx, h - 10);
      ctx.lineTo(cx - 68, 122);
      ctx.lineTo(36, 56);
      ctx.closePath();
      ctx.fill();

      // Embedded glowing cyan Gravitite crystal root cluster
      ctx.fillStyle = '#00a8ff';
      ctx.beginPath();
      ctx.moveTo(cx - 24, 92);
      ctx.lineTo(cx + 24, 92);
      ctx.lineTo(cx, h - 6);
      ctx.closePath();
      ctx.fill();

      applyVectorPixelHybridPass(ctx, w, h, 126, 12, 2);

      pxRect(ctx, cx - 6, 108, 12, 56, '#74f2ff');
      pxRect(ctx, cx - 2, 118, 4, 42, '#ffffff');
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(12, 2);
      ctx.lineTo(w - 12, 2);
      ctx.lineTo(w - 36, 56);
      ctx.lineTo(cx + 68, 122);
      ctx.lineTo(cx, h - 10);
      ctx.lineTo(cx - 68, 122);
      ctx.lineTo(36, 56);
      ctx.closePath();
      ctx.stroke();
    });
  }

  return {
    plinthKey,
    capitalKey,
    tierStrutKey,
    levPodKey,
    levPulseFrames,
    islandKeelKey,
  };
}

