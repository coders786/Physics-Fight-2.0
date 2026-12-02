/**
 * Hat shop-card presentation: hero framing, the card layout contract, tag chips and
 * the motion gate.
 *
 * All of this is pure, so it is asserted directly in Node — no browser, no canvas. The
 * pixel scan that feeds `measureInkBox` lives behind an injected accessor for exactly
 * this reason: a test supplies a synthetic ink grid, the baker supplies a real canvas,
 * and the framing maths is identical in both.
 */

import { describe, expect, it } from 'vitest';
import { HATS } from '../src/data/catalog';
import {
  CHIP_GAP_X,
  CHIP_PAD_X,
  FALLBACK_INK_BOX,
  HAT_CANVAS_CENTER_X,
  HAT_CANVAS_CROWN_Y,
  HAT_CANVAS_H,
  HAT_CANVAS_W,
  HAT_CARD_H,
  HAT_CARD_LAYOUT,
  HAT_CARD_W,
  HERO_ART_RECT,
  HERO_FILL_MAX,
  HERO_FILL_MIN,
  HERO_FILL_TARGET,
  INK_ALPHA_THRESHOLD,
  MAX_HERO_SCALE,
  MIN_HERO_SCALE,
  RARITY_BACKLIGHT_ALPHA,
  SPECULAR_BEVEL_PX,
  RIM_CONTRAST_PX,
  GLASS_BUST_ALPHA,
  chipBlockBottom,
  computeHeroFraming,
  ellipsize,
  hatCanvasToCard,
  heroFillMargin,
  inkHeight,
  inkWidth,
  layoutTagChips,
  measureInkBox,
  type InkBox,
} from '../src/gfx/HatCardFraming';
import {
  HAT_ANIMATED_TAG,
  HAT_ART_STYLE_CHIP_TAGS,
  HAT_CATEGORY_CHIP_TAGS,
  hatCardTags,
} from '../src/systems/UiText';
import {
  MOTION_PREFERENCES,
  resolveReducedMotion,
} from '../src/systems/AccessibilitySettings';

/* -------------------------------------------------------------------------- */
/*  Realistic ink boxes                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Ink boxes standing in for the shapes the shipped hats actually bake to.
 *
 * Chosen to span the aspect ratios that matter: a spired crown, a wide hachimaki with
 * trailing ribbons, a full helm, a floating halo, an extreme winged diadem, a tiny
 * propeller beanie, and two pathological cases — art clipped to the whole canvas (what
 * an oversized boss hat produces) and near-empty art (what a failed bake produces).
 */
const INK_CASES: { name: string; box: InkBox }[] = [
  { name: 'spired crown', box: { x0: 18, y0: 8, x1: 66, y1: 44 } },
  { name: 'wide hachimaki', box: { x0: 8, y0: 26, x1: 76, y1: 46 } },
  { name: 'full helm', box: { x0: 16, y0: 14, x1: 68, y1: 50 } },
  { name: 'floating halo', box: { x0: 14, y0: 16, x1: 70, y1: 30 } },
  { name: 'winged diadem', box: { x0: 2, y0: 18, x1: 82, y1: 44 } },
  { name: 'propeller beanie', box: { x0: 32, y0: 22, x1: 52, y1: 40 } },
  { name: 'boss hat clipped to canvas', box: { x0: 0, y0: 0, x1: 83, y1: 55 } },
  { name: 'tall thin sliver', box: { x0: 40, y0: 0, x1: 41, y1: 55 } },
  { name: 'single pixel (failed bake)', box: { x0: 40, y0: 40, x1: 40, y1: 40 } },
];

