import Phaser from 'phaser';
import { DeviceDetector, vibrate } from '../systems/DeviceDetector';
import { MobileControls } from '../systems/MobileControls';
import { InputManager } from '../systems/InputManager';
import { PerformanceManager } from '../systems/PerformanceManager';
import { AudioManager } from '../systems/AudioManager';
import { formatDeviceLabel, randFloat, randInt } from '../utils/helpers';

/**
 * GameScene — Demo 2D platformer / brawler starter.
 * - Matter physics (built into Phaser 4)
 * - Unified input: keyboard + touch joystick/buttons + gamepad
 * - Adaptive entity + particle counts based on device tier
 * - Camera follow + parallax
 * - HUD with device info + score
 *
 * IMPORTANT — Matter velocity units:
 * Phaser's Matter runner uses a fixed 60 Hz step, so `body.velocity` is
 * "pixels per step". All tuning below is written in pixels per second and
 * converted with STEP, which keeps the game frame-rate independent.
 */
const STEP = 1 / 60;

const TUNING = {
  moveSpeed: 260, // px/s
  jumpSpeed: 640, // px/s — ~200 px jump height with gravity 1
  dashSpeed: 520, // px/s
  dashMs: 160, // how long a dash overrides input
  stompBounce: 380, // px/s
  knockbackX: 220, // px/s
  knockbackY: 220, // px/s
  hurtMs: 220, // how long the player loses control after being hit
  invulnerableMs: 720, // grace period after a hit (prevents chain-hits)
  enemySpeed: 70, // px/s
  attackRange: 70, // px
  coyoteMs: 120, // grace period after leaving the ground
};

const WORLD_WIDTH_FACTOR = 2;

type MatterImage = Phaser.Physics.Matter.Image;

export class GameScene extends Phaser.Scene {
  private player!: MatterImage;
  private enemies: MatterImage[] = [];
  private coins: MatterImage[] = [];
  private inputMgr!: InputManager;
  private touch!: MobileControls;
  private audio!: AudioManager;
  private fx!: Phaser.GameObjects.Particles.ParticleEmitter;
  private score = 0;
  private scoreText!: Phaser.GameObjects.Text;
  private infoText!: Phaser.GameObjects.Text;
  private isPaused = false;
  private pauseText!: Phaser.GameObjects.Text;
  private groundedUntil = 0;
  private dashUntil = 0;
  private dashDir = 1;
  private hurtUntil = 0;
  private invulnerableUntil = 0;

  constructor() {
    super('GameScene');
  }

