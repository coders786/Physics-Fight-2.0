import Phaser from 'phaser';
import { getAuraSpec, getHatSpec } from '../data/catalog';
import {
  getColoredShapeTexture,
  getFaceTexture,
  getHandTexture,
  getHatTexture,
  getHeadPlateTexture,
  HAT_ORIGIN_Y,
  HD_SCALE,
} from '../gfx/ProceduralTextures';
import {
  computeGeometricHatAnchor,
  evalContourProfileY,
  getShapeCrownGeometry,
} from '../gfx/HatGeometryEngine';

import {
  AuraId,
  EyeExpression,
  FighterLoadout,
  ShapeId,
  WeaponId,
} from '../types';
import {
  RIG_BODY_ORDER,
  RIG_ROOT_ORDER,
  flattenRigOrder,
  type RigElementKey,
} from '../gfx/CosmeticLayerStack';

export interface ShapeHeadFit {
  crownX: number;
  crownY: number;
  crownScaleX: number;
  crownScaleY: number;
  crownTilt: number;
  faceX: number;
  faceY: number;
  faceScale: number;
  headPlate: 'wide' | 'compact' | null;
}

/**
 * Exact per-shape crown & head/visor mounting table calibrated to every single
 * silhouette in `traceShapePath` (all 20 playable shapes + `boss_octa`).
 */
export const SHAPE_HEAD_FIT: Record<ShapeId | 'boss_octa', ShapeHeadFit> = {
  square: {
    crownX: 0,
    crownY: -27.5,
    crownScaleX: 0.98,
    crownScaleY: 0.96,
    crownTilt: 0,
    faceX: 0,
    faceY: -1,
    faceScale: 0.96,
    headPlate: null,
  },
  circle: {
    crownX: 0,
    crownY: -25.5,
    crownScaleX: 0.95,
    crownScaleY: 0.95,
    crownTilt: 0,
    faceX: 0,
    faceY: -1,
    faceScale: 0.96,
    headPlate: null,
  },
  pentagon: {
    crownX: 0,
    crownY: -24.5,
    crownScaleX: 0.90,
    crownScaleY: 0.92,
    crownTilt: 0,
    faceX: 0,
    faceY: 3.0,
    faceScale: 0.95,
    headPlate: null,
  },
  hexagon: {
    crownX: 0,
    crownY: -27.5,
    crownScaleX: 0.90,
    crownScaleY: 0.92,
    crownTilt: 0,
    faceX: 0,
    faceY: 0,
    faceScale: 0.94,
    headPlate: null,
  },
  octagon: {
    crownX: 0,
    crownY: -29.5,
    crownScaleX: 0.98,
    crownScaleY: 0.96,
    crownTilt: 0,
    faceX: 0,
    faceY: -1,
    faceScale: 1.0,
    headPlate: null,
  },
  triangle: {
    crownX: 0,
    crownY: -22.0,
    crownScaleX: 0.82,
    crownScaleY: 0.88,
    crownTilt: 0,
    faceX: 0,
    faceY: 6.5,
    faceScale: 0.84,
    headPlate: null,
  },
  diamond: {
    crownX: 0,
    crownY: -22.0,
    crownScaleX: 0.84,
    crownScaleY: 0.88,
    crownTilt: 0,
    faceX: 0,
    faceY: 0.5,
    faceScale: 0.88,
    headPlate: null,
  },
  star: {
    crownX: 0,
    crownY: -24.0,
    crownScaleX: 0.86,
    crownScaleY: 0.88,
    crownTilt: 0,
    faceX: 0,
    faceY: 0.5,
    faceScale: 0.84,
    headPlate: null,
  },
  capsule: {
    crownX: 0,
    crownY: -28.5,
    crownScaleX: 0.84,
    crownScaleY: 0.90,
    crownTilt: 0,
    faceX: 0,
    faceY: -4.5,
    faceScale: 0.86,
    headPlate: null,
  },
  crescent: {
    crownX: -4.5,
    crownY: -27.5,
    crownScaleX: 0.84,
    crownScaleY: 0.88,
    crownTilt: -0.10,
    faceX: -9.5,
    faceY: 0,
    faceScale: 0.76,
    headPlate: null,
  },
  heart: {
    crownX: 0,
    crownY: -25.5,
    crownScaleX: 0.96,
    crownScaleY: 0.94,
    crownTilt: 0,
    faceX: 0,
    faceY: -1.5,
    faceScale: 0.90,
    headPlate: null,
  },
  cross: {
    crownX: 0,
    crownY: -30.5,
    crownScaleX: 0.74,
    crownScaleY: 0.82,
    crownTilt: 0,
    faceX: 0,
    faceY: -1,
    faceScale: 0.80,
    headPlate: 'compact',
  },
  donut: {
    crownX: 0,
    crownY: -27.0,
    crownScaleX: 0.94,
    crownScaleY: 0.94,
    crownTilt: 0,
    faceX: 0,
    faceY: -1,
    faceScale: 0.88,
    headPlate: 'wide',
  },
  slime: {
    crownX: 0,
    crownY: -27.0,
    crownScaleX: 0.88,
    crownScaleY: 0.90,
    crownTilt: 0,
    faceX: 0,
    faceY: 3.5,
    faceScale: 0.95,
    headPlate: null,
  },
  ghost: {
    crownX: 0,
    crownY: -31.0,
    crownScaleX: 0.88,
    crownScaleY: 0.90,
    crownTilt: 0,
    faceX: 0,
    faceY: -3.5,
    faceScale: 0.92,
    headPlate: null,
  },
  crystal: {
    crownX: 0,
    crownY: -24.5,
    crownScaleX: 0.82,
    crownScaleY: 0.86,
    crownTilt: 0,
    faceX: 0,
    faceY: -1.5,
    faceScale: 0.84,
    headPlate: null,
  },
  lightning: {
    crownX: 6.5,
    crownY: -32.0,
    crownScaleX: 0.80,
    crownScaleY: 0.84,
    crownTilt: 0.08,
    faceX: -0.5,
    faceY: -1,
    faceScale: 0.76,
    headPlate: 'compact',
  },
  anvil: {
    crownX: 5.5,
    crownY: -25.8,
    crownScaleX: 0.96,
    crownScaleY: 0.94,
    crownTilt: 0,
    faceX: 2.5,
    faceY: -12.5,
    faceScale: 0.78,
    headPlate: null,
  },
  cog: {
    crownX: 0,
    crownY: -29.5,
    crownScaleX: 0.92,
    crownScaleY: 0.92,
    crownTilt: 0,
    faceX: 0,
    faceY: 0,
    faceScale: 0.86,
    headPlate: null,
  },
  shuriken_body: {
    crownX: 0,
    crownY: -22.5,
    crownScaleX: 0.88,
    crownScaleY: 0.88,
    crownTilt: 0,
    faceX: 0,
    faceY: 0,
    faceScale: 0.82,
    headPlate: 'compact',
  },
  boss_octa: {
    crownX: 0,
    crownY: -61.5,
    crownScaleX: 1.72,
    crownScaleY: 1.68,
    crownTilt: 0,
    faceX: 0,
    faceY: -4,
    faceScale: 1.62,
    headPlate: null,
  },
};

export class ExpressiveRig {
  public readonly root: Phaser.GameObjects.Container;
  public readonly bodyVisual: Phaser.GameObjects.Container;
  public readonly bodySprite: Phaser.GameObjects.Image;

  private scene: Phaser.Scene;
  private headPlateSprite: Phaser.GameObjects.Image;
  private faceSprite: Phaser.GameObjects.Image;
  private hatUnderGlow: Phaser.GameObjects.Image;
  private hatSprite: Phaser.GameObjects.Image;
  private hatAnimOverlay: Phaser.GameObjects.Image;
  private hatMotes: Phaser.GameObjects.Image[] = [];
  private dizzyHalo: Phaser.GameObjects.Image;
  private iceCubeSprite: Phaser.GameObjects.Image;
  private magnetRing: Phaser.GameObjects.Image;
  private shieldSprite: Phaser.GameObjects.Image;
  private shieldCrackSprite: Phaser.GameObjects.Image;
  private overdriveRing: Phaser.GameObjects.Image;
  private leftHand: Phaser.GameObjects.Image;
  private rightHand: Phaser.GameObjects.Image;
  private weaponGlowSprite: Phaser.GameObjects.Image;
  private heldWeapon: Phaser.GameObjects.Image;
  private aimSight: Phaser.GameObjects.Image;
  private auraGroundSigil: Phaser.GameObjects.Image;
  private auraBackShroud: Phaser.GameObjects.Image;
  private auraInnerFlare: Phaser.GameObjects.Image;
  private auraBackMotes: Phaser.GameObjects.Image[] = [];
  private auraFrontMotes: Phaser.GameObjects.Image[] = [];
  private currentWeaponId: WeaponId | null = null;

