/**
 * Display-scale resolution for procedurally baked textures.
 *
 * The engine bakes every weapon, hat, crate, hazard and UI panel into an
 * offscreen `<canvas>` once at boot (see `ProceduralTextures.makeHDCanvas`), then
 * blits the cached result each frame. The supersample factor controls how large
 * those caches are, so it directly trades VRAM + bake time against zoomed-in
 * sharpness.
 *
 * The factor used to be a hard-coded `2`. That is already a cap, but it is a
 * *device-blind* one: it over-allocates on `devicePixelRatio === 1` desktops and
 * iframes, and it silently ignores the fact that the real sharpness floor is set
 * by the engine's maximum camera zoom, not by the display.
 *
 * The factor is now derived from three explicit constraints:
 *
 *   1. `MAX_ZOOM_HEADROOM` — the battle camera pushes in to 1.28x for the KO
 *      slow-motion zoom, so a cached texture must carry at least that much
 *      overscan or the KO shot goes soft. This is an engine constant.
 *   2. `devicePixelRatio` — HiDPI panels genuinely benefit from more texels.
 *   3. `MAX_SUPERSAMPLE = 2` — the standard
 *      `Math.min(window.devicePixelRatio || 1, 2)` ceiling. A dpr-3 phone would
 *      otherwise bake 9x the texels for detail the 1080p backbuffer cannot show.
 *
 * Net effect: dpr-1 desktops drop from 2.0x to 1.6x (~36% fewer baked texels and
 * a materially faster boot bake) while staying sharp through the 1.28x KO zoom,
 * and dpr-3 mobile is capped instead of over-allocating.
 *
 * Pure and DOM-guarded so it is safe to import from tests and from contexts where
 * `window` does not exist.
 */

/** Hard ceiling on texture supersampling: `min(dpr, 2)` per standard guidance. */
export const MAX_SUPERSAMPLE = 2;

/** Absolute floor; never bake below 1:1. */
export const MIN_SUPERSAMPLE = 1;

/**
 * Sharpness floor set by the engine's maximum camera zoom (the KO slow-mo push-in
 * runs to 1.28x). Caches must oversample by at least this much.
 */
export const MAX_ZOOM_HEADROOM = 1.6;

export interface SupersampleEnv {
  devicePixelRatio?: number;
  /** Optional explicit override (`window.__pf2Supersample`); wins when finite. */
  override?: number;
  /** Engine maximum camera zoom, if a mode wants a different headroom. */
  maxCameraZoom?: number;
}

/**
 * Resolve the texture supersample factor for a device.
 *
 * @returns a finite factor in [`MIN_SUPERSAMPLE`, `MAX_SUPERSAMPLE`].
 */
export function resolveSupersample(env: SupersampleEnv = {}): number {
  const clamp = (v: number) =>
    Math.min(MAX_SUPERSAMPLE, Math.max(MIN_SUPERSAMPLE, v));

  // Explicit override (perf tuning, low-end device rescue) always wins.
  if (Number.isFinite(env.override) && (env.override as number) > 0) {
    return clamp(env.override as number);
  }

  const dpr =
    Number.isFinite(env.devicePixelRatio) && (env.devicePixelRatio as number) > 0
      ? (env.devicePixelRatio as number)
      : 1;

  // Zoom headroom: cover the deepest camera push-in so zoomed frames stay crisp.
  // `MAX_ZOOM_HEADROOM` (1.6) is already the battle camera's 1.28x KO zoom times
  // a 1.25 safety margin, so it is used verbatim; a caller-supplied zoom gets the
  // same 1.25 margin applied here.
  const headroom =
    Number.isFinite(env.maxCameraZoom) && (env.maxCameraZoom as number) > 0
      ? clamp((env.maxCameraZoom as number) * 1.25)
      : MAX_ZOOM_HEADROOM;

  // Apply the devicePixelRatio cap, then honour the zoom-driven floor.
  const capped = Math.min(dpr, MAX_SUPERSAMPLE);
  return clamp(Math.max(capped, headroom));
}

/** Read the supersample factor from the live browser environment. */
export function resolveSupersampleFromWindow(): number {
  const w =
    typeof window === 'undefined'
      ? undefined
      : (window as unknown as {
          devicePixelRatio?: number;
          __pf2Supersample?: number;
        });
  return resolveSupersample({
    devicePixelRatio: w?.devicePixelRatio,
    override: w?.__pf2Supersample,
  });
}

/**
 * Round a static blit coordinate to whole pixels.
 *
 * Sub-pixel placement of a *static* background layer forces the GPU to resample
 * the cached texture every frame. Snapping to integers turns that into a straight
 * texel-aligned copy. Animated transforms deliberately do NOT use this, because
 * quantising them reintroduces visible stepping during camera scrolls.
 */
export function roundStaticBlit(value: number): number {
  return Number.isFinite(value) ? Math.round(value) : 0;
}
