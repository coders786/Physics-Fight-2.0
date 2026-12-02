/**
 * The character & FX draw-order contract, and the hot-loop hygiene audit.
 *
 * No browser is involved: `flattenRigOrder` is generic, so the order tables are
 * exercised with plain sentinels, and the `shadowBlur` audit reads source through
 * Vite's own `import.meta.glob` rather than `node:fs` — this project has no
 * `@types/node` in its tsc graph and adding one to a browser game for a single test
 * would widen the type surface of every file in `src/`.
 */

import { describe, expect, it } from 'vitest';
import {
  AURA_BACK_HALO_MAX_ALPHA,
  AURA_FRONT_PERIMETER_MAX_ALPHA,
  AURA_OVERLAP_ATTENUATION,
  AURA_OVERLAP_DISTANCE_PX,
  AURA_PERIMETER_RADIUS_MULT,
  COSMETIC_LAYER_ORDER,
  COSMETIC_WORLD_DEPTH,
  RIG_BODY_ORDER,
  RIG_ORDER_INTERLEAVED,
  RIG_ROOT_ORDER,
  auraOverlapAttenuation,
  clampAuraAlpha,
  cosmeticLayerIndex,
  flattenRigOrder,
  type CosmeticLayerId,
  type RigElementKey,
} from '../src/gfx/CosmeticLayerStack';