describe('measureInkBox', () => {
  /** Build an accessor from a set of lit cells. */
  const gridFrom = (lit: Iterable<[number, number]>, alpha = 255) => {
    const set = new Set([...lit].map(([x, y]) => `${x},${y}`));
    return (x: number, y: number) => (set.has(`${x},${y}`) ? alpha : 0);
  };

  it('returns null when nothing is lit', () => {
    expect(measureInkBox(() => 0, 84, 56)).toBeNull();
    // Just under the threshold still counts as empty: anti-aliased fringe pixels must
    // not inflate the box and shrink the hat.
    expect(measureInkBox(() => INK_ALPHA_THRESHOLD, 84, 56)).toBeNull();
  });

  it('measures a single lit pixel as a 1x1 box', () => {
    const box = measureInkBox(gridFrom([[10, 20]]), 84, 56);
    expect(box).toEqual({ x0: 10, y0: 20, x1: 10, y1: 20 });
    expect(inkWidth(box!)).toBe(1);
    expect(inkHeight(box!)).toBe(1);
  });

  it('spans the extremes, ignoring order', () => {
    const box = measureInkBox(gridFrom([[5, 5], [70, 40], [30, 50], [60, 9]]), 84, 56);
    expect(box).toEqual({ x0: 5, y0: 5, x1: 70, y1: 50 });
    expect(inkWidth(box!)).toBe(66);
    expect(inkHeight(box!)).toBe(46);
  });

  it('honours a custom threshold', () => {
    const grid = gridFrom([[3, 3]], 100);
    expect(measureInkBox(grid, 84, 56, 200)).toBeNull();
    expect(measureInkBox(grid, 84, 56, 50)).not.toBeNull();
  });

  it('ignores non-finite alpha rather than widening the box', () => {
    const box = measureInkBox(
      (x, y) => (x === 4 && y === 4 ? 255 : NaN),
      84,
      56
    );
    expect(box).toEqual({ x0: 4, y0: 4, x1: 4, y1: 4 });
  });

  it('rejects a degenerate scan area instead of looping forever', () => {
    expect(measureInkBox(() => 255, 0, 56)).toBeNull();
    expect(measureInkBox(() => 255, 84, -1)).toBeNull();
    expect(measureInkBox(() => 255, NaN, 56)).toBeNull();
  });
});

