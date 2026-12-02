import Phaser from 'phaser';
import { sound } from '../audio/SoundEngine';
import { PhysicsEventMeta, WEAPONS } from '../data/catalog';
import { SHAPE_HEAD_FIT } from '../entities/ExpressiveRig';
import {
  getColoredShapeTexture,
  getFaceTexture,
  getHandTexture,
  getHatTexture,
  HAT_ORIGIN_Y,
  HD_SCALE,
} from '../gfx/ProceduralTextures';
import { roundStaticBlit } from '../gfx/DisplayScale';
import {
  getExactPanelTex,
  uiButton,
  uiPanel,
} from '../gfx/UIFactory';
import {
  STAGE_LAYER_LABELS,
  STAGE_LAYER_ORDER,
  StageLayerId,
} from '../gfx/StageLayerDirector';
import { InputManager } from '../systems/InputManager';
import { multiKeyboard } from '../services/multiKeyboard';
import { CONTROL_LEGENDS } from '../systems/InputBindings';
import {
  computeOffscreenIndicator,
  formatRadarDistanceMeters,
} from '../systems/ViewportMath';
import {
  formatLastHitLog,
  formatBiomeFxCallout,
  formatRoundIntroSubtitle,
  toMultiline,
} from '../systems/UiText';
import { DamageCauseEvent } from '../types';
import { BattleScene, MatchSummaryData } from './BattleScene';
import type { ArenaId } from '../types';
import { biomeFxFlagsForArena } from '../systems/ArenaBiomeFx';
import {
  blastProximity,
  blastEdgeAngleRad,
  BLAST_WARNING_DISTANCE_PX,
} from '../gfx/StageDepth';
import { ARENA_LAYOUTS } from '../data/ArenaLayouts';
import { stepToPxPerSec } from '../systems/RigidBodyCore';

interface FighterCardUI {
  root: Phaser.GameObjects.Container;
  border: Phaser.GameObjects.Image;
  bg: Phaser.GameObjects.Image;
  portraitBg: Phaser.GameObjects.Image;
  portraitBody: Phaser.GameObjects.Image;
  portraitFace: Phaser.GameObjects.Image;
  portraitHat: Phaser.GameObjects.Image;
  hpBg: Phaser.GameObjects.Image;
  hpLag: Phaser.GameObjects.Image;
  hpFill: Phaser.GameObjects.Image;
  stamFill: Phaser.GameObjects.Image;
  manaFill: Phaser.GameObjects.Image;
  wepSlotBg: Phaser.GameObjects.Image;
  wepIcon: Phaser.GameObjects.Image;
  titleTxt: Phaser.GameObjects.Text;
  weaponTxt: Phaser.GameObjects.Text;
  lastTitle: string;
  /** Font size last chosen for `titleTxt` by the auto-fit pass (0 = unset). */
  lastTitleSize: number;
  /** Card width budget the `lastTitleSize` decision was made against. */
  lastTitleBudget: number;
  lastWeapon: string;
  lastWeaponKey: string;
  lastBodyKey: string;
  lastFaceKey: string;
  lastHatKey: string;
  lastHudShellKey: string;
}

/**
 * Upward speed above which a fighter counts as "launched" for a ceiling that only
 * kills on launch, in px/s.
 *
 * Deliberately read from body velocity rather than `Fighter.isGrounded()`: that is a
 * ground-support raycast, and re-running it from the HUD on top of the one the
 * fighter already does each step would double the query for a cosmetic flag. Velocity
 * is also the more honest signal here — the ceiling threat is about being *thrown*,
 * not about being momentarily airborne from a small hop.
 */
const LAUNCHED_UPWARD_PX_S = 420;

function isLaunchedUpward(f: { body: MatterJS.BodyType }): boolean {
  const vy = f.body?.velocity?.y;
  if (typeof vy !== 'number' || !Number.isFinite(vy)) return false;
  // Matter velocity is in px-per-step at 60Hz; negative y is upward.
  return stepToPxPerSec(vy) <= -LAUNCHED_UPWARD_PX_S;
}

export class UIScene extends Phaser.Scene {
  private battle!: BattleScene;
  private cards: FighterCardUI[] = [];

  private bossBarRoot!: Phaser.GameObjects.Container;
  private bossFill!: Phaser.GameObjects.Image;
  private bossLabel!: Phaser.GameObjects.Text;

  private topRightRoot!: Phaser.GameObjects.Container;
  private fpsText!: Phaser.GameObjects.Text;
  private fpsSampleMs = 0;
  private rollingFps = 0;

  private bannerContainer!: Phaser.GameObjects.Container;
  private bannerTitle!: Phaser.GameObjects.Text;
  private bannerSub!: Phaser.GameObjects.Text;
  /** Round-intro pill background; resized when the lore subtitle wraps to 2 lines. */
  private bannerBg!: Phaser.GameObjects.Image;
  /** True once the intro banner has shrunk into the upper non-blocking band. */
  private bannerDocked = false;

  private eventBadge!: Phaser.GameObjects.Container;
  private eventText!: Phaser.GameObjects.Text;

  // "HOW YOU LOST HP" Live Damage Log + Screen-Edge Hurt Pulse!
  private damageLogRoot!: Phaser.GameObjects.Container;
  private damageLogBorder!: Phaser.GameObjects.Image;
  private damageLogBg!: Phaser.GameObjects.Image;
  private damageLogHeader!: Phaser.GameObjects.Text;
  private damageLogRows: {
    row: Phaser.GameObjects.Container;
    icon: Phaser.GameObjects.Image;
    text: Phaser.GameObjects.Text;
  }[] = [];
  private damageLogFadeTimerMs = 0;
  private hurtEdgeFlash!: Phaser.GameObjects.Container;
  private hurtEdges: Phaser.GameObjects.Image[] = [];

  // Off-screen scrolling stage Radar Indicators!
  private radarPool: {
    root: Phaser.GameObjects.Container;
    arrow: Phaser.GameObjects.Image;
    label: Phaser.GameObjects.Text;
    lastStr: string;
  }[] = [];

  /**
   * On-screen blast-zone proximity telegraph pool (pillar 7).
   *
   * The radar already labels *off-screen* opponents `DANGER!`, but a fighter who is
   * plainly visible next to an open blast boundary got no warning at all — the only
   * cue was dying. One indicator per on-screen fighter, alpha ramping over the final
   * `BLAST_WARNING_DISTANCE_PX` so it never appears mid-stage.
   */
  private blastWarnPool: {
    root: Phaser.GameObjects.Container;
    arrow: Phaser.GameObjects.Image;
    label: Phaser.GameObjects.Text;
    lastStr: string;
  }[] = [];
  /** Running phase for the warning pulse, advanced by real dt so it is fps-independent. */
  private blastWarnPhase = 0;

  // Mobile Touch Controls anchored dynamically to bottom-left & bottom-right!
  private leftTouchRoot!: Phaser.GameObjects.Container;
  private rightTouchRoot!: Phaser.GameObjects.Container;
  private leftTouchZone!: Phaser.GameObjects.Zone;
  private stickKnob!: Phaser.GameObjects.Image;
  private joyPointerId: number | null = null;
  private prevStickUp = false;
  private aimPointerId: number | null = null;
  private aimDragDragged = false;
  private aimKnob!: Phaser.GameObjects.Image;

  // Full-HD Post-Processing Overlay (Vignette, Atmospheric Bloom Wash & Hit Edge Pulse)
  private postVignette!: Phaser.GameObjects.Image;
  private postBloomWash!: Phaser.GameObjects.Image;
  private postHitVignette!: Phaser.GameObjects.Image;
  private hitPulseAlpha = 0;

  // Sleek Center Match Score Pill
  private matchPillRoot!: Phaser.GameObjects.Container;
  private matchPillText!: Phaser.GameObjects.Text;
  private lastMatchPillStr = '';

  // Modals & Clean Bottom Controls Guide Strip
  private controlsBarRoot!: Phaser.GameObjects.Container;
  private controlsBarText!: Phaser.GameObjects.Text;
  private lastControlsMode = '';
  private controlsBarAgeMs = 0;
  private pauseModal!: Phaser.GameObjects.Container;
  private pauseDim!: Phaser.GameObjects.Image;
  private summaryModal!: Phaser.GameObjects.Container;
  private layerStudioModal!: Phaser.GameObjects.Container;
  private layerStudioRefreshFn: (() => void) | null = null;

  constructor() {
    super('UIScene');
  }

  init(data: { battle: BattleScene }): void {
    this.battle = data.battle;
  }

  bindBattle(battle: BattleScene): void {
    this.detachBattleListeners();
    this.battle = battle;
    this.attachBattleListeners();
    if (this.pauseModal) this.pauseModal.setVisible(false);
    if (this.summaryModal) this.summaryModal.setVisible(false);
    if (this.layerStudioModal) this.layerStudioModal.setVisible(false);
    if (this.battle?.arena) {
      this.onRoundStarted({
        round: this.battle.roundNumber,
        arenaName: this.battle.arena.meta.name,
        arenaSub: this.battle.arena.meta.subtitle,
      });
    }
  }

  create(): void {
    this.input.addPointer(2);

    this.createPostProcessOverlays();
    this.createZeroGraphicsHudCards();
    this.createMatchScorePill();
    this.createDamageCauseHud();
    this.createTopRightControls();
    this.createBanners();
    this.createRadarIndicators();
    this.createTouchControls();
    this.createControlsGuideBar();
    this.createPauseModal();
    this.createLayerStudioModal();
    this.createSummaryModal();

    this.attachBattleListeners();
    this.layoutHud();

    this.scale.on('resize', this.layoutHud, this);
    this.events.once('shutdown', () => {
      this.scale.off('resize', this.layoutHud, this);
      this.detachBattleListeners();
    });

    if (this.battle?.arena) {
      this.onRoundStarted({
        round: this.battle.roundNumber,
        arenaName: this.battle.arena.meta.name,
        arenaSub: this.battle.arena.meta.subtitle,
      });
    }

    if (this.input.keyboard) {
      this.input.keyboard.on('keydown-ESC', () => {
        if (this.battle.matchEnded) return;
        const next = !this.battle.isPaused;
        this.battle.setPausedState(next);
        this.pauseModal.setVisible(next);
      });
      this.input.keyboard.on('keydown-F11', () => this.toggleFullscreen());
    }
  }

  private toggleFullscreen(): void {
    sound.unlock();
    sound.playClick();
    if (this.scale.isFullscreen) this.scale.stopFullscreen();
    else this.scale.startFullscreen();
  }

