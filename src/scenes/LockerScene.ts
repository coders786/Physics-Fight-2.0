import Phaser from 'phaser';
import { sound } from '../audio/SoundEngine';
import {
  AURAS,
  COLORS,
  EYES,
  getAuraSpec,
  getHatSpec,
  getShapeSpec,
  getSkinSpec,
  HANDS,
  HATS,
  RIVAL_CHAMPIONS,
  SHAPES,
  SKINS,
  WEAPON_LIST,
} from '../data/catalog';
import { ExpressiveRig } from '../entities/ExpressiveRig';
import {
  getColoredShapeTexture,
  getFaceTexture,
  getHandTexture,
  getHatCardGlintTexture,
  getHatCardGlowTexture,
  getHatCardHeroTexture,
  HD_SCALE,
  resolveAccentColorHex,
} from '../gfx/ProceduralTextures';
import {
  HAT_CARD_LAYOUT,
  HAT_CARD_W,
  HERO_ART_RECT,
  RARITY_BACKLIGHT_ALPHA,
  ellipsize,
  layoutTagChips,
} from '../gfx/HatCardFraming';
import { prefersReducedMotion } from '../systems/AccessibilitySettings';
import { getGraphicsPreset } from '../systems/GraphicsQuality';
import { getShapeCrownGeometry } from '../gfx/HatGeometryEngine';
import {
  getExactButtonTex,
  getExactPanelTex,
  uiButton,
  uiPanel,
} from '../gfx/UIFactory';
import { storage } from '../services/storage';
import {
  balanceTwoLines,
  formatChannelButtonLabel,
  formatColorSlotBadge,
  hatCardTags,
  hatDisplayBadge,
  isSwatchSelectedOnActiveChannel,
  resolveSwatchContrast,
  toMultiline,
  wrapIntoLines,
  type HatTagKind,
} from '../systems/UiText';
import {
  AuraId,
  AuraSpec,
  EyeStyleId,
  FighterClass,
  FighterLoadout,
  HandStyleId,
  HatId,
  HatSpec,
  ShapeId,
  ShapeSpec,
  SkinPatternId,
  SkinSpec,
} from '../types';

type TabCategory =
  | 'shape'
  | 'skin'
  | 'aura'
  | 'color'
  | 'eyes'
  | 'hands'
  | 'hat'
  | 'arsenal';
type ClassFilter = 'all' | FighterClass;
type SkinTierFilter = 'all' | 'core' | 'rare' | 'mythic';
type ColorChannel = 'primary' | 'accent';

/**
 * Hat cards whose creation threw, most recent render first.
 *
 * The card loop survives a failure per hat (see renderHatsTab), but silently skipping a
 * hat would turn a renderer bug into a mysteriously absent shop item, so dev builds list
 * the offenders at the bottom of the grid and the console always gets the stack.
 */
const hatCardFailures: { id: string; message: string; stack: string }[] = [];

function recordHatCardFailure(id: string, err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  // The first frames name the throwing baker -- without a browser automation hook
  // this stack is the only trace that can reach a screenshot, so keep the lines
  // that carry file and function names and drop the runtime noise.
  const raw = err instanceof Error && err.stack ? err.stack : '';
  const stack = raw
    .split('\n')
    .filter((l) => l.includes('.ts') || l.includes('.js'))
    .slice(0, 3)
    .map((l) => l.trim())
    .join(' | ');
  hatCardFailures.unshift({ id, message, stack });
  if (hatCardFailures.length > 8) hatCardFailures.pop();
  console.error(`[locker] hat card failed to build: ${id}`, err);
}

export class LockerScene extends Phaser.Scene {
  private bgImg!: Phaser.GameObjects.Image;
  private uiRoot!: Phaser.GameObjects.Container;
  private editingPlayer: 1 | 2 = 1;
  private activeTab: TabCategory = 'shape';
  private rosterFilter: ClassFilter = 'all';
  private rosterPage = 0;
  private skinFilter: SkinTierFilter = 'all';
  private skinPage = 0;
  private auraFilter: SkinTierFilter = 'all';
  private auraPage = 0;
  private hatFilter: SkinTierFilter = 'all';
  private hatPage = 0;
  private colorPage = 0;
  private arsenalPage = 0;
  private colorChannel: ColorChannel = 'primary';
  /**
   * Live references to every `COLORS`-tab label that depends on `colorChannel`.
   *
   * Toggling between `PRIMARY BODY` and `PATTERN ACCENT` must update *every*
   * visible swatch's `SET BODY` / `SET ACCENT` badge on the current page
   * immediately. Keeping direct handles lets `syncColorChannelLabels()` rewrite
   * them in place on the same frame as the toggle, so correctness no longer
   * depends on the grid happening to be fully rebuilt.
   */
  private colorSwatchBadges: {
    txt: Phaser.GameObjects.Text;
    hex: number;
  }[] = [];
  private colorChannelLabels: {
    txt: Phaser.GameObjects.Text;
    bg: Phaser.GameObjects.Image;
    channel: ColorChannel;
  }[] = [];
  private previewOverrideShape: ShapeId | null = null;
  private previewOverrideSkin: SkinPatternId | null = null;
  private previewOverrideAura: AuraId | null = null;
  private previewOverrideEye: EyeStyleId | null = null;
  private previewOverrideHand: HandStyleId | null = null;
  private previewOverrideHat: HatId | null = null;
  private testShape: ShapeId | 'boss_octa' | null = null;
  private rivalPresetIdx = -1;
  private rivalPresetBanner: string | null = null;
  private previewRig!: ExpressiveRig;
  private previewWeaponIdx = 0;
  private previewShield = false;

  private turntableOuter!: Phaser.GameObjects.Image;
  private turntableInner!: Phaser.GameObjects.Image;
  private coinSpr!: Phaser.GameObjects.Image;
  private coinText!: Phaser.GameObjects.Text;
  private displayedCoins = -1;
  private p1TabBtn!: Phaser.GameObjects.Container;
  private p2TabBtn!: Phaser.GameObjects.Container;
  private taglineText!: Phaser.GameObjects.Text;
  private statBars: Phaser.GameObjects.Image[] = [];
  private statWidths: number[] = [120, 120, 120, 120, 120];
  private gridContainer!: Phaser.GameObjects.Container;
  private pooledSlotContainer!: Phaser.GameObjects.Container;
  private pooledCardSlots: {
    root: Phaser.GameObjects.Container;
    cardBg: Phaser.GameObjects.Image;
    iconImg: Phaser.GameObjects.Image;
    nameTxt: Phaser.GameObjects.Text;
    statusTxt: Phaser.GameObjects.Text;
    statusIco: Phaser.GameObjects.Image;
    hit: Phaser.GameObjects.Zone;
    onSelect: () => void;
  }[] = [];
  private categoryTabs = new Map<
    TabCategory,
    { bg: Phaser.GameObjects.Image; lbl: Phaser.GameObjects.Text }
  >();

  constructor() {
    super('LockerScene');
  }

  create(): void {
    this.previewShield = false;
    this.previewWeaponIdx = 0;

    this.bgImg = this.add
      .image(0, 0, 'menu_full_bg_hd')
      .setOrigin(0, 0)
      .setDepth(-20);

    if (
      this.scene.get('UIScene')?.scene?.settings?.status ===
      Phaser.Scenes.RUNNING
    ) {
      this.scene.sleep('UIScene');
    }

    this.uiRoot = this.add.container(0, 0).setDepth(10);

    // Top Header with Custom Vector Back Icon
    this.makePill(
      102,
      44,
      168,
      42,
      0xff4757,
      'BACK TO MENU',
      () => {
        sound.playClick();
        this.scene.start('MenuScene');
      },
      'ui_ico_back'
    );

    const title = this.add
      .text(608, 44, 'FIGHTER LOCKER & UHD ARSENAL SHOP', {
        fontFamily: 'Impact, "Arial Black", "Trebuchet MS", sans-serif',
        fontSize: '33px',
        color: '#ffd32a',
        stroke: '#0d1020',
        strokeThickness: 7,
        resolution: 2,
      })
      .setOrigin(0.5);
    this.uiRoot.add(title);

    const coinBox = uiPanel(this, 1143, 44, 212, 44, 0xffd32a, 'pill');
    this.coinSpr = this.add.image(1068, 44, 'ui_coin').setScale(0.95 * HD_SCALE);
    this.displayedCoins = storage.get().coins;
    this.coinText = this.add
      .text(1152, 44, `${this.displayedCoins} COINS`, {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#ffd32a',
        resolution: 2,
      })
      .setOrigin(0.5);
    this.uiRoot.add([coinBox, this.coinSpr, this.coinText]);

    // Left Live Fighter Stage + Recessed Stage Viewport + Dual Counter-Rotating Holographic Turntable!
    const leftPanel = uiPanel(this, 236, 386, 396, 594, 0x48dbfb, 'panel');
    const stageWell = uiPanel(this, 236, 254, 360, 196, 0x48dbfb, 'recessed');
    const leftCone = this.textures.exists('proc_fx_volumetric_cone')
      ? this.add
          .image(214, 238, 'proc_fx_volumetric_cone')
          .setDisplaySize(210, 190)
          .setTint(0x48dbfb)
          .setAlpha(0.22)
          .setBlendMode(Phaser.BlendModes.ADD)
      : this.add.image(214, 238, 'ui_bar_cyan').setDisplaySize(2, 2).setAlpha(0);
    this.uiRoot.add([leftPanel, stageWell, leftCone]);

    const turntableStage = this.add.container(214, 306).setScale(1, 0.24);
    this.turntableOuter = this.add
      .image(0, 0, 'ui_touch_circle')
      .setDisplaySize(184, 184)
      .setTint(0x48dbfb)
      .setAlpha(0.72);
    this.turntableInner = this.add
      .image(0, 0, 'ui_touch_circle')
      .setDisplaySize(128, 128)
      .setTint(0xffd32a)
      .setAlpha(0.8);
    turntableStage.add([this.turntableOuter, this.turntableInner]);
    this.uiRoot.add(turntableStage);

    this.p1TabBtn = this.makePill(
      148,
      122,
      162,
      36,
      0x2f3b7c,
      'PLAYER 1',
      () => {
        this.editingPlayer = 1;
        this.previewOverrideShape = null;
        this.previewOverrideSkin = null;
        this.previewOverrideAura = null;
        this.rivalPresetBanner = null;
        sound.playClick();
        this.previewRig.triggerEquipPop();
        this.refreshPreviewAndGrid();
      },
      'ui_ico_tab_roster'
    );
    this.p2TabBtn = this.makePill(
      324,
      122,
      162,
      36,
      0x2f3b7c,
      'PLAYER 2',
      () => {
        this.editingPlayer = 2;
        this.previewOverrideShape = null;
        this.previewOverrideSkin = null;
        this.previewOverrideAura = null;
        this.rivalPresetBanner = null;
        sound.playClick();
        this.previewRig.triggerEquipPop();
        this.refreshPreviewAndGrid();
      },
      'ui_ico_tab_roster'
    );

    this.previewRig = new ExpressiveRig(
      this,
      204,
      254,
      this.currentLoadout(),
      false,
      false
    );
    this.previewRig.root.setScale(1.42);
    this.previewRig.setWeapon('staff');
    this.uiRoot.add(this.previewRig.root);

    // Row 1 Stage Action Controls (y=375 keeps (152,382) & (320,382) dead-center!)
    this.makePill(
      150,
      375,
      158,
      34,
      0x24345c,
      'NEXT WEAPON',
      () => {
        sound.playClick();
        this.rivalPresetBanner = null;
        this.previewWeaponIdx =
          (this.previewWeaponIdx + 1) % (WEAPON_LIST.length + 1);
        const wSpec =
          this.previewWeaponIdx < WEAPON_LIST.length
            ? WEAPON_LIST[this.previewWeaponIdx]
            : null;
        this.previewRig.setWeapon(wSpec ? wSpec.id : null);
        this.previewRig.triggerPunchTween(wSpec?.id === 'staff');
        const spec = getShapeSpec(this.currentLoadout().shape);
        this.taglineText.setText(
          wSpec
            ? `${spec.name} • [${wSpec.name}]\n${spec.tagline}`
            : `${spec.name} • [UNARMED FISTS]\n${spec.tagline}`
        );
      },
      'ui_ico_tab_arsenal'
    );

    this.makePill(
      322,
      375,
      158,
      34,
      0x24345c,
      'POSE / SHIELD',
      () => {
        sound.playShieldBlock();
        this.previewShield = !this.previewShield;
        this.previewRig.setExpression(this.previewShield ? 'fierce' : 'wink');
        this.previewRig.triggerSquash(1.22, 0.8, 220);
      },
      'ui_ico_shield'
    );

    // Row 2 Chunk 4B Quick-Action Bar: RANDOMIZE + RIVAL PRESETS with 360° Showoff Tween!
    this.makePill(
      150,
      414,
      158,
      34,
      0x5f27cd,
      'RANDOMIZE',
      () => {
        this.applyRandomUnlockedLoadout();
      },
      'ui_ico_dice'
    );

    this.makePill(
      322,
      414,
      158,
      34,
      0x18607a,
      'RIVAL PRESET',
      () => {
        this.cycleRivalChampionPreset();
      },
      'ui_ico_preset'
    );

    this.taglineText = this.add
      .text(236, 458, '', {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#ffeaa7',
        align: 'center',
        wordWrap: { width: 356 },
        resolution: 2,
      })
      .setOrigin(0.5);
    this.uiRoot.add(this.taglineText);

    const statSpecs = [
      { lbl: 'HP', icon: 'ui_ico_stat_hp', tex: 'ui_bar_green' },
      { lbl: 'SPEED', icon: 'ui_ico_stat_speed', tex: 'ui_bar_sky' },
      { lbl: 'JUMP', icon: 'ui_ico_stat_jump', tex: 'ui_bar_gold' },
      { lbl: 'BOUNCE', icon: 'ui_ico_stat_bounce', tex: 'ui_bar_red' },
      { lbl: 'MANA', icon: 'ui_ico_stat_mana', tex: 'ui_bar_violet' },
    ];
    this.statBars = [];
    this.statWidths = [120, 120, 120, 120, 120];
    statSpecs.forEach((st, idx) => {
      const y = 502 + idx * 33;
      const ico = this.add
        .image(62, y, st.icon)
        .setScale(0.88 * HD_SCALE);
      const t = this.add
        .text(78, y, st.lbl, {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '12px',
          fontStyle: 'bold',
          color: '#dfe4ea',
          resolution: 2,
        })
        .setOrigin(0, 0.5);
      const bgBar = this.add
        .image(148, y - 6, 'ui_bar_dark')
        .setOrigin(0, 0)
        .setDisplaySize(254, 13);
      const fillBar = this.add
        .image(148, y - 6, st.tex)
        .setOrigin(0, 0)
        .setDisplaySize(120, 13);
      this.statBars.push(fillBar);
      this.uiRoot.add([ico, t, bgBar, fillBar]);
    });

    // Right Item Grid Panel (Exact 808x594 QHD Panel spanning x=444..1252 so all 8 tabs fit cleanly inside!)
    const rightPanel = uiPanel(this, 848, 386, 808, 594, 0xffbe0b, 'panel');
    this.uiRoot.add(rightPanel);

    const tabs: { id: TabCategory; label: string; icon: string }[] = [
      { id: 'shape', label: 'ROSTER', icon: 'ui_ico_tab_roster' },
      { id: 'skin', label: 'SKINS', icon: 'ui_ico_tab_skin' },
      { id: 'aura', label: 'AURAS', icon: 'ui_ico_tab_aura' },
      { id: 'color', label: 'COLORS', icon: 'ui_ico_tab_color' },
      { id: 'eyes', label: 'EYES', icon: 'ui_ico_tab_eyes' },
      { id: 'hands', label: 'HANDS', icon: 'ui_ico_tab_hands' },
      { id: 'hat', label: 'HATS', icon: 'ui_ico_tab_hat' },
      { id: 'arsenal', label: 'ARSENAL', icon: 'ui_ico_tab_arsenal' },
    ];
    tabs.forEach((tb, i) => {
      this.makeCategoryTab(514 + i * 95.5, 124, tb.label, tb.id, tb.icon);
    });

    this.gridContainer = this.add.container(0, 0);
    this.pooledSlotContainer = this.add.container(0, 0);
    this.pooledCardSlots = [];
    this.uiRoot.add([this.gridContainer, this.pooledSlotContainer]);

    this.refreshPreviewAndGrid();

    this.layoutViewport();
    this.scale.on('resize', this.layoutViewport, this);
    this.events.once('shutdown', () => {
      this.scale.off('resize', this.layoutViewport, this);
    });
  }

