import Phaser from 'phaser';
import { multiKeyboard } from '../services/multiKeyboard';
import { storage } from '../services/storage';
import {
  resolveShield,
  resolveTurretSnap,
} from './InputBindings';
import { PlayerInputState } from '../types';

export interface TouchControlState {
  stickX: number;
  stickY: number;
  aimStickX: number;
  aimStickY: number;
  jumpTriggered: boolean;
  attackDown: boolean;
  attackJustPressed: boolean;
  dashJustPressed: boolean;
  shieldDown?: boolean;
  throwJustPressed: boolean;
}

interface SlotEdgeState {
  prevSpace: boolean;
  prevUpDir: boolean;
  prevAttack: boolean;
  prevDash: boolean;
  prevShield: boolean;
  prevThrow: boolean;
}

/**
 * Unified Multi-Device Input Controller:
 * 1. Single-Keyboard 1P: ONLY WASD aiming + movement (zero mouse / zero Arrow-turret distraction).
 * 2. Single-Keyboard 2P: P1 = WASD aiming + movement | P2 = Arrow-Keys aiming + movement.
 * 3. Multi-Keyboard Hardware Mode (2–4 physical keyboards via MultiKeyboardManager):
 *    KB1 (P1), KB2 (P2), KB3 (P3), KB4 (P4) ALL use WASD independently on their own keyboard!
 * 4. 4-Controller Support (W3C Gamepad API slots 0..3): Up to 4 simultaneous controllers
 *    with Twin-Stick + Left-Stick 8-way/360° aiming & smart 1KB+1Pad couch co-op handoff!
 */
export class InputManager {
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;

  private slotEdges: SlotEdgeState[] = [0, 1, 2, 3].map(() => ({
    prevSpace: false,
    prevUpDir: false,
    prevAttack: false,
    prevDash: false,
    prevShield: false,
    prevThrow: false,
  }));

  private leftShiftDown = false;
  private rightShiftDown = false;
  private rightCtrlDown = false;
  private p1KeyboardUsedEver = false;
  private p2KeyboardUsedEver = false;

  private prevPadButtons = new Map<number, boolean[]>();

  public touchState: TouchControlState = {
    stickX: 0,
    stickY: 0,
    aimStickX: 0,
    aimStickY: 0,
    jumpTriggered: false,
    attackDown: false,
    attackJustPressed: false,
    dashJustPressed: false,
    shieldDown: false,
    throwJustPressed: false,
  };

