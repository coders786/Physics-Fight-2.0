/**
 * Pure camera-viewport maths for the off-screen opponent radar indicator
 * (the `TORUS 7.0m` edge arrow in the battle HUD).
 *
 * The bug this fixes
 * ------------------
 * The old test compared the opponent's *center point* against `camera.worldView`
 * shrunk by a flat 25 world-pixel margin. That is wrong in three ways:
 *
 *   1. It ignores the fighter's own body radius, so an opponent whose center has
 *      just slid off-screen but whose body is still ~half visible was treated as
 *      fully off-screen — the arrow then rendered *on top of a visible fighter*.
 *   2. The margin was in world units while the indicator badge is positioned in
 *      screen units, so at `zoom != 1` the two disagreed and arrows appeared for
 *      opponents who were plainly on screen (or vanished for ones who were not).
 *   3. Position was produced by clamping the projected point into a padded rect.
 *      For a diagonally off-screen target that parks the badge in a corner and
 *      breaks the correspondence between arrow angle and badge position.
 *
 * The fix does the visibility test in **world space against the fighter's actual
 * bounding radius**, and places the badge by intersecting the camera→target ray
 * with the on-screen safe rectangle, so the badge always sits exactly on the
 * edge band in the true direction of the target and can never land on top of a
 * visible body.
 *
 * Everything here is side-effect free and DOM-free so it runs under plain
 * Node/Vitest.
 */

export interface WorldRect {
  /** Left edge, world X. */
  x: number;
  /** Top edge, world Y. */
  y: number;
  width: number;
  height: number;
}

export interface ScreenSafeRect {
  /** Inset from the left edge of the screen, in screen px. */
  padLeft: number;
  /** Inset from the right edge of the screen, in screen px. */
  padRight: number;
  /** Inset from the top edge of the screen, in screen px. */
  padTop: number;
  /** Inset from the bottom edge of the screen, in screen px. */
  padBottom: number;
}

export interface OffscreenIndicatorInput {
  /** Target centre in world space. */
  targetX: number;
  targetY: number;
  /**
   * Target's visible half-extent in world space (fighter body radius, plus any
   * overhead name plate you want kept clear).
   */
  targetRadiusWorld: number;
  /** The camera's world view (`camera.worldView`) — already zoom-aware. */
  view: WorldRect;
  /** Camera zoom; used to project world offsets into screen space. */
  zoom: number;
  /** Viewport size in screen px (`scale.width` / `scale.height`). */
  screenWidth: number;
  screenHeight: number;
  /** Padding that keeps the badge clear of HUD furniture and screen edges. */
  safeRect: ScreenSafeRect;
  /**
   * Extra world-space slack around the view used for the visibility test. Any
   * target whose body overlaps the view inflated by this amount counts as
   * "on screen" and gets no arrow. Keeps arrows from flickering at the boundary.
   */
  edgeSlackWorld?: number;
}

export interface OffscreenIndicatorResult {
  /**
   * True when the target is at least partly visible inside the camera viewport.
   * When true, `screenX`/`screenY` are still the raw projected position, but the
   * caller MUST NOT render the indicator.
   */
  onScreen: boolean;
  /** Where the badge should be drawn, in screen px. */
  screenX: number;
  screenY: number;
  /** Direction from the viewport centre to the target, in radians (atan2). */
  angleRad: number;
  /** Straight-line world distance from the view centre to the target. */
  distanceWorld: number;
  /** Raw unclamped projection of the target into screen space. */
  projectedX: number;
  projectedY: number;
}

/**
 * True when a circle (`cx`, `cy`, `r`) overlaps a world rect inflated by `slack`.
 * Used for the "is this opponent actually visible?" decision.
 */
export function circleOverlapsRect(
  cx: number,
  cy: number,
  r: number,
  rect: WorldRect,
  slack = 0
): boolean {
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) return false;
  const safeR = Number.isFinite(r) && r > 0 ? r : 0;
  const left = rect.x - slack;
  const top = rect.y - slack;
  const right = rect.x + rect.width + slack;
  const bottom = rect.y + rect.height + slack;
  return cx + safeR >= left && cx - safeR <= right && cy + safeR >= top && cy - safeR <= bottom;
}

/**
 * Project a world point to screen px, given the camera world view, zoom and the
 * screen size. The view centre maps to the screen centre.
 */
export function worldToScreen(
  worldX: number,
  worldY: number,
  view: WorldRect,
  zoom: number,
  screenWidth: number,
  screenHeight: number
): { x: number; y: number } {
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const cx = view.x + view.width * 0.5;
  const cy = view.y + view.height * 0.5;
  return {
    x: screenWidth * 0.5 + (worldX - cx) * safeZoom,
    y: screenHeight * 0.5 + (worldY - cy) * safeZoom,
  };
}

/**
 * Walk from `origin` along `direction` until the ray leaves the rect, and return
 * that exit point clamped inside the rect. This anchors an edge badge exactly on
 * the boundary band in the target's true direction, preserving the angle↔position
 * correspondence that a naive clamp destroys.
 */
