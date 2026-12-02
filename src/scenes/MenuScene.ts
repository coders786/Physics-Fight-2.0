import Phaser from 'phaser';
import { sound } from '../audio/SoundEngine';
import { ARENAS, getShapeSpec } from '../data/catalog';
import { ExpressiveRig } from '../entities/ExpressiveRig';
import { ParallaxComposer } from '../gfx/ParallaxComposer';
import {
  getColoredShapeTexture,
  getFaceTexture,
  HD_SCALE,
  packProceduralCanvas,
} from '../gfx/ProceduralTextures';
import {
  uiButton,
  uiCardCrown,
  uiPanel,
} from '../gfx/UIFactory';
import { poki } from '../services/poki';
import { multiKeyboard } from '../services/multiKeyboard';
import { storage } from '../services/storage';
import { CONTROL_LEGENDS } from '../systems/InputBindings';
import {
  formatNamedStageLabel,
  formatRivalAutoRotatingLabel,
  formatRotatingStageLabel,
} from '../systems/UiText';
import { ArenaId, MatchConfig } from '../types';

export class MenuScene extends Phaser.Scene {
  private bgImg!: Phaser.GameObjects.Image;
  private aiMenuMidImgs: Phaser.GameObjects.Image[] = [];
  private aiMenuGlowImgs: Phaser.GameObjects.Image[] = [];
  private uiRoot!: Phaser.GameObjects.Container;
  private floaters: {
    spr: Phaser.GameObjects.Image;
    vx: number;
    vy: number;
    vr: number;
  }[] = [];

  private duelHumans: 1 | 2 = 1;
  private ffaHumans: 1 | 2 | 3 | 4 = 1;
  private ffaTotal: 3 | 4 = 4;
  private raidAllies: 2 | 4 = 2;
  private raidHumans: 1 | 2 | 3 | 4 = 1;
  private selectedArena: ArenaId | 'random' = 'random';
  /**
   * Which mode card the quick-loadout bar is currently describing.
   *
   * The bar sits above all three mode cards, so the meaning of the `P2` slot
   * depends on which mode you are about to launch: in `1v1 DUEL` set to
   * `1P VS RIVAL CHAMPION` the second slot is filled by the rival rotation, while
   * in `PARTY BRAWL` / `BOSS RAID` (or 2P local duel) it is the local P2 loadout.
   * Hovering or configuring a card arms it, and the P2 pill reflects that.
   */
  private armedMode: 'duel' | 'ffa' | 'boss' = 'duel';
  /** Live handles for the P2 quick selector so it can be locked and relabelled. */
  private p2Pill?: {
    bg: Phaser.GameObjects.Image;
    lbl: Phaser.GameObjects.Text;
    bodyIcon: Phaser.GameObjects.Image;
    faceIcon: Phaser.GameObjects.Image;
    chevL: Phaser.GameObjects.Image;
    chevR: Phaser.GameObjects.Image;
    tooltip: Phaser.GameObjects.Text;
    dimParts: Phaser.GameObjects.Image[];
  };
  private bottomHelpText?: Phaser.GameObjects.Text;
  private lastBottomHelpStr = '';

  private duelP1Rig?: ExpressiveRig;
  private ffaP1Rig?: ExpressiveRig;
  private ffaP2Rig?: ExpressiveRig;
  private bossRaidRig?: ExpressiveRig;
  private kbModal?: Phaser.GameObjects.Container;
  private kbTopBtnLbl?: Phaser.GameObjects.Text;
  private kbLiveStatusTxt?: Phaser.GameObjects.Text;
  private kbP1LiveTxt?: Phaser.GameObjects.Text;
  private kbP2LiveTxt?: Phaser.GameObjects.Text;
  private activeDomCodes = new Set<string>();

  constructor() {
    super('MenuScene');
  }

  private getMenuBgTexture(): string {
    const key = 'menu_full_bg_hd';
    if (this.textures.exists(key)) return key;

    return packProceduralCanvas(this, key, 640, 360, (ctx, W, H) => {
      const grad = ctx.createRadialGradient(W * 0.5, H * 0.42, 16, W * 0.5, H * 0.5, 460);
      grad.addColorStop(0, '#322670');
      grad.addColorStop(0.5, '#1a2044');
      grad.addColorStop(1, '#0d1226');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      ctx.save();
      ctx.translate(W * 0.5, H * 0.32);
      ctx.fillStyle = 'rgba(255, 190, 11, 0.05)';
      for (let i = 0; i < 32; i++) {
        if (i % 2 === 0) {
          const a0 = (i * Math.PI * 2) / 32;
          const a1 = ((i + 1) * Math.PI * 2) / 32;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(a0) * 600, Math.sin(a0) * 600);
          ctx.lineTo(Math.cos(a1) * 600, Math.sin(a1) * 600);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.restore();

      for (let i = 0; i < 72; i++) {
        const sx = ((i * 173 + 41) % (W - 24)) + 12;
        const sy = ((i * 109 + 29) % (H - 24)) + 12;
        ctx.fillStyle = i % 7 === 0 ? 'rgba(112,255,255,0.55)' : 'rgba(255,255,255,0.38)';
        const sz = i % 6 === 0 ? 2 : 1.5;
        ctx.fillRect(sx, sy, sz, sz);
      }

      // Ground plane. The old radial faded to near-black by the bottom third, so
      // everything under the horizon parallax band read as an unpainted void with
      // a hard seam where that band's alpha cliff met the darkness. A haze ramp
      // into a silhouetted floor with a rim light makes the bottom a stage in
      // darkness instead — and the horizon band's bottom edge now lands inside
      // the haze, which hides the seam.
      const haze = ctx.createLinearGradient(0, H * 0.58, 0, H * 0.9);
      haze.addColorStop(0, 'rgba(22, 27, 58, 0)');
      haze.addColorStop(1, 'rgba(24, 30, 64, 0.5)');
      ctx.fillStyle = haze;
      ctx.fillRect(0, H * 0.58, W, H * 0.32);
      ctx.fillStyle = '#0a0e20';
      ctx.fillRect(0, H * 0.9, W, H * 0.1);
      ctx.fillStyle = 'rgba(90, 112, 190, 0.4)';
      ctx.fillRect(0, H * 0.9, W, 1.5);
    });
  }

  create(): void {
    if (this.scene.isActive('UIScene')) {
      this.scene.stop('UIScene');
    }
    poki.gameplayStop();
    multiKeyboard.init();
    sound.startBgm(true);

    // 1. Full-bleed edge-to-edge background filling 100% of ANY viewport!
    this.bgImg = this.add
      .image(0, 0, this.getMenuBgTexture())
      .setOrigin(0, 0)
      .setDepth(-20);
    // Insurance for odd viewports: any pixel the full-bleed bg misses blends
    // into the floor silhouette colour instead of raw black.
    this.cameras.main.setBackgroundColor('#0a0e20');

    if (
      this.scene.get('UIScene')?.scene?.settings?.status ===
      Phaser.Scenes.RUNNING
    ) {
      this.scene.sleep('UIScene');
    }

    const previewArenaId: ArenaId =
      this.selectedArena === 'random' ? 'flat_dojo' : this.selectedArena;
    const { horizonKey, moonKey } = ParallaxComposer.buildMenuPreviewTextures(
      this,
      previewArenaId
    );

    this.aiMenuMidImgs = [];
    this.aiMenuGlowImgs = [];
    for (let i = 0; i < 2; i++) {
      this.aiMenuMidImgs.push(
        this.add
          .image(380 + i * 520, 540, horizonKey)
          .setDepth(-18)
          .setAlpha(0.4)
      );
    }
    this.aiMenuGlowImgs.push(
      this.add.image(1040, 155, moonKey).setDepth(-16).setAlpha(0.34).setScale(0.92)
    );

    // Subtle outer-perimeter floating weapons (zero clutter behind title/cards!)
    this.floaters = [];
    const floatKeys = [
      'weapon_saber',
      'weapon_katana',
      'weapon_mage_staff',
      'weapon_sword',
      'weapon_aegis_shield',
      'weapon_pistol',
      'weapon_tesla',
      'weapon_portal',
    ];
    for (let i = 0; i < 8; i++) {
      // Perimeter lanes only: side rails or the floor band. The old uniform
      // spread put weapons adrift in the middle of the frame, where they read
      // as stray sprites instead of ambient set dressing.
      const vw = this.scale.width || 1280;
      const vh = this.scale.height || 720;
      const lane = i % 4;
      const fx =
        lane === 0
          ? Phaser.Math.Between(50, 210)
          : lane === 1
            ? Phaser.Math.Between(Math.max(240, vw - 210), Math.max(260, vw - 50))
            : Phaser.Math.Between(240, Math.max(480, vw - 240));
      const fy =
        lane < 2
          ? Phaser.Math.Between(90, Math.max(300, vh - 260))
          : Phaser.Math.Between(Math.max(430, vh - 120), Math.max(450, vh - 40));
      const spr = this.add
        .image(fx, fy, floatKeys[i % floatKeys.length])
        .setAlpha(0.14)
        .setScale(0.88 * HD_SCALE)
        .setDepth(-10);
      this.floaters.push({
        spr,
        vx: Phaser.Math.FloatBetween(-0.35, 0.35) || 0.25,
        vy: Phaser.Math.FloatBetween(-0.28, 0.28) || 0.2,
        vr: Phaser.Math.FloatBetween(-0.009, 0.009),
      });
    }

    // 2. Responsive UI Container centered & scaled cleanly for ALL aspect ratios!
    this.uiRoot = this.add.container(0, 0).setDepth(10);

    this.createTopBar();
    this.createHeroTitle();
    this.createModeCards();
    this.createQuickLoadoutAndStageBar();
    this.createBottomBar();
    this.createDualKeyboardStudioModal();

    const onMenuKeyDown = (ev: KeyboardEvent) => {
      this.activeDomCodes.add(ev.code);
      if (ev.code === 'Escape' && this.kbModal?.visible) {
        this.kbModal.setVisible(false);
      }
    };
    const onMenuKeyUp = (ev: KeyboardEvent) => {
      this.activeDomCodes.delete(ev.code);
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', onMenuKeyDown);
      window.addEventListener('keyup', onMenuKeyUp);
    }

    this.layoutViewport();
    this.scale.on('resize', this.layoutViewport, this);
    this.events.once('shutdown', () => {
      this.scale.off('resize', this.layoutViewport, this);
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', onMenuKeyDown);
        window.removeEventListener('keyup', onMenuKeyUp);
      }
      this.activeDomCodes.clear();
      this.tweens.killAll();
      this.duelP1Rig?.destroy();
      this.ffaP1Rig?.destroy();
      this.ffaP2Rig?.destroy();
      this.bossRaidRig?.destroy();
    });

    if (this.input.keyboard) {
      this.input.keyboard.on('keydown-F11', () => this.toggleFullscreen());
    }
  }

