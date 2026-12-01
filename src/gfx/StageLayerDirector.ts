import Phaser from 'phaser';

export type LayerMotionCurve =
  | 'none'
  | 'bob'
  | 'sway'
  | 'stretch'
  | 'rotate'
  | 'pulse'
  | 'sweep';

export type StageLayerId =
  | 'L0_sky_vault'
  | 'L1_focal_source'
  | 'L2_far_vista'
  | 'L3_mid_conduits'
  | 'L4_near_foundations'
  | 'L5_animated_fx'
  | 'L6_atmo_fluids';

export const STAGE_LAYER_ORDER: StageLayerId[] = [
  'L0_sky_vault',
  'L1_focal_source',
  'L2_far_vista',
  'L3_mid_conduits',
  'L4_near_foundations',
  'L5_animated_fx',
  'L6_atmo_fluids',
];

export const STAGE_LAYER_LABELS: Record<StageLayerId, string> = {
  L0_sky_vault: 'L0 SKY / CAVERN VAULT',
  L1_focal_source: 'L1 ENERGY / LIGHT SOURCE',
  L2_far_vista: 'L2 FAR GEOLOGY / SKYLINE',
  L3_mid_conduits: 'L3 CAUSE-&-EFFECT CONDUITS',
  L4_near_foundations: 'L4 SUB-STAGE FOUNDATIONS',
  L5_animated_fx: 'L5 REAL ANIMATED FX',
  L6_atmo_fluids: 'L6 DRIFT MIST & FLUIDS',
};

export interface LayerSlotControl {
  id: StageLayerId;
  label: string;
  visible: boolean;
  opacity: number;
  animSpeedMult: number;
  parallaxMult: number;
  fxBoost: number;
}

export interface StageDirectorControls {
  masterAnimSpeed: number;
  masterParallaxDepth: number;
  fxIntensity: number;
  windForce: number;
  bgBrightness: number;
}

export interface DirectedLayerNode {
  layerId: StageLayerId;
  sprite: Phaser.GameObjects.Image;
  worldX: number;
  worldY: number;
  /** Parallax ratio: 0.02 .. 1.00 */
  parallaxX: number;
  parallaxY: number;
  baseScaleX: number;
  baseScaleY: number;
  baseAlpha: number;
  baseRotation: number;
  motion: LayerMotionCurve;
  amplitude: number;
  speedHz: number;
  phase: number;
  reactsToGlare: boolean;
  reactsToWake: boolean;
  halfWidthWorld: number;
  /** Optional multi-frame pixel+vector animated flipbook keys */
  frameKeys?: string[];
  frameFps?: number;
  lastFrameIdx?: number;
  wakeOffsetX: number;
  wakeVelX: number;
  animClockSec: number;
}

/**
 * Zero-allocation multi-layer Vector + Pixel-Art Hybrid controller with
 * per-layer ("per-image") visibility, opacity, animation speed, parallax depth,
 * multi-frame flipbook stepping, wind coupling, and physical cause-and-effect shockwave surges.
 */
export class StageLayerDirector {
  private readonly nodes: DirectedLayerNode[] = [];
  private readonly anchorCenterX = 1300;
  private readonly anchorCenterY = 480;

  public readonly controls: StageDirectorControls = {
    masterAnimSpeed: 1.0,
    masterParallaxDepth: 1.0,
    fxIntensity: 1.0,
    windForce: 0.0,
    bgBrightness: 1.0,
  };

  private readonly layerControls: Map<StageLayerId, LayerSlotControl> = new Map();
  private surgeEnergy = 0;

  constructor() {
    for (let i = 0; i < STAGE_LAYER_ORDER.length; i++) {
      const id = STAGE_LAYER_ORDER[i];
      this.layerControls.set(id, {
        id,
        label: STAGE_LAYER_LABELS[id],
        visible: true,
        opacity: 1.0,
        animSpeedMult: 1.0,
        parallaxMult: 1.0,
        fxBoost: 1.0,
      });
    }
  }

  getLayerControl(id: StageLayerId): LayerSlotControl {
    return this.layerControls.get(id)!;
  }

  getAllLayerControls(): LayerSlotControl[] {
    const out: LayerSlotControl[] = [];
    for (let i = 0; i < STAGE_LAYER_ORDER.length; i++) {
      out.push(this.layerControls.get(STAGE_LAYER_ORDER[i])!);
    }
    return out;
  }

