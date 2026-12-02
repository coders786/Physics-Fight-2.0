import { HatId, ShapeId } from '../types';

export const PHI = (1 + Math.sqrt(5)) * 0.5; // 1.61803398875 Golden Ratio
export const INV_PHI = 1 / PHI; // 0.61803398875

export type ShapeTopology =
  | 'flat_chord'
  | 'convex_dome'
  | 'acute_apex'
  | 'polygon_roof'
  | 'twin_saddle'
  | 'swept_horn';

export type HatFitCategory =
  | 'brow_wrap'
  | 'side_clamp'
  | 'halo_float'
  | 'full_helm'
  | 'crown_brim';

export interface ShapeCrownGeometry {
  shape: ShapeId | 'boss_octa';
  topology: ShapeTopology;
  /** Highest y coordinate of the crown in local fighter space (negative = up). */
  topY: number;
  /** Horizontal center of the upper crown/table in local fighter space. */
  crownCenterX: number;
  /** Half-width of the immediate upper crown chord or cap seat (px). */
  chordHalfW: number;
  /** Elevation where brow-wraps / visors / headbands grip above the eyes (px). */
  browY: number;
  /** Exact half-width of the shape silhouette at `browY` (px). */
  browHalfW: number;
  /** Elevation of lateral temples where headphones / wings / cheek-guards clamp (px). */
  templeY: number;
  /** Exact half-width of the shape silhouette at `templeY` (px). */
  templeHalfW: number;
  /** Osculating dome radius for convex shapes (px). */
  domeRadius: number;
  /** Half of interior apex angle in radians (e.g. pi/6 = 30deg for equilateral triangle). */
  halfApexRad: number;
  /** Outward side-wall tilt angle from vertical (rad) for aligning side earcups/wings/clasps! */
  sideWallTiltRad: number;
  /** Central valley drop depth (px) for twin-peaked shapes (`heart` V-cleft, `cog` tooth root). */
  saddleDropPx: number;
  /** Natural resting tilt of the crown tangent (rad). */
  crownTilt: number;
  /** Overall proportional scale for crowns/brims on this silhouette. */
  hatScale: number;
  /** Rotational / dihedral symmetry order of the shape. */
  symmetryOrder: number;
  /** Concise Euclidean geometry readout displayed in the Locker Hat Studio! */
  geometryLabel: string;
}

/**
 * Exact mathematical crown & facet measurements derived directly from `traceShapePath`
 * and `getShapeVertices` for all 20 playable shapes + `boss_octa`.
 */
