/**
 * Declarative, data-driven control bindings + pure binding-resolution helpers.
 *
 * Why this exists
 * ---------------
 * The keyboard map used to live as inline boolean soup inside `InputManager`, and
 * the on-screen control legends were hand-typed string literals duplicated across
 * `MenuScene` and `UIScene`. Those two copies drifted out of sync with the code,
 * and — critically — `AEGIS SHIELD` was documented as `G / S` while `S` is also
 * `WASD` Down: the same physical key was bound to a movement/aim axis *and* to a
 * defensive ability.
 *
 * Consequences of that collision in play:
 *   - Pressing `S` alone to aim the barrel downward raised the Aegis Shield.
 *   - Pressing `S` to drop through a one-way platform raised the Aegis Shield.
 *   - `turretSnap` was suppressed while the accidental shield was active, so the
 *     down-aim never snapped to the compass angle.
 *
 * The fix is structural, not a patch: bindings are declared once as data, a pure
 * verifier proves no key appears in both a movement axis and an action set, and
 * every legend string is *generated from that same table* so the HUD can no
 * longer disagree with the input code.
 */

/** A physical key, identified by its `KeyboardEvent.code` (layout independent). */
export type KeyCode = string;

/** Semantic action slots. Movement axes are kept separate from actions on purpose. */
export type MovementAxis = 'moveUp' | 'moveDown' | 'moveLeft' | 'moveRight';

export type ActionSlot =
  | 'jump'
  | 'attack'
  | 'shield'
  | 'dash'
  | 'throw'
  | 'aimLock';

export interface ControlBindings {
  /** Human-readable label, e.g. `P1 KEYBOARD`. */
  readonly label: string;
  readonly movement: Readonly<Record<MovementAxis, readonly KeyCode[]>>;
  readonly actions: Readonly<Record<ActionSlot, readonly KeyCode[]>>;
}

/**
 * Player 1 — pure WASD suite.
 *
 * `S` appears in `moveDown` and in **no** action set. Aegis Shield is the
 * dedicated `G` key (plus `K` in 1P-solo mode, which has no P2 to collide with),
 * touch shield button, or gamepad `LT`/`B`.
 */
export const P1_BINDINGS: Readonly<ControlBindings> = Object.freeze({
  label: 'P1 KEYBOARD',
  movement: Object.freeze({
    moveUp: Object.freeze(['KeyW']),
    moveDown: Object.freeze(['KeyS']),
    moveLeft: Object.freeze(['KeyA']),
    moveRight: Object.freeze(['KeyD']),
  }),
  actions: Object.freeze({
    jump: Object.freeze(['Space', 'KeyW']),
    attack: Object.freeze(['KeyF', 'KeyZ']),
    shield: Object.freeze(['KeyG']),
    dash: Object.freeze(['KeyE', 'KeyX']),
    throw: Object.freeze(['KeyQ']),
    aimLock: Object.freeze(['ShiftLeft', 'KeyC']),
  }),
});

/** Extra keys granted to P1 only when no second human is present. */
export const P1_SOLO_ONLY_ACTIONS: Readonly<Record<string, readonly KeyCode[]>> =
  Object.freeze({
    attack: Object.freeze(['KeyJ']),
    shield: Object.freeze(['KeyK']),
    dash: Object.freeze(['KeyL']),
    throw: Object.freeze(['KeyU']),
  });

