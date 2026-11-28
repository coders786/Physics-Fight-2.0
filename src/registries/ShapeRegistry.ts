export interface SubShapeDef {
  type: 'polygon' | 'circle' | 'capsule' | 'cuboid';
  vertices?: Array<[number, number]>;
  radius?: number;
  halfHeight?: number;
  halfWidth?: number;
  offset?: [number, number];
  angle?: number;
}

export interface FighterPaletteDef {
  playerIndex: number;
  name: string;
  primary: string;
  highlight: string;
  shadow: string;
  outline: string;
  patternId: 'dots' | 'stripes' | 'chevron' | 'grid';
}

export const PLAYER_PALETTES: FighterPaletteDef[] = [
  {
    playerIndex: 0,
    name: 'Cobalt',
    primary: '#4E79FF',
    highlight: '#84A9FF',
    shadow: '#2C4CC7',
    outline: '#14181F',
    patternId: 'dots'
  },
  {
    playerIndex: 1,
    name: 'Coral',
    primary: '#FF5E5B',
    highlight: '#FF9491',
    shadow: '#C43432',
    outline: '#14181F',
    patternId: 'stripes'
  },
  {
    playerIndex: 2,
    name: 'Amber',
    primary: '#FFB82E',
    highlight: '#FFE07D',
    shadow: '#C98212',
    outline: '#14181F',
    patternId: 'chevron'
  },
  {
    playerIndex: 3,
    name: 'Mint',
    primary: '#2BE08E',
    highlight: '#7BF5BD',
    shadow: '#189E60',
    outline: '#14181F',
    patternId: 'grid'
  }
];

export interface ShapeDef {
  id: string;
  displayName: string;
  colliderType: 'polygon' | 'circle' | 'capsule' | 'compound_polygons';
  subShapes: SubShapeDef[];
  centerOfMassOffset: [number, number];
  baseMassKg: number;
  inertiaScale: number;
  maxHp: number;
  moveAcceleration: number;
  maxGroundSpeed: number;
  jumpImpulse: number;
  wallJumpImpulse: [number, number];
  airControlFactor: number;
  liftCoefficient: number;
  dragCoefficient: number;
  gyroStiffness: number;
  gyroDamping: number;
  friction: number;
  restitution: number;
  dashImpulse: number;
  dashDurationSec: number;
  dashEnergyCost: number;
  passiveTraitId: string;
  abilityId: string;
  abilityEnergyCost: number;
  abilityCooldownSec: number;
  crushDamageMultiplier: number;
  boundingRadius: number;
  eyeOffsetY: number;
  eyeSpacing: number;
  basePalette: {
    primary: string;
    highlight: string;
    shadow: string;
    outline: string;
    patternId: string;
  };
}

// Helper to build 5-point Star-Shuriken overlapping convex triangles
function buildStarSubShapes(outerR: number, innerR: number): SubShapeDef[] {
  const subs: SubShapeDef[] = [];
  for (let i = 0; i < 5; i++) {
    const aTip = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    const aLeft = aTip - Math.PI / 5;
    const aRight = aTip + Math.PI / 5;
    const tip: [number, number] = [Math.cos(aTip) * outerR, Math.sin(aTip) * outerR];
    const left: [number, number] = [Math.cos(aLeft) * innerR, Math.sin(aLeft) * innerR];
    const right: [number, number] = [Math.cos(aRight) * innerR, Math.sin(aRight) * innerR];
    const center: [number, number] = [0, 0];
    subs.push({
      type: 'polygon',
      vertices: [center, left, tip, right]
    });
  }
  return subs;
}

// Helper to build 250-deg concave C-hook Crescent Moon (open mouth facing +X)
function buildCrescentSubShapes(outerR: number, innerR: number): SubShapeDef[] {
  const subs: SubShapeDef[] = [];
  const startAngle = (55 * Math.PI) / 180; // open mouth gap: -55 to +55 deg
  const endAngle = (305 * Math.PI) / 180;
  const segments = 5;
  const step = (endAngle - startAngle) / segments;
  for (let i = 0; i < segments; i++) {
    const a0 = startAngle + i * step;
    const a1 = startAngle + (i + 1) * step;
    const taper0 = i === 0 ? 0.56 : innerR;
    const taper1 = i === segments - 1 ? 0.56 : innerR;
    const p0Out: [number, number] = [Math.cos(a0) * outerR, Math.sin(a0) * outerR];
    const p1Out: [number, number] = [Math.cos(a1) * outerR, Math.sin(a1) * outerR];
    const p1In: [number, number] = [Math.cos(a1) * taper1, Math.sin(a1) * taper1];
    const p0In: [number, number] = [Math.cos(a0) * taper0, Math.sin(a0) * taper0];
    subs.push({
      type: 'polygon',
      vertices: [p0Out, p1Out, p1In, p0In]
    });
  }
  return subs;
}