describe('computeHeroFraming', () => {
  it('lands the dominant axis inside the 64-74% band for every realistic hat', () => {
    for (const { name, box } of INK_CASES) {
      const f = computeHeroFraming(box);
      expect(Number.isFinite(f.scale), `${name}: scale`).toBe(true);
      expect(Number.isFinite(f.fill), `${name}: fill`).toBe(true);
      if (f.scaleClamped) continue; // pathological box, handled by its own test
      expect(
        f.fill >= HERO_FILL_MIN && f.fill <= HERO_FILL_MAX,
        `${name}: fill ${f.fill.toFixed(3)} outside [${HERO_FILL_MIN}, ${HERO_FILL_MAX}]`
      ).toBe(true);
    }
  });

  it('hits the target exactly on the binding axis', () => {
    const f = computeHeroFraming({ x0: 18, y0: 8, x1: 66, y1: 44 });
    // Height binds for this crown, width follows its aspect ratio.
    expect(f.fillH).toBeCloseTo(HERO_FILL_TARGET, 10);
    expect(f.fillW).toBeLessThan(HERO_FILL_TARGET);
    expect(f.fill).toBeCloseTo(HERO_FILL_TARGET, 10);
  });

  it('is a contain fit, never a cover fit', () => {
    // Cover would crop the hat; contain leaves the centring margin the layout depends on.
    for (const { box } of INK_CASES) {
      const f = computeHeroFraming(box);
      expect(inkWidth(box) * f.scale).toBeLessThanOrEqual(HERO_ART_RECT.w + 1e-9);
      expect(inkHeight(box) * f.scale).toBeLessThanOrEqual(HERO_ART_RECT.h + 1e-9);
    }
  });

  it('centres the ink box in the art rect', () => {
    const box = { x0: 2, y0: 18, x1: 82, y1: 44 }; // off-centre: winged diadem
    const f = computeHeroFraming(box);
    const left = f.x + box.x0 * f.scale;
    const right = f.x + (box.x1 + 1) * f.scale;
    const top = f.y + box.y0 * f.scale;
    const bottom = f.y + (box.y1 + 1) * f.scale;
    const cx = (left + right) / 2;
    const cy = (top + bottom) / 2;
    expect(cx).toBeCloseTo(HERO_ART_RECT.x + HERO_ART_RECT.w / 2, 6);
    expect(cy).toBeCloseTo(HERO_ART_RECT.y + HERO_ART_RECT.h / 2, 6);
  });

  it('maps the crown contact line through the same transform', () => {
    const f = computeHeroFraming(FALLBACK_INK_BOX);
    const mapped = hatCanvasToCard(f, HAT_CANVAS_CENTER_X, HAT_CANVAS_CROWN_Y);
    expect(mapped.x).toBeCloseTo(f.crownX, 9);
    expect(mapped.y).toBeCloseTo(f.crownY, 9);
    // The bust is drawn at this point, so it has to land inside the card.
    expect(f.crownY).toBeGreaterThan(HERO_ART_RECT.y);
    expect(f.crownY).toBeLessThan(HAT_CARD_H / 2);
  });

  it('clamps a pathological ink box instead of magnifying it across the card', () => {
    const f = computeHeroFraming({ x0: 40, y0: 40, x1: 40, y1: 40 });
    expect(f.scaleClamped).toBe(true);
    expect(f.scale).toBe(MAX_HERO_SCALE);
    // 1 canvas px at the clamp is a 6px dot, not a 162px blur.
    expect(inkWidth(FALLBACK_INK_BOX)).toBeGreaterThan(1);
    expect(f.scale).toBeLessThan(HERO_ART_RECT.w);
  });

  it('falls back to a sane framing when the ink cannot be measured', () => {
    const f = computeHeroFraming(null);
    expect(f.scale).toBeGreaterThan(MIN_HERO_SCALE);
    expect(f.scale).toBeLessThan(MAX_HERO_SCALE);
    expect(f.fill).toBeCloseTo(HERO_FILL_TARGET, 10);
    expect(Number.isFinite(f.x) && Number.isFinite(f.y)).toBe(true);
    expect(Number.isFinite(f.crownX) && Number.isFinite(f.crownY)).toBe(true);
  });

  it('never produces a zero, negative or non-finite scale', () => {
    const boxes: (InkBox | null)[] = [
      null,
      { x0: 0, y0: 0, x1: 0, y1: 0 },
      { x0: 0, y0: 0, x1: HAT_CANVAS_W - 1, y1: HAT_CANVAS_H - 1 },
      // An inverted box (x1 < x0) is what a buggy scan would return.
      { x0: 60, y0: 50, x1: 10, y1: 5 },
    ];
    for (const b of boxes) {
      const f = computeHeroFraming(b);
      expect(Number.isFinite(f.scale)).toBe(true);
      expect(f.scale).toBeGreaterThanOrEqual(MIN_HERO_SCALE);
      expect(f.scale).toBeLessThanOrEqual(MAX_HERO_SCALE);
      for (const v of [f.x, f.y, f.crownX, f.crownY, f.fillW, f.fillH, f.fill, f.cardFill]) {
        expect(Number.isFinite(v)).toBe(true);
      }
    }
  });

  it('reports the card-level fill, which is the number the brief quotes', () => {
    // Documented rather than hidden: measured against the panel, a typical hat reaches
    // about 60-67% of the width, up from the old 21%. The rect-relative target is what
    // is controllable; this is what the player sees.
    const crown = computeHeroFraming({ x0: 18, y0: 8, x1: 66, y1: 44 });
    const wide = computeHeroFraming({ x0: 8, y0: 26, x1: 76, y1: 46 });
    expect(crown.cardFill).toBeGreaterThan(0.55);
    expect(wide.cardFill).toBeGreaterThan(0.6);
    for (const f of [crown, wide]) {
      expect(f.cardFill).toBeLessThanOrEqual(1);
      expect(f.cardFill).toBeLessThanOrEqual(f.fill + 1e-9);
    }
  });

  it('honours a caller-supplied rect', () => {
    const small = { x: -40, y: -30, w: 80, h: 60 };
    const f = computeHeroFraming(FALLBACK_INK_BOX, small);
    expect(f.fill).toBeCloseTo(HERO_FILL_TARGET, 10);
    expect(inkWidth(FALLBACK_INK_BOX) * f.scale).toBeLessThanOrEqual(small.w + 1e-9);
  });
});