  private layoutViewport(): void {
    const vw = this.scale.width || 1280;
    const vh = this.scale.height || 720;

    this.bgImg.setDisplaySize(vw, vh);

    const s = Phaser.Math.Clamp(Math.min(vw / 1280, vh / 720), 0.5, 1.65);
    this.uiRoot.setScale(s);
    this.uiRoot.setPosition((vw - 1280 * s) * 0.5, (vh - 720 * s) * 0.5);
  }

  private toggleFullscreen(): void {
    sound.unlock();
    sound.playClick();
    if (this.scale.isFullscreen) {
      this.scale.stopFullscreen();
    } else {
      this.scale.startFullscreen();
    }
  }

  private makePillButton(
    x: number,
    y: number,
    w: number,
    h: number,
    borderHex: number,
    textStr: string,
    fontSize: string,
    textColor: string,
    onClick: (label: Phaser.GameObjects.Text, icon?: Phaser.GameObjects.Image) => void,
    iconKey?: string
  ): Phaser.GameObjects.Container {
    const c = this.add.container(x, y);
    const g = uiButton(this, 0, 0, w, h, borderHex, 'pill');

    const hasIco = Boolean(iconKey && this.textures.exists(iconKey));
    const lbl = this.add
      .text(hasIco ? 12 : 0, 0, textStr, {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize,
        fontStyle: 'bold',
        color: textColor,
        resolution: 2,
      })
      .setOrigin(0.5);

    let icoSpr: Phaser.GameObjects.Image | undefined;
    if (hasIco && iconKey) {
      icoSpr = this.add
        .image(-w / 2 + 22, 0, iconKey)
        .setScale(0.74 * HD_SCALE);
    }

    const hit = this.add
      .zone(0, 0, w, h)
      .setInteractive({ useHandCursor: true });

    if (icoSpr) c.add([g, icoSpr, lbl, hit]);
    else c.add([g, lbl, hit]);
    hit.on('pointerover', () => {
      this.tweens.killTweensOf(c);
      this.tweens.add({
        targets: c,
        scaleX: 1.055,
        scaleY: 1.055,
        duration: 130,
        ease: 'Back.easeOut',
      });
    });
    hit.on('pointerout', () => {
      this.tweens.killTweensOf(c);
      this.tweens.add({
        targets: c,
        scaleX: 1,
        scaleY: 1,
        duration: 140,
        ease: 'Quad.easeOut',
      });
    });
    hit.on('pointerdown', () => {
      sound.unlock();
      sound.playClick();
      this.tweens.killTweensOf(c);
      c.setScale(0.94);
      this.tweens.add({
        targets: c,
        scaleX: 1,
        scaleY: 1,
        duration: 185,
        ease: 'Back.easeOut',
      });
      onClick(lbl, icoSpr);
    });
    this.uiRoot.add(c);
    return c;
  }

