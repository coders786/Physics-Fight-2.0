/**
 * Pure text-formatting helpers for HUD and shop copy.
 *
 * Everything here is deterministic and DOM-free so it can be asserted directly in
 * Node/Vitest. The rules encoded below come from concrete readability bugs:
 *
 *   - Floating world damage popups truncated weapon names mid-word
 *     (`-9 • JUMBO SWIRL L`). World popups now carry a crisp value and at most a
 *     short verb; full weapon attribution belongs to the HUD `LAST HIT` log.
 *   - The round-intro lore subtitle was sliced at 58 characters, producing
 *     `Zero-gravity habit...`. It is now word-wrapped.
 *   - Shop weapon cards truncated at 24 characters with an ellipsis. They are now
 *     wrapped across two balanced lines.
 *   - Hat cards exposed renderer internals (`STYL+ANIM`, `256PX`) as if they were
 *     player-facing rarity/category tags.
 */

import type { HatArtStyle, HatId } from '../types';

/* -------------------------------------------------------------------------- */
/*  Damage popups                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Longest verb suffix allowed on a floating world popup, e.g. `PARRY RICOCHET!`.
 * Kept short so the pill never widens far past the fighter's body.
 */
export const MAX_POPUP_VERB_LENGTH = 14;

/** Most words a popup verb may contain before it is treated as prose, not a verb. */
export const MAX_POPUP_VERB_WORDS = 2;

/** Strip a trailing weapon attribution such as `• JUMBO SWIRL LOLLIPOP`. */
export function stripWeaponAttribution(text: string): string {
  if (typeof text !== 'string') return '';
  return text
    .split(/[•|]/)[0]
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim();
}

/**
 * Sanitise a combat verb so it is short, uppercase and punctuation-clean:
 * `rammed!!` → `RAMMED!`, `wall slam!!` → `WALL SLAM!`.
 *
 * Anything longer than {@link MAX_POPUP_VERB_WORDS} words or
 * {@link MAX_POPUP_VERB_LENGTH} characters is **rejected** (returns `''`) rather
 * than truncated. Truncating is what produced unreadable world popups like
 * `-9 • JUMBO SWIRL L`; rejection falls back to a crisp bare number instead, and
 * the full attribution stays in the HUD `LAST HIT` log.
 */
