export interface PickupDef {
  id: string;
  badge: string;
  displayName: string;
  durationSec: number;
  glowColor: string;
  handlerId: string;
}

export const PICKUP_REGISTRY: Record<string, PickupDef> = {
  med_gel: {
    id: 'med_gel',
    badge: '+',
    displayName: 'Med-Gel Pod',
    durationSec: 0,
    glowColor: '#3CE67A',
    handlerId: 'apply_med_gel'
  },
  aegis_shield: {
    id: 'aegis_shield',
    badge: 'S',
    displayName: 'Aegis Shield Pod',
    durationSec: 10.0,
    glowColor: '#4BE1FF',
    handlerId: 'apply_aegis_shield'
  },
  overcharge_energy: {
    id: 'overcharge_energy',
    badge: 'E',
    displayName: 'Overcharge Energy Pod',
    durationSec: 8.0,
    glowColor: '#FFD633',
    handlerId: 'apply_overcharge'
  },
  anti_gravity: {
    id: 'anti_gravity',
    badge: 'M',
    displayName: 'Anti-Gravity Pod',
    durationSec: 7.5,
    glowColor: '#C57BFF',
    handlerId: 'apply_anti_gravity'
  },
  colossus_growth: {
    id: 'colossus_growth',
    badge: 'G',
    displayName: 'Colossus Growth Pod',
    durationSec: 8.0,
    glowColor: '#FF7A29',
    handlerId: 'apply_colossus_growth'
  },
  chrono_haste: {
    id: 'chrono_haste',
    badge: 'T',
    displayName: 'Chrono-Haste Pod',
    durationSec: 7.0,
    glowColor: '#B24BFF',
    handlerId: 'apply_chrono_haste'
  },
  polarity_repulsor: {
    id: 'polarity_repulsor',
    badge: 'P',
    displayName: 'Polarity Repulsor Pod',
    durationSec: 8.0,
    glowColor: '#2EE5FF',
    handlerId: 'apply_polarity_repulsor'
  },
  nanite_repair: {
    id: 'nanite_repair',
    badge: 'R',
    displayName: 'Nanite Repair Pod',
    durationSec: 0,
    glowColor: '#7BF5BD',
    handlerId: 'apply_nanite_repair'
  }
};

export const PICKUP_LIST: PickupDef[] = Object.values(PICKUP_REGISTRY);
