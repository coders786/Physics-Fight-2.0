import Phaser from 'phaser';
import { COLORS, EYES, HANDS, HATS, getHatSpec } from '../data/catalog';
import { applyHatShading, withAlpha } from './HatShading';
import { generateProceduralStageCutouts } from './ProceduralStageCutouts';
import {
  drawHyperStylizedEyes,
  drawHyperStylizedHand,
  drawHyperStylizedHat,
  drawHyperStylizedSkinOverlay,
  generateHyperStylizedAuraMotes,
} from './HyperStylizedCosmetics';
import {
  HAT_CANVAS_H,
  HAT_CANVAS_W,
  drawShapeCrestEmblem,
  drawShapeMatchedSeatCollar,
  getShapeCrownGeometry,
  traceShapeContourSpan,
} from './HatGeometryEngine';
import {
  FALLBACK_INK_BOX,
  GLASS_BUST_ALPHA,
  HAT_CARD_H,
  HAT_CARD_W,
  HERO_ART_RECT,
  INK_ALPHA_THRESHOLD,
  RIM_CONTRAST_PX,
  SPECULAR_BEVEL_PX,
  computeHeroFraming,
  measureInkBox,
} from './HatCardFraming';
import { generateAllMultiLayerAuraAssets } from './HyperStylizedAuras';
import { resolveSupersampleFromWindow } from './DisplayScale';
import {
  EyeExpression,
  EyeStyleId,
  HandStyleId,
  HatId,
  ShapeId,
  SkinPatternId,
} from '../types';

/**
 * Device-aware supersampling factor for every procedurally baked texture
 * (fighters, skins, cosmetics, weapons, props, hazards and custom UI icons).
 *
 * Resolved once at module load from `window.devicePixelRatio` and capped at 2x,
 * with a floor set by the battle camera's deepest push-in so KO slow-motion zooms
 * stay crisp. See `./DisplayScale` for the full rationale.
 *
 * Because every baker multiplies its logical size by `UHD_SS` and every placement
 * divides back out with `HD_SCALE`, the whole atlas set stays internally
 * consistent at any resolved factor.
 */
export const UHD_SS = resolveSupersampleFromWindow();
export const HD_SCALE = 1 / UHD_SS;
const SS = UHD_SS;
const INK = '#070914';

interface PendingAtlasEntry {
  key: string;
  pageIdx: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface AtlasPage {
  key: string;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  dim: number;
  curX: number;
  curY: number;
  rowH: number;
  glWrapper: Phaser.Renderer.WebGL.Wrappers.WebGLTextureWrapper | null;
  dirty: boolean;
}

interface GameAtlasState {
  scratch: HTMLCanvasElement;
  scratchCtx: CanvasRenderingContext2D;
  pages: AtlasPage[];
  batching: boolean;
  pending: PendingAtlasEntry[];
}

const ATLAS_DIM = 2048;
const DYNAMIC_ATLAS_DIM = 2048;
const ATLAS_PAD = 4;
const gameAtlasMap = new WeakMap<Phaser.Game, GameAtlasState>();

function isWebGLActive(scene: Phaser.Scene): boolean {
  const r = scene.game.renderer as Phaser.Renderer.WebGL.WebGLRenderer | null;
  return Boolean(r && r.gl && typeof scene.textures.addGLTexture === 'function');
}

function getGameAtlasState(scene: Phaser.Scene): GameAtlasState {
  let st = gameAtlasMap.get(scene.game);
  if (!st) {
    const scratch = document.createElement('canvas');
    scratch.width = 512;
    scratch.height = 512;
    const scratchCtx = scratch.getContext('2d')!;
    st = {
      scratch,
      scratchCtx,
      pages: [],
      batching: false,
      pending: [],
    };
    gameAtlasMap.set(scene.game, st);
  }
  return st;
}

function allocateAtlasRect(
  st: GameAtlasState,
  pw: number,
  ph: number
): { page: AtlasPage; pageIdx: number; x: number; y: number } {
  const targetDim = st.batching ? ATLAS_DIM : DYNAMIC_ATLAS_DIM;
  for (let i = 0; i < st.pages.length; i++) {
    const p = st.pages[i];
    if (!st.batching && p.dim !== DYNAMIC_ATLAS_DIM) continue;
    let nx = p.curX;
    let ny = p.curY;
    let nr = p.rowH;
    if (nx + pw + ATLAS_PAD > p.dim) {
      nx = ATLAS_PAD;
      ny += nr + ATLAS_PAD;
      nr = 0;
    }
    if (ny + ph + ATLAS_PAD <= p.dim) {
      p.curX = nx + pw + ATLAS_PAD;
      p.curY = ny;
      p.rowH = Math.max(nr, ph);
      p.dirty = true;
      return { page: p, pageIdx: i, x: nx, y: ny };
    }
  }
  const pageIdx = st.pages.length;
  const pageDim = Math.max(targetDim, pw + ATLAS_PAD * 2, ph + ATLAS_PAD * 2);
  const canvas = document.createElement('canvas');
  canvas.width = pageDim;
  canvas.height = pageDim;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, pageDim, pageDim);
  const page: AtlasPage = {
    key: `__proc_atlas_page_${pageIdx}`,
    canvas,
    ctx,
    dim: pageDim,
    curX: ATLAS_PAD + pw + ATLAS_PAD,
    curY: ATLAS_PAD,
    rowH: ph,
    glWrapper: null,
    dirty: true,
  };
  st.pages.push(page);
  return { page, pageIdx, x: ATLAS_PAD, y: ATLAS_PAD };
}

function flushAtlasStateToGPU(scene: Phaser.Scene, st: GameAtlasState): void {
  const renderer = scene.game.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
  for (const page of st.pages) {
    if (!page.dirty) continue;
    if (!page.glWrapper) {
      const masterTex = scene.textures.addCanvas(page.key, page.canvas);
      masterTex?.setFilter(Phaser.Textures.FilterMode.LINEAR);
      page.glWrapper = masterTex?.source?.[0]?.glTexture ?? null;
    } else {
      renderer.updateCanvasTexture(page.canvas, page.glWrapper, true);
    }
    page.dirty = false;
  }
  while (st.pending.length > 0) {
    const entry = st.pending.pop()!;
    if (scene.textures.exists(entry.key)) continue;
    const glWrap = st.pages[entry.pageIdx]?.glWrapper;
    if (!glWrap) continue;
    const tex = scene.textures.addGLTexture(entry.key, glWrap);
    if (tex) {
      tex.get('__BASE').setSize(entry.w, entry.h, entry.x, entry.y);
    }
  }
}

/**
 * Standalone CanvasTexture pack: one real canvas per key, never an atlas frame.
 *
 * The HD bakes (hats, cards, weapons, icons) MUST stay standalone: the hero-card
 * baker reads a baked hat's pixels back through `readTextureAlphaGrid` and blits
 * its source canvas directly, both of which are only correct when the source image
 * IS the hat's own canvas. In the shared WebGL atlas the source image is the whole
 * 2048px page (so the ink measurement read the wrong rectangle) and after the flush
 * the per-key texture is GL-only, whose source is not a CanvasImageSource at all --
 * which is what made every real hat card throw in `drawImage` in the browser while
 * Node, which never activates the atlas, stayed green.
 */
function packStandaloneCanvasTexture(
  scene: Phaser.Scene,
  key: string,
  pw: number,
  ph: number,
  renderToScratch: (ctx: CanvasRenderingContext2D) => void
): void {
  const tex = scene.textures.createCanvas(key, pw, ph);
  if (!tex) return;
  const ctx = tex.getContext();
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, pw, ph);
  renderToScratch(ctx);
  ctx.restore();
  tex.refresh();
  tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
}

function packCanvasTexture(
  scene: Phaser.Scene,
  key: string,
  pw: number,
  ph: number,
  renderToScratch: (ctx: CanvasRenderingContext2D) => void
): void {
  if (!isWebGLActive(scene) || pw > 1024 || ph > 1024) {
    packStandaloneCanvasTexture(scene, key, pw, ph, renderToScratch);
    return;
  }

  const st = getGameAtlasState(scene);
  if (st.scratch.width < pw + 2 || st.scratch.height < ph + 2) {
    st.scratch.width = Math.max(st.scratch.width, pw + 2);
    st.scratch.height = Math.max(st.scratch.height, ph + 2);
  }
  const sctx = st.scratchCtx;
  sctx.save();
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.globalCompositeOperation = 'source-over';
  sctx.globalAlpha = 1;
  sctx.clearRect(0, 0, pw + 2, ph + 2);
  renderToScratch(sctx);
  sctx.restore();

  const { page, pageIdx, x, y } = allocateAtlasRect(st, pw, ph);
  page.ctx.clearRect(x - 1, y - 1, pw + 2, ph + 2);
  page.ctx.drawImage(st.scratch, 0, 0, pw, ph, x, y, pw, ph);
  st.pending.push({ key, pageIdx, x, y, w: pw, h: ph });

  if (!st.batching) {
    flushAtlasStateToGPU(scene, st);
  }
}

function makeHDCanvas(
  scene: Phaser.Scene,
  key: string,
  logicalW: number,
  logicalH: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): void {
  if (scene.textures.exists(key)) return;
  const pw = Math.max(2, Math.round(logicalW * SS));
  const ph = Math.max(2, Math.round(logicalH * SS));
  packStandaloneCanvasTexture(scene, key, pw, ph, (ctx) => {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.scale(SS, SS);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    draw(ctx, logicalW, logicalH);
    ctx.restore();
  });
}

function makeRawCanvas(
  scene: Phaser.Scene,
  key: string,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): void {
  if (scene.textures.exists(key)) return;
  packCanvasTexture(scene, key, w, h, (ctx) => {
    draw(ctx, w, h);
  });
}

export function packProceduralCanvas(
  scene: Phaser.Scene,
  key: string,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): string {
  makeRawCanvas(scene, key, w, h, draw);
  return key;
}

function hexToRgb(hex: number): { r: number; g: number; b: number } {
  return {
    r: (hex >> 16) & 0xff,
    g: (hex >> 8) & 0xff,
    b: hex & 0xff,
  };
}

function shadeHex(hex: number, mult: number, add = 0): string {
  const { r, g, b } = hexToRgb(hex);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `rgb(${clamp(r * mult + add)}, ${clamp(g * mult + add)}, ${clamp(
    b * mult + add
  )})`;
}

function getShapeVertices(
  shape: ShapeId | 'boss_octa',
  cx: number,
  cy: number,
  scale = 1
): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  if (shape === 'star') {
    for (let i = 0; i < 16; i++) {
      const r = (i % 2 === 0 ? 33.5 : 20.5) * scale;
      const a = (i * Math.PI) / 8 - Math.PI / 2;
      pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
  } else if (shape === 'boss_octa' || shape === 'octagon') {
    const rad = (shape === 'boss_octa' ? 68 : 33) * scale;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8 + Math.PI / 8;
      pts.push({
        x: cx + Math.cos(a) * rad,
        y: cy + Math.sin(a) * rad,
      });
    }
  } else if (shape === 'shuriken_body') {
    // 4-blade ninja star with generous 19.5px inner core for expressive eyes
    for (let i = 0; i < 8; i++) {
      const isTip = i % 2 === 0;
      const r = (isTip ? 35.5 : 19.5) * scale;
      const a = (i * Math.PI) / 4 - Math.PI / 2 + (isTip ? 0.09 : 0);
      pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
  } else if (shape === 'cog') {
    // 8-tooth precision clockwork gear wheel
    const teeth = 8;
    for (let i = 0; i < teeth; i++) {
      const base = (i * Math.PI * 2) / teeth;
      const step = (Math.PI * 2) / teeth;
      const rIn = 25.5 * scale;
      const rOut = 33.5 * scale;
      pts.push(
        { x: cx + Math.cos(base) * rIn, y: cy + Math.sin(base) * rIn },
        { x: cx + Math.cos(base + step * 0.16) * rOut, y: cy + Math.sin(base + step * 0.16) * rOut },
        { x: cx + Math.cos(base + step * 0.54) * rOut, y: cy + Math.sin(base + step * 0.54) * rOut },
        { x: cx + Math.cos(base + step * 0.7) * rIn, y: cy + Math.sin(base + step * 0.7) * rIn }
      );
    }
  } else if (shape === 'cross') {
    // 12-vertex non-convex Crusader Plus-Cross
    const arm = 15.5 * scale;
    const ext = 32 * scale;
    const raw: [number, number][] = [
      [-arm, -ext], [arm, -ext], [arm, -arm],
      [ext, -arm], [ext, arm], [arm, arm],
      [arm, ext], [-arm, ext], [-arm, arm],
      [-ext, arm], [-ext, -arm], [-arm, -arm],
    ];
    for (const [px, py] of raw) pts.push({ x: cx + px, y: cy + py });
  } else if (shape === 'anvil') {
    // T-Horn Blacksmith Anvil silhouette
    const raw: [number, number][] = [
      [-34, -18], // pointed horn tip
      [-14, -27], // horn top join
      [30, -27],  // flat forge table right
      [30, -12],  // table lip
      [18, -8],   // upper right waist
      [17, 10],   // lower right waist
      [29, 17],   // wide right foot
      [29, 28],   // bottom right
      [-29, 28],  // bottom left
      [-29, 17],  // wide left foot
      [-17, 10],  // lower left waist
      [-18, -9],  // horn underside
    ];
    for (const [px, py] of raw) {
      pts.push({ x: cx + px * scale, y: cy + py * scale });
    }
  } else if (shape === 'lightning') {
    // Bold Hyper Z-Bolt silhouette with wide central face core
    const raw: [number, number][] = [
      [18, -34],
      [-22, -6],
      [-6, -4],
      [-22, 34],
      [23, 5],
      [7, 3],
    ];
    // Expand central waist so expressive eyes sit cleanly inside
    const bolt: [number, number][] = [
      [-8, -34], [24, -34], [12, -8],
      [28, -4], [-10, 35], [-24, 35],
      [-13, 8], [-27, 4],
    ];
    void raw;
    for (const [px, py] of bolt) {
      pts.push({ x: cx + px * scale, y: cy + py * scale });
    }
  } else if (shape === 'crystal') {
    // Tall Faceted Obelisk Gem
    const raw: [number, number][] = [
      [0, -35],
      [22, -19],
      [25, 13],
      [0, 35],
      [-25, 13],
      [-22, -19],
    ];
    for (const [px, py] of raw) {
      pts.push({ x: cx + px * scale, y: cy + py * scale });
    }
  } else if (
    shape === 'triangle' ||
    shape === 'diamond' ||
    shape === 'pentagon' ||
    shape === 'hexagon'
  ) {
    const sides =
      shape === 'triangle'
        ? 3
        : shape === 'diamond'
        ? 4
        : shape === 'pentagon'
        ? 5
        : 6;
    const rad =
      (shape === 'triangle'
        ? 35
        : shape === 'diamond'
        ? 34
        : shape === 'pentagon'
        ? 33
        : 32) * scale;
    for (let i = 0; i < sides; i++) {
      const a = (i * Math.PI * 2) / sides - Math.PI / 2;
      pts.push({ x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad });
    }
  }
  return pts;
}

function traceShapePath(
  ctx: CanvasRenderingContext2D,
  shape: ShapeId | 'boss_octa',
  cx: number,
  cy: number,
  scale = 1
): void {
  ctx.beginPath();
  if (shape === 'square') {
    const s = 56 * scale;
    ctx.roundRect(cx - s / 2, cy - s / 2, s, s, 10 * scale);
  } else if (shape === 'circle' || shape === 'donut') {
    ctx.arc(cx, cy, (shape === 'donut' ? 30.5 : 29) * scale, 0, Math.PI * 2);
  } else if (shape === 'capsule') {
    ctx.roundRect(
      cx - 22 * scale,
      cy - 30 * scale,
      44 * scale,
      60 * scale,
      21 * scale
    );
  } else if (shape === 'crescent') {
    // Aerodynamic Boomerang Wing with wide central body + crisp right horn notch
    const r = 31.5 * scale;
    const ox = cx + 3.5 * scale;
    const ang = 0.27 * Math.PI;
    const tipX = ox + Math.cos(ang) * r;
    const tipY = Math.sin(ang) * r;
    ctx.arc(ox, cy, r, ang, -ang, false);
    ctx.quadraticCurveTo(cx + 8.5 * scale, cy, tipX, cy + tipY);
    ctx.closePath();
  } else if (shape === 'slime') {
    // Plump Jelly-Drop Bouncer: rounded crown flaring into squishy wide gel base
    ctx.moveTo(cx, cy - 29 * scale);
    ctx.bezierCurveTo(
      cx + 22 * scale, cy - 29 * scale,
      cx + 33 * scale, cy - 4 * scale,
      cx + 32 * scale, cy + 14 * scale
    );
    ctx.bezierCurveTo(
      cx + 31 * scale, cy + 27 * scale,
      cx + 16 * scale, cy + 29 * scale,
      cx, cy + 29 * scale
    );
    ctx.bezierCurveTo(
      cx - 16 * scale, cy + 29 * scale,
      cx - 31 * scale, cy + 27 * scale,
      cx - 32 * scale, cy + 14 * scale
    );
    ctx.bezierCurveTo(
      cx - 33 * scale, cy - 4 * scale,
      cx - 22 * scale, cy - 29 * scale,
      cx, cy - 29 * scale
    );
    ctx.closePath();
  } else if (shape === 'ghost') {
    // Spectral Bell Hood + 3 Wavy Spirit Tails
    const r = 27.5 * scale;
    ctx.arc(cx, cy - 5 * scale, r, Math.PI, 0, false);
    ctx.lineTo(cx + r, cy + 24 * scale);
    ctx.quadraticCurveTo(cx + 18 * scale, cy + 32 * scale, cx + 9 * scale, cy + 22 * scale);
    ctx.quadraticCurveTo(cx, cy + 33 * scale, cx - 9 * scale, cy + 22 * scale);
    ctx.quadraticCurveTo(cx - 18 * scale, cy + 32 * scale, cx - r, cy + 24 * scale);
    ctx.closePath();
  } else if (shape === 'heart') {
    // Plump Twin-Lobe Valkyrie Heart
    ctx.moveTo(cx, cy - 17 * scale);
    ctx.bezierCurveTo(
      cx + 14 * scale, cy - 35 * scale,
      cx + 36 * scale, cy - 22 * scale,
      cx + 31 * scale, cy - 2 * scale
    );
    ctx.bezierCurveTo(
      cx + 27 * scale, cy + 14 * scale,
      cx + 11 * scale, cy + 24 * scale,
      cx, cy + 32 * scale
    );
    ctx.bezierCurveTo(
      cx - 11 * scale, cy + 24 * scale,
      cx - 27 * scale, cy + 14 * scale,
      cx - 31 * scale, cy - 2 * scale
    );
    ctx.bezierCurveTo(
      cx - 36 * scale, cy - 22 * scale,
      cx - 14 * scale, cy - 35 * scale,
      cx, cy - 17 * scale
    );
    ctx.closePath();
  } else {
    const pts = getShapeVertices(shape, cx, cy, scale);
    pts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
  }
}

export function resolveAccentColorHex(primaryHex: number, accentHex?: number): number {
  if (typeof accentHex === 'number' && !Number.isNaN(accentHex)) {
    return accentHex;
  }
  if (primaryHex === 0xffbe0b || primaryHex === 0xf1f5ff || primaryHex === 0xa3ff12) {
    return 0x22283e;
  }
  return 0xffbe0b;
}

function drawSkinPatternOverlay(
  ctx: CanvasRenderingContext2D,
  skin: SkinPatternId,
  cx: number,
  cy: number,
  rSpan: number,
  colorHex: number,
  accentHex: number,
  isBoss: boolean
): void {
  if (skin === 'solid') return;
  if (drawHyperStylizedSkinOverlay(ctx, skin, cx, cy, rSpan, colorHex, accentHex, isBoss)) {
    return;
  }

  const sc = isBoss ? 1.85 : 1;
  const accentCss = shadeHex(accentHex, 1.05, 8);
  const accentBright = shadeHex(accentHex, 1.28, 48);
  const accentDeep = shadeHex(accentHex, 0.68, 0);

  ctx.save();

  switch (skin) {
    case 'tiger_stripes': {
      // Razor feral claw slashes sweeping in from left & right flanks
      const slashes = [
        [-38, -22, -10, -14, -38, -11],
        [-40, -4, -8, 2, -40, 8],
        [-36, 15, -11, 18, -36, 26],
        [38, -20, 10, -12, 38, -9],
        [40, -2, 8, 4, 40, 10],
        [36, 16, 11, 20, 36, 27],
      ];
      ctx.fillStyle = accentCss;
      ctx.strokeStyle = 'rgba(11, 14, 28, 0.65)';
      ctx.lineWidth = 1.2 * sc;
      for (const [x0, y0, xTip, yTip, x1, y1] of slashes) {
        ctx.beginPath();
        ctx.moveTo(cx + x0 * sc, cy + y0 * sc);
        ctx.quadraticCurveTo(cx + (x0 + xTip) * 0.45 * sc, cy + (y0 + yTip) * 0.42 * sc, cx + xTip * sc, cy + yTip * sc);
        ctx.quadraticCurveTo(cx + (x1 + xTip) * 0.45 * sc, cy + (y1 + yTip) * 0.58 * sc, cx + x1 * sc, cy + y1 * sc);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      break;
    }

    case 'cyber_circuit': {
      // Subtle dark PCB substrate tint + glowing 45/90-deg traces & solder pads
      ctx.fillStyle = 'rgba(8, 13, 28, 0.24)';
      ctx.fillRect(cx - rSpan * 1.4, cy - rSpan * 1.4, rSpan * 2.8, rSpan * 2.8);

      const traces: number[][][] = [
        [[-36, -18], [-18, -18], [-10, -26], [12, -26], [20, -18], [36, -18]],
        [[-38, 12], [-20, 12], [-12, 20], [14, 20], [22, 12], [38, 12]],
        [[-24, -34], [-24, -8], [-16, 0]],
        [[24, -34], [24, -6], [16, 2]],
        [[0, 20], [0, 36]],
      ];
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // Outer glow pass
      ctx.strokeStyle = shadeHex(accentHex, 1.15, 24);
      ctx.lineWidth = 2.8 * sc;
      for (const path of traces) {
        ctx.beginPath();
        path.forEach(([px, py], i) => {
          if (i === 0) ctx.moveTo(cx + px * sc, cy + py * sc);
          else ctx.lineTo(cx + px * sc, cy + py * sc);
        });
        ctx.stroke();
      }
      // Hot inner core pass
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.0 * sc;
      for (const path of traces) {
        ctx.beginPath();
        path.forEach(([px, py], i) => {
          if (i === 0) ctx.moveTo(cx + px * sc, cy + py * sc);
          else ctx.lineTo(cx + px * sc, cy + py * sc);
        });
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // Solder pad nodes
      for (const [nx, ny] of [[-16, 0], [16, 2], [-10, -26], [12, -26], [-12, 20], [14, 20]]) {
        ctx.beginPath();
        ctx.arc(cx + nx * sc, cy + ny * sc, 2.5 * sc, 0, Math.PI * 2);
        ctx.fillStyle = accentBright;
        ctx.fill();
        ctx.lineWidth = 1.1 * sc;
        ctx.strokeStyle = '#0b0e1c';
        ctx.stroke();
      }
      break;
    }

    case 'checker_racer': {
      // Diagonal Grand-Prix checkered flag band across lower-right & upper-left
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.32);
      const cell = 8.5 * sc;
      for (let row = -5; row <= 5; row++) {
        for (let col = -5; col <= 5; col++) {
          // Focus checker flag on lower racing skirt & top-left shoulder
          if (row >= 1 || col <= -2) {
            if ((row + col + 20) % 2 === 0) {
              ctx.fillStyle = accentCss;
              ctx.fillRect(col * cell, row * cell, cell + 0.4, cell + 0.4);
            } else {
              ctx.fillStyle = 'rgba(11, 14, 28, 0.46)';
              ctx.fillRect(col * cell, row * cell, cell + 0.4, cell + 0.4);
            }
          }
        }
      }
      // Crisp racing pinstripe border along the checker edge
      ctx.fillStyle = accentBright;
      ctx.fillRect(-52 * sc, cell - 1.6 * sc, 104 * sc, 2.2 * sc);
      ctx.restore();
      break;
    }

    case 'hazard_stripes': {
      // Industrial 45-degree caution hazard chevrons across top & bottom armor bands
      ctx.save();
      ctx.translate(cx, cy);
      // Dark industrial backing bands at top & bottom so face stays clear
      ctx.fillStyle = 'rgba(11, 14, 28, 0.72)';
      ctx.fillRect(-50 * sc, -46 * sc, 100 * sc, 22 * sc);
      ctx.fillRect(-50 * sc, 12 * sc, 100 * sc, 36 * sc);

      ctx.beginPath();
      ctx.rect(-50 * sc, -46 * sc, 100 * sc, 22 * sc);
      ctx.rect(-50 * sc, 12 * sc, 100 * sc, 36 * sc);
      ctx.clip();

      ctx.rotate(-Math.PI / 4);
      const barW = 7.5 * sc;
      ctx.fillStyle = accentCss;
      for (let x = -80 * sc; x <= 80 * sc; x += barW * 2) {
        ctx.fillRect(x, -80 * sc, barW, 160 * sc);
      }
      ctx.restore();

      // Crisp metallic trim dividers
      ctx.strokeStyle = accentBright;
      ctx.lineWidth = 1.6 * sc;
      ctx.beginPath();
      ctx.moveTo(cx - 46 * sc, cy - 24 * sc);
      ctx.lineTo(cx + 46 * sc, cy - 24 * sc);
      ctx.moveTo(cx - 46 * sc, cy + 12 * sc);
      ctx.lineTo(cx + 46 * sc, cy + 12 * sc);
      ctx.stroke();
      break;
    }

    case 'halftone_comic': {
      // Spider-Verse Pop-Art Ben-Day halftone gradient growing toward bottom-right
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.24);
      const step = 7.2 * sc;
      for (let gx = -44 * sc; gx <= 44 * sc; gx += step) {
        for (let gy = -44 * sc; gy <= 44 * sc; gy += step) {
          const t = (gx + gy + 56 * sc) / (112 * sc);
          if (t > 0.22) {
            const rad = Math.min(3.4 * sc, Math.max(0.8 * sc, (t - 0.16) * 4.1 * sc));
            ctx.beginPath();
            ctx.arc(gx, gy, rad, 0, Math.PI * 2);
            ctx.fillStyle = accentCss;
            ctx.fill();
          }
        }
      }
      // Crisp comic ink speed-lines in upper-left highlight corner
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 1.5 * sc;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo((-36 + i * 7) * sc, -34 * sc);
        ctx.lineTo((-24 + i * 7) * sc, -22 * sc);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }

    case 'camo_tactical': {
      // Multi-layer organic spec-ops camouflage blobs
      const darkBlobs = [
        [-22, -24, 16, 9, 0.3],
        [20, -18, 15, 10, -0.4],
        [-24, 16, 18, 10, -0.25],
        [16, 22, 17, 11, 0.35],
        [0, -32, 14, 8, 0.1],
      ];
      ctx.fillStyle = shadeHex(colorHex, 0.48, 0);
      for (const [bx, by, rx, ry, rot] of darkBlobs) {
        ctx.beginPath();
        ctx.ellipse(cx + bx * sc, cy + by * sc, rx * sc, ry * sc, rot, 0, Math.PI * 2);
        ctx.fill();
      }
      const accentBlobs = [
        [-28, -6, 13, 7.5, -0.35],
        [24, 4, 14, 8, 0.28],
        [-6, 26, 15, 8.5, 0.12],
        [8, -26, 12, 7, -0.2],
        [-18, 28, 10, 6, 0.4],
      ];
      ctx.fillStyle = accentCss;
      ctx.strokeStyle = 'rgba(11,14,28,0.38)';
      ctx.lineWidth = 1.0 * sc;
      for (const [bx, by, rx, ry, rot] of accentBlobs) {
        ctx.beginPath();
        ctx.ellipse(cx + bx * sc, cy + by * sc, rx * sc, ry * sc, rot, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      break;
    }

    case 'donut_sprinkles': {
      // Glossy scalloped icing wave across crown + festive rainbow sprinkles!
      ctx.beginPath();
      ctx.moveTo(cx - 48 * sc, cy - 48 * sc);
      ctx.lineTo(cx + 48 * sc, cy - 48 * sc);
      ctx.lineTo(cx + 48 * sc, cy - 6 * sc);
      for (let sx = 40; sx >= -48; sx -= 16) {
        ctx.quadraticCurveTo(
          cx + (sx + 4) * sc,
          cy + ((sx / 16) % 2 === 0 ? 4 : -13) * sc,
          cx + (sx - 4) * sc,
          cy - 5 * sc
        );
      }
      ctx.closePath();
      ctx.fillStyle = accentCss;
      ctx.fill();
      ctx.lineWidth = 1.6 * sc;
      ctx.strokeStyle = shadeHex(accentHex, 0.65, 0);
      ctx.stroke();

      // Colorful candy pill sprinkles across both icing & lower body!
      const sprinkles: [number, number, number, string][] = [
        [-22, -26, 0.45, '#ffbe0b'],
        [-6, -30, -0.35, '#74f2ff'],
        [12, -25, 0.6, '#ff6b81'],
        [25, -18, -0.5, '#a3ff12'],
        [-26, -13, -0.25, '#ffffff'],
        [-24, 18, 0.55, accentBright],
        [22, 19, -0.4, '#ffbe0b'],
        [0, 28, 0.2, '#74f2ff'],
        [-12, 26, -0.6, '#ff6b81'],
        [14, 28, 0.5, '#a3ff12'],
      ];
      ctx.lineCap = 'round';
      for (const [sx, sy, rot, col] of sprinkles) {
        ctx.save();
        ctx.translate(cx + sx * sc, cy + sy * sc);
        ctx.rotate(rot);
        ctx.strokeStyle = 'rgba(11,14,28,0.55)';
        ctx.lineWidth = 4.2 * sc;
        ctx.beginPath();
        ctx.moveTo(-3.2 * sc, 0);
        ctx.lineTo(3.2 * sc, 0);
        ctx.stroke();
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.6 * sc;
        ctx.beginPath();
        ctx.moveTo(-3.2 * sc, 0);
        ctx.lineTo(3.2 * sc, 0);
        ctx.stroke();
        ctx.restore();
      }
      break;
    }

    case 'scales_dragon': {
      // Overlapping gilded dragon-scale mail rows
      const rScale = 8.2 * sc;
      for (let row = -4; row <= 5; row++) {
        const yRow = cy + row * 7.4 * sc;
        const xOff = row % 2 === 0 ? 0 : rScale;
        for (let col = -5; col <= 5; col++) {
          const xCol = cx + col * rScale * 2 + xOff;
          // Keep central eye strip slightly cleaner
          if (Math.abs(yRow - cy) < 8 * sc && Math.abs(xCol - cx) < 16 * sc) continue;
          ctx.beginPath();
          ctx.arc(xCol, yRow, rScale, 0.12 * Math.PI, 0.88 * Math.PI);
          ctx.strokeStyle = 'rgba(11,14,28,0.48)';
          ctx.lineWidth = 2.6 * sc;
          ctx.stroke();
          ctx.strokeStyle = accentCss;
          ctx.lineWidth = 1.45 * sc;
          ctx.stroke();
        }
      }
      break;
    }

    case 'frost_crystal': {
      // Sub-zero shattered glacier facets + crisp 6-point frost stars
      const shards = [
        [[-42, -38], [-12, -34], [-26, -10]],
        [[42, -36], [12, -32], [28, -8]],
        [[-42, 28], [-14, 18], [-22, 40]],
        [[42, 26], [14, 18], [24, 40]],
        [[-8, 24], [8, 24], [0, 42]],
      ];
      for (let i = 0; i < shards.length; i++) {
        const tri = shards[i];
        ctx.beginPath();
        tri.forEach(([px, py], idx) => {
          if (idx === 0) ctx.moveTo(cx + px * sc, cy + py * sc);
          else ctx.lineTo(cx + px * sc, cy + py * sc);
        });
        ctx.closePath();
        ctx.fillStyle = i % 2 === 0 ? accentBright : accentCss;
        ctx.globalAlpha = 0.52;
        ctx.fill();
        ctx.globalAlpha = 0.85;
        ctx.lineWidth = 1.2 * sc;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // 6-point frost crystal stars on upper-left & lower-right
      for (const [fx, fy, fr] of [[-22, -22, 6.5], [22, 20, 6.0], [0, -28, 4.5]]) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.35 * sc;
        for (let a = 0; a < 3; a++) {
          const ang = (a * Math.PI) / 3;
          ctx.beginPath();
          ctx.moveTo(cx + (fx - Math.cos(ang) * fr) * sc, cy + (fy - Math.sin(ang) * fr) * sc);
          ctx.lineTo(cx + (fx + Math.cos(ang) * fr) * sc, cy + (fy + Math.sin(ang) * fr) * sc);
          ctx.stroke();
        }
      }
      break;
    }

    case 'sakura_bloom': {
      // Flowing wind ribbons + 5-petal cherry blossoms & drifting petals
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.lineWidth = 1.8 * sc;
      ctx.beginPath();
      ctx.moveTo(cx - 42 * sc, cy + 16 * sc);
      ctx.bezierCurveTo(cx - 14 * sc, cy + 6 * sc, cx + 14 * sc, cy + 28 * sc, cx + 42 * sc, cy + 14 * sc);
      ctx.moveTo(cx - 38 * sc, cy - 24 * sc);
      ctx.bezierCurveTo(cx - 8 * sc, cy - 34 * sc, cx + 12 * sc, cy - 16 * sc, cx + 40 * sc, cy - 26 * sc);
      ctx.stroke();

      // 2 full 5-petal sakura blossoms on opposite shoulders
      for (const [bx, by, br] of [[-22, -20, 6.2], [21, 20, 6.8]]) {
        for (let p = 0; p < 5; p++) {
          const a = (p * Math.PI * 2) / 5 - Math.PI / 2;
          ctx.save();
          ctx.translate(cx + (bx + Math.cos(a) * br * 0.68) * sc, cy + (by + Math.sin(a) * br * 0.68) * sc);
          ctx.rotate(a);
          ctx.beginPath();
          ctx.ellipse(0, 0, br * 0.56 * sc, br * 0.36 * sc, 0, 0, Math.PI * 2);
          ctx.fillStyle = accentBright;
          ctx.fill();
          ctx.lineWidth = 0.85 * sc;
          ctx.strokeStyle = accentDeep;
          ctx.stroke();
          ctx.restore();
        }
        ctx.beginPath();
        ctx.arc(cx + bx * sc, cy + by * sc, 1.9 * sc, 0, Math.PI * 2);
        ctx.fillStyle = '#ffbe0b';
        ctx.fill();
      }
      // Floating loose petals
      for (const [px, py, rot] of [[18, -22, 0.5], [-20, 22, -0.4], [0, 29, 0.2]]) {
        ctx.save();
        ctx.translate(cx + px * sc, cy + py * sc);
        ctx.rotate(rot);
        ctx.beginPath();
        ctx.ellipse(0, 0, 4.0 * sc, 2.2 * sc, 0, 0, Math.PI * 2);
        ctx.fillStyle = accentCss;
        ctx.fill();
        ctx.restore();
      }
      break;
    }

    case 'lava_magma': {
      // Mythic: Charred volcanic basalt plates split by incandescent magma fissures!
      ctx.fillStyle = 'rgba(12, 13, 24, 0.56)';
      ctx.fillRect(cx - rSpan * 1.4, cy - rSpan * 1.4, rSpan * 2.8, rSpan * 2.8);

      const cracks: number[][][] = [
        [[-40, -24], [-22, -16], [-12, -26], [2, -18], [18, -28], [38, -20]],
        [[-42, 16], [-20, 12], [-6, 22], [10, 14], [24, 24], [42, 16]],
        [[-22, -16], [-26, 2], [-20, 12]],
        [[18, -28], [24, -6], [24, 24]],
        [[-6, 22], [-2, 38]],
      ];
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // Wide molten outer glow
      ctx.strokeStyle = accentCss;
      ctx.lineWidth = 4.6 * sc;
      for (const c of cracks) {
        ctx.beginPath();
        c.forEach(([px, py], i) => {
          if (i === 0) ctx.moveTo(cx + px * sc, cy + py * sc);
          else ctx.lineTo(cx + px * sc, cy + py * sc);
        });
        ctx.stroke();
      }
      // White-hot inner core vein
      ctx.strokeStyle = '#fff6b8';
      ctx.lineWidth = 1.65 * sc;
      for (const c of cracks) {
        ctx.beginPath();
        c.forEach(([px, py], i) => {
          if (i === 0) ctx.moveTo(cx + px * sc, cy + py * sc);
          else ctx.lineTo(cx + px * sc, cy + py * sc);
        });
        ctx.stroke();
      }
      break;
    }

    case 'gold_chrome': {
      // Mythic: Mirror-polished 24K metallic horizon reflection + crisp chrome sheen bands!
      const chromeGrad = ctx.createLinearGradient(cx, cy - rSpan * 1.15, cx, cy + rSpan * 1.15);
      chromeGrad.addColorStop(0, '#ffffff');
      chromeGrad.addColorStop(0.26, accentBright);
      chromeGrad.addColorStop(0.47, shadeHex(colorHex, 1.12, 18));
      chromeGrad.addColorStop(0.52, shadeHex(colorHex, 0.42, 0));
      chromeGrad.addColorStop(0.76, accentCss);
      chromeGrad.addColorStop(1, '#fff8d6');
      ctx.globalAlpha = 0.78;
      ctx.fillStyle = chromeGrad;
      ctx.fillRect(cx - rSpan * 1.4, cy - rSpan * 1.4, rSpan * 2.8, rSpan * 2.8);
      ctx.globalAlpha = 1;

      // Diagonal mirror specular bars
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.42);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.fillRect(-46 * sc, -26 * sc, 92 * sc, 6.5 * sc);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
      ctx.fillRect(-46 * sc, -15 * sc, 92 * sc, 2.8 * sc);
      ctx.restore();
      break;
    }

    case 'galaxy_nebula': {
      // Mythic: Deep-space cosmos wash + swirling accent nebula + 4-point starlight diamonds!
      ctx.fillStyle = 'rgba(10, 8, 30, 0.62)';
      ctx.fillRect(cx - rSpan * 1.4, cy - rSpan * 1.4, rSpan * 2.8, rSpan * 2.8);

      for (const [nx, ny, nr, colHex, alpha] of [
        [-14, -18, 24, accentHex, 0.55],
        [16, 16, 26, colorHex, 0.52],
        [18, -14, 18, 0x74f2ff, 0.38],
      ] as [number, number, number, number, number][]) {
        const radG = ctx.createRadialGradient(
          cx + nx * sc,
          cy + ny * sc,
          1,
          cx + nx * sc,
          cy + ny * sc,
          nr * sc
        );
        radG.addColorStop(0, shadeHex(colHex, 1.3, 45));
        radG.addColorStop(1, 'rgba(10,8,30,0)');
        ctx.globalAlpha = alpha;
        ctx.fillStyle = radG;
        ctx.beginPath();
        ctx.arc(cx + nx * sc, cy + ny * sc, nr * sc, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Twinkling 4-point stars + stardust dots
      for (const [sx, sy, sr] of [[-22, -20, 5.2], [23, -16, 4.2], [-18, 22, 4.0], [20, 21, 5.5], [0, -28, 3.6]]) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(cx + sx * sc, cy + (sy - sr) * sc);
        ctx.quadraticCurveTo(cx + sx * sc, cy + sy * sc, cx + (sx + sr) * sc, cy + sy * sc);
        ctx.quadraticCurveTo(cx + sx * sc, cy + sy * sc, cx + sx * sc, cy + (sy + sr) * sc);
        ctx.quadraticCurveTo(cx + sx * sc, cy + sy * sc, cx + (sx - sr) * sc, cy + sy * sc);
        ctx.quadraticCurveTo(cx + sx * sc, cy + sy * sc, cx + sx * sc, cy + (sy - sr) * sc);
        ctx.fill();
      }
      for (const [dx, dy] of [[-8, -24], [10, -25], [-28, 4], [28, 2], [-4, 28], [8, 27]]) {
        ctx.fillStyle = accentBright;
        ctx.beginPath();
        ctx.arc(cx + dx * sc, cy + dy * sc, 1.2 * sc, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'void_glitch': {
      // Mythic: CRT scanlines + RGB chromatic-aberration digital reality tears!
      ctx.fillStyle = 'rgba(8, 10, 24, 0.34)';
      for (let sy = -42; sy <= 42; sy += 4) {
        ctx.fillRect(cx - 48 * sc, cy + sy * sc, 96 * sc, 1.6 * sc);
      }
      const bars: [number, number, number, number, string][] = [
        [-38, -26, 26, 4.5, '#00f5d4'],
        [-34, -24, 26, 4.5, '#ff2a85'],
        [10, -22, 28, 4.0, accentBright],
        [-40, 14, 24, 5.0, accentCss],
        [-36, 16, 24, 3.5, '#00f5d4'],
        [8, 20, 30, 5.0, '#ff2a85'],
        [12, 18, 30, 4.0, accentBright],
        [-12, 28, 24, 3.8, '#ffffff'],
      ];
      for (const [bx, by, bw, bh, col] of bars) {
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.85;
        ctx.fillRect(cx + bx * sc, cy + by * sc, bw * sc, bh * sc);
      }
      ctx.globalAlpha = 1;
      break;
    }

    case 'skeleton_rib': {
      // Mythic: Glowing cartoon X-ray cavity + collarbone, sternum & 3 curved rib pairs!
      ctx.fillStyle = 'rgba(9, 12, 26, 0.56)';
      ctx.fillRect(cx - rSpan * 1.4, cy - rSpan * 1.4, rSpan * 2.8, rSpan * 2.8);

      ctx.lineCap = 'round';
      const drawBones = (stroke: string, width: number) => {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = width * sc;
        // Spine / sternum column below face
        ctx.beginPath();
        ctx.moveTo(cx, cy + 7 * sc);
        ctx.lineTo(cx, cy + 31 * sc);
        ctx.stroke();

        // Upper collarbone / brow crest above eyes
        ctx.beginPath();
        ctx.moveTo(cx - 22 * sc, cy - 22 * sc);
        ctx.quadraticCurveTo(cx, cy - 16 * sc, cx + 22 * sc, cy - 22 * sc);
        ctx.stroke();

        // 3 symmetrical curved rib pairs
        for (let r = 0; r < 3; r++) {
          const ry = (11 + r * 7.2) * sc;
          const rw = (24 - r * 3.2) * sc;
          ctx.beginPath();
          ctx.moveTo(cx - rw, cy + ry - 2.5 * sc);
          ctx.quadraticCurveTo(cx - rw * 0.45, cy + ry + 3.2 * sc, cx - 3 * sc, cy + ry);
          ctx.moveTo(cx + rw, cy + ry - 2.5 * sc);
          ctx.quadraticCurveTo(cx + rw * 0.45, cy + ry + 3.2 * sc, cx + 3 * sc, cy + ry);
          ctx.stroke();
        }
      };

      drawBones('rgba(8, 10, 22, 0.85)', 5.6);
      drawBones(accentCss, 3.6);
      drawBones('#ffffff', 1.3);
      break;
    }
  }

  ctx.restore();
}

export function getColoredShapeTexture(
  scene: Phaser.Scene,
  shape: ShapeId,
  colorHex: number,
  isBoss = false,
  flashWhite = false,
  skin: SkinPatternId = 'solid',
  accentColorHex?: number
): string {
  const actualShape: ShapeId | 'boss_octa' = isBoss ? 'boss_octa' : shape;
  const resolvedSkin: SkinPatternId = isBoss ? 'gold_chrome' : skin || 'solid';
  const resolvedAccent = isBoss
    ? 0xffbe0b
    : resolveAccentColorHex(colorHex, accentColorHex);
  const key = flashWhite
    ? `shape_flash_${actualShape}`
    : resolvedSkin === 'solid'
      ? `shape_col_${actualShape}_${colorHex.toString(16)}`
      : `shape_skin_${actualShape}_${colorHex.toString(16)}_${resolvedSkin}_${resolvedAccent.toString(16)}`;

  if (scene.textures.exists(key)) return key;

  const size = isBoss ? 172 : 98;
  makeHDCanvas(scene, key, size, size, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;

    if (flashWhite) {
      traceShapePath(ctx, actualShape, cx, cy, 1);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = isBoss ? 7 : 4.8;
      ctx.strokeStyle = '#fff3bf';
      ctx.stroke();
      return;
    }

    // 1. Rich multi-stop directional armor gradient
    const rSpan = isBoss ? 68 : 34;
    traceShapePath(ctx, actualShape, cx, cy, 1);
    const grad = ctx.createLinearGradient(
      cx - rSpan * 0.5,
      cy - rSpan,
      cx + rSpan * 0.5,
      cy + rSpan
    );
    grad.addColorStop(0, shadeHex(colorHex, 1.24, 42));
    grad.addColorStop(0.42, shadeHex(colorHex, 1.04, 6));
    grad.addColorStop(0.82, shadeHex(colorHex, 0.72, 0));
    grad.addColorStop(1, shadeHex(colorHex, 0.52, 0));
    ctx.fillStyle = grad;
    ctx.fill();

    // 2. Intricate Faceted Bevels, Dual-Tone Skin Pattern & Corner Rivets!
    ctx.save();
    ctx.clip();

    // Faceted crystal planes from vertices toward center
    const verts = getShapeVertices(actualShape, cx, cy, 1);
    if (verts.length >= 3) {
      verts.forEach((v, idx) => {
        const next = verts[(idx + 1) % verts.length];
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(v.x, v.y);
        ctx.lineTo(next.x, next.y);
        ctx.closePath();
        ctx.fillStyle =
          idx % 2 === 0
            ? 'rgba(255,255,255,0.09)'
            : 'rgba(10,14,32,0.12)';
        ctx.fill();
      });
    }

    // 2B. Render clipped Dual-Tone Skin Pattern Overlay!
    drawSkinPatternOverlay(
      ctx,
      resolvedSkin,
      cx,
      cy,
      rSpan,
      colorHex,
      resolvedAccent,
      isBoss
    );

    // Diagonal cel-shaded sheen band + 32-Bit / 128p Hybrid Pixel-Dither Rim!
    ctx.fillStyle = 'rgba(255,255,255,0.19)';
    ctx.beginPath();
    ctx.moveTo(cx - 58, cy - 58);
    ctx.lineTo(cx + 8, cy - 58);
    ctx.lineTo(cx - 26, cy + 58);
    ctx.lineTo(cx - 74, cy + 58);
    ctx.closePath();
    ctx.fill();

    // Crisp 32-bit / 128p pixel-stepped dither highlights & shadow texels (skips donut center hole!)
    const pxStep = 3;
    for (let py = cy - rSpan; py <= cy + rSpan; py += pxStep) {
      for (let px = cx - rSpan; px <= cx + rSpan; px += pxStep) {
        if (shape === 'donut' && Math.hypot(px - cx, py - cy) < 23) continue;
        const diag = (px - cx + (py - cy)) / (rSpan * 2);
        const checker = ((Math.floor(px / pxStep) + Math.floor(py / pxStep)) & 1) === 0;
        if (diag < -0.38 && checker) {
          ctx.fillStyle = 'rgba(255,255,255,0.22)';
          ctx.fillRect(px, py, pxStep - 0.6, pxStep - 0.6);
        } else if (diag > 0.38 && checker) {
          ctx.fillStyle = 'rgba(8,10,24,0.20)';
          ctx.fillRect(px, py, pxStep - 0.6, pxStep - 0.6);
        }
      }
    }

    // Stepped inner armor frame + cyber filigree lines
    traceShapePath(ctx, actualShape, cx, cy, 0.81);
    ctx.lineWidth = isBoss ? 2.6 : 1.7;
    ctx.strokeStyle = 'rgba(255,255,255,0.44)';
    ctx.stroke();

    traceShapePath(ctx, actualShape, cx, cy, 0.64);
    ctx.lineWidth = isBoss ? 2.0 : 1.1;
    ctx.strokeStyle = 'rgba(13,16,32,0.28)';
    ctx.stroke();

    // Precision machined corner bolts on polygonal/square chassis!
    if (shape === 'square') {
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.strokeStyle = 'rgba(13,16,32,0.65)';
      ctx.lineWidth = 1.1;
      for (const [bx, by] of [
        [-20, -20],
        [20, -20],
        [-20, 20],
        [20, 20],
      ]) {
        ctx.beginPath();
        ctx.arc(cx + bx, cy + by, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else if (verts.length >= 3 && verts.length <= 8) {
      const innerVerts = getShapeVertices(actualShape, cx, cy, 0.76);
      ctx.fillStyle = isBoss ? '#ffd32a' : 'rgba(255,255,255,0.65)';
      ctx.strokeStyle = '#0d1020';
      ctx.lineWidth = isBoss ? 1.8 : 1.0;
      for (const iv of innerVerts) {
        ctx.beginPath();
        ctx.arc(iv.x, iv.y, isBoss ? 3.8 : 1.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Boss Emperor Octa royal arcane crest
    if (isBoss) {
      traceShapePath(ctx, actualShape, cx, cy, 0.48);
      ctx.lineWidth = 2.8;
      ctx.strokeStyle = 'rgba(255, 211, 42, 0.65)';
      ctx.stroke();
    } else if (shape === 'donut') {
      // Recessed Pinball Bumper Ring + 8 Golden Bumper Studs!
      ctx.beginPath();
      ctx.arc(cx, cy, 22.5, 0, Math.PI * 2);
      ctx.lineWidth = 4.2;
      ctx.strokeStyle = 'rgba(11, 14, 28, 0.48)';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 20.2, 0, Math.PI * 2);
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = '#ffd32a';
      ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * 25.5, cy + Math.sin(a) * 25.5, 2.1, 0, Math.PI * 2);
        ctx.fillStyle = '#fff5c0';
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = '#0d1020';
        ctx.stroke();
      }
    } else if (shape === 'cog') {
      // Machined Clockwork Brass Axle Ring!
      ctx.beginPath();
      ctx.arc(cx, cy, 20.5, 0, Math.PI * 2);
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = 'rgba(255, 224, 130, 0.72)';
      ctx.stroke();
    } else if (shape === 'slime') {
      // Translucent Gel Bubbles inside Bloop!
      ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
      for (const [bx, by, br] of [[-19, 13, 4.2], [20, 15, 3.4], [14, -14, 2.6]]) {
        ctx.beginPath();
        ctx.arc(cx + bx, cy + by, br, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (shape === 'shuriken_body') {
      // Gleaming Ninja Spinner Ring!
      ctx.beginPath();
      ctx.arc(cx, cy, 15.5, 0, Math.PI * 2);
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.62)';
      ctx.stroke();
    } else if (shape === 'anvil') {
      // Forged Blacksmith Table & Base Rivets!
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.strokeStyle = '#0d1020';
      ctx.lineWidth = 1;
      for (const [bx, by] of [[-10, -21], [22, -21], [-21, 22], [21, 22]]) {
        ctx.beginPath();
        ctx.arc(cx + bx, cy + by, 2.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Crisp dual specular shine
    ctx.fillStyle = 'rgba(255,255,255,0.52)';
    ctx.beginPath();
    ctx.ellipse(
      cx - (isBoss ? 22 : 9.5),
      cy - (isBoss ? 38 : 17),
      isBoss ? 22 : 9.5,
      isBoss ? 7.5 : 3.8,
      -0.36,
      0,
      Math.PI * 2
    );
    ctx.fill();

    // Bottom rim bounce light (uses accent glow on Mythic/Frost skins!)
    const useAccentRim =
      resolvedSkin === 'lava_magma' ||
      resolvedSkin === 'gold_chrome' ||
      resolvedSkin === 'frost_crystal' ||
      resolvedSkin === 'galaxy_nebula' ||
      resolvedSkin === 'void_glitch' ||
      resolvedSkin === 'skeleton_rib';
    ctx.strokeStyle = shadeHex(
      useAccentRim ? resolvedAccent : colorHex,
      1.35,
      65
    );
    ctx.lineWidth = isBoss ? 4 : 2.4;
    ctx.beginPath();
    ctx.arc(cx, cy, isBoss ? 63 : 26, 0.35, Math.PI - 0.35);
    ctx.stroke();

    ctx.restore();

    // 3. Crisp High-Contrast Ink Outer Silhouette + Dark-Fighter Backlit Rim (#126)
    const bodyLum =
      ((colorHex >> 16) & 0xff) * 0.299 +
      ((colorHex >> 8) & 0xff) * 0.587 +
      (colorHex & 0xff) * 0.114;
    if (bodyLum < 64) {
      traceShapePath(ctx, actualShape, cx, cy, 1);
      ctx.lineWidth = isBoss ? 10.5 : 7.2;
      ctx.strokeStyle = 'rgba(164, 240, 255, 0.82)';
      ctx.stroke();
    }
    traceShapePath(ctx, actualShape, cx, cy, 1);
    ctx.lineWidth = isBoss ? 7.5 : 4.8;
    ctx.strokeStyle = '#0b0e1c';
    ctx.stroke();

    // 4. True See-Through Torus Ring Hole for TORUS ('donut')!
    if (actualShape === 'donut') {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.arc(cx, cy + 5.5, 5.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(cx, cy + 5.5, 5.8, 0, Math.PI * 2);
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#0b0e1c';
      ctx.stroke();
    }
  });

  return key;
}

export function getHeadPlateTexture(
  scene: Phaser.Scene,
  colorHex: number,
  compact = false
): string {
  const key = `head_plate_${compact ? 'c' : 'w'}_${colorHex.toString(16)}`;
  if (scene.textures.exists(key)) return key;

  const wLog = compact ? 42 : 52;
  const hLog = compact ? 28 : 32;
  makeHDCanvas(scene, key, wLog, hLog, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const rx = (w - 8) / 2;
    const ry = (h - 8) / 2;

    // Molded armored head/visor bridge pod (seats cleanly across donut hole & narrow cores!)
    const g = ctx.createLinearGradient(0, cy - ry, 0, cy + ry);
    g.addColorStop(0, shadeHex(colorHex, 1.18, 28));
    g.addColorStop(0.55, shadeHex(colorHex, 0.88, 4));
    g.addColorStop(1, shadeHex(colorHex, 0.56, 0));
    ctx.fillStyle = g;
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(cx - rx, cy - ry, rx * 2, ry * 2, ry * 0.82);
    ctx.fill();
    ctx.stroke();

    // Inner recessed bevel + twin micro rivets
    ctx.strokeStyle = 'rgba(255,255,255,0.34)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(cx - rx + 2.5, cy - ry + 2.2, (rx - 2.5) * 2, (ry - 2.2) * 2, ry * 0.65);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(cx + dir * (rx - 4.2), cy, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  return key;
}

export function getFaceTexture(
  scene: Phaser.Scene,
  style: EyeStyleId,
  expr: EyeExpression
): string {
  const key = `face_${style}_${expr}`;
  if (scene.textures.exists(key)) return key;

  makeHDCanvas(scene, key, 76, 58, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2 + 1;
    const sep = 11.4;
    const ey = cy - 4;

    // Subtle sculpted ambient-occlusion brow & socket backing so every head/face reads crisply on any skin!
    const socketG = ctx.createRadialGradient(cx, ey + 1, 2, cx, ey + 2, 23);
    socketG.addColorStop(0, 'rgba(7, 10, 22, 0.24)');
    socketG.addColorStop(0.7, 'rgba(7, 10, 22, 0.11)');
    socketG.addColorStop(1, 'rgba(7, 10, 22, 0)');
    ctx.fillStyle = socketG;
    ctx.beginPath();
    ctx.ellipse(cx, ey + 2, 23, 14, 0, 0, Math.PI * 2);
    ctx.fill();

    if (expr === 'hurt') {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4.2;
      ctx.strokeStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(cx - sep - 6.5, ey - 5.2);
      ctx.lineTo(cx - sep + 3.2, ey);
      ctx.lineTo(cx - sep - 6.5, ey + 5.2);
      ctx.moveTo(cx + sep + 6.5, ey - 5.2);
      ctx.lineTo(cx + sep - 3.2, ey);
      ctx.lineTo(cx + sep + 6.5, ey + 5.2);
      ctx.stroke();

      ctx.lineWidth = 3.0;
      ctx.strokeStyle = '#070914';
      ctx.stroke();

      // Clenched impact grimace with shaded teeth
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.roundRect(cx - 9.5, cy + 5.5, 19, 8, 3.5);
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (const tx of [-3.8, 0, 3.8]) {
        ctx.moveTo(cx + tx, cy + 5.8);
        ctx.lineTo(cx + tx, cy + 13.2);
      }
      ctx.moveTo(cx - 9, cy + 9.5);
      ctx.lineTo(cx + 9, cy + 9.5);
      ctx.stroke();
      return;
    }

    if (expr === 'dizzy') {
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#070914';
      [-sep, sep].forEach((ox) => {
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(cx + ox, ey, 8.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.lineWidth = 1.9;
        ctx.beginPath();
        for (let a = 0; a < Math.PI * 3.8; a += 0.25) {
          const r = 0.8 + a * 0.54;
          const px = cx + ox + Math.cos(a) * r;
          const py = ey + Math.sin(a) * r;
          if (a === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.lineWidth = 2.5;
      });
      ctx.fillStyle = '#ff6b81';
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(cx - 3.8, cy + 6.8, 7.6, 8.2, 3.8);
      ctx.fill();
      ctx.stroke();
      return;
    }

    if (expr === 'happy') {
      ctx.lineCap = 'round';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#070914';
      [-sep, sep].forEach((ox) => {
        ctx.beginPath();
        ctx.arc(cx + ox, ey + 2, 6.4, Math.PI, Math.PI * 2);
        ctx.stroke();
      });
      ctx.fillStyle = 'rgba(255, 107, 129, 0.50)';
      ctx.beginPath();
      ctx.ellipse(cx - 16.5, cy + 2.8, 4.0, 2.2, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + 16.5, cy + 2.8, 4.0, 2.2, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#b91c1c';
      ctx.beginPath();
      ctx.arc(cx, cy + 5, 8.2, 0, Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.arc(cx, cy + 9.5, 4.4, Math.PI, Math.PI * 2);
      ctx.fill();
      return;
    }

    if (expr === 'wink') {
      ctx.lineCap = 'round';
      ctx.lineWidth = 3.4;
      ctx.strokeStyle = '#070914';
      ctx.beginPath();
      ctx.arc(cx - sep, ey + 2, 6.4, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();

      ctx.fillStyle = '#1e1b4b';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(cx + sep, ey, 7.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffd32a';
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const r = i % 2 === 0 ? 5.4 : 2.1;
        const a = (i * Math.PI) / 4;
        const px = cx + sep + Math.cos(a) * r;
        const py = ey + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();

      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(cx - 6, cy + 8);
      ctx.quadraticCurveTo(cx + 1, cy + 11.8, cx + 8, cy + 5.2);
      ctx.stroke();
      return;
    }

    const fierce = expr === 'fierce';
    switch (style) {
      case 'anime': {
        [-sep, sep].forEach((ox, idx) => {
          // Crisp sclera + upper lash crease
          const sg = ctx.createLinearGradient(0, ey - 8, 0, ey + 8);
          sg.addColorStop(0, '#dbeafe');
          sg.addColorStop(0.28, '#ffffff');
          sg.addColorStop(1, '#f8fafc');
          ctx.fillStyle = sg;
          ctx.strokeStyle = '#070914';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.ellipse(cx + ox, ey, 6.8, 8.2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          // Deep layered sapphire iris
          const ig = ctx.createLinearGradient(0, ey - 6, 0, ey + 6);
          ig.addColorStop(0, '#1d4ed8');
          ig.addColorStop(0.55, '#0284c7');
          ig.addColorStop(1, '#7dd3fc');
          ctx.fillStyle = ig;
          ctx.beginPath();
          ctx.ellipse(cx + ox + 1.1, ey + 0.5, 4.6, 5.8, 0, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#070914';
          ctx.beginPath();
          ctx.arc(cx + ox + 1.3, ey + 0.8, 2.4, 0, Math.PI * 2);
          ctx.fill();

          // Dual specular catchlights + sculpted upper lash bar
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(cx + ox - 1.3, ey - 2.6, 2.2, 0, Math.PI * 2);
          ctx.arc(cx + ox + 2.6, ey + 2.6, 1.1, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = '#070914';
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(cx + ox - 6.8, ey - (idx === 0 ? 6.2 : 7.0));
          ctx.quadraticCurveTo(cx + ox, ey - 9.2, cx + ox + 6.8, ey - (idx === 0 ? 7.0 : 6.2));
          ctx.stroke();
        });
        break;
      }
      case 'western': {
        [-sep * 0.82, sep * 0.82].forEach((ox) => {
          const sg = ctx.createLinearGradient(0, ey - 10, 0, ey + 9);
          sg.addColorStop(0, '#e2e8f0');
          sg.addColorStop(0.25, '#ffffff');
          sg.addColorStop(1, '#f8fafc');
          ctx.fillStyle = sg;
          ctx.strokeStyle = '#070914';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.ellipse(cx + ox, ey - 0.8, 8.0, 9.6, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#070914';
          ctx.beginPath();
          ctx.moveTo(cx + ox + 1.8, ey);
          ctx.arc(cx + ox + 1.8, ey, 4.2, 0.45, Math.PI * 2 - 0.45);
          ctx.closePath();
          ctx.fill();
        });
        break;
      }
      case 'eastern': {
        ctx.lineCap = 'round';
        [-sep, sep].forEach((ox, idx) => {
          // Subtle parchment eye slit + crimson kabuki kumadori accent
          ctx.fillStyle = '#fef9c3';
          ctx.strokeStyle = '#070914';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(cx + ox - 7.8, ey + 1);
          ctx.quadraticCurveTo(cx + ox, ey - 5.2, cx + ox + 7.8, ey + 0.5);
          ctx.quadraticCurveTo(cx + ox, ey + 4.4, cx + ox - 7.8, ey + 1);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#070914';
          ctx.beginPath();
          ctx.arc(cx + ox + 1.0, ey + 0.2, 2.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(cx + ox + 0.2, ey - 0.8, 0.9, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = '#dc2626';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(cx + ox + (idx === 0 ? -7.5 : 7.5), ey - 1.5);
          ctx.lineTo(cx + ox + (idx === 0 ? -11.5 : 11.5), ey - 5.2);
          ctx.stroke();
        });
        break;
      }
      case 'southern': {
        [-sep, sep].forEach((ox, idx) => {
          ctx.fillStyle = '#fffbeb';
          ctx.strokeStyle = '#070914';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(cx + ox, ey, 7.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          const fg = ctx.createRadialGradient(
            cx + ox + 1.4,
            ey,
            1,
            cx + ox + 1.4,
            ey,
            4.8
          );
          fg.addColorStop(0, '#fde047');
          fg.addColorStop(1, '#ea580c');
          ctx.fillStyle = fg;
          ctx.beginPath();
          ctx.arc(cx + ox + 1.4, ey, 4.6, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#070914';
          ctx.beginPath();
          ctx.arc(cx + ox + 1.7, ey, 2.1, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(cx + ox - 1, ey - 2.2, 1.8, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = '#070914';
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(cx + ox - 7, ey - (idx === 0 ? 8.8 : 10.5));
          ctx.lineTo(cx + ox + 7, ey - (idx === 0 ? 10.5 : 8.8));
          ctx.stroke();
        });
        break;
      }
      case 'starry': {
        [-sep, sep].forEach((ox) => {
          ctx.fillStyle = '#1e1b4b';
          ctx.strokeStyle = '#070914';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(cx + ox, ey, 7.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#facc15';
          ctx.beginPath();
          for (let i = 0; i < 8; i++) {
            const r = i % 2 === 0 ? 5.6 : 2.2;
            const a = (i * Math.PI) / 4;
            const px = cx + ox + Math.cos(a) * r;
            const py = ey + Math.sin(a) * r;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(cx + ox - 2.4, ey - 2.6, 1.4, 0, Math.PI * 2);
          ctx.fill();
        });
        break;
      }
      case 'googly': {
        [-sep, sep].forEach((ox, idx) => {
          const rEye = idx === 0 ? 8.4 : 6.8;
          const sg = ctx.createRadialGradient(cx + ox - 2, ey - 2, 1, cx + ox, ey, rEye);
          sg.addColorStop(0, '#ffffff');
          sg.addColorStop(1, '#cbd5e1');
          ctx.fillStyle = sg;
          ctx.strokeStyle = '#070914';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(cx + ox, ey, rEye, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          const px = cx + ox + (idx === 0 ? 2.4 : -2.0);
          const py = ey + (idx === 0 ? 2.0 : -1.8);
          ctx.fillStyle = '#070914';
          ctx.beginPath();
          ctx.arc(px, py, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(px - 1, py - 1, 1.1, 0, Math.PI * 2);
          ctx.fill();
        });
        break;
      }
      case 'cyber': {
        // Armored gunmetal tactical visor housing + dual LED optics!
        const hg = ctx.createLinearGradient(0, ey - 9, 0, ey + 8);
        hg.addColorStop(0, '#475569');
        hg.addColorStop(0.45, '#1e293b');
        hg.addColorStop(1, '#090d16');
        ctx.fillStyle = hg;
        ctx.strokeStyle = '#070914';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.roundRect(cx - 22.5, ey - 8, 45, 15.5, 5.5);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#050811';
        ctx.beginPath();
        ctx.roundRect(cx - 19.5, ey - 5.2, 39, 10, 3.5);
        ctx.fill();

        ctx.fillStyle = fierce ? '#ef4444' : '#00f5d4';
        ctx.fillRect(cx - 16.5, ey - 3.0, 12, 5.5);
        ctx.fillRect(cx + 4.5, ey - 3.0, 12, 5.5);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(cx - 15, ey - 2.0, 6.5, 1.6);
        ctx.fillRect(cx + 6, ey - 2.0, 6.5, 1.6);
        break;
      }
      case 'demon': {
        [-sep, sep].forEach((ox, idx) => {
          const dg = ctx.createLinearGradient(0, ey - 5, 0, ey + 6);
          dg.addColorStop(0, '#ff4d6d');
          dg.addColorStop(1, '#be123c');
          ctx.fillStyle = dg;
          ctx.strokeStyle = '#070914';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(cx + ox - 8.2, ey - (idx === 0 ? 4.2 : -0.8));
          ctx.lineTo(cx + ox + 8.2, ey - (idx === 0 ? -0.8 : 4.2));
          ctx.lineTo(cx + ox + 5.2, ey + 6.0);
          ctx.lineTo(cx + ox - 5.2, ey + 6.0);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#fde047';
          ctx.fillRect(cx + ox - 1.2, ey - 2.2, 2.4, 6.8);
        });
        break;
      }
      case 'pixel_shades': {
        // Anodized matte-black Deal-With-It tactical shades + crisp specular reflection!
        ctx.fillStyle = '#070914';
        ctx.fillRect(cx - 24, ey - 6.5, 48, 3.8);
        ctx.fillRect(cx - 22, ey - 2.8, 18.5, 6.5);
        ctx.fillRect(cx - 19, ey + 3.7, 12.5, 3.0);
        ctx.fillRect(cx + 3.5, ey - 2.8, 18.5, 6.5);
        ctx.fillRect(cx + 6.5, ey + 3.7, 12.5, 3.0);

        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(cx - 22, ey - 2.8, 18.5, 6.5);
        ctx.strokeRect(cx + 3.5, ey - 2.8, 18.5, 6.5);

        ctx.fillStyle = '#ffffff';
        for (const lx of [cx - 18, cx + 7.5]) {
          ctx.fillRect(lx, ey - 1.8, 2.6, 2.6);
          ctx.fillRect(lx + 2.6, ey + 0.8, 2.6, 2.6);
          ctx.fillRect(lx + 5.2, ey - 1.8, 2.2, 2.2);
        }
        break;
      }
      case 'heart_idol': {
        [-sep, sep].forEach((ox) => {
          const hx = cx + ox;
          const hy = ey + 1;
          const hg = ctx.createLinearGradient(hx, hy - 8, hx, hy + 8);
          hg.addColorStop(0, '#ff85a2');
          hg.addColorStop(1, '#e11d48');
          ctx.fillStyle = hg;
          ctx.strokeStyle = '#070914';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(hx, hy - 3.5);
          ctx.bezierCurveTo(hx + 4, hy - 9.2, hx + 10.2, hy - 4.5, hx + 8.2, hy + 1);
          ctx.bezierCurveTo(hx + 6.2, hy + 5.5, hx + 2.5, hy + 7.2, hx, hy + 8.8);
          ctx.bezierCurveTo(hx - 2.5, hy + 7.2, hx - 6.2, hy + 5.5, hx - 8.2, hy + 1);
          ctx.bezierCurveTo(hx - 10.2, hy - 4.5, hx - 4, hy - 9.2, hx, hy - 3.5);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.ellipse(hx - 3.0, hy - 2.5, 2.0, 1.2, -0.4, 0, Math.PI * 2);
          ctx.fill();
        });
        break;
      }
      case 'laser_cyclops': {
        // Brushed titanium monolith cyclops visor + glowing crimson-gold optic rail!
        const vg = ctx.createLinearGradient(0, ey - 8, 0, ey + 8);
        vg.addColorStop(0, '#64748b');
        vg.addColorStop(0.5, '#1e293b');
        vg.addColorStop(1, '#0f172a');
        ctx.fillStyle = vg;
        ctx.strokeStyle = '#070914';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.roundRect(cx - 23, ey - 7.8, 46, 15.2, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#060812';
        ctx.beginPath();
        ctx.roundRect(cx - 19, ey - 4.2, 38, 8.2, 3.5);
        ctx.fill();

        const lg = ctx.createRadialGradient(cx, ey, 1, cx, ey, 14);
        lg.addColorStop(0, '#fef08a');
        lg.addColorStop(0.38, '#ef4444');
        lg.addColorStop(1, 'rgba(239,68,68,0)');
        ctx.fillStyle = lg;
        ctx.fillRect(cx - 17.5, ey - 3.5, 35, 7);

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(cx + (fierce ? 2.2 : 0), ey - 0.2, 3.4, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'sleepy_zen': {
        [-sep, sep].forEach((ox) => {
          ctx.fillStyle = '#fefce8';
          ctx.strokeStyle = '#070914';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(cx + ox, ey + 0.5, 7.0, 0, Math.PI);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#1e293b';
          ctx.beginPath();
          ctx.arc(cx + ox, ey + 2.0, 2.7, 0, Math.PI);
          ctx.fill();

          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(cx + ox - 8.0, ey + 0.5);
          ctx.lineTo(cx + ox + 8.0, ey + 0.5);
          ctx.stroke();
        });
        if (!fierce) {
          ctx.fillStyle = 'rgba(125, 211, 252, 0.62)';
          ctx.strokeStyle = '#070914';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(cx + 15.5, cy + 4.5, 4.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(cx + 14.1, cy + 3.1, 1.2, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      default: {
        drawHyperStylizedEyes(ctx, style, cx, ey, sep, fierce);
        break;
      }
    }

    if (fierce) {
      if (style !== 'cyber' && style !== 'laser_cyclops' && style !== 'mecha_hud') {
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#070914';
        ctx.lineWidth = 3.6;
        ctx.beginPath();
        ctx.moveTo(cx - sep - 7, ey - 10.2);
        ctx.lineTo(cx - sep + 6, ey - 4.8);
        ctx.moveTo(cx + sep + 7, ey - 10.2);
        ctx.lineTo(cx + sep - 6, ey - 4.8);
        ctx.stroke();
      }

      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 2.3;
      ctx.beginPath();
      ctx.roundRect(cx - 7.5, cy + 6.8, 15, 6.6, 3);
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx, cy + 7.2);
      ctx.lineTo(cx, cy + 13.0);
      ctx.stroke();
    } else {
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(cx, cy + 6.8, 5.0, 0.16, Math.PI - 0.16);
      ctx.stroke();
    }
  });

  return key;
}

export function getHandTexture(scene: Phaser.Scene, style: HandStyleId): string {
  const key = `hand_${style}`;
  if (scene.textures.exists(key)) return key;

  const spec = HANDS.find((h) => h.id === style) || HANDS[0];
  makeHDCanvas(scene, key, 36, 36, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;

    if (drawHyperStylizedHand(ctx, style, cx, cy)) {
      return;
    }

    if (style === 'shadow_claw') {
      const g = ctx.createLinearGradient(cx - 10, cy, cx + 14, cy);
      g.addColorStop(0, '#5f27cd');
      g.addColorStop(1, '#c56cf0');
      ctx.fillStyle = g;
      ctx.strokeStyle = '#0b0e1c';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy - 8.5);
      ctx.lineTo(cx + 13, cy - 5.5);
      ctx.lineTo(cx + 5, cy - 1);
      ctx.lineTo(cx + 14, cy + 2);
      ctx.lineTo(cx + 5, cy + 5);
      ctx.lineTo(cx + 11, cy + 8.5);
      ctx.lineTo(cx - 9, cy + 8.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      return;
    }

    if (style === 'mech_fist') {
      ctx.fillStyle = shadeHex(spec.fillColor, 1);
      ctx.strokeStyle = '#0b0e1c';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.roundRect(cx - 10.5, cy - 10.5, 21, 21, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#dff9fb';
      ctx.fillRect(cx - 6.5, cy - 6.5, 11, 3.5);
      ctx.fillStyle = '#1e272e';
      for (const ky of [-6, -1, 4]) {
        ctx.fillRect(cx + 3.5, cy + ky, 4.5, 3.2);
      }
      return;
    }

    if (style === 'crab_pincer') {
      // Snapping armored coral-crimson crustacean pincer!
      const cg = ctx.createLinearGradient(cx - 12, cy - 10, cx + 14, cy + 10);
      cg.addColorStop(0, '#ff6b81');
      cg.addColorStop(0.55, '#ff4757');
      cg.addColorStop(1, '#c23616');
      ctx.fillStyle = cg;
      ctx.strokeStyle = '#0b0e1c';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(cx - 11, cy);
      ctx.bezierCurveTo(cx - 10, cy - 12, cx + 6, cy - 13, cx + 14, cy - 4);
      ctx.lineTo(cx + 3, cy - 1.2);
      ctx.lineTo(cx + 13, cy + 4.5);
      ctx.bezierCurveTo(cx + 5, cy + 12.5, cx - 10, cy + 11, cx - 11, cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffeaa7';
      ctx.beginPath();
      ctx.ellipse(cx - 2, cy - 5.5, 4.2, 1.8, -0.2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    if (style === 'cryo_mitt') {
      // Faceted diamond-ice gauntlet + 3 crystalline knuckle spikes!
      const ig = ctx.createLinearGradient(cx - 10, cy - 10, cx + 12, cy + 10);
      ig.addColorStop(0, '#ffffff');
      ig.addColorStop(0.45, '#74f2ff');
      ig.addColorStop(1, '#0984e3');
      ctx.fillStyle = ig;
      ctx.strokeStyle = '#0b0e1c';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(cx - 11, cy - 7);
      ctx.lineTo(cx + 4, cy - 10);
      ctx.lineTo(cx + 14, cy - 6);
      ctx.lineTo(cx + 9, cy - 1.5);
      ctx.lineTo(cx + 15, cy);
      ctx.lineTo(cx + 9, cy + 2);
      ctx.lineTo(cx + 13, cy + 6.5);
      ctx.lineTo(cx + 3, cy + 10);
      ctx.lineTo(cx - 11, cy + 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      return;
    }

    if (style === 'magma_fist') {
      // Charred volcanic obsidian fist split by incandescent molten veins!
      ctx.fillStyle = '#22283e';
      ctx.strokeStyle = '#0b0e1c';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.roundRect(cx - 11, cy - 10.5, 22, 21, 6);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#ff9f1a';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 8, cy - 4);
      ctx.lineTo(cx, cy - 1);
      ctx.lineTo(cx + 8, cy - 5);
      ctx.moveTo(cx, cy - 1);
      ctx.lineTo(cx + 7, cy + 5);
      ctx.stroke();

      ctx.strokeStyle = '#fff3b0';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      return;
    }

    const grad = ctx.createRadialGradient(cx - 3, cy - 3, 2, cx, cy, 11.5);
    grad.addColorStop(0, shadeHex(spec.fillColor, 1.15, 24));
    grad.addColorStop(1, shadeHex(spec.fillColor, 0.82, 0));
    ctx.fillStyle = grad;
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(cx, cy, 9.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Knuckle creases + stitched wrist band
    ctx.strokeStyle = 'rgba(13,16,32,0.45)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx + 4, cy - 3.5);
    ctx.lineTo(cx + 7.5, cy - 3.5);
    ctx.moveTo(cx + 4.5, cy + 1.5);
    ctx.lineTo(cx + 8, cy + 1.5);
    ctx.stroke();

    ctx.fillStyle = shadeHex(spec.trimColor, 1);
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(cx - 10.5, cy - 6, 5.5, 12, 2);
    ctx.fill();
    ctx.stroke();
  });

  return key;
}

// Derived from the shared hat-canvas contract rather than restated, so the sprite
// origin and the crown contact line the art is drawn against cannot drift apart.
export { HAT_ORIGIN_Y } from './HatGeometryEngine';

/**
 * Draw a baked hat's art into an 84x56 logical hat canvas.
 *
 * Extracted from `getHatTexture` so the baker can run against a validating canvas in
 * Node. It used to be a 900-line inline closure that only ever executed inside a
 * browser, which is why a bad gradient stop or a negative radius could ship: tsc cannot
 * see canvas argument validity, and no test ever ran this code. A hat whose bake throws
 * kills the shop card loop at that hat, leaving the grid with every card before it and
 * none after.
 */
export function drawBakedHatArt(
  ctx: CanvasRenderingContext2D,
  hat: HatId,
  shape: ShapeId | 'boss_octa',
  canvasW: number
): void {
  const cx = canvasW / 2; // 42
  const baseY = 40; // Exact head crown contact line!
  const geom = getShapeCrownGeometry(shape);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#070914';
  ctx.lineWidth = 2.8;

  // Subtle curved drop-shadow right under the hat's seating band so it grounds physically onto any head!
  const drawCrownShadow = (halfW: number, drop = 3.5) => {
    ctx.save();
    ctx.fillStyle = 'rgba(5, 8, 18, 0.30)';
    ctx.beginPath();
    ctx.ellipse(cx, baseY + drop * 0.45, halfW, drop, 0, 0, Math.PI);
    ctx.fill();
    ctx.restore();
  };

  // Shape-conformed crown clip — hat only renders above the wearer's exact crown contour!
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - 44, baseY + 44);
  ctx.lineTo(cx - 44, baseY - 44);
  traceShapeContourSpan(ctx, cx, baseY, 44, geom, 1, 8, true);
  ctx.lineTo(cx + 44, baseY + 44);
  ctx.closePath();
  ctx.clip();

  if (hat === 'none') {
    // Nothing to draw, but the crown clip above was taken unconditionally, so it must be
    // released here too. `getHatTexture` returns null before ever baking `none`, which
    // is why this never showed up in the shop -- and why the save/restore balance test is
    // the only thing that can catch it.
    ctx.restore();
    return;
  }
  if (hat === 'crown') {
    drawCrownShadow(22, 3.8);
    // ---- IMPERIAL SOVEREIGN -------------------------------------------------
    // Crimson velvet dome, five gold spires each capped with an orb finial, and an
    // ermine brow band. The old crown was five flat triangles over a plain band, which
    // read as a paper prop; orb finials and the ermine spots are what make it read as
    // regalia rather than as a headband with spikes.
    const vg = ctx.createRadialGradient(cx - 4, baseY - 14, 2, cx, baseY - 8, 20);
    vg.addColorStop(0, '#ef4444');
    vg.addColorStop(0.55, '#b91c1c');
    vg.addColorStop(1, '#7f1d1d');
    ctx.fillStyle = vg;
    ctx.beginPath();
    ctx.moveTo(cx - 17, baseY - 4);
    ctx.quadraticCurveTo(cx - 15, baseY - 21, cx, baseY - 22);
    ctx.quadraticCurveTo(cx + 15, baseY - 21, cx + 17, baseY - 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Five spires, tallest at centre, each an inked tapered blade.
    const spires: { dx: number; h: number; w: number }[] = [
      { dx: -16, h: 15, w: 4.4 },
      { dx: -8, h: 21, w: 4.8 },
      { dx: 0, h: 26, w: 5.2 },
      { dx: 8, h: 21, w: 4.8 },
      { dx: 16, h: 15, w: 4.4 },
    ];
    for (const sp of spires) {
      const sg = ctx.createLinearGradient(cx + sp.dx - sp.w, 0, cx + sp.dx + sp.w, 0);
      sg.addColorStop(0, '#fde68a');
      sg.addColorStop(0.45, '#f59e0b');
      sg.addColorStop(1, '#92400e');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.moveTo(cx + sp.dx - sp.w, baseY - 6);
      ctx.quadraticCurveTo(cx + sp.dx - sp.w * 0.55, baseY - 6 - sp.h * 0.7, cx + sp.dx, baseY - 6 - sp.h);
      ctx.quadraticCurveTo(cx + sp.dx + sp.w * 0.55, baseY - 6 - sp.h * 0.7, cx + sp.dx + sp.w, baseY - 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Orb finial capping the spire: a lit sphere, not a flat dot.
      const oy = baseY - 7 - sp.h;
      const og = ctx.createRadialGradient(cx + sp.dx - 1, oy - 1, 0.4, cx + sp.dx, oy, 3.1);
      og.addColorStop(0, '#fffbeb');
      og.addColorStop(0.5, '#fbbf24');
      og.addColorStop(1, '#92400e');
      ctx.fillStyle = og;
      ctx.beginPath();
      ctx.arc(cx + sp.dx, oy, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Ermine brow band: ivory field with the black teardrop spots that define ermine.
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(cx - 21, baseY - 5);
    ctx.quadraticCurveTo(cx, baseY - 9, cx + 21, baseY - 5);
    ctx.lineTo(cx + 20, baseY + 3);
    ctx.quadraticCurveTo(cx, baseY - 0.5, cx - 20, baseY + 3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    for (let i = -2; i <= 2; i++) {
      const sx = cx + i * 8.4;
      ctx.beginPath();
      ctx.moveTo(sx, baseY - 3.4);
      ctx.quadraticCurveTo(sx + 1.5, baseY - 1.4, sx, baseY + 0.6);
      ctx.quadraticCurveTo(sx - 1.5, baseY - 1.4, sx, baseY - 3.4);
      ctx.closePath();
      ctx.fill();
    }

    // Centre imperial sapphire in a gold bezel.
    const bg = ctx.createRadialGradient(cx - 1, baseY - 4, 0.5, cx, baseY - 2.5, 4.4);
    bg.addColorStop(0, '#bfdbfe');
    bg.addColorStop(0.5, '#2563eb');
    bg.addColorStop(1, '#1e3a8a');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(cx, baseY - 2.5, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;

    drawShapeCrestEmblem(ctx, shape, cx, baseY - 9.5, 3.0, '#fef08a', INK);
    ctx.restore();
    drawShapeMatchedSeatCollar(ctx, cx, baseY, 21, geom, '#f59e0b', INK);
  } else if (hat === 'headband') {
    drawCrownShadow(25, 3.4);
    // ---- RONIN HACHIMAKI ----------------------------------------------------
    // Woven crimson band with a side knot and a round forehead medallion. The old art
    // was a band with two loose strips and a rectangular steel plate, which read as a
    // strap with a buckle; the knot and the round medallion are what make it read as a
    // tied hachimaki.
    const clothG = ctx.createLinearGradient(0, baseY - 7, 0, baseY + 6);
    clothG.addColorStop(0, '#fb7185');
    clothG.addColorStop(0.45, '#e11d48');
    clothG.addColorStop(1, '#881337');
    ctx.fillStyle = clothG;

    // Twin wind-whipped tails with V-notched ends, coming out of the side knot.
    for (const tail of [
      { y0: -2, y1: -7, y2: -1, y3: 3, notch: -4.5 },
      { y0: 1, y1: 9, y2: 12, y3: 5, notch: 8.5 },
    ]) {
      ctx.beginPath();
      ctx.moveTo(cx - 21, baseY + tail.y0);
      ctx.quadraticCurveTo(cx - 33, baseY + tail.notch, cx - 40, baseY + tail.y1);
      ctx.lineTo(cx - 37.5, baseY + (tail.y1 + tail.y2) / 2);
      ctx.lineTo(cx - 36, baseY + tail.y2);
      ctx.quadraticCurveTo(cx - 29, baseY + (tail.y2 + tail.y3) / 2, cx - 21, baseY + tail.y3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Contoured wrap-around band gripping down at the temples.
    ctx.fillStyle = clothG;
    ctx.beginPath();
    ctx.moveTo(cx - 26, baseY + 5);
    ctx.quadraticCurveTo(cx - 26, baseY - 5, cx, baseY - 6.5);
    ctx.quadraticCurveTo(cx + 26, baseY - 5, cx + 26, baseY + 5);
    ctx.lineTo(cx + 24, baseY + 8.5);
    ctx.quadraticCurveTo(cx, baseY + 2.5, cx - 24, baseY + 8.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Ivory woven weft ticks plus a single warp line: cloth, not painted metal.
    ctx.save();
    ctx.strokeStyle = 'rgba(255,247,237,0.5)';
    ctx.lineWidth = 1.05;
    for (let i = -5; i <= 5; i++) {
      const wx = cx + i * 4.6;
      ctx.beginPath();
      ctx.moveTo(wx - 1.6, baseY + 4.4);
      ctx.lineTo(wx + 1.6, baseY - 4.2);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,247,237,0.72)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - 24, baseY + 1.6);
    ctx.quadraticCurveTo(cx, baseY - 4.4, cx + 24, baseY + 1.6);
    ctx.stroke();
    ctx.restore();

    // Side knot the tails emerge from, with two wrap turns over it.
    const knotG = ctx.createRadialGradient(cx - 22, baseY - 1, 1, cx - 22, baseY + 1, 7.5);
    knotG.addColorStop(0, '#fb7185');
    knotG.addColorStop(0.55, '#e11d48');
    knotG.addColorStop(1, '#881337');
    ctx.fillStyle = knotG;
    ctx.beginPath();
    ctx.ellipse(cx - 22.5, baseY + 0.5, 5.4, 4.6, -0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.save();
    ctx.strokeStyle = 'rgba(7,9,20,0.6)';
    ctx.lineWidth = 1;
    for (const dy of [-1.6, 1.2]) {
      ctx.beginPath();
      ctx.moveTo(cx - 26.4, baseY + dy);
      ctx.quadraticCurveTo(cx - 22.5, baseY + dy - 2.2, cx - 18.6, baseY + dy);
      ctx.stroke();
    }
    ctx.restore();

    // Round gold-rimmed forehead medallion with an ivory rising-sun disc. The old
    // rectangular plate with four corner rivets read as armour bolted to cloth.
    const mg = ctx.createRadialGradient(cx - 1.4, baseY - 2.4, 0.6, cx, baseY - 1, 6.2);
    mg.addColorStop(0, '#fef9c3');
    mg.addColorStop(0.55, '#f59e0b');
    mg.addColorStop(1, '#92400e');
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.arc(cx, baseY - 1, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff7ed';
    ctx.beginPath();
    ctx.arc(cx, baseY - 1, 3.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e11d48';
    ctx.lineWidth = 1.1;
    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * 1.2, baseY - 1 + Math.sin(ang) * 1.2);
      ctx.lineTo(cx + Math.cos(ang) * 2.8, baseY - 1 + Math.sin(ang) * 2.8);
      ctx.stroke();
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    ctx.restore();
    drawShapeMatchedSeatCollar(ctx, cx, baseY, 25, geom, '#e11d48', INK);
  } else if (hat === 'straw_hat') {
    drawCrownShadow(26, 4.2);
    // Dark underside shade of curved wide bamboo-straw brim
    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    ctx.ellipse(cx, baseY + 0.5, 35, 6.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Woven golden straw dome
    const sg = ctx.createLinearGradient(0, baseY - 24, 0, baseY);
    sg.addColorStop(0, '#fef08a');
    sg.addColorStop(0.55, '#eab308');
    sg.addColorStop(1, '#a16207');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(cx, baseY - 2, 19.5, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Subtle woven straw cross-ribbing
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, baseY - 2, 18.5, Math.PI, Math.PI * 2);
    ctx.clip();
    ctx.strokeStyle = 'rgba(120, 53, 15, 0.35)';
    ctx.lineWidth = 1.2;
    for (let ox = -16; ox <= 16; ox += 5.5) {
      ctx.beginPath();
      ctx.moveTo(cx + ox, baseY - 22);
      ctx.quadraticCurveTo(cx + ox * 1.15, baseY - 10, cx + ox * 1.25, baseY);
      ctx.stroke();
    }
    ctx.restore();

    // Crimson silk ribbon band
    const rg = ctx.createLinearGradient(0, baseY - 9, 0, baseY - 2);
    rg.addColorStop(0, '#f43f5e');
    rg.addColorStop(1, '#9f1239');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.roundRect(cx - 19, baseY - 8.5, 38, 6.2, 2);
    ctx.fill();
    ctx.stroke();

    // Top woven golden brim curving gracefully down at tips
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.moveTo(cx - 35.5, baseY + 1.5);
    ctx.quadraticCurveTo(cx, baseY - 5.5, cx + 35.5, baseY + 1.5);
    ctx.quadraticCurveTo(cx, baseY + 4.8, cx - 35.5, baseY + 1.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    drawShapeCrestEmblem(ctx, shape, cx, baseY - 2, 3.0, '#eab308', INK);
  ctx.restore();
    drawShapeMatchedSeatCollar(ctx, cx, baseY, 35, geom, '#a16207', INK);
  } else if (hat === 'halo') {
    // Subtle forged-gold brow circlet gripping the crown + radiant levitating celestial ring above!
    const bg = ctx.createLinearGradient(cx - 16, 0, cx + 16, 0);
    bg.addColorStop(0, '#b45309');
    bg.addColorStop(0.5, '#fef08a');
    bg.addColorStop(1, '#b45309');
    ctx.fillStyle = bg;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx - 16, baseY + 2);
    ctx.quadraticCurveTo(cx, baseY - 2.5, cx + 16, baseY + 2);
    ctx.lineTo(cx + 15, baseY + 5);
    ctx.quadraticCurveTo(cx, baseY + 0.8, cx - 15, baseY + 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(cx, baseY - 2.5);
    ctx.lineTo(cx + 3, baseY + 1);
    ctx.lineTo(cx, baseY + 4.5);
    ctx.lineTo(cx - 3, baseY + 1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Outer golden aura + solid beveled ring floating at baseY - 16
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.34)';
    ctx.lineWidth = 9.5;
    ctx.beginPath();
    ctx.ellipse(cx, baseY - 16, 23, 7.2, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 6.8;
    ctx.beginPath();
    ctx.ellipse(cx, baseY - 16, 23, 7.2, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 3.8;
    ctx.beginPath();
    ctx.ellipse(cx, baseY - 16, 23, 7.2, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(cx, baseY - 16.8, 22.5, 6.6, 0, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
    drawShapeCrestEmblem(ctx, shape, cx, baseY - 16, 2.8, '#fef08a', INK);
  ctx.restore();
    drawShapeMatchedSeatCollar(ctx, cx, baseY, 23, geom, '#b45309', INK);
  } else if (hat === 'viking') {
    drawCrownShadow(23, 3.8);
    // Curved ivory-to-charcoal bull horns with horn rings
    [-1, 1].forEach((dir) => {
      const hornG = ctx.createLinearGradient(cx + dir * 14, baseY - 8, cx + dir * 34, baseY - 28);
      hornG.addColorStop(0, '#e2e8f0');
      hornG.addColorStop(0.65, '#fef9c3');
      hornG.addColorStop(1, '#475569');
      ctx.fillStyle = hornG;
      ctx.beginPath();
      ctx.moveTo(cx + dir * 16, baseY - 3);
      ctx.quadraticCurveTo(cx + dir * 35, baseY - 5, cx + dir * 33, baseY - 27);
      ctx.quadraticCurveTo(cx + dir * 25, baseY - 13, cx + dir * 14, baseY - 12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });

    // Forged steel spangenhelm dome + central crest ridge
    const hg = ctx.createLinearGradient(0, baseY - 22, 0, baseY + 2);
    hg.addColorStop(0, '#cbd5e1');
    hg.addColorStop(0.5, '#64748b');
    hg.addColorStop(1, '#1e293b');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(cx, baseY, 20.5, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Brass central spangen band + curved riveted brow rim + short nasal guard!
    const brassG = ctx.createLinearGradient(cx - 22, 0, cx + 22, 0);
    brassG.addColorStop(0, '#92400e');
    brassG.addColorStop(0.5, '#facc15');
    brassG.addColorStop(1, '#92400e');
    ctx.fillStyle = brassG;
    ctx.fillRect(cx - 2.6, baseY - 20.5, 5.2, 19);
    ctx.strokeRect(cx - 2.6, baseY - 20.5, 5.2, 19);

    ctx.beginPath();
    ctx.moveTo(cx - 22.5, baseY + 2.5);
    ctx.quadraticCurveTo(cx, baseY - 2.2, cx + 22.5, baseY + 2.5);
    ctx.lineTo(cx + 21.5, baseY - 2.8);
    ctx.quadraticCurveTo(cx, baseY - 6.8, cx - 21.5, baseY - 2.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Short nasal bridge bar
    ctx.fillRect(cx - 2.4, baseY - 1, 4.8, 6.2);
    ctx.strokeRect(cx - 2.4, baseY - 1, 4.8, 6.2);
    drawShapeCrestEmblem(ctx, shape, cx, baseY - 6, 2.8, '#facc15', INK);
  ctx.restore();
    drawShapeMatchedSeatCollar(ctx, cx, baseY, 23, geom, '#64748b', INK);
  } else if (hat === 'samurai_kabuto') {
    drawCrownShadow(24, 4.0);
    // Flared crimson-laced shikoro neck/temple guards wrapping down around sides (y = 32..48)!
    [-1, 1].forEach((dir) => {
      const sg = ctx.createLinearGradient(0, baseY - 8, 0, baseY + 8);
      sg.addColorStop(0, '#dc2626');
      sg.addColorStop(1, '#7f1d1d');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.moveTo(cx + dir * 16, baseY - 9);
      ctx.lineTo(cx + dir * 32, baseY + 4);
      ctx.lineTo(cx + dir * 28, baseY + 8.5);
      ctx.lineTo(cx + dir * 17, baseY + 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });

    // Lacquered obsidian iron suji-kabuto bowl + fukigaeshi brow peak
    const kg = ctx.createLinearGradient(0, baseY - 22, 0, baseY + 2);
    kg.addColorStop(0, '#475569');
    kg.addColorStop(0.45, '#1e293b');
    kg.addColorStop(1, '#090d16');
    ctx.fillStyle = kg;
    ctx.beginPath();
    ctx.arc(cx, baseY, 20.5, Math.PI, Math.PI * 2);
    ctx.quadraticCurveTo(cx, baseY + 3.5, cx - 20.5, baseY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Gilded brass kuwagata crescent horns Maedate crest + crimson sun jewel
    const goldG = ctx.createLinearGradient(0, baseY - 34, 0, baseY - 8);
    goldG.addColorStop(0, '#fef08a');
    goldG.addColorStop(0.55, '#eab308');
    goldG.addColorStop(1, '#a16207');
    ctx.fillStyle = goldG;
    ctx.beginPath();
    ctx.moveTo(cx, baseY - 9);
    ctx.quadraticCurveTo(cx - 20, baseY - 12, cx - 25, baseY - 32);
    ctx.quadraticCurveTo(cx - 12, baseY - 18, cx, baseY - 16);
    ctx.quadraticCurveTo(cx + 12, baseY - 18, cx + 25, baseY - 32);
    ctx.quadraticCurveTo(cx + 20, baseY - 12, cx, baseY - 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(cx, baseY - 12, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    drawShapeCrestEmblem(ctx, shape, cx, baseY - 12, 3.0, '#fef08a', INK);
  ctx.restore();
    drawShapeMatchedSeatCollar(ctx, cx, baseY, 24, geom, '#1e293b', INK);
  } else if (hat === 'wizard_hat') {
    drawCrownShadow(26, 4.2);
    // Dark underside of curved sorcerer brim
    ctx.fillStyle = '#1e1b4b';
    ctx.beginPath();
    ctx.ellipse(cx, baseY + 0.5, 32, 6.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Curved astral indigo velvet cone + creased wizard tip
    const wg = ctx.createLinearGradient(cx - 18, baseY - 34, cx + 18, baseY);
    wg.addColorStop(0, '#818cf8');
    wg.addColorStop(0.5, '#4f46e5');
    wg.addColorStop(1, '#1e1b4b');
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.moveTo(cx - 20, baseY - 1);
    ctx.quadraticCurveTo(cx - 9, baseY - 24, cx + 17, baseY - 34);
    ctx.quadraticCurveTo(cx + 7, baseY - 19, cx + 20, baseY - 1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Embroidered golden star + leather & brass buckle sash
    ctx.fillStyle = '#78350f';
    ctx.fillRect(cx - 18.5, baseY - 7.5, 37, 5.5);
    ctx.strokeRect(cx - 18.5, baseY - 7.5, 37, 5.5);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(cx - 4.5, baseY - 8.5, 9, 7.5);
    ctx.strokeRect(cx - 4.5, baseY - 8.5, 9, 7.5);
    ctx.fillStyle = '#1e1b4b';
    ctx.fillRect(cx - 2, baseY - 6.2, 4, 3);

    // Swept top velvet brim hugging the brow
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.moveTo(cx - 33, baseY + 1.5);
    ctx.quadraticCurveTo(cx, baseY - 5.2, cx + 33, baseY + 1.5);
    ctx.quadraticCurveTo(cx, baseY + 4.5, cx - 33, baseY + 1.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    drawShapeCrestEmblem(ctx, shape, cx, baseY - 6.5, 3.0, '#facc15', INK);
  ctx.restore();
    drawShapeMatchedSeatCollar(ctx, cx, baseY, 32, geom, '#4f46e5', INK);
  } else if (hat === 'cyber_headphones') {
    // Contoured carbon-fiber padded headband (arches over crown y=40 and clamps temples down to y=50!)
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 8.4;
    ctx.beginPath();
    ctx.arc(cx, baseY + 4, 25.5, Math.PI * 1.04, Math.PI * 1.96);
    ctx.stroke();

    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 4.8;
    ctx.beginPath();
    ctx.arc(cx, baseY + 4, 25.5, Math.PI * 1.04, Math.PI * 1.96);
    ctx.stroke();

    // Glowing neon cyan headband accent strip
    ctx.strokeStyle = '#00f5d4';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(cx, baseY + 4, 25.5, Math.PI * 1.18, Math.PI * 1.82);
    ctx.stroke();

    // Articulated side yokes + angled cushioned DJ earcups hugging left/right sides of the head!
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.4;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(cx + side * 26.5, baseY + 5);
      ctx.rotate(side * -0.10);
      // Soft inner memory-foam cushion
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.roundRect(-side * 2 - 4, -8.5, 8, 17, 3.5);
      ctx.fill();
      ctx.stroke();
      // Anodized outer shell
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.roundRect(-5, -9.5, 10, 19, 4.5);
      ctx.fill();
      ctx.stroke();
      // Neon magenta LED equalizer bar
      ctx.fillStyle = '#ff2a85';
      ctx.beginPath();
      ctx.roundRect(-2, -5.5, 4, 11, 1.8);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    drawShapeMatchedSeatCollar(ctx, cx, baseY, 22, geom, '#22d3ee', INK);
  } else if (hat === 'astronaut_helm') {
    drawCrownShadow(23, 3.8);
    // Twin telemetry antennae with cyan beacon tips
    ctx.lineWidth = 2.4;
    for (const side of [-1, 1]) {
      ctx.strokeStyle = '#070914';
      ctx.beginPath();
      ctx.moveTo(cx + side * 19, baseY - 12);
      ctx.lineTo(cx + side * 24, baseY - 26);
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(cx + side * 24, baseY - 26, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Glossy NASA composite EVA helmet dome + anodized aluminum brow collar
    const shellG = ctx.createLinearGradient(0, baseY - 24, 0, baseY + 4);
    shellG.addColorStop(0, '#ffffff');
    shellG.addColorStop(0.65, '#e2e8f0');
    shellG.addColorStop(1, '#94a3b8');
    ctx.fillStyle = shellG;
    ctx.beginPath();
    ctx.arc(cx, baseY, 21.5, Math.PI, Math.PI * 2);
    ctx.lineTo(cx + 21.5, baseY + 3.5);
    ctx.quadraticCurveTo(cx, baseY - 0.5, cx - 21.5, baseY + 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Gold-iridescent curved solar visor shield
    const vg = ctx.createLinearGradient(cx - 15, baseY - 17, cx + 15, baseY - 2);
    vg.addColorStop(0, '#fef9c3');
    vg.addColorStop(0.45, '#f59e0b');
    vg.addColorStop(1, '#9a3412');
    ctx.fillStyle = vg;
    ctx.beginPath();
    ctx.roundRect(cx - 15.5, baseY - 15.5, 31, 12, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.beginPath();
    ctx.ellipse(cx - 6, baseY - 11.5, 5.5, 1.8, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    drawShapeMatchedSeatCollar(ctx, cx, baseY, 22, geom, '#cbd5e1', INK);
  } else if (hat === 'chef_toque') {
    drawCrownShadow(19, 3.4);
    // ---- IRON SOUS TOQUE ----------------------------------------------------
    // The hat is named for iron, so it is steel: five hammered pleat lobes over a brow
    // plate with a dark vision slit. The old art was white cotton with a crimson
    // sweatband, which contradicted the name and matched nothing else in the row.
    const STEEL_HI = '#f8fafc';
    const STEEL_MID = '#cbd5e1';
    const STEEL_LO = '#64748b';
    const STEEL_DEEP = '#334155';
    const lobes: { dx: number; h: number; w: number }[] = [
      { dx: -13, h: 17, w: 7.5 },
      { dx: -6.5, h: 22, w: 8 },
      { dx: 0, h: 25, w: 8.4 },
      { dx: 6.5, h: 22, w: 8 },
      { dx: 13, h: 17, w: 7.5 },
    ];
    for (const lb of lobes) {
      const lg = ctx.createLinearGradient(cx + lb.dx - lb.w, 0, cx + lb.dx + lb.w, 0);
      lg.addColorStop(0, STEEL_HI);
      lg.addColorStop(0.4, STEEL_MID);
      lg.addColorStop(0.8, STEEL_LO);
      lg.addColorStop(1, STEEL_DEEP);
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(cx + lb.dx - lb.w, baseY - 4);
      ctx.quadraticCurveTo(cx + lb.dx - lb.w * 0.9, baseY - 4 - lb.h, cx + lb.dx, baseY - 4 - lb.h);
      ctx.quadraticCurveTo(cx + lb.dx + lb.w * 0.9, baseY - 4 - lb.h, cx + lb.dx + lb.w, baseY - 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Warm rim on the lit side, cool rim on the shade side: edge separation so
      // adjacent steel lobes do not merge into one grey mass.
      ctx.save();
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = 'rgba(252,217,168,0.75)';
      ctx.beginPath();
      ctx.moveTo(cx + lb.dx - lb.w + 1, baseY - 5);
      ctx.quadraticCurveTo(cx + lb.dx - lb.w * 0.8, baseY - 4 - lb.h + 1.5, cx + lb.dx - 1, baseY - 3.5 - lb.h);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(191,219,254,0.6)';
      ctx.beginPath();
      ctx.moveTo(cx + lb.dx + lb.w - 1, baseY - 5);
      ctx.quadraticCurveTo(cx + lb.dx + lb.w * 0.8, baseY - 4 - lb.h + 1.5, cx + lb.dx + 1, baseY - 3.5 - lb.h);
      ctx.stroke();
      ctx.restore();
    }
    // Hammered pleat seams between lobes.
    ctx.save();
    ctx.strokeStyle = 'rgba(51,65,85,0.7)';
    ctx.lineWidth = 1.2;
    for (const sx of [-9.8, -3.3, 3.3, 9.8]) {
      ctx.beginPath();
      ctx.moveTo(cx + sx, baseY - 5);
      ctx.quadraticCurveTo(cx + sx * 1.15, baseY - 14, cx + sx * 1.05, baseY - 21);
      ctx.stroke();
    }
    ctx.restore();
    // Brow plate with a dark vision slit and two glint pixels, plus a rivet row.
    const pg = ctx.createLinearGradient(0, baseY - 6, 0, baseY + 6);
    pg.addColorStop(0, STEEL_MID);
    pg.addColorStop(0.5, STEEL_LO);
    pg.addColorStop(1, STEEL_DEEP);
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.moveTo(cx - 19, baseY - 5);
    ctx.quadraticCurveTo(cx, baseY - 8, cx + 19, baseY - 5);
    ctx.lineTo(cx + 18, baseY + 4);
    ctx.quadraticCurveTo(cx, baseY + 7, cx - 18, baseY + 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0b1020';
    ctx.fillRect(cx - 13, baseY - 1.6, 26, 2.6);
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(cx - 11, baseY - 1.2, 3, 1);
    ctx.fillRect(cx + 6, baseY - 1.2, 3, 1);
    ctx.fillStyle = STEEL_HI;
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath();
      ctx.arc(cx + i * 5.4, baseY + 2.6, 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    drawShapeMatchedSeatCollar(ctx, cx, baseY, 19, geom, '#cbd5e1', INK);
  } else if (hat === 'jester_cap') {
    drawCrownShadow(21, 3.6);
    // ---- HARLEQUIN BELLS ----------------------------------------------------
    // Twin-horned court hood with harlequin diamond motley down each horn and a brass
    // bell at every tip. The old horns were two flat gradients, so the motley and the
    // bells' rim gradient and mouth slit are what make it read as a jester's hood.
    const drawHorn = (dir: -1 | 1, topCol: string, botCol: string) => {
      const lg = ctx.createLinearGradient(cx, baseY - 26, cx + dir * 30, baseY);
      lg.addColorStop(0, topCol);
      lg.addColorStop(1, botCol);
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(cx + dir * 4, baseY - 8);
      ctx.quadraticCurveTo(cx + dir * 16, baseY - 26, cx + dir * 27, baseY - 18);
      ctx.quadraticCurveTo(cx + dir * 30, baseY - 10, cx + dir * 26, baseY - 4);
      ctx.quadraticCurveTo(cx + dir * 16, baseY - 8, cx + dir * 10, baseY - 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Harlequin diamonds along the horn's spine.
      ctx.save();
      ctx.fillStyle = 'rgba(250,204,21,0.9)';
      for (let t = 0.18; t < 0.92; t += 0.24) {
        const dx = cx + dir * (4 + t * 22);
        const dy = baseY - 8 - Math.sin(t * Math.PI) * 13;
        ctx.beginPath();
        ctx.moveTo(dx, dy - 2.6);
        ctx.lineTo(dx + 2.1, dy);
        ctx.lineTo(dx, dy + 2.6);
        ctx.lineTo(dx - 2.1, dy);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      // Brass bell: rim gradient, mouth slit, one white catch-light.
      const bx = cx + dir * 27.5;
      const by = baseY - 16.5;
      const bg = ctx.createRadialGradient(bx - 1, by - 1.4, 0.5, bx, by, 4.4);
      bg.addColorStop(0, '#fef3c7');
      bg.addColorStop(0.5, '#f59e0b');
      bg.addColorStop(1, '#78350f');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(bx, by, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(bx - 2.2, by + 1.6);
      ctx.quadraticCurveTo(bx, by + 2.6, bx + 2.2, by + 1.6);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(bx, by + 2.2);
      ctx.lineTo(bx, by + 3.4);
      ctx.stroke();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.8;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(bx - 1.3, by - 1.5, 0.8, 0, Math.PI * 2);
      ctx.fill();
    };
    drawHorn(-1, '#e11d48', '#881337');
    drawHorn(1, '#7c3aed', '#4c1d95');
    // Scalloped brow edge over a gold band.
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(cx - 21, baseY - 4);
    ctx.quadraticCurveTo(cx, baseY - 8, cx + 21, baseY - 4);
    ctx.lineTo(cx + 20, baseY + 3);
    ctx.quadraticCurveTo(cx, baseY - 0.5, cx - 20, baseY + 3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e11d48';
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath();
      ctx.arc(cx + i * 6, baseY + 2.4, 2.4, 0, Math.PI);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    drawShapeMatchedSeatCollar(ctx, cx, baseY, 21, geom, '#facc15', INK);
  } else {
    drawHyperStylizedHat(ctx, hat, cx, baseY, drawCrownShadow, shape);
    // Release the crown clip taken at the top of this function. The eleven baked
    // branches each end with their own restore; the fall-through path clips inside
    // `drawHyperStylizedHat` and restores only THAT, so without this the outer clip
    // stays on the stack and the shading pass below composites inside a stale clip.
    ctx.restore();
  }

  // ------------------------------------------------------------------
  // Registry-wide shading: one call, all 30 hats.
  //
  // Placed after the whole chain and after every branch has released the crown clip,
  // so all 30 hats are shaded in the same canvas state. Before this there were 12
  // hats shaded inside this clip and 18 inside `drawHyperStylizedHat`'s own clip,
  // each with hand-picked gradient stops -- which is why the dark mythic hats
  // vanished into the card background while the bright ones popped.
  //
  // `source-atop` means the bevel only paints where hat pixels already exist, so
  // releasing the clip first does not let it spill onto the head or the card.
  // ------------------------------------------------------------------
  applyHatShading(ctx, getHatSpec(hat), shape, cx, baseY);
}

export function getHatTexture(scene: Phaser.Scene, hat: HatId, shape: ShapeId | 'boss_octa' = 'square'): string | null {
  if (hat === 'none') return null;
  const key = `hat_px_${hat}_${shape}`;
  if (scene.textures.exists(key)) return key;

  // Standardized 84x56 logical (168x112 QHD) canvas with Curved Crown Contact Line at y = 40!
  // Everything above y = 40 rises above the crown; y = 40..50 hugs/grips the temples & brow!
  makeHDCanvas(scene, key, 84, 56, (ctx, w) => {
    drawBakedHatArt(ctx, hat, shape, w);
  });

  return key;
}

function buildIntricateWeapons(scene: Phaser.Scene): void {
  const ink = '#070914';

  const makeMetalCyl = (
    ctx: CanvasRenderingContext2D,
    y0: number,
    y1: number,
    topHex: string,
    hiHex: string,
    midHex: string,
    botHex: string
  ) => {
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, topHex);
    g.addColorStop(0.28, hiHex);
    g.addColorStop(0.65, midHex);
    g.addColorStop(1, botHex);
    return g;
  };

  const makeWalnut = (
    ctx: CanvasRenderingContext2D,
    x0: number,
    y0: number,
    x1: number,
    y1: number
  ) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, '#9c5a2d');
    g.addColorStop(0.45, '#6e3b1b');
    g.addColorStop(1, '#3b1d0b');
    return g;
  };

  // 1. REALISTIC FORGED IRONWOOD & ENGRAVED BRASS BO-STAFF (weapon_staff)
  makeHDCanvas(scene, 'weapon_staff', 116, 32, (ctx) => {
    const cy = 16;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#c23616';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(11, cy + 2);
    ctx.quadraticCurveTo(3, cy + 8, 5, cy + 13);
    ctx.moveTo(11, cy + 2);
    ctx.quadraticCurveTo(6, cy + 10, 9, cy + 14);
    ctx.stroke();

    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.8;
    ctx.fillStyle = makeMetalCyl(ctx, cy - 5, cy + 5, '#5c1f1c', '#a8382f', '#6b1d1a', '#2c0a09');
    ctx.beginPath();
    ctx.roundRect(12, cy - 4.5, 92, 9, 4);
    ctx.fill();
    ctx.stroke();

    // Diamond-laced leather grip wrap
    ctx.fillStyle = '#1e242b';
    ctx.fillRect(46, cy - 5, 24, 10);
    ctx.strokeRect(46, cy - 5, 24, 10);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.3;
    for (let gx = 48; gx < 68; gx += 5) {
      ctx.beginPath();
      ctx.moveTo(gx, cy - 4);
      ctx.lineTo(gx + 4, cy + 4);
      ctx.moveTo(gx + 4, cy - 4);
      ctx.lineTo(gx, cy + 4);
      ctx.stroke();
    }

    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.6;
    const brass = makeMetalCyl(ctx, cy - 7, cy + 7, '#a87c28', '#fff2a6', '#d4a024', '#6e4e10');
    for (const [fx, fw] of [
      [10, 20],
      [86, 22],
    ]) {
      ctx.fillStyle = brass;
      ctx.beginPath();
      ctx.roundRect(fx, cy - 6, fw, 12, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#7f5812';
      ctx.fillRect(fx + 5, cy - 5.5, 2.2, 11);
      ctx.fillRect(fx + fw - 7, cy - 5.5, 2.2, 11);
    }
    ctx.fillStyle = brass;
    ctx.fillRect(55, cy - 6, 6, 12);
    ctx.strokeRect(55, cy - 6, 6, 12);
    ctx.fillStyle = '#2ed573';
    ctx.beginPath();
    ctx.arc(58, cy, 2.6, 0, Math.PI * 2);
    ctx.fill();
  });

  // 2. REALISTIC TURBOFAN-PROPELLED STEINWAY CONCERT GRAND PIANO (weapon_piano)
  makeHDCanvas(scene, 'weapon_piano', 92, 58, (ctx) => {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.8;

    const temper = ctx.createLinearGradient(6, 0, 20, 0);
    temper.addColorStop(0, '#00d8ff');
    temper.addColorStop(0.35, '#5f27cd');
    temper.addColorStop(0.7, '#c89b3c');
    temper.addColorStop(1, '#4b5563');
    ctx.fillStyle = temper;
    ctx.beginPath();
    ctx.moveTo(6, 25);
    ctx.lineTo(19, 27);
    ctx.lineTo(19, 41);
    ctx.lineTo(6, 43);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ff9f43';
    ctx.fillRect(2, 29, 5, 10);

    ctx.fillStyle = '#181c24';
    ctx.beginPath();
    ctx.moveTo(20, 28);
    ctx.lineTo(62, 6);
    ctx.lineTo(72, 11);
    ctx.lineTo(26, 31);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#d4af37';
    ctx.beginPath();
    ctx.moveTo(24, 29);
    ctx.lineTo(60, 13);
    ctx.lineTo(68, 28);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#8c5319';
    ctx.lineWidth = 1.6;
    for (let sx = 32; sx <= 58; sx += 6) {
      ctx.beginPath();
      ctx.moveTo(sx, 17);
      ctx.lineTo(sx + 5, 28);
      ctx.stroke();
    }

    ctx.strokeStyle = ink;
    ctx.lineWidth = 3.0;
    ctx.fillStyle = makeMetalCyl(ctx, 26, 50, '#3a4152', '#1f2430', '#0d1017', '#05070b');
    ctx.beginPath();
    ctx.roundRect(17, 27, 69, 23, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.24)';
    ctx.fillRect(21, 30, 58, 2.5);

    ctx.fillStyle = '#d4af37';
    ctx.fillRect(23, 36.5, 58, 2);
    ctx.fillStyle = '#f8f9fa';
    ctx.fillRect(23, 38.5, 58, 9);
    ctx.strokeRect(23, 38.5, 58, 9);
    ctx.fillStyle = '#070914';
    for (let kx = 26; kx < 78; kx += 4.5) {
      if (Math.round(kx) % 13 !== 0) ctx.fillRect(kx, 38.5, 2.4, 5.5);
    }
  });

  // 3. REALISTIC SAWED-OFF BREAK-ACTION DOUBLE-BARREL SHOTGUN (weapon_shotgun)
  makeHDCanvas(scene, 'weapon_shotgun', 106, 46, (ctx) => {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.8;

    ctx.beginPath();
    ctx.arc(9, 39, 3.5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#2f3640';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(35, 29, 8, 4.8, 0.1, 0, Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(33, 25);
    ctx.quadraticCurveTo(32, 29, 34, 31);
    ctx.moveTo(37, 25);
    ctx.quadraticCurveTo(36, 29, 38, 31);
    ctx.stroke();

    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.8;
    ctx.fillStyle = makeWalnut(ctx, 6, 18, 34, 41);
    ctx.beginPath();
    ctx.moveTo(30, 16);
    ctx.quadraticCurveTo(16, 19, 7, 36);
    ctx.lineTo(16, 41);
    ctx.quadraticCurveTo(24, 29, 34, 25);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(30, 14, 4, 0.45)';
    ctx.beginPath();
    ctx.moveTo(23, 21);
    ctx.lineTo(11, 35);
    ctx.lineTo(16, 37);
    ctx.lineTo(27, 24);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#4b5563';
    ctx.beginPath();
    ctx.arc(31, 13, 3.5, Math.PI * 0.8, Math.PI * 2.1);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = makeMetalCyl(ctx, 13, 26, '#ffffff', '#dfe6ed', '#9aa5b1', '#52606d');
    ctx.beginPath();
    ctx.moveTo(28, 15);
    ctx.lineTo(44, 13);
    ctx.lineTo(54, 19);
    ctx.lineTo(54, 25);
    ctx.lineTo(31, 25);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#323f4b';
    ctx.beginPath();
    ctx.arc(49, 21.5, 2.2, 0, Math.PI * 2);
    ctx.fill();

    const blued = makeMetalCyl(ctx, 11, 24, '#3b4d63', '#6c84a3', '#19222e', '#0b0f17');
    ctx.fillStyle = blued;
    ctx.beginPath();
    ctx.roundRect(44, 11.5, 56, 7.5, 2);
    ctx.roundRect(48, 18.5, 52, 6.5, 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = makeMetalCyl(ctx, 11, 18, '#f1f5f9', '#cbd5e1', '#64748b', '#334155');
    ctx.beginPath();
    ctx.roundRect(56, 11, 35, 6.8, 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    for (let px = 59; px <= 84; px += 5) {
      ctx.fillRect(px, 12.6, 3, 2.6);
    }

    ctx.fillStyle = makeWalnut(ctx, 54, 19, 90, 29);
    ctx.beginPath();
    ctx.roundRect(54, 19, 37, 9, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#291306';
    for (let gx = 61; gx <= 84; gx += 3.2) {
      ctx.fillRect(gx, 19.8, 1.5, 7.4);
    }

    ctx.fillStyle = '#ffd32a';
    ctx.fillRect(95, 8.5, 3.5, 3);
    ctx.strokeRect(95, 8.5, 3.5, 3);
  });

  // 4. REALISTIC QUANTUM-TUNNELING PORTAL PROJECTOR RIFLE (weapon_portal)
  makeHDCanvas(scene, 'weapon_portal', 104, 48, (ctx) => {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.7;

    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(6, 16);
    ctx.lineTo(28, 16);
    ctx.lineTo(28, 23);
    ctx.lineTo(12, 31);
    ctx.lineTo(6, 31);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.moveTo(11, 20);
    ctx.lineTo(22, 20);
    ctx.lineTo(13, 26);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.moveTo(27, 24);
    ctx.lineTo(22, 39);
    ctx.lineTo(30, 40);
    ctx.lineTo(35, 25);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const pg = ctx.createLinearGradient(36, 14, 78, 28);
    pg.addColorStop(0, '#00f5d4');
    pg.addColorStop(0.5, '#ffffff');
    pg.addColorStop(1, '#ff9f43');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.roundRect(35, 14, 44, 13, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1e293b';
    for (const rx of [46, 56, 66]) {
      ctx.fillRect(rx, 14, 2.5, 13);
    }

    ctx.fillStyle = makeMetalCyl(ctx, 9, 24, '#ffffff', '#f1f5f9', '#cbd5e1', '#94a3b8');
    ctx.beginPath();
    ctx.moveTo(25, 24);
    ctx.quadraticCurveTo(36, 8, 64, 11);
    ctx.lineTo(60, 18);
    ctx.lineTo(32, 26);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.roundRect(42, 26, 30, 8, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#d97706';
    ctx.fillRect(66, 11, 10, 3);
    ctx.fillRect(66, 27, 10, 3);

    ctx.strokeStyle = ink;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(77, 13);
    ctx.lineTo(89, 7);
    ctx.lineTo(98, 12);
    ctx.moveTo(77, 28);
    ctx.lineTo(89, 34);
    ctx.lineTo(98, 29);
    ctx.moveTo(79, 20.5);
    ctx.lineTo(96, 20.5);
    ctx.stroke();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  });

  // 5. REALISTIC HYDRAULIC EXO-SUIT ROCKET GAUNTLET (weapon_gauntlet)
  makeHDCanvas(scene, 'weapon_gauntlet', 94, 56, (ctx) => {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.8;

    for (const ny of [12, 31]) {
      const tg = ctx.createLinearGradient(4, ny, 19, ny);
      tg.addColorStop(0, '#38bdf8');
      tg.addColorStop(0.35, '#818cf8');
      tg.addColorStop(0.7, '#d97706');
      tg.addColorStop(1, '#64748b');
      ctx.fillStyle = tg;
      ctx.beginPath();
      ctx.moveTo(5, ny);
      ctx.lineTo(18, ny + 2);
      ctx.lineTo(18, ny + 11);
      ctx.lineTo(5, ny + 13);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    ctx.fillStyle = makeMetalCyl(ctx, 8, 48, '#e2e8f0', '#94a3b8', '#475569', '#1e293b');
    ctx.beginPath();
    ctx.roundRect(17, 9, 38, 38, 6);
    ctx.fill();
    ctx.stroke();

    const ochre = makeMetalCyl(ctx, 8, 48, '#fde047', '#eab308', '#ca8a04', '#854d0e');
    ctx.fillStyle = ochre;
    ctx.beginPath();
    ctx.roundRect(20, 8, 32, 9, 3);
    ctx.roundRect(20, 39, 32, 9, 3);
    ctx.fill();
    ctx.stroke();

    for (const py of [20, 30]) {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(24, py, 20, 5);
      ctx.strokeRect(24, py, 20, 5);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(44, py + 1.2, 12, 2.6);
    }

    ctx.fillStyle = ochre;
    ctx.beginPath();
    ctx.roundRect(54, 11, 14, 34, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.moveTo(55, 11);
    ctx.lineTo(66, 3);
    ctx.lineTo(75, 6);
    ctx.lineTo(66, 13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    for (let f = 0; f < 4; f++) {
      const fy = 13 + f * 8;
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.roundRect(68, fy, 19 - (f === 3 ? 4 : 0), 6.2, 2.5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#eab308';
      ctx.fillRect(76, fy + 1, 4, 4.2);
    }
  });

  // 6. REALISTIC MARK-V ELECTROMAGNETIC SPLIT-RAIL RIFLE (weapon_laser)
  makeHDCanvas(scene, 'weapon_laser', 110, 48, (ctx) => {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.6;

    ctx.fillStyle = '#1f242d';
    ctx.beginPath();
    ctx.moveTo(4, 16);
    ctx.lineTo(29, 16);
    ctx.lineTo(35, 25);
    ctx.lineTo(30, 42);
    ctx.lineTo(23, 42);
    ctx.lineTo(26, 30);
    ctx.lineTo(13, 32);
    ctx.lineTo(4, 34);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#070914';
    ctx.beginPath();
    ctx.ellipse(17, 25, 5.5, 3.2, -0.15, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#333b48';
    ctx.beginPath();
    ctx.moveTo(39, 26);
    ctx.lineTo(51, 26);
    ctx.lineTo(50, 43);
    ctx.lineTo(38, 43);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#00f5d4';
    ctx.fillRect(41, 37, 7, 2.2);

    ctx.fillStyle = makeMetalCyl(ctx, 13, 28, '#6c7687', '#4b5362', '#2d333d', '#1b1f26');
    ctx.beginPath();
    ctx.roundRect(27, 14, 30, 14, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(38, 17, 12, 4);
    ctx.strokeRect(38, 17, 12, 4);

    ctx.fillStyle = '#2d333d';
    ctx.beginPath();
    ctx.roundRect(37, 5, 14, 9, 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#00f5d4';
    ctx.fillRect(40, 7, 8, 5);

    ctx.fillStyle = '#09131c';
    ctx.fillRect(57, 15, 45, 12);
    ctx.fillStyle = '#c86432';
    ctx.fillRect(58, 17, 10, 8);
    for (let cx = 70; cx <= 94; cx += 7.5) {
      ctx.fillStyle = '#00f5d4';
      ctx.fillRect(cx, 16, 5.5, 10);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(cx + 1.5, 19, 2.5, 4);
    }

    ctx.fillStyle = makeMetalCyl(ctx, 12, 31, '#7f8c9b', '#525c69', '#2b313a', '#171b21');
    ctx.beginPath();
    ctx.roundRect(56, 12, 50, 5.5, 2);
    ctx.roundRect(56, 24.5, 50, 5.5, 2);
    ctx.roundRect(56, 29.5, 24, 5, 2);
    ctx.fill();
    ctx.stroke();
  });

  // 7. REALISTIC 40MM ROTARY CLUSTER-MUNITION LAUNCHER (weapon_banana)
  makeHDCanvas(scene, 'weapon_banana', 102, 48, (ctx) => {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.7;

    // Brushed steel collapsible stock rods + rubberized buttpad & grips
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.roundRect(7, 16, 22, 4.5, 2);
    ctx.roundRect(7, 24, 20, 3.5, 1.5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.roundRect(4, 15, 5, 17, 2);
    ctx.roundRect(24, 23, 9, 17, 3);
    ctx.roundRect(72, 26, 8, 16, 3);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = makeMetalCyl(ctx, 12, 34, '#cbd5e1', '#64748b', '#334155', '#0f172a');
    ctx.beginPath();
    ctx.roundRect(35, 12, 26, 22, 4);
    ctx.fill();
    ctx.stroke();
    for (const cy of [15, 21.5, 28]) {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(37, cy, 17, 4.2);
      ctx.fillStyle = '#ffd32a';
      ctx.fillRect(54, cy, 6, 4.2);
    }

    ctx.fillStyle = makeMetalCyl(ctx, 13, 28, '#fef08a', '#facc15', '#ca8a04', '#713f12');
    ctx.beginPath();
    ctx.roundRect(61, 14, 30, 13, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1e293b';
    for (let vx = 65; vx <= 83; vx += 6) {
      ctx.fillRect(vx, 16.5, 3.5, 3);
    }

    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.moveTo(90, 15);
    ctx.quadraticCurveTo(99, 20.5, 90, 26);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  // 8. REALISTIC TOKAMAK GRAVIMETRIC SINGULARITY PROJECTOR (weapon_blackhole)
  makeHDCanvas(scene, 'weapon_blackhole', 104, 52, (ctx) => {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.7;

    // Machined titanium & gunmetal bullpup chassis with bright upper rail
    ctx.fillStyle = makeMetalCyl(ctx, 16, 42, '#cbd5e1', '#64748b', '#334155', '#1e293b');
    ctx.beginPath();
    ctx.moveTo(5, 18);
    ctx.lineTo(54, 17);
    ctx.lineTo(54, 30);
    ctx.lineTo(31, 30);
    ctx.lineTo(26, 43);
    ctx.lineTo(19, 42);
    ctx.lineTo(22, 30);
    ctx.lineTo(5, 32);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(8, 17.5, 28, 3.5);

    ctx.fillStyle = makeMetalCyl(ctx, 30, 42, '#f1f5f9', '#94a3b8', '#475569', '#1e293b');
    ctx.beginPath();
    ctx.roundRect(35, 31, 24, 10, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#c86432';
    for (let cx = 36; cx <= 52; cx += 5.5) {
      ctx.fillRect(cx, 16, 3.5, 15);
      ctx.strokeRect(cx, 16, 3.5, 15);
    }

    const bx = 79;
    const by = 25;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(bx, by, 17, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    const ag = ctx.createRadialGradient(bx, by, 5, bx, by, 14);
    ag.addColorStop(0, '#ffffff');
    ag.addColorStop(0.35, '#c084fc');
    ag.addColorStop(0.75, '#6d28d9');
    ag.addColorStop(1, 'rgba(109,40,217,0)');
    ctx.fillStyle = ag;
    ctx.beginPath();
    ctx.arc(bx, by, 14, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#03040a';
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(bx, by, 6.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });

  // 9. REALISTIC CNC-MACHINED TITANIUM 6-BLADE ROTARY GLAIVE (weapon_shuriken)
  makeHDCanvas(scene, 'weapon_shuriken', 68, 68, (ctx) => {
    const cx = 34;
    const cy = 34;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.6;

    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((i * Math.PI * 2) / 6);
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(7, -6);
      ctx.quadraticCurveTo(23, -13, 30, -1);
      ctx.quadraticCurveTo(19, 7, 7, 5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.moveTo(9, -1);
      ctx.lineTo(24, -2);
      ctx.lineTo(14, 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(cx, cy, 11.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#94a3b8';
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      ctx.fillRect(cx + Math.cos(a) * 7.5 - 1, cy + Math.sin(a) * 7.5 - 1, 2, 2);
    }
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
    ctx.fill();
  });

  // 10. REALISTIC FORGED HYDRAULIC ROCKET SLEDGEHAMMER (weapon_hammer)
  makeHDCanvas(scene, 'weapon_hammer', 104, 58, (ctx) => {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.8;

    ctx.fillStyle = makeWalnut(ctx, 6, 25, 64, 33);
    ctx.beginPath();
    ctx.roundRect(6, 25, 58, 8, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1e293b';
    for (let gx = 10; gx <= 30; gx += 5) {
      ctx.fillRect(gx, 24.5, 3, 9);
    }

    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.moveTo(52, 13);
    ctx.lineTo(58, 16);
    ctx.lineTo(58, 23);
    ctx.lineTo(52, 25);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = makeMetalCyl(ctx, 7, 51, '#94a3b8', '#475569', '#1e293b', '#0f172a');
    ctx.beginPath();
    ctx.roundRect(57, 8, 34, 42, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#dc2626';
    ctx.fillRect(61, 16, 26, 26);
    ctx.strokeRect(61, 16, 26, 26);

    const brassFace = makeMetalCyl(ctx, 6, 52, '#fef08a', '#eab308', '#a16207', '#713f12');
    ctx.fillStyle = brassFace;
    ctx.fillRect(56, 6, 36, 7);
    ctx.strokeRect(56, 6, 36, 7);
    ctx.fillRect(56, 45, 36, 7);
    ctx.strokeRect(56, 45, 36, 7);

    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(66, 26, 16, 6);
    ctx.strokeRect(66, 26, 16, 6);
  });

  // 11. REALISTIC PNEUMATIC NAVAL HARPOON SPEARGUN & BRASS WINCH (weapon_grapple)
  makeHDCanvas(scene, 'weapon_grapple', 106, 48, (ctx) => {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.7;

    ctx.fillStyle = makeWalnut(ctx, 6, 18, 36, 40);
    ctx.beginPath();
    ctx.moveTo(6, 18);
    ctx.lineTo(34, 18);
    ctx.lineTo(29, 39);
    ctx.lineTo(22, 39);
    ctx.lineTo(24, 26);
    ctx.lineTo(6, 28);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#d4a024';
    ctx.beginPath();
    ctx.arc(46, 31, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.arc(46, 31, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = makeMetalCyl(ctx, 14, 25, '#f8fafc', '#cbd5e1', '#64748b', '#334155');
    ctx.beginPath();
    ctx.roundRect(30, 14, 48, 10, 3);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f1f5f9';
    ctx.beginPath();
    ctx.moveTo(76, 17);
    ctx.lineTo(88, 17);
    ctx.lineTo(84, 10);
    ctx.lineTo(103, 19);
    ctx.lineTo(84, 28);
    ctx.lineTo(88, 21);
    ctx.lineTo(76, 21);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  // 12. REALISTIC HIGH-FLUX COPPER-WOUND ELECTROMAGNET RIG (weapon_magnet)
  makeHDCanvas(scene, 'weapon_magnet', 92, 52, (ctx) => {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.8;

    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.roundRect(5, 15, 16, 22, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#070914';
    ctx.fillRect(9, 19, 5, 14);

    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(60, 9);
    ctx.arc(36, 26, 17, -Math.PI / 2, Math.PI / 2, true);
    ctx.lineTo(60, 43);
    ctx.lineTo(60, 33);
    ctx.arc(36, 26, 7, Math.PI / 2, -Math.PI / 2, false);
    ctx.lineTo(60, 19);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#d97706';
    for (const wy of [8, 32]) {
      ctx.fillRect(40, wy, 14, 12);
      ctx.strokeRect(40, wy, 14, 12);
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.4;
      for (let wx = 43; wx <= 51; wx += 3) {
        ctx.beginPath();
        ctx.moveTo(wx, wy + 1);
        ctx.lineTo(wx, wy + 11);
        ctx.stroke();
      }
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.8;
    }

    ctx.fillStyle = makeMetalCyl(ctx, 9, 43, '#ffffff', '#e2e8f0', '#94a3b8', '#475569');
    ctx.fillRect(60, 9, 14, 10);
    ctx.strokeRect(60, 9, 14, 10);
    ctx.fillRect(60, 33, 14, 10);
    ctx.strokeRect(60, 33, 14, 10);

    ctx.strokeStyle = '#00f5d4';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(76, 14);
    ctx.lineTo(84, 21);
    ctx.lineTo(77, 27);
    ctx.lineTo(84, 37);
    ctx.stroke();
  });

  // 13. REALISTIC LIQUID-NITROGEN DEWAR CRYO-PROJECTOR RIFLE (weapon_ice_ray)
  makeHDCanvas(scene, 'weapon_ice_ray', 108, 50, (ctx) => {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.6;

    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.moveTo(5, 14);
    ctx.lineTo(29, 14);
    ctx.lineTo(29, 21);
    ctx.lineTo(11, 29);
    ctx.lineTo(5, 29);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.roundRect(26, 21, 9, 17, 3);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = makeMetalCyl(ctx, 27, 45, '#f8fafc', '#bae6fd', '#7dd3fc', '#38bdf8');
    ctx.beginPath();
    ctx.roundRect(38, 28, 36, 16, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#334155';
    ctx.fillRect(46, 27.5, 3, 17);
    ctx.fillRect(62, 27.5, 3, 17);

    ctx.fillStyle = makeMetalCyl(ctx, 11, 26, '#f1f5f9', '#cbd5e1', '#64748b', '#334155');
    ctx.beginPath();
    ctx.roundRect(28, 12, 60, 14, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    for (let fx = 54; fx <= 78; fx += 4) {
      ctx.fillRect(fx, 14, 2, 10);
    }

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(46, 19, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(46, 19);
    ctx.lineTo(48.5, 17);
    ctx.stroke();

    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(41, 25);
    ctx.quadraticCurveTo(36, 36, 54, 35);
    ctx.stroke();

    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.6;
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(88, 15, 9, 8);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(87, 11, 15, 4);
    ctx.strokeRect(87, 11, 15, 4);
    ctx.fillRect(87, 23, 15, 4);
    ctx.strokeRect(87, 23, 15, 4);
  });

  // 14. REALISTIC COPPER-SOLENOID TESLA ARC RIFLE (weapon_tesla)
  makeHDCanvas(scene, 'weapon_tesla', 106, 48, (ctx) => {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.7;

    ctx.fillStyle = makeWalnut(ctx, 4, 16, 34, 38);
    ctx.beginPath();
    ctx.moveTo(5, 17);
    ctx.lineTo(34, 16);
    ctx.lineTo(31, 38);
    ctx.lineTo(24, 38);
    ctx.lineTo(25, 26);
    ctx.lineTo(5, 31);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.roundRect(32, 15, 52, 14, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(42, 19, 42, 6);

    const copper = makeMetalCyl(ctx, 12, 32, '#fdba74', '#ea580c', '#9a3412', '#431407');
    for (let cx = 42; cx <= 78; cx += 6) {
      ctx.fillStyle = copper;
      ctx.fillRect(cx, 12.5, 3.8, 19);
      ctx.strokeRect(cx, 12.5, 3.8, 19);
    }

    const brass = makeMetalCyl(ctx, 8, 38, '#fef08a', '#eab308', '#a16207', '#713f12');
    ctx.fillStyle = brass;
    for (const sy of [12, 32]) {
      ctx.beginPath();
      ctx.arc(90, sy, 6.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.strokeStyle = '#00f5d4';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(90, 18);
    ctx.lineTo(96, 22);
    ctx.lineTo(87, 25);
    ctx.lineTo(90, 26);
    ctx.stroke();
  });
}

function generateUIIconsAndAuraSprites(scene: Phaser.Scene): void {
  const ink = '#0b0e1c';

  // ==================== 8 AURA MOTE PARTICLES (28x28) ====================
  // 1. Ember Flame Mote
  makeHDCanvas(scene, 'aura_mote_ember_flame', 28, 28, (ctx) => {
    ctx.beginPath();
    ctx.moveTo(14, 3);
    ctx.bezierCurveTo(22, 10, 23, 21, 14, 25);
    ctx.bezierCurveTo(5, 21, 6, 10, 14, 3);
    ctx.fillStyle = '#ff7f50';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = ink;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(14, 9);
    ctx.bezierCurveTo(18, 13, 18, 20, 14, 22);
    ctx.bezierCurveTo(10, 20, 10, 13, 14, 9);
    ctx.fillStyle = '#fff3b0';
    ctx.fill();
  });

  // 2. Frost Snowflake Mote
  makeHDCanvas(scene, 'aura_mote_frost_snow', 28, 28, (ctx) => {
    ctx.translate(14, 14);
    ctx.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass === 0 ? ink : '#74f2ff';
      ctx.lineWidth = pass === 0 ? 4.4 : 2.2;
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(-Math.cos(a) * 9.5, -Math.sin(a) * 9.5);
        ctx.lineTo(Math.cos(a) * 9.5, Math.sin(a) * 9.5);
        ctx.stroke();
      }
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
    ctx.fill();
  });

  // 3. Volt Lightning Spark Mote
  makeHDCanvas(scene, 'aura_mote_volt_sparks', 28, 28, (ctx) => {
    ctx.beginPath();
    ctx.moveTo(16, 2);
    ctx.lineTo(7, 15);
    ctx.lineTo(14, 15);
    ctx.lineTo(11, 26);
    ctx.lineTo(21, 12);
    ctx.lineTo(14.5, 12);
    ctx.closePath();
    ctx.fillStyle = '#ffbe0b';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = ink;
    ctx.stroke();
  });

  // 4. Sakura Petal Mote
  makeHDCanvas(scene, 'aura_mote_sakura_petals', 28, 28, (ctx) => {
    ctx.translate(14, 14);
    ctx.rotate(-0.35);
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.bezierCurveTo(8, -8, 9, 4, 0, 9);
    ctx.bezierCurveTo(-9, 4, -8, -8, 0, -9);
    ctx.fillStyle = '#ff85a2';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.fillStyle = '#fff0f6';
    ctx.beginPath();
    ctx.ellipse(-2, -2, 2.2, 4, -0.2, 0, Math.PI * 2);
    ctx.fill();
  });

  // 5. Shadow Void Wisp Mote
  makeHDCanvas(scene, 'aura_mote_shadow_void', 28, 28, (ctx) => {
    ctx.beginPath();
    ctx.arc(14, 14, 9, 0, Math.PI * 2);
    ctx.fillStyle = '#4834d4';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#9b5de5';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(14, 14, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#090b18';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(12, 12, 1.8, 0, Math.PI * 2);
    ctx.fillStyle = '#74f2ff';
    ctx.fill();
  });

  // 6. Starlight Idol 4-Point Diamond Mote
  makeHDCanvas(scene, 'aura_mote_starlight_idol', 28, 28, (ctx) => {
    ctx.beginPath();
    ctx.moveTo(14, 2);
    ctx.quadraticCurveTo(14, 14, 26, 14);
    ctx.quadraticCurveTo(14, 14, 14, 26);
    ctx.quadraticCurveTo(14, 14, 2, 14);
    ctx.quadraticCurveTo(14, 14, 14, 2);
    ctx.closePath();
    ctx.fillStyle = '#ffd32a';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(14, 14, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  });

  // 7. Cyber Matrix Hex Glyph Mote
  makeHDCanvas(scene, 'aura_mote_cyber_matrix', 28, 28, (ctx) => {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 2;
      const x = 14 + Math.cos(a) * 9.5;
      const y = 14 + Math.sin(a) * 9.5;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(13, 22, 34, 0.88)';
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = '#a3ff12';
    ctx.stroke();
    ctx.fillStyle = '#00f5d4';
    ctx.fillRect(11.5, 9, 5, 10);
  });

  // 8. Clean Focus ('none') Badge Icon
  makeHDCanvas(scene, 'aura_mote_none', 28, 28, (ctx) => {
    ctx.beginPath();
    ctx.arc(14, 14, 8.5, 0, Math.PI * 2);
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#70e1f5';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(8, 20);
    ctx.lineTo(20, 8);
    ctx.stroke();
  });

  generateHyperStylizedAuraMotes(scene, makeHDCanvas);
  generateAllMultiLayerAuraAssets(scene, makeHDCanvas);

  // ==================== CUSTOM 2x RETINA VECTOR UI ICONS (32x32) ====================
  // Navigation Chevrons & Back
  const drawChevron = (dir: -1 | 1, col: string) => (ctx: CanvasRenderingContext2D) => {
    ctx.translate(16, 16);
    ctx.beginPath();
    ctx.moveTo(-4 * dir, -10);
    ctx.lineTo(6 * dir, 0);
    ctx.lineTo(-4 * dir, 10);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 6.8;
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.lineWidth = 3.8;
    ctx.strokeStyle = col;
    ctx.stroke();
  };
  makeHDCanvas(scene, 'ui_ico_chev_left', 32, 32, drawChevron(-1, '#ffd32a'));
  makeHDCanvas(scene, 'ui_ico_chev_right', 32, 32, drawChevron(1, '#ffd32a'));
  makeHDCanvas(scene, 'ui_ico_back', 32, 32, (ctx) => {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [w, col] of [[6.4, ink], [3.4, '#ffffff']] as [number, string][]) {
      ctx.lineWidth = w;
      ctx.strokeStyle = col;
      ctx.beginPath();
      ctx.moveTo(24, 16);
      ctx.lineTo(8, 16);
      ctx.moveTo(15, 9);
      ctx.lineTo(8, 16);
      ctx.lineTo(15, 23);
      ctx.stroke();
    }
  });

  // Top Bar Icons: Fullscreen, Touch Gamepad, SFX On/Off, BGM On/Off, Stage Map
  makeHDCanvas(scene, 'ui_ico_fullscreen', 32, 32, (ctx) => {
    ctx.lineCap = 'round';
    for (const [w, col] of [[5.2, ink], [2.8, '#ffd32a']] as [number, string][]) {
      ctx.lineWidth = w;
      ctx.strokeStyle = col;
      ctx.beginPath();
      ctx.moveTo(6, 12); ctx.lineTo(6, 6); ctx.lineTo(12, 6);
      ctx.moveTo(20, 6); ctx.lineTo(26, 6); ctx.lineTo(26, 12);
      ctx.moveTo(6, 20); ctx.lineTo(6, 26); ctx.lineTo(12, 26);
      ctx.moveTo(20, 26); ctx.lineTo(26, 26); ctx.lineTo(26, 20);
      ctx.stroke();
    }
  });

  makeHDCanvas(scene, 'ui_ico_touch', 32, 32, (ctx) => {
    ctx.beginPath();
    ctx.roundRect(4, 9, 24, 15, 7);
    ctx.fillStyle = '#48dbfb';
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.fillRect(9, 14.5, 6, 2.2);
    ctx.fillRect(10.9, 12.6, 2.2, 6);
    ctx.fillStyle = '#ff4757';
    ctx.beginPath(); ctx.arc(21.5, 14.5, 2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd32a';
    ctx.beginPath(); ctx.arc(18.5, 18, 2, 0, Math.PI * 2); ctx.fill();
  });

  const makeSpeaker = (muted: boolean) => (ctx: CanvasRenderingContext2D) => {
    ctx.beginPath();
    ctx.moveTo(6, 12);
    ctx.lineTo(11, 12);
    ctx.lineTo(17, 7);
    ctx.lineTo(17, 25);
    ctx.lineTo(11, 20);
    ctx.lineTo(6, 20);
    ctx.closePath();
    ctx.fillStyle = muted ? '#7f8fa6' : '#ffd32a';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.lineCap = 'round';
    if (!muted) {
      ctx.strokeStyle = '#70ffff';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(17, 16, 5, -0.65, 0.65);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(17, 16, 8.5, -0.65, 0.65);
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#ff4757';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(20, 12); ctx.lineTo(26, 20);
      ctx.moveTo(26, 12); ctx.lineTo(20, 20);
      ctx.stroke();
    }
  };
  makeHDCanvas(scene, 'ui_ico_sfx_on', 32, 32, makeSpeaker(false));
  makeHDCanvas(scene, 'ui_ico_sfx_off', 32, 32, makeSpeaker(true));

  const makeMusic = (muted: boolean) => (ctx: CanvasRenderingContext2D) => {
    const col = muted ? '#7f8fa6' : '#2ed573';
    ctx.lineWidth = 4.6;
    ctx.strokeStyle = ink;
    ctx.beginPath();
    ctx.moveTo(12, 22); ctx.lineTo(12, 8); ctx.lineTo(24, 6); ctx.lineTo(24, 20);
    ctx.stroke();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = col;
    ctx.stroke();
    for (const [nx, ny] of [[9.5, 22.5], [21.5, 20.5]]) {
      ctx.beginPath();
      ctx.ellipse(nx, ny, 3.8, 2.8, -0.3, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = ink;
      ctx.stroke();
    }
    if (muted) {
      ctx.strokeStyle = '#ff4757';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(6, 6); ctx.lineTo(26, 26);
      ctx.stroke();
    }
  };
  makeHDCanvas(scene, 'ui_ico_bgm_on', 32, 32, makeMusic(false));
  makeHDCanvas(scene, 'ui_ico_bgm_off', 32, 32, makeMusic(true));

  // Stage Arena Emblem
  makeHDCanvas(scene, 'ui_ico_stage', 32, 32, (ctx) => {
    ctx.fillStyle = '#ffd32a';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(4, 18, 24, 6, 3);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#48dbfb';
    ctx.beginPath();
    ctx.moveTo(16, 5); ctx.lineTo(23, 13); ctx.lineTo(16, 17); ctx.lineTo(9, 13);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
  });

  // Mode Card Emblems: Crossed Swords (Duel), Explosion Crown (Brawl), Boss Skull/Horns (Raid), Shop Chestplate
  makeHDCanvas(scene, 'ui_ico_duel', 34, 34, (ctx) => {
    const drawBlade = (flip: number) => {
      ctx.save();
      ctx.translate(17, 17);
      ctx.scale(flip, 1);
      ctx.rotate(-0.78);
      ctx.fillStyle = '#f1f5ff';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-2.5, 6); ctx.lineTo(-2.5, -11); ctx.lineTo(0, -15); ctx.lineTo(2.5, -11); ctx.lineTo(2.5, 6);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffd32a';
      ctx.fillRect(-6, 5, 12, 3.2);
      ctx.strokeRect(-6, 5, 12, 3.2);
      ctx.fillStyle = '#ff4757';
      ctx.fillRect(-2, 8.2, 4, 5.5);
      ctx.strokeRect(-2, 8.2, 4, 5.5);
      ctx.restore();
    };
    drawBlade(1);
    drawBlade(-1);
  });

  makeHDCanvas(scene, 'ui_ico_brawl', 34, 34, (ctx) => {
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8 - Math.PI / 2;
      const r = i % 2 === 0 ? 14 : 7.5;
      const x = 17 + Math.cos(a) * r;
      const y = 17 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = '#ffd32a';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(17, 17, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ff4757';
    ctx.fill(); ctx.stroke();
  });

  makeHDCanvas(scene, 'ui_ico_raid', 34, 34, (ctx) => {
    // Horned Boss Octa Crest
    ctx.fillStyle = '#f1f5ff';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(9, 13); ctx.quadraticCurveTo(3, 6, 7, 4); ctx.quadraticCurveTo(9, 9, 13, 10); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(25, 13); ctx.quadraticCurveTo(31, 6, 27, 4); ctx.quadraticCurveTo(25, 9, 21, 10); ctx.closePath();
    ctx.fill(); ctx.stroke();

    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const x = 17 + Math.cos(a) * 10.5;
      const y = 19 + Math.sin(a) * 10.5;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = '#ffd32a';
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ff3f34';
    ctx.fillRect(11.5, 16.5, 4, 3);
    ctx.fillRect(18.5, 16.5, 4, 3);
  });

  makeHDCanvas(scene, 'ui_ico_shop', 34, 34, (ctx) => {
    // Customizer Palette + Diamond Gem
    ctx.beginPath();
    ctx.moveTo(17, 4); ctx.lineTo(29, 14); ctx.lineTo(24, 29); ctx.lineTo(10, 29); ctx.lineTo(5, 14);
    ctx.closePath();
    ctx.fillStyle = '#ffd32a';
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(17, 9); ctx.lineTo(24, 15); ctx.lineTo(17, 24); ctx.lineTo(10, 15);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  });

  // Checkmark, Padlock & Win Trophy Icons (26x26)
  makeHDCanvas(scene, 'ui_ico_check', 26, 26, (ctx) => {
    ctx.beginPath();
    ctx.arc(13, 13, 10, 0, Math.PI * 2);
    ctx.fillStyle = '#2ed573';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(8, 13.5); ctx.lineTo(11.5, 17); ctx.lineTo(18.5, 9.5);
    ctx.lineCap = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = ink;
    ctx.stroke();
  });

  makeHDCanvas(scene, 'ui_ico_lock', 26, 26, (ctx) => {
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#ffd32a';
    ctx.beginPath();
    ctx.arc(13, 11, 4.8, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = '#ffbe0b';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(7, 11, 12, 10.5, 3);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(13, 16, 1.8, 0, Math.PI * 2);
    ctx.fill();
  });

  makeHDCanvas(scene, 'ui_ico_trophy', 24, 24, (ctx) => {
    ctx.fillStyle = '#ffd32a';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(6, 5); ctx.lineTo(18, 5); ctx.lineTo(16, 14); ctx.lineTo(8, 14);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillRect(10.5, 14, 3, 4);
    ctx.fillRect(7.5, 18, 9, 2.8);
    ctx.strokeRect(7.5, 18, 9, 2.8);
  });

  // 8 Locker Category Tab Icons + Shield + 5 Stat Icons (26x26)
  makeHDCanvas(scene, 'ui_ico_tab_roster', 26, 26, (ctx) => {
    // Fighter Visor Helm
    ctx.beginPath();
    ctx.arc(13, 13, 9, Math.PI, 0);
    ctx.lineTo(22, 20); ctx.lineTo(16, 22); ctx.lineTo(13, 18); ctx.lineTo(10, 22); ctx.lineTo(4, 20);
    ctx.closePath();
    ctx.fillStyle = '#ff6b81';
    ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = ink; ctx.stroke();
    ctx.fillStyle = '#74f2ff';
    ctx.fillRect(7.5, 11, 11, 3.5);
  });

  makeHDCanvas(scene, 'ui_ico_tab_skin', 26, 26, (ctx) => {
    // Faceted Prism Gem
    ctx.beginPath();
    ctx.moveTo(13, 3); ctx.lineTo(22, 10); ctx.lineTo(18, 22); ctx.lineTo(8, 22); ctx.lineTo(4, 10);
    ctx.closePath();
    ctx.fillStyle = '#48dbfb';
    ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = ink; ctx.stroke();
    ctx.fillStyle = '#ffd32a';
    ctx.beginPath();
    ctx.moveTo(13, 6); ctx.lineTo(18, 12); ctx.lineTo(13, 19); ctx.closePath();
    ctx.fill();
  });

  makeHDCanvas(scene, 'ui_ico_tab_aura', 26, 26, (ctx) => {
    ctx.beginPath();
    ctx.moveTo(13, 3);
    ctx.bezierCurveTo(21, 9, 22, 19, 13, 23);
    ctx.bezierCurveTo(4, 19, 5, 9, 13, 3);
    ctx.fillStyle = '#ff9f1a';
    ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = ink; ctx.stroke();
    ctx.beginPath();
    ctx.arc(13, 15, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = '#fff3b0';
    ctx.fill();
  });

  makeHDCanvas(scene, 'ui_ico_tab_color', 26, 26, (ctx) => {
    ctx.lineWidth = 2; ctx.strokeStyle = ink;
    ctx.fillStyle = '#ff4757';
    ctx.beginPath(); ctx.arc(10, 14, 6.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffd32a';
    ctx.beginPath(); ctx.arc(16.5, 12, 6.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  });

  makeHDCanvas(scene, 'ui_ico_tab_eyes', 26, 26, (ctx) => {
    ctx.beginPath();
    ctx.ellipse(13, 13, 10, 6.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = ink; ctx.stroke();
    ctx.beginPath();
    ctx.arc(13, 13, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = '#1e90ff';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(14.5, 11.5, 1.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  });

  makeHDCanvas(scene, 'ui_ico_tab_hands', 26, 26, (ctx) => {
    ctx.beginPath();
    ctx.roundRect(6, 7, 14, 13, 5);
    ctx.fillStyle = '#ffd32a';
    ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = ink; ctx.stroke();
    ctx.fillStyle = '#ff4757';
    ctx.fillRect(6, 17, 14, 4);
    ctx.strokeRect(6, 17, 14, 4);
  });

  makeHDCanvas(scene, 'ui_ico_tab_hat', 26, 26, (ctx) => {
    ctx.beginPath();
    ctx.moveTo(4, 19); ctx.lineTo(5, 8); ctx.lineTo(10, 13); ctx.lineTo(13, 6); ctx.lineTo(16, 13); ctx.lineTo(21, 8); ctx.lineTo(22, 19);
    ctx.closePath();
    ctx.fillStyle = '#ffd32a';
    ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = ink; ctx.stroke();
  });

  makeHDCanvas(scene, 'ui_ico_tab_arsenal', 26, 26, (ctx) => {
    ctx.fillStyle = '#70ffff';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(4, 9, 15, 6.5, 2.5);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ff4757';
    ctx.fillRect(6, 15, 4.5, 6);
    ctx.strokeRect(6, 15, 4.5, 6);
    ctx.fillStyle = '#ffd32a';
    ctx.beginPath(); ctx.arc(21, 12.2, 2.5, 0, Math.PI * 2); ctx.fill();
  });

  makeHDCanvas(scene, 'ui_ico_shield', 26, 26, (ctx) => {
    ctx.beginPath();
    ctx.moveTo(13, 4); ctx.lineTo(21, 7); ctx.lineTo(19, 16); ctx.lineTo(13, 22); ctx.lineTo(7, 16); ctx.lineTo(5, 7);
    ctx.closePath();
    ctx.fillStyle = '#48dbfb';
    ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = ink; ctx.stroke();
  });

  // 5 Stat Bar Icons (22x22)
  makeHDCanvas(scene, 'ui_ico_stat_hp', 22, 22, (ctx) => {
    ctx.beginPath();
    ctx.moveTo(11, 19);
    ctx.bezierCurveTo(3, 14, 2, 6, 7, 5);
    ctx.bezierCurveTo(9.5, 5, 11, 7, 11, 8.5);
    ctx.bezierCurveTo(11, 7, 12.5, 5, 15, 5);
    ctx.bezierCurveTo(20, 6, 19, 14, 11, 19);
    ctx.fillStyle = '#2ed573';
    ctx.fill(); ctx.lineWidth = 1.8; ctx.strokeStyle = ink; ctx.stroke();
  });
  makeHDCanvas(scene, 'ui_ico_stat_speed', 22, 22, (ctx) => {
    ctx.beginPath();
    ctx.moveTo(13, 2); ctx.lineTo(5, 12); ctx.lineTo(11, 12); ctx.lineTo(9, 20); ctx.lineTo(17, 10); ctx.lineTo(11.5, 10);
    ctx.closePath();
    ctx.fillStyle = '#48dbfb';
    ctx.fill(); ctx.lineWidth = 1.8; ctx.strokeStyle = ink; ctx.stroke();
  });
  makeHDCanvas(scene, 'ui_ico_stat_jump', 22, 22, (ctx) => {
    ctx.beginPath();
    ctx.moveTo(11, 3); ctx.lineTo(18, 11); ctx.lineTo(14, 11); ctx.lineTo(14, 19); ctx.lineTo(8, 19); ctx.lineTo(8, 11); ctx.lineTo(4, 11);
    ctx.closePath();
    ctx.fillStyle = '#ffbe0b';
    ctx.fill(); ctx.lineWidth = 1.8; ctx.strokeStyle = ink; ctx.stroke();
  });
  makeHDCanvas(scene, 'ui_ico_stat_bounce', 22, 22, (ctx) => {
    ctx.beginPath();
    ctx.arc(11, 10, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ff9ff3';
    ctx.fill(); ctx.lineWidth = 1.8; ctx.strokeStyle = ink; ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(5, 18.5); ctx.lineTo(17, 18.5); ctx.stroke();
  });
  makeHDCanvas(scene, 'ui_ico_stat_mana', 22, 22, (ctx) => {
    ctx.beginPath();
    ctx.moveTo(11, 2.5); ctx.lineTo(18, 11); ctx.lineTo(11, 19.5); ctx.lineTo(4, 11);
    ctx.closePath();
    ctx.fillStyle = '#a55eea';
    ctx.fill(); ctx.lineWidth = 1.8; ctx.strokeStyle = ink; ctx.stroke();
  });

  // Touch Combat Action Icons (28x28)
  makeHDCanvas(scene, 'ui_ico_shoot', 28, 28, (ctx) => {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(14, 14, 7.5, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(14, 3); ctx.lineTo(14, 8);
    ctx.moveTo(14, 20); ctx.lineTo(14, 25);
    ctx.moveTo(3, 14); ctx.lineTo(8, 14);
    ctx.moveTo(20, 14); ctx.lineTo(25, 14);
    ctx.stroke();
  });
  makeHDCanvas(scene, 'ui_ico_dash', 28, 28, (ctx) => {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    for (const ox of [7, 14]) {
      ctx.beginPath();
      ctx.moveTo(ox, 8); ctx.lineTo(ox + 6, 14); ctx.lineTo(ox, 20);
      ctx.stroke();
    }
  });
  makeHDCanvas(scene, 'ui_ico_yeet', 28, 28, (ctx) => {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(13, 16, 8, Math.PI * 1.05, Math.PI * 1.85);
    ctx.stroke();
    ctx.fillStyle = '#ffd32a';
    ctx.beginPath(); ctx.arc(21, 11, 3.2, 0, Math.PI * 2); ctx.fill();
  });

  // Locker Quick-Action UHD Icons: Isometric 3D Die (RANDOMIZE) + Rival Champion Star-Crest (PRESETS)
  makeHDCanvas(scene, 'ui_ico_dice', 28, 28, (ctx) => {
    const dg = ctx.createLinearGradient(4, 4, 24, 24);
    dg.addColorStop(0, '#fff9db');
    dg.addColorStop(0.5, '#ffd32a');
    dg.addColorStop(1, '#ff9f1a');
    ctx.fillStyle = dg;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(4.5, 4.5, 19, 19, 4.5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = ink;
    for (const [px, py] of [[9.5, 9.5], [18.5, 9.5], [14, 14], [9.5, 18.5], [18.5, 18.5]]) {
      ctx.beginPath();
      ctx.arc(px, py, 1.85, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  makeHDCanvas(scene, 'ui_ico_preset', 28, 28, (ctx) => {
    const sg = ctx.createLinearGradient(4, 3, 24, 25);
    sg.addColorStop(0, '#74f2ff');
    sg.addColorStop(0.55, '#00d2ff');
    sg.addColorStop(1, '#5f27cd');
    ctx.fillStyle = sg;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 11.2 : 5.2;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const px = 14 + Math.cos(a) * r;
      const py = 14.5 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(14, 14.5, 2.5, 0, Math.PI * 2);
    ctx.fill();
  });
}

export function generateAllTextures(scene: Phaser.Scene): void {
  const useAtlasBatch = isWebGLActive(scene);
  if (useAtlasBatch) {
    getGameAtlasState(scene).batching = true;
  }
  // 0. Build Custom 4x UHD Vector UI Icons & 8 Aura Sprites!
  generateUIIconsAndAuraSprites(scene);

  // 1. Lean Startup Bake: only bake Flash-White on starter shapes + Boss; all others lazy-bake in <0.5ms on demand!
  // This saves ~55 persistent 2D Canvas GPU contexts in Chromium/Edge right at boot!
  for (const shId of ['square', 'circle'] as ShapeId[]) {
    getColoredShapeTexture(scene, shId, 0xffffff, false, true);
    getColoredShapeTexture(scene, shId, COLORS[0].hex, false, false, 'solid');
  }
  getColoredShapeTexture(scene, 'hexagon', 0x9b5de5, true, false);
  getColoredShapeTexture(scene, 'hexagon', 0x9b5de5, true, true);

  // 2. Pre-bake all 12 UHD Eye Styles (idle + wink) + 8 UHD Hands + 12 UHD Hats; extra expressions lazy-cache on demand!
  for (const ey of EYES) {
    getFaceTexture(scene, ey.id, 'idle');
    getFaceTexture(scene, ey.id, 'wink');
  }
  for (const hd of HANDS) {
    getHandTexture(scene, hd.id);
  }
  for (const ht of HATS) {
    for (const sh of ['square', 'circle'] as ShapeId[]) {
      getHatTexture(scene, ht.id, sh);
    }
  }

  // V10 Motion FX: Bespoke Weapon Smear Arcs & Aerodynamic Projectile Wake Ribbon!
  makeHDCanvas(scene, 'fx_smear_crescent', 132, 96, (ctx, w, h) => {
    const cx = w * 0.34;
    const cy = h * 0.5;
    // Outer translucent wake crescent
    const gOuter = ctx.createRadialGradient(cx, cy, 18, cx + 10, cy, 76);
    gOuter.addColorStop(0, 'rgba(255,255,255,0)');
    gOuter.addColorStop(0.55, 'rgba(255,255,255,0.42)');
    gOuter.addColorStop(0.86, 'rgba(255,255,255,0.96)');
    gOuter.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gOuter;
    ctx.beginPath();
    ctx.arc(cx, cy, 74, -Math.PI * 0.44, Math.PI * 0.44, false);
    ctx.arc(cx - 12, cy, 58, Math.PI * 0.38, -Math.PI * 0.38, true);
    ctx.closePath();
    ctx.fill();

    // Razor white-hot leading edge arc + trailing speed notches
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx + 2, cy, 70, -Math.PI * 0.4, Math.PI * 0.4, false);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.72)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(cx - 6, cy, 58, -Math.PI * 0.32, Math.PI * 0.28, false);
    ctx.stroke();
  });

  makeHDCanvas(scene, 'fx_smear_cleave', 148, 112, (ctx, w, h) => {
    const cx = w * 0.3;
    const cy = h * 0.5;
    const g = ctx.createRadialGradient(cx, cy, 22, cx + 12, cy, 88);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.52)');
    g.addColorStop(0.88, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 86, -Math.PI * 0.47, Math.PI * 0.47, false);
    ctx.arc(cx - 18, cy, 56, Math.PI * 0.42, -Math.PI * 0.42, true);
    ctx.closePath();
    ctx.fill();

    // Twin heavy shockwave rim arcs
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.arc(cx + 2, cy, 82, -Math.PI * 0.43, Math.PI * 0.43, false);
    ctx.stroke();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.beginPath();
    ctx.arc(cx - 8, cy, 67, -Math.PI * 0.36, Math.PI * 0.36, false);
    ctx.stroke();
  });

  makeHDCanvas(scene, 'fx_smear_thrust', 140, 44, (ctx, w, h) => {
    const cy = h * 0.5;
    const lg = ctx.createLinearGradient(6, cy, w - 4, cy);
    lg.addColorStop(0, 'rgba(255,255,255,0)');
    lg.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    lg.addColorStop(0.86, '#ffffff');
    lg.addColorStop(1, '#ffffff');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.moveTo(6, cy - 11);
    ctx.lineTo(w - 4, cy);
    ctx.lineTo(6, cy + 11);
    ctx.lineTo(28, cy);
    ctx.closePath();
    ctx.fill();

    // Mach shockwave V-collar near piercing tip
    ctx.strokeStyle = 'rgba(255,255,255,0.88)';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(w - 42, cy - 17);
    ctx.lineTo(w - 14, cy);
    ctx.lineTo(w - 42, cy + 17);
    ctx.stroke();
  });

  makeHDCanvas(scene, 'fx_ribbon_seg', 48, 18, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.12)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.72)');
    g.addColorStop(1, 'rgba(255,255,255,0.96)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, h * 0.34);
    ctx.lineTo(w, h * 0.16);
    ctx.lineTo(w, h * 0.84);
    ctx.lineTo(0, h * 0.66);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(w * 0.25, h * 0.42, w * 0.75, h * 0.16);
  });

  // 3. Build all 14 Intricate HD Weapons!
  buildIntricateWeapons(scene);

  // 4. Intricate High-Resolution Arena Props!
  // Cargo Crate with wood planks, grain, diagonal cross-brace & riveted steel corners
  makeHDCanvas(scene, 'prop_crate', 64, 64, (ctx, w, h) => {
    const wg = ctx.createLinearGradient(0, 0, w, h);
    wg.addColorStop(0, '#d98d3a');
    wg.addColorStop(1, '#8c4f19');
    ctx.fillStyle = wg;
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.roundRect(3, 3, w - 6, h - 6, 5);
    ctx.fill();
    ctx.stroke();

    // Plank seams
    ctx.strokeStyle = 'rgba(13,16,32,0.35)';
    ctx.lineWidth = 1.6;
    for (const py of [21, 43]) {
      ctx.beginPath();
      ctx.moveTo(6, py);
      ctx.lineTo(w - 6, py);
      ctx.stroke();
    }

    // Diagonal cross-beam + outer timber frame
    ctx.fillStyle = '#e5a352';
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(9, 15);
    ctx.lineTo(15, 9);
    ctx.lineTo(w - 9, h - 15);
    ctx.lineTo(w - 15, h - 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Brushed steel corner brackets with rivets
    ctx.fillStyle = '#7f8fa6';
    for (const [cx, cy] of [
      [3, 3],
      [w - 15, 3],
      [3, h - 15],
      [w - 15, h - 15],
    ]) {
      ctx.fillRect(cx, cy, 12, 12);
      ctx.strokeRect(cx, cy, 12, 12);
    }
  });

  // TNT Hazard Barrel with ribbed steel drum, hoops, hazard band & flame badge
  makeHDCanvas(scene, 'prop_barrel', 56, 66, (ctx, w, h) => {
    const rg = ctx.createLinearGradient(4, 0, w - 4, 0);
    rg.addColorStop(0, '#ff6b6b');
    rg.addColorStop(0.45, '#ff3f34');
    rg.addColorStop(1, '#8c1d18');
    ctx.fillStyle = rg;
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.roundRect(5, 4, w - 10, h - 8, 8);
    ctx.fill();
    ctx.stroke();

    // Central yellow hazard band + diagonal black chevrons
    ctx.fillStyle = '#ffd32a';
    ctx.fillRect(6, 22, w - 12, 22);
    ctx.strokeRect(6, 22, w - 12, 22);

    ctx.fillStyle = '#0b0e1c';
    for (let sx = 10; sx < w - 14; sx += 12) {
      ctx.beginPath();
      ctx.moveTo(sx, 44);
      ctx.lineTo(sx + 6, 22);
      ctx.lineTo(sx + 10, 22);
      ctx.lineTo(sx + 4, 44);
      ctx.closePath();
      ctx.fill();
    }

    // Steel rolling hoops
    ctx.fillStyle = '#dfe4ea';
    for (const hy of [9, 51]) {
      ctx.fillRect(4, hy, w - 8, 5);
      ctx.strokeRect(4, hy, w - 8, 5);
    }
  });

  // Hybrid 128-Bit Horizontal Rocket/Sky Concert Grand Piano (128x84)
  makeHDCanvas(scene, 'prop_grand_piano', 128, 84, (ctx) => {
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 4;

    // Rear brass booster cone + 32-bit pixel exhaust core
    ctx.fillStyle = '#ff5e00';
    ctx.fillRect(2, 36, 12, 18);
    ctx.fillStyle = '#fff200';
    ctx.fillRect(6, 40, 8, 10);
    ctx.fillStyle = '#57606f';
    ctx.beginPath();
    ctx.roundRect(11, 33, 12, 24, 4);
    ctx.fill();
    ctx.stroke();

    // Sculpted concert grand lacquer body + realistic specular gradient
    const pGrad = ctx.createLinearGradient(18, 10, 118, 72);
    pGrad.addColorStop(0, '#3c40c6');
    pGrad.addColorStop(0.28, '#1e272e');
    pGrad.addColorStop(1, '#090b16');
    ctx.fillStyle = pGrad;
    ctx.beginPath();
    ctx.moveTo(20, 48);
    ctx.quadraticCurveTo(24, 10, 74, 12);
    ctx.quadraticCurveTo(114, 14, 118, 48);
    ctx.lineTo(118, 70);
    ctx.lineTo(18, 70);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 32-bit pixel dithered rim gleam
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    for (let px = 30; px < 104; px += 8) {
      ctx.fillRect(px, 16, 4, 4);
    }

    // Golden soundboard & harp strings
    ctx.fillStyle = '#ffd32a';
    ctx.beginPath();
    ctx.roundRect(30, 23, 72, 16, 4);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#a66e00';
    ctx.lineWidth = 1.6;
    for (let sx = 36; sx < 98; sx += 7) {
      ctx.beginPath();
      ctx.moveTo(sx, 25);
      ctx.lineTo(sx, 37);
      ctx.stroke();
    }

    // Full 88-key 32-bit crisp ivory & ebony keyboard!
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 3;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(24, 52, 88, 13);
    ctx.strokeRect(24, 52, 88, 13);
    ctx.fillStyle = '#0b0e1c';
    for (let kx = 28; kx < 106; kx += 6) {
      if (kx % 18 !== 0) ctx.fillRect(kx, 52, 3.2, 8);
    }
  });

  // Pre-baked GPU Tileable Surface Hazard Strips (zero per-frame Graphics.clear()!)
  makeRawCanvas(scene, 'fx_zone_fire', 64, 24, (ctx, w, h) => {
    ctx.fillStyle = 'rgba(255, 71, 87, 0.78)';
    ctx.fillRect(0, h - 7, w, 7);
    ctx.fillStyle = '#ff9f1a';
    for (let x = 2; x < w; x += 8) {
      ctx.fillRect(x, h - 14 - ((x * 3) % 6), 4, 9 + ((x * 3) % 6));
    }
    ctx.fillStyle = '#fff200';
    for (let x = 4; x < w; x += 8) {
      ctx.fillRect(x, h - 10, 2, 5);
    }
  });

  makeRawCanvas(scene, 'fx_zone_ice', 64, 24, (ctx, w, h) => {
    ctx.fillStyle = 'rgba(116, 242, 255, 0.85)';
    ctx.fillRect(0, h - 7, w, 7);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, h - 7, w, 2);
    ctx.fillStyle = '#70e1f5';
    for (let x = 6; x < w; x += 16) {
      ctx.beginPath();
      ctx.moveTo(x, h - 7);
      ctx.lineTo(x + 4, h - 17);
      ctx.lineTo(x + 8, h - 7);
      ctx.closePath();
      ctx.fill();
    }
  });

  makeRawCanvas(scene, 'fx_zone_shock', 64, 24, (ctx, w, h) => {
    ctx.fillStyle = 'rgba(72, 219, 251, 0.72)';
    ctx.fillRect(0, h - 6, w, 6);
    ctx.strokeStyle = '#fff200';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, h - 9);
    for (let x = 8; x <= w; x += 8) {
      ctx.lineTo(x, h - (x % 16 === 0 ? 17 : 5));
    }
    ctx.stroke();
  });

  makeHDCanvas(scene, 'prop_weapon_pod', 64, 52, (ctx, w, h) => {
    ctx.fillStyle = '#ffd32a';
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.roundRect(4, 6, w - 8, h - 12, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#161b36';
    ctx.beginPath();
    ctx.roundRect(11, 12, w - 22, h - 24, 8);
    ctx.fill();
    ctx.strokeStyle = '#00ffff';
    ctx.lineWidth = 2;
    ctx.stroke();
  });

  makeHDCanvas(scene, 'prop_parachute', 76, 48, (ctx, w) => {
    ctx.strokeStyle = '#dfe4ea';
    ctx.lineWidth = 2;
    for (const sx of [10, 28, 48, 66]) {
      ctx.beginPath();
      ctx.moveTo(sx, 24);
      ctx.lineTo(w / 2, 46);
      ctx.stroke();
    }

    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 3;
    const canopyGrad = ctx.createLinearGradient(6, 0, w - 6, 0);
    canopyGrad.addColorStop(0, '#ff4757');
    canopyGrad.addColorStop(0.35, '#ffffff');
    canopyGrad.addColorStop(0.65, '#ff4757');
    canopyGrad.addColorStop(1, '#ffffff');
    ctx.fillStyle = canopyGrad;
    ctx.beginPath();
    ctx.arc(w / 2, 26, 32, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  makeHDCanvas(scene, 'prop_banana_peel', 40, 32, (ctx) => {
    ctx.fillStyle = '#ffd32a';
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(20, 6);
    ctx.quadraticCurveTo(34, 16, 36, 27);
    ctx.quadraticCurveTo(26, 22, 20, 17);
    ctx.quadraticCurveTo(14, 22, 4, 27);
    ctx.quadraticCurveTo(6, 16, 20, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#6ab04c';
    ctx.fillRect(18, 3, 4, 5);
  });

  makeHDCanvas(scene, 'prop_bumper', 80, 80, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const rg = ctx.createRadialGradient(cx, cy, 8, cx, cy, 36);
    rg.addColorStop(0, '#ffffff');
    rg.addColorStop(0.35, '#ffd32a');
    rg.addColorStop(0.75, '#ff4757');
    rg.addColorStop(1, '#b33939');
    ctx.fillStyle = rg;
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 35, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 8 glowing perimeter pinball bulbs!
    ctx.fillStyle = '#fff9db';
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * 26, cy + Math.sin(a) * 26, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // 5. Seamless 256x256 High-Detail Lava & Ocean TileSprites!
  makeRawCanvas(scene, 'tile_lava', 256, 256, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 16, 0, h);
    grad.addColorStop(0, '#fff3bf');
    grad.addColorStop(0.08, '#ffbe0b');
    grad.addColorStop(0.3, '#ff3f34');
    grad.addColorStop(1, '#5c0812');

    ctx.beginPath();
    ctx.moveTo(0, 24);
    for (let x = 0; x <= w; x += 8) {
      const wy =
        24 +
        Math.sin((x / w) * Math.PI * 2) * 9 +
        Math.cos((x / w) * Math.PI * 4) * 4;
      ctx.lineTo(x, wy);
    }
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Glowing molten veins & magma bubbles
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#fff9db';
    ctx.beginPath();
    for (let x = 0; x <= w; x += 8) {
      const wy =
        24 +
        Math.sin((x / w) * Math.PI * 2) * 9 +
        Math.cos((x / w) * Math.PI * 4) * 4;
      if (x === 0) ctx.moveTo(x, wy);
      else ctx.lineTo(x, wy);
    }
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 243, 191, 0.55)';
    for (const [bx, by, br] of [
      [44, 58, 10],
      [126, 74, 14],
      [204, 54, 9],
      [86, 118, 12],
      [182, 108, 11],
    ]) {
      ctx.beginPath();
      ctx.ellipse(bx, by, br * 1.6, br * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  makeRawCanvas(scene, 'tile_ocean', 256, 256, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 16, 0, h);
    grad.addColorStop(0, '#70ffff');
    grad.addColorStop(0.14, '#00d2d3');
    grad.addColorStop(0.42, '#0984e3');
    grad.addColorStop(1, '#061a38');

    ctx.beginPath();
    ctx.moveTo(0, 26);
    for (let x = 0; x <= w; x += 8) {
      const wy =
        26 +
        Math.sin((x / w) * Math.PI * 2) * 10 +
        Math.sin((x / w) * Math.PI * 4) * 4;
      ctx.lineTo(x, wy);
    }
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.lineWidth = 7;
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    for (let x = 0; x <= w; x += 8) {
      const wy =
        26 +
        Math.sin((x / w) * Math.PI * 2) * 10 +
        Math.sin((x / w) * Math.PI * 4) * 4;
      if (x === 0) ctx.moveTo(x, wy);
      else ctx.lineTo(x, wy);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 4;
    for (const [fx, fy] of [
      [28, 62],
      [112, 82],
      [188, 64],
    ]) {
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.quadraticCurveTo(fx + 22, fy - 6, fx + 44, fy);
      ctx.stroke();
    }
  });

  // 6. Combat FX, Contraptions, Ice Block, Harpoon, Magnet & Relativistic Singularities!
  makeHDCanvas(scene, 'fx_shield', 114, 114, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const grad = ctx.createRadialGradient(cx, cy, 18, cx, cy, 50);
    grad.addColorStop(0, 'rgba(72, 219, 251, 0.06)');
    grad.addColorStop(0.75, 'rgba(0, 210, 211, 0.34)');
    grad.addColorStop(1, 'rgba(112, 255, 255, 0.78)');

    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      const px = cx + Math.cos(a) * 50;
      const py = cy + Math.sin(a) * 50;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#70ffff';
    ctx.stroke();
  });

  makeHDCanvas(scene, 'fx_ice_cube', 92, 92, (ctx, w, h) => {
    const g = ctx.createLinearGradient(8, 8, w - 8, h - 8);
    g.addColorStop(0, 'rgba(223, 249, 251, 0.72)');
    g.addColorStop(0.5, 'rgba(72, 219, 251, 0.52)');
    g.addColorStop(1, 'rgba(9, 132, 227, 0.62)');
    ctx.fillStyle = g;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.roundRect(8, 8, w - 16, h - 16, 12);
    ctx.fill();
    ctx.stroke();

    // Diagonal frost reflections
    ctx.strokeStyle = 'rgba(255,255,255,0.68)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(18, 34);
    ctx.lineTo(34, 18);
    ctx.moveTo(24, 56);
    ctx.lineTo(56, 24);
    ctx.stroke();
  });

  (['blue', 'orange'] as const).forEach((kind) => {
    makeHDCanvas(scene, `fx_portal_${kind}`, 82, 116, (ctx, w, h) => {
      const main = kind === 'blue' ? '#00d2d3' : '#ff9f43';
      const inner = kind === 'blue' ? '#70ffff' : '#fff3bf';
      ctx.fillStyle = 'rgba(8, 11, 24, 0.88)';
      ctx.beginPath();
      ctx.ellipse(w / 2, h / 2, 27, 47, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 6.5;
      ctx.strokeStyle = main;
      ctx.stroke();
      ctx.lineWidth = 2.8;
      ctx.strokeStyle = inner;
      ctx.beginPath();
      ctx.ellipse(w / 2, h / 2, 19, 38, 0, 0, Math.PI * 2);
      ctx.stroke();
    });
  });

  makeHDCanvas(scene, 'fx_vortex', 148, 148, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const grad = ctx.createRadialGradient(cx, cy, 12, cx, cy, 70);
    grad.addColorStop(0, '#04020a');
    grad.addColorStop(0.32, '#ff9f43');
    grad.addColorStop(0.54, '#a55eea');
    grad.addColorStop(0.8, '#5f27cd');
    grad.addColorStop(1, 'rgba(95, 39, 205, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, 70, 0, Math.PI * 2);
    ctx.fill();

    for (let arm = 0; arm < 5; arm++) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((arm * Math.PI * 2) / 5);
      ctx.strokeStyle =
        arm % 2 === 0
          ? 'rgba(255, 211, 42, 0.88)'
          : 'rgba(72, 219, 251, 0.82)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      for (let t = 0; t <= 24; t++) {
        const r = 22 + t * 1.9;
        const a = t * 0.15;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (t === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = '#030208';
    ctx.beginPath();
    ctx.arc(cx, cy, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 3.8;
    ctx.strokeStyle = '#fff3bf';
    ctx.stroke();
  });

  makeHDCanvas(scene, 'fx_quasar', 176, 176, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const grad = ctx.createRadialGradient(cx, cy, 14, cx, cy, 84);
    grad.addColorStop(0, '#05030d');
    grad.addColorStop(0.32, '#ffffff');
    grad.addColorStop(0.52, '#ffd32a');
    grad.addColorStop(0.76, '#00d2d3');
    grad.addColorStop(1, 'rgba(0, 210, 211, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, 84, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(112, 255, 255, 0.88)';
    ctx.fillRect(cx - 5, 4, 10, h - 8);
    ctx.fillRect(4, cy - 5, w - 8, 10);

    ctx.fillStyle = '#05030d';
    ctx.beginPath();
    ctx.arc(cx, cy, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = '#ffd32a';
    ctx.stroke();
  });

  makeHDCanvas(scene, 'prop_wrecking_ball', 86, 86, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      ctx.fillStyle = i % 2 === 0 ? '#ffd32a' : '#dfe4ea';
      ctx.strokeStyle = '#0b0e1c';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(24, -6.5);
      ctx.lineTo(41, 0);
      ctx.lineTo(24, 6.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    const g = ctx.createRadialGradient(cx - 8, cy - 8, 4, cx, cy, 28);
    g.addColorStop(0, '#a4b0be');
    g.addColorStop(0.6, '#2f3542');
    g.addColorStop(1, '#141822');
    ctx.fillStyle = g;
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.arc(cx, cy, 27, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ff4757';
    ctx.beginPath();
    ctx.arc(cx, cy, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd32a';
    ctx.beginPath();
    ctx.arc(cx - 2, cy - 2, 4, 0, Math.PI * 2);
    ctx.fill();
  });

  makeHDCanvas(scene, 'prop_chain_link', 18, 26, (ctx, w, h) => {
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.roundRect(4, 3, w - 8, h - 6, 5);
    ctx.stroke();
    ctx.strokeStyle = '#bdc3c7';
    ctx.lineWidth = 2.8;
    ctx.stroke();
  });

  makeHDCanvas(scene, 'prop_spring_pad', 78, 30, (ctx, w, h) => {
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 2.6;
    // Coiled chrome springs underneath
    ctx.strokeStyle = '#48dbfb';
    ctx.lineWidth = 3.2;
    for (const sx of [20, 58]) {
      ctx.beginPath();
      ctx.moveTo(sx - 8, 10);
      ctx.lineTo(sx + 8, 15);
      ctx.lineTo(sx - 8, 20);
      ctx.lineTo(sx + 8, 24);
      ctx.stroke();
    }

    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 2.6;
    ctx.fillStyle = '#ff4757';
    ctx.beginPath();
    ctx.roundRect(3, 2, w - 6, 10, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffd32a';
    for (let hx = 10; hx < w - 12; hx += 16) {
      ctx.fillRect(hx, 3.5, 8, 7);
    }

    ctx.fillStyle = '#576574';
    ctx.beginPath();
    ctx.roundRect(6, h - 7, w - 12, 6, 2);
    ctx.fill();
    ctx.stroke();
  });

  makeHDCanvas(scene, 'prop_seesaw_pivot', 48, 42, (ctx, w, h) => {
    ctx.fillStyle = '#ff9f43';
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(w / 2, 4);
    ctx.lineTo(w - 5, h - 4);
    ctx.lineTo(5, h - 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(w / 2, 13, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });

  makeHDCanvas(scene, 'fx_dizzy_halo', 68, 26, (ctx, w) => {
    ctx.strokeStyle = 'rgba(255, 159, 243, 0.75)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(w / 2, 14, 28, 7, 0, 0, Math.PI * 2);
    ctx.stroke();

    for (const [sx, sy, col] of [
      [10, 13, '#ffd32a'],
      [34, 7, '#48dbfb'],
      [58, 13, '#ffd32a'],
    ] as const) {
      ctx.fillStyle = col;
      ctx.strokeStyle = '#0b0e1c';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  });

  // =========================================================================
  // REALISTIC METALLIC BALLISTIC PROJECTILES, SPENT BRASS & SUPERSONIC TRACERS!
  // 100% Procedural Canvas2D — zero external PNGs!
  // =========================================================================
  const drawLaserLance = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    pulseFrame: 0 | 1
  ) => {
    const cy = h / 2;
    const sheathH = pulseFrame === 0 ? 5.2 : 6.6;
    ctx.lineJoin = 'round';

    // Outer plasma Mach shockwave envelope
    const pg = ctx.createLinearGradient(4, 0, w - 2, 0);
    pg.addColorStop(0, 'rgba(0, 216, 255, 0.15)');
    pg.addColorStop(0.45, '#00d8ff');
    pg.addColorStop(1, '#e0f2fe');
    ctx.fillStyle = pg;
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(4, cy);
    ctx.lineTo(22, cy - sheathH);
    ctx.lineTo(w - 13, cy - 3.8);
    ctx.lineTo(w - 2.5, cy);
    ctx.lineTo(w - 13, cy + 3.8);
    ctx.lineTo(22, cy + sheathH);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Fin-stabilized tungsten-carbide railgun sabot penetrator core!
    const coreG = ctx.createLinearGradient(0, cy - 3, 0, cy + 3);
    coreG.addColorStop(0, '#ffffff');
    coreG.addColorStop(0.55, '#bae6fd');
    coreG.addColorStop(1, '#0284c7');
    ctx.fillStyle = coreG;
    ctx.beginPath();
    ctx.moveTo(12, cy - 2.4);
    ctx.lineTo(w - 11, cy - 2.4);
    ctx.lineTo(w - 3.5, cy);
    ctx.lineTo(w - 11, cy + 2.4);
    ctx.lineTo(12, cy + 2.4);
    ctx.closePath();
    ctx.fill();
  };
  makeHDCanvas(scene, 'fx_laser_bolt', 58, 22, (ctx, w, h) =>
    drawLaserLance(ctx, w, h, 0)
  );
  makeHDCanvas(scene, 'fx_laser_bolt_1', 58, 22, (ctx, w, h) =>
    drawLaserLance(ctx, w, h, 1)
  );

  // Realistic Copper-Jacketed Boat-Tail Spitzer Slug + Incandescent Tracer Tail (fx_shell_pellet)
  makeHDCanvas(scene, 'fx_shell_pellet', 38, 18, (ctx, w, h) => {
    const cy = h / 2;
    ctx.lineJoin = 'round';

    // Supersonic incandescent tracer wake cone
    const wakeG = ctx.createLinearGradient(2, cy, 17, cy);
    wakeG.addColorStop(0, 'rgba(249, 115, 22, 0.25)');
    wakeG.addColorStop(0.6, '#fb923c');
    wakeG.addColorStop(1, '#fef08a');
    ctx.fillStyle = wakeG;
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(2.5, cy);
    ctx.lineTo(15, cy - 3.6);
    ctx.lineTo(15, cy + 3.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Copper-jacketed FMJ spitzer ogive bullet with 3D cylindrical copper/brass shading + steel tip!
    const copG = ctx.createLinearGradient(0, cy - 5, 0, cy + 5);
    copG.addColorStop(0, '#fed7aa');
    copG.addColorStop(0.28, '#fb923c');
    copG.addColorStop(0.65, '#c2410c');
    copG.addColorStop(1, '#431407');
    ctx.fillStyle = copG;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(13, cy - 3.8);
    ctx.lineTo(15.5, cy - 4.8);
    ctx.lineTo(24, cy - 4.8);
    ctx.quadraticCurveTo(w - 3, cy - 2.6, w - 2.5, cy);
    ctx.quadraticCurveTo(w - 3, cy + 2.6, 24, cy + 4.8);
    ctx.lineTo(15.5, cy + 4.8);
    ctx.lineTo(13, cy + 3.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Crimped cannelure groove + hardened tungsten penetrator tip + specular glint
    ctx.fillStyle = '#fde047';
    ctx.fillRect(19, cy - 4.4, 2.2, 8.8);
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(28, cy - 3.0);
    ctx.quadraticCurveTo(w - 3, cy - 1.5, w - 3, cy);
    ctx.quadraticCurveTo(w - 3, cy + 1.5, 28, cy + 3.0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(16.5, cy - 3.4, 11, 1.5);
  });

  // Realistic 3D Cylindrical Spent Brass Casing & 12-Gauge Crimped Hull (fx_brass_casing)!
  makeHDCanvas(scene, 'fx_brass_casing', 26, 13, (ctx, w, h) => {
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.4;

    // Ribbed dark-crimson 12ga polymer hull with cylindrical shading
    const hullG = ctx.createLinearGradient(0, 2, 0, h - 2);
    hullG.addColorStop(0, '#fca5a5');
    hullG.addColorStop(0.32, '#dc2626');
    hullG.addColorStop(0.75, '#7f1d1d');
    hullG.addColorStop(1, '#450a0a');
    ctx.fillStyle = hullG;
    ctx.beginPath();
    ctx.roundRect(2.5, 2.4, w - 10.5, h - 4.8, 1.5);
    ctx.fill();
    ctx.stroke();

    // Scorched crimped powder mouth on left
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(2.5, 3.0, 2.4, h - 6.0);

    // High-brass headstamp base + extractor rim groove!
    const brassG = ctx.createLinearGradient(0, 1.5, 0, h - 1.5);
    brassG.addColorStop(0, '#fef9c3');
    brassG.addColorStop(0.35, '#eab308');
    brassG.addColorStop(0.75, '#a16207');
    brassG.addColorStop(1, '#451a03');
    ctx.fillStyle = brassG;
    ctx.fillRect(w - 9, 2.0, 4.5, h - 4.0);
    ctx.strokeRect(w - 9, 2.0, 4.5, h - 4.0);
    ctx.fillRect(w - 4.2, 1.4, 2.2, h - 2.8);
    ctx.strokeRect(w - 4.2, 1.4, 2.2, h - 2.8);
  });

  makeHDCanvas(scene, 'fx_harpoon_head', 46, 22, (ctx, w, h) => {
    const cy = h / 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.8;
    const steelG = ctx.createLinearGradient(0, 3, 0, h - 3);
    steelG.addColorStop(0, '#ffffff');
    steelG.addColorStop(0.42, '#cbd5e1');
    steelG.addColorStop(0.7, '#64748b');
    steelG.addColorStop(1, '#1e293b');
    ctx.fillStyle = steelG;
    ctx.beginPath();
    ctx.moveTo(3, cy - 2.8);
    ctx.lineTo(21, cy - 2.8);
    ctx.lineTo(15, 2.5);
    ctx.lineTo(w - 2.5, cy);
    ctx.lineTo(15, h - 2.5);
    ctx.lineTo(21, cy + 2.8);
    ctx.lineTo(3, cy + 2.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Machined blood-groove fuller + brass cable clevis
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(20, cy);
    ctx.lineTo(w - 9, cy);
    ctx.stroke();
    ctx.fillStyle = '#eab308';
    ctx.fillRect(4.5, cy - 2.2, 5.5, 4.4);
  });

  makeHDCanvas(scene, 'fx_ice_bolt', 44, 20, (ctx, w, h) => {
    const cy = h / 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.8;
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(3, cy);
    ctx.lineTo(14, 3);
    ctx.lineTo(28, 4.2);
    ctx.lineTo(w - 2.5, cy);
    ctx.lineTo(28, h - 4.2);
    ctx.lineTo(14, h - 3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.moveTo(7, cy);
    ctx.lineTo(15, 4.8);
    ctx.lineTo(w - 5, cy);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#0284c7';
    ctx.beginPath();
    ctx.moveTo(7, cy);
    ctx.lineTo(15, h - 4.8);
    ctx.lineTo(w - 5, cy);
    ctx.closePath();
    ctx.fill();
  });

  makeHDCanvas(scene, 'fx_plasma_trail', 36, 10, (ctx, w, h) => {
    const cy = h / 2;
    const tg = ctx.createLinearGradient(1, cy, w - 1, cy);
    tg.addColorStop(0, 'rgba(255,255,255,0)');
    tg.addColorStop(0.55, 'rgba(255,255,255,0.82)');
    tg.addColorStop(1, '#ffffff');
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.moveTo(1, cy);
    ctx.lineTo(w - 6, cy - 2.6);
    ctx.lineTo(w - 1.5, cy);
    ctx.lineTo(w - 6, cy + 2.6);
    ctx.closePath();
    ctx.fill();
  });

  makeRawCanvas(scene, 'ui_bar_white', 16, 12, (ctx, w, h) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
  });
  for (const [barKey, hex] of [
    ['ui_bar_dark', '#080b18'],
    ['ui_bar_panel', '#0d1022'],
    ['ui_bar_slot', '#161c36'],
    ['ui_bar_green', '#2ed573'],
    ['ui_bar_red', '#ff4757'],
    ['ui_bar_gold', '#ffd32a'],
    ['ui_bar_cyan', '#00f5d4'],
    ['ui_bar_sky', '#48dbfb'],
    ['ui_bar_violet', '#a55eea'],
  ] as const) {
    makeRawCanvas(scene, barKey, 16, 12, (ctx, w, h) => {
      ctx.fillStyle = hex;
      ctx.fillRect(0, 0, w, h);
    });
  }

  makeHDCanvas(scene, 'ui_btn_fullscreen', 48, 36, (ctx, w, h) => {
    ctx.fillStyle = 'rgba(22, 27, 56, 0.92)';
    ctx.strokeStyle = '#ffbe0b';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(1.5, 1.5, w - 3, h - 3, 10);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#ffd32a';
    ctx.lineWidth = 2.5;
    for (const [x0, y0, dx, dy] of [
      [15, 15, 0, -6],
      [15, 9, 6, 0],
      [27, 9, 6, 0],
      [33, 9, 0, 6],
      [15, 21, 0, 6],
      [15, 27, 6, 0],
      [27, 27, 6, 0],
      [33, 27, 0, -6],
    ]) {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x0 + dx, y0 + dy);
      ctx.stroke();
    }
  });

  makeHDCanvas(scene, 'ui_btn_pause', 48, 36, (ctx, w, h) => {
    ctx.fillStyle = 'rgba(22, 27, 56, 0.92)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(1.5, 1.5, w - 3, h - 3, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(15, 9, 6, 18);
    ctx.fillRect(27, 9, 6, 18);
  });

  makeHDCanvas(scene, 'ui_coin', 28, 28, (ctx, w, h) => {
    const g = ctx.createRadialGradient(11, 10, 2, 14, 14, 12);
    g.addColorStop(0, '#fff9db');
    g.addColorStop(0.55, '#ffd32a');
    g.addColorStop(1, '#d9822b');
    ctx.fillStyle = g;
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 11.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#fff3bf';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 7.5, 0, Math.PI * 2);
    ctx.stroke();
  });

  makeHDCanvas(scene, 'ui_radar_arrow', 36, 36, (ctx, w, h) => {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(w - 4, h / 2);
    ctx.lineTo(6, 5);
    ctx.lineTo(13, h / 2);
    ctx.lineTo(6, h - 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  makeHDCanvas(scene, 'p_spark', 18, 18, (ctx, w, h) => {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? 8 : 2.2;
      const a = (i * Math.PI) / 4;
      const px = w / 2 + Math.cos(a) * r;
      const py = h / 2 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  });

  makeHDCanvas(scene, 'p_shard', 18, 16, (ctx) => {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(2, 12);
    ctx.lineTo(8, 2);
    ctx.lineTo(16, 9);
    ctx.lineTo(11, 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  makeHDCanvas(scene, 'p_piano_key', 14, 22, (ctx) => {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 2;
    ctx.fillRect(2, 2, 10, 18);
    ctx.strokeRect(2, 2, 10, 18);
    ctx.fillStyle = '#0b0e1c';
    ctx.fillRect(6, 2, 5, 10);
  });

  makeHDCanvas(scene, 'p_ring', 96, 96, (ctx) => {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.arc(48, 48, 40, 0, Math.PI * 2);
    ctx.stroke();
  });

  makeHDCanvas(scene, 'p_sweat', 16, 22, (ctx) => {
    ctx.fillStyle = '#48dbfb';
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(8, 2);
    ctx.quadraticCurveTo(15, 13, 13, 17);
    ctx.arc(8, 16, 5, 0, Math.PI);
    ctx.quadraticCurveTo(1, 13, 8, 2);
    ctx.fill();
    ctx.stroke();
  });

  // Smash-style Knockback Billowing Smoke Puff (2x HD, tintable!)
  makeHDCanvas(scene, 'p_smoke', 44, 44, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const g = ctx.createRadialGradient(cx - 4, cy - 4, 2, cx, cy, 20);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.55, 'rgba(235,240,255,0.75)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    for (const [ox, oy, r] of [
      [0, 0, 13],
      [-7, 3, 9],
      [7, 4, 9],
      [0, -6, 9],
    ]) {
      ctx.beginPath();
      ctx.arc(cx + ox, cy + oy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // Realistic Multi-Port Rifle Muzzle-Brake Gas Jet Flash (2x HD)
  makeHDCanvas(scene, 'fx_muzzle_flash', 52, 40, (ctx, w, h) => {
    const cy = h / 2;
    const g = ctx.createRadialGradient(10, cy, 2, 22, cy, 28);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.38, '#fef08a');
    g.addColorStop(0.72, '#f97316');
    g.addColorStop(1, 'rgba(234, 88, 12, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    // Forward primary supersonic gas spear + upper/lower brake side-plumes
    ctx.moveTo(2, cy);
    ctx.lineTo(12, 3);
    ctx.lineTo(18, cy - 5.5);
    ctx.lineTo(w - 1, cy);
    ctx.lineTo(18, cy + 5.5);
    ctx.lineTo(12, h - 3);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(4, cy);
    ctx.lineTo(13, cy - 6);
    ctx.lineTo(w - 13, cy);
    ctx.lineTo(13, cy + 6);
    ctx.closePath();
    ctx.fill();
  });

  // 15. REALISTIC INDUSTRIAL HYDRAULIC RESCUE SAW LAUNCHER (weapon_buzzsaw)
  makeHDCanvas(scene, 'weapon_buzzsaw', 106, 52, (ctx) => {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.7;

    // Rear rubberized D-handle + angled foregrip
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.roundRect(5, 16, 15, 22, 4);
    ctx.roundRect(38, 30, 9, 16, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#070914';
    ctx.fillRect(9, 20, 5, 14);

    // Cast-magnesium motor housing + yellow/black diagonal hazard louvers
    const cg = ctx.createLinearGradient(0, 12, 0, 34);
    cg.addColorStop(0, '#94a3b8');
    cg.addColorStop(0.4, '#475569');
    cg.addColorStop(1, '#1e293b');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.roundRect(18, 13, 46, 20, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#eab308';
    ctx.fillRect(24, 16, 24, 6);
    ctx.fillStyle = '#0f172a';
    for (let sx = 26; sx <= 44; sx += 6) {
      ctx.fillRect(sx, 16, 3, 6);
    }

    // Seated CNC-slotted 14-tooth tungsten-carbide sawblade with magenta-heated carbide tips!
    const bx = 79;
    const by = 24;
    ctx.fillStyle = '#f43f5e';
    ctx.beginPath();
    for (let i = 0; i < 28; i++) {
      const r = i % 2 === 0 ? 19.5 : 14.5;
      const a = (i * Math.PI) / 14;
      const px = bx + Math.cos(a) * r;
      const py = by + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const discG = ctx.createRadialGradient(bx - 3, by - 3, 2, bx, by, 14);
    discG.addColorStop(0, '#ffffff');
    discG.addColorStop(0.6, '#cbd5e1');
    discG.addColorStop(1, '#64748b');
    ctx.fillStyle = discG;
    ctx.beginPath();
    ctx.arc(bx, by, 13.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Upper steel safety guard arm + arbor bolt
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.moveTo(52, 18);
    ctx.lineTo(80, 12);
    ctx.lineTo(82, 22);
    ctx.lineTo(54, 25);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(bx, by, 3.5, 0, Math.PI * 2);
    ctx.fill();
  });

  makeHDCanvas(scene, 'fx_buzzsaw', 54, 54, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 2.6;

    // 12-tooth plasma rim
    ctx.fillStyle = '#ff2e93';
    ctx.beginPath();
    for (let i = 0; i < 24; i++) {
      const r = i % 2 === 0 ? 25 : 17.5;
      const a = (i * Math.PI) / 12 + (i % 2 === 0 ? 0.08 : 0);
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Brushed steel inner disc
    const sg = ctx.createRadialGradient(cx - 3, cy - 3, 2, cx, cy, 15);
    sg.addColorStop(0, '#ffffff');
    sg.addColorStop(1, '#95afc0');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(cx, cy, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Neon core + 4 rivets
    ctx.fillStyle = '#70ffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });

  // 16. REALISTIC RECOILLESS ANTI-ARMOR BAZOOKA (weapon_rocket)
  // Directly inspired by ref_launcher.png: flared Venturi exhaust bell, perforated knuckle
  // guard, twin checkered grips, olive-drab steel tube, 3 brass clamps & dual-lens scope!
  makeHDCanvas(scene, 'weapon_rocket', 108, 52, (ctx) => {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.7;

    // Flared gunmetal Venturi rear exhaust cone
    const bellG = ctx.createLinearGradient(0, 12, 0, 38);
    bellG.addColorStop(0, '#94a3b8');
    bellG.addColorStop(0.5, '#475569');
    bellG.addColorStop(1, '#1e293b');
    ctx.fillStyle = bellG;
    ctx.beginPath();
    ctx.moveTo(4, 13);
    ctx.lineTo(19, 17);
    ctx.lineTo(19, 31);
    ctx.lineTo(4, 35);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Curved perforated shoulder guard + twin textured pistol & vertical foregrips
    ctx.strokeStyle = '#4b5563';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(33, 30, 11, Math.PI * 0.5, Math.PI);
    ctx.stroke();

    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.6;
    ctx.fillStyle = '#1f242d';
    ctx.beginPath();
    ctx.roundRect(33, 29, 9, 16, 2.5);
    ctx.roundRect(62, 29, 8, 15, 2.5);
    ctx.fill();
    ctx.stroke();

    // Olive-drab steel launch tube with realistic cylindrical highlight
    const odG = ctx.createLinearGradient(0, 14, 0, 32);
    odG.addColorStop(0, '#6b7c59');
    odG.addColorStop(0.28, '#8a9a73');
    odG.addColorStop(0.7, '#434f36');
    odG.addColorStop(1, '#242b1d');
    ctx.fillStyle = odG;
    ctx.beginPath();
    ctx.roundRect(18, 15, 68, 17, 3);
    ctx.fill();
    ctx.stroke();

    // 3 machined brass clamping bands
    ctx.fillStyle = '#d4af37';
    for (const bx of [21, 54, 78]) {
      ctx.fillRect(bx, 14, 4, 19);
      ctx.strokeRect(bx, 14, 4, 19);
    }

    // Top-mounted dual-lens optical rangefinder scope!
    ctx.fillStyle = '#333b32';
    ctx.beginPath();
    ctx.roundRect(33, 5, 22, 8, 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(39, 12, 10, 3.5);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(53, 6.5, 2, 5);

    // Seated high-explosive warhead nosecone peeking from flared muzzle collar
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(86, 16);
    ctx.quadraticCurveTo(104, 23.5, 104, 23.5);
    ctx.quadraticCurveTo(104, 23.5, 86, 31);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#eab308';
    ctx.fillRect(88, 18.5, 4, 10);
  });

  makeHDCanvas(scene, 'fx_rocket', 58, 28, (ctx, w, h) => {
    const cy = h / 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.6;

    // Flared gunmetal Venturi rocket motor nozzle
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(3, cy - 5.5);
    ctx.lineTo(10, cy - 4);
    ctx.lineTo(10, cy + 4);
    ctx.lineTo(3, cy + 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Fold-out anodized steel rear stabilizer fins
    const finG = ctx.createLinearGradient(0, 2, 0, h - 2);
    finG.addColorStop(0, '#cbd5e1');
    finG.addColorStop(0.5, '#64748b');
    finG.addColorStop(1, '#1e293b');
    ctx.fillStyle = finG;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(9, cy + dir * 4);
      ctx.lineTo(3.5, cy + dir * 12);
      ctx.lineTo(13, cy + dir * 12);
      ctx.lineTo(19, cy + dir * 5.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Brushed steel booster motor tube
    const tubeG = ctx.createLinearGradient(0, cy - 6, 0, cy + 6);
    tubeG.addColorStop(0, '#e2e8f0');
    tubeG.addColorStop(0.45, '#94a3b8');
    tubeG.addColorStop(1, '#334155');
    ctx.fillStyle = tubeG;
    ctx.fillRect(10, cy - 5.2, 18, 10.4);
    ctx.strokeRect(10, cy - 5.2, 18, 10.4);

    // Olive-drab shaped-charge HEAT warhead cone + NATO yellow ordnance band + copper piezo probe!
    const warG = ctx.createLinearGradient(0, cy - 8, 0, cy + 8);
    warG.addColorStop(0, '#8a9a73');
    warG.addColorStop(0.45, '#4d5d3b');
    warG.addColorStop(1, '#22291a');
    ctx.fillStyle = warG;
    ctx.beginPath();
    ctx.moveTo(27, cy - 5.2);
    ctx.lineTo(33, cy - 8.0);
    ctx.lineTo(42, cy - 7.5);
    ctx.lineTo(52, cy - 2.2);
    ctx.lineTo(52, cy + 2.2);
    ctx.lineTo(42, cy + 7.5);
    ctx.lineTo(33, cy + 8.0);
    ctx.lineTo(27, cy + 5.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Yellow high-explosive ordnance band + crimson arming collar + copper piezo impact tip
    ctx.fillStyle = '#eab308';
    ctx.fillRect(34.5, cy - 7.4, 3.8, 14.8);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(42, cy - 5.8, 3.0, 11.6);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(52, cy - 1.5, 4.5, 3.0);
    ctx.strokeRect(52, cy - 1.5, 4.5, 3.0);
  });

  // Bespoke 2x HD Stage Architectural Setpieces!
  makeHDCanvas(scene, 'deco_torii_gate', 156, 134, (ctx, w, h) => {
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 3.2;

    // Twin vermilion pillars + black stone bases
    ctx.fillStyle = '#1e272e';
    ctx.fillRect(28, h - 18, 22, 16);
    ctx.fillRect(w - 50, h - 18, 22, 16);
    ctx.strokeRect(28, h - 18, 22, 16);
    ctx.strokeRect(w - 50, h - 18, 22, 16);

    ctx.fillStyle = '#eb3b5a';
    ctx.fillRect(32, 28, 14, h - 44);
    ctx.fillRect(w - 46, 28, 14, h - 44);
    ctx.strokeRect(32, 28, 14, h - 44);
    ctx.strokeRect(w - 46, 28, 14, h - 44);

    // Lower crossbeam (nuki)
    ctx.fillRect(18, 44, w - 36, 11);
    ctx.strokeRect(18, 44, w - 36, 11);

    // Sweeping black & crimson kasagi top lintel
    ctx.fillStyle = '#eb3b5a';
    ctx.beginPath();
    ctx.moveTo(8, 22);
    ctx.quadraticCurveTo(w / 2, 30, w - 8, 22);
    ctx.lineTo(w - 12, 32);
    ctx.quadraticCurveTo(w / 2, 38, 12, 32);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#1e272e';
    ctx.beginPath();
    ctx.moveTo(4, 15);
    ctx.quadraticCurveTo(w / 2, 25, w - 4, 15);
    ctx.lineTo(w - 8, 23);
    ctx.quadraticCurveTo(w / 2, 31, 8, 23);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Gold center plaque (gakuzuka)
    ctx.fillStyle = '#ffd32a';
    ctx.fillRect(w / 2 - 9, 28, 18, 18);
    ctx.strokeRect(w / 2 - 9, 28, 18, 18);
  });

  makeHDCanvas(scene, 'deco_lantern', 32, 54, (ctx, w) => {
    const cx = w / 2;
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 2.2;
    const g = ctx.createRadialGradient(cx, 24, 2, cx, 24, 16);
    g.addColorStop(0, '#fff9db');
    g.addColorStop(0.65, '#ff9f43');
    g.addColorStop(1, '#eb3b5a');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, 24, 12, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#1e272e';
    ctx.fillRect(cx - 7, 6, 14, 4);
    ctx.fillRect(cx - 7, 38, 14, 4);
    ctx.strokeStyle = '#ffd32a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, 42);
    ctx.lineTo(cx, 52);
    ctx.stroke();
  });

  makeHDCanvas(scene, 'deco_pirate_sail', 220, 260, (ctx, w, h) => {
    const cx = w / 2;
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 3.4;

    // Diagonal rope rigging shrouds
    ctx.strokeStyle = 'rgba(223, 228, 234, 0.42)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, 18);
    ctx.lineTo(16, h - 10);
    ctx.moveTo(cx, 18);
    ctx.lineTo(w - 16, h - 10);
    ctx.stroke();

    // Heavy oak mainmast
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 3.4;
    ctx.fillStyle = '#6d4124';
    ctx.fillRect(cx - 7, 10, 14, h - 12);
    ctx.strokeRect(cx - 7, 10, 14, h - 12);

    // Billowing cream-and-crimson royal galleon mainsail!
    const sg = ctx.createLinearGradient(24, 48, w - 24, 195);
    sg.addColorStop(0, '#fff3d6');
    sg.addColorStop(1, '#eccc92');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.moveTo(26, 52);
    ctx.quadraticCurveTo(cx, 42, w - 26, 52);
    ctx.quadraticCurveTo(w - 8, 125, w - 30, 192);
    ctx.quadraticCurveTo(cx, 206, 30, 192);
    ctx.quadraticCurveTo(8, 125, 26, 52);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Bold crimson pirate cross-stripes & geometric skull crest
    ctx.fillStyle = 'rgba(235, 59, 90, 0.82)';
    ctx.beginPath();
    ctx.arc(cx, 122, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff9db';
    ctx.beginPath();
    ctx.arc(cx, 118, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(cx - 7, 128, 14, 8);
    ctx.fillStyle = '#0b0e1c';
    ctx.fillRect(cx - 7, 114, 4, 5);
    ctx.fillRect(cx + 3, 114, 4, 5);

    // Yardarm spar + fluttering crimson pennant at masthead
    ctx.fillStyle = '#8c532e';
    ctx.fillRect(18, 46, w - 36, 9);
    ctx.strokeRect(18, 46, w - 36, 9);

    ctx.fillStyle = '#ff4757';
    ctx.beginPath();
    ctx.moveTo(cx + 7, 12);
    ctx.lineTo(cx + 54, 20);
    ctx.lineTo(cx + 7, 29);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  makeHDCanvas(scene, 'deco_brazier', 48, 66, (ctx, w, h) => {
    const cx = w / 2;
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 2.6;

    // Roaring multi-layered plasma/magma flame!
    ctx.fillStyle = '#ff3f34';
    ctx.beginPath();
    ctx.moveTo(cx - 15, 36);
    ctx.quadraticCurveTo(cx - 18, 14, cx, 3);
    ctx.quadraticCurveTo(cx + 18, 14, cx + 15, 36);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffd32a';
    ctx.beginPath();
    ctx.moveTo(cx - 9, 36);
    ctx.quadraticCurveTo(cx - 10, 20, cx, 11);
    ctx.quadraticCurveTo(cx + 10, 20, cx + 9, 36);
    ctx.closePath();
    ctx.fill();

    // Obsidian & gold bowl + pedestal
    ctx.fillStyle = '#2c2c54';
    ctx.beginPath();
    ctx.moveTo(8, 34);
    ctx.lineTo(w - 8, 34);
    ctx.lineTo(w - 14, 48);
    ctx.lineTo(14, 48);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffd32a';
    ctx.fillRect(8, 33, w - 16, 4);
    ctx.fillStyle = '#1e272e';
    ctx.fillRect(cx - 8, 48, 16, h - 50);
    ctx.strokeRect(cx - 8, 48, 16, h - 50);
  });

  // 8. 2x HD High-Contrast Illuminated Tactical Optic Reticle, Trajectory Beads & Bounce Ring!
  // Designed so you NEVER lose track of your aim over any bright or dark background!
  makeHDCanvas(scene, 'ui_aim_reticle', 68, 68, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.lineCap = 'round';

    // Subtle dark smoked optic backing disc so center pip is 100% legible on bright skies/lava
    const bgG = ctx.createRadialGradient(cx, cy, 2, cx, cy, 24);
    bgG.addColorStop(0, 'rgba(5, 7, 18, 0.36)');
    bgG.addColorStop(0.75, 'rgba(5, 7, 18, 0.16)');
    bgG.addColorStop(1, 'rgba(5, 7, 18, 0)');
    ctx.fillStyle = bgG;
    ctx.beginPath();
    ctx.arc(cx, cy, 24, 0, Math.PI * 2);
    ctx.fill();

    // Heavy #050712 contrast outline + ultra-crisp white-tintable illuminated ring & 4 rangefinder posts
    for (const [lw, stroke] of [
      [6.4, '#050712'],
      [2.8, '#ffffff'],
    ] as const) {
      ctx.lineWidth = lw;
      ctx.strokeStyle = stroke;
      for (let q = 0; q < 4; q++) {
        const a0 = q * (Math.PI / 2) + 0.22;
        const a1 = (q + 1) * (Math.PI / 2) - 0.22;
        ctx.beginPath();
        ctx.arc(cx, cy, 20.5, a0, a1);
        ctx.stroke();
      }
      // 4 crisp tactical crosshair posts extending inward & outward
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        ctx.beginPath();
        ctx.moveTo(cx + dx * 9.5, cy + dy * 9.5);
        ctx.lineTo(cx + dx * 28.5, cy + dy * 28.5);
        ctx.stroke();
      }
    }

    // High-contrast bullseye center lock dot (Cyan P1 outer accent + pure white inner core!)
    ctx.strokeStyle = '#00f5d4';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 15.5);
    ctx.lineTo(cx + 15.5, cy);
    ctx.lineTo(cx, cy + 15.5);
    ctx.lineTo(cx - 15.5, cy);
    ctx.closePath();
    ctx.stroke();

    ctx.fillStyle = '#050712';
    ctx.beginPath();
    ctx.arc(cx, cy, 5.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
    ctx.fill();
  });

  // Distinct P2 Hexagonal Gold Optical Reticle (#066) so P1 & P2 never confuse crosshairs!
  makeHDCanvas(scene, 'ui_aim_reticle_p2', 68, 68, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const bgG = ctx.createRadialGradient(cx, cy, 2, cx, cy, 24);
    bgG.addColorStop(0, 'rgba(5, 7, 18, 0.36)');
    bgG.addColorStop(0.75, 'rgba(5, 7, 18, 0.16)');
    bgG.addColorStop(1, 'rgba(5, 7, 18, 0)');
    ctx.fillStyle = bgG;
    ctx.beginPath();
    ctx.arc(cx, cy, 24, 0, Math.PI * 2);
    ctx.fill();

    for (const [lw, stroke] of [
      [6.4, '#050712'],
      [2.8, '#ffd32a'],
    ] as const) {
      ctx.lineWidth = lw;
      ctx.strokeStyle = stroke;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const hx = cx + Math.cos(a) * 21;
        const hy = cy + Math.sin(a) * 21;
        if (i === 0) ctx.moveTo(hx, hy);
        else ctx.lineTo(hx, hy);
      }
      ctx.closePath();
      ctx.stroke();

      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        ctx.beginPath();
        ctx.moveTo(cx + dx * 10, cy + dy * 10);
        ctx.lineTo(cx + dx * 28.5, cy + dy * 28.5);
        ctx.stroke();
      }
    }

    ctx.fillStyle = '#050712';
    ctx.beginPath();
    ctx.arc(cx, cy, 5.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
    ctx.fill();
  });

  makeHDCanvas(scene, 'ui_aim_dot', 20, 20, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.fillStyle = '#050712';
    ctx.beginPath();
    ctx.arc(cx, cy, 7.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 4.6, 0, Math.PI * 2);
    ctx.fill();
  });

  makeHDCanvas(scene, 'ui_bounce_ring', 36, 36, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    for (const [lw, col] of [
      [5.6, '#050712'],
      [2.6, '#ffffff'],
    ] as const) {
      ctx.lineWidth = lw;
      ctx.strokeStyle = col;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 13);
      ctx.lineTo(cx + 13, cy);
      ctx.lineTo(cx, cy + 13);
      ctx.lineTo(cx - 13, cy);
      ctx.closePath();
      ctx.stroke();
    }
    ctx.fillStyle = '#050712';
    ctx.beginPath();
    ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 2.8, 0, Math.PI * 2);
    ctx.fill();
  });

  makeHDCanvas(scene, 'ui_piano_target', 76, 34, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2 + 2;
    for (const [lw, col] of [
      [5.2, '#090b18'],
      [2.5, '#ffd32a'],
    ] as const) {
      ctx.lineWidth = lw;
      ctx.strokeStyle = col;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 30, 10, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(cx, cy, 15, 5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Downward strike chevron above target ring
    ctx.fillStyle = '#ff4757';
    ctx.strokeStyle = '#090b18';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx - 8, 3);
    ctx.lineTo(cx + 8, 3);
    ctx.lineTo(cx, 13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  // ============================================================================
  // WEAPONS 17..24 (3x UHD Procedural Arsenal Expansion + Destruction FX Icons)
  // ============================================================================

  // 17. REALISTIC INDUSTRIAL NAPALM INCINERATOR RIFLE (weapon_flamethrower)
  makeHDCanvas(scene, 'weapon_flamethrower', 106, 50, (ctx) => {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.7;

    // Tubular steel stock & textured pistol grip
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.roundRect(5, 14, 22, 6, 2);
    ctx.roundRect(5, 13, 5, 16, 2);
    ctx.roundRect(24, 21, 9, 17, 3);
    ctx.fill();
    ctx.stroke();

    // Underslung pressurized crimson napalm fuel cylinder + brass valve & straps
    const tankG = ctx.createLinearGradient(0, 27, 0, 44);
    tankG.addColorStop(0, '#fca5a5');
    tankG.addColorStop(0.35, '#ef4444');
    tankG.addColorStop(1, '#7f1d1d');
    ctx.fillStyle = tankG;
    ctx.beginPath();
    ctx.roundRect(37, 27, 36, 16, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#eab308';
    ctx.fillRect(49, 27.5, 10, 15);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(43, 27, 3, 16);
    ctx.fillRect(63, 27, 3, 16);

    // Perforated blued-steel barrel heat-shroud with glowing internal combustion core!
    const shroudG = ctx.createLinearGradient(0, 10, 0, 25);
    shroudG.addColorStop(0, '#94a3b8');
    shroudG.addColorStop(0.5, '#334155');
    shroudG.addColorStop(1, '#0f172a');
    ctx.fillStyle = shroudG;
    ctx.beginPath();
    ctx.roundRect(26, 11, 58, 14, 3);
    ctx.fill();
    ctx.stroke();
    for (let vx = 44; vx <= 74; vx += 7.5) {
      ctx.fillStyle = '#fb923c';
      ctx.fillRect(vx, 14, 4.5, 8);
    }

    // Brass nozzle collar + angled piezo pilot igniter rod + blue-amber pilot flame!
    ctx.fillStyle = '#d4af37';
    ctx.fillRect(84, 12, 8, 12);
    ctx.strokeRect(84, 12, 8, 12);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(78, 25);
    ctx.lineTo(94, 24);
    ctx.lineTo(97, 20);
    ctx.stroke();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(98, 17, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(100, 16, 2.5, 0, Math.PI * 2);
    ctx.fill();
  });

  const drawDragonFireball = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    frame: 0 | 1
  ) => {
    const cy = h / 2;
    const flick = frame === 0 ? -3.5 : 3.5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 3.5;
    // Outer crimson-orange roaring flame silhouette
    ctx.fillStyle = '#ff4757';
    ctx.beginPath();
    ctx.moveTo(3, cy + flick * 0.6);
    ctx.lineTo(14, 4);
    ctx.lineTo(10, cy - 3);
    ctx.lineTo(26, 2.5);
    ctx.quadraticCurveTo(w - 2, 3, w - 3, cy);
    ctx.quadraticCurveTo(w - 2, h - 3, 26, h - 2.5);
    ctx.lineTo(10, cy + 3);
    ctx.lineTo(14, h - 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Mid cel amber core
    ctx.fillStyle = '#ffa502';
    ctx.beginPath();
    ctx.moveTo(11, cy - flick * 0.4);
    ctx.quadraticCurveTo(28, 6, w - 6, cy);
    ctx.quadraticCurveTo(28, h - 6, 11, cy - flick * 0.4);
    ctx.closePath();
    ctx.fill();

    // White-yellow inner plasma pearl + PX spark blocks
    ctx.fillStyle = '#fff200';
    ctx.beginPath();
    ctx.arc(w - 14, cy, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(w - 16, cy - 3, 6, 4);
  };
  makeHDCanvas(scene, 'fx_fireball', 46, 30, (ctx, w, h) =>
    drawDragonFireball(ctx, w, h, 0)
  );
  makeHDCanvas(scene, 'fx_fireball_1', 46, 30, (ctx, w, h) =>
    drawDragonFireball(ctx, w, h, 1)
  );

  // 18. REALISTIC HEAVY HYDRAULIC TUNNEL-BORING AUGER RIG (weapon_drill)
  makeHDCanvas(scene, 'weapon_drill', 106, 54, (ctx, _w, h) => {
    const cy = h / 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.8;

    // Rear dual-grip roll-cage handle
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.roundRect(4, cy - 13, 12, 26, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#070914';
    ctx.fillRect(7, cy - 8, 4, 16);

    // Armored CAT-yellow planetary gearbox housing + hydraulic piston & louvers
    const yg = ctx.createLinearGradient(0, cy - 17, 0, cy + 17);
    yg.addColorStop(0, '#fef08a');
    yg.addColorStop(0.35, '#eab308');
    yg.addColorStop(1, '#854d0e');
    ctx.fillStyle = yg;
    ctx.beginPath();
    ctx.roundRect(15, cy - 16, 34, 32, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#1e293b';
    for (let ly = cy - 11; ly <= cy + 7; ly += 6) {
      ctx.fillRect(21, ly, 12, 3);
    }
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(36, cy - 14, 10, 28);
    ctx.strokeRect(36, cy - 14, 10, 28);

    // Stepped helical tungsten-carbide rock-boring cone with machined spiral flutes!
    const bitG = ctx.createLinearGradient(48, cy - 18, 98, cy + 18);
    bitG.addColorStop(0, '#ffffff');
    bitG.addColorStop(0.35, '#cbd5e1');
    bitG.addColorStop(0.75, '#64748b');
    bitG.addColorStop(1, '#1e293b');
    ctx.fillStyle = bitG;
    ctx.beginPath();
    ctx.moveTo(48, cy - 18);
    ctx.lineTo(102, cy);
    ctx.lineTo(48, cy + 18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.6;
    for (let x = 54; x <= 88; x += 9) {
      const span = ((102 - x) / 54) * 16;
      ctx.beginPath();
      ctx.moveTo(x, cy - span);
      ctx.lineTo(x + 6, cy + span);
      ctx.stroke();
    }
  });

  // 19. REALISTIC 40MM SIX-SHOT ROTARY MORTAR LAUNCHER (weapon_gravity_bomb)
  // Directly inspired by ref_rotary_grenade.png: collapsible skeletal stock, finger-groove
  // grip, fluted 6-chamber revolving cylinder with brass-base mortar shells, ladder sight & foregrip!
  makeHDCanvas(scene, 'weapon_gravity_bomb', 106, 52, (ctx) => {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.6;

    // Collapsible twin-rod brushed steel skeletal stock + textured grips
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.roundRect(8, 17, 22, 4, 1.5);
    ctx.roundRect(8, 26, 20, 4, 1.5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.roundRect(4, 16, 5, 18, 2);
    ctx.roundRect(24, 24, 9, 19, 3);
    ctx.roundRect(75, 27, 8, 18, 3);
    ctx.fill();
    ctx.stroke();

    // Receiver + top-strap steel bridge frame with brass pins
    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.roundRect(26, 14, 14, 14, 3);
    ctx.roundRect(38, 11, 29, 4, 2);
    ctx.fill();
    ctx.stroke();

    // Fluted 6-chamber revolving cylinder with brass shell bases & orange mortar tips!
    const cylG = ctx.createLinearGradient(0, 15, 0, 36);
    cylG.addColorStop(0, '#64748b');
    cylG.addColorStop(0.5, '#334155');
    cylG.addColorStop(1, '#0f172a');
    ctx.fillStyle = cylG;
    ctx.beginPath();
    ctx.roundRect(39, 15, 26, 21, 3);
    ctx.fill();
    ctx.stroke();
    for (const sy of [17, 23.5, 30]) {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(41, sy, 16, 4.2);
      ctx.fillStyle = '#d4af37';
      ctx.fillRect(57, sy, 3, 4.2);
      ctx.fillStyle = '#f97316';
      ctx.fillRect(60, sy, 4, 4.2);
    }

    // Ventilated picatinny barrel shroud + flip-up ladder quadrant sight!
    ctx.fillStyle = cylG;
    ctx.beginPath();
    ctx.roundRect(65, 15, 34, 13, 2.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    for (let vx = 70; vx <= 90; vx += 6) {
      ctx.fillRect(vx, 17, 3.5, 3);
    }
    // Flip-up ladder sight
    ctx.fillStyle = '#64748b';
    ctx.fillRect(72, 4, 4, 11);
    ctx.strokeRect(72, 4, 4, 11);
  });

  // Realistic 40mm Spun-Brass & Olive-Drab HEDP Rifled Grenade Shell (fx_mortar_shell)!
  makeHDCanvas(scene, 'fx_mortar_shell', 40, 22, (ctx, w, h) => {
    const cy = h / 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.6;

    // Olive-drab steel casing Skirt + copper rifling driving band
    const bodyG = ctx.createLinearGradient(0, cy - 7, 0, cy + 7);
    bodyG.addColorStop(0, '#8a9a73');
    bodyG.addColorStop(0.5, '#4b5938');
    bodyG.addColorStop(1, '#1f2617');
    ctx.fillStyle = bodyG;
    ctx.beginPath();
    ctx.roundRect(3, cy - 6.8, 19, 13.6, 2);
    ctx.fill();
    ctx.stroke();

    // Copper driving band
    ctx.fillStyle = '#ea580c';
    ctx.fillRect(8, cy - 6.6, 3.2, 13.2);

    // Anodized gold-brass M433 HEDP ogive warhead dome + orange impact tip!
    const domeG = ctx.createLinearGradient(0, cy - 7, 0, cy + 7);
    domeG.addColorStop(0, '#fef08a');
    domeG.addColorStop(0.45, '#eab308');
    domeG.addColorStop(1, '#854d0e');
    ctx.fillStyle = domeG;
    ctx.beginPath();
    ctx.moveTo(21, cy - 6.8);
    ctx.quadraticCurveTo(w - 2, cy - 5.5, w - 2.5, cy);
    ctx.quadraticCurveTo(w - 2, cy + 5.5, 21, cy + 6.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.arc(w - 5.5, cy, 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(12, cy - 4.8, 16, 1.6);
  });

  // 20. REALISTIC TRI-WING CARBON-TITANIUM AERODYNAMIC GLAIVE (weapon_boomerang_blade)
  const drawGlaive = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.7;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      // Honed titanium leading edge
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(2, -6);
      ctx.quadraticCurveTo(18, -24, 29, -4);
      ctx.quadraticCurveTo(16, 5, 2, 5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Anodized cyan-carbon inner fuller
      ctx.fillStyle = '#0891b2';
      ctx.beginPath();
      ctx.moveTo(7, -4);
      ctx.quadraticCurveTo(16, -13, 22, -4);
      ctx.lineTo(10, 1);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(cx, cy, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#eab308';
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();
  };
  makeHDCanvas(scene, 'weapon_boomerang_blade', 68, 68, drawGlaive);
  makeHDCanvas(scene, 'fx_gale_glaive', 62, 62, drawGlaive);

  // 21. REALISTIC SUB-ZERO ROTARY CRYO-GRENADE LAUNCHER (weapon_cryo_bomb)
  makeHDCanvas(scene, 'weapon_cryo_bomb', 106, 50, (ctx) => {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.6;

    // Brushed titanium skeletal stock + pistol grip + foregrip
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.roundRect(5, 15, 22, 6, 2);
    ctx.roundRect(5, 14, 5, 17, 2);
    ctx.roundRect(24, 22, 9, 18, 3);
    ctx.roundRect(74, 26, 8, 16, 3);
    ctx.fill();
    ctx.stroke();

    // Armored rotary drum housing 3 visible glowing liquid-nitrogen cryo cells!
    ctx.fillStyle = '#1e3a8a';
    ctx.beginPath();
    ctx.roundRect(37, 12, 27, 23, 4);
    ctx.fill();
    ctx.stroke();
    for (const sy of [15, 21.5, 28]) {
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(40, sy, 17, 4.2);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(43, sy + 1, 9, 1.8);
      ctx.fillStyle = '#d4af37';
      ctx.fillRect(57, sy, 4, 4.2);
    }

    // Frosted stainless ventilated barrel + ladder sight
    const bG = ctx.createLinearGradient(0, 14, 0, 27);
    bG.addColorStop(0, '#f8fafc');
    bG.addColorStop(0.5, '#94a3b8');
    bG.addColorStop(1, '#334155');
    ctx.fillStyle = bG;
    ctx.beginPath();
    ctx.roundRect(64, 14, 34, 13, 2.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    for (let vx = 69; vx <= 89; vx += 6) {
      ctx.fillRect(vx, 16.5, 3.5, 3);
    }
  });

  // Realistic Brushed-Titanium Liquid-Nitrogen 40mm Cryo Canister Grenade (fx_cryo_grenade)!
  makeHDCanvas(scene, 'fx_cryo_grenade', 38, 22, (ctx, w, h) => {
    const cy = h / 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.5;

    const canG = ctx.createLinearGradient(0, cy - 7, 0, cy + 7);
    canG.addColorStop(0, '#f8fafc');
    canG.addColorStop(0.5, '#94a3b8');
    canG.addColorStop(1, '#334155');
    ctx.fillStyle = canG;
    ctx.beginPath();
    ctx.roundRect(3, cy - 6.8, 24, 13.6, 3);
    ctx.fill();
    ctx.stroke();

    // Glowing sub-zero liquid-nitrogen core window + brass impact nose fuse
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(8, cy - 3.6, 14, 7.2);
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(9.5, cy - 2.0, 11, 2.2);

    ctx.fillStyle = '#eab308';
    ctx.beginPath();
    ctx.moveTo(27, cy - 5.5);
    ctx.quadraticCurveTo(w - 2, cy, 27, cy + 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  // 22. REALISTIC TWIN-YOKE ELECTROMAGNETIC PLASMA-ORB CANNON (weapon_shock_cannon)
  makeHDCanvas(scene, 'weapon_shock_cannon', 108, 50, (ctx, _w, h) => {
    const cy = h / 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.7;

    // Bullpup polymer stock & angled grip
    ctx.fillStyle = '#1e2430';
    ctx.beginPath();
    ctx.moveTo(5, cy - 10);
    ctx.lineTo(54, cy - 11);
    ctx.lineTo(54, cy + 7);
    ctx.lineTo(35, cy + 7);
    ctx.lineTo(30, cy + 20);
    ctx.lineTo(22, cy + 20);
    ctx.lineTo(25, cy + 7);
    ctx.lineTo(5, cy + 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Gunmetal capacitor bank + copper busbars + LED charge meter
    ctx.fillStyle = '#3b4252';
    ctx.beginPath();
    ctx.roundRect(24, cy - 12, 36, 17, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#d97706';
    ctx.fillRect(54, cy - 9, 8, 11);
    for (let lx = 30; lx <= 44; lx += 4.5) {
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(lx, cy - 6, 2.8, 6);
    }

    // Twin cantilevered tungsten rail yokes + live ball-lightning core!
    const yokeG = ctx.createLinearGradient(0, cy - 16, 0, cy + 16);
    yokeG.addColorStop(0, '#cbd5e1');
    yokeG.addColorStop(0.5, '#64748b');
    yokeG.addColorStop(1, '#1e293b');
    ctx.fillStyle = yokeG;
    ctx.fillRect(60, cy - 15, 38, 6.5);
    ctx.strokeRect(60, cy - 15, 38, 6.5);
    ctx.fillRect(60, cy + 6.5, 38, 6.5);
    ctx.strokeRect(60, cy + 6.5, 38, 6.5);

    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(84, cy - 1, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(84, cy - 1, 3.8, 0, Math.PI * 2);
    ctx.fill();
  });

  const drawShockOrb = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    frame: 0 | 1
  ) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.lineJoin = 'round';
    // Outer jagged lightning spikes with bold #070914 ink outline!
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 3.4;
    ctx.fillStyle = '#1e90ff';
    ctx.beginPath();
    const spikes = 10;
    for (let i = 0; i < spikes * 2; i++) {
      const a = (i * Math.PI) / spikes + (frame === 1 ? 0.31 : 0);
      const r = i % 2 === 0 ? 21 : 13.5;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Bright cyan inner ring + white-yellow crackling bolt
    ctx.fillStyle = '#74f2ff';
    ctx.beginPath();
    ctx.arc(cx, cy, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff200';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    if (frame === 0) {
      ctx.moveTo(cx - 12, cy - 5);
      ctx.lineTo(cx - 2, cy + 4);
      ctx.lineTo(cx + 4, cy - 6);
      ctx.lineTo(cx + 13, cy + 5);
    } else {
      ctx.moveTo(cx - 11, cy + 6);
      ctx.lineTo(cx - 3, cy - 5);
      ctx.lineTo(cx + 5, cy + 4);
      ctx.lineTo(cx + 12, cy - 6);
    }
    ctx.stroke();
  };
  makeHDCanvas(scene, 'fx_shock_orb', 48, 48, (ctx, w, h) =>
    drawShockOrb(ctx, w, h, 0)
  );
  makeHDCanvas(scene, 'fx_shock_orb_1', 48, 48, (ctx, w, h) =>
    drawShockOrb(ctx, w, h, 1)
  );

  // 23. REALISTIC PNEUMATIC PANTOGRAPH PISTON IMPACT RAM (weapon_spring_boxing)
  makeHDCanvas(scene, 'weapon_spring_boxing', 106, 50, (ctx, _w, h) => {
    const cy = h / 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.7;

    // Bolted steel wrist chassis + pressurized green CO2 cylinder
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.roundRect(5, cy - 14, 20, 28, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#10b981';
    ctx.beginPath();
    ctx.roundRect(9, cy - 10, 12, 20, 3);
    ctx.fill();
    ctx.stroke();

    // Central chrome hydraulic piston rod + riveted steel pantograph scissor linkage
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(25, cy - 2.5, 40, 5);
    ctx.strokeRect(25, cy - 2.5, 40, 5);

    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 3.8;
    for (let x = 25; x <= 53; x += 13) {
      ctx.beginPath();
      ctx.moveTo(x, cy - 10);
      ctx.lineTo(x + 13, cy + 10);
      ctx.moveTo(x, cy + 10);
      ctx.lineTo(x + 13, cy - 10);
      ctx.stroke();
    }
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.8;
    for (let x = 25; x <= 53; x += 13) {
      ctx.beginPath();
      ctx.moveTo(x, cy - 10);
      ctx.lineTo(x + 13, cy + 10);
      ctx.moveTo(x, cy + 10);
      ctx.lineTo(x + 13, cy - 10);
      ctx.stroke();
    }

    // Stitched oxblood-leather & steel-plated weighted boxing impact head!
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.8;
    ctx.fillStyle = '#64748b';
    ctx.fillRect(64, cy - 12, 7, 24);
    ctx.strokeRect(64, cy - 12, 7, 24);

    const gloveG = ctx.createRadialGradient(78, cy - 6, 3, 82, cy, 18);
    gloveG.addColorStop(0, '#fca5a5');
    gloveG.addColorStop(0.45, '#dc2626');
    gloveG.addColorStop(1, '#7f1d1d');
    ctx.fillStyle = gloveG;
    ctx.beginPath();
    ctx.roundRect(70, cy - 15, 28, 30, 11);
    ctx.fill();
    ctx.stroke();
    // Thumb pad + brass knuckle studs
    ctx.fillStyle = '#b91c1c';
    ctx.beginPath();
    ctx.roundRect(72, cy - 17, 13, 9, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#eab308';
    for (const ky of [cy - 8, cy, cy + 8]) {
      ctx.fillRect(94, ky - 1.5, 4, 3);
    }
  });

  // 24. REALISTIC BRASS ARMILLARY ASTROLABE & DAMASCUS SOLAR LANCE (weapon_meteor_staff)
  makeHDCanvas(scene, 'weapon_meteor_staff', 108, 50, (ctx, _w, h) => {
    const cy = h / 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.7;

    // Fluted obsidian-steel polearm shaft + leather grip & brass rings
    const shaftG = ctx.createLinearGradient(0, cy - 5, 0, cy + 5);
    shaftG.addColorStop(0, '#64748b');
    shaftG.addColorStop(0.5, '#1e293b');
    shaftG.addColorStop(1, '#090d16');
    ctx.fillStyle = shaftG;
    ctx.beginPath();
    ctx.roundRect(6, cy - 4.5, 62, 9, 3);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#d4af37';
    for (const rx of [12, 36, 62]) {
      ctx.fillRect(rx, cy - 6, 5, 12);
      ctx.strokeRect(rx, cy - 6, 5, 12);
    }

    // Forged brass crescent cradle + multi-ringed celestial armillary sphere!
    const sx = 84;
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.arc(sx, cy, 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 2.0;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(sx, cy, 16, 6.5, 0.55, 0, Math.PI * 2);
    ctx.ellipse(sx, cy, 16, 6.5, -0.55, 0, Math.PI * 2);
    ctx.stroke();

    // Incandescent solar core suspended inside astrolabe
    const sunG = ctx.createRadialGradient(sx - 2, cy - 2, 1, sx, cy, 9);
    sunG.addColorStop(0, '#ffffff');
    sunG.addColorStop(0.45, '#fef08a');
    sunG.addColorStop(1, '#ea580c');
    ctx.fillStyle = sunG;
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(sx, cy, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });

  makeHDCanvas(scene, 'fx_solar_meteor', 62, 62, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const glow = ctx.createRadialGradient(cx, cy, 6, cx, cy, 29);
    glow.addColorStop(0, '#fff200');
    glow.addColorStop(0.55, '#ff5e00');
    glow.addColorStop(1, 'rgba(255,71,87,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, 29, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 3;
    ctx.fillStyle = '#3b1e2e';
    ctx.beginPath();
    for (let i = 0; i < 7; i++) {
      const a = (i * Math.PI * 2) / 7;
      const r = i % 2 === 0 ? 18 : 14;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Molten cracks inside meteor
    ctx.strokeStyle = '#ffd32a';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy - 4);
    ctx.lineTo(cx + 2, cy + 2);
    ctx.lineTo(cx + 9, cy - 5);
    ctx.moveTo(cx + 2, cy + 2);
    ctx.lineTo(cx - 2, cy + 10);
    ctx.stroke();
  });

  // Helper: subtle 2x2 pixel-art dither highlight/shadow strip for crisp hybrid pixel+stylized ordnance
  const drawPixelDitherStrip = (
    ctx: CanvasRenderingContext2D,
    x0: number,
    y0: number,
    w: number,
    h: number,
    color: string,
    step = 2
  ) => {
    ctx.fillStyle = color;
    for (let py = 0; py < h; py += step) {
      for (let px = ((py / step) & 1) * step; px < w; px += step * 2) {
        ctx.fillRect(x0 + px, y0 + py, step, step);
      }
    }
  };

  // 25. REALISTIC + PIXEL-STYLIZED HYDRA-4 SHOULDER MICRO-MISSILE POD (weapon_homing_pod)
  makeHDCanvas(scene, 'weapon_homing_pod', 110, 54, (ctx, _w, h) => {
    const cy = h / 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.7;

    // Rear Venturi exhaust cone
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(4, cy - 13);
    ctx.lineTo(14, cy - 10);
    ctx.lineTo(14, cy + 10);
    ctx.lineTo(4, cy + 13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Contoured pistol grip & trigger guard under pod
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.roundRect(38, cy + 8, 13, 16, 3);
    ctx.fill();
    ctx.stroke();

    // Main MIL-STD olive-drab & gunmetal rectangular quad-tube pod
    const podG = ctx.createLinearGradient(0, cy - 14, 0, cy + 12);
    podG.addColorStop(0, '#6b7f52');
    podG.addColorStop(0.42, '#4b5d38');
    podG.addColorStop(0.78, '#2d3a22');
    podG.addColorStop(1, '#1b2415');
    ctx.fillStyle = podG;
    ctx.beginPath();
    ctx.roundRect(12, cy - 14, 78, 25, 4);
    ctx.fill();
    ctx.stroke();

    // Hybrid pixel-art dither shading along upper & lower armor bevels!
    drawPixelDitherStrip(ctx, 16, cy - 12, 68, 4, 'rgba(217,249,157,0.38)', 2);
    drawPixelDitherStrip(ctx, 16, cy + 5, 68, 4, 'rgba(7,9,20,0.42)', 2);

    // Yellow-black ordnance hazard band
    ctx.fillStyle = '#facc15';
    ctx.fillRect(24, cy - 13, 8, 23);
    ctx.fillStyle = '#070914';
    for (let sy = -12; sy <= 6; sy += 6) {
      ctx.fillRect(24, cy + sy, 8, 3);
    }

    // Front heavy gunmetal muzzle cluster with twin visible crimson seeker warheads!
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.roundRect(84, cy - 15, 16, 27, 3);
    ctx.fill();
    ctx.stroke();
    for (const ty of [cy - 8, cy + 4]) {
      ctx.fillStyle = '#090d16';
      ctx.beginPath();
      ctx.arc(96, ty, 4.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff4757';
      ctx.beginPath();
      ctx.arc(97.5, ty, 3.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(97, ty - 2, 2, 2);
    }

    // Top-mounted AN/PEQ Laser Targeter Pod with glowing ruby lock-on lens!
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.roundRect(50, cy - 22, 28, 9, 2.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ff4757';
    ctx.fillRect(74, cy - 20, 4, 5);
    ctx.fillStyle = '#2ed573';
    ctx.fillRect(54, cy - 19, 4, 3);
  });

  // Fin-Stabilized Heat-Seeking Micro-Missile (fx_micro_missile)
  makeHDCanvas(scene, 'fx_micro_missile', 46, 22, (ctx, _w, h) => {
    const cy = h / 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.2;

    // White-hot thruster flame plume
    const flameG = ctx.createLinearGradient(0, cy, 14, cy);
    flameG.addColorStop(0, 'rgba(255,71,87,0)');
    flameG.addColorStop(0.45, '#ff6b35');
    flameG.addColorStop(1, '#fff7ae');
    ctx.fillStyle = flameG;
    ctx.beginPath();
    ctx.moveTo(1, cy);
    ctx.lineTo(13, cy - 5);
    ctx.lineTo(13, cy + 5);
    ctx.closePath();
    ctx.fill();

    // Cruciform gunmetal tail fins
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.moveTo(12, cy - 8);
    ctx.lineTo(20, cy - 4);
    ctx.lineTo(20, cy + 4);
    ctx.lineTo(12, cy + 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Brushed white-steel fuselage + pixel dither highlight
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.roundRect(13, cy - 4.5, 21, 9, 2);
    ctx.fill();
    ctx.stroke();
    drawPixelDitherStrip(ctx, 15, cy + 1, 17, 2, 'rgba(51,65,85,0.45)', 2);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(24, cy - 4, 3, 8);

    // Crimson IR seeker nosecone
    ctx.fillStyle = '#ff4757';
    ctx.beginPath();
    ctx.moveTo(33, cy - 4.5);
    ctx.lineTo(44, cy);
    ctx.lineTo(33, cy + 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(36, cy - 2, 3, 2);
  });

  // 26. REALISTIC + PIXEL-STYLIZED MK-14 BULLPUP TRACKER SMART-CARBINE (weapon_smart_rifle)
  makeHDCanvas(scene, 'weapon_smart_rifle', 112, 50, (ctx, _w, h) => {
    const cy = h / 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.6;

    // Rear bullpup curved polymer magazine (showing brass cartridges!)
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.moveTo(18, cy + 5);
    ctx.lineTo(28, cy + 5);
    ctx.lineTo(25, cy + 21);
    ctx.lineTo(14, cy + 19);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#facc15';
    ctx.fillRect(19, cy + 9, 4, 7);

    // Pistol grip + angled tactical foregrip
    ctx.fillStyle = '#27272a';
    ctx.beginPath();
    ctx.roundRect(40, cy + 6, 11, 15, 2.5);
    ctx.roundRect(63, cy + 5, 11, 11, 2.5);
    ctx.fill();
    ctx.stroke();

    // Desert-Tan (FDE) lower bullpup chassis with pixel-art dither bevel
    const stockG = ctx.createLinearGradient(0, cy - 7, 0, cy + 9);
    stockG.addColorStop(0, '#d6bc8b');
    stockG.addColorStop(0.55, '#a68a56');
    stockG.addColorStop(1, '#5c4928');
    ctx.fillStyle = stockG;
    ctx.beginPath();
    ctx.roundRect(6, cy - 6, 68, 14, 3);
    ctx.fill();
    ctx.stroke();
    drawPixelDitherStrip(ctx, 10, cy - 5, 58, 2, 'rgba(254,249,195,0.45)', 2);

    // Matte gunmetal upper receiver & ported smart-barrel shroud
    const upG = ctx.createLinearGradient(0, cy - 13, 0, cy - 2);
    upG.addColorStop(0, '#64748b');
    upG.addColorStop(0.5, '#334155');
    upG.addColorStop(1, '#0f172a');
    ctx.fillStyle = upG;
    ctx.beginPath();
    ctx.roundRect(14, cy - 13, 74, 9, 2);
    ctx.fill();
    ctx.stroke();

    // Pixel-stepped Picatinny rail teeth
    ctx.fillStyle = '#070914';
    for (let rx = 20; rx <= 78; rx += 5) {
      ctx.fillRect(rx, cy - 15, 3, 2);
    }

    // Fluted supersonic barrel + ported compensator brake
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.roundRect(86, cy - 10, 21, 6, 1.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#2ed573';
    ctx.fillRect(101, cy - 9, 4, 4);

    // Under-barrel green smart-lock laser module
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.roundRect(76, cy - 2, 16, 6, 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#2ed573';
    ctx.fillRect(89, cy - 1, 3, 4);

    // Holographic EOTech Smart Optic with glowing emerald pixel lens!
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.roundRect(42, cy - 23, 22, 10, 2.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#2ed573';
    ctx.fillRect(46, cy - 21, 14, 6);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(52, cy - 19, 2, 2);
  });

  // 27. REALISTIC + PIXEL-STYLIZED GAU-8 VULCAN 6-BARREL ROTARY GATLING (weapon_minigun)
  makeHDCanvas(scene, 'weapon_minigun', 114, 54, (ctx, _w, h) => {
    const cy = h / 2 + 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.6;

    // Articulated golden brass ammo belt hanging beneath drum!
    for (let bi = 0; bi < 5; bi++) {
      const bx = 28 + bi * 5.2;
      const by = cy + 9 + Math.sin(bi * 0.7) * 2.5;
      ctx.fillStyle = '#eab308';
      ctx.fillRect(bx, by, 4, 9);
      ctx.strokeRect(bx, by, 4, 9);
      ctx.fillStyle = '#b45309';
      ctx.fillRect(bx, by + 6, 4, 3);
    }

    // Top chainsaw carry handle & rear spade grip
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(24, cy - 10);
    ctx.lineTo(28, cy - 21);
    ctx.lineTo(52, cy - 21);
    ctx.lineTo(56, cy - 10);
    ctx.stroke();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2.0;
    ctx.stroke();
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.6;

    // Heavy electric drive motor drum with pixel-dithered cylindrical sheen
    const drumG = ctx.createLinearGradient(0, cy - 13, 0, cy + 13);
    drumG.addColorStop(0, '#64748b');
    drumG.addColorStop(0.45, '#334155');
    drumG.addColorStop(1, '#0f172a');
    ctx.fillStyle = drumG;
    ctx.beginPath();
    ctx.roundRect(8, cy - 12, 44, 24, 5);
    ctx.fill();
    ctx.stroke();
    drawPixelDitherStrip(ctx, 12, cy - 10, 36, 4, 'rgba(226,232,240,0.38)', 2);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(16, cy - 11, 5, 22);

    // 6-Barrel Rotary Cluster (3 visible stacked steel tubes + heat-blued muzzle tips!)
    for (const byOff of [-8, -1, 6]) {
      const bG = ctx.createLinearGradient(52, 0, 108, 0);
      bG.addColorStop(0, '#cbd5e1');
      bG.addColorStop(0.7, '#64748b');
      bG.addColorStop(0.9, '#3b82f6');
      bG.addColorStop(1, '#f97316');
      ctx.fillStyle = bG;
      ctx.beginPath();
      ctx.roundRect(50, cy + byOff - 2.2, 58, 4.4, 1.5);
      ctx.fill();
      ctx.stroke();
    }

    // Twin perforated rotary barrel-clamp discs
    for (const cxClamp of [74, 98]) {
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.roundRect(cxClamp, cy - 11, 6, 22, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#facc15';
      ctx.fillRect(cxClamp + 1.5, cy - 7, 3, 3);
      ctx.fillRect(cxClamp + 1.5, cy + 4, 3, 3);
    }
  });

  // 28. REALISTIC + PIXEL-STYLIZED MURAMASA GUNBLADE REVOLVER KATANA (weapon_katana_gun)
  makeHDCanvas(scene, 'weapon_katana_gun', 114, 50, (ctx, _w, h) => {
    const cy = h / 2 + 1;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.5;

    // Crimson diamond-wrapped Tsuka-ito revolver-katana grip + pommel tassel
    ctx.fillStyle = '#7f1d1d';
    ctx.beginPath();
    ctx.moveTo(6, cy + 12);
    ctx.lineTo(24, cy - 2);
    ctx.lineTo(31, cy + 5);
    ctx.lineTo(14, cy + 19);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ef4444';
    for (let gi = 0; gi < 3; gi++) {
      ctx.fillRect(12 + gi * 5, cy + 11 - gi * 4, 3, 3);
    }

    // Ornate 6-shot fluted brass .44 Magnum revolver cylinder built into receiver!
    const cylG = ctx.createLinearGradient(0, cy - 9, 0, cy + 5);
    cylG.addColorStop(0, '#fef08a');
    cylG.addColorStop(0.5, '#eab308');
    cylG.addColorStop(1, '#854d0e');
    ctx.fillStyle = cylG;
    ctx.beginPath();
    ctx.roundRect(24, cy - 9, 18, 12, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#422006';
    ctx.fillRect(27, cy - 6, 12, 2.5);
    ctx.fillRect(27, cy - 1, 12, 2.5);

    // Brass tsuba handguard
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.roundRect(42, cy - 13, 5, 22, 2);
    ctx.fill();
    ctx.stroke();

    // Forged folded-steel curved Katana blade + pixel-art gleaming Hamon temper wave!
    const bladeG = ctx.createLinearGradient(46, cy - 10, 110, cy + 4);
    bladeG.addColorStop(0, '#cbd5e1');
    bladeG.addColorStop(0.5, '#f8fafc');
    bladeG.addColorStop(1, '#7dd3fc');
    ctx.fillStyle = bladeG;
    ctx.beginPath();
    ctx.moveTo(47, cy - 7);
    ctx.quadraticCurveTo(80, cy - 9, 111, cy - 12);
    ctx.lineTo(105, cy + 1);
    ctx.quadraticCurveTo(76, cy + 2, 47, cy + 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Pixel-stepped gleaming white/cyan Hamon edge highlights + upper gun barrel port!
    drawPixelDitherStrip(ctx, 50, cy - 3, 52, 2, '#38bdf8', 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(52, cy - 6, 48, 2);
    ctx.fillStyle = '#334155';
    ctx.fillRect(47, cy - 10, 22, 4);
    ctx.strokeRect(47, cy - 10, 22, 4);
  });

  // Sonic Iaido Crescent Shockwave (fx_crescent_slash)
  makeHDCanvas(scene, 'fx_crescent_slash', 54, 64, (ctx, w, h) => {
    const cx = w * 0.36;
    const cy = h / 2;
    const glow = ctx.createRadialGradient(cx + 8, cy, 4, cx + 8, cy, 30);
    glow.addColorStop(0, 'rgba(255,255,255,0.95)');
    glow.addColorStop(0.5, 'rgba(56,189,248,0.75)');
    glow.addColorStop(1, 'rgba(56,189,248,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx + 8, cy, 29, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.6;
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.arc(cx, cy, 26, -1.18, 1.18, false);
    ctx.arc(cx - 10, cy, 23, 0.98, -0.98, true);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    drawPixelDitherStrip(ctx, cx + 12, cy - 16, 8, 32, '#facc15', 2);
  });

  // Tactical HUD Lock-On Target Diamond (ui_lock_diamond)
  makeHDCanvas(scene, 'ui_lock_diamond', 56, 56, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    // Bold dark backdrop diamond + crisp white-tintable pixel corner brackets!
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 5.2;
    ctx.beginPath();
    ctx.moveTo(cx, 5);
    ctx.lineTo(w - 5, cy);
    ctx.lineTo(cx, h - 5);
    ctx.lineTo(5, cy);
    ctx.closePath();
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Inner pixel corner ticks
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - 2, 10, 4, 5);
    ctx.fillRect(cx - 2, h - 15, 4, 5);
    ctx.fillRect(10, cy - 2, 5, 4);
    ctx.fillRect(w - 15, cy - 2, 5, 4);
  });

  // Structural Collapse Rubble Boulder (fx_rubble_chunk)
  makeHDCanvas(scene, 'fx_rubble_chunk', 42, 36, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 3;
    ctx.fillStyle = '#57606f';
    ctx.beginPath();
    ctx.moveTo(cx - 16, cy - 6);
    ctx.lineTo(cx - 5, cy - 15);
    ctx.lineTo(cx + 14, cy - 11);
    ctx.lineTo(cx + 18, cy + 5);
    ctx.lineTo(cx + 6, cy + 14);
    ctx.lineTo(cx - 13, cy + 11);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#a4b0be';
    ctx.beginPath();
    ctx.moveTo(cx - 11, cy - 5);
    ctx.lineTo(cx - 3, cy - 11);
    ctx.lineTo(cx + 9, cy - 7);
    ctx.lineTo(cx + 2, cy + 1);
    ctx.closePath();
    ctx.fill();
  });

  // P1 Unmistakable Ground Hero Ring (ui_p1_beacon) + Directional Threat Arc (ui_hurt_arc)
  makeHDCanvas(scene, 'ui_p1_beacon', 92, 30, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.strokeStyle = '#090b18';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 38, 10, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#00f5d4';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 38, 10, 0, 0, Math.PI * 2);
    ctx.stroke();
  });

  makeHDCanvas(scene, 'ui_hurt_arc', 112, 112, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.strokeStyle = '#ff4757';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, 46, -0.52, 0.52);
    ctx.stroke();
    // Sharp directional pointer chevron pointing toward attacker/hazard!
    ctx.fillStyle = '#ffd32a';
    ctx.strokeStyle = '#090b18';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(w - 2, cy);
    ctx.lineTo(w - 14, cy - 8);
    ctx.lineTo(w - 14, cy + 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  // Custom Procedural Hazard Icons for "HOW I LOST HP" Damage Attribution Feed!
  makeHDCanvas(scene, 'ui_ico_hazard_tnt', 32, 32, (ctx, w, h) => {
    ctx.fillStyle = '#ff4757';
    ctx.strokeStyle = '#090b18';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(6, 6, w - 12, h - 10, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffd32a';
    ctx.fillRect(7, 13, w - 14, 6);
  });

  makeHDCanvas(scene, 'ui_ico_hazard_fire', 32, 32, (ctx, w, h) => {
    const cx = w / 2;
    ctx.fillStyle = '#ff6348';
    ctx.strokeStyle = '#090b18';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx, 3);
    ctx.quadraticCurveTo(w - 4, 14, cx + 8, h - 4);
    ctx.quadraticCurveTo(cx, h - 1, cx - 8, h - 4);
    ctx.quadraticCurveTo(4, 14, cx, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff200';
    ctx.beginPath();
    ctx.arc(cx, h - 10, 5, 0, Math.PI * 2);
    ctx.fill();
  });

  makeHDCanvas(scene, 'ui_ico_hazard_ice', 32, 32, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.fillStyle = '#74f2ff';
    ctx.strokeStyle = '#090b18';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx, 3);
    ctx.lineTo(w - 5, cy);
    ctx.lineTo(cx, h - 3);
    ctx.lineTo(5, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  makeHDCanvas(scene, 'ui_ico_hazard_shock', 32, 32, (ctx) => {
    ctx.fillStyle = '#fff200';
    ctx.strokeStyle = '#090b18';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(19, 3);
    ctx.lineTo(7, 17);
    ctx.lineTo(16, 17);
    ctx.lineTo(12, 29);
    ctx.lineTo(25, 14);
    ctx.lineTo(16, 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  makeHDCanvas(scene, 'ui_ico_hazard_rubble', 32, 32, (ctx) => {
    ctx.fillStyle = '#a4b0be';
    ctx.strokeStyle = '#090b18';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(5, 18);
    ctx.lineTo(12, 6);
    ctx.lineTo(25, 9);
    ctx.lineTo(27, 23);
    ctx.lineTo(11, 26);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  // =========================================================================
  // PHASE 0.5 / 90 FPS ZERO-GRAPHICS UI & COMBAT CLARITY SPRITE SUITE
  // =========================================================================

  // Tintable Glossy Color Swatch for LockerScene Color Tab (eliminates 32x synchronous body canvas bakes!)
  makeHDCanvas(scene, 'ui_color_swatch', 58, 58, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const g = ctx.createLinearGradient(cx - 18, cy - 22, cx + 18, cy + 22);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.55, '#dcdde1');
    g.addColorStop(1, '#959ba6');
    ctx.fillStyle = g;
    ctx.strokeStyle = '#090b18';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.roundRect(6, 6, w - 12, h - 12, 14);
    ctx.fill();
    ctx.stroke();
    // Crisp specular sheen so Phaser .setTint(colorHex) looks rich & 3D!
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.ellipse(cx - 7, cy - 11, 10, 4.5, -0.35, 0, Math.PI * 2);
    ctx.fill();
  });

  // Pre-baked Locker Slot Card Frame (white-neutral so .setTint() colors border/fill with 0 Graphics calls!)
  makeHDCanvas(scene, 'ui_slot_card', 210, 128, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(38, 46, 82, 0.94)');
    g.addColorStop(1, 'rgba(18, 22, 44, 0.96)');
    ctx.fillStyle = g;
    ctx.strokeStyle = '#d2dae2';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(3, 3, w - 6, h - 6, 13);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.beginPath();
    ctx.roundRect(6, 6, w - 12, 26, 9);
    ctx.fill();
  });

  // Never-Dark Dual-Layer Reticle P1 (Neon Cyan Diamond + 3px Ink Halo + Bright White Core!)
  makeHDCanvas(scene, 'fx_reticle_p1', 64, 64, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const r = 21;
    // Outer ink contrast shield (readable on white-hot lava AND pitch-black void!)
    ctx.strokeStyle = '#050711';
    ctx.lineWidth = 6.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r, cy);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - r, cy);
    ctx.closePath();
    ctx.stroke();

    // Neon Cyan P1 Diamond
    ctx.strokeStyle = '#00f5d4';
    ctx.lineWidth = 2.8;
    ctx.stroke();

    // Precision crosshairs + white center pip
    ctx.strokeStyle = '#050711';
    ctx.lineWidth = 4.4;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * 6, cy + dy * 6);
      ctx.lineTo(cx + dx * 13, cy + dy * 13);
      ctx.stroke();
    }
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * 6, cy + dy * 6);
      ctx.lineTo(cx + dx * 13, cy + dy * 13);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 2.8, 0, Math.PI * 2);
    ctx.fill();
  });

  // Never-Dark Dual-Layer Reticle P2 (Solar Gold Hexagon + 3px Ink Halo + Bright White Core!)
  makeHDCanvas(scene, 'fx_reticle_p2', 64, 64, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const r = 20;
    const traceHex = () => {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    };
    ctx.strokeStyle = '#050711';
    ctx.lineWidth = 6.2;
    traceHex();
    ctx.stroke();

    ctx.strokeStyle = '#ffd32a';
    ctx.lineWidth = 2.8;
    traceHex();
    ctx.stroke();

    ctx.fillStyle = '#050711';
    ctx.beginPath();
    ctx.arc(cx, cy, 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 2.8, 0, Math.PI * 2);
    ctx.fill();
  });

  // 1:1 Geometric Melee Punch / Uppercut Slash Crescent (fx_melee_arc)
  makeHDCanvas(scene, 'fx_melee_arc', 128, 128, (ctx, w, h) => {
    const cx = w * 0.34;
    const cy = h / 2;
    // Outer ink silhouette + blazing cyan-gold crescent matching exact melee reach!
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 56, -0.95, 0.95, false);
    ctx.arc(cx - 10, cy, 44, 0.88, -0.88, true);
    ctx.closePath();
    const g = ctx.createLinearGradient(cx + 10, cy - 50, cx + 58, cy + 50);
    g.addColorStop(0, 'rgba(255, 242, 0, 0.95)');
    g.addColorStop(0.5, 'rgba(255, 255, 255, 0.98)');
    g.addColorStop(1, 'rgba(0, 245, 212, 0.92)');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#090b18';
    ctx.stroke();
    ctx.restore();
  });

  // High-Contrast Fighter Silhouette Rim Halo (ensures black/obsidian skins pop 100% against dark stages!)
  makeHDCanvas(scene, 'fx_rim_halo', 124, 124, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const g = ctx.createRadialGradient(cx, cy, 28, cx, cy, 58);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.62, 'rgba(255,255,255,0.42)');
    g.addColorStop(0.82, 'rgba(180,245,255,0.28)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 58, 0, Math.PI * 2);
    ctx.fill();
  });

  // Grounded Ambient-Occlusion Fighter Contact Shadow (projected onto platform surface!)
  makeHDCanvas(scene, 'fx_contact_shadow', 96, 24, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, cx);
    g.addColorStop(0, 'rgba(5, 7, 16, 0.68)');
    g.addColorStop(0.65, 'rgba(5, 7, 16, 0.34)');
    g.addColorStop(1, 'rgba(5, 7, 16, 0)');
    ctx.save();
    ctx.scale(1, h / w);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cx, cx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });

  // Flush-Mounted Glowing Capacitance Heal Rune Pad (replaces floating wireframe box!)
  makeHDCanvas(scene, 'fx_heal_pad_deck', 184, 34, (ctx, w, h) => {
    // Heavy bolted steel base housing flush with platform top
    ctx.fillStyle = '#182232';
    ctx.strokeStyle = '#090b18';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(4, h - 16, w - 8, 13, 4);
    ctx.fill();
    ctx.stroke();

    // Glowing emerald crystal emitter strip
    const g = ctx.createLinearGradient(16, 0, w - 16, 0);
    g.addColorStop(0, '#00b894');
    g.addColorStop(0.5, '#7bed9f');
    g.addColorStop(1, '#00b894');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(18, h - 14, w - 36, 7, 3);
    ctx.fill();

    // Soft upward medical light field + crisp pixel cross emblem
    const ug = ctx.createLinearGradient(0, h - 14, 0, 2);
    ug.addColorStop(0, 'rgba(46, 213, 115, 0.48)');
    ug.addColorStop(1, 'rgba(46, 213, 115, 0)');
    ctx.fillStyle = ug;
    ctx.fillRect(22, 2, w - 44, h - 16);

    const cx = w / 2;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#090b18';
    ctx.lineWidth = 2;
    ctx.fillRect(cx - 3, 5, 6, 14);
    ctx.fillRect(cx - 7, 9, 14, 6);
  });

  // Destructible Phase-Shield Reactor Pylon for Emperor Octa Boss Citadel!
  makeHDCanvas(scene, 'fx_reactor_pylon', 76, 118, (ctx, w, h) => {
    const cx = w / 2;
    // Armored gothic base pedestal
    ctx.fillStyle = '#241b35';
    ctx.strokeStyle = '#090b18';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.roundRect(10, h - 26, w - 20, 22, 5);
    ctx.fill();
    ctx.stroke();

    // Twin side conductor prongs
    ctx.fillStyle = '#40335c';
    ctx.beginPath();
    ctx.roundRect(14, 24, 11, h - 48, 4);
    ctx.roundRect(w - 25, 24, 11, h - 48, 4);
    ctx.fill();
    ctx.stroke();

    // Pulsing magenta-cyan plasma core crystal!
    const cg = ctx.createRadialGradient(cx, 54, 4, cx, 54, 24);
    cg.addColorStop(0, '#ffffff');
    cg.addColorStop(0.45, '#00f5d4');
    cg.addColorStop(0.85, '#ff2e93');
    cg.addColorStop(1, 'rgba(255,46,147,0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.moveTo(cx, 16);
    ctx.lineTo(cx + 16, 54);
    ctx.lineTo(cx, 86);
    ctx.lineTo(cx - 16, 54);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ffd32a';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  });

  // =========================================================================
  // BESPOKE PIXEL-CEL (PX) FLIPBOOK ANIMATIONS, THRUSTERS, PORTAL/MAGNET BOLTS
  // & CRISP ARCHITECTURAL STAGE PROPS (100% ZERO BLURRY AI RASTER SLOP!)
  // =========================================================================

  // 1. 2-Frame Outlined Rocket / Jet-Piano Afterburner Flame Cone (fx_thruster_0 / fx_thruster_1)
  for (const tf of [0, 1] as const) {
    makeHDCanvas(scene, `fx_thruster_${tf}`, 44, 24, (ctx, w, h) => {
      const cy = h / 2;
      const len = tf === 0 ? 4 : 9;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 3.0;
      ctx.fillStyle = '#ff3838';
      ctx.beginPath();
      ctx.moveTo(w - 3, cy - 6.5);
      ctx.lineTo(14, 2.5);
      ctx.lineTo(len, cy);
      ctx.lineTo(14, h - 2.5);
      ctx.lineTo(w - 3, cy + 6.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffa502';
      ctx.beginPath();
      ctx.moveTo(w - 4, cy - 4);
      ctx.lineTo(len + 8, cy);
      ctx.lineTo(w - 4, cy + 4);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(w - 14, cy - 2, 10, 4);
    });
  }

  // 2. Outlined Portal Rift Bolts (fx_portal_bolt_blue / fx_portal_bolt_orange) & Magnet Dipole Orb
  for (const [pName, rimCol, coreCol] of [
    ['fx_portal_bolt_blue', '#00a8ff', '#74f2ff'],
    ['fx_portal_bolt_orange', '#ff793f', '#ffd32a'],
  ] as const) {
    makeHDCanvas(scene, pName, 44, 26, (ctx, w, h) => {
      const cy = h / 2;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 3.4;
      ctx.fillStyle = rimCol;
      ctx.beginPath();
      ctx.moveTo(4, cy);
      ctx.lineTo(18, 3);
      ctx.lineTo(w - 4, cy);
      ctx.lineTo(18, h - 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = coreCol;
      ctx.beginPath();
      ctx.ellipse(24, cy, 10, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(21, cy - 2.5, 9, 5);
    });
  }

  makeHDCanvas(scene, 'fx_magnet_orb', 40, 40, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 3.4;
    // North (Red) + South (Cyan) hemispheres with crisp dark divider!
    ctx.fillStyle = '#ff3838';
    ctx.beginPath();
    ctx.arc(cx, cy, 15.5, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#00d8ff';
    ctx.beginPath();
    ctx.arc(cx, cy, 15.5, Math.PI * 0.5, -Math.PI * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });

  // 3. 4-Frame Bold-Outlined Anime/Pixel-Cel Explosion Flipbook (px_expl_0..3)!
  // Frame 0: Blinding white/cyan impact cross-flash
  makeHDCanvas(scene, 'px_expl_0', 112, 112, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 4;
    ctx.fillStyle = '#fff200';
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      const r = i % 2 === 0 ? 50 : 16;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 22, 0, Math.PI * 2);
    ctx.fill();
  });

  // Frame 1: Expanding cel-shaded yellow-orange scalloped fireball with dark ink outline
  makeHDCanvas(scene, 'px_expl_1', 124, 124, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const puffs = [
      [0, 0, 38],
      [-22, -16, 24],
      [24, -14, 23],
      [-20, 20, 23],
      [22, 18, 25],
      [0, -26, 21],
    ];
    ctx.fillStyle = '#070914';
    for (const [ox, oy, r] of puffs) {
      ctx.beginPath();
      ctx.arc(cx + ox, cy + oy, r + 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ff4757';
    for (const [ox, oy, r] of puffs) {
      ctx.beginPath();
      ctx.arc(cx + ox, cy + oy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ffa502';
    for (const [ox, oy, r] of puffs) {
      ctx.beginPath();
      ctx.arc(cx + ox * 0.78, cy + oy * 0.78 - 2, r * 0.78, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#fff9db';
    ctx.beginPath();
    ctx.arc(cx, cy - 3, 22, 0, Math.PI * 2);
    ctx.fill();
  });

  // Frame 2: Billowing crimson-charcoal blast cloud with bright pixel-block embers
  makeHDCanvas(scene, 'px_expl_2', 132, 132, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const puffs = [
      [-26, -18, 26],
      [26, -18, 25],
      [-28, 18, 25],
      [26, 20, 26],
      [0, -28, 24],
      [0, 24, 24],
      [0, 0, 32],
    ];
    ctx.fillStyle = '#070914';
    for (const [ox, oy, r] of puffs) {
      ctx.beginPath();
      ctx.arc(cx + ox, cy + oy, r + 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#2f3542';
    for (const [ox, oy, r] of puffs) {
      ctx.beginPath();
      ctx.arc(cx + ox, cy + oy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ff6348';
    for (let i = 0; i < 5; i++) {
      const [ox, oy, r] = puffs[i];
      ctx.beginPath();
      ctx.arc(cx + ox * 0.65, cy + oy * 0.65, r * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ffd32a';
    ctx.fillRect(cx - 12, cy - 10, 8, 8);
    ctx.fillRect(cx + 8, cy - 4, 7, 7);
    ctx.fillRect(cx - 4, cy + 8, 7, 7);
  });

  // Frame 3: Dissipating dark-rimmed cartoon smoke ring puffs
  makeHDCanvas(scene, 'px_expl_3', 136, 136, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + 0.25;
      const px = cx + Math.cos(a) * 36;
      const py = cy + Math.sin(a) * 36;
      ctx.fillStyle = '#070914';
      ctx.beginPath();
      ctx.arc(px, py, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#57606f';
      ctx.beginPath();
      ctx.arc(px, py, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#a4b0be';
      ctx.beginPath();
      ctx.arc(px - 3, py - 3, 7, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // 4. 3-Frame Outlined Impact Slash / Hit-Spark Flipbook (px_hit_slash_0..2)
  for (const sf of [0, 1, 2] as const) {
    makeHDCanvas(scene, `px_hit_slash_${sf}`, 84, 84, (ctx, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      const reach = sf === 0 ? 38 : sf === 1 ? 34 : 24;
      const thick = sf === 0 ? 7.5 : sf === 1 ? 5.2 : 3.2;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 3.4;
      ctx.fillStyle = sf === 0 ? '#ffffff' : '#ffd32a';
      for (const ang of [-0.42, 0.48, Math.PI * 0.52]) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(ang + sf * 0.08);
        ctx.beginPath();
        ctx.moveTo(-reach, 0);
        ctx.lineTo(0, -thick);
        ctx.lineTo(reach, 0);
        ctx.lineTo(0, thick);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    });
  }

  // 5. 3-Frame Outlined Muzzle Blast Cone (px_muzzle_0..2)
  for (const mf of [0, 1, 2] as const) {
    makeHDCanvas(scene, `px_muzzle_${mf}`, 56, 44, (ctx, w, h) => {
      const cy = h / 2;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 3.2;
      ctx.fillStyle = mf === 0 ? '#ffffff' : mf === 1 ? '#ffd32a' : '#ff6348';
      ctx.beginPath();
      ctx.moveTo(4, cy);
      ctx.lineTo(22, 4 + mf * 3);
      ctx.lineTo(18, cy - 5);
      ctx.lineTo(w - 4 - mf * 5, cy);
      ctx.lineTo(18, cy + 5);
      ctx.lineTo(22, h - 4 - mf * 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });
  }

  // 6. 3-Frame Outlined Run / Jump / Landing Dust Puff Flipbook (px_dust_0..2)
  for (const df of [0, 1, 2] as const) {
    makeHDCanvas(scene, `px_dust_${df}`, 48, 36, (ctx, w, h) => {
      const cx = w / 2;
      const cy = h / 2 + 2;
      const rMain = df === 0 ? 11 : df === 1 ? 13 : 9;
      const spread = df * 5;
      const blobs = [
        [-9 - spread * 0.6, 2, rMain * 0.8],
        [9 + spread * 0.6, 2, rMain * 0.8],
        [0, -3 - df * 2, rMain],
      ];
      ctx.fillStyle = '#070914';
      for (const [bx, by, br] of blobs) {
        ctx.beginPath();
        ctx.arc(cx + bx, cy + by, br + 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#dfe4ea';
      for (const [bx, by, br] of blobs) {
        ctx.beginPath();
        ctx.arc(cx + bx, cy + by, br, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx - 2, cy - 5 - df * 2, rMain * 0.55, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // 7. Crisp Pixel-Cel Architectural Stage Columns, Dojo Banner, Medallion, Sakura Petal & Slime Drop!
  const drawPxPillar = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    baseHex: string,
    midHex: string,
    accentHex: string
  ) => {
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 3.5;
    // Main column shaft
    ctx.fillStyle = baseHex;
    ctx.fillRect(10, 12, w - 20, h - 24);
    ctx.strokeRect(10, 12, w - 20, h - 24);
    // Left cel highlight strip
    ctx.fillStyle = midHex;
    ctx.fillRect(14, 14, 12, h - 28);
    // Pixel-stepped cross-rivets / glowing rune channels
    ctx.fillStyle = accentHex;
    for (let y = 32; y < h - 30; y += 44) {
      ctx.fillRect(22, y, w - 44, 6);
      ctx.strokeRect(22, y, w - 44, 6);
    }
    // Heavy bolted capital & base plinth
    ctx.fillStyle = midHex;
    ctx.fillRect(4, 3, w - 8, 14);
    ctx.strokeRect(4, 3, w - 8, 14);
    ctx.fillRect(4, h - 17, w - 8, 14);
    ctx.strokeRect(4, h - 17, w - 8, 14);
  };
  makeHDCanvas(scene, 'px_pillar_forge', 72, 220, (ctx, w, h) =>
    drawPxPillar(ctx, w, h, '#241c2c', '#3d2f47', '#ff6348')
  );
  makeHDCanvas(scene, 'px_pillar_cyber', 72, 220, (ctx, w, h) =>
    drawPxPillar(ctx, w, h, '#1b263b', '#324a6d', '#00d8ff')
  );
  makeHDCanvas(scene, 'px_pillar_dojo', 76, 220, (ctx, w, h) =>
    drawPxPillar(ctx, w, h, '#3d1e24', '#6f2632', '#ffd32a')
  );

  // Swaying Crimson Championship Dojo Banner (px_dojo_banner)
  makeHDCanvas(scene, 'px_dojo_banner', 48, 118, (ctx, w, h) => {
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 3.2;
    // Gold crossbar
    ctx.fillStyle = '#ffd32a';
    ctx.fillRect(3, 4, w - 6, 8);
    ctx.strokeRect(3, 4, w - 6, 8);
    // Swallowtail crimson silk banner
    ctx.fillStyle = '#c23616';
    ctx.beginPath();
    ctx.moveTo(8, 12);
    ctx.lineTo(w - 8, 12);
    ctx.lineTo(w - 8, h - 6);
    ctx.lineTo(w / 2, h - 22);
    ctx.lineTo(8, h - 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Gold inner border & pixel diamond crest
    ctx.strokeStyle = '#ffd32a';
    ctx.lineWidth = 2.2;
    ctx.strokeRect(13, 18, w - 26, h - 46);
    ctx.fillStyle = '#ffd32a';
    ctx.beginPath();
    ctx.moveTo(w / 2, 34);
    ctx.lineTo(w / 2 + 9, 48);
    ctx.lineTo(w / 2, 62);
    ctx.lineTo(w / 2 - 9, 48);
    ctx.closePath();
    ctx.fill();
  });

  // Flush Championship Dojo Center-Line Floor Medallion (px_dojo_medallion)
  makeHDCanvas(scene, 'px_dojo_medallion', 140, 28, (ctx, w, h) => {
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 3;
    ctx.fillStyle = '#ffd32a';
    ctx.beginPath();
    ctx.roundRect(4, h - 14, w - 8, 11, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ff4757';
    ctx.fillRect(w / 2 - 18, h - 12, 36, 7);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(w / 2 - 3, h - 22, 6, 18);
  });

  // Glossy Outlined Bio-Slime Droplet (px_slime_drop) & Crisp Sakura Petal (px_petal)
  makeHDCanvas(scene, 'px_slime_drop', 28, 42, (ctx, w, h) => {
    const cx = w / 2;
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 3.0;
    ctx.fillStyle = '#2ed573';
    ctx.beginPath();
    ctx.moveTo(cx, 3);
    ctx.quadraticCurveTo(w - 3, h * 0.58, cx, h - 3);
    ctx.quadraticCurveTo(3, h * 0.58, cx, 3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#a3ff12';
    ctx.beginPath();
    ctx.arc(cx, h - 13, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - 4, h - 18, 4, 5);
  });

  makeHDCanvas(scene, 'px_petal', 18, 14, (ctx, w, h) => {
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.2;
    ctx.fillStyle = '#ff9ff3';
    ctx.beginPath();
    ctx.moveTo(2, h / 2);
    ctx.quadraticCurveTo(w * 0.5, 1, w - 2, h / 2 - 2);
    ctx.lineTo(w - 5, h / 2);
    ctx.lineTo(w - 2, h / 2 + 3);
    ctx.quadraticCurveTo(w * 0.5, h - 1, 2, h / 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  // Shared-Atlas Platform Crack Overlays (fx_plat_crack_1, fx_plat_crack_2) & Circular UI Ring (ui_touch_circle)
  makeHDCanvas(scene, 'fx_plat_crack_1', 160, 32, (ctx, w, h) => {
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    for (let i = 0; i < 3; i++) {
      const sx = 24 + i * 56;
      ctx.beginPath();
      ctx.moveTo(sx, 2);
      ctx.lineTo(sx + (i % 2 === 0 ? 9 : -9), h * 0.5);
      ctx.lineTo(sx + (i % 2 === 0 ? -5 : 7), h - 3);
      ctx.stroke();
    }
  });

  makeHDCanvas(scene, 'fx_plat_crack_2', 160, 32, (ctx, w, h) => {
    ctx.strokeStyle = '#ff4757';
    ctx.lineWidth = 2.2;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.strokeStyle = '#ff9f43';
    ctx.lineWidth = 3.0;
    ctx.lineJoin = 'round';
    for (let i = 0; i < 5; i++) {
      const sx = 16 + i * 32;
      ctx.beginPath();
      ctx.moveTo(sx, 2);
      ctx.lineTo(sx + (i % 2 === 0 ? 10 : -10), h * 0.52);
      ctx.lineTo(sx + (i % 2 === 0 ? -6 : 8), h - 2);
      ctx.stroke();
    }
  });

  makeHDCanvas(scene, 'ui_touch_circle', 96, 96, (ctx, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.strokeStyle = '#090b18';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, cx - 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, cx - 9, 0, Math.PI * 2);
    ctx.stroke();
  });

  // =========================================================================
  // FULL-HD POST-PROCESSING, HIGHLIGHTED ATTACKS & GALLEON HULL ARCHITECTURE
  // =========================================================================

  // Smooth optical lens post-processing vignette + subtle cinematic framing (fx_post_vignette)
  makeRawCanvas(scene, 'fx_post_vignette', 512, 288, (ctx, w, h) => {
    ctx.save();
    ctx.scale(w / 288, 1);
    const rg = ctx.createRadialGradient(144, 144, 72, 144, 144, 212);
    rg.addColorStop(0, 'rgba(0, 0, 0, 0)');
    rg.addColorStop(0.56, 'rgba(4, 6, 18, 0.06)');
    rg.addColorStop(0.82, 'rgba(3, 5, 16, 0.34)');
    rg.addColorStop(1, 'rgba(2, 3, 12, 0.72)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, 288, 288);
    ctx.restore();

    // Subtle atmospheric top/bottom cinema grade
    const tg = ctx.createLinearGradient(0, 0, 0, h);
    tg.addColorStop(0, 'rgba(4, 7, 20, 0.32)');
    tg.addColorStop(0.14, 'rgba(4, 7, 20, 0)');
    tg.addColorStop(0.86, 'rgba(4, 7, 20, 0)');
    tg.addColorStop(1, 'rgba(3, 5, 14, 0.38)');
    ctx.fillStyle = tg;
    ctx.fillRect(0, 0, w, h);
  });

  // Dynamic damage / danger post-processing edge pulse (fx_post_hit_vignette)
  makeRawCanvas(scene, 'fx_post_hit_vignette', 512, 288, (ctx, w, h) => {
    ctx.save();
    ctx.scale(w / 288, 1);
    const rg = ctx.createRadialGradient(144, 144, 88, 144, 144, 208);
    rg.addColorStop(0, 'rgba(255, 40, 75, 0)');
    rg.addColorStop(0.68, 'rgba(255, 45, 80, 0.08)');
    rg.addColorStop(0.9, 'rgba(255, 45, 80, 0.42)');
    rg.addColorStop(1, 'rgba(255, 95, 65, 0.78)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, 288, 288);
    ctx.restore();
  });

  // Subtle atmospheric bloom / ambient rim wash (fx_post_bloom_wash)
  makeRawCanvas(scene, 'fx_post_bloom_wash', 512, 288, (ctx, w, h) => {
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.16, 12, w * 0.5, h * 0.35, w * 0.62);
    bg.addColorStop(0, 'rgba(130, 210, 255, 0.14)');
    bg.addColorStop(0.45, 'rgba(120, 140, 255, 0.05)');
    bg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
  });

  // High-contrast projectile & weapon highlight halo (fx_proj_glow)
  makeRawCanvas(scene, 'fx_proj_glow', 96, 96, (ctx, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const rg = ctx.createRadialGradient(cx, cy, 3, cx, cy, cx - 2);
    rg.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    rg.addColorStop(0.28, 'rgba(255, 255, 255, 0.58)');
    rg.addColorStop(0.62, 'rgba(255, 255, 255, 0.18)');
    rg.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, w, h);
  });

  // Fierce directional multi-spike gun muzzle blast cone (fx_muzzle_cone, origin rightwards from x=18)
  makeHDCanvas(scene, 'fx_muzzle_cone', 132, 84, (ctx, w, h) => {
    const cy = h * 0.5;
    // Soft outer plasma bloom
    const glow = ctx.createRadialGradient(28, cy, 4, 48, cy, 56);
    glow.addColorStop(0, 'rgba(255, 248, 210, 0.92)');
    glow.addColorStop(0.45, 'rgba(255, 180, 45, 0.45)');
    glow.addColorStop(1, 'rgba(255, 110, 25, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // Outer vivid directional blast spikes
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.6;
    ctx.fillStyle = '#ff9f1a';
    ctx.beginPath();
    ctx.moveTo(10, cy);
    ctx.lineTo(38, cy - 28);
    ctx.lineTo(32, cy - 13);
    ctx.lineTo(w - 6, cy);
    ctx.lineTo(32, cy + 13);
    ctx.lineTo(38, cy + 28);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Hot white-gold inner core
    ctx.fillStyle = '#fff9db';
    ctx.beginPath();
    ctx.moveTo(14, cy);
    ctx.lineTo(34, cy - 13);
    ctx.lineTo(w - 28, cy);
    ctx.lineTo(34, cy + 13);
    ctx.closePath();
    ctx.fill();

    // Barrel shock ring
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.ellipse(22, cy, 7, 22, 0, 0, Math.PI * 2);
    ctx.stroke();
  });

  // Massive razor-sharp glowing melee / fist / katana shockwave crescent slash (fx_slash_arc)
  makeHDCanvas(scene, 'fx_slash_arc', 160, 144, (ctx, w, h) => {
    const cy = h * 0.5;
    const rg = ctx.createRadialGradient(w * 0.55, cy, 18, w * 0.55, cy, 72);
    rg.addColorStop(0, 'rgba(255, 255, 255, 0)');
    rg.addColorStop(0.65, 'rgba(116, 242, 255, 0.34)');
    rg.addColorStop(1, 'rgba(116, 242, 255, 0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, w, h);

    // Outer energized crescent arc
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 3.2;
    ctx.fillStyle = '#74f2ff';
    ctx.beginPath();
    ctx.arc(34, cy, 98, -0.66, 0.66, false);
    ctx.arc(16, cy, 84, 0.58, -0.58, true);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Bright white razor leading edge
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(33, cy, 95, -0.56, 0.56, false);
    ctx.arc(24, cy, 88, 0.48, -0.48, true);
    ctx.closePath();
    ctx.fill();
  });

  // Gleaming spinning brass / energy shell casing (fx_shell_casing)
  makeHDCanvas(scene, 'fx_shell_casing', 24, 12, (ctx, w, h) => {
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.4;
    ctx.fillStyle = '#ffd32a';
    ctx.beginPath();
    ctx.roundRect(2, 2, w - 4, h - 4, 2.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff5c0';
    ctx.fillRect(4, 3.5, w - 9, 2.5);
  });

  // Full architectural warship hull for ocean_boat so the galleon sits solidly in the sea (hull_galleon_hd)
  makeRawCanvas(scene, 'hull_galleon_hd', 640, 156, (ctx, w, h) => {
    ctx.imageSmoothingEnabled = true;
    // Deep timber hull polygon tapering toward bow & stern
    const hg = ctx.createLinearGradient(0, 8, 0, h);
    hg.addColorStop(0, '#4e2f1e');
    hg.addColorStop(0.45, '#331d12');
    hg.addColorStop(1, '#180d09');
    ctx.fillStyle = hg;
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(14, 10);
    ctx.lineTo(w - 14, 10);
    ctx.quadraticCurveTo(w - 28, h * 0.65, w - 76, h - 8);
    ctx.lineTo(76, h - 8);
    ctx.quadraticCurveTo(28, h * 0.65, 14, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Horizontal hull planking strakes & golden gunwale trim
    ctx.fillStyle = '#d49b38';
    ctx.fillRect(20, 12, w - 40, 8);
    ctx.strokeStyle = 'rgba(10, 6, 4, 0.55)';
    ctx.lineWidth = 2.5;
    for (const py of [44, 76, 108]) {
      ctx.beginPath();
      ctx.moveTo(42, py);
      ctx.lineTo(w - 42, py);
      ctx.stroke();
    }

    // Illuminated brass cannon portholes along the broadside
    for (let i = 0; i < 7; i++) {
      const px = 98 + i * 74;
      ctx.fillStyle = '#070914';
      ctx.beginPath();
      ctx.arc(px, 60, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffd32a';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#ff9f43';
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.arc(px, 60, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  });

  // ============================================================================
  // NEW MELEE, SIDEARM & THROWN ARSENAL + DIRECTIONAL AEGIS SHIELD + LORE PROPS
  // ============================================================================

  // 29. AETHER DUELIST SABRE (weapon_sword)
  makeHDCanvas(scene, 'weapon_sword', 112, 46, (ctx, _w, h) => {
    const cy = h * 0.5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.5;

    // Pommel & sapphire-wrapped grip
    ctx.fillStyle = '#1e3a8a';
    ctx.beginPath();
    ctx.roundRect(8, cy - 4, 22, 8, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(7, cy, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Swept golden crossguard + cyan aether jewel
    ctx.fillStyle = '#eab308';
    ctx.beginPath();
    ctx.moveTo(29, cy - 14);
    ctx.lineTo(36, cy - 11);
    ctx.lineTo(36, cy + 11);
    ctx.lineTo(29, cy + 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Forged double-edged silver-cyan blade
    const bg = ctx.createLinearGradient(36, cy - 7, 108, cy + 7);
    bg.addColorStop(0, '#e2e8f0');
    bg.addColorStop(0.55, '#ffffff');
    bg.addColorStop(1, '#7dd3fc');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(36, cy - 6.5);
    ctx.lineTo(95, cy - 5);
    ctx.lineTo(108, cy);
    ctx.lineTo(95, cy + 5);
    ctx.lineTo(36, cy + 6.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Central fuller groove + cyan jewel
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(40, cy);
    ctx.lineTo(90, cy);
    ctx.stroke();
    ctx.fillStyle = '#00f5d4';
    ctx.beginPath();
    ctx.arc(32.5, cy, 2.8, 0, Math.PI * 2);
    ctx.fill();
  });

  // 30. CHAMPIONSHIP BOXING GLOVES (weapon_boxing)
  makeHDCanvas(scene, 'weapon_boxing', 74, 54, (ctx, _w, h) => {
    const cy = h * 0.5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.6;

    // Laced wrist cuff
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.roundRect(10, cy - 11, 18, 22, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#facc15';
    ctx.fillRect(24, cy - 10, 4, 20);

    // Padded crimson leather knuckle dome
    const gg = ctx.createRadialGradient(44, cy - 6, 4, 44, cy, 24);
    gg.addColorStop(0, '#ff7675');
    gg.addColorStop(0.55, '#ef4444');
    gg.addColorStop(1, '#991b1b');
    ctx.fillStyle = gg;
    ctx.beginPath();
    ctx.roundRect(26, cy - 17, 38, 34, 14);
    ctx.fill();
    ctx.stroke();

    // Stitched thumb pad & specular highlight
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.ellipse(39, cy - 13, 11, 6.5, -0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.beginPath();
    ctx.ellipse(49, cy - 8, 8, 3.5, -0.15, 0, Math.PI * 2);
    ctx.fill();
  });

  // 31. BASTION TOWER SHIELD (weapon_aegis_shield)
  makeHDCanvas(scene, 'weapon_aegis_shield', 68, 86, (ctx, w, h) => {
    const cx = w * 0.54;
    const cy = h * 0.5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.8;

    // Outer forged titanium-obsidian tower frame
    const sg = ctx.createLinearGradient(14, 8, w - 8, h - 8);
    sg.addColorStop(0, '#475569');
    sg.addColorStop(0.5, '#1e293b');
    sg.addColorStop(1, '#0f172a');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.moveTo(cx - 14, 8);
    ctx.lineTo(cx + 14, 14);
    ctx.lineTo(cx + 20, cy);
    ctx.lineTo(cx + 14, h - 14);
    ctx.lineTo(cx - 14, h - 8);
    ctx.lineTo(cx - 20, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glowing cyan energy vanguard core & golden bash rim
    ctx.strokeStyle = '#ffd32a';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx + 11, 18);
    ctx.lineTo(cx + 16, cy);
    ctx.lineTo(cx + 11, h - 18);
    ctx.stroke();

    ctx.fillStyle = '#00f5d4';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 4, 22);
    ctx.lineTo(cx + 7, cy);
    ctx.lineTo(cx - 4, h - 22);
    ctx.lineTo(cx - 11, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  // 32. EXECUTIONER BATTLE-AXE (weapon_axe)
  makeHDCanvas(scene, 'weapon_axe', 108, 74, (ctx, _w, h) => {
    const cy = h * 0.5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.6;

    // Reinforced dark-oak war haft + steel pommel spike
    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    ctx.roundRect(8, cy - 4, 82, 8, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(26, cy - 4, 5, 8);
    ctx.fillRect(54, cy - 4, 5, 8);

    // Crescent twin-bladed iron executioner head + gleaming silver bevel
    const ag = ctx.createLinearGradient(62, cy - 30, 98, cy + 30);
    ag.addColorStop(0, '#94a3b8');
    ag.addColorStop(0.5, '#cbd5e1');
    ag.addColorStop(1, '#475569');
    ctx.fillStyle = ag;
    ctx.beginPath();
    ctx.moveTo(66, cy - 8);
    ctx.quadraticCurveTo(72, cy - 28, 94, cy - 30);
    ctx.quadraticCurveTo(104, cy, 94, cy + 30);
    ctx.quadraticCurveTo(72, cy + 28, 66, cy + 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Honed razor edge highlight
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(91, cy - 26);
    ctx.quadraticCurveTo(100, cy, 91, cy + 26);
    ctx.stroke();

    // Collar cap
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(64, cy - 9, 13, 18, 3);
    ctx.fill();
    ctx.stroke();
  });

  // 33. PEACEMAKER SIX-SHOOTER REVOLVER (weapon_pistol)
  makeHDCanvas(scene, 'weapon_pistol', 84, 48, (ctx, _w, h) => {
    const cy = h * 0.48;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.5;

    // Carved walnut grip
    ctx.fillStyle = '#92400e';
    ctx.beginPath();
    ctx.moveTo(12, cy + 16);
    ctx.lineTo(20, cy);
    ctx.lineTo(31, cy + 2);
    ctx.lineTo(24, cy + 19);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cocked hammer & brass trigger guard
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(31, cy + 6, 5.5, 0.1, Math.PI * 0.95);
    ctx.stroke();

    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.5;
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(19, cy - 8);
    ctx.lineTo(25, cy - 2);
    ctx.lineTo(20, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Blued-steel frame & long octagonal barrel
    const pg = ctx.createLinearGradient(22, cy - 9, 78, cy + 4);
    pg.addColorStop(0, '#475569');
    pg.addColorStop(0.5, '#94a3b8');
    pg.addColorStop(1, '#334155');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.roundRect(22, cy - 8, 56, 9, 2.5);
    ctx.fill();
    ctx.stroke();

    // Fluted 6-round brass cylinder
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.roundRect(27, cy - 7, 16, 11, 2.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#713f12';
    ctx.fillRect(30, cy - 4, 10, 2);
    ctx.fillRect(30, cy, 10, 2);

    // Front sight blade
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(72, cy - 11, 4, 3);
  });

  // 34. GAMBIT RAZOR PLAYING CARDS FAN (weapon_cards)
  makeHDCanvas(scene, 'weapon_cards', 68, 56, (ctx, w, h) => {
    const cx = w * 0.42;
    const cy = h * 0.56;
    const angles = [-0.36, 0, 0.36];
    const accents = ['#00f5d4', '#ff4757', '#a855f7'];
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angles[i]);
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#070914';
      ctx.lineWidth = 2.3;
      ctx.beginPath();
      ctx.roundRect(0, -11, 30, 22, 3);
      ctx.fill();
      ctx.stroke();
      // Glowing razor edge & suit pip
      ctx.strokeStyle = accents[i];
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(27, -9);
      ctx.lineTo(27, 9);
      ctx.stroke();
      ctx.fillStyle = accents[i];
      ctx.beginPath();
      ctx.moveTo(15, -5);
      ctx.lineTo(20, 0);
      ctx.lineTo(15, 5);
      ctx.lineTo(10, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  });

  // 35. SWIRL-POP JUMBO LOLLIPOP (weapon_lollipop)
  makeHDCanvas(scene, 'weapon_lollipop', 98, 64, (ctx, _w, h) => {
    const cy = h * 0.5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.6;

    // Crisp white candy stick + ribbon bow
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.roundRect(8, cy - 3.5, 54, 7, 3);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffd32a';
    ctx.beginPath();
    ctx.moveTo(50, cy);
    ctx.lineTo(43, cy - 9);
    ctx.lineTo(46, cy + 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glossy rainbow swirl candy head
    const lx = 70;
    const lr = 22;
    ctx.fillStyle = '#ff6b81';
    ctx.beginPath();
    ctx.arc(lx, cy, lr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Alternating cream/cyan candy pinwheel swirls
    const pinColors = ['#fff5f7', '#74f2ff', '#ffeaa7', '#fff5f7', '#74f2ff', '#ffeaa7'];
    for (let s = 0; s < 6; s++) {
      const a0 = (s * Math.PI) / 3;
      ctx.fillStyle = pinColors[s];
      ctx.beginPath();
      ctx.moveTo(lx, cy);
      ctx.arc(lx, cy, lr - 2, a0, a0 + Math.PI / 6);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(lx, cy, lr, 0, Math.PI * 2);
    ctx.stroke();

    // Glossy sugar highlight arc
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(lx, cy, lr - 6, -2.3, -0.9);
    ctx.stroke();
  });

  // Single Thrown Razor Playing Card Projectile (proj_razor_card)
  makeHDCanvas(scene, 'proj_razor_card', 38, 26, (ctx, w, h) => {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(3, 3, w - 6, h - 6, 3);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#ff4757';
    ctx.lineWidth = 2.2;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.fillStyle = '#ff4757';
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 7);
    ctx.lineTo(w * 0.5 + 5, h * 0.5);
    ctx.lineTo(w * 0.5, h - 7);
    ctx.lineTo(w * 0.5 - 5, h * 0.5);
    ctx.closePath();
    ctx.fill();
  });

  // 36. AETHER PLASMA SABER (weapon_saber — swept knuckle-bow hilt + curved cyan plasma edge!)
  makeHDCanvas(scene, 'weapon_saber', 124, 52, (ctx, w, h) => {
    const cy = h * 0.54;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Dark ribbed duelist grip + cyan energy conduit
    ctx.fillStyle = '#182436';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(8, cy - 4.5, 24, 9, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#00f5d4';
    ctx.fillRect(13, cy - 1.4, 14, 2.8);

    // Curved single-edged saber spine (dark gunmetal back + luminous cyan-white plasma bevel!)
    const bladeGrad = ctx.createLinearGradient(34, cy - 12, w - 6, cy + 8);
    bladeGrad.addColorStop(0, '#94a3b8');
    bladeGrad.addColorStop(0.55, '#cbd5e1');
    bladeGrad.addColorStop(1, '#e2e8f0');
    ctx.fillStyle = bladeGrad;
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(33, cy - 4.5);
    ctx.quadraticCurveTo(78, cy - 6.5, w - 7, cy - 12.5);
    ctx.quadraticCurveTo(96, cy + 4.5, 58, cy + 6.5);
    ctx.lineTo(33, cy + 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Radiant cyan-white plasma cutting edge along lower belly & upswept point!
    ctx.strokeStyle = '#00f5d4';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(35, cy + 4.2);
    ctx.quadraticCurveTo(84, cy + 5.8, w - 7, cy - 12.2);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(40, cy + 3.4);
    ctx.quadraticCurveTo(84, cy + 4.6, w - 8, cy - 11.8);
    ctx.stroke();

    // Swept silver D-guard knuckle bow & quillon finial
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 5.4;
    ctx.beginPath();
    ctx.moveTo(34, cy - 13);
    ctx.quadraticCurveTo(36, cy + 13, 18, cy + 12);
    ctx.quadraticCurveTo(8, cy + 11, 9, cy + 2);
    ctx.stroke();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2.6;
    ctx.stroke();
  });

  // 37. RONIN IAI KATANA (weapon_katana — crimson tsuka-maki hilt, gold tsuba, curved hamon steel!)
  makeHDCanvas(scene, 'weapon_katana', 132, 46, (ctx, w, h) => {
    const cy = h * 0.56;
    ctx.lineJoin = 'round';

    // Long two-handed dark-wood & crimson tsuka-maki diamond-wrapped grip
    ctx.fillStyle = '#1b141c';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(5, cy - 4.2, 31, 8.4, 2.5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#d63031';
    for (let gx = 9; gx <= 31; gx += 5.5) {
      ctx.beginPath();
      ctx.moveTo(gx, cy - 3.2);
      ctx.lineTo(gx + 2.6, cy);
      ctx.lineTo(gx, cy + 3.2);
      ctx.lineTo(gx - 2.6, cy);
      ctx.closePath();
      ctx.fill();
    }

    // Slender upswept sori folded-steel katana blade
    const kg = ctx.createLinearGradient(38, cy - 10, w - 5, cy + 4);
    kg.addColorStop(0, '#dfe6e9');
    kg.addColorStop(0.55, '#ffffff');
    kg.addColorStop(1, '#b2bec3');
    ctx.fillStyle = kg;
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(39, cy - 3.6);
    ctx.quadraticCurveTo(84, cy - 5.2, w - 6, cy - 11.5); // Kissaki tip
    ctx.quadraticCurveTo(w - 9, cy - 3.5, 86, cy + 2.8);
    ctx.lineTo(39, cy + 3.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Subtle silvery wave hamon temper line + brass habaki collar + round gold tsuba guard!
    ctx.strokeStyle = 'rgba(116, 242, 255, 0.78)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(44, cy + 1.2);
    ctx.quadraticCurveTo(84, cy + 0.2, w - 9, cy - 9.2);
    ctx.stroke();

    ctx.fillStyle = '#feca57';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.2;
    ctx.fillRect(38, cy - 4.4, 5.5, 8.8);
    ctx.strokeRect(38, cy - 4.4, 5.5, 8.8);

    ctx.fillStyle = '#d4af37';
    ctx.beginPath();
    ctx.roundRect(34.5, cy - 11, 4.5, 22, 2);
    ctx.fill();
    ctx.stroke();
  });

  // 38. ASTRAL MAGE STAFF (weapon_mage_staff — twisted darkwood + silver crescent + star crystal!)
  makeHDCanvas(scene, 'weapon_mage_staff', 128, 56, (ctx, w, h) => {
    const cy = h * 0.5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Amethyst butt-spike crystal
    ctx.fillStyle = '#a55eea';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(5, cy);
    ctx.lineTo(14, cy - 4.5);
    ctx.lineTo(17, cy);
    ctx.lineTo(14, cy + 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Twisted dark-oak arcane shaft with subtle spiral grain
    const woodG = ctx.createLinearGradient(15, cy - 5, 92, cy + 5);
    woodG.addColorStop(0, '#3d251e');
    woodG.addColorStop(0.5, '#5c3828');
    woodG.addColorStop(1, '#3d251e');
    ctx.fillStyle = woodG;
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(15, cy - 3.6);
    ctx.bezierCurveTo(38, cy - 6.2, 62, cy - 1.2, 88, cy - 4.4);
    ctx.lineTo(88, cy + 4.4);
    ctx.bezierCurveTo(62, cy + 7.2, 38, cy + 1.8, 15, cy + 3.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Silver crescent head-prongs cradling the levitating Astral Star Crystal
    ctx.fillStyle = '#cbd5e1';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(98, cy, 16, 1.85, 4.43, false);
    ctx.arc(102, cy, 11.5, 4.25, 2.03, true);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Levitating faceted amethyst-cyan 8-point Astral Crystal + halo!
    const sx = 104;
    const aura = ctx.createRadialGradient(sx, cy, 2, sx, cy, 16);
    aura.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    aura.addColorStop(0.45, 'rgba(116, 242, 255, 0.72)');
    aura.addColorStop(0.8, 'rgba(165, 94, 234, 0.45)');
    aura.addColorStop(1, 'rgba(165, 94, 234, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(sx, cy, 16, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#d980fa';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const r = i % 2 === 0 ? 11.5 : 5.2;
      const px = sx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#74f2ff';
    ctx.beginPath();
    ctx.arc(sx, cy, 3.6, 0, Math.PI * 2);
    ctx.fill();
  });

  // Guided Astral Starbolt Projectile (proj_astral_bolt)
  makeHDCanvas(scene, 'proj_astral_bolt', 44, 44, (ctx, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, 20);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.45, '#74f2ff');
    g.addColorStop(0.8, '#a55eea');
    g.addColorStop(1, 'rgba(165, 94, 234, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 20, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#e056fd';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const r = i % 2 === 0 ? 14 : 6;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
    ctx.fill();
  });

  // Instant Supersonic Hitscan Revolver Tracer (fx_hitscan_beam)
  makeHDCanvas(scene, 'fx_hitscan_beam', 128, 18, (ctx, w, h) => {
    const cy = h * 0.5;
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(255, 190, 11, 0.15)');
    g.addColorStop(0.35, 'rgba(255, 225, 110, 0.92)');
    g.addColorStop(1, 'rgba(255, 255, 255, 1)');
    ctx.fillStyle = g;
    ctx.fillRect(0, cy - 4.5, w, 9);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(w * 0.18, cy - 2, w * 0.82, 4);
  });

  // Subtle, Clean Silver-White Tapered Melee Motion Trail (fx_subtle_slash)
  makeHDCanvas(scene, 'fx_subtle_slash', 128, 112, (ctx, _w, h) => {
    const cy = h * 0.5;
    ctx.save();
    const sg = ctx.createLinearGradient(20, cy - 48, 112, cy + 48);
    sg.addColorStop(0, 'rgba(255, 255, 255, 0)');
    sg.addColorStop(0.45, 'rgba(226, 232, 240, 0.72)');
    sg.addColorStop(0.85, 'rgba(255, 255, 255, 0.96)');
    sg.addColorStop(1, 'rgba(125, 211, 252, 0.95)');
    ctx.fillStyle = sg;
    ctx.strokeStyle = 'rgba(7, 9, 20, 0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(26, cy, 80, -0.62, 0.62, false);
    ctx.arc(16, cy, 70, 0.52, -0.52, true);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  });

  // Faceted Hexagonal Directional Aegis Buckler (fx_aegis_buckler) — faces +X!
  makeHDCanvas(scene, 'fx_aegis_buckler', 108, 148, (ctx, w, h) => {
    const cy = h * 0.5;
    // Soft outer hard-light aura
    const ag = ctx.createRadialGradient(54, cy, 8, 54, cy, 68);
    ag.addColorStop(0, 'rgba(255, 255, 255, 0.48)');
    ag.addColorStop(0.55, 'rgba(0, 245, 212, 0.34)');
    ag.addColorStop(1, 'rgba(0, 245, 212, 0)');
    ctx.fillStyle = ag;
    ctx.fillRect(0, 0, w, h);

    // Outer faceted hexagonal curved buckler silhouette
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 3;
    const fg = ctx.createLinearGradient(26, 16, 86, h - 16);
    fg.addColorStop(0, 'rgba(180, 255, 255, 0.88)');
    fg.addColorStop(0.5, 'rgba(56, 243, 255, 0.72)');
    fg.addColorStop(1, 'rgba(14, 165, 233, 0.86)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(34, 16);
    ctx.lineTo(68, 34);
    ctx.lineTo(84, cy);
    ctx.lineTo(68, h - 34);
    ctx.lineTo(34, h - 16);
    ctx.lineTo(48, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Inner concentric geometric energy facets (inspired by inspo_melee_aegis_combat!)
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(43, 30);
    ctx.lineTo(64, 43);
    ctx.lineTo(75, cy);
    ctx.lineTo(64, h - 43);
    ctx.lineTo(43, h - 30);
    ctx.lineTo(54, cy);
    ctx.closePath();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(54, cy - 18);
    ctx.lineTo(68, cy);
    ctx.lineTo(54, cy + 18);
    ctx.lineTo(60, cy);
    ctx.closePath();
    ctx.fill();
  });

  // Stress-Fracture Overlay for Damaged Directional Aegis (fx_aegis_crack)
  makeHDCanvas(scene, 'fx_aegis_crack', 108, 148, (ctx, _w, h) => {
    const cy = h * 0.5;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    const cracks = [
      [[74, cy], [58, cy - 16], [44, cy - 32]],
      [[68, cy + 6], [54, cy + 22], [40, cy + 38]],
      [[58, cy - 16], [68, cy - 28]],
      [[54, cy + 22], [66, cy + 34]],
    ];
    for (const poly of cracks) {
      ctx.beginPath();
      ctx.moveTo(poly[0][0], poly[0][1]);
      for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i][0], poly[i][1]);
      ctx.stroke();
    }
  });

  // Lore Prop: Carved Obsidian Astral Rune Obelisk (prop_astral_obelisk)
  makeRawCanvas(scene, 'prop_astral_obelisk', 120, 320, (ctx, w, h) => {
    ctx.imageSmoothingEnabled = true;
    const og = ctx.createLinearGradient(0, 0, w, h);
    og.addColorStop(0, '#1e293b');
    og.addColorStop(0.5, '#0f172a');
    og.addColorStop(1, '#090d1a');
    ctx.fillStyle = og;
    ctx.strokeStyle = '#05070f';
    ctx.lineWidth = 4;

    // Stepped pedestal + tapered obelisk spire
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 10);
    ctx.lineTo(w - 22, 54);
    ctx.lineTo(w - 16, h - 38);
    ctx.lineTo(w - 8, h - 6);
    ctx.lineTo(8, h - 6);
    ctx.lineTo(16, h - 38);
    ctx.lineTo(22, 54);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glowing cyan Astral Core conduit & carved runes
    ctx.strokeStyle = '#00f5d4';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 28);
    ctx.lineTo(w * 0.5, h - 22);
    ctx.stroke();
    for (let ry = 72; ry <= h - 64; ry += 38) {
      ctx.beginPath();
      ctx.moveTo(w * 0.5 - 14, ry);
      ctx.lineTo(w * 0.5, ry - 10);
      ctx.lineTo(w * 0.5 + 14, ry);
      ctx.stroke();
    }
  });

  // Lore Prop: Emperor Octa's Geometric Astral Throne (prop_astral_throne)
  makeRawCanvas(scene, 'prop_astral_throne', 260, 340, (ctx, w, h) => {
    ctx.imageSmoothingEnabled = true;
    const cx = w * 0.5;
    // Radiant astral energy spire behind throne
    const rg = ctx.createRadialGradient(cx, h * 0.42, 12, cx, h * 0.42, 145);
    rg.addColorStop(0, 'rgba(0, 245, 212, 0.55)');
    rg.addColorStop(0.55, 'rgba(56, 189, 248, 0.22)');
    rg.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, w, h);

    // Carved obsidian geometric throne back & dais
    ctx.fillStyle = '#131c31';
    ctx.strokeStyle = '#05070f';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(cx, 18);
    ctx.lineTo(cx + 68, 86);
    ctx.lineTo(cx + 88, h - 54);
    ctx.lineTo(cx + 112, h - 10);
    ctx.lineTo(cx - 112, h - 10);
    ctx.lineTo(cx - 88, h - 54);
    ctx.lineTo(cx - 68, 86);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cyan astral core diamond & conduit circuits
    ctx.strokeStyle = '#00f5d4';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(cx, 44);
    ctx.lineTo(cx + 42, 102);
    ctx.lineTo(cx + 42, h - 62);
    ctx.moveTo(cx, 44);
    ctx.lineTo(cx - 42, 102);
    ctx.lineTo(cx - 42, h - 62);
    ctx.stroke();

    ctx.fillStyle = '#74f2ff';
    ctx.beginPath();
    ctx.moveTo(cx, 88);
    ctx.lineTo(cx + 20, 118);
    ctx.lineTo(cx, 148);
    ctx.lineTo(cx - 20, 118);
    ctx.closePath();
    ctx.fill();
  });

  // Lore Prop: Fortified Stone Harbor Bastion Tower (prop_harbor_bastion)
  makeRawCanvas(scene, 'prop_harbor_bastion', 220, 260, (ctx, w, h) => {
    ctx.imageSmoothingEnabled = true;
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#334155');
    bg.addColorStop(1, '#0f172a');
    ctx.fillStyle = bg;
    ctx.strokeStyle = '#05070f';
    ctx.lineWidth = 4.5;

    // Crenellated stone harbor tower
    ctx.beginPath();
    ctx.moveTo(18, 36);
    for (let bx = 18; bx < w - 36; bx += 36) {
      ctx.lineTo(bx, 14);
      ctx.lineTo(bx + 20, 14);
      ctx.lineTo(bx + 20, 36);
    }
    ctx.lineTo(w - 18, 36);
    ctx.lineTo(w - 10, h - 6);
    ctx.lineTo(10, h - 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Warm torchlit arched embrasures
    for (const wx of [68, w - 68]) {
      ctx.fillStyle = '#070914';
      ctx.beginPath();
      ctx.roundRect(wx - 11, 78, 22, 42, [11, 11, 3, 3]);
      ctx.fill();
      ctx.fillStyle = '#ff9f43';
      ctx.beginPath();
      ctx.roundRect(wx - 7, 84, 14, 30, [7, 7, 2, 2]);
      ctx.fill();
    }
  });

  // 100% Native Procedural Stage Landmarks, States-of-Matter & Optical Light/Glare Frames
  generateProceduralStageCutouts(scene, makeRawCanvas);

  if (useAtlasBatch) {
    const st = getGameAtlasState(scene);
    st.batching = false;
    flushAtlasStateToGPU(scene, st);
  }
}

/* ========================================================================== */
/*  HAT SHOP CARD HERO ART                                                     */
/*                                                                              */
/*  The card used to composite a fixed 0.76x hat sprite in a corner, which left  */
/*  the hat's ink at roughly 18% of the panel: every mythic crown read as the    */
/*  same dark smudge. These bakers measure the hat's real ink inside its baked   */
/*  84x56 canvas and frame it to fill the card's art rect, seated on a frosted   */
/*  glass bust placed from the hat's own crown contact line, with the three      */
/*  legibility passes (rim silhouette, top-left specular bevel, bottom-right     */
/*  shade) composited in the same bake so dark hats keep an edge on #0b1020.     */
/* ========================================================================== */

/**
 * A throwaway canvas for compositing passes that must not register a texture.
 *
 * The legibility passes need to composite against the hat's own alpha, which means an
 * offscreen layer; routing it through the texture manager would leak a key per card.
 */
function makeScratchCanvas(w: number, h: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.round(w));
  canvas.height = Math.max(2, Math.round(h));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d context unavailable for hat card scratch canvas');
  return { canvas, ctx };
}

/**
 * Read a baked texture's alpha as a logical-pixel grid.
 *
 * Downsampled from the HD source by averaging each SS x SS block, because the ink
 * measurement drives a framing scale in LOGICAL units and a per-HD-pixel scan would
 * both cost more and disagree with the logical canvas the framing maths uses.
 * Returns null when the source is not a readable canvas, so callers fall back rather
 * than framing from nothing.
 */
export function readTextureAlphaGrid(
  scene: Phaser.Scene,
  key: string,
  logicalW: number,
  logicalH: number
): Uint8ClampedArray | null {
  const tex = scene.textures.get(key);
  if (!tex) return null;
  const src = tex.getSourceImage() as HTMLCanvasElement | null;
  if (!src || typeof src.getContext !== 'function' || !src.width || !src.height) return null;
  const sctx = src.getContext('2d', { willReadFrequently: true });
  if (!sctx) return null;
  let data: Uint8ClampedArray;
  try {
    data = sctx.getImageData(0, 0, src.width, src.height).data;
  } catch {
    return null;
  }
  const out = new Uint8ClampedArray(logicalW * logicalH);
  const sx = src.width / logicalW;
  const sy = src.height / logicalH;
  for (let y = 0; y < logicalH; y++) {
    const y0 = Math.floor(y * sy);
    const y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
    for (let x = 0; x < logicalW; x++) {
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
      let sum = 0;
      let n = 0;
      for (let yy = y0; yy < y1 && yy < src.height; yy++) {
        for (let xx = x0; xx < x1 && xx < src.width; xx++) {
          sum += data[(yy * src.width + xx) * 4 + 3];
          n++;
        }
      }
      out[y * logicalW + x] = n > 0 ? sum / n : 0;
    }
  }
  return out;
}

/**
 * Rarity-tinted radial backlight behind the hero art.
 *
 * Drawn at full strength here and multiplied by RARITY_BACKLIGHT_ALPHA at the card, so
 * the readability budget lives in HatCardFraming rather than baked into pixels.
 */
export function getHatCardGlowTexture(scene: Phaser.Scene, tierHex: number): string {
  const key = `hat_card_glow_${tierHex.toString(16)}`;
  if (scene.textures.exists(key)) return key;
  makeHDCanvas(scene, key, HAT_CARD_W, HAT_CARD_H, (ctx) => {
    const cx = HERO_ART_RECT.x + HERO_ART_RECT.w / 2;
    const cy = HERO_ART_RECT.y + HERO_ART_RECT.h / 2;
    const hexCss = `#${tierHex.toString(16).padStart(6, '0')}`;
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, HERO_ART_RECT.w * 0.62);
    g.addColorStop(0, withAlpha(`#${tierHex.toString(16).padStart(6, '0')}`, 0.95));
    g.addColorStop(0.45, withAlpha(`#${tierHex.toString(16).padStart(6, '0')}`, 0.42));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, HAT_CARD_W, HAT_CARD_H);
    // A soft elliptical floor pool so the bust reads as standing on something.
    const f = ctx.createRadialGradient(cx, cy + HERO_ART_RECT.h * 0.42, 2, cx, cy + HERO_ART_RECT.h * 0.42, HERO_ART_RECT.w * 0.4);
    f.addColorStop(0, withAlpha(hexCss, 0.5));
    f.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.translate(cx, cy + HERO_ART_RECT.h * 0.42);
    ctx.scale(1, 0.32);
    ctx.translate(-cx, -(cy + HERO_ART_RECT.h * 0.42));
    ctx.fillStyle = f;
    ctx.fillRect(0, 0, HAT_CARD_W, HAT_CARD_H);
    ctx.restore();
  });
  return key;
}

/**
 * The frosted glass mannequin bust the hero hat is seated on.
 *
 * Deliberately faint: it exists to give the hat a head to sit on and a scale cue, not to
 * compete with the hat. Its crown apex is placed at the hat's own crown contact point so
 * the hat seats where a head would actually be.
 */
function drawGlassBust(ctx: CanvasRenderingContext2D, crownX: number, crownY: number): void {
  const headR = 13;
  const headCY = crownY + headR * 0.82;
  ctx.save();
  ctx.fillStyle = `rgba(148,163,184,${GLASS_BUST_ALPHA})`;
  // Shoulders first, so the head overlaps them.
  ctx.beginPath();
  ctx.moveTo(crownX - 26, crownY + 46);
  ctx.quadraticCurveTo(crownX - 24, headCY + headR * 0.7, crownX - 12, headCY + headR * 0.85);
  ctx.lineTo(crownX + 12, headCY + headR * 0.85);
  ctx.quadraticCurveTo(crownX + 24, headCY + headR * 0.7, crownX + 26, crownY + 46);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(crownX, headCY, headR, 0, Math.PI * 2);
  ctx.fill();
  // A lit rim on the head's upper-left so the bust has a form even at 14% alpha.
  ctx.strokeStyle = `rgba(226,232,240,${GLASS_BUST_ALPHA * 1.9 > 1 ? 1 : GLASS_BUST_ALPHA * 1.9})`;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(crownX, headCY, headR - 0.7, Math.PI * 1.05, Math.PI * 1.85);
  ctx.stroke();
  ctx.restore();
}

/**
 * Bake one hat's framed hero art for its shop card.
 *
 * Measure -> frame -> blit -> three legibility passes, all in one bake so the card adds
 * a single image instead of compositing four at draw time.
 */
export function getHatCardHeroTexture(
  scene: Phaser.Scene,
  hat: HatId,
  shape: ShapeId | 'boss_octa'
): string {
  const key = `hat_card_hero_${hat}_${shape}`;
  if (scene.textures.exists(key)) return key;
  const hatKey = getHatTexture(scene, hat, shape);

  makeHDCanvas(scene, key, HAT_CARD_W, HAT_CARD_H, (ctx) => {
    // A card that frames its hat generically beats a card that throws: the shop builds
    // one card per hat in a single loop, so an exception in any one bake used to abort
    // the loop and leave the grid showing every hat before the failing one and none
    // after. The fancy path is therefore best-effort with a conservative fallback.
    try {
      bakeHatCardHero(ctx, scene, hatKey);
    } catch {
      const fallbackTex = hatKey ? scene.textures.get(hatKey) : null;
      const src = (fallbackTex ? fallbackTex.getSourceImage() : null) as HTMLCanvasElement | null;
      drawGlassBust(ctx, HERO_ART_RECT.x + HERO_ART_RECT.w / 2, HERO_ART_RECT.y + HERO_ART_RECT.h * 0.62);
      if (src && src.width) {
        const sc = 1.6;
        ctx.drawImage(
          src, 0, 0, src.width, src.height,
          HERO_ART_RECT.x + (HERO_ART_RECT.w - HAT_CANVAS_W * sc) / 2,
          HERO_ART_RECT.y + (HERO_ART_RECT.h - HAT_CANVAS_H * sc) / 2,
          HAT_CANVAS_W * sc, HAT_CANVAS_H * sc
        );
      }
    }
  });
  return key;
}

/**
 * The measured hero bake: ink scan -> framing -> glass bust -> hat -> legibility passes.
 */
export function bakeHatCardHero(
  ctx: CanvasRenderingContext2D,
  scene: Phaser.Scene,
  hatKey: string | null
): void {
  {
    // Measure FIRST: the bust has to sit under the hat's real crown point, and the
    // framing has to come from the hat's real ink, so neither can be drawn before the
    // scan. A hat whose pixels cannot be read falls back rather than framing from
    // nothing.
    const grid = hatKey ? readTextureAlphaGrid(scene, hatKey, HAT_CANVAS_W, HAT_CANVAS_H) : null;
    const ink = grid
      ? measureInkBox((x, y) => grid[y * HAT_CANVAS_W + x], HAT_CANVAS_W, HAT_CANVAS_H, INK_ALPHA_THRESHOLD)
      : null;
    const fr = computeHeroFraming(ink);
    drawGlassBust(ctx, fr.crownX, fr.crownY);
    if (!hatKey) return; // `none`: the bust alone is the honest picture.

    const hatTex = scene.textures.get(hatKey);
    const src = (hatTex ? hatTex.getSourceImage() : null) as HTMLCanvasElement | null;
    if (!src || !src.width) return;

    // The hat goes into a scratch canvas at card resolution so the legibility passes
    // composite against the hat's own alpha instead of the bust's.
    const pw = Math.max(2, Math.round(HAT_CARD_W * SS));
    const ph = Math.max(2, Math.round(HAT_CARD_H * SS));
    const layer = makeScratchCanvas(pw, ph);
    const lctx = layer.ctx;
    lctx.imageSmoothingEnabled = true;
    lctx.imageSmoothingQuality = 'high';
    lctx.scale(SS, SS);
    lctx.drawImage(src, 0, 0, src.width, src.height, fr.x, fr.y, HAT_CANVAS_W * fr.scale, HAT_CANVAS_H * fr.scale);

    // Pass 1: a flat ink-coloured silhouette of the hat, drawn at eight offsets BEHIND
    // it, so a dark hat keeps a crisp edge against a dark card.
    const sil = makeScratchCanvas(pw, ph);
    sil.ctx.drawImage(layer.canvas, 0, 0);
    sil.ctx.globalCompositeOperation = 'source-in';
    sil.ctx.fillStyle = '#0b1020';
    sil.ctx.fillRect(0, 0, pw, ph);
    const d = RIM_CONTRAST_PX * SS;
    for (const [ox, oy] of [
      [-d, 0], [d, 0], [0, -d], [0, d],
      [-d * 0.7, -d * 0.7], [d * 0.7, -d * 0.7], [-d * 0.7, d * 0.7], [d * 0.7, d * 0.7],
    ]) {
      ctx.drawImage(sil.canvas, ox, oy, pw, ph, 0, 0, pw, ph);
    }

    // Passes 2+3: crisp top-left specular bevel and bottom-right shade. Shifting the
    // silhouette under `source-atop` lights exactly the edge pixels that face the key
    // light and shades the ones that face away.
    const b = SPECULAR_BEVEL_PX * SS;
    lctx.globalCompositeOperation = 'source-atop';
    lctx.globalAlpha = 0.8;
    lctx.drawImage(sil.canvas, -b, -b);
    lctx.globalAlpha = 0.5;
    lctx.drawImage(sil.canvas, b, b);
    lctx.globalAlpha = 1;
    lctx.globalCompositeOperation = 'source-over';

    ctx.drawImage(layer.canvas, 0, 0, pw, ph, 0, 0, pw, ph);
  }
}

/**
 * The hover glint sweep: one diagonal soft-white band across the card, ADD-blended and
 * alpha-animated by the card. Baked once, shared by every card.
 */
export function getHatCardGlintTexture(scene: Phaser.Scene): string {
  const key = 'hat_card_glint';
  if (scene.textures.exists(key)) return key;
  makeHDCanvas(scene, key, HAT_CARD_W, HAT_CARD_H, (ctx) => {
    ctx.save();
    ctx.translate(HAT_CARD_W / 2, HAT_CARD_H / 2);
    ctx.rotate((-20 * Math.PI) / 180);
    const g = ctx.createLinearGradient(-HAT_CARD_W * 0.5, 0, HAT_CARD_W * 0.5, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.42, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.58, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-HAT_CARD_W, -HAT_CARD_H, HAT_CARD_W * 2, HAT_CARD_H * 2);
    ctx.restore();
  });
  return key;
}