  constructor(scene: Phaser.Scene) {
    multiKeyboard.init();

    if (scene.input.keyboard) {
      this.keys = scene.input.keyboard.addKeys({
        // Player 1 Pure WASD Suite:
        W: Phaser.Input.Keyboard.KeyCodes.W,
        A: Phaser.Input.Keyboard.KeyCodes.A,
        S: Phaser.Input.Keyboard.KeyCodes.S,
        D: Phaser.Input.Keyboard.KeyCodes.D,
        Q: Phaser.Input.Keyboard.KeyCodes.Q,
        V: Phaser.Input.Keyboard.KeyCodes.V,
        C: Phaser.Input.Keyboard.KeyCodes.C,
        Z: Phaser.Input.Keyboard.KeyCodes.Z,
        X: Phaser.Input.Keyboard.KeyCodes.X,
        U: Phaser.Input.Keyboard.KeyCodes.U,
        ALT: Phaser.Input.Keyboard.KeyCodes.ALT,
        SPACE: Phaser.Input.Keyboard.KeyCodes.SPACE,
        F: Phaser.Input.Keyboard.KeyCodes.F,
        G: Phaser.Input.Keyboard.KeyCodes.G,
        E: Phaser.Input.Keyboard.KeyCodes.E,
        J: Phaser.Input.Keyboard.KeyCodes.J,
        K: Phaser.Input.Keyboard.KeyCodes.K,
        L: Phaser.Input.Keyboard.KeyCodes.L,

        // Player 2 Pure Arrow-Keys + IJKL WASD-Twin Suite (zero overlap with P1 in 2P!):
        UP: Phaser.Input.Keyboard.KeyCodes.UP,
        LEFT: Phaser.Input.Keyboard.KeyCodes.LEFT,
        DOWN: Phaser.Input.Keyboard.KeyCodes.DOWN,
        RIGHT: Phaser.Input.Keyboard.KeyCodes.RIGHT,
        I: Phaser.Input.Keyboard.KeyCodes.I,
        O: Phaser.Input.Keyboard.KeyCodes.O,
        H: Phaser.Input.Keyboard.KeyCodes.H,
        N: Phaser.Input.Keyboard.KeyCodes.N,
        Y: Phaser.Input.Keyboard.KeyCodes.Y,
        SEMICOLON: Phaser.Input.Keyboard.KeyCodes.SEMICOLON,
        QUOTES: Phaser.Input.Keyboard.KeyCodes.QUOTES,
        M: Phaser.Input.Keyboard.KeyCodes.M,
        PERIOD: Phaser.Input.Keyboard.KeyCodes.PERIOD,
        FORWARD_SLASH: Phaser.Input.Keyboard.KeyCodes.FORWARD_SLASH,
        COMMA: Phaser.Input.Keyboard.KeyCodes.COMMA,
        ENTER: Phaser.Input.Keyboard.KeyCodes.ENTER,
        NUM0: Phaser.Input.Keyboard.KeyCodes.NUMPAD_ZERO,
        NUM1: Phaser.Input.Keyboard.KeyCodes.NUMPAD_ONE,
        NUM2: Phaser.Input.Keyboard.KeyCodes.NUMPAD_TWO,
        NUM3: Phaser.Input.Keyboard.KeyCodes.NUMPAD_THREE,
        NUM4: Phaser.Input.Keyboard.KeyCodes.NUMPAD_FOUR,
      }) as Record<string, Phaser.Input.Keyboard.Key>;
    }

    if (typeof window !== 'undefined') {
      const onKeyDown = (ev: KeyboardEvent) => {
        if (ev.code === 'ShiftLeft') this.leftShiftDown = true;
        if (ev.code === 'ShiftRight') this.rightShiftDown = true;
        if (ev.code === 'ControlRight') this.rightCtrlDown = true;
        if (
          ev.code === 'KeyW' ||
          ev.code === 'KeyA' ||
          ev.code === 'KeyS' ||
          ev.code === 'KeyD' ||
          ev.code === 'KeyF'
        ) {
          this.p1KeyboardUsedEver = true;
        }
        if (
          ev.code === 'ArrowUp' ||
          ev.code === 'ArrowDown' ||
          ev.code === 'ArrowLeft' ||
          ev.code === 'ArrowRight' ||
          ev.code === 'KeyI' ||
          ev.code === 'KeyJ' ||
          ev.code === 'KeyK' ||
          ev.code === 'KeyL' ||
          ev.code === 'Enter'
        ) {
          this.p2KeyboardUsedEver = true;
        }
        if (
          ev.code === 'Space' ||
          ev.code === 'ArrowUp' ||
          ev.code === 'ArrowDown' ||
          ev.code === 'ArrowLeft' ||
          ev.code === 'ArrowRight'
        ) {
          ev.preventDefault();
        }
      };
      const onKeyUp = (ev: KeyboardEvent) => {
        if (ev.code === 'ShiftLeft') this.leftShiftDown = false;
        if (ev.code === 'ShiftRight') this.rightShiftDown = false;
        if (ev.code === 'ControlRight') this.rightCtrlDown = false;
      };
      const resetAllKeys = () => {
        this.leftShiftDown = false;
        this.rightShiftDown = false;
        this.rightCtrlDown = false;
        multiKeyboard.clearAllPressed();
        if (this.keys) {
          for (const keyObj of Object.values(this.keys)) {
            keyObj.reset();
          }
        }
      };
      const onVisChange = () => {
        if (document.hidden) resetAllKeys();
      };
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', resetAllKeys);
      document.addEventListener('visibilitychange', onVisChange);

      scene.events.once('shutdown', () => {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', resetAllKeys);
        document.removeEventListener('visibilitychange', onVisChange);
      });
    }
  }