describe('the card layout contract', () => {
  // Text heights, from the font sizes the card actually uses. Declared here so the
  // overlap assertions state their assumptions instead of hiding them.
  const TAGLINE_H = 11; // 8px bold, plus leading
  const STATUS_H = 13; // 11px bold, plus leading
  const cardTop = -HAT_CARD_H / 2;
  const cardBottom = HAT_CARD_H / 2;
  const inkTop = HERO_ART_RECT.y + heroFillMargin();
  const inkBottom = HERO_ART_RECT.y + HERO_ART_RECT.h - heroFillMargin();

  it('keeps the art rect inside the panel', () => {
    expect(HERO_ART_RECT.x).toBeGreaterThanOrEqual(cardTop);
    expect(HERO_ART_RECT.x + HERO_ART_RECT.w).toBeLessThanOrEqual(HAT_CARD_W / 2);
    expect(HERO_ART_RECT.y).toBeGreaterThanOrEqual(cardTop);
    expect(HERO_ART_RECT.y + HERO_ART_RECT.h).toBeLessThanOrEqual(cardBottom);
  });

  it('reserves the fill margin for the chips above and the footer below', () => {
    // The point of not filling the rect completely: the 15% margin either side of a
    // 0.70 fill is what the overlaying tag chips and the name live in. If the fill
    // target ever rises to 1.0 the chips would cover the hat's spires.
    expect(chipBlockBottom()).toBeLessThanOrEqual(inkTop);
    expect(HAT_CARD_LAYOUT.nameY - HAT_CARD_LAYOUT.nameH / 2).toBeGreaterThanOrEqual(inkBottom);
  });

  it('stacks chips, name, tagline and status without overlap, inside the panel', () => {
    const chipTop = HAT_CARD_LAYOUT.chipTopY;
    const chipBottom = chipBlockBottom();
    const nameTop = HAT_CARD_LAYOUT.nameY - HAT_CARD_LAYOUT.nameH / 2;
    const nameBottom = HAT_CARD_LAYOUT.nameY + HAT_CARD_LAYOUT.nameH / 2;
    const tagTop = HAT_CARD_LAYOUT.taglineY - TAGLINE_H / 2;
    const tagBottom = HAT_CARD_LAYOUT.taglineY + TAGLINE_H / 2;
    const statusTop = HAT_CARD_LAYOUT.statusY - STATUS_H / 2;
    const statusBottom = HAT_CARD_LAYOUT.statusY + STATUS_H / 2;

    expect(chipTop).toBeGreaterThanOrEqual(cardTop);
    expect(chipBottom).toBeLessThanOrEqual(nameTop);
    expect(nameBottom).toBeLessThanOrEqual(tagTop);
    expect(tagBottom).toBeLessThanOrEqual(statusTop);
    expect(statusBottom).toBeLessThanOrEqual(cardBottom);
  });

  it('reserves enough chip rows for the widest shipped hat', () => {
    // Estimated rendered widths for the card's actual font sizes (bold Trebuchet,
    // ~0.62em per character). Estimates are fine here: the assertion is about how many
    // ROWS the real tag sets need, and a 20% width error does not move a 4-tag set from
    // two rows to three.
    const pxPerChar: Record<string, number> = { '9.5px': 5.9, '8.5px': 5.3, '8px': 5 };
    const rowsNeeded = (hat: (typeof HATS)[number]): number => {
      const tags = hatCardTags({
        id: hat.id,
        artStyle: hat.artStyle,
        animated: hat.animated,
        tier: hat.tier,
      });
      const widths = tags.map((t) => {
        const label = t.kind === 'animated' ? `✦ ${t.label}` : t.label;
        const px = t.kind === 'rarity' ? pxPerChar['9.5px']! : t.kind === 'category' ? pxPerChar['8.5px']! : pxPerChar['8px']!;
        return label.length * px;
      });
      const { chips } = layoutTagChips(widths);
      const ys = new Set(chips.map((c) => c.y));
      return ys.size;
    };

    for (const hat of HATS) {
      expect(rowsNeeded(hat), `${hat.id} needs more chip rows than reserved`).toBeLessThanOrEqual(
        HAT_CARD_LAYOUT.chipRows
      );
    }
    // And at least one shipped hat genuinely does wrap, so the reservation is not dead.
    expect(HATS.some((h) => rowsNeeded(h) === 2)).toBe(true);
  });
});