  setLayerControl(id: StageLayerId, patch: Partial<Omit<LayerSlotControl, 'id' | 'label'>>): void {
    const cur = this.layerControls.get(id);
    if (!cur) return;
    if (patch.visible !== undefined) cur.visible = patch.visible;
    if (patch.opacity !== undefined) cur.opacity = Phaser.Math.Clamp(patch.opacity, 0, 1.5);
    if (patch.animSpeedMult !== undefined) {
      cur.animSpeedMult = Phaser.Math.Clamp(patch.animSpeedMult, 0, 4);
    }
    if (patch.parallaxMult !== undefined) {
      cur.parallaxMult = Phaser.Math.Clamp(patch.parallaxMult, 0, 2.5);
    }
    if (patch.fxBoost !== undefined) {
      cur.fxBoost = Phaser.Math.Clamp(patch.fxBoost, 0, 3);
    }
  }

  resetAllControls(): void {
    this.controls.masterAnimSpeed = 1.0;
    this.controls.masterParallaxDepth = 1.0;
    this.controls.fxIntensity = 1.0;
    this.controls.windForce = 0.0;
    this.controls.bgBrightness = 1.0;
    for (let i = 0; i < STAGE_LAYER_ORDER.length; i++) {
      const c = this.layerControls.get(STAGE_LAYER_ORDER[i])!;
      c.visible = true;
      c.opacity = 1.0;
      c.animSpeedMult = 1.0;
      c.parallaxMult = 1.0;
      c.fxBoost = 1.0;
    }
  }

  addNode(
    cfg: Omit<DirectedLayerNode, 'wakeOffsetX' | 'wakeVelX' | 'animClockSec' | 'layerId'> & {
      layerId?: StageLayerId;
    }
  ): DirectedLayerNode {
    const node: DirectedLayerNode = {
      ...cfg,
      layerId: cfg.layerId ?? 'L3_mid_conduits',
      wakeOffsetX: 0,
      wakeVelX: 0,
      animClockSec: 0,
      lastFrameIdx: -1,
    };
    this.nodes.push(node);
    return node;
  }

