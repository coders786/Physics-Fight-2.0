/**
 * Pillar 8 — graphics quality presets and the particle/VFX budgets they impose.
 *
 * `JuiceManager` already pooled its sprites, popups and shockwave rings behind hard
 * caps (`MAX_ACTIVE_VFX = 185`, `MAX_ACTIVE_POPUPS = 2`, `MAX_ACTIVE_RINGS = 12`),
 * so allocation churn was never the problem. What was missing is any way to *trade
 * those caps down* on a weak device: the numbers were compile-time constants, so a
 * phone got exactly the same VFX budget as a desktop and had no escape hatch when
 * the frame rate sagged.
 *
 * This module makes the budget a first-class, persisted, testable value. Every cap
 * lives here rather than scattered across call sites, so a preset change provably
 * changes the whole budget and the audit suite can assert the ordering
 * (Ultra >= Balanced >= Battery) without touching the renderer.
 */

export type GraphicsPreset = 'ultra' | 'balanced' | 'battery';

export const GRAPHICS_PRESETS: GraphicsPreset[] = ['ultra', 'balanced', 'battery'];

export const GRAPHICS_PRESET_LABELS: Record<GraphicsPreset, string> = {
  ultra: 'GRAPHICS: ULTRA',
  balanced: 'GRAPHICS: BALANCED',
  battery: 'GRAPHICS: BATTERY SAVER',
};

export interface GraphicsBudget {
  /** Concurrent pooled VFX sprites (sparks, dust, ghosts, motes). */
  maxActiveVfx: number;
  /** Concurrent comic popups. */
  maxActivePopups: number;
  /** Concurrent shockwave rings. */
  maxActiveRings: number;
  /** Pooled ambient biome motes alive at once. */
  maxAmbientMotes: number;
  /** Shards kept alive when a breakable bridge shatters. */
  maxShatterShards: number;
  /** Fading ghost silhouettes left by a dash. */
  dashGhosts: number;
  /** Landing/skid dust mote count multiplier. */
  dustDensity: number;
  /** Background parallax planes rendered (3 = far/mid/foreground, 1 = flat). */
  parallaxPlanes: number;
  /** Soft radial ambient glow behind the central combat deck. */
  ambientGlow: boolean;
  /** Edge vignette. */
  vignette: boolean;
  /** Grounded contact shadows under fighters. */
  contactShadows: boolean;
  /** Animated multi-layer magma instead of flat blobs. */
  animatedLava: boolean;
}

export const GRAPHICS_BUDGETS: Record<GraphicsPreset, GraphicsBudget> = {
  ultra: {
    maxActiveVfx: 185,
    maxActivePopups: 2,
    maxActiveRings: 12,
    maxAmbientMotes: 90,
    maxShatterShards: 26,
    dashGhosts: 3,
    dustDensity: 1.0,
    parallaxPlanes: 3,
    ambientGlow: true,
    vignette: true,
    contactShadows: true,
    animatedLava: true,
  },
  balanced: {
    maxActiveVfx: 120,
    maxActivePopups: 2,
    maxActiveRings: 8,
    maxAmbientMotes: 52,
    maxShatterShards: 16,
    dashGhosts: 3,
    dustDensity: 0.7,
    parallaxPlanes: 3,
    ambientGlow: true,
    vignette: true,
    contactShadows: true,
    animatedLava: true,
  },
  battery: {
    maxActiveVfx: 64,
    maxActivePopups: 1,
    maxActiveRings: 4,
    maxAmbientMotes: 22,
    maxShatterShards: 8,
    dashGhosts: 2,
    dustDensity: 0.4,
    parallaxPlanes: 2,
    ambientGlow: false,
    vignette: false,
    contactShadows: false,
    animatedLava: false,
  },
};

const STORAGE_KEY = 'physics_fight_2_graphics_preset_v1';

function isPreset(v: unknown): v is GraphicsPreset {
  return v === 'ultra' || v === 'balanced' || v === 'battery';
}

function readStore(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

let current: GraphicsPreset | null = null;

/**
 * Active preset. Defaults to `balanced`: it keeps every readability feature (three
 * parallax planes, contact shadows, animated lava) while cutting the raw sprite
 * budget by ~35%, which is the right trade for an unknown device.
 */
export function getGraphicsPreset(): GraphicsPreset {
  if (current) return current;
  const store = readStore();
  const raw = store ? store.getItem(STORAGE_KEY) : null;
  current = isPreset(raw) ? raw : 'balanced';
  return current;
}

export function setGraphicsPreset(preset: GraphicsPreset): GraphicsPreset {
  current = isPreset(preset) ? preset : 'balanced';
  const store = readStore();
  if (store) {
    try {
      store.setItem(STORAGE_KEY, current);
    } catch {
      // Storage unavailable: the in-memory value still applies this session.
    }
  }
  return current;
}

export function cycleGraphicsPreset(): GraphicsPreset {
  const i = GRAPHICS_PRESETS.indexOf(getGraphicsPreset());
  const next = GRAPHICS_PRESETS[(i + 1) % GRAPHICS_PRESETS.length] ?? 'balanced';
  return setGraphicsPreset(next);
}

/** The budget for the active preset. */
export function graphicsBudget(): GraphicsBudget {
  return GRAPHICS_BUDGETS[getGraphicsPreset()];
}

/** The budget for an explicit preset (used by tests and the options menu). */
export function budgetFor(preset: GraphicsPreset): GraphicsBudget {
  return GRAPHICS_BUDGETS[preset] ?? GRAPHICS_BUDGETS.balanced;
}

/**
 * Scale an authored particle count by the active preset.
 *
 * Authored counts are written against Ultra and rounded down, with a floor of 1 so
 * a small effect never vanishes entirely on Battery — losing a hit's spark feedback
 * completely would hurt gameplay clarity, which pillar 6 forbids.
 */
export function scaleParticleCount(authoredCount: number, density?: number): number {
  // Non-finite inputs must not propagate: `Math.max(0, NaN)` is NaN, which would
  // then be handed to a particle spawner as a count.
  const authored = Number.isFinite(authoredCount) ? authoredCount : 0;
  const raw = density ?? graphicsBudget().dustDensity;
  const d = Number.isFinite(raw) ? Math.max(0, raw) : 0;
  const n = Math.floor(Math.max(0, authored) * d);
  return Math.max(1, Math.min(n, Math.max(0, authored)));
}

/** Test helper: clear the memoised preset so the next read hits storage. */
export function __resetGraphicsPresetCache(): void {
  current = null;
}