// Helper to build Cog-Octagon (core octagon + 8 protruding teeth)
function buildCogSubShapes(coreR: number, outerR: number): SubShapeDef[] {
  const subs: SubShapeDef[] = [];
  const octVerts: Array<[number, number]> = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    octVerts.push([Math.cos(a) * coreR, Math.sin(a) * coreR]);
  }
  subs.push({ type: 'polygon', vertices: octVerts });

  for (let i = 0; i < 8; i++) {
    const aMid = (i * Math.PI) / 4;
    const aBaseHalf = 0.17;
    const aTipHalf = 0.11;
    const b0: [number, number] = [Math.cos(aMid - aBaseHalf) * (coreR * 0.9), Math.sin(aMid - aBaseHalf) * (coreR * 0.9)];
    const b1: [number, number] = [Math.cos(aMid + aBaseHalf) * (coreR * 0.9), Math.sin(aMid + aBaseHalf) * (coreR * 0.9)];
    const t1: [number, number] = [Math.cos(aMid + aTipHalf) * outerR, Math.sin(aMid + aTipHalf) * outerR];
    const t0: [number, number] = [Math.cos(aMid - aTipHalf) * outerR, Math.sin(aMid - aTipHalf) * outerR];
    subs.push({ type: 'polygon', vertices: [b0, t0, t1, b1] });
  }
  return subs;
}

// Helper to build Hollow Torus-Ring (8 arc brick segments, r_in = 0.41 -> inscribed hole ~0.38m)
function buildTorusSubShapes(innerR: number, outerR: number): SubShapeDef[] {
  const subs: SubShapeDef[] = [];
  const count = 8;
  const step = (Math.PI * 2) / count;
  for (let i = 0; i < count; i++) {
    const a0 = i * step - step * 0.5;
    const a1 = (i + 1) * step - step * 0.5;
    subs.push({
      type: 'polygon',
      vertices: [
        [Math.cos(a0) * innerR, Math.sin(a0) * innerR],
        [Math.cos(a0) * outerR, Math.sin(a0) * outerR],
        [Math.cos(a1) * outerR, Math.sin(a1) * outerR],
        [Math.cos(a1) * innerR, Math.sin(a1) * innerR]
      ]
    });
  }
  return subs;
}

function buildHexVerts(r: number): Array<[number, number]> {
  const verts: Array<[number, number]> = [];
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 - Math.PI / 6;
    verts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return verts;
}