  private loadout: FighterLoadout;
  private isBoss: boolean;
  private showAimSight: boolean;
  private wasShieldActive = false;
  private shieldStartupMs = 0;
  private expression: EyeExpression = 'idle';
  private lastFaceKey = '';
  private lastWeaponFlipY = false;
  private blinkTimer = 1800;
  private isBlinking = false;
  private punchOffset = 0;
  private leftPunchOffset = 0;
  private weaponSwingAngle = 0;
  private weaponSpinAngle = 0;
  private gunRecoilOffset = 0;
  private gunRecoilVel = 0;
  private gunBarrelClimb = 0;
  private gunBarrelClimbVel = 0;
  private gunStretch = 0;
  private gunEquipSpin = 0;
  private wobblePhase = Math.random() * Math.PI * 2;

  // Secondary-Motion Spring Physics & Multi-Layer Animation State
  private prevWorldX: number;
  private prevWorldY: number;
  private prevVelY = 0;
  private hatSpringY = 0;
  private hatSpringVelY = 0;
  private hatSpringRot = 0;
  private hatSpringVelRot = 0;
  // Gravity-based hat settling physics — hats physically fall and rest on each crown!
  private hatPhysY = 0;          // physics offset from resting anchor Y
  private hatPhysVelY = 0;       // vertical falling velocity (px/sec)
  private hatPhysFalling = true; // whether the hat is still dropping onto the crown
  private readonly HAT_GRAVITY = 950; // px/sec^2 — real-world gravity scale
  private readonly HAT_CONTACT_DAMP = 0.15; // energy kept on contact (bounciness)
  private faceLeadX = 0;
  private faceLeadY = 0;
  private gazeSaccadeX = 0;
  private gazeSaccadeY = 0;
  private saccadeTimer = 900;
  private showoffSpinAngle = 0;
  private showoffLiftY = 0;
  private winkHoldTimer = 0;
  private propellerAngle = 0;