  create(): void {
    // Reset state — create() runs again on scene.restart()
    this.enemies = [];
    this.coins = [];
    this.score = 0;
    this.isPaused = false;
    this.groundedUntil = 0;
    this.dashUntil = 0;
    this.hurtUntil = 0;
    this.invulnerableUntil = 0;
    if (!this.matter.world.enabled) this.matter.world.resume();

    const { width, height } = this.scale;
    const worldWidth = width * WORLD_WIDTH_FACTOR;
    const info = DeviceDetector.detect();

    // --- World ---
    this.matter.world.setBounds(0, 0, worldWidth, height + 200);
    this.cameras.main.setBounds(0, 0, worldWidth, height + 200);

    // Background parallax
    this.add.tileSprite(0, 0, width, height, 'bg-tile').setOrigin(0).setTileScale(6, 6).setScrollFactor(0.2);
    this.add.rectangle(0, 0, width, height, 0x0b0f1a, 0.25).setOrigin(0).setScrollFactor(0);

    // Ground + platforms (Matter static bodies; friction goes in the body options)
    this.matter.add.rectangle(worldWidth / 2, height - 10, worldWidth, 20, { isStatic: true, friction: 0.8 });
    this.add.rectangle(worldWidth / 2, height - 10, worldWidth, 20, 0x334155).setOrigin(0.5);

    const platY = [height * 0.68, height * 0.48, height * 0.3];
    platY.forEach((y, i) => {
      const x = width * (0.35 + i * 0.3);
      this.matter.add.rectangle(x, y, 180, 16, { isStatic: true, friction: 0.6 });
      this.add.image(x, y, 'platform').setDisplaySize(180, 16);
    });

    // --- Player ---
    this.player = this.matter.add.image(width * 0.2, height * 0.5, 'player');
    this.player.setFriction(0).setFrictionAir(0).setBounce(0).setFixedRotation();
    this.cameras.main.startFollow(this.player, true, 0.08, 0.08);

    // --- Enemies (fewer on low-end devices) ---
    const enemyCount = Math.round(6 * PerformanceManager.entityBudget());
    for (let i = 0; i < enemyCount; i++) {
      const e = this.matter.add.image(randFloat(0.5, 1.7) * width, height * 0.4, 'enemy');
      e.setFriction(0.1).setFrictionAir(0.01).setBounce(0.4).setFixedRotation();
      e.setData('dir', randInt(0, 1) === 1 ? 1 : -1);
      e.setData('hp', 2);
      this.enemies.push(e);
    }

    // --- Coins (floating sensors) ---
    for (let i = 0; i < 8; i++) {
      const c = this.matter.add.image(
        randFloat(0.3, 1.7) * width,
        randFloat(0.25, 0.65) * height,
        'coin',
      );
      c.setSensor(true).setIgnoreGravity(true).setFixedRotation();
      this.coins.push(c);
    }

    // --- Input ---
    this.touch = new MobileControls(this, {
      buttons: ['jump', 'attack', 'dash'],
      onJump: () => this.tryJump(),
      onAttack: () => this.tryAttack(),
      onDash: () => this.tryDash(),
      onPause: () => this.togglePause(),
      onSwipe: (dir) => {
        if (dir === 'up') this.tryJump();
        if (dir === 'left' || dir === 'right') this.tryDash();
      },
    });
    this.inputMgr = new InputManager(this, this.touch);
    this.audio = new AudioManager(this);

    // --- HUD (kept inside the safe area: notch / rounded corners) ---
    const hudX = 16 + info.safeArea.left;
    const hudY = 16 + info.safeArea.top;
    this.scoreText = this.add
      .text(hudX, hudY, 'SCORE 0', { fontSize: '20px', color: '#fbbf24', fontStyle: 'bold' })
      .setScrollFactor(0)
      .setDepth(10000);
    this.infoText = this.add
      .text(hudX, hudY + 26, formatDeviceLabel(info), { fontSize: '11px', color: '#94a3b8' })
      .setScrollFactor(0)
      .setDepth(10000);

    this.pauseText = this.add
      .text(width / 2, height / 2, 'PAUSED\nTap here or press P to resume', {
        fontSize: '28px',
        color: '#ffffff',
        align: 'center',
        backgroundColor: '#0b0f1a',
        padding: { x: 24, y: 16 },
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(10001)
      .setVisible(false)
      .setInteractive({ useHandCursor: true });
    this.pauseText.on('pointerdown', () => this.togglePause());

    // --- Collisions ---
    this.matter.world.on('collisionstart', (event: Phaser.Physics.Matter.Events.CollisionStartEvent) => {
      for (const pair of event.pairs) {
        const a = pair.bodyA.gameObject as MatterImage | null;
        const b = pair.bodyB.gameObject as MatterImage | null;
        if (!a || !b) continue;
        this.handleCollision(a, b);
      }
    });

    // Ground check: keep the player "grounded" while a non-sensor body pushes up from below.
    // Matter's collision normal points from bodyB towards bodyA (the direction bodyA is
    // pushed), so "ground" means: the other body lies below the player → normalY > 0.5.
    // Using the normal also rejects wall / ceiling contacts, which a simple position
    // comparison would not.
    this.matter.world.on('collisionactive', (event: Phaser.Physics.Matter.Events.CollisionActiveEvent) => {
      const playerBody = this.player.body;
      if (!playerBody) return;
      for (const pair of event.pairs) {
        if (pair.isSensor) continue;
        const playerIsA = pair.bodyA === playerBody;
        if (!playerIsA && pair.bodyB !== playerBody) continue;
        const normalY = playerIsA ? -pair.collision.normal.y : pair.collision.normal.y;
        if (normalY > 0.5) {
          this.groundedUntil = this.time.now + TUNING.coyoteMs;
          break;
        }
      }
    });

    // --- Particles (adaptive budget, shared emitter) ---
    const budget = PerformanceManager.particleBudget();
    this.fx = this.add.particles(0, 0, 'dot', {
      speed: { min: 40, max: 160 },
      lifespan: 400,
      scale: { start: 1, end: 0 },
      emitting: false,
    });
    this.fx.setDepth(1);
    this.fx.setParticleTint(0x38bdf8);

    // Ambient "dust" drifting down the level (cheap, low frequency)
    this.add
      .particles(0, -8, 'dot', {
        x: { min: 0, max: worldWidth },
        speedY: { min: 20, max: 60 },
        speedX: { min: -10, max: 10 },
        lifespan: 6000,
        frequency: budget >= 120 ? 260 : 600,
        quantity: 1,
        alpha: { start: 0.25, end: 0 },
        scale: { start: 0.5, end: 0.5 },
        tint: 0x94a3b8,
        emitting: true,
      })
      .setDepth(0);

    // --- Resize / orientation ---
    const onResize = (): void => {
      this.infoText.setText(formatDeviceLabel(DeviceDetector.refresh()));
    };
    this.scale.on('resize', onResize);

    // FPS monitor (dev aid)
    PerformanceManager.createFpsMonitor(this);

    // Auto-pause when the tab / app goes to the background
    const onHidden = (): void => {
      if (!this.isPaused) this.togglePause();
    };
    this.game.events.on(Phaser.Core.Events.HIDDEN, onHidden);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.touch?.destroy();
      this.scale.off('resize', onResize);
      this.game.events.off(Phaser.Core.Events.HIDDEN, onHidden);
    });
  }