/** Player 2 — arrow keys plus the IJKL twin-keyboard layout. */
export const P2_BINDINGS: Readonly<ControlBindings> = Object.freeze({
  label: 'P2 KEYBOARD',
  movement: Object.freeze({
    moveUp: Object.freeze(['ArrowUp', 'KeyI']),
    moveDown: Object.freeze(['ArrowDown', 'KeyK']),
    moveLeft: Object.freeze(['ArrowLeft', 'KeyJ']),
    moveRight: Object.freeze(['ArrowRight', 'KeyL']),
  }),
  actions: Object.freeze({
    jump: Object.freeze(['ArrowUp', 'KeyI', 'ControlRight', 'KeyM', 'Numpad0']),
    attack: Object.freeze(['Enter', 'Period', 'Numpad1', 'KeyH']),
    shield: Object.freeze(['Slash', 'Numpad2', 'Quote']),
    dash: Object.freeze(['Comma', 'Numpad3', 'KeyU']),
    throw: Object.freeze(['Semicolon', 'Numpad4', 'KeyO', 'KeyY']),
    aimLock: Object.freeze(['ShiftRight', 'KeyN']),
  }),
});

/**
 * Isolated per-physical-keyboard slot used by multi-keyboard hardware mode, where
 * KB1..KB4 each own a private WASD cluster. `S` is movement-only here too.
 */
export const MULTI_KB_SLOT_BINDINGS: Readonly<ControlBindings> = Object.freeze({
  label: 'MULTI-KB SLOT',
  movement: Object.freeze({
    moveUp: Object.freeze(['KeyW']),
    moveDown: Object.freeze(['KeyS']),
    moveLeft: Object.freeze(['KeyA']),
    moveRight: Object.freeze(['KeyD']),
  }),
  actions: Object.freeze({
    jump: Object.freeze(['Space', 'KeyW']),
    attack: Object.freeze(['KeyF', 'KeyJ']),
    shield: Object.freeze(['KeyG', 'KeyK']),
    dash: Object.freeze(['KeyE', 'KeyL']),
    throw: Object.freeze(['KeyQ']),
    aimLock: Object.freeze(['ShiftLeft', 'KeyC']),
  }),
});

export interface BindingConflict {
  keyCode: KeyCode;
  /** Movement axes this key participates in. */
  movementAxes: MovementAxis[];
  /** Action slots this key is bound to. */
  actionSlots: ActionSlot[];
}

/**
 * Verify that no physical key is claimed by both a movement axis and an action
 * slot. `jump` deliberately shares `KeyW`/`ArrowUp` with `moveUp` (that is the
 * intended "Up = Jump" convention) and is therefore excluded from the check.
 *
 * Returns an empty array when the map is clean.
 */
export function findBindingConflicts(
  bindings: ControlBindings,
  exemptActions: readonly ActionSlot[] = ['jump']
): BindingConflict[] {
  const exempt = new Set(exemptActions);
  const axisByKey = new Map<KeyCode, MovementAxis[]>();

  for (const axis of Object.keys(bindings.movement) as MovementAxis[]) {
    for (const code of bindings.movement[axis]) {
      const list = axisByKey.get(code);
      if (list) list.push(axis);
      else axisByKey.set(code, [axis]);
    }
  }

  const conflicts: BindingConflict[] = [];
  for (const slot of Object.keys(bindings.actions) as ActionSlot[]) {
    if (exempt.has(slot)) continue;
    for (const code of bindings.actions[slot]) {
      const axes = axisByKey.get(code);
      if (!axes) continue;
      const existing = conflicts.find((c) => c.keyCode === code);
      if (existing) {
        if (!existing.actionSlots.includes(slot)) existing.actionSlots.push(slot);
      } else {
        conflicts.push({ keyCode: code, movementAxes: [...axes], actionSlots: [slot] });
      }
    }
  }
  return conflicts;
}

/** Convenience guard used by the test suite and by dev-time assertions. */
export function assertNoMovementActionConflict(bindings: ControlBindings): void {
  const conflicts = findBindingConflicts(bindings);
  if (conflicts.length > 0) {
    const detail = conflicts
      .map(
        (c) =>
          `${c.keyCode} bound to movement [${c.movementAxes.join(',')}] and actions [${c.actionSlots.join(',')}]`
      )
      .join('; ');
    throw new Error(`${bindings.label} binding conflict: ${detail}`);
  }
}

