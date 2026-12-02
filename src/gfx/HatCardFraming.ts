/**
 * Hat shop-card hero framing: measuring the hat's real ink and scaling it to fill
 * the card, instead of dropping a fixed-scale sprite into a corner.
 *
 * The old card composited three small sprites — a 98px fighter-body "mannequin" at
 * 0.48x, a face at 0.4x and the hat at 0.76x — inside a 170x184 panel. The hat's
 * *ink* ended up around 36x26 logical px, roughly 18% of the box, so a shop full of
 * mythic crowns read as a grid of identical dark smudges. Worse, the fixed 0.76x was
 * the same for every hat regardless of how much of the 84x56 hat canvas it actually
 * used, so a wide hachimaki and a narrow spired crown got identical treatment: one
 * looked tiny and the other crowded its neighbours.
 *
 * The fix is to measure rather than guess. Every hat is baked into the same 84x56
 * logical canvas with the crown contact line at y=40, so the ink bounding box can be
 * read off the baked canvas and turned into an exact scale and offset. This module
 * holds that arithmetic plus the card's layout contract. It is pure and DOM-free on
 * purpose: the pixel scan lives in `ProceduralTextures`, and everything that decides
 * size, position and fill lives here where a test can drive it with a synthetic box.
 *
 * The invariants asserted in `tests/hatCardPresentation.test.ts`:
 *
 *   1. The ink's dominant axis lands in [HERO_FILL_MIN, HERO_FILL_MAX] of the art
 *      rect, so no hat can silently regress to a thumbnail.
 *   2. The centring margin that target fill leaves above and below the ink is exactly
 *      the space the overlaying tag chips and the footer text occupy — so "hero fills
 *      the card" and "nothing is clipped" are the same constraint, not two competing
 *      ones.
 *   3. Every result is finite, including for a degenerate or unmeasurable ink box,
 *      because this runs against 30 hats x 21 silhouettes at card-build time and one
 *      NaN would poison a whole shop page.
 */

/* -------------------------------------------------------------------------- */
/*  Hat canvas contract                                                        */
/* -------------------------------------------------------------------------- */

// Re-exported from `HatGeometryEngine`, which owns the hat canvas contract: the baker
// draws into it, the rig places sprites out of it, and this module measures ink inside
// it. All three have to agree, so the numbers live in exactly one place.
//
// `HAT_CANVAS_CROWN_Y` is the anchor that lets the glass bust be positioned so the hat
// actually sits on it rather than floating nearby: the bust's crown goes wherever
// canvas y=40 lands after the hero transform.
export {
  HAT_CANVAS_CENTER_X,
  HAT_CANVAS_CROWN_Y,
  HAT_CANVAS_H,
  HAT_CANVAS_W,
} from './HatGeometryEngine';
import {
  HAT_CANVAS_CENTER_X,
  HAT_CANVAS_CROWN_Y,
  HAT_CANVAS_H,
  HAT_CANVAS_W,
} from './HatGeometryEngine';

/* -------------------------------------------------------------------------- */
/*  Card layout contract                                                       */
/* -------------------------------------------------------------------------- */

export interface ArtRect {
  /** Left edge, in card-local coordinates (card centre is 0,0). */
  x: number;
  /** Top edge, in card-local coordinates. */
  y: number;
  w: number;
  h: number;
}

/**
 * The whole hat-card layout, in card-local px (the card is centred on 0,0).
 *
 * Collected here rather than left as literals in `LockerScene` because the parts
 * constrain each other: the art rect has to start below the tag chips and stop above
 * the name, and the fill target has to leave enough centring margin for the chips that
 * overlay the top of the art. Those relationships are asserted in the test suite, which
 * only works if the numbers live in one place.
 */
export const HAT_CARD_LAYOUT = Object.freeze({
  /** Panel width, matching the `uiPanel(..., 170, 184, ...)` call. */
  w: 170,
  /** Panel height. */
  h: 184,
  /** Top edge of the first tag-chip row. */
  chipTopY: -84,
  /** How many chip rows the layout reserves. Four tags cannot fit on one row. */
  chipRows: 2,
  /** Baseline-centred Y of the hat name. */
  nameY: 58,
  /** Height of the name line, for overlap maths. */
  nameH: 15,
  /** Baseline-centred Y of the one-line tagline. */
  taglineY: 72,
  /** Baseline-centred Y of the buy/equip status badge. */
  statusY: 84,
} as const);

/** Hat shop-card panel width. */
export const HAT_CARD_W = HAT_CARD_LAYOUT.w;

/** Hat shop-card panel height. */
export const HAT_CARD_H = HAT_CARD_LAYOUT.h;

/**
 * The region the hat ink is framed into.
 *
 * Deliberately generous — it spans nearly the full card width — because the hero is
 * meant to bleed and the tag chips are drawn on top of its *empty* top margin. The
 * bottom stops at 44 so the name at 58 has clear space even for the tallest hat.
 */