  update(_time: number, delta: number): void {
    if (this.isPaused) return;
    const dt = delta / 1000;
    const input = this.inputMgr.poll();

    if (input.pausePressed) {
      this.togglePause();
      return;
    }

    // --- Movement (horizontal only; vertical is left to physics) ---
    const now = this.time.now;
    const vy = this.player.body?.velocity.y ?? 0;
    if (now < this.hurtUntil) {
      // knocked back — input ignored
    } else if (now < this.dashUntil) {
      this.player.setVelocity(this.dashDir * TUNING.dashSpeed * STEP, vy);
    } else {
      this.player.setVelocity(input.moveX * TUNING.moveSpeed * STEP, vy);
    }

    if (input.moveX > 0.1) this.player.setFlipX(false);
    else if (input.moveX < -0.1) this.player.setFlipX(true);

    if (input.jumpPressed) this.tryJump();
    if (input.attackPressed) this.tryAttack();
    if (input.dashPressed) this.tryDash();

    // --- Enemy AI: patrol, flip at world edges ---
    const worldWidth = this.scale.width * WORLD_WIDTH_FACTOR;
    for (const e of this.enemies) {
      if (!e.active) continue;
      const dir = (e.getData('dir') as number) || 1;
      const ev = e.body?.velocity.x ?? 0;
      if (Math.abs(ev) < 0.3) e.setVelocity(dir * TUNING.enemySpeed * STEP, e.body?.velocity.y ?? 0);
      if (e.x < 40) e.setData('dir', 1);
      if (e.x > worldWidth - 40) e.setData('dir', -1);
      e.setFlipX(dir < 0);
    }

    // --- Coins spin ---
    for (const c of this.coins) {
      if (!c.active) continue;
      c.setRotation(c.rotation + dt * 2);
    }

    // Safety net: fell out of the world = respawn
    if (this.player.y > this.scale.height + 150) {
      this.player.setPosition(this.scale.width * 0.2, this.scale.height * 0.4);
      this.player.setVelocity(0, 0);
      vibrate(30);
    }

    this.touch?.update();
  }

  // ------------------------------------------------------------ actions

  private tryJump(): void {
    if (this.isPaused || !this.isOnGround()) return;
    this.player.setVelocityY(-TUNING.jumpSpeed * STEP);
    vibrate(12);
    this.burst(this.player.x, this.player.y + 18, 0x38bdf8, 6);
  }