  private createTopBar(): void {
    const save = storage.get();

    // Pixel Coin Bank Pill (Exact QHD Pill!)
    const coinBox = this.add.container(148, 36);
    const cg = uiPanel(this, 0, 0, 188, 38, 0xffd32a, 'pill');
    const coinIcon = this.add.image(-64, 0, 'ui_coin').setScale(0.92 * HD_SCALE);
    const coinTxt = this.add
      .text(12, 0, `${save.coins} COINS`, {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '15.5px',
        fontStyle: 'bold',
        color: '#ffd32a',
        resolution: 2,
      })
      .setOrigin(0.5);
    coinBox.add([cg, coinIcon, coinTxt]);
    this.uiRoot.add(coinBox);

    // Dedicated 2-Keyboard & 4-Controller Setup Button!
    const kbBtn = this.makePillButton(
      512,
      38,
      192,
      38,
      0x00f5d4,
      '2-KB & CONTROLS',
      '12px',
      '#74f2ff',
      () => this.toggleDualKeyboardModal(true),
      'ui_ico_touch'
    );
    this.kbTopBtnLbl = kbBtn.list.find(
      (o) => o instanceof Phaser.GameObjects.Text
    ) as Phaser.GameObjects.Text | undefined;

    // Fullscreen Button with Custom Vector Expand Icon!
    this.makePillButton(
      700,
      38,
      154,
      38,
      0xffbe0b,
      'FULLSCREEN',
      '12px',
      '#ffd32a',
      () => this.toggleFullscreen(),
      'ui_ico_fullscreen'
    );

    // Touch HUD Toggle with Custom Gamepad Icon!
    this.makePillButton(
      874,
      38,
      168,
      38,
      0x48dbfb,
      `TOUCH: ${save.touchControlsMode.toUpperCase()}`,
      '12px',
      '#70e1f5',
      (lbl) => {
        const order: ('auto' | 'on' | 'off')[] = ['auto', 'on', 'off'];
        const cur = storage.get().touchControlsMode;
        const next = order[(order.indexOf(cur) + 1) % order.length];
        storage.get().touchControlsMode = next;
        storage.save();
        lbl.setText(`TOUCH: ${next.toUpperCase()}`);
      },
      'ui_ico_touch'
    );

    // SFX Toggle with Live Speaker Icon!
    this.makePillButton(
      1042,
      38,
      138,
      38,
      0x48dbfb,
      `SFX: ${save.soundOn ? 'ON' : 'OFF'}`,
      '12px',
      '#ffffff',
      (lbl, ico) => {
        storage.get().soundOn = !storage.get().soundOn;
        storage.save();
        const isOn = storage.get().soundOn;
        lbl.setText(`SFX: ${isOn ? 'ON' : 'OFF'}`);
        ico?.setTexture(isOn ? 'ui_ico_sfx_on' : 'ui_ico_sfx_off');
      },
      save.soundOn ? 'ui_ico_sfx_on' : 'ui_ico_sfx_off'
    );

    // BGM Toggle with Live Music Note Icon!
    this.makePillButton(
      1192,
      38,
      138,
      38,
      0x48dbfb,
      `BGM: ${save.musicOn ? 'ON' : 'OFF'}`,
      '12px',
      '#ffffff',
      (lbl, ico) => {
        storage.get().musicOn = !storage.get().musicOn;
        storage.save();
        const isOn = storage.get().musicOn;
        if (isOn) sound.startBgm(true);
        else sound.stopBgm();
        lbl.setText(`BGM: ${isOn ? 'ON' : 'OFF'}`);
        ico?.setTexture(isOn ? 'ui_ico_bgm_on' : 'ui_ico_bgm_off');
      },
      save.musicOn ? 'ui_ico_bgm_on' : 'ui_ico_bgm_off'
    );
  }