describe('layoutTagChips', () => {
  it('sizes every chip to its own measured label, so nothing can clip', () => {
    const widths = [36, 41, 44, 70];
    const { chips } = layoutTagChips(widths);
    widths.forEach((w, i) => {
      expect(chips[i]!.w).toBeCloseTo(w + CHIP_PAD_X * 2, 9);
    });
  });

  it('keeps chips on a row from overlapping and keeps the row inside the card', () => {
    const widths = [36, 41, 44, 70];
    const { chips } = layoutTagChips(widths);
    const maxRowW = HAT_CARD_W - 12;
    // Group by row (shared y) and check ordering, gaps and bounds.
    const rows = new Map<number, typeof chips>();
    chips.forEach((c) => {
      const list = rows.get(c.y) ?? [];
      list.push(c);
      rows.set(c.y, list);
    });
    rows.forEach((row) => {
      const sorted = [...row].sort((a, b) => a.x - b.x);
      for (let i = 1; i < sorted.length; i++) {
        const prev = sorted[i - 1]!;
        const cur = sorted[i]!;
        expect(cur.x - cur.w / 2).toBeGreaterThanOrEqual(prev.x + prev.w / 2 + CHIP_GAP_X - 1e-9);
      }
      const left = sorted[0]!.x - sorted[0]!.w / 2;
      const right = sorted[sorted.length - 1]!.x + sorted[sorted.length - 1]!.w / 2;
      expect(right - left).toBeLessThanOrEqual(maxRowW + 1e-9);
      expect(left).toBeGreaterThanOrEqual(-HAT_CARD_W / 2);
      expect(right).toBeLessThanOrEqual(HAT_CARD_W / 2);
    });
  });

  it('centres each row as a block', () => {
    // The block's outer edges must straddle the card centre. Averaging chip centres
    // would not: two chips of unequal width have a centre-of-mass that is not the
    // block's midpoint.
    const { chips } = layoutTagChips([40, 60]);
    const sorted = [...chips].sort((a, b) => a.x - b.x);
    const left = sorted[0]!.x - sorted[0]!.w / 2;
    const right = sorted[sorted.length - 1]!.x + sorted[sorted.length - 1]!.w / 2;
    expect(left).toBeCloseTo(-right, 9);
    expect(right - left).toBeCloseTo(40 + 60 + CHIP_PAD_X * 4 + CHIP_GAP_X, 9);
  });

  it('wraps to a new row with the secondary height', () => {
    // Two 80px labels become 94px chips, and 94 + 5 + 94 = 193 exceeds the 158px row,
    // so the second wraps.
    const { chips } = layoutTagChips([80, 80]);
    expect(chips.length).toBe(2);
    expect(new Set(chips.map((c) => c.y)).size).toBe(2);
    expect(chips[0]!.h).toBe(15);
    expect(chips[1]!.h).toBe(13);
  });

  it('keeps wrapping past two rows when the labels demand it', () => {
    // Three 94px chips cannot share two 158px rows, so each takes one. The layout must
    // not silently overlap them to stay inside the reserved row count — the reservation
    // is enforced separately against the real catalog, where no hat needs three rows.
    const { chips } = layoutTagChips([80, 80, 80]);
    expect(new Set(chips.map((c) => c.y)).size).toBe(3);
    chips.forEach((c) => expect(c.w).toBeCloseTo(80 + CHIP_PAD_X * 2, 9));
  });

  it('reports an oversized chip rather than shrinking it', () => {
    // Shrinking would clip the label; the caller has to shorten the copy instead.
    const { chips, overflowed } = layoutTagChips([400], { maxRowW: 158 });
    expect(overflowed).toEqual([0]);
    expect(chips[0]!.w).toBeCloseTo(400 + CHIP_PAD_X * 2, 9);
  });

  it('handles an empty tag list', () => {
    const { chips, overflowed } = layoutTagChips([]);
    expect(chips).toEqual([]);
    expect(overflowed).toEqual([]);
  });

  it('ignores non-finite widths without producing a NaN layout', () => {
    const { chips } = layoutTagChips([NaN, 40]);
    chips.forEach((c) => {
      expect(Number.isFinite(c.x) && Number.isFinite(c.y)).toBe(true);
      expect(c.w).toBeGreaterThanOrEqual(1 + CHIP_PAD_X * 2);
    });
  });
});

describe('ellipsize', () => {
  it('leaves short copy alone', () => {
    expect(ellipsize('Forged in starfire', 34)).toBe('Forged in starfire');
  });

  it('cuts long copy to one line with an ellipsis', () => {
    const out = ellipsize('A'.repeat(80), 34);
    expect(out.length).toBe(34);
    expect(out.endsWith('…')).toBe(true);
  });

  it('never returns a bare ellipsis or a negative-length string', () => {
    expect(ellipsize('anything', 1)).toBe('');
    expect(ellipsize('anything', 0)).toBe('');
    expect(ellipsize('anything', NaN)).toBe('');
    expect(ellipsize('anything', 2).length).toBe(2);
  });
});