export function normalizePopupVerb(verb: string | undefined | null): string {
  if (!verb) return '';
  const v = stripWeaponAttribution(String(verb))
    .replace(/!+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  if (!v) return '';

  const words = v.split(' ');
  if (words.length > MAX_POPUP_VERB_WORDS) return '';
  if (v.length > MAX_POPUP_VERB_LENGTH) return '';
  return `${v}!`;
}

/**
 * Build a floating world damage popup string.
 *
 *   formatDamagePopup(9)                 → `-9`
 *   formatDamagePopup(22, 'rammed!!')    → `-22 RAMMED!`
 *   formatDamagePopup(10, 'drilled')     → `-10 DRILLED!`
 *   formatDamagePopup(9, 'JUMBO SWIRL LOLLIPOP') → `-9`   (attribution rejected)
 *
 * Weapon names are never emitted here; they stay in the HUD `LAST HIT` log where
 * there is room for them.
 */
export function formatDamagePopup(
  amount: number,
  comicWord?: string | null
): string {
  const n = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  const verb = normalizePopupVerb(comicWord);
  // A verb carrying a model code (`GAU-8`, `MK-14`) is a weapon name in disguise;
  // drop it rather than show a fragment.
  if (!verb || /[0-9]/.test(verb)) return `-${n}`;
  return `-${n} ${verb}`;
}

/**
 * Full attribution line for the HUD `LAST HIT` log. No truncation, because the
 * log panel is wide enough and this is where players look for detail.
 */
export function formatLastHitLog(opts: {
  amount: number;
  sourceLabel: string;
  attackerName?: string | null;
  isKo?: boolean;
}): string {
  const n = Number.isFinite(opts.amount) ? Math.max(0, Math.round(opts.amount)) : 0;
  const source = String(opts.sourceLabel ?? '').trim() || 'UNKNOWN';
  const by = opts.attackerName ? ` (${opts.attackerName})` : '';
  const ko = opts.isKo ? ' • KO' : '';
  return `-${n} HP • ${source}${by}${ko}`;
}

/* -------------------------------------------------------------------------- */
/*  Card title wrapping (Arsenal, hats, any 2-line shop card)                 */
/* -------------------------------------------------------------------------- */

export interface WrapOptions {
  /** Maximum characters that may appear on a single line. */
  maxCharsPerLine: number;
  /** Maximum number of lines before the text is scaled down by the caller. */
  maxLines?: number;
}

/**
 * Greedy word wrap that never inserts an ellipsis **and never drops a word**.
 *
 * Hyphenated model codes such as `HYDRA-4 MICRO-MISSILE POD` stay intact because
 * wrapping works on whole whitespace-delimited tokens.
 *
 * When `maxLines` runs out, the un-placed tail is folded onto the final line
 * rather than discarded. That last line may then exceed `maxCharsPerLine`, which
 * is deliberate and detectable: it lets callers distinguish "wrapped cleanly"
 * from "did not fit" via {@link linesFit} and react (tighten the copy, or shrink
 * the font) instead of silently losing text.
 */
export function wrapIntoLines(text: string, opts: WrapOptions): string[] {
  const raw = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!raw) return [];
  const max = Math.max(1, Math.floor(opts.maxCharsPerLine));
  const maxLines = Math.max(1, opts.maxLines ?? 8);

  const words = raw.split(' ');
  const lines: string[] = [];
  let current = '';
  /** Count of words already committed to `lines` or held in `current`. */
  let consumed = 0;

  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= max) {
      current = candidate;
      consumed = i + 1;
      continue;
    }
    // Opening another line would exceed the budget: stop packing and let the
    // lossless tail fold below handle the remainder.
    if (lines.length + 1 >= maxLines) break;

    if (current) {
      lines.push(current);
      current = word;
    } else {
      // A single word longer than the whole line budget: keep it intact. The
      // caller scales the font down; we never chop it with an ellipsis.
      lines.push(word);
      current = '';
    }
    consumed = i + 1;
  }

  if (current) lines.push(current);

  // Lossless tail: fold anything not yet placed onto the final line.
  if (consumed < words.length && lines.length > 0) {
    const tail = words.slice(consumed).join(' ');
    if (tail) lines[lines.length - 1] = `${lines[lines.length - 1]} ${tail}`;
  }

  return lines.length > 0 ? lines : [raw];
}

/**
 * True when every line fits the character budget within the line allowance —
 * i.e. the wrap was genuinely clean and nothing had to be folded or overfilled.
 */
export function linesFit(
  lines: readonly string[],
  opts: WrapOptions
): boolean {
  const max = Math.max(1, Math.floor(opts.maxCharsPerLine));
  const maxLines = Math.max(1, opts.maxLines ?? 8);
  return (
    lines.length > 0 &&
    lines.length <= maxLines &&
    lines.every((l) => l.length <= max)
  );
}

/**
 * Two-line balanced wrap for shop cards: the line break is chosen to minimise the
 * width difference between the two lines, which reads far better than a greedy
 * break that leaves a single dangling word.
 *
 *   balanceTwoLines('HYDRA-4 MICRO-MISSILE POD', 16)
 *     → ['HYDRA-4 MICRO', 'MISSILE POD']
 */
export function balanceTwoLines(
  text: string,
  maxCharsPerLine: number
): string[] {
  const raw = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!raw) return [];
  const words = raw.split(' ');
  if (words.length === 1) return [raw];
  // Already fits on one line: do not split it. Only genuinely long names need
  // the second line, so short names keep their larger single-line typography.
  if (raw.length <= maxCharsPerLine) return [raw];

  let best: string[] | null = null;
  let bestScore = Infinity;

  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ');
    const b = words.slice(i).join(' ');
    if (a.length > maxCharsPerLine || b.length > maxCharsPerLine) continue;
    const score = Math.abs(a.length - b.length);
    if (score < bestScore) {
      bestScore = score;
      best = [a, b];
    }
  }

  // No split fits the budget: fall back to the greedy wrap so nothing is elided.
  if (!best) return wrapIntoLines(raw, { maxCharsPerLine, maxLines: 2 });
  return best;
}