  private createHeroTitle(): void {
    const sub = this.add
      .text(
        640,
        76,
        '20 PHYSICS FIGHTERS • 38 WEAPONS • GRAND ARENAS • AUTO-AIM ASSIST • 4-PAD',
        {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '14px',
          fontStyle: 'bold',
          color: '#70ffff',
          stroke: '#0b0e1c',
          strokeThickness: 4,
          resolution: 2,
        }
      )
      .setOrigin(0.5);

    const titleShadow = this.add
      .text(644, 130, 'PHYSICS FIGHT 2.0', {
        fontFamily: 'Impact, "Arial Black", "Trebuchet MS", sans-serif',
        fontSize: '68px',
        fontStyle: 'bold',
        color: '#ff3f34',
        stroke: '#090b18',
        strokeThickness: 12,
        resolution: 2,
      })
      .setOrigin(0.5)
      .setAlpha(0.78);

    const title = this.add
      .text(640, 124, 'PHYSICS FIGHT 2.0', {
        fontFamily: 'Impact, "Arial Black", "Trebuchet MS", sans-serif',
        fontSize: '68px',
        fontStyle: 'bold',
        color: '#ffd32a',
        stroke: '#0d1020',
        strokeThickness: 11,
        resolution: 2,
      })
      .setOrigin(0.5);

    this.uiRoot.add([sub, titleShadow, title]);

    this.tweens.add({
      targets: [title, titleShadow],
      scaleX: 1.032,
      scaleY: 1.032,
      duration: 1200,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }

  private createQuickLoadoutAndStageBar(): void {
    const barY = 196;

    // 1. P1 Quick-Roster Switcher Pill (x=240)
    const makePlayerQuickPill = (cx: number, playerNum: 1 | 2, borderHex: number) => {
      const c = this.add.container(cx, barY);
      const g = uiPanel(this, 0, 0, 366, 38, borderHex, 'pill');

      const getLoadout = () =>
        playerNum === 1 ? storage.get().p1Loadout : storage.get().p2Loadout;

      const ld = getLoadout();
      const chevL = this.add
        .image(-164, 0, 'ui_ico_chev_left')
        .setScale(0.68 * HD_SCALE);
      const chevR = this.add
        .image(164, 0, 'ui_ico_chev_right')
        .setScale(0.68 * HD_SCALE);

      const bodyIcon = this.add
        .image(
          -136,
          0,
          getColoredShapeTexture(
            this,
            ld.shape,
            ld.colorHex,
            false,
            false,
            ld.skin,
            ld.accentColorHex
          )
        )
        .setScale(0.36 * HD_SCALE);
      const faceIcon = this.add
        .image(-136, -0.5, getFaceTexture(this, ld.eyeStyle, 'idle'))
        .setScale(0.32 * HD_SCALE);

      const formatLabel = () => {
        const cur = getLoadout();
        const spec = getShapeSpec(cur.shape);
        return `P${playerNum}: ${spec.name} • ${spec.passiveName}`;
      };

      const lbl = this.add
        .text(14, 0, formatLabel(), {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '12px',
          fontStyle: 'bold',
          color: '#ffffff',
          resolution: 2,
        })
        .setOrigin(0.5);

      const cycleFighter = (dir: number) => {
        sound.unlock();
        // The P2 slot is owned by the rival rotation in `1P VS RIVAL CHAMPION`,
        // so it cannot be hand-picked there. Give audible + visible feedback
        // instead of silently doing nothing.
        if (playerNum === 2 && this.isP2SlotAutoRotating()) {
          this.flashP2LockTooltip();
          return;
        }
        sound.playClick();
        const save = storage.get();
        const unlocked = save.unlockedShapes;
        if (unlocked.length === 0) return;
        const cur = getLoadout();
        const idx = Math.max(0, unlocked.indexOf(cur.shape));
        cur.shape = unlocked[(idx + dir + unlocked.length) % unlocked.length];
        storage.save();

        bodyIcon.setTexture(
          getColoredShapeTexture(
            this,
            cur.shape,
            cur.colorHex,
            false,
            false,
            cur.skin,
            cur.accentColorHex
          )
        );
        lbl.setText(formatLabel());

        if (playerNum === 1) {
          this.duelP1Rig?.setLoadout(cur);
          this.duelP1Rig?.triggerShowoffTween();
          this.ffaP1Rig?.setLoadout(cur);
          this.ffaP1Rig?.triggerShowoffTween();
        } else {
          this.ffaP2Rig?.setLoadout(cur);
          this.ffaP2Rig?.triggerShowoffTween();
        }
      };

      const leftHit = this.add
        .zone(-91, 0, 182, 38)
        .setInteractive({ useHandCursor: true });
      const rightHit = this.add
        .zone(91, 0, 182, 38)
        .setInteractive({ useHandCursor: true });
      leftHit.on('pointerdown', () => cycleFighter(-1));
      rightHit.on('pointerdown', () => cycleFighter(1));

      c.add([g, chevL, chevR, bodyIcon, faceIcon, lbl, leftHit, rightHit]);

      if (playerNum === 2) {
        // Explanatory tooltip shown while the slot is driven by the rival
        // rotation, so players understand why `P2: ORBY` becomes `TORUS` in match.
        const tooltip = this.add
          .text(0, 30, '1v1 DUEL (1P) PICKS YOUR RIVAL AUTOMATICALLY', {
            fontFamily: '"Trebuchet MS", sans-serif',
            fontSize: '10px',
            fontStyle: 'bold',
            color: '#ffd32a',
            stroke: '#070914',
            strokeThickness: 3,
            resolution: 2,
          })
          .setOrigin(0.5)
          .setVisible(false);
        c.add(tooltip);

        this.p2Pill = {
          bg: g,
          lbl,
          bodyIcon,
          faceIcon,
          chevL,
          chevR,
          tooltip,
          dimParts: [g, chevL, chevR, bodyIcon, faceIcon],
        };
      }

      this.uiRoot.add(c);
    };

    makePlayerQuickPill(240, 1, 0xff4757);
    makePlayerQuickPill(1040, 2, 0x48dbfb);
    this.refreshP2PillState();

    // 2. Center Stage Selector Pill with Custom Stage Emblem & Chevron Icon (x=640)
    const stageC = this.add.container(640, barY);
    const sg = uiPanel(this, 0, 0, 368, 38, 0xffd32a, 'pill');

    const stageIco = this.add
      .image(-156, 0, 'ui_ico_stage')
      .setScale(0.76 * HD_SCALE);
    const stageChev = this.add
      .image(162, 0, 'ui_ico_chev_right')
      .setScale(0.68 * HD_SCALE);

    const stageOrder: (ArenaId | 'random')[] = [
      'random',
      ...ARENAS.map((a) => a.id),
    ];
    const stageStrategyTags: Record<ArenaId | 'random', string> = {
      random: 'LORE ARENAS (2P / 4P / BOSS SCALED) • CAUSE-AND-EFFECT ARCHITECTURE',
      flat_dojo: 'MOUNT KUROKAMI SANCTUARY • GUARDIAN TORII CLOISTERS & PAGODA EAVES',
      lava_pit: 'HEPHAESTUS CRUCIBLE FOUNDRY • BREAKABLE COMMAND CATWALK & SLAG WINGS',
      ocean_boat: 'IMPERIAL HARBOR BLOCKADE • FULL-HULL WAR GALLEON & SEA-BASTIONS',
      glass_bridge: 'AETHER SPIRE CONSERVATORY • SHATTERABLE SKY-GLASS & EXECUTIVE TERRACES',
      ricochet_cage: 'MERIDIAN BULLION VAULT • 45° BALLISTIC BANK BEVELS & MULTI-TIER GALLERIES',
      box_warehouse: 'LAZARUS ALCHEMICAL VATWORKS • NON-NEWTONIAN BIO-GEL & CONTAINMENT DOCKS',
      sky_shrine: 'ASTRAL HORIZON RELIQUARY • OBELISK SKY-ISLES & CLOUD CUSHION UPDRAFTS',
      boss_citadel: 'SOVEREIGN CORE RELIQUARY • SHIELD CONDUIT PYLONS & THRONE COLOSSEUM',
      enclosed_sky: 'ASTRAL VAULT: SKY-ENCLOSED COLOSSEUM • NO FALL-OFF, WALL-TO-WALL COMBAT',
      floating_isles: 'STRATOSPHERE ISLES • DRIFTING ROCK FRAGMENTS & ORBITAL CURRENTS',
      clockwork_spire: 'CLOCKWORK CITADEL • ROTATING GEAR PLATFORMS & PISTON DECKS',
      ancient_ruins: 'ANCIENT POLYGON RUINS • WEATHERED MEGALITHIC STONE PLATFORMS',
      moon_bay: 'LUNAR CRATER BASIN • LOW-GRAVITY MARE & WIDE PLATFORM GAPS',
      solar_flare: 'SOLAR CORONA ARENA • SUPERHEATED PLASMA DECKS & ERUPTING FLARES',
      void_station: 'VOID STATION • ZERO-G ORBITAL HABITAT RING',
      earth_core: 'EARTH-CORE MANTLE • MOLTEN MAGMA BRIDGES & TECTONIC DECKS',
      frost_peak: 'FROST PEAK • SLIPPERY ICE DECKS & GLACIAL CALVING',
      highway: 'NEON EXPRESSWAY • ELEVATED HIGHWAY LANES & OVERTAKING GAPS',
    };

    // `random` rotates through the whole lore-arena pool. The count is derived
    // from `stageOrder` (minus the `random` entry itself) so the label can never
    // drift away from the real pool size again — it used to be a hard-coded
    // "(7 STAGES)" literal while 17 arenas shipped.
    const rotatingPoolSize = stageOrder.length - 1;
    const formatStage = () => {
      if (this.selectedArena === 'random') {
        return formatRotatingStageLabel(rotatingPoolSize);
      }
      const meta = ARENAS.find((a) => a.id === this.selectedArena);
      return formatNamedStageLabel(meta ? meta.name : this.selectedArena);
    };

    const stageTxt = this.add
      .text(4, 0, formatStage(), {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#ffd32a',
        resolution: 2,
      })
      .setOrigin(0.5);

    const strategyTxt = this.add
      .text(0, 31, stageStrategyTags[this.selectedArena], {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#74f2ff',
        stroke: '#070914',
        strokeThickness: 2.5,
        resolution: 2,
      })
      .setOrigin(0.5);

    const stageHit = this.add
      .zone(0, 0, 364, 38)
      .setInteractive({ useHandCursor: true });
    stageHit.on('pointerdown', () => {
      sound.unlock();
      sound.playClick();
      const idx = stageOrder.indexOf(this.selectedArena);
      this.selectedArena = stageOrder[(idx + 1) % stageOrder.length];
      stageTxt.setText(formatStage());
      strategyTxt.setText(stageStrategyTags[this.selectedArena]);
      const nextPreview: ArenaId =
        this.selectedArena === 'random' ? 'flat_dojo' : this.selectedArena;
      const nextTex = ParallaxComposer.buildMenuPreviewTextures(this, nextPreview);
      for (const im of this.aiMenuMidImgs) {
        im.setTexture(nextTex.horizonKey);
      }
      for (const im of this.aiMenuGlowImgs) {
        im.setTexture(nextTex.moonKey);
      }
    });

    stageC.add([sg, stageIco, stageChev, stageTxt, strategyTxt, stageHit]);
    this.uiRoot.add(stageC);
  }

  /**
   * True when the `P2` quick-selector slot is not the player's to pick, because
   * the armed mode is `1v1 DUEL` running `1P VS RIVAL CHAMPION`. In that mode
   * `BattleScene` fills slot 2 from `RIVAL_CHAMPIONS`, seeded per match — which is
   * exactly why the menu's `P2: ORBY` could become `TORUS` on launch.
   */
  private isP2SlotAutoRotating(): boolean {
    return this.armedMode === 'duel' && this.duelHumans === 1;
  }

  /**
   * Sync the P2 quick-selector to the armed mode: greyed out, relabelled
   * `RIVAL: AUTO-ROTATING` and click-inert while the rival rotation owns the
   * slot; normal `P2: <shape> • <passive>` picker otherwise.
   */
  private refreshP2PillState(): void {
    const pill = this.p2Pill;
    if (!pill) return;
    const locked = this.isP2SlotAutoRotating();

    if (locked) {
      pill.lbl.setText(formatRivalAutoRotatingLabel());
      pill.lbl.setColor('#9fb0d4');
      pill.bg.setTint(0x5a6785);
      for (const part of pill.dimParts) part.setAlpha(0.45);
      pill.lbl.setAlpha(1);
      pill.tooltip.setVisible(true);
    } else {
      const spec = getShapeSpec(storage.get().p2Loadout.shape);
      pill.lbl.setText(`P2: ${spec.name} • ${spec.passiveName}`);
      pill.lbl.setColor('#ffffff');
      pill.bg.clearTint();
      for (const part of pill.dimParts) part.setAlpha(1);
      pill.tooltip.setVisible(false);
    }
  }

  /** Briefly pulse the lock tooltip when a locked P2 pill is clicked. */
  private flashP2LockTooltip(): void {
    const pill = this.p2Pill;
    if (!pill) return;
    pill.tooltip.setVisible(true).setAlpha(1);
    this.tweens.killTweensOf(pill.tooltip);
    this.tweens.add({
      targets: pill.tooltip,
      alpha: { from: 1, to: 0.35 },
      scaleX: { from: 1.06, to: 1 },
      scaleY: { from: 1.06, to: 1 },
      duration: 420,
      yoyo: true,
      onComplete: () => {
        if (this.isP2SlotAutoRotating()) pill.tooltip.setAlpha(1);
        else pill.tooltip.setVisible(false);
      },
    });
  }

  /** Card geometry for the three mode cards, used by pointer-based arming. */
  private static readonly MODE_CARD_RECTS: {
    mode: 'duel' | 'ffa' | 'boss';
    cx: number;
    cy: number;
    w: number;
    h: number;
  }[] = [
    { mode: 'duel', cx: 240, cy: 412, w: 365, h: 334 },
    { mode: 'ffa', cx: 640, cy: 412, w: 365, h: 334 },
    { mode: 'boss', cx: 1040, cy: 412, w: 365, h: 334 },
  ];

  /**
   * Arm a mode from raw pointer position rather than from an overlay zone.
   *
   * An interactive zone covering a card would sit on top of that card's chips and
   * play button and could swallow their clicks, so the hover test is done against
   * the known card rectangles on the scene-level `pointermove` instead. This can
   * never interfere with existing input handling.
   */
  private createModeArmingFromPointer(): void {
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      for (const rect of MenuScene.MODE_CARD_RECTS) {
        const inside =
          Math.abs(pointer.x - rect.cx) <= rect.w * 0.5 &&
          Math.abs(pointer.y - rect.cy) <= rect.h * 0.5;
        if (!inside) continue;
        if (this.armedMode === rect.mode) return;
        this.armedMode = rect.mode;
        this.refreshP2PillState();
        return;
      }
    });
  }

