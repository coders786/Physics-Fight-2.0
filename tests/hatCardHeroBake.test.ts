/**
 * Executes the hat shop card's hero bake in Node against a recording canvas.
 *
 * The shop builds one card per hat in a single loop, so a throw in any one bake empties
 * the grid from that hat onward -- which is exactly what shipped: with the ALL filter
 * the grid showed the one hat that bakes no texture (`none`) and nothing after it, and
 * with any tier filter it showed nothing at all, because the first card was already a
 * real bake. tsc cannot see canvas argument validity and the baker only ever ran inside
 * a browser, so this suite runs the exact bake path here, for every hat, against a stub
 * canvas that records calls and throws on the arguments a browser would reject.
 */
import { describe, expect, it, beforeEach } from 'vitest';

// Must precede any Phaser-dependent import: Phaser reads window at module init.
import './domStub';
import { HATS } from '../src/data/catalog';
import { bakeHatCardHero } from '../src/gfx/ProceduralTextures';

/* -------------------------------------------------------------------------- */
/*  A canvas stub that behaves like a browser's, including its throws          */
/* -------------------------------------------------------------------------- */

const COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\([\d.\s,%-]+\))$/;

function assertColor(c: unknown, where: string): void {
  if (typeof c !== 'string' || !COLOR_RE.test(c.trim())) {
    throw new SyntaxError(`Failed to execute 'addColorStop/fillStyle': ${String(c)} at ${where} is not a valid color`);
  }
}

function makeGradient() {
  return {
    addColorStop(offset: number, color: string) {
      if (!Number.isFinite(offset) || offset < 0 || offset > 1) {
        throw new RangeError(`addColorStop offset ${offset} out of [0,1]`);
      }
      assertColor(color, 'addColorStop');
    },
  };
}

function makeCtx(canvas: { width: number; height: number }) {
  const state: Record<string, unknown> = {};
  const ctx: Record<string, unknown> = {
    canvas,
    save() {},
    restore() {},
    scale() {},
    translate() {},
    rotate() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    arc(...a: number[]) {
      if (a[2] < 0) throw new Error('IndexSizeError: negative arc radius');
    },
    ellipse(...a: number[]) {
      if (a[2] < 0 || a[3] < 0) throw new Error('IndexSizeError: negative ellipse radius');
    },
    rect() {},
    roundRect() {},
    fill() {},
    stroke() {},
    clip() {},
    fillRect() {},
    strokeRect() {},
    clearRect() {},
    setLineDash() {},
    createLinearGradient(...a: number[]) {
      if (!a.every(Number.isFinite)) throw new TypeError('non-finite gradient point');
      return makeGradient();
    },
    createRadialGradient(...a: number[]) {
      if (!a.every(Number.isFinite)) throw new TypeError('non-finite gradient point');
      if (a[2] < 0 || a[5] < 0) throw new Error('IndexSizeError: negative gradient radius');
      return makeGradient();
    },
    drawImage(...a: unknown[]) {
      // Chrome rejects any first argument that is not a CanvasImageSource. Without
      // this check the stub silently swallowed `drawImage(undefined)` — which is
      // exactly what threw in the real browser and emptied the hat grid.
      const src = a[0] as { width?: unknown; height?: unknown } | null;
      if (
        !src ||
        typeof src !== 'object' ||
        typeof src.width !== 'number' ||
        typeof src.height !== 'number'
      ) {
        throw new TypeError(
          `drawImage source is not a CanvasImageSource (got ${String(src)})`
        );
      }
      for (const v of a.slice(1)) {
        if (typeof v === 'number' && !Number.isFinite(v)) {
          throw new TypeError(`drawImage got non-finite coordinate ${v}`);
        }
      }
    },
    getImageData(_x: number, _y: number, w: number, h: number) {
      // A synthetic ink blob: an off-centre crown so the framing maths has to work.
      const data = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const inside = x > w * 0.2 && x < w * 0.8 && y > h * 0.25 && y < h * 0.8;
          const i = (y * w + x) * 4;
          data[i] = 200;
          data[i + 1] = 120;
          data[i + 2] = 40;
          data[i + 3] = inside ? 255 : 0;
        }
      }
      return { data, width: w, height: h };
    },
  };
  for (const prop of ['fillStyle', 'strokeStyle']) {
    Object.defineProperty(ctx, prop, {
      get: () => state[prop],
      set: (v) => {
        if (typeof v === 'string') assertColor(v, prop);
        state[prop] = v;
      },
    });
  }
  for (const prop of ['globalAlpha', 'lineWidth']) {
    Object.defineProperty(ctx, prop, {
      get: () => state[prop] ?? 1,
      set: (v) => {
        if (!Number.isFinite(v)) throw new TypeError(`${prop} non-finite`);
        state[prop] = v;
      },
    });
  }
  for (const prop of ['globalCompositeOperation', 'imageSmoothingEnabled', 'imageSmoothingQuality', 'lineJoin', 'lineCap']) {
    ctx[prop] = 'source-over';
  }
  return ctx as unknown as CanvasRenderingContext2D;
}

function makeCanvas(w: number, h: number) {
  const canvas = { width: w, height: h } as HTMLCanvasElement & { width: number; height: number };
  let ctx: CanvasRenderingContext2D | null = null;
  (canvas as unknown as { getContext: (k: string) => CanvasRenderingContext2D }).getContext = () => {
    if (!ctx) ctx = makeCtx(canvas);
    return ctx;
  };
  return canvas;
}

function makeScene() {
  const hatCanvas = makeCanvas(168, 112);
  return {
    textures: {
      get: () => ({ getSourceImage: () => hatCanvas }),
      exists: () => false,
    },
  } as unknown as Phaser.Scene;
}

beforeEach(() => {
  // makeScratchCanvas reaches for document.createElement; give it the stub.
  (globalThis as Record<string, unknown>).document = {
    createElement: (tag: string) => {
      if (tag !== 'canvas') throw new Error(`unexpected createElement(${tag})`);
      return makeCanvas(2, 2);
    },
  };
});

describe('the shop card hero bake', () => {
  it('runs for every hat in the catalog without throwing', () => {
    // This is the regression the empty grid shipped as: any throw here aborts the
    // card loop and empties the shop from that hat onward.
    const scene = makeScene();
    for (const hat of HATS) {
      const card = makeCanvas(340, 368);
      const ctx = makeCtx(card);
      expect(
        () => bakeHatCardHero(ctx, scene, hat.id === 'none' ? null : `hat_px_${hat.id}_square`),
        `bake for ${hat.id}`
      ).not.toThrow();
    }
  });

  it('runs when the texture source is missing or empty', () => {
    const scene = {
      textures: { get: () => ({ getSourceImage: () => null }) },
    } as unknown as Phaser.Scene;
    const ctx = makeCtx(makeCanvas(340, 368));
    expect(() => bakeHatCardHero(ctx, scene, 'hat_px_crown_square')).not.toThrow();
  });

  it('runs when getImageData is unavailable (unreadable source)', () => {
    const broken = { width: 168, height: 112, getContext: () => null } as unknown as HTMLCanvasElement;
    const scene = {
      textures: { get: () => ({ getSourceImage: () => broken }) },
    } as unknown as Phaser.Scene;
    const ctx = makeCtx(makeCanvas(340, 368));
    expect(() => bakeHatCardHero(ctx, scene, 'hat_px_crown_square')).not.toThrow();
  });
});