/** Join wrapped lines with a newline for Phaser `Text` rendering. */
export function toMultiline(lines: readonly string[]): string {
  return lines.join('\n');
}

/* -------------------------------------------------------------------------- */
/*  Hat category / rarity tags                                                */
/* -------------------------------------------------------------------------- */

/**
 * Player-facing hat category tags. The renderer keeps using `artStyle` +
 * `animated` from the catalog for texture selection; these labels are purely
 * cosmetic shop copy and replace the leaked internal codes
 * (`STYL`, `STYL+ANIM`, `REAL+ANIM`, `VEC+ANIM`, `256PX`, `256PX+ANIM`).
 */
/**
 * Keyed by `HatId` rather than `string` so the compiler enforces coverage: adding a
 * hat to the catalog without giving it player-facing copy is a type error, and so is
 * leaving a tag behind for a hat that no longer exists. This table used to be
 * `Record<string, string>` and had accumulated a dead `inferno_pixel` entry for a hat
 * that was renamed to `inferno_crown` — harmless at runtime, but it silently meant the
 * lookup could never be checked for completeness.
 */
export const HAT_CATEGORY_TAGS: Readonly<Record<HatId, string>> = Object.freeze({
  none: 'CLASSIC',
  headband: 'RONIN',
  samurai_kabuto: 'RONIN',
  straw_hat: 'WANDERER',
  chef_toque: 'CULINARY',
  leather_aviator: 'AVIATOR',
  beret_tactical: 'TACTICAL',
  cowboy_stetson: 'OUTLAW',
  viking: 'NORSE',
  valkyrie_wings: 'DIVINE',
  jester_cap: 'FESTIVE',
  propeller_beanie: 'FESTIVE',
  wizard_hat: 'ARCANE',
  plague_alchemist: 'ARCANE',
  astral_orrery: 'ARCANE',
  oni_mask: 'YOKAI',
  kitsune_mask: 'YOKAI',
  astronaut_helm: 'ASTRO',
  steampunk_tophat: 'STEAMPUNK',
  crown: 'ROYAL',
  halo: 'DIVINE',
  inferno_crown: 'ELEMENTAL',
  glacial_diadem: 'ELEMENTAL',
  cyber_headphones: 'MECHA',
  vector_visor: 'MECHA',
  mecha_v_crest: 'MECHA',
  holo_cyber_halo: 'MECHA',
  pixel_knight: 'RETRO PIXEL',
  pixel_arcade_king: 'RETRO PIXEL',
  pixel_glitch_god: 'RETRO PIXEL',
});

/** Fallback tag per internal art style, used for hats added after this table. */
export const HAT_ART_STYLE_TAGS: Readonly<Record<HatArtStyle, string>> =
  Object.freeze({
    realistic: 'REALISTIC',
    stylized: 'STYLIZED',
    vector: 'VECTOR',
    pixel256: 'RETRO PIXEL',
  });

/** Tag shown when a hat has an animated flipbook/VFX layer. */
export const HAT_ANIMATED_TAG = 'ANIMATED';

export interface HatBadge {
  /** Left badge: the category the player understands, e.g. `RETRO PIXEL`. */
  category: string;
  /** True when the hat has animation; drives the second badge's visibility. */
  animated: boolean;
  /** Right badge: rarity, unchanged from the catalog tier. */
  rarity: string;
  /**
   * Internal rendering metadata, preserved verbatim so the texture pipeline can
   * still pick the correct baker. Never shown to the player.
   */
  renderMeta: { artStyle: HatArtStyle; animated: boolean; hatId: HatId | string };
}

export interface HatBadgeInput {
  id: HatId | string;
  artStyle: HatArtStyle;
  animated: boolean;
  tier: 'core' | 'rare' | 'mythic';
}