export const SHAPE_CROWN_GEOMETRY: Record<ShapeId | 'boss_octa', ShapeCrownGeometry> = {
  square: {
    shape: 'square',
    topology: 'flat_chord',
    topY: -28.0,
    crownCenterX: 0,
    chordHalfW: 23.5,
    browY: -20.5,
    browHalfW: 26.5,
    templeY: -14.0,
    templeHalfW: 28.0,
    domeRadius: 120,
    halfApexRad: Math.PI * 0.5,
    sideWallTiltRad: 0,
    saddleDropPx: 0,
    crownTilt: 0,
    hatScale: 0.98,
    symmetryOrder: 4,
    geometryLabel: 'D4 QUAD • FLAT CHORD 56px',
  },
  anvil: {
    shape: 'anvil',
    topology: 'flat_chord',
    topY: -27.0,
    crownCenterX: 7.5, // Midpoint of flat forge table [-14..+30]!
    chordHalfW: 21.0,
    browY: -23.2, // Stays cleanly above Anvil's high eyes (faceY = -12.5)!
    browHalfW: 21.5,
    templeY: -19.5,
    templeHalfW: 22.5,
    domeRadius: 140,
    halfApexRad: Math.PI * 0.5,
    sideWallTiltRad: 0.06,
    saddleDropPx: 0,
    crownTilt: 0,
    hatScale: 0.94,
    symmetryOrder: 1,
    geometryLabel: 'ASYM T-FORGE • CHORD 44px',
  },
  octagon: {
    shape: 'octagon',
    topology: 'flat_chord',
    topY: -30.5, // -33 * cos(pi/8)
    crownCenterX: 0,
    chordHalfW: 13.5, // 33 * sin(pi/8) = 12.63 flat top + 45deg chamfers
    browY: -22.5,
    browHalfW: 21.5,
    templeY: -13.5,
    templeHalfW: 29.8,
    domeRadius: 33,
    halfApexRad: (3 * Math.PI) / 8,
    sideWallTiltRad: Math.PI / 8,
    saddleDropPx: 0,
    crownTilt: 0,
    hatScale: 0.96,
    symmetryOrder: 8,
    geometryLabel: 'D8 REGULAR {8} • 135° CHAMFER',
  },
  cross: {
    shape: 'cross',
    topology: 'flat_chord',
    topY: -32.0,
    crownCenterX: 0,
    chordHalfW: 15.5, // Exact 31px top arm width!
    browY: -23.5,
    browHalfW: 15.8,
    templeY: -20.5,
    templeHalfW: 16.0,
    domeRadius: 110,
    halfApexRad: Math.PI * 0.5,
    sideWallTiltRad: 0,
    saddleDropPx: 0,
    crownTilt: 0,
    hatScale: 0.84,
    symmetryOrder: 4,
    geometryLabel: 'ORTHO {+4} • ARM CHORD 31px',
  },
  lightning: {
    shape: 'lightning',
    topology: 'flat_chord',
    topY: -34.0,
    crownCenterX: 8.0, // Exact midpoint of top Z-bolt bar [-8..+24]!
    chordHalfW: 16.0,
    browY: -25.0,
    browHalfW: 16.8,
    templeY: -20.0,
    templeHalfW: 17.5,
    domeRadius: 110,
    halfApexRad: Math.PI * 0.44,
    sideWallTiltRad: 0.24,
    saddleDropPx: 0,
    crownTilt: 0.08,
    hatScale: 0.85,
    symmetryOrder: 2,
    geometryLabel: 'C2 SHEAR Z-BOLT • CANT +4.6°',
  },
  circle: {
    shape: 'circle',
    topology: 'convex_dome',
    topY: -29.0,
    crownCenterX: 0,
    chordHalfW: 21.5,
    browY: -20.5,
    browHalfW: 23.8,
    templeY: -13.0,
    templeHalfW: 26.2,
    domeRadius: 29.0,
    halfApexRad: Math.PI * 0.48,
    sideWallTiltRad: 0.16,
    saddleDropPx: 0,
    crownTilt: 0,
    hatScale: 0.95,
    symmetryOrder: 0,
    geometryLabel: 'SO(2) SPHERE • R = 29.0px',
  },
  donut: {
    shape: 'donut',
    topology: 'convex_dome',
    topY: -30.5,
    crownCenterX: 0,
    chordHalfW: 22.5,
    browY: -21.5,
    browHalfW: 24.8,
    templeY: -14.0,
    templeHalfW: 27.2,
    domeRadius: 30.5,
    halfApexRad: Math.PI * 0.48,
    sideWallTiltRad: 0.16,
    saddleDropPx: 0,
    crownTilt: 0,
    hatScale: 0.96,
    symmetryOrder: 8,
    geometryLabel: 'TORUS RING • R_OUT=30.5 R_IN=5.6',
  },
  capsule: {
    shape: 'capsule',
    topology: 'convex_dome',
    topY: -30.0,
    crownCenterX: 0,
    chordHalfW: 18.5,
    browY: -22.5, // Above Capsule's faceY = -4.5
    browHalfW: 20.8,
    templeY: -15.5,
    templeHalfW: 22.0,
    domeRadius: 21.0,
    halfApexRad: Math.PI * 0.46,
    sideWallTiltRad: 0.04,
    saddleDropPx: 0,
    crownTilt: 0,
    hatScale: 0.88,
    symmetryOrder: 2,
    geometryLabel: 'STADIUM PILL • CAP R = 21.0px',
  },
  slime: {
    shape: 'slime',
    topology: 'convex_dome',
    topY: -29.0,
    crownCenterX: 0,
    chordHalfW: 19.5,
    browY: -19.0,
    browHalfW: 23.5,
    templeY: -11.5,
    templeHalfW: 27.5,
    domeRadius: 23.5,
    halfApexRad: Math.PI * 0.46,
    sideWallTiltRad: 0.22,
    saddleDropPx: 0,
    crownTilt: 0,
    hatScale: 0.92,
    symmetryOrder: 1,
    geometryLabel: 'BEZIER GEL DROP • DOME R = 23.5',
  },
  ghost: {
    shape: 'ghost',
    topology: 'convex_dome',
    topY: -32.5,
    crownCenterX: 0,
    chordHalfW: 20.5,
    browY: -23.5,
    browHalfW: 24.5,
    templeY: -15.0,
    templeHalfW: 27.0,
    domeRadius: 27.5,
    halfApexRad: Math.PI * 0.47,
    sideWallTiltRad: 0.08,
    saddleDropPx: 0,
    crownTilt: 0,
    hatScale: 0.92,
    symmetryOrder: 3,
    geometryLabel: 'SPECTRAL ARCH • R = 27.5px',
  },
  triangle: {
    shape: 'triangle',
    topology: 'acute_apex',
    topY: -35.0,
    crownCenterX: 0,
    chordHalfW: 14.5,
    browY: -15.5, // At d=19.5 below apex, width=22.5px & 14px above eyes (faceY=+6.5)!
    browHalfW: 16.5,
    templeY: -11.0,
    templeHalfW: 19.2,
    domeRadius: 16,
    halfApexRad: Math.PI / 6, // Exact 30deg half-angle (60deg equilateral)!
    sideWallTiltRad: Math.PI / 6, // 30deg facet slope!
    saddleDropPx: 0,
    crownTilt: 0,
    hatScale: 0.86,
    symmetryOrder: 3,
    geometryLabel: 'D3 EQUILATERAL {3} • 60° APEX',
  },
  crystal: {
    shape: 'crystal',
    topology: 'acute_apex',
    topY: -35.0,
    crownCenterX: 0,
    chordHalfW: 16.5,
    browY: -20.5,
    browHalfW: 20.5,
    templeY: -16.5,
    templeHalfW: 22.5,
    domeRadius: 19,
    halfApexRad: Math.atan2(22, 16), // Exact 53.97deg obelisk facet slope!
    sideWallTiltRad: 0.42,
    saddleDropPx: 0,
    crownTilt: 0,
    hatScale: 0.87,
    symmetryOrder: 2,
    geometryLabel: 'RHOMBIC OBELISK • 108° CROWN',
  },
  star: {
    shape: 'star',
    topology: 'acute_apex',
    topY: -33.5,
    crownCenterX: 0,
    chordHalfW: 18.5, // Spans toward flanking star spikes (±23.7, -23.7)
    browY: -19.5,
    browHalfW: 19.5,
    templeY: -15.5,
    templeHalfW: 22.5,
    domeRadius: 20,
    halfApexRad: 0.46,
    sideWallTiltRad: 0.34,
    saddleDropPx: 0,
    crownTilt: 0,
    hatScale: 0.88,
    symmetryOrder: 8,
    geometryLabel: 'D8 OCTAGRAM {8/2} • R=33.5/20.5',
  },
  shuriken_body: {
    shape: 'shuriken_body',
    topology: 'acute_apex',
    topY: -35.3,
    crownCenterX: 2.2, // Top ninja-star blade leans +0.09 rad right (+3.2, -35.3)!
    chordHalfW: 16.5,
    browY: -19.5,
    browHalfW: 18.5,
    templeY: -15.0,
    templeHalfW: 20.5,
    domeRadius: 19.5,
    halfApexRad: 0.44,
    sideWallTiltRad: 0.32,
    saddleDropPx: 0,
    crownTilt: 0.06,
    hatScale: 0.86,
    symmetryOrder: 4,
    geometryLabel: 'C4 CHIRAL STAR {4/2} • +5.2°',
  },
  diamond: {
    shape: 'diamond',
    topology: 'polygon_roof',
    topY: -34.0,
    crownCenterX: 0,
    chordHalfW: 17.5,
    browY: -18.5, // At d=15.5 below (0,-34), exact width = 31px!
    browHalfW: 18.5,
    templeY: -14.0,
    templeHalfW: 21.0,
    domeRadius: 21,
    halfApexRad: Math.PI / 4, // Exact 45deg roof slope (90deg vertex)!
    sideWallTiltRad: Math.PI / 4, // 45deg facet normal!
    saddleDropPx: 0,
    crownTilt: 0,
    hatScale: 0.88,
    symmetryOrder: 4,
    geometryLabel: 'D4 ORTHOPLEX ◇ • 90° VERTEX',
  },
  pentagon: {
    shape: 'pentagon',
    topology: 'polygon_roof',
    topY: -33.0,
    crownCenterX: 0,
    chordHalfW: 19.5,
    browY: -18.0, // Above faceY = +3.0
    browHalfW: 22.0,
    templeY: -12.0,
    templeHalfW: 28.5,
    domeRadius: 25,
    halfApexRad: (3 * Math.PI) / 10, // Exact 54deg roof slope (108deg golden pentagon)!
    sideWallTiltRad: Math.PI / 5, // 36deg facet tilt!
    saddleDropPx: 0,
    crownTilt: 0,
    hatScale: 0.92,
    symmetryOrder: 5,
    geometryLabel: 'D5 GOLDEN {5} • φ = 1.618 • 108°',
  },
  hexagon: {
    shape: 'hexagon',
    topology: 'polygon_roof',
    topY: -32.0,
    crownCenterX: 0,
    chordHalfW: 20.5,
    browY: -19.5,
    browHalfW: 23.5,
    templeY: -15.0,
    templeHalfW: 27.5,
    domeRadius: 27,
    halfApexRad: Math.PI / 3, // Exact 60deg roof slope (120deg honeycomb vertex)!
    sideWallTiltRad: Math.PI / 6,
    saddleDropPx: 0,
    crownTilt: 0,
    hatScale: 0.93,
    symmetryOrder: 6,
    geometryLabel: 'D6 HEXAGON {6} • 120° VERTEX',
  },
  heart: {
    shape: 'heart',
    topology: 'twin_saddle',
    topY: -26.8, // Twin lobes peak at (±16.5, -26.8), V-cleft dips to (0, -17.0)!
    crownCenterX: 0,
    chordHalfW: 23.0,
    browY: -19.5,
    browHalfW: 25.5,
    templeY: -12.5,
    templeHalfW: 29.0,
    domeRadius: 26,
    halfApexRad: Math.PI * 0.45,
    sideWallTiltRad: -0.14, // Heart flares outward then tapers down!
    saddleDropPx: 7.4, // Sweetheart V-keystone bridges the central cleft!
    crownTilt: 0,
    hatScale: 0.95,
    symmetryOrder: 1,
    geometryLabel: 'CARDIOID TWIN-LOBE • CLEFT 9.8px',
  },
  cog: {
    shape: 'cog',
    topology: 'twin_saddle',
    topY: -33.2, // Upper gear teeth reach rOut=33.5; central root valley at rIn=25.5!
    crownCenterX: 0,
    chordHalfW: 21.5,
    browY: -21.5,
    browHalfW: 24.5,
    templeY: -14.5,
    templeHalfW: 27.5,
    domeRadius: 29.5,
    halfApexRad: Math.PI * 0.48,
    sideWallTiltRad: 0.14,
    saddleDropPx: 4.8, // Keyed tenon meshes into top gear root!
    crownTilt: 0,
    hatScale: 0.93,
    symmetryOrder: 8,
    geometryLabel: 'INVOLUTE GEAR z=8 • R=33.5/25.5',
  },
  crescent: {
    shape: 'crescent',
    topology: 'swept_horn',
    topY: -28.4,
    crownCenterX: -7.2, // Centered over the solid left boomerang crest (away from right hollow notch)!
    chordHalfW: 17.0,
    browY: -20.5,
    browHalfW: 18.5,
    templeY: -14.5,
    templeHalfW: 19.5,
    domeRadius: 24.0,
    halfApexRad: Math.PI * 0.46,
    sideWallTiltRad: 0.18,
    saddleDropPx: 0,
    crownTilt: -0.16, // Matches tangent of crescent's upper horn!
    hatScale: 0.85,
    symmetryOrder: 1,
    geometryLabel: 'LUNE ARC • OFFSET x=-7.2 • -9.2°',
  },
  boss_octa: {
    shape: 'boss_octa',
    topology: 'flat_chord',
    topY: -62.8, // -68 * cos(pi/8)
    crownCenterX: 0,
    chordHalfW: 26.0,
    browY: -47.0,
    browHalfW: 42.0,
    templeY: -32.0,
    templeHalfW: 56.0,
    domeRadius: 68.0,
    halfApexRad: (3 * Math.PI) / 8,
    sideWallTiltRad: Math.PI / 8,
    saddleDropPx: 0,
    crownTilt: 0,
    hatScale: 1.72,
    symmetryOrder: 8,
    geometryLabel: 'TITAN OCTAHEDRON • R = 68px',
  },
};