export function clampPointToRectEdge(
  originX: number,
  originY: number,
  directionX: number,
  directionY: number,
  rect: { left: number; top: number; right: number; bottom: number }
): { x: number; y: number } {
  const clamp = (v: number, lo: number, hi: number) =>
    v < lo ? lo : v > hi ? hi : v;

  // Degenerate direction (target dead on the view centre): fall back to clamping
  // the origin itself so we never divide by zero.
  const len = Math.hypot(directionX, directionY);
  if (!(len > 1e-6)) {
    return {
      x: clamp(originX, rect.left, rect.right),
      y: clamp(originY, rect.top, rect.bottom),
    };
  }

  const ux = directionX / len;
  const uy = directionY / len;

  // Smallest positive t at which the ray crosses any of the four rect edges.
  let t = Infinity;
  if (Math.abs(ux) > 1e-9) {
    const txLeft = (rect.left - originX) / ux;
    const txRight = (rect.right - originX) / ux;
    if (txLeft > 0) t = Math.min(t, txLeft);
    if (txRight > 0) t = Math.min(t, txRight);
  }
  if (Math.abs(uy) > 1e-9) {
    const tyTop = (rect.top - originY) / uy;
    const tyBottom = (rect.bottom - originY) / uy;
    if (tyTop > 0) t = Math.min(t, tyTop);
    if (tyBottom > 0) t = Math.min(t, tyBottom);
  }

  if (!Number.isFinite(t)) {
    // Origin is inside the rect and the ray never exits it numerically: clamp.
    return {
      x: clamp(originX, rect.left, rect.right),
      y: clamp(originY, rect.top, rect.bottom),
    };
  }

  return {
    x: clamp(originX + ux * t, rect.left, rect.right),
    y: clamp(originY + uy * t, rect.top, rect.bottom),
  };
}

/**
 * Full off-screen indicator solution: visibility decision plus badge placement.
 *
 * Contract the HUD relies on:
 *   - `onScreen === true`  ⇒ the caller MUST NOT draw the indicator. This is the
 *     invariant that stops `TORUS 7.0m` rendering on top of a visible TORUS.
 *   - `onScreen === false` ⇒ `screenX`/`screenY` are guaranteed to lie inside the
 *     safe rect, so the badge can never overlap the arena's playable centre.
 */
export function computeOffscreenIndicator(
  input: OffscreenIndicatorInput
): OffscreenIndicatorResult {
  const {
    targetX,
    targetY,
    targetRadiusWorld,
    view,
    zoom,
    screenWidth,
    screenHeight,
    safeRect,
  } = input;

  const slack = Number.isFinite(input.edgeSlackWorld ?? NaN)
    ? Math.max(0, input.edgeSlackWorld as number)
    : 0;

  const viewCx = view.x + view.width * 0.5;
  const viewCy = view.y + view.height * 0.5;

  // A non-finite target (a body removed mid-frame, a NaN knockback) must never
  // leak NaN into `setRotation` / `setPosition`, which would corrupt the badge
  // transform for the rest of the match. Fall back to the view centre so the
  // indicator degrades to a neutral, finite pose.
  const tx = Number.isFinite(targetX) ? targetX : viewCx;
  const ty = Number.isFinite(targetY) ? targetY : viewCy;

  const angleRad = Math.atan2(ty - viewCy, tx - viewCx);
  const distanceWorld = Math.hypot(tx - viewCx, ty - viewCy);

  const projected = worldToScreen(
    tx,
    ty,
    view,
    zoom,
    screenWidth,
    screenHeight
  );

  // Visibility is decided in world space against the target's real extent, so
  // camera zoom cannot desynchronise it from what the player actually sees.
  const onScreen = circleOverlapsRect(
    tx,
    ty,
    Number.isFinite(targetRadiusWorld) && targetRadiusWorld > 0
      ? targetRadiusWorld
      : 0,
    view,
    slack
  );

  const left = Math.min(safeRect.padLeft, screenWidth * 0.5);
  const right = Math.max(screenWidth - safeRect.padRight, screenWidth * 0.5);
  const top = Math.min(safeRect.padTop, screenHeight * 0.5);
  const bottom = Math.max(screenHeight - safeRect.padBottom, screenHeight * 0.5);

  const anchored = clampPointToRectEdge(
    screenWidth * 0.5,
    screenHeight * 0.5,
    Math.cos(angleRad),
    Math.sin(angleRad),
    { left, top, right, bottom }
  );

  return {
    onScreen,
    screenX: anchored.x,
    screenY: anchored.y,
    angleRad,
    distanceWorld,
    projectedX: projected.x,
    projectedY: projected.y,
  };
}

/**
 * Convert a world distance to the whole-metre readout used by the radar badge.
 * `pxPerMeter` matches the physics reference scale (42 px/m) and the result is
 * floored at 1 so the HUD never shows a distracting `0m`.
 */
export function formatRadarDistanceMeters(
  distanceWorldPx: number,
  pxPerMeter = 60
): number {
  if (!Number.isFinite(distanceWorldPx) || distanceWorldPx <= 0) return 1;
  const scale = Number.isFinite(pxPerMeter) && pxPerMeter > 0 ? pxPerMeter : 60;
  return Math.max(1, Math.round(distanceWorldPx / scale));
}
