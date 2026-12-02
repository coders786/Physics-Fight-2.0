/**
 * Pillar 2 — Smash-style bounding camera, lookahead, and decoupled trauma shake.
 *
 * Pure and DOM-free: no Phaser, no `Math.random`, no scene references. Every
 * function is deterministic in `(state, dt)`, which is what makes the framing and
 * shake auditable in Node and reproducible across refresh rates.
 *
 * Two hard rules shaped this API:
 *
 * 1. **Shake never touches logic coordinates.** `resolveCameraFrame` returns the
 *    simulated focus (`focusX`/`focusY`) and the shake displacement
 *    (`shakeX`/`shakeY`/`shakeAngle`) as *separate* fields. The caller adds the
 *    shake only when writing the final render transform, so physics, hitboxes and
 *    aiming stay bit-for-bit deterministic no matter how hard the screen is
 *    kicking.
 *
 * 2. **Shake is continuous noise, not random teleports.** Phaser's built-in
 *    `cameras.main.shake` samples `Math.random()` per frame, which reads as a
 *    jagged strobe. Trauma here drives a smooth sum-of-sines field, so the
 *    displacement is C1-continuous and the decay reads as one physical jolt
 *    settling rather than a burst of static.
 */

/* -------------------------------------------------------------------------- */
/*  Tunables                                                                   */
/* -------------------------------------------------------------------------- */

/** Widest framing: a full arena overview when fighters duel across zones. */
export const MIN_ZOOM = 0.56;

/** Tightest framing: punchy, intimate close-quarters brawls. */
export const MAX_ZOOM = 1.06;

/**
 * Effective response time of the positional smoothing, in seconds.
 *
 * 0.12s sits in the requested 0.10–0.14s band. The shipped camera already used
 * `1 - exp(-dt * 0.0095)`, i.e. a ~0.105s time constant, so this is a
 * formalisation of existing good behaviour rather than a rescue from the sluggish
 * 0.35s lag the brief assumed.
 */
export const FOCUS_RESPONSE_S = 0.12;

/** Zoom settles slightly slower than position so framing never pumps. */
export const ZOOM_RESPONSE_S = 0.17;

/** Lookahead bias along movement/aim, px. */
export const LOOKAHEAD_MIN_PX = 35;
export const LOOKAHEAD_MAX_PX = 75;

/**
 * Narrow vertical deadzone, px. Micro-hops inside this band do not move the
 * camera at all, which is what stops small jumps from feeling nauseating.
 */
export const VERTICAL_DEADZONE_PX = 22;

/** Fraction of the viewport that must stay clear of the frame edge. */
export const SAFE_PADDING_RATIO = 0.08;

/** Extra world padding added to the bounding box before solving zoom, px. */
export const BOUND_PADDING_PX = 120;

/* -------------------------------------------------------------------------- */
/*  Trauma                                                                     */
/* -------------------------------------------------------------------------- */

/** Trauma is clamped 0..1; displacement scales with `trauma * trauma`. */
export const TRAUMA_MAX = 1;

/** Linear decay per second. ~1.2s for a full 1.0 trauma to settle to exactly 0. */
export const TRAUMA_DECAY_PER_S = 0.85;

/** Peak screen displacement at trauma 1.0, px. */
export const SHAKE_MAX_OFFSET_PX = 26;

/** Peak roll at trauma 1.0, radians (~1.4 degrees). */
export const SHAKE_MAX_ANGLE_RAD = 0.024;

/** Noise traversal speed; higher reads as a sharper jolt. */
export const SHAKE_NOISE_RATE = 26;

/** Brief directional kick applied on impact, decaying faster than trauma. */
export const KICK_MAX_OFFSET_PX = 18;
export const KICK_DECAY_PER_S = 6.5;

/** Zoom-punch on a perfect parry: a tiny 1.04x snap that decays back to 1. */
export const ZOOM_PUNCH_SCALE = 1.04;
export const ZOOM_PUNCH_DECAY_PER_S = 5.2;