  private static touchDetectedEver = false;
  private static touchListenerAttached = false;

  static ensureTouchDetection(): void {
    if (this.touchListenerAttached || typeof window === 'undefined') return;
    this.touchListenerAttached = true;
    window.addEventListener(
      'touchstart',
      () => {
        this.touchDetectedEver = true;
      },
      { passive: true }
    );
    window.addEventListener(
      'pointerdown',
      (ev: PointerEvent) => {
        if (ev.pointerType === 'touch') {
          this.touchDetectedEver = true;
        }
      },
      { passive: true }
    );
  }

  static shouldShowTouchControls(): boolean {
    this.ensureTouchDetection();
    const mode = storage.get().touchControlsMode;
    if (mode === 'on') return true;
    if (mode === 'off') return false;
    if (typeof window === 'undefined') return false;
    if (this.touchDetectedEver) return true;
    const coarsePointer =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;
    return coarsePointer && window.innerWidth <= 960;
  }

  public getConnectedGamepadCount(): number {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return 0;
    const pads = navigator.getGamepads();
    let count = 0;
    for (let i = 0; i < pads.length; i++) {
      if (pads[i] && pads[i]!.connected !== false) count++;
    }
    return count;
  }

  public readPlayerInput(
    playerIndex: 0 | 1 | 2 | 3,
    singleHumanMode: boolean
  ): PlayerInputState {
    const pad = this.resolveGamepadForPlayer(playerIndex, singleHumanMode);

    // 1. Hardware Multi-Keyboard Mode (2..4 distinct physical keyboards connected):
    //    Every assigned keyboard (KB1 -> P1, KB2 -> P2, KB3 -> P3, KB4 -> P4) uses WASD independently!
    if (multiKeyboard.hasMultipleKeyboards()) {
      return this.readIsolatedWasdSlot(playerIndex, pad);
    }

    // 2. Standard Single-Keyboard / Dual-Zone Keyboard + 4-Controller Mode:
    if (playerIndex === 0) {
      return this.readSingleKbP1(pad, singleHumanMode);
    }
    if (playerIndex === 1) {
      return this.readSingleKbP2(pad);
    }

    // Players 3 & 4 (Slots 2 & 3): Driven by Controllers GP2 / GP3 (or KB3 / KB4 when connected)
    return (
      pad ?? {
        moveX: 0,
        moveY: 0,
        aimX: 0,
        aimY: 0,
        jumpPressed: false,
        jumpHeld: false,
        airJumpAllowed: true,
        crouchShield: false,
        shieldPressed: false,
        attackPressed: false,
        attackHeld: false,
        dashPressed: false,
        throwPressed: false,
      }
    );
  }

