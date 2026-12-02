import { describe, expect, it } from 'vitest';
import {
  MAX_SUPERSAMPLE,
  MAX_ZOOM_HEADROOM,
  MIN_SUPERSAMPLE,
  resolveSupersample,
  roundStaticBlit,
} from '../src/gfx/DisplayScale';

describe('devicePixelRatio cap for baked texture supersampling', () => {
  it('never exceeds the 2x ceiling', () => {
    for (const dpr of [1, 1.5, 2, 2.5, 3, 3.5, 4, 8]) {
      expect(resolveSupersample({ devicePixelRatio: dpr })).toBeLessThanOrEqual(
        MAX_SUPERSAMPLE
      );
    }
  });

  it('never drops below the 1x floor', () => {
    for (const dpr of [0, 0.25, 0.5, 1]) {
      expect(resolveSupersample({ devicePixelRatio: dpr })).toBeGreaterThanOrEqual(
        MIN_SUPERSAMPLE
      );
    }
  });

  it('caps a dpr-3 phone at 2x instead of baking 9x the texels', () => {
    expect(resolveSupersample({ devicePixelRatio: 3 })).toBe(2);
    expect(resolveSupersample({ devicePixelRatio: 4 })).toBe(2);
  });

  it('keeps a dpr-2 retina display at the full 2x', () => {
    expect(resolveSupersample({ devicePixelRatio: 2 })).toBe(2);
  });

  it('honours the camera-zoom headroom floor on a dpr-1 desktop', () => {
    // The battle camera pushes in to 1.28x for the KO slow-mo zoom, so a dpr-1
    // panel still needs overscan or the zoomed frame goes soft.
    const ss = resolveSupersample({ devicePixelRatio: 1 });
    expect(ss).toBe(MAX_ZOOM_HEADROOM);
    expect(ss).toBeGreaterThan(1.28);
  });

  it('derives the headroom from a caller-supplied max zoom', () => {
    expect(resolveSupersample({ devicePixelRatio: 1, maxCameraZoom: 1 })).toBe(1.25);
    expect(resolveSupersample({ devicePixelRatio: 1, maxCameraZoom: 4 })).toBe(
      MAX_SUPERSAMPLE
    );
    expect(resolveSupersample({ devicePixelRatio: 1, maxCameraZoom: 0.4 })).toBe(
      MIN_SUPERSAMPLE
    );
  });

  it('treats a missing or degenerate dpr as 1', () => {
    expect(resolveSupersample({})).toBe(MAX_ZOOM_HEADROOM);
    expect(resolveSupersample({ devicePixelRatio: NaN })).toBe(MAX_ZOOM_HEADROOM);
    expect(resolveSupersample({ devicePixelRatio: 0 })).toBe(MAX_ZOOM_HEADROOM);
    expect(resolveSupersample({ devicePixelRatio: -2 })).toBe(MAX_ZOOM_HEADROOM);
  });

  it('lets an explicit override win, still inside the safe band', () => {
    expect(resolveSupersample({ devicePixelRatio: 2, override: 1 })).toBe(1);
    expect(resolveSupersample({ devicePixelRatio: 1, override: 1.75 })).toBe(1.75);
    expect(resolveSupersample({ devicePixelRatio: 1, override: 8 })).toBe(MAX_SUPERSAMPLE);
    expect(resolveSupersample({ devicePixelRatio: 3, override: 0.1 })).toBe(MIN_SUPERSAMPLE);
    expect(resolveSupersample({ devicePixelRatio: 3, override: NaN })).toBe(2);
  });

  it('always returns a finite, positive factor', () => {
    for (const dpr of [NaN, Infinity, -Infinity, 0, 1, 2, 3, 100]) {
      const ss = resolveSupersample({ devicePixelRatio: dpr });
      expect(Number.isFinite(ss)).toBe(true);
      expect(ss).toBeGreaterThan(0);
    }
  });
});

describe('roundStaticBlit', () => {
  it('snaps static blit coordinates to whole pixels', () => {
    expect(roundStaticBlit(10.4)).toBe(10);
    expect(roundStaticBlit(10.5)).toBe(11);
    expect(roundStaticBlit(-10.4)).toBe(-10);
    expect(roundStaticBlit(0)).toBe(0);
  });

  it('is NaN-safe', () => {
    expect(roundStaticBlit(NaN)).toBe(0);
    expect(roundStaticBlit(Infinity)).toBe(0);
  });
});