  private createModeCards(): void {
    this.createDuelCard(240, 412);
    this.createFfaCard(640, 412);
    this.createBossRaidCard(1040, 412);
    this.createModeArmingFromPointer();
    this.refreshP2PillState();
  }

  private makeCardShell(
    cx: number,
    cy: number,
    w: number,
    h: number,
    accentHex: number,
    heading: string,
    desc: string,
    emblemKey?: string
  ): Phaser.GameObjects.Container {
    const c = this.add.container(cx, cy);
    const g = uiPanel(this, 0, 0, w, h, accentHex, 'card');
    const headerBar = uiCardCrown(this, 0, -h / 2 + 30, w - 12, 48, accentHex);
    const stageWell = uiPanel(this, 0, -16, w - 34, 112, accentHex, 'recessed');

    const hasEmblem = Boolean(emblemKey && this.textures.exists(emblemKey));
    const headTxt = this.add
      .text(hasEmblem ? 14 : 0, -h / 2 + 30, heading, {
        fontFamily: 'Impact, "Arial Black", "Trebuchet MS", sans-serif',
        fontSize: '26px',
        color: '#ffffff',
        stroke: '#0d1020',
        strokeThickness: 6,
        resolution: 2,
      })
      .setOrigin(0.5);

    const descTxt = this.add
      .text(0, -h / 2 + 76, desc, {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#e2e8f0',
        align: 'center',
        lineSpacing: 2,
        resolution: 2,
      })
      .setOrigin(0.5);

    c.add([g, stageWell, headerBar, headTxt, descTxt]);
    if (hasEmblem && emblemKey) {
      const emb = this.add
        .image(headTxt.x - headTxt.width * 0.5 - 18, -h / 2 + 30, emblemKey)
        .setScale(0.92 * HD_SCALE);
      c.add(emb);
    }

    // Staggered Back.easeOut entrance scale pop (keeps exact cx/cy center!)
    const cardIdx = cx < 400 ? 0 : cx < 800 ? 1 : 2;
    c.setScale(0.9);
    this.tweens.add({
      targets: c,
      scaleX: 1,
      scaleY: 1,
      duration: 280,
      delay: cardIdx * 45,
      ease: 'Back.easeOut',
    });

    this.uiRoot.add(c);
    return c;
  }

  private makeSmallChip(
    parent: Phaser.GameObjects.Container,
    x: number,
    y: number,
    labelStr: string,
    onClick: () => void,
    w = 144
  ): void {
    const c = this.add.container(x, y);
    const g = uiButton(this, 0, 0, w, 30, 0x74f2ff, 'chip');

    const t = this.add
      .text(0, 0, labelStr, {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '11.5px',
        fontStyle: 'bold',
        color: '#ffffff',
        resolution: 2,
      })
      .setOrigin(0.5);

    const hit = this.add
      .zone(0, 0, w, 30)
      .setInteractive({ useHandCursor: true });
    c.add([g, t, hit]);
    parent.add(c);

    hit.on('pointerdown', () => {
      sound.unlock();
      sound.playClick();
      onClick();
    });
  }

  private makeBigPlayBtn(
    parent: Phaser.GameObjects.Container,
    x: number,
    y: number,
    labelStr: string,
    colorHex: number,
    onPlay: () => void
  ): void {
    const c = this.add.container(x, y);
    const g = uiButton(this, 0, 0, 294, 52, colorHex, 'cta');

    const t = this.add
      .text(0, -1, labelStr, {
        fontFamily: 'Impact, "Arial Black", "Trebuchet MS", sans-serif',
        fontSize: '25px',
        color: '#ffffff',
        stroke: '#070914',
        strokeThickness: 6,
        resolution: 2,
      })
      .setOrigin(0.5);

    const hit = this.add
      .zone(0, 0, 294, 52)
      .setInteractive({ useHandCursor: true });
    c.add([g, t, hit]);
    parent.add(c);

    hit.on('pointerover', () => {
      this.tweens.killTweensOf(c);
      this.tweens.add({
        targets: c,
        scaleX: 1.06,
        scaleY: 1.06,
        duration: 130,
        ease: 'Back.easeOut',
      });
    });
    hit.on('pointerout', () => {
      this.tweens.killTweensOf(c);
      this.tweens.add({
        targets: c,
        scaleX: 1,
        scaleY: 1,
        duration: 140,
        ease: 'Quad.easeOut',
      });
    });
    hit.on('pointerdown', () => {
      sound.unlock();
      sound.playHeavyHit();
      this.tweens.killTweensOf(c);
      c.setScale(0.94);
      this.tweens.add({
        targets: c,
        scaleX: 1,
        scaleY: 1,
        duration: 190,
        ease: 'Back.easeOut',
      });
      onPlay();
    });
  }

  private createDuelCard(cx: number, cy: number): void {
    const card = this.makeCardShell(
      cx,
      cy,
      365,
      334,
      0xff4757,
      '1v1 DUEL',
      'Scrolling Multi-Zone Showdown!\nNamed Rival Champions • First to 5',
      'ui_ico_duel'
    );

    const save = storage.get();
    const mini = new ExpressiveRig(this, -14, -14, save.p1Loadout, false, false);
    mini.setWeapon('katana');
    mini.root.setScale(0.68);
    this.duelP1Rig = mini;
    card.add(mini.root);

    const optLabel = this.add
      .text(0, 54, 'MODE: 1P VS RIVAL CHAMPION', {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#ffeaa7',
        stroke: '#0d1020',
        strokeThickness: 4,
        resolution: 2,
      })
      .setOrigin(0.5);
    card.add(optLabel);

    this.makeSmallChip(
      card,
      0,
      85,
      'SWITCH 1P / 2P LOCAL',
      () => {
        this.duelHumans = this.duelHumans === 1 ? 2 : 1;
        optLabel.setText(
          this.duelHumans === 1
            ? 'MODE: 1P VS RIVAL CHAMPION'
            : 'MODE: 2P LOCAL VERSUS'
        );
        // Configuring the duel card arms it, so the P2 quick selector immediately
        // reflects whether the slot is the player's pick or the rival rotation's.
        this.armedMode = 'duel';
        this.refreshP2PillState();
      },
      176
    );

    this.makeBigPlayBtn(card, 0, 134, 'FIGHT NOW!', 0xff4757, () => {
      this.startMatch({
        mode: 'duel_1v1',
        humanCount: this.duelHumans,
        totalFighters: 2,
        roundsToWin: 5,
        selectedArena: this.selectedArena,
      });
    });
  }

