export interface PropDef {
  id: string;
  displayName: string;
  shapeType: 'circle' | 'box' | 'polygon';
  radius: number;
  width: number;
  height: number;
  massKg: number;
  hp: number;
  friction: number;
  restitution: number;
  soundProfile: string;
  conductive: boolean;
  magneticSusceptibility: number;
  maxLifetime: number; // -1 = persistent until destroyed
  colorPrimary: string;
  colorHighlight: string;
  colorShadow: string;
}

export interface ProjectileDef {
  id: string;
  radius: number;
  speed: number;
  damage: number;
  blockDamage: number;
  impulse: number;
  pierceCount: number;
  bounceCount: number;
  maxAgeSec: number;
  gravityScale: number;
  accel: number;
  maxSpeed: number;
  restitution: number;
  massKg: number;
  behaviorId: string;
  statusId: string | null;
  statusAmount: number;
  explosionRadius: number;
  explosionDamage: number;
  explosionImpulse: number;
  color: string;
  trailColor: string;
}

export const PROP_REGISTRY: Record<string, PropDef> = {
  granite_boulder: {
    id: 'granite_boulder',
    displayName: 'Granite Boulder',
    shapeType: 'circle',
    radius: 0.65,
    width: 1.30,
    height: 1.30,
    massKg: 8.5,
    hp: 160,
    friction: 0.72,
    restitution: 0.18,
    soundProfile: 'stone',
    conductive: false,
    magneticSusceptibility: 0.0,
    maxLifetime: 22.0,
    colorPrimary: '#7E8791',
    colorHighlight: '#B0BAC4',
    colorShadow: '#515861'
  },

  green_orb: {
    id: 'green_orb',
    displayName: 'Hyper-Bounce Green Orb',
    shapeType: 'circle',
    radius: 0.50,
    width: 1.0,
    height: 1.0,
    massKg: 1.6,
    hp: 90,
    friction: 0.20,
    restitution: 1.12,
    soundProfile: 'rubber',
    conductive: false,
    magneticSusceptibility: 0.0,
    maxLifetime: 9.0,
    colorPrimary: '#36E875',
    colorHighlight: '#9EFFBE',
    colorShadow: '#169644'
  },

  grand_piano: {
    id: 'grand_piano',
    displayName: 'Grand Slam Piano',
    shapeType: 'box',
    radius: 0.90,
    width: 1.65,
    height: 1.25,
    massKg: 18.0,
    hp: 220,
    friction: 0.65,
    restitution: 0.10,
    soundProfile: 'piano',
    conductive: true,
    magneticSusceptibility: 0.75,
    maxLifetime: 18.0,
    colorPrimary: '#1A1D24',
    colorHighlight: '#474F61',
    colorShadow: '#0E1014'
  },

  containment_cage: {
    id: 'containment_cage',
    displayName: 'Kinetic Containment Cage',
    shapeType: 'box',
    radius: 0.85,
    width: 1.45,
    height: 1.45,
    massKg: 3.2,
    hp: 65,
    friction: 0.60,
    restitution: 0.25,
    soundProfile: 'steel',
    conductive: true,
    magneticSusceptibility: 1.0,
    maxLifetime: 14.0,
    colorPrimary: '#3C434F',
    colorHighlight: '#7D899E',
    colorShadow: '#232830'
  },

  singularity_orb: {
    id: 'singularity_orb',
    displayName: 'Zero-Point Singularity',
    shapeType: 'circle',
    radius: 0.24,
    width: 0.48,
    height: 0.48,
    massKg: 0.8,
    hp: 999,
    friction: 0.4,
    restitution: 0.5,
    soundProfile: 'steel',
    conductive: false,
    magneticSusceptibility: 0.0,
    maxLifetime: 3.2,
    colorPrimary: '#170A29',
    colorHighlight: '#B24BFF',
    colorShadow: '#0A0414'
  },

  sticky_gel_pad: {
    id: 'sticky_gel_pad',
    displayName: 'Hyper-Bounce Gel Pad',
    shapeType: 'box',
    radius: 0.60,
    width: 1.80,
    height: 0.45,
    massKg: 2.0,
    hp: 100,
    friction: 0.2,
    restitution: 1.45,
    soundProfile: 'rubber',
    conductive: false,
    magneticSusceptibility: 0.0,
    maxLifetime: 10.0,
    colorPrimary: '#FF4CA8',
    colorHighlight: '#FFA8D6',
    colorShadow: '#B3246E'
  },

  spider_mine: {
    id: 'spider_mine',
    displayName: 'Clockwork Spider-Mine',
    shapeType: 'circle',
    radius: 0.22,
    width: 0.44,
    height: 0.44,
    massKg: 0.55,
    hp: 10,
    friction: 0.9,
    restitution: 0.2,
    soundProfile: 'steel',
    conductive: true,
    magneticSusceptibility: 0.8,
    maxLifetime: 18.0,
    colorPrimary: '#C99E44',
    colorHighlight: '#FFE08A',
    colorShadow: '#7D5E1E'
  },

  cluster_bomblet: {
    id: 'cluster_bomblet',
    displayName: 'Cluster Micro-Bomblet',
    shapeType: 'circle',
    radius: 0.14,
    width: 0.28,
    height: 0.28,
    massKg: 0.25,
    hp: 10,
    friction: 0.5,
    restitution: 0.65,
    soundProfile: 'steel',
    conductive: false,
    magneticSusceptibility: 0.0,
    maxLifetime: 0.45,
    colorPrimary: '#E84A33',
    colorHighlight: '#FFAE66',
    colorShadow: '#8C2314'
  },

  gravity_crown: {
    id: 'gravity_crown',
    displayName: 'Gravity Crown',
    shapeType: 'box',
    radius: 0.42,
    width: 0.78,
    height: 0.52,
    massKg: 2.0,
    hp: -1,
    friction: 0.75,
    restitution: 0.35,
    soundProfile: 'steel',
    conductive: true,
    magneticSusceptibility: 0.6,
    maxLifetime: -1,
    colorPrimary: '#FFD633',
    colorHighlight: '#FFF4A8',
    colorShadow: '#B5890A'
  }
};