describe('legibility budget', () => {
  it('keeps the rarity backlight inside the 0.24-0.36 band', () => {
    for (const tier of ['core', 'rare', 'mythic'] as const) {
      const a = RARITY_BACKLIGHT_ALPHA[tier];
      expect(a).toBeGreaterThanOrEqual(0.24);
      expect(a).toBeLessThanOrEqual(0.36);
    }
    // Mythic should glow hardest: it is the tier whose hats are darkest and busiest.
    expect(RARITY_BACKLIGHT_ALPHA.mythic).toBeGreaterThan(RARITY_BACKLIGHT_ALPHA.rare);
    expect(RARITY_BACKLIGHT_ALPHA.rare).toBeGreaterThan(RARITY_BACKLIGHT_ALPHA.core);
  });

  it('keeps the bust a plinth, not a subject', () => {
    expect(GLASS_BUST_ALPHA).toBeCloseTo(0.14, 10);
    expect(GLASS_BUST_ALPHA).toBeLessThan(RARITY_BACKLIGHT_ALPHA.core);
  });

  it('keeps the bevel crisp and the rim heavier than the bevel', () => {
    expect(SPECULAR_BEVEL_PX).toBeGreaterThanOrEqual(1);
    expect(SPECULAR_BEVEL_PX).toBeLessThanOrEqual(1.5);
    // The rim is a separation stroke around the whole silhouette, so it carries more
    // weight than the 1-1.5px specular edge.
    expect(RIM_CONTRAST_PX).toBeGreaterThan(SPECULAR_BEVEL_PX);
  });
});

