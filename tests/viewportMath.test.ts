import { describe, expect, it } from 'vitest';
import {
  circleOverlapsRect,
  clampPointToRectEdge,
  computeOffscreenIndicator,
  formatRadarDistanceMeters,
  worldToScreen,
} from '../src/systems/ViewportMath';

const SCREEN_W = 1280;
const SCREEN_H = 720;
const CENTRE_X = 1640;
const CENTRE_Y = 860;

/** Build a zoom-aware camera world view centred on a fixed world point. */
const viewForZoom = (zoom: number) => {
  const w = SCREEN_W / zoom;
  const h = SCREEN_H / zoom;
  return { x: CENTRE_X - w / 2, y: CENTRE_Y - h / 2, width: w, height: h };
};

const baseInput = {
  view: viewForZoom(1),
  zoom: 1,
  screenWidth: SCREEN_W,
  screenHeight: SCREEN_H,
  safeRect: { padLeft: 54, padRight: 54, padTop: 118, padBottom: 64 },
};

describe('circleOverlapsRect', () => {
  const rect = { x: 100, y: 100, width: 200, height: 100 };

  it('detects a circle fully inside', () => {
    expect(circleOverlapsRect(200, 150, 10, rect)).toBe(true);
  });

  it('detects a circle whose centre is outside but whose body overlaps', () => {
    // Centre 5px left of the rect, radius 32 => 27px of body is still visible.
    expect(circleOverlapsRect(95, 150, 32, rect)).toBe(true);
  });

  it('rejects a circle that is fully clear of the rect', () => {
    expect(circleOverlapsRect(50, 150, 32, rect)).toBe(false);
  });

  it('honours the slack parameter', () => {
    expect(circleOverlapsRect(50, 150, 32, rect, 0)).toBe(false);
    expect(circleOverlapsRect(50, 150, 32, rect, 20)).toBe(true);
  });

  it('is NaN-safe', () => {
    expect(circleOverlapsRect(NaN, 150, 32, rect)).toBe(false);
    expect(circleOverlapsRect(200, NaN, 32, rect)).toBe(false);
  });
});

describe('worldToScreen', () => {
  it('maps the view centre to the screen centre', () => {
    const p = worldToScreen(CENTRE_X, CENTRE_Y, viewForZoom(1), 1, SCREEN_W, SCREEN_H);
    expect(p.x).toBeCloseTo(SCREEN_W / 2, 9);
    expect(p.y).toBeCloseTo(SCREEN_H / 2, 9);
  });

  it('scales offsets by zoom', () => {
    const z1 = worldToScreen(CENTRE_X + 100, CENTRE_Y, viewForZoom(1), 1, SCREEN_W, SCREEN_H);
    const z2 = worldToScreen(CENTRE_X + 100, CENTRE_Y, viewForZoom(2), 2, SCREEN_W, SCREEN_H);
    expect(z1.x - SCREEN_W / 2).toBeCloseTo(100, 9);
    expect(z2.x - SCREEN_W / 2).toBeCloseTo(200, 9);
  });

  it('falls back to zoom 1 for degenerate zoom values', () => {
    const p = worldToScreen(CENTRE_X + 100, CENTRE_Y, viewForZoom(1), 0, SCREEN_W, SCREEN_H);
    expect(p.x - SCREEN_W / 2).toBeCloseTo(100, 9);
  });
});

describe('clampPointToRectEdge', () => {
  const rect = { left: 54, top: 118, right: 1226, bottom: 656 };

  it('anchors a rightward ray on the right edge', () => {
    const p = clampPointToRectEdge(640, 360, 1, 0, rect);
    expect(p.x).toBeCloseTo(1226, 9);
    expect(p.y).toBeCloseTo(360, 9);
  });

  it('anchors a leftward ray on the left edge', () => {
    const p = clampPointToRectEdge(640, 360, -1, 0, rect);
    expect(p.x).toBeCloseTo(54, 9);
  });

  it('anchors an upward ray on the top edge', () => {
    const p = clampPointToRectEdge(640, 360, 0, -1, rect);
    expect(p.y).toBeCloseTo(118, 9);
  });

  it('anchors a downward ray on the bottom edge', () => {
    const p = clampPointToRectEdge(640, 360, 0, 1, rect);
    expect(p.y).toBeCloseTo(656, 9);
  });

  it('anchors a diagonal ray on the edge it actually exits through', () => {
    const p = clampPointToRectEdge(640, 360, 1, 1, rect);
    // Down-right from centre hits the bottom edge first in this rect.
    expect(p.y).toBeCloseTo(656, 9);
    expect(p.x).toBeGreaterThan(54);
    expect(p.x).toBeLessThan(1226);
  });

  it('never returns a point outside the rect for any direction', () => {
    for (let deg = 0; deg < 360; deg += 5) {
      const rad = (deg * Math.PI) / 180;
      const p = clampPointToRectEdge(640, 360, Math.cos(rad), Math.sin(rad), rect);
      expect(p.x).toBeGreaterThanOrEqual(rect.left - 1e-9);
      expect(p.x).toBeLessThanOrEqual(rect.right + 1e-9);
      expect(p.y).toBeGreaterThanOrEqual(rect.top - 1e-9);
      expect(p.y).toBeLessThanOrEqual(rect.bottom + 1e-9);
    }
  });

  it('handles a zero direction without dividing by zero', () => {
    const p = clampPointToRectEdge(640, 360, 0, 0, rect);
    expect(Number.isFinite(p.x)).toBe(true);
    expect(Number.isFinite(p.y)).toBe(true);
  });
});