/** Spec-mandated trauma amounts per event. */
export const TRAUMA_EXPLOSION_MIN = 0.35;
export const TRAUMA_EXPLOSION_MAX = 0.65;
export const TRAUMA_PERFECT_PARRY = 0.3;
export const TRAUMA_WALL_SPLAT = 0.4;
export const TRAUMA_KO_LAUNCH = 0.75;

/** Accessibility: shake multiplier presets. */
export type ShakePreset = 'full' | 'reduced' | 'off';

export const SHAKE_PRESET_MULTIPLIER: Record<ShakePreset, number> = {
  full: 1,
  reduced: 0.5,
  off: 0,
};

export function shakeMultiplierFor(preset: ShakePreset): number {
  return SHAKE_PRESET_MULTIPLIER[preset] ?? 1;
}

/**
 * Trauma for an explosion, scaled by blast radius so a small grenade does not
 * hit as hard as a Solar Supernova. Clamped into the spec's 0.35–0.65 band.
 */
export function traumaForExplosion(
  blastRadiusPx: number,
  referenceRadiusPx = 170
): number {
  const ref = Math.max(1, referenceRadiusPx);
  const r = Math.max(0, num(blastRadiusPx));
  const t = Math.min(1, r / (ref * 1.6));
  return clamp(
    TRAUMA_EXPLOSION_MIN + (TRAUMA_EXPLOSION_MAX - TRAUMA_EXPLOSION_MIN) * t,
    TRAUMA_EXPLOSION_MIN,
    TRAUMA_EXPLOSION_MAX
  );
}

/* -------------------------------------------------------------------------- */
/*  Smooth noise                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Deterministic, continuous 1-D noise in roughly -1..1.
 *
 * A sum of three sines at incommensurate rates: smooth everywhere (so no jagged
 * per-frame teleport), aperiodic over gameplay timescales, and free of both RNG
 * state and allocation. `seed` offsets the phases so the X, Y and roll channels
 * decorrelate instead of shaking along a single diagonal.
 */
export function smoothNoise(t: number, seed: number): number {
  const x = num(t);
  const s = num(seed);
  const a = Math.sin(x * 1.0 + s * 12.9898) * 0.5;
  const b = Math.sin(x * 2.31 + s * 78.233) * 0.3;
  const c = Math.sin(x * 4.17 + s * 37.719) * 0.2;
  return clamp(a + b + c, -1, 1);
}

/* -------------------------------------------------------------------------- */
/*  Targets and framing                                                        */
/* -------------------------------------------------------------------------- */

export interface CameraTarget {
  x: number;
  y: number;
  /** Half-extents used to grow the bounding box, px. */
  halfW?: number;
  halfH?: number;
  /** Velocity, px/s — drives lookahead. */
  vx?: number;
  vy?: number;
  /** Aim vector, need not be normalised — drives lookahead when idle. */
  aimX?: number;
  aimY?: number;
  /**
   * Framing weight. A launched K.O. body or a nearby thrown weapon gets a subtle
   * boost so the camera leans toward the action without abandoning the living
   * fighters.
   */
  weight?: number;
  /** True for a fighter currently in the `KO_LAUNCHING` ragdoll phase. */
  launched?: boolean;
}

/** Weight applied to a launched K.O. target on top of its base weight. */
export const LAUNCHED_WEIGHT_BONUS = 0.55;

export interface BoundingFrame {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  spanX: number;
  spanY: number;
  /** Raw bounding-box centre, before weighting and lookahead. */
  centerX: number;
  centerY: number;
}

export function computeBoundingBox(targets: CameraTarget[]): BoundingFrame {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const t of targets) {
    if (!t || !Number.isFinite(t.x) || !Number.isFinite(t.y)) continue;
    const hw = Math.max(0, num(t.halfW));
    const hh = Math.max(0, num(t.halfH));
    minX = Math.min(minX, t.x - hw);
    minY = Math.min(minY, t.y - hh);
    maxX = Math.max(maxX, t.x + hw);
    maxY = Math.max(maxY, t.y + hh);
  }
  if (!Number.isFinite(minX)) {
    return {
      minX: 0,
      minY: 0,
      maxX: 0,
      maxY: 0,
      spanX: 0,
      spanY: 0,
      centerX: 0,
      centerY: 0,
    };
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    spanX: maxX - minX,
    spanY: maxY - minY,
    centerX: (minX + maxX) * 0.5,
    centerY: (minY + maxY) * 0.5,
  };
}

