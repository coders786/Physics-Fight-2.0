/**
 * The single deterministic draw-order contract for characters and combat FX.
 *
 * WHY THIS MODULE EXISTS. Character layering was previously expressed as two literal
 * `add([...])` arrays inside `ExpressiveRig`'s constructor plus ~15 bare `setDepth()`
 * numbers scattered across `Fighter` and `JuiceManager`. Nothing stated which cosmetic
 * belonged in front of which, so a hat could be added after the face and hide the eyes,
 * or an aura mote could land on top of a weapon. Phaser containers draw children in
 * insertion order and ignore `depth` entirely, so the array order *is* the render order
 * and it was invisible at the call site.
 *
 * This file makes that order data. `ExpressiveRig` builds both of its containers from
 * `RIG_BODY_ORDER` / `RIG_ROOT_ORDER` rather than hand-listing sprites, so the nine
 * layers below are the only place draw order is decided, and
 * `tests/cosmeticLayerStack.test.ts` can assert the contract without a browser.
 *
 * Measured, not invented: every depth here was read off the shipped `setDepth()` calls
 * (`Fighter.ts` 5.8 contact shadow, 18 player beacon, 18.5 rim halo, 20 rig root,
 * 36/37 nameplate and threat tracer, 39 hurt arc) and the `JuiceManager` FX band
 * (15-55, with the foreground combat FX at 42+).
 */

/**
 * The nine character/FX layers, back to front.
 *
 * Layers 1-7 live INSIDE `ExpressiveRig.root` (world depth 20) and are ordered by
 * container insertion, not depth. Layers 0 and 8 are world-depth siblings of the rig.
 */
export type CosmeticLayerId =
  /** 0 — grounded elliptical contact shadow, behind everything. */
  | 'contact_shadow'
  /** 1 — aura back ambient halo: soft, low alpha, never an opaque spiky shape. */
  | 'aura_back_halo'
  /** 2 — aura trailing particles and hat rear cloth/feather tails. */
  | 'aura_back_trailing'
  /** 3 — body silhouette, skin pattern, rim-contrast edge, dash/impact hit-flash. */
  | 'body_silhouette'
  /** 4 — eyes: crisp and unobstructed over skin and rim. */
  | 'eyes'
  /** 5 — front hat body, brow band, crown, diadem, helmet, plus its highlights/gems. */
  | 'hat_front'
  /** 6 — off-hand back grip, then weapon, then primary hand gripping the handle. */
  | 'weapon_and_hands'
  /** 7 — shield dome, parry octagon, front aura perimeter sparks. */
  | 'guard_and_perimeter'
  /** 8 — foreground combat VFX: slash arcs, muzzle flash, sparks, shockwaves, K.O. */
  | 'foreground_vfx';

/** The canonical back-to-front order. Index in this array IS the layer number. */
export const COSMETIC_LAYER_ORDER: readonly CosmeticLayerId[] = [
  'contact_shadow',
  'aura_back_halo',
  'aura_back_trailing',
  'body_silhouette',
  'eyes',
  'hat_front',
  'weapon_and_hands',
  'guard_and_perimeter',
  'foreground_vfx',
] as const;

/** Layer number 0..8, for assertions and for ordering checks. */
export function cosmeticLayerIndex(id: CosmeticLayerId): number {
  return COSMETIC_LAYER_ORDER.indexOf(id);
}

/**
 * World depths for the layers that are siblings of the rig rather than children of it.
 *
 * Layers 1-7 have no world depth of their own: they are inside `fighter_rig`, whose
 * container order decides them. Giving them depths too would imply a second, competing
 * source of truth.
 */
export const COSMETIC_WORLD_DEPTH = {
  /** `Fighter.ts` `fx_contact_shadow`. */
  contact_shadow: 5.8,
  /** Player beacon (18) and rim-contrast halo (18.5) sit just behind the rig. */
  player_beacon: 18,
  rim_halo: 18.5,
  /** `ExpressiveRig.root` — carries layers 1 through 7. */
  fighter_rig: 20,
  /** Nameplate and the `ui_bar_red` threat tracer. */
  nameplate: 36,
  threat_tracer: 37,
  hurt_arc: 39,
  /** `JuiceManager` foreground combat FX band starts here and runs to 55. */
  foreground_vfx: 42,
} as const;

/* -------------------------------------------------------------------------- */
/*  Rig element order                                                          */
/* -------------------------------------------------------------------------- */

/**
 * Every sprite `ExpressiveRig` puts in a container, by field name.
 *
 * Kept as a string union so the order tables below are checked against the real fields
 * at compile time: rename a sprite and these tables stop compiling instead of silently
 * dropping it from the render.
 */