export const PROJECTILE_REGISTRY: Record<string, ProjectileDef> = {
  pistol_bullet: {
    id: 'pistol_bullet',
    radius: 0.09,
    speed: 26.0,
    damage: 14,
    blockDamage: 22,
    impulse: 3.1,
    pierceCount: 0,
    bounceCount: 0,
    maxAgeSec: 1.8,
    gravityScale: 0.08,
    accel: 0,
    maxSpeed: 28.0,
    restitution: 0.2,
    massKg: 0.05,
    behaviorId: 'standard_bullet',
    statusId: null,
    statusAmount: 0,
    explosionRadius: 0,
    explosionDamage: 0,
    explosionImpulse: 0,
    color: '#FFE066',
    trailColor: '#4BE1FF'
  },

  rail_bolt: {
    id: 'rail_bolt',
    radius: 0.12,
    speed: 46.0,
    damage: 38,
    blockDamage: 55,
    impulse: 12.5,
    pierceCount: 1,
    bounceCount: 0,
    maxAgeSec: 1.4,
    gravityScale: 0.0,
    accel: 0,
    maxSpeed: 48.0,
    restitution: 0.1,
    massKg: 0.14,
    behaviorId: 'rail_piercer',
    statusId: null,
    statusAmount: 0,
    explosionRadius: 0,
    explosionDamage: 0,
    explosionImpulse: 0,
    color: '#29E3FF',
    trailColor: '#8CF4FF'
  },

  smg_slug: {
    id: 'smg_slug',
    radius: 0.075,
    speed: 24.0,
    damage: 6,
    blockDamage: 10,
    impulse: 1.4,
    pierceCount: 0,
    bounceCount: 0,
    maxAgeSec: 1.4,
    gravityScale: 0.1,
    accel: 0,
    maxSpeed: 26.0,
    restitution: 0.15,
    massKg: 0.03,
    behaviorId: 'standard_bullet',
    statusId: null,
    statusAmount: 0,
    explosionRadius: 0,
    explosionDamage: 0,
    explosionImpulse: 0,
    color: '#FFB84D',
    trailColor: '#FF7D33'
  },

  bazooka_rocket: {
    id: 'bazooka_rocket',
    radius: 0.18,
    speed: 14.0,
    damage: 18,
    blockDamage: 40,
    impulse: 8.0,
    pierceCount: 0,
    bounceCount: 0,
    maxAgeSec: 3.5,
    gravityScale: 0.15,
    accel: 22.0,
    maxSpeed: 28.0,
    restitution: 0.0,
    massKg: 0.30,
    behaviorId: 'accelerating_rocket',
    statusId: 'BURNING',
    statusAmount: 75,
    explosionRadius: 3.8,
    explosionDamage: 46,
    explosionImpulse: 22.0,
    color: '#E83333',
    trailColor: '#FFB347'
  },

  polymer_blob: {
    id: 'polymer_blob',
    radius: 0.18,
    speed: 16.0,
    damage: 4,
    blockDamage: 2,
    impulse: 2.2,
    pierceCount: 0,
    bounceCount: 0,
    maxAgeSec: 3.0,
    gravityScale: 1.0,
    accel: 0,
    maxSpeed: 24.0,
    restitution: 0.05,
    massKg: 0.12,
    behaviorId: 'polymer_weld_blob',
    statusId: 'POLYMER_WELDED',
    statusAmount: 80,
    explosionRadius: 0,
    explosionDamage: 0,
    explosionImpulse: 0,
    color: '#A8FF35',
    trailColor: '#D6FF8F'
  },

  harpoon_spear: {
    id: 'harpoon_spear',
    radius: 0.14,
    speed: 30.0,
    damage: 16,
    blockDamage: 12,
    impulse: 5.5,
    pierceCount: 0,
    bounceCount: 0,
    maxAgeSec: 4.5,
    gravityScale: 0.18,
    accel: 0,
    maxSpeed: 32.0,
    restitution: 0.0,
    massKg: 0.18,
    behaviorId: 'winch_harpoon',
    statusId: null,
    statusAmount: 0,
    explosionRadius: 0,
    explosionDamage: 0,
    explosionImpulse: 0,
    color: '#C99E44',
    trailColor: '#9C7850'
  },

  frost_plume: {
    id: 'frost_plume',
    radius: 0.22,
    speed: 13.0,
    damage: 2,
    blockDamage: 3,
    impulse: 0.8,
    pierceCount: 0,
    bounceCount: 0,
    maxAgeSec: 0.52,
    gravityScale: 0.05,
    accel: -4.0,
    maxSpeed: 15.0,
    restitution: 0.1,
    massKg: 0.02,
    behaviorId: 'cryo_vapor',
    statusId: 'CRYO_BRITTLE',
    statusAmount: 30,
    explosionRadius: 0,
    explosionDamage: 0,
    explosionImpulse: 0,
    color: '#9BEBFF',
    trailColor: '#E5FAFF'
  },

  polarity_dart: {
    id: 'polarity_dart',
    radius: 0.11,
    speed: 28.0,
    damage: 6,
    blockDamage: 6,
    impulse: 2.0,
    pierceCount: 0,
    bounceCount: 0,
    maxAgeSec: 2.0,
    gravityScale: 0.04,
    accel: 0,
    maxSpeed: 30.0,
    restitution: 0.1,
    massKg: 0.06,
    behaviorId: 'polarity_tag',
    statusId: 'MAGNETIZED_NORTH',
    statusAmount: 100,
    explosionRadius: 0,
    explosionDamage: 0,
    explosionImpulse: 0,
    color: '#FF4757',
    trailColor: '#2EE5FF'
  },

  saw_disc: {
    id: 'saw_disc',
    radius: 0.32,
    speed: 19.0,
    damage: 18,
    blockDamage: 60,
    impulse: 8.0,
    pierceCount: 0,
    bounceCount: 8,
    maxAgeSec: 5.5,
    gravityScale: 0.08,
    accel: 0,
    maxSpeed: 24.0,
    restitution: 0.96,
    massKg: 0.45,
    behaviorId: 'ricochet_saw',
    statusId: null,
    statusAmount: 0,
    explosionRadius: 0,
    explosionDamage: 0,
    explosionImpulse: 0,
    color: '#FF7A29',
    trailColor: '#FFD199'
  },

  gel_lob: {
    id: 'gel_lob',
    radius: 0.22,
    speed: 15.0,
    damage: 4,
    blockDamage: 2,
    impulse: 4.0,
    pierceCount: 0,
    bounceCount: 0,
    maxAgeSec: 3.0,
    gravityScale: 0.85,
    accel: 0,
    maxSpeed: 22.0,
    restitution: 0.1,
    massKg: 0.25,
    behaviorId: 'spawn_gel_pad',
    statusId: null,
    statusAmount: 0,
    explosionRadius: 0,
    explosionDamage: 0,
    explosionImpulse: 0,
    color: '#FF4CA8',
    trailColor: '#FFA8D6'
  },

  portal_bolt: {
    id: 'portal_bolt',
    radius: 0.12,
    speed: 36.0,
    damage: 0,
    blockDamage: 0,
    impulse: 0,
    pierceCount: 0,
    bounceCount: 0,
    maxAgeSec: 1.5,
    gravityScale: 0.0,
    accel: 0,
    maxSpeed: 38.0,
    restitution: 0.0,
    massKg: 0.02,
    behaviorId: 'open_portal',
    statusId: null,
    statusAmount: 0,
    explosionRadius: 0,
    explosionDamage: 0,
    explosionImpulse: 0,
    color: '#29E3FF',
    trailColor: '#FF9429'
  },

  sniper_enemy_bolt: {
    id: 'sniper_enemy_bolt',
    radius: 0.11,
    speed: 40.0,
    damage: 24,
    blockDamage: 32,
    impulse: 10.0,
    pierceCount: 0,
    bounceCount: 0,
    maxAgeSec: 1.5,
    gravityScale: 0.0,
    accel: 0,
    maxSpeed: 42.0,
    restitution: 0.0,
    massKg: 0.10,
    behaviorId: 'standard_bullet',
    statusId: null,
    statusAmount: 0,
    explosionRadius: 0,
    explosionDamage: 0,
    explosionImpulse: 0,
    color: '#FF3B5C',
    trailColor: '#FF8AA1'
  }
};
