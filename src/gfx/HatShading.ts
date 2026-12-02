/**
 * Registry-wide hat shading policy.
 *
 * Every hat used to pick its own gradient stops, so a gold crown and a steel helm in
 * the same shop row were lit from different directions and shaded with different
 * contrast. That reads as inconsistent art rather than as varied materials, and it is
 * why the dark mythic hats disappeared into the card background while the bright ones
 * popped: they were not being shaded by the same rule.
 *
 * This module makes the rule explicit and data-driven. One key light direction, one
 * three-tone ramp, and the ramp's tones derived from each hat's own catalog accent
 * (`vfxHex`) pulled toward neutral so the bevel tints the hat instead of flooding it.
 * The bevel's extent comes from the hat's fit category and the wearer's measured crown
 * geometry, so a brow-wrapping headband and a full helm get bands proportional to their
 * own footprint rather than to a shared constant.
 *
 * Pure and DOM-free apart from the two canvas primitives at the bottom, which take a
 * `CanvasRenderingContext2D` and nothing from Phaser — so the policy is testable in
 * Node across the whole catalog while the drawing stays in the bakers.
 */

import type { HatArtStyle, HatSpec, ShapeId } from '../types';
import {
  getHatFitCategory,
  getShapeCrownGeometry,
  type HatFitCategory,
} from './HatGeometryEngine';

/* -------------------------------------------------------------------------- */
/*  Colour maths                                                               */
/* -------------------------------------------------------------------------- */

export interface CelTones {
  /** Shadow tone, bottom-right of the key light. */
  shadow: string;
  /** Mid tone, the surface's own body colour. */
  mid: string;
  /** Highlight tone, top-left of the key light. */
  light: string;
}

/** Sweep direction of the registry's single key light, radians from +x. */
export const CEL_LIGHT_ANGLE_RAD = (-135 * Math.PI) / 180;

/**
 * Read a colour as an RGB triple, accepting `#rgb`, `#rrggbb` and `rgb()/rgba()`.
 *
 * Functional notation is accepted because a colour this module produced itself can come
 * back through it: `mixHex` feeds `hatBevelTones`, whose output feeds `withAlpha`. If the
 * parser rejected a format the mixer emitted, `withAlpha` would take its unparseable
 * fallback and paint every band white — a silent wash-out that compiles and draws fine.
 */