  /**
   * Applies fighter dash, weapon blast, or KO shockwave turbulence to reactive layers,
   * plus triggers a brief cause-and-effect conduit/FX energy surge!
   */
  disturbAt(worldX: number, worldY: number, impulseX: number): void {
    this.surgeEnergy = Math.min(1.35, this.surgeEnergy + 0.28);
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (!n.reactsToWake) continue;
      const dx = n.worldX - worldX;
      const dy = n.worldY - worldY;
      const distSq = dx * dx + dy * dy;
      if (distSq < 129600) {
        const falloff = 1 - Math.sqrt(distSq) / 360;
        const push = (Math.abs(impulseX) > 0.5 ? impulseX : dx >= 0 ? 10 : -10) * falloff * 5.8;
        n.wakeVelX = Phaser.Math.Clamp(n.wakeVelX + push, -240, 240);
      }
    }
  }

  triggerSurge(power = 0.75): void {
    this.surgeEnergy = Phaser.Math.Clamp(this.surgeEnergy + power, 0, 1.5);
  }

  getSurgeEnergy(): number {
    return this.surgeEnergy;
  }

  update(
    camCenterX: number,
    camCenterY: number,
    viewLeft: number,
    viewRight: number,
    _timeSec: number,
    dtSec: number,
    glareBoost: number,
    externalWindX: number
  ): void {
    const camDx = camCenterX - this.anchorCenterX;
    const camDy = camCenterY - this.anchorCenterY;
    const guardPx = 280;
    const netWind = externalWindX + this.controls.windForce;

    if (this.surgeEnergy > 0) {
      this.surgeEnergy = Math.max(0, this.surgeEnergy - dtSec * 1.65);
    }
    const totalGlare = glareBoost + this.surgeEnergy * 0.42 * this.controls.fxIntensity;

    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      const lc = this.layerControls.get(n.layerId)!;

      if (!lc.visible || lc.opacity <= 0.01 || (n.layerId === 'L5_animated_fx' && this.controls.fxIntensity <= 0.02)) {
        if (n.sprite.visible) n.sprite.setVisible(false);
        continue;
      }

      const effAnimRate = this.controls.masterAnimSpeed * lc.animSpeedMult;
      n.animClockSec += dtSec * effAnimRate;

      if (n.reactsToWake && (Math.abs(n.wakeOffsetX) > 0.05 || Math.abs(n.wakeVelX) > 0.05)) {
        n.wakeOffsetX += n.wakeVelX * dtSec;
        n.wakeVelX += (-n.wakeOffsetX * 14 - n.wakeVelX * 5.5) * dtSec;
      }

      const parScale = this.controls.masterParallaxDepth * lc.parallaxMult;
      const effParX = Phaser.Math.Clamp(1 - (1 - n.parallaxX) * parScale, 0, 1.35);
      const effParY = Phaser.Math.Clamp(1 - (1 - n.parallaxY) * parScale, 0, 1.35);

      const px = n.worldX + camDx * (1 - effParX) + n.wakeOffsetX;
      const py = n.worldY + camDy * (1 - effParY);

      const inView =
        px + n.halfWidthWorld >= viewLeft - guardPx &&
        px - n.halfWidthWorld <= viewRight + guardPx;
      if (n.sprite.visible !== inView) {
        n.sprite.setVisible(inView);
      }
      if (!inView) continue;

      // Multi-frame pixel+vector flipbook animation!
      if (n.frameKeys && n.frameKeys.length > 1) {
        const fps = (n.frameFps ?? 10) * (1 + this.surgeEnergy * 0.45);
        const fIdx =
          Math.floor(Math.max(0, n.animClockSec * fps + n.phase * 2)) % n.frameKeys.length;
        if (fIdx !== n.lastFrameIdx) {
          n.lastFrameIdx = fIdx;
          n.sprite.setTexture(n.frameKeys[fIdx]);
        }
      }

      const arg = n.animClockSec * n.speedHz * Math.PI * 2 + n.phase;
      const fxScale =
        n.layerId === 'L5_animated_fx'
          ? this.controls.fxIntensity * lc.fxBoost
          : lc.fxBoost;

      let ox = 0;
      let oy = 0;
      let sx = n.baseScaleX;
      let sy = n.baseScaleY;
      let rot = n.baseRotation;
      let alpha =
        n.baseAlpha *
        lc.opacity *
        (n.layerId === 'L5_animated_fx'
          ? Phaser.Math.Clamp(this.controls.fxIntensity, 0, 1.45)
          : this.controls.bgBrightness);

      switch (n.motion) {
        case 'bob':
          oy = Math.sin(arg) * n.amplitude * fxScale;
          ox = netWind * 18 * Math.cos(arg * 0.5);
          break;
        case 'sway':
          rot += Math.sin(arg) * n.amplitude * fxScale + netWind * 0.045;
          break;
        case 'sweep':
          rot += Math.sin(arg) * n.amplitude + netWind * 0.02;
          alpha *= 0.84 + 0.16 * Math.cos(arg * 2);
          break;
        case 'stretch': {
          const s = Math.sin(arg);
          sx *= 1 - s * n.amplitude * 0.35 * fxScale;
          sy *= 1 + s * n.amplitude * 0.75 * fxScale;
          break;
        }
        case 'rotate':
          rot += n.animClockSec * n.speedHz + n.phase;
          break;
        case 'pulse': {
          const p = 0.5 + 0.5 * Math.sin(arg);
          const g = n.reactsToGlare ? totalGlare * 0.38 : 0;
          sx *= 1 + p * n.amplitude * fxScale + g;
          sy *= 1 + p * n.amplitude * 0.65 * fxScale + g * 0.5;
          alpha = Math.min(1, alpha + p * 0.12 * fxScale + g);
          break;
        }
        case 'none':
        default:
          break;
      }

      if (n.reactsToGlare && n.motion !== 'pulse') {
        sx *= 1 + totalGlare * 0.24;
        sy *= 1 + totalGlare * 0.24;
        alpha = Math.min(1, alpha + totalGlare * 0.25);
      }

      n.sprite
        .setPosition(px + ox, py + oy)
        .setScale(sx, sy)
        .setRotation(rot)
        .setAlpha(Phaser.Math.Clamp(alpha, 0, 1));
    }
  }

  destroy(): void {
    for (let i = 0; i < this.nodes.length; i++) {
      this.nodes[i].sprite.destroy();
    }
    this.nodes.length = 0;
  }
}
