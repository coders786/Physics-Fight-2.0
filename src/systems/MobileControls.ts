/**
 * MobileControls — Native-feel touch controls for Phaser 4 2D games.
 *
 * Features:
 *  - Floating virtual joystick (left thumb zone, appears where you touch)
 *  - Action buttons: JUMP / ATTACK / DASH / SPECIAL (right thumb cluster)
 *  - Optional pause button (top-right)
 *  - Multi-touch: joystick + buttons simultaneously (Phaser multi-touch)
 *  - Haptic feedback via navigator.vibrate
 *  - Auto-hide on desktop / non-touch devices
 *  - Safe-area aware positioning (notch / gesture bar)
 *  - Swipe detection on the free area (4-dir)
 *
 * Usage:
 *   const controls = new MobileControls(scene, {
 *     onJump: () => player.jump(),
 *     onAttack: () => player.attack(),
 *     onPause: () => scene.togglePause(),
 *   });
 *   controls.update(); // once per frame
 */

import Phaser from 'phaser';
import { DeviceDetector, vibrate } from './DeviceDetector';

export type ActionName = 'jump' | 'attack' | 'dash' | 'special';
export type SwipeDir = 'up' | 'down' | 'left' | 'right';

export interface MobileControlsConfig {
  /** Show joystick only (no action buttons) */
  joystickOnly?: boolean;
  /** Action buttons to render. Defaults to ['jump','attack','dash'] */
  buttons?: ActionName[];
  /** Joystick radius in px */
  joystickRadius?: number;
  /** Action button radius in px */
  buttonSize?: number;
  /** Opacity 0..1 */
  opacity?: number;
  /** Show a pause button (top-right). Defaults to true when `onPause` is given. */
  pauseButton?: boolean;
  onJump?: () => void;
  onAttack?: () => void;
  onDash?: () => void;
  onSpecial?: () => void;
  onPause?: () => void;
  onSwipe?: (dir: SwipeDir) => void;
}

export interface JoystickState {
  active: boolean;
  /** -1..1 */
  x: number;
  y: number;
  /** 0..1 magnitude */
  magnitude: number;
  /** radians */
  angle: number;
}

interface ButtonObj {
  bg: Phaser.GameObjects.Arc;
  label: Phaser.GameObjects.Text;
  color: number;
}

const BUTTON_LAYOUT: Record<ActionName, { col: number; row: number; label: string; color: number }> = {
  jump: { col: 0, row: 0, label: 'JUMP', color: 0x38bdf8 }, // bottom-right
  dash: { col: -1, row: 0, label: 'DASH', color: 0xa78bfa }, // left of jump
  attack: { col: 0, row: -1, label: 'ATK', color: 0xf87171 }, // above jump
  special: { col: -1, row: -1, label: 'SUP', color: 0xfbbf24 }, // diagonal
};

const PAUSE_RADIUS = 18;
const BUTTON_GAP = 14;
const EDGE_MARGIN_X = 24;
const EDGE_MARGIN_BOTTOM = 28;
const EDGE_MARGIN_TOP = 16;
const JOYSTICK_ZONE = 0.55; // left 55% of the screen
const SWIPE_MIN_DIST = 60;
const SWIPE_MAX_MS = 400;

export class MobileControls {
  readonly joystick: JoystickState = { active: false, x: 0, y: 0, magnitude: 0, angle: 0 };
  /** True while the matching button is held */
  jumpHeld = false;
  attackHeld = false;
  dashHeld = false;
  specialHeld = false;

  private scene: Phaser.Scene;
  private cfg: Required<
    Omit<MobileControlsConfig, 'onJump' | 'onAttack' | 'onDash' | 'onSpecial' | 'onPause' | 'onSwipe'>
  > &
    MobileControlsConfig;
  private container: Phaser.GameObjects.Container | null = null;
  private joyBase: Phaser.GameObjects.Arc | null = null;
  private joyKnob: Phaser.GameObjects.Arc | null = null;
  private joyPointerId = -1;
  private joyOrigin = new Phaser.Math.Vector2();
  private buttonObjs = new Map<ActionName, ButtonObj>();
  private pauseBtn: ButtonObj | null = null;
  private swipe: { id: number; x: number; y: number; t: number } | null = null;
  private enabled = false;
  private destroyed = false;