  /**
   * Reads an isolated physical keyboard slot (`KB1`..`KB4`) using pure WASD bindings
   * so multiple physical keyboards can use the exact same WASD layout simultaneously!
   */
  private readIsolatedWasdSlot(
    slot: 0 | 1 | 2 | 3,
    pad: PlayerInputState | null
  ): PlayerInputState {
    const edge = this.slotEdges[slot];
    const isDown = (code: string) => multiKeyboard.isCodeDownForSlot(slot, code);

    let rawX = 0;
    let rawY = 0;
    if (isDown('KeyA')) rawX -= 1;
    if (isDown('KeyD')) rawX += 1;
    if (isDown('KeyW')) rawY -= 1;
    if (isDown('KeyS')) rawY += 1;

    const aimClutch = isDown('KeyC') || isDown('ShiftLeft');
    let mx = aimClutch ? 0 : rawX;
    let my = aimClutch ? 0 : rawY;

    if (pad && Math.hypot(pad.moveX, pad.moveY) > 0.2) {
      mx = pad.moveX;
      my = pad.moveY;
    }

    const spaceHeld = isDown('Space');
    const spaceJust = spaceHeld && !edge.prevSpace;
    edge.prevSpace = spaceHeld;

    const wHeld = !aimClutch && isDown('KeyW');
    const wJust = wHeld && !edge.prevUpDir;
    edge.prevUpDir = wHeld;

    const jumpPressed = spaceJust || wJust || Boolean(pad?.jumpPressed);
    const jumpHeld = spaceHeld || wHeld || Boolean(pad?.jumpHeld);

    const atkHeld =
      isDown('KeyF') || isDown('KeyJ') || Boolean(pad?.attackHeld);
    const attackPressed =
      (atkHeld && !edge.prevAttack) || Boolean(pad?.attackPressed);
    edge.prevAttack = atkHeld;

    const dashHeld = isDown('KeyE') || isDown('KeyL');
    const dashPressed =
      (dashHeld && !edge.prevDash) || Boolean(pad?.dashPressed);
    edge.prevDash = dashHeld;

    const throwHeld = isDown('KeyQ');
    const throwPressed =
      (throwHeld && !edge.prevThrow) || Boolean(pad?.throwPressed);
    edge.prevThrow = throwHeld;

    // Dedicated shield keys (G / K) only. Each isolated keyboard slot owns a
    // private WASD cluster, so `S` must stay a pure movement/aim-down axis here
    // too — the stationary-S crouch guard is removed for the same reason as P1.
    const shield = resolveShield({
      explicitShieldDown: isDown('KeyG') || isDown('KeyK'),
      padShieldDown: Boolean(pad?.crouchShield),
      aimClutch,
      attackHeld: atkHeld,
      rawMoveX: rawX,
      rawMoveY: rawY,
      allowStationaryDownGuard: false,
    });
    const explicitShield = shield.explicitShield;
    const shieldHeld = shield.shieldHeld;
    const shieldPressed =
      (shieldHeld && !edge.prevShield) || Boolean(pad?.shieldPressed);
    edge.prevShield = shieldHeld;

    const usePadAim = Boolean(pad && Math.hypot(pad.aimX, pad.aimY) > 0.24);
    const aimX = usePadAim ? pad!.aimX : rawX;
    const aimY = usePadAim ? pad!.aimY : rawY;
    // All 8 WASD directions (including W+Attack anti-air & S/S+D/S+A down-aim) snap crisply!
    const turretSnap = resolveTurretSnap({
      rawMoveX: rawX,
      rawMoveY: rawY,
      attackHeld: atkHeld,
      jumpHeld: spaceHeld,
      usingAnalogAim: usePadAim,
      downAxisIsFree: shield.downAxisIsFree,
    });

    return {
      moveX: Phaser.Math.Clamp(mx, -1, 1),
      moveY: Phaser.Math.Clamp(my, -1, 1),
      aimX,
      aimY,
      aimClutch,
      aimPitchRate: 0,
      directAim: usePadAim,
      turretSnap,
      jumpPressed,
      jumpHeld,
      airJumpAllowed: jumpPressed,
      crouchShield: shieldHeld,
      explicitShield: explicitShield || Boolean(pad?.explicitShield),
      shieldPressed,
      attackPressed,
      attackHeld: atkHeld,
      dashPressed,
      throwPressed,
    };
  }