/**
 * Weighted centre of the target set.
 *
 * The bounding box decides **zoom** (everyone must fit); the weighted centre
 * decides **where to look** inside that box, so a launched body pulls the frame
 * slightly without cropping the living fighters out.
 */
export function weightedCenter(targets: CameraTarget[]): { x: number; y: number } {
  let sumW = 0;
  let sumX = 0;
  let sumY = 0;
  for (const t of targets) {
    if (!t || !Number.isFinite(t.x) || !Number.isFinite(t.y)) continue;
    const w = Math.max(
      0,
      num(t.weight, 1) + (t.launched ? LAUNCHED_WEIGHT_BONUS : 0)
    );
    sumW += w;
    sumX += t.x * w;
    sumY += t.y * w;
  }
  if (sumW <= 1e-9) return { x: 0, y: 0 };
  return { x: sumX / sumW, y: sumY / sumW };
}

/**
 * Absolute zoom floor for a frame, honouring both the spec range and the framing
 * guarantee.
 *
 * `MIN_ZOOM` (0.56) is a 1v1 number. On a 4-player grand arena the bounding box can
 * genuinely need to zoom out further, and a hard 0.56 floor would crop fighters out
 * of frame — a far worse defect than a wide shot. So the floor drops to whatever the
 * targets actually require, and never below `hardFloor`.
 *
 * Extracted here rather than left inline in `BattleScene` so the audit suite tests
 * the production rule instead of a reimplementation of it that could silently drift.
 */
export function resolveZoomFloor(opts: {
  targets: CameraTarget[];
  viewW: number;
  viewH: number;
  baseZoom: number;
  minZoom?: number;
  hardFloor?: number;
  grand?: boolean;
}): number {
  const base = Math.max(1e-6, opts.baseZoom);
  const specFloor = opts.minZoom ?? MIN_ZOOM;
  const hard = opts.hardFloor ?? 0.3;
  const focus = desiredFocus(opts.targets);
  const fit = requiredZoomForFocus(opts.targets, {
    focusX: focus.x,
    focusY: focus.y,
    viewW: opts.viewW,
    viewH: opts.viewH,
    paddingPx: BOUND_PADDING_PX * 0.5,
  });
  if (!Number.isFinite(fit)) return base * (opts.grand ? Math.min(specFloor, 0.48) : specFloor);
  let floorMult = Math.min(specFloor, Math.max(hard, fit / base));
  // Grand arenas (boss raid, 3+ fighters, 2+ humans) get extra room to breathe.
  if (opts.grand) floorMult = Math.min(floorMult, 0.48);
  return base * floorMult;
}

/**
 * Zoom that fits the bounding box inside the viewport with padding, clamped to
 * `[MIN_ZOOM, MAX_ZOOM]`.
 */
export function zoomForBounds(opts: {
  spanX: number;
  spanY: number;
  viewW: number;
  viewH: number;
  paddingPx?: number;
  minZoom?: number;
  maxZoom?: number;
}): number {
  const pad = Math.max(0, opts.paddingPx ?? BOUND_PADDING_PX);
  const spanX = Math.max(1, opts.spanX + pad * 2);
  const spanY = Math.max(1, opts.spanY + pad * 2);
  const vw = Math.max(1, opts.viewW);
  const vh = Math.max(1, opts.viewH);
  const minZ = opts.minZoom ?? MIN_ZOOM;
  const maxZ = Math.max(minZ, opts.maxZoom ?? MAX_ZOOM);
  return clamp(Math.min(vw / spanX, vh / spanY), minZ, maxZ);
}

/**
 * Lookahead bias along the dominant target's movement, falling back to its aim
 * vector when it is standing still. Magnitude is mapped into 35–75px by speed so
 * a walk nudges the frame and a dash leans it.
 */
