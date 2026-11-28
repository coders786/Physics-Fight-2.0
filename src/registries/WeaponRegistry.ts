export interface VisualPartDef {
  shape: 'rect' | 'circle' | 'polygon';
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  highlight?: string;
}

export type WeaponCategory =
  | 'ballistic'
  | 'launcher'
  | 'beam'
  | 'summoner'
  | 'melee'
  | 'tether'
  | 'field'
  | 'portal';

export type WeaponFireMode = 'semi' | 'auto' | 'hold_charge' | 'continuous';

export interface WeaponDef {
  id: string;
  displayName: string;
  shortBadge: string;
  category: WeaponCategory;
  weightMassKg: number;
  mountOffset: [number, number];
  muzzleOffset: [number, number];
  maxAmmo: number; // -1 = infinite or energy-driven
  reloadDurationSec: number;
  fireCooldownSec: number;
  energyCost: number;
  recoilImpulse: number;
  fireMode: WeaponFireMode;
  maxChargeSec: number;
  firePatternId: string;
  projectileId: string | null;
  summonPropPool: Array<{ propId: string; weight: number }> | null;
  spreadDegrees: number;
  projectilesPerShot: number;
  statusAppliedOnHit: { statusId: string; amount: number } | null;
  visualBlueprint: {
    parts: VisualPartDef[];
    recoilSlideM: number;
    ejectShellType: string | null;
    muzzleFlashStyle: string;
    primaryColor: string;
    accentColor: string;
    lengthM: number;
    heightM: number;
  };
}