  /**
   * Single-Keyboard Player 1: Pure WASD-ONLY Aiming + Movement!
   * Arrow keys & mouse are NEVER bound to P1 so P1 stays 100% streamlined on WASD.
   */
  private readSingleKbP1(
    pad: PlayerInputState | null,
    singleHumanMode = true
  ): PlayerInputState {
    const k = this.keys;
    const edge = this.slotEdges[0];
    let rawX = 0;
    let rawY = 0;

    if (k) {
      if (k.A.isDown) rawX -= 1;
      if (k.D.isDown) rawX += 1;
      if (k.W.isDown) rawY -= 1;
      if (k.S.isDown) rawY += 1;
    }

    const aimClutch = Boolean(
      this.leftShiftDown || (k && (k.C.isDown || k.ALT.isDown))
    );

    // Optional fine barrel vernier (V down) preserved for sniper micro-trim
    let aimPitchRate = 0;
    if (k && k.V.isDown) aimPitchRate += 1;

    let mx = aimClutch ? 0 : rawX;
    let my = aimClutch ? 0 : rawY;

    if (Math.hypot(this.touchState.stickX, this.touchState.stickY) > 0.14) {
      mx = this.touchState.stickX;
      my = this.touchState.stickY;
    }
    if (pad && Math.hypot(pad.moveX, pad.moveY) > 0.2) {
      mx = pad.moveX;
      my = pad.moveY;
    }

    const spaceHeld = Boolean(k && k.SPACE.isDown);
    const spaceJust = spaceHeld && !edge.prevSpace;
    edge.prevSpace = spaceHeld;

    const wHeld = Boolean(!aimClutch && k && k.W.isDown);
    const wJust = wHeld && !edge.prevUpDir;
    edge.prevUpDir = wHeld;

    const jumpPressed =
      spaceJust ||
      wJust ||
      this.touchState.jumpTriggered ||
      Boolean(pad?.jumpPressed);
    const jumpHeld = spaceHeld || wHeld || Boolean(pad?.jumpHeld);
    this.touchState.jumpTriggered = false;

    // In 2P+ mode, J/K/L/U belong exclusively to Player 2's IJKL zone so P1 & P2 NEVER collide!
    const atkHeld =
      Boolean(
        k &&
          (k.F.isDown ||
            k.Z.isDown ||
            (singleHumanMode && k.J.isDown))
      ) ||
      this.touchState.attackDown ||
      Boolean(pad?.attackHeld);
    const attackPressed =
      (atkHeld && !edge.prevAttack) ||
      this.touchState.attackJustPressed ||
      Boolean(pad?.attackPressed);
    edge.prevAttack = atkHeld;
    this.touchState.attackJustPressed = false;

    // Dash: E / X (plus L only in 1P solo mode)
    const dashHeld = Boolean(
      k && (k.E.isDown || k.X.isDown || (singleHumanMode && k.L.isDown))
    );
    const dashPressed =
      (dashHeld && !edge.prevDash) ||
      this.touchState.dashJustPressed ||
      Boolean(pad?.dashPressed);
    edge.prevDash = dashHeld;
    this.touchState.dashJustPressed = false;

    // Throw / Yeet Weapon: Q (plus U only in 1P solo mode)
    const throwHeld = Boolean(
      k && (k.Q.isDown || (singleHumanMode && k.U.isDown))
    );
    const throwPressed =
      (throwHeld && !edge.prevThrow) ||
      this.touchState.throwJustPressed ||
      Boolean(pad?.throwPressed);
    edge.prevThrow = throwHeld;
    this.touchState.throwJustPressed = false;

    // AEGIS SHIELD is a DEDICATED-CONTROL-ONLY ability for P1: the bound `G` key
    // (plus `K` when P1 has the keyboard to themselves), the on-screen touch
    // shield button, or a gamepad trigger. `S` is never a shield input.
    //
    // This removes the old `stationary neutral-S crouch block` fallback, which
    // collided with `S` being WASD-Down: holding S on the ground used to raise the
    // shield *and* aim down simultaneously, and it suppressed `turretSnap` so the
    // reticle never snapped to the downward compass angle. S now cleanly aims down
    // (and triggers the mid-air fast-fall / Down+Dash Meteor Slam) with no
    // accidental Aegis Shield.
    const shieldKeysDown = Boolean(
      k && (k.G.isDown || (singleHumanMode && k.K.isDown))
    );
    const shield = resolveShield({
      explicitShieldDown: shieldKeysDown,
      touchShieldDown: this.touchState.shieldDown,
      padShieldDown: Boolean(pad?.crouchShield),
      aimClutch,
      attackHeld: atkHeld,
      rawMoveX: rawX,
      rawMoveY: rawY,
      allowStationaryDownGuard: false,
    });
    const explicitShield = shield.explicitShield;
    const shieldHeld = shield.shieldHeld;
    const shieldPressed =
      (shieldHeld && !edge.prevShield) || Boolean(pad?.shieldPressed);
    edge.prevShield = shieldHeld;

    let aimX = rawX;
    let aimY = rawY;
    let directAim = false;
    const turretSnap = resolveTurretSnap({
      rawMoveX: rawX,
      rawMoveY: rawY,
      attackHeld: atkHeld,
      jumpHeld: spaceHeld,
      usingAnalogAim: false,
      downAxisIsFree: shield.downAxisIsFree,
    });

    if (
      Math.hypot(this.touchState.aimStickX, this.touchState.aimStickY) > 0.18
    ) {
      aimX = this.touchState.aimStickX;
      aimY = this.touchState.aimStickY;
      directAim = true;
    } else if (
      Math.hypot(this.touchState.stickX, this.touchState.stickY) > 0.18
    ) {
      aimX = this.touchState.stickX;
      aimY = this.touchState.stickY;
      directAim = true;
    } else if (pad && Math.hypot(pad.aimX, pad.aimY) > 0.24) {
      aimX = pad.aimX;
      aimY = pad.aimY;
      directAim = true;
    }

    return {
      moveX: Phaser.Math.Clamp(mx, -1, 1),
      moveY: Phaser.Math.Clamp(my, -1, 1),
      aimX,
      aimY,
      aimClutch,
      aimPitchRate: Phaser.Math.Clamp(aimPitchRate, -1, 1),
      directAim,
      turretSnap,
      jumpPressed,
      jumpHeld,
      airJumpAllowed: jumpPressed,
      crouchShield: shieldHeld,
      explicitShield: explicitShield || Boolean(pad?.explicitShield),
      shieldPressed,
      attackPressed,
      attackHeld: atkHeld,
      dashPressed,
      throwPressed,
    };
  }

