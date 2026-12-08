/**
 * InputManager — Unified input abstraction.
 * Merges keyboard + gamepad + touch (MobileControls) into one API
 * so gameplay code never cares which device the player used.
 */

import Phaser from 'phaser';
import { MobileControls } from './MobileControls';

export interface InputState {
  moveX: number; // -1..1
  moveY: number; // -1..1
  jump: boolean;
  jumpPressed: boolean;
  attack: boolean;
  attackPressed: boolean;
  dash: boolean;
  dashPressed: boolean;
  special: boolean;
  specialPressed: boolean;
  pause: boolean;
  pausePressed: boolean;
}

export class InputManager {
  private scene: Phaser.Scene;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private touch: MobileControls | null = null;
  private prev: InputState = this.blank();
  private gamepad: Phaser.Input.Gamepad.Gamepad | null = null;

  constructor(scene: Phaser.Scene, touchControls?: MobileControls | null) {
    this.scene = scene;
    this.touch = touchControls ?? null;

    const kb = scene.input.keyboard;
    if (kb) {
      this.cursors = kb.createCursorKeys();
      this.keys = kb.addKeys('W,A,S,D,J,K,L,SPACE,SHIFT,ENTER,ESC,P') as Record<string, Phaser.Input.Keyboard.Key>;
    }

    // Gamepad polling (optional, no-op if none connected)
    scene.input.gamepad?.on('connected', (pad: Phaser.Input.Gamepad.Gamepad) => {
      this.gamepad = pad;
    });
    scene.input.gamepad?.on('disconnected', () => {
      this.gamepad = null;
    });
  }

  setTouchControls(controls: MobileControls | null): void {
    this.touch = controls;
  }

  /** Call once per frame. Returns current merged state. */
  poll(): InputState {
    const s = this.blank();

    // --- Keyboard ---
    if (this.cursors) {
      if (this.cursors.left.isDown || this.keys['A']?.isDown) s.moveX -= 1;
      if (this.cursors.right.isDown || this.keys['D']?.isDown) s.moveX += 1;
      if (this.cursors.up.isDown || this.keys['W']?.isDown) s.moveY -= 1;
      if (this.cursors.down.isDown || this.keys['S']?.isDown) s.moveY += 1;
      s.jump = !!(this.cursors.up.isDown || this.keys['W']?.isDown || this.keys['SPACE']?.isDown);
      s.attack = !!(this.keys['J']?.isDown);
      s.dash = !!(this.keys['K']?.isDown || this.keys['SHIFT']?.isDown);
      s.special = !!(this.keys['L']?.isDown);
      s.pause = !!(this.keys['ESC']?.isDown || this.keys['P']?.isDown || this.keys['ENTER']?.isDown);
    }

    // --- Touch ---
    if (this.touch?.isEnabled) {
      const j = this.touch.joystick;
      if (j.active && j.magnitude > 0.15) {
        s.moveX += j.x;
        s.moveY += j.y;
      }
      s.jump = s.jump || this.touch.jumpHeld;
      s.attack = s.attack || this.touch.attackHeld;
      s.dash = s.dash || this.touch.dashHeld;
      s.special = s.special || this.touch.specialHeld;
    }

    // --- Gamepad ---
    if (this.gamepad) {
      const pad = this.gamepad;
      // Axis.getValue() applies the dead-zone threshold
      const ax = pad.axes?.[0]?.getValue() ?? 0;
      const ay = pad.axes?.[1]?.getValue() ?? 0;
      if (Math.abs(ax) > 0.2) s.moveX += ax;
      if (Math.abs(ay) > 0.2) s.moveY += ay;
      s.jump = s.jump || pad.buttons[0]?.pressed === true; // A / Cross
      s.attack = s.attack || pad.buttons[2]?.pressed === true; // X / Square
      s.dash = s.dash || pad.buttons[1]?.pressed === true; // B / Circle
      s.special = s.special || pad.buttons[3]?.pressed === true; // Y / Triangle
      s.pause = s.pause || pad.buttons[9]?.pressed === true; // Start
    }

    // Clamp
    s.moveX = Phaser.Math.Clamp(s.moveX, -1, 1);
    s.moveY = Phaser.Math.Clamp(s.moveY, -1, 1);

    // Edge-triggered "pressed"
    s.jumpPressed = s.jump && !this.prev.jump;
    s.attackPressed = s.attack && !this.prev.attack;
    s.dashPressed = s.dash && !this.prev.dash;
    s.specialPressed = s.special && !this.prev.special;
    s.pausePressed = s.pause && !this.prev.pause;

    this.prev = { ...s };
    return s;
  }

  private blank(): InputState {
    return {
      moveX: 0, moveY: 0,
      jump: false, jumpPressed: false,
      attack: false, attackPressed: false,
      dash: false, dashPressed: false,
      special: false, specialPressed: false,
      pause: false, pausePressed: false,
    };
  }
}