export const WEAPON_REGISTRY: Record<string, WeaponDef> = {
  p9_pistol: {
    id: 'p9_pistol',
    displayName: 'P-9 Kinetic Pistol',
    shortBadge: 'P9',
    category: 'ballistic',
    weightMassKg: 0.08,
    mountOffset: [0.42, 0.0],
    muzzleOffset: [0.54, -0.06],
    maxAmmo: 12,
    reloadDurationSec: 1.1,
    fireCooldownSec: 0.20,
    energyCost: 0,
    recoilImpulse: 1.8,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'ballistic_single',
    projectileId: 'pistol_bullet',
    summonPropPool: null,
    spreadDegrees: 1.5,
    projectilesPerShot: 1,
    statusAppliedOnHit: null,
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.14, y: -0.07, w: 0.54, h: 0.14, color: '#8E99A6', highlight: '#C2CCD6' },
        { shape: 'rect', x: 0.02, y: 0.04, w: 0.14, h: 0.18, color: '#232830' },
        { shape: 'circle', x: 0.36, y: -0.10, w: 0.05, h: 0.05, color: '#4BE1FF' }
      ],
      recoilSlideM: 0.12,
      ejectShellType: 'brass',
      muzzleFlashStyle: 'cyan_star',
      primaryColor: '#8E99A6',
      accentColor: '#4BE1FF',
      lengthM: 0.54,
      heightM: 0.22
    }
  },

  l40_rail_sniper: {
    id: 'l40_rail_sniper',
    displayName: 'L-40 Rail-Sniper',
    shortBadge: 'L40',
    category: 'ballistic',
    weightMassKg: 0.28,
    mountOffset: [0.32, 0.0],
    muzzleOffset: [1.10, -0.04],
    maxAmmo: 4,
    reloadDurationSec: 1.9,
    fireCooldownSec: 0.85,
    energyCost: 0,
    recoilImpulse: 7.5,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'rail_sniper_shot',
    projectileId: 'rail_bolt',
    summonPropPool: null,
    spreadDegrees: 0.0,
    projectilesPerShot: 1,
    statusAppliedOnHit: null,
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.35, y: -0.08, w: 1.18, h: 0.20, color: '#363E4A', highlight: '#5B677A' },
        { shape: 'rect', x: 0.55, y: -0.12, w: 0.55, h: 0.06, color: '#29E3FF' },
        { shape: 'rect', x: 0.55, y: 0.06, w: 0.55, h: 0.06, color: '#29E3FF' },
        { shape: 'rect', x: 0.22, y: -0.18, w: 0.26, h: 0.08, color: '#E83333' }
      ],
      recoilSlideM: 0.18,
      ejectShellType: 'rail_cap',
      muzzleFlashStyle: 'pink_orange',
      primaryColor: '#363E4A',
      accentColor: '#29E3FF',
      lengthM: 1.18,
      heightM: 0.24
    }
  },

  v12_smg: {
    id: 'v12_smg',
    displayName: 'V-12 Recoil SMG',
    shortBadge: 'V12',
    category: 'ballistic',
    weightMassKg: 0.14,
    mountOffset: [0.38, 0.02],
    muzzleOffset: [0.58, -0.05],
    maxAmmo: 28,
    reloadDurationSec: 1.35,
    fireCooldownSec: 0.075,
    energyCost: 0,
    recoilImpulse: 1.1,
    fireMode: 'auto',
    maxChargeSec: 0,
    firePatternId: 'smg_burst',
    projectileId: 'smg_slug',
    summonPropPool: null,
    spreadDegrees: 6.5,
    projectilesPerShot: 1,
    statusAppliedOnHit: null,
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.20, y: -0.08, w: 0.48, h: 0.18, color: '#4E5847', highlight: '#718068' },
        { shape: 'rect', x: 0.22, y: 0.08, w: 0.10, h: 0.22, color: '#2A2F36' }
      ],
      recoilSlideM: 0.08,
      ejectShellType: 'brass',
      muzzleFlashStyle: 'amber_spark',
      primaryColor: '#4E5847',
      accentColor: '#FFB84D',
      lengthM: 0.48,
      heightM: 0.34
    }
  },

  b88_bazooka: {
    id: 'b88_bazooka',
    displayName: 'B-88 Blast Bazooka',
    shortBadge: 'B88',
    category: 'launcher',
    weightMassKg: 0.35,
    mountOffset: [0.20, -0.06],
    muzzleOffset: [0.88, -0.06],
    maxAmmo: 3,
    reloadDurationSec: 2.2,
    fireCooldownSec: 0.95,
    energyCost: 0,
    recoilImpulse: 10.5,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'rocket_launcher',
    projectileId: 'bazooka_rocket',
    summonPropPool: null,
    spreadDegrees: 0.5,
    projectilesPerShot: 1,
    statusAppliedOnHit: { statusId: 'BURNING', amount: 75 },
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.25, y: -0.14, w: 0.96, h: 0.28, color: '#5E7A47', highlight: '#85A868' },
        { shape: 'rect', x: -0.25, y: -0.17, w: 0.14, h: 0.34, color: '#C99E44' },
        { shape: 'circle', x: 0.74, y: 0, w: 0.14, h: 0.14, color: '#E83333' }
      ],
      recoilSlideM: 0.22,
      ejectShellType: null,
      muzzleFlashStyle: 'blast_ring',
      primaryColor: '#5E7A47',
      accentColor: '#E83333',
      lengthM: 1.06,
      heightM: 0.32
    }
  },

  matter_staff: {
    id: 'matter_staff',
    displayName: 'Arcane Matter-Staff',
    shortBadge: 'STF',
    category: 'summoner',
    weightMassKg: 0.12,
    mountOffset: [0.34, 0.0],
    muzzleOffset: [1.05, 0.0],
    maxAmmo: -1,
    reloadDurationSec: 0,
    fireCooldownSec: 0.55,
    energyCost: 1.0,
    recoilImpulse: 2.4,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'matter_staff_summon',
    projectileId: null,
    summonPropPool: [
      { propId: 'granite_boulder', weight: 1 },
      { propId: 'green_orb', weight: 1 },
      { propId: 'grand_piano', weight: 1 },
      { propId: 'containment_cage', weight: 1 }
    ],
    spreadDegrees: 0,
    projectilesPerShot: 1,
    statusAppliedOnHit: null,
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.35, y: -0.05, w: 0.88, h: 0.10, color: '#7A4E2D', highlight: '#A87045' },
        { shape: 'circle', x: 0.85, y: 0, w: 0.18, h: 0.18, color: '#3DF5C8' }
      ],
      recoilSlideM: 0.10,
      ejectShellType: null,
      muzzleFlashStyle: 'cyan_arc',
      primaryColor: '#7A4E2D',
      accentColor: '#3DF5C8',
      lengthM: 1.0,
      heightM: 0.22
    }
  },

  grand_piano: {
    id: 'grand_piano',
    displayName: 'Grand Slam Piano Baton',
    shortBadge: 'PNO',
    category: 'summoner',
    weightMassKg: 0.10,
    mountOffset: [0.36, 0.0],
    muzzleOffset: [0.80, 0.0],
    maxAmmo: 3,
    reloadDurationSec: 2.4,
    fireCooldownSec: 1.4,
    energyCost: 0.5,
    recoilImpulse: 1.2,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'piano_dropper',
    projectileId: null,
    summonPropPool: [{ propId: 'grand_piano', weight: 1 }],
    spreadDegrees: 0,
    projectilesPerShot: 1,
    statusAppliedOnHit: { statusId: 'ACOUSTIC_DAZED', amount: 100 },
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.30, y: -0.04, w: 0.62, h: 0.07, color: '#1A1D24', highlight: '#4F5769' },
        { shape: 'circle', x: 0.05, y: 0, w: 0.12, h: 0.12, color: '#D4AF37' }
      ],
      recoilSlideM: 0.10,
      ejectShellType: null,
      muzzleFlashStyle: 'gold_spark',
      primaryColor: '#1A1D24',
      accentColor: '#D4AF37',
      lengthM: 0.65,
      heightM: 0.14
    }
  },

  containment_cage: {
    id: 'containment_cage',
    displayName: 'Kinetic Containment Cage',
    shortBadge: 'CGE',
    category: 'launcher',
    weightMassKg: 0.25,
    mountOffset: [0.34, 0.0],
    muzzleOffset: [0.85, 0.0],
    maxAmmo: 3,
    reloadDurationSec: 2.0,
    fireCooldownSec: 0.75,
    energyCost: 0,
    recoilImpulse: 4.5,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'cage_launcher',
    projectileId: null,
    summonPropPool: [{ propId: 'containment_cage', weight: 1 }],
    spreadDegrees: 0,
    projectilesPerShot: 1,
    statusAppliedOnHit: null,
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.25, y: -0.14, w: 0.66, h: 0.28, color: '#3C434F', highlight: '#6E7A8F' },
        { shape: 'circle', x: 0.50, y: -0.14, w: 0.08, h: 0.08, color: '#38F274' }
      ],
      recoilSlideM: 0.14,
      ejectShellType: null,
      muzzleFlashStyle: 'green_ring',
      primaryColor: '#3C434F',
      accentColor: '#38F274',
      lengthM: 0.72,
      heightM: 0.30
    }
  },

  green_orb: {
    id: 'green_orb',
    displayName: 'Hyper-Bounce Orb Cannon',
    shortBadge: 'ORB',
    category: 'launcher',
    weightMassKg: 0.18,
    mountOffset: [0.34, 0.0],
    muzzleOffset: [0.85, 0.0],
    maxAmmo: 5,
    reloadDurationSec: 1.6,
    fireCooldownSec: 0.45,
    energyCost: 0,
    recoilImpulse: 3.5,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'orb_launcher',
    projectileId: null,
    summonPropPool: [{ propId: 'green_orb', weight: 1 }],
    spreadDegrees: 0,
    projectilesPerShot: 1,
    statusAppliedOnHit: null,
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.24, y: -0.13, w: 0.62, h: 0.26, color: '#2F4A3B', highlight: '#4C7A60' },
        { shape: 'circle', x: 0.56, y: 0, w: 0.18, h: 0.18, color: '#36E875' }
      ],
      recoilSlideM: 0.12,
      ejectShellType: null,
      muzzleFlashStyle: 'emerald_ring',
      primaryColor: '#2F4A3B',
      accentColor: '#36E875',
      lengthM: 0.68,
      heightM: 0.28
    }
  },

  granite_boulder: {
    id: 'granite_boulder',
    displayName: 'Granite Boulder Catapult',
    shortBadge: 'BLD',
    category: 'launcher',
    weightMassKg: 0.32,
    mountOffset: [0.32, 0.0],
    muzzleOffset: [0.90, -0.05],
    maxAmmo: 3,
    reloadDurationSec: 2.0,
    fireCooldownSec: 0.85,
    energyCost: 0,
    recoilImpulse: 6.5,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'boulder_catapult',
    projectileId: null,
    summonPropPool: [{ propId: 'granite_boulder', weight: 1 }],
    spreadDegrees: 0,
    projectilesPerShot: 1,
    statusAppliedOnHit: null,
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.26, y: -0.12, w: 0.72, h: 0.24, color: '#6E553D', highlight: '#997858' },
        { shape: 'circle', x: 0.60, y: 0, w: 0.22, h: 0.22, color: '#7E8791' }
      ],
      recoilSlideM: 0.16,
      ejectShellType: null,
      muzzleFlashStyle: 'dust_puff',
      primaryColor: '#6E553D',
      accentColor: '#7E8791',
      lengthM: 0.76,
      heightM: 0.30
    }
  },

  gravity_tether: {
    id: 'gravity_tether',
    displayName: 'G-9 Gravity Tether Gun',
    shortBadge: 'G9',
    category: 'tether',
    weightMassKg: 0.18,
    mountOffset: [0.34, 0.0],
    muzzleOffset: [0.84, 0.0],
    maxAmmo: -1,
    reloadDurationSec: 0,
    fireCooldownSec: 0.1,
    energyCost: 0.35,
    recoilImpulse: 0,
    fireMode: 'hold_charge',
    maxChargeSec: 1.0,
    firePatternId: 'gravity_tether_beam',
    projectileId: null,
    summonPropPool: null,
    spreadDegrees: 0,
    projectilesPerShot: 0,
    statusAppliedOnHit: null,
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.24, y: -0.12, w: 0.68, h: 0.24, color: '#E9EEF5', highlight: '#FFFFFF' },
        { shape: 'circle', x: 0.64, y: 0, w: 0.14, h: 0.14, color: '#FF4CE6' }
      ],
      recoilSlideM: 0.06,
      ejectShellType: null,
      muzzleFlashStyle: 'magenta_ring',
      primaryColor: '#E9EEF5',
      accentColor: '#FF4CE6',
      lengthM: 0.78,
      heightM: 0.36
    }
  },

  polymer_mortar: {
    id: 'polymer_mortar',
    displayName: 'Polymer-X Foam Mortar',
    shortBadge: 'PLY',
    category: 'launcher',
    weightMassKg: 0.20,
    mountOffset: [0.34, 0.0],
    muzzleOffset: [0.78, -0.04],
    maxAmmo: 8,
    reloadDurationSec: 1.5,
    fireCooldownSec: 0.30,
    energyCost: 0,
    recoilImpulse: 2.2,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'ballistic_single',
    projectileId: 'polymer_blob',
    summonPropPool: null,
    spreadDegrees: 2.0,
    projectilesPerShot: 1,
    statusAppliedOnHit: { statusId: 'POLYMER_WELDED', amount: 80 },
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.22, y: -0.14, w: 0.64, h: 0.28, color: '#F2C92E', highlight: '#FFE678' },
        { shape: 'circle', x: 0.26, y: -0.18, w: 0.18, h: 0.18, color: '#A8FF35' }
      ],
      recoilSlideM: 0.10,
      ejectShellType: null,
      muzzleFlashStyle: 'lime_splat',
      primaryColor: '#F2C92E',
      accentColor: '#A8FF35',
      lengthM: 0.68,
      heightM: 0.40
    }
  },

  winch_harpoon: {
    id: 'winch_harpoon',
    displayName: 'Winch-Line Harpoon',
    shortBadge: 'HRP',
    category: 'tether',
    weightMassKg: 0.22,
    mountOffset: [0.32, 0.0],
    muzzleOffset: [0.88, -0.02],
    maxAmmo: 1,
    reloadDurationSec: 1.0,
    fireCooldownSec: 0.40,
    energyCost: 0,
    recoilImpulse: 3.0,
    fireMode: 'hold_charge',
    maxChargeSec: 0,
    firePatternId: 'winch_harpoon_fire',
    projectileId: 'harpoon_spear',
    summonPropPool: null,
    spreadDegrees: 0,
    projectilesPerShot: 1,
    statusAppliedOnHit: null,
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.26, y: -0.10, w: 0.78, h: 0.20, color: '#78482A', highlight: '#A86B43' },
        { shape: 'circle', x: 0.26, y: 0.12, w: 0.16, h: 0.16, color: '#C99E44' }
      ],
      recoilSlideM: 0.14,
      ejectShellType: null,
      muzzleFlashStyle: 'brass_spark',
      primaryColor: '#78482A',
      accentColor: '#C99E44',
      lengthM: 0.82,
      heightM: 0.30
    }
  },

  singularity_grenade: {
    id: 'singularity_grenade',
    displayName: 'Zero-Point Singularity',
    shortBadge: 'SNG',
    category: 'launcher',
    weightMassKg: 0.20,
    mountOffset: [0.34, 0.0],
    muzzleOffset: [0.72, -0.04],
    maxAmmo: 2,
    reloadDurationSec: 2.6,
    fireCooldownSec: 1.0,
    energyCost: 0,
    recoilImpulse: 2.8,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'singularity_lob',
    projectileId: null,
    summonPropPool: [{ propId: 'singularity_orb', weight: 1 }],
    spreadDegrees: 0,
    projectilesPerShot: 1,
    statusAppliedOnHit: null,
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.22, y: -0.12, w: 0.56, h: 0.24, color: '#C99E44', highlight: '#FFE08A' },
        { shape: 'circle', x: 0.56, y: 0, w: 0.20, h: 0.20, color: '#170A29' }
      ],
      recoilSlideM: 0.12,
      ejectShellType: null,
      muzzleFlashStyle: 'violet_ring',
      primaryColor: '#C99E44',
      accentColor: '#B24BFF',
      lengthM: 0.62,
      heightM: 0.32
    }
  },

  portal_gun: {
    id: 'portal_gun',
    displayName: 'Dual Momentum Portal Gun',
    shortBadge: 'PRT',
    category: 'portal',
    weightMassKg: 0.16,
    mountOffset: [0.34, 0.0],
    muzzleOffset: [0.85, 0.0],
    maxAmmo: -1,
    reloadDurationSec: 0,
    fireCooldownSec: 0.40,
    energyCost: 0.8,
    recoilImpulse: 1.2,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'portal_emitter',
    projectileId: 'portal_bolt',
    summonPropPool: null,
    spreadDegrees: 0,
    projectilesPerShot: 1,
    statusAppliedOnHit: null,
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.24, y: -0.13, w: 0.72, h: 0.26, color: '#ECEFF4', highlight: '#FFFFFF' },
        { shape: 'circle', x: 0.42, y: 0, w: 0.14, h: 0.14, color: '#29E3FF' }
      ],
      recoilSlideM: 0.08,
      ejectShellType: null,
      muzzleFlashStyle: 'portal_flash',
      primaryColor: '#ECEFF4',
      accentColor: '#29E3FF',
      lengthM: 0.80,
      heightM: 0.34
    }
  },

  vortex_wind_cannon: {
    id: 'vortex_wind_cannon',
    displayName: 'Vortex Wind-Cannon',
    shortBadge: 'WND',
    category: 'field',
    weightMassKg: 0.22,
    mountOffset: [0.32, 0.0],
    muzzleOffset: [0.88, 0.0],
    maxAmmo: -1,
    reloadDurationSec: 0,
    fireCooldownSec: 0.15,
    energyCost: 0.6,
    recoilImpulse: 6.5,
    fireMode: 'hold_charge',
    maxChargeSec: 0.8,
    firePatternId: 'vortex_wind_blast',
    projectileId: null,
    summonPropPool: null,
    spreadDegrees: 0,
    projectilesPerShot: 0,
    statusAppliedOnHit: null,
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.25, y: -0.18, w: 0.78, h: 0.36, color: '#58A8B8', highlight: '#9BE1EE' },
        { shape: 'rect', x: 0.64, y: -0.22, w: 0.12, h: 0.44, color: '#C99E44' }
      ],
      recoilSlideM: 0.14,
      ejectShellType: null,
      muzzleFlashStyle: 'wind_ring',
      primaryColor: '#58A8B8',
      accentColor: '#E2FAFF',
      lengthM: 0.84,
      heightM: 0.46
    }
  },

  ln2_frost_blaster: {
    id: 'ln2_frost_blaster',
    displayName: 'LN2 Frost Blaster',
    shortBadge: 'LN2',
    category: 'ballistic',
    weightMassKg: 0.18,
    mountOffset: [0.34, 0.0],
    muzzleOffset: [0.80, -0.03],
    maxAmmo: 40,
    reloadDurationSec: 1.6,
    fireCooldownSec: 0.10,
    energyCost: 0,
    recoilImpulse: 0.6,
    fireMode: 'continuous',
    maxChargeSec: 0,
    firePatternId: 'ballistic_single',
    projectileId: 'frost_plume',
    summonPropPool: null,
    spreadDegrees: 8.0,
    projectilesPerShot: 1,
    statusAppliedOnHit: { statusId: 'CRYO_BRITTLE', amount: 30 },
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.22, y: -0.12, w: 0.72, h: 0.24, color: '#E8F4FA', highlight: '#FFFFFF' },
        { shape: 'rect', x: 0.18, y: -0.20, w: 0.32, h: 0.12, color: '#7DE2FF' }
      ],
      recoilSlideM: 0.04,
      ejectShellType: null,
      muzzleFlashStyle: 'frost_puff',
      primaryColor: '#E8F4FA',
      accentColor: '#7DE2FF',
      lengthM: 0.76,
      heightM: 0.34
    }
  },

  thermite_torch: {
    id: 'thermite_torch',
    displayName: 'Thermite Weld-Torch',
    shortBadge: 'THM',
    category: 'beam',
    weightMassKg: 0.20,
    mountOffset: [0.34, 0.0],
    muzzleOffset: [0.88, -0.02],
    maxAmmo: 50,
    reloadDurationSec: 1.5,
    fireCooldownSec: 0.066,
    energyCost: 0,
    recoilImpulse: 0.3,
    fireMode: 'continuous',
    maxChargeSec: 2.5,
    firePatternId: 'thermite_cutting_beam',
    projectileId: null,
    summonPropPool: null,
    spreadDegrees: 0,
    projectilesPerShot: 0,
    statusAppliedOnHit: { statusId: 'BURNING', amount: 25 },
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.26, y: -0.10, w: 0.80, h: 0.20, color: '#2E3440', highlight: '#B86B35' },
        { shape: 'circle', x: 0.70, y: 0, w: 0.10, h: 0.10, color: '#4BE1FF' }
      ],
      recoilSlideM: 0.02,
      ejectShellType: null,
      muzzleFlashStyle: 'plasma_torch',
      primaryColor: '#2E3440',
      accentColor: '#FF8A2B',
      lengthM: 0.84,
      heightM: 0.28
    }
  },

  tesla_arc_cannon: {
    id: 'tesla_arc_cannon',
    displayName: 'Tesla Arc Cannon',
    shortBadge: 'TSL',
    category: 'beam',
    weightMassKg: 0.24,
    mountOffset: [0.32, 0.0],
    muzzleOffset: [0.92, 0.0],
    maxAmmo: 6,
    reloadDurationSec: 1.8,
    fireCooldownSec: 0.50,
    energyCost: 0,
    recoilImpulse: 3.2,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'tesla_chain_lightning',
    projectileId: null,
    summonPropPool: null,
    spreadDegrees: 0,
    projectilesPerShot: 0,
    statusAppliedOnHit: { statusId: 'ELECTRIFIED', amount: 100 },
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.28, y: -0.12, w: 0.84, h: 0.24, color: '#B86B35', highlight: '#E59B62' },
        { shape: 'rect', x: 0.44, y: -0.18, w: 0.08, h: 0.36, color: '#3BF2FF' },
        { shape: 'rect', x: 0.60, y: -0.18, w: 0.08, h: 0.36, color: '#3BF2FF' }
      ],
      recoilSlideM: 0.10,
      ejectShellType: null,
      muzzleFlashStyle: 'lightning_arc',
      primaryColor: '#B86B35',
      accentColor: '#3BF2FF',
      lengthM: 0.88,
      heightM: 0.36
    }
  },

  polarity_inductor: {
    id: 'polarity_inductor',
    displayName: 'Polarity Rail-Inductor',
    shortBadge: 'MAG',
    category: 'ballistic',
    weightMassKg: 0.20,
    mountOffset: [0.34, 0.0],
    muzzleOffset: [0.85, 0.0],
    maxAmmo: 8,
    reloadDurationSec: 1.5,
    fireCooldownSec: 0.35,
    energyCost: 0,
    recoilImpulse: 2.0,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'polarity_dart_shot',
    projectileId: 'polarity_dart',
    summonPropPool: null,
    spreadDegrees: 0.5,
    projectilesPerShot: 1,
    statusAppliedOnHit: { statusId: 'MAGNETIZED_NORTH', amount: 100 },
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.22, y: -0.14, w: 0.64, h: 0.12, color: '#FF4757', highlight: '#FF8A94' },
        { shape: 'rect', x: 0.22, y: 0.02, w: 0.64, h: 0.12, color: '#2EE5FF', highlight: '#94F4FF' }
      ],
      recoilSlideM: 0.09,
      ejectShellType: null,
      muzzleFlashStyle: 'magnet_flash',
      primaryColor: '#FF4757',
      accentColor: '#2EE5FF',
      lengthM: 0.82,
      heightM: 0.36
    }
  },

  prism_mirror_laser: {
    id: 'prism_mirror_laser',
    displayName: 'Prism Mirror Laser',
    shortBadge: 'PRM',
    category: 'beam',
    weightMassKg: 0.16,
    mountOffset: [0.34, 0.0],
    muzzleOffset: [0.84, 0.0],
    maxAmmo: 5,
    reloadDurationSec: 1.7,
    fireCooldownSec: 0.60,
    energyCost: 0,
    recoilImpulse: 1.5,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'prism_bounce_laser',
    projectileId: null,
    summonPropPool: null,
    spreadDegrees: 0,
    projectilesPerShot: 0,
    statusAppliedOnHit: null,
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.24, y: -0.11, w: 0.74, h: 0.22, color: '#DCE5F2', highlight: '#FFFFFF' },
        { shape: 'circle', x: 0.54, y: 0, w: 0.16, h: 0.16, color: '#FF42B3' }
      ],
      recoilSlideM: 0.06,
      ejectShellType: null,
      muzzleFlashStyle: 'prism_flash',
      primaryColor: '#DCE5F2',
      accentColor: '#FF42B3',
      lengthM: 0.78,
      heightM: 0.28
    }
  },

  seismic_piledriver: {
    id: 'seismic_piledriver',
    displayName: 'Seismic Piledriver',
    shortBadge: 'RAM',
    category: 'melee',
    weightMassKg: 0.32,
    mountOffset: [0.36, 0.0],
    muzzleOffset: [1.05, 0.0],
    maxAmmo: -1,
    reloadDurationSec: 0,
    fireCooldownSec: 0.65,
    energyCost: 0,
    recoilImpulse: 0,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'piledriver_ram',
    projectileId: null,
    summonPropPool: null,
    spreadDegrees: 0,
    projectilesPerShot: 0,
    statusAppliedOnHit: null,
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.26, y: -0.18, w: 0.76, h: 0.36, color: '#F5B82E', highlight: '#FFE07D' },
        { shape: 'rect', x: 0.68, y: -0.22, w: 0.22, h: 0.44, color: '#B4C3D9' }
      ],
      recoilSlideM: -0.35, // pistons forward!
      ejectShellType: null,
      muzzleFlashStyle: 'shock_lines',
      primaryColor: '#F5B82E',
      accentColor: '#14181F',
      lengthM: 0.95,
      heightM: 0.48
    }
  },

  wrecking_flail: {
    id: 'wrecking_flail',
    displayName: 'Wrecking Ball Chain Flail',
    shortBadge: 'FLI',
    category: 'melee',
    weightMassKg: 0.28,
    mountOffset: [0.42, 0.0],
    muzzleOffset: [0.75, 0.0],
    maxAmmo: -1,
    reloadDurationSec: 0,
    fireCooldownSec: 0.35,
    energyCost: 0,
    recoilImpulse: 0,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'flail_whip_swing',
    projectileId: null,
    summonPropPool: null,
    spreadDegrees: 0,
    projectilesPerShot: 0,
    statusAppliedOnHit: null,
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.18, y: -0.07, w: 0.48, h: 0.14, color: '#3C434F', highlight: '#6E7A8F' },
        { shape: 'circle', x: 0.45, y: 0, w: 0.14, h: 0.14, color: '#232830' }
      ],
      recoilSlideM: 0.08,
      ejectShellType: null,
      muzzleFlashStyle: 'spark',
      primaryColor: '#3C434F',
      accentColor: '#FF5E5B',
      lengthM: 0.55,
      heightM: 0.22
    }
  },

  flux_katana: {
    id: 'flux_katana',
    displayName: 'Magnetic Flux Katana',
    shortBadge: 'KTN',
    category: 'melee',
    weightMassKg: 0.10,
    mountOffset: [0.36, 0.0],
    muzzleOffset: [1.08, 0.0],
    maxAmmo: -1,
    reloadDurationSec: 0,
    fireCooldownSec: 0.28,
    energyCost: 0,
    recoilImpulse: 0,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'katana_parry_slash',
    projectileId: null,
    summonPropPool: null,
    spreadDegrees: 0,
    projectilesPerShot: 0,
    statusAppliedOnHit: null,
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.06, y: -0.05, w: 0.26, h: 0.10, color: '#1A1D24' },
        { shape: 'rect', x: 0.54, y: -0.04, w: 0.80, h: 0.08, color: '#29E3FF', highlight: '#FFFFFF' }
      ],
      recoilSlideM: -0.18,
      ejectShellType: null,
      muzzleFlashStyle: 'cyan_arc',
      primaryColor: '#1A1D24',
      accentColor: '#29E3FF',
      lengthM: 1.05,
      heightM: 0.16
    }
  },

  ricochet_ripper: {
    id: 'ricochet_ripper',
    displayName: 'Ricochet Ripper',
    shortBadge: 'SAW',
    category: 'launcher',
    weightMassKg: 0.20,
    mountOffset: [0.34, 0.0],
    muzzleOffset: [0.76, 0.0],
    maxAmmo: 5,
    reloadDurationSec: 1.7,
    fireCooldownSec: 0.45,
    energyCost: 0,
    recoilImpulse: 2.6,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'ballistic_single',
    projectileId: 'saw_disc',
    summonPropPool: null,
    spreadDegrees: 0.5,
    projectilesPerShot: 1,
    statusAppliedOnHit: null,
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.20, y: -0.15, w: 0.58, h: 0.30, color: '#FF7A29', highlight: '#FFAE7A' },
        { shape: 'circle', x: 0.48, y: 0, w: 0.26, h: 0.26, color: '#C2CCD6' }
      ],
      recoilSlideM: 0.10,
      ejectShellType: null,
      muzzleFlashStyle: 'amber_spark',
      primaryColor: '#FF7A29',
      accentColor: '#C2CCD6',
      lengthM: 0.64,
      heightM: 0.42
    }
  },

  bouncy_gel_lobber: {
    id: 'bouncy_gel_lobber',
    displayName: 'Bouncy Gel Lobber',
    shortBadge: 'GEL',
    category: 'launcher',
    weightMassKg: 0.18,
    mountOffset: [0.34, 0.0],
    muzzleOffset: [0.78, -0.04],
    maxAmmo: 4,
    reloadDurationSec: 1.8,
    fireCooldownSec: 0.55,
    energyCost: 0,
    recoilImpulse: 2.2,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'ballistic_single',
    projectileId: 'gel_lob',
    summonPropPool: null,
    spreadDegrees: 1.0,
    projectilesPerShot: 1,
    statusAppliedOnHit: null,
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.22, y: -0.13, w: 0.66, h: 0.26, color: '#FF4CA8', highlight: '#FFA8D6' },
        { shape: 'circle', x: 0.24, y: -0.18, w: 0.18, h: 0.18, color: '#FF85C5' }
      ],
      recoilSlideM: 0.10,
      ejectShellType: null,
      muzzleFlashStyle: 'pink_ring',
      primaryColor: '#FF4CA8',
      accentColor: '#FFA8D6',
      lengthM: 0.72,
      heightM: 0.38
    }
  },

  sonic_megaphone: {
    id: 'sonic_megaphone',
    displayName: 'Sonic Pressure Megaphone',
    shortBadge: 'SNC',
    category: 'field',
    weightMassKg: 0.16,
    mountOffset: [0.34, 0.0],
    muzzleOffset: [0.78, 0.0],
    maxAmmo: 6,
    reloadDurationSec: 1.6,
    fireCooldownSec: 0.45,
    energyCost: 0,
    recoilImpulse: 6.0,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'sonic_cone_blast',
    projectileId: null,
    summonPropPool: null,
    spreadDegrees: 0,
    projectilesPerShot: 0,
    statusAppliedOnHit: { statusId: 'ACOUSTIC_DAZED', amount: 100 },
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.18, y: -0.10, w: 0.42, h: 0.20, color: '#C7343A', highlight: '#F06A6F' },
        { shape: 'rect', x: 0.48, y: -0.19, w: 0.24, h: 0.38, color: '#D4AF37', highlight: '#FFE484' }
      ],
      recoilSlideM: 0.14,
      ejectShellType: null,
      muzzleFlashStyle: 'sonic_rings',
      primaryColor: '#C7343A',
      accentColor: '#D4AF37',
      lengthM: 0.68,
      heightM: 0.44
    }
  },

  gravity_mallet: {
    id: 'gravity_mallet',
    displayName: 'Gravity-Inversion Mallet',
    shortBadge: 'MLT',
    category: 'melee',
    weightMassKg: 0.26,
    mountOffset: [0.34, 0.0],
    muzzleOffset: [0.95, 0.0],
    maxAmmo: -1,
    reloadDurationSec: 0,
    fireCooldownSec: 0.70,
    energyCost: 0,
    recoilImpulse: 0,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'gravity_mallet_swing',
    projectileId: null,
    summonPropPool: null,
    spreadDegrees: 0,
    projectilesPerShot: 0,
    statusAppliedOnHit: { statusId: 'ZERO_G_FLOAT', amount: 100 },
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.30, y: -0.05, w: 0.72, h: 0.10, color: '#3E2B5C' },
        { shape: 'rect', x: 0.68, y: -0.22, w: 0.28, h: 0.44, color: '#6E35B8', highlight: '#D06BFF' }
      ],
      recoilSlideM: -0.16,
      ejectShellType: null,
      muzzleFlashStyle: 'violet_ring',
      primaryColor: '#3E2B5C',
      accentColor: '#D06BFF',
      lengthM: 0.98,
      heightM: 0.44
    }
  },

  cluster_mine_layer: {
    id: 'cluster_mine_layer',
    displayName: 'Clockwork Cluster Mine-Layer',
    shortBadge: 'MIN',
    category: 'launcher',
    weightMassKg: 0.18,
    mountOffset: [0.34, 0.0],
    muzzleOffset: [0.76, 0.0],
    maxAmmo: 4,
    reloadDurationSec: 2.0,
    fireCooldownSec: 0.50,
    energyCost: 0,
    recoilImpulse: 2.0,
    fireMode: 'semi',
    maxChargeSec: 0,
    firePatternId: 'mine_launcher',
    projectileId: null,
    summonPropPool: [{ propId: 'spider_mine', weight: 1 }],
    spreadDegrees: 0,
    projectilesPerShot: 1,
    statusAppliedOnHit: null,
    visualBlueprint: {
      parts: [
        { shape: 'rect', x: 0.22, y: -0.13, w: 0.62, h: 0.26, color: '#C99E44', highlight: '#FFE08A' },
        { shape: 'circle', x: 0.30, y: 0, w: 0.22, h: 0.22, color: '#E83333' }
      ],
      recoilSlideM: 0.10,
      ejectShellType: null,
      muzzleFlashStyle: 'amber_spark',
      primaryColor: '#C99E44',
      accentColor: '#E83333',
      lengthM: 0.66,
      heightM: 0.36
    }
  }
};

export const WEAPON_LIST: WeaponDef[] = Object.values(WEAPON_REGISTRY);