export function getShapeCrownGeometry(
  shape: ShapeId | 'boss_octa'
): ShapeCrownGeometry {
  return SHAPE_CROWN_GEOMETRY[shape] ?? SHAPE_CROWN_GEOMETRY.square;
}

export function getHatFitCategory(hat: HatId): HatFitCategory {
  switch (hat) {
    case 'headband':
    case 'vector_visor':
    case 'oni_mask':
    case 'kitsune_mask':
    case 'mecha_v_crest':
      return 'brow_wrap';
    case 'cyber_headphones':
    case 'valkyrie_wings':
      return 'side_clamp';
    case 'halo':
    case 'holo_cyber_halo':
    case 'astral_orrery':
      return 'halo_float';
    case 'pixel_knight':
    case 'astronaut_helm':
    case 'viking':
    case 'samurai_kabuto':
    case 'leather_aviator':
      return 'full_helm';
    default:
      return 'crown_brim';
  }
}

export interface SolvedHatAnchor {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  tilt: number;
}

/**
 * Exact per-(shape, hat) Euclidean anchor solver used identically across
 * `ExpressiveRig` (live gameplay + Locker big preview), `LockerScene` (all 8 hat cards),
 * and `UIScene` (HUD portraits).
 */
export function computeGeometricHatAnchor(
  shape: ShapeId | 'boss_octa',
  hat: HatId
): SolvedHatAnchor {
  const g = getShapeCrownGeometry(shape);
  const cat = getHatFitCategory(hat);
  const isBoss = shape === 'boss_octa';
  const bossMul = isBoss ? 2.05 : 1.0;

  if (cat === 'brow_wrap') {
    // Grips at browY so pointed apexes (Triangle, Diamond, Pentagon, Crystal, Star)
    // crown cleanly ABOVE the open-top headband/visor without eye overlap!
    const extraVisorDrop =
      hat === 'vector_visor' || hat === 'headband' ? 1.8 * bossMul : 0;
    return {
      x: g.crownCenterX,
      y: g.browY + extraVisorDrop,
      scaleX: g.hatScale,
      scaleY: g.hatScale,
      tilt: g.crownTilt,
    };
  }

  if (cat === 'side_clamp') {
    // Bridges over the crown while earcups/wings clamp onto lateral facets!
    const anchorY =
      g.topology === 'acute_apex' || g.topology === 'polygon_roof'
        ? g.topY + 6.8 * bossMul
        : g.topY + 3.2 * bossMul;
    return {
      x: g.crownCenterX,
      y: anchorY,
      scaleX: g.hatScale,
      scaleY: g.hatScale,
      tilt: g.crownTilt,
    };
  }

  if (cat === 'halo_float') {
    // Circlet seats on the upper vertex/crown while halo levitates cleanly above topY!
    const seatSink =
      g.topology === 'acute_apex'
        ? 4.6 * bossMul
        : g.topology === 'polygon_roof'
          ? 3.8 * bossMul
          : g.topology === 'twin_saddle'
            ? 1.8 * bossMul
            : 1.5 * bossMul;
    return {
      x: g.crownCenterX,
      y: g.topY + seatSink,
      scaleX: g.hatScale,
      scaleY: g.hatScale,
      tilt: g.crownTilt * 0.65,
    };
  }

  if (cat === 'full_helm') {
    // Helmets pull snugly down over the upper cranium while respecting high-eye shapes!
    const helmSink =
      g.topology === 'acute_apex'
        ? 8.2 * bossMul
        : g.topology === 'polygon_roof'
          ? 6.4 * bossMul
          : g.shape === 'anvil'
            ? 2.2 // Keep above Anvil's high eyes!
            : g.topology === 'flat_chord'
              ? 3.4 * bossMul
              : 4.5 * bossMul;
    return {
      x: g.crownCenterX,
      y: g.topY + helmSink,
      scaleX: g.hatScale,
      scaleY: g.hatScale,
      tilt: g.crownTilt,
    };
  }

  // 'crown_brim': Crowns, berets, brims, wizard hats, tophats, diadems!
  // Pointed shapes socket cleanly into the hat's forged V-collet; flat shapes seat flush!
  const crownSink =
    g.topology === 'acute_apex'
      ? 6.5 * bossMul
      : g.topology === 'polygon_roof'
        ? 5.0 * bossMul
        : g.topology === 'twin_saddle'
          ? 1.6 * bossMul
          : g.topology === 'flat_chord'
            ? 0.9 * bossMul
            : 2.2 * bossMul;
  return {
    x: g.crownCenterX,
    y: g.topY + crownSink,
    scaleX: g.hatScale,
    scaleY: g.hatScale,
    tilt: g.crownTilt,
  };
}