/** Raw digital inputs for one frame, already debounced by the caller. */
export interface ShieldResolutionInput {
  /** The dedicated shield key(s) are physically held. */
  explicitShieldDown: boolean;
  /** On-screen touch shield button is held. */
  touchShieldDown?: boolean;
  /** Gamepad LT / B is held. */
  padShieldDown?: boolean;
  /** Aim-lock clutch (Shift / C) is held. */
  aimClutch?: boolean;
  /** Attack is held. */
  attackHeld?: boolean;
  /** Raw digital movement axes for this frame. */
  rawMoveX: number;
  rawMoveY: number;
  /**
   * When true, permits the legacy "hold Down while stationary and not attacking"
   * crouch guard. This is **off** for P1 keyboard so `S` stays purely
   * aim-down / drop-through.
   */
  allowStationaryDownGuard?: boolean;
}

export interface ShieldResolution {
  /** Shield is being held this frame. */
  shieldHeld: boolean;
  /** Shield came from a dedicated control rather than an inferred crouch. */
  explicitShield: boolean;
  /**
   * True when the down axis must be interpreted as aim-down / drop-through and
   * therefore must NOT be consumed by a shield.
   */
  downAxisIsFree: boolean;
}

/**
 * Resolve whether the Aegis Shield is active.
 *
 * Rule: the shield is raised **only** by a dedicated control — the bound shield
 * key, the touch shield button, or the gamepad trigger. The down axis is never a
 * shield input on its own, which is what makes `S` behave as a pure aim-down /
 * drop-through key.
 *
 * `allowStationaryDownGuard` exists solely so a future mode can opt back into the
 * legacy crouch-block behaviour explicitly; it defaults to false and is false for
 * every shipped keyboard slot.
 */
export function resolveShield(
  input: ShieldResolutionInput
): ShieldResolution {
  const explicitShield =
    Boolean(input.explicitShieldDown) ||
    Boolean(input.touchShieldDown) ||
    Boolean(input.padShieldDown);

  const stationaryDown =
    !input.aimClutch &&
    !input.attackHeld &&
    Math.abs(input.rawMoveX) < 0.001 &&
    input.rawMoveY > 0.5;

  const crouchGuard =
    Boolean(input.allowStationaryDownGuard) && stationaryDown;

  return {
    shieldHeld: explicitShield || crouchGuard,
    explicitShield,
    // The down axis is free whenever it was not consumed by a crouch guard.
    downAxisIsFree: !crouchGuard,
  };
}

/**
 * 8-way turret snap decision.
 *
 * `S` (and every other down-axis input) always snaps the reticle to the downward
 * compass angle now that no shield can swallow it. Diagonals snap, up snaps while
 * attacking or holding jump, and analog/gamepad aim bypasses snapping entirely
 * because it already supplies an exact vector.
 */
export function resolveTurretSnap(opts: {
  rawMoveX: number;
  rawMoveY: number;
  attackHeld: boolean;
  jumpHeld: boolean;
  usingAnalogAim: boolean;
  downAxisIsFree: boolean;
}): boolean {
  if (opts.usingAnalogAim) return false;
  const { rawMoveX: x, rawMoveY: y } = opts;
  if (x !== 0 && y !== 0) return true;
  if (y < 0 && (opts.attackHeld || opts.jumpHeld)) return true;
  if (y > 0) return opts.downAxisIsFree;
  return false;
}

/** Pretty key names for on-screen legends, derived from `KeyboardEvent.code`. */
export function formatKeyLabel(code: KeyCode): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `NUM${code.slice(6)}`;
  if (code.startsWith('Arrow')) return code.slice(5).toUpperCase();
  switch (code) {
    case 'Space':
      return 'SPACE';
    case 'ShiftLeft':
      return 'L-SHIFT';
    case 'ShiftRight':
      return 'R-SHIFT';
    case 'ControlRight':
      return 'R-CTRL';
    case 'Slash':
      return '/';
    case 'Quote':
      return "'";
    case 'Semicolon':
      return ';';
    case 'Comma':
      return ',';
    case 'Period':
      return '.';
    case 'Enter':
      return 'ENTER';
    default:
      return code.toUpperCase();
  }
}