  // 1.0s (1,000ms) 3-Phase Physical Hit Reaction State (Crunch -> Recoil Lean -> Shake-Off)
  private hitReactionMs = 0;
  private hitReactionTotalMs = 1000;
  private hitReactionDirX = 0;
  private hitReactionDirY = -1;
  private hitReactionIntensity = 0;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    loadout: FighterLoadout,
    isBoss = false,
    showAimSight = true
  ) {
    this.scene = scene;
    this.loadout = { ...loadout };
    this.isBoss = isBoss;
    this.showAimSight = showAimSight;
    this.prevWorldX = x;
    this.prevWorldY = y;

    this.root = scene.add.container(x, y);
    this.root.setDepth(20);

    this.overdriveRing = scene.add
      .image(0, 0, 'p_ring')
      .setTint(0xffd32a)
      .setAlpha(0)
      .setScale((isBoss ? 1.7 : 0.92) * HD_SCALE);

    this.magnetRing = scene.add
      .image(0, 0, 'p_ring')
      .setTint(0xff4757)
      .setVisible(false)
      .setScale((isBoss ? 1.8 : 1.05) * HD_SCALE);

    this.shieldSprite = scene.add
      .image(
        0,
        0,
        scene.textures.exists('fx_aegis_buckler') ? 'fx_aegis_buckler' : 'fx_shield'
      )
      .setVisible(false)
      .setScale((isBoss ? 1.65 : 1.04) * HD_SCALE);

    this.shieldCrackSprite = scene.add
      .image(
        0,
        0,
        scene.textures.exists('fx_aegis_crack') ? 'fx_aegis_crack' : 'p_ring'
      )
      .setVisible(false)
      .setScale((isBoss ? 1.65 : 1.04) * HD_SCALE);

    this.bodyVisual = scene.add.container(0, 0);

    const texKey = getColoredShapeTexture(
      scene,
      loadout.shape,
      loadout.colorHex,
      isBoss,
      false,
      loadout.skin,
      loadout.accentColorHex
    );
    this.bodySprite = scene.add.image(0, 0, texKey).setScale(HD_SCALE);

    const fit = this.getHeadFit();

    const plateKey = fit.headPlate
      ? getHeadPlateTexture(scene, loadout.colorHex, fit.headPlate === 'compact')
      : 'ui_bar_white';
    this.headPlateSprite = scene.add
      .image(fit.faceX, fit.faceY, plateKey)
      .setVisible(Boolean(fit.headPlate))
      .setScale(HD_SCALE);

    const faceKey = getFaceTexture(scene, loadout.eyeStyle, 'idle');
    this.lastFaceKey = faceKey;
    this.faceSprite = scene.add
      .image(fit.faceX, fit.faceY, faceKey)
      .setScale(fit.faceScale * HD_SCALE);
    this.faceLeadX = fit.faceX;
    this.faceLeadY = fit.faceY;

    this.hatUnderGlow = scene.add
      .image(0, 0, scene.textures.exists('fx_proj_glow') ? 'fx_proj_glow' : 'p_spark')
      .setBlendMode(Phaser.BlendModes.ADD)
      .setVisible(false)
      .setScale(HD_SCALE);

    const hatKey = getHatTexture(scene, loadout.hat, loadout.shape);
    const hatAnchor = this.getHatAnchor();
    this.hatSprite = scene.add
      .image(hatAnchor.x, hatAnchor.y, hatKey ?? 'ui_bar_white')
      .setOrigin(0.5, HAT_ORIGIN_Y)
      .setVisible(Boolean(hatKey))
      .setRotation(hatAnchor.tilt)
      .setScale(hatAnchor.scaleX * HD_SCALE, hatAnchor.scaleY * HD_SCALE);

    this.hatAnimOverlay = scene.add
      .image(hatAnchor.x, hatAnchor.y - 20, 'ui_bar_white')
      .setVisible(false)
      .setScale(HD_SCALE);

    for (let i = 0; i < 3; i++) {
      this.hatMotes.push(
        scene.add
          .image(hatAnchor.x, hatAnchor.y - 16, 'ui_bar_white')
          .setBlendMode(Phaser.BlendModes.ADD)
          .setVisible(false)
          .setScale(HD_SCALE)
      );
    }

    this.iceCubeSprite = scene.add
      .image(0, 0, 'fx_ice_cube')
      .setVisible(false)
      .setScale((isBoss ? 1.75 : 1.04) * HD_SCALE);

    this.dizzyHalo = scene.add
      .image(0, isBoss ? -88 : -48, 'fx_dizzy_halo')
      .setVisible(false)
      .setScale((isBoss ? 1.55 : 0.95) * HD_SCALE);

    // Draw order is data, not a literal list: see `CosmeticLayerStack`. Phaser
    // containers draw children in insertion order and ignore `depth`, so this array IS
    // the render order — hand-listing it here is how the eyes ended up under a hat.
    this.bodyVisual.add(
      flattenRigOrder(RIG_BODY_ORDER, (key) => this.resolveRigElement(key))
    );

    const handKey = getHandTexture(scene, loadout.handStyle);
    this.leftHand = scene.add
      .image(isBoss ? -64 : -32, 8, handKey)
      .setScale((isBoss ? 1.55 : 1) * HD_SCALE);
    this.rightHand = scene.add
      .image(isBoss ? 76 : 38, 2, handKey)
      .setScale((isBoss ? 1.55 : 1) * HD_SCALE);

    this.weaponGlowSprite = scene.add
      .image(isBoss ? 78 : 40, 2, scene.textures.exists('fx_proj_glow') ? 'fx_proj_glow' : 'p_spark')
      .setTint(0x74f2ff)
      .setAlpha(0.32)
      .setVisible(false)
      .setScale(0.75);

    this.heldWeapon = scene.add
      .image(isBoss ? 78 : 40, 2, 'weapon_staff')
      .setOrigin(0.22, 0.5)
      .setVisible(false)
      .setScale((isBoss ? 1.56 : 1.24) * HD_SCALE);

    // Pure SHARED_ATLAS Image sightline (zero Phaser Shape/Rectangle WebGL batch breaks!)
    this.aimSight = scene.add
      .image(80, 0, 'ui_bar_white')
      .setOrigin(0, 0.5)
      .setDisplaySize(165, 2)
      .setTint(0xff4757)
      .setAlpha(0.28)
      .setVisible(false);

    this.auraGroundSigil = scene.add
      .image(0, isBoss ? 58 : 30, 'aura_sigil_ember_flame')
      .setVisible(false)
      .setScale((isBoss ? 1.75 : 1.0) * HD_SCALE);

    this.auraBackShroud = scene.add
      .image(0, isBoss ? -12 : -6, 'aura_shroud_ember_flame')
      .setVisible(false)
      .setScale((isBoss ? 1.72 : 0.96) * HD_SCALE);

    this.auraInnerFlare = scene.add
      .image(0, isBoss ? -8 : -4, scene.textures.exists('fx_proj_glow') ? 'fx_proj_glow' : 'p_ring')
      .setVisible(false)
      .setAlpha(0.32)
      .setScale((isBoss ? 2.4 : 1.35) * HD_SCALE);

    for (let i = 0; i < 5; i++) {
      this.auraBackMotes.push(
        scene.add.image(0, 0, 'aura_mote_ember_flame').setVisible(false).setScale(HD_SCALE)
      );
    }
    for (let i = 0; i < 3; i++) {
      this.auraFrontMotes.push(
        scene.add.image(0, 0, 'aura_mote_ember_flame').setVisible(false).setScale(HD_SCALE)
      );
    }

    this.root.add(flattenRigOrder(RIG_ROOT_ORDER, (key) => this.resolveRigElement(key)));

    this.syncAuraSprites();
    this.syncHatFxSprites();
  }

  /**
   * Map a `CosmeticLayerStack` element key to the live sprite or sprite pool.
   *
   * A switch rather than a keyed record because the fields are `private` and several
   * are created after the first container is assembled; the compiler checks every key
   * in `RigElementKey` is handled, so adding a sprite without placing it in a layer
   * is a type error rather than a silent omission.
   */
  private resolveRigElement(
    key: RigElementKey
  ): Phaser.GameObjects.GameObject | Phaser.GameObjects.GameObject[] | undefined {
    switch (key) {
      case 'bodySprite':
        return this.bodySprite;
      case 'headPlateSprite':
        return this.headPlateSprite;
      case 'faceSprite':
        return this.faceSprite;
      case 'hatUnderGlow':
        return this.hatUnderGlow;
      case 'hatSprite':
        return this.hatSprite;
      case 'hatAnimOverlay':
        return this.hatAnimOverlay;
      case 'hatMotes':
        return this.hatMotes;
      case 'iceCubeSprite':
        return this.iceCubeSprite;
      case 'auraGroundSigil':
        return this.auraGroundSigil;
      case 'overdriveRing':
        return this.overdriveRing;
      case 'auraBackShroud':
        return this.auraBackShroud;
      case 'auraInnerFlare':
        return this.auraInnerFlare;
      case 'auraBackMotes':
        return this.auraBackMotes;
      case 'magnetRing':
        return this.magnetRing;
      case 'aimSight':
        return this.aimSight;
      case 'leftHand':
        return this.leftHand;
      case 'bodyVisual':
        return this.bodyVisual;
      case 'auraFrontMotes':
        return this.auraFrontMotes;
      case 'dizzyHalo':
        return this.dizzyHalo;
      case 'weaponGlowSprite':
        return this.weaponGlowSprite;
      case 'heldWeapon':
        return this.heldWeapon;
      case 'rightHand':
        return this.rightHand;
      case 'shieldSprite':
        return this.shieldSprite;
      case 'shieldCrackSprite':
        return this.shieldCrackSprite;
      default:
        return undefined;
    }
  }

  private syncHatFxSprites(): void {
    const hatId = this.loadout.hat;
    const spec = getHatSpec(hatId);
    if (hatId === 'none' || !spec.animated) {
      this.hatUnderGlow.setVisible(false);
      this.hatAnimOverlay.setVisible(false);
      for (const m of this.hatMotes) m.setVisible(false);
      return;
    }

    const glowCol = spec.vfxHex ?? 0xffd32a;
    if (spec.tier === 'mythic') {
      this.hatUnderGlow.setTint(glowCol).setVisible(true);
    } else {
      this.hatUnderGlow.setVisible(false);
    }

    if (hatId === 'propeller_beanie' && this.scene.textures.exists('hat_fx_propeller')) {
      this.hatAnimOverlay
        .setTexture('hat_fx_propeller')
        .setBlendMode(Phaser.BlendModes.NORMAL)
        .clearTint()
        .setVisible(true);
    } else if (
      (hatId === 'astral_orrery' || hatId === 'halo') &&
      this.scene.textures.exists('hat_fx_orrery_ring')
    ) {
      this.hatAnimOverlay
        .setTexture('hat_fx_orrery_ring')
        .setBlendMode(Phaser.BlendModes.ADD)
        .setTint(glowCol)
        .setVisible(true);
    } else if (
      (hatId === 'holo_cyber_halo' || hatId === 'cyber_headphones') &&
      this.scene.textures.exists('hat_fx_holo_ring')
    ) {
      this.hatAnimOverlay
        .setTexture('hat_fx_holo_ring')
        .setBlendMode(Phaser.BlendModes.ADD)
        .clearTint()
        .setVisible(true);
    } else {
      this.hatAnimOverlay.setVisible(false);
    }

    const moteTex =
      hatId === 'inferno_crown' || hatId === 'oni_mask'
        ? 'hat_fx_flame_tongue'
        : hatId === 'pixel_glitch_god' || hatId === 'pixel_arcade_king'
          ? 'hat_fx_glitch_shard'
          : 'hat_fx_spark_mote';
    const showMotes =
      hatId !== 'propeller_beanie' && this.scene.textures.exists(moteTex);
    for (const m of this.hatMotes) {
      if (showMotes) {
        m.setTexture(moteTex);
        if (moteTex === 'hat_fx_spark_mote') {
          m.setTint(glowCol);
        } else {
          m.clearTint();
        }
        m.setVisible(true);
      } else {
        m.setVisible(false);
      }
    }
  }

  private syncAuraSprites(): void {
    const auraId: AuraId = this.isBoss
      ? 'ki_supernova'
      : this.loadout.aura ?? 'none';
    const active = auraId !== 'none';
    const moteKey = `aura_mote_${auraId}`;
    const shroudKey = `aura_shroud_${auraId}`;
    const sigilKey = `aura_sigil_${auraId}`;
    const auraSpec = getAuraSpec(auraId);

    if (active && this.scene.textures.exists(sigilKey)) {
      this.auraGroundSigil.setTexture(sigilKey).setVisible(true);
    } else {
      this.auraGroundSigil.setVisible(false);
    }

    if (active && this.scene.textures.exists(shroudKey)) {
      this.auraBackShroud.setTexture(shroudKey).setVisible(true);
    } else {
      this.auraBackShroud.setVisible(false);
    }

    if (active) {
      this.auraInnerFlare.setTint(auraSpec.colorHex).setVisible(true);
    } else {
      this.auraInnerFlare.setVisible(false);
    }

    const allMotes = [...this.auraBackMotes, ...this.auraFrontMotes];
    for (const m of allMotes) {
      if (active && this.scene.textures.exists(moteKey)) {
        m.setTexture(moteKey).setVisible(true);
      } else {
        m.setVisible(false);
      }
    }
  }

  private getHeadFit(): ShapeHeadFit {
    if (this.isBoss) return SHAPE_HEAD_FIT.boss_octa;
    return SHAPE_HEAD_FIT[this.loadout.shape] ?? SHAPE_HEAD_FIT.square;
  }

  private getHatAnchor(): {
    x: number;
    y: number;
    scaleX: number;
    scaleY: number;
    tilt: number;
  } {
    const shape = this.isBoss ? 'boss_octa' : this.loadout.shape;
    const hat = this.loadout.hat;
    return computeGeometricHatAnchor(shape as ShapeId | 'boss_octa', hat);
  }

  setLoadout(loadout: FighterLoadout): void {
    this.loadout = { ...loadout };
    const fit = this.getHeadFit();
    const texKey = getColoredShapeTexture(
      this.scene,
      loadout.shape,
      loadout.colorHex,
      this.isBoss,
      false,
      loadout.skin,
      loadout.accentColorHex
    );
    this.bodySprite.setTexture(texKey).setScale(HD_SCALE);

    if (fit.headPlate) {
      const plateKey = getHeadPlateTexture(
        this.scene,
        loadout.colorHex,
        fit.headPlate === 'compact'
      );
      this.headPlateSprite
        .setTexture(plateKey)
        .setPosition(fit.faceX, fit.faceY)
        .setScale(HD_SCALE)
        .setVisible(true);
    } else {
      this.headPlateSprite.setVisible(false);
    }

    this.faceLeadX = fit.faceX;
    this.faceLeadY = fit.faceY;
    this.faceSprite
      .setPosition(fit.faceX, fit.faceY)
      .setScale(fit.faceScale * HD_SCALE);

    const handKey = getHandTexture(this.scene, loadout.handStyle);
    this.leftHand.setTexture(handKey);
    this.rightHand.setTexture(handKey);

    const hatKey = getHatTexture(this.scene, loadout.hat, loadout.shape);
    if (hatKey) {
      const hatAnchor = this.getHatAnchor();
      // Gravity-based settling: start the hat above the crown and let it fall into place!
      this.hatPhysY = -55; // start ~55px above the resting crown seat
      this.hatPhysVelY = 0;
      this.hatPhysFalling = true;
      this.hatSprite
        .setTexture(hatKey)
        .setOrigin(0.5, HAT_ORIGIN_Y)
        .setPosition(hatAnchor.x, hatAnchor.y + this.hatPhysY)
        .setRotation(hatAnchor.tilt)
        .setVisible(true)
        .setScale(hatAnchor.scaleX * HD_SCALE, hatAnchor.scaleY * HD_SCALE);
      this.hatSpringY = 0;
      this.hatSpringVelY = 0;
    } else {
      this.hatSprite.setVisible(false);
    }

    this.syncFaceTexture();
    this.syncAuraSprites();
    this.syncHatFxSprites();
  }

  setWeapon(weaponId: WeaponId | null): void {
    const changed = this.currentWeaponId !== weaponId;
    this.currentWeaponId = weaponId;
    const baseHandKey = getHandTexture(this.scene, this.loadout.handStyle);
    if (!weaponId) {
      this.heldWeapon.setVisible(false);
      this.weaponGlowSprite.setVisible(false);
      this.aimSight.setVisible(false);
      this.leftHand.setTexture(baseHandKey);
      this.rightHand.setTexture(baseHandKey);
    } else if (weaponId === 'boxing') {
      // Championship Boxing Gloves: worn directly on BOTH hands for authentic 1-2 weave & jab-cross!
      this.heldWeapon.setVisible(false);
      this.weaponGlowSprite.setVisible(false);
      this.aimSight.setVisible(false);
      this.leftHand.setTexture('weapon_boxing');
      this.rightHand.setTexture('weapon_boxing');
    } else {
      this.leftHand.setTexture(baseHandKey);
      this.rightHand.setTexture(baseHandKey);
      this.heldWeapon.setTexture(`weapon_${weaponId}`);
      this.heldWeapon.setVisible(true);
      this.heldWeapon.setScale((this.isBoss ? 1.56 : 1.24) * HD_SCALE);
      if (changed) {
        const isSpinPickup =
          weaponId === 'pistol' ||
          weaponId === 'shotgun' ||
          weaponId === 'laser' ||
          weaponId === 'katana_gun';
        this.gunEquipSpin = isSpinPickup ? Math.PI * 2 : 0.45;
        this.gunStretch = 0.22;
      }

      const glowColor =
        weaponId === 'laser' || weaponId === 'smart_rifle' || weaponId === 'katana_gun' || weaponId === 'sword' || weaponId === 'saber'
          ? 0x70ffff
          : weaponId === 'katana'
          ? 0xff4757
          : weaponId === 'mage_staff'
          ? 0xb565ff
          : weaponId === 'portal' || weaponId === 'ice_ray' || weaponId === 'tesla' || weaponId === 'aegis_shield'
          ? 0x00f5d4
          : weaponId === 'rocket' || weaponId === 'flamethrower' || weaponId === 'minigun' || weaponId === 'cards'
          ? 0xff6b4a
          : weaponId === 'lollipop'
          ? 0xff85a2
          : 0xffd32a;
      this.weaponGlowSprite.setTint(glowColor).setVisible(true);

      const sightColor =
        weaponId === 'laser'
          ? 0x70ffff
          : weaponId === 'portal'
          ? 0x00d2d3
          : weaponId === 'ice_ray'
          ? 0x74f2ff
          : weaponId === 'grapple'
          ? 0xff9f43
          : weaponId === 'rocket'
          ? 0xff4757
          : null;
      if (sightColor !== null && this.showAimSight) {
        this.aimSight.setTint(sightColor).setAlpha(0.28).setVisible(true);
      } else {
        this.aimSight.setVisible(false);
      }
    }
  }

  setExpression(expr: EyeExpression): void {
    if (this.expression !== expr) {
      this.expression = expr;
      this.syncFaceTexture();
    }
  }

  private syncFaceTexture(): void {
    const faceKey = getFaceTexture(
      this.scene,
      this.loadout.eyeStyle,
      this.expression
    );
    if (faceKey !== this.lastFaceKey) {
      this.lastFaceKey = faceKey;
      this.faceSprite.setTexture(faceKey);
    }
  }

  triggerSquash(scaleX: number, scaleY: number, duration = 185): void {
    this.scene.tweens.killTweensOf(this.bodyVisual);
    this.bodyVisual.setScale(scaleX, scaleY);
    // Impulse secondary-motion hat spring from squash/stretch!
    this.hatSpringVelY += (1 - scaleY) * 185;
    this.scene.tweens.add({
      targets: this.bodyVisual,
      scaleX: 1,
      scaleY: 1,
      duration,
      ease: 'Elastic.easeOut',
      easeParams: [1.12, 0.48],
    });
  }

  /**
   * Snappy tactile spring-pop + playful wink when equipping a cosmetic/skin/aura!
   */
  triggerEquipPop(): void {
    this.triggerSquash(1.22, 0.82, 260);
    this.hatSpringY = -9;
    this.hatSpringVelY = 65;
    this.hatSpringVelRot = (Math.random() < 0.5 ? -1 : 1) * 4.2;
    this.winkHoldTimer = 460;
    this.setExpression('wink');
  }

  /**
   * Celebratory 360-degree Back.easeOut spin-jump + star-wink showcase tween!
   */
  triggerShowoffTween(): void {
    const proxy = { spin: 0, lift: 0 };
    this.triggerSquash(0.84, 1.22, 340);
    this.hatSpringY = -12;
    this.hatSpringVelY = -80;
    this.winkHoldTimer = 680;
    this.setExpression('wink');

    this.scene.tweens.add({
      targets: proxy,
      spin: Math.PI * 2,
      duration: 520,
      ease: 'Back.easeOut',
      onUpdate: () => {
        this.showoffSpinAngle = proxy.spin;
      },
      onComplete: () => {
        this.showoffSpinAngle = 0;
      },
    });

    this.scene.tweens.add({
      targets: proxy,
      lift: -18,
      duration: 210,
      yoyo: true,
      ease: 'Quad.easeOut',
      onUpdate: () => {
        this.showoffLiftY = proxy.lift;
      },
      onComplete: () => {
        this.showoffLiftY = 0;
      },
    });
  }

  triggerGunRecoil(power = 1.0): void {
    const p = Phaser.Math.Clamp(power, 0.55, 1.8);
    this.gunEquipSpin = 0;
    this.gunRecoilOffset = -15 * p;
    this.gunRecoilVel = 62 * p;
    this.gunBarrelClimb = -0.22 * p;
    this.gunBarrelClimbVel = 1.15 * p;
    this.gunStretch = Math.max(this.gunStretch, 0.34 * p);
  }

  /**
   * 3-Beat Keyframed Melee / Sidearm Micro-Animation (Anticipation -> Impact -> Recovery).
   * Designed for subtle, physical readability without noisy visual clutter!
   */
  triggerMeleeAnimation(
    style:
      | 'sword'
      | 'saber'
      | 'katana'
      | 'mage_staff'
      | 'boxing'
      | 'aegis_shield'
      | 'axe'
      | 'gauntlet'
      | 'lollipop'
      | 'cards'
      | 'pistol',
    comboStep = 0
  ): void {
    this.gunEquipSpin = 0;

    if (style === 'mage_staff') {
      const proxy = { ang: -0.24, off: -9 };
      this.gunStretch = 0.18;
      this.scene.tweens.add({
        targets: proxy,
        ang: 0.12,
        off: 21,
        duration: 95,
        yoyo: true,
        ease: 'Cubic.easeOut',
        onUpdate: () => {
          this.weaponSwingAngle = proxy.ang;
          this.punchOffset = proxy.off;
        },
        onComplete: () => {
          this.weaponSwingAngle = 0;
          this.punchOffset = 0;
        },
      });
      return;
    }

    if (style === 'boxing') {
      const isLeftJab = comboStep % 3 === 0;
      const isUppercut = comboStep % 3 === 2;
      const proxy = { r: -6 };
      this.scene.tweens.add({
        targets: proxy,
        r: isUppercut ? 34 : 28,
        duration: isUppercut ? 95 : 70,
        yoyo: true,
        ease: 'Back.easeOut',
        onUpdate: () => {
          if (isLeftJab) this.leftPunchOffset = proxy.r;
          else this.punchOffset = proxy.r;
        },
        onComplete: () => {
          this.leftPunchOffset = 0;
          this.punchOffset = 0;
        },
      });
      return;
    }

    if (style === 'pistol') {
      this.triggerGunRecoil(1.05);
      if (comboStep > 0 && comboStep % 6 === 0) {
        this.gunEquipSpin = Math.PI * 2;
      }
      return;
    }

    if (style === 'cards') {
      const proxy = { ang: -0.34, off: -5 };
      this.scene.tweens.add({
        targets: proxy,
        ang: 0.28,
        off: 16,
        duration: 85,
        yoyo: true,
        ease: 'Cubic.easeOut',
        onUpdate: () => {
          this.weaponSwingAngle = proxy.ang;
          this.punchOffset = proxy.off;
        },
        onComplete: () => {
          this.weaponSwingAngle = 0;
          this.punchOffset = 0;
        },
      });
      return;
    }

    if (style === 'aegis_shield' || style === 'gauntlet') {
      const windup = style === 'gauntlet' ? -13 : -9;
      const surge = style === 'gauntlet' ? 32 : 26;
      const proxy = { off: windup };
      this.gunStretch = 0.26;
      this.scene.tweens.add({
        targets: proxy,
        off: surge,
        duration: style === 'gauntlet' ? 115 : 105,
        yoyo: true,
        ease: 'Quart.easeOut',
        onUpdate: () => {
          this.punchOffset = proxy.off;
        },
        onComplete: () => {
          this.punchOffset = 0;
        },
      });
      return;
    }

    // Sword, Saber, Katana, Axe, Lollipop — 3-Beat Anticipation -> Strike -> Settle!
    const isThrust =
      (style === 'sword' || style === 'saber' || style === 'katana') &&
      comboStep % 3 === 2;
    const isReverse =
      (style === 'sword' || style === 'saber' || style === 'katana') &&
      comboStep % 3 === 1;
    const startAng = isThrust
      ? style === 'katana'
        ? -0.14
        : 0
      : style === 'axe'
      ? -1.16
      : style === 'lollipop'
      ? -0.92
      : style === 'saber'
      ? isReverse
        ? 0.68
        : -0.68
      : style === 'katana'
      ? isReverse
        ? 0.86
        : -0.88
      : isReverse
      ? 0.78
      : -0.78;
    const endAng = isThrust
      ? style === 'katana'
        ? 0.08
        : 0
      : style === 'axe'
      ? 1.02
      : style === 'lollipop'
      ? 0.86
      : style === 'saber'
      ? isReverse
        ? -0.68
        : 0.72
      : style === 'katana'
      ? isReverse
        ? -0.82
        : 0.84
      : isReverse
      ? -0.78
      : 0.82;
    const dur =
      style === 'axe'
        ? 145
        : style === 'lollipop'
        ? 120
        : style === 'saber'
        ? 76
        : style === 'katana'
        ? 84
        : 92;

    if (style === 'katana' && isThrust) {
      this.gunStretch = 0.22;
    }
    this.weaponSwingAngle = startAng;
    const proxy = { ang: startAng, off: isThrust ? -11 : -5 };
    this.scene.tweens.add({
      targets: proxy,
      ang: endAng,
      off: isThrust
        ? style === 'katana'
          ? 36
          : 32
        : style === 'axe'
        ? 20
        : style === 'saber'
        ? 22
        : 16,
      duration: dur,
      ease: 'Cubic.easeOut',
      onUpdate: () => {
        this.weaponSwingAngle = proxy.ang;
        this.punchOffset = proxy.off;
      },
      onComplete: () => {
        if (!this.scene?.sys?.isActive()) return;
        this.scene.tweens.add({
          targets: proxy,
          ang: 0,
          off: 0,
          duration: style === 'axe' ? 150 : 105,
          ease: 'Sine.easeInOut',
          onUpdate: () => {
            this.weaponSwingAngle = proxy.ang;
            this.punchOffset = proxy.off;
          },
          onComplete: () => {
            this.weaponSwingAngle = 0;
            this.punchOffset = 0;
          },
        });
      },
    });
  }

  triggerPunchTween(spinStaff = false): void {
    if (this.currentWeaponId && !spinStaff) {
      this.triggerGunRecoil(0.9);
    }
    const proxy = { v: 0, s: 0 };
    this.scene.tweens.add({
      targets: proxy,
      v: 32,
      s: spinStaff ? Math.PI * 2 : 0,
      duration: 85,
      yoyo: true,
      ease: 'Quad.easeOut',
      onUpdate: () => {
        this.punchOffset = proxy.v;
        this.weaponSpinAngle = proxy.s;
      },
      onComplete: () => {
        this.punchOffset = 0;
        this.weaponSpinAngle = 0;
      },
    });
  }

  triggerHitFlash(): void {
    const flashKey = getColoredShapeTexture(
      this.scene,
      this.loadout.shape,
      this.loadout.colorHex,
      this.isBoss,
      true
    );
    this.bodySprite.setTexture(flashKey);
    this.scene.time.delayedCall(75, () => {
      if (this.bodySprite && this.bodySprite.active) {
        const normalKey = getColoredShapeTexture(
          this.scene,
          this.loadout.shape,
          this.loadout.colorHex,
          this.isBoss,
          false,
          this.loadout.skin,
          this.loadout.accentColorHex
        );
        this.bodySprite.setTexture(normalKey);
      }
    });
  }

  /**
   * 3-Phase 1.0s (1,000ms) Grounded Physical Hit Reaction:
   * - Phase 1 (0..150ms): Directional Impact Crunch + 55Hz Micro-Shudder + Hat Jolt
   * - Phase 2 (150..560ms): Recoil Lean + Defensive Hand Flinch + Pain Wince
   * - Phase 3 (560..1,000ms): Damped Shake-Off Oscillation + Determined Glare Recovery
   */
  triggerImpactReaction(
    dirX: number,
    dirY: number,
    intensity = 0.65,
    durationMs = 1000
  ): void {
    const len = Math.hypot(dirX, dirY) || 1;
    this.hitReactionDirX = dirX / len;
    this.hitReactionDirY = dirY / len;
    this.hitReactionIntensity = Phaser.Math.Clamp(intensity, 0.25, 1.35);
    this.hitReactionTotalMs = Math.max(450, durationMs);
    this.hitReactionMs = this.hitReactionTotalMs;

    // Kick secondary-motion hat spring from physical impact!
    this.hatSpringY = -3.8 * this.hitReactionIntensity;
    this.hatSpringVelY = 48 * this.hitReactionIntensity;
    this.hatSpringVelRot =
      (this.hitReactionDirX >= 0 ? -1 : 1) * 4.6 * this.hitReactionIntensity;

    // Directional volume-preserving impact squash!
    const horizBias = Math.abs(this.hitReactionDirX);
    const sqX =
      horizBias > 0.55
        ? 1 - 0.19 * this.hitReactionIntensity
        : 1 + 0.17 * this.hitReactionIntensity;
    const sqY =
      horizBias > 0.55
        ? 1 + 0.18 * this.hitReactionIntensity
        : 1 - 0.18 * this.hitReactionIntensity;
    this.triggerSquash(sqX, sqY, 270);
    this.setExpression('hurt');
  }

  update(
    dt: number,
    x: number,
    y: number,
    bodyRotation: number,
    aimX: number,
    aimY: number,
    hpRatio: number,
    shieldActive: boolean,
    staminaRatio: number,
    scaleMultiplier = 1,
    overdriveActive = false,
    frozenActive = false,
    magnetizedActive = false,
    pancakedActive = false,
    suppressSimpleSight = false
  ): void {
    const dtSec = Math.max(0.004, Math.min(0.05, dt * 0.001));
    const vx = Phaser.Math.Clamp((x - this.prevWorldX) / dtSec, -900, 900);
    const vy = Phaser.Math.Clamp((y - this.prevWorldY) / dtSec, -900, 900);
    const accelY = vy - this.prevVelY;
    this.prevWorldX = x;
    this.prevWorldY = y;
    this.prevVelY = vy;

    // Evaluate 1.0s 3-Phase Physical Hit Reaction!
    let hitShudderX = 0;
    let hitShudderY = 0;
    let hitLeanRot = 0;
    let hitFaceRecoilX = 0;
    let hitFaceRecoilY = 0;
    if (this.hitReactionMs > 0) {
      this.hitReactionMs = Math.max(0, this.hitReactionMs - dt);
      const elapsed = this.hitReactionTotalMs - this.hitReactionMs;
      const p = Phaser.Math.Clamp(elapsed / this.hitReactionTotalMs, 0, 1);
      const inten = this.hitReactionIntensity;
      const signX = this.hitReactionDirX >= 0 ? 1 : -1;

      if (elapsed < 155) {
        // Phase 1: Impact Crunch & High-Frequency Shudder!
        const crunchFade = 1 - elapsed / 155;
        const shudder = Math.sin(elapsed * 0.34) * 4.8 * inten * crunchFade;
        hitShudderX = this.hitReactionDirX * 3.5 * crunchFade + -this.hitReactionDirY * shudder;
        hitShudderY = this.hitReactionDirY * 2.5 * crunchFade + this.hitReactionDirX * shudder;
        hitLeanRot = signX * 0.24 * inten * (elapsed / 155);
      } else if (p < 0.56) {
        // Phase 2: Sustained Recoil Lean & Wince!
        const sub = (p - 0.155) / (0.56 - 0.155);
        const recoilEnv = Math.cos(sub * Math.PI * 0.5);
        hitLeanRot = signX * 0.24 * inten * recoilEnv;
        hitShudderX = this.hitReactionDirX * 3.2 * inten * recoilEnv;
        hitShudderY = Math.sin(elapsed * 0.045) * 1.4 * inten * recoilEnv;
      } else {
        // Phase 3: Damped Head-Shake Recovery (560..1,000ms)!
        const rec = (p - 0.56) / 0.44;
        const decay = (1 - rec) * (1 - rec);
        const shake = Math.sin(rec * Math.PI * 5.0);
        hitLeanRot = shake * 0.13 * inten * decay;
        hitShudderX = shake * 2.2 * inten * decay;
      }

      hitFaceRecoilX = this.hitReactionDirX * 3.2 * inten * (1 - p);
      hitFaceRecoilY = this.hitReactionDirY * 2.0 * inten * (1 - p);
    }

    this.root.setPosition(x + hitShudderX, y + this.showoffLiftY + hitShudderY);
    this.root.setScale(scaleMultiplier);
    this.bodyVisual.setRotation(bodyRotation + this.showoffSpinAngle + hitLeanRot);

    if (pancakedActive) {
      this.bodyVisual.setScale(1.48, 0.44);
    }

    // Volume-preserving organic chest breathing on bodySprite (multiplies cleanly with bodyVisual squash!)
    const breath = Math.sin(this.wobblePhase * 0.55) * 0.024;
    this.bodySprite.setScale(
      HD_SCALE * (1 + breath),
      HD_SCALE * (1 - breath * 0.72)
    );

    const fit = this.getHeadFit();

    // Gravity-based hat settling — hats physically fall and rest on each crown contour!
    if (this.hatSprite.visible) {
      const hatAnchor = this.getHatAnchor();
      const hatId = this.loadout.hat;
      const geom = getShapeCrownGeometry(this.isBoss ? 'boss_octa' : this.loadout.shape);

      if (this.hatPhysFalling) {
        // Apply real gravity — hat falls toward the crown!
        this.hatPhysVelY += this.HAT_GRAVITY * dtSec;
        this.hatPhysY += this.hatPhysVelY * dtSec;

        // Contact detection: hat's crown contact line (origin at HAT_ORIGIN_Y = 40/56)
        // seats on the crown surface at the hat's horizontal position.
        const u = Phaser.Math.Clamp(hatAnchor.x / 44, -1, 1);
        const crownDip = evalContourProfileY(geom, u, 8);
        const crownSurfaceY = hatAnchor.y - crownDip * 0.5;
        const contactY = crownSurfaceY - hatAnchor.y;

        if (this.hatPhysY >= contactY) {
          // Settled! Inelastic contact — bounce slightly then rest!
          this.hatPhysY = contactY;
          this.hatPhysVelY *= -this.HAT_CONTACT_DAMP;
          if (Math.abs(this.hatPhysVelY) < 8) {
            this.hatPhysVelY = 0;
            this.hatPhysFalling = false;
          }
        }
      }

      // Secondary spring-damper motion around the settled position!
      const targetLagY = Phaser.Math.Clamp(-vy * 0.0035, -2.0, 1.6);
      if (accelY < -260) {
        this.hatSpringVelY += Math.min(38, -accelY * 0.045);
      }
      const kY = 260;
      const dampY = 22;
      this.hatSpringVelY +=
        ((targetLagY - this.hatSpringY) * kY - this.hatSpringVelY * dampY) * dtSec;
      this.hatSpringY = Phaser.Math.Clamp(
        this.hatSpringY + this.hatSpringVelY * dtSec,
        -3.6,
        2.4
      );

      const targetLagRot = Phaser.Math.Clamp(-vx * 0.00018, -0.045, 0.045);
      const kR = 230;
      const dampR = 20;
      this.hatSpringVelRot +=
        ((targetLagRot - this.hatSpringRot) * kR - this.hatSpringVelRot * dampR) * dtSec;
      this.hatSpringRot = Phaser.Math.Clamp(
        this.hatSpringRot + this.hatSpringVelRot * dtSec,
        -0.11,
        0.11
      );
      const speedMag = Math.hypot(vx, vy);
      const floatBob =
        hatId === 'halo' || hatId === 'holo_cyber_halo' || hatId === 'astral_orrery'
          ? Math.sin(this.wobblePhase * 1.45) * 2.2
          : 0;
      const idleSway =
        hatId === 'jester_cap' || hatId === 'wizard_hat' || hatId === 'valkyrie_wings'
          ? Math.sin(this.wobblePhase * 1.4) * 0.028
          : 0;
      const bassBeat =
        hatId === 'cyber_headphones' || hatId === 'pixel_arcade_king'
          ? 1 + Math.pow(Math.max(0, Math.sin(this.wobblePhase * 3.2)), 4) * 0.05
          : 1;
      const glitchSnapX =
        hatId === 'pixel_glitch_god' && Math.sin(this.wobblePhase * 6.7) > 0.92
          ? ((Math.floor(this.wobblePhase * 19) & 1) === 0 ? -1.8 : 1.8)
          : 0;

      const hx = hatAnchor.x + this.hatSpringRot * 3.5 + glitchSnapX;
      const hy = hatAnchor.y + this.hatPhysY + this.hatSpringY + floatBob;
      const hrot = hatAnchor.tilt + this.hatSpringRot + idleSway;

      this.hatSprite
        .setPosition(hx, hy)
        .setRotation(hrot)
        .setScale(
          hatAnchor.scaleX * HD_SCALE * bassBeat,
          hatAnchor.scaleY * HD_SCALE * (2 - bassBeat * 0.98 - 0.02)
        );

      // Zero-GC Live Animated Hat Overlays & Micro-Motes!
      if (this.hatUnderGlow.visible) {
        const gPulse = 0.85 + Math.sin(this.wobblePhase * 2.8) * 0.16;
        this.hatUnderGlow
          .setPosition(hx, hy - 14 * hatAnchor.scaleY)
          .setScale(hatAnchor.scaleX * 1.15 * gPulse * HD_SCALE)
          .setAlpha(0.32 + Math.sin(this.wobblePhase * 3.6) * 0.1);
      }

      if (this.hatAnimOverlay.visible) {
        if (hatId === 'propeller_beanie') {
          this.propellerAngle += dtSec * (11.5 + speedMag * 0.032);
          const spinCos = Math.cos(this.propellerAngle);
          this.hatAnimOverlay
            .setPosition(hx, hy - 28.5 * hatAnchor.scaleY)
            .setRotation(hrot)
            .setScale(
              hatAnchor.scaleX * HD_SCALE * (Math.abs(spinCos) < 0.18 ? 0.18 : spinCos),
              hatAnchor.scaleY * HD_SCALE
            )
            .setAlpha(0.96);
        } else if (hatId === 'astral_orrery' || hatId === 'halo') {
          this.hatAnimOverlay
            .setPosition(hx, hy - 20 * hatAnchor.scaleY)
            .setRotation(hrot + Math.sin(this.wobblePhase * 1.6) * 0.28)
            .setScale(
              hatAnchor.scaleX * HD_SCALE * (0.92 + Math.cos(this.wobblePhase * 2.2) * 0.1),
              hatAnchor.scaleY * HD_SCALE * (0.85 + Math.sin(this.wobblePhase * 2.2) * 0.22)
            )
            .setAlpha(0.78 + Math.sin(this.wobblePhase * 3.4) * 0.16);
        } else {
          // holo_cyber_halo / cyber_headphones
          const yOff = hatId === 'cyber_headphones' ? -8 : -20.5;
          this.hatAnimOverlay
            .setPosition(hx, hy + yOff * hatAnchor.scaleY)
            .setRotation(hrot + Math.sin(this.wobblePhase * 2.4) * 0.12)
            .setScale(
              hatAnchor.scaleX * HD_SCALE * (0.96 + Math.sin(this.wobblePhase * 4.2) * 0.08),
              hatAnchor.scaleY * HD_SCALE
            )
            .setAlpha(0.68 + Math.sin(this.wobblePhase * 5.0) * 0.24);
        }
      }

      for (let mi = 0; mi < this.hatMotes.length; mi++) {
        const hm = this.hatMotes[mi];
        if (!hm.visible) continue;
        const cyc = (this.wobblePhase * 0.55 + mi * 0.333) % 1;
        const spreadX = (mi - 1) * 13 * hatAnchor.scaleX;
        if (hatId === 'inferno_crown' || hatId === 'oni_mask') {
          hm.setPosition(
            hx + spreadX + Math.sin(this.wobblePhase * 4 + mi * 2) * 2.4,
            hy - (12 + cyc * 18) * hatAnchor.scaleY
          )
            .setRotation(Math.sin(this.wobblePhase * 5 + mi) * 0.18)
            .setScale(HD_SCALE * (0.88 - cyc * 0.42))
            .setAlpha(Math.sin(cyc * Math.PI) * 0.88);
        } else if (hatId === 'pixel_glitch_god' || hatId === 'pixel_arcade_king') {
          const stepT = Math.floor(this.wobblePhase * 4.5 + mi * 1.7);
          const gx = ((stepT * 17 + mi * 11) % 30) - 15;
          const gy = -8 - ((stepT * 13 + mi * 7) % 22);
          hm.setPosition(hx + gx * hatAnchor.scaleX, hy + gy * hatAnchor.scaleY)
            .setRotation(0)
            .setScale(HD_SCALE * 0.78)
            .setAlpha((stepT & 1) === 0 ? 0.85 : 0.25);
        } else {
          // Twinkling crown / wizard / glacial / valkyrie / steampunk / kitsune / alchemist motes!
          const orbitX = Math.cos(this.wobblePhase * 1.8 + mi * 2.1) * 16 * hatAnchor.scaleX;
          const liftY = -10 - cyc * 18;
          hm.setPosition(hx + orbitX, hy + liftY * hatAnchor.scaleY)
            .setRotation(this.wobblePhase * 2 + mi)
            .setScale(HD_SCALE * (0.55 + Math.sin(cyc * Math.PI) * 0.55))
            .setAlpha(Math.sin(cyc * Math.PI) * 0.86);
        }
      }
    } else {
      this.hatUnderGlow.setVisible(false);
      this.hatAnimOverlay.setVisible(false);
      for (const m of this.hatMotes) m.setVisible(false);
    }

    if (this.winkHoldTimer > 0) {
      this.winkHoldTimer -= dt;
      if (this.winkHoldTimer <= 0 && this.expression === 'wink') {
        this.setExpression('idle');
      }
    }

    this.iceCubeSprite.setVisible(frozenActive);
    if (magnetizedActive) {
      this.magnetRing
        .setVisible(true)
        .setScale(
          (this.isBoss ? 1.85 : 1.15) *
            HD_SCALE *
            (0.92 + Math.sin(this.wobblePhase * 5) * 0.14)
        )
        .setAlpha(0.75);
    } else {
      this.magnetRing.setVisible(false);
    }

    this.wobblePhase += dt * 0.009;

    // Update Zero-GC Pooled 4-Layer Live Combat Aura (Ground Sigil + Full Shroud + Inner Flare + 8 2.5D Motes)!
    const auraId: AuraId = this.isBoss
      ? 'ki_supernova'
      : this.loadout.aura ?? 'none';
    if (auraId !== 'none') {
      const auraSpec = getAuraSpec(auraId);
      const bossMult = this.isBoss ? 1.72 : 1.0;
      const speedNorm = Phaser.Math.Clamp(Math.hypot(vx, vy) / 650, 0, 1);
      const combatSurge = 1 + speedNorm * 0.14 + (this.expression === 'fierce' ? 0.08 : 0);

      // 1. Ground Sigil / Shockwave Ring beneath fighter's feet!
      if (this.auraGroundSigil.visible) {
        const sigilPulse = 0.94 + Math.sin(this.wobblePhase * 3.2) * 0.08;
        this.auraGroundSigil
          .setPosition(0, (this.isBoss ? 58 : 30) - Phaser.Math.Clamp(vy * 0.008, -4, 4))
          .setScale(bossMult * sigilPulse * combatSurge * HD_SCALE, bossMult * (2 - sigilPulse) * HD_SCALE)
          .setAlpha(0.76 + Math.sin(this.wobblePhase * 4.5) * 0.14);
      }

      // 2. Full-Body Back Shroud Choreography per Aura Archetype!
      if (this.auraBackShroud.visible) {
        const rotaryShroud =
          auraId === 'astral_runes' || auraId === 'emerald_alchemy' || auraId === 'starlight_idol';
        const wingOrBladeShroud =
          auraId === 'seraph_wings' ||
          auraId === 'phantom_blades' ||
          auraId === 'prismatic_glitch' ||
          auraId === 'frost_snow';
        const velLean = Phaser.Math.Clamp(-vx * 0.00028, -0.14, 0.14);

        if (rotaryShroud) {
          const sPulse = 0.94 + Math.sin(this.wobblePhase * 2.1) * 0.05;
          this.auraBackShroud
            .setPosition(0, this.isBoss ? -8 : -4)
            .setRotation(this.wobblePhase * 0.42)
            .setScale(bossMult * sPulse * combatSurge * HD_SCALE)
            .setAlpha(0.88);
        } else if (wingOrBladeShroud) {
          const flapX = 0.96 + Math.sin(this.wobblePhase * 2.2) * 0.07;
          const bobY = Math.sin(this.wobblePhase * 2.2 + 0.8) * 3.2;
          this.auraBackShroud
            .setPosition(0, (this.isBoss ? -12 : -7) + bobY)
            .setRotation(velLean * 0.65)
            .setScale(bossMult * flapX * combatSurge * HD_SCALE, bossMult * combatSurge * HD_SCALE)
            .setAlpha(0.92);
        } else if (auraId === 'black_hole') {
          const warp = 0.95 + Math.sin(this.wobblePhase * 2.8) * 0.06;
          this.auraBackShroud
            .setPosition(0, this.isBoss ? -8 : -4)
            .setRotation(Math.sin(this.wobblePhase * 1.3) * 0.08 + velLean * 0.5)
            .setScale(bossMult * warp * combatSurge * HD_SCALE)
            .setAlpha(0.92);
        } else {
          // Roaring Shonen / Oni / Volt / Cyber Flame Flicker!
          const flickX = 0.93 + Math.sin(this.wobblePhase * 6.8) * 0.07;
          const flickY = 0.96 + Math.cos(this.wobblePhase * 8.1) * 0.09;
          this.auraBackShroud
            .setPosition(0, this.isBoss ? -12 : -7)
            .setRotation(velLean)
            .setScale(
              bossMult * flickX * combatSurge * HD_SCALE,
              bossMult * flickY * combatSurge * HD_SCALE
            )
            .setAlpha(0.86 + Math.sin(this.wobblePhase * 9.5) * 0.1);
        }
      }

      // 3. Inner Luminous Core Flare
      if (this.auraInnerFlare.visible) {
        const fScale = (this.isBoss ? 2.45 : 1.38) * (0.92 + Math.sin(this.wobblePhase * 5.2) * 0.12);
        this.auraInnerFlare
          .setScale(fScale * combatSurge * HD_SCALE)
          .setAlpha(0.28 + speedNorm * 0.14);
      }

      // 4. 8-Mote 2.5D Depth Orbit (`5` back + `3` front)
      const rBase = this.isBoss ? 76 : 38;
      const backLen = this.auraBackMotes.length;
      const totalMotes = backLen + this.auraFrontMotes.length;
      for (let i = 0; i < totalMotes; i++) {
        const m =
          i < backLen
            ? this.auraBackMotes[i]
            : this.auraFrontMotes[i - backLen];
        const seed = (i / totalMotes) * Math.PI * 2;
        if (auraSpec.motion === 'rise') {
          const cyc = ((this.wobblePhase * 0.44 + i * 0.31) % 1 + 1) % 1;
          const mx = Math.sin(seed * 2.3 + this.wobblePhase * 1.5) * (rBase * 1.02);
          const my = rBase * 0.72 - cyc * (rBase * 2.25);
          m.setPosition(mx, my)
            .setAlpha(Math.sin(cyc * Math.PI) * 0.88)
            .setScale((this.isBoss ? 1.42 : 0.84) * (1.08 - cyc * 0.32) * HD_SCALE)
            .setRotation(auraId === 'cyber_matrix' ? 0 : Math.sin(this.wobblePhase * 2 + i) * 0.28);
        } else if (auraSpec.motion === 'orbit') {
          const ang = this.wobblePhase * 1.42 + seed;
          const mx = Math.cos(ang) * (rBase * 1.24);
          const my = Math.sin(ang) * (rBase * 0.58) - 3;
          const frontFactor = (Math.sin(ang) + 1) * 0.5;
          m.setPosition(mx, my)
            .setAlpha(0.52 + frontFactor * 0.42)
            .setScale((this.isBoss ? 1.45 : 0.78 + frontFactor * 0.24) * HD_SCALE)
            .setRotation(auraId === 'phantom_blades' ? ang + Math.PI * 0.5 : this.wobblePhase * 1.8 + seed);
        } else if (auraSpec.motion === 'spark') {
          const ang = seed + Math.sin(this.wobblePhase * 4.5 + i * 1.7) * 0.48;
          const rad = rBase * (1.04 + Math.cos(this.wobblePhase * 7 + i * 2.1) * 0.2);
          const pulse = 0.46 + Math.abs(Math.sin(this.wobblePhase * 6 + i * 1.9)) * 0.48;
          m.setPosition(Math.cos(ang) * rad, Math.sin(ang) * rad)
            .setAlpha(pulse)
            .setScale((this.isBoss ? 1.38 : 0.82) * HD_SCALE)
            .setRotation(ang + Math.PI * 0.5);
        } else {
          const cyc = ((this.wobblePhase * 0.34 + i * 0.27) % 1 + 1) % 1;
          const mx = Math.sin(this.wobblePhase * 1.2 + seed * 1.8) * (rBase * 1.22);
          const my = -rBase * 1.12 + cyc * (rBase * 2.2);
          m.setPosition(mx, my)
            .setAlpha(Math.sin(cyc * Math.PI) * 0.86)
            .setScale((this.isBoss ? 1.4 : 0.84) * HD_SCALE)
            .setRotation(this.wobblePhase * 1.5 + seed);
        }
      }
    }

    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0) {
      if (!this.isBlinking) {
        this.isBlinking = true;
        this.blinkTimer = 95;
      } else {
        this.isBlinking = false;
        this.blinkTimer = 2200 + Math.random() * 2000;
      }
    }
    const baseFaceScale = fit.faceScale * HD_SCALE;
    this.faceSprite.setScale(
      baseFaceScale,
      this.isBlinking && this.expression === 'idle'
        ? baseFaceScale * 0.14
        : baseFaceScale
    );

    const aimLen = Math.hypot(aimX, aimY) || 1;
    const nx = aimX / aimLen;
    const ny = aimY / aimLen;
    const aimAngle = Math.atan2(ny, nx);

    // Subtle eye micro-saccades + smooth interpolated aim lead anchored to per-shape face center!
    this.saccadeTimer -= dt;
    if (this.saccadeTimer <= 0) {
      this.saccadeTimer = 850 + Math.random() * 1400;
      this.gazeSaccadeX = (Math.random() - 0.5) * 1.0;
      this.gazeSaccadeY = (Math.random() - 0.5) * 0.7;
    }
    const leadAmp = fit.headPlate ? 2.0 : this.isBoss ? 6.0 : 3.0;
    const targetFaceX = fit.faceX + nx * leadAmp + this.gazeSaccadeX + hitFaceRecoilX;
    const targetFaceY = fit.faceY + ny * (leadAmp * 0.7) + this.gazeSaccadeY + hitFaceRecoilY;
    const lerpF = Math.min(1, dtSec * 16);
    this.faceLeadX += (targetFaceX - this.faceLeadX) * lerpF;
    this.faceLeadY += (targetFaceY - this.faceLeadY) * lerpF;
    this.faceSprite.setPosition(this.faceLeadX, this.faceLeadY);
    if (this.headPlateSprite.visible) {
      this.headPlateSprite.setPosition(
        fit.faceX + (this.faceLeadX - fit.faceX) * 0.35,
        fit.faceY + (this.faceLeadY - fit.faceY) * 0.35
      );
    }

    if (this.expression === 'dizzy') {
      this.dizzyHalo.setVisible(true);
      this.dizzyHalo.setX(Math.sin(this.wobblePhase * 3.5) * 6);
      this.dizzyHalo.setScale(
        (this.isBoss ? 1.55 : 0.95) *
          HD_SCALE *
          (0.9 + Math.cos(this.wobblePhase * 4) * 0.14),
        (this.isBoss ? 1.55 : 0.95) * HD_SCALE
      );
    } else {
      this.dizzyHalo.setVisible(false);
    }

    if (overdriveActive || hpRatio < 0.25) {
      this.overdriveRing.setVisible(true);
      this.overdriveRing.setAlpha(0.45 + Math.sin(this.wobblePhase * 3) * 0.2);
      this.overdriveRing.setRotation(this.wobblePhase);
      this.overdriveRing.setTint(overdriveActive ? 0xffd32a : 0xff4757);
    } else {
      this.overdriveRing.setVisible(false);
    }

    const hitGuardPull =
      this.hitReactionMs > 0
        ? 1 - 0.24 * this.hitReactionIntensity * (this.hitReactionMs / this.hitReactionTotalMs)
        : 1;
    const baseDist = (this.isBoss ? 76 : 38) * hitGuardPull;
    const bob = Math.sin(this.wobblePhase) * 3.5;
    // Counter-phase Lissajous figure-8 boxing hand weave!
    const weaveX = Math.cos(this.wobblePhase * 1.15) * 2.6;
    const weaveY = Math.sin(this.wobblePhase * 2.3) * 2.1;
    const baseHandScale = (this.isBoss ? 1.55 : 1) * HD_SCALE;
    const pincerPulse =
      this.loadout.handStyle === 'crab_pincer'
        ? 1 + Math.sin(this.wobblePhase * 3.6) * 0.08
        : 1;
    this.leftHand.setScale(baseHandScale, baseHandScale * pincerPulse);
    this.rightHand.setScale(baseHandScale, baseHandScale * pincerPulse);

    if (shieldActive) {
      if (!this.wasShieldActive) {
        // Frame-1 190ms Perfect Parry Startup White-Gold Hexagonal Flash!
        this.shieldStartupMs = 190;
      }
      this.wasShieldActive = true;
      this.shieldStartupMs = Math.max(0, this.shieldStartupMs - dt);
      this.aimSight.setVisible(false);
      this.shieldSprite.setVisible(true);
      const inParryStartup = this.shieldStartupMs > 0;
      const shieldTint = inParryStartup
        ? 0xfff4b8
        : staminaRatio < 0.25
          ? Math.sin(this.wobblePhase * 14) > 0
            ? 0xff4757
            : 0xff9f43
          : staminaRatio < 0.55
            ? 0xffbe0b
            : 0x00f5d4;
      const shieldIntegritySc = 0.68 + Phaser.Math.Clamp(staminaRatio, 0.05, 1) * 0.38;
      const baseShieldSc =
        (this.isBoss ? 1.65 : 1.08) * HD_SCALE * scaleMultiplier * shieldIntegritySc;
      const parryBoost = inParryStartup
        ? 1 + (this.shieldStartupMs / 190) * 0.22
        : 1;
      const bucklerDist = (this.isBoss ? 54 : 30) * scaleMultiplier;
      this.shieldSprite
        .setPosition(nx * bucklerDist, ny * bucklerDist)
        .setTint(shieldTint)
        .setScale(baseShieldSc * parryBoost)
        .setAlpha(inParryStartup ? 0.98 : 0.72 + staminaRatio * 0.25)
        .setRotation(aimAngle);

      if (!inParryStartup && staminaRatio < 0.58) {
        this.shieldCrackSprite
          .setVisible(true)
          .setPosition(nx * bucklerDist, ny * bucklerDist)
          .setScale(baseShieldSc)
          .setRotation(aimAngle)
          .setTint(staminaRatio < 0.28 ? 0xff6b81 : 0xffffff)
          .setAlpha(Phaser.Math.Clamp((0.58 - staminaRatio) * 1.65, 0.15, 0.92));
      } else {
        this.shieldCrackSprite.setVisible(false);
      }

      this.leftHand.setPosition(nx * 24 - ny * 12, ny * 24 + nx * 12);
      this.rightHand.setPosition(nx * 26 + ny * 12, ny * 26 - nx * 12);
      this.heldWeapon.setPosition(-nx * 24, 12);
    } else {
      this.wasShieldActive = false;
      this.shieldStartupMs = 0;
      this.shieldSprite.setVisible(false);
      this.shieldCrackSprite.setVisible(false);
      const reach = baseDist + this.punchOffset;
      const isBoxingStance = this.currentWeaponId === 'boxing';
      const backX = isBoxingStance
        ? nx * (baseDist * 0.62 + this.leftPunchOffset) - ny * 11 + weaveX * 1.25
        : -nx * (baseDist * 0.85) - weaveX;
      const backY = isBoxingStance
        ? ny * (baseDist * 0.62 + this.leftPunchOffset) + nx * 11 - 3 + weaveY * 1.25
        : (Math.abs(ny) < 0.3 ? 9 + bob : -ny * 16 + bob) - weaveY;

      this.leftHand.setPosition(backX, backY);
      this.leftHand.setRotation(
        isBoxingStance
          ? aimAngle + Math.sin(this.wobblePhase * 1.8) * 0.12
          : Math.sin(this.wobblePhase * 1.15) * 0.16
      );
      if (isBoxingStance) {
        this.leftHand.setFlipY(nx < 0);
        this.rightHand.setFlipY(nx < 0);
      } else {
        this.leftHand.setFlipY(false);
        this.rightHand.setFlipY(false);
      }
      this.rightHand.setPosition(
        nx * reach + weaveX * 0.85,
        ny * reach + 4 - bob * 0.6 + weaveY * 0.85
      );
      this.rightHand.setRotation(aimAngle + Math.cos(this.wobblePhase * 1.4) * 0.08);

      if (this.heldWeapon.visible) {
        // Spring-damped axial gun recoil kickback, muzzle climb & gunslinger equip spin!
        this.gunRecoilVel += (-this.gunRecoilOffset * 340 - this.gunRecoilVel * 24) * dtSec;
        this.gunRecoilOffset = Phaser.Math.Clamp(
          this.gunRecoilOffset + this.gunRecoilVel * dtSec,
          -26,
          6
        );
        this.gunBarrelClimbVel += (-this.gunBarrelClimb * 290 - this.gunBarrelClimbVel * 22) * dtSec;
        this.gunBarrelClimb = Phaser.Math.Clamp(
          this.gunBarrelClimb + this.gunBarrelClimbVel * dtSec,
          -0.65,
          0.18
        );
        this.gunStretch = Math.max(0, this.gunStretch - dtSec * 3.4);
        if (this.gunEquipSpin > 0.01) {
          this.gunEquipSpin = Math.max(0, this.gunEquipSpin - dtSec * 19);
        } else {
          this.gunEquipSpin = 0;
        }

        const reachGun = reach + 5 + this.gunRecoilOffset;
        const wx = nx * reachGun;
        const wy = ny * reachGun + 3 - bob * 0.45;
        this.heldWeapon.setPosition(wx, wy);
        // ±6° vertical deadband around ±90° so straight-up/down aim never jitters flipY (#062)!
        if (Math.abs(nx) > 0.105) {
          this.lastWeaponFlipY = nx < 0;
        }
        const climbDir = this.lastWeaponFlipY ? -1 : 1;
        const baseWepSc = (this.isBoss ? 1.56 : 1.24) * HD_SCALE;
        this.heldWeapon
          .setFlipY(this.lastWeaponFlipY)
          .setScale(
            baseWepSc * (1 + this.gunStretch * 0.85),
            baseWepSc * (1 - this.gunStretch * 0.42)
          )
          .setRotation(
            aimAngle +
              this.weaponSpinAngle +
              this.weaponSwingAngle * climbDir +
              this.gunBarrelClimb * climbDir -
              this.gunEquipSpin * climbDir
          );

        this.weaponGlowSprite
          .setVisible(true)
          .setPosition(wx + nx * 16, wy + ny * 16)
          .setScale((this.isBoss ? 1.15 : 0.82) * (1 + this.gunStretch * 1.4))
          .setAlpha(0.24 + Math.sin(this.wobblePhase * 3.2) * 0.06 + this.gunStretch * 0.55);

        if (
          !suppressSimpleSight &&
          (this.currentWeaponId === 'laser' ||
            this.currentWeaponId === 'portal' ||
            this.currentWeaponId === 'ice_ray' ||
            this.currentWeaponId === 'grapple' ||
            this.currentWeaponId === 'rocket' ||
            this.currentWeaponId === 'piano')
        ) {
          this.aimSight
            .setVisible(true)
            .setPosition(wx + nx * 24, wy + ny * 24)
            .setRotation(aimAngle);
        } else {
          this.aimSight.setVisible(false);
        }
      } else {
        this.weaponGlowSprite.setVisible(false);
        this.aimSight.setVisible(false);
      }
    }
  }

  destroy(): void {
    this.root.destroy(true);
  }
}
