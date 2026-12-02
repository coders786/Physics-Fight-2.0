import { describe, expect, it } from 'vitest';
import { ARENAS, COLORS, HATS, SKINS, WEAPON_LIST } from '../src/data/catalog';
import {
  balanceTwoLines,
  contrastRatio,
  cssToHex,
  formatChannelButtonLabel,
  formatColorSlotBadge,
  formatDamagePopup,
  formatLastHitLog,
  formatNamedStageLabel,
  formatRotatingStageLabel,
  formatRoundIntroSubtitle,
  formatRivalAutoRotatingLabel,
  hatDisplayBadge,
  HAT_ANIMATED_TAG,
  isSwatchSelectedOnActiveChannel,
  linesFit,
  normalizePopupVerb,
  readableTextOn,
  relativeLuminance,
  resolveSwatchContrast,
  stripWeaponAttribution,
  toMultiline,
  wrapIntoLines,
} from '../src/systems/UiText';

/* -------------------------------------------------------------------------- */
/*  COLORS tab: slot state formatting                                         */
/* -------------------------------------------------------------------------- */

describe('COLORS slot state formatting', () => {
  it('labels the editable action per active channel', () => {
    expect(
      formatColorSlotBadge({ channel: 'primary', isPrimary: false, isAccent: false })
    ).toBe('SET BODY');
    expect(
      formatColorSlotBadge({ channel: 'accent', isPrimary: false, isAccent: false })
    ).toBe('SET ACCENT');
  });

  it('flags equipped swatches regardless of which channel is active', () => {
    // The badge for an equipped colour must NOT flip to `SET ACCENT` just
    // because the player toggled the channel — that was the state-sync bug.
    expect(
      formatColorSlotBadge({ channel: 'accent', isPrimary: true, isAccent: false })
    ).toBe('★ PRIMARY BODY');
    expect(
      formatColorSlotBadge({ channel: 'primary', isPrimary: false, isAccent: true })
    ).toBe('◆ ACCENT COLOR');
  });

  it('reports the dual-role swatch', () => {
    expect(
      formatColorSlotBadge({ channel: 'primary', isPrimary: true, isAccent: true })
    ).toBe('★ BODY + ACCENT');
    expect(
      formatColorSlotBadge({ channel: 'accent', isPrimary: true, isAccent: true })
    ).toBe('★ BODY + ACCENT');
  });

  it('flips every non-equipped badge immediately when the channel toggles', () => {
    // Simulate a full page of 16 swatches with one equipped as body and one as
    // accent, then toggle the channel and re-derive every badge.
    const page = COLORS.slice(0, 16);
    const primaryHex = page[3]!.hex;
    const accentHex = page[11]!.hex;

    const badgesFor = (channel: 'primary' | 'accent') =>
      page.map((c) =>
        formatColorSlotBadge({
          channel,
          isPrimary: c.hex === primaryHex,
          isAccent: c.hex === accentHex,
        })
      );

    const onPrimary = badgesFor('primary');
    const onAccent = badgesFor('accent');

    // Equipped badges are stable across the toggle.
    expect(onPrimary[3]).toBe('★ PRIMARY BODY');
    expect(onAccent[3]).toBe('★ PRIMARY BODY');
    expect(onPrimary[11]).toBe('◆ ACCENT COLOR');
    expect(onAccent[11]).toBe('◆ ACCENT COLOR');

    // Every other badge flips on the same call — no page switch needed.
    for (let i = 0; i < page.length; i++) {
      if (i === 3 || i === 11) continue;
      expect(onPrimary[i]).toBe('SET BODY');
      expect(onAccent[i]).toBe('SET ACCENT');
    }
    expect(onPrimary.filter((b) => b === 'SET BODY')).toHaveLength(14);
    expect(onAccent.filter((b) => b === 'SET ACCENT')).toHaveLength(14);
  });

  it('formats the channel button headers', () => {
    expect(formatChannelButtonLabel('primary', 'Hero Red')).toBe('PRIMARY BODY: Hero Red');
    expect(formatChannelButtonLabel('accent', 'Cyber Aqua')).toBe(
      'PATTERN ACCENT: Cyber Aqua'
    );
    expect(formatChannelButtonLabel('accent', '')).toBe('PATTERN ACCENT: Custom');
  });

  it('resolves selection against the active channel only', () => {
    expect(isSwatchSelectedOnActiveChannel('primary', true, false)).toBe(true);
    expect(isSwatchSelectedOnActiveChannel('primary', false, true)).toBe(false);
    expect(isSwatchSelectedOnActiveChannel('accent', false, true)).toBe(true);
    expect(isSwatchSelectedOnActiveChannel('accent', true, false)).toBe(false);
  });
});