  private createPostProcessOverlays(): void {
    const vw = this.scale.width || 1280;
    const vh = this.scale.height || 720;

    this.postBloomWash = this.add
      .image(vw * 0.5, vh * 0.5, this.textures.exists('fx_post_bloom_wash') ? 'fx_post_bloom_wash' : 'ui_bar_dark')
      .setDisplaySize(vw, vh)
      .setAlpha(this.textures.exists('fx_post_bloom_wash') ? 0.7 : 0)
      .setDepth(2);

    this.postVignette = this.add
      .image(vw * 0.5, vh * 0.5, this.textures.exists('fx_post_vignette') ? 'fx_post_vignette' : 'ui_bar_dark')
      .setDisplaySize(vw, vh)
      .setAlpha(this.textures.exists('fx_post_vignette') ? 0.76 : 0)
      .setDepth(3);

    this.postHitVignette = this.add
      .image(vw * 0.5, vh * 0.5, this.textures.exists('fx_post_hit_vignette') ? 'fx_post_hit_vignette' : 'ui_bar_red')
      .setDisplaySize(vw, vh)
      .setAlpha(0)
      .setDepth(4);
  }

  private createMatchScorePill(): void {
    const vw = this.scale.width || 1280;
    this.matchPillRoot = this.add.container(vw * 0.5, 34).setDepth(22);
    const bg = uiPanel(this, 0, 0, 212, 34, 0x00f5d4, 'pill');
    this.matchPillText = this.add
      .text(0, 0, 'ROUND 1', {
        fontFamily: '"Trebuchet MS", "Segoe UI", sans-serif',
        fontSize: '12.5px',
        fontStyle: 'bold',
        color: '#f1f5f9',
        stroke: '#070914',
        strokeThickness: 3,
        resolution: 2,
      })
      .setOrigin(0.5);
    this.matchPillRoot.add([bg, this.matchPillText]);
  }

  private createZeroGraphicsHudCards(): void {
    this.cards = [];
    const initTex = getExactPanelTex(this, 250, 66, 0xff4757, 'hud');
    const slotTex = getExactPanelTex(this, 36, 36, 0x48dbfb, 'recessed');
    for (let i = 0; i < 4; i++) {
      const root = this.add.container(0, 12).setDepth(22);
      const border = this.add
        .image(0, 0, initTex)
        .setScale(HD_SCALE)
        .setOrigin(0, 0);
      const bg = this.add
        .image(3, 3, 'ui_bar_panel')
        .setDisplaySize(2, 2)
        .setAlpha(0)
        .setOrigin(0, 0);

      const defaultBodyKey = getColoredShapeTexture(
        this,
        'square',
        0xff4757,
        false,
        false
      );
      const defaultFaceKey = getFaceTexture(this, 'anime', 'idle');

      const portraitBg = this.add
        .image(8, 22, slotTex)
        .setScale(HD_SCALE)
        .setOrigin(0, 0);
      const portraitBody = this.add
        .image(26, 41, defaultBodyKey)
        .setScale(0.37 * HD_SCALE);
      const portraitFace = this.add
        .image(26, 40.5, defaultFaceKey)
        .setScale(0.34 * HD_SCALE);
      const defaultHatKey = getHatTexture(this, 'crown', 'square') || defaultFaceKey;
      const portraitHat = this.add
        .image(26, 29, defaultHatKey)
        .setOrigin(0.5, HAT_ORIGIN_Y)
        .setScale(0.35 * HD_SCALE)
        .setVisible(false);

      const hpBg = this.add
        .image(48, 24, 'ui_bar_dark')
        .setDisplaySize(150, 10)
        .setOrigin(0, 0);
      const hpLag = this.add
        .image(48, 24, 'ui_bar_white')
        .setDisplaySize(150, 10)
        .setOrigin(0, 0);
      const hpFill = this.add
        .image(48, 24, 'ui_bar_green')
        .setDisplaySize(150, 10)
        .setOrigin(0, 0);

      const stamFill = this.add
        .image(48, 37, 'ui_bar_gold')
        .setDisplaySize(150, 6)
        .setOrigin(0, 0);

      const manaFill = this.add
        .image(48, 46, 'ui_bar_sky')
        .setDisplaySize(150, 7)
        .setOrigin(0, 0);

      const defaultHandKey = getHandTexture(this, 'toon_glove');
      const wepSlotBg = this.add
        .image(202, 22, slotTex)
        .setScale(HD_SCALE)
        .setOrigin(0, 0);
      const wepIcon = this.add
        .image(220, 40, defaultHandKey)
        .setScale(HD_SCALE * 0.72)
        .setAngle(-18);

      const trophyIco = this.add
        .image(15, 12.5, 'ui_ico_trophy')
        .setScale(0.62 * HD_SCALE);

      const titleTxt = this.add.text(24, 5, '', {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#ffffff',
        resolution: 2,
      });

      const weaponTxt = this.add
        .text(230, 6, '', {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '10.5px',
          fontStyle: 'bold',
          color: '#ffd32a',
          resolution: 2,
        })
        .setOrigin(1, 0);

      root.add([
        border,
        bg,
        portraitBg,
        portraitBody,
        portraitFace,
        portraitHat,
        hpBg,
        hpLag,
        hpFill,
        stamFill,
        manaFill,
        wepSlotBg,
        wepIcon,
        trophyIco,
        titleTxt,
        weaponTxt,
      ]);
      this.cards.push({
        root,
        border,
        bg,
        portraitBg,
        portraitBody,
        portraitFace,
        portraitHat,
        hpBg,
        hpLag,
        hpFill,
        stamFill,
        manaFill,
        wepSlotBg,
        wepIcon,
        titleTxt,
        weaponTxt,
        lastTitle: '',
        lastTitleSize: 0,
        lastTitleBudget: 0,
        lastWeapon: '',
        lastWeaponKey: defaultHandKey,
        lastBodyKey: defaultBodyKey,
        lastFaceKey: defaultFaceKey,
        lastHatKey: '',
        lastHudShellKey: initTex,
      });
    }

    // Boss Raid HP Bar (QHD Armored Dreadnought Gauge!)
    this.bossBarRoot = this.add.container(640, 108).setDepth(22).setVisible(false);
    const bShell = uiPanel(this, 0, 0, 616, 28, 0xffbe0b, 'pill');
    const bBg = uiPanel(this, 0, 0, 602, 18, 0xa55eea, 'recessed');
    this.bossFill = this.add
      .image(-298, 0, 'ui_bar_violet')
      .setDisplaySize(596, 14)
      .setOrigin(0, 0.5);
    this.bossLabel = this.add
      .text(0, -22, 'EMPEROR OCTA — THE GEOMETRIC SUMMONER', {
        fontFamily: 'Impact, "Arial Black", "Trebuchet MS", sans-serif',
        fontSize: '16px',
        color: '#ffd32a',
        stroke: '#0b0e1c',
        strokeThickness: 5,
        resolution: 2,
      })
      .setOrigin(0.5);
    this.bossBarRoot.add([bShell, bBg, this.bossFill, this.bossLabel]);
  }

  private createTopRightControls(): void {
    this.topRightRoot = this.add.container(1200, 34).setDepth(32);

    // Unified Esports Utility Capsule wrapping FPS + BG FX + Fullscreen + Pause!
    const utilityCapsule = uiPanel(this, -112, 0, 280, 44, 0x48dbfb, 'pill');
    const fpsWell = uiPanel(this, -198, 0, 96, 30, 0x2ed573, 'recessed');

    // Live FPS Counter badge!
    this.fpsText = this.add
      .text(-198, 0, '90 FPS', {
        fontFamily: '"Trebuchet MS", monospace',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#2ed573',
        stroke: '#070914',
        strokeThickness: 3,
        resolution: 2,
      })
      .setOrigin(0.5);

    // Live BG Layers & Animated FX Studio Toggle Pill!
    const fxBg = uiButton(this, -114, 0, 60, 30, 0x00f5d4, 'pill');
    const fxLbl = this.add
      .text(-114, 0, 'BG FX', {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '10.5px',
        fontStyle: 'bold',
        color: '#74f2ff',
        resolution: 2,
      })
      .setOrigin(0.5);
    const fxHit = this.add
      .zone(-114, 0, 62, 34)
      .setInteractive({ useHandCursor: true });
    fxHit.on('pointerdown', () => {
      sound.playClick();
      this.toggleLayerStudio();
    });

    const fsBtn = this.add
      .image(-54, 0, 'ui_btn_fullscreen')
      .setScale(0.92 * HD_SCALE);
    const fsHit = this.add
      .zone(-54, 0, 46, 36)
      .setInteractive({ useHandCursor: true });
    fsHit.on('pointerdown', () => this.toggleFullscreen());

    const pBtn = this.add
      .image(0, 0, 'ui_btn_pause')
      .setScale(0.92 * HD_SCALE);
    const pHit = this.add
      .zone(0, 0, 46, 36)
      .setInteractive({ useHandCursor: true });
    pHit.on('pointerdown', () => {
      if (this.battle.matchEnded) return;
      sound.playClick();
      if (this.layerStudioModal?.visible) {
        this.layerStudioModal.setVisible(false);
      }
      const next = !this.battle.isPaused;
      this.battle.setPausedState(next);
      this.pauseModal.setVisible(next);
    });

    this.topRightRoot.add([
      utilityCapsule,
      fpsWell,
      this.fpsText,
      fxBg,
      fxLbl,
      fxHit,
      fsBtn,
      fsHit,
      pBtn,
      pHit,
    ]);
  }

  private createDamageCauseHud(): void {
    const vw = this.scale.width || 1280;
    const vh = this.scale.height || 720;

    // Pure BatchHandlerQuad hollow crimson border flash when P1 takes a hit (hidden when idle!)
    this.hurtEdgeFlash = this.add
      .container(0, 0)
      .setAlpha(0)
      .setVisible(false)
      .setDepth(24);
    const eTop = this.add.image(vw * 0.5, 5, 'ui_bar_red').setDisplaySize(vw, 10);
    const eBot = this.add.image(vw * 0.5, vh - 5, 'ui_bar_red').setDisplaySize(vw, 10);
    const eLeft = this.add.image(5, vh * 0.5, 'ui_bar_red').setDisplaySize(10, vh);
    const eRight = this.add.image(vw - 5, vh * 0.5, 'ui_bar_red').setDisplaySize(10, vh);
    this.hurtEdges = [eTop, eBot, eLeft, eRight];
    this.hurtEdgeFlash.add(this.hurtEdges);

    this.damageLogRoot = this.add
      .container(18, 92)
      .setDepth(29)
      .setVisible(false);

    this.damageLogBorder = this.add
      .image(0, 0, getExactPanelTex(this, 316, 86, 0xff4757, 'card'))
      .setOrigin(0, 0)
      .setScale(HD_SCALE);
    this.damageLogBg = this.add
      .image(0, 0, 'ui_bar_panel')
      .setOrigin(0, 0)
      .setDisplaySize(2, 2)
      .setAlpha(0);

    this.damageLogHeader = this.add.text(9, 5, 'HOW YOU LOST HP (RECENT HITS):', {
      fontFamily: '"Trebuchet MS", sans-serif',
      fontSize: '10px',
      fontStyle: 'bold',
      color: '#ff9ff3',
      resolution: 2,
    });

    this.damageLogRoot.add([
      this.damageLogBorder,
      this.damageLogBg,
      this.damageLogHeader,
    ]);
    this.damageLogRows = [];

    for (let i = 0; i < 3; i++) {
      const row = this.add.container(10, 26 + i * 19).setVisible(false);
      const icon = this.add
        .image(9, 6, 'ui_ico_hazard_tnt')
        .setScale(0.55 * HD_SCALE);
      const text = this.add.text(24, -1, '', {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: i === 0 ? '#ffffff' : '#ced6e0',
        resolution: 2,
      });
      row.add([icon, text]);
      this.damageLogRoot.add(row);
      this.damageLogRows.push({ row, icon, text });
    }
  }

