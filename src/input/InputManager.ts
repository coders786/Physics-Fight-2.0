import { createEmptyCommandFrame, type CommandFrame } from '../core/CommandFrame';

export type ControlScheme = 'split_p1' | 'split_p2' | 'kbm' | 'gamepad';

export class InputManager {
  private keysDown = new Set<string>();
  private keysPressedThisTick = new Set<string>();
  private mouseButtonsDown = new Set<number>();
  private mouseButtonsPressed = new Set<number>();
  private prevGamepadButtons = new Map<number, boolean[]>();
  private mouseWorldX = 16;
  private mouseWorldY = 9;
  private mouseScreenX = 640;
  private mouseScreenY = 360;
  public useMouseForP1 = false;

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.keysDown.has(e.code)) {
      this.keysPressedThisTick.add(e.code);
    }
    this.keysDown.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
  };

  private onMouseMove = (e: MouseEvent): void => {
    const target = e.currentTarget as HTMLElement | null;
    if (!target) return;
    const rect = target.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.mouseScreenX = ((e.clientX - rect.left) / rect.width) * 1280;
    this.mouseScreenY = ((e.clientY - rect.top) / rect.height) * 720;
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (!this.mouseButtonsDown.has(e.button)) {
      this.mouseButtonsPressed.add(e.button);
    }
    this.mouseButtonsDown.add(e.button);
  };

  private onMouseUp = (e: MouseEvent): void => {
    this.mouseButtonsDown.delete(e.button);
  };

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  public attach(canvas: HTMLCanvasElement): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    canvas.addEventListener('mousemove', this.onMouseMove);
    canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    canvas.addEventListener('contextmenu', this.onContextMenu);
  }

  public detach(canvas: HTMLCanvasElement): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    canvas.removeEventListener('mousemove', this.onMouseMove);
    canvas.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    canvas.removeEventListener('contextmenu', this.onContextMenu);
  }

  public updateMouseWorld(screenToWorld: (sx: number, sy: number) => { x: number; y: number }): void {
    const w = screenToWorld(this.mouseScreenX, this.mouseScreenY);
    this.mouseWorldX = w.x;
    this.mouseWorldY = w.y;
  }

  public getMouseScreen(): { x: number; y: number } {
    return { x: this.mouseScreenX, y: this.mouseScreenY };
  }

  public getMouseWorld(): { x: number; y: number } {
    return { x: this.mouseWorldX, y: this.mouseWorldY };
  }

  public samplePlayerInput(playerIndex: number, scheme?: ControlScheme): CommandFrame {
    const resolved: ControlScheme =
      scheme ??
      (playerIndex === 0
        ? this.useMouseForP1
          ? 'kbm'
          : 'split_p1'
        : playerIndex === 1
          ? 'split_p2'
          : 'gamepad');

    // Check gamepad override if connected
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads[playerIndex] ?? null;

    if (resolved === 'gamepad' && pad) {
      return this.sampleGamepad(pad, playerIndex);
    }

    const frame = createEmptyCommandFrame();

    if (resolved === 'split_p1' || resolved === 'kbm') {
      const left = this.keysDown.has('KeyA');
      const right = this.keysDown.has('KeyD');
      const up = this.keysDown.has('KeyW');
      const down = this.keysDown.has('KeyS');

      frame.moveX = (right ? 1 : 0) - (left ? 1 : 0);
      frame.moveY = (down ? 1 : 0) - (up ? 1 : 0);
      frame.jumpHeld = up;
      frame.jumpPressed = this.keysPressedThisTick.has('KeyW');

      if (resolved === 'kbm') {
        frame.hasExplicitAim = true;
        frame.aimX = this.mouseWorldX;
        frame.aimY = this.mouseWorldY;
        frame.shootPressed = this.mouseButtonsPressed.has(0) || this.keysPressedThisTick.has('KeyR');
        frame.shootHeld = this.mouseButtonsDown.has(0) || this.keysDown.has('KeyR');
        frame.specialPressed = this.mouseButtonsPressed.has(2) || this.keysPressedThisTick.has('KeyQ');
        frame.dashPressed =
          this.keysPressedThisTick.has('Space') ||
          this.keysPressedThisTick.has('ShiftLeft') ||
          this.keysPressedThisTick.has('KeyE');
        frame.swapGrabPressed = this.keysPressedThisTick.has('KeyF');
      } else {
        frame.hasExplicitAim = false;
        const aimLen = Math.hypot(frame.moveX, frame.moveY);
        if (aimLen > 0) {
          frame.aimX = frame.moveX / aimLen;
          frame.aimY = frame.moveY / aimLen;
        } else {
          frame.aimX = 0;
          frame.aimY = 0;
        }
        frame.specialPressed = this.keysPressedThisTick.has('KeyQ');
        frame.dashPressed = this.keysPressedThisTick.has('KeyE') || this.keysPressedThisTick.has('Space');
        frame.shootPressed = this.keysPressedThisTick.has('KeyR');
        frame.shootHeld = this.keysDown.has('KeyR');
        frame.swapGrabPressed = this.keysPressedThisTick.has('KeyF');
      }
    } else if (resolved === 'split_p2') {
      const left = this.keysDown.has('ArrowLeft');
      const right = this.keysDown.has('ArrowRight');
      const up = this.keysDown.has('ArrowUp');
      const down = this.keysDown.has('ArrowDown');

      frame.moveX = (right ? 1 : 0) - (left ? 1 : 0);
      frame.moveY = (down ? 1 : 0) - (up ? 1 : 0);
      frame.jumpHeld = up;
      frame.jumpPressed = this.keysPressedThisTick.has('ArrowUp');
      frame.hasExplicitAim = false;
      const aimLen = Math.hypot(frame.moveX, frame.moveY);
      if (aimLen > 0) {
        frame.aimX = frame.moveX / aimLen;
        frame.aimY = frame.moveY / aimLen;
      } else {
        frame.aimX = 0;
        frame.aimY = 0;
      }
      frame.specialPressed = this.keysPressedThisTick.has('KeyI');
      frame.dashPressed = this.keysPressedThisTick.has('KeyO');
      frame.shootPressed = this.keysPressedThisTick.has('KeyP');
      frame.shootHeld = this.keysDown.has('KeyP');
      frame.swapGrabPressed =
        this.keysPressedThisTick.has('KeyK') || this.keysPressedThisTick.has('ShiftRight');
    }

    // Merge gamepad if connected to this slot
    if (pad && resolved !== 'gamepad') {
      const g = this.sampleGamepad(pad, playerIndex);
      if (Math.abs(g.moveX) > 0.15) frame.moveX = g.moveX;
      if (Math.abs(g.moveY) > 0.15) frame.moveY = g.moveY;
      frame.jumpPressed = frame.jumpPressed || g.jumpPressed;
      frame.jumpHeld = frame.jumpHeld || g.jumpHeld;
      frame.dashPressed = frame.dashPressed || g.dashPressed;
      frame.shootPressed = frame.shootPressed || g.shootPressed;
      frame.shootHeld = frame.shootHeld || g.shootHeld;
      frame.specialPressed = frame.specialPressed || g.specialPressed;
      frame.swapGrabPressed = frame.swapGrabPressed || g.swapGrabPressed;
      if (g.hasExplicitAim) {
        frame.aimX = g.aimX;
        frame.aimY = g.aimY;
        frame.hasExplicitAim = false;
      }
    }

    return frame;
  }

  private sampleGamepad(pad: Gamepad, slot: number): CommandFrame {
    const frame = createEmptyCommandFrame();
    const prev = this.prevGamepadButtons.get(slot) ?? [];
    const curr = pad.buttons.map((b) => b.pressed || b.value > 0.45);
    const justPressed = (idx: number): boolean => Boolean(curr[idx] && !prev[idx]);

    const lx = Math.abs(pad.axes[0] ?? 0) > 0.18 ? pad.axes[0] : 0;
    const ly = Math.abs(pad.axes[1] ?? 0) > 0.18 ? pad.axes[1] : 0;
    const dpadX = (curr[15] ? 1 : 0) - (curr[14] ? 1 : 0);
    const dpadY = (curr[13] ? 1 : 0) - (curr[12] ? 1 : 0);

    frame.moveX = Math.abs(dpadX) > 0 ? dpadX : lx;
    frame.moveY = Math.abs(dpadY) > 0 ? dpadY : ly;
    frame.jumpHeld = Boolean(curr[0]) || frame.moveY < -0.5;
    frame.jumpPressed = justPressed(0) || (frame.moveY < -0.6 && (pad.axes[1] ?? 0) < -0.6);

    const rx = pad.axes[2] ?? 0;
    const ry = pad.axes[3] ?? 0;
    if (Math.hypot(rx, ry) > 0.25) {
      const len = Math.hypot(rx, ry);
      frame.aimX = rx / len;
      frame.aimY = ry / len;
      frame.hasExplicitAim = false;
    } else if (Math.hypot(frame.moveX, frame.moveY) > 0.2) {
      const len = Math.hypot(frame.moveX, frame.moveY);
      frame.aimX = frame.moveX / len;
      frame.aimY = frame.moveY / len;
    }

    frame.shootHeld = Boolean(curr[7]);
    frame.shootPressed = justPressed(7);
    frame.dashPressed = justPressed(5) || justPressed(6);
    frame.specialPressed = justPressed(4) || justPressed(1);
    frame.swapGrabPressed = justPressed(3);

    this.prevGamepadButtons.set(slot, curr);
    return frame;
  }

  public endTick(): void {
    this.keysPressedThisTick.clear();
    this.mouseButtonsPressed.clear();
  }
}