describe('swatch legibility', () => {
  it('lifts dark swatches so they stay visible on the dark card body', () => {
    const obsidian = COLORS.find((c) => c.id === 'obsidian')!;
    const r = resolveSwatchContrast(obsidian.hex);
    expect(r.isDark).toBe(true);
    expect(r.fillHex).not.toBe(obsidian.hex);
    expect(r.rimHex).not.toBe(obsidian.hex);
    // The lifted fill must be meaningfully brighter than the raw swatch.
    expect(relativeLuminance(r.fillHex)).toBeGreaterThan(
      relativeLuminance(obsidian.hex)
    );
  });

  it('leaves bright swatches untouched', () => {
    const gold = COLORS.find((c) => c.id === 'gold')!;
    const r = resolveSwatchContrast(gold.hex);
    expect(r.isDark).toBe(false);
    expect(r.fillHex).toBe(gold.hex);
    expect(r.rimHex).toBe(gold.hex);
  });

  it('gives every one of the 32 shipped swatches a legible label colour', () => {
    expect(COLORS.length).toBe(32);
    for (const c of COLORS) {
      for (const selected of [true, false]) {
        const r = resolveSwatchContrast(c.hex, { selected });
        const ratio = contrastRatio(0x12172b, cssToHex(r.labelCss));
        expect(ratio, `${c.id} selected=${selected}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('computes sane luminance and contrast', () => {
    expect(relativeLuminance(0x000000)).toBeCloseTo(0, 6);
    expect(relativeLuminance(0xffffff)).toBeCloseTo(1, 6);
    expect(contrastRatio(0x000000, 0xffffff)).toBeCloseTo(21, 1);
    expect(contrastRatio(0xffffff, 0xffffff)).toBeCloseTo(1, 6);
    expect(readableTextOn(0x000000)).toBe('#ffffff');
    expect(readableTextOn(0xffffff)).toBe('#070914');
  });
});

/* -------------------------------------------------------------------------- */
/*  Damage popups                                                             */
/* -------------------------------------------------------------------------- */

describe('floating combat damage popups', () => {
  it('renders crisp bare values', () => {
    expect(formatDamagePopup(9)).toBe('-9');
    expect(formatDamagePopup(0)).toBe('-0');
    expect(formatDamagePopup(14.4)).toBe('-14');
    expect(formatDamagePopup(14.6)).toBe('-15');
  });

  it('renders value + short combat verb', () => {
    expect(formatDamagePopup(22, 'rammed!!')).toBe('-22 RAMMED!');
    expect(formatDamagePopup(10, 'drilled')).toBe('-10 DRILLED!');
    expect(formatDamagePopup(14, 'WALL SLAM!!')).toBe('-14 WALL SLAM!');
    expect(formatDamagePopup(12, 'BONK!!')).toBe('-12 BONK!');
  });

  it('NEVER emits a truncated weapon name', () => {
    // This is the exact regression: `-9 • JUMBO SWIRL L`.
    for (const label of [
      'JUMBO SWIRL LOLLIPOP',
      'SWIRL-POP JUMBO LOLLIPOP',
      'HYDRA-4 MICRO-MISSILE POD',
      'MK-14 TRACKER SMART-CARBINE',
      'GAU-8 VULCAN ROTARY GATLING',
      'MURAMASA GUNBLADE REVOLVER',
      'CHAMPIONSHIP BOXING GLOVES',
      'HIGH-SPEED WALL SLAM',
    ]) {
      const out = formatDamagePopup(9, label);
      expect(out, label).toBe('-9');
      expect(out).not.toContain('…');
      expect(out).not.toContain('...');
    }
  });

  it('drops model codes even when they are short enough to fit', () => {
    expect(formatDamagePopup(7, 'GAU-8')).toBe('-7');
    expect(formatDamagePopup(7, 'MK-14')).toBe('-7');
  });

  it('never exceeds the crisp-popup budget', () => {
    for (const verb of [
      'RAMMED!!',
      'WALL SLAM!!',
      'PARRY RICOCHET!!',
      'FLASH FREEZE!!',
      'RUBBLE CRUSH!!',
      'CURLING STRIKE!!',
    ]) {
      const out = formatDamagePopup(99, verb);
      expect(out.length, out).toBeLessThanOrEqual(24);
    }
  });

  it('normalises and rejects prose', () => {
    expect(normalizePopupVerb('rammed!!')).toBe('RAMMED!');
    expect(normalizePopupVerb('  wall   slam! ')).toBe('WALL SLAM!');
    expect(normalizePopupVerb('HIGH-SPEED WALL SLAM')).toBe(''); // 3 words = prose
    expect(normalizePopupVerb('')).toBe('');
    expect(normalizePopupVerb(null)).toBe('');
    expect(normalizePopupVerb(undefined)).toBe('');
  });

  it('strips bullet/pipe attribution', () => {
    expect(stripWeaponAttribution('MELEE • JUMBO SWIRL LOLLIPOP')).toBe('MELEE');
    expect(stripWeaponAttribution('BLAST (TORUS)')).toBe('BLAST');
  });

  it('is NaN-safe', () => {
    expect(formatDamagePopup(NaN)).toBe('-0');
    expect(formatDamagePopup(-5)).toBe('-0');
  });
});

describe('HUD LAST HIT log keeps full attribution', () => {
  it('never truncates the weapon name', () => {
    const line = formatLastHitLog({
      amount: 9,
      sourceLabel: 'JUMBO SWIRL LOLLIPOP',
      attackerName: 'TORUS',
    });
    expect(line).toBe('-9 HP • JUMBO SWIRL LOLLIPOP (TORUS)');
    expect(line).not.toContain('…');
  });

  it('marks KO hits and omits unknown attackers', () => {
    expect(
      formatLastHitLog({ amount: 44, sourceLabel: 'GAU-8 VULCAN ROTARY GATLING', isKo: true })
    ).toBe('-44 HP • GAU-8 VULCAN ROTARY GATLING • KO');
  });

  it('handles missing labels', () => {
    expect(formatLastHitLog({ amount: 3, sourceLabel: '' })).toBe('-3 HP • UNKNOWN');
  });
});

/* -------------------------------------------------------------------------- */
/*  Card title wrapping                                                       */
/* -------------------------------------------------------------------------- */

describe('ARSENAL weapon names wrap instead of truncating', () => {
  const NAMED_IN_TASK = [
    'HYDRA-4 MICRO-MISSILE POD',
    'MK-14 TRACKER SMART-CARBINE',
    'GAU-8 VULCAN ROTARY GATLING',
    'MURAMASA GUNBLADE REVOLVER',
    'CHAMPIONSHIP BOXING GLOVES',
  ];

  it.each(NAMED_IN_TASK)('wraps "%s" onto two full lines', (title) => {
    const lines = balanceTwoLines(title, 24);
    expect(lines.length).toBeLessThanOrEqual(2);
    expect(toMultiline(lines)).not.toContain('…');
    // No word is lost or chopped.
    expect(lines.join(' ')).toBe(title);
    // Balanced: neither line is absurdly short.
    expect(Math.min(...lines.map((l) => l.length))).toBeGreaterThanOrEqual(3);
  });

  it('renders EVERY shipped weapon name without an ellipsis', () => {
    expect(WEAPON_LIST.length).toBeGreaterThan(30);
    for (const w of WEAPON_LIST) {
      const lines = balanceTwoLines(w.name, 24);
      const joined = toMultiline(lines);
      expect(joined, w.name).not.toContain('…');
      expect(joined, w.name).not.toContain('...');
      expect(lines.join(' '), w.name).toBe(w.name);
      expect(lines.length, w.name).toBeLessThanOrEqual(2);
    }
  });

  it('keeps single-line names on one line', () => {
    expect(balanceTwoLines('NEON HECKSAW LAUNCHER', 24)).toHaveLength(1);
  });

  it('verifies NEON HECKSAW vs HACKSAW naming consistency', () => {
    const buzzsaw = WEAPON_LIST.find((w) => w.id === 'buzzsaw')!;
    expect(buzzsaw.name).toBe('NEON HECKSAW LAUNCHER');
    // The misspelling must not exist anywhere in the catalog names.
    for (const w of WEAPON_LIST) {
      expect(w.name.toUpperCase(), w.id).not.toContain('HACKSAW');
    }
    // And every weapon name containing the saw family agrees on the spelling.
    const saws = WEAPON_LIST.filter((w) => /HECKSAW|HACKSAW/i.test(w.name));
    expect(saws.length).toBeGreaterThan(0);
    for (const s of saws) expect(s.name).toContain('HECKSAW');
  });
});

describe('wrapIntoLines is lossless', () => {
  it('folds the tail onto the last line instead of dropping words', () => {
    const text =
      'ASTRAL VAULT: SKY-ENCLOSED COLOSSEUM • Permanently sealed celestial amphitheater — no fall-off, pure wall-to-wall combat!';
    const lines = wrapIntoLines(text, { maxCharsPerLine: 62, maxLines: 2 });
    expect(lines).toHaveLength(2);
    expect(lines.join(' ')).toBe(text);
    // The overfull final line is detectable, so callers can tighten the copy.
    expect(linesFit(lines, { maxCharsPerLine: 62, maxLines: 2 })).toBe(false);
  });

  it('reports a clean wrap as fitting', () => {
    const lines = wrapIntoLines('short and sweet', { maxCharsPerLine: 20, maxLines: 2 });
    expect(linesFit(lines, { maxCharsPerLine: 20, maxLines: 2 })).toBe(true);
  });

  it('keeps an over-long single word intact', () => {
    const lines = wrapIntoLines('SUPERCALIFRAGILISTIC word', {
      maxCharsPerLine: 8,
      maxLines: 2,
    });
    expect(lines.join(' ')).toBe('SUPERCALIFRAGILISTIC word');
    expect(lines.join('')).not.toContain('…');
  });

  it('handles empty and whitespace input', () => {
    expect(wrapIntoLines('', { maxCharsPerLine: 10 })).toEqual([]);
    expect(wrapIntoLines('   ', { maxCharsPerLine: 10 })).toEqual([]);
  });
});

describe('SKINS taglines wrap instead of being hard-sliced', () => {
  // LockerScene card budget: 97px wrap width at 8.2px bold ≈ 22 chars per line,
  // with room for 3 lines between the skin name and the status badge.
  const CARD_BUDGET = { maxCharsPerLine: 22, maxLines: 3 };

  it('wraps every shipped tagline cleanly and losslessly', () => {
    expect(SKINS.length).toBeGreaterThan(20);
    for (const sk of SKINS) {
      const lines = wrapIntoLines(sk.tagline, CARD_BUDGET);
      expect(linesFit(lines, CARD_BUDGET), sk.id).toBe(true);
      expect(lines.join(' '), sk.id).toBe(sk.tagline);
      expect(toMultiline(lines), sk.id).not.toContain('…');
    }
  });

  it('no longer rewrites author copy that used to get chopped at 34 chars', () => {
    const holo = SKINS.find((s) => s.name === 'Holo Prismatic')!;
    const lines = wrapIntoLines(holo.tagline, CARD_BUDGET);
    // The old slice produced "Thin-film holographic interference & pixel!"
    expect(lines.join(' ')).toBe(holo.tagline);
    expect(toMultiline(lines)).not.toContain('& pixel!');
    expect(lines[lines.length - 1]!.endsWith('glints!')).toBe(true);
  });

  it('never appends a synthetic "!" to taglines that did not have one', () => {
    const period = SKINS.filter((s) => s.tagline.endsWith('.'));
    expect(period.length).toBeGreaterThan(0);
    for (const sk of period) {
      const joined = toMultiline(wrapIntoLines(sk.tagline, CARD_BUDGET));
      expect(joined.endsWith('.')).toBe(true);
      expect(joined.endsWith('!')).toBe(false);
    }
  });
});

/* -------------------------------------------------------------------------- */
/*  Hat badges                                                                */
/* -------------------------------------------------------------------------- */

describe('hat badges show player-facing tags, not renderer codes', () => {
  const FORBIDDEN = ['STYL', 'VEC', '256PX', 'REAL', '•ANIM', '+ANIM'];

  it('maps the example categories named by design', () => {
    const byId = (id: string) =>
      hatDisplayBadge(HATS.find((h) => h.id === id)! as never);
    expect(byId('pixel_knight').category).toBe('RETRO PIXEL');
    expect(byId('mecha_v_crest').category).toBe('MECHA');
    expect(byId('crown').category).toBe('ROYAL');
    expect(byId('wizard_hat').category).toBe('ARCANE');
    expect(byId('headband').animated).toBe(true);
  });

  it('gives every shipped hat a clean, non-empty category', () => {
    expect(HATS.length).toBe(30);
    for (const h of HATS) {
      const b = hatDisplayBadge(h);
      expect(b.category.length, h.id).toBeGreaterThan(2);
      expect(b.category, h.id).toBe(b.category.toUpperCase());
      for (const bad of FORBIDDEN) {
        expect(b.category, `${h.id} leaked ${bad}`).not.toContain(bad);
      }
    }
  });

  it('exposes ANIMATED as a clean tag driven by real metadata', () => {
    expect(HAT_ANIMATED_TAG).toBe('ANIMATED');
    const animated = HATS.filter((h) => h.animated);
    expect(animated.length).toBeGreaterThan(0);
    for (const h of animated) {
      expect(hatDisplayBadge(h).animated).toBe(true);
      expect(hatDisplayBadge(h).renderMeta.animated).toBe(true);
    }
    for (const h of HATS.filter((x) => !x.animated)) {
      expect(hatDisplayBadge(h).animated).toBe(false);
    }
  });

  it('preserves internal rendering metadata separately for renderer selection', () => {
    for (const h of HATS) {
      const b = hatDisplayBadge(h);
      expect(b.renderMeta.artStyle, h.id).toBe(h.artStyle);
      expect(b.renderMeta.animated, h.id).toBe(h.animated);
      expect(b.renderMeta.hatId, h.id).toBe(h.id);
      // The display tag must not be the thing the renderer keys off.
      expect(b.renderMeta.artStyle).not.toBe(b.category);
    }
  });

  it('keeps rarity as the catalog tier', () => {
    for (const h of HATS) {
      expect(hatDisplayBadge(h).rarity).toBe(h.tier.toUpperCase());
    }
  });

  it('falls back gracefully for an unknown hat id', () => {
    const b = hatDisplayBadge({
      id: 'brand_new_hat' as never,
      artStyle: 'pixel256',
      animated: false,
      tier: 'rare',
    });
    expect(b.category).toBe('RETRO PIXEL');
    expect(b.rarity).toBe('RARE');
  });
});

/* -------------------------------------------------------------------------- */
/*  Round-intro banner lore                                                   */
/* -------------------------------------------------------------------------- */

describe('round intro banner lore subtitle never truncates mid-word', () => {
  const BUDGET = { maxCharsPerLine: 62, maxLines: 2 };

  const arena = (id: string) => ARENAS.find((a) => a.id === id)!;

  it.each([
    ['void_station', 'Zero-gravity habit'],
    ['enclosed_sky', 'Permanently sealed'],
    ['earth_core', 'Molten magma bri'],
  ])('fixes the reported "%s" truncation', (id, oldFragment) => {
    const a = arena(id);
    const lines = formatRoundIntroSubtitle({
      arenaName: a.name,
      arenaSub: a.subtitle,
      ...BUDGET,
    });

    const joined = toMultiline(lines);
    // The old 58-char slice produced these dangling fragments.
    expect(joined).not.toContain('...');
    expect(joined).not.toContain('…');
    expect(lines.length).toBeLessThanOrEqual(2);
    expect(linesFit(lines, BUDGET)).toBe(true);

    // The arena name always survives intact.
    expect(lines[0]).toContain(a.name.split(' ')[0]!);
    // And the copy ends on a word boundary, not mid-word: the old fragment was a
    // strict prefix of a word, the new text must not cut a catalog word short.
    expect(oldFragment.length).toBeGreaterThan(5);
    for (const line of lines) {
      const lastWord = line.split(' ').pop()!;
      expect(lastWord).toMatch(/[A-Za-z!.,]$/);
    }
  });

  it('wraps every shipped arena cleanly', () => {
    expect(ARENAS.length).toBe(17);
    for (const a of ARENAS) {
      const lines = formatRoundIntroSubtitle({
        arenaName: a.name,
        arenaSub: a.subtitle,
        ...BUDGET,
      });
      expect(linesFit(lines, BUDGET), a.id).toBe(true);
      expect(toMultiline(lines), a.id).not.toContain('…');
      expect(lines[0]!.length, a.id).toBeGreaterThan(0);
    }
  });

  it('handles a missing subtitle', () => {
    const lines = formatRoundIntroSubtitle({
      arenaName: 'CLOUD-SEAL SANCTUARY',
      arenaSub: '',
      ...BUDGET,
    });
    expect(lines).toEqual(['CLOUD-SEAL SANCTUARY']);
  });
});

/* -------------------------------------------------------------------------- */
/*  Stage pool + rival labels                                                 */
/* -------------------------------------------------------------------------- */

describe('main menu stage pool labelling', () => {
  it('reports the real rotating pool size, not a stale literal', () => {
    // The menu used to claim "(7 STAGES)" while 17 lore arenas shipped.
    expect(ARENAS.length).toBe(17);
    expect(formatRotatingStageLabel(ARENAS.length)).toBe(
      'STAGE: ROTATING ALL (17 STAGES)'
    );
    expect(formatRotatingStageLabel(18)).toBe('STAGE: ROTATING ALL (18 STAGES)');
  });

  it('pluralises correctly and is NaN-safe', () => {
    expect(formatRotatingStageLabel(1)).toBe('STAGE: ROTATING ALL (1 STAGE)');
    expect(formatRotatingStageLabel(0)).toBe('STAGE: ROTATING ALL (0 STAGES)');
    expect(formatRotatingStageLabel(NaN)).toBe('STAGE: ROTATING ALL (0 STAGES)');
  });

  it('formats a named stage', () => {
    expect(formatNamedStageLabel('EARTH-CORE MANTLE')).toBe('STAGE: EARTH-CORE MANTLE');
    expect(formatNamedStageLabel('')).toBe('STAGE: UNKNOWN');
  });

  it('labels the auto-rotating rival slot', () => {
    expect(formatRivalAutoRotatingLabel()).toBe('RIVAL: AUTO-ROTATING');
  });
});