  private tryAttack(): void {
    if (this.isPaused) return;
    vibrate(20);
    this.audio.play('attack', 0.5); // no-op until an 'attack' sound is loaded in BootScene
    this.burst(this.player.x + (this.player.flipX ? -24 : 24), this.player.y, 0xf87171, 10);
    for (const e of this.enemies) {
      if (!e.active) continue;
      const dist = Phaser.Math.Distance.Between(this.player.x, this.player.y, e.x, e.y);
      if (dist < TUNING.attackRange) {
        const hp = (e.getData('hp') as number) - 1;
        e.setData('hp', hp);
        e.setVelocity(
          (e.x > this.player.x ? 1 : -1) * TUNING.knockbackX * STEP,
          -TUNING.knockbackY * STEP,
        );
        this.burst(e.x, e.y, 0xf87171, 12);
        if (hp <= 0) {
          e.destroy();
          this.addScore(50);
        }
      }
    }
  }

  private tryDash(): void {
    if (this.isPaused || this.time.now < this.hurtUntil) return;
    this.dashDir = this.player.flipX ? -1 : 1;
    this.dashUntil = this.time.now + TUNING.dashMs;
    this.player.setVelocity(this.dashDir * TUNING.dashSpeed * STEP, this.player.body?.velocity.y ?? 0);
    vibrate(15);
    this.burst(this.player.x, this.player.y, 0xa78bfa, 8);
  }

  private togglePause(): void {
    this.isPaused = !this.isPaused;
    this.pauseText.setVisible(this.isPaused);
    if (this.isPaused) this.matter.world.pause();
    else this.matter.world.resume();
  }

  // ------------------------------------------------------------ helpers

  private isOnGround(): boolean {
    return this.time.now < this.groundedUntil;
  }

  private handleCollision(a: MatterImage, b: MatterImage): void {
    const pair = [a, b];
    const coin = pair.find((o) => o.texture.key === 'coin');
    const enemy = pair.find((o) => o.texture.key === 'enemy');
    const isPlayer = (o: MatterImage) => o === this.player;

    if (coin && pair.some(isPlayer)) {
      const { x, y } = coin; // read before destroy() — the body is gone afterwards
      coin.destroy();
      this.addScore(10);
      this.burst(x, y, 0xfbbf24, 10);
      this.audio.play('coin', 0.6); // no-op until a 'coin' sound is loaded in BootScene
      vibrate(8);
    }

    if (enemy && pair.some(isPlayer)) {
      const falling = (this.player.body?.velocity.y ?? 0) > 0;
      if (this.player.y < enemy.y - 10 && falling) {
        // Stomp
        const hp = (enemy.getData('hp') as number) - 1;
        enemy.setData('hp', hp);
        this.player.setVelocityY(-TUNING.stompBounce * STEP);
        this.burst(enemy.x, enemy.y, 0xf87171, 10);
        if (hp <= 0) {
          enemy.destroy();
          this.addScore(50);
        }
      } else if (this.time.now >= this.invulnerableUntil) {
        // Hurt: knockback, brief loss of control, then invulnerability frames
        this.hurtUntil = this.time.now + TUNING.hurtMs;
        this.invulnerableUntil = this.time.now + TUNING.invulnerableMs;
        this.dashUntil = 0;
        this.player.setVelocity(
          (this.player.x < enemy.x ? -1 : 1) * TUNING.knockbackX * STEP,
          -TUNING.knockbackY * STEP,
        );
        vibrate(40);
        this.cameras.main.shake(80, 0.004);
        this.burst(this.player.x, this.player.y, 0xffffff, 8);
        // Blink while invulnerable
        this.player.setAlpha(0.35);
        this.tweens.add({
          targets: this.player,
          alpha: 1,
          duration: 90,
          yoyo: true,
          repeat: Math.max(0, Math.floor(TUNING.invulnerableMs / 180) - 1),
          onComplete: () => this.player.setAlpha(1),
        });
      }
    }
  }

  private addScore(n: number): void {
    this.score += n;
    this.scoreText.setText(`SCORE ${this.score}`);
    this.tweens.add({ targets: this.scoreText, scale: 1.25, duration: 100, yoyo: true });
  }

  private burst(x: number, y: number, tint: number, count: number): void {
    const n = Math.min(count, PerformanceManager.particleBudget());
    this.fx.setParticleTint(tint);
    this.fx.explode(n, x, y);
  }
}