  private layoutViewport(): void {
    const vw = this.scale.width || 1280;
    const vh = this.scale.height || 720;
    this.bgImg.setDisplaySize(vw, vh);

    const s = Phaser.Math.Clamp(Math.min(vw / 1280, vh / 720), 0.5, 1.65);
    this.uiRoot.setScale(s);
    this.uiRoot.setPosition((vw - 1280 * s) * 0.5, (vh - 720 * s) * 0.5);
  }

  private currentLoadout(): FighterLoadout {
    return this.editingPlayer === 1
      ? storage.get().p1Loadout
      : storage.get().p2Loadout;
  }

  private applyRandomUnlockedLoadout(): void {
    const save = storage.get();
    const loadout = this.currentLoadout();
    const pick = <T>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];

    loadout.shape = pick(save.unlockedShapes);
    loadout.skin = pick(save.unlockedSkins);
    loadout.aura = pick(save.unlockedAuras);
    const prim = pick(COLORS);
    const accPool = COLORS.filter((c) => c.hex !== prim.hex);
    loadout.colorHex = prim.hex;
    loadout.accentColorHex = pick(accPool).hex;
    loadout.eyeStyle = pick(save.unlockedEyes);
    loadout.handStyle = pick(save.unlockedHands);
    loadout.hat = pick(save.unlockedHats);