/**
 * Short chip labels for the card's tag row.
 *
 * `HAT_ART_STYLE_TAGS` spells the renderer out in full (`RETRO PIXEL`, `REALISTIC`,
 * `STYLIZED`), which is right for a wide badge and wrong for a chip that has to share
 * a 158px row with two or three other tags. These are the compressed player-facing
 * forms the shop card uses.
 *
 * `realistic` maps to FORGED rather than REALISTIC: the hats in that bucket are metal
 * crowns, riveted bascinets and wrought diadems, and FORGED says what the player is
 * looking at. `stylized` maps to TOON for the same reason — it names the look instead
 * of the pipeline that produced it.
 */
export const HAT_ART_STYLE_CHIP_TAGS: Readonly<Record<HatArtStyle, string>> = Object.freeze({
  realistic: 'FORGED',
  stylized: 'TOON',
  vector: 'VECTOR',
  pixel256: 'PIXEL',
});

/**
 * Category labels compressed for chip use.
 *
 * Only the categories that do not already fit a chip are listed; anything absent falls
 * through to its `HAT_CATEGORY_TAGS` value unchanged. MECHA becomes CYBER because the
 * hats in that bucket (`cyber_headphones`, `vector_visor`, `mecha_v_crest`,
 * `holo_cyber_halo`) are all cyber-tech, and RETRO PIXEL becomes PIXEL because the art
 * style chip already carries the retro framing.
 */
export const HAT_CATEGORY_CHIP_TAGS: Readonly<Record<string, string>> = Object.freeze({
  MECHA: 'CYBER',
  'RETRO PIXEL': 'PIXEL',
});

/** Which slot a card tag occupies, so the caller can colour and order it. */
export type HatTagKind = 'rarity' | 'category' | 'artStyle' | 'animated';

export interface HatCardTag {
  /** Player-facing chip label. Never an internal renderer code. */
  label: string;
  kind: HatTagKind;
}

/**
 * The ordered tag chips for a hat card.
 *
 * Rarity leads because it is what a player shopping for an upgrade is scanning for,
 * then the fantasy category, then the art style, then ANIMATED. Duplicates are
 * dropped: a pixel-art hat whose category also compresses to PIXEL would otherwise
 * show the same word twice, which reads as a layout bug rather than emphasis.
 *
 * Colours are deliberately not returned — the card already owns `tierMeta` and
 * `styleAccentCss`, and duplicating the palette here would give two places to disagree.
 */
export function hatCardTags(hat: HatBadgeInput): HatCardTag[] {
  const badge = hatDisplayBadge(hat);
  const category = HAT_CATEGORY_CHIP_TAGS[badge.category] ?? badge.category;
  const artStyle =
    HAT_ART_STYLE_CHIP_TAGS[hat.artStyle] ?? HAT_ART_STYLE_TAGS[hat.artStyle] ?? 'SPECIAL';

  const tags: HatCardTag[] = [
    { label: badge.rarity, kind: 'rarity' },
    { label: category, kind: 'category' },
    { label: artStyle, kind: 'artStyle' },
  ];
  if (badge.animated) tags.push({ label: HAT_ANIMATED_TAG, kind: 'animated' });

  // De-dupe by label, keeping the earliest (highest priority) slot.
  const seen = new Set<string>();
  return tags.filter((t) => {
    if (seen.has(t.label)) return false;
    seen.add(t.label);
    return true;
  });
}

/**
 * Category lookup that tolerates an id the catalog does not have yet.
 *
 * `HatBadgeInput.id` is `HatId | string` so callers can badge a hat before it lands in
 * the union. The cast is confined to this one read site: `HAT_CATEGORY_TAGS` itself
 * stays `Record<HatId, string>`, so its completeness is still checked at compile time
 * and only the lookup is permissive.
 */
function categoryTagFor(id: HatId | string): string | undefined {
  return (HAT_CATEGORY_TAGS as Readonly<Record<string, string | undefined>>)[String(id)];
}

