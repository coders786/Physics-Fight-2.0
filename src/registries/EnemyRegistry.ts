export interface EnemyArchetypeDef {
  id: string;
  displayName: string;
  isBoss: boolean;
  hp: number;
  massKg: number;
  radius: number;
  width: number;
  height: number;
  shapeType: 'rhombus' | 'circle' | 'trapezoid' | 'octagon' | 'triangle' | 'square' | 'hexagon' | 'rectangle';
  costWeight: number;
  aiMachineId: string;
  colorPrimary: string;
  colorHighlight: string;
  colorShadow: string;
  soundProfile: string;
  conductive: boolean;
  magneticSusceptibility: number;
}

export const ENEMY_REGISTRY: Record<string, EnemyArchetypeDef> = {
  swarm_mite: {
    id: 'swarm_mite',
    displayName: 'Swarm Mite',
    isBoss: false,
    hp: 25,
    massKg: 0.45,
    radius: 0.30,
    width: 0.60,
    height: 0.60,
    shapeType: 'rhombus',
    costWeight: 1,
    aiMachineId: 'ai_swarm_mite',
    colorPrimary: '#FF4757',
    colorHighlight: '#FF8A94',
    colorShadow: '#B32432',
    soundProfile: 'wood',
    conductive: false,
    magneticSusceptibility: 0.0
  },

  gyro_roller: {
    id: 'gyro_roller',
    displayName: 'Gyro Roller',
    isBoss: false,
    hp: 55,
    massKg: 1.30,
    radius: 0.55,
    width: 1.10,
    height: 1.10,
    shapeType: 'circle',
    costWeight: 2,
    aiMachineId: 'ai_gyro_roller',
    colorPrimary: '#FFB82E',
    colorHighlight: '#FFE07D',
    colorShadow: '#B5780E',
    soundProfile: 'steel',
    conductive: true,
    magneticSusceptibility: 0.8
  },

  piston_stomper: {
    id: 'piston_stomper',
    displayName: 'Piston Stomper',
    isBoss: false,
    hp: 95,
    massKg: 2.20,
    radius: 0.85,
    width: 1.20,
    height: 1.70,
    shapeType: 'trapezoid',
    costWeight: 3,
    aiMachineId: 'ai_piston_stomper',
    colorPrimary: '#36D6FF',
    colorHighlight: '#9CF0FF',
    colorShadow: '#1A8AB0',
    soundProfile: 'steel',
    conductive: true,
    magneticSusceptibility: 0.6
  },

  magnet_drone: {
    id: 'magnet_drone',
    displayName: 'Magnet Drone',
    isBoss: false,
    hp: 65,
    massKg: 0.85,
    radius: 0.50,
    width: 1.00,
    height: 1.00,
    shapeType: 'octagon',
    costWeight: 3,
    aiMachineId: 'ai_magnet_drone',
    colorPrimary: '#A55EFF',
    colorHighlight: '#D4B0FF',
    colorShadow: '#662EB5',
    soundProfile: 'steel',
    conductive: true,
    magneticSusceptibility: 1.0
  },

  prism_sniper: {
    id: 'prism_sniper',
    displayName: 'Prism Sniper',
    isBoss: false,
    hp: 45,
    massKg: 0.65,
    radius: 0.55,
    width: 0.90,
    height: 0.90,
    shapeType: 'triangle',
    costWeight: 2,
    aiMachineId: 'ai_prism_sniper',
    colorPrimary: '#26D9C4',
    colorHighlight: '#8BF5E8',
    colorShadow: '#138A7C',
    soundProfile: 'glass',
    conductive: false,
    magneticSusceptibility: 0.0
  },

  volatile_bomb_cube: {
    id: 'volatile_bomb_cube',
    displayName: 'Volatile Bomb-Cube',
    isBoss: false,
    hp: 40,
    massKg: 1.05,
    radius: 0.52,
    width: 0.92,
    height: 0.92,
    shapeType: 'square',
    costWeight: 2,
    aiMachineId: 'ai_bomb_cube',
    colorPrimary: '#E83B3B',
    colorHighlight: '#FF8585',
    colorShadow: '#991B1B',
    soundProfile: 'steel',
    conductive: true,
    magneticSusceptibility: 0.5
  },

  pendulum_saw_spider: {
    id: 'pendulum_saw_spider',
    displayName: 'Pendulum Saw-Spider',
    isBoss: false,
    hp: 75,
    massKg: 1.40,
    radius: 0.62,
    width: 1.24,
    height: 1.24,
    shapeType: 'hexagon',
    costWeight: 3,
    aiMachineId: 'ai_saw_spider',
    colorPrimary: '#3D4756',
    colorHighlight: '#7D8DA6',
    colorShadow: '#1F252E',
    soundProfile: 'steel',
    conductive: true,
    magneticSusceptibility: 1.0
  },

  polarity_sentinel: {
    id: 'polarity_sentinel',
    displayName: 'Polarity Shield Sentinel',
    isBoss: false,
    hp: 130,
    massKg: 2.60,
    radius: 0.85,
    width: 1.15,
    height: 1.55,
    shapeType: 'rectangle',
    costWeight: 4,
    aiMachineId: 'ai_polarity_sentinel',
    colorPrimary: '#4A72FF',
    colorHighlight: '#FF5E5B',
    colorShadow: '#23388A',
    soundProfile: 'steel',
    conductive: true,
    magneticSusceptibility: 1.0
  },

  // --- 3 MULTI-BODY ARTICULATED BOSS TITANS ---
  the_architect: {
    id: 'the_architect',
    displayName: 'The Architect',
    isBoss: true,
    hp: 600,
    massKg: 14.0,
    radius: 1.35,
    width: 2.70,
    height: 2.70,
    shapeType: 'octagon',
    costWeight: 15,
    aiMachineId: 'boss_the_architect',
    colorPrimary: '#D4AF37',
    colorHighlight: '#FFF0A8',
    colorShadow: '#7D6314',
    soundProfile: 'steel',
    conductive: true,
    magneticSusceptibility: 0.9
  },

  twin_gyro_colossi: {
    id: 'twin_gyro_colossi',
    displayName: 'Twin Gyro Colossi',
    isBoss: true,
    hp: 350,
    massKg: 9.5,
    radius: 1.15,
    width: 2.30,
    height: 2.30,
    shapeType: 'circle',
    costWeight: 15,
    aiMachineId: 'boss_twin_gyro',
    colorPrimary: '#FF7A29',
    colorHighlight: '#FFD199',
    colorShadow: '#9E3E0B',
    soundProfile: 'steel',
    conductive: true,
    magneticSusceptibility: 1.0
  },

  leviathan_prism: {
    id: 'leviathan_prism',
    displayName: 'The Leviathan Prism',
    isBoss: true,
    hp: 500,
    massKg: 11.0,
    radius: 1.25,
    width: 2.50,
    height: 2.50,
    shapeType: 'hexagon',
    costWeight: 15,
    aiMachineId: 'boss_leviathan_prism',
    colorPrimary: '#29E3FF',
    colorHighlight: '#FFFFFF',
    colorShadow: '#12738A',
    soundProfile: 'glass',
    conductive: false,
    magneticSusceptibility: 0.4
  }
};

export const REGULAR_ENEMY_LIST = Object.values(ENEMY_REGISTRY).filter((e) => !e.isBoss);
export const BOSS_ENEMY_LIST = Object.values(ENEMY_REGISTRY).filter((e) => e.isBoss);
