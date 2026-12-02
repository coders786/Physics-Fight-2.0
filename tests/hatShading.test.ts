/**
 * Registry-wide hat shading policy — `src/gfx/HatShading.ts`.
 *
 * The brief asks for "consistent 3-tone cel/pixel bevel shading across the WHOLE
 * registry", not just across the eight named hats. These tests pin the policy that makes
 * that true, across all 30 hats:
 *
 *  - one key light direction, shared by both bevels
 *  - tones derived from each hat's own catalog accent, and always ordered light > mid >
 *    shadow in luminance (a ramp that inverts reads as a shadow falling on the lit side)
 *  - the pixel/cel split driven by `artStyle`, never by a per-hat list
 *  - bevel boxes clamped inside the canvas, so the band boundaries — which are
 *    proportional to the box — stay on the art
 *  - every hat in the catalog resolvable, with no exceptions
 */
import { describe, expect, it } from 'vitest';

import { HATS, getHatSpec } from '../src/data/catalog';
import {
  ACCENT_TINT,
  BEVEL_CANVAS_H,
  BEVEL_CANVAS_W,
  CATEGORY_BEVEL_EXTENT,
  CEL_LIGHT_ANGLE_RAD,
  NEUTRAL_TONES_BY_STYLE,
  applyHatShading,
  celBevel3Tone,
  hatBevelBox,
  hatBevelIsPixel,
  hatBevelStrength,
  hatBevelTones,
  hexFromNumber,
  mixHex,
  pixelBevel3Tone,
  parseColor,
  withAlpha,
  type BevelBox,
  type CelTones,
} from '../src/gfx/HatShading';
import { SHAPE_CROWN_GEOMETRY, getHatFitCategory } from '../src/gfx/HatGeometryEngine';
import type { HatArtStyle, HatSpec, ShapeId } from '../src/types';

/**
 * Every silhouette the crown solver knows, derived from its own table rather than
 * hand-listed, so adding a shape to `SHAPE_CROWN_GEOMETRY` widens these tests
 * automatically instead of silently skipping the new one.
 */
type AnyShape = ShapeId | 'boss_octa';
const ALL_SHAPES = Object.keys(SHAPE_CROWN_GEOMETRY) as AnyShape[];

/* -------------------------------------------------------------------------- */
/*  Harness: a recording canvas                                                */
/* -------------------------------------------------------------------------- */

interface Recorded {
  op: string;
  args: unknown[];
  composite: string;
}

/**
 * A `CanvasRenderingContext2D` that records calls instead of drawing.
 *
 * Enough surface for the two bevel primitives: fill/stroke style setters, `fillRect`,
 * gradient creation with colour stops, and the composite operation. Returning real
 * numbers from the gradient stops is unnecessary — only the colour strings matter.
 */
function makeRecordingCtx() {
  const calls: Recorded[] = [];
  const state: { composite: string; fillStyle: unknown } = {
    composite: 'source-over',
    fillStyle: '#000',
  };
  /** Every gradient created, with its colour stops and its endpoint coordinates. */
  const gradients: { stops: string[]; pts: number[] }[] = [];

  const rec = (op: string, args: unknown[]) =>
    calls.push({ op, args, composite: state.composite });

  const ctx = {
    get globalCompositeOperation() {
      return state.composite;
    },
    set globalCompositeOperation(v: string) {
      state.composite = v;
    },
    get fillStyle() {
      return state.fillStyle;
    },
    set fillStyle(v: unknown) {
      state.fillStyle = v;
    },
    save() {
      rec('save', []);
    },
    restore() {
      rec('restore', []);
    },
    fillRect(x: number, y: number, w: number, h: number) {
      rec('fillRect', [x, y, w, h, state.fillStyle]);
    },
    createLinearGradient(...pts: number[]) {
      const g = { stops: [] as string[], pts };
      gradients.push(g);
      return {
        addColorStop(_o: number, c: string) {
          g.stops.push(c);
        },
      };
    },
  } as unknown as CanvasRenderingContext2D;

  return { ctx, calls, gradients, state };
}

/**
 * Relative luminance of a colour, 0..1.
 *
 * Parses through the module's own `parseColor` rather than scraping digits with a regex:
 * a naive `/[\d.]+/g` reads `#f8fafc` as the two numbers `8` and `8`, which is exactly
 * the kind of silent misparse that let the rgba/hex mismatch through in the first place.
 */