export function computeLookahead(
  targets: CameraTarget[],
  opts: { minPx?: number; maxPx?: number; speedForMaxPxS?: number } = {}
): { x: number; y: number } {
  const minPx = opts.minPx ?? LOOKAHEAD_MIN_PX;
  const maxPx = Math.max(minPx, opts.maxPx ?? LOOKAHEAD_MAX_PX);
  const refSpeed = Math.max(1, opts.speedForMaxPxS ?? 620);

  // Bias toward the heaviest target so the camera leads the player who matters.
  let best: CameraTarget | null = null;
  let bestW = -Infinity;
  for (const t of targets) {
    if (!t || !Number.isFinite(t.x)) continue;
    const w = num(t.weight, 1) + (t.launched ? LAUNCHED_WEIGHT_BONUS : 0);
    if (w > bestW) {
      bestW = w;
      best = t;
    }
  }
  if (!best) return { x: 0, y: 0 };

  const vx = num(best.vx);
  const vy = num(best.vy);
  const speed = Math.hypot(vx, vy);

  let dirX: number;
  let dirY: number;
  if (speed > 24) {
    dirX = vx / speed;
    dirY = vy / speed;
  } else {
    const ax = num(best.aimX);
    const ay = num(best.aimY);
    const al = Math.hypot(ax, ay);
    if (al <= 1e-6) return { x: 0, y: 0 };
    dirX = ax / al;
    dirY = ay / al;
  }

  const mag = minPx + (maxPx - minPx) * Math.min(1, speed / refSpeed);
  return { x: dirX * mag, y: dirY * mag * 0.6 };
}

/**
 * Narrow vertical deadzone: a desired focus inside `±VERTICAL_DEADZONE_PX` of the
 * current one leaves the camera completely still, so micro-hops and landing
 * bounces do not bob the frame.
 */
export function applyVerticalDeadzone(
  currentY: number,
  desiredY: number,
  deadzonePx = VERTICAL_DEADZONE_PX
): number {
  const d = desiredY - currentY;
  const dz = Math.max(0, deadzonePx);
  if (Math.abs(d) <= dz) return currentY;
  // Move only by the amount outside the deadzone, so the transition is seamless
  // rather than snapping by the full delta the instant the band is exited.
  return currentY + (d - Math.sign(d) * dz);
}

/**
 * Frame-rate-independent exponential smoothing factor.
 *
 * `1 - exp(-dt / tau)` — identical feel at 60, 120 and 144Hz, which the shipped
 * camera already relied on and the audit suite now pins.
 */
export function dampAlpha(dtMs: number, responseS: number): number {
  const dt = Math.max(0, num(dtMs)) / 1000;
  const tau = Math.max(1e-4, responseS);
  return 1 - Math.exp(-dt / tau);
}

/* -------------------------------------------------------------------------- */
/*  Trauma state                                                               */
/* -------------------------------------------------------------------------- */

export interface TraumaState {
  /** 0..1 accumulated shake energy. */
  trauma: number;
  /** Monotonic seconds, driving the noise field. */
  timeS: number;
  /** Transient directional kick, px, already scaled by trauma at impact time. */
  kickX: number;
  kickY: number;
  /** Transient zoom-punch amount above 1.0. */
  zoomPunch: number;
}

export function initialTrauma(): TraumaState {
  return { trauma: 0, timeS: 0, kickX: 0, kickY: 0, zoomPunch: 0 };
}

/**
 * Add trauma (clamped to 1) and an optional directional kick.
 *
 * `kickDirX/Y` need not be normalised; the kick is a short, sharp offset along
 * the impact direction that decays ~8x faster than the trauma body, so a KO reads
 * as a punch *then* a rumble.
 */
export function addTrauma(
  state: TraumaState,
  amount: number,
  opts: { kickDirX?: number; kickDirY?: number; zoomPunch?: boolean } = {}
): TraumaState {
  const add = Math.max(0, num(amount));
  const trauma = clamp(state.trauma + add, 0, TRAUMA_MAX);

  let kickX = state.kickX;
  let kickY = state.kickY;
  const kx = opts.kickDirX ?? 0;
  const ky = opts.kickDirY ?? 0;
  const kl = Math.hypot(kx, ky);
  if (kl > 1e-6 && add > 0) {
    const strength = KICK_MAX_OFFSET_PX * Math.min(1, add / TRAUMA_KO_LAUNCH);
    kickX = (kx / kl) * strength;
    kickY = (ky / kl) * strength;
  }

  return {
    trauma,
    timeS: state.timeS,
    kickX,
    kickY,
    zoomPunch: opts.zoomPunch ? ZOOM_PUNCH_SCALE - 1 : state.zoomPunch,
  };
}

