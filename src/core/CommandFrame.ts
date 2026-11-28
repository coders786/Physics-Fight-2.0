export interface CommandFrame {
  moveX: number; // -1 to +1
  moveY: number; // -1 to +1 (negative = up/jump in screen coords, or normalized W=-1, S=+1)
  jumpPressed: boolean;
  jumpHeld: boolean;
  aimX: number; // World X (if hasExplicitAim) or directional X
  aimY: number; // World Y (if hasExplicitAim) or directional Y
  hasExplicitAim: boolean;
  dashPressed: boolean;
  shootPressed: boolean;
  shootHeld: boolean;
  specialPressed: boolean;
  swapGrabPressed: boolean;
}

export function createEmptyCommandFrame(): CommandFrame {
  return {
    moveX: 0,
    moveY: 0,
    jumpPressed: false,
    jumpHeld: false,
    aimX: 1,
    aimY: 0,
    hasExplicitAim: false,
    dashPressed: false,
    shootPressed: false,
    shootHeld: false,
    specialPressed: false,
    swapGrabPressed: false
  };
}

export function cloneCommandFrame(src: CommandFrame): CommandFrame {
  return {
    moveX: src.moveX,
    moveY: src.moveY,
    jumpPressed: src.jumpPressed,
    jumpHeld: src.jumpHeld,
    aimX: src.aimX,
    aimY: src.aimY,
    hasExplicitAim: src.hasExplicitAim,
    dashPressed: src.dashPressed,
    shootPressed: src.shootPressed,
    shootHeld: src.shootHeld,
    specialPressed: src.specialPressed,
    swapGrabPressed: src.swapGrabPressed
  };
}