describe('off-screen indicator visibility (the TORUS 7.0m regression)', () => {
  it('suppresses the indicator for an opponent centred on screen', () => {
    const r = computeOffscreenIndicator({
      ...baseInput,
      targetX: CENTRE_X,
      targetY: CENTRE_Y,
      targetRadiusWorld: 32,
    });
    expect(r.onScreen).toBe(true);
  });

  it('suppresses the indicator when the body still overlaps the viewport, even though the centre is outside', () => {
    const view = viewForZoom(1);
    // Centre 10px past the left edge with a 32px body => 22px plainly visible.
    const targetX = view.x - 10;
    const r = computeOffscreenIndicator({
      ...baseInput,
      view,
      targetX,
      targetY: CENTRE_Y,
      targetRadiusWorld: 32,
    });
    expect(r.onScreen).toBe(true);

    // The OLD rule tested the centre point against the world view shrunk by a
    // flat 25px margin. It classified this fighter as off-screen and therefore
    // drew `TORUS 7.0m` straight on top of a visible TORUS.
    const oldRuleSaidInView =
      targetX >= view.x + 25 &&
      targetX <= view.x + view.width - 25 &&
      CENTRE_Y >= view.y + 25 &&
      CENTRE_Y <= view.y + view.height - 25;
    expect(oldRuleSaidInView).toBe(false);
  });

  it('shows the indicator only once the body has fully cleared the viewport', () => {
    const view = viewForZoom(1);
    const r = computeOffscreenIndicator({
      ...baseInput,
      view,
      targetX: view.x - 40,
      targetY: CENTRE_Y,
      targetRadiusWorld: 32,
    });
    expect(r.onScreen).toBe(false);
  });

  it('accounts for giant-overdrive scale via the target radius', () => {
    const view = viewForZoom(1);
    // 40px outside the left edge.
    const justOutside = view.x - 40;
    // A 32px-radius fighter there has fully cleared the view...
    expect(
      computeOffscreenIndicator({
        ...baseInput,
        view,
        targetX: justOutside,
        targetY: CENTRE_Y,
        targetRadiusWorld: 32,
      }).onScreen
    ).toBe(false);
    // ...but the same centre with a 2x giant-overdrive body still overlaps it.
    expect(
      computeOffscreenIndicator({
        ...baseInput,
        view,
        targetX: justOutside,
        targetY: CENTRE_Y,
        targetRadiusWorld: 64,
      }).onScreen
    ).toBe(true);
  });

  it('tracks zoom correctly, because the test is in world space against worldView', () => {
    const targetX = CENTRE_X + 700;
    const zoomedOut = computeOffscreenIndicator({
      ...baseInput,
      view: viewForZoom(0.5),
      zoom: 0.5,
      targetX,
      targetY: CENTRE_Y,
      targetRadiusWorld: 32,
    });
    const zoomedIn = computeOffscreenIndicator({
      ...baseInput,
      view: viewForZoom(2),
      zoom: 2,
      targetX,
      targetY: CENTRE_Y,
      targetRadiusWorld: 32,
    });
    // At 0.5x the world view is 2560px wide, so 700px off centre is visible.
    expect(zoomedOut.onScreen).toBe(true);
    // At 2x the world view is only 640px wide, so the same fighter is off-screen.
    expect(zoomedIn.onScreen).toBe(false);
  });

  it('never places the badge on top of a visible opponent in any direction', () => {
    for (let deg = 0; deg < 360; deg += 10) {
      const rad = (deg * Math.PI) / 180;
      for (const dist of [40, 200, 900, 5000]) {
        const targetX = CENTRE_X + Math.cos(rad) * dist;
        const targetY = CENTRE_Y + Math.sin(rad) * dist;
        const r = computeOffscreenIndicator({
          ...baseInput,
          targetX,
          targetY,
          targetRadiusWorld: 32,
        });
        if (r.onScreen) continue;

        // If the badge were drawn at the target's own projected screen position
        // it would overlap the opponent. Assert the anchored position differs
        // whenever the projection lands inside the screen.
        const projectionInside =
          r.projectedX > 0 &&
          r.projectedX < SCREEN_W &&
          r.projectedY > 0 &&
          r.projectedY < SCREEN_H;
        if (projectionInside) {
          const moved =
            Math.abs(r.screenX - r.projectedX) > 1 ||
            Math.abs(r.screenY - r.projectedY) > 1;
          expect(moved, `badge sat on the fighter at ${deg}deg/${dist}px`).toBe(true);
        }
      }
    }
  });
});