/** Map a catalog hat onto clean, player-facing badge copy. */
export function hatDisplayBadge(hat: HatBadgeInput): HatBadge {
  const category =
    categoryTagFor(hat.id) ?? HAT_ART_STYLE_TAGS[hat.artStyle] ?? 'SPECIAL';
  return {
    category,
    animated: Boolean(hat.animated),
    rarity: String(hat.tier ?? 'core').toUpperCase(),
    renderMeta: {
      artStyle: hat.artStyle,
      animated: Boolean(hat.animated),
      hatId: hat.id,
    },
  };
}

/* -------------------------------------------------------------------------- */
/*  COLORS tab: slot badges + swatch legibility                               */
/* -------------------------------------------------------------------------- */

export type ColorChannelId = 'primary' | 'accent';

export interface ColorSlotBadgeInput {
  /** Channel currently being edited. */
  channel: ColorChannelId;
  /** True when this swatch is the equipped primary body colour. */
  isPrimary: boolean;
  /** True when this swatch is the equipped pattern accent colour. */
  isAccent: boolean;
}

/**
 * Swatch badge label for the `COLORS` tab.
 *
 * The label is a pure function of (channel, isPrimary, isAccent), so every
 * visible card on the current page can be recomputed the instant the channel
 * toggles — no page switch required.
 */
export function formatColorSlotBadge(input: ColorSlotBadgeInput): string {
  if (input.isPrimary && input.isAccent) return '★ BODY + ACCENT';
  if (input.isPrimary) return '★ PRIMARY BODY';
  if (input.isAccent) return '◆ ACCENT COLOR';
  return input.channel === 'primary' ? 'SET BODY' : 'SET ACCENT';
}

/** Header label for the two channel toggle buttons. */
export function formatChannelButtonLabel(
  channel: ColorChannelId,
  colorName: string
): string {
  const name = String(colorName ?? 'Custom').trim() || 'Custom';
  return channel === 'primary'
    ? `PRIMARY BODY: ${name}`
    : `PATTERN ACCENT: ${name}`;
}

/** True when a swatch is selected in the channel currently being edited. */
export function isSwatchSelectedOnActiveChannel(
  channel: ColorChannelId,
  isPrimary: boolean,
  isAccent: boolean
): boolean {
  return channel === 'primary' ? isPrimary : isAccent;
}