  private createFfaCard(cx: number, cy: number): void {
    const card = this.makeCardShell(
      cx,
      cy,
      365,
      334,
      0xff9f1a,
      'PARTY BRAWL',
      'Up to 4 Champions Free-For-All!\nPianos, Portals, Meteor Slams & TNT',
      'ui_ico_brawl'
    );

    const save = storage.get();
    const r1 = new ExpressiveRig(this, -66, -14, save.p1Loadout, false, false);
    r1.setWeapon('saber');
    r1.root.setScale(0.58);
    this.ffaP1Rig = r1;

    const r2 = new ExpressiveRig(this, 66, -14, save.p2Loadout, false, false);
    r2.setWeapon('mage_staff');
    r2.root.setScale(-0.58, 0.58);
    this.ffaP2Rig = r2;
    card.add([r1.root, r2.root]);

    const optLabel = this.add
      .text(0, 54, '4 FIGHTERS (1P + 3 RIVALS)', {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#ffeaa7',
        stroke: '#0d1020',
        strokeThickness: 4,
        resolution: 2,
      })
      .setOrigin(0.5);
    card.add(optLabel);

    const refreshFfaLabel = () => {
      const cpus = this.ffaTotal - this.ffaHumans;
      optLabel.setText(
        `${this.ffaTotal} FIGHTERS (${this.ffaHumans}P + ${cpus} RIVALS)`
      );
      // Configuring the brawl card arms it, which frees the P2 quick selector.
      this.armedMode = 'ffa';
      this.refreshP2PillState();
    };

    this.makeSmallChip(card, -76, 85, '3P / 4P', () => {
      this.ffaTotal = this.ffaTotal === 4 ? 3 : 4;
      if (this.ffaHumans > this.ffaTotal) {
        this.ffaHumans = this.ffaTotal as 3 | 4;
      }
      refreshFfaLabel();
    });
    this.makeSmallChip(card, 76, 85, '1P–4P HUMAN', () => {
      const next = (this.ffaHumans % this.ffaTotal) + 1;
      this.ffaHumans = next as 1 | 2 | 3 | 4;
      refreshFfaLabel();
    });

    this.makeBigPlayBtn(card, 0, 134, 'BRAWL!', 0xff9f1a, () => {
      this.startMatch({
        mode: 'ffa_brawl',
        humanCount: this.ffaHumans,
        totalFighters: this.ffaTotal,
        roundsToWin: 5,
        selectedArena: this.selectedArena,
      });
    });
  }

  private createBossRaidCard(cx: number, cy: number): void {
    const card = this.makeCardShell(
      cx,
      cy,
      365,
      334,
      0x9b5de5,
      'BOSS RAID CO-OP',
      '2 or 4 Allies Team Up vs\nGiant Summoner EMPEROR OCTA!',
      'ui_ico_raid'
    );

    const bossMini = new ExpressiveRig(
      this,
      0,
      -20,
      {
        shape: 'hexagon',
        colorHex: 0x9b5de5,
        eyeStyle: 'demon',
        handStyle: 'shadow_claw',
        hat: 'crown',
      },
      true
    );
    bossMini.root.setScale(0.44);
    this.bossRaidRig = bossMini;
    card.add(bossMini.root);

    const optLabel = this.add
      .text(0, 54, 'SQUAD: 2 ALLIES (1P + 1 AI)', {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#ffeaa7',
        stroke: '#0d1020',
        strokeThickness: 4,
        resolution: 2,
      })
      .setOrigin(0.5);
    card.add(optLabel);

    const refreshRaidLabel = () => {
      const aiAllies = this.raidAllies - this.raidHumans;
      optLabel.setText(
        `SQUAD: ${this.raidAllies} ALLIES (${this.raidHumans}P + ${aiAllies} AI)`
      );
      // Co-op raid always fields a local P2 ally slot, so arming this card frees
      // the P2 quick selector.
      this.armedMode = 'boss';
      this.refreshP2PillState();
    };

    this.makeSmallChip(card, -76, 85, '2 / 4 ALLIES', () => {
      this.raidAllies = this.raidAllies === 2 ? 4 : 2;
      if (this.raidHumans > this.raidAllies) {
        this.raidHumans = this.raidAllies as 2 | 4;
      }
      refreshRaidLabel();
    });
    this.makeSmallChip(card, 76, 85, '1P–4P CO-OP', () => {
      const maxH = this.raidAllies;
      const next = (this.raidHumans % maxH) + 1;
      this.raidHumans = next as 1 | 2 | 3 | 4;
      refreshRaidLabel();
    });

    this.makeBigPlayBtn(card, 0, 134, 'RAID BOSS!', 0x9b5de5, () => {
      this.startMatch({
        mode: 'boss_raid',
        humanCount: this.raidHumans,
        totalFighters: this.raidAllies,
        roundsToWin: 1,
      });
    });
  }

  private createBottomBar(): void {
    const lockerBtn = this.add.container(274, 650);
    const g = uiButton(this, 0, 0, 434, 58, 0x00d2d3, 'cta');

    const shopIco = this.add
      .image(-178, -1, 'ui_ico_shop')
      .setScale(0.92 * HD_SCALE);

    const lbl = this.add
      .text(16, -1, 'CUSTOMIZE FIGHTERS & SHOP', {
        fontFamily: 'Impact, "Arial Black", "Trebuchet MS", sans-serif',
        fontSize: '21px',
        color: '#ffffff',
        stroke: '#070914',
        strokeThickness: 5,
        resolution: 2,
      })
      .setOrigin(0.5);

    const hit = this.add
      .zone(0, 0, 434, 58)
      .setInteractive({ useHandCursor: true });
    lockerBtn.add([g, shopIco, lbl, hit]);
    this.uiRoot.add(lockerBtn);

    hit.on('pointerover', () => lockerBtn.setScale(1.035));
    hit.on('pointerout', () => lockerBtn.setScale(1.0));
    hit.on('pointerdown', () => {
      sound.unlock();
      sound.playClick();
      this.scene.start('LockerScene');
    });

    const helpBox = this.add.container(876, 650);
    const hg = uiPanel(this, 0, 0, 732, 58, 0x00f5d4, 'card');

    const helpText = this.add
      .text(
        0,
        0,
        'P1: WASD + F Atk + G Shield + E Dash   •   P2: IJKL / ARROWS + ENTER/H Atk + / Shield + U Dash\n[ CLICK HERE TO OPEN 2-KEYBOARD & 4-CONTROLLER SETUP STUDIO ]',
        {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '10.5px',
          fontStyle: 'bold',
          color: '#e2e8f0',
          align: 'center',
          lineSpacing: 4,
          resolution: 2,
        }
      )
      .setOrigin(0.5);
    const helpHit = this.add
      .zone(0, 0, 732, 58)
      .setInteractive({ useHandCursor: true });
    helpHit.on('pointerover', () => helpBox.setScale(1.02));
    helpHit.on('pointerout', () => helpBox.setScale(1.0));
    helpHit.on('pointerdown', () => {
      sound.unlock();
      sound.playClick();
      this.toggleDualKeyboardModal(true);
    });
    this.bottomHelpText = helpText;
    helpBox.add([hg, helpText, helpHit]);
    this.uiRoot.add(helpBox);
  }