  private createBanners(): void {
    this.bannerContainer = this.add
      .container(640, 114)
      .setDepth(40)
      .setVisible(false);
    this.bannerBg = uiPanel(this, 0, 0, 456, 54, 0xffbe0b, 'pill');

    this.bannerTitle = this.add
      .text(0, -7, '', {
        fontFamily: 'Impact, "Arial Black", "Trebuchet MS", sans-serif',
        fontSize: '21px',
        color: '#ffd32a',
        stroke: '#090b18',
        strokeThickness: 5,
        resolution: 2,
      })
      .setOrigin(0.5);

    this.bannerSub = this.add
      .text(0, 12, '', {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '10.5px',
        fontStyle: 'bold',
        color: '#70e1f5',
        align: 'center',
        lineSpacing: 1.5,
        resolution: 2,
      })
      .setOrigin(0.5);

    this.bannerContainer.add([this.bannerBg, this.bannerTitle, this.bannerSub]);

    this.eventBadge = this.add
      .container(640, 138)
      .setDepth(25)
      .setVisible(false);
    const eg = uiButton(this, 0, 0, 654, 40, 0xff4757, 'cta');

    this.eventText = this.add
      .text(0, -1, '', {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '13.5px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#070914',
        strokeThickness: 3.5,
        resolution: 2,
      })
      .setOrigin(0.5);
    this.eventBadge.add([eg, this.eventText]);
  }

  private createRadarIndicators(): void {
    this.radarPool = [];
    for (let i = 0; i < 6; i++) {
      const root = this.add.container(0, 0).setDepth(26).setVisible(false);
      const pillBg = uiPanel(this, 0, 10, 98, 44, 0x48dbfb, 'card');
      const arrow = this.add
        .image(0, 0, 'ui_radar_arrow')
        .setScale(0.88 * HD_SCALE);
      const label = this.add
        .text(0, 21, '', {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '10.5px',
          fontStyle: 'bold',
          color: '#ffffff',
          stroke: '#0b0e1c',
          strokeThickness: 3,
          resolution: 2,
        })
        .setOrigin(0.5);
      root.add([pillBg, arrow, label]);
      this.radarPool.push({ root, arrow, label, lastStr: '' });
    }

    this.blastWarnPool = [];
    for (let i = 0; i < 6; i++) {
      const root = this.add.container(0, 0).setDepth(27).setVisible(false);
      const arrow = this.add
        .image(0, 0, 'ui_radar_arrow')
        .setScale(1.05 * HD_SCALE)
        .setTint(0xff4757);
      const label = this.add
        .text(0, 20, 'BLAST ZONE', {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '10px',
          fontStyle: 'bold',
          color: '#ff6b7a',
          stroke: '#0b0e1c',
          strokeThickness: 3,
          resolution: 2,
        })
        .setOrigin(0.5);
      root.add([arrow, label]);
      this.blastWarnPool.push({ root, arrow, label, lastStr: '' });
    }
  }

  /**
   * Draw the KO-proximity telegraph for fighters who are **on screen**.
   *
   * Distance is solved by the pure `blastProximity` helper against the boundaries the
   * layout actually declares open, so a sealed wall never warns and a ceiling that
   * only kills on launch only warns while the fighter is airborne. Alpha ramps across
   * the final `BLAST_WARNING_DISTANCE_PX` and is multiplied by a slow pulse so the
   * warning reads as urgent without strobing.
   */
  private updateBlastProximityWarnings(
    cam: Phaser.Cameras.Scene2D.Camera,
    view: Phaser.Geom.Rectangle,
    vw: number,
    vh: number,
    dt: number
  ): void {
    const arena = this.battle?.arena;
    if (!arena || view.width <= 0 || this.blastWarnPool.length === 0) {
      for (const w of this.blastWarnPool) w.root.setVisible(false);
      return;
    }

    const spec = ARENA_LAYOUTS[arena.meta.id];
    const blast = spec?.blast;
    if (!blast || blast.mode !== 'open' || arena.enclosed) {
      for (const w of this.blastWarnPool) w.root.setVisible(false);
      return;
    }

    // fps-independent pulse; period ~1.1s.
    this.blastWarnPhase = (this.blastWarnPhase + dt * 0.0057) % (Math.PI * 2);
    const pulse = 0.72 + 0.28 * Math.sin(this.blastWarnPhase);

    let wIdx = 0;
    for (const f of this.battle.fighters) {
      if (!f.alive || f.isMinion || wIdx >= this.blastWarnPool.length) continue;

      const prox = blastProximity({
        x: f.x,
        y: f.y,
        enclosed: arena.enclosed,
        mode: blast.mode,
        bounds: arena.bounds,
        hazardY: arena.hazardY,
        top: blast.top,
        left: blast.left,
        right: blast.right,
        bottom: blast.bottom,
        topRequiresLaunch: blast.topRequiresLaunch,
        launched: isLaunchedUpward(f),
      });
      if (!prox.warn) continue;

      // Only for fighters the player can actually see — off-screen ones already get
      // the radar's own `DANGER!` label, and stacking both would double-warn.
      const sx = vw * 0.5 + (f.x - view.centerX) * cam.zoom;
      const sy = vh * 0.5 + (f.y - view.centerY) * cam.zoom;
      if (sx < -40 || sx > vw + 40 || sy < -40 || sy > vh + 40) continue;

      const w = this.blastWarnPool[wIdx++];
      const ang = blastEdgeAngleRad(prox.edge);
      // Sit the badge between the fighter and the edge it is about to leave.
      const off = 58 * cam.zoom;
      w.root.setPosition(
        Phaser.Math.Clamp(sx + Math.cos(ang) * off, 26, vw - 26),
        Phaser.Math.Clamp(sy + Math.sin(ang) * off, 26, vh - 26)
      );
      w.root.setRotation(ang + Math.PI / 2);
      w.arrow.setRotation(0);
      // Normalise the label so it stays upright while the chevron points at the edge.
      w.label.setRotation(-(ang + Math.PI / 2));
      const a = Phaser.Math.Clamp(prox.alpha * 2 * pulse, 0, 1);
      w.root.setAlpha(a).setVisible(true);
      w.arrow.setAlpha(a);
      w.label.setAlpha(Math.min(1, a * 1.25));

      const meters = Math.max(0, Math.round(prox.distancePx / 60));
      const str = f.isBoss ? `BOSS ${meters}m TO BLAST` : `${meters}m TO BLAST ZONE`;
      if (str !== w.lastStr) {
        w.lastStr = str;
        w.label.setText(str);
      }
    }

    for (let k = wIdx; k < this.blastWarnPool.length; k++) {
      this.blastWarnPool[k].root.setVisible(false);
    }
  }