/** Raw source of every module under src/, via Vite's glob import. */
const SRC_MODULES = import.meta.glob('../src/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

describe('the nine-layer stack', () => {
  it('is exactly the brief order, back to front', () => {
    expect(COSMETIC_LAYER_ORDER).toEqual([
      'contact_shadow',
      'aura_back_halo',
      'aura_back_trailing',
      'body_silhouette',
      'eyes',
      'hat_front',
      'weapon_and_hands',
      'guard_and_perimeter',
      'foreground_vfx',
    ]);
    expect(COSMETIC_LAYER_ORDER.length).toBe(9);
  });

  it('has no duplicate layer and a stable index for each', () => {
    expect(new Set(COSMETIC_LAYER_ORDER).size).toBe(COSMETIC_LAYER_ORDER.length);
    COSMETIC_LAYER_ORDER.forEach((id, i) => {
      expect(cosmeticLayerIndex(id)).toBe(i);
    });
    expect(cosmeticLayerIndex('nope' as CosmeticLayerId)).toBe(-1);
  });

  it('places the rig between the contact shadow and the foreground FX', () => {
    // The three world-depth siblings must not invert, or a shadow draws over a
    // fighter or combat FX draws under the stage.
    expect(COSMETIC_WORLD_DEPTH.contact_shadow).toBeLessThan(COSMETIC_WORLD_DEPTH.rim_halo);
    expect(COSMETIC_WORLD_DEPTH.rim_halo).toBeLessThan(COSMETIC_WORLD_DEPTH.fighter_rig);
    expect(COSMETIC_WORLD_DEPTH.fighter_rig).toBeLessThan(COSMETIC_WORLD_DEPTH.foreground_vfx);
    // Layers 1-7 live inside the rig, so they must not claim world depths of their
    // own: two sources of truth for one ordering is how the original bug happened.
    for (const key of Object.keys(COSMETIC_WORLD_DEPTH)) {
      const asLayer = key as CosmeticLayerId;
      if (COSMETIC_LAYER_ORDER.includes(asLayer)) {
        expect(
          ['contact_shadow', 'foreground_vfx'].includes(asLayer),
          `${key} is an in-rig layer and must not have a world depth`
        ).toBe(true);
      }
    }
  });
});

describe('rig element order tables', () => {
  it('lists every element exactly once', () => {
    for (const table of [RIG_BODY_ORDER, RIG_ROOT_ORDER]) {
      const keys = table.map((e) => e.key);
      expect(new Set(keys).size, `duplicate in ${keys.join(',')}`).toBe(keys.length);
    }
    // bodyVisual is the nested container, so it appears in ROOT and not in BODY.
    expect(RIG_ROOT_ORDER.map((e) => e.key)).toContain('bodyVisual');
    expect(RIG_BODY_ORDER.map((e) => e.key)).not.toContain('bodyVisual');
  });

  it('assigns every element a real layer', () => {
    for (const table of [RIG_BODY_ORDER, RIG_ROOT_ORDER]) {
      for (const e of table) {
        expect(COSMETIC_LAYER_ORDER.includes(e.layer), `${e.key} -> ${e.layer}`).toBe(true);
      }
    }
  });

  it('puts the eyes above the body and below the hat', () => {
    // The reported defect: cosmetics clipping over faces and eyes.
    const idx = (k: RigElementKey) => RIG_BODY_ORDER.findIndex((e) => e.key === k);
    expect(idx('bodySprite')).toBeLessThan(idx('faceSprite'));
    expect(idx('headPlateSprite')).toBeLessThan(idx('faceSprite'));
    expect(idx('faceSprite')).toBeLessThan(idx('hatSprite'));
    expect(cosmeticLayerIndex('eyes')).toBeGreaterThan(cosmeticLayerIndex('body_silhouette'));
    expect(cosmeticLayerIndex('eyes')).toBeLessThan(cosmeticLayerIndex('hat_front'));
  });

  it('grips the weapon off-hand behind, primary hand in front', () => {
    const idx = (k: RigElementKey) => RIG_ROOT_ORDER.findIndex((e) => e.key === k);
    expect(idx('leftHand')).toBeLessThan(idx('bodyVisual'));
    expect(idx('heldWeapon')).toBeLessThan(idx('rightHand'));
    // The weapon itself is above the body — which is why an idle weapon has to be
    // positioned clear of the face by its carry offset; no draw order fixes a weapon
    // parked geometrically across the eyes.
    expect(idx('bodyVisual')).toBeLessThan(idx('heldWeapon'));
  });

  it('keeps the guard layer behind the weapon it is protecting', () => {
    const idx = (k: RigElementKey) => RIG_ROOT_ORDER.findIndex((e) => e.key === k);
    expect(idx('shieldSprite')).toBeGreaterThan(idx('heldWeapon'));
    expect(idx('shieldCrackSprite')).toBeGreaterThan(idx('shieldSprite'));
  });

  it('is monotonic in layer order except for the declared interleavings', () => {
    // Exempt entries are skipped entirely — they neither satisfy nor advance the
    // running maximum, because their position is set by a pairing requirement (the
    // grip sandwich, the layer 6/7 split) rather than by their layer.
    for (const table of [RIG_BODY_ORDER, RIG_ROOT_ORDER]) {
      let runningMax = -1;
      for (const e of table) {
        if (RIG_ORDER_INTERLEAVED.includes(e.key)) continue;
        const li = cosmeticLayerIndex(e.layer);
        expect(
          li >= runningMax,
          `${e.key} (layer ${li}) regresses below the running layer ${runningMax}`
        ).toBe(true);
        runningMax = Math.max(runningMax, li);
      }
    }
  });

  it('every exemption is load-bearing, checked by removing it', () => {
    // An exemption is needed only if dropping it from the list breaks monotonicity
    // somewhere in the table. Checking that by simulation catches both directions --
    // an element that regresses below an earlier layer, and one that RAISES the
    // running maximum early enough to break a later element, which is what magnetRing
    // and auraFrontMotes actually do. A hand-written one-directional version of this
    // test passed magnetRing as unnecessary when it is not.
    const monotonic = (
      table: readonly { key: RigElementKey; layer: CosmeticLayerId }[],
      exempt: ReadonlySet<RigElementKey>
    ): boolean => {
      let runningMax = -1;
      for (const e of table) {
        if (exempt.has(e.key)) continue;
        const li = cosmeticLayerIndex(e.layer);
        if (li < runningMax) return false;
        runningMax = Math.max(runningMax, li);
      }
      return true;
    };

    const full = new Set(RIG_ORDER_INTERLEAVED);
    for (const table of [RIG_BODY_ORDER, RIG_ROOT_ORDER]) {
      expect(monotonic(table, full), 'the declared exemptions do not make the table monotonic').toBe(
        true
      );
    }
    for (const key of RIG_ORDER_INTERLEAVED) {
      const without = new Set(full);
      without.delete(key);
      const table = RIG_ROOT_ORDER.some((e) => e.key === key) ? RIG_ROOT_ORDER : RIG_BODY_ORDER;
      expect(
        monotonic(table, without),
        `${key} does not need its interleave exemption`
      ).toBe(false);
    }
  });

  it('keeps every aura-back element behind the body', () => {
    // The core readability rule: layers 1 and 2 must never draw over the silhouette,
    // or overlapping fighters turn into the opaque blob the Blazing Ember defect
    // produced.
    const bodyIdx = RIG_ROOT_ORDER.findIndex((e) => e.key === 'bodyVisual');
    RIG_ROOT_ORDER.forEach((e, i) => {
      if (e.layer === 'aura_back_halo' || e.layer === 'aura_back_trailing') {
        expect(i, `${e.key} draws over the body`).toBeLessThan(bodyIdx);
      }
    });
  });

  it('splits layer 7 across the weapon, deliberately', () => {
    // Recorded as an assertion rather than left implicit: perimeter sparks and the
    // dizzy halo sit BEHIND the weapon so they never obscure what the player is
    // aiming, while the shield dome and its cracks sit IN FRONT because a guard that
    // rendered behind the weapon it protects would read as broken. Both are layer 7,
    // so the brief's "layer 7 above layer 6" cannot hold for both halves at once.
    const idx = (k: RigElementKey) => RIG_ROOT_ORDER.findIndex((e) => e.key === k);
    expect(idx('auraFrontMotes')).toBeLessThan(idx('heldWeapon'));
    expect(idx('dizzyHalo')).toBeLessThan(idx('heldWeapon'));
    expect(idx('shieldSprite')).toBeGreaterThan(idx('heldWeapon'));
    expect(idx('shieldCrackSprite')).toBeGreaterThan(idx('heldWeapon'));
    for (const k of ['auraFrontMotes', 'dizzyHalo', 'shieldSprite', 'shieldCrackSprite'] as const) {
      expect(
        RIG_ROOT_ORDER.find((e) => e.key === k)!.layer,
        `${k} should be guard_and_perimeter`
      ).toBe('guard_and_perimeter');
    }
  });
});

describe('flattenRigOrder', () => {
  it('preserves order and spreads array-valued pools in place', () => {
    const order: { key: RigElementKey; layer: CosmeticLayerId }[] = [
      { key: 'auraBackMotes', layer: 'aura_back_trailing' },
      { key: 'bodySprite', layer: 'body_silhouette' },
      { key: 'hatMotes', layer: 'hat_front' },
    ];
    const out = flattenRigOrder<string>(order, (k) =>
      k === 'auraBackMotes' ? ['b0', 'b1'] : k === 'hatMotes' ? ['h0'] : k
    );
    expect(out).toEqual(['b0', 'b1', 'bodySprite', 'h0']);
  });

  it('skips elements that are not built', () => {
    const out = flattenRigOrder<string>(RIG_BODY_ORDER, (k) =>
      k === 'iceCubeSprite' ? undefined : k
    );
    expect(out).not.toContain('iceCubeSprite');
    expect(out).toContain('faceSprite');
    expect(out.length).toBe(RIG_BODY_ORDER.length - 1);
  });

  it('reproduces the shipped container order exactly', () => {
    // Regression pin: this is the literal order ExpressiveRig had before the tables
    // replaced it, so the refactor must be a no-op on screen.
    expect(flattenRigOrder(RIG_BODY_ORDER, (k) => k)).toEqual([
      'bodySprite',
      'headPlateSprite',
      'faceSprite',
      'hatUnderGlow',
      'hatSprite',
      'hatAnimOverlay',
      'hatMotes',
      'iceCubeSprite',
    ]);
    expect(flattenRigOrder(RIG_ROOT_ORDER, (k) => k)).toEqual([
      'auraGroundSigil',
      'overdriveRing',
      'auraBackShroud',
      'auraInnerFlare',
      'auraBackMotes',
      'magnetRing',
      'aimSight',
      'leftHand',
      'bodyVisual',
      'auraFrontMotes',
      'dizzyHalo',
      'weaponGlowSprite',
      'heldWeapon',
      'rightHand',
      'shieldSprite',
      'shieldCrackSprite',
    ]);
  });
});

describe('aura readability budget', () => {
  it('caps the back halo at the stricter of the two stated limits', () => {
    // The brief says <= 0.28 in the layer section and <= 0.26 in the aura section.
    expect(AURA_BACK_HALO_MAX_ALPHA).toBe(0.26);
    expect(AURA_BACK_HALO_MAX_ALPHA).toBeLessThanOrEqual(0.28);
    expect(AURA_FRONT_PERIMETER_MAX_ALPHA).toBe(0.65);
    expect(AURA_PERIMETER_RADIUS_MULT).toBe(1.05);
  });

  it('clampAuraAlpha never exceeds the layer cap and never goes negative', () => {
    expect(clampAuraAlpha(0.9, 'back')).toBe(AURA_BACK_HALO_MAX_ALPHA);
    expect(clampAuraAlpha(0.1, 'back')).toBe(0.1);
    expect(clampAuraAlpha(-3, 'back')).toBe(0);
    expect(clampAuraAlpha(0.99, 'front')).toBe(AURA_FRONT_PERIMETER_MAX_ALPHA);
    expect(clampAuraAlpha(0.4, 'front')).toBe(0.4);
    // A NaN must clamp to invisible, not propagate into a sprite alpha.
    expect(clampAuraAlpha(NaN, 'back')).toBe(0);
    expect(clampAuraAlpha(Infinity, 'front')).toBe(AURA_FRONT_PERIMETER_MAX_ALPHA);
  });

  it('attenuates smoothly below 80px and not at all above it', () => {
    expect(auraOverlapAttenuation(AURA_OVERLAP_DISTANCE_PX)).toBe(1);
    expect(auraOverlapAttenuation(500)).toBe(1);
    expect(auraOverlapAttenuation(0)).toBeCloseTo(1 - AURA_OVERLAP_ATTENUATION, 10);
    expect(auraOverlapAttenuation(-40)).toBeCloseTo(1 - AURA_OVERLAP_ATTENUATION, 10);
  });

  it('has no knee at the threshold and is monotonically non-decreasing', () => {
    // A linear ramp popping in at exactly 80px reads as a flicker mid-clash, which is
    // when the effect is most visible. Sampled densely to catch any discontinuity.
    let prev = auraOverlapAttenuation(0);
    let maxStep = 0;
    for (let d = 0.5; d <= 200; d += 0.5) {
      const a = auraOverlapAttenuation(d);
      expect(a, `attenuation fell at ${d}px`).toBeGreaterThanOrEqual(prev - 1e-12);
      maxStep = Math.max(maxStep, Math.abs(a - prev));
      prev = a;
    }
    // Continuity across the boundary: the largest single 0.5px step stays tiny.
    expect(maxStep).toBeLessThan(0.01);
    // And it actually reaches full strength by the threshold.
    expect(auraOverlapAttenuation(79.5)).toBeGreaterThan(0.99);
  });

  it('stays within [1-attenuation, 1] for every separation', () => {
    for (const d of [-1000, -1, 0, 1, 20, 40, 60, 79, 80, 81, 1e6]) {
      const a = auraOverlapAttenuation(d);
      expect(a).toBeGreaterThanOrEqual(1 - AURA_OVERLAP_ATTENUATION - 1e-12);
      expect(a).toBeLessThanOrEqual(1);
    }
    expect(auraOverlapAttenuation(NaN)).toBe(1);
  });
});

describe('hot-loop hygiene: no runtime ctx.shadowBlur', () => {
  /**
   * Every occurrence of `shadowBlur` in src/, with file:line, excluding comments.
   *
   * `ctx.shadowBlur` forces a full-canvas Gaussian blur on the 2D context and cannot
   * be pooled, so a single call inside a particle or trail draw loop costs more than
   * the rest of the frame. The project already bans it (two comments cite "pillar 8
   * forbids per-frame ctx.shadowBlur"); this makes the ban enforced rather than
   * aspirational.
   */
  function shadowBlurOccurrences(): string[] {
    const hits: string[] = [];
    for (const [path, raw] of Object.entries(SRC_MODULES)) {
      raw.split('\n').forEach((line, i) => {
        if (!line.includes('shadowBlur')) return;
        const trimmed = line.trim();
        // Prose in a comment is fine; an assignment or property write is not.
        if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) {
          return;
        }
        hits.push(`${path.replace('../src/', 'src/')}:${i + 1} ${trimmed}`);
      });
    }
    return hits;
  }

  it('found the source modules to audit', () => {
    // Guards against the glob silently matching nothing, which would make the audit
    // below pass vacuously.
    const paths = Object.keys(SRC_MODULES);
    expect(paths.length).toBeGreaterThan(40);
    expect(paths.some((p) => p.endsWith('JuiceManager.ts'))).toBe(true);
    expect(paths.some((p) => p.endsWith('ExpressiveRig.ts'))).toBe(true);
  });

  it('no executable line in src/ touches shadowBlur', () => {
    const hits = shadowBlurOccurrences();
    expect(hits, `shadowBlur in hot code:\n${hits.join('\n')}`).toEqual([]);
  });

  it('the pre-baked-glow rule is documented where the ban lives', () => {
    // The two known mentions are both comments explaining the ban and pointing at the
    // pre-baked sprite alternative. Assert they survived, so the rationale is not lost
    // by a cleanup pass that deletes "stale" comments.
    const commented: string[] = [];
    for (const [path, raw] of Object.entries(SRC_MODULES)) {
      raw.split('\n').forEach((line, i) => {
        if (!line.includes('shadowBlur')) return;
        const t = line.trim();
        if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) {
          commented.push(`${path.replace('../src/', 'src/')}:${i + 1}`);
        }
      });
    }
    expect(commented.length).toBeGreaterThanOrEqual(2);
    expect(commented.some((c) => c.includes('StageDepth.ts'))).toBe(true);
    expect(commented.some((c) => c.includes('BattleScene.ts'))).toBe(true);
  });
});
