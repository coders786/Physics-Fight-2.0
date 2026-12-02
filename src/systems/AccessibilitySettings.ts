/**
 * Accessibility settings that must survive a page reload and be readable from
 * places that have no scene reference (the camera rig, the pause menu, tests).
 *
 * Deliberately a tiny module-level store rather than part of `SaveData`: the save
 * file is about unlockable cosmetics, and mixing a motion-sickness preference into
 * it would mean a schema migration for something that is really a device-level
 * preference. Persisted under its own key, and every `localStorage` touch is
 * guarded because the module is also imported by the Node test suite where no
 * storage exists.
 */
import { shakeMultiplierFor, type ShakePreset } from './CameraRig';

const SHAKE_KEY = 'physics_fight_2_shake_preset_v1';
const MOTION_KEY = 'physics_fight_2_motion_pref_v1';

export const SHAKE_PRESETS: ShakePreset[] = ['full', 'reduced', 'off'];

export const SHAKE_PRESET_LABELS: Record<ShakePreset, string> = {
  full: 'SCREEN SHAKE: 100%',
  reduced: 'SCREEN SHAKE: 50%',
  off: 'SCREEN SHAKE: OFF',
};

function isPreset(v: unknown): v is ShakePreset {
  return v === 'full' || v === 'reduced' || v === 'off';
}

function readStore(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

let current: ShakePreset | null = null;

/** Current shake preset, defaulting to full and memoised after first read. */
export function getShakePreset(): ShakePreset {
  if (current) return current;
  const store = readStore();
  const raw = store ? store.getItem(SHAKE_KEY) : null;
  current = isPreset(raw) ? raw : 'full';
  return current;
}

/** Set and persist the shake preset. Returns the value actually stored. */
export function setShakePreset(preset: ShakePreset): ShakePreset {
  current = isPreset(preset) ? preset : 'full';
  const store = readStore();
  if (store) {
    try {
      store.setItem(SHAKE_KEY, current);
    } catch {
      // Private browsing / quota: the in-memory value still applies this session.
    }
  }
  return current;
}

/** Cycle to the next preset (100% → 50% → OFF → 100%), for a single bind. */
export function cycleShakePreset(): ShakePreset {
  const i = SHAKE_PRESETS.indexOf(getShakePreset());
  const next = SHAKE_PRESETS[(i + 1) % SHAKE_PRESETS.length] ?? 'full';
  return setShakePreset(next);
}

/** Convenience: the numeric multiplier for the currently stored preset. */
export function currentShakeMultiplier(): number {
  return shakeMultiplierFor(getShakePreset());
}

/** Test helper: clear the memoised value so a fresh read hits storage. */
export function __resetShakePresetCache(): void {
  current = null;
}

/* -------------------------------------------------------------------------- */
/*  Reduced motion                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Decorative-motion preference.
 *
 * `auto` follows the OS `prefers-reduced-motion` query, which is the right default:
 * a player who has told their system they need less motion should not have to find
 * the matching toggle in every game. `reduced` and `full` override it in either
 * direction, because an OS-level flag is often set for reasons unrelated to gaming
 * and a player may still want the shop cards to animate.
 *
 * This governs *decorative* motion only — card glints, ember drift, hat idle bob.
 * It must never gate gameplay feedback such as hit flashes or the KO beat, which
 * carry information; those stay on the shake preset, which already has an `off`.
 */
export type MotionPreference = 'auto' | 'reduced' | 'full';

export const MOTION_PREFERENCES: MotionPreference[] = ['auto', 'reduced', 'full'];

export const MOTION_PREFERENCE_LABELS: Record<MotionPreference, string> = {
  auto: 'DECORATIVE MOTION: FOLLOW SYSTEM',
  reduced: 'DECORATIVE MOTION: REDUCED',
  full: 'DECORATIVE MOTION: FULL',
};

function isMotionPref(v: unknown): v is MotionPreference {
  return v === 'auto' || v === 'reduced' || v === 'full';
}

let motionPref: MotionPreference | null = null;

/** Stored decorative-motion preference, defaulting to `auto`. */
export function getMotionPreference(): MotionPreference {
  if (motionPref) return motionPref;
  const store = readStore();
  const raw = store ? store.getItem(MOTION_KEY) : null;
  motionPref = isMotionPref(raw) ? raw : 'auto';
  return motionPref;
}

/** Set and persist the decorative-motion preference. */
export function setMotionPreference(pref: MotionPreference): MotionPreference {
  motionPref = isMotionPref(pref) ? pref : 'auto';
  const store = readStore();
  if (store) {
    try {
      store.setItem(MOTION_KEY, motionPref);
    } catch {
      // Private browsing / quota: the in-memory value still applies this session.
    }
  }
  return motionPref;
}

/** Cycle AUTO → REDUCED → FULL → AUTO. */
export function cycleMotionPreference(): MotionPreference {
  const i = MOTION_PREFERENCES.indexOf(getMotionPreference());
  const next = MOTION_PREFERENCES[(i + 1) % MOTION_PREFERENCES.length] ?? 'auto';
  return setMotionPreference(next);
}

/**
 * Resolve a preference against the OS flag.
 *
 * Split out from `prefersReducedMotion` so the decision table is testable in Node,
 * where there is no `matchMedia`.
 */
export function resolveReducedMotion(
  pref: MotionPreference,
  osPrefersReduced: boolean
): boolean {
  if (pref === 'reduced') return true;
  if (pref === 'full') return false;
  return osPrefersReduced;
}

/** Does the OS ask for reduced motion? Guarded: Node and old browsers have no matchMedia. */
function osPrefersReducedMotion(): boolean {
  try {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * Should decorative motion be suppressed right now?
 *
 * Not memoised, unlike the shake preset: the OS flag can change while the game is
 * open (a player toggling it in system settings), and the query is cheap.
 */
export function prefersReducedMotion(): boolean {
  return resolveReducedMotion(getMotionPreference(), osPrefersReducedMotion());
}

/** Test helper: clear the memoised motion preference. */
export function __resetMotionPreferenceCache(): void {
  motionPref = null;
}
