/**
 * Runs every hat baker against a canvas that rejects the arguments a browser rejects.
 *
 * A browser canvas throws on an unparseable `addColorStop` colour, a stop offset outside
 * [0,1], a negative ellipse/arc/gradient radius and non-finite gradient points -- and on
 * nothing else the bakers do. tsc cannot see any of that, and before this suite existed
 * the bakers only ever ran inside a browser, which is how a bad argument in one hat's art
 * shipped as an empty shop grid: `getHatTexture` for that hat throws, the shop's card
 * loop dies at that card, and every hat after it never renders.
 *
 * So this is the guard: all 30 baked-or-switch hats, on all 21 silhouettes, through both
 * baker entry points, against a strict context.
 */
import { describe, expect, it } from 'vitest';

// Must precede any Phaser-dependent import: Phaser reads window at module init.
import './domStub';
import { HATS } from '../src/data/catalog';
import { drawBakedHatArt } from '../src/gfx/ProceduralTextures';
import { drawHyperStylizedHat } from '../src/gfx/HyperStylizedCosmetics';
import { SHAPE_CROWN_GEOMETRY } from '../src/gfx/HatGeometryEngine';
import type { ShapeId } from '../src/types';

type AnyShape = ShapeId | 'boss_octa';
const ALL_SHAPES = Object.keys(SHAPE_CROWN_GEOMETRY) as AnyShape[];

const COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\([\d.\s,%-]+\))$/;
const finite = (...v: number[]) => v.every(Number.isFinite);

function strictCtx() {
  const calls: string[] = [];
  const depthBox = { value: 0 };
  const grad = (kind: string, args: number[]) => {
    if (!finite(...args)) throw new TypeError(`${kind} got non-finite point ${args.join(',')}`);
    if (kind === 'createRadialGradient' && (args[2] < 0 || args[5] < 0)) {
      throw new RangeError(`createRadialGradient negative radius: ${args.join(',')}`);
    }
    return {
      addColorStop(offset: number, color: string) {
        if (!Number.isFinite(offset) || offset < 0 || offset > 1) {
          throw new RangeError(`addColorStop offset ${offset} outside [0,1]`);
        }
        if (typeof color !== 'string' || !COLOR_RE.test(color.trim())) {
          throw new SyntaxError(`addColorStop: '${color}' is not a parseable colour`);
        }
        calls.push('stop');
      },
    };
  };
  const state: Record<string, unknown> = {};
  const ctx: Record<string, unknown> = {
    save() {
      depthBox.value += 1;
    },
    restore() {
      depthBox.value -= 1;
      if (depthBox.value < 0) throw new Error('restore() with an empty save stack');
    },
    scale(...a: number[]) {
      if (!finite(...a)) throw new TypeError(`scale non-finite ${a}`);
    },
    translate(...a: number[]) {
      if (!finite(...a)) throw new TypeError(`translate non-finite ${a}`);
    },
    rotate(...a: number[]) {
      if (!finite(...a)) throw new TypeError(`rotate non-finite ${a}`);
    },
    beginPath() {},
    closePath() {},
    moveTo(...a: number[]) {
      if (!finite(...a)) throw new TypeError(`moveTo non-finite ${a}`);
    },
    lineTo(...a: number[]) {
      if (!finite(...a)) throw new TypeError(`lineTo non-finite ${a}`);
    },
    quadraticCurveTo(...a: number[]) {
      if (!finite(...a)) throw new TypeError(`quadraticCurveTo non-finite ${a}`);
    },
    bezierCurveTo(...a: number[]) {
      if (!finite(...a)) throw new TypeError(`bezierCurveTo non-finite ${a}`);
    },
    // The trailing `anticlockwise` flag is a boolean, so only the numeric args are
    // checked -- validating it as a number would flag every correct call.
    arc(...a: unknown[]) {
      const n = a.filter((v): v is number => typeof v === 'number');
      if (!finite(...n)) throw new TypeError(`arc non-finite ${a}`);
      if ((n[2] as number) < 0) throw new RangeError(`arc negative radius ${n[2]}`);
    },
    ellipse(...a: unknown[]) {
      const n = a.filter((v): v is number => typeof v === 'number');
      if (!finite(...n)) throw new TypeError(`ellipse non-finite ${a}`);
      if ((n[2] as number) < 0 || (n[3] as number) < 0) {
        throw new RangeError(`ellipse negative radius ${n[2]},${n[3]}`);
      }
    },
    rect(...a: number[]) {
      if (!finite(...a)) throw new TypeError(`rect non-finite ${a}`);
    },
    roundRect(...a: number[]) {
      for (const v of a.slice(1)) {
        if (typeof v === 'number' && !Number.isFinite(v)) throw new TypeError('roundRect non-finite');
      }
    },
    fill() {},
    stroke() {},
    clip() {},
    fillRect(...a: number[]) {
      if (!finite(...a)) throw new TypeError(`fillRect non-finite ${a}`);
    },
    strokeRect(...a: number[]) {
      if (!finite(...a)) throw new TypeError(`strokeRect non-finite ${a}`);
    },
    clearRect() {},
    setLineDash() {},
    createLinearGradient: (...a: number[]) => grad('createLinearGradient', a),
    createRadialGradient: (...a: number[]) => grad('createRadialGradient', a),
    drawImage(...a: unknown[]) {
      for (const v of a.slice(1)) {
        if (typeof v === 'number' && !Number.isFinite(v)) throw new TypeError('drawImage non-finite');
      }
    },
    fillText(...a: unknown[]) {
      for (const v of a.slice(1)) {
        if (typeof v === 'number' && !Number.isFinite(v)) throw new TypeError('fillText non-finite');
      }
    },
    measureText: () => ({ width: 8 }),
  };
  for (const prop of ['fillStyle', 'strokeStyle']) {
    Object.defineProperty(ctx, prop, {
      get: () => state[prop],
      set: (v) => {
        if (typeof v === 'string' && !COLOR_RE.test(v.trim())) {
          throw new SyntaxError(`${prop}: '${v}' is not a parseable colour`);
        }
        state[prop] = v;
      },
    });
  }
  for (const prop of ['globalAlpha', 'lineWidth']) {
    Object.defineProperty(ctx, prop, {
      get: () => (state[prop] as number) ?? 1,
      set: (v) => {
        if (!Number.isFinite(v)) throw new TypeError(`${prop} non-finite`);
        if (prop === 'globalAlpha' && ((v as number) < 0 || (v as number) > 1)) {
          throw new RangeError(`globalAlpha ${v} outside [0,1]`);
        }
        state[prop] = v;
      },
    });
  }
  for (const prop of ['globalCompositeOperation', 'imageSmoothingEnabled', 'imageSmoothingQuality', 'lineJoin', 'lineCap', 'font', 'textAlign', 'textBaseline']) {
    ctx[prop] = 'source-over';
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, depth: depthBox };
}