/* -------------------------------------------------------------------------- */
/*  The hat canvas contract, and where the anchor is applied                    */
/* -------------------------------------------------------------------------- */

/**
 * Logical size of every baked hat canvas (168x112 physical px at QHD).
 *
 * Declared here rather than in the texture baker because three separate consumers have
 * to agree on it: `getHatTexture` draws into it, `ExpressiveRig`/`LockerScene`/`UIScene`
 * place sprites out of it, and `HatCardFraming` measures ink inside it. Two of those
 * had their own private copy of these numbers, which is how the placement bug below
 * stayed invisible.
 */
export const HAT_CANVAS_W = 84;
export const HAT_CANVAS_H = 56;

/**
 * The crown contact line, in hat-canvas units.
 *
 * Art above y=40 rises above the wearer's crown; art in y=40..50 grips the temples and
 * brow. This is also the sprite's vertical origin, which is what makes an anchor's `y`
 * mean "where the hat seats" rather than "where its texture centre goes".
 */
export const HAT_CANVAS_CROWN_Y = 40;

/** Horizontal centre of the hat canvas. Hat art is drawn symmetrically about it. */
export const HAT_CANVAS_CENTER_X = HAT_CANVAS_W / 2;

/** Vertical sprite origin as a 0..1 ratio, i.e. the crown line over the canvas height. */
export const HAT_ORIGIN_Y = HAT_CANVAS_CROWN_Y / HAT_CANVAS_H;