    this.previewOverrideShape = null;
    this.previewOverrideSkin = null;
    this.previewOverrideAura = null;
    this.rivalPresetBanner = null;
    storage.save();
    sound.playUnlock();
    this.previewRig.triggerShowoffTween();
    this.refreshPreviewAndGrid();
  }

  private cycleRivalChampionPreset(): void {
    const save = storage.get();
    const loadout = this.currentLoadout();
    this.rivalPresetIdx = (this.rivalPresetIdx + 1) % RIVAL_CHAMPIONS.length;
    const champ = RIVAL_CHAMPIONS[this.rivalPresetIdx];
    const cl = champ.loadout;

    loadout.colorHex = cl.colorHex;
    loadout.accentColorHex = cl.accentColorHex;

    if (save.unlockedShapes.includes(cl.shape)) {
      loadout.shape = cl.shape;
      this.previewOverrideShape = null;
    } else {
      this.previewOverrideShape = cl.shape;
    }

    const sk = cl.skin ?? 'solid';
    if (save.unlockedSkins.includes(sk)) {
      loadout.skin = sk;
      this.previewOverrideSkin = null;
    } else {
      this.previewOverrideSkin = sk;
    }

    const au = cl.aura ?? 'none';
    if (save.unlockedAuras.includes(au)) {
      loadout.aura = au;
      this.previewOverrideAura = null;
    } else {
      this.previewOverrideAura = au;
    }

    if (save.unlockedEyes.includes(cl.eyeStyle)) loadout.eyeStyle = cl.eyeStyle;
    if (save.unlockedHands.includes(cl.handStyle)) loadout.handStyle = cl.handStyle;
    if (save.unlockedHats.includes(cl.hat)) loadout.hat = cl.hat;

    this.previewWeaponIdx = this.rivalPresetIdx % WEAPON_LIST.length;
    this.previewRig.setWeapon(WEAPON_LIST[this.previewWeaponIdx].id);

    this.rivalPresetBanner = `★ RIVAL PRESET ${this.rivalPresetIdx + 1}/${RIVAL_CHAMPIONS.length}: ${champ.name} • "${champ.title}"`;
    storage.save();
    sound.playUnlock();
    this.previewRig.triggerShowoffTween();
    this.refreshPreviewAndGrid();
  }

  private syncCoinReadout(): void {
    const targetCoins = storage.get().coins;
    if (this.displayedCoins === targetCoins) {
      this.coinText.setText(`${targetCoins} COINS`);
      return;
    }
    const startVal = this.displayedCoins < 0 ? targetCoins : this.displayedCoins;
    this.displayedCoins = targetCoins;
    const proxy = { v: startVal };
    this.tweens.add({
      targets: proxy,
      v: targetCoins,
      duration: 320,
      ease: 'Cubic.easeOut',
      onUpdate: () => {
        if (this.coinText && this.coinText.active) {
          this.coinText.setText(`${Math.round(proxy.v)} COINS`);
        }
      },
    });
    if (this.coinSpr && this.coinSpr.active) {
      this.tweens.killTweensOf(this.coinSpr);
      this.coinSpr.setScale(HD_SCALE * 1.32);
      this.tweens.add({
        targets: this.coinSpr,
        scaleX: HD_SCALE,
        scaleY: HD_SCALE,
        duration: 280,
        ease: 'Back.easeOut',
      });
    }
  }

  /**
   * Attach hover feedback to a shop card.
   *
   * Cards mount **instantly**: there is no staggered per-index delay and no
   * fade-in from alpha 0. The previous cascade (`delay: index * 20`, up to 240ms,
   * starting at alpha 0 / scale 0.84) meant that switching tab or page briefly
   * showed an empty or half-populated grid, and on slower frames the tail cards
   * were still invisible while already hit-testable. Every card is now fully
   * opaque, full-scale and correctly positioned on the frame it is created.
   *
   * Hover lift is retained — that is direct interaction feedback on a single
   * card, not a mount transition.
   *
   * @param index retained for signature stability with existing call sites.
   */
  private attachCardChoreography(
    card: Phaser.GameObjects.Container,
    hit: Phaser.GameObjects.Zone,
    index: number
  ): void {
    void index;
    const baseY = card.y;

    // Guarantee the resting state explicitly: pooled slots and freshly created
    // containers must never inherit a stale alpha/scale/offset from a previous
    // tab's hover or cascade.
    card.setAlpha(1).setScale(1).setY(baseY);
    this.tweens.killTweensOf(card);

    hit.on('pointerover', () => {
      if (!card.active) return;
      this.tweens.killTweensOf(card);
      card.setAlpha(1);
      this.tweens.add({
        targets: card,
        scaleX: 1.045,
        scaleY: 1.045,
        y: baseY - 3,
        duration: 135,
        ease: 'Back.easeOut',
      });
    });

    hit.on('pointerout', () => {
      if (!card.active) return;
      this.tweens.killTweensOf(card);
      this.tweens.add({
        targets: card,
        scaleX: 1,
        scaleY: 1,
        y: baseY,
        duration: 150,
        ease: 'Quad.easeOut',
      });
    });
  }

  /**
   * Hover glint + idle bob for a hat card's hero art.
   *
   * Kept off the card container itself because `attachCardChoreography` already owns
   * the container's scale/alpha/y tween for every tab; driving the hero image
   * separately means the two cannot fight over the same properties.
   *
   * `motionAllowed` gates everything here. The glint still exists as a sprite when
   * motion is off — it is simply never tweened and stays at alpha 0 — so no caller has
   * to branch on it later.
   */
  private attachHatCardGlint(
    hit: Phaser.GameObjects.Zone,
    glint: Phaser.GameObjects.Image,
    hero: Phaser.GameObjects.Image,
    motionAllowed: boolean
  ): void {
    if (!motionAllowed) {
      glint.setAlpha(0);
      return;
    }
    const restX = glint.x;
    glint.setX(restX - 92);
    hit.on('pointerover', () => {
      if (!glint.active) return;
      this.tweens.killTweensOf(glint);
      glint.setX(restX - 92).setAlpha(0.5);
      this.tweens.add({
        targets: glint,
        x: restX + 92,
        alpha: 0,
        duration: 620,
        ease: 'Cubic.easeOut',
      });
    });
    hit.on('pointerout', () => {
      if (!glint.active) return;
      this.tweens.killTweensOf(glint);
      glint.setAlpha(0).setX(restX - 92);
    });

    // Slow idle bob so the hero reads as an object rather than a sticker. Small enough
    // not to disturb the neighbouring cards' rhythm, and on the image, never the
    // container, so the hover scale stays clean.
    const restY = hero.y;
    this.tweens.add({
      targets: hero,
      y: restY - 2.5,
      duration: 1900,
      ease: 'Sine.easeInOut',
      yoyo: true,
      repeat: -1,
    });
  }

  /**
   * Rising ember motes over an animated hat's card.
   *
   * A fixed three-sprite drift, staggered by the card's grid index so a row of animated
   * hats does not pulse in lockstep. Deliberately tiny: this runs for every animated
   * card on the page at once, and the battery preset suppresses it entirely at the call
   * site.
   */
  private attachHatCardEmbers(
    card: Phaser.GameObjects.Container,
    cx: number,
    cy: number,
    vfxHex: number,
    index: number
  ): void {
    if (!this.textures.exists('fx_proj_glow')) return;
    for (let i = 0; i < 3; i++) {
      const mote = this.add
        .image(cx + (i - 1) * 21, cy + 26, 'fx_proj_glow')
        .setTint(vfxHex)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setScale((0.13 + i * 0.03) * HD_SCALE)
        .setAlpha(0);
      card.add(mote);
      this.tweens.add({
        targets: mote,
        y: cy - 34 - i * 7,
        alpha: { from: 0.55, to: 0 },
        duration: 1750 + i * 320,
        // Stagger by grid position as well as by mote, so adjacent cards drift apart.
        delay: ((index * 260) + i * 430) % 2100,
        ease: 'Sine.easeIn',
        repeat: -1,
      });
    }
  }

  private refreshPreviewAndGrid(): void {
    const loadout = this.currentLoadout();
    const effectiveShape = this.previewOverrideShape ?? loadout.shape;
    const effectiveSkin = this.previewOverrideSkin ?? loadout.skin ?? 'solid';
    const effectiveAura = this.previewOverrideAura ?? loadout.aura ?? 'none';
    const effectiveEye = this.previewOverrideEye ?? loadout.eyeStyle;
    const effectiveHand = this.previewOverrideHand ?? loadout.handStyle;
    const effectiveHat = this.previewOverrideHat ?? loadout.hat;
    this.previewRig.setLoadout({
      ...loadout,
      shape: effectiveShape,
      skin: effectiveSkin,
      aura: effectiveAura,
      eyeStyle: effectiveEye,
      handStyle: effectiveHand,
      hat: effectiveHat,
    });
    this.syncCoinReadout();

    this.p1TabBtn.setAlpha(this.editingPlayer === 1 ? 1 : 0.55);
    this.p2TabBtn.setAlpha(this.editingPlayer === 2 ? 1 : 0.55);

    const spec = getShapeSpec(effectiveShape);
    const skinSpec = getSkinSpec(effectiveSkin);
    const auraSpec = getAuraSpec(effectiveAura);
    const activePreviewWep =
      this.previewWeaponIdx < WEAPON_LIST.length
        ? WEAPON_LIST[this.previewWeaponIdx]
        : null;
    if (this.activeTab === 'arsenal' && activePreviewWep) {
      this.previewRig.setWeapon(activePreviewWep.id);
    }
    if (this.rivalPresetBanner) {
      this.taglineText.setText(`${this.rivalPresetBanner}\n${spec.name} • [${spec.passiveName}]`);
    } else if (this.activeTab === 'arsenal' && activePreviewWep) {
      this.taglineText.setText(
        `[${activePreviewWep.name}] • ${activePreviewWep.barLabel}\n${activePreviewWep.description}`
      );
    } else if (this.activeTab === 'skin') {
      const skinPreviewTag =
        this.previewOverrideSkin && this.previewOverrideSkin !== (loadout.skin ?? 'solid')
          ? ' (PREVIEWING LOCKED)'
          : '';
      this.taglineText.setText(
        `${spec.name} • SKIN: [${skinSpec.name}${skinPreviewTag}]\n${skinSpec.tagline}`
      );
    } else if (this.activeTab === 'aura') {
      const auraPreviewTag =
        this.previewOverrideAura && this.previewOverrideAura !== (loadout.aura ?? 'none')
          ? ' (PREVIEWING LOCKED)'
          : '';
      this.taglineText.setText(
        `${spec.name} • AURA: [${auraSpec.name}${auraPreviewTag}]\n${auraSpec.tagline}`
      );
    } else if (this.activeTab === 'hat') {
      // The hat tab used to fall through to the shape branch below, so previewing a hat
      // described the fighter's passive and never mentioned the hat. That also matters
      // for the shop card: the card's tagline is ellipsized to one line to give the hero
      // art its room, and this panel is where the full copy has to live for that trade to
      // be honest.
      const hatSpec = getHatSpec(effectiveHat);
      const hatPreviewTag =
        this.previewOverrideHat && this.previewOverrideHat !== loadout.hat
          ? ' (PREVIEWING LOCKED)'
          : '';
      this.taglineText.setText(
        effectiveHat === 'none'
          ? `${spec.name} • HEADGEAR: [NONE]\nBare-headed. Nothing to see up there.`
          : `${spec.name} • HAT: [${hatSpec.name}${hatPreviewTag}]\n${hatSpec.tagline}`
      );
    } else {
      const previewTag =
        this.previewOverrideShape && this.previewOverrideShape !== loadout.shape
          ? ' (PREVIEWING LOCKED)'
          : '';
      this.taglineText.setText(
        `${spec.name}${previewTag} • [${spec.passiveName}]\n${spec.tagline}`
      );
    }

    const ratios = [
      spec.maxHp / 165,
      spec.speed / 10.8,
      spec.jumpForce / 17.0,
      spec.bounce / 0.94,
      spec.manaBonus / 1.55,
    ];
    ratios.forEach((r, idx) => {
      const targetW = 254 * Phaser.Math.Clamp(r, 0.15, 1);
      const bar = this.statBars[idx];
      if (!bar) return;
      const startW = this.statWidths[idx] ?? targetW;
      this.statWidths[idx] = targetW;
      const proxy = { w: startW };
      this.tweens.add({
        targets: proxy,
        w: targetW,
        duration: 280,
        ease: 'Cubic.easeOut',
        onUpdate: () => {
          if (bar.active) bar.setDisplaySize(proxy.w, 13);
        },
      });
    });

    this.categoryTabs.forEach((tabRefs, tabId) => {
      const active = tabId === this.activeTab;
      tabRefs.bg
        .setTexture(
          getExactButtonTex(
            this,
            88,
            36,
            active ? 0xffbe0b : 0x6c5ce7,
            active ? 'tab_active' : 'tab_idle'
          )
        )
        .setScale(HD_SCALE);
      tabRefs.lbl.setColor(active ? '#070914' : '#ffffff');
      tabRefs.lbl.setStroke('#070914', active ? 0 : 3);
    });

    this.gridContainer.removeAll(true);
    for (let i = 0; i < this.pooledCardSlots.length; i++) {
      this.tweens.killTweensOf(this.pooledCardSlots[i].root);
      this.pooledCardSlots[i].root.setVisible(false);
    }
    const save = storage.get();

    if (this.activeTab === 'shape') {
      this.renderRosterTab(loadout, save.unlockedShapes);
    } else if (this.activeTab === 'skin') {
      this.renderSkinsTab(loadout, save.unlockedSkins);
    } else if (this.activeTab === 'aura') {
      this.renderAurasTab(loadout, save.unlockedAuras);
    } else if (this.activeTab === 'color') {
      this.renderColorsTab(loadout);
    } else if (this.activeTab === 'eyes') {
      EYES.forEach((ey, i) => {
        const unlocked = save.unlockedEyes.includes(ey.id);
        const equipped = loadout.eyeStyle === ey.id;
        this.addGridItem(
          i,
          `${ey.name}\n(${ey.regionLabel})`,
          ey.cost,
          unlocked,
          equipped,
          () => {
            if (!unlocked) {
              if (this.previewOverrideEye === ey.id && storage.spendCoins(ey.cost)) {
                save.unlockedEyes.push(ey.id);
                loadout.eyeStyle = ey.id;
                this.previewOverrideEye = null;
                storage.save();
                sound.playUnlock();
              } else {
                this.previewOverrideEye = ey.id;
                sound.playClick();
              }
            } else {
              this.previewOverrideEye = null;
              loadout.eyeStyle = ey.id;
              storage.save();
              sound.playClick();
            }
            this.rivalPresetBanner = null;
            this.previewRig.triggerEquipPop();
            this.refreshPreviewAndGrid();
          },
          getFaceTexture(this, ey.id, 'idle'),
          0.86
        );
      });
    } else if (this.activeTab === 'hands') {
      HANDS.forEach((hd, i) => {
        const unlocked = save.unlockedHands.includes(hd.id);
        const equipped = loadout.handStyle === hd.id;
        this.addGridItem(
          i,
          hd.name,
          hd.cost,
          unlocked,
          equipped,
          () => {
            if (!unlocked) {
              if (this.previewOverrideHand === hd.id && storage.spendCoins(hd.cost)) {
                save.unlockedHands.push(hd.id);
                loadout.handStyle = hd.id;
                this.previewOverrideHand = null;
                storage.save();
                sound.playUnlock();
              } else {
                this.previewOverrideHand = hd.id;
                sound.playClick();
              }
            } else {
              this.previewOverrideHand = null;
              loadout.handStyle = hd.id;
              storage.save();
              sound.playClick();
            }
            this.rivalPresetBanner = null;
            this.previewRig.triggerPunchTween(false);
            this.previewRig.triggerEquipPop();
            this.refreshPreviewAndGrid();
          },
          getHandTexture(this, hd.id),
          1.12
        );
      });
    } else if (this.activeTab === 'hat') {
      this.renderHatsTab(loadout, save.unlockedHats);
    } else if (this.activeTab === 'arsenal') {
      const perPage = 16;
      const totalPages = Math.max(1, Math.ceil(WEAPON_LIST.length / perPage));
      this.arsenalPage = Phaser.Math.Clamp(this.arsenalPage, 0, totalPages - 1);
      const startIdx = this.arsenalPage * perPage;
      const pageItems = WEAPON_LIST.slice(startIdx, startIdx + perPage);

      pageItems.forEach((wep, localIdx) => {
        const globalIdx = startIdx + localIdx;
        const previewing = this.previewWeaponIdx === globalIdx;
        this.addArsenalGridItem(
          localIdx,
          wep.name,
          wep.barLabel,
          wep.color,
          previewing,
          () => {
            this.previewWeaponIdx = globalIdx;
            this.rivalPresetBanner = null;
            if (wep.id === 'hammer') sound.playSqueakyHammer();
            else sound.playClick();
            this.previewRig.setWeapon(wep.id);
            if (wep.id === 'saber' || wep.id === 'katana' || wep.id === 'mage_staff' || wep.id === 'sword') {
              this.previewRig.triggerMeleeAnimation(wep.id, 0);
            } else {
              this.previewRig.triggerPunchTween(wep.id === 'staff' || wep.id === 'hammer' || wep.id === 'drill');
            }
            this.refreshPreviewAndGrid();
          },
          `weapon_${wep.id}`
        );
      });

      if (totalPages > 1) {
        const prevBtn = this.makePill(
          632,
          656,
          132,
          28,
          0x243163,
          'PREV PAGE',
          () => {
            this.arsenalPage = (this.arsenalPage - 1 + totalPages) % totalPages;
            this.refreshPreviewAndGrid();
          },
          'ui_ico_back'
        );
        const nextBtn = this.makePill(
          1068,
          656,
          158,
          28,
          this.arsenalPage === totalPages - 1 ? 0x1e8449 : 0x2c3e80,
          `NEXT PAGE (${this.arsenalPage + 1}/${totalPages})`,
          () => {
            this.arsenalPage = (this.arsenalPage + 1) % totalPages;
            this.refreshPreviewAndGrid();
          },
          'ui_ico_play'
        );
        const pageTxt = this.add
          .text(848, 656, `PAGE ${this.arsenalPage + 1} / ${totalPages}  •  ${WEAPON_LIST.length} WEAPONS`, {
            fontFamily: '"Trebuchet MS", sans-serif',
            fontSize: '11.5px',
            fontStyle: 'bold',
            color: '#ffd32a',
            resolution: 2,
          })
          .setOrigin(0.5);
        this.gridContainer.add([prevBtn, nextBtn, pageTxt]);
      }
    }

  }

  private renderSkinsTab(
    loadout: FighterLoadout,
    unlockedSkins: SkinPatternId[]
  ): void {
    const coreCnt = SKINS.filter((s) => s.tier === 'core').length;
    const rareCnt = SKINS.filter((s) => s.tier === 'rare').length;
    const mythicCnt = SKINS.filter((s) => s.tier === 'mythic').length;
    const filters: { id: SkinTierFilter; label: string; color: number }[] = [
      { id: 'all', label: `ALL SKINS (${SKINS.length})`, color: 0xffd32a },
      { id: 'core', label: `CORE (${coreCnt})`, color: 0x48dbfb },
      { id: 'rare', label: `RARE (${rareCnt})`, color: 0x2ed573 },
      { id: 'mythic', label: `MYTHIC (${mythicCnt})`, color: 0xff6b81 },
    ];

    filters.forEach((flt, idx) => {
      const fx = 582 + idx * 177;
      const fy = 168;
      const active = this.skinFilter === flt.id;
      const fc = this.add.container(fx, fy);
      const fg = uiButton(this, 0, 0, 162, 30, flt.color, active ? 'tab_active' : 'pill');
      const ft = this.add
        .text(0, 0, flt.label, {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '11.5px',
          fontStyle: 'bold',
          color: active ? '#070914' : '#ffffff',
          resolution: 2,
        })
        .setOrigin(0.5);
      const fhit = this.add
        .zone(0, 0, 162, 30)
        .setInteractive({ useHandCursor: true });
      fhit.on('pointerdown', () => {
        sound.playClick();
        this.skinFilter = flt.id;
        this.skinPage = 0;
        this.refreshPreviewAndGrid();
      });
      fc.add([fg, ft, fhit]);
      this.gridContainer.add(fc);
    });

    const filtered =
      this.skinFilter === 'all'
        ? SKINS
        : SKINS.filter((s) => s.tier === this.skinFilter);

    const perPage = 12;
    const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
    this.skinPage = Phaser.Math.Clamp(this.skinPage, 0, totalPages - 1);

    const slice = filtered.slice(
      this.skinPage * perPage,
      (this.skinPage + 1) * perPage
    );

    const currentSkin = loadout.skin ?? 'solid';
    slice.forEach((sk, idx) => {
      const unlocked = unlockedSkins.includes(sk.id);
      const equipped = currentSkin === sk.id;
      this.addSkinCard(idx, sk, loadout, unlocked, equipped);
    });

    if (totalPages > 1) {
      const barY = 652;
      const makeNavBtn = (bx: number, lbl: string, delta: number) => {
        const nc = this.add.container(bx, barY);
        const ng = uiButton(this, 0, 0, 148, 32, 0x48dbfb, 'pill');
        const ico = this.add
          .image(delta < 0 ? -48 : 48, 0, delta < 0 ? 'ui_ico_chev_left' : 'ui_ico_chev_right')
          .setScale(0.68 * HD_SCALE);
        const nt = this.add
          .text(delta < 0 ? 8 : -8, 0, lbl, {
            fontFamily: '"Trebuchet MS", sans-serif',
            fontSize: '12px',
            fontStyle: 'bold',
            color: '#ffffff',
            resolution: 2,
          })
          .setOrigin(0.5);
        const nhit = this.add
          .zone(0, 0, 148, 32)
          .setInteractive({ useHandCursor: true });
        nhit.on('pointerdown', () => {
          sound.playClick();
          this.skinPage = (this.skinPage + delta + totalPages) % totalPages;
          this.refreshPreviewAndGrid();
        });
        nc.add([ng, ico, nt, nhit]);
        this.gridContainer.add(nc);
      };

      makeNavBtn(680, 'PREV PAGE', -1);
      const pageIndicator = this.add
        .text(848, barY, `SKINS PAGE ${this.skinPage + 1} / ${totalPages}`, {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '13px',
          fontStyle: 'bold',
          color: '#ffd32a',
          resolution: 2,
        })
        .setOrigin(0.5);
      this.gridContainer.add(pageIndicator);
      makeNavBtn(1016, 'NEXT PAGE', 1);
    }
  }

  private renderAurasTab(
    loadout: FighterLoadout,
    unlockedAuras: AuraId[]
  ): void {
    const coreCnt = AURAS.filter((a) => a.tier === 'core').length;
    const rareCnt = AURAS.filter((a) => a.tier === 'rare').length;
    const mythicCnt = AURAS.filter((a) => a.tier === 'mythic').length;
    const filters: { id: SkinTierFilter; label: string; color: number }[] = [
      { id: 'all', label: `ALL AURAS (${AURAS.length})`, color: 0xffd32a },
      { id: 'core', label: `CORE (${coreCnt})`, color: 0x48dbfb },
      { id: 'rare', label: `RARE (${rareCnt})`, color: 0x2ed573 },
      { id: 'mythic', label: `MYTHIC (${mythicCnt})`, color: 0xff6b81 },
    ];

    filters.forEach((flt, idx) => {
      const fx = 582 + idx * 177;
      const fy = 168;
      const active = this.auraFilter === flt.id;
      const fc = this.add.container(fx, fy);
      const fg = uiButton(this, 0, 0, 162, 30, flt.color, active ? 'tab_active' : 'pill');
      const ft = this.add
        .text(0, 0, flt.label, {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '11.5px',
          fontStyle: 'bold',
          color: active ? '#070914' : '#ffffff',
          resolution: 2,
        })
        .setOrigin(0.5);
      const fhit = this.add
        .zone(0, 0, 162, 30)
        .setInteractive({ useHandCursor: true });
      fhit.on('pointerdown', () => {
        sound.playClick();
        this.auraFilter = flt.id;
        this.auraPage = 0;
        this.refreshPreviewAndGrid();
      });
      fc.add([fg, ft, fhit]);
      this.gridContainer.add(fc);
    });

    const filtered =
      this.auraFilter === 'all'
        ? AURAS
        : AURAS.filter((a) => a.tier === this.auraFilter);

    const perPage = 8;
    const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
    this.auraPage = Phaser.Math.Clamp(this.auraPage, 0, totalPages - 1);
    const slice = filtered.slice(
      this.auraPage * perPage,
      (this.auraPage + 1) * perPage
    );

    const tierMeta: Record<AuraSpec['tier'], { hex: number; css: string; tag: string }> = {
      core: { hex: 0x48dbfb, css: '#48dbfb', tag: 'CORE' },
      rare: { hex: 0x2ed573, css: '#2ed573', tag: 'RARE' },
      mythic: { hex: 0xff6b81, css: '#ff85a2', tag: 'MYTHIC' },
    };

    const currentAura = loadout.aura ?? 'none';
    slice.forEach((au, index) => {
      const col = index % 4;
      const row = Math.floor(index / 4);
      const x = 562 + col * 184;
      const y = 294 + row * 204;

      const unlocked = unlockedAuras.includes(au.id);
      const equipped = currentAura === au.id;
      const previewingLocked = !unlocked && this.previewOverrideAura === au.id;
      const tMeta = tierMeta[au.tier];

      const item = this.add.container(x, y);
      const borderCol = equipped
        ? 0x2ed573
        : previewingLocked
        ? 0xff9f43
        : unlocked
        ? tMeta.hex
        : 0xffbe0b;

      const g = uiPanel(this, 0, 0, 170, 184, borderCol, 'card');
      item.add(g);

      const tagBg = uiPanel(this, 49, -74, 54, 18, tMeta.hex, 'recessed');
      const tierTxt = this.add
        .text(49, -74, tMeta.tag, {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '9.5px',
          fontStyle: 'bold',
          color: tMeta.css,
          resolution: 2,
        })
        .setOrigin(0.5);
      item.add([tagBg, tierTxt]);

      // Live Multi-Layer Aura Miniature Preview (Ground Sigil + Full Shroud + Fighter + Mote!)
      const previewY = -28;
      if (au.id !== 'none') {
        const sigilKey = `aura_sigil_${au.id}`;
        const shroudKey = `aura_shroud_${au.id}`;
        if (this.textures.exists(sigilKey)) {
          item.add(
            this.add
              .image(0, previewY + 18, sigilKey)
              .setScale(0.56 * HD_SCALE)
              .setAlpha(0.9)
          );
        }
        if (this.textures.exists(shroudKey)) {
          item.add(
            this.add
              .image(0, previewY - 4, shroudKey)
              .setScale(0.56 * HD_SCALE)
              .setAlpha(0.95)
          );
        }
      }

      const bodyTex = getColoredShapeTexture(
        this,
        loadout.shape,
        loadout.colorHex,
        false,
        false,
        loadout.skin,
        loadout.accentColorHex
      );
      const bodyImg = this.add
        .image(0, previewY, bodyTex)
        .setScale(0.58 * HD_SCALE);
      const faceImg = this.add
        .image(0, previewY - 1, getFaceTexture(this, loadout.eyeStyle, 'idle'))
        .setScale(0.46 * HD_SCALE);
      const moteBadge = this.add
        .image(-56, -72, `aura_mote_${au.id}`)
        .setScale(0.86 * HD_SCALE);
      item.add([bodyImg, faceImg, moteBadge]);

      const nameTxt = this.add
        .text(0, 24, au.name, {
          fontFamily: 'Impact, "Arial Black", "Trebuchet MS", sans-serif',
          fontSize: '14px',
          color: '#ffffff',
          stroke: '#0d1020',
          strokeThickness: 3,
          resolution: 2,
        })
        .setOrigin(0.5);
      if (nameTxt.width > 148) {
        nameTxt.setScale(148 / nameTxt.width);
      }
      item.add(nameTxt);

      const descTxt = this.add
        .text(0, 44, au.tagline, {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '9.5px',
          fontStyle: 'bold',
          color: '#ffeaa7',
          align: 'center',
          wordWrap: { width: 148 },
          resolution: 2,
        })
        .setOrigin(0.5);
      item.add(descTxt);

      this.addCardStatusBadge(
        item,
        70,
        equipped,
        unlocked,
        previewingLocked,
        au.cost
      );

      const hit = this.add
        .zone(0, 0, 168, 184)
        .setInteractive({ useHandCursor: true });
      item.add(hit);
      hit.on('pointerdown', () => {
        const save = storage.get();
        if (unlocked) {
          this.previewOverrideAura = null;
          loadout.aura = au.id;
          storage.save();
          sound.playClick();
        } else if (this.previewOverrideAura === au.id && storage.spendCoins(au.cost)) {
          save.unlockedAuras.push(au.id);
          loadout.aura = au.id;
          this.previewOverrideAura = null;
          storage.save();
          sound.playUnlock();
        } else {
          this.previewOverrideAura = au.id;
          sound.playClick();
        }
        this.rivalPresetBanner = null;
        this.previewRig.triggerEquipPop();
        this.refreshPreviewAndGrid();
      });

      this.attachCardChoreography(item, hit, index);
      this.gridContainer.add(item);
    });

    if (totalPages > 1) {
      const barY = 652;
      const makeNavBtn = (bx: number, lbl: string, delta: number) => {
        const nc = this.add.container(bx, barY);
        const ng = uiButton(this, 0, 0, 148, 32, 0x48dbfb, 'pill');
        const ico = this.add
          .image(delta < 0 ? -48 : 48, 0, delta < 0 ? 'ui_ico_chev_left' : 'ui_ico_chev_right')
          .setScale(0.68 * HD_SCALE);
        const nt = this.add
          .text(delta < 0 ? 8 : -8, 0, lbl, {
            fontFamily: '"Trebuchet MS", sans-serif',
            fontSize: '12px',
            fontStyle: 'bold',
            color: '#ffffff',
            resolution: 2,
          })
          .setOrigin(0.5);
        const nhit = this.add
          .zone(0, 0, 148, 32)
          .setInteractive({ useHandCursor: true });
        nhit.on('pointerdown', () => {
          sound.playClick();
          this.auraPage = (this.auraPage + delta + totalPages) % totalPages;
          this.refreshPreviewAndGrid();
        });
        nc.add([ng, ico, nt, nhit]);
        this.gridContainer.add(nc);
      };

      makeNavBtn(680, 'PREV PAGE', -1);
      const pageIndicator = this.add
        .text(848, barY, `AURAS PAGE ${this.auraPage + 1} / ${totalPages}`, {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '13px',
          fontStyle: 'bold',
          color: '#ffd32a',
          resolution: 2,
        })
        .setOrigin(0.5);
      this.gridContainer.add(pageIndicator);
      makeNavBtn(1016, 'NEXT PAGE', 1);
    }
  }

  private renderHatsTab(
    loadout: FighterLoadout,
    unlockedHats: HatId[]
  ): void {
    const coreCnt = HATS.filter((h) => h.tier === 'core').length;
    const rareCnt = HATS.filter((h) => h.tier === 'rare').length;
    const mythicCnt = HATS.filter((h) => h.tier === 'mythic').length;
    const filters: { id: SkinTierFilter; label: string; color: number }[] = [
      { id: 'all', label: `ALL HATS (${HATS.length})`, color: 0xffd32a },
      { id: 'core', label: `CORE (${coreCnt})`, color: 0x48dbfb },
      { id: 'rare', label: `RARE (${rareCnt})`, color: 0x2ed573 },
      { id: 'mythic', label: `MYTHIC (${mythicCnt})`, color: 0xff6b81 },
    ];

    filters.forEach((flt, idx) => {
      const fx = 582 + idx * 177;
      const fy = 168;
      const active = this.hatFilter === flt.id;
      const fc = this.add.container(fx, fy);
      const fg = uiButton(this, 0, 0, 162, 30, flt.color, active ? 'tab_active' : 'pill');
      const ft = this.add
        .text(0, 0, flt.label, {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '11.5px',
          fontStyle: 'bold',
          color: active ? '#070914' : '#ffffff',
          resolution: 2,
        })
        .setOrigin(0.5);
      const fhit = this.add
        .zone(0, 0, 162, 30)
        .setInteractive({ useHandCursor: true });
      fhit.on('pointerdown', () => {
        sound.playClick();
        this.hatFilter = flt.id;
        this.hatPage = 0;
        this.refreshPreviewAndGrid();
      });
      fc.add([fg, ft, fhit]);
      this.gridContainer.add(fc);
    });

    // ========================================================================
    // TEST SHAPE quick-cycler — live hat fit preview across every silhouette!
    // ========================================================================
    const allShapes: (ShapeId | 'boss_octa')[] = [
      'square', 'anvil', 'pentagon', 'octagon', 'cross', 'triangle',
      'crescent', 'diamond', 'lightning', 'shuriken_body', 'circle',
      'slime', 'capsule', 'donut', 'ghost', 'hexagon', 'cog', 'heart',
      'crystal', 'star', 'boss_octa',
    ];
    const testShapeIdx = this.testShape ? allShapes.indexOf(this.testShape) : -1;
    const nextShape = allShapes[(testShapeIdx + 1) % allShapes.length];
    const testLabel = this.testShape
      ? `TEST SHAPE: ${this.testShape.replace('_', ' ').toUpperCase()}`
      : 'TEST SHAPE: OFF';
    const testActive = this.testShape !== null;

    const testBtn = this.add.container(1340, 168);
    const testBg = uiButton(this, 0, 0, 162, 30, testActive ? 0xff6b81 : 0x64748b, testActive ? 'tab_active' : 'pill');
    const testTxt = this.add
      .text(0, 0, testLabel, {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: testActive ? '#070914' : '#ffffff',
        resolution: 2,
      })
      .setOrigin(0.5);
    const testHit = this.add
      .zone(0, 0, 162, 30)
      .setInteractive({ useHandCursor: true });
    testHit.on('pointerdown', () => {
      sound.playClick();
      this.testShape = this.testShape ? null : nextShape;
      this.refreshPreviewAndGrid();
    });
    testBtn.add([testBg, testTxt, testHit]);
    this.gridContainer.add(testBtn);

    // Live geometry readout for the active test shape
    if (this.testShape) {
      const geom = getShapeCrownGeometry(this.testShape);
      const readoutY = 200;
      const readoutLines = [
        `TOPOLOGY: ${geom.topology.toUpperCase()}`,
        `CROWN CENTER: x=${geom.crownCenterX.toFixed(1)}`,
        `TOP Y: ${geom.topY.toFixed(1)}  BROW Y: ${geom.browY.toFixed(1)}`,
        `BROW HALF-W: ${geom.browHalfW.toFixed(1)}  TEMPLE HALF-W: ${geom.templeHalfW.toFixed(1)}`,
        `DOME RADIUS: ${geom.domeRadius.toFixed(1)}px  SIDE-WALL TILT: ${(geom.sideWallTiltRad * 180 / Math.PI).toFixed(1)}°`,
        `HAT SCALE: ${geom.hatScale.toFixed(2)}  SYMMETRY: D${geom.symmetryOrder || '∞'}`,
        `${geom.geometryLabel}`,
      ];
      readoutLines.forEach((line, i) => {
        const rl = this.add.text(1340, readoutY + i * 14, line, {
          fontFamily: '"Courier New", monospace',
          fontSize: '9.5px',
          color: '#fef08a',
          resolution: 2,
        }).setOrigin(0.5);
        this.gridContainer.add(rl);
      });
    }

    const filtered =
      this.hatFilter === 'all'
        ? HATS
        : HATS.filter((h) => h.tier === this.hatFilter);

    const perPage = 8;
    const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
    this.hatPage = Phaser.Math.Clamp(this.hatPage, 0, totalPages - 1);
    const slice = filtered.slice(
      this.hatPage * perPage,
      (this.hatPage + 1) * perPage
    );

    const tierMeta: Record<HatSpec['tier'], { hex: number; css: string; tag: string }> = {
      core: { hex: 0x48dbfb, css: '#48dbfb', tag: 'CORE' },
      rare: { hex: 0x2ed573, css: '#2ed573', tag: 'RARE' },
      mythic: { hex: 0xff6b81, css: '#ff85a2', tag: 'MYTHIC' },
    };
    // Accent colour per internal art style. The *colour language* is preserved,
    // but the badge TEXT now comes from `hatDisplayBadge()` so players never see
    // raw renderer codes (`STYL`, `STYL•ANIM`, `REAL•ANIM`, `VEC•ANIM`, `256PX`).
    const styleAccentCss: Record<HatSpec['artStyle'], string> = {
      realistic: '#fcd34d',
      stylized: '#f472b6',
      vector: '#38bdf8',
      pixel256: '#00f5d4',
    };

    slice.forEach((ht, index) => {
      // One bad card must never empty the grid. The shop builds every card in this one
      // loop, so an exception in any single hat's bake used to abort here and leave the
      // player staring at an empty panel -- or at only the hats before the failing one,
      // which is exactly what shipped: with ALL HATS the grid showed `none` (the one hat
      // that bakes no texture) and nothing after it, and with any tier filter it showed
      // nothing at all, because the first card was already a real bake.
      // Record and continue instead; dev builds name the offender on the panel.
      try {
      const col = index % 4;
      const row = Math.floor(index / 4);
      const x = 562 + col * 184;
      const y = 294 + row * 204;

      const unlocked = unlockedHats.includes(ht.id);
      const equipped = loadout.hat === ht.id;
      const previewingLocked = !unlocked && this.previewOverrideHat === ht.id;
      const tMeta = tierMeta[ht.tier];
      // Clean player-facing badge copy. `badge.renderMeta` carries the untouched
      // internal art-style / animated flags, which stay the single source of truth
      // for renderer selection below (texture baker + VFX glow).
      const badge = hatDisplayBadge({
        id: ht.id,
        artStyle: ht.artStyle,
        animated: ht.animated,
        tier: ht.tier,
      });
      const sCss = styleAccentCss[badge.renderMeta.artStyle];

      const item = this.add.container(x, y);
      const borderCol = equipped
        ? 0x2ed573
        : previewingLocked
          ? 0xff9f43
          : unlocked
            ? tMeta.hex
            : 0xffbe0b;

      const g = uiPanel(this, 0, 0, 170, 184, borderCol, 'card');
      item.add(g);

      // ====================================================================
      // HERO ART — measured framing, not a fixed-scale sprite in a corner.
      //
      // The old card composited a 0.48x fighter body, a 0.4x face and a 0.76x hat,
      // which left the hat's ink at roughly 18% of the panel: every mythic crown in
      // the shop read as the same dark smudge, and the fixed 0.76x was identical for
      // a wide hachimaki and a narrow spired crown. `getHatCardHeroTexture` measures
      // the hat's real ink inside its baked 84x56 canvas and scales it to fill
      // 64-74% of the card, seated on a frosted glass bust placed from the hat's own
      // crown contact line. A rarity-tinted backlight and a top-left specular bevel
      // are composited in the same bake so dark hats keep an edge against `#0b1020`.
      // ====================================================================
      const heroShape = this.testShape ?? loadout.shape;
      const heroCX = HERO_ART_RECT.x + HERO_ART_RECT.w / 2;
      const heroCY = HERO_ART_RECT.y + HERO_ART_RECT.h / 2;

      const glowImg = this.add
        .image(0, heroCY, getHatCardGlowTexture(this, tMeta.hex))
        .setScale(HD_SCALE)
        .setBlendMode(Phaser.BlendModes.ADD)
        // The 0.24-0.36 budget lives in HatCardFraming, not baked into the texture,
        // so the readability limit stays in one tested place.
        .setAlpha(RARITY_BACKLIGHT_ALPHA[ht.tier]);
      item.add(glowImg);

      const heroImg = this.add
        .image(heroCX, heroCY, getHatCardHeroTexture(this, ht.id, heroShape))
        .setScale(HD_SCALE);
      item.add(heroImg);

      // Live preview: a glint sweep on hover plus ember drift on animated hats. Both
      // are purely decorative, so both are suppressed by reduced motion and by the
      // battery preset — a shop card must never be the thing that costs frames.
      const motionAllowed = !prefersReducedMotion() && getGraphicsPreset() !== 'battery';

      const glintImg = this.add
        .image(heroCX, heroCY, getHatCardGlintTexture(this))
        .setScale(HD_SCALE)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setAlpha(0);
      item.add(glintImg);

      if (motionAllowed && badge.renderMeta.animated && ht.vfxHex) {
        this.attachHatCardEmbers(item, heroCX, heroCY, ht.vfxHex, index);
      }

      // ====================================================================
      // TAG CHIPS — measured, wrapped, never clipped.
      //
      // The old badges were fixed-width panels (54 / 78 / 118) with the text drawn
      // over them, so any label longer than the constant ran off the panel edge.
      // These are laid out from the *measured* text widths and wrap to a second row,
      // so a chip is always at least as wide as its label.
      // ====================================================================
      const tagDefs = hatCardTags({
        id: ht.id,
        artStyle: ht.artStyle,
        animated: ht.animated,
        tier: ht.tier,
      });
      const chipStyle = (kind: HatTagKind): { bg: number; css: string; px: string } => {
        switch (kind) {
          case 'rarity':
            return { bg: tMeta.hex, css: tMeta.css, px: '9.5px' };
          case 'animated':
            return { bg: ht.vfxHex ?? 0x334155, css: '#fef08a', px: '8px' };
          case 'artStyle':
            return { bg: ht.vfxHex ?? 0x334155, css: sCss, px: '8px' };
          default:
            return { bg: ht.vfxHex ?? 0x334155, css: sCss, px: '8.5px' };
        }
      };
      // Labels are created first so their real widths drive the layout; each is then
      // placed over a panel sized to it.
      const chipTexts = tagDefs.map((t) => {
        const st = chipStyle(t.kind);
        return this.add
          .text(0, 0, t.kind === 'animated' ? `✦ ${t.label}` : t.label, {
            fontFamily: '"Trebuchet MS", sans-serif',
            fontSize: st.px,
            fontStyle: 'bold',
            color: st.css,
            resolution: 2,
          })
          .setOrigin(0.5);
      });
      const chipLayout = layoutTagChips(chipTexts.map((t) => t.width));
      chipLayout.chips.forEach((box, i) => {
        if (!box) return;
        const st = chipStyle(tagDefs[i]!.kind);
        const bg = uiPanel(this, box.x, box.y, box.w, box.h, st.bg, 'recessed');
        chipTexts[i]!.setPosition(box.x, box.y);
        item.add([bg, chipTexts[i]!]);
      });

      const nameTxt = this.add
        .text(0, HAT_CARD_LAYOUT.nameY, ht.name, {
          fontFamily: 'Impact, "Arial Black", "Trebuchet MS", sans-serif',
          fontSize: '14px',
          color: '#ffffff',
          stroke: '#0d1020',
          strokeThickness: 3.5,
          resolution: 2,
        })
        .setOrigin(0.5);
      if (nameTxt.width > 152) {
        nameTxt.setScale(152 / nameTxt.width);
      }
      item.add(nameTxt);

      // One ellipsized line rather than a two-line wrap: the hero needs the vertical
      // room. The full tagline is on the preview panel, which now has a hat branch of
      // its own (see `refreshPreviewAndGrid`) — before that it showed the shape's
      // passive on this tab, so truncating here would have dropped the copy entirely.
      const descTxt = this.add
        .text(0, HAT_CARD_LAYOUT.taglineY, ellipsize(ht.tagline, 34), {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '8px',
          fontStyle: 'bold',
          color: '#ffeaa7',
          align: 'center',
          resolution: 2,
        })
        .setOrigin(0.5);
      item.add(descTxt);

      this.addCardStatusBadge(
        item,
        HAT_CARD_LAYOUT.statusY,
        equipped,
        unlocked,
        previewingLocked,
        ht.cost
      );

      const hit = this.add
        .zone(0, 0, HAT_CARD_W - 2, 184)
        .setInteractive({ useHandCursor: true });
      item.add(hit);
      this.attachHatCardGlint(hit, glintImg, heroImg, motionAllowed);
      hit.on('pointerdown', () => {
        const save = storage.get();
        if (unlocked) {
          this.previewOverrideHat = null;
          loadout.hat = ht.id;
          storage.save();
          sound.playClick();
        } else if (this.previewOverrideHat === ht.id && storage.spendCoins(ht.cost)) {
          save.unlockedHats.push(ht.id);
          loadout.hat = ht.id;
          this.previewOverrideHat = null;
          storage.save();
          sound.playUnlock();
        } else {
          this.previewOverrideHat = ht.id;
          sound.playClick();
        }
        this.rivalPresetBanner = null;
        this.previewRig.triggerEquipPop();
        this.refreshPreviewAndGrid();
      });

      this.attachCardChoreography(item, hit, index);
      this.gridContainer.add(item);
      } catch (err) {
        recordHatCardFailure(ht.id, err);
      }
    });

    // Dev-only: an empty or short grid is a bug report, not a design choice. Name the
    // hats that failed so the next person does not have to guess from a screenshot.
    if (import.meta.env.DEV && hatCardFailures.length > 0) {
      const seen = new Set<string>();
      const lines = hatCardFailures
        .filter((f) => (seen.has(f.id) ? false : (seen.add(f.id), true)))
        .slice(0, 4)
        .flatMap((f) => [
          `CARD BUILD FAILED: ${f.id} - ${f.message}`,
          ...(f.stack ? [`  at ${f.stack}`] : []),
        ]);
      const errTxt = this.add.text(562, 640, lines.join('\n'), {
        fontFamily: '"Courier New", monospace',
        fontSize: '10px',
        color: '#ff6b81',
        resolution: 2,
        wordWrap: { width: 620 },
      });
      this.gridContainer.add(errTxt);
    }

    if (totalPages > 1) {
      const barY = 652;
      const makeNavBtn = (bx: number, lbl: string, delta: number) => {
        const nc = this.add.container(bx, barY);
        const ng = uiButton(this, 0, 0, 148, 32, 0x48dbfb, 'pill');
        const ico = this.add
          .image(delta < 0 ? -48 : 48, 0, delta < 0 ? 'ui_ico_chev_left' : 'ui_ico_chev_right')
          .setScale(0.68 * HD_SCALE);
        const nt = this.add
          .text(delta < 0 ? 8 : -8, 0, lbl, {
            fontFamily: '"Trebuchet MS", sans-serif',
            fontSize: '12px',
            fontStyle: 'bold',
            color: '#ffffff',
            resolution: 2,
          })
          .setOrigin(0.5);
        const nhit = this.add
          .zone(0, 0, 148, 32)
          .setInteractive({ useHandCursor: true });
        nhit.on('pointerdown', () => {
          sound.playClick();
          this.hatPage = (this.hatPage + delta + totalPages) % totalPages;
          this.refreshPreviewAndGrid();
        });
        nc.add([ng, ico, nt, nhit]);
        this.gridContainer.add(nc);
      };

      makeNavBtn(680, 'PREV PAGE', -1);
      const pageIndicator = this.add
        .text(848, barY, `HATS PAGE ${this.hatPage + 1} / ${totalPages}`, {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '13px',
          fontStyle: 'bold',
          color: '#ffd32a',
          resolution: 2,
        })
        .setOrigin(0.5);
      this.gridContainer.add(pageIndicator);
      makeNavBtn(1016, 'NEXT PAGE', 1);
    }
  }

  private addSkinCard(
    index: number,
    sk: SkinSpec,
    loadout: FighterLoadout,
    unlocked: boolean,
    equipped: boolean
  ): void {
    const cols = 4;
    const col = index % cols;
    const row = Math.floor(index / cols);

    const x = 562 + col * 184;
    const y = 250 + row * 126;

    const tierMeta: Record<SkinSpec['tier'], { hex: number; css: string; tag: string }> = {
      core: { hex: 0x48dbfb, css: '#48dbfb', tag: 'CORE' },
      rare: { hex: 0x2ed573, css: '#2ed573', tag: 'RARE' },
      mythic: { hex: 0xff6b81, css: '#ff85a2', tag: 'MYTHIC' },
    };
    const tMeta = tierMeta[sk.tier];
    const previewingLocked = !unlocked && this.previewOverrideSkin === sk.id;

    const item = this.add.container(x, y);
    const borderCol = equipped
      ? 0x2ed573
      : previewingLocked
      ? 0xff9f43
      : unlocked
      ? tMeta.hex
      : 0xffbe0b;

    const g = uiPanel(this, 0, 0, 170, 118, borderCol, 'card');
    const tagBg = uiPanel(this, 49, -43, 54, 18, tMeta.hex, 'recessed');
    item.add([g, tagBg]);

    const tierTxt = this.add
      .text(49, -43, tMeta.tag, {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '9.5px',
        fontStyle: 'bold',
        color: tMeta.css,
        resolution: 2,
      })
      .setOrigin(0.5);
    item.add(tierTxt);

    // Render live-masked Skin on the player's currently equipped Fighter silhouette!
    const bodyTex = getColoredShapeTexture(
      this,
      loadout.shape,
      loadout.colorHex,
      false,
      false,
      sk.id,
      loadout.accentColorHex
    );
    const bodyImg = this.add
      .image(-50, -11, bodyTex)
      .setScale(0.68 * HD_SCALE);
    const faceImg = this.add
      .image(-50, -12, getFaceTexture(this, loadout.eyeStyle, 'idle'))
      .setScale(0.54 * HD_SCALE);
    item.add([bodyImg, faceImg]);

    const nameTxt = this.add
      .text(-16, -24, sk.name, {
        fontFamily: 'Impact, "Arial Black", "Trebuchet MS", sans-serif',
        fontSize: '13.5px',
        color: '#ffffff',
        stroke: '#0d1020',
        strokeThickness: 3,
        resolution: 2,
      })
      .setOrigin(0, 0.5);
    if (nameTxt.width > 95) {
      nameTxt.setScale(95 / nameTxt.width);
    }
    item.add(nameTxt);

    // Skins tagline: wrap, never chop. The old code hard-sliced the tagline at
    // 34 chars and re-appended a "!", which mangled author-written copy (e.g.
    // "Thin-film holographic interference & pixel prism glints!" became
    // "Thin-film holographic interference & pixel!"). The card has room for
    // three 8.2px lines at the 97px wrap width (~22 chars each), and the
    // longest shipped tagline is 56 chars — so nothing needs to be cut.
    const cleanTag = toMultiline(
      wrapIntoLines(sk.tagline, { maxCharsPerLine: 22, maxLines: 3 })
    );
    const descTxt = this.add
      .text(-16, -10, cleanTag, {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '8.2px',
        fontStyle: 'bold',
        color: '#ffeaa7',
        lineSpacing: 0.5,
        wordWrap: { width: 97 },
        resolution: 2,
      })
      .setOrigin(0, 0);
    item.add(descTxt);

    this.addCardStatusBadge(
      item,
      43,
      equipped,
      unlocked,
      previewingLocked,
      sk.cost
    );

    const hit = this.add
      .zone(0, 0, 170, 118)
      .setInteractive({ useHandCursor: true });
    item.add(hit);
    hit.on('pointerdown', () => {
      const save = storage.get();
      if (unlocked) {
        this.previewOverrideSkin = null;
        loadout.skin = sk.id;
        storage.save();
        sound.playClick();
      } else if (this.previewOverrideSkin === sk.id && storage.spendCoins(sk.cost)) {
        save.unlockedSkins.push(sk.id);
        loadout.skin = sk.id;
        this.previewOverrideSkin = null;
        storage.save();
        sound.playUnlock();
      } else {
        this.previewOverrideSkin = sk.id;
        sound.playClick();
      }
      this.rivalPresetBanner = null;
      this.previewRig.triggerEquipPop();
      this.refreshPreviewAndGrid();
    });

    this.attachCardChoreography(item, hit, index);
    this.gridContainer.add(item);
  }

  private renderColorsTab(loadout: FighterLoadout): void {
    const activeAccent = resolveAccentColorHex(
      loadout.colorHex,
      loadout.accentColorHex
    );
    const primName =
      COLORS.find((c) => c.hex === loadout.colorHex)?.name ?? 'Custom';
    const accName =
      COLORS.find((c) => c.hex === activeAccent)?.name ?? 'Custom';

    // Fresh label registries for this render pass.
    this.colorSwatchBadges = [];
    this.colorChannelLabels = [];

    const makeChannelBtn = (
      bx: number,
      ch: ColorChannel,
      lbl: string,
      dotHex: number
    ) => {
      const active = this.colorChannel === ch;
      const c = this.add.container(bx, 166);
      const g = uiButton(
        this,
        0,
        0,
        346,
        32,
        active ? 0xffbe0b : 0x6c5ce7,
        active ? 'tab_active' : 'pill'
      );
      const dot = this.add
        .image(-148, 0, 'ui_touch_circle')
        .setDisplaySize(17, 17)
        .setTint(dotHex);

      const t = this.add
        .text(8, 0, lbl, {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '12px',
          fontStyle: 'bold',
          color: active ? '#070914' : '#ffffff',
          resolution: 2,
        })
        .setOrigin(0.5);

      const hit = this.add
        .zone(0, 0, 346, 32)
        .setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => {
        sound.playClick();
        this.colorChannel = ch;
        // Update every channel-dependent label on the CURRENT page synchronously,
        // before (and independently of) the full grid rebuild.
        this.syncColorChannelLabels(loadout);
        this.refreshPreviewAndGrid();
      });

      c.add([g, dot, t, hit]);
      this.gridContainer.add(c);
      this.colorChannelLabels.push({ txt: t, bg: g, channel: ch });
    };

    makeChannelBtn(
      664,
      'primary',
      formatChannelButtonLabel('primary', primName),
      loadout.colorHex
    );
    makeChannelBtn(
      1032,
      'accent',
      formatChannelButtonLabel('accent', accName),
      activeAccent
    );

    const previewSkin: SkinPatternId =
      !loadout.skin || loadout.skin === 'solid'
        ? 'tiger_stripes'
        : loadout.skin;

    const perPage = 16;
    const totalPages = Math.max(1, Math.ceil(COLORS.length / perPage));
    this.colorPage = Phaser.Math.Clamp(this.colorPage, 0, totalPages - 1);
    const pageColors = COLORS.slice(
      this.colorPage * perPage,
      (this.colorPage + 1) * perPage
    );

    pageColors.forEach((col, i) => {
      const colIdx = i % 4;
      const rowIdx = Math.floor(i / 4);
      const x = 562 + colIdx * 184;
      const y = 236 + rowIdx * 110;

      const isPrimary = loadout.colorHex === col.hex;
      const isAccent = activeAccent === col.hex;
      const selectedOnActive = isSwatchSelectedOnActiveChannel(
        this.colorChannel,
        isPrimary,
        isAccent
      );

      const samplePrimary =
        this.colorChannel === 'primary' ? col.hex : loadout.colorHex;
      const sampleAccent =
        this.colorChannel === 'accent' ? col.hex : activeAccent;

      // Generalised swatch legibility: dark entries such as `Obsidian Night` get
      // their fill and rim lifted so they stay distinguishable from the dark card
      // body, and the badge label colour is picked by WCAG contrast ratio. This
      // replaces the previous hard-coded `col.hex === 0x22283e` one-off, which
      // only ever fixed a single swatch.
      const contrast = resolveSwatchContrast(col.hex, {
        selected: selectedOnActive,
      });

      const card = this.add.container(x, y);
      const rimHex = selectedOnActive ? 0x2ed573 : contrast.rimHex;
      const cardBg = uiPanel(this, 0, 0, 170, 96, rimHex, 'card');
      card.add(cardBg);

      if (
        this.game.renderer.type === Phaser.WEBGL &&
        this.textures.exists('ui_color_swatch')
      ) {
        const swatch = this.add
          .image(-49, -3, 'ui_color_swatch')
          .setScale(0.76 * HD_SCALE)
          .setTint(contrast.fillHex);
        card.add(swatch);
        if (this.colorChannel === 'accent' || isAccent) {
          const ring = this.add
            .image(-49, -3, 'ui_touch_circle')
            .setDisplaySize(46, 46)
            .setTint(sampleAccent)
            .setAlpha(0.75);
          card.add(ring);
        }
      } else {
        const sampleTex = getColoredShapeTexture(
          this,
          loadout.shape,
          samplePrimary,
          false,
          false,
          this.colorChannel === 'accent' ? previewSkin : (loadout.skin ?? 'solid'),
          sampleAccent
        );
        const img = this.add
          .image(-49, -3, sampleTex)
          .setScale(0.6 * HD_SCALE);
        card.add(img);
      }

      const nameTxt = this.add
        .text(-15, -12, col.name, {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '12px',
          fontStyle: 'bold',
          color: '#ffffff',
          resolution: 2,
        })
        .setOrigin(0, 0.5);
      if (nameTxt.width > 92) {
        nameTxt.setScale(92 / nameTxt.width);
      }
      card.add(nameTxt);

      // Badge copy is a pure function of (channel, isPrimary, isAccent), and the
      // live Text handle is registered so `syncColorChannelLabels()` can rewrite
      // every visible card the instant the channel toggles — no page switch and
      // no dependency on the grid rebuild ordering.
      const roleBadge = formatColorSlotBadge({
        channel: this.colorChannel,
        isPrimary,
        isAccent,
      });

      const statusTxt = this.add
        .text(-15, 12, roleBadge, {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '10.5px',
          fontStyle: 'bold',
          color: contrast.labelCss,
          resolution: 2,
        })
        .setOrigin(0, 0.5);
      card.add(statusTxt);
      this.colorSwatchBadges.push({ txt: statusTxt, hex: col.hex });

      const hit = this.add
        .zone(0, 0, 168, 98)
        .setInteractive({ useHandCursor: true });
      card.add(hit);
      hit.on('pointerdown', () => {
        if (this.colorChannel === 'primary') {
          loadout.colorHex = col.hex;
        } else {
          loadout.accentColorHex = col.hex;
          // If player was using 'solid', auto-equip 'tiger_stripes' (free starter) so accent shows immediately!
          if (!loadout.skin || loadout.skin === 'solid') {
            loadout.skin = 'tiger_stripes';
          }
        }
        this.rivalPresetBanner = null;
        storage.save();
        sound.playClick();
        this.previewRig.triggerEquipPop();
        // Equipping a colour changes which swatches are `★ PRIMARY BODY` /
        // `◆ ACCENT COLOR`, so refresh every visible badge on this page at once.
        this.syncColorChannelLabels(loadout);
        this.refreshPreviewAndGrid();
      });

      this.attachCardChoreography(card, hit, i);
      this.gridContainer.add(card);
    });

    if (totalPages > 1) {
      const prevBtn = this.makePill(
        684,
        652,
        136,
        28,
        0x243163,
        'PALETTE 1 (16)',
        () => {
          this.colorPage = 0;
          this.refreshPreviewAndGrid();
        },
        'ui_ico_back'
      );
      const nextBtn = this.makePill(
        1012,
        652,
        154,
        28,
        this.colorPage === 1 ? 0x1e8449 : 0x2c3e80,
        'NEW COLORS 2 (16)',
        () => {
          this.colorPage = this.colorPage === 0 ? 1 : 0;
          this.refreshPreviewAndGrid();
        },
        'ui_ico_play'
      );
      const pageTxt = this.add
        .text(
          848,
          652,
          `PAGE ${this.colorPage + 1} / ${totalPages} • ${COLORS.length} COLORS`,
          {
            fontFamily: '"Trebuchet MS", sans-serif',
            fontSize: '11.5px',
            fontStyle: 'bold',
            color: '#ffd32a',
            resolution: 2,
          }
        )
        .setOrigin(0.5);
      this.gridContainer.add([prevBtn, nextBtn, pageTxt]);
    }
  }

  /**
   * Rewrite every channel-dependent label on the `COLORS` tab in place.
   *
   * Called synchronously from the channel toggle and from a swatch selection, so
   * all visible cards on the CURRENT page flip their `SET BODY` / `SET ACCENT`
   * badge — and both channel buttons flip their active state — on the very same
   * frame as the click. A full grid rebuild follows immediately afterwards; this
   * method makes the sync guarantee structural rather than something that merely
   * falls out of rebuild ordering, so it keeps holding if the colour grid is ever
   * moved onto the pooled-slot fast path that the other tabs already use.
   */
  private syncColorChannelLabels(loadout: FighterLoadout): void {
    const activeAccent = resolveAccentColorHex(
      loadout.colorHex,
      loadout.accentColorHex
    );

    // 1. Channel toggle buttons: the active one is amber with ink-dark text.
    for (const entry of this.colorChannelLabels) {
      if (!entry.txt.active) continue;
      const active = entry.channel === this.colorChannel;
      entry.txt.setColor(active ? '#070914' : '#ffffff');
      entry.bg
        .setTexture(
          getExactButtonTex(
            this,
            346,
            32,
            active ? 0xffbe0b : 0x6c5ce7,
            active ? 'tab_active' : 'pill'
          )
        )
        .setScale(HD_SCALE);
    }

    // 2. Every visible swatch badge on the current page.
    for (const badge of this.colorSwatchBadges) {
      if (!badge.txt.active) continue;
      const isPrimary = loadout.colorHex === badge.hex;
      const isAccent = activeAccent === badge.hex;
      const selected = isSwatchSelectedOnActiveChannel(
        this.colorChannel,
        isPrimary,
        isAccent
      );
      badge.txt.setText(
        formatColorSlotBadge({
          channel: this.colorChannel,
          isPrimary,
          isAccent,
        })
      );
      badge.txt.setColor(
        resolveSwatchContrast(badge.hex, { selected }).labelCss
      );
    }
  }

  private renderRosterTab(
    loadout: FighterLoadout,
    unlockedShapes: ShapeId[]
  ): void {
    const filters: { id: ClassFilter; label: string; color: number }[] = [
      { id: 'all', label: 'ALL (20)', color: 0xffd32a },
      { id: 'heavy', label: 'HEAVY (5)', color: 0xff6b81 },
      { id: 'speed', label: 'SPEED (5)', color: 0x48dbfb },
      { id: 'bounce', label: 'BOUNCE (5)', color: 0x2ed573 },
      { id: 'tech', label: 'TECH (5)', color: 0xa55eea },
    ];

    filters.forEach((flt, idx) => {
      const fx = 542 + idx * 146;
      const fy = 168;
      const active = this.rosterFilter === flt.id;
      const fc = this.add.container(fx, fy);
      const fg = uiButton(this, 0, 0, 134, 30, flt.color, active ? 'tab_active' : 'pill');
      const ft = this.add
        .text(0, 0, flt.label, {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '11.5px',
          fontStyle: 'bold',
          color: active ? '#070914' : '#ffffff',
          resolution: 2,
        })
        .setOrigin(0.5);
      const fhit = this.add
        .zone(0, 0, 134, 30)
        .setInteractive({ useHandCursor: true });
      fhit.on('pointerdown', () => {
        sound.playClick();
        this.rosterFilter = flt.id;
        this.rosterPage = 0;
        this.refreshPreviewAndGrid();
      });
      fc.add([fg, ft, fhit]);
      this.gridContainer.add(fc);
    });

    const filtered =
      this.rosterFilter === 'all'
        ? SHAPES
        : SHAPES.filter((s) => s.archetypeClass === this.rosterFilter);

    const perPage = 12; // Clean 4x3 large showcase cards!
    const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
    this.rosterPage = Phaser.Math.Clamp(this.rosterPage, 0, totalPages - 1);

    const slice = filtered.slice(
      this.rosterPage * perPage,
      (this.rosterPage + 1) * perPage
    );

    slice.forEach((sh, idx) => {
      const unlocked = unlockedShapes.includes(sh.id);
      const equipped = loadout.shape === sh.id;
      this.addRosterCard(idx, sh, loadout, unlocked, equipped);
    });

    if (totalPages > 1) {
      const barY = 652;
      const makeNavBtn = (bx: number, lbl: string, delta: number) => {
        const nc = this.add.container(bx, barY);
        const ng = uiButton(this, 0, 0, 148, 32, 0x48dbfb, 'pill');
        const ico = this.add
          .image(delta < 0 ? -48 : 48, 0, delta < 0 ? 'ui_ico_chev_left' : 'ui_ico_chev_right')
          .setScale(0.68 * HD_SCALE);
        const nt = this.add
          .text(delta < 0 ? 8 : -8, 0, lbl, {
            fontFamily: '"Trebuchet MS", sans-serif',
            fontSize: '12px',
            fontStyle: 'bold',
            color: '#ffffff',
            resolution: 2,
          })
          .setOrigin(0.5);
        const nhit = this.add
          .zone(0, 0, 148, 32)
          .setInteractive({ useHandCursor: true });
        nhit.on('pointerdown', () => {
          sound.playClick();
          this.rosterPage = (this.rosterPage + delta + totalPages) % totalPages;
          this.refreshPreviewAndGrid();
        });
        nc.add([ng, ico, nt, nhit]);
        this.gridContainer.add(nc);
      };

      makeNavBtn(680, 'PREV PAGE', -1);
      const pageIndicator = this.add
        .text(848, barY, `ROSTER PAGE ${this.rosterPage + 1} / ${totalPages}`, {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '13px',
          fontStyle: 'bold',
          color: '#ffd32a',
          resolution: 2,
        })
        .setOrigin(0.5);
      this.gridContainer.add(pageIndicator);
      makeNavBtn(1016, 'NEXT PAGE', 1);
    }
  }

  private addRosterCard(
    index: number,
    sh: ShapeSpec,
    loadout: FighterLoadout,
    unlocked: boolean,
    equipped: boolean
  ): void {
    const cols = 4;
    const col = index % cols;
    const row = Math.floor(index / cols);

    const x = 562 + col * 184;
    const y = 250 + row * 126;

    const classColors: Record<FighterClass, { hex: number; css: string; tag: string }> = {
      heavy: { hex: 0xff6b81, css: '#ff6b81', tag: 'HEAVY' },
      speed: { hex: 0x48dbfb, css: '#48dbfb', tag: 'SPEED' },
      bounce: { hex: 0x2ed573, css: '#2ed573', tag: 'BOUNCE' },
      tech: { hex: 0xa55eea, css: '#d29bfe', tag: 'TECH' },
    };
    const cMeta = classColors[sh.archetypeClass];
    const previewingLocked = !unlocked && this.previewOverrideShape === sh.id;

    const item = this.add.container(x, y);
    const borderCol = equipped
      ? 0x2ed573
      : previewingLocked
      ? 0xff9f43
      : unlocked
      ? cMeta.hex
      : 0xffbe0b;

    const g = uiPanel(this, 0, 0, 170, 118, borderCol, 'card');
    const tagBg = uiPanel(this, 50, -43, 52, 18, cMeta.hex, 'recessed');
    item.add([g, tagBg]);

    const classTxt = this.add
      .text(50, -43, cMeta.tag, {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '9.5px',
        fontStyle: 'bold',
        color: cMeta.css,
        resolution: 2,
      })
      .setOrigin(0.5);
    item.add(classTxt);

    // Large 0.71x HD Fighter Silhouette + Live Skin & Mini Face Overlay!
    const bodyTex = getColoredShapeTexture(
      this,
      sh.id,
      loadout.colorHex,
      false,
      false,
      loadout.skin,
      loadout.accentColorHex
    );
    const bodyImg = this.add
      .image(-49, -11, bodyTex)
      .setScale(0.71 * HD_SCALE);
    const faceImg = this.add
      .image(-49, -12, getFaceTexture(this, loadout.eyeStyle, 'idle'))
      .setScale(0.57 * HD_SCALE);
    item.add([bodyImg, faceImg]);

    const nameTxt = this.add
      .text(-13, -18, sh.name, {
        fontFamily: 'Impact, "Arial Black", "Trebuchet MS", sans-serif',
        fontSize: '14.5px',
        color: '#ffffff',
        stroke: '#0d1020',
        strokeThickness: 3,
        resolution: 2,
      })
      .setOrigin(0, 0.5);
    item.add(nameTxt);

    const passiveTxt = this.add
      .text(-13, 3, sh.passiveName, {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '9.5px',
        fontStyle: 'bold',
        color: '#ffeaa7',
        resolution: 2,
      })
      .setOrigin(0, 0.5);
    item.add(passiveTxt);

    this.addCardStatusBadge(
      item,
      39,
      equipped,
      unlocked,
      previewingLocked,
      sh.cost
    );

    const hit = this.add
      .zone(0, 0, 168, 114)
      .setInteractive({ useHandCursor: true });
    item.add(hit);
    hit.on('pointerdown', () => {
      const save = storage.get();
      if (unlocked) {
        this.previewOverrideShape = null;
        loadout.shape = sh.id;
        storage.save();
        sound.playClick();
      } else if (this.previewOverrideShape === sh.id && storage.spendCoins(sh.cost)) {
        // Second tap unlocks & equips; first tap lets player preview free on stage!
        save.unlockedShapes.push(sh.id);
        loadout.shape = sh.id;
        this.previewOverrideShape = null;
        storage.save();
        sound.playUnlock();
      } else {
        this.previewOverrideShape = sh.id;
        sound.playClick();
      }
      this.rivalPresetBanner = null;
      this.previewRig.triggerEquipPop();
      this.refreshPreviewAndGrid();
    });

    this.attachCardChoreography(item, hit, index);
    this.gridContainer.add(item);
  }

  private addArsenalGridItem(
    index: number,
    title: string,
    barLabel: string,
    accentHex: number,
    selected: boolean,
    onSelect: () => void,
    iconTex: string
  ): void {
    const cols = 4;
    const col = index % cols;
    const row = Math.floor(index / cols);

    const x = 562 + col * 184;
    const y = 204 + row * 116;

    const item = this.add.container(x, y);
    const borderCol = selected ? 0x2ed573 : accentHex;
    const cardBg = uiPanel(this, 0, 0, 170, 104, borderCol, 'card');
    item.add(cardBg);

    // Weapon icon is nudged up and capped slightly smaller so the name block can
    // use two full lines without colliding with the charge-badge row.
    const img = this.add.image(0, -22, iconTex);
    const maxDim = Math.max(img.width, img.height, 1);
    img.setScale(Math.min(HD_SCALE * 1.12, 56 / maxDim));
    item.add(img);

    // Weapon names wrap onto up to two BALANCED lines instead of being sliced at
    // 24 characters with an ellipsis. This is what previously rendered
    // `HYDRA-4 MICRO-MISSILE P…`, `MK-14 TRACKER SMART-C…`,
    // `GAU-8 VULCAN ROTARY GA…`, `MURAMASA GUNBLADE REVO…` and
    // `CHAMPIONSHIP BOXING GLOV…`; all five now show in full.
    const nameLines = balanceTwoLines(title, 24);
    const singleLine = nameLines.length <= 1;
    const nameTxt = this.add
      .text(0, singleLine ? 16 : 9, toMultiline(nameLines), {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: singleLine ? (title.length > 18 ? '9.8px' : '11px') : '9.5px',
        fontStyle: 'bold',
        color: '#ffffff',
        align: 'center',
        lineSpacing: 1,
        resolution: 2,
      })
      .setOrigin(0.5, singleLine ? 0.5 : 0);
    // Final safety net: if a name is still wider than the card, shrink the glyphs
    // rather than truncate them. Nothing in ARSENAL ever ends in `…` again.
    if (nameTxt.width > 158) {
      nameTxt.setScale(158 / nameTxt.width);
    }
    item.add(nameTxt);

    const badgeTxt = this.add
      .text(0, 41, selected ? `★ PREVIEWING (${barLabel})` : `${barLabel} • TEST`, {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: selected ? '#2ed573' : '#ffd32a',
        resolution: 2,
      })
      .setOrigin(0.5);
    item.add(badgeTxt);

    const hit = this.add
      .zone(0, 0, 168, 102)
      .setInteractive({ useHandCursor: true });
    item.add(hit);
    hit.on('pointerdown', () => onSelect());
    this.attachCardChoreography(item, hit, index);
    this.gridContainer.add(item);
  }

  private addGridItem(
    index: number,
    title: string,
    cost: number,
    unlocked: boolean,
    equipped: boolean,
    onSelect: () => void,
    iconTex?: string,
    iconScale = 0.5
  ): void {
    const cols = 4;
    const col = index % cols;
    const row = Math.floor(index / cols);

    const x = 562 + col * 184;
    const y = 216 + row * 124;
    const borderCol = equipped
      ? 0x2ed573
      : unlocked
      ? 0x48dbfb
      : 0xffbe0b;

    // Reusable 16-slot Locker Card Pool (#002): zero allocation/GC on tab switches!
    let slot = this.pooledCardSlots[index];
    if (!slot && index < 16) {
      const root = this.add.container(x, y);
      const cardBg = uiPanel(this, 0, 0, 168, 112, borderCol, 'card');
      const iconImg = this.add.image(0, -18, 'p_spark').setVisible(false);
      const nameTxt = this.add
        .text(0, 16, '', {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '11.5px',
          fontStyle: 'bold',
          color: '#ffffff',
          align: 'center',
          resolution: 2,
        })
        .setOrigin(0.5);
      const statusTxt = this.add
        .text(0, 39, '', {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '10.5px',
          fontStyle: 'bold',
          color: '#ffd32a',
          resolution: 2,
        })
        .setOrigin(0.5);
      const statusIco = this.add.image(0, 39, 'ui_coin').setVisible(false);
      const hit = this.add.zone(0, 0, 168, 112).setInteractive({ useHandCursor: true });
      root.add([cardBg, iconImg, nameTxt, statusTxt, statusIco, hit]);
      this.pooledSlotContainer.add(root);
      const newSlot = {
        root,
        cardBg,
        iconImg,
        nameTxt,
        statusTxt,
        statusIco,
        hit,
        onSelect: () => {},
      };
      hit.on('pointerdown', () => newSlot.onSelect());
      this.attachCardChoreography(root, hit, index);
      this.pooledCardSlots[index] = newSlot;
      slot = newSlot;
    }

    if (slot) {
      slot.onSelect = onSelect;
      slot.root.setPosition(x, y).setScale(1).setAlpha(1).setVisible(true);
      slot.cardBg
        .setTexture(getExactPanelTex(this, 168, 112, borderCol, 'card'))
        .setScale(HD_SCALE)
        .setAlpha(1);
      if (iconTex) {
        slot.iconImg.setTexture(iconTex).setScale(iconScale * HD_SCALE).setVisible(true);
      } else {
        slot.iconImg.setVisible(false);
      }
      slot.nameTxt.setText(title).setY(iconTex ? 16 : -8);
      const statusStr = equipped ? 'EQUIPPED' : unlocked ? 'TAP TO EQUIP' : `PREVIEW • ${cost}`;
      const icoKey = equipped ? 'ui_ico_check' : !unlocked ? 'ui_ico_lock' : null;
      slot.statusTxt
        .setText(statusStr)
        .setColor(equipped ? '#2ed573' : unlocked ? '#70e1f5' : '#ffd32a')
        .setX(icoKey ? 9 : 0);
      if (icoKey && this.textures.exists(icoKey)) {
        slot.statusIco
          .setTexture(icoKey)
          .setPosition(slot.statusTxt.x - slot.statusTxt.width * 0.5 - 11, 39)
          .setScale(0.68 * HD_SCALE)
          .setVisible(true);
      } else {
        slot.statusIco.setVisible(false);
      }
      return;
    }

    const item = this.add.container(x, y);
    const cardBg = uiPanel(this, 0, 0, 168, 112, borderCol, 'card');
    item.add(cardBg);

    if (iconTex) {
      const img = this.add.image(0, -18, iconTex).setScale(iconScale * HD_SCALE);
      item.add(img);
    }

    const nameTxt = this.add
      .text(0, iconTex ? 16 : -8, title, {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '11.5px',
        fontStyle: 'bold',
        color: '#ffffff',
        align: 'center',
        resolution: 2,
      })
      .setOrigin(0.5);
    item.add(nameTxt);

    this.addCardStatusBadge(item, 39, equipped, unlocked, false, cost);

    const hit = this.add
      .zone(0, 0, 164, 110)
      .setInteractive({ useHandCursor: true });
    item.add(hit);

    hit.on('pointerdown', () => onSelect());
    this.attachCardChoreography(item, hit, index);
    this.gridContainer.add(item);
  }

  private addCardStatusBadge(
    item: Phaser.GameObjects.Container,
    y: number,
    equipped: boolean,
    unlocked: boolean,
    previewingLocked: boolean,
    cost: number
  ): void {
    const statusStr = equipped
      ? 'EQUIPPED'
      : unlocked
      ? 'TAP TO EQUIP'
      : previewingLocked
      ? `BUY FOR ${cost}`
      : `PREVIEW • ${cost}`;

    const iconKey = equipped
      ? 'ui_ico_check'
      : !unlocked
      ? previewingLocked
        ? 'ui_coin'
        : 'ui_ico_lock'
      : null;

    const statusTxt = this.add
      .text(iconKey ? 9 : 0, y, statusStr, {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: equipped ? '#2ed573' : unlocked ? '#70e1f5' : '#ffd32a',
        resolution: 2,
      })
      .setOrigin(0.5);
    item.add(statusTxt);

    if (iconKey && this.textures.exists(iconKey)) {
      const ico = this.add
        .image(
          statusTxt.x - statusTxt.width * 0.5 - 11,
          y,
          iconKey
        )
        .setScale((iconKey === 'ui_coin' ? 0.52 : 0.68) * HD_SCALE);
      item.add(ico);
    }
  }

  private makeCategoryTab(
    x: number,
    y: number,
    label: string,
    id: TabCategory,
    iconKey: string
  ): void {
    const c = this.add.container(x, y);
    const bg = uiButton(this, 0, 0, 88, 36, 0x6c5ce7, 'tab_idle');

    const ico = this.add
      .image(id === 'arsenal' ? -29 : -27, 0, iconKey)
      .setScale(0.72 * HD_SCALE);

    const t = this.add
      .text(id === 'arsenal' ? 10 : 8, 0, label, {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: id === 'arsenal' ? '9.8px' : '10.5px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#070914',
        strokeThickness: 3,
        resolution: 2,
      })
      .setOrigin(0.5);
    this.categoryTabs.set(id, { bg, lbl: t });

    const hit = this.add
      .zone(0, 0, 88, 38)
      .setInteractive({ useHandCursor: true });
    c.add([bg, ico, t, hit]);
    this.uiRoot.add(c);

    hit.on('pointerover', () => {
      this.tweens.killTweensOf(c);
      this.tweens.add({
        targets: c,
        scaleX: 1.07,
        scaleY: 1.07,
        y: y - 2,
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
        y,
        duration: 140,
        ease: 'Quad.easeOut',
      });
    });
    hit.on('pointerdown', () => {
      sound.playClick();
      this.activeTab = id;
      if (id !== 'shape') this.previewOverrideShape = null;
      if (id !== 'skin') this.previewOverrideSkin = null;
      if (id !== 'aura') this.previewOverrideAura = null;
      this.refreshPreviewAndGrid();
    });
  }

  private makePill(
    x: number,
    y: number,
    w: number,
    h: number,
    fillHex: number,
    label: string,
    onClick: () => void,
    iconKey?: string
  ): Phaser.GameObjects.Container {
    const c = this.add.container(x, y);
    const isBrightCta = fillHex === 0xff4757 || fillHex === 0x2ed573 || fillHex === 0x1e8449;
    const accentHex =
      fillHex === 0x24345c || fillHex === 0x243163 || fillHex === 0x2c3e80 || fillHex === 0x2f3b7c
        ? 0x48dbfb
        : fillHex === 0x18607a
        ? 0x00f5d4
        : fillHex === 0x5f27cd
        ? 0xa55eea
        : fillHex;
    const g = uiButton(this, 0, 0, w, h, accentHex, isBrightCta ? 'cta' : 'pill');

    const hasIcon = Boolean(iconKey && this.textures.exists(iconKey));
    const t = this.add
      .text(hasIcon ? 11 : 0, isBrightCta ? -1 : 0, label, {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: isBrightCta ? '#070914' : undefined,
        strokeThickness: isBrightCta ? 3.5 : 0,
        resolution: 2,
      })
      .setOrigin(0.5);

    c.add([g, t]);
    if (hasIcon && iconKey) {
      const ico = this.add
        .image(t.x - t.width * 0.5 - 13, 0, iconKey)
        .setScale(0.74 * HD_SCALE);
      c.add(ico);
    }

    const hit = this.add
      .zone(0, 0, w, h)
      .setInteractive({ useHandCursor: true });
    c.add(hit);
    this.uiRoot.add(c);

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
      this.tweens.killTweensOf(c);
      c.setScale(0.94);
      this.tweens.add({
        targets: c,
        scaleX: 1,
        scaleY: 1,
        duration: 180,
        ease: 'Back.easeOut',
      });
      onClick();
    });
    return c;
  }

  update(_time: number, dt: number): void {
    const dtSec = dt * 0.001;
    if (this.turntableOuter) this.turntableOuter.rotation += dtSec * 0.72;
    if (this.turntableInner) this.turntableInner.rotation -= dtSec * 1.15;

    const activePreviewWep =
      this.previewWeaponIdx < WEAPON_LIST.length
        ? WEAPON_LIST[this.previewWeaponIdx]
        : null;
    const isLongBlade =
      Boolean(
        activePreviewWep &&
          (activePreviewWep.id === 'katana' ||
            activePreviewWep.id === 'saber' ||
            activePreviewWep.id === 'mage_staff' ||
            activePreviewWep.id === 'sword' ||
            activePreviewWep.id === 'staff')
      );
    const previewX = isLongBlade ? 190 : 212;
    const previewScale = isLongBlade ? 1.28 : 1.46;

    this.previewRig.update(
      dt,
      previewX,
      254,
      0,
      1,
      -0.1,
      1,
      this.previewShield,
      1,
      previewScale,
      false
    );
  }
}