/** Advance and decay trauma. Trauma reaches **exactly** 0, never an epsilon tail. */
export function decayTrauma(state: TraumaState, dtMs: number): TraumaState {
  const dtS = Math.max(0, num(dtMs)) / 1000;
  const trauma = Math.max(0, state.trauma - TRAUMA_DECAY_PER_S * dtS);
  const kickDecay = Math.max(0, 1 - KICK_DECAY_PER_S * dtS);
  const punch = Math.max(0, state.zoomPunch - (ZOOM_PUNCH_SCALE - 1) * ZOOM_PUNCH_DECAY_PER_S * dtS);
  return {
    trauma,
    timeS: state.timeS + dtS,
    kickX: state.kickX * kickDecay,
    kickY: state.kickY * kickDecay,
    // Snap to zero so a settled camera is bit-exact rather than asymptotically tiny.
    zoomPunch: punch < 1e-4 ? 0 : punch,
  };
}

export interface ShakeOffset {
  x: number;
  y: number;
  angle: number;
  /** Multiplier applied on top of the resolved zoom (1.0 when no punch). */
  zoom: number;
}

/**
 * Resolve the render-only shake offset from trauma.
 *
 * Displacement is `trauma^2`, so small trauma is nearly invisible and big trauma
 * dominates — the curve that makes a parry feel like a tap and a KO feel like a
 * car crash, without the small events being lost entirely.
 */
export function traumaOffset(
  state: TraumaState,
  opts: { multiplier?: number; maxOffsetPx?: number; maxAngleRad?: number } = {}
): ShakeOffset {
  const mult = clamp(opts.multiplier ?? 1, 0, 1);
  const maxOff = Math.max(0, opts.maxOffsetPx ?? SHAKE_MAX_OFFSET_PX);
  const maxAng = Math.max(0, opts.maxAngleRad ?? SHAKE_MAX_ANGLE_RAD);

  const t = clamp(state.trauma, 0, TRAUMA_MAX);
  const energy = t * t * mult;
  if (energy <= 0 && state.kickX === 0 && state.kickY === 0 && state.zoomPunch === 0) {
    return { x: 0, y: 0, angle: 0, zoom: 1 };
  }

  const n = state.timeS * SHAKE_NOISE_RATE;
  return {
    x: energy * maxOff * smoothNoise(n, 0) + state.kickX * mult,
    y: energy * maxOff * smoothNoise(n, 1) + state.kickY * mult,
    angle: energy * maxAng * smoothNoise(n, 2),
    zoom: 1 + state.zoomPunch * mult,
  };
}

/* -------------------------------------------------------------------------- */
/*  Frame resolution                                                           */
/* -------------------------------------------------------------------------- */

export interface ArenaClamp {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /** How far the frame is kept inside the horizontal walls, px. */
  insetX?: number;
  /** How far the frame is kept above the hazard surface, px. */
  insetY?: number;
}

export interface CameraFrameInput {
  targets: CameraTarget[];
  viewW: number;
  viewH: number;
  /** Previous simulated focus, for damping and the vertical deadzone. */
  prevFocusX: number;
  prevFocusY: number;
  prevZoom: number;
  dtMs: number;
  clamp?: ArenaClamp;
  minZoom?: number;
  maxZoom?: number;
  /** Lookahead scale; 0 disables it. */
  lookaheadScale?: number;
  focusResponseS?: number;
  zoomResponseS?: number;
}

export interface CameraFrame {
  /** Simulated focus — physics, hitboxes and aiming use these. */
  focusX: number;
  focusY: number;
  zoom: number;
  /** Desired focus before damping, exposed for tests and debug overlays. */
  targetX: number;
  targetY: number;
  targetZoom: number;
  bounds: BoundingFrame;
  /** World-space half extents at the resolved zoom. */
  halfW: number;
  halfH: number;
}

