export interface BiomePostFXPreset {
  id: string;
  displayName: string;
  skyTop: string;
  skyBottom: string;
  farCityColor: string;
  midCityColor: string;
  girderColor: string;
  windowGlowColor: string;
  windowDensity: number;
  sunDiscColor: string;
  ambientDustColor: string;
  lutShadows: [number, number, number];
  lutHighlights: [number, number, number];
  bloomThreshold: number;
  bloomIntensity: number;
  vignetteStrength: number;
  hasStars: boolean;
  hasClouds: boolean;
  hasFurnaceGlow: boolean;
  hasWireframeRing: boolean;
}

export const POSTFX_REGISTRY: Record<string, BiomePostFXPreset> = {
  dusk_teal: {
    id: 'dusk_teal',
    displayName: 'Dusk Teal',
    skyTop: '#4A999C',
    skyBottom: '#397C80',
    farCityColor: '#2D666A',
    midCityColor: '#235256',
    girderColor: '#1B4246',
    windowGlowColor: '#F5D67A',
    windowDensity: 0.08,
    sunDiscColor: '#F5D67A',
    ambientDustColor: '#C2F2EB',
    lutShadows: [0.92, 1.01, 1.04],
    lutHighlights: [1.03, 1.01, 0.96],
    bloomThreshold: 0.78,
    bloomIntensity: 0.65,
    vignetteStrength: 0.22,
    hasStars: false,
    hasClouds: false,
    hasFurnaceGlow: false,
    hasWireframeRing: false
  },

  sunset_amber: {
    id: 'sunset_amber',
    displayName: 'Sunset Amber',
    skyTop: '#DF8D5B',
    skyBottom: '#A84E44',
    farCityColor: '#753336',
    midCityColor: '#542228',
    girderColor: '#3D171C',
    windowGlowColor: '#FFE699',
    windowDensity: 0.08,
    sunDiscColor: '#FFE699',
    ambientDustColor: '#FFD19E',
    lutShadows: [1.04, 0.95, 0.92],
    lutHighlights: [1.06, 1.0, 0.92],
    bloomThreshold: 0.78,
    bloomIntensity: 0.65,
    vignetteStrength: 0.22,
    hasStars: false,
    hasClouds: false,
    hasFurnaceGlow: false,
    hasWireframeRing: false
  },

  foundry_charcoal: {
    id: 'foundry_charcoal',
    displayName: 'Foundry Charcoal',
    skyTop: '#2E3440',
    skyBottom: '#1D2129',
    farCityColor: '#171A21',
    midCityColor: '#12151B',
    girderColor: '#262B35',
    windowGlowColor: '#FF6B2B',
    windowDensity: 0.06,
    sunDiscColor: '#FF6B2B',
    ambientDustColor: '#FF9A5C',
    lutShadows: [1.03, 0.96, 0.94],
    lutHighlights: [1.06, 0.98, 0.91],
    bloomThreshold: 0.78,
    bloomIntensity: 0.68,
    vignetteStrength: 0.24,
    hasStars: false,
    hasClouds: false,
    hasFurnaceGlow: true,
    hasWireframeRing: false
  },

  sky_cyan: {
    id: 'sky_cyan',
    displayName: 'Sky Cyan',
    skyTop: '#7ECAE6',
    skyBottom: '#4C9EC4',
    farCityColor: '#3D7FA3',
    midCityColor: '#356B8A',
    girderColor: '#295670',
    windowGlowColor: '#FFFFFF',
    windowDensity: 0.05,
    sunDiscColor: '#FFF9D6',
    ambientDustColor: '#FFFFFF',
    lutShadows: [0.95, 1.0, 1.05],
    lutHighlights: [1.02, 1.03, 1.04],
    bloomThreshold: 0.80,
    bloomIntensity: 0.60,
    vignetteStrength: 0.18,
    hasStars: false,
    hasClouds: true,
    hasFurnaceGlow: false,
    hasWireframeRing: false
  },

  deep_space: {
    id: 'deep_space',
    displayName: 'Deep Space',
    skyTop: '#131629',
    skyBottom: '#0B0C17',
    farCityColor: '#192040',
    midCityColor: '#11162E',
    girderColor: '#2B3566',
    windowGlowColor: '#B8D4FF',
    windowDensity: 0.07,
    sunDiscColor: '#B8D4FF',
    ambientDustColor: '#B8D4FF',
    lutShadows: [0.94, 0.96, 1.08],
    lutHighlights: [0.98, 1.02, 1.06],
    bloomThreshold: 0.76,
    bloomIntensity: 0.72,
    vignetteStrength: 0.25,
    hasStars: true,
    hasClouds: false,
    hasFurnaceGlow: false,
    hasWireframeRing: true
  }
};

export type BiomeId = string;