export function parseColor(css: string): [number, number, number] | null {
  const t = css.trim();
  const fn = t.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  if (fn) {
    const [r, g, b] = [Number(fn[1]), Number(fn[2]), Number(fn[3])];
    if (![r, g, b].every(Number.isFinite)) return null;
    return [r, g, b];
  }
  let h = t.replace('#', '');
  if (h.length === 3) h = h[0]! + h[0]! + h[1]! + h[1]! + h[2]! + h[2]!;
  if (h.length !== 6 || !/^[0-9a-fA-F]{6}$/.test(h)) return null;
  const n = parseInt(h, 16);
  if (!Number.isFinite(n)) return null;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function clampChannel(v: number): number {
  return Math.round(Math.min(255, Math.max(0, v)));
}

/** Opaque `#rrggbb`, the format every gradient stop and tone in the engine uses. */
function toHexCss(r: number, g: number, b: number): string {
  const hex = (v: number) => clampChannel(v).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function toCss(r: number, g: number, b: number, a: number): string {
  const al = Number.isFinite(a) ? Math.min(1, Math.max(0, a)) : 0;
  return `rgba(${clampChannel(r)},${clampChannel(g)},${clampChannel(b)},${al})`;
}

/** Turn a `#rgb`/`#rrggbb` literal into an `rgba()` string at the given alpha. */
export function withAlpha(hex: string, alpha: number): string {
  const rgb = parseColor(hex);
  if (!rgb) return `rgba(255,255,255,${Math.min(1, Math.max(0, alpha))})`;
  return toCss(rgb[0], rgb[1], rgb[2], alpha);
}

/**
 * Linear blend between two hex colours in sRGB space.
 *
 * sRGB rather than linear-light because every other gradient in the engine interpolates
 * the same way; matching the existing convention matters more here than physical
 * accuracy, since these tones are composited over art that was built with it.
 */
export function mixHex(a: string, b: string, t: number): string {
  const ca = parseColor(a);
  const cb = parseColor(b);
  if (!ca || !cb) return a;
  const k = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0;
  // Opaque hex, not rgba(): this output is consumed by `withAlpha`, which needs to read
  // it back as a colour to attach an alpha to.
  return toHexCss(
    ca[0] + (cb[0] - ca[0]) * k,
    ca[1] + (cb[1] - ca[1]) * k,
    ca[2] + (cb[2] - ca[2]) * k
  );
}

/** `#rrggbb` from a catalog colour integer. */
export function hexFromNumber(n: number): string {
  if (!Number.isFinite(n)) return '#808080';
  const v = Math.round(n) & 0xffffff;
  return `#${v.toString(16).padStart(6, '0')}`;
}

/* -------------------------------------------------------------------------- */
/*  Tone policy                                                                */
/* -------------------------------------------------------------------------- */

const WHITE = '#ffffff';
const NEUTRAL_MID = '#94a3b8';
const NEAR_BLACK = '#0b1020';

/**
 * Fallback ramp per art style, for hats with no catalog accent colour.
 *
 * Each family gets a neutral ramp in its own temperature so an unaccented hat still
 * belongs to its art family: cool steel for the realistic metals, slate for the
 * stylized cartoon hats, cyan for the vector/neon hats, ink for the pixel hats.
 */
export const NEUTRAL_TONES_BY_STYLE: Readonly<Record<HatArtStyle, CelTones>> = Object.freeze({
  realistic: Object.freeze({ shadow: '#1c1917', mid: '#a8a29e', light: '#fafaf9' }),
  stylized: Object.freeze({ shadow: '#1f2937', mid: NEUTRAL_MID, light: '#f8fafc' }),
  vector: Object.freeze({ shadow: '#0e7490', mid: '#22d3ee', light: '#ecfeff' }),
  pixel256: Object.freeze({ shadow: '#090d16', mid: '#475569', light: '#f8fafc' }),
});

/**
 * How strongly the hat's accent colour tints each tone, 0 = neutral, 1 = pure accent.
 *
 * The highlight stays closest to white and the shadow closest to black, so the ramp
 * reads as light and shade on a material rather than as three swatches of the accent.
 */
/**
 * Tint weights, measured across every accent the catalog carries.
 *
 * At 0.38 shadow tint the bright cyan accents (`vector_visor`, `holo_cyber_halo`) pulled
 * their shadow tone up to luminance 0.38 — as bright as a mid tone, which flattened the
 * ramp to a wash. 0.28 keeps every accent's shadow under 0.30 and every highlight above
 * 0.80, with light > mid > shadow holding on all of them. `tests/hatShading.test.ts`
 * asserts those bounds so a future accent cannot silently break them.
 */
export const ACCENT_TINT: Readonly<Record<'light' | 'mid' | 'shadow', number>> = Object.freeze({
  light: 0.34,
  mid: 0.5,
  shadow: 0.28,
});

/**
 * The three-tone ramp for a hat.
 *
 * Derived from the hat's own `vfxHex` when it has one, so the bevel is tinted by the
 * colour the catalog already associates with that hat — the same colour its shop-card
 * backlight and its animated VFX use. That keeps one hat reading as one object across
 * the card glow, the baked art and the in-world motes.
 */
export function hatBevelTones(spec: HatSpec): CelTones {
  const fallback = NEUTRAL_TONES_BY_STYLE[spec.artStyle] ?? NEUTRAL_TONES_BY_STYLE.stylized;
  if (typeof spec.vfxHex !== 'number' || !Number.isFinite(spec.vfxHex)) return fallback;
  const accent = hexFromNumber(spec.vfxHex);
  return {
    light: mixHex(WHITE, accent, ACCENT_TINT.light),
    mid: mixHex(NEUTRAL_MID, accent, ACCENT_TINT.mid),
    shadow: mixHex(NEAR_BLACK, accent, ACCENT_TINT.shadow),
  };
}

/**
 * Bevel strength.
 *
 * Uniform across the registry on purpose — the point is consistency. Pixel hats get a
 * slightly lighter hand because their bevel is a hard 1px edge row rather than a band,
 * so the same number would read as heavier.
 */
export function hatBevelStrength(spec: HatSpec): number {
  return spec.artStyle === 'pixel256' ? 0.68 : 0.82;
}

/**
 * Whether the hat takes the crisp pixel bevel rather than the cel bands.
 *
 * Driven by `artStyle` rather than by a per-hat list: a pixel-art hat shaded with smooth
 * gradient bands loses the stepped edge that defines it, and a painted hat shaded with
 * 1px edge rows looks outlined rather than lit.
 */
export function hatBevelIsPixel(spec: HatSpec): boolean {
  return spec.artStyle === 'pixel256';
}

/* -------------------------------------------------------------------------- */
/*  Extent policy                                                              */
/* -------------------------------------------------------------------------- */

/**
 * How far above and below the crown line, and how much wider than the crown chord, the
 * bevel box extends for each fit category.
 *
 * Derived from what each category physically covers: a brow-wrap headband is a shallow
 * band that spreads wide (its tails run out to the sides), a full helm is tall and
 * close to the head, a side-clamp diadem spreads widest because its wings reach past the
 * silhouette, and a floating halo sits highest with nothing below it.
 */
export const CATEGORY_BEVEL_EXTENT: Readonly<
  Record<HatFitCategory, { up: number; down: number; widen: number }>
> = Object.freeze({
  halo_float: Object.freeze({ up: 40, down: 6, widen: 16 }),
  full_helm: Object.freeze({ up: 34, down: 8, widen: 12 }),
  crown_brim: Object.freeze({ up: 32, down: 6, widen: 14 }),
  side_clamp: Object.freeze({ up: 34, down: 8, widen: 26 }),
  brow_wrap: Object.freeze({ up: 18, down: 10, widen: 28 }),
});

/** Logical hat-canvas bounds, for clamping the bevel box. */
export const BEVEL_CANVAS_W = 84;
export const BEVEL_CANVAS_H = 56;

export interface BevelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The region a hat's bevel bands are laid over.
 *
 * Clamped to the canvas, because the band boundaries are proportional to this box: a box
 * that ran off the canvas would push the highlight band off the hat and leave it lit from
 * the wrong side. Clamping keeps the bands on the art even for the wide categories.
 */
export function hatBevelBox(
  spec: HatSpec,
  shape: ShapeId | 'boss_octa',
  cx: number,
  baseY: number
): BevelBox {
  const cat = getHatFitCategory(spec.id);
  const ext = CATEGORY_BEVEL_EXTENT[cat] ?? CATEGORY_BEVEL_EXTENT.crown_brim;
  const geom = getShapeCrownGeometry(shape);
  const halfW = Math.max(6, geom.chordHalfW + ext.widen);

  let x = cx - halfW;
  let y = baseY - ext.up;
  let w = halfW * 2;
  let h = ext.up + ext.down;

  // Clamp into the canvas, preserving size where it fits and shrinking only when the
  // category genuinely wants more room than the canvas has.
  if (w > BEVEL_CANVAS_W) {
    w = BEVEL_CANVAS_W;
    x = (BEVEL_CANVAS_W - w) / 2;
  } else {
    x = Math.min(Math.max(0, x), BEVEL_CANVAS_W - w);
  }
  if (h > BEVEL_CANVAS_H) {
    h = BEVEL_CANVAS_H;
    y = 0;
  } else {
    y = Math.min(Math.max(0, y), BEVEL_CANVAS_H - h);
  }
  return { x, y, w, h };
}

/* -------------------------------------------------------------------------- */
/*  Canvas primitives                                                          */
/* -------------------------------------------------------------------------- */

/**
 * Three-tone cel bevel composited over whatever is already drawn.
 *
 * Bands are HARD-edged rather than smooth gradients, which is what makes it read as cel
 * shading instead of as a soft wash: highlight across the top-left third, the surface's
 * own colour through the middle, shadow across the bottom-right third. Applied
 * `source-atop` so it follows the silhouette already on the canvas — no caller supplies
 * a path, and the bevel cannot spill onto the head or the card behind it.
 */
export function celBevel3Tone(
  ctx: CanvasRenderingContext2D,
  box: BevelBox,
  tones: CelTones,
  strength = 1
): void {
  const { x, y, w, h } = box;
  if (!(w > 0) || !(h > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const s = Number.isFinite(strength) ? Math.min(2, Math.max(0, strength)) : 1;

  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';

  // Mid-tone unifying wash first, so surfaces built from several gradients share one
  // body colour before the light and shadow bands go over them.
  ctx.fillStyle = withAlpha(tones.mid, 0.16 * s);
  ctx.fillRect(x, y, w, h);

  // Highlight band: full strength to 30% along the light diagonal, then a hard cut.
  const hl = ctx.createLinearGradient(x, y, x + w * 0.72, y + h * 0.72);
  hl.addColorStop(0, withAlpha(tones.light, 0.58 * s));
  hl.addColorStop(0.26, withAlpha(tones.light, 0.3 * s));
  hl.addColorStop(0.3, withAlpha(tones.light, 0.05 * s));
  hl.addColorStop(0.34, 'rgba(255,255,255,0)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hl;
  ctx.fillRect(x, y, w, h);

  // Shadow band: hard start at 66%, deepening to the opposite corner.
  const sh = ctx.createLinearGradient(x + w, y + h, x + w * 0.28, y + h * 0.28);
  sh.addColorStop(0, withAlpha(tones.shadow, 0.6 * s));
  sh.addColorStop(0.24, withAlpha(tones.shadow, 0.3 * s));
  sh.addColorStop(0.34, withAlpha(tones.shadow, 0.06 * s));
  sh.addColorStop(0.4, 'rgba(0,0,0,0)');
  sh.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sh;
  ctx.fillRect(x, y, w, h);

  ctx.restore();
}

/**
 * Three-tone bevel for pixel-art hats: crisp 1px edge rows instead of gradient bands.
 *
 * The pixel256 hats are drawn on a 2px grid, so a smooth cel gradient blurs the very
 * stepped edge that defines them. This lays a bright pixel row along the top and left and
 * a dark row along the bottom and right — the same lighting direction as
 * `celBevel3Tone`, expressed in the pixel vocabulary.
 */
export function pixelBevel3Tone(
  ctx: CanvasRenderingContext2D,
  box: BevelBox,
  tones: CelTones,
  px = 1
): void {
  const { x, y, w, h } = box;
  if (!(w > 0) || !(h > 0) || !(px > 0)) return;
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = withAlpha(tones.light, 0.8);
  ctx.fillRect(x, y, w, px);
  ctx.fillRect(x, y, px, h);
  ctx.fillStyle = withAlpha(tones.shadow, 0.72);
  ctx.fillRect(x, y + h - px, w, px);
  ctx.fillRect(x + w - px, y, px, h);
  ctx.fillStyle = withAlpha(tones.mid, 0.14);
  ctx.fillRect(x + px, y + px, Math.max(0, w - px * 2), Math.max(0, h - px * 2));
  ctx.restore();
}

/**
 * Apply the registry's shading to a finished hat.
 *
 * The single call site both bakers use, so there is exactly one place where "how a hat is
 * lit" is decided. Called after the hat's own art and after the crown clip is released:
 * `source-atop` only paints where pixels already exist, so the clip is not needed to keep
 * the bevel on the hat, and releasing it first means all 30 hats are shaded in the same
 * canvas state instead of 12 of them inside a clip and 18 outside one.
 */
export function applyHatShading(
  ctx: CanvasRenderingContext2D,
  spec: HatSpec,
  shape: ShapeId | 'boss_octa',
  cx: number,
  baseY: number
): void {
  const tones = hatBevelTones(spec);
  const box = hatBevelBox(spec, shape, cx, baseY);
  if (hatBevelIsPixel(spec)) {
    pixelBevel3Tone(ctx, box, tones, 1);
  } else {
    celBevel3Tone(ctx, box, tones, hatBevelStrength(spec));
  }
}