export const HERO_ART_RECT: ArtRect = Object.freeze({
  x: -81,
  y: -66,
  w: 162,
  h: 110,
});

/* -------------------------------------------------------------------------- */
/*  Fill target                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Target hero fill: the ink's dominant axis as a fraction of the art rect.
 *
 * The brief asks for 64-74% and 0.70 is the centre of that band. Measured against the
 * art rect rather than the whole panel because the panel also has to hold the name,
 * tagline, status badge and tag chips; against the rect the target is always reachable,
 * and `HeroFraming.cardFill` reports the panel-relative figure so the card-level result
 * is visible rather than implied. For the shipped 162x110 rect a typical crown lands at
 * roughly 62-67% of panel width, up from the old 21%.
 */
export const HERO_FILL_TARGET = 0.7;

/** Lower bound of the accepted hero-fill band. */
export const HERO_FILL_MIN = 0.64;

/** Upper bound of the accepted hero-fill band. */
export const HERO_FILL_MAX = 0.74;

/**
 * Centring margin left above and below the ink by `HERO_FILL_TARGET`.
 *
 * This is the load-bearing consequence of not filling the rect completely: the tag
 * chips overlay the top margin and the footer sits below the bottom one. Filling the
 * rect edge-to-edge would put a crown's spires underneath an opaque chip panel.
 */
export function heroFillMargin(rect: ArtRect = HERO_ART_RECT): number {
  return (rect.h * (1 - HERO_FILL_TARGET)) / 2;
}

/**
 * Hard scale clamp.
 *
 * The upper bound stops a pathological near-empty ink box (a hat whose art failed to
 * draw) from being magnified into a blur that covers the whole card; the lower bound
 * keeps the result non-degenerate. Both are finite and positive, so `scale` can never
 * come out as 0, Infinity or NaN.
 */
export const MIN_HERO_SCALE = 0.35;
export const MAX_HERO_SCALE = 6;

/* -------------------------------------------------------------------------- */
/*  Backdrop + legibility constants                                            */
/* -------------------------------------------------------------------------- */

/**
 * Frosted glass bust opacity.
 *
 * Low on purpose: the bust exists to give the hat something to sit on and to stop dark
 * hats floating in empty space, not to compete with the hat. At 0.14 it reads as a
 * plinth.
 */
export const GLASS_BUST_ALPHA = 0.14;

/**
 * Rarity-tinted radial rim backlight opacity, by catalog tier.
 *
 * The brief's 0.24-0.36 band, mapped so mythic glows hardest. This is the single most
 * important legibility fix for the dark hats: `#0b1020` card backgrounds swallow
 * obsidian and gunmetal silhouettes, and a tinted backlight behind the ink restores the
 * edge without brightening the hat art itself.
 */
export const RARITY_BACKLIGHT_ALPHA: Readonly<Record<'core' | 'rare' | 'mythic', number>> =
  Object.freeze({
    core: 0.24,
    rare: 0.3,
    mythic: 0.36,
  });

/**
 * Specular bevel width in logical px, drawn top-left over the hat's own alpha.
 *
 * The brief asks for a crisp 1-1.5px bevel. Applied with `source-atop` in the baker so
 * it hugs the silhouette instead of painting a rectangle over the card.
 */
export const SPECULAR_BEVEL_PX = 1.25;

/**
 * Rim-contrast outline width in logical px, drawn under the hat ink.
 *
 * Distinct from the specular bevel: this is the perimeter separation stroke that keeps a
 * black hat distinguishable from a black background on the bottom-right, where the
 * top-left highlight does not reach.
 */
export const RIM_CONTRAST_PX = 1.6;

/** Alpha threshold below which a canvas pixel counts as empty during the ink scan. */
export const INK_ALPHA_THRESHOLD = 12;

/* -------------------------------------------------------------------------- */
/*  Ink measurement                                                            */
/* -------------------------------------------------------------------------- */

/** An ink bounding box in hat-canvas units (0..84 x 0..56), inclusive edges. */
export interface InkBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Scan for the bounding box of non-transparent pixels.
 *
 * `alphaAt` is injected rather than calling `getImageData` directly so the scan is
 * testable without a DOM: a test supplies a synthetic grid, the baker supplies the real
 * canvas. Returns `null` when nothing crosses the threshold, which callers must handle —
 * a hat whose art silently failed to draw should fall back, not produce a NaN scale.
 */
export function measureInkBox(
  alphaAt: (x: number, y: number) => number,
  w: number,
  h: number,
  threshold: number = INK_ALPHA_THRESHOLD
): InkBox | null {
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = alphaAt(x, y);
      if (Number.isFinite(a) && a > threshold) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (!Number.isFinite(x0)) return null;
  return { x0, y0, x1, y1 };
}