/**
 * The hat-canvas point a solved anchor refers to.
 *
 * An anchor is the placement of THIS point: `sprite.setPosition(anchor.x, anchor.y)`
 * with `setOrigin(0.5, HAT_ORIGIN_Y)` puts canvas (42, 40) at (anchor.x, anchor.y) in
 * the wearer's local space. Everything else in the canvas follows by scale and tilt
 * about that same pivot.
 */
export const HAT_CANVAS_ANCHOR_POINT = Object.freeze({
  x: HAT_CANVAS_CENTER_X,
  y: HAT_CANVAS_CROWN_Y,
});

/**
 * Map a point baked into a hat canvas to the wearer's local space.
 *
 * This is the transform the renderer applies, written down once so it can be asserted
 * rather than reasoned about per call site. Rotation is about the anchor point, which
 * is also the sprite origin — so a shape's `crownTilt` swings the hat around the exact
 * point it seats on instead of around its texture centre.
 *
 * **Why this exists.** `drawHyperStylizedHat` used to bake `anchor.x` into the canvas
 * (`tx = cx + anchor.x`) while `ExpressiveRig` also applied `anchor.x` when placing the
 * sprite, so 18 of the 30 hats were offset twice on the four silhouettes whose
 * `crownCenterX` is non-zero. The other 12 hats, baked by `getHatTexture`'s own branch,
 * were centred — so the two halves of the registry disagreed. The doubled offset also
 * dragged the shape-conformed crown clip and the rotation pivot off the head's real
 * contour, which is why an anvil's hat looked both leaning and slightly sunk into the
 * skull.
 *
 * The four affected silhouettes are the ones whose crown is not centred on the body:
 * `anvil` +7.5 (its forge table spans -14..+30), `lightning` +8.0 (the top Z-bolt bar
 * spans -8..+24), `shuriken_body` +2.2 (the top blade leans right) and `crescent` -7.2
 * (the solid left boomerang crest). The other 17 have crownCenterX 0, where doubling
 * zero is harmless — which is why this went unnoticed.
 *
 * Hats are now baked in the canonical centred frame and the anchor is applied exactly
 * once, here.
 */
export function hatCanvasToLocal(
  anchor: SolvedHatAnchor,
  canvasX: number,
  canvasY: number
): { x: number; y: number } {
  const dx = (canvasX - HAT_CANVAS_ANCHOR_POINT.x) * anchor.scaleX;
  const dy = (canvasY - HAT_CANVAS_ANCHOR_POINT.y) * anchor.scaleY;
  const cos = Math.cos(anchor.tilt);
  const sin = Math.sin(anchor.tilt);
  return {
    x: anchor.x + dx * cos - dy * sin,
    y: anchor.y + dx * sin + dy * cos,
  };
}

/**
 * Where a hat's art centre lands in the wearer's local space.
 *
 * The check that catches a double-applied offset: for a canonical centred bake this must
 * equal `anchor.x` on the crown line. If a baker pre-shifts its art by `anchor.x`, this
 * returns `anchor.x * (1 + scaleX)` instead, which is what the 18 offset hats produced.
 */