describe('hat bakers emit only browser-valid canvas arguments', () => {
  it('bakes all 30 hats on all 21 silhouettes through drawBakedHatArt', () => {
    let baked = 0;
    for (const hat of HATS) {
      for (const shape of ALL_SHAPES) {
        const { ctx } = strictCtx();
        expect(
          () => drawBakedHatArt(ctx, hat.id, shape, 84),
          `drawBakedHatArt(${hat.id}, ${shape})`
        ).not.toThrow();
        baked++;
      }
    }
    expect(baked).toBe(HATS.length * ALL_SHAPES.length);
  });

  it('draws all 30 hats on all 21 silhouettes through drawHyperStylizedHat', () => {
    let drawn = 0;
    for (const hat of HATS) {
      for (const shape of ALL_SHAPES) {
        const { ctx } = strictCtx();
        expect(
          () => drawHyperStylizedHat(ctx, hat.id, 42, 40, () => undefined, shape),
          `drawHyperStylizedHat(${hat.id}, ${shape})`
        ).not.toThrow();
        drawn++;
      }
    }
    expect(drawn).toBe(HATS.length * ALL_SHAPES.length);
  });

  it('balances save and restore on every bake, so no clip leaks between hats', () => {
    // An unbalanced restore leaves the crown clip on the stack; the next hat then draws
    // inside it and the shading pass composites inside a stale clip. Four hats shipped
    // that way once, and no test could see it because nothing ran the baker in Node.
    const leaking: string[] = [];
    for (const hat of HATS) {
      const a = strictCtx();
      drawBakedHatArt(a.ctx, hat.id, 'square', 84);
      if (a.depth.value !== 0) leaking.push(`baked:${hat.id}=${a.depth.value}`);
      const b = strictCtx();
      drawHyperStylizedHat(b.ctx, hat.id, 42, 40, () => undefined, 'square');
      if (b.depth.value !== 0) leaking.push(`switch:${hat.id}=${b.depth.value}`);
    }
    expect(leaking, `unbalanced save/restore: ${leaking.join(', ')}`).toEqual([]);
  });
});