/** Ink width in canvas units; a single-pixel-wide box still measures 1. */
export function inkWidth(box: InkBox): number {
  return Math.max(1, box.x1 - box.x0 + 1);
}

/** Ink height in canvas units. */
export function inkHeight(box: InkBox): number {
  return Math.max(1, box.y1 - box.y0 + 1);
}

/* -------------------------------------------------------------------------- */
/*  Hero framing                                                               */
/* -------------------------------------------------------------------------- */

export interface HeroFraming {
  /** Uniform scale from hat-canvas units to card-local px. Always finite, > 0. */
  scale: number;
  /**
   * Card-local position of the hat canvas's top-left corner. Placing the hat image here
   * at `scale` puts the measured ink box dead-centre in the art rect.
   */
  x: number;
  y: number;
  /** Card-local point where the crown contact line (canvas y=40) lands. */
  crownX: number;
  crownY: number;
  /** Achieved fill on the width axis, as a fraction of the art rect. */
  fillW: number;
  /** Achieved fill on the height axis, as a fraction of the art rect. */
  fillH: number;
  /** Dominant (larger) of `fillW`/`fillH` — the number the brief's band refers to. */
  fill: number;
  /** Dominant fill as a fraction of the whole panel, for the card-level figure. */
  cardFill: number;
  /** True when `MIN_HERO_SCALE`/`MAX_HERO_SCALE`, not the fill target, set the scale. */
  scaleClamped: boolean;
}

/**
 * Fallback used when a hat's ink cannot be measured.
 *
 * Roughly a mid-sized crown in hat-canvas units. Deliberately conservative: a card that
 * frames its hat slightly generically beats one that fails to render, and this is what a
 * hat falls back to if its texture's pixels turn out to be unreadable.
 */
export const FALLBACK_INK_BOX: InkBox = Object.freeze({ x0: 18, y0: 8, x1: 66, y1: 44 });

/**
 * Compute the hero framing for a measured hat.
 *
 * A plain contain-fit scaled by the fill target: the ink's dominant axis reaches
 * `HERO_FILL_TARGET` of the art rect and the other axis follows the hat's own aspect
 * ratio. Contain (never cover) is what keeps the centring margin intact on both axes,
 * which is what keeps the chips and footer clear of the art.
 */
export function computeHeroFraming(
  ink: InkBox | null,
  rect: ArtRect = HERO_ART_RECT
): HeroFraming {
  const box = ink ?? FALLBACK_INK_BOX;
  const iw = inkWidth(box);
  const ih = inkHeight(box);

  const contain = Math.min(rect.w / iw, rect.h / ih);
  const raw = HERO_FILL_TARGET * contain;
  const scale = Math.min(MAX_HERO_SCALE, Math.max(MIN_HERO_SCALE, raw));

  // Centre the ink box in the art rect. Positioning by the ink centre rather than the
  // canvas centre is what lets a hat whose art is drawn off-centre — winged diadems,
  // side-knotted hachimaki — still frame correctly.
  //
  // `+ 1` because `inkWidth` treats x1/y1 as INCLUSIVE (a single lit pixel at x=40 has
  // width 1), so the box's centre is the midpoint of the half-open span [x0, x1+1).
  // Without it every hat is framed half a canvas pixel off centre — invisible on a
  // headband, a visible lean on a 3x-magnified spired crown.
  const inkCX = (box.x0 + box.x1 + 1) / 2;
  const inkCY = (box.y0 + box.y1 + 1) / 2;
  const x = rect.x + rect.w / 2 - inkCX * scale;
  const y = rect.y + rect.h / 2 - inkCY * scale;

  const fillW = (iw * scale) / rect.w;
  const fillH = (ih * scale) / rect.h;

  return {
    scale,
    x,
    y,
    crownX: x + HAT_CANVAS_CENTER_X * scale,
    crownY: y + HAT_CANVAS_CROWN_Y * scale,
    fillW,
    fillH,
    fill: Math.max(fillW, fillH),
    cardFill: Math.max((iw * scale) / HAT_CARD_W, (ih * scale) / HAT_CARD_H),
    scaleClamped: raw !== scale,
  };
}

/**
 * Map a hat-canvas point into card-local coordinates under a framing.
 *
 * Exposed because the baker needs the same transform the framing computed: drawing with
 * `drawImage(src, 0, 0, cw, ch, x, y, cw*scale, ch*scale)` reproduces it exactly, and
 * any per-pixel work (the bevel anchor, the ink scan) has to agree with it.
 */
export function hatCanvasToCard(
  framing: HeroFraming,
  cx: number,
  cy: number
): { x: number; y: number } {
  return { x: framing.x + cx * framing.scale, y: framing.y + cy * framing.scale };
}

/* -------------------------------------------------------------------------- */
/*  Badge chip layout                                                          */
/* -------------------------------------------------------------------------- */

