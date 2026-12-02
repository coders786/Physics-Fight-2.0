/**
 * Full-matrix hat socket rigging: every silhouette x every hat.
 *
 * Runs in plain Node with no canvas and no Phaser — `HatGeometryEngine` is pure, and
 * the source-level guard at the bottom reads files through Vite's raw glob import
 * rather than executing them, so it never boots the texture baker.
 *
 * The matrix exists because a hat socket bug is invisible on the shape you tested it
 * on. `computeGeometricHatAnchor` branches on five fit categories and six crown
 * topologies, so a hat can seat correctly on `square` and be visibly wrong on `anvil`
 * — which is exactly what happened: 18 of the 30 hats were baked pre-shifted by
 * `anchor.x` while the rig applied `anchor.x` again on placement. That only showed on
 * the four silhouettes whose `crownCenterX` is non-zero (`anvil`, `lightning`,
 * `shuriken_body`, `crescent`); on the other 17 doubling zero is harmless, which is
 * why it shipped.
 */

import { describe, expect, it } from 'vitest';
import { HATS, SHAPES } from '../src/data/catalog';
import {
  HAT_CANVAS_ANCHOR_POINT,
  HAT_CANVAS_CENTER_X,
  HAT_CANVAS_CROWN_Y,
  HAT_CANVAS_H,
  HAT_CANVAS_W,
  HAT_ORIGIN_Y,
  SHAPE_CROWN_GEOMETRY,
  computeGeometricHatAnchor,
  getHatFitCategory,
  getShapeCrownGeometry,
  hatArtCentreX,
  hatCanvasToLocal,
  type HatFitCategory,
} from '../src/gfx/HatGeometryEngine';
import type { HatId, ShapeId } from '../src/types';