export const SHAPE_REGISTRY: Record<string, ShapeDef> = {
  hex_cube: {
    id: 'hex_cube',
    displayName: 'Hex-Cube',
    colliderType: 'polygon',
    subShapes: [
      {
        type: 'polygon',
        vertices: [
          [-0.49, -0.55],
          [0.49, -0.55],
          [0.55, -0.49],
          [0.55, 0.49],
          [0.49, 0.55],
          [-0.49, 0.55],
          [-0.55, 0.49],
          [-0.55, -0.49]
        ]
      }
    ],
    centerOfMassOffset: [0, 0],
    baseMassKg: 1.0,
    inertiaScale: 1.0,
    maxHp: 100,
    moveAcceleration: 44.0,
    maxGroundSpeed: 8.5,
    jumpImpulse: 11.5,
    wallJumpImpulse: [10.0, 11.0],
    airControlFactor: 0.72,
    liftCoefficient: 0.0,
    dragCoefficient: 0.22,
    gyroStiffness: 42.0,
    gyroDamping: 5.5,
    friction: 0.65,
    restitution: 0.25,
    dashImpulse: 14.5,
    dashDurationSec: 0.16,
    dashEnergyCost: 1.0,
    passiveTraitId: 'FLAT_FOOTING',
    abilityId: 'ANCHOR_SLAM',
    abilityEnergyCost: 1.5,
    abilityCooldownSec: 1.6,
    crushDamageMultiplier: 1.0,
    boundingRadius: 0.68,
    eyeOffsetY: -0.06,
    eyeSpacing: 0.22,
    basePalette: {
      primary: '#4E79FF',
      highlight: '#84A9FF',
      shadow: '#2C4CC7',
      outline: '#14181F',
      patternId: 'dots'
    }
  },

  orb_sphere: {
    id: 'orb_sphere',
    displayName: 'Orb-Sphere',
    colliderType: 'circle',
    subShapes: [{ type: 'circle', radius: 0.58 }],
    centerOfMassOffset: [0, 0],
    baseMassKg: 0.85,
    inertiaScale: 0.9,
    maxHp: 90,
    moveAcceleration: 48.0,
    maxGroundSpeed: 10.5,
    jumpImpulse: 11.0,
    wallJumpImpulse: [10.5, 11.2],
    airControlFactor: 0.80,
    liftCoefficient: 0.0,
    dragCoefficient: 0.18,
    gyroStiffness: 0.0,
    gyroDamping: 0.35,
    friction: 0.85,
    restitution: 0.75,
    dashImpulse: 14.0,
    dashDurationSec: 0.16,
    dashEnergyCost: 1.0,
    passiveTraitId: 'ROLLING_TORQUE',
    abilityId: 'PINBALL_OVERDRIVE',
    abilityEnergyCost: 1.5,
    abilityCooldownSec: 2.0,
    crushDamageMultiplier: 0.95,
    boundingRadius: 0.58,
    eyeOffsetY: -0.04,
    eyeSpacing: 0.20,
    basePalette: {
      primary: '#3FE0D0',
      highlight: '#8FF5EA',
      shadow: '#1D9B90',
      outline: '#14181F',
      patternId: 'dots'
    }
  },

  apex_triangle: {
    id: 'apex_triangle',
    displayName: 'Apex-Triangle',
    colliderType: 'polygon',
    subShapes: [
      {
        type: 'polygon',
        vertices: [
          [0, -0.68],
          [0.62, 0.44],
          [-0.62, 0.44]
        ]
      }
    ],
    centerOfMassOffset: [0, 0.04],
    baseMassKg: 0.75,
    inertiaScale: 0.95,
    maxHp: 85,
    moveAcceleration: 50.0,
    maxGroundSpeed: 9.8,
    jumpImpulse: 12.2,
    wallJumpImpulse: [11.0, 12.0],
    airControlFactor: 0.82,
    liftCoefficient: 0.05,
    dragCoefficient: 0.18,
    gyroStiffness: 28.0,
    gyroDamping: 4.2,
    friction: 0.45,
    restitution: 0.30,
    dashImpulse: 13.8,
    dashDurationSec: 0.15,
    dashEnergyCost: 1.0,
    passiveTraitId: 'WEDGE_SPLITTER',
    abilityId: 'VECTOR_DRILL_THRUST',
    abilityEnergyCost: 1.5,
    abilityCooldownSec: 1.4,
    crushDamageMultiplier: 1.15,
    boundingRadius: 0.72,
    eyeOffsetY: 0.06,
    eyeSpacing: 0.18,
    basePalette: {
      primary: '#FF5E5B',
      highlight: '#FF9491',
      shadow: '#C43432',
      outline: '#14181F',
      patternId: 'stripes'
    }
  },

  bastion_hexagon: {
    id: 'bastion_hexagon',
    displayName: 'Bastion-Hexagon',
    colliderType: 'polygon',
    subShapes: [{ type: 'polygon', vertices: buildHexVerts(0.68) }],
    centerOfMassOffset: [0, 0],
    baseMassKg: 1.85,
    inertiaScale: 1.25,
    maxHp: 145,
    moveAcceleration: 34.0,
    maxGroundSpeed: 6.8,
    jumpImpulse: 16.8,
    wallJumpImpulse: [9.0, 11.5],
    airControlFactor: 0.58,
    liftCoefficient: 0.0,
    dragCoefficient: 0.28,
    gyroStiffness: 52.0,
    gyroDamping: 7.2,
    friction: 0.75,
    restitution: 0.12,
    dashImpulse: 19.5,
    dashDurationSec: 0.18,
    dashEnergyCost: 1.0,
    passiveTraitId: 'HEAVY_BULWARK',
    abilityId: 'REPULSOR_SHOCKWAVE',
    abilityEnergyCost: 1.5,
    abilityCooldownSec: 2.2,
    crushDamageMultiplier: 1.4,
    boundingRadius: 0.68,
    eyeOffsetY: -0.05,
    eyeSpacing: 0.24,
    basePalette: {
      primary: '#7D8DA6',
      highlight: '#B4C3D9',
      shadow: '#4E5B70',
      outline: '#14181F',
      patternId: 'grid'
    }
  },

  star_shuriken: {
    id: 'star_shuriken',
    displayName: 'Star-Shuriken',
    colliderType: 'compound_polygons',
    subShapes: buildStarSubShapes(0.72, 0.34),
    centerOfMassOffset: [0, 0],
    baseMassKg: 0.90,
    inertiaScale: 1.0,
    maxHp: 95,
    moveAcceleration: 46.0,
    maxGroundSpeed: 9.0,
    jumpImpulse: 11.8,
    wallJumpImpulse: [11.2, 12.2],
    airControlFactor: 0.78,
    liftCoefficient: 0.04,
    dragCoefficient: 0.22,
    gyroStiffness: 22.0,
    gyroDamping: 3.5,
    friction: 0.85,
    restitution: 0.35,
    dashImpulse: 14.5,
    dashDurationSec: 0.16,
    dashEnergyCost: 1.0,
    passiveTraitId: 'TALON_CLING',
    abilityId: 'CYCLONE_BLADE_SPIN',
    abilityEnergyCost: 1.5,
    abilityCooldownSec: 1.8,
    crushDamageMultiplier: 1.05,
    boundingRadius: 0.72,
    eyeOffsetY: -0.02,
    eyeSpacing: 0.17,
    basePalette: {
      primary: '#FFB82E',
      highlight: '#FFE07D',
      shadow: '#C98212',
      outline: '#14181F',
      patternId: 'chevron'
    }
  },

  capsule_pill: {
    id: 'capsule_pill',
    displayName: 'Capsule-Pill',
    colliderType: 'capsule',
    subShapes: [{ type: 'capsule', halfHeight: 0.34, radius: 0.38 }],
    centerOfMassOffset: [0, 0],
    baseMassKg: 0.92,
    inertiaScale: 1.0,
    maxHp: 95,
    moveAcceleration: 46.0,
    maxGroundSpeed: 9.2,
    jumpImpulse: 13.4,
    wallJumpImpulse: [11.5, 13.5],
    airControlFactor: 0.84,
    liftCoefficient: 0.0,
    dragCoefficient: 0.20,
    gyroStiffness: 38.0,
    gyroDamping: 5.0,
    friction: 0.50,
    restitution: 0.45,
    dashImpulse: 14.2,
    dashDurationSec: 0.16,
    dashEnergyCost: 1.0,
    passiveTraitId: 'HIGH_VAULT',
    abilityId: 'ELASTIC_SPRING_TETHER',
    abilityEnergyCost: 1.0,
    abilityCooldownSec: 0.6,
    crushDamageMultiplier: 1.0,
    boundingRadius: 0.72,
    eyeOffsetY: -0.20,
    eyeSpacing: 0.18,
    basePalette: {
      primary: '#2BE08E',
      highlight: '#7BF5BD',
      shadow: '#189E60',
      outline: '#14181F',
      patternId: 'stripes'
    }
  },

  crescent_moon: {
    id: 'crescent_moon',
    displayName: 'Crescent-Moon',
    colliderType: 'compound_polygons',
    subShapes: buildCrescentSubShapes(0.72, 0.40),
    centerOfMassOffset: [-0.14, 0],
    baseMassKg: 0.96,
    inertiaScale: 1.05,
    maxHp: 95,
    moveAcceleration: 44.0,
    maxGroundSpeed: 8.8,
    jumpImpulse: 12.0,
    wallJumpImpulse: [10.5, 11.8],
    airControlFactor: 0.78,
    liftCoefficient: 0.05,
    dragCoefficient: 0.21,
    gyroStiffness: 26.0,
    gyroDamping: 4.0,
    friction: 0.55,
    restitution: 0.40,
    dashImpulse: 14.2,
    dashDurationSec: 0.16,
    dashEnergyCost: 1.0,
    passiveTraitId: 'CRADLE_CATCH',
    abilityId: 'BOOMERANG_ORBIT',
    abilityEnergyCost: 1.5,
    abilityCooldownSec: 1.9,
    crushDamageMultiplier: 1.05,
    boundingRadius: 0.72,
    eyeOffsetY: -0.04,
    eyeSpacing: 0.16,
    basePalette: {
      primary: '#B589FF',
      highlight: '#DCC4FF',
      shadow: '#7B4FD1',
      outline: '#14181F',
      patternId: 'dots'
    }
  },

  tetra_l: {
    id: 'tetra_l',
    displayName: 'Tetra-L',
    colliderType: 'compound_polygons',
    subShapes: [
      { type: 'cuboid', halfWidth: 0.275, halfHeight: 0.275, offset: [-0.275, -0.275] },
      { type: 'cuboid', halfWidth: 0.275, halfHeight: 0.275, offset: [-0.275, 0.275] },
      { type: 'cuboid', halfWidth: 0.275, halfHeight: 0.275, offset: [0.275, 0.275] }
    ],
    centerOfMassOffset: [-0.14, 0.14],
    baseMassKg: 1.15,
    inertiaScale: 1.15,
    maxHp: 110,
    moveAcceleration: 42.0,
    maxGroundSpeed: 8.2,
    jumpImpulse: 11.8,
    wallJumpImpulse: [10.2, 11.6],
    airControlFactor: 0.70,
    liftCoefficient: 0.0,
    dragCoefficient: 0.24,
    gyroStiffness: 30.0,
    gyroDamping: 4.5,
    friction: 0.68,
    restitution: 0.25,
    dashImpulse: 14.8,
    dashDurationSec: 0.16,
    dashEnergyCost: 1.0,
    passiveTraitId: 'LEVER_HOOK',
    abilityId: 'LEVER_CATAPULT',
    abilityEnergyCost: 1.5,
    abilityCooldownSec: 1.7,
    crushDamageMultiplier: 1.2,
    boundingRadius: 0.78,
    eyeOffsetY: -0.24,
    eyeSpacing: 0.16,
    basePalette: {
      primary: '#F59342',
      highlight: '#FFC48A',
      shadow: '#B85F19',
      outline: '#14181F',
      patternId: 'grid'
    }
  },

  kite_rhombus: {
    id: 'kite_rhombus',
    displayName: 'Kite-Rhombus',
    colliderType: 'polygon',
    subShapes: [
      {
        type: 'polygon',
        vertices: [
          [0, -0.78],
          [0.48, -0.10],
          [0, 0.72],
          [-0.48, -0.10]
        ]
      }
    ],
    centerOfMassOffset: [0, -0.04],
    baseMassKg: 0.65,
    inertiaScale: 0.90,
    maxHp: 80,
    moveAcceleration: 48.0,
    maxGroundSpeed: 9.4,
    jumpImpulse: 11.2,
    wallJumpImpulse: [10.8, 11.8],
    airControlFactor: 0.90,
    liftCoefficient: 0.85,
    dragCoefficient: 0.14,
    gyroStiffness: 26.0,
    gyroDamping: 4.0,
    friction: 0.50,
    restitution: 0.35,
    dashImpulse: 13.5,
    dashDurationSec: 0.16,
    dashEnergyCost: 1.0,
    passiveTraitId: 'AERO_GLIDE',
    abilityId: 'JETSTREAM_GUST',
    abilityEnergyCost: 1.5,
    abilityCooldownSec: 1.8,
    crushDamageMultiplier: 0.90,
    boundingRadius: 0.76,
    eyeOffsetY: -0.14,
    eyeSpacing: 0.16,
    basePalette: {
      primary: '#59D2FF',
      highlight: '#A8E9FF',
      shadow: '#2791BA',
      outline: '#14181F',
      patternId: 'chevron'
    }
  },

  cog_octagon: {
    id: 'cog_octagon',
    displayName: 'Cog-Octagon',
    colliderType: 'compound_polygons',
    subShapes: buildCogSubShapes(0.52, 0.68),
    centerOfMassOffset: [0, 0],
    baseMassKg: 1.45,
    inertiaScale: 1.2,
    maxHp: 120,
    moveAcceleration: 42.0,
    maxGroundSpeed: 7.8,
    jumpImpulse: 12.6,
    wallJumpImpulse: [10.0, 11.4],
    airControlFactor: 0.66,
    liftCoefficient: 0.0,
    dragCoefficient: 0.25,
    gyroStiffness: 0.0,
    gyroDamping: 0.65,
    friction: 0.95,
    restitution: 0.18,
    dashImpulse: 16.5,
    dashDurationSec: 0.16,
    dashEnergyCost: 1.0,
    passiveTraitId: 'GEAR_TRACTION',
    abilityId: 'TORQUE_OVERCLOCK',
    abilityEnergyCost: 1.5,
    abilityCooldownSec: 2.0,
    crushDamageMultiplier: 1.25,
    boundingRadius: 0.68,
    eyeOffsetY: -0.02,
    eyeSpacing: 0.20,
    basePalette: {
      primary: '#D49A45',
      highlight: '#F7CC82',
      shadow: '#946421',
      outline: '#14181F',
      patternId: 'dots'
    }
  },

  rotor_cross: {
    id: 'rotor_cross',
    displayName: 'Rotor-Cross',
    colliderType: 'compound_polygons',
    subShapes: [
      { type: 'cuboid', halfWidth: 0.65, halfHeight: 0.17 },
      { type: 'cuboid', halfWidth: 0.17, halfHeight: 0.65 }
    ],
    centerOfMassOffset: [0, 0],
    baseMassKg: 0.95,
    inertiaScale: 1.15,
    maxHp: 95,
    moveAcceleration: 44.0,
    maxGroundSpeed: 8.6,
    jumpImpulse: 11.4,
    wallJumpImpulse: [10.4, 11.6],
    airControlFactor: 0.80,
    liftCoefficient: 0.18,
    dragCoefficient: 0.24,
    gyroStiffness: 18.0,
    gyroDamping: 3.2,
    friction: 0.60,
    restitution: 0.30,
    dashImpulse: 14.5,
    dashDurationSec: 0.16,
    dashEnergyCost: 1.0,
    passiveTraitId: 'PINWHEEL_ROTATION',
    abilityId: 'ROTOR_UPDRAFT',
    abilityEnergyCost: 1.5,
    abilityCooldownSec: 1.9,
    crushDamageMultiplier: 1.0,
    boundingRadius: 0.68,
    eyeOffsetY: 0.0,
    eyeSpacing: 0.14,
    basePalette: {
      primary: '#E86CA8',
      highlight: '#FFA8D2',
      shadow: '#AD3B72',
      outline: '#14181F',
      patternId: 'stripes'
    }
  },

  torus_ring: {
    id: 'torus_ring',
    displayName: 'Torus-Ring',
    colliderType: 'compound_polygons',
    subShapes: buildTorusSubShapes(0.41, 0.70),
    centerOfMassOffset: [0, 0],
    baseMassKg: 1.05,
    inertiaScale: 1.1,
    maxHp: 100,
    moveAcceleration: 44.0,
    maxGroundSpeed: 9.0,
    jumpImpulse: 11.8,
    wallJumpImpulse: [10.4, 11.6],
    airControlFactor: 0.76,
    liftCoefficient: 0.0,
    dragCoefficient: 0.20,
    gyroStiffness: 0.0,
    gyroDamping: 0.55,
    friction: 0.72,
    restitution: 0.55,
    dashImpulse: 14.5,
    dashDurationSec: 0.16,
    dashEnergyCost: 1.0,
    passiveTraitId: 'HOLLOW_BYPASS',
    abilityId: 'GYRO_RING_CAPTURE',
    abilityEnergyCost: 1.5,
    abilityCooldownSec: 2.1,
    crushDamageMultiplier: 1.0,
    boundingRadius: 0.70,
    eyeOffsetY: -0.52,
    eyeSpacing: 0.16,
    basePalette: {
      primary: '#66E3FF',
      highlight: '#B3F3FF',
      shadow: '#279DB8',
      outline: '#14181F',
      patternId: 'grid'
    }
  }
};

export const SHAPE_LIST: ShapeDef[] = Object.values(SHAPE_REGISTRY);

export type ShapeId = string;