describe('hatCardTags', () => {
  /** Renderer internals that must never reach a player. */
  const INTERNAL_CODES = /STYL|256PX|\+ANIM|•ANIM|^REAL$|^VEC$|^REALISTIC$/;

  it('gives every shipped hat at least a rarity and a category', () => {
    for (const hat of HATS) {
      const tags = hatCardTags({
        id: hat.id,
        artStyle: hat.artStyle,
        animated: hat.animated,
        tier: hat.tier,
      });
      const kinds = tags.map((t) => t.kind);
      expect(kinds, `${hat.id} missing rarity`).toContain('rarity');
      expect(kinds, `${hat.id} missing category`).toContain('category');
      expect(kinds[0]).toBe('rarity');
    }
  });

  it('never leaks a renderer code as a tag', () => {
    for (const hat of HATS) {
      for (const t of hatCardTags({
        id: hat.id,
        artStyle: hat.artStyle,
        animated: hat.animated,
        tier: hat.tier,
      })) {
        expect(t.label.length, `${hat.id}: empty tag`).toBeGreaterThan(0);
        expect(
          INTERNAL_CODES.test(t.label),
          `${hat.id}: "${t.label}" looks like an internal renderer code`
        ).toBe(false);
        // Chips are uppercase by convention; a mixed-case label reads as a bug.
        expect(t.label).toBe(t.label.toUpperCase());
      }
    }
  });

  it('says MYTHIC for mythic hats and ANIMATED only for animated ones', () => {
    for (const hat of HATS) {
      const tags = hatCardTags({
        id: hat.id,
        artStyle: hat.artStyle,
        animated: hat.animated,
        tier: hat.tier,
      });
      const labels = tags.map((t) => t.label);
      expect(labels).toContain(hat.tier.toUpperCase());
      expect(labels.includes(HAT_ANIMATED_TAG)).toBe(hat.animated);
    }
  });

  it('never repeats a label', () => {
    // A pixel-art hat whose category also compresses to PIXEL would otherwise show the
    // same word twice, which reads as a layout bug rather than as emphasis.
    for (const hat of HATS) {
      const labels = hatCardTags({
        id: hat.id,
        artStyle: hat.artStyle,
        animated: hat.animated,
        tier: hat.tier,
      }).map((t) => t.label);
      expect(new Set(labels).size, `${hat.id}: ${labels.join(',')}`).toBe(labels.length);
    }
  });

  it('caps at four chips, so the reserved two rows are enough', () => {
    for (const hat of HATS) {
      expect(
        hatCardTags({
          id: hat.id,
          artStyle: hat.artStyle,
          animated: hat.animated,
          tier: hat.tier,
        }).length
      ).toBeLessThanOrEqual(4);
    }
  });

  it('tags pixel art on the hats that actually are pixel art', () => {
    // The registry's own convention: every pixel256 hat is named "256-Bit ..." and has a
    // `pixel_` id. `inferno_crown` was tagged pixel256 while its art is painterly
    // gradients and curved feather spires, so the shop put a PIXEL chip on a painted
    // phoenix crown -- a tag that actively misinforms, since it tells the player what
    // resolution of art to expect.
    //
    // Asserted in both directions, because the failure mode that produced the bad tag
    // is a hat drifting between art families while its metadata stays behind.
    const PIXEL_NAME = /256-BIT|PIXEL/i;
    for (const hat of HATS) {
      if (hat.artStyle === 'pixel256') {
        expect(PIXEL_NAME.test(hat.name), `${hat.id} ("${hat.name}") is tagged pixel256`).toBe(true);
        expect(hat.id.startsWith('pixel_'), `${hat.id} is tagged pixel256`).toBe(true);
      }
      if (PIXEL_NAME.test(hat.name) || hat.id.startsWith('pixel_')) {
        expect(
          hat.artStyle,
          `${hat.id} ("${hat.name}") reads as pixel art but is tagged ${hat.artStyle}`
        ).toBe('pixel256');
      }
    }
    // Guards the guard: the convention must actually have members, or both loops pass
    // vacuously.
    expect(HATS.filter((h) => h.artStyle === 'pixel256').length).toBeGreaterThanOrEqual(3);
  });

  it('compresses the art styles to the player-facing words the brief names', () => {
    expect(HAT_ART_STYLE_CHIP_TAGS.pixel256).toBe('PIXEL');
    expect(HAT_ART_STYLE_CHIP_TAGS.realistic).toBe('FORGED');
    expect(HAT_ART_STYLE_CHIP_TAGS.vector).toBe('VECTOR');
    // Every art style in the catalog has a chip label; none falls through to a default.
    for (const hat of HATS) {
      expect(
        HAT_ART_STYLE_CHIP_TAGS[hat.artStyle],
        `${hat.artStyle} has no chip label`
      ).toBeDefined();
    }
  });

  it('renames MECHA to CYBER for the chip row', () => {
    expect(HAT_CATEGORY_CHIP_TAGS.MECHA).toBe('CYBER');
    expect(HAT_CATEGORY_CHIP_TAGS['RETRO PIXEL']).toBe('PIXEL');
    // The cyber-tech hats are the ones that should pick it up.
    const cyber = HATS.filter((h) => ['cyber_headphones', 'vector_visor', 'mecha_v_crest', 'holo_cyber_halo'].includes(h.id));
    expect(cyber.length).toBeGreaterThan(0);
    for (const hat of cyber) {
      const labels = hatCardTags({
        id: hat.id,
        artStyle: hat.artStyle,
        animated: hat.animated,
        tier: hat.tier,
      }).map((t) => t.label);
      // `vector_visor` is VECTOR art, so PIXEL/VECTOR can legitimately win the slot;
      // the others must read CYBER.
      if (hat.id !== 'vector_visor') expect(labels).toContain('CYBER');
    }
  });

  it('tolerates a hat id the catalog does not know yet', () => {
    const tags = hatCardTags({
      id: 'some_future_hat' as never,
      artStyle: 'stylized',
      animated: false,
      tier: 'rare',
    });
    expect(tags.map((t) => t.label)).toContain('RARE');
    // No category entry and no crash: the art style carries the slot.
    expect(tags.some((t) => t.kind === 'category')).toBe(true);
  });
});

describe('the decorative-motion gate', () => {
  it('follows the OS flag only in auto mode', () => {
    expect(resolveReducedMotion('auto', true)).toBe(true);
    expect(resolveReducedMotion('auto', false)).toBe(false);
  });

  it('lets the player override the OS in both directions', () => {
    // An OS-level flag is often set for reasons unrelated to gaming, so forcing full
    // motion has to be possible; and a player who wants calm has to be able to ask for
    // it even if the OS says otherwise.
    expect(resolveReducedMotion('full', true)).toBe(false);
    expect(resolveReducedMotion('reduced', false)).toBe(true);
  });

  it('covers every preference in the cycle', () => {
    expect(MOTION_PREFERENCES).toEqual(['auto', 'reduced', 'full']);
    for (const pref of MOTION_PREFERENCES) {
      expect(typeof resolveReducedMotion(pref, false)).toBe('boolean');
    }
  });

  it('is a total function over unknown input', () => {
    // A corrupted localStorage value must not make the gate throw or return undefined.
    expect(resolveReducedMotion('garbage' as never, false)).toBe(false);
    expect(resolveReducedMotion(undefined as never, true)).toBe(true);
  });
});