export type RigElementKey =
  | 'bodySprite'
  | 'headPlateSprite'
  | 'faceSprite'
  | 'hatUnderGlow'
  | 'hatSprite'
  | 'hatAnimOverlay'
  | 'hatMotes'
  | 'iceCubeSprite'
  | 'auraGroundSigil'
  | 'overdriveRing'
  | 'auraBackShroud'
  | 'auraInnerFlare'
  | 'auraBackMotes'
  | 'magnetRing'
  | 'aimSight'
  | 'leftHand'
  | 'bodyVisual'
  | 'auraFrontMotes'
  | 'dizzyHalo'
  | 'weaponGlowSprite'
  | 'heldWeapon'
  | 'rightHand'
  | 'shieldSprite'
  | 'shieldCrackSprite';

export interface RigOrderEntry {
  key: RigElementKey;
  layer: CosmeticLayerId;
}

/**
 * Insertion order inside `ExpressiveRig.bodyVisual`.
 *
 * The eyes (`faceSprite`) come after the body and head plate so skin and rim can never
 * cover them, but BEFORE the hat — a helmet must still be able to sit over the brow.
 * `hatUnderGlow` precedes `hatSprite` so an emissive crown blooms from behind its own
 * silhouette rather than washing out the front art.
 */
export const RIG_BODY_ORDER: readonly RigOrderEntry[] = [
  { key: 'bodySprite', layer: 'body_silhouette' },
  { key: 'headPlateSprite', layer: 'body_silhouette' },
  { key: 'faceSprite', layer: 'eyes' },
  { key: 'hatUnderGlow', layer: 'hat_front' },
  { key: 'hatSprite', layer: 'hat_front' },
  { key: 'hatAnimOverlay', layer: 'hat_front' },
  { key: 'hatMotes', layer: 'hat_front' },
  // A frozen fighter's ice shell encases the whole cosmetic stack, so it is last.
  { key: 'iceCubeSprite', layer: 'guard_and_perimeter' },
] as const;

/**
 * Insertion order inside `ExpressiveRig.root`.
 *
 * Two orderings here are load-bearing for the reported bugs:
 * - `leftHand` precedes `bodyVisual` and `rightHand` follows `heldWeapon`, so the
 *   off-hand grips behind the weapon and the primary hand wraps the handle in front.
 * - `heldWeapon` sits in layer 6, above the body. That is correct for a combat stance
 *   and is WHY an idle weapon must be positioned clear of the face by its carry offset:
 *   no draw order can fix a weapon that is geometrically parked across the eyes.
 */
export const RIG_ROOT_ORDER: readonly RigOrderEntry[] = [
  { key: 'auraGroundSigil', layer: 'aura_back_halo' },
  { key: 'overdriveRing', layer: 'aura_back_halo' },
  { key: 'auraBackShroud', layer: 'aura_back_halo' },
  { key: 'auraInnerFlare', layer: 'aura_back_halo' },
  { key: 'auraBackMotes', layer: 'aura_back_trailing' },
  { key: 'magnetRing', layer: 'guard_and_perimeter' },
  { key: 'aimSight', layer: 'guard_and_perimeter' },
  { key: 'leftHand', layer: 'weapon_and_hands' },
  { key: 'bodyVisual', layer: 'body_silhouette' },
  { key: 'auraFrontMotes', layer: 'guard_and_perimeter' },
  { key: 'dizzyHalo', layer: 'guard_and_perimeter' },
  { key: 'weaponGlowSprite', layer: 'weapon_and_hands' },
  { key: 'heldWeapon', layer: 'weapon_and_hands' },
  { key: 'rightHand', layer: 'weapon_and_hands' },
  { key: 'shieldSprite', layer: 'guard_and_perimeter' },
  { key: 'shieldCrackSprite', layer: 'guard_and_perimeter' },
] as const;

/**
 * Elements whose container position is set by a pairing requirement rather than by
 * their layer number.
 *
 * A Phaser container's insertion order is a single total sequence, and the brief's
 * layer model cannot be embedded in one without exceptions. Two are structural:
 *
 * 1. **The grip sandwich.** The off-hand must be BEHIND the body and the primary hand
 *    IN FRONT of the weapon, so layer 6 necessarily straddles layer 3 rather than
 *    following it: `leftHand`, `bodyVisual`, `heldWeapon`, `rightHand`.
 * 2. **Layers 6 and 7 genuinely interleave.** The brief puts the shield dome and the
 *    front aura perimeter sparks in the same layer, above the weapon. The shipped rig
 *    splits them, and correctly: `auraFrontMotes` and `dizzyHalo` draw BEHIND
 *    `heldWeapon` so perimeter sparks never obscure the weapon a player is aiming,
 *    while `shieldSprite` draws IN FRONT of it because a guard dome that rendered
 *    behind the weapon it is protecting would read as broken. Both halves are layer 7,
 *    so no single sequence can put all of layer 7 above all of layer 6.
 *
 * Everything not listed here must be layer-monotonic, which is what the test enforces,
 * so a future edit cannot quietly move the eyes under the body or the hat under the
 * face.
 */