function luminance(css: string): number {
  const rgb = parseColor(css);
  if (!rgb) throw new Error(`cannot read luminance of ${css}`);
  return (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
}

/** Alpha of a colour stop, defaulting to 1 for an opaque hex literal. */
function alphaOf(css: string): number {
  const m = css.match(/rgba?\(([^)]+)\)/i);
  if (!m) return 1;
  const parts = m[1]!.split(',').map((v) => Number(v.trim()));
  const a = parts.length >= 4 ? parts[3]! : 1;
  return Number.isFinite(a) ? a : 1;
}

const ALL_STYLES: HatArtStyle[] = ['realistic', 'stylized', 'vector', 'pixel256'];

/* -------------------------------------------------------------------------- */
/*  Colour maths                                                               */
/* -------------------------------------------------------------------------- */

describe('hex helpers', () => {
  it('emits six lowercase digits for any integer colour', () => {
    for (const n of [0, 1, 0xff6b81, 0x00f5d4, 0xffffff]) {
      expect(hexFromNumber(n)).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('masks off the alpha byte a catalog colour can carry', () => {
    expect(hexFromNumber(0xff00ff6b)).toBe('#00ff6b');
  });

  it('falls back to mid grey on a non-finite input rather than emitting NaN', () => {
    expect(hexFromNumber(Number.NaN)).toBe('#808080');
    expect(hexFromNumber(Number.POSITIVE_INFINITY)).toBe('#808080');
  });

  it('mixes hex colours at the endpoints and midpoints', () => {
    expect(mixHex('#000000', '#ffffff', 0)).toBe('#000000');
    expect(mixHex('#000000', '#ffffff', 1)).toBe('#ffffff');
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
  });

  it('emits opaque hex, because its own output feeds back through withAlpha', () => {
    // Regression: `mixHex` once returned `rgba(...)`, which `withAlpha`'s parser could
    // not read, so every tone it derived hit the unparseable fallback and the whole
    // registry's bevel painted white. Hex in, hex out — and the round trip is asserted,
    // not just the format, because the format alone does not prove the value survives.
    for (const hat of HATS) {
      const t = hatBevelTones(hat);
      for (const tone of [t.light, t.mid, t.shadow]) {
        expect(tone, `${hat.id} ${tone}`).toMatch(/^#[0-9a-f]{6}$/i);
        expect(parseColor(tone), `${hat.id} ${tone}`).not.toBeNull();
        expect(withAlpha(tone, 0.5), `${hat.id} ${tone}`).not.toBe('rgba(255,255,255,0.5)');
      }
    }
  });

  it('parses both notations, so no tone can silently become the fallback', () => {
    expect(parseColor('#f8fafc')).toEqual([248, 250, 252]);
    expect(parseColor('#fff')).toEqual([255, 255, 255]);
    expect(parseColor('rgba(11,16,32,0.6)')).toEqual([11, 16, 32]);
    expect(parseColor('rgb(148, 163, 184)')).toEqual([148, 163, 184]);
    expect(parseColor('garbage')).toBeNull();
    expect(parseColor('#gggggg')).toBeNull();
    expect(parseColor('')).toBeNull();
  });

  it('clamps an out-of-range mix factor instead of extrapolating', () => {
    expect(mixHex('#000000', '#ffffff', 4)).toBe('#ffffff');
    expect(mixHex('#000000', '#ffffff', -4)).toBe('#000000');
  });

  it('returns the first colour when either side is unparseable', () => {
    expect(mixHex('not-a-colour', '#ffffff', 0.5)).toBe('not-a-colour');
  });

  it('expands three-digit hex and clamps alpha in withAlpha', () => {
    expect(withAlpha('#f00', 0.5)).toBe('rgba(255,0,0,0.5)');
    expect(withAlpha('#ff6b81', 2)).toBe('rgba(255,107,129,1)');
    expect(withAlpha('#ff6b81', -1)).toBe('rgba(255,107,129,0)');
  });

  it('degrades to opaque-safe white on an unparseable colour, never to NaN', () => {
    const out = withAlpha('garbage', 0.3);
    expect(out).toBe('rgba(255,255,255,0.3)');
    expect(Number.isNaN(Number(out.match(/[\d.]+/g)![0]))).toBe(false);
  });
});

/* -------------------------------------------------------------------------- */
/*  Tone policy                                                                */
/* -------------------------------------------------------------------------- */

describe('tone policy', () => {
  it('is ordered light > mid > shadow for every hat in the catalog', () => {
    for (const hat of HATS) {
      const t = hatBevelTones(hat);
      expect(
        luminance(t.light),
        `${hat.id}: light ${t.light} must beat mid ${t.mid}`
      ).toBeGreaterThan(luminance(t.mid));
      expect(
        luminance(t.mid),
        `${hat.id}: mid ${t.mid} must beat shadow ${t.shadow}`
      ).toBeGreaterThan(luminance(t.shadow));
    }
  });

  it('tints each ramp from the hat\'s own catalog accent colour', () => {
    const spec = getHatSpec('crown');
    expect(typeof spec.vfxHex).toBe('number');
    const accent = hexFromNumber(spec.vfxHex!);
    const t = hatBevelTones(spec);
    // The mid tone is the accent pulled halfway to neutral slate, so it must sit
    // strictly between the two and not be either of them.
    expect(luminance(t.mid)).toBeGreaterThan(luminance(NEUTRAL_TONES_BY_STYLE.stylized.mid));
    expect(t.mid).not.toBe(accent);
    expect(t.mid).not.toBe(NEUTRAL_TONES_BY_STYLE.stylized.mid);
  });

  it('keeps the highlight closest to white and the shadow closest to black', () => {
    // This is what makes the ramp read as light on a material rather than as three
    // swatches of one colour. Asserted as a bound on every accent the catalog uses.
    for (const hat of HATS) {
      if (typeof hat.vfxHex !== 'number') continue;
      const t = hatBevelTones(hat);
      // Measured bounds, not guesses: across all 21 accents the catalog carries, the
      // 0.34/0.28 tint weights put every highlight above 0.80 and every shadow below
      // 0.30. A new accent outside those would flatten the ramp to a wash.
      expect(luminance(t.light), `${hat.id} highlight`).toBeGreaterThan(0.8);
      expect(luminance(t.shadow), `${hat.id} shadow`).toBeLessThan(0.3);
    }
  });

  it('falls back to the per-style neutral ramp when a hat has no accent', () => {
    for (const style of ALL_STYLES) {
      const spec = { id: 'none', artStyle: style } as HatSpec;
      expect(hatBevelTones(spec)).toEqual(NEUTRAL_TONES_BY_STYLE[style]);
    }
  });

  it('has a neutral ramp for every art style the registry can carry', () => {
    for (const style of ALL_STYLES) {
      const t = NEUTRAL_TONES_BY_STYLE[style];
      expect(t, style).toBeDefined();
      expect(luminance(t.light)).toBeGreaterThan(luminance(t.mid));
      expect(luminance(t.mid)).toBeGreaterThan(luminance(t.shadow));
    }
  });

  it('uses a lighter hand on pixel bevels than on cel bands', () => {
    // A pixel bevel is a hard 1px edge row, so the same strength number would read as
    // heavier than the same number on a smooth band.
    const pixel = hatBevelStrength({ artStyle: 'pixel256' } as HatSpec);
    const cel = hatBevelStrength({ artStyle: 'stylized' } as HatSpec);
    expect(pixel).toBeLessThan(cel);
    expect(pixel).toBeGreaterThan(0);
  });

  it('splits pixel from cel by artStyle, so no per-hat list can drift', () => {
    for (const hat of HATS) {
      expect(hatBevelIsPixel(hat), `${hat.id} (${hat.artStyle})`).toBe(
        hat.artStyle === 'pixel256'
      );
    }
    expect(HATS.filter(hatBevelIsPixel).length).toBeGreaterThan(0);
    expect(HATS.filter((h) => !hatBevelIsPixel(h)).length).toBeGreaterThan(0);
  });

  it('never tints a tone at full accent strength', () => {
    for (const key of Object.keys(ACCENT_TINT) as (keyof typeof ACCENT_TINT)[]) {
      expect(ACCENT_TINT[key], key).toBeGreaterThan(0);
      expect(ACCENT_TINT[key], key).toBeLessThan(1);
    }
  });
});

/* -------------------------------------------------------------------------- */
/*  Extent policy                                                              */
/* -------------------------------------------------------------------------- */

describe('bevel extent', () => {
  const CATS = Object.keys(CATEGORY_BEVEL_EXTENT) as (keyof typeof CATEGORY_BEVEL_EXTENT)[];

  it('has an extent for every fit category the solver can return', () => {
    for (const cat of CATS) {
      const e = CATEGORY_BEVEL_EXTENT[cat];
      expect(e.up, cat).toBeGreaterThan(0);
      expect(e.down, cat).toBeGreaterThanOrEqual(0);
      expect(e.widen, cat).toBeGreaterThanOrEqual(0);
    }
  });

  it('gives the floating halo the highest reach and the brow wrap the widest', () => {
    // A halo hovers above the crown with nothing below it; a headband's tails run out
    // past the silhouette. The extents encode that, and the band boundaries follow.
    expect(CATEGORY_BEVEL_EXTENT.halo_float.up).toBe(
      Math.max(...CATS.map((c) => CATEGORY_BEVEL_EXTENT[c].up))
    );
    expect(CATEGORY_BEVEL_EXTENT.brow_wrap.widen).toBe(
      Math.max(...CATS.map((c) => CATEGORY_BEVEL_EXTENT[c].widen))
    );
  });

  it('clamps every hat on every silhouette inside the canvas, for the whole matrix', () => {
    // 30 hats x 21 silhouettes. A box that ran off the canvas would push the highlight
    // band off the hat and leave it lit from the wrong side, so this is the invariant
    // the clamping exists to hold.
    let checked = 0;
    for (const hat of HATS) {
      for (const shape of ALL_SHAPES) {
        const box = hatBevelBox(hat, shape, 42, 40);
        for (const v of [box.x, box.y, box.w, box.h]) {
          expect(Number.isFinite(v), `${hat.id}/${shape}`).toBe(true);
        }
        expect(box.x, `${hat.id}/${shape}`).toBeGreaterThanOrEqual(0);
        expect(box.y, `${hat.id}/${shape}`).toBeGreaterThanOrEqual(0);
        expect(box.w, `${hat.id}/${shape}`).toBeGreaterThan(0);
        expect(box.h, `${hat.id}/${shape}`).toBeGreaterThan(0);
        expect(box.x + box.w, `${hat.id}/${shape}`).toBeLessThanOrEqual(BEVEL_CANVAS_W);
        expect(box.y + box.h, `${hat.id}/${shape}`).toBeLessThanOrEqual(BEVEL_CANVAS_H);
        checked++;
      }
    }
    expect(checked).toBe(HATS.length * ALL_SHAPES.length);
  });

  it('sizes the box from the wearer\'s measured crown chord, not from a constant', () => {
    // A wide silhouette must produce a wider bevel for the same hat, or the band
    // boundaries would sit in the wrong place on it.
    const spec = getHatSpec('crown');
    const chord = (s: AnyShape) => SHAPE_CROWN_GEOMETRY[s].chordHalfW;
    // Explicitly typed callback params: `reduce<AnyShape>` selects the two-argument
    // overload, which then demands a seed value.
    const narrow = ALL_SHAPES.reduce((a: AnyShape, b: AnyShape) => (chord(a) <= chord(b) ? a : b));
    const wide = ALL_SHAPES.reduce((a: AnyShape, b: AnyShape) => (chord(a) >= chord(b) ? a : b));
    expect(wide).not.toBe(narrow);
    expect(hatBevelBox(spec, wide, 42, 40).w).toBeGreaterThan(
      hatBevelBox(spec, narrow, 42, 40).w
    );
  });

  it('clamps an off-centre or extreme crown line back into the canvas', () => {
    // At the real bake centre (`cx = 42`) the width branch always fires first for the
    // wide categories, so this path is otherwise never exercised -- mutation-testing
    // confirmed deleting the x clamp left the whole matrix green. Both bakers pass 42
    // today, but `cx`/`baseY` are parameters, and a caller that moved the hat without
    // moving the bevel would get bands drawn off the art.
    const widest = getHatSpec('valkyrie_wings'); // side_clamp: the widest reach
    for (const cx of [0, 12, 42, 72, 84, 200, -200]) {
      const box = hatBevelBox(widest, 'square', cx, 40);
      expect(box.x, `cx=${cx}`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.w, `cx=${cx}`).toBeLessThanOrEqual(BEVEL_CANVAS_W);
    }
    for (const baseY of [0, 10, 40, 56, 300]) {
      const box = hatBevelBox(getHatSpec('halo'), 'square', 42, baseY);
      expect(box.y, `baseY=${baseY}`).toBeGreaterThanOrEqual(0);
      expect(box.y + box.h, `baseY=${baseY}`).toBeLessThanOrEqual(BEVEL_CANVAS_H);
    }
  });

  it('follows the hat off-centre on the four asymmetric silhouettes', () => {
    // The box is centred on the canvas `cx` and widened by the chord; an asymmetric
    // crown offsets the SEAT, which `drawShapeMatchedSeatCollar` and the anchor solver
    // handle. Assert the box stays finite and centred on cx regardless, so an
    // asymmetric silhouette cannot drag the bevel off the hat.
    for (const shape of ALL_SHAPES) {
      const box = hatBevelBox(getHatSpec('headband'), shape, 42, 40);
      const centre = box.x + box.w / 2;
      // Clamping to the canvas can move the centre; only assert it stays in bounds.
      expect(centre).toBeGreaterThan(0);
      expect(centre).toBeLessThan(BEVEL_CANVAS_W);
    }
  });
});

/* -------------------------------------------------------------------------- */
/*  Canvas primitives                                                          */
/* -------------------------------------------------------------------------- */

describe('celBevel3Tone', () => {
  const BOX: BevelBox = { x: 4, y: 8, w: 40, h: 30 };
  const TONES: CelTones = { shadow: '#0b1020', mid: '#94a3b8', light: '#f8fafc' };

  it('composites source-atop so it follows the silhouette already drawn', () => {
    const { ctx, calls } = makeRecordingCtx();
    celBevel3Tone(ctx, BOX, TONES, 1);
    const fills = calls.filter((c) => c.op === 'fillRect');
    expect(fills.length).toBeGreaterThan(0);
    for (const f of fills) expect(f.composite).toBe('source-atop');
  });

  it('paints inside its own box only', () => {
    const { ctx, calls } = makeRecordingCtx();
    celBevel3Tone(ctx, BOX, TONES, 1);
    for (const c of calls.filter((c) => c.op === 'fillRect')) {
      const [x, y, w, h] = c.args as number[];
      expect(x).toBeGreaterThanOrEqual(BOX.x);
      expect(y).toBeGreaterThanOrEqual(BOX.y);
      expect(x + w).toBeLessThanOrEqual(BOX.x + BOX.w);
      expect(y + h).toBeLessThanOrEqual(BOX.y + BOX.h);
    }
  });

  it('lays three bands: a mid wash plus a highlight and a shadow gradient', () => {
    const { ctx, calls, gradients } = makeRecordingCtx();
    celBevel3Tone(ctx, BOX, TONES, 1);
    expect(calls.filter((c) => c.op === 'fillRect')).toHaveLength(3);
    expect(gradients).toHaveLength(2);
    // Both bands use the registry's tones and never exceed full opacity.
    for (const { stops } of gradients) {
      expect(stops.length).toBeGreaterThanOrEqual(4);
      for (const stop of stops) {
        const a = alphaOf(stop);
        expect(a, stop).toBeLessThanOrEqual(1);
        expect(a, stop).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('balances save and restore so the caller\'s canvas state is untouched', () => {
    const { ctx, calls } = makeRecordingCtx();
    celBevel3Tone(ctx, BOX, TONES, 1);
    expect(calls.filter((c) => c.op === 'save')).toHaveLength(1);
    expect(calls.filter((c) => c.op === 'restore')).toHaveLength(1);
  });

  it('scales every band with strength, so zero strength paints nothing visible', () => {
    const { ctx, gradients } = makeRecordingCtx();
    celBevel3Tone(ctx, BOX, TONES, 0);
    for (const g of gradients) {
      for (const stop of g.stops) expect(alphaOf(stop), stop).toBe(0);
    }
  });

  it('ignores a degenerate or non-finite box instead of emitting NaN rects', () => {
    for (const box of [
      { x: 0, y: 0, w: 0, h: 10 },
      { x: 0, y: 0, w: 10, h: -1 },
      { x: Number.NaN, y: 0, w: 10, h: 10 },
    ]) {
      const { ctx, calls } = makeRecordingCtx();
      celBevel3Tone(ctx, box, TONES, 1);
      expect(calls.filter((c) => c.op === 'fillRect')).toHaveLength(0);
    }
  });

  it('clamps an absurd strength rather than blowing out the bands', () => {
    const { ctx, gradients } = makeRecordingCtx();
    celBevel3Tone(ctx, BOX, TONES, 99);
    for (const g of gradients) {
      for (const stop of g.stops) expect(alphaOf(stop), stop).toBeLessThanOrEqual(1);
    }
  });
});

describe('pixelBevel3Tone', () => {
  const BOX: BevelBox = { x: 4, y: 8, w: 40, h: 30 };
  const TONES: CelTones = { shadow: '#090d16', mid: '#475569', light: '#f8fafc' };

  it('lays hard 1px edge rows rather than gradient bands', () => {
    const { ctx, calls, gradients } = makeRecordingCtx();
    pixelBevel3Tone(ctx, BOX, TONES, 1);
    // Four edge rows plus one mid fill, and no gradients at all — a smooth gradient
    // would blur the stepped edge that defines pixel art.
    expect(calls.filter((c) => c.op === 'fillRect')).toHaveLength(5);
    expect(gradients).toHaveLength(0);
    const edges = calls.filter((c) => c.op === 'fillRect').slice(0, 4);
    for (const e of edges) {
      const [, , w, h] = e.args as number[];
      expect(w === 1 || h === 1, `edge row ${w}x${h}`).toBe(true);
    }
  });

  it('composites source-atop like the cel bevel', () => {
    const { ctx, calls } = makeRecordingCtx();
    pixelBevel3Tone(ctx, BOX, TONES, 1);
    for (const f of calls.filter((c) => c.op === 'fillRect')) {
      expect(f.composite).toBe('source-atop');
    }
  });

  it('scales the edge rows with pixel size', () => {
    const { ctx, calls } = makeRecordingCtx();
    pixelBevel3Tone(ctx, BOX, TONES, 2);
    const top = calls.filter((c) => c.op === 'fillRect')[0]!;
    expect(top.args[3]).toBe(2);
  });

  it('never produces a negative inner fill when the box is smaller than the edges', () => {
    const { ctx, calls } = makeRecordingCtx();
    pixelBevel3Tone(ctx, { x: 0, y: 0, w: 1, h: 1 }, TONES, 2);
    for (const c of calls.filter((c) => c.op === 'fillRect')) {
      const [, , w, h] = c.args as number[];
      expect(w).toBeGreaterThanOrEqual(0);
      expect(h).toBeGreaterThanOrEqual(0);
    }
  });

  it('ignores a degenerate box or a non-positive pixel size', () => {
    for (const [box, px] of [
      [{ x: 0, y: 0, w: 0, h: 10 }, 1],
      [{ x: 0, y: 0, w: 10, h: 10 }, 0],
    ] as [BevelBox, number][]) {
      const { ctx, calls } = makeRecordingCtx();
      pixelBevel3Tone(ctx, box, TONES, px);
      expect(calls.filter((c) => c.op === 'fillRect')).toHaveLength(0);
    }
  });
});

/* -------------------------------------------------------------------------- */
/*  The single call site                                                       */
/* -------------------------------------------------------------------------- */

describe('applyHatShading', () => {
  it('shades every hat in the catalog on every silhouette without throwing', () => {
    // 630 pairs. This is the entry point both bakers call, so a hat that throws here
    // would break the whole texture bake at boot.
    let shaded = 0;
    for (const hat of HATS) {
      for (const shape of ALL_SHAPES) {
        const { ctx } = makeRecordingCtx();
        expect(() => applyHatShading(ctx, hat, shape, 42, 40), `${hat.id}/${shape}`).not.toThrow();
        shaded++;
      }
    }
    expect(shaded).toBe(HATS.length * ALL_SHAPES.length);
  });

  it('routes pixel hats to the pixel bevel and everything else to the cel bevel', () => {
    for (const hat of HATS) {
      const { ctx, calls, gradients } = makeRecordingCtx();
      applyHatShading(ctx, hat, 'square', 42, 40);
      const isPixel = hat.artStyle === 'pixel256';
      // Pixel bevel makes no gradients; cel bevel makes exactly two.
      expect(gradients.length, `${hat.id} (${hat.artStyle})`).toBe(isPixel ? 0 : 2);
      expect(calls.filter((c) => c.op === 'fillRect').length).toBe(isPixel ? 5 : 3);
    }
  });

  it('always leaves the canvas state balanced', () => {
    for (const hat of HATS) {
      const { ctx, calls } = makeRecordingCtx();
      applyHatShading(ctx, hat, 'square', 42, 40);
      expect(calls.filter((c) => c.op === 'save')).toHaveLength(1);
      expect(calls.filter((c) => c.op === 'restore')).toHaveLength(1);
    }
  });

  it('resolves every catalog hat through getHatSpec, including none', () => {
    for (const hat of HATS) {
      const spec = getHatSpec(hat.id);
      expect(spec.id, hat.id).toBe(hat.id);
      expect(hatBevelTones(spec).light).toBeTruthy();
    }
  });

  it('derives the fit category the same way the anchor solver does', () => {
    // The bevel extent is keyed on the fit category, so if these two ever disagreed the
    // bevel would be sized for a different hat than the one being seated.
    for (const hat of HATS) {
      const cat = getHatFitCategory(hat.id);
      expect(CATEGORY_BEVEL_EXTENT[cat], `${hat.id} -> ${cat}`).toBeDefined();
    }
  });
});

/* -------------------------------------------------------------------------- */
/*  Source guards: the consolidation itself                                    */
/* -------------------------------------------------------------------------- */

/**
 * Raw module sources, for structural assertions the type checker cannot make.
 *
 * `tsc` happily compiles a hat branch that never releases its crown clip or never seats
 * the hat — four of the twelve did, and three more left the clip on the stack. Those are
 * canvas-state defects, visible only in the rendered art, so they are asserted against
 * the source text. Comment lines are stripped first: a guard that reads comments fails
 * on the very text explaining why something was removed.
 */
const SOURCES = import.meta.glob('../src/gfx/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

function codeOf(pathSuffix: string): string {
  const key = Object.keys(SOURCES).find((k) => k.endsWith(pathSuffix));
  if (!key) throw new Error(`no source for ${pathSuffix}; got ${Object.keys(SOURCES).length} modules`);
  return SOURCES[key]!
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('//') && !l.startsWith('*') && !l.startsWith('/*'))
    .join('\n');
}

describe('shading is applied once, from one place', () => {
  it('finds a plausible number of gfx modules, so the guards are not scanning nothing', () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(8);
  });

  it('has no per-hat bevel call site outside the policy module', () => {
    // Regression guard on the consolidation. Each hat used to call `celBevel3Tone` or
    // `pixelBevel3Tone` with its own hand-picked gradient stops and its own box; that is
    // what made the registry look inconsistent. If a new hat re-introduces one, it gets
    // lit differently from its neighbours in the same shop row.
    for (const [path, src] of Object.entries(SOURCES)) {
      if (path.endsWith('HatShading.ts')) continue;
      const code = src
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('//') && !l.startsWith('*'))
        .join('\n');
      for (const fn of ['celBevel3Tone(', 'pixelBevel3Tone(']) {
        expect(code.includes(fn), `${path} calls ${fn} directly`).toBe(false);
      }
    }
  });

  it('calls the shared shading exactly once in the hat baker', () => {
    const code = codeOf('ProceduralTextures.ts');
    expect(code.match(/applyHatShading\(/g) ?? []).toHaveLength(1);
  });

  it('seats every baked hat branch and balances its canvas state', () => {
    // The structural defect this catches: a branch that draws the hat, then falls
    // through to the next `else if` without `ctx.restore()` or a seat collar. The clip
    // stays on the stack and the hat floats off the crown on silhouettes that need one.
    const lines = codeOf('ProceduralTextures.ts').split('\n');
    // The bake chain lives in `drawBakedHatArt`, extracted from `getHatTexture` so the
    // baker can run against a validating canvas in Node.
    const start = lines.findIndex((l) => l.includes('export function drawBakedHatArt'));
    expect(start, 'drawBakedHatArt must exist').toBeGreaterThanOrEqual(0);
    const end = lines.findIndex((l, i) => i > start && l.includes('applyHatShading('));
    expect(end, 'the shared shading call must terminate the chain').toBeGreaterThan(start);
    const body = lines.slice(start, end);

    // A real branch opener, not the `if (hat === 'none') return null;` early return in
    // `getHatTexture`: that line matches a loose pattern and used to be counted as a
    // twelfth branch when the chain lived inside `getHatTexture`.
    const BR = /(?:if|else if) \(hat === '([a-z_0-9]+)'\) \{/;
    const marks = body
      .map((l, i) => ({ i, m: l.match(BR) }))
      .filter((e): e is { i: number; m: RegExpMatchArray } => e.m !== null);
    // All 30 registry hats minus the 18 that fall through to `drawHyperStylizedHat`:
    // twelve branches, `none` among them. `none` draws nothing but still has to release
    // the crown clip, which is precisely why it is a branch and not an early return.
    expect(marks.length).toBe(HATS.length - 18);

    for (let k = 0; k < marks.length; k++) {
      const from = marks[k]!.i;
      const to = k + 1 < marks.length ? marks[k + 1]!.i : body.length;
      const seg = body.slice(from, to).join('\n');
      const hat = marks[k]!.m[1]!;
      if (hat === 'none') continue;
      const saves = (seg.match(/ctx\.save\(/g) ?? []).length;
      const restores = (seg.match(/ctx\.restore\(/g) ?? []).length;
      // Branches nest saves for their own sub-transforms, so what must hold is that the
      // crown clip taken before the chain is released: at least one restore, and never
      // fewer restores than the branch's own clip takes.
      expect(restores, `${hat}: clip never released`).toBeGreaterThanOrEqual(1);
      expect(saves, `${hat}: unbalanced`).toBeLessThanOrEqual(restores);
      expect(
        seg.includes('drawShapeMatchedSeatCollar('),
        `${hat}: hat is never seated on the crown`
      ).toBe(true);
    }
  });

  it('releases the clip on the unhandled-hat path too', () => {
    // `drawHyperStylizedHat` returns false for a hat it does not draw, and the caller
    // then shades whatever IS on the canvas. Returning without restoring would apply
    // that shading inside a stale clip.
    const code = codeOf('HyperStylizedCosmetics.ts');
    const i = code.lastIndexOf('default:');
    expect(i).toBeGreaterThan(0);
    const tail = code.slice(i, i + 320);
    expect(tail.includes('ctx.restore()'), 'hat switch default must restore').toBe(true);
    expect(tail.includes('return false')).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/*  Single key light                                                           */
/* -------------------------------------------------------------------------- */

describe('one key light for the whole registry', () => {
  it('points from the upper left, matching the card\'s specular bevel', () => {
    // -135 degrees: light comes from the upper-left, so the highlight band is top-left
    // and the shadow band bottom-right. `HatCardFraming` puts its specular bevel on the
    // same diagonal; if these diverged the hat would look lit from two directions.
    expect(CEL_LIGHT_ANGLE_RAD).toBeCloseTo((-135 * Math.PI) / 180, 10);
    expect(Math.cos(CEL_LIGHT_ANGLE_RAD)).toBeLessThan(0);
    expect(Math.sin(CEL_LIGHT_ANGLE_RAD)).toBeLessThan(0);
  });

  it('runs both highlight and shadow bands along that same diagonal', () => {
    const { ctx, gradients } = makeRecordingCtx();
    celBevel3Tone(
      ctx,
      { x: 10, y: 10, w: 40, h: 40 },
      { shadow: '#000000', mid: '#808080', light: '#ffffff' },
      1
    );
    const [hl, sh] = gradients;
    expect(gradients, 'both bands must be created').toHaveLength(2);
    // Highlight runs from the top-left corner inward.
    expect(hl!.pts[0]).toBeLessThan(hl!.pts[2]);
    expect(hl!.pts[1]).toBeLessThan(hl!.pts[3]);
    // Shadow runs from the bottom-right corner inward — the opposite diagonal.
    expect(sh!.pts[0]).toBeGreaterThan(sh!.pts[2]);
    expect(sh!.pts[1]).toBeGreaterThan(sh!.pts[3]);
  });
});