  public toggleDualKeyboardModal(force?: boolean): void {
    if (!this.kbModal) return;
    const next = force !== undefined ? force : !this.kbModal.visible;
    this.kbModal.setVisible(next);
  }

  private createDualKeyboardStudioModal(): void {
    const m = this.add.container(640, 360).setDepth(80).setVisible(false);
    this.kbModal = m;

    const dim = this.add
      .image(0, 0, 'ui_bar_dark')
      .setDisplaySize(2400, 1600)
      .setAlpha(0.84)
      .setInteractive();

    const pw = 868;
    const ph = 496;
    const panel = uiPanel(this, 0, 0, pw, ph, 0x00f5d4, 'modal');

    const title = this.add
      .text(-pw * 0.5 + 28, -ph * 0.5 + 20, '2-KEYBOARD & 4-CONTROLLER SETUP STUDIO', {
        fontFamily: 'Impact, "Arial Black", "Trebuchet MS", sans-serif',
        fontSize: '26px',
        color: '#ffd32a',
        stroke: '#070914',
        strokeThickness: 5,
        resolution: 2,
      })
      .setOrigin(0, 0);

    const sub = this.add
      .text(
        -pw * 0.5 + 28,
        -ph * 0.5 + 54,
        'Play 2P on 2 USB/Bluetooth Keyboards (Dual-WASD Bridge OR Zero-Install IJKL Profile) + up to 4 Gamepads!',
        {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '12px',
          fontStyle: 'bold',
          color: '#74f2ff',
          resolution: 2,
        }
      )
      .setOrigin(0, 0);

    this.kbLiveStatusTxt = this.add
      .text(0, -ph * 0.5 + 90, '', {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#2ed573',
        resolution: 2,
      })
      .setOrigin(0.5);

    m.add([dim, panel, title, sub, this.kbLiveStatusTxt]);

    const addStudioBtn = (
      bx: number,
      by: number,
      bw: number,
      bh: number,
      accentHex: number,
      isCta: boolean,
      txtStr: string,
      onClick: (t: Phaser.GameObjects.Text) => void
    ): Phaser.GameObjects.Text => {
      const bBg = uiButton(this, bx, by, bw, bh, accentHex, isCta ? 'cta' : 'pill');
      const bt = this.add
        .text(bx, by - (isCta ? 1 : 0), txtStr, {
          fontFamily: isCta
            ? 'Impact, "Arial Black", "Trebuchet MS", sans-serif'
            : '"Trebuchet MS", sans-serif',
          fontSize: isCta ? '16px' : '12px',
          fontStyle: 'bold',
          color: '#ffffff',
          stroke: isCta ? '#070914' : undefined,
          strokeThickness: isCta ? 4 : 0,
          resolution: 2,
        })
        .setOrigin(0.5);
      const hit = this.add.zone(bx, by, bw, bh).setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => {
        sound.playClick();
        onClick(bt);
      });
      m.add([bBg, bt, hit]);
      return bt;
    };

    addStudioBtn(pw * 0.5 - 66, -ph * 0.5 + 34, 92, 32, 0xff4757, true, 'CLOSE [X]', () => {
      this.toggleDualKeyboardModal(false);
    });

    // Left Card: PLAYER 1 (KB1)
    const p1Card = uiPanel(this, -204, -18, 388, 212, 0xff4757, 'card');
    const p1Head = this.add
      .text(-204, -100, 'PLAYER 1 — KEYBOARD #1 (WASD)', {
        fontFamily: 'Impact, "Arial Black", sans-serif',
        fontSize: '15.5px',
        color: '#ff6b81',
        resolution: 2,
      })
      .setOrigin(0.5);
    const p1Keys = this.add
      .text(-204, -32, CONTROL_LEGENDS.menuHelp, {
          fontFamily: '"Trebuchet MS", monospace',
          fontSize: '12px',
          fontStyle: 'bold',
          color: '#f1f5f9',
          lineSpacing: 5,
          resolution: 2,
        }
      )
      .setOrigin(0.5);
    this.kbP1LiveTxt = this.add
      .text(-204, 64, 'LIVE TEST: Press WASD / F / G / E / Q', {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '11.5px',
        fontStyle: 'bold',
        color: '#00f5d4',
        resolution: 2,
      })
      .setOrigin(0.5);

    // Right Card: PLAYER 2 (KB2)
    const p2Card = uiPanel(this, 204, -18, 388, 212, 0x48dbfb, 'card');
    const p2Head = this.add
      .text(204, -100, 'PLAYER 2 — KEYBOARD #2 (WASD / IJKL)', {
        fontFamily: 'Impact, "Arial Black", sans-serif',
        fontSize: '15.5px',
        color: '#74f2ff',
        resolution: 2,
      })
      .setOrigin(0.5);
    const p2Keys = this.add
      .text(
        204,
        -32,
        'BRIDGE KB2 WASD  :   W A S D + F / G / E / Q\nZERO-SETUP IJKL  :   I J K L  Move & 8-Way Aim\nIJKL ACTIONS     :   H/ENTER Atk • \'// Shield • U Dash\nARROWS + NUMPAD  :   ARROWS + ENTER/NUM1..4\n360° AIM-LOCK    :   RIGHT SHIFT  or  N',
        {
          fontFamily: '"Trebuchet MS", monospace',
          fontSize: '11.5px',
          fontStyle: 'bold',
          color: '#f1f5f9',
          lineSpacing: 5,
          resolution: 2,
        }
      )
      .setOrigin(0.5);
    this.kbP2LiveTxt = this.add
      .text(204, 64, 'LIVE TEST: Press IJKL / ARROWS / KB2 WASD', {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '11.5px',
        fontStyle: 'bold',
        color: '#ffd32a',
        resolution: 2,
      })
      .setOrigin(0.5);

    m.add([p1Card, p1Head, p1Keys, this.kbP1LiveTxt, p2Card, p2Head, p2Keys, this.kbP2LiveTxt]);

    const formatLayoutMode = () => {
      const mode = storage.get().p2KeyboardLayout ?? 'auto';
      return mode === 'ijkl'
        ? 'P2 KEYS: IJKL WASD-TWIN'
        : mode === 'arrows'
          ? 'P2 KEYS: ARROWS + NUMPAD'
          : 'P2 KEYS: AUTO (IJKL + ARROWS)';
    };

    // Row 1 Controls: P2 Layout Mode + Pair WebHID + Swap KB1<->KB2
    const r1Y = 128;
    addStudioBtn(-248, r1Y, 272, 36, 0x00f5d4, false, formatLayoutMode(), (t) => {
      const order: ('auto' | 'ijkl' | 'arrows')[] = ['auto', 'ijkl', 'arrows'];
      const cur = storage.get().p2KeyboardLayout ?? 'auto';
      const next = order[(order.indexOf(cur) + 1) % order.length];
      storage.get().p2KeyboardLayout = next;
      storage.save();
      t.setText(formatLayoutMode());
    });

    addStudioBtn(26, r1Y, 214, 36, 0xffd32a, false, 'PAIR USB/HID KEYBOARD', () => {
      void multiKeyboard.requestWebHidPair();
    });

    addStudioBtn(272, r1Y, 226, 36, 0x9b5de5, false, 'SWAP KB1 <-> KB2 SLOTS', () => {
      multiKeyboard.swapSlots(0, 1);
    });