export function hatArtCentreX(anchor: SolvedHatAnchor, bakedCentreX: number): number {
  return hatCanvasToLocal(anchor, bakedCentreX, HAT_CANVAS_CROWN_Y).x;
}

/**
 * Returns the vertical offset dy(u) along the normalized horizontal span u in [-1, +1]
 * that matches the wearer's exact geometric top boundary!
 * - `flat_chord`: 0 (laser-level planar!)
 * - `convex_dome` / `swept_horn`: smooth circular arch (-archPeak at u=0, +drop at u=±1)
 * - `acute_apex` / `polygon_roof`: crisp polygonal chevron V-gable (-gablePeak at u=0, +drop at u=±1)
 * - `twin_saddle`: sweetheart M-contour (`heart`) or keyed gear step (`cog`)!
 */
export function evalContourProfileY(
  geom: ShapeCrownGeometry,
  u: number,
  maxAmplitude = 4.2
): number {
  const au = Math.min(1, Math.abs(u));
  switch (geom.topology) {
    case 'flat_chord':
      // Crisp planar horizontal seat with subtle 45deg corner bevel at |u| > 0.86
      return au > 0.86 ? (au - 0.86) * 5.0 : 0;
    case 'acute_apex':
    case 'polygon_roof': {
      // Exact linear V-gable matching polygon rooffacets!
      const slopeFactor = Math.min(1.25, Math.max(0.55, 1 / Math.tan(geom.halfApexRad)));
      const amp = Math.min(maxAmplitude * 1.35, 3.2 * slopeFactor + 1.4);
      return -amp * 0.55 + au * amp * 1.35;
    }
    case 'twin_saddle':
      if (geom.shape === 'heart') {
        // Sweetheart M-wave: peaks over lobes (|u| ≈ 0.52), dips into central V-cleft (u = 0)!
        const cleftDip = (1 - Math.min(1, au / 0.48)) * (maxAmplitude * 0.95);
        const outerDrop = au > 0.55 ? (au - 0.55) * maxAmplitude * 1.4 : 0;
        return cleftDip + outerDrop - maxAmplitude * 0.32;
      }
      // `cog`: stepped involute keyway dipping into central gear root (|u| < 0.28)
      return au < 0.26 ? maxAmplitude * 0.72 : -maxAmplitude * 0.18 + au * maxAmplitude * 0.45;
    case 'convex_dome':
    case 'swept_horn':
    default:
      // Parabolic / circular dome approximation: 1 - cos(theta)
      return -maxAmplitude * 0.38 + au * au * maxAmplitude * 1.15;
  }
}

/**
 * Traces a shape-conformed contour path from `cx - halfW` to `cx + halfW` (when `dir = 1`)
 * or reverse (`dir = -1`) using piecewise segments so planar, chevron, sweetheart, gear-step,
 * and dome contours render with crisp mathematical fidelity!
 */
export function traceShapeContourSpan(
  ctx: CanvasRenderingContext2D,
  cx: number,
  yRef: number,
  halfW: number,
  geom: ShapeCrownGeometry,
  dir: 1 | -1 = 1,
  amplitude = 4.0,
  moveToFirst = false
): void {
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const t = dir === 1 ? i / steps : 1 - i / steps;
    const u = -1 + t * 2;
    const px = cx + u * halfW;
    const py = yRef + evalContourProfileY(geom, u, amplitude);
    if (i === 0 && moveToFirst) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
}

/**
 * Draws a custom-tailored Geometric Crown Seat / Collet / Saddle / Planar Gasket
 * right along `baseY` so any hat seats onto its wearer's polygon with ZERO floating gaps
 * and ZERO poking vertices!
 */