  /**
   * Player 2 Keyboard Suite (supports BOTH Arrow+Numpad AND IJKL WASD-Twin layout for 2nd Keyboard!):
   * - IJKL Layout: I/J/K/L Move & 8-Way Aim | H/Enter/. Attack | '/ForwardSlash Shield | U/, Dash | O/; Yeet | R-Shift/N Aim-Lock
   * - Arrows Layout: Arrows Move & 8-Way Aim | Enter/./Num1 Attack | //Num2 Shield | ,/Num3 Dash | ;/'/Num4 Yeet | R-Shift Aim-Lock
   */
  private readSingleKbP2(pad: PlayerInputState | null): PlayerInputState {
    const k = this.keys;
    const edge = this.slotEdges[1];
    const layout = storage.get().p2KeyboardLayout ?? 'auto';
    const allowArrows = layout !== 'ijkl';
    const allowIjkl = layout !== 'arrows';

    let rawX = 0;
    let rawY = 0;

    if (k) {
      if ((allowArrows && k.LEFT.isDown) || (allowIjkl && k.J.isDown)) rawX -= 1;
      if ((allowArrows && k.RIGHT.isDown) || (allowIjkl && k.L.isDown)) rawX += 1;
      if ((allowArrows && k.UP.isDown) || (allowIjkl && k.I.isDown)) rawY -= 1;
      if ((allowArrows && k.DOWN.isDown) || (allowIjkl && k.K.isDown)) rawY += 1;
    }

    const aimClutch = Boolean(
      this.rightShiftDown || (allowIjkl && k && k.N.isDown)
    );
    let mx = aimClutch ? 0 : rawX;
    let my = aimClutch ? 0 : rawY;

    if (pad && Math.hypot(pad.moveX, pad.moveY) > 0.2) {
      mx = pad.moveX;
      my = pad.moveY;
    }

    const altJumpHeld = Boolean(
      this.rightCtrlDown || (k && (k.M.isDown || k.NUM0.isDown))
    );
    const altJumpJust = altJumpHeld && !edge.prevSpace;
    edge.prevSpace = altJumpHeld;

    const upHeld = Boolean(
      !aimClutch &&
        k &&
        ((allowArrows && k.UP.isDown) || (allowIjkl && k.I.isDown))
    );
    const upJust = upHeld && !edge.prevUpDir;
    edge.prevUpDir = upHeld;

    const jumpPressed = altJumpJust || upJust || Boolean(pad?.jumpPressed);
    const jumpHeld = altJumpHeld || upHeld || Boolean(pad?.jumpHeld);

    const atkHeld =
      Boolean(
        k &&
          (k.ENTER.isDown ||
            k.PERIOD.isDown ||
            k.NUM1.isDown ||
            (allowIjkl && k.H.isDown))
      ) || Boolean(pad?.attackHeld);
    const attackPressed =
      (atkHeld && !edge.prevAttack) || Boolean(pad?.attackPressed);
    edge.prevAttack = atkHeld;

    // P2 Shield: Forward-Slash `/` or Numpad 2 or Quotes `'` in IJKL mode.
    // The stationary Down/K crouch guard is removed so P2's down axis stays a
    // pure aim-down / fast-fall input, exactly like P1's `S`.
    const shield = resolveShield({
      explicitShieldDown: Boolean(
        k &&
          (k.FORWARD_SLASH.isDown ||
            k.NUM2.isDown ||
            (allowIjkl && k.QUOTES.isDown))
      ),
      padShieldDown: Boolean(pad?.crouchShield),
      aimClutch,
      attackHeld: atkHeld,
      rawMoveX: rawX,
      rawMoveY: rawY,
      allowStationaryDownGuard: false,
    });
    const explicitShield = shield.explicitShield;
    const shieldHeld = shield.shieldHeld;
    const shieldPressed =
      (shieldHeld && !edge.prevShield) || Boolean(pad?.shieldPressed);
    edge.prevShield = shieldHeld;

    // P2 Dash: Comma `,` or Numpad 3 or `U` in IJKL mode
    const dashHeld = Boolean(
      k && (k.COMMA.isDown || k.NUM3.isDown || (allowIjkl && k.U.isDown))
    );
    const dashPressed =
      (dashHeld && !edge.prevDash) || Boolean(pad?.dashPressed);
    edge.prevDash = dashHeld;

    // P2 Throw/Yeet: Semicolon `;` or Numpad 4 or `O`/`Y` in IJKL mode (or Quotes in Arrows-only mode)
    const throwHeld = Boolean(
      k &&
        (k.SEMICOLON.isDown ||
          k.NUM4.isDown ||
          (allowArrows && !allowIjkl && k.QUOTES.isDown) ||
          (allowIjkl && (k.O.isDown || k.Y.isDown)))
    );
    const throwPressed =
      (throwHeld && !edge.prevThrow) || Boolean(pad?.throwPressed);
    edge.prevThrow = throwHeld;

    const usePadAim = Boolean(pad && Math.hypot(pad.aimX, pad.aimY) > 0.24);
    const turretSnap = resolveTurretSnap({
      rawMoveX: rawX,
      rawMoveY: rawY,
      attackHeld: atkHeld,
      jumpHeld: altJumpHeld,
      usingAnalogAim: usePadAim,
      downAxisIsFree: shield.downAxisIsFree,
    });

    return {
      moveX: Phaser.Math.Clamp(mx, -1, 1),
      moveY: Phaser.Math.Clamp(my, -1, 1),
      aimX: usePadAim ? pad!.aimX : rawX,
      aimY: usePadAim ? pad!.aimY : rawY,
      aimClutch,
      aimPitchRate: 0,
      directAim: usePadAim,
      turretSnap,
      jumpPressed,
      jumpHeld,
      airJumpAllowed: jumpPressed,
      crouchShield: shieldHeld,
      explicitShield: explicitShield || Boolean(pad?.explicitShield),
      shieldPressed,
      attackPressed,
      attackHeld: atkHeld,
      dashPressed,
      throwPressed,
    };
  }