    // Row 2 Quick-Launch 2-Player Modes!
    const r2Y = 192;
    addStudioBtn(-204, r2Y, 356, 46, 0xff4757, true, 'START 2-PLAYER 1v1 DUEL NOW!', () => {
      this.duelHumans = 2;
      this.toggleDualKeyboardModal(false);
      this.startMatch({
        mode: 'duel_1v1',
        humanCount: 2,
        totalFighters: 2,
        roundsToWin: 5,
        selectedArena: this.selectedArena,
      });
    });

    addStudioBtn(204, r2Y, 356, 46, 0x2ed573, true, 'START 2-PLAYER CO-OP BOSS RAID!', () => {
      this.raidHumans = 2;
      this.toggleDualKeyboardModal(false);
      this.startMatch({
        mode: 'boss_raid',
        humanCount: 2,
        totalFighters: Math.max(2, this.raidAllies) as 2 | 4,
        roundsToWin: 1,
      });
    });

    this.uiRoot.add(m);
  }

  private startMatch(matchConfig: MatchConfig): void {
    this.scene.start('BattleScene', { matchConfig });
  }

  update(time: number, dt: number): void {
    const vw = this.scale.width || 1280;
    const vh = this.scale.height || 720;
    const step = dt / 16.667;
    const tSec = time * 0.001;

    let padCount = 0;
    if (typeof navigator !== 'undefined' && navigator.getGamepads) {
      const pads = navigator.getGamepads();
      if (pads) {
        for (let pi = 0; pi < pads.length; pi++) {
          if (pads[pi] && pads[pi]!.connected) padCount++;
        }
      }
    }
    const kbSummary = multiKeyboard.getDevicesSummary();
    const kbCount = kbSummary.length;

    if (this.kbTopBtnLbl) {
      const nextTop = kbCount >= 2 ? `2 KBs ACTIVE (${kbCount})` : '2-KB & CONTROLS';
      if (this.kbTopBtnLbl.text !== nextTop) {
        this.kbTopBtnLbl.setText(nextTop);
        this.kbTopBtnLbl.setColor(kbCount >= 2 ? '#2ed573' : '#74f2ff');
      }
    }

    if (this.kbModal?.visible) {
      if (this.kbLiveStatusTxt) {
        this.kbLiveStatusTxt.setText(
          kbCount >= 2
            ? `HARDWARE DUAL-KEYBOARD BRIDGE ACTIVE (${kbCount} PHYSICAL KEYBOARDS • BOTH USE WASD!)  •  ${padCount}/4 GAMEPADS`
            : `READY FOR 2P: Zero-Install IJKL / Arrows Active  •  (Optional: run 'npm run multikb' for Hardware Dual-WASD)  •  ${padCount}/4 PADS`
        );
      }
      if (this.kbP1LiveTxt) {
        const hw1 = kbSummary.find((d) => d.slot === 0);
        const p1Active = hw1?.activeKeys.length
          ? hw1.activeKeys.join(' + ')
          : ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'Space', 'KeyG', 'KeyE', 'KeyQ', 'ShiftLeft']
              .filter((c) => this.activeDomCodes.has(c))
              .map((c) => c.replace(/^Key/, ''))
              .join(' + ');
        this.kbP1LiveTxt.setText(
          p1Active ? `P1 ACTIVE KEYS: [ ${p1Active} ]` : 'LIVE TEST: Press WASD / F / G / E / Q'
        );
      }
      if (this.kbP2LiveTxt) {
        const hw2 = kbSummary.find((d) => d.slot === 1);
        const p2Active = hw2?.activeKeys.length
          ? `KB2: ${hw2.activeKeys.join(' + ')}`
          : [
              'KeyI', 'KeyJ', 'KeyK', 'KeyL', 'KeyH', 'KeyU', 'KeyO', 'Quote',
              'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Slash', 'Comma', 'ShiftRight',
            ]
              .filter((c) => this.activeDomCodes.has(c))
              .map((c) => c.replace(/^Key|^Arrow/, ''))
              .join(' + ');
        this.kbP2LiveTxt.setText(
          p2Active ? `P2 ACTIVE KEYS: [ ${p2Active} ]` : 'LIVE TEST: Press IJKL / ARROWS / KB2 WASD'
        );
      }
    }

    if (this.bottomHelpText) {
      const p2Mode = storage.get().p2KeyboardLayout ?? 'auto';
      const p2Str =
        kbCount >= 2
          ? `KB2: OWN WASD + F/G/E (${kbCount} KBs ACTIVE!)`
          : p2Mode === 'ijkl'
            ? `P2: IJKL + H/ENTER Atk + ' Shield + U Dash`
            : p2Mode === 'arrows'
              ? `P2: ARROWS + ENTER Atk + / Shield + , Dash`
              : `P2: IJKL/ARROWS + ENTER/H Atk + / Shield + U Dash`;
      const nextStr = `P1: WASD + F/SPACE Atk + G Shield + E Dash   |   ${p2Str}\n[ CLICK HERE TO OPEN 2-KEYBOARD & 4-CONTROLLER SETUP STUDIO • ${padCount}/4 PADS ]`;
      if (nextStr !== this.lastBottomHelpStr) {
        this.lastBottomHelpStr = nextStr;
        this.bottomHelpText.setText(nextStr);
      }
    }

    if (this.aiMenuMidImgs.length === 2) {
      const mScale = Math.max(1.45, vh / 310);
      const sx = Math.max(mScale, (vw * 0.85) / 640);
      const span = 640 * sx;
      const u = ((((tSec * 12 * sx) % span) + span) % span) - span * 0.5;
      for (let i = 0; i < 2; i++) {
        this.aiMenuMidImgs[i]
          .setPosition(vw * 0.5 + (i - 0.5) * span - u, vh * 0.62)
          .setScale(sx, mScale);
      }
    }
    if (this.aiMenuGlowImgs.length >= 2) {
      const al = 0.26 + Math.sin(tSec * 1.6) * 0.08;
      this.aiMenuGlowImgs[0]
        .setPosition(vw * 0.5 + Math.sin(tSec * 0.45) * 90, vh * 0.24)
        .setScale(1.25)
        .setRotation(tSec * 0.06)
        .setAlpha(al);
      this.aiMenuGlowImgs[1]
        .setPosition(vw * 0.5 + Math.sin(tSec * 0.45) * 90, vh * 0.24)
        .setScale(2.1, 0.72)
        .setAlpha(al * 0.85);
    }

    for (const f of this.floaters) {
      f.spr.x += f.vx * step;
      f.spr.y += f.vy * step;
      f.spr.rotation += f.vr * step;
      if (f.spr.x < -50) f.spr.x = vw + 50;
      if (f.spr.x > vw + 50) f.spr.x = -50;
      if (f.spr.y < -50) f.spr.y = vh + 50;
      if (f.spr.y > vh + 50) f.spr.y = -50;
    }

    // Live-animate Mode Card Fighter Rigs + Dynamic Combat Auras right inside the Recessed Stage Wells!
    this.duelP1Rig?.update(dt, 0, -32, 0, 1, -0.14, 1, false, 1, 0.68, false, false, false, false, true);
    this.ffaP1Rig?.update(dt, -72, -30, 0, 1, -0.26, 1, false, 1, 0.54, false, false, false, false, true);
    this.ffaP2Rig?.update(dt, 72, -30, 0, -1, Math.PI + 0.26, 1, false, 1, 0.54, false, false, false, false, true);
    this.bossRaidRig?.update(dt, 0, -32, 0, -1, Math.PI + 0.08, 1, false, 1, 0.42, false, false, false, false, true);
  }
}