/** Perceived luminance (WCAG relative luminance, 0..1) of a 0xRRGGBB colour. */
export function relativeLuminance(hex: number): number {
  const safe = Number.isFinite(hex) ? Math.max(0, Math.round(hex)) : 0;
  const r = ((safe >> 16) & 0xff) / 255;
  const g = ((safe >> 8) & 0xff) / 255;
  const b = (safe & 0xff) / 255;
  const lin = (c: number) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio between two 0xRRGGBB colours (1..21). */
export function contrastRatio(hexA: number, hexB: number): number {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Pick the most legible text colour for a label drawn on top of `backgroundHex`.
 * Dark swatches such as `Obsidian Night` (0x22283e) get light text; bright
 * swatches get ink. Guarantees at least the better of the two candidate ratios.
 */
export function readableTextOn(
  backgroundHex: number,
  lightOption = '#ffffff',
  darkOption = '#070914'
): string {
  const lightHex = cssToHex(lightOption);
  const darkHex = cssToHex(darkOption);
  const lightRatio = contrastRatio(backgroundHex, lightHex);
  const darkRatio = contrastRatio(backgroundHex, darkHex);
  return darkRatio > lightRatio ? darkOption : lightOption;
}

export interface SwatchContrast {
  /** Colour to fill the swatch chip with (lifted when the source is too dark). */
  fillHex: number;
  /** Colour for the card rim / outline (lifted when the source is too dark). */
  rimHex: number;
  /** Legible label colour to draw on top of the card for this swatch. */
  labelCss: string;
  /** True when the raw swatch is dark enough to need lifting. */
  isDark: boolean;
}

/**
 * Ensure a colour swatch stays distinguishable from the shop's dark card body.
 *
 * Very dark entries such as `Obsidian Night` (0x22283e) previously needed a
 * one-off hard-coded special case to be visible at all. This generalises that:
 * any swatch below the luminance threshold gets its fill and rim lifted, and its
 * label colour is chosen by WCAG contrast ratio so equipped vs available states
 * read clearly regardless of the underlying hue.
 */
export function resolveSwatchContrast(
  hex: number,
  opts: {
    darkLuminanceThreshold?: number;
    liftedFillHex?: number;
    liftedRimHex?: number;
    selectedCss?: string;
    availableCss?: string;
    cardBackgroundHex?: number;
    selected?: boolean;
  } = {}
): SwatchContrast {
  const threshold = opts.darkLuminanceThreshold ?? 0.085;
  const safeHex = Number.isFinite(hex) ? Math.max(0, Math.round(hex)) : 0;
  const isDark = relativeLuminance(safeHex) < threshold;

  const cardBg = opts.cardBackgroundHex ?? 0x12172b;
  const selectedCss = opts.selectedCss ?? '#2ed573';
  const availableCss = opts.availableCss ?? '#ffd32a';
  const wantCss = opts.selected ? selectedCss : availableCss;

  // If the preferred state colour is itself illegible on the card, fall back to
  // whichever of white/ink contrasts best.
  const wantHex = cssToHex(wantCss);
  const labelCss =
    contrastRatio(cardBg, wantHex) >= 3
      ? wantCss
      : readableTextOn(cardBg, selectedCss, availableCss);

  return {
    fillHex: isDark ? (opts.liftedFillHex ?? 0x424c72) : safeHex,
    rimHex: isDark ? (opts.liftedRimHex ?? 0x6c7ae0) : safeHex,
    labelCss,
    isDark,
  };
}

/** Parse `#rrggbb` / `#rgb` into a 0xRRGGBB number. */
export function cssToHex(css: string): number {
  const raw = String(css ?? '').trim().replace('#', '');
  if (raw.length === 3) {
    const r = parseInt(raw[0]! + raw[0], 16);
    const g = parseInt(raw[1]! + raw[1], 16);
    const b = parseInt(raw[2]! + raw[2], 16);
    return (r << 16) | (g << 8) | b;
  }
  const value = parseInt(raw.slice(0, 6), 16);
  return Number.isFinite(value) ? value : 0;
}

/* -------------------------------------------------------------------------- */
/*  Round-intro banner lore subtitle                                          */
/* -------------------------------------------------------------------------- */

/**
 * Wrap the round-intro lore line (`ARENA NAME • subtitle`) instead of slicing it.
 * Returns up to `maxLines` lines with no trailing ellipsis; if the copy genuinely
 * cannot fit, the *subtitle* is shortened at a word boundary rather than the
 * arena name, and an ellipsis is only ever added to the final line.
 */
export function formatRoundIntroSubtitle(opts: {
  arenaName: string;
  arenaSub: string;
  maxCharsPerLine: number;
  maxLines?: number;
}): string[] {
  const name = String(opts.arenaName ?? '').replace(/\s+/g, ' ').trim();
  const sub = String(opts.arenaSub ?? '').replace(/\s+/g, ' ').trim();
  const budget: WrapOptions = {
    maxCharsPerLine: opts.maxCharsPerLine,
    maxLines: Math.max(1, opts.maxLines ?? 2),
  };

  const build = (subtitle: string) =>
    wrapIntoLines(subtitle ? `${name} • ${subtitle}` : name, budget);

  let candidate = sub;
  let lines = build(candidate);

  // Progressive tightening: while the lore will not wrap cleanly, drop the
  // trailing subtitle clause at a word boundary. The arena name always survives
  // intact, so the player never loses the information that matters most, and no
  // line ever ends in a mid-word ellipsis.
  let guard = 0;
  while (!linesFit(lines, budget) && candidate.length > 0 && guard < 64) {
    guard += 1;
    const words = candidate.split(' ');
    if (words.length <= 2) break;
    words.pop();
    candidate = words.join(' ').replace(/[,.—•:;-]+$/, '').trim();
    lines = build(candidate);
  }
  if (linesFit(lines, budget)) return lines;

  // Last resort: the arena name on its own.
  const nameOnly = wrapIntoLines(name, budget);
  return nameOnly.length > 0 ? nameOnly : [name];
}

/* -------------------------------------------------------------------------- */
/*  Pillar 7 — active biome physics callout                                    */
/* -------------------------------------------------------------------------- */

/** Prefix the callout always carries, so it reads as a distinct line of the banner. */
export const BIOME_FX_PREFIX = 'BIOME FX:';

/**
 * Short label for each interactive biome element, in the order they should read.
 *
 * Kept terse and uppercase so the line fits the banner at its docked 0.68 scale;
 * the brief's own example (`BIOME FX: ZERO-G POCKETS & BREAKABLE DECKS`) is what
 * `void_station` and `earth_core` produce here.
 */
export const BIOME_FX_LABELS = {
  zeroGPockets: 'ZERO-G POCKETS',
  magmaGeysers: 'MAGMA GEYSERS',
  seesawBridges: 'TILTING BRIDGES',
  chainAnvils: 'CHAIN ANVILS',
  breakableBridges: 'BREAKABLE DECKS',
  runeJumpPads: 'RUNE JUMP PADS',
} as const;

export type BiomeFxFlags = Partial<Record<keyof typeof BIOME_FX_LABELS, boolean>>;

/**
 * Format the active biome physics callout, e.g.
 * `BIOME FX: ZERO-G POCKETS & BREAKABLE DECKS`.
 *
 * Two elements join with ` & `, three or more use commas with a final ` & `.
 * Returns an empty string when the stage carries no interactive element, so the
 * banner simply omits the line rather than printing a bare `BIOME FX:`.
 *
 * Pure and independent of the layout table so it can be unit-tested without
 * importing arena data; `ArenaBuilder`-side wiring maps `fx` flags straight in.
 */
export function formatBiomeFxCallout(flags: BiomeFxFlags, maxCharsPerLine = 62): string {
  const keys = Object.keys(BIOME_FX_LABELS) as (keyof typeof BIOME_FX_LABELS)[];
  const active = keys.filter((k) => flags[k]);
  if (active.length === 0) return '';

  const join = (list: string[]): string => {
    if (list.length === 1) return list[0];
    if (list.length === 2) return `${list[0]} & ${list[1]}`;
    return `${list.slice(0, -1).join(', ')} & ${list[list.length - 1]}`;
  };

  // Drop the least-important elements until the whole line fits one banner row,
  // so the callout never wraps and pushes the lore subtitle off the pill.
  let chosen = active.slice();
  let line = `${BIOME_FX_PREFIX} ${join(chosen.map((k) => BIOME_FX_LABELS[k]))}`;
  while (line.length > maxCharsPerLine && chosen.length > 1) {
    chosen.pop();
    line = `${BIOME_FX_PREFIX} ${join(chosen.map((k) => BIOME_FX_LABELS[k]))}`;
  }
  return line;
}

/* -------------------------------------------------------------------------- */
/*  Stage pool labelling                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Menu label for the `random` stage strategy.
 *
 * The old literal claimed `(7 STAGES)` while the rotating pool actually contains
 * every lore arena. This derives the number from the real pool size so it can
 * never go stale again.
 */
export function formatRotatingStageLabel(poolSize: number): string {
  const n = Number.isFinite(poolSize) ? Math.max(0, Math.round(poolSize)) : 0;
  return `STAGE: ROTATING ALL (${n} ${n === 1 ? 'STAGE' : 'STAGES'})`;
}

/** Named-stage label, e.g. `STAGE: EARTH-CORE MANTLE`. */
export function formatNamedStageLabel(arenaName: string): string {
  const name = String(arenaName ?? '').trim() || 'UNKNOWN';
  return `STAGE: ${name}`;
}

/**
 * Rival-slot label for the P2 quick selector when 1v1 DUEL is in
 * `1P VS RIVAL CHAMPION` mode. In that mode P2 is chosen by the rival rotation,
 * so the selector must say so plainly instead of implying a local P2 pick.
 */
export function formatRivalAutoRotatingLabel(): string {
  return 'RIVAL: AUTO-ROTATING';
}