  /**
   * Smart 4-Controller Mapping (Supports Xbox, DualSense, Switch Pro, 8BitDo across Slots 0..3):
   * - 2..4 controllers connected -> strict 1:1 slot mapping (GP0->P1, GP1->P2, GP2->P3, GP3->P4).
   * - 1 controller + 2+ humans where P1 uses Keyboard -> GP0 seamlessly drives P2!
   */
  private resolveGamepadForPlayer(
    playerIndex: 0 | 1 | 2 | 3,
    singleHumanMode: boolean
  ): PlayerInputState | null {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
    const rawPads = navigator.getGamepads();
    const activeIndices: number[] = [];
    for (let i = 0; i < rawPads.length && activeIndices.length < 4; i++) {
      if (rawPads[i] && rawPads[i]!.connected !== false) {
        activeIndices.push(i);
      }
    }
    if (activeIndices.length === 0) return null;

    if (
      !singleHumanMode &&
      activeIndices.length === 1 &&
      this.p1KeyboardUsedEver &&
      !this.p2KeyboardUsedEver
    ) {
      if (playerIndex === 1) return this.readGamepadHardware(activeIndices[0]);
      return null;
    }

    if (playerIndex < activeIndices.length) {
      return this.readGamepadHardware(activeIndices[playerIndex]);
    }
    return null;
  }