describe('off-screen indicator placement', () => {
  const offscreenTargets: [string, number, number][] = [
    ['far left', CENTRE_X - 3000, CENTRE_Y],
    ['far right', CENTRE_X + 3000, CENTRE_Y],
    ['far above', CENTRE_X, CENTRE_Y - 3000],
    ['far below', CENTRE_X, CENTRE_Y + 3000],
    ['diagonal', CENTRE_X + 3000, CENTRE_Y - 3000],
  ];

  it.each(offscreenTargets)(
    'keeps the %s badge inside the safe rect',
    (_label, tx, ty) => {
      const r = computeOffscreenIndicator({
        ...baseInput,
        targetX: tx,
        targetY: ty,
        targetRadiusWorld: 32,
      });
      expect(r.onScreen).toBe(false);
      expect(r.screenX).toBeGreaterThanOrEqual(54 - 1e-9);
      expect(r.screenX).toBeLessThanOrEqual(SCREEN_W - 54 + 1e-9);
      expect(r.screenY).toBeGreaterThanOrEqual(118 - 1e-9);
      expect(r.screenY).toBeLessThanOrEqual(SCREEN_H - 64 + 1e-9);
    }
  );

  it('points the arrow in the true direction of the target', () => {
    const right = computeOffscreenIndicator({
      ...baseInput,
      targetX: CENTRE_X + 3000,
      targetY: CENTRE_Y,
      targetRadiusWorld: 32,
    });
    expect(right.angleRad).toBeCloseTo(0, 9);
    expect(right.screenX).toBeCloseTo(SCREEN_W - 54, 9);

    const below = computeOffscreenIndicator({
      ...baseInput,
      targetX: CENTRE_X,
      targetY: CENTRE_Y + 3000,
      targetRadiusWorld: 32,
    });
    expect(below.angleRad).toBeCloseTo(Math.PI / 2, 9);
    expect(below.screenY).toBeCloseTo(SCREEN_H - 64, 9);
  });

  it('respects a larger bottom inset when touch controls are shown', () => {
    const withTouch = {
      ...baseInput,
      safeRect: { padLeft: 54, padRight: 54, padTop: 118, padBottom: 235 },
    };
    const r = computeOffscreenIndicator({
      ...withTouch,
      targetX: CENTRE_X,
      targetY: CENTRE_Y + 3000,
      targetRadiusWorld: 32,
    });
    expect(r.screenY).toBeCloseTo(SCREEN_H - 235, 9);
  });

  it('is NaN-safe for degenerate targets', () => {
    const r = computeOffscreenIndicator({
      ...baseInput,
      targetX: NaN,
      targetY: NaN,
      targetRadiusWorld: NaN,
    });
    expect(Number.isFinite(r.screenX)).toBe(true);
    expect(Number.isFinite(r.screenY)).toBe(true);
    expect(Number.isFinite(r.angleRad)).toBe(true);
  });
});

describe('formatRadarDistanceMeters', () => {
  it('converts world pixels to whole metres', () => {
    expect(formatRadarDistanceMeters(420, 60)).toBe(7);
    expect(formatRadarDistanceMeters(60, 60)).toBe(1);
  });

  it('never reports 0m', () => {
    expect(formatRadarDistanceMeters(0, 60)).toBe(1);
    expect(formatRadarDistanceMeters(-50, 60)).toBe(1);
    expect(formatRadarDistanceMeters(5, 60)).toBe(1);
  });

  it('falls back to the 60px/metre default for a degenerate scale', () => {
    expect(formatRadarDistanceMeters(100, 0)).toBe(2);
    expect(formatRadarDistanceMeters(100, NaN)).toBe(2);
  });
});