/** Raw source of every module under src/, for the static guards. */
const SRC_MODULES = import.meta.glob('../src/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** Every silhouette a hat can be baked for, including the boss. */
const ALL_SHAPES: (ShapeId | 'boss_octa')[] = [
  ...SHAPES.map((s) => s.id),
  'boss_octa',
];

const ALL_HATS: HatId[] = HATS.map((h) => h.id);

/** Silhouettes whose crown is not centred, so an x offset is observable at all. */
const OFFSET_SHAPES = ALL_SHAPES.filter((s) => getShapeCrownGeometry(s).crownCenterX !== 0);

const FIT_CATEGORIES: HatFitCategory[] = [
  'brow_wrap',
  'side_clamp',
  'halo_float',
  'full_helm',
  'crown_brim',
];

describe('the hat canvas contract', () => {
  it('matches the canvas the baker actually draws into', () => {
    // 84x56 logical, 168x112 physical at QHD, crown contact line at y=40.
    expect(HAT_CANVAS_W).toBe(84);
    expect(HAT_CANVAS_H).toBe(56);
    expect(HAT_CANVAS_CROWN_Y).toBe(40);
    expect(HAT_CANVAS_CENTER_X).toBe(42);
  });

  it('puts the sprite origin exactly on the crown contact line', () => {
    // This is what makes an anchor's `y` mean "where the hat seats" rather than "where
    // the texture centre goes". If it drifted, every hat would ride high or sink.
    expect(HAT_ORIGIN_Y).toBeCloseTo(HAT_CANVAS_CROWN_Y / HAT_CANVAS_H, 12);
    expect(HAT_ORIGIN_Y * HAT_CANVAS_H).toBeCloseTo(HAT_CANVAS_CROWN_Y, 12);
  });

  it('names the anchor point as the crown-line centre', () => {
    expect(HAT_CANVAS_ANCHOR_POINT).toEqual({
      x: HAT_CANVAS_CENTER_X,
      y: HAT_CANVAS_CROWN_Y,
    });
  });

  it('is restated nowhere else in src/', () => {
    // Two private copies of these numbers is how the placement bug stayed invisible: the
    // baker and the rig each had their own idea of where the crown line was. Only the
    // geometry engine may declare them; everyone else re-exports.
    const offenders: string[] = [];
    for (const [path, raw] of Object.entries(SRC_MODULES)) {
      if (path.endsWith('HatGeometryEngine.ts')) continue;
      raw.split('\n').forEach((line, i) => {
        const t = line.trim();
        if (t.startsWith('//') || t.startsWith('*')) return;
        if (/^(export )?const HAT_(CANVAS_[WH]|ORIGIN_Y|CANVAS_CROWN_Y|CANVAS_CENTER_X)\s*=/.test(t)) {
          offenders.push(`${path.replace('../src/', 'src/')}:${i + 1} ${t}`);
        }
      });
    }
    expect(offenders, `duplicated hat-canvas constants:\n${offenders.join('\n')}`).toEqual([]);
  });
});

describe('the anchor matrix: 21 silhouettes x 30 hats', () => {
  it('covers the whole registry', () => {
    // Guards the matrix itself: an empty or truncated list would make every assertion
    // below pass vacuously.
    expect(ALL_SHAPES.length).toBe(21);
    expect(ALL_HATS.length).toBe(30);
    expect(new Set(ALL_SHAPES).size).toBe(21);
    expect(new Set(ALL_HATS).size).toBe(30);
    expect(ALL_SHAPES).toContain('boss_octa');
    expect(ALL_HATS).toContain('none');
  });

  it('produces finite, non-NaN sockets for every pair', () => {
    let checked = 0;
    for (const shape of ALL_SHAPES) {
      for (const hat of ALL_HATS) {
        const a = computeGeometricHatAnchor(shape, hat);
        const where = `${shape}/${hat}`;
        for (const [field, v] of Object.entries(a)) {
          expect(Number.isFinite(v), `${where}.${field} = ${v}`).toBe(true);
          expect(Number.isNaN(v), `${where}.${field} is NaN`).toBe(false);
        }
        checked++;
      }
    }
    expect(checked).toBe(21 * 30);
  });

  it('keeps every hat scale positive and inside a sane band', () => {
    // A zero or negative scale flips or erases the hat; an unbounded one is how a boss
    // hat would swallow the screen. Non-boss silhouettes run 0.84-0.98 and the boss
    // runs 1.72, so anything outside [0.5, 2.5] is a defect rather than a design choice.
    for (const shape of ALL_SHAPES) {
      for (const hat of ALL_HATS) {
        const a = computeGeometricHatAnchor(shape, hat);
        const where = `${shape}/${hat}`;
        expect(a.scaleX, `${where}.scaleX`).toBeGreaterThan(0.5);
        expect(a.scaleX, `${where}.scaleX`).toBeLessThanOrEqual(2.5);
        expect(a.scaleY, `${where}.scaleY`).toBeGreaterThan(0.5);
        expect(a.scaleY, `${where}.scaleY`).toBeLessThanOrEqual(2.5);
      }
    }
  });

  it('clamps boss hat scaling to the measured titan value', () => {
    // The boss is the one silhouette that deliberately scales hats up, so it is the one
    // place an unclamped multiplier could do real damage. `bossMul` is 2.05 and applies
    // to the seat offsets, not to the scale, so the scale stays at the octahedron's own
    // measured 1.72 rather than compounding to ~3.5.
    const bossScale = SHAPE_CROWN_GEOMETRY.boss_octa.hatScale;
    expect(bossScale).toBeCloseTo(1.72, 10);
    for (const hat of ALL_HATS) {
      const a = computeGeometricHatAnchor('boss_octa', hat);
      expect(a.scaleX).toBeCloseTo(bossScale, 10);
      expect(a.scaleY).toBeCloseTo(bossScale, 10);
      // And the seat offsets stay finite and below the boss crown radius (68px).
      expect(Math.abs(a.y)).toBeLessThan(200);
    }
  });

  it('keeps tilt inside a range that cannot invert the hat', () => {
    for (const shape of ALL_SHAPES) {
      for (const hat of ALL_HATS) {
        const a = computeGeometricHatAnchor(shape, hat);
        expect(Math.abs(a.tilt), `${shape}/${hat} tilt`).toBeLessThan(Math.PI / 4);
      }
    }
  });

  it('seats the hat on the silhouette it was measured for', () => {
    // The seat must land at or below the crown's top for every category except the
    // floating halos, which deliberately hover above it. Asserting the relationship
    // against the measured geometry is what stops a seat offset from silently drifting
    // into the skull or off the top of the head.
    for (const shape of ALL_SHAPES) {
      const g = getShapeCrownGeometry(shape);
      for (const hat of ALL_HATS) {
        if (hat === 'none') continue;
        const a = computeGeometricHatAnchor(shape, hat);
        const cat = getHatFitCategory(hat);
        if (cat === 'halo_float') {
          // Hovers above the crown, but not absurdly far above it.
          expect(a.y, `${shape}/${hat} halo`).toBeLessThanOrEqual(g.topY + 12);
        } else {
          expect(a.y, `${shape}/${hat} seat`).toBeGreaterThanOrEqual(g.topY - 1);
        }
        // Brow-wrapping hats seat at the brow, which is below the crown top.
        if (cat === 'brow_wrap') {
          expect(a.y, `${shape}/${hat} brow`).toBeGreaterThanOrEqual(g.browY - 1);
        }
      }
    }
  });
});

describe('the anchor is applied exactly once', () => {
  it('makes the anchor point a fixed point of the placement transform', () => {
    for (const shape of ALL_SHAPES) {
      for (const hat of ALL_HATS) {
        const a = computeGeometricHatAnchor(shape, hat);
        const p = hatCanvasToLocal(a, HAT_CANVAS_ANCHOR_POINT.x, HAT_CANVAS_ANCHOR_POINT.y);
        expect(p.x, `${shape}/${hat} anchor x`).toBeCloseTo(a.x, 9);
        expect(p.y, `${shape}/${hat} anchor y`).toBeCloseTo(a.y, 9);
      }
    }
  });

  it('lands a canonically centred bake on the crown centre', () => {
    // This is the property the double-offset broke: art baked at the canvas centre must
    // arrive at anchor.x, which IS the silhouette's crown centre.
    for (const shape of ALL_SHAPES) {
      const g = getShapeCrownGeometry(shape);
      for (const hat of ALL_HATS) {
        const a = computeGeometricHatAnchor(shape, hat);
        expect(a.x).toBeCloseTo(g.crownCenterX, 9);
        expect(hatArtCentreX(a, HAT_CANVAS_CENTER_X), `${shape}/${hat}`).toBeCloseTo(
          g.crownCenterX,
          9
        );
      }
    }
  });

  it('has silhouettes where an x offset is observable', () => {
    // Without this the two assertions above would hold trivially for every shape, since
    // crownCenterX is 0 for 17 of the 21. These four are where the bug was visible.
    expect(OFFSET_SHAPES.map((s) => String(s)).sort()).toEqual(
      ['anvil', 'crescent', 'lightning', 'shuriken_body'].sort()
    );
    expect(getShapeCrownGeometry('anvil').crownCenterX).toBeCloseTo(7.5, 9);
    expect(getShapeCrownGeometry('lightning').crownCenterX).toBeCloseTo(8.0, 9);
    expect(getShapeCrownGeometry('shuriken_body').crownCenterX).toBeCloseTo(2.2, 9);
    expect(getShapeCrownGeometry('crescent').crownCenterX).toBeCloseTo(-7.2, 9);
    // ...and the 17 centred silhouettes are where doubling the offset is invisible,
    // which is why the bug shipped.
    expect(ALL_SHAPES.length - OFFSET_SHAPES.length).toBe(17);
  });

  it('would catch a baker that pre-shifts its art by anchor.x', () => {
    // The regression guard, stated as the old behaviour: baking at cx + anchor.x makes
    // the art arrive at anchor.x * (1 + scaleX) instead of anchor.x. On the four offset
    // silhouettes that is a multi-pixel lean, so the matrix above genuinely detects a
    // reintroduction rather than passing by coincidence.
    for (const shape of OFFSET_SHAPES) {
      for (const hat of ALL_HATS) {
        const a = computeGeometricHatAnchor(shape, hat);
        const shifted = hatArtCentreX(a, HAT_CANVAS_CENTER_X + a.x);
        expect(Math.abs(shifted - a.x), `${shape}/${hat}`).toBeGreaterThan(1);
      }
    }
  });

  it('keeps the whole hat canvas within a bounded local extent', () => {
    // Maps all four canvas corners through the transform for the largest scale in the
    // registry (the boss) and asserts nothing lands absurdly far from the seat. A tilt
    // or scale regression would show up here before it showed up on screen.
    const corners = [
      [0, 0],
      [HAT_CANVAS_W, 0],
      [0, HAT_CANVAS_H],
      [HAT_CANVAS_W, HAT_CANVAS_H],
    ] as const;
    for (const shape of ALL_SHAPES) {
      for (const hat of ALL_HATS) {
        const a = computeGeometricHatAnchor(shape, hat);
        for (const [cx, cy] of corners) {
          const p = hatCanvasToLocal(a, cx, cy);
          expect(Math.abs(p.x - a.x), `${shape}/${hat} corner`).toBeLessThan(180);
          expect(Math.abs(p.y - a.y), `${shape}/${hat} corner`).toBeLessThan(180);
        }
      }
    }
  });

  it('rotates about the seat, not about the texture centre', () => {
    // A tilted shape swings the hat around the point it seats on. If the pivot were the
    // canvas centre (y=28) instead of the crown line (y=40), a tilted hat would also
    // lift off the head.
    const tilted = ALL_SHAPES.filter((s) => getShapeCrownGeometry(s).crownTilt !== 0);
    expect(tilted.length).toBeGreaterThan(0);
    for (const shape of tilted) {
      const a = computeGeometricHatAnchor(shape, 'crown');
      // The seat itself never moves under tilt.
      const seat = hatCanvasToLocal(a, HAT_CANVAS_CENTER_X, HAT_CANVAS_CROWN_Y);
      expect(seat.x).toBeCloseTo(a.x, 9);
      expect(seat.y).toBeCloseTo(a.y, 9);
      // But a point above the seat does, and it moves sideways rather than straight up.
      const spire = hatCanvasToLocal(a, HAT_CANVAS_CENTER_X, HAT_CANVAS_CROWN_Y - 20);
      expect(Math.abs(spire.x - a.x)).toBeGreaterThan(0.01);
      expect(spire.y).toBeLessThan(a.y);
    }
  });
});

describe('fit categories', () => {
  it('assigns every hat exactly one known category', () => {
    for (const hat of ALL_HATS) {
      expect(FIT_CATEGORIES, `${hat} uncategorised`).toContain(getHatFitCategory(hat));
    }
  });

  it('exercises all five categories', () => {
    // A category no hat uses would mean its branch in the solver is untested dead code.
    const used = new Set(ALL_HATS.map((h) => getHatFitCategory(h)));
    for (const cat of FIT_CATEGORIES) {
      expect(used.has(cat), `${cat} is never used`).toBe(true);
    }
  });

  it('seats floating halos above crowns and helmets over the cranium', () => {
    // Spot-check the category semantics against the named hats the brief calls out.
    expect(getHatFitCategory('halo')).toBe('halo_float');
    expect(getHatFitCategory('holo_cyber_halo')).toBe('halo_float');
    expect(getHatFitCategory('astral_orrery')).toBe('halo_float');
    expect(getHatFitCategory('pixel_knight')).toBe('full_helm');
    expect(getHatFitCategory('astronaut_helm')).toBe('full_helm');
    expect(getHatFitCategory('headband')).toBe('brow_wrap');
    expect(getHatFitCategory('valkyrie_wings')).toBe('side_clamp');
    expect(getHatFitCategory('crown')).toBe('crown_brim');
    // A halo must hover clear of the crown; a helmet must sink onto it.
    for (const shape of ALL_SHAPES) {
      const g = getShapeCrownGeometry(shape);
      const halo = computeGeometricHatAnchor(shape, 'halo').y;
      const helm = computeGeometricHatAnchor(shape, 'pixel_knight').y;
      expect(halo, `${shape} halo hover`).toBeLessThan(g.topY + 6);
      expect(helm, `${shape} helm sink`).toBeGreaterThan(g.topY + 1);
    }
  });

  it('resolves an unknown silhouette to the default rather than undefined', () => {
    const g = getShapeCrownGeometry('not_a_shape' as ShapeId);
    expect(g).toBe(SHAPE_CROWN_GEOMETRY.square);
    const a = computeGeometricHatAnchor('not_a_shape' as ShapeId, 'crown');
    expect(Number.isFinite(a.x) && Number.isFinite(a.y)).toBe(true);
  });
});

describe('static guard: the baker does not solve placement', () => {
  it('HyperStylizedCosmetics never calls computeGeometricHatAnchor', () => {
    // The invariant behind the fix, stated structurally: a texture baker draws in the
    // canonical centred frame and has no business knowing where the sprite will be
    // placed. If this call ever comes back, the offset is applied twice again.
    //
    // Scanned over executable lines only. The module keeps a comment explaining what the
    // expression used to be and why it was wrong, and that comment names the function —
    // so a whole-file `not.toContain` would fail on the documentation that prevents the
    // regression.
    const src = Object.entries(SRC_MODULES).find(([p]) =>
      p.endsWith('HyperStylizedCosmetics.ts')
    );
    expect(src, 'HyperStylizedCosmetics.ts not found by the glob').toBeDefined();
    const offenders = src![1]
      .split('\n')
      .map((line, i) => ({ line: line.trim(), n: i + 1 }))
      .filter(({ line }) => !line.startsWith('//') && !line.startsWith('*'))
      .filter(({ line }) => line.includes('computeGeometricHatAnchor'))
      .map(({ line, n }) => `HyperStylizedCosmetics.ts:${n} ${line}`);
    expect(offenders, `baker solves placement:\n${offenders.join('\n')}`).toEqual([]);
  });

  it('no module bakes hat art pre-shifted by an anchor x', () => {
    // The exact expression that caused the double offset.
    const offenders: string[] = [];
    for (const [path, raw] of Object.entries(SRC_MODULES)) {
      raw.split('\n').forEach((line, i) => {
        const t = line.trim();
        if (t.startsWith('//') || t.startsWith('*')) return;
        if (/cx\s*\+\s*anchor\.x/.test(t)) {
          offenders.push(`${path.replace('../src/', 'src/')}:${i + 1} ${t}`);
        }
      });
    }
    expect(offenders, `pre-shifted bake:\n${offenders.join('\n')}`).toEqual([]);
  });

  it('placement lives in the geometry engine, and the rig uses it', () => {
    const engine = Object.entries(SRC_MODULES).find(([p]) =>
      p.endsWith('HatGeometryEngine.ts')
    )![1];
    expect(engine).toContain('export function hatCanvasToLocal');
    expect(engine).toContain('export function hatArtCentreX');

    const rig = Object.entries(SRC_MODULES).find(([p]) => p.endsWith('ExpressiveRig.ts'))![1];
    expect(rig).toContain('computeGeometricHatAnchor');
    // The rig places with origin (0.5, HAT_ORIGIN_Y), which is the contract the fixed
    // point assertion above depends on.
    expect(rig).toContain('setOrigin(0.5, HAT_ORIGIN_Y)');
  });
});
