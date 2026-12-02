/**
 * The hat ART bake (drawBakedHatArt via getHatTexture) never ran under the strict
 * canvas stub: the hero-card suite only exercised bakeHatCardHero, which blits an
 * already-baked hat. In the browser the shop grid died inside the art bake for
 * every real hat (a native drawImage rejected its source), while Node stayed
 * green because nothing here drew a single hat pixel.
 *
 * This suite bakes every hat's art through the real entry point with the strict
 * context that rejects non-finite coordinates and non-CanvasImageSource blits,
 * mirroring Chrome, so an invalid blit fails in CI instead of emptying the shop.
 */
import './domStub';
import { describe, expect, it } from 'vitest';
import { HATS } from '../src/data/catalog';
import { getHatTexture } from '../src/gfx/ProceduralTextures';

type Ctx2D = CanvasRenderingContext2D & { __strict?: boolean };

function makeGradient(): CanvasGradient {
  return { addColorStop() {} } as unknown as CanvasGradient;
}

function makeStrictCtx(canvas: { width: number; height: number }): Ctx2D {
  const ctx = {
    canvas,
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    setTransform() {},
    clearRect() {},
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    arcTo() {},
    ellipse() {},
    rect() {},
    roundRect() {},
    fill() {},
    stroke() {},
    clip() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    setLineDash() {},
    fillText() {},
    strokeText() {},
    measureText: () => ({ width: 10 }),
    createLinearGradient(...a: number[]) {
      if (!a.every(Number.isFinite)) throw new TypeError('non-finite gradient point');
      return makeGradient();
    },
    createRadialGradient(...a: number[]) {
      if (!a.every(Number.isFinite)) throw new TypeError('non-finite gradient point');
      if (a[2] < 0 || a[5] < 0) throw new Error('IndexSizeError: negative gradient radius');
      return makeGradient();
    },
    createPattern: () => null,
    drawImage(...a: unknown[]) {
      const src = a[0] as { width?: unknown; height?: unknown } | null;
      if (
        !src ||
        typeof src !== 'object' ||
        typeof src.width !== 'number' ||
        typeof src.height !== 'number'
      ) {
        throw new TypeError(
          `Failed to execute 'drawImage': The provided value is not of type 'CanvasImageSource' (got ${typeof src}: ${String(src)})`
        );
      }
      for (const v of a.slice(1)) {
        if (typeof v === 'number' && !Number.isFinite(v)) {
          throw new TypeError(`drawImage got non-finite coordinate ${v}`);
        }
      }
    },
    getImageData(_x: number, _y: number, w: number, h: number) {
      return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
    },
    putImageData() {},
  } as unknown as Ctx2D;
  return ctx;
}

interface StubCanvas {
  width: number;
  height: number;
  getContext: (kind: string) => Ctx2D | null;
}

function makeCanvas(w: number, h: number): StubCanvas {
  const canvas: StubCanvas = { width: w, height: h, getContext: () => null };
  let ctx: Ctx2D | null = null;
  canvas.getContext = () => {
    if (!ctx) ctx = makeStrictCtx(canvas);
    return ctx;
  };
  return canvas;
}

/** A textures manager that behaves like Phaser's: unknown keys are absent. */
function makeScene() {
  const store = new Map<string, StubCanvas>();
  return {
    game: { renderer: { type: 1 } },
    textures: {
      exists: (key: string) => store.has(key),
      get: (key: string) => {
        const canvas = store.get(key);
        if (!canvas) return undefined;
        return { getSourceImage: () => canvas, get: () => ({ width: canvas.width, height: canvas.height }) };
      },
      createCanvas: (key: string, w: number, h: number) => {
        const canvas = makeCanvas(w, h);
        store.set(key, canvas);
        return {
          getContext: () => canvas.getContext('2d'),
          refresh() {},
          setFilter() {},
          getSourceImage: () => canvas,
        };
      },
      addCanvas: (key: string, canvas: StubCanvas) => {
        store.set(key, canvas);
        return { setFilter() {}, getSourceImage: () => canvas, source: [{}] };
      },
    },
  } as unknown as Phaser.Scene;
}

describe('hat art bake (the path that emptied the shop in the browser)', () => {
  it('bakes every hat in the catalog without an invalid blit', () => {
    const scene = makeScene();
    for (const hat of HATS) {
      if (hat.id === 'none') continue;
      expect(() => getHatTexture(scene, hat.id, 'square'), `art bake for ${hat.id}`).not.toThrow();
    }
  });

  it('bakes every hat on a second shape without an invalid blit', () => {
    const scene = makeScene();
    for (const hat of HATS) {
      if (hat.id === 'none') continue;
      expect(() => getHatTexture(scene, hat.id, 'octagon'), `art bake for ${hat.id}/octagon`).not.toThrow();
    }
  });
});