  // Bound handlers so they can be removed on destroy()
  private onPointerDown = (
    pointer: Phaser.Input.Pointer,
    currentlyOver: Phaser.GameObjects.GameObject[] = [],
  ): void => {
    if (this.destroyed) return;
    // A button (or any other interactive object) was hit — leave it alone
    if (currentlyOver.length > 0) return;

    const { width } = this.scene.scale;
    if (pointer.x < width * JOYSTICK_ZONE) {
      if (this.joyPointerId !== -1) return; // joystick already owned by another finger
      this.joyPointerId = pointer.id;
      this.joyOrigin.set(pointer.x, pointer.y);
      this.joystick.active = true;
      this.joyBase?.setPosition(pointer.x, pointer.y).setVisible(true);
      this.joyKnob?.setPosition(pointer.x, pointer.y).setVisible(true);
      return;
    }

    // Free area on the right: track a possible swipe
    if (this.cfg.onSwipe) this.swipe = { id: pointer.id, x: pointer.x, y: pointer.y, t: Date.now() };
  };

  private onPointerMove = (pointer: Phaser.Input.Pointer): void => {
    if (pointer.id !== this.joyPointerId || !this.joystick.active) return;
    const dx = pointer.x - this.joyOrigin.x;
    const dy = pointer.y - this.joyOrigin.y;
    const dist = Math.hypot(dx, dy);
    const max = this.cfg.joystickRadius;
    const clamped = Math.min(dist, max);
    const nx = dist > 0 ? dx / dist : 0;
    const ny = dist > 0 ? dy / dist : 0;

    this.joyKnob?.setPosition(this.joyOrigin.x + nx * clamped, this.joyOrigin.y + ny * clamped);
    const dead = dist > 4;
    this.joystick.x = dead ? nx * (clamped / max) : 0;
    this.joystick.y = dead ? ny * (clamped / max) : 0;
    this.joystick.magnitude = clamped / max;
    this.joystick.angle = Math.atan2(this.joystick.y, this.joystick.x);
  };

  private onPointerUp = (pointer: Phaser.Input.Pointer): void => {
    if (pointer.id === this.joyPointerId) this.releaseJoystick();

    const s = this.swipe;
    if (!s || s.id !== pointer.id) return;
    this.swipe = null;
    const dx = pointer.x - s.x;
    const dy = pointer.y - s.y;
    const dist = Math.hypot(dx, dy);
    const dt = Date.now() - s.t;
    if (dist > SWIPE_MIN_DIST && dt < SWIPE_MAX_MS) {
      const dir: SwipeDir =
        Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
      vibrate(8);
      this.cfg.onSwipe?.(dir);
    }
  };

  // Builds the UI lazily on the first real touch (for devices that under-report touch support)
  private onFirstTouch = (): void => {
    if (this.destroyed || this.enabled) return;
    this.enabled = true;
    this.build();
    this.bindInput();
    this.bindInputModeSwitch();
  };

  // Show touch UI on touch, hide it while the player is on the keyboard
  private onTouchStart = (): void => this.setVisible(true);
  private onKeyDown = (): void => this.setVisible(false);

  constructor(scene: Phaser.Scene, config: MobileControlsConfig = {}) {
    this.scene = scene;
    this.cfg = {
      ...config,
      joystickOnly: config.joystickOnly ?? false,
      buttons: config.buttons ?? ['jump', 'attack', 'dash'],
      joystickRadius: config.joystickRadius ?? 55,
      buttonSize: config.buttonSize ?? 34,
      opacity: config.opacity ?? 0.55,
      pauseButton: config.pauseButton ?? config.onPause !== undefined,
    };

    const info = DeviceDetector.detect();
    // Only build touch UI on devices with a touch screen. Desktop users get keyboard / gamepad.
    this.enabled = info.hasTouchScreen;
    if (this.enabled) {
      this.build();
      this.bindInput();
      this.bindInputModeSwitch();
    } else {
      window.addEventListener('touchstart', this.onFirstTouch, { passive: true });
    }
  }