export interface ChipLayout {
  /** Chip centre X, card-local. */
  x: number;
  /** Chip centre Y, card-local. */
  y: number;
  w: number;
  h: number;
}

/** Horizontal padding added to each chip's measured text width, per side. */
export const CHIP_PAD_X = 7;

/** Vertical gap between chip rows. */
export const CHIP_ROW_GAP = 3;

/** Horizontal gap between chips on a row. */
export const CHIP_GAP_X = 5;

/** Chip height for the primary (rarity + category) row. */
export const CHIP_H = 15;

/** Chip height for the secondary row (art style, animated). */
export const CHIP_H_SECONDARY = 13;

/** Bottom edge of the reserved chip block, for the layout-overlap invariant. */
export function chipBlockBottom(
  rows: number = HAT_CARD_LAYOUT.chipRows,
  topY: number = HAT_CARD_LAYOUT.chipTopY
): number {
  let y = topY;
  for (let r = 0; r < rows; r++) {
    y += (r === 0 ? CHIP_H : CHIP_H_SECONDARY) + CHIP_ROW_GAP;
  }
  return y - CHIP_ROW_GAP;
}

/**
 * Lay measured chip widths out in rows that fit the card, centred.
 *
 * The old card hard-coded chip widths (54 for the tier badge, 78 for the category, 118
 * for the animated strip) and drew the text over them, so any label longer than the
 * constant ran off the panel. This takes the *measured* text widths and packs them, so a
 * chip is always at least as wide as its label — zero clipping by construction rather
 * than by picking a generous constant and hoping.
 *
 * Chips are centred per row and wrap when the next one would exceed `maxRowW`. A single
 * chip wider than `maxRowW` is placed alone on its row at its full width: shrinking it
 * would clip, so the caller is told via `overflowed` and can shorten the label instead.
 */
export function layoutTagChips(
  textWidths: readonly number[],
  opts: {
    maxRowW?: number;
    topY?: number;
    padX?: number;
    gapX?: number;
    rowGap?: number;
    heights?: readonly number[];
  } = {}
): { chips: ChipLayout[]; overflowed: number[] } {
  const maxRowW = opts.maxRowW ?? HAT_CARD_W - 12;
  const topY = opts.topY ?? HAT_CARD_LAYOUT.chipTopY;
  const padX = opts.padX ?? CHIP_PAD_X;
  const gapX = opts.gapX ?? CHIP_GAP_X;
  const rowGap = opts.rowGap ?? CHIP_ROW_GAP;
  const heights = opts.heights ?? [CHIP_H, CHIP_H_SECONDARY];

  // `Math.max(1, NaN)` is NaN, so a non-finite measured width has to be rejected
  // explicitly or it propagates into the chip geometry and the row total.
  const widthOf = (i: number) => {
    const tw = textWidths[i] ?? 0;
    return (Number.isFinite(tw) ? Math.max(1, tw) : 1) + padX * 2;
  };

  // Pack into rows of original indices first, so each chip keeps its identity and the
  // returned array lines up with `textWidths` by position.
  const rows: number[][] = [[]];
  let rowW = 0;
  const overflowed: number[] = [];
  textWidths.forEach((_, i) => {
    const w = widthOf(i);
    const row = rows[rows.length - 1]!;
    const needed = row.length === 0 ? w : rowW + gapX + w;
    if (row.length > 0 && needed > maxRowW) {
      rows.push([i]);
      rowW = w;
    } else {
      row.push(i);
      rowW = needed;
    }
    if (w > maxRowW) overflowed.push(i);
  });

  const chips: ChipLayout[] = [];
  let y = topY;
  rows.forEach((row, ri) => {
    if (row.length === 0) return;
    const h = heights[Math.min(ri, heights.length - 1)] ?? CHIP_H;
    const total = row.reduce((a, i) => a + widthOf(i), 0) + gapX * (row.length - 1);
    let cursor = -total / 2;
    row.forEach((i) => {
      const w = widthOf(i);
      chips[i] = { x: cursor + w / 2, y: y + h / 2, w, h };
      cursor += w + gapX;
    });
    y += h + rowGap;
  });

  return { chips, overflowed };
}

/**
 * Ellipsize a tagline to a single line.
 *
 * The old card wrapped the tagline to two lines at 8.5px, which ate vertical space the
 * hero needs. One line with an ellipsis keeps the copy honest about being truncated —
 * and `LockerScene` now shows the full tagline on the preview panel for this tab, which
 * it did not before. Character-count based rather than pixel-measured because the
 * tagline is decorative secondary copy; the chips, where clipping would hide a real
 * label, are measured exactly.
 */
export function ellipsize(text: string, maxChars: number): string {
  if (!Number.isFinite(maxChars) || maxChars <= 1) return '';
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}
