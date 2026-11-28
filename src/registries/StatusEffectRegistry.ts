export interface StatusEffectDef {
  id: string;
  displayName: string;
  maxStackAmount: number;
  triggerThreshold: number;
  durationSec: number;
  tickDamagePerSec: number;
  speedMultiplier: number;
  frictionOverride: number | null;
  gravityMultiplier: number;
  damageTakenMultiplier: number;
  interactionRules: Array<{ otherStatusId: string; reactionId: string }>;
  shaderOverlayId: string;
  badgeColor: string;
}

export const STATUS_EFFECT_REGISTRY: Record<string, StatusEffectDef> = {
  BURNING: {
    id: 'BURNING',
    displayName: 'Burning',
    maxStackAmount: 100,
    triggerThreshold: 60,
    durationSec: 4.0,
    tickDamagePerSec: 7.0,
    speedMultiplier: 1.0,
    frictionOverride: null,
    gravityMultiplier: 1.0,
    damageTakenMultiplier: 1.0,
    interactionRules: [{ otherStatusId: 'CRYO_BRITTLE', reactionId: 'THERMAL_SHATTER_STEAM' }],
    shaderOverlayId: 'fire_aura',
    badgeColor: '#FF6B2B'
  },

  CRYO_BRITTLE: {
    id: 'CRYO_BRITTLE',
    displayName: 'Cryo-Brittle',
    maxStackAmount: 100,
    triggerThreshold: 60,
    durationSec: 4.5,
    tickDamagePerSec: 0.0,
    speedMultiplier: 0.60,
    frictionOverride: 0.03,
    gravityMultiplier: 1.0,
    damageTakenMultiplier: 1.80,
    interactionRules: [{ otherStatusId: 'BURNING', reactionId: 'THERMAL_SHATTER_STEAM' }],
    shaderOverlayId: 'ice_shell',
    badgeColor: '#7DE2FF'
  },

  ELECTRIFIED: {
    id: 'ELECTRIFIED',
    displayName: 'Electrified',
    maxStackAmount: 100,
    triggerThreshold: 50,
    durationSec: 1.2,
    tickDamagePerSec: 4.0,
    speedMultiplier: 0.85,
    frictionOverride: null,
    gravityMultiplier: 1.0,
    damageTakenMultiplier: 1.15,
    interactionRules: [],
    shaderOverlayId: 'electric_arc',
    badgeColor: '#3BF2FF'
  },

  POLYMER_WELDED: {
    id: 'POLYMER_WELDED',
    displayName: 'Polymer Welded',
    maxStackAmount: 100,
    triggerThreshold: 50,
    durationSec: 6.0,
    tickDamagePerSec: 0.0,
    speedMultiplier: 0.35,
    frictionOverride: 0.98,
    gravityMultiplier: 1.0,
    damageTakenMultiplier: 1.0,
    interactionRules: [{ otherStatusId: 'BURNING', reactionId: 'MELT_POLYMER_WELD' }],
    shaderOverlayId: 'polymer_goo',
    badgeColor: '#A8FF35'
  },

  MAGNETIZED_NORTH: {
    id: 'MAGNETIZED_NORTH',
    displayName: 'Magnetized (+N)',
    maxStackAmount: 100,
    triggerThreshold: 40,
    durationSec: 7.0,
    tickDamagePerSec: 0.0,
    speedMultiplier: 1.0,
    frictionOverride: null,
    gravityMultiplier: 1.0,
    damageTakenMultiplier: 1.0,
    interactionRules: [],
    shaderOverlayId: 'magnet_north',
    badgeColor: '#FF4757'
  },

  MAGNETIZED_SOUTH: {
    id: 'MAGNETIZED_SOUTH',
    displayName: 'Magnetized (-S)',
    maxStackAmount: 100,
    triggerThreshold: 40,
    durationSec: 7.0,
    tickDamagePerSec: 0.0,
    speedMultiplier: 1.0,
    frictionOverride: null,
    gravityMultiplier: 1.0,
    damageTakenMultiplier: 1.0,
    interactionRules: [],
    shaderOverlayId: 'magnet_south',
    badgeColor: '#2EE5FF'
  },

  ZERO_G_FLOAT: {
    id: 'ZERO_G_FLOAT',
    displayName: 'Zero-G Float',
    maxStackAmount: 100,
    triggerThreshold: 40,
    durationSec: 5.0,
    tickDamagePerSec: 0.0,
    speedMultiplier: 1.0,
    frictionOverride: null,
    gravityMultiplier: -0.25,
    damageTakenMultiplier: 1.0,
    interactionRules: [],
    shaderOverlayId: 'antigrav_glow',
    badgeColor: '#D06BFF'
  },

  OVERCHARGED: {
    id: 'OVERCHARGED',
    displayName: 'Overcharged',
    maxStackAmount: 100,
    triggerThreshold: 40,
    durationSec: 8.0,
    tickDamagePerSec: 0.0,
    speedMultiplier: 1.15,
    frictionOverride: null,
    gravityMultiplier: 1.0,
    damageTakenMultiplier: 0.90,
    interactionRules: [],
    shaderOverlayId: 'overcharge_gold',
    badgeColor: '#FFD633'
  },

  LACERATED_SHARD: {
    id: 'LACERATED_SHARD',
    displayName: 'Lacerated',
    maxStackAmount: 100,
    triggerThreshold: 40,
    durationSec: 3.5,
    tickDamagePerSec: 3.0, // applied only while moving > 5.0 m/s
    speedMultiplier: 1.0,
    frictionOverride: null,
    gravityMultiplier: 1.0,
    damageTakenMultiplier: 1.0,
    interactionRules: [],
    shaderOverlayId: 'shard_bleed',
    badgeColor: '#FF3355'
  },

  ACOUSTIC_DAZED: {
    id: 'ACOUSTIC_DAZED',
    displayName: 'Acoustic Dazed',
    maxStackAmount: 100,
    triggerThreshold: 40,
    durationSec: 1.1,
    tickDamagePerSec: 0.0,
    speedMultiplier: 0.75,
    frictionOverride: null,
    gravityMultiplier: 1.0,
    damageTakenMultiplier: 1.0,
    interactionRules: [],
    shaderOverlayId: 'dizzy_rings',
    badgeColor: '#C2F7FF'
  }
};

export const STATUS_EFFECT_LIST: StatusEffectDef[] = Object.values(STATUS_EFFECT_REGISTRY);