  // ---------------------------------------------------------------- build

  private build(): void {
    const depth = 9999;
    this.container = this.scene.add.container(0, 0).setDepth(depth).setScrollFactor(0);
    this.container.setAlpha(this.cfg.opacity);

    // Joystick base + knob (hidden until touch)
    this.joyBase = this.scene.add
      .circle(0, 0, this.cfg.joystickRadius, 0xffffff, 0.12)
      .setStrokeStyle(2, 0xffffff, 0.35)
      .setVisible(false);
    this.joyKnob = this.scene.add
      .circle(0, 0, this.cfg.joystickRadius * 0.45, 0xffffff, 0.35)
      .setVisible(false);
    this.container.add([this.joyBase, this.joyKnob]);

    // Action buttons — right thumb cluster
    if (!this.cfg.joystickOnly) {
      for (const name of this.cfg.buttons) {
        const def = BUTTON_LAYOUT[name];
        const bg = this.scene.add
          .circle(0, 0, this.cfg.buttonSize, def.color, 0.25)
          .setStrokeStyle(2, def.color, 0.8);
        const label = this.scene.add
          .text(0, 0, def.label, {
            fontSize: `${Math.round(this.cfg.buttonSize * 0.42)}px`,
            color: '#ffffff',
            fontStyle: 'bold',
          })
          .setOrigin(0.5);
        this.buttonObjs.set(name, { bg, label, color: def.color });
        this.container.add([bg, label]);
        this.makeButton(bg, name, this.cfg.buttonSize * 1.1);
      }
    }

    // Pause button — top-right
    if (this.cfg.pauseButton) {
      const bg = this.scene.add
        .circle(0, 0, PAUSE_RADIUS, 0x0f172a, 0.6)
        .setStrokeStyle(2, 0x94a3b8, 0.8);
      const label = this.scene.add
        .text(0, 0, 'II', { fontSize: '15px', color: '#e2e8f0', fontStyle: 'bold' })
        .setOrigin(0.5);
      this.pauseBtn = { bg, label, color: 0x0f172a };
      this.container.add([bg, label]);
      this.makeButton(bg, 'pause', PAUSE_RADIUS + 6);
    }

    this.reposition();

    // Keep controls pinned on resize / orientation change
    this.scene.scale.on('resize', this.reposition, this);
  }

  /**
   * Wire up a circular touch target.
   * `scrollFactor(0)` is required on each object: input hit-testing uses the
   * object's own scroll factor, not the container's.
   */
  private makeButton(bg: Phaser.GameObjects.Arc, name: ActionName | 'pause', hitRadius: number): void {
    bg.setScrollFactor(0).setInteractive({
      hitArea: new Phaser.Geom.Circle(bg.width / 2, bg.height / 2, hitRadius),
      hitAreaCallback: Phaser.Geom.Circle.Contains,
      useHandCursor: true,
    });

    bg.on('pointerdown', () => {
      bg.setFillStyle(0xffffff, 0.45);
      vibrate(10);
      if (name === 'pause') {
        this.cfg.onPause?.();
        return;
      }
      this.setHeld(name, true);
      this.fireAction(name);
    });

    const release = (): void => {
      const obj = name === 'pause' ? this.pauseBtn : this.buttonObjs.get(name);
      bg.setFillStyle(obj?.color ?? 0xffffff, name === 'pause' ? 0.6 : 0.25);
      if (name !== 'pause') this.setHeld(name, false);
    };
    bg.on('pointerup', release);
    bg.on('pointerupoutside', release);
    bg.on('pointerout', release);
  }