/**
 * One camera tick: bounding box → weighted centre → lookahead → deadzone →
 * arena clamp → exponential damping → zoom solve.
 *
 * Returns **logic** coordinates only. Shake is resolved separately by
 * `traumaOffset` and must be added at the render transform, never here.
 */
export function resolveCameraFrame(input: CameraFrameInput): CameraFrame {
  const viewW = Math.max(1, input.viewW);
  const viewH = Math.max(1, input.viewH);
  const minZoom = input.minZoom ?? MIN_ZOOM;
  const maxZoom = Math.max(minZoom, input.maxZoom ?? MAX_ZOOM);

  const bounds = computeBoundingBox(input.targets);
  const hasTargets = input.targets.some(
    (t) => t && Number.isFinite(t.x) && Number.isFinite(t.y)
  );
  const lookScale = clamp(input.lookaheadScale ?? 1, 0, 1);

  const desired = hasTargets
    ? desiredFocus(input.targets, lookScale)
    : { x: input.prevFocusX, y: input.prevFocusY };

  let targetX = desired.x;
  let targetY = desired.y;

  // Pass 1 — solve the zoom for the focus we intend to look at, not for the
  // bounding-box centre. Weighting and lookahead deliberately offset the focus, and
  // a centre-solved zoom crops the offset side.
  const solveZoom = (fx: number, fy: number): number => {
    if (!hasTargets) {
      return zoomForBounds({
        spanX: bounds.spanX,
        spanY: bounds.spanY,
        viewW,
        viewH,
        minZoom,
        maxZoom,
      });
    }
    const fit = requiredZoomForFocus(input.targets, {
      focusX: fx,
      focusY: fy,
      viewW,
      viewH,
      paddingPx: BOUND_PADDING_PX * 0.5,
    });
    return clamp(Number.isFinite(fit) ? fit : minZoom, minZoom, maxZoom);
  };

  let targetZoom = solveZoom(targetX, targetY);
  let halfW = viewW * 0.5 / targetZoom;
  let halfH = viewH * 0.5 / targetZoom;

  // Arena clamp: keep the frame inside the walls and above the hazard surface.
  if (input.clamp) {
    const c = input.clamp;
    const insetX = Math.max(0, c.insetX ?? Math.min(360, halfW * 0.5));
    const insetY = Math.max(0, c.insetY ?? Math.min(260, halfH * 0.45));
    const loX = c.minX + insetX;
    const hiX = c.maxX - insetX;
    if (loX <= hiX) targetX = clamp(targetX, loX, hiX);
    const loY = c.minY + insetY;
    const hiY = c.maxY - insetY;
    if (loY <= hiY) targetY = clamp(targetY, loY, hiY);
  }

  // Pass 2 — the arena clamp can move the focus, which changes what has to fit.
  // Re-solve once so the framing guarantee survives clamping against a wall.
  if (hasTargets && (targetX !== desired.x || targetY !== desired.y)) {
    targetZoom = solveZoom(targetX, targetY);
    halfW = viewW * 0.5 / targetZoom;
    halfH = viewH * 0.5 / targetZoom;
  }

  // Narrow vertical deadzone, applied to the *damped* focus so micro-hops and
  // landing bounces never bob the frame.
  targetY = applyVerticalDeadzone(input.prevFocusY, targetY);

  const aPos = dampAlpha(input.dtMs, input.focusResponseS ?? FOCUS_RESPONSE_S);
  const aZoom = dampAlpha(input.dtMs, input.zoomResponseS ?? ZOOM_RESPONSE_S);

  return {
    focusX: lerp(input.prevFocusX, targetX, aPos),
    focusY: lerp(input.prevFocusY, targetY, aPos),
    zoom: lerp(input.prevZoom, targetZoom, aZoom),
    targetX,
    targetY,
    targetZoom,
    bounds,
    halfW,
    halfH,
  };
}

/* -------------------------------------------------------------------------- */
/*  Framing guarantees (used by the audit suite)                               */
/* -------------------------------------------------------------------------- */

/**
 * Is a world point inside the viewport at the given focus/zoom, with padding?
 *
 * The audit suite uses this to assert the camera never crops a tracked fighter
 * out of frame while they are separated across the arena.
 */
