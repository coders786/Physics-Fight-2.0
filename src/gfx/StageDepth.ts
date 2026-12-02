/**
 * Pillar 4 — depth-plane factors and value separation, as pure parameters.
 *
 * Audit finding that shaped this file: the shipped rig already runs **seven**
 * parallax planes (`L0_sky_vault` … `L6_atmo_fluids` in `StageLayerDirector`), each
 * with its own `parallaxMult` and a per-layer offset in `ParallaxComposer`. That is
 * strictly richer than the three-plane model the brief describes, so rewriting it to
 * three planes would have been a regression. What was genuinely missing is the
 * *value separation* — the background planes were drawn at full contrast against a
 * near-black `#050816` clear colour, so a dark fighter silhouette and the backdrop
 * occupied the same tonal band and the "visual soup" the report describes.
 *
 * So this module supplies the three-plane factors as the reference model the seven
 * real planes map onto, plus the contrast/desaturation/ambient-glow/vignette
 * parameters that fix the separation. Everything is a pure number so the audit suite
 * can assert the ordering and the budgets without rendering a frame.
 */
import type { BiomeArtKit } from './BiomeKits';

/* -------------------------------------------------------------------------- */
/*  Reference depth planes                                                     */
/* -------------------------------------------------------------------------- */

/** Far backdrop: planets, nebulae, cavern vaults, distant spires. */
export const PLANE_FAR = 0.12;

/** Midground architecture: station trusses, colossal statues, hanging forge cranes. */
export const PLANE_MID = 0.38;

/** Crisp playable foreground: decks, walls, fighters, weapons. */
export const PLANE_FOREGROUND = 1.0;

/**
 * Map the seven shipped layer ids onto the three reference planes.
 *
 * Two atmospheric layers (`L5_animated_fx`, `L6_atmo_fluids`) sit between mid and
 * foreground because they are volumetric — they must read as *in* the space, not
 * painted on the back wall, but they must never occlude gameplay.
 */
export const LAYER_PLANE_FACTOR: Record<string, number> = {
  L0_sky_vault: PLANE_FAR,
  L1_focal_source: PLANE_FAR,
  L2_far_vista: PLANE_FAR * 1.6,
  L3_mid_conduits: PLANE_MID,
  L4_near_foundations: PLANE_MID * 1.45,
  L5_animated_fx: PLANE_MID * 1.2,
  L6_atmo_fluids: PLANE_MID * 1.35,
};

/* -------------------------------------------------------------------------- */
/*  Value separation                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Contrast multiplier applied to background planes.
 *
 * Below 1 flattens them behind gameplay, which is what stops a bright nebula from
 * competing with a fighter's outline. Taken from the biome kit when present so a
 * volcanic forge keeps more punch than an ice field.
 */
export function backgroundContrast(kit: BiomeArtKit): number {
  return kit.atmosphere.contrast;
}

/** 0..1 blend toward the horizon haze; higher means more atmospheric perspective. */
export function backgroundDesaturation(kit: BiomeArtKit): number {
  return kit.atmosphere.desaturation;
}

/**
 * Soft radial ambient glow placed behind the central combat deck.
 *
 * This is the piece that fixes dark-fighter invisibility: a low-alpha radial lift
 * behind the brawl guarantees a mid-tone backdrop there, so *both* a near-black
 * silhouette and a bright one have contrast to read against at any zoom. It is a
 * pre-baked gradient sprite (pillar 8 forbids per-frame `ctx.shadowBlur`), drawn
 * once and repositioned, never re-rasterised.
 */
export const AMBIENT_GLOW_RADIUS_PX = 900;
export const AMBIENT_GLOW_ALPHA = 0.4;

/** Horizon light band behind the deck: a wide, very soft lift along the floor line. */
export const HORIZON_BAND_HEIGHT_PX = 260;
export const HORIZON_BAND_ALPHA = 0.22;

/* -------------------------------------------------------------------------- */
/*  Vignette                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Edge vignette, in screen space.
 *
 * Subtle by design: it darkens only the outer corners, pulling the eye to the
 * centre deck without cropping readability at the frame edges where the blast-zone
 * warnings live.
 */
export const VIGNETTE_STRENGTH = 0.34;

/** Fraction of the half-width at which the vignette begins to fall off. */
export const VIGNETTE_INNER_RATIO = 0.52;

/**
 * Radial vignette alpha at a normalised distance from screen centre.
 *
 * `d` is 0 at the centre and 1 at the corner. Smoothstep between the inner ratio
 * and 1 so there is no visible band where the darkening starts.
 */
export function vignetteAlphaAt(d: number, strength = VIGNETTE_STRENGTH): number {
  const x = Number.isFinite(d) ? Math.max(0, d) : 0;
  const inner = VIGNETTE_INNER_RATIO;
  if (x <= inner) return 0;
  const t = Math.min(1, (x - inner) / Math.max(1e-6, 1 - inner));
  // Smoothstep: 3t^2 - 2t^3.
  return strength * (t * t * (3 - 2 * t));
}

/* -------------------------------------------------------------------------- */
/*  Grounded contact shadows                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Height above the nearest surface at which a contact shadow has fully faded, px.
 *
 * The shipped `Fighter.syncInterpolatedVisuals` used 260px, which kept a faint
 * shadow under a fighter at jump apex and muddied the read against the backdrop.
 * 180px is the specified distance: past it the shadow is gone entirely, so airborne
 * fighters are unambiguous.
 */
export const CONTACT_SHADOW_FADE_HEIGHT_PX = 180;

/** Minimum shadow scale, so a grounded fighter always has a visible contact patch. */
export const CONTACT_SHADOW_MIN_SCALE = 0.28;