export const RIG_ORDER_INTERLEAVED: readonly RigElementKey[] = [
  // Layer 7 rings placed before the body. Skipping them is what keeps the running
  // maximum low enough for the layer-6 weapon to follow the body without regressing.
  'magnetRing',
  'aimSight',
  // Layer 3 body, which must sit between the off-hand behind it and the weapon in
  // front of it — the grip sandwich.
  'bodyVisual',
  // The behind-the-weapon half of layer 7.
  'auraFrontMotes',
  'dizzyHalo',
] as const;

/**
 * Resolve an order table into a flat insertion list.
 *
 * Generic over the element type so it can be exercised in tests with plain sentinel
 * objects and no Phaser, which is the only way to test the order at all without a
 * browser. Array-valued elements (the mote pools) are spread in place, preserving the
 * order the literal `add([...])` calls had.
 */
export function flattenRigOrder<T>(
  order: readonly RigOrderEntry[],
  resolve: (key: RigElementKey) => T | T[] | undefined
): T[] {
  const out: T[] = [];
  for (const entry of order) {
    const el = resolve(entry.key);
    if (el === undefined) continue;
    if (Array.isArray(el)) {
      for (const item of el) out.push(item);
    } else {
      out.push(el);
    }
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  Aura readability budget                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Maximum alpha for the layer-1 back halo.
 *
 * The brief states `<= 0.28` in the layer-stack section and `<= 0.26` in the aura
 * section. The stricter value is enforced: one number, and the one that keeps
 * overlapping fighters readable.
 */
export const AURA_BACK_HALO_MAX_ALPHA = 0.26;

/** Maximum alpha for layer-7 perimeter sparks, which are edge-only by definition. */
export const AURA_FRONT_PERIMETER_MAX_ALPHA = 0.65;

/**
 * Minimum emission radius for perimeter particles, as a multiple of fighter radius.
 *
 * Keeps the face and brow clear — the `Blazing Ember` defect was particles emitted
 * across the whole body, turning overlapping fighters into opaque orange blobs.
 */
export const AURA_PERIMETER_RADIUS_MULT = 1.05;

/** Distance below which two fighters' auras begin to attenuate, px. */
export const AURA_OVERLAP_DISTANCE_PX = 80;

/** How much of the halo alpha is removed at point-blank range. */
export const AURA_OVERLAP_ATTENUATION = 0.4;

/**
 * Smooth attenuation factor for an aura halo at a given fighter separation.
 *
 * Returns 1 at or beyond `AURA_OVERLAP_DISTANCE_PX` and `1 - AURA_OVERLAP_ATTENUATION`
 * at zero separation, interpolated with a smoothstep so there is no visible knee as two
 * fighters cross the 80px threshold — a linear ramp popping in at exactly 80px reads as
 * a flicker during a clash, which is the moment the effect is most visible.
 *
 * Multiply the halo's own alpha by this; it never raises alpha above the authored value.
 */
export function auraOverlapAttenuation(distancePx: number): number {
  if (!Number.isFinite(distancePx)) return 1;
  if (distancePx >= AURA_OVERLAP_DISTANCE_PX) return 1;
  if (distancePx <= 0) return 1 - AURA_OVERLAP_ATTENUATION;
  const t = distancePx / AURA_OVERLAP_DISTANCE_PX;
  const smooth = t * t * (3 - 2 * t);
  return 1 - AURA_OVERLAP_ATTENUATION * (1 - smooth);
}

/**
 * Clamp an authored aura alpha into the layer budget.
 *
 * Applied at emit time rather than per frame, so a hot loop never re-clamps and a
 * mis-authored alpha cannot blow out readability.
 */
export function clampAuraAlpha(alpha: number, layer: 'back' | 'front'): number {
  // Only NaN is rejected outright. +/-Infinity must clamp to the cap rather than to 0:
  // an accidental Infinity means "as bright as possible", and turning that into
  // invisible would hide the bug instead of bounding it.
  if (Number.isNaN(alpha)) return 0;
  const max = layer === 'back' ? AURA_BACK_HALO_MAX_ALPHA : AURA_FRONT_PERIMETER_MAX_ALPHA;
  return Math.min(max, Math.max(0, alpha));
}