export function isInsideSafeViewport(opts: {
  x: number;
  y: number;
  focusX: number;
  focusY: number;
  zoom: number;
  viewW: number;
  viewH: number;
  paddingRatio?: number;
}): boolean {
  const pad = clamp(opts.paddingRatio ?? SAFE_PADDING_RATIO, 0, 0.45);
  const halfW = opts.viewW * 0.5 / Math.max(1e-6, opts.zoom);
  const halfH = opts.viewH * 0.5 / Math.max(1e-6, opts.zoom);
  const dx = Math.abs(opts.x - opts.focusX);
  const dy = Math.abs(opts.y - opts.focusY);
  return dx <= halfW * (1 - pad) && dy <= halfH * (1 - pad);
}

/**
 * Zoom that would be required to keep every target inside the safe viewport.
 * Useful for asserting the resolved zoom is never tighter than the framing
 * guarantee allows.
 */
export function requiredZoomForTargets(
  targets: CameraTarget[],
  opts: { viewW: number; viewH: number; paddingRatio?: number }
): number {
  const b = computeBoundingBox(targets);
  const pad = clamp(opts.paddingRatio ?? SAFE_PADDING_RATIO, 0, 0.45);
  const usableW = Math.max(1, opts.viewW * (1 - pad * 2));
  const usableH = Math.max(1, opts.viewH * (1 - pad * 2));
  return Math.min(usableW / Math.max(1, b.spanX), usableH / Math.max(1, b.spanY));
}

/**
 * Zoom required to keep every target inside the safe viewport **about a specific
 * focus point**.
 *
 * This is the framing guarantee that actually matters, and solving against the
 * bounding-box centre instead is a real bug: the weighted centre and the lookahead
 * deliberately move the focus *off* the bounding-box centre, so a zoom solved for
 * the centre can crop the very target the weighting leaned toward. Measured on the
 * audit scenario, a 44px lookahead bias cropped a fighter by ~12px at max zoom.
 *
 * Returns +Infinity when there are no targets, so a caller's `Math.min` ignores it.
 */
export function requiredZoomForFocus(
  targets: CameraTarget[],
  opts: {
    focusX: number;
    focusY: number;
    viewW: number;
    viewH: number;
    paddingRatio?: number;
    paddingPx?: number;
  }
): number {
  const pad = clamp(opts.paddingRatio ?? SAFE_PADDING_RATIO, 0, 0.45);
  const extra = Math.max(0, opts.paddingPx ?? 0);
  const usableW = Math.max(1, opts.viewW * (1 - pad * 2));
  const usableH = Math.max(1, opts.viewH * (1 - pad * 2));
  let needX = 0;
  let needY = 0;
  let any = false;
  for (const t of targets) {
    if (!t || !Number.isFinite(t.x) || !Number.isFinite(t.y)) continue;
    any = true;
    needX = Math.max(needX, Math.abs(t.x - opts.focusX) + Math.max(0, t.halfW ?? 0) + extra);
    needY = Math.max(needY, Math.abs(t.y - opts.focusY) + Math.max(0, t.halfH ?? 0) + extra);
  }
  if (!any) return Infinity;
  return Math.min(usableW / Math.max(1, needX * 2), usableH / Math.max(1, needY * 2));
}

/**
 * The focus the frame solver will aim at before arena clamping: weighted centre plus
 * movement/aim lookahead.
 *
 * Shared by `resolveZoomFloor` and `resolveCameraFrame` so the zoom floor and the
 * zoom solve cannot disagree about where the camera is looking.
 */
export function desiredFocus(
  targets: CameraTarget[],
  lookaheadScale = 1
): { x: number; y: number } {
  const c = weightedCenter(targets);
  const look = computeLookahead(targets);
  const k = clamp(lookaheadScale, 0, 1);
  return { x: c.x + look.x * k, y: c.y + look.y * k };
}

/** Finite-number coercion for optional inputs (`Number.isFinite` is not a type guard). */
function num(v: number | undefined, fallback = 0): number {
  return v !== undefined && Number.isFinite(v) ? v : fallback;
}

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  const k = clamp(t, 0, 1);
  return a + (b - a) * k;
}