  private createTouchControls(): void {
    this.leftTouchRoot = this.add.container(108, 610).setDepth(28);
    this.rightTouchRoot = this.add.container(1180, 610).setDepth(28);

    const maxR = 54;
    const ring = this.add
      .image(0, 0, 'ui_touch_circle')
      .setDisplaySize(maxR * 2, maxR * 2)
      .setTint(0x1b2448)
      .setAlpha(0.55);

    const upHint = this.add
      .text(0, -maxR - 12, 'JUMP', {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '10.5px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#090b18',
        strokeThickness: 3.5,
        resolution: 2,
      })
      .setOrigin(0.5)
      .setAlpha(0.85);

    const downHint = this.add
      .text(0, maxR + 12, 'SHIELD / SLAM', {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '10.5px',
        fontStyle: 'bold',
        color: '#70e1f5',
        stroke: '#090b18',
        strokeThickness: 3.5,
        resolution: 2,
      })
      .setOrigin(0.5)
      .setAlpha(0.9);

    this.stickKnob = this.add
      .image(0, 0, 'ui_touch_circle')
      .setDisplaySize(48, 48)
      .setAlpha(0.82);

    this.leftTouchRoot.add([ring, upHint, downHint, this.stickKnob]);

    this.leftTouchZone = this.add
      .zone(190, 580, 380, 280)
      .setDepth(29)
      .setInteractive();

    this.leftTouchZone.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (!this.leftTouchRoot.visible) return;
      sound.unlock();
      this.joyPointerId = p.id;
      this.updateStickFromPointer(p.x, p.y, maxR);
    });

    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (p.id === this.joyPointerId && p.isDown) {
        this.updateStickFromPointer(p.x, p.y, maxR);
      }
      if (p.id === this.aimPointerId && p.isDown) {
        this.updateAimStickFromPointer(p.x, p.y, 52);
      }
    });

    const releaseStick = (p: Phaser.Input.Pointer) => {
      if (p.id === this.joyPointerId) {
        this.joyPointerId = null;
        this.prevStickUp = false;
        this.stickKnob.setPosition(0, 0);
        if (this.battle?.inputMgr) {
          this.battle.inputMgr.touchState.stickX = 0;
          this.battle.inputMgr.touchState.stickY = 0;
        }
      }
      if (p.id === this.aimPointerId) {
        this.aimPointerId = null;
        this.aimKnob.setPosition(0, 16).setVisible(false);
        if (this.battle?.inputMgr) {
          if (this.aimDragDragged) {
            this.battle.inputMgr.touchState.attackJustPressed = true;
          }
          this.battle.inputMgr.touchState.attackDown = false;
          this.battle.inputMgr.touchState.aimStickX = 0;
          this.battle.inputMgr.touchState.aimStickY = 0;
        }
        this.aimDragDragged = false;
      }
    };
    this.input.on('pointerup', releaseStick);
    this.input.on('pointerupoutside', releaseStick);

    const makeActionCircle = (
      ox: number,
      oy: number,
      r: number,
      colorHex: number,
      label: string,
      iconKey: string,
      onDown: () => void,
      onUp?: () => void
    ) => {
      const c = this.add.container(ox, oy);
      const g = this.add
        .image(0, 0, 'ui_touch_circle')
        .setDisplaySize(r * 2, r * 2)
        .setTint(colorHex)
        .setAlpha(0.9);

      const ico = this.add
        .image(0, -r * 0.26, iconKey)
        .setScale((r > 40 ? 0.95 : r > 32 ? 0.8 : 0.68) * HD_SCALE);

      const t = this.add
        .text(0, r * 0.34, label, {
          fontFamily: 'Impact, "Arial Black", "Trebuchet MS", sans-serif',
          fontSize: r > 40 ? '16px' : r > 32 ? '12.5px' : '10.5px',
          color: '#ffffff',
          stroke: '#0d1020',
          strokeThickness: 3.5,
          resolution: 2,
        })
        .setOrigin(0.5);

      const hit = this.add.zone(0, 0, r * 2.2, r * 2.2).setInteractive();
      c.add([g, ico, t, hit]);

      hit.on('pointerdown', () => {
        sound.unlock();
        c.setScale(0.9);
        onDown();
      });
      hit.on('pointerup', () => {
        c.setScale(1);
        onUp?.();
      });
      hit.on('pointerout', () => {
        c.setScale(1);
        onUp?.();
      });
      return c;
    };

    const shootBtn = makeActionCircle(
      0,
      16,
      46,
      0xff4757,
      'SHOOT',
      'ui_ico_shoot',
      () => {},
      () => {}
    );
    const shootHit = shootBtn.list[
      shootBtn.list.length - 1
    ] as Phaser.GameObjects.Zone;
    shootHit.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (!this.battle?.inputMgr) return;
      this.aimPointerId = p.id;
      this.aimDragDragged = false;
      this.battle.inputMgr.touchState.attackDown = true;
      this.battle.inputMgr.touchState.attackJustPressed = true;
    });

    const aimHint = this.add
      .text(0, 72, 'DRAG 360° AIM', {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '9.5px',
        fontStyle: 'bold',
        color: '#ffd32a',
        stroke: '#090b18',
        strokeThickness: 3,
        resolution: 2,
      })
      .setOrigin(0.5)
      .setAlpha(0.88);

    this.aimKnob = this.add
      .image(0, 16, 'ui_touch_circle')
      .setDisplaySize(30, 30)
      .setTint(0xffd32a)
      .setAlpha(0.92)
      .setVisible(false);

    const dashBtn = makeActionCircle(
      -112,
      34,
      38,
      0x00d2d3,
      'DASH',
      'ui_ico_dash',
      () => {
        if (!this.battle?.inputMgr) return;
        this.battle.inputMgr.touchState.dashJustPressed = true;
      }
    );

    const throwBtn = makeActionCircle(
      14,
      -84,
      29,
      0xff9f43,
      'YEET',
      'ui_ico_yeet',
      () => {
        if (!this.battle?.inputMgr) return;
        this.battle.inputMgr.touchState.throwJustPressed = true;
      }
    );

    this.rightTouchRoot.add([shootBtn, aimHint, this.aimKnob, dashBtn, throwBtn]);
  }

  private updateAimStickFromPointer(px: number, py: number, maxR: number): void {
    const bx = this.rightTouchRoot.x;
    const by = this.rightTouchRoot.y + 16;
    const dx = px - bx;
    const dy = py - by;
    const dist = Math.hypot(dx, dy);
    if (dist < 10) return;
    this.aimDragDragged = true;
    const clamped = Math.min(dist, maxR);
    const angle = Math.atan2(dy, dx);
    this.aimKnob
      .setVisible(true)
      .setPosition(Math.cos(angle) * clamped, 16 + Math.sin(angle) * clamped);

    if (this.battle?.inputMgr) {
      this.battle.inputMgr.touchState.aimStickX = Math.cos(angle);
      this.battle.inputMgr.touchState.aimStickY = Math.sin(angle);
    }
  }

  private updateStickFromPointer(px: number, py: number, maxR: number): void {
    const bx = this.leftTouchRoot.x;
    const by = this.leftTouchRoot.y;
    const dx = px - bx;
    const dy = py - by;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, maxR);
    const angle = Math.atan2(dy, dx);

    const lx = Math.cos(angle) * clamped;
    const ly = Math.sin(angle) * clamped;
    this.stickKnob.setPosition(lx, ly);

    if (this.battle?.inputMgr) {
      const nx = lx / maxR;
      const ny = ly / maxR;
      this.battle.inputMgr.touchState.stickX = nx;
      this.battle.inputMgr.touchState.stickY = ny;

      const isUp = ny < -0.52;
      if (isUp && !this.prevStickUp) {
        this.battle.inputMgr.touchState.jumpTriggered = true;
      }
      this.prevStickUp = isUp;
    }
  }

  private createPauseModal(): void {
    this.pauseModal = this.add
      .container(640, 360)
      .setDepth(60)
      .setVisible(false);

    this.pauseDim = this.add
      .image(0, 0, 'ui_bar_dark')
      .setDisplaySize(2400, 1600)
      .setAlpha(0.76)
      .setInteractive();
    const box = uiPanel(this, 0, 0, 440, 424, 0xffbe0b, 'modal');

    const title = this.add
      .text(0, -152, 'GAME PAUSED', {
        fontFamily: 'Impact, "Arial Black", "Trebuchet MS", sans-serif',
        fontSize: '40px',
        color: '#ffd32a',
        stroke: '#0d1020',
        strokeThickness: 6,
        resolution: 2,
      })
      .setOrigin(0.5);

    this.pauseModal.add([this.pauseDim, box, title]);

    this.addModalButton(this.pauseModal, 0, -76, 'RESUME FIGHT', 0x2ed573, () => {
      this.pauseModal.setVisible(false);
      this.battle.setPausedState(false);
    });
    this.addModalButton(this.pauseModal, 0, -8, 'BG LAYERS & FX', 0xffbe0b, () => {
      this.pauseModal.setVisible(false);
      this.battle.setPausedState(false);
      this.toggleLayerStudio(true);
    });
    this.addModalButton(this.pauseModal, 0, 60, 'RESTART MATCH', 0x1e90ff, () => {
      this.pauseModal.setVisible(false);
      this.battle.restartMatch();
    });
    this.addModalButton(this.pauseModal, 0, 128, 'EXIT TO MENU', 0xff4757, () => {
      this.pauseModal.setVisible(false);
      this.battle.exitToMenu();
    });
  }

  public toggleLayerStudio(forceState?: boolean): void {
    if (!this.layerStudioModal) return;
    const next = forceState !== undefined ? forceState : !this.layerStudioModal.visible;
    this.layerStudioModal.setVisible(next);
    if (next) {
      this.bannerContainer?.setVisible(false);
      this.layerStudioRefreshFn?.();
    }
  }

  private createLayerStudioModal(): void {
    // Docked semi-translucent QHD Studio Panel so players watch LIVE animated layers behind/beside it!
    this.layerStudioModal = this.add
      .container(640, 360)
      .setDepth(58)
      .setVisible(false);

    const panelW = 668;
    const panelH = 456;
    const bg = uiPanel(this, 0, 0, panelW, panelH, 0x00f5d4, 'modal')
      .setAlpha(0.95)
      .setInteractive();

    const title = this.add
      .text(-panelW * 0.5 + 22, -panelH * 0.5 + 16, 'VECTOR+PIXEL LAYER & ANIMATED FX STUDIO', {
        fontFamily: 'Impact, "Arial Black", "Trebuchet MS", sans-serif',
        fontSize: '20px',
        color: '#74f2ff',
        stroke: '#070914',
        strokeThickness: 4,
        resolution: 2,
      })
      .setOrigin(0, 0);

    const sub = this.add
      .text(
        -panelW * 0.5 + 22,
        -panelH * 0.5 + 40,
        'Live per-layer visibility, animation speed, parallax depth & cause-and-effect FX controls',
        {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '11px',
          color: '#dfe4ea',
          resolution: 2,
        }
      )
      .setOrigin(0, 0);

    this.layerStudioModal.add([bg, title, sub]);

    const barKeyToHex = (barKey: string): number =>
      barKey === 'ui_bar_red'
        ? 0xff4757
        : barKey === 'ui_bar_green'
        ? 0x2ed573
        : barKey === 'ui_bar_gold'
        ? 0xffbe0b
        : barKey === 'ui_bar_violet'
        ? 0xa55eea
        : 0x00f5d4;

    const makeStudioBtn = (
      bx: number,
      by: number,
      bw: number,
      bh: number,
      barKey: string,
      initText: string,
      onClick: () => void
    ): Phaser.GameObjects.Text => {
      const bFill = uiButton(
        this,
        bx,
        by,
        bw,
        bh,
        barKeyToHex(barKey),
        barKey === 'ui_bar_red' ? 'cta' : 'pill'
      );
      const txt = this.add
        .text(bx, by, initText, {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '10.5px',
          fontStyle: 'bold',
          color: '#ffffff',
          resolution: 2,
        })
        .setOrigin(0.5);
      const hit = this.add.zone(bx, by, bw, bh).setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => {
        sound.playClick();
        onClick();
      });
      this.layerStudioModal.add([bFill, txt, hit]);
      return txt;
    };

    // Close button
    makeStudioBtn(panelW * 0.5 - 46, -panelH * 0.5 + 24, 68, 26, 'ui_bar_red', 'CLOSE [X]', () => {
      this.toggleLayerStudio(false);
    });

    // Global Stage Controls Row
    const gY = -panelH * 0.5 + 78;
    const animBtnTxt = makeStudioBtn(-246, gY, 114, 28, 'ui_bar_gold', 'ANIM: 1.0x', () => {
      const rig = this.battle?.arena?.parallaxRig;
      if (!rig) return;
      const c = rig.getControls();
      const steps = [0, 0.5, 1.0, 1.8, 2.5];
      const idx = steps.findIndex((v) => Math.abs(v - c.masterAnimSpeed) < 0.08);
      c.masterAnimSpeed = steps[(idx + 1) % steps.length];
      refreshLabels();
    });

    const parBtnTxt = makeStudioBtn(-124, gY, 114, 28, 'ui_bar_cyan', 'DEPTH: 100%', () => {
      const rig = this.battle?.arena?.parallaxRig;
      if (!rig) return;
      const c = rig.getControls();
      const steps = [0, 0.6, 1.0, 1.5];
      const idx = steps.findIndex((v) => Math.abs(v - c.masterParallaxDepth) < 0.08);
      c.masterParallaxDepth = steps[(idx + 1) % steps.length];
      refreshLabels();
    });

    const fxBtnTxt = makeStudioBtn(-2, gY, 114, 28, 'ui_bar_violet', 'FX: 100%', () => {
      const rig = this.battle?.arena?.parallaxRig;
      if (!rig) return;
      const c = rig.getControls();
      const steps = [0, 0.5, 1.0, 1.6];
      const idx = steps.findIndex((v) => Math.abs(v - c.fxIntensity) < 0.08);
      c.fxIntensity = steps[(idx + 1) % steps.length];
      refreshLabels();
    });

    const windBtnTxt = makeStudioBtn(120, gY, 114, 28, 'ui_bar_sky', 'WIND: CALM', () => {
      const rig = this.battle?.arena?.parallaxRig;
      if (!rig) return;
      const c = rig.getControls();
      const steps = [0, 0.75, -0.75];
      const idx = steps.findIndex((v) => Math.abs(v - c.windForce) < 0.08);
      c.windForce = steps[(idx + 1) % steps.length];
      refreshLabels();
    });

    const brightBtnTxt = makeStudioBtn(242, gY, 118, 28, 'ui_bar_green', 'BRIGHT: 100%', () => {
      const rig = this.battle?.arena?.parallaxRig;
      if (!rig) return;
      const c = rig.getControls();
      const steps = [0.75, 1.0, 1.3];
      const idx = steps.findIndex((v) => Math.abs(v - c.bgBrightness) < 0.08);
      c.bgBrightness = steps[(idx + 1) % steps.length];
      refreshLabels();
    });

    // Per-Layer ("Per-Image") 7-Row Controls Matrix!
    const rowUpdaters: Array<() => void> = [];
    STAGE_LAYER_ORDER.forEach((layerId: StageLayerId, idx: number) => {
      const ry = -panelH * 0.5 + 124 + idx * 39;
      const rowBg = uiPanel(this, 0, ry, panelW - 32, 34, 0x48dbfb, 'recessed');
      const lbl = this.add
        .text(-panelW * 0.5 + 28, ry, STAGE_LAYER_LABELS[layerId], {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '11.5px',
          fontStyle: 'bold',
          color: '#ffd32a',
          resolution: 2,
        })
        .setOrigin(0, 0.5);
      this.layerStudioModal.add([rowBg, lbl]);

      const visTxt = makeStudioBtn(14, ry, 74, 25, 'ui_bar_green', 'VIS: ON', () => {
        const rig = this.battle?.arena?.parallaxRig;
        if (!rig) return;
        const lc = rig.director.getLayerControl(layerId);
        rig.setLayerControl(layerId, { visible: !lc.visible });
        refreshLabels();
      });

      const opTxt = makeStudioBtn(98, ry, 84, 25, 'ui_bar_sky', 'OPAC: 100%', () => {
        const rig = this.battle?.arena?.parallaxRig;
        if (!rig) return;
        const lc = rig.director.getLayerControl(layerId);
        const steps = [1.0, 0.65, 0.3];
        const sIdx = steps.findIndex((v) => Math.abs(v - lc.opacity) < 0.08);
        rig.setLayerControl(layerId, { opacity: steps[(sIdx + 1) % steps.length] });
        refreshLabels();
      });

      const spdTxt = makeStudioBtn(188, ry, 84, 25, 'ui_bar_gold', 'SPD: 1.0x', () => {
        const rig = this.battle?.arena?.parallaxRig;
        if (!rig) return;
        const lc = rig.director.getLayerControl(layerId);
        const steps = [1.0, 2.0, 0.0];
        const sIdx = steps.findIndex((v) => Math.abs(v - lc.animSpeedMult) < 0.08);
        rig.setLayerControl(layerId, { animSpeedMult: steps[(sIdx + 1) % steps.length] });
        refreshLabels();
      });

      const parRowTxt = makeStudioBtn(272, ry, 76, 25, 'ui_bar_violet', 'PAR: 1.0x', () => {
        const rig = this.battle?.arena?.parallaxRig;
        if (!rig) return;
        const lc = rig.director.getLayerControl(layerId);
        const steps = [1.0, 1.5, 0.0];
        const sIdx = steps.findIndex((v) => Math.abs(v - lc.parallaxMult) < 0.08);
        rig.setLayerControl(layerId, { parallaxMult: steps[(sIdx + 1) % steps.length] });
        refreshLabels();
      });

      rowUpdaters.push(() => {
        const rig = this.battle?.arena?.parallaxRig;
        if (!rig) return;
        const lc = rig.director.getLayerControl(layerId);
        visTxt.setText(lc.visible ? 'VIS: ON' : 'VIS: OFF');
        visTxt.setColor(lc.visible ? '#2ed573' : '#ff6b81');
        opTxt.setText(`OPAC: ${Math.round(lc.opacity * 100)}%`);
        spdTxt.setText(`SPD: ${lc.animSpeedMult.toFixed(1)}x`);
        parRowTxt.setText(`PAR: ${lc.parallaxMult.toFixed(1)}x`);
      });
    });

    // Bottom Action Bar: Trigger Cause-&-Effect Surge Pulse + Solo L5 FX + Reset All!
    const botY = panelH * 0.5 - 24;
    makeStudioBtn(-196, botY, 198, 28, 'ui_bar_gold', 'TRIGGER SURGE PULSE!', () => {
      const rig = this.battle?.arena?.parallaxRig;
      if (!rig) return;
      rig.disturbAt(1300, 560, 18);
      rig.triggerCauseEffectSurge(1.2);
    });
    makeStudioBtn(8, botY, 178, 28, 'ui_bar_cyan', 'SHOW ALL LAYERS', () => {
      const rig = this.battle?.arena?.parallaxRig;
      if (!rig) return;
      for (const lid of STAGE_LAYER_ORDER) {
        rig.setLayerControl(lid, { visible: true });
      }
      refreshLabels();
    });
    makeStudioBtn(198, botY, 168, 28, 'ui_bar_red', 'RESET DEFAULTS', () => {
      const rig = this.battle?.arena?.parallaxRig;
      if (!rig) return;
      rig.resetControls();
      refreshLabels();
    });

    const refreshLabels = () => {
      const rig = this.battle?.arena?.parallaxRig;
      if (!rig) return;
      const c = rig.getControls();
      animBtnTxt.setText(`ANIM: ${c.masterAnimSpeed.toFixed(1)}x`);
      parBtnTxt.setText(`DEPTH: ${Math.round(c.masterParallaxDepth * 100)}%`);
      fxBtnTxt.setText(`FX: ${Math.round(c.fxIntensity * 100)}%`);
      windBtnTxt.setText(
        c.windForce > 0.1 ? 'WIND: EAST' : c.windForce < -0.1 ? 'WIND: WEST' : 'WIND: CALM'
      );
      brightBtnTxt.setText(`BRIGHT: ${Math.round(c.bgBrightness * 100)}%`);
      for (const fn of rowUpdaters) fn();
    };
    this.layerStudioRefreshFn = refreshLabels;
  }

  private createSummaryModal(): void {
    this.summaryModal = this.add
      .container(640, 360)
      .setDepth(65)
      .setVisible(false);
  }

  private layoutHud(): void {
    const vw = this.scale.width || 1280;
    const vh = this.scale.height || 720;
    const uiScale = Phaser.Math.Clamp(Math.min(vw / 1280, vh / 720), 0.85, 1.38);

    if (this.postVignette) this.postVignette.setPosition(vw * 0.5, vh * 0.5).setDisplaySize(vw, vh);
    if (this.postBloomWash) this.postBloomWash.setPosition(vw * 0.5, vh * 0.5).setDisplaySize(vw, vh);
    if (this.postHitVignette) this.postHitVignette.setPosition(vw * 0.5, vh * 0.5).setDisplaySize(vw, vh);

    const isBoss = this.battle?.matchConfig?.mode === 'boss_raid';
    this.topRightRoot.setPosition(vw - 38 * uiScale, 34 * uiScale).setScale(uiScale);
    if (this.matchPillRoot) {
      this.matchPillRoot.setPosition(vw * 0.5, 34 * uiScale).setScale(uiScale);
    }
    this.bossBarRoot.setPosition(vw * 0.5, 104 * uiScale).setScale(uiScale);
    // Honour the round-intro banner's docked state: a mid-round resize must not
    // snap a compacted banner back down over the spawn decks.
    this.bannerContainer
      .setPosition(
        vw * 0.5,
        (this.bannerDocked
          ? isBoss
            ? 74
            : 52
          : isBoss
          ? 156
          : 98) * uiScale
      )
      .setScale(this.bannerDocked ? 0.68 * uiScale : uiScale);
    this.eventBadge.setPosition(vw * 0.5, (isBoss ? 152 : 96) * uiScale).setScale(uiScale);
    if (this.damageLogRoot) {
      this.damageLogRoot.setPosition(18 * uiScale, 86 * uiScale).setScale(uiScale * 0.92);
    }
    if (this.hurtEdgeFlash && this.hurtEdges.length === 4) {
      this.hurtEdges[0].setPosition(vw * 0.5, 5).setDisplaySize(vw, 10);
      this.hurtEdges[1].setPosition(vw * 0.5, vh - 5).setDisplaySize(vw, 10);
      this.hurtEdges[2].setPosition(5, vh * 0.5).setDisplaySize(10, vh);
      this.hurtEdges[3].setPosition(vw - 5, vh * 0.5).setDisplaySize(10, vh);
    }

    this.leftTouchRoot.setPosition(104 * uiScale, vh - 114 * uiScale).setScale(uiScale);
    this.leftTouchZone.setPosition(190 * uiScale, vh - 140 * uiScale);
    this.rightTouchRoot.setPosition(vw - 88 * uiScale, vh - 112 * uiScale).setScale(uiScale);

    const modalScale = Phaser.Math.Clamp(
      Math.min(vw / 820, vh / 560),
      0.65,
      1.35
    );
    this.pauseModal.setPosition(vw * 0.5, vh * 0.5).setScale(modalScale);
    this.summaryModal.setPosition(vw * 0.5, vh * 0.5).setScale(modalScale);
    if (this.layerStudioModal) {
      this.layerStudioModal.setPosition(vw * 0.5, vh * 0.52).setScale(modalScale);
    }
    if (this.controlsBarRoot) {
      this.controlsBarRoot.setPosition(vw * 0.5, vh - 18 * uiScale).setScale(uiScale);
    }
  }

  private createControlsGuideBar(): void {
    const vw = this.scale.width || 1280;
    const vh = this.scale.height || 720;
    this.controlsBarRoot = this.add.container(vw * 0.5, vh - 18).setDepth(21);
    const bg = uiPanel(this, 0, 0, 816, 26, 0x48dbfb, 'pill');
    this.controlsBarText = this.add
      .text(0, 0, CONTROL_LEGENDS.p1Single, {
        fontFamily: '"Trebuchet MS", "Segoe UI", sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#e2e8f0',
        resolution: 2,
      })
      .setOrigin(0.5);
    this.controlsBarRoot.add([bg, this.controlsBarText]);
  }

  private attachBattleListeners(): void {
    if (!this.battle) return;
    this.battle.events.on('round-started', this.onRoundStarted, this);
    this.battle.events.on('physics-event', this.onPhysicsEvent, this);
    this.battle.events.on('match-finished', this.onMatchFinished, this);
    this.battle.events.on('player-damaged', this.onPlayerDamaged, this);
  }

  private detachBattleListeners(): void {
    if (!this.battle) return;
    this.battle.events.off('round-started', this.onRoundStarted, this);
    this.battle.events.off('physics-event', this.onPhysicsEvent, this);
    this.battle.events.off('match-finished', this.onMatchFinished, this);
    this.battle.events.off('player-damaged', this.onPlayerDamaged, this);
  }

  private onPlayerDamaged(ev: DamageCauseEvent): void {
    this.hitPulseAlpha = ev.isKo ? 0.85 : Math.min(0.65, 0.24 + ev.amount * 0.012);
    if (!this.damageLogRoot) return;
    const history = this.battle.recentPlayerDamage.slice(0, ev.isKo ? 2 : 1);
    if (history.length === 0) return;

    this.damageLogFadeTimerMs = ev.isKo ? 3800 : 1650;
    this.damageLogRoot.setVisible(true).setAlpha(0.92);
    this.damageLogHeader.setText(ev.isKo ? 'KO HIT:' : 'LAST HIT:');
    this.damageLogHeader.setColor(ev.isKo ? '#ff6b81' : '#ffd32a');
    const logH = 24 + history.length * 18;
    this.damageLogBorder.setDisplaySize(336, logH + 4);
    this.damageLogBg.setDisplaySize(332, logH);

    for (let i = 0; i < 3; i++) {
      const slot = this.damageLogRows[i];
      const item = history[i];
      if (!item) {
        slot.row.setVisible(false);
        continue;
      }
      slot.row.setVisible(true);
      const texKey = this.textures.exists(item.iconKey)
        ? item.iconKey
        : 'ui_ico_hazard_tnt';
      slot.icon.setTexture(texKey);
      const maxDim = Math.max(slot.icon.width, slot.icon.height, 1);
      slot.icon.setScale(Math.min(0.62 * HD_SCALE, 18 / maxDim));

      const byWho =
        item.attackerName && item.attackerName !== 'STAGE' && item.attackerName !== 'HAZARD'
          ? item.attackerName
          : null;
      const pTag =
        this.battle.matchConfig.humanCount >= 2
          ? `[P${item.victimSlot === 0 ? '1' : '2'}] `
          : '';
      // The HUD `LAST HIT` log is the one place that keeps FULL weapon
      // attribution. Rather than slicing it to 40 characters (which is what
      // pushed truncated names into the world popups' sibling slot), the line is
      // rendered whole and scaled down to fit the panel's pixel budget.
      const line = `${pTag}${formatLastHitLog({
        amount: item.amount,
        sourceLabel: item.sourceLabel,
        attackerName: byWho,
        isKo: item.isKo,
      })}`
        .replace(' • KO', ' [KO!]');
      slot.text.setText(line).setScale(1);
      const maxRowWidth = 292;
      if (slot.text.width > maxRowWidth) {
        slot.text.setScale(Math.max(0.74, maxRowWidth / slot.text.width));
      }
      slot.text.setColor(
        item.isKo ? '#ff4757' : i === 0 ? '#ffffff' : '#b8c4dc'
      );
    }

    if (this.hurtEdgeFlash) {
      this.tweens.killTweensOf(this.hurtEdgeFlash);
      this.hurtEdgeFlash
        .setVisible(true)
        .setAlpha(ev.amount >= 20 || ev.isKo ? 0.85 : 0.5);
      this.tweens.add({
        targets: this.hurtEdgeFlash,
        alpha: 0,
        duration: 280,
        ease: 'Quad.easeOut',
        onComplete: () => this.hurtEdgeFlash.setVisible(false),
      });
    }
  }

  private onRoundStarted(info: {
    round: number;
    arenaName: string;
    arenaSub: string;
    arenaId?: ArenaId;
  }): void {
    this.summaryModal.setVisible(false);
    this.eventBadge.setVisible(false);
    this.controlsBarAgeMs = 0;
    if (this.damageLogRoot) {
      this.damageLogRoot.setVisible(false);
      this.damageLogFadeTimerMs = 0;
    }

    const vw = this.scale.width || 1280;
    const vh = this.scale.height || 720;
    const uiScale = Phaser.Math.Clamp(Math.min(vw / 1280, vh / 720), 0.85, 1.38);
    const isBoss = this.battle.matchConfig.mode === 'boss_raid';

    this.bannerTitle.setText(
      isBoss ? 'BOSS RAID: CRUSH OCTA!' : `ROUND ${info.round} — FIGHT!`
    );

    // Word-wrap the arena lore instead of slicing it at 58 characters. The old
    // code produced dangling fragments like `Zero-gravity habit...`,
    // `Permanently sealed...` and `Molten magma bri...`.
    const subLines = formatRoundIntroSubtitle({
      arenaName: info.arenaName,
      arenaSub: info.arenaSub,
      maxCharsPerLine: 62,
      maxLines: 2,
    });
    // Pillar 7 — concise active-biome physics callout appended as its own line, so
    // the player learns the stage's interactive rules before the first exchange.
    const fxLine = formatBiomeFxCallout(
      biomeFxFlagsForArena(info.arenaId),
      62
    );
    const bannerLines = fxLine ? [...subLines, fxLine] : subLines;
    const lineCount = bannerLines.length;
    const twoLine = lineCount > 1;
    this.bannerSub.setText(toMultiline(bannerLines));

    // Grow the pill and re-anchor the copy so the wrapped lines fit cleanly inside
    // the badge rather than spilling past its bottom edge. A third line (lore plus
    // the biome callout) needs more height than two.
    const pillH = lineCount >= 3 ? 92 : twoLine ? 76 : 54;
    this.bannerBg.setDisplaySize(twoLine ? 512 : 456, pillH);
    this.bannerTitle.setY(lineCount >= 3 ? -30 : twoLine ? -20 : -7);
    this.bannerSub
      .setOrigin(0.5, twoLine ? 0 : 0.5)
      .setY(lineCount >= 3 ? -14 : twoLine ? -4 : 12);

    // Stage 1: full-size intro position (upper third, clear of the centre decks).
    const introY = (isBoss ? 158 : 104) * uiScale;
    // Stage 2: compact "docked" band near the very top of the screen, so the
    // centre platforms are unobstructed for the whole spawn read.
    const dockedY = (isBoss ? 74 : 52) * uiScale;
    const dockedScale = 0.68 * uiScale;

    this.bannerDocked = false;
    this.bannerContainer.setPosition(vw * 0.5, introY);
    this.bannerContainer.setVisible(
      !this.layerStudioModal?.visible && !this.pauseModal?.visible
    );
    this.bannerContainer.setScale(0.45 * uiScale).setAlpha(1);

    this.tweens.killTweensOf(this.bannerContainer);
    this.tweens.add({
      targets: this.bannerContainer,
      scaleX: uiScale,
      scaleY: uiScale,
      duration: 180,
      ease: 'Back.easeOut',
      onComplete: () => {
        // Pillar 7 — the whole intro now resolves in 1.34s
        // (180 grow + 420 hold + 240 dock + 260 hold + 240 fade), inside the 1.4s
        // budget. It never gated input: the banner is a UIScene overlay and the
        // match was already live underneath it, so tightening this is purely about
        // how long the centre of the screen stays decorated.
        this.tweens.add({
          targets: this.bannerContainer,
          y: dockedY,
          scaleX: dockedScale,
          scaleY: dockedScale,
          delay: 420,
          duration: 240,
          ease: 'Cubic.easeInOut',
          onStart: () => {
            this.bannerDocked = true;
          },
          onComplete: () => {
            this.tweens.add({
              targets: this.bannerContainer,
              alpha: 0,
              delay: 260,
              duration: 240,
              ease: 'Quad.easeOut',
              onComplete: () => {
                this.bannerContainer.setVisible(false);
                this.bannerDocked = false;
              },
            });
          },
        });
      },
    });
  }

  private onPhysicsEvent(ev: PhysicsEventMeta | null): void {
    if (!ev) {
      this.eventBadge.setVisible(false);
      return;
    }
    this.eventText.setText(`EVENT: ${ev.title} — ${ev.subtitle}`);
    this.eventBadge.setVisible(true);
    this.eventBadge.setScale(0.3);
    this.tweens.add({
      targets: this.eventBadge,
      scaleX: 1,
      scaleY: 1,
      duration: 260,
      ease: 'Back.easeOut',
    });
  }

  private onMatchFinished(summary: MatchSummaryData): void {
    this.bannerContainer.setVisible(false);
    this.eventBadge.setVisible(false);
    this.buildSummaryContent(summary);
    this.summaryModal.setVisible(true);
    this.summaryModal.setAlpha(0);
    this.tweens.add({
      targets: this.summaryModal,
      alpha: 1,
      duration: 280,
      ease: 'Cubic.easeOut',
    });
  }

  private buildSummaryContent(summary: MatchSummaryData): void {
    this.summaryModal.removeAll(true);

    const dim = this.add
      .image(0, 0, 'ui_bar_dark')
      .setDisplaySize(2600, 1800)
      .setAlpha(0.82)
      .setInteractive();
    const box = uiPanel(this, 0, 0, 712, 498, 0xffd32a, 'modal');

    const header = this.add
      .text(0, -190, summary.winnerTitle, {
        fontFamily: 'Impact, "Arial Black", "Trebuchet MS", sans-serif',
        fontSize: '42px',
        color: summary.winnerColorCss,
        stroke: '#0d1021',
        strokeThickness: 8,
        resolution: 2,
      })
      .setOrigin(0.5);

    const coinReward = this.add
      .text(0, -142, `+${summary.coinsEarned} GOLD COINS EARNED!`, {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '19px',
        fontStyle: 'bold',
        color: '#ffd32a',
        resolution: 2,
      })
      .setOrigin(0.5);

    this.summaryModal.add([dim, box, header, coinReward]);

    summary.awards.forEach((aw, i) => {
      const ax = -215 + i * 215;
      const ay = -52;
      const card = uiPanel(this, ax, ay, 198, 100, 0x48dbfb, 'card');

      const t1 = this.add
        .text(ax, ay - 25, aw.title, {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '12px',
          fontStyle: 'bold',
          color: '#ffd32a',
          resolution: 2,
        })
        .setOrigin(0.5);
      const t2 = this.add
        .text(ax, ay + 2, aw.holder, {
          fontFamily: 'Impact, "Arial Black", sans-serif',
          fontSize: '22px',
          color: '#ffffff',
          resolution: 2,
        })
        .setOrigin(0.5);
      const t3 = this.add
        .text(ax, ay + 28, aw.detail, {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '12px',
          color: '#70e1f5',
          resolution: 2,
        })
        .setOrigin(0.5);

      this.summaryModal.add([card, t1, t2, t3]);
    });

    const entries = summary.standings.map((s) =>
      summary.isBossRaid
        ? `${s.name}: ${s.kos} KOs (${Math.round(s.damageDealt)} DMG)`
        : `${s.name}: ${s.roundWins} Wins • ${s.kos} KOs`
    );
    const scoreLine =
      entries.length <= 2
        ? entries.join('   |   ')
        : `${entries.slice(0, 2).join('   |   ')}\n${entries.slice(2).join('   |   ')}`;

    const scoreTxt = this.add
      .text(0, 56, scoreLine, {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '13.5px',
        fontStyle: 'bold',
        color: '#dfe4ea',
        align: 'center',
        lineSpacing: 5,
      })
      .setOrigin(0.5);
    this.summaryModal.add(scoreTxt);

    if (summary.lastPlayerKoCause) {
      const koCauseTxt = this.add
        .text(0, 102, summary.lastPlayerKoCause, {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '12.5px',
          fontStyle: 'bold',
          color: '#ff6b81',
          align: 'center',
        })
        .setOrigin(0.5);
      this.summaryModal.add(koCauseTxt);
    }

    this.addModalButton(
      this.summaryModal,
      -185,
      165,
      'PLAY AGAIN!',
      0x2ed573,
      () => {
        this.summaryModal.setVisible(false);
        this.battle.restartMatch();
      }
    );

    this.addModalButton(
      this.summaryModal,
      185,
      165,
      'MAIN MENU',
      0xff4757,
      () => {
        this.summaryModal.setVisible(false);
        this.battle.exitToMenu();
      }
    );
  }

  private addModalButton(
    parent: Phaser.GameObjects.Container,
    x: number,
    y: number,
    label: string,
    colorHex: number,
    onClick: () => void
  ): void {
    const btn = this.add.container(x, y);
    const g = uiButton(this, 0, 0, 286, 54, colorHex, 'cta');

    const t = this.add
      .text(0, -1, label, {
        fontFamily: 'Impact, "Arial Black", "Trebuchet MS", sans-serif',
        fontSize: '23px',
        color: '#ffffff',
        stroke: '#070914',
        strokeThickness: 5,
        resolution: 2,
      })
      .setOrigin(0.5);

    const hit = this.add
      .zone(0, 0, 286, 54)
      .setInteractive({ useHandCursor: true });
    btn.add([g, t, hit]);
    parent.add(btn);

    hit.on('pointerdown', () => {
      sound.playClick();
      onClick();
    });
  }

  update(_time: number, dt: number): void {
    if (!this.battle || !this.battle.fighters) return;

    const vw = this.scale.width || 1280;
    const vh = this.scale.height || 720;
    const uiScale = Phaser.Math.Clamp(Math.min(vw / 1280, vh / 720), 0.85, 1.38);

    // Update dynamic Post-Processing hit/danger vignette smoothly
    if (this.postHitVignette) {
      if (this.hitPulseAlpha > 0.005) {
        this.hitPulseAlpha = Math.max(0, this.hitPulseAlpha - dt * 0.0018);
      } else {
        this.hitPulseAlpha = 0;
      }
      const p1Human = this.battle.fighters[0];
      const lowHpPulse =
        p1Human && p1Human.alive && p1Human.hp / p1Human.maxHp < 0.28
          ? 0.16 + Math.sin(_time * 0.008) * 0.08
          : 0;
      const targetHitAlpha = Math.max(this.hitPulseAlpha, lowHpPulse);
      this.postHitVignette.setAlpha(targetHitAlpha);
    }

    // Rolling-average FPS + 90Hz Sim badge updated every 400ms!
    const instantFps = this.game.loop.actualFps || 90;
    this.rollingFps =
      this.rollingFps <= 0
        ? instantFps
        : this.rollingFps * 0.85 + instantFps * 0.15;
    this.fpsSampleMs += dt;
    if (this.fpsSampleMs >= 400) {
      this.fpsSampleMs = 0;
      const fps = Math.round(this.rollingFps);
      this.fpsText.setText(`${fps} FPS • 90Hz`);
      this.fpsText.setColor(
        fps >= 85 ? '#2ed573' : fps >= 56 ? '#74f2ff' : '#ffd32a'
      );
    }

    const showTouch =
      InputManager.shouldShowTouchControls() && !this.battle.matchEnded;
    this.leftTouchRoot.setVisible(showTouch);
    this.rightTouchRoot.setVisible(showTouch);
    if (this.controlsBarRoot) {
      const showGuide =
        !showTouch &&
        !this.battle.matchEnded &&
        !this.battle.isPaused &&
        !this.layerStudioModal?.visible;
      this.controlsBarRoot.setVisible(showGuide);
      if (showGuide) {
        this.controlsBarAgeMs += dt;
        const fadeAlpha =
          this.controlsBarAgeMs < 5500
            ? 1
            : Math.max(0.42, 1 - (this.controlsBarAgeMs - 5500) * 0.00025);
        this.controlsBarRoot
          .setPosition(vw * 0.5, vh - 18 * uiScale)
          .setScale(uiScale)
          .setAlpha(fadeAlpha);
        const hc = this.battle.matchConfig.humanCount;
        const dualKb = multiKeyboard.hasMultipleKeyboards();
        const p2Lay =
          hc === 2 && !dualKb
            ? (this.battle.inputMgr ? '2p_split' : '2p_split')
            : '';
        const modeKey =
          hc >= 3 ? '4p' : hc === 2 ? (dualKb ? '2p_dualkb' : p2Lay) : '1p';
        if (this.lastControlsMode !== modeKey) {
          this.lastControlsMode = modeKey;
          this.controlsBarText.setText(
            modeKey === '4p'
              ? CONTROL_LEGENDS.multiplayerPads
              : modeKey === '2p_dualkb'
              ? CONTROL_LEGENDS.dualKeyboard
              : modeKey === '2p_split'
              ? CONTROL_LEGENDS.p2SplitKeyboard
              : CONTROL_LEGENDS.p1Single
          );
        }
      }
    }

    // 1. Zero-GC Fighter Scan + Sleek Split-Corner Esports HUD Layout!
    let count = 0;
    let f0 = null as typeof this.battle.fighters[0] | null;
    let f1 = null as typeof this.battle.fighters[0] | null;
    let f2 = null as typeof this.battle.fighters[0] | null;
    let f3 = null as typeof this.battle.fighters[0] | null;
    let bossFighter = null as typeof this.battle.fighters[0] | null;

    for (let i = 0; i < this.battle.fighters.length; i++) {
      const cand = this.battle.fighters[i];
      if (cand.isBoss) {
        if (cand.alive) bossFighter = cand;
        continue;
      }
      if (cand.isMinion) continue;
      if (count === 0) f0 = cand;
      else if (count === 1) f1 = cand;
      else if (count === 2) f2 = cand;
      else if (count === 3) f3 = cand;
      count++;
    }

    // Update Center Match Score Pill cleanly (dirty-checked!)
    if (this.matchPillRoot) {
      if (count <= 2) {
        this.matchPillRoot.setVisible(true).setPosition(vw * 0.5, 34 * uiScale).setScale(uiScale);
        const pillStr =
          this.battle.matchConfig.mode === 'boss_raid'
            ? `BOSS RAID • R${this.battle.roundNumber}`
            : f0 && f1
            ? `R${this.battle.roundNumber}  •  ${f0.stats.roundWins} — ${f1.stats.roundWins}`
            : `ROUND ${this.battle.roundNumber}`;
        if (pillStr !== this.lastMatchPillStr) {
          this.lastMatchPillStr = pillStr;
          this.matchPillText.setText(pillStr);
        }
      } else {
        this.matchPillRoot.setVisible(false);
      }
    }

    const rightControlsReserve = 314 * uiScale;
    const cardW =
      count <= 2
        ? 250
        : Phaser.Math.Clamp(
            Math.floor(((vw - rightControlsReserve - 36) / uiScale - (count - 1) * 12) / Math.max(1, count)),
            168,
            242
          );
    const scaledCardW = cardW * uiScale;

    for (let i = 0; i < 4; i++) {
      const f = i === 0 ? f0 : i === 1 ? f1 : i === 2 ? f2 : f3;
      const card = this.cards[i];
      if (!f) {
        card.root.setVisible(false);
        continue;
      }
      card.root.setVisible(true);

      let x: number;
      if (count === 2) {
        // Esports Split-Corner Layout: P1 at Top-Left, Rival at Top-Right with clean 25px gap before Utility Capsule!
        x = i === 0 ? 18 * uiScale : vw - rightControlsReserve - scaledCardW;
      } else if (count === 1) {
        x = 18 * uiScale;
      } else {
        const gap = 12 * uiScale;
        x = 16 * uiScale + i * (scaledCardW + gap);
      }
      const barW = Math.max(78, cardW - 96);
      const hudTrimHex =
        f.loadout.colorHex === 0x22283e
          ? f.loadout.accentColorHex ?? 0x74f2ff
          : f.loadout.colorHex;
      // The HUD cards are static between resizes, so snapping their root to whole
      // pixels puts every child Text on a pixel boundary instead of letting the
      // fractional `uiScale` bilinear-filter it. No jitter: these roots never
      // animate, they only move when the viewport is resized.
      card.root
        .setPosition(roundStaticBlit(x), roundStaticBlit(12 * uiScale))
        .setScale(uiScale);
      const desiredShellKey = `uif_panel_hud_${cardW}x66_${hudTrimHex.toString(16)}`;
      if (card.lastHudShellKey !== desiredShellKey) {
        card.lastHudShellKey = desiredShellKey;
        card.border
          .setTexture(getExactPanelTex(this, cardW, 66, hudTrimHex, 'hud'))
          .setScale(HD_SCALE);
      }
      card.border.setAlpha(f.alive ? 1 : 0.38);
      card.portraitBg.setAlpha(f.alive ? 0.96 : 0.4);
      card.hpBg.setDisplaySize(barW, 10);
      card.wepSlotBg.setPosition(cardW - 44, 22);
      card.wepIcon.setPosition(cardW - 26, 40);
      card.weaponTxt.setX(cardW - 10);

      const bodyKey = getColoredShapeTexture(
        this,
        f.loadout.shape,
        f.loadout.colorHex,
        false,
        false,
        f.loadout.skin,
        f.loadout.accentColorHex
      );
      if (bodyKey !== card.lastBodyKey) {
        card.lastBodyKey = bodyKey;
        card.portraitBody.setTexture(bodyKey);
      }
      const faceExpr = !f.alive
        ? 'dizzy'
        : f.stunMs > 120
        ? 'hurt'
        : f.overdriveMs > 0
        ? 'fierce'
        : 'idle';
      const faceKey = getFaceTexture(this, f.loadout.eyeStyle, faceExpr);
      if (faceKey !== card.lastFaceKey) {
        card.lastFaceKey = faceKey;
        card.portraitFace.setTexture(faceKey);
      }
      const fit = SHAPE_HEAD_FIT[f.loadout.shape] ?? SHAPE_HEAD_FIT.square;
      const pScale = 0.36;
      const pBaseX = 25;
      const pBaseY = f.loadout.hat !== 'none' ? 42.5 : 39.5;
      card.portraitBody
        .setPosition(pBaseX, pBaseY)
        .setScale(pScale * HD_SCALE)
        .setAlpha(f.alive ? 1 : 0.4);
      card.portraitFace
        .setPosition(pBaseX + fit.faceX * pScale, pBaseY + fit.faceY * pScale)
        .setScale(pScale * fit.faceScale * HD_SCALE)
        .setAlpha(f.alive ? 1 : 0.4);

      const hatKey = getHatTexture(this, f.loadout.hat, f.loadout.shape) ?? '';
      if (hatKey !== card.lastHatKey) {
        card.lastHatKey = hatKey;
        if (hatKey) card.portraitHat.setTexture(hatKey);
      }
      if (hatKey) {
        card.portraitHat
          .setVisible(true)
          .setPosition(
            pBaseX + fit.crownX * pScale,
            pBaseY + fit.crownY * pScale
          )
          .setScale(
            pScale * fit.crownScaleX * HD_SCALE,
            pScale * fit.crownScaleY * HD_SCALE
          )
          .setRotation(fit.crownTilt)
          .setAlpha(f.alive ? 1 : 0.4);
      } else {
        card.portraitHat.setVisible(false);
      }

      const hpRatio = Phaser.Math.Clamp(f.hp / f.maxHp, 0, 1);
      const lagRatio = Phaser.Math.Clamp(f.displayHp / f.maxHp, 0, 1);
      const showAegisBar =
        f.shieldActive || f.shieldHp < f.maxShieldHp - 1 || f.shieldBrokenCooldownMs > 0;
      const stamOrAegisRatio = showAegisBar
        ? Phaser.Math.Clamp(f.shieldHp / f.maxShieldHp, 0, 1)
        : Phaser.Math.Clamp(f.stamina / f.maxStamina, 0, 1);

      card.hpLag.setDisplaySize(Math.max(0.5, barW * lagRatio), 9);
      card.hpFill
        .setTexture(hpRatio > 0.35 ? 'ui_bar_green' : 'ui_bar_red')
        .setDisplaySize(Math.max(0.5, barW * hpRatio), 9);
      card.stamFill
        .setTint(
          f.shieldBrokenCooldownMs > 0
            ? 0xff4757
            : f.shieldActive
            ? 0x74f2ff
            : 0xffffff
        )
        .setDisplaySize(Math.max(0.5, barW * stamOrAegisRatio), 6);

      const nextWeaponKey = f.weaponId
        ? `weapon_${f.weaponId}`
        : getHandTexture(this, f.loadout.handStyle);
      if (nextWeaponKey !== card.lastWeaponKey) {
        card.lastWeaponKey = nextWeaponKey;
        card.wepIcon.setTexture(nextWeaponKey);
        const rawMax = Math.max(card.wepIcon.width, card.wepIcon.height, 1);
        const fitScale = Math.min(HD_SCALE * 0.9, 28 / rawMax);
        card.wepIcon.setScale(fitScale * 1.25);
        this.tweens.add({
          targets: card.wepIcon,
          scaleX: fitScale,
          scaleY: fitScale,
          duration: 160,
          ease: 'Back.easeOut',
        });
      }

      if (f.weaponId) {
        const wSpec = WEAPONS[f.weaponId];
        const cRatio = Phaser.Math.Clamp(
          f.weaponCharge / f.maxWeaponCharge,
          0,
          1
        );
        card.manaFill
          .setVisible(true)
          .setTint(wSpec.color)
          .setDisplaySize(Math.max(0.5, barW * cRatio), 7);
      } else {
        card.manaFill.setVisible(false);
      }

      // Weapon label first: the title auto-fit below needs its measured width to
      // know how much horizontal room is actually left beside it.
      card.weaponTxt.setX(cardW - 10);
      const pct5 = f.weaponId
        ? Math.round((f.weaponCharge / f.maxWeaponCharge) * 20) * 5
        : 0;
      const nextWep = f.weaponId
        ? `${WEAPONS[f.weaponId].barLabel}:${pct5}%`
        : 'FISTS';
      if (nextWep !== card.lastWeapon) {
        card.lastWeapon = nextWep;
        card.weaponTxt.setText(nextWep);
      }

      const winStr =
        this.battle.matchConfig.mode === 'boss_raid'
          ? ''
          : ` ${f.stats.roundWins}/${this.battle.matchConfig.roundsToWin}`;
      // Never abbreviate a fighter's name. In FFA / raid the cards narrow to
      // 168px and the old rule chopped anything over 8 chars to 7 + ".", so
      // `SIR ANVIL` rendered as `SIR ANV.` — the same identity truncation the
      // offscreen radar had. Shrink the type to fit instead of cutting the copy.
      const nextTitle = `${f.name}${winStr} • ${Math.ceil(f.hp)}HP`;
      const baseSize = count >= 4 ? 10.5 : 12;
      // titleTxt starts at x=24; leave an 8px gap before the right-aligned
      // weapon label, which ends 10px inside the card's right edge.
      const titleBudget = Math.max(
        36,
        cardW - 24 - 8 - card.weaponTxt.width - 10
      );
      if (
        nextTitle !== card.lastTitle ||
        Math.abs(titleBudget - card.lastTitleBudget) > 0.5 ||
        card.lastTitleSize === 0
      ) {
        card.lastTitle = nextTitle;
        card.lastTitleBudget = titleBudget;
        card.titleTxt.setFontSize(baseSize);
        card.titleTxt.setText(nextTitle);
        const w = card.titleTxt.width;
        const fit =
          w > titleBudget
            ? Math.max(7.5, baseSize * (titleBudget / w))
            : baseSize;
        card.lastTitleSize = fit;
        card.titleTxt.setFontSize(fit);
      }
    }

    // 2. Boss HP Bar (zero-allocation cached bossFighter!)
    if (bossFighter) {
      this.bossBarRoot.setVisible(true);
      const bRatio = Phaser.Math.Clamp(bossFighter.hp / bossFighter.maxHp, 0, 1);
      this.bossFill.setDisplaySize(Math.max(1, 596 * bRatio), 14);
    } else {
      this.bossBarRoot.setVisible(false);
    }

    // 3. Off-Screen Scrolling Radar Arrows (points to off-screen enemies & Boss!)
    const cam = this.battle.cameras.main;
    // Pillar 2 — read the **unshaken** logic view. `cam.worldView` now includes the
    // trauma offset, and a ±26px jitter is enough to flip an edge fighter to
    // "off screen" and pop a phantom radar arrow in the middle of an explosion.
    const view = this.battle?.cameraLogicView ?? cam.worldView;
    const p1 = this.battle.fighters[0];
    let rIdx = 0;

    if (p1 && view.width > 0) {
      const padX = 54;
      const padTop = 118;
      const padBot = showTouch ? 235 : 64;

      for (const f of this.battle.fighters) {
        if (!f.alive || f.isMinion || f.slot === p1.slot) continue;
        if (rIdx >= this.radarPool.length) break;

        // Visibility is decided in world space against the opponent's ACTUAL body
        // radius (scaled for giant-overdrive / minion sizing), not against a flat
        // 25px margin around their centre point. That margin made the badge render
        // on top of opponents who were still plainly visible — and because it was
        // measured in world units while the badge is placed in screen units, the
        // two disagreed whenever `cam.zoom != 1`.
        //
        // `computeOffscreenIndicator` guarantees: `onScreen === true` ⇒ never draw.
        const bodyRadius =
          (f.spec?.radius ?? 32) *
          (f.isMinion ? 0.78 : 1) *
          (f.isBoss ? 1.7 : 1) *
          (f.scaleMultiplier || 1);
        const solved = computeOffscreenIndicator({
          targetX: f.x,
          targetY: f.y,
          targetRadiusWorld: bodyRadius,
          view: { x: view.x, y: view.y, width: view.width, height: view.height },
          zoom: cam.zoom,
          screenWidth: vw,
          screenHeight: vh,
          safeRect: {
            padLeft: padX,
            padRight: padX,
            padTop,
            padBottom: padBot,
          },
          // Small world slack so the badge does not flicker on/off while an
          // opponent straddles the viewport boundary.
          edgeSlackWorld: 8,
        });
        if (solved.onScreen) continue;

        const indicator = this.radarPool[rIdx++];
        indicator.root.setVisible(true);

        const ang = solved.angleRad;
        const sx = solved.screenX;
        let sy = solved.screenY;

        // De-overlap radar badges on the same screen edge so text never collides!
        for (let prev = 0; prev < rIdx - 1; prev++) {
          const pRoot = this.radarPool[prev].root;
          if (Math.abs(pRoot.x - sx) < 60 && Math.abs(pRoot.y - sy) < 38) {
            sy = Phaser.Math.Clamp(pRoot.y + 40, padTop, vh - padBot);
          }
        }

        indicator.root.setPosition(sx, sy);
        indicator.arrow.setRotation(ang).setTint(f.loadout.colorHex);

        const distMeters = formatRadarDistanceMeters(
          Math.hypot(f.x - p1.x, f.y - p1.y),
          60
        );
        const bnd = this.battle.arena?.bounds;
        const hazY = this.battle.arena?.hazardY ?? (bnd ? bnd.maxY : 920);
        const nearBlastzone = Boolean(
          bnd &&
            (f.x - bnd.minX < 130 ||
              bnd.maxX - f.x < 130 ||
              hazY - f.y < 120)
        );
        const rStr = nearBlastzone
          ? `DANGER! ${f.isBoss ? 'BOSS' : f.name}`
          : `${f.isBoss ? 'BOSS' : f.name} ${distMeters}m`;
        if (rStr !== indicator.lastStr) {
          indicator.lastStr = rStr;
          indicator.label.setText(rStr);
        }
        indicator.label.setColor(nearBlastzone ? '#ff4757' : '#ffffff');
      }
    }

    for (let k = rIdx; k < this.radarPool.length; k++) {
      this.radarPool[k].root.setVisible(false);
    }

    // 3b. On-screen blast-zone proximity telegraph (pillar 7).
    this.updateBlastProximityWarnings(cam, view, vw, vh, dt);

    // Auto-fade top-left "HOW YOU LOST HP" box to 25% translucent alpha if any fighter enters top-left quadrant (#118)!
    if (this.damageLogRoot && this.damageLogRoot.visible && view.width > 0) {
      let fighterInTopLeft = false;
      for (const f of this.battle.fighters) {
        if (!f.alive || f.isMinion) continue;
        const fsx = vw * 0.5 + (f.x - view.centerX) * cam.zoom;
        const fsy = vh * 0.5 + (f.y - view.centerY) * cam.zoom;
        if (fsx < 360 && fsy < 210) {
          fighterInTopLeft = true;
          break;
        }
      }
      if (this.damageLogFadeTimerMs > 0) {
        this.damageLogFadeTimerMs = Math.max(0, this.damageLogFadeTimerMs - dt);
        const baseAlpha =
          this.damageLogFadeTimerMs < 900
            ? this.damageLogFadeTimerMs / 900
            : 1.0;
        this.damageLogRoot.setAlpha(
          fighterInTopLeft ? Math.min(baseAlpha, 0.25) : baseAlpha
        );
        if (this.damageLogFadeTimerMs <= 0) {
          this.damageLogRoot.setVisible(false);
        }
      }
    }
  }
}