export function drawShapeMatchedSeatCollar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  halfW: number,
  geom: ShapeCrownGeometry,
  accentHex = '#facc15',
  inkHex = '#070914'
): void {
  const clampedW = Math.min(
    halfW,
    Math.max(12.5, geom.chordHalfW * 1.06)
  );

  // 1. Shape-conformed ambient occlusion shadow right along the contact contour!
  ctx.save();
  ctx.fillStyle = 'rgba(5, 8, 18, 0.32)';
  ctx.beginPath();
  traceShapeContourSpan(ctx, cx, baseY + 0.6, clampedW + 1.5, geom, 1, 3.6, true);
  traceShapeContourSpan(ctx, cx, baseY + 3.4, clampedW - 0.5, geom, -1, 3.6, false);
  ctx.closePath();
  ctx.fill();

  // 2. Specialized structural adapter for Twin-Saddle (`heart` / `cog`) & Sharp/Polygon Apexes!
  if (geom.topology === 'twin_saddle') {
    if (geom.shape === 'heart') {
      // Sculpted Golden/Obsidian V-Keystone bridging the Heart's central cleft!
      const kg = ctx.createLinearGradient(cx, baseY - 2, cx, baseY + 7.5);
      kg.addColorStop(0, accentHex);
      kg.addColorStop(1, '#334155');
      ctx.fillStyle = kg;
      ctx.strokeStyle = inkHex;
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.moveTo(cx - 8.5, baseY - 0.5);
      ctx.quadraticCurveTo(cx - 3.5, baseY + 1.5, cx, baseY + 7.4);
      ctx.quadraticCurveTo(cx + 3.5, baseY + 1.5, cx + 8.5, baseY - 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // Interlocking Brass Gear-Tooth Tenon meshing into Cog's top root valley!
      ctx.fillStyle = accentHex;
      ctx.strokeStyle = inkHex;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(cx - 4.8, baseY - 0.5);
      ctx.lineTo(cx - 3.8, baseY + 4.8);
      ctx.lineTo(cx + 3.8, baseY + 4.8);
      ctx.lineTo(cx + 4.8, baseY - 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  } else if (geom.topology === 'acute_apex' || geom.topology === 'polygon_roof') {
    // Angled Geometric Facet Clasps hugging both sloped roof edges of the vertex!
    const drop = geom.topology === 'acute_apex' ? 5.6 : 4.2;
    const span = Math.min(clampedW, Math.max(11.5, drop * Math.tan(geom.halfApexRad) * 1.45));
    const fg = ctx.createLinearGradient(cx - span, baseY - 2, cx + span, baseY + drop);
    fg.addColorStop(0, '#475569');
    fg.addColorStop(0.5, accentHex);
    fg.addColorStop(1, '#1e293b');
    ctx.fillStyle = fg;
    ctx.strokeStyle = inkHex;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(cx - span, baseY + drop);
    ctx.lineTo(cx, baseY - 2.2);
    ctx.lineTo(cx + span, baseY + drop);
    ctx.lineTo(cx + span - 3.2, baseY + drop + 2.0);
    ctx.lineTo(cx, baseY + 0.8);
    ctx.lineTo(cx - span + 3.2, baseY + drop + 2.0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (geom.topology === 'flat_chord') {
    // Crisp Laser-Planar Corner Miter Brackets gripping the flat top chord!
    ctx.fillStyle = accentHex;
    ctx.strokeStyle = inkHex;
    ctx.lineWidth = 1.9;
    for (const side of [-1, 1] as const) {
      const bx = cx + side * (clampedW - 1.5);
      ctx.beginPath();
      ctx.moveTo(bx - side * 4.5, baseY - 1.2);
      ctx.lineTo(bx + side * 1.5, baseY - 1.2);
      ctx.lineTo(bx + side * 1.5, baseY + 3.6);
      ctx.lineTo(bx - side * 1.2, baseY + 3.6);
      ctx.lineTo(bx - side * 1.2, baseY + 1.0);
      ctx.lineTo(bx - side * 4.5, baseY + 1.0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Projects a cylindrical angular coordinate `phi` in [-pi/2, +pi/2] onto 2D screen space
 * with true cosine foreshortening (`scaleX = cos(phi)`) and elliptical rim depth!
 */
export function projectCylinderPoint(
  cx: number,
  yCenter: number,
  radiusX: number,
  phiRad: number,
  ellipseDepthY = 3.2
): { x: number; y: number; cosPhi: number } {
  return {
    x: cx + radiusX * Math.sin(phiRad),
    y: yCenter + ellipseDepthY * Math.cos(phiRad),
    cosPhi: Math.max(0.15, Math.cos(phiRad)),
  };
}

/**
 * Draws an exact Euclidean regular polygon `{n}` or Schläfli star polygon `{n/step}`!
 */
export function traceEuclideanPolygonOrStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  sides: number,
  innerRatio = 1.0,
  rotationRad = -Math.PI * 0.5
): void {
  ctx.beginPath();
  if (innerRatio >= 0.999) {
    for (let i = 0; i < sides; i++) {
      const a = rotationRad + (i * Math.PI * 2) / sides;
      const px = cx + Math.cos(a) * outerR;
      const py = cy + Math.sin(a) * outerR;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  } else {
    const total = sides * 2;
    const innerR = outerR * innerRatio;
    for (let i = 0; i < total; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = rotationRad + (i * Math.PI) / sides;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  }
  ctx.closePath();
}

/**
 * Draws a true 3D-projected foreshortened elliptical ring split into `'back'` (`[pi, 2pi]`)
 * and `'front'` (`[0, pi]`) half-arcs so crowns, cones, and spheres occlude the back arc
 * and sit behind the front arc with exact perspective geometry!
 */
export function strokeEllipticalRingHalf(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  tiltRad: number,
  half: 'back' | 'front',
  outerInkWidth: number,
  innerFillStyle: string | CanvasGradient,
  innerWidth: number,
  inkColor = '#070914'
): void {
  const a0 = half === 'back' ? Math.PI - 0.06 : -0.06;
  const a1 = half === 'back' ? Math.PI * 2 + 0.06 : Math.PI + 0.06;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = outerInkWidth;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, tiltRad, a0, a1);
  ctx.stroke();

  ctx.strokeStyle = innerFillStyle;
  ctx.lineWidth = innerWidth;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, tiltRad, a0, a1);
  ctx.stroke();
  ctx.restore();
}

/**
 * Inscribes the wearer's exact miniature geometric shape crest / glyph onto
 * forehead plates, crown jewels, buckles, kabuto crests, and HUD visors!
 */
export function drawShapeCrestEmblem(
  ctx: CanvasRenderingContext2D,
  shape: ShapeId | 'boss_octa',
  cx: number,
  cy: number,
  r: number,
  fillCol = '#fef08a',
  inkCol = '#070914'
): void {
  ctx.save();
  ctx.fillStyle = fillCol;
  ctx.strokeStyle = inkCol;
  ctx.lineWidth = Math.max(1.2, r * 0.34);
  ctx.lineJoin = 'round';

  switch (shape) {
    case 'triangle':
      traceEuclideanPolygonOrStar(ctx, cx, cy + r * 0.14, r * 1.08, 3);
      ctx.fill();
      ctx.stroke();
      break;
    case 'diamond':
      traceEuclideanPolygonOrStar(ctx, cx, cy, r * 1.08, 4, 1, -Math.PI * 0.5);
      ctx.fill();
      ctx.stroke();
      break;
    case 'pentagon':
      traceEuclideanPolygonOrStar(ctx, cx, cy + r * 0.06, r * 1.04, 5);
      ctx.fill();
      ctx.stroke();
      break;
    case 'hexagon':
      traceEuclideanPolygonOrStar(ctx, cx, cy, r * 1.04, 6);
      ctx.fill();
      ctx.stroke();
      break;
    case 'octagon':
    case 'boss_octa':
      traceEuclideanPolygonOrStar(ctx, cx, cy, r * 1.04, 8, 1, Math.PI / 8);
      ctx.fill();
      ctx.stroke();
      break;
    case 'star':
      traceEuclideanPolygonOrStar(ctx, cx, cy, r * 1.15, 8, 0.48);
      ctx.fill();
      ctx.stroke();
      break;
    case 'shuriken_body':
      traceEuclideanPolygonOrStar(ctx, cx, cy, r * 1.18, 4, 0.42, -Math.PI * 0.42);
      ctx.fill();
      ctx.stroke();
      break;
    case 'cross': {
      const a = r * 0.42;
      const e = r * 1.02;
      ctx.beginPath();
      ctx.moveTo(cx - a, cy - e);
      ctx.lineTo(cx + a, cy - e);
      ctx.lineTo(cx + a, cy - a);
      ctx.lineTo(cx + e, cy - a);
      ctx.lineTo(cx + e, cy + a);
      ctx.lineTo(cx + a, cy + a);
      ctx.lineTo(cx + a, cy + e);
      ctx.lineTo(cx - a, cy + e);
      ctx.lineTo(cx - a, cy + a);
      ctx.lineTo(cx - e, cy + a);
      ctx.lineTo(cx - e, cy - a);
      ctx.lineTo(cx - a, cy - a);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'heart':
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.35);
      ctx.bezierCurveTo(cx + r * 0.6, cy - r * 1.1, cx + r * 1.25, cy - r * 0.2, cx, cy + r * 0.95);
      ctx.bezierCurveTo(cx - r * 1.25, cy - r * 0.2, cx - r * 0.6, cy - r * 1.1, cx, cy - r * 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'crescent':
      ctx.beginPath();
      ctx.arc(cx + r * 0.15, cy, r * 0.95, 0.32 * Math.PI, -0.32 * Math.PI, false);
      ctx.quadraticCurveTo(cx + r * 0.22, cy, cx + r * 0.66, cy + r * 0.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'lightning':
      ctx.beginPath();
      ctx.moveTo(cx + r * 0.35, cy - r * 1.05);
      ctx.lineTo(cx - r * 0.75, cy + r * 0.08);
      ctx.lineTo(cx - r * 0.05, cy + r * 0.08);
      ctx.lineTo(cx - r * 0.4, cy + r * 1.05);
      ctx.lineTo(cx + r * 0.75, cy - r * 0.08);
      ctx.lineTo(cx + r * 0.05, cy - r * 0.08);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'donut':
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.95, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = inkCol;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.36, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'cog':
      traceEuclideanPolygonOrStar(ctx, cx, cy, r * 1.08, 8, 0.74);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = inkCol;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.32, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'crystal':
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 1.1);
      ctx.lineTo(cx + r * 0.72, cy - r * 0.35);
      ctx.lineTo(cx + r * 0.72, cy + r * 0.35);
      ctx.lineTo(cx, cy + r * 1.1);
      ctx.lineTo(cx - r * 0.72, cy + r * 0.35);
      ctx.lineTo(cx - r * 0.72, cy - r * 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'capsule':
      ctx.beginPath();
      ctx.roundRect(cx - r * 0.68, cy - r * 0.98, r * 1.36, r * 1.96, r * 0.68);
      ctx.fill();
      ctx.stroke();
      break;
    case 'anvil':
      ctx.beginPath();
      ctx.moveTo(cx - r * 1.05, cy - r * 0.35);
      ctx.lineTo(cx - r * 0.3, cy - r * 0.8);
      ctx.lineTo(cx + r * 0.95, cy - r * 0.8);
      ctx.lineTo(cx + r * 0.55, cy + r * 0.15);
      ctx.lineTo(cx + r * 0.85, cy + r * 0.8);
      ctx.lineTo(cx - r * 0.85, cy + r * 0.8);
      ctx.lineTo(cx - r * 0.45, cy + r * 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'circle':
    case 'slime':
    case 'ghost':
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.92, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    case 'square':
    default:
      ctx.beginPath();
      ctx.roundRect(cx - r * 0.86, cy - r * 0.86, r * 1.72, r * 1.72, r * 0.25);
      ctx.fill();
      ctx.stroke();
      break;
  }
  ctx.restore();
}