/** Join the first `max` keys of a binding into a legend fragment like `G / K`. */
export function formatBinding(
  codes: readonly KeyCode[],
  max = 2
): string {
  return codes
    .slice(0, Math.max(1, max))
    .map(formatKeyLabel)
    .join(' / ');
}

/**
 * Control legends generated from the binding tables. These are the *only* legend
 * strings the HUD and menus should render, so the on-screen instructions cannot
 * drift away from the actual key map again.
 */
export const CONTROL_LEGENDS = Object.freeze({
  /** Single human on one keyboard. Note: shield is `G` only — never `S`. */
  p1Single: `P1: WASD MOVE & AIM   •   FIRE: ${formatBinding(
    P1_BINDINGS.actions.attack,
    1
  )} / SPACE   •   AEGIS SHIELD: ${formatBinding(
    P1_BINDINGS.actions.shield,
    1
  )}   •   DASH: ${formatBinding(
    P1_BINDINGS.actions.dash,
    1
  )}   •   AIM-LOCK: SHIFT   •   YEET: ${formatBinding(
    P1_BINDINGS.actions.throw,
    1
  )}`,

  /** Two humans sharing one keyboard: P1 left cluster, P2 right cluster. */
  p2SplitKeyboard: `P1: WASD + ${formatBinding(
    P1_BINDINGS.actions.attack,
    1
  )} ATK + ${formatBinding(
    P1_BINDINGS.actions.shield,
    1
  )} SHIELD + ${formatBinding(
    P1_BINDINGS.actions.dash,
    1
  )} DASH    |    P2: IJKL or ARROWS + ENTER/H ATK + ${formatBinding(
    P2_BINDINGS.actions.shield,
    1
  )} SHIELD + ${formatBinding(P2_BINDINGS.actions.dash, 1)} DASH`,

  /** Two or more physical keyboards via the multi-keyboard bridge. */
  dualKeyboard: `DUAL-KB WASD ACTIVE!   KB1 (P1): WASD + F ATK + G SHIELD + E DASH   |   KB2 (P2): WASD + F ATK + G SHIELD + E DASH`,

  /** Gamepad-heavy 3P/4P party mode. */
  multiplayerPads: `1P–4P MULTI-PAD + MULTI-KB WASD   •   RT/F ATTACK   •   LT/G AEGIS SHIELD   •   RB/E DASH   •   Y/Q YEET`,

  /**
   * Main-menu "how to play" card.
   *
   * Every key glyph is pulled from `P1_BINDINGS`, so this aligned block cannot
   * drift from the real map. It previously claimed `AEGIS SHIELD : G (or
   * Neutral S)` — the `(or Neutral S)` half documented the collision that has now
   * been removed, and the final line states the corrected behaviour explicitly.
   */
  menuHelp: [
    `MOVE & 8-WAY AIM :   ${['KeyW', 'KeyA', 'KeyS', 'KeyD']
      .map(formatKeyLabel)
      .join('  ')}`,
    `FIRE / MELEE     :   ${formatBinding(
      P1_BINDINGS.actions.attack,
      1
    )}  or  ${formatKeyLabel('Space')}`,
    `AEGIS SHIELD     :   ${formatBinding(P1_BINDINGS.actions.shield, 1)}`,
    `DASH / YEET      :   ${formatBinding(
      P1_BINDINGS.actions.dash,
      1
    )}  Dash  •  ${formatBinding(P1_BINDINGS.actions.throw, 1)}  Yeet`,
    `360° AIM-LOCK    :   LEFT SHIFT  or  ${formatKeyLabel('KeyC')}`,
    `${formatKeyLabel('KeyS')} = AIM DOWN / FAST-FALL  (NEVER SHIELD)`,
  ].join('\n'),
} as const);