  private readGamepadHardware(padIdx: number): PlayerInputState | null {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    const gp = pads[padIdx];
    if (!gp || gp.connected === false) return null;

    const prev = this.prevPadButtons.get(padIdx) ?? [];
    const cur = gp.buttons.map((b) => Boolean(b?.pressed || (b?.value ?? 0) > 0.45));
    this.prevPadButtons.set(padIdx, cur);

    const just = (i: number) => Boolean(cur[i] && !prev[i]);

    // Left Stick + D-Pad (buttons 12..15) unified movement & 8-way aim
    let dpadX = 0;
    let dpadY = 0;
    if (cur[14]) dpadX -= 1;
    if (cur[15]) dpadX += 1;
    if (cur[12]) dpadY -= 1;
    if (cur[13]) dpadY += 1;

    const rawLx = gp.axes[0] ?? 0;
    const rawLy = gp.axes[1] ?? 0;
    const lMag = Math.hypot(rawLx, rawLy);
    const lx = lMag > 0.18 ? rawLx : dpadX;
    const ly = lMag > 0.18 ? rawLy : dpadY;

    // Right Stick Twin-Stick 360° Aim override (falls back to Left Stick / D-Pad!)
    const rawRx = gp.axes[2] ?? 0;
    const rawRy = gp.axes[3] ?? 0;
    const rMag = Math.hypot(rawRx, rawRy);
    const rx = rMag > 0.22 ? rawRx : lx;
    const ry = rMag > 0.22 ? rawRy : ly;

    // LB (btn 4) = Aim-Clutch / Strafe-Lock on controller!
    const aimClutch = Boolean(cur[4]);
    const shieldHeld = Boolean(cur[6] || cur[1]); // LT or B/Circle
    const shieldPressed = just(6) || just(1);

    return {
      moveX: aimClutch ? 0 : lx,
      moveY: aimClutch ? 0 : ly,
      aimX: rx,
      aimY: ry,
      aimClutch,
      directAim: rMag > 0.22 || lMag > 0.22,
      turretSnap: rMag <= 0.22 && lMag <= 0.22 && (dpadX !== 0 || dpadY !== 0),
      jumpPressed: just(0), // A / Cross
      jumpHeld: Boolean(cur[0]),
      airJumpAllowed: true,
      crouchShield: shieldHeld,
      explicitShield: shieldHeld,
      shieldPressed,
      attackPressed: just(2) || just(7), // X/Square or RT
      attackHeld: Boolean(cur[2] || cur[7]),
      dashPressed: just(5), // RB
      throwPressed: just(3), // Y / Triangle
    };
  }
}