/**
 * Contact shadow scale/alpha factor for a fighter `heightPx` above the surface.
 *
 * Returns 0 (shadow hidden) at or beyond the fade height, and 1 when resting on it.
 * Shared by the renderer and the audit suite so the two cannot disagree.
 */
export function contactShadowFactor(heightPx: number): number {
  const h = Math.max(0, Number.isFinite(heightPx) ? heightPx : 0);
  if (h >= CONTACT_SHADOW_FADE_HEIGHT_PX) return 0;
  const raw = 1 - h / CONTACT_SHADOW_FADE_HEIGHT_PX;
  return Math.max(CONTACT_SHADOW_MIN_SCALE, raw);
}

/* -------------------------------------------------------------------------- */
/*  Blast-zone proximity telegraph (pillar 7)                                  */
/* -------------------------------------------------------------------------- */

/** Distance from an open blast boundary at which the warning vignette appears, px. */
export const BLAST_WARNING_DISTANCE_PX = 140;

/** Peak alpha of the edge warning at zero distance from the boundary. */
export const BLAST_WARNING_MAX_ALPHA = 0.5;

/**
 * Edge warning alpha for a fighter `distancePx` from an open blast boundary.
 *
 * Zero at or beyond the warning distance — the brief is explicit that this appears
 * *only* inside 140px, so a fighter duelling mid-stage never sees a spurious edge
 * glow. Ramps linearly to `BLAST_WARNING_MAX_ALPHA` at the boundary itself.
 */
export function blastWarningAlpha(distancePx: number): number {
  const d = Number.isFinite(distancePx) ? distancePx : Infinity;
  if (d >= BLAST_WARNING_DISTANCE_PX) return 0;
  const t = 1 - Math.max(0, d) / BLAST_WARNING_DISTANCE_PX;
  return BLAST_WARNING_MAX_ALPHA * t;
}

/**
 * Should the edge warning draw at all?
 *
 * Enclosed arenas have armored walls that bounce rather than ring out, so a KO
 * proximity warning there would be misleading — the wall is a threat, not an exit.
 */
export function shouldWarnBlastProximity(opts: {
  enclosed: boolean;
  mode: 'open' | 'armored';
  distancePx: number;
}): boolean {
  if (opts.enclosed || opts.mode !== 'open') return false;
  return blastWarningAlpha(opts.distancePx) > 0;
}

/** Which open boundary a fighter is closest to, for aiming the warning chevron. */
export type BlastEdge = 'left' | 'right' | 'top' | 'bottom';

export interface BlastProximity {
  /** Nearest open boundary, or `null` when nothing about this arena can ring out. */
  edge: BlastEdge | null;
  /** Signed distance to that boundary in world px; +Infinity when unbounded. */
  distancePx: number;
  /** `blastWarningAlpha(distancePx)`, 0 outside the 140px band. */
  alpha: number;
  /** Whether the warning should draw at all (open mode, not enclosed, inside band). */
  warn: boolean;
}

/**
 * Distance from a point to the nearest *open* blast boundary of an arena.
 *
 * Pure so the HUD telegraph can be tested without a Phaser scene. Only boundaries
 * the layout actually declares open are measured — an arena sealed on the left has
 * no left exit, so walking into that wall is not KO proximity and must not warn.
 * `topRequiresLaunch` keeps the ceiling out of the measurement for stages where the
 * top only kills a launched fighter, because a grounded fighter standing under it is
 * not in danger and a permanent ceiling warning would be noise.
 */
export function blastProximity(opts: {
  x: number;
  y: number;
  enclosed: boolean;
  mode: 'open' | 'armored';
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  hazardY?: number | null;
  top?: boolean;
  left?: boolean;
  right?: boolean;
  bottom?: boolean;
  topRequiresLaunch?: boolean;
  launched?: boolean;
}): BlastProximity {
  const none: BlastProximity = {
    edge: null,
    distancePx: Infinity,
    alpha: 0,
    warn: false,
  };
  if (opts.enclosed || opts.mode !== 'open') return none;

  const b = opts.bounds;
  if (!b || ![b.minX, b.maxX, b.minY, b.maxY].every((v) => Number.isFinite(v))) return none;
  if (!Number.isFinite(opts.x) || !Number.isFinite(opts.y)) return none;

  const candidates: { edge: BlastEdge; d: number }[] = [];
  if (opts.left !== false) candidates.push({ edge: 'left', d: opts.x - b.minX });
  if (opts.right !== false) candidates.push({ edge: 'right', d: b.maxX - opts.x });
  // The lethal floor is the hazard surface where one exists, otherwise the bounds.
  const floorY = Number.isFinite(opts.hazardY ?? NaN) ? (opts.hazardY as number) : b.maxY;
  if (opts.bottom !== false) candidates.push({ edge: 'bottom', d: floorY - opts.y });
  // A ceiling that only kills on launch is not a threat to a grounded fighter.
  const topOpen = opts.top !== false && (opts.topRequiresLaunch ? opts.launched === true : true);
  if (topOpen) candidates.push({ edge: 'top', d: opts.y - b.minY });

  let best: { edge: BlastEdge; d: number } | null = null;
  for (const c of candidates) {
    if (!Number.isFinite(c.d)) continue;
    if (best === null || c.d < best.d) best = c;
  }
  if (best === null) return none;

  const alpha = blastWarningAlpha(best.d);
  return {
    edge: best.edge,
    distancePx: best.d,
    alpha,
    warn: alpha > 0,
  };
}

/** Screen-space chevron rotation pointing from a fighter toward its blast edge. */
export function blastEdgeAngleRad(edge: BlastEdge | null): number {
  switch (edge) {
    case 'left':
      return Math.PI;
    case 'right':
      return 0;
    case 'top':
      return -Math.PI / 2;
    case 'bottom':
      return Math.PI / 2;
    default:
      return 0;
  }
}