  private reposition(): void {
    if (!this.container || this.destroyed) return;
    const { width, height } = this.scene.scale;
    const safe = DeviceDetector.detect(true).safeArea;
    const size = this.cfg.buttonSize;
    const pitch = size * 2 + BUTTON_GAP;

    for (const [name, obj] of this.buttonObjs) {
      const def = BUTTON_LAYOUT[name];
      const cx = width - EDGE_MARGIN_X - safe.right - size + def.col * pitch;
      const cy = height - EDGE_MARGIN_BOTTOM - safe.bottom - size + def.row * pitch;
      obj.bg.setPosition(cx, cy);
      obj.label.setPosition(cx, cy);
    }

    if (this.pauseBtn) {
      const cx = width - EDGE_MARGIN_X - safe.right - PAUSE_RADIUS;
      const cy = EDGE_MARGIN_TOP + safe.top + PAUSE_RADIUS;
      this.pauseBtn.bg.setPosition(cx, cy);
      this.pauseBtn.label.setPosition(cx, cy);
    }
  }

  // ---------------------------------------------------------------- input

  private bindInput(): void {
    const input = this.scene.input;

    // Multi-touch: default is 1 mouse + 1 touch; add 4 more for joystick + buttons
    input.addPointer(4);

    input.on('pointerdown', this.onPointerDown);
    input.on('pointermove', this.onPointerMove);
    input.on('pointerup', this.onPointerUp);
    input.on('pointerupoutside', this.onPointerUp);
  }

  private bindInputModeSwitch(): void {
    window.addEventListener('touchstart', this.onTouchStart, { passive: true });
    window.addEventListener('keydown', this.onKeyDown, { passive: true });
  }

  private releaseJoystick(): void {
    this.joyPointerId = -1;
    this.joystick.active = false;
    this.joystick.x = 0;
    this.joystick.y = 0;
    this.joystick.magnitude = 0;
    this.joyBase?.setVisible(false);
    this.joyKnob?.setVisible(false);
  }

  private setHeld(name: ActionName, held: boolean): void {
    if (name === 'jump') this.jumpHeld = held;
    else if (name === 'attack') this.attackHeld = held;
    else if (name === 'dash') this.dashHeld = held;
    else if (name === 'special') this.specialHeld = held;
  }

  private fireAction(name: ActionName): void {
    if (name === 'jump') this.cfg.onJump?.();
    else if (name === 'attack') this.cfg.onAttack?.();
    else if (name === 'dash') this.cfg.onDash?.();
    else if (name === 'special') this.cfg.onSpecial?.();
  }

  // ---------------------------------------------------------------- API

  /** Call once per frame (hook for dead-zone / smoothing in subclasses). */
  update(): void {
    // Joystick values are already live from pointer events.
  }

  /** True if any touch control is currently pressed. */
  get isActive(): boolean {
    return this.enabled && (this.joystick.active || this.jumpHeld || this.attackHeld);
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  /** Show / hide the touch UI (hidden UI also stops receiving input). */
  setVisible(visible: boolean): void {
    if (this.destroyed || !this.container) return;
    if (this.container.visible === visible) return;
    this.container.setVisible(visible);
    for (const obj of this.buttonObjs.values()) {
      if (obj.bg.input) obj.bg.input.enabled = visible;
    }
    if (this.pauseBtn?.bg.input) this.pauseBtn.bg.input.enabled = visible;
    if (!visible) {
      this.releaseJoystick();
      this.jumpHeld = this.attackHeld = this.dashHeld = this.specialHeld = false;
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    const input = this.scene.input;
    input.off('pointerdown', this.onPointerDown);
    input.off('pointermove', this.onPointerMove);
    input.off('pointerup', this.onPointerUp);
    input.off('pointerupoutside', this.onPointerUp);
    this.scene.scale.off('resize', this.reposition, this);
    window.removeEventListener('touchstart', this.onFirstTouch);
    window.removeEventListener('touchstart', this.onTouchStart);
    window.removeEventListener('keydown', this.onKeyDown);
    this.container?.destroy(true);
    this.container = null;
    this.buttonObjs.clear();
    this.pauseBtn = null;
  }
}
