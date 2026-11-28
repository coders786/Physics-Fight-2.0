export type FractureMode = 'none' | 'wood_splinters' | 'stone_voronoi' | 'glass_shards' | 'ice_cubes';

export interface MaterialDef {
  id: string;
  displayName: string;
  density: number;
  friction: number;
  restitution: number;
  maxHp: number; // -1 = indestructible
  hardnessMultiplier: number;
  impactResistanceSpeed: number;
  jointBreakForce: number;
  flammable: boolean;
  ignitionHeat: number;
  conductive: boolean;
  magneticSusceptibility: number;
  opticalReflectivity: number;
  shatterable: boolean;
  fractureMode: FractureMode;
  fractureChunkCount: number;
  soundProfile: string;
  isFluid?: boolean;
  fluidDensity?: number;
  fluidViscosity?: number;
  colorPrimary: string;
  colorHighlight: string;
  colorShadow: string;
  colorInner: string;
}

export const MATERIAL_REGISTRY: Record<string, MaterialDef> = {
  pine_wood: {
    id: 'pine_wood',
    displayName: 'Pine Wood Crate',
    density: 0.7,
    friction: 0.65,
    restitution: 0.15,
    maxHp: 50,
    hardnessMultiplier: 0.85,
    impactResistanceSpeed: 5.5,
    jointBreakForce: 220,
    flammable: true,
    ignitionHeat: 60,
    conductive: false,
    magneticSusceptibility: 0.0,
    opticalReflectivity: 0.0,
    shatterable: true,
    fractureMode: 'wood_splinters',
    fractureChunkCount: 5,
    soundProfile: 'wood',
    colorPrimary: '#C68B59',
    colorHighlight: '#E6B486',
    colorShadow: '#8F5B32',
    colorInner: '#F3D6B3'
  },

  granite_stone: {
    id: 'granite_stone',
    displayName: 'Granite Stone Block',
    density: 2.4,
    friction: 0.78,
    restitution: 0.12,
    maxHp: 180,
    hardnessMultiplier: 1.35,
    impactResistanceSpeed: 7.5,
    jointBreakForce: 450,
    flammable: false,
    ignitionHeat: 999,
    conductive: false,
    magneticSusceptibility: 0.0,
    opticalReflectivity: 0.0,
    shatterable: true,
    fractureMode: 'stone_voronoi',
    fractureChunkCount: 4,
    soundProfile: 'stone',
    colorPrimary: '#7E8791',
    colorHighlight: '#A7B1BC',
    colorShadow: '#515963',
    colorInner: '#B9C2CC'
  },

  steel_girder: {
    id: 'steel_girder',
    displayName: 'Riveted Steel Girder',
    density: 4.2,
    friction: 0.55,
    restitution: 0.22,
    maxHp: 450,
    hardnessMultiplier: 1.6,
    impactResistanceSpeed: 10.0,
    jointBreakForce: 720,
    flammable: false,
    ignitionHeat: 999,
    conductive: true,
    magneticSusceptibility: 1.0,
    opticalReflectivity: 0.85,
    shatterable: false,
    fractureMode: 'none',
    fractureChunkCount: 0,
    soundProfile: 'steel',
    colorPrimary: '#5D6D7E',
    colorHighlight: '#8FA3B8',
    colorShadow: '#3A4654',
    colorInner: '#A8BACB'
  },

  tempered_glass: {
    id: 'tempered_glass',
    displayName: 'Tempered Glass Pane',
    density: 1.4,
    friction: 0.15,
    restitution: 0.10,
    maxHp: 18,
    hardnessMultiplier: 0.7,
    impactResistanceSpeed: 3.5,
    jointBreakForce: 120,
    flammable: false,
    ignitionHeat: 999,
    conductive: false,
    magneticSusceptibility: 0.0,
    opticalReflectivity: 0.90,
    shatterable: true,
    fractureMode: 'glass_shards',
    fractureChunkCount: 8,
    soundProfile: 'glass',
    colorPrimary: '#9BE4F5',
    colorHighlight: '#FFFFFF',
    colorShadow: '#5AB7D1',
    colorInner: '#E5FAFF'
  },

  rubber_bumper: {
    id: 'rubber_bumper',
    displayName: 'Vulcanized Rubber Bumper',
    density: 1.25,
    friction: 0.90,
    restitution: 1.38,
    maxHp: 150,
    hardnessMultiplier: 0.5,
    impactResistanceSpeed: 12.0,
    jointBreakForce: 320,
    flammable: false,
    ignitionHeat: 120,
    conductive: false,
    magneticSusceptibility: 0.0,
    opticalReflectivity: 0.0,
    shatterable: false,
    fractureMode: 'none',
    fractureChunkCount: 0,
    soundProfile: 'rubber',
    colorPrimary: '#E84876',
    colorHighlight: '#FF85A8',
    colorShadow: '#A6284D',
    colorInner: '#FF9BB8'
  },

  glacial_ice: {
    id: 'glacial_ice',
    displayName: 'Glacial Ice Block',
    density: 0.9,
    friction: 0.03,
    restitution: 0.12,
    maxHp: 40,
    hardnessMultiplier: 0.95,
    impactResistanceSpeed: 4.5,
    jointBreakForce: 160,
    flammable: false,
    ignitionHeat: 999,
    conductive: false,
    magneticSusceptibility: 0.0,
    opticalReflectivity: 0.75,
    shatterable: true,
    fractureMode: 'ice_cubes',
    fractureChunkCount: 5,
    soundProfile: 'ice',
    colorPrimary: '#7DE2FF',
    colorHighlight: '#D4F6FF',
    colorShadow: '#3DA7CF',
    colorInner: '#EBFBFF'
  },

  nitro_barrel: {
    id: 'nitro_barrel',
    displayName: 'Volatile Nitro Barrel',
    density: 1.1,
    friction: 0.65,
    restitution: 0.2,
    maxHp: 24,
    hardnessMultiplier: 0.8,
    impactResistanceSpeed: 9.0,
    jointBreakForce: 150,
    flammable: true,
    ignitionHeat: 50,
    conductive: true,
    magneticSusceptibility: 0.65,
    opticalReflectivity: 0.0,
    shatterable: false,
    fractureMode: 'none',
    fractureChunkCount: 0,
    soundProfile: 'steel',
    colorPrimary: '#E83B3B',
    colorHighlight: '#FF7D7D',
    colorShadow: '#9E1F1F',
    colorInner: '#FFCC33'
  },

  slime_cube: {
    id: 'slime_cube',
    displayName: 'Soft-Body Slime Cube',
    density: 1.0,
    friction: 0.70,
    restitution: 0.95,
    maxHp: -1,
    hardnessMultiplier: 0.25,
    impactResistanceSpeed: 20.0,
    jointBreakForce: 9999,
    flammable: false,
    ignitionHeat: 999,
    conductive: false,
    magneticSusceptibility: 0.0,
    opticalReflectivity: 0.0,
    shatterable: false,
    fractureMode: 'none',
    fractureChunkCount: 0,
    soundProfile: 'rubber',
    colorPrimary: '#3AE87C',
    colorHighlight: '#91FFB8',
    colorShadow: '#1B9C4D',
    colorInner: '#B5FFD0'
  },

  bridge_plank: {
    id: 'bridge_plank',
    displayName: 'Jointed Bridge Plank',
    density: 0.85,
    friction: 0.72,
    restitution: 0.12,
    maxHp: 80,
    hardnessMultiplier: 0.9,
    impactResistanceSpeed: 6.5,
    jointBreakForce: 220,
    flammable: true,
    ignitionHeat: 65,
    conductive: false,
    magneticSusceptibility: 0.0,
    opticalReflectivity: 0.0,
    shatterable: true,
    fractureMode: 'wood_splinters',
    fractureChunkCount: 4,
    soundProfile: 'wood',
    colorPrimary: '#AD7244',
    colorHighlight: '#D49A6A',
    colorShadow: '#734725',
    colorInner: '#E5BC98'
  },

  spring_pad: {
    id: 'spring_pad',
    displayName: 'Spring Launch Pad',
    density: 2.0,
    friction: 0.7,
    restitution: 1.15,
    maxHp: -1,
    hardnessMultiplier: 0.4,
    impactResistanceSpeed: 99.0,
    jointBreakForce: 9999,
    flammable: false,
    ignitionHeat: 999,
    conductive: true,
    magneticSusceptibility: 0.8,
    opticalReflectivity: 0.0,
    shatterable: false,
    fractureMode: 'none',
    fractureChunkCount: 0,
    soundProfile: 'rubber',
    colorPrimary: '#F5B82E',
    colorHighlight: '#FFE484',
    colorShadow: '#B57D12',
    colorInner: '#FFFFFF'
  },

  conveyor_belt: {
    id: 'conveyor_belt',
    displayName: 'Plasma Conveyor Belt',
    density: 3.0,
    friction: 0.95,
    restitution: 0.10,
    maxHp: -1,
    hardnessMultiplier: 1.2,
    impactResistanceSpeed: 99.0,
    jointBreakForce: 9999,
    flammable: false,
    ignitionHeat: 999,
    conductive: true,
    magneticSusceptibility: 0.7,
    opticalReflectivity: 0.2,
    shatterable: false,
    fractureMode: 'none',
    fractureChunkCount: 0,
    soundProfile: 'steel',
    colorPrimary: '#364152',
    colorHighlight: '#55D6FF',
    colorShadow: '#1E2530',
    colorInner: '#55D6FF'
  },

  water_pool: {
    id: 'water_pool',
    displayName: 'Water Pool Volume',
    density: 1.0,
    friction: 0.0,
    restitution: 0.0,
    maxHp: -1,
    hardnessMultiplier: 0.0,
    impactResistanceSpeed: 99.0,
    jointBreakForce: 9999,
    flammable: false,
    ignitionHeat: 999,
    conductive: true,
    magneticSusceptibility: 0.0,
    opticalReflectivity: 0.35,
    shatterable: false,
    fractureMode: 'none',
    fractureChunkCount: 0,
    soundProfile: 'water',
    isFluid: true,
    fluidDensity: 1.0,
    fluidViscosity: 2.5,
    colorPrimary: '#2AA8E8',
    colorHighlight: '#8AE3FF',
    colorShadow: '#156091',
    colorInner: '#B8F2FF'
  },

  magma_pool: {
    id: 'magma_pool',
    displayName: 'Molten Magma Volume',
    density: 2.8,
    friction: 0.0,
    restitution: 0.0,
    maxHp: -1,
    hardnessMultiplier: 0.0,
    impactResistanceSpeed: 99.0,
    jointBreakForce: 9999,
    flammable: false,
    ignitionHeat: 999,
    conductive: false,
    magneticSusceptibility: 0.0,
    opticalReflectivity: 0.0,
    shatterable: false,
    fractureMode: 'none',
    fractureChunkCount: 0,
    soundProfile: 'magma',
    isFluid: true,
    fluidDensity: 2.8,
    fluidViscosity: 6.0,
    colorPrimary: '#FF5D1F',
    colorHighlight: '#FFE066',
    colorShadow: '#A6210A',
    colorInner: '#FFF4A3'
  },

  wind_turbine: {
    id: 'wind_turbine',
    displayName: 'Wind Updraft Turbine',
    density: 2.5,
    friction: 0.4,
    restitution: 0.2,
    maxHp: -1,
    hardnessMultiplier: 1.0,
    impactResistanceSpeed: 99.0,
    jointBreakForce: 9999,
    flammable: false,
    ignitionHeat: 999,
    conductive: true,
    magneticSusceptibility: 0.5,
    opticalReflectivity: 0.0,
    shatterable: false,
    fractureMode: 'none',
    fractureChunkCount: 0,
    soundProfile: 'steel',
    colorPrimary: '#58A8B8',
    colorHighlight: '#9BE1EE',
    colorShadow: '#2F6C7A',
    colorInner: '#E2FAFF'
  }
};

export const MATERIAL_LIST: MaterialDef[] = Object.values(MATERIAL_REGISTRY);

export type MaterialId = string;
