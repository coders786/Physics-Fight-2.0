import Phaser from 'phaser';
import { sound } from '../audio/SoundEngine';
import { ARENAS, ArenaMeta, BOSS_ARENA } from '../data/catalog';
import { ParallaxComposer, ParallaxStageRig } from '../gfx/ParallaxComposer';
import { HD_SCALE, packProceduralCanvas } from '../gfx/ProceduralTextures';
import { ensureStagePlatformSupportPack } from '../gfx/VectorPixelLayerArt';
import { ArenaId } from '../types';
import { JuiceManager } from './JuiceManager';
import {
  correctedAnchor,
  correctedAnchorList,
  correctedPlatformY,
} from './ArenaRepairs';
import {
  BREAKABLE_REBUILD_MS,
  BREAKABLE_TELEGRAPH_MS,
  CHAIN_MAX_SWAY_RAD,
  SEESAW_MAX_TILT_RAD,
} from './StagePhysics';
import { ARENA_LAYOUTS } from '../data/ArenaLayouts';
import { isDefaultBounds } from './ArenaBounds';
import {
  FULL_COLLISION_MASK,
  MAX_ONE_WAY_SURFACES,
  oneWayCategoryForIndex,
  type OneWaySurface,
} from './OneWayPlatforms';
import {
  CHAIN_LINK_H,
  MAX_BUMPERS,
  MAX_PENDULUMS,
  MAX_SEESAWS,
  MAX_SPRING_PADS,
  SEESAW_FULCRUM_H,
  SPRING_PAD_H,
  SPRING_PAD_W,
  WRECKING_BALL_R,
  planStagePhysics,
  type DeckSurface,
  type SolidBox,
} from './StagePlacement';

export interface RestZone {
  x: number;
  y: number;
  w: number;
  h: number;
  healsHp?: boolean;
  charge: number; // 0..100 anti-camping capacitance charge!
  barFill?: Phaser.GameObjects.Image;
}

export interface GlassPanel {
  body: MatterJS.BodyType | null;
  sprite: Phaser.GameObjects.Image;
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  broken: boolean;
  rebuildMs: number;
}

export interface PhysicsProp {
  kind: 'crate' | 'barrel';
  body: MatterJS.BodyType;
  sprite: Phaser.GameObjects.Image;
  hp: number;
  exploded?: boolean;
  destroyed?: boolean;
  wasInWater?: boolean;
}

export interface Bumper {
  x: number;
  y: number;
  r: number;
  sprite: Phaser.GameObjects.Image;
}

export interface SpringPad {
  x: number;
  y: number;
  body: MatterJS.BodyType;
  sprite: Phaser.GameObjects.Image;
}

export interface PendulumHazard {
  anchorX: number;
  anchorY: number;
  ropeLength: number;
  ballBody: MatterJS.BodyType;
  ballSprite: Phaser.GameObjects.Image;
  dropShadow?: Phaser.GameObjects.Image;
  chainSprites: Phaser.GameObjects.Image[];
  constraint: MatterJS.ConstraintType;
  chainBroken?: boolean;
}

export type SurfaceHazardKind = 'fire' | 'ice' | 'shock';

export interface SurfaceHazardZone {
  x: number;
  y: number;
  w: number;
  kind: SurfaceHazardKind;
  ttlMs: number;
  maxTtlMs: number;
  gfx: Phaser.GameObjects.Image;
}

export interface ReactorPylon {
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  sprite: Phaser.GameObjects.Image;
}

export interface SupportQueryHit {
  hit: boolean;
  slopeAngle: number;
  supportVx: number;
  normalX: number;
  /**
   * Vertical extent (px) of the solid that was contacted.
   *
   * Added for pillar 7: wall-slide and `WALL KICK!` must be geometrically
   * restricted to genuine vertical walls, pillars and thick blocks, and rejected
   * on thin one-way shelves and floating ledges. Without the contacted body's
   * height the fighter had no way to tell a 400px wall from a 20px ledge edge,
   * which is exactly why `WALL KICK!` re-triggered endlessly under thin ledges.
   * 0 when nothing was hit.
   */
  boxHeightPx: number;
  /**
   * World Y of the walkable top face when the contacted solid is a one-way catwalk,
   * otherwise null.
   *
   * Grounding is decided twice and independently in this game — physically by Matter
   * collision, and logically by this query, which is what `Fighter.probeGroundSupport`
   * reports as `grounded`. A one-way deck has to be suppressed in BOTH or the fighter
   * falls through the deck while `isGrounded()` still returns true, leaving jump, dash,
   * shield and the coyote-time window all reading ground that is not there. Reporting
   * the top face here is what lets `BattleScene` run the same pure predicate
   * (`OneWayPlatforms.oneWaySurfaceIsSolid`) that decides the collision mask.
   */
  oneWayTopY: number | null;
  /**
   * Id of the contacted one-way catwalk, or null.
   *
   * The id, not just a boolean, because each catwalk owns its own collision category
   * and only the specific deck a fighter is dropping through may be suppressed. A
   * blanket "one-way support is off" would drop the fighter through every catwalk at
   * once, including the one it is supposed to land on next.
   */
  oneWaySurfaceId: number | null;
}

export interface DestructiblePlatform {
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
  fillHex: number;
  trimHex: number;
  restitution: number;
  hp: number;
  maxHp: number;
  damageStage: 0 | 1 | 2 | 3; // 0=intact, 1=cracked, 2=critical, 3=collapsed
  rebuildMs: number;
  body: MatterJS.BodyType | null;
  sprite: Phaser.GameObjects.Image;
  crackSprite: Phaser.GameObjects.Image;
  supportObjs: Phaser.GameObjects.Image[];
}

export interface RubbleChunk {
  body: MatterJS.BodyType;
  sprite: Phaser.GameObjects.Image;
  ttlMs: number;
}

export interface SeesawBridge {
  pivotX: number;
  pivotY: number;
  plankBody: MatterJS.BodyType;
  plankSprite: Phaser.GameObjects.Image;
  pivotSprite: Phaser.GameObjects.Image;
  constraint: MatterJS.ConstraintType;
}

/** Platform that oscillates between two waypoints on real Matter.js constraint dynamics! */
export interface MovingPlatform {
  body: MatterJS.BodyType;
  sprite: Phaser.GameObjects.Image;
  anchorBody: MatterJS.BodyType;
  constraint: MatterJS.ConstraintType;
  waypointA: { x: number; y: number };
  waypointB: { x: number; y: number };
  speed: number; // px/sec along constraint path
  phase: number; // 0..1 oscillation phase
  periodSec: number; // full cycle time
  reversed: boolean;
}

export interface BuiltArena {
  meta: ArenaMeta;
  spawnPoints: { x: number; y: number }[];
  weaponSpawns: { x: number; y: number }[];
  bossSpawn: { x: number; y: number };
  restZones: RestZone[];
  hazardY: number | null;
  waterLevelY: number | null;
  hazardType: 'lava' | 'ocean' | 'abyss' | 'none';
  enclosed: boolean;
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  glassPanels: GlassPanel[];
  destructiblePlatforms: DestructiblePlatform[];
  rubbleChunks: RubbleChunk[];
  surfaceZones: SurfaceHazardZone[];
  props: PhysicsProp[];
  bumpers: Bumper[];
  springPads: SpringPad[];
  pendulums: PendulumHazard[];
  seesaws: SeesawBridge[];
  movingPlatforms: MovingPlatform[];
  reactorPylons: ReactorPylon[];
  /**
   * One-way (`--------`) drop-through catwalk surfaces, in build order.
   *
   * Empty for every arena until Phase C lays catwalks. `BattleScene` skips the whole
   * one-way pass when this is empty, so the 18 shipped arenas are unaffected.
   */
  oneWaySurfaces: OneWaySurface[];
  getWaterSurfaceY: (x: number, time: number) => number | null;
  getThermalUpdraft: (x: number, y: number) => number;
  getFlowForceAt: (x: number, y: number, time: number) => { fx: number; fy: number };
  isNonNewtonianSlime: boolean;
  querySupportAt: (x: number, y: number) => SupportQueryHit;
  projectShadowY: (x: number, y: number) => number | null;
  applySurfaceZone: (x: number, y: number, width: number, kind: SurfaceHazardKind) => void;
  getSurfaceAt: (x: number, y: number) => SurfaceHazardKind | null;
  severChainNear: (x: number, y: number, r: number) => boolean;
  isSolidAt: (x: number, y: number, ignoreCrates?: boolean) => boolean;
  cullToCamera: (view: Phaser.Geom.Rectangle, guardPx?: number) => void;
  parallaxRig: ParallaxStageRig;
  addCrateAt: (x: number, y: number) => void;
  update: (time: number, dt: number) => void;
  damageAtRadius: (x: number, y: number, r: number, dmg: number) => void;
  destroy: () => void;
}

function hexCss(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

export class ArenaBuilder {
  private scene: Phaser.Scene;
  private juice: JuiceManager;

  constructor(scene: Phaser.Scene, juice: JuiceManager) {
    this.scene = scene;
    this.juice = juice;
  }


  private getPlatformSupersample(w: number, h: number): number {
    return Math.round(w) <= 1850 && Math.round(h) <= 1850 ? 2 : 1;
  }

  private getPlatformTexture(
    w: number,
    h: number,
    fillHex: number,
    trimHex: number,
    arenaId?: ArenaId
  ): string {
    const rw = Math.max(24, Math.round(w));
    const rh = Math.max(18, Math.round(h));
    const SS = this.getPlatformSupersample(rw, rh);
    const themeTag = arenaId ?? 'std';
    const key = `plat_hd_${themeTag}_${rw}_${rh}_${SS}_${fillHex.toString(
      16
    )}_${trimHex.toString(16)}`;
    if (this.scene.textures.exists(key)) return key;

    const lw = rw + 8;
    const lh = rh + 8;
    packProceduralCanvas(this.scene, key, lw * SS, lh * SS, (ctx) => {
    ctx.save();
    ctx.scale(SS, SS);
    const ox = 4;
    const oy = 4;

    // Rich vertical shaded base fill
    const baseGrad = ctx.createLinearGradient(0, oy, 0, oy + rh);
    baseGrad.addColorStop(0, hexCss(fillHex));
    baseGrad.addColorStop(1, '#101426');
    ctx.fillStyle = baseGrad;
    ctx.strokeStyle = '#0b0e1c';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.roundRect(ox, oy, rw, rh, 8);
    ctx.fill();

    ctx.save();
    ctx.clip();

    if (arenaId === 'lava_pit' || arenaId === 'boss_citadel') {
      // Obsidian basalt blocks + glowing molten magma fissures!
      ctx.strokeStyle = 'rgba(255, 110, 32, 0.55)';
      ctx.lineWidth = 2.2;
      for (let gx = ox + 28; gx < ox + rw - 16; gx += 64) {
        ctx.beginPath();
        ctx.moveTo(gx, oy + 9);
        ctx.lineTo(gx - 10, oy + rh * 0.55);
        ctx.lineTo(gx + 8, oy + rh);
        ctx.stroke();
      }
    } else if (arenaId === 'ocean_boat') {
      // Oak galleon timber planks + brass portholes on thick decks!
      ctx.strokeStyle = 'rgba(0,0,0,0.34)';
      ctx.lineWidth = 1.8;
      for (let py = oy + 12; py < oy + rh; py += 10) {
        ctx.beginPath();
        ctx.moveTo(ox, py);
        ctx.lineTo(ox + rw, py);
        ctx.stroke();
      }
      if (rh >= 40) {
        for (let px = ox + 56; px < ox + rw - 46; px += 110) {
          ctx.fillStyle = '#ffd32a';
          ctx.beginPath();
          ctx.arc(px, oy + rh * 0.6, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#48dbfb';
          ctx.beginPath();
          ctx.arc(px, oy + rh * 0.6, 4.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (arenaId === 'flat_dojo') {
      // Championship Dojo Tatami Weave + Lacquered Mahogany & Gold Trim!
      ctx.fillStyle = '#251a2e';
      ctx.fillRect(ox, oy + 9, rw, Math.max(8, rh - 12));
      ctx.strokeStyle = 'rgba(255, 211, 42, 0.34)';
      ctx.lineWidth = 2.2;
      for (let gx = ox + 18; gx < ox + rw - 16; gx += 64) {
        ctx.strokeRect(gx, oy + 12, 52, Math.max(8, rh - 18));
      }
    } else if (arenaId === 'sky_shrine') {
      // Crimson pagoda wood paneling + gold lattice trim!
      ctx.strokeStyle = 'rgba(255, 211, 42, 0.28)';
      ctx.lineWidth = 2;
      for (let gx = ox + 24; gx < ox + rw - 12; gx += 48) {
        ctx.strokeRect(gx, oy + 11, 32, Math.max(8, rh - 16));
      }
    } else {
      // Precision steel cross-bracing & beveled armor plates!
      ctx.strokeStyle = 'rgba(0,0,0,0.32)';
      ctx.lineWidth = 2.6;
      for (let gx = ox; gx < ox + rw; gx += 46) {
        ctx.beginPath();
        ctx.moveTo(gx, oy + 9);
        ctx.lineTo(gx + 30, oy + rh);
        ctx.moveTo(gx + 30, oy + 9);
        ctx.lineTo(gx, oy + rh);
        ctx.stroke();
      }
    }

    // Glowing top trim rail + 32-bit pixel-dithered bevel highlight!
    ctx.fillStyle = hexCss(trimHex);
    ctx.fillRect(ox, oy, rw, Math.min(9.5, rh * 0.34));
    ctx.fillStyle = 'rgba(255,255,255,0.62)';
    ctx.fillRect(ox, oy, rw, 2.8);
    ctx.fillStyle = 'rgba(255,255,255,0.34)';
    for (let dx = ox + 4; dx < ox + rw - 4; dx += 8) {
      ctx.fillRect(dx, oy + 4, 4, 2.5);
    }
    ctx.fillStyle = 'rgba(6,8,18,0.34)';
    for (let dx = ox + 6; dx < ox + rw - 6; dx += 10) {
      ctx.fillRect(dx, oy + rh - 5, 5, 3);
    }

    // Intricate metallic rivets along rail
    for (let rx = ox + 16; rx < ox + rw - 12; rx += 48) {
      ctx.fillStyle = '#0b0e1c';
      ctx.beginPath();
      ctx.arc(rx, oy + Math.min(13.5, rh - 5), 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath();
      ctx.arc(rx - 0.6, oy + Math.min(12.8, rh - 5.6), 1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.beginPath();
    ctx.roundRect(ox, oy, rw, rh, 8);
    ctx.stroke();

    ctx.restore();
    });
    return key;
  }

  private getGlassTexture(w: number, h: number, state: 0 | 1 | 2): string {
    const rw = Math.round(w);
    const rh = Math.round(h);
    const SS = this.getPlatformSupersample(rw, rh);
    const key = `glass_hd_${rw}_${rh}_${SS}_${state}`;
    if (this.scene.textures.exists(key)) return key;

    const lw = rw + 8;
    const lh = rh + 8;
    packProceduralCanvas(this.scene, key, lw * SS, lh * SS, (ctx) => {
    ctx.save();
    ctx.scale(SS, SS);
    const ox = 4;
    const oy = 4;

    const gGrad = ctx.createLinearGradient(ox, oy, ox + rw, oy + rh);
    if (state === 0) {
      gGrad.addColorStop(0, 'rgba(130, 248, 255, 0.86)');
      gGrad.addColorStop(1, 'rgba(34, 184, 232, 0.72)');
    } else if (state === 1) {
      gGrad.addColorStop(0, 'rgba(112, 225, 245, 0.78)');
      gGrad.addColorStop(1, 'rgba(56, 178, 226, 0.64)');
    } else {
      gGrad.addColorStop(0, 'rgba(255, 118, 138, 0.84)');
      gGrad.addColorStop(1, 'rgba(255, 71, 87, 0.68)');
    }

    ctx.fillStyle = gGrad;
    ctx.beginPath();
    ctx.roundRect(ox, oy, rw, rh, 5);
    ctx.fill();

    // High-contrast #070914 ink border + luminous neon cyan inner rim so glass panels pop 100% clearly!
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 3.6;
    ctx.stroke();
    ctx.strokeStyle = state === 2 ? '#ff6b81' : '#e4feff';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(ox + 1.5, oy + 1.5, rw - 3, rh - 3);

    // Diagonal crystal sheen streaks
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.fillRect(ox + 6, oy + 3, rw - 12, 3.5);

    if (state >= 1) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(ox + rw * 0.45, oy);
      ctx.lineTo(ox + rw * 0.52, oy + rh * 0.55);
      ctx.lineTo(ox + rw * 0.38, oy + rh);
      if (state === 2) {
        ctx.moveTo(ox + rw * 0.52, oy + rh * 0.55);
        ctx.lineTo(ox + rw * 0.72, oy + rh);
        ctx.moveTo(ox + rw * 0.24, oy);
        ctx.lineTo(ox + rw * 0.38, oy + rh * 0.7);
      }
      ctx.stroke();
    }

    ctx.restore();
    });
    return key;
  }

  build(
    arenaId: ArenaId,
    onBarrelExplosion: (x: number, y: number) => void,
    fighterCount = 2
  ): BuiltArena {
    const isGrand4P = fighterCount >= 3 && arenaId !== 'boss_citadel';
    const meta =
      arenaId === 'boss_citadel'
        ? BOSS_ARENA
        : ARENAS.find((a) => a.id === arenaId) || ARENAS[0];

    const worldObjs: Phaser.GameObjects.GameObject[] = [];
    const staticBodies: MatterJS.BodyType[] = [];
    const removedBodies = new Set<MatterJS.BodyType>();
    const glassPanels: GlassPanel[] = [];
    const destructiblePlatforms: DestructiblePlatform[] = [];
    const rubbleChunks: RubbleChunk[] = [];
    const surfaceZones: SurfaceHazardZone[] = [];
    const allPlatformSurfaces: { x: number; topY: number; w: number; dp?: DestructiblePlatform }[] = [];
    const fastSolidBoxes: {
      minX: number;
      maxX: number;
      minY: number;
      maxY: number;
      dp?: DestructiblePlatform;
      gp?: GlassPanel;
      /** True for a `--------` one-way drop-through catwalk. */
      oneWay?: boolean;
      /** Id of the catwalk in `oneWaySurfaces`, when `oneWay`. */
      oneWayId?: number;
    }[] = [];
    // One-way catwalk surfaces, exposed on BuiltArena so BattleScene can decide the
    // collision mask and support suppression per fighter per tick. Empty for every
    // arena until Phase C starts laying catwalks, and the whole feature is skipped
    // when it is — so the 18 shipped arenas are bit-for-bit unaffected.
    const oneWaySurfaces: OneWaySurface[] = [];
    const props: PhysicsProp[] = [];
    const bumpers: Bumper[] = [];
    const springPads: SpringPad[] = [];
    const pendulums: PendulumHazard[] = [];
    const seesaws: SeesawBridge[] = [];
    const movingPlatforms: MovingPlatform[] = [];
    const restZones: RestZone[] = [];
    const reactorPylons: ReactorPylon[] = [];
    const swayingBanners: { spr: Phaser.GameObjects.Image; phase: number }[] = [];
    const supPack = ensureStagePlatformSupportPack(this.scene, arenaId);
    const levPulseNodes: {
      spr: Phaser.GameObjects.Image;
      frames: [string, string];
      baseY: number;
      phase: number;
    }[] = [];

    const findLowerDeckTopY = (px: number, fromY: number): number | null => {
      let bestY: number | null = null;
      for (let i = 0; i < allPlatformSurfaces.length; i++) {
        const s = allPlatformSurfaces[i];
        if (s.dp) continue;
        if (
          px >= s.x - s.w * 0.48 &&
          px <= s.x + s.w * 0.48 &&
          s.topY > fromY + 34 &&
          (bestY === null || s.topY < bestY)
        ) {
          bestY = s.topY;
        }
      }
      return bestY;
    };

    const mountPlatformSupports = (
      x: number,
      y: number,
      w: number,
      h: number,
      angle: number,
      isBreakable: boolean
    ): Phaser.GameObjects.Image[] => {
      const created: Phaser.GameObjects.Image[] = [];
      // Skip tilted bevels, tall vertical walls, and Vault Zero's top ceiling slab (y <= 145)
      if (Math.abs(angle) > 0.2 || h > 110 || y <= 145 || y > 795) return created;

      const botDeckY = y + h * 0.5;

      // 1) SKY SHRINE FLOATING ISLANDS: Carved Crystalline Bedrock Keels + Gravitite Roots!
      if (arenaId === 'sky_shrine' && !isBreakable && (y >= 490 || h >= 36)) {
        const keelPositions =
          w >= 1000 ? [-0.3, 0, 0.3] : w >= 480 ? [-0.22, 0.22] : [0];
        for (let ki = 0; ki < keelPositions.length; ki++) {
          const kx = x + w * keelPositions[ki];
          const keelW = Math.min(380, Math.max(210, w / keelPositions.length * 0.92));
          const keelH = w >= 1000 && keelPositions[ki] === 0 ? 225 : 175;
          const keel = this.scene.add
            .image(kx, botDeckY - 4, supPack.islandKeelKey)
            .setOrigin(0.5, 0)
            .setDisplaySize(keelW, keelH)
            .setAlpha(0.96)
            .setDepth(2.9);
          worldObjs.push(keel);
          created.push(keel);

          const pulse = this.scene.add
            .image(kx, botDeckY + keelH - 8, supPack.levPulseFrames[0])
            .setOrigin(0.5, 0.2)
            .setScale(0.78)
            .setAlpha(0.84)
            .setDepth(2.7);
          worldObjs.push(pulse);
          created.push(pulse);
          levPulseNodes.push({
            spr: pulse,
            frames: supPack.levPulseFrames,
            baseY: botDeckY + keelH - 8,
            phase: ki * 1.4 + x * 0.003,
          });
        }
        return created;
      }

      // 2) HARBOR WATCHTOWERS / VAULT ZERO CEILING & GALLERY STRUTS: Structural Tier Posts!
      const isHarborWatchtower =
        arenaId === 'ocean_boat' && y >= 490 && y < 565 && (x < 700 || x > 1900);
      const isVaultLowerGallery =
        arenaId === 'ricochet_cage' && !isBreakable && y >= 600 && y < 740;
      if (isHarborWatchtower || isVaultLowerGallery) {
        for (const frac of [-0.34, 0.34]) {
          const px = x + w * frac;
          const deckBelow = findLowerDeckTopY(px, botDeckY) ?? (arenaId === 'ricochet_cage' ? 744 : 644);
          const strutH = Math.max(48, deckBelow - botDeckY + 6);
          const strut = this.scene.add
            .image(px, botDeckY - 3, supPack.tierStrutKey)
            .setOrigin(0.5, 0)
            .setDisplaySize(34, strutH)
            .setAlpha(0.95)
            .setDepth(2.8);
          const cap = this.scene.add
            .image(px, botDeckY - 4, supPack.capitalKey)
            .setOrigin(0.5, 0)
            .setDisplaySize(58, 22)
            .setDepth(2.9);
          const plinth = this.scene.add
            .image(px, deckBelow + 2, supPack.plinthKey)
            .setOrigin(0.5, 1)
            .setDisplaySize(62, 24)
            .setDepth(2.9);
          worldObjs.push(strut, cap, plinth);
          created.push(strut, cap, plinth);
        }
        return created;
      }

      // 3) VAULT ZERO HIGH CENTER DECK (y <= 390): Overhead Hydraulic Ceiling Suspension Struts!
      if (arenaId === 'ricochet_cage' && !isBreakable && y <= 390) {
        const ceilBottomY = 132;
        const hangerH = Math.max(60, y - h * 0.5 - ceilBottomY + 6);
        for (const frac of [-0.34, 0.34]) {
          const px = x + w * frac;
          const hanger = this.scene.add
            .image(px, ceilBottomY - 2, supPack.tierStrutKey)
            .setOrigin(0.5, 0)
            .setDisplaySize(30, hangerH)
            .setAlpha(0.93)
            .setDepth(2.6);
          const baseBracket = this.scene.add
            .image(px, y - h * 0.5 + 4, supPack.plinthKey)
            .setOrigin(0.5, 1)
            .setDisplaySize(54, 20)
            .setDepth(2.8);
          worldObjs.push(hanger, baseBracket);
          created.push(hanger, baseBracket);
        }
        return created;
      }

      // 4) ELEVATED PLATFORMS (y < 562 or Breakable): Stage-Authentic Active Levitation / Repulsor / Cloud-Seal Pods!
      if (isBreakable || y < 562) {
        const podOffsets = w >= 430 ? [-0.26, 0.26] : [0];
        const podW = w >= 430 ? Math.min(176, w * 0.42) : Math.min(204, w * 0.68);
        for (let pi = 0; pi < podOffsets.length; pi++) {
          const px = x + w * podOffsets[pi];
          const pod = this.scene.add
            .image(px, botDeckY - 4, supPack.levPodKey)
            .setOrigin(0.5, 0)
            .setDisplaySize(podW, 64)
            .setAlpha(0.96)
            .setDepth(2.85);
          const pulse = this.scene.add
            .image(px, botDeckY + 42, supPack.levPulseFrames[0])
            .setOrigin(0.5, 0)
            .setDisplaySize(podW * 0.86, 54)
            .setAlpha(0.88)
            .setDepth(2.75);
          worldObjs.push(pod, pulse);
          created.push(pod, pulse);
          levPulseNodes.push({
            spr: pulse,
            frames: supPack.levPulseFrames,
            baseY: botDeckY + 42,
            phase: pi * 1.57 + x * 0.004 + y * 0.01,
          });
        }
        return created;
      }

      // 5) GROUND & MAIN-TIER DECKS (y >= 562): Full Load-Bearing Columns + Capitals + Grounded Plinths!
      const pillarTex =
        arenaId === 'flat_dojo' || arenaId === 'sky_shrine'
          ? 'px_pillar_dojo'
          : arenaId === 'lava_pit' || arenaId === 'boss_citadel'
            ? 'px_pillar_forge'
            : 'px_pillar_cyber';
      const hasPxPillar = this.scene.textures.exists(pillarTex);
      const cols =
        w >= 1700
          ? [-0.42, -0.21, 0, 0.21, 0.42]
          : w >= 1250
            ? [-0.4, -0.14, 0.14, 0.4]
            : w >= 620
              ? [-0.35, 0, 0.35]
              : w >= 320
                ? [-0.32, 0.32]
                : [0];

      const isFluidStage =
        arenaId === 'lava_pit' ||
        arenaId === 'ocean_boat' ||
        arenaId === 'box_warehouse' ||
        arenaId === 'boss_citadel';
      const defaultFootY = isFluidStage
        ? 1045
        : arenaId === 'ricochet_cage'
          ? 852
          : 880;

      for (const frac of cols) {
        const px = x + w * frac;
        const topY = botDeckY - 5;
        const lowerDeckY = findLowerDeckTopY(px, botDeckY);
        const footY = lowerDeckY !== null ? lowerDeckY + 2 : defaultFootY;
        const colHeight = Math.max(76, footY - topY);

        const pil = this.scene.add
          .image(px, topY, hasPxPillar ? pillarTex : 'ui_bar_slot')
          .setOrigin(0.5, 0)
          .setDisplaySize(hasPxPillar ? 68 : 48, colHeight)
          .setAlpha(0.96)
          .setDepth(2.8);
        const cap = this.scene.add
          .image(px, topY - 1, supPack.capitalKey)
          .setOrigin(0.5, 0)
          .setDisplaySize(96, 30)
          .setAlpha(0.97)
          .setDepth(2.9);
        worldObjs.push(pil, cap);
        created.push(pil, cap);

        // Seat solid carved/bolted base plinth right where column meets lower deck or dry ground floor!
        if (lowerDeckY !== null || !isFluidStage) {
          const plinth = this.scene.add
            .image(px, footY + 2, supPack.plinthKey)
            .setOrigin(0.5, 1)
            .setDisplaySize(102, 36)
            .setAlpha(0.98)
            .setDepth(3.25);
          worldObjs.push(plinth);
          created.push(plinth);
        }
      }
      return created;
    };

    let explosionRecursionDepth = 0;

    const safeRemoveBody = (b: MatterJS.BodyType) => {
      if (removedBodies.has(b)) return;
      removedBodies.add(b);
      this.scene.matter?.world?.remove(b);
    };

    const drawPlatformCracks = (dp: DestructiblePlatform) => {
      if (dp.damageStage === 0 || dp.damageStage === 3) {
        dp.crackSprite.setVisible(false);
        return;
      }
      const isCrit = dp.damageStage === 2;
      dp.crackSprite
        .setTexture(isCrit ? 'fx_plat_crack_2' : 'fx_plat_crack_1')
        .setDisplaySize(dp.w * 0.96, dp.h * 0.92)
        .setAlpha(0.95)
        .setVisible(true);
    };

    const addPlatform = (
      x: number,
      y: number,
      w: number,
      h: number,
      fillHex = 0x2c3359,
      trimHex = meta.accent,
      restitution = 0.06,
      angle = 0,
      destructible = false,
      oneWay = false
    ): MatterJS.BodyType => {
      // Pillar 1 — apply the audit-verified geometry repair for this authored
      // ledge: raises head-bonk ceilings and lifts decks that hung too low over
      // lava. Walls/shell blocks are never in the table, so blast zones and the
      // chamber silhouette are untouched.
      y = correctedPlatformY(arenaId, x, y, w, h);
      // Each catwalk gets its OWN collision category bit. One shared category cannot
      // work: clearing it is all-or-nothing, and a fighter standing on an upper deck is
      // always above every deck below it, so the union is always "solid" and it can
      // never drop through. Past the cap the deck degrades to ordinary solid geometry
      // and says so, rather than aliasing two catwalks onto one bit and making them
      // pass through together.
      const oneWayCategory = oneWay ? oneWayCategoryForIndex(oneWaySurfaces.length) : null;
      if (oneWay && oneWayCategory === null) {
        console.warn(
          `[ArenaBuilder] ${arenaId}: one-way catwalk #${oneWaySurfaces.length + 1} exceeds ` +
            `MAX_ONE_WAY_SURFACES (${MAX_ONE_WAY_SURFACES}); building it solid instead.`
        );
      }
      const isOneWay = oneWayCategory !== null;
      const oneWayId = isOneWay ? oneWaySurfaces.length + 1 : null;
      const sx = x;
      const sy = y;
      const sw = w;
      const sh = h;
      const b = this.scene.matter.bodies.rectangle(sx, sy, sw, sh, {
        isStatic: true,
        angle,
        friction: 0.65,
        restitution,
        // Label stays 'arena_wall' for one-way decks: BattleScene's wall-slam bonus
        // damage keys on it, and a catwalk is still a surface to be slammed into. The
        // one-way identity travels in the collision category and in fastSolidBoxes.
        label: 'arena_wall',
        ...(isOneWay
          ? {
              collisionFilter: {
                category: oneWayCategory,
                mask: FULL_COLLISION_MASK,
                group: 0,
              },
            }
          : {}),
      });
      if (oneWayId !== null) {
        // Carried on the body so the Matter-intersection grounding path in
        // `Fighter.probeGroundSupport` can name the catwalk too, not just the
        // fast-box path. Both grounding paths must report the same identity.
        (b as unknown as { oneWaySurfaceId?: number }).oneWaySurfaceId = oneWayId;
      }
      this.scene.matter.world.add(b);
      staticBodies.push(b);

      const platScale = 1 / this.getPlatformSupersample(sw, sh);
      const spr = this.scene.add
        .image(
          sx,
          sy,
          this.getPlatformTexture(sw, sh, fillHex, trimHex, arenaId)
        )
        .setScale(platScale)
        .setRotation(angle)
        .setDepth(5);
      worldObjs.push(spr);

      // Only designated tactical bridges are destructible so core stair-step routes NEVER break!
      const isInteriorBreakable = destructible;
      const supportObjs = mountPlatformSupports(sx, sy, sw, sh, angle, isInteriorBreakable);
      let dpRef: DestructiblePlatform | undefined;
      if (isInteriorBreakable) {
        const crackSprite = this.scene.add
          .image(sx, sy, 'fx_plat_crack_1')
          .setDisplaySize(sw * 0.96, sh * 0.92)
          .setRotation(angle)
          .setDepth(6.5)
          .setVisible(false);
        worldObjs.push(crackSprite);
        const maxHp = Math.round(105 + sw * 0.18);
        dpRef = {
          x: sx,
          y: sy,
          w: sw,
          h: sh,
          angle,
          fillHex,
          trimHex,
          restitution,
          hp: maxHp,
          maxHp,
          damageStage: 0,
          rebuildMs: 0,
          body: b,
          sprite: spr,
          crackSprite,
          supportObjs,
        };
        destructiblePlatforms.push(dpRef);
      }
      if (Math.abs(angle) < 0.2 && sw >= 140 && sh <= 80 && sy > 150) {
        allPlatformSurfaces.push({ x: sx, topY: sy - sh * 0.5, w: sw, dp: dpRef });
      }
      let boxMinX: number;
      let boxMaxX: number;
      let boxMinY: number;
      let boxMaxY: number;
      if (Math.abs(angle) < 0.08) {
        boxMinX = sx - sw * 0.5;
        boxMaxX = sx + sw * 0.5;
        boxMinY = sy - sh * 0.5;
        boxMaxY = sy + sh * 0.5;
        fastSolidBoxes.push({
          minX: boxMinX,
          maxX: boxMaxX,
          minY: boxMinY,
          maxY: boxMaxY,
          dp: dpRef,
          oneWay: isOneWay || undefined,
          oneWayId: oneWayId ?? undefined,
        });
      } else {
        // Include angled ricochet banks in fast AABB envelope with conservative bounds
        const ca = Math.abs(Math.cos(angle));
        const sa = Math.abs(Math.sin(angle));
        const hw = (sw * ca + sh * sa) * 0.45;
        const hh = (sw * sa + sh * ca) * 0.45;
        boxMinX = sx - hw;
        boxMaxX = sx + hw;
        boxMinY = sy - hh;
        boxMaxY = sy + hh;
        fastSolidBoxes.push({
          minX: boxMinX,
          maxX: boxMaxX,
          minY: boxMinY,
          maxY: boxMaxY,
          oneWay: isOneWay || undefined,
          oneWayId: oneWayId ?? undefined,
        });
      }
      if (isOneWay) {
        oneWaySurfaces.push({
          // 1-based and assigned in build order, so the id is stable for a given
          // arena layout — the drop window is keyed by it.
          id: oneWayId!,
          minX: boxMinX,
          maxX: boxMaxX,
          topY: boxMinY,
          // The underside: a dropping fighter must clear the whole slab before the
          // deck goes solid again, or it is caught inside the landing tolerance and
          // pops back up onto the surface it just dropped through.
          bottomY: boxMaxY,
          category: oneWayCategory,
        });
      }
      return b;
    }

    const addMovingPlatform = (
      _x: number,
      _y: number,
      w: number,
      h: number,
      ax: number,
      ay: number,
      bx: number,
      by: number,
      periodSec: number,
      fillHex = 0x2c3359,
      trimHex = meta.accent
    ): void => {
      const sw = w;
      const sh = h;
      const sax = ax;
      const say = ay;
      const sbx = bx;
      const sby = by;
      const cx = (sax + sbx) * 0.5;
      const cy = (say + sby) * 0.5;
      const body = this.scene.matter.bodies.rectangle(cx, cy, sw, sh, {
        isStatic: false,
        friction: 0.9, // high friction carries fighters standing on deck
        restitution: 0.1,
        // Densities are scaled by 0.309 to match the recalibrated fighter mass
        // scale, preserving every prop:fighter mass ratio in the game.
        density: 0.000927,
        label: 'moving_platform',
        collisionFilter: { category: 2, mask: 1 | 2 | 4, group: 0 }, // fighters, platforms, props
      });
      this.scene.matter.world.add(body);

      const anchorBody = this.scene.matter.bodies.rectangle(cx, cy, 1, 1, {
        isStatic: true,
        label: 'moving_platform_anchor',
      });
      this.scene.matter.world.add(anchorBody);

      // Damped spring constraint pulls platform toward its oscillation target
      const constraint = this.scene.matter.add.worldConstraint(
        body,
        0,
        0.15,
        {
          pointA: { x: cx, y: cy },
          pointB: { x: cx, y: cy },
          stiffness: 0.15,
          damping: 0.95,
        }
      );

      const sprite = this.scene.add
        .image(cx, cy, this.getPlatformTexture(sw, sh, fillHex, trimHex, arenaId))
        .setScale(1 / this.getPlatformSupersample(sw, sh))
        .setDepth(5);
      worldObjs.push(sprite);

      movingPlatforms.push({
        body,
        sprite,
        anchorBody,
        constraint,
        waypointA: { x: sax, y: say },
        waypointB: { x: sbx, y: sby },
        // Speed in px/sec so the platform crosses the full waypoint span once per period:
        speed: Math.hypot(sbx - sax, sby - say) / periodSec,
        phase: 0,
        periodSec,
        reversed: false,
      });
    };

    /* ================================================================== */
    /* Pillar 5 — interactive stage physics elements.                      */
    /*                                                                     */
    /* These four builders close a real gap: `seesaws`, `bumpers`,           */
    /* `springPads` and `pendulums` were declared on `BuiltArena`, had full   */
    /* update loops here, full collision responses in `BattleScene` and       */
    /* `WeaponSystem`, full trajectory prediction in `TrajectorySight`, and   */
    /* five generated textures (`prop_wrecking_ball`, `prop_chain_link`,      */
    /* `prop_spring_pad`, `prop_seesaw_pivot`, `prop_bumper`) — but not one    */
    /* creation site. Every consumer iterated an array that was always        */
    /* empty, so the round-intro callout advertised TILTING BRIDGES and       */
    /* CHAIN ANVILS on stages where neither existed.                          */
    /*                                                                     */
    /* Placement is derived from the decks that actually got built rather     */
    /* than authored per arena, and every candidate is clearance-checked, so  */
    /* an element is never spawned intersecting geometry. An arena with no    */
    /* legal spot gets no element — `populateStagePhysics` reports what it    */
    /* really built and the audit asserts the callout matches.                */
    /* ================================================================== */

    /**
     * A hinged catapult plank balanced on a fulcrum standing on a *narrow* ledge.
     *
     * The ledge must be narrow relative to the plank on purpose: the plank tilts up
     * to `SEESAW_MAX_TILT_RAD`, which drops each end by `halfW * sin(tilt)` — about
     * 86px for a 460px plank. If the ledge extended that far the ends would drive
     * into it, so the ledge is required to be well inside the plank's span and the
     * swept region is clearance-checked before anything is created.
     */
    const addSeesaw = (
      pivotX: number,
      pivotY: number,
      plankW: number,
      plankH: number
    ): void => {
      if (seesaws.length >= MAX_SEESAWS) return;
      if (!this.scene.textures.exists('prop_seesaw_pivot')) return;

      // Plank centre sits above the fulcrum so the plank rests ON the pivot and
      // hinges at its own bottom centre — a real torque arm, not a sliding pin.
      // Clearance for the whole tilt sweep was verified by `planStagePhysics`.
      const plankCY = pivotY - plankH * 0.5 - SEESAW_FULCRUM_H;

      const body = this.scene.matter.bodies.rectangle(pivotX, plankCY, plankW, plankH, {
        isStatic: false,
        friction: 0.92, // carries a fighter standing on the deck end
        restitution: 0.08,
        // Same density scale as `addMovingPlatform` so prop:fighter mass ratios hold.
        density: 0.000927,
        label: 'seesaw_plank',
        collisionFilter: { category: 2, mask: 1 | 2 | 4, group: 0 },
      });
      this.scene.matter.world.add(body);

      const constraint = this.scene.matter.add.worldConstraint(body, 0, 0.9, {
        pointA: { x: pivotX, y: pivotY - 38 },
        pointB: { x: 0, y: plankH * 0.5 },
        stiffness: 0.9,
        damping: 0.02,
      });

      const plankSprite = this.scene.add
        .image(
          pivotX,
          plankCY,
          this.getPlatformTexture(plankW, plankH, 0x2c3359, meta.accent, arenaId)
        )
        .setScale(1 / this.getPlatformSupersample(plankW, plankH))
        .setDepth(5.4);
      const pivotSprite = this.scene.add
        .image(pivotX, pivotY - 19, 'prop_seesaw_pivot')
        .setScale(HD_SCALE)
        .setDepth(5.6);
      worldObjs.push(plankSprite, pivotSprite);

      seesaws.push({ pivotX, pivotY, plankBody: body, plankSprite, pivotSprite, constraint });
      allPlatformSurfaces.push({ x: pivotX, topY: plankCY - plankH * 0.5, w: plankW });
    };

    /**
     * Pinball bumper: a fixed disc that ricochets projectiles (handled geometrically
     * in `WeaponSystem`) and bounces fighters (handled by its static Matter body).
     *
     * Mounted in open air rather than on a deck — a bumper buried in a ledge has no
     * approach angle and cannot be bounced off.
     */
    const addBumper = (x: number, y: number, r: number): void => {
      if (bumpers.length >= MAX_BUMPERS) return;
      if (!this.scene.textures.exists('prop_bumper')) return;

      const body = this.scene.matter.bodies.circle(x, y, r, {
        isStatic: true,
        friction: 0.02,
        restitution: 0.86,
        label: 'bumper',
        collisionFilter: { category: 2, mask: 1 | 2 | 4, group: 0 },
      });
      this.scene.matter.world.add(body);
      staticBodies.push(body);

      const sprite = this.scene.add
        .image(x, y, 'prop_bumper')
        .setDisplaySize(r * 2, r * 2)
        .setDepth(13);
      worldObjs.push(sprite);
      bumpers.push({ x, y, r, sprite });
    };

    /**
     * Super-spring launch pad resting on a deck.
     *
     * `BattleScene` reads `body.springRef.sprite` to play the squash tween, so the
     * record is attached to the body exactly as the glass panels attach `glassRef`.
     * The pad is placed with its base on the deck top, never sunk into it.
     */
    const addSpringPad = (x: number, deckTopY: number): void => {
      if (springPads.length >= MAX_SPRING_PADS) return;
      if (!this.scene.textures.exists('prop_spring_pad')) return;

      const cy = deckTopY - SPRING_PAD_H * 0.5;
      const body = this.scene.matter.bodies.rectangle(x, cy, SPRING_PAD_W, SPRING_PAD_H, {
        isStatic: true,
        friction: 0.62,
        restitution: 0.1,
        label: 'spring_pad',
        collisionFilter: { category: 2, mask: 1 | 2 | 4, group: 0 },
      });
      this.scene.matter.world.add(body);
      staticBodies.push(body);

      const sprite = this.scene.add
        .image(x, cy, 'prop_spring_pad')
        .setScale(HD_SCALE)
        .setDepth(13.2);
      worldObjs.push(sprite);

      const sp: SpringPad = { x, y: cy, body, sprite };
      (body as unknown as { springRef?: SpringPad }).springRef = sp;
      springPads.push(sp);

      // Walkable: the pad top is a surface fighters can stand on and launch from.
      allPlatformSurfaces.push({ x, topY: deckTopY - SPRING_PAD_H, w: SPRING_PAD_W });
      fastSolidBoxes.push({
        minX: x - SPRING_PAD_W * 0.5,
        maxX: x + SPRING_PAD_W * 0.5,
        minY: deckTopY - SPRING_PAD_H,
        maxY: deckTopY,
      });
    };

    /**
     * Severable wrecking-ball pendulum hung from an anchor high above a deck.
     *
     * The anchor must be far enough above the deck that the ball's lowest swing
     * point clears it, and the sweep must be free of other geometry — otherwise the
     * ball rests inside a platform and the constraint fights the collider every step.
     */
    const addPendulum = (anchorX: number, anchorY: number, ropeLength: number): void => {
      if (pendulums.length >= MAX_PENDULUMS) return;
      if (!this.scene.textures.exists('prop_wrecking_ball')) return;
      if (!this.scene.textures.exists('prop_chain_link')) return;

      // Start offset from vertical so the ball is already swinging when the round
      // opens instead of hanging dead until somebody touches it.
      const startAng = CHAIN_MAX_SWAY_RAD * 2.6;
      const bx = anchorX + Math.sin(startAng) * ropeLength;
      const by = anchorY + Math.cos(startAng) * ropeLength;

      const ballBody = this.scene.matter.bodies.circle(bx, by, WRECKING_BALL_R, {
        isStatic: false,
        friction: 0.06,
        restitution: 0.34,
        frictionAir: 0.012,
        // ~7 mass units: heavier than a crate (~2) and a fighter (~1.08) so it
        // clobbers, but not so heavy that it drags the constraint solver.
        density: 0.0012,
        label: 'wrecking_ball',
        collisionFilter: { category: 4, mask: 1 | 2 | 4, group: 0 },
      });
      this.scene.matter.world.add(ballBody);

      const constraint = this.scene.matter.add.worldConstraint(ballBody, ropeLength, 0.88, {
        pointA: { x: anchorX, y: anchorY },
        pointB: { x: 0, y: 0 },
        stiffness: 0.88,
        damping: 0.005,
      });

      const ballSprite = this.scene.add
        .image(bx, by, 'prop_wrecking_ball')
        .setScale(HD_SCALE)
        .setDepth(15);
      worldObjs.push(ballSprite);

      const dropShadow = this.scene.textures.exists('fx_contact_shadow')
        ? this.scene.add
            .image(bx, by, 'fx_contact_shadow')
            .setScale(HD_SCALE)
            .setDepth(4.2)
            .setAlpha(0.5)
            .setVisible(false)
        : undefined;
      if (dropShadow) worldObjs.push(dropShadow);

      const chainSprites: Phaser.GameObjects.Image[] = [];
      const n = Math.max(4, Math.min(18, Math.round(ropeLength / CHAIN_LINK_H)));
      const slope = Math.atan2(by - anchorY, bx - anchorX) + Math.PI / 2;
      for (let k = 0; k < n; k++) {
        const frac = (k + 0.5) / n;
        const lk = this.scene.add
          .image(
            anchorX + (bx - anchorX) * frac,
            anchorY + (by - anchorY) * frac,
            'prop_chain_link'
          )
          .setScale(HD_SCALE)
          .setRotation(slope)
          .setDepth(14.6);
        worldObjs.push(lk);
        chainSprites.push(lk);
      }

      pendulums.push({
        anchorX,
        anchorY,
        ropeLength,
        ballBody,
        ballSprite,
        dropShadow,
        chainSprites,
        constraint,
        chainBroken: false,
      });
    };

    const addRestZone = (
      x: number,
      y: number,
      w: number,
      h: number,
      healsHp = true
    ) => {
      const sx = x;
      const sy = y;
      const sw = w;
      const sh = h;
      // Flush-mounted Glowing Capacitance Rune Pad bolted onto platform deck (ZERO floating wireframe boxes!)
      const deckY = sy + sh * 0.5;
      const padW = Math.min(184, sw * 0.84);
      if (this.scene.textures.exists('fx_heal_pad_deck')) {
        const padSpr = this.scene.add
          .image(sx, deckY - 12, 'fx_heal_pad_deck')
          .setDisplaySize(padW, 34)
          .setDepth(5.6);
        worldObjs.push(padSpr);
      }
      const barBg = this.scene.add
        .image(sx, deckY + 4, 'ui_bar_dark')
        .setDisplaySize(padW * 0.68, 5)
        .setAlpha(0.9)
        .setDepth(6.2);
      const barFill = this.scene.add
        .image(
          sx - (padW * 0.64) / 2,
          deckY + 4,
          healsHp ? 'ui_bar_green' : 'ui_bar_cyan'
        )
        .setDisplaySize(padW * 0.64, 3)
        .setOrigin(0, 0.5)
        .setAlpha(0.95)
        .setDepth(6.3);
      worldObjs.push(barBg, barFill);
      restZones.push({ x: sx, y: sy, w: sw, h: sh, healsHp, charge: 100, barFill });
    };

    const addReactorPylon = (x: number, y: number) => {
      const spr = this.scene.add
        .image(
          x,
          y,
          this.scene.textures.exists('fx_reactor_pylon')
            ? 'fx_reactor_pylon'
            : 'prop_bumper'
        )
        .setScale(HD_SCALE)
        .setDepth(9);
      worldObjs.push(spr);
      reactorPylons.push({
        x,
        y,
        hp: 85,
        maxHp: 85,
        destroyed: false,
        sprite: spr,
      });
    };

    const addCrate = (x: number, y: number) => {
      if (props.length >= 24) return;
      const body = this.scene.matter.bodies.rectangle(x, y, 54, 54, {
        friction: 0.42,
        restitution: 0.36,
        density: 0.00068,
        label: 'prop_crate',
      });
      this.scene.matter.world.add(body);
      const sprite = this.scene.add
        .image(x, y, 'prop_crate')
        .setDisplaySize(56, 56)
        .setDepth(14);
      props.push({ kind: 'crate', body, sprite, hp: 38 });
    };

    const addGlassPanel = (x: number, y: number, w: number, h: number) => {
      const body = this.scene.matter.bodies.rectangle(x, y, w, h, {
        isStatic: true,
        friction: 0.38,
        restitution: 0.22,
        label: 'glass_panel',
      });
      this.scene.matter.world.add(body);
      staticBodies.push(body);

      const sprite = this.scene.add
        .image(x, y, this.getGlassTexture(w, h, 0))
        .setScale(1 / this.getPlatformSupersample(w, h))
        .setDepth(8);
      worldObjs.push(sprite);

      const gp: GlassPanel = {
        body,
        sprite,
        x,
        y,
        w,
        h,
        hp: 46,
        maxHp: 46,
        broken: false,
        rebuildMs: 0,
      };
      (body as unknown as { glassRef?: GlassPanel }).glassRef = gp;
      glassPanels.push(gp);
      allPlatformSurfaces.push({ x, topY: y - h * 0.5, w });
      fastSolidBoxes.push({
        minX: x - w * 0.5,
        maxX: x + w * 0.5,
        minY: y - h * 0.5,
        maxY: y + h * 0.5,
        gp,
      });
    };

    let spawnPoints: { x: number; y: number }[] = [
      { x: 680, y: 540 },
      { x: 1920, y: 540 },
      { x: 1080, y: 420 },
      { x: 1520, y: 420 },
    ];
    let weaponSpawns: { x: number; y: number }[] = [
      { x: 420, y: 460 },
      { x: 960, y: 500 },
      { x: 1300, y: 310 },
      { x: 1640, y: 500 },
      { x: 2180, y: 460 },
    ];
    const bossSpawn = { x: 1300, y: 340 };
    let hazardY: number | null = 985;
    let waterLevelY: number | null = null;
    let hazardType: 'lava' | 'ocean' | 'abyss' | 'none' = 'lava';
    let enclosed = false;
    let bounds = {
      minX: -1080,
      maxX: 3680,
      minY: -540,
      maxY: 1320,
    };

    let boatParts: {
      body?: MatterJS.BodyType;
      spr?: Phaser.GameObjects.Image;
      ox: number;
      oy: number;
    }[] = [];
    let boatDeckSpr: Phaser.GameObjects.Image | null = null;

    const addDeco = (texKey: string, x: number, y: number, scale = 1, depth = 2) => {
      const spr = this.scene.add
        .image(x, y, texKey)
        .setScale(scale * HD_SCALE)
        .setDepth(depth);
      worldObjs.push(spr);
      return spr;
    };

    switch (arenaId) {
      case 'flat_dojo': {
        // =====================================================================
        // GRAND TWILIGHT SANCTUARY — Colossal Multi-Wing Citadel of Mount Kurokami!
        // - Expanded 2760px (2P) / 3320px (4P) panoramic architectural scale!
        // - Zero random traps/bumpers/crates — 100% pure cause-and-effect geometry!
        // =====================================================================
        hazardY = 985;
        hazardType = 'abyss';

        const mainW = isGrand4P ? 2160 : 1880;
        addPlatform(1300, 684, mainW, 56, 0x3b1e2e, 0xffd32a);

        // Grand Flanking Colonnade Cloister Wings & Upper Meditation Terraces!
        if (isGrand4P) {
          addPlatform(-80, 616, 440, 44, 0x422133, 0xff9f43);
          addPlatform(2680, 616, 440, 44, 0x422133, 0xff9f43);
          addPlatform(380, 504, 360, 28, 0x4a2438, 0xffd32a);
          addPlatform(2220, 504, 360, 28, 0x4a2438, 0xffd32a);
        } else {
          addPlatform(130, 622, 420, 42, 0x422133, 0xff9f43);
          addPlatform(2470, 622, 420, 42, 0x422133, 0xff9f43);
          addPlatform(500, 508, 320, 26, 0x4a2438, 0xffd32a);
          addPlatform(2100, 508, 320, 26, 0x4a2438, 0xffd32a);
        }

        // Sacred 3-Tier Pagoda Eaves + High Sovereign Sky-Eave!
        addPlatform(900, 556, 380, 26, 0x4a2438, 0xff9f43);
        addPlatform(1700, 556, 380, 26, 0x4a2438, 0xff9f43);
        addPlatform(1300, 432, 460, 28, 0x592941, 0xffd32a);
        addPlatform(1300, 304, 340, 24, 0x632d48, 0x74f2ff);

        // Upper meditation terraces — high-altitude temple combat!
        addPlatform(500, 180, 300, 24, 0x592941, 0xffd32a);
        addPlatform(2100, 180, 300, 24, 0x592941, 0xffd32a);
        addPlatform(700, 100, 240, 20, 0x632d48, 0x74f2ff);
        addPlatform(1900, 100, 240, 20, 0x632d48, 0x74f2ff);
        addPlatform(1300, 60, 200, 16, 0x592941, 0xffd32a);

        // Lower cloister galleries — under-deck temple combat!
        addPlatform(400, 800, 280, 24, 0x4a2438, 0xff9f43);
        addPlatform(2200, 800, 280, 24, 0x4a2438, 0xff9f43);
        addPlatform(700, 880, 220, 20, 0x592941, 0xffd32a);
        addPlatform(1900, 880, 220, 20, 0x592941, 0xffd32a);

        // Side meditation alcoves — tighter combat niches between tiers!
        addPlatform(200, 720, 200, 20, 0x4a2438, 0xff9f43);
        addPlatform(2560, 720, 200, 20, 0x4a2438, 0xff9f43);
        addPlatform(1300, 780, 240, 20, 0x592941, 0xffd32a);
        addPlatform(260, 400, 180, 18, 0x592941, 0xffd32a);
        addPlatform(2420, 400, 180, 18, 0x592941, 0xffd32a);

        // Floating meditation pavilion — slow vertical drift!
        addMovingPlatform(
          1300, 500, 260, 22,
          600, 500, 2000, 500,
          10, 0x632d48, 0x74f2ff
        );
        addMovingPlatform(
          400, 200, 180, 18,
          200, 200, 600, 200,
          11, 0x592941, 0xffd32a
        );
        addMovingPlatform(
          2200, 200, 180, 18,
          2000, 200, 2400, 200,
          11, 0x592941, 0xffd32a
        );
        addMovingPlatform(
          1300, 840, 220, 20,
          300, 840, 2300, 840,
          12, 0x4a2438, 0xff9f43
        );
        // Additional dojo drifting platforms!
        addMovingPlatform(
          700, 300, 160, 18,
          200, 260, 1200, 340,
          9, 0x632d48, 0x74f2ff
        );
        addMovingPlatform(
          1900, 300, 160, 18,
          1400, 260, 2400, 340,
          9, 0x632d48, 0x74f2ff
        );

        if (this.scene.textures.exists('px_dojo_medallion')) {
          const med = this.scene.add
            .image(1300, 656, 'px_dojo_medallion')
            .setScale(HD_SCALE * 1.18)
            .setDepth(5.8);
          worldObjs.push(med);
        }
        const restXOff = isGrand4P ? 820 : 720;
        addRestZone(1300 - restXOff, 598, 170, 110, true);
        addRestZone(1300 + restXOff, 598, 170, 110, true);
        addRestZone(1300, 240, 130, 90, true);
        addRestZone(1300, 860, 130, 90, true);
        addRestZone(260, 400, 130, 90, true);
        addRestZone(2420, 400, 130, 90, true);

        addDeco('deco_torii_gate', isGrand4P ? -80 : 130, 528, 1.05, 2.2).setAlpha(0.9);
        addDeco('deco_torii_gate', isGrand4P ? 2680 : 2470, 528, 1.05, 2.2).setAlpha(0.9);
        addDeco('deco_lantern', 900, 590, 0.82, 2.8);
        addDeco('deco_lantern', 1700, 590, 0.82, 2.8);
        addDeco('deco_lantern', 260, 400, 0.7, 2.4);
        addDeco('deco_lantern', 2420, 400, 0.7, 2.4);

        spawnPoints = isGrand4P
          ? [
              { x: 680, y: 608 },
              { x: 1920, y: 608 },
              { x: -80, y: 544 },
              { x: 2680, y: 544 },
              { x: 500, y: 180 },
              { x: 2100, y: 180 },
            ]
          : [
              { x: 840, y: 608 },
              { x: 1760, y: 608 },
              { x: 900, y: 504 },
              { x: 1700, y: 504 },
              { x: 500, y: 180 },
              { x: 2100, y: 180 },
            ];
        weaponSpawns = isGrand4P
          ? [
              { x: 380, y: 456 },
              { x: 900, y: 510 },
              { x: 1300, y: 258 },
              { x: 1700, y: 510 },
              { x: 2220, y: 456 },
              { x: 500, y: 140 },
              { x: 2100, y: 140 },
              { x: 700, y: 840 },
            ]
          : [
              { x: 500, y: 462 },
              { x: 900, y: 510 },
              { x: 1300, y: 386 },
              { x: 1700, y: 510 },
              { x: 2100, y: 462 },
              { x: 500, y: 140 },
              { x: 2100, y: 140 },
              { x: 700, y: 840 },
            ];
        break;
      }

      case 'lava_pit': {
        // =====================================================================
        // HEPHAESTUS CRUCIBLE FOUNDRY — Vast Subterranean Volcanic Forge!
        // - Expanded 2880px (2P) / 3340px (4P) multi-wing industrial forge!
        // =====================================================================
        hazardY = 945;
        hazardType = 'lava';

        addPlatform(810, 684, 760, 54, 0x2f1829, 0xff5e00);
        addPlatform(1790, 684, 760, 54, 0x2f1829, 0xff5e00);
        addPlatform(1300, 556, 520, 28, 0x4a2233, 0xffbe0b, 0.06, 0, true);
        addPlatform(680, 432, 360, 26, 0x3b1e2e, 0xff9f1a);
        addPlatform(1920, 432, 360, 26, 0x3b1e2e, 0xff9f1a);
        addPlatform(1300, 308, 380, 24, 0x3b1e2e, 0xff5e00);

        // Upper magma ledges — high-altitude forge combat!
        addPlatform(300, 120, 280, 24, 0x4a2233, 0xffbe0b);
        addPlatform(2300, 120, 280, 24, 0x4a2233, 0xffbe0b);
        addPlatform(500, 200, 220, 20, 0x3b1e2e, 0xff5e00);
        addPlatform(2100, 200, 220, 20, 0x3b1e2e, 0xff5e00);
        addPlatform(1300, 140, 240, 18, 0x4a2233, 0xffd32a);

        // Lower magma pools — under-forge combat!
        addPlatform(400, 820, 260, 24, 0x2f1829, 0xff7f50);
        addPlatform(2200, 820, 260, 24, 0x2f1829, 0xff7f50);
        addPlatform(700, 900, 200, 18, 0x3b1e2e, 0xff9f1a);
        addPlatform(1900, 900, 200, 18, 0x3b1e2e, 0xff9f1a);

        // Side magma fissures — narrow combat ledges along the walls!
        addPlatform(100, 500, 160, 18, 0x2f1829, 0xff7f50);
        addPlatform(2440, 500, 160, 18, 0x2f1829, 0xff7f50);
        addPlatform(100, 660, 140, 16, 0x3b1e2e, 0xff9f1a);
        addPlatform(2460, 660, 140, 16, 0x3b1e2e, 0xff9f1a);

        const outerX = isGrand4P ? -40 : 120;
        const outerR = isGrand4P ? 2640 : 2480;
        addPlatform(outerX, 608, 420, 44, 0x2f1829, 0xff7f50);
        addPlatform(outerR, 608, 420, 44, 0x2f1829, 0xff7f50);
        addDeco('deco_brazier', outerX, 554, 0.94, 3.2);
        addDeco('deco_brazier', outerR, 554, 0.94, 3.2);

        addRestZone(580, 598, 170, 110, true);
        addRestZone(2020, 598, 170, 110, true);
        addRestZone(1300, 260, 130, 90, true);
        addRestZone(1300, 880, 130, 90, true);
        addRestZone(100, 540, 130, 90, true);
        addRestZone(2440, 540, 130, 90, true);

        addDeco('deco_brazier', 540, 628, 0.95, 3.2);
        addDeco('deco_brazier', 2060, 628, 0.95, 3.2);

        // Magma flow moving platforms — vertical!
        addMovingPlatform(
          300, 700, 160, 20,
          300, 400, 300, 1000,
          7, 0x3b1e2e, 0xff5e00
        );
        addMovingPlatform(
          2300, 700, 160, 20,
          2300, 400, 2300, 1000,
          7, 0x3b1e2e, 0xff5e00
        );
        // Secondary magma elevators!
        addMovingPlatform(
          700, 500, 160, 20,
          700, 280, 700, 720,
          5, 0x3b1e2e, 0xff9f1a
        );
        addMovingPlatform(
          1900, 500, 160, 20,
          1900, 280, 1900, 720,
          5, 0x3b1e2e, 0xff9f1a
        );
        // Cross-forge lava skiffs — horizontal transit!
        addMovingPlatform(
          1000, 560, 200, 20,
          100, 560, 2500, 560,
          8, 0x2f1829, 0xff7f50
        );
        addMovingPlatform(
          1500, 760, 200, 20,
          100, 760, 2500, 760,
          8, 0x2f1829, 0xff7f50
        );

        spawnPoints = isGrand4P
          ? [
              { x: 760, y: 608 },
              { x: 1840, y: 608 },
              { x: outerX, y: 536 },
              { x: outerR, y: 536 },
              { x: 300, y: 120 },
              { x: 2300, y: 120 },
            ]
          : [
              { x: 800, y: 608 },
              { x: 1800, y: 608 },
              { x: 680, y: 380 },
              { x: 1920, y: 380 },
              { x: 300, y: 120 },
              { x: 2300, y: 120 },
            ];
        weaponSpawns = [
          { x: outerX, y: 554 },
          { x: 680, y: 386 },
          { x: 1300, y: 510 },
          { x: 1920, y: 386 },
          { x: outerR, y: 554 },
          { x: 300, y: 80 },
          { x: 2300, y: 80 },
          { x: 700, y: 860 },
        ];
        break;
      }

      case 'ocean_boat': {
        // =====================================================================
        // IMPERIAL HARBOR BLOCKADE — Grand 3160px Flagship & Sea-Bastion Theater!
        // - Keeps inner West Pier (390, 668) solid while expanding Outer Sea-Walls,
        //   Watchtower Ramparts & a 1280-1340px Flagship Galleon!
        // =====================================================================
        hazardY = 950;
        waterLevelY = 785;
        hazardType = 'ocean';

        // Inner Fortified Harbor Piers (keeps x=390,y=665 solid for Grapple Slingshot!)
        addPlatform(410, 668, 400, 48, 0x1e4a6e, 0x00d2d3);
        addPlatform(2190, 668, 400, 48, 0x1e4a6e, 0x00d2d3);
        if (this.scene.textures.exists('prop_harbor_bastion')) {
          addDeco('prop_harbor_bastion', 310, 528, 1.78, 2.6);
          addDeco('prop_harbor_bastion', 2290, 528, 1.78, 2.6);
        }

        // Grand Outer Imperial Sea-Wall Ramparts & Upper Watchtower Decks in ALL modes!
        const seaWingL = isGrand4P ? -90 : 10;
        const seaWingR = isGrand4P ? 2690 : 2590;
        addPlatform(seaWingL, 580, 380, 44, 0x1a3f5e, 0x74f2ff);
        addPlatform(seaWingR, 580, 380, 44, 0x1a3f5e, 0x74f2ff);
        addPlatform(410, 512, 290, 24, 0x24557d, 0xffd32a);
        addPlatform(2190, 512, 290, 24, 0x24557d, 0xffd32a);

        // Upper watchtower crow's nests & signal platforms
        addPlatform(350, 380, 200, 24, 0x1a3f5e, 0x74f2ff);
        addPlatform(2250, 380, 200, 24, 0x1a3f5e, 0x74f2ff);
        addPlatform(1300, 320, 300, 24, 0x24557d, 0xffd32a);

        // Lower sea-wall service decks & bilge galleries
        addPlatform(350, 760, 240, 24, 0x1a3f5e, 0x00d2d3);
        addPlatform(2250, 760, 240, 24, 0x1a3f5e, 0x00d2d3);
        addPlatform(600, 810, 200, 20, 0x1a3f5e, 0x00d2d3);
        addPlatform(2000, 810, 200, 20, 0x1a3f5e, 0x00d2d3);

        // Side sea-wall ramps — narrow access platforms along the outer hull!
        addPlatform(60, 660, 160, 20, 0x1a3f5e, 0x00d2d3);
        addPlatform(2540, 660, 160, 20, 0x1a3f5e, 0x00d2d3);
        addPlatform(60, 720, 140, 16, 0x1a3f5e, 0x00d2d3);
        addPlatform(2560, 720, 140, 16, 0x1a3f5e, 0x00d2d3);

        addRestZone(410, 584, 160, 110, true);
        addRestZone(2190, 584, 160, 110, true);
        addRestZone(350, 420, 160, 110, true);
        addRestZone(2250, 420, 160, 110, true);
        addRestZone(60, 700, 130, 90, true);
        addRestZone(2540, 700, 130, 90, true);

        // Bobbing sea platforms — vertical wave motion!
        addMovingPlatform(
          700, 720, 180, 24,
          700, 600, 700, 840,
          6, 0x1a3f5e, 0x00d2d3
        );
        addMovingPlatform(
          2000, 720, 180, 24,
          2000, 600, 2000, 840,
          6, 0x1a3f5e, 0x00d2d3
        );
        addMovingPlatform(
          1300, 760, 160, 20,
          1300, 640, 1300, 880,
          5, 0x24557d, 0xffd32a
        );
        addMovingPlatform(
          900, 700, 140, 20,
          600, 400, 1600, 1000,
          4, 0x1a3f5e, 0x00d2d3
        );
        // Additional harbor bobbers — cross-harbor wave platforms!
        addMovingPlatform(
          450, 690, 160, 20,
          100, 620, 600, 780,
          6, 0x1a3f5e, 0x00d2d3
        );
        addMovingPlatform(
          2150, 690, 160, 20,
          2100, 620, 2600, 780,
          6, 0x1a3f5e, 0x00d2d3
        );

        const shipW = isGrand4P ? 1320 : 1260;
        const cabinOffX = isGrand4P ? 440 : 415;
        // Main Galleon Timber Deck + Raised Forecastle & Stern Quarterdeck
        const deckBody = this.scene.matter.bodies.rectangle(1300, 676, shipW, 44, {
          isStatic: true,
          friction: 0.75,
          restitution: 0.06,
          label: 'boat_deck',
        });
        const foreDeck = this.scene.matter.bodies.rectangle(1300 - cabinOffX, 552, 310, 26, {
          isStatic: true,
          friction: 0.68,
          restitution: 0.06,
          label: 'boat_roof',
        });
        const sternDeck = this.scene.matter.bodies.rectangle(1300 + cabinOffX, 552, 310, 26, {
          isStatic: true,
          friction: 0.68,
          restitution: 0.06,
          label: 'boat_roof',
        });
        const crowsNest = this.scene.matter.bodies.rectangle(1300, 424, 320, 24, {
          isStatic: true,
          friction: 0.68,
          restitution: 0.06,
          label: 'boat_nest',
        });
        [deckBody, foreDeck, sternDeck, crowsNest].forEach((b) => {
          this.scene.matter.world.add(b);
          staticBodies.push(b);
        });

        const hullSpr = this.scene.add
          .image(
            1300,
            754,
            this.scene.textures.exists('hull_galleon_hd') ? 'hull_galleon_hd' : 'ui_bar_panel'
          )
          .setDisplaySize(shipW + 44, 172)
          .setDepth(5.2);

        const foreCabinSpr = this.scene.add
          .image(1300 - cabinOffX, 608, supPack.tierStrutKey)
          .setDisplaySize(244, 108)
          .setTint(0x7a4928)
          .setAlpha(0.96)
          .setDepth(4.6);
        const sternCabinSpr = this.scene.add
          .image(1300 + cabinOffX, 608, supPack.tierStrutKey)
          .setDisplaySize(244, 108)
          .setTint(0x7a4928)
          .setAlpha(0.96)
          .setDepth(4.6);
        const foreStanchionL = this.scene.add
          .image(1300 - cabinOffX - 114, 608, supPack.tierStrutKey)
          .setDisplaySize(28, 108)
          .setDepth(4.9);
        const foreStanchionR = this.scene.add
          .image(1300 - cabinOffX + 114, 608, supPack.tierStrutKey)
          .setDisplaySize(28, 108)
          .setDepth(4.9);
        const sternStanchionL = this.scene.add
          .image(1300 + cabinOffX - 114, 608, supPack.tierStrutKey)
          .setDisplaySize(28, 108)
          .setDepth(4.9);
        const sternStanchionR = this.scene.add
          .image(1300 + cabinOffX + 114, 608, supPack.tierStrutKey)
          .setDisplaySize(28, 108)
          .setDepth(4.9);
        const mainMastSpr = this.scene.add
          .image(1300, 548, supPack.tierStrutKey)
          .setDisplaySize(34, 248)
          .setDepth(3.9);
        const mastCrosstreeSpr = this.scene.add
          .image(1300, 444, supPack.capitalKey)
          .setDisplaySize(168, 30)
          .setDepth(4.1);

        boatDeckSpr = this.scene.add
          .image(
            1300,
            676,
            this.getPlatformTexture(shipW, 44, 0x7a4928, 0xffbe0b, arenaId)
          )
          .setScale(1 / this.getPlatformSupersample(shipW, 44))
          .setDepth(6);
        const foreSpr = this.scene.add
          .image(
            1300 - cabinOffX,
            552,
            this.getPlatformTexture(310, 26, 0x8c2f39, 0xffd32a, arenaId)
          )
          .setScale(1 / this.getPlatformSupersample(310, 26))
          .setDepth(6);
        const sternSpr = this.scene.add
          .image(
            1300 + cabinOffX,
            552,
            this.getPlatformTexture(310, 26, 0x8c2f39, 0xffd32a, arenaId)
          )
          .setScale(1 / this.getPlatformSupersample(310, 26))
          .setDepth(6);
        const nestSpr = this.scene.add
          .image(
            1300,
            424,
            this.getPlatformTexture(320, 24, 0x6f4528, 0xffbe0b, arenaId)
          )
          .setScale(1 / this.getPlatformSupersample(320, 24))
          .setDepth(6);

        worldObjs.push(
          hullSpr,
          foreCabinSpr,
          sternCabinSpr,
          foreStanchionL,
          foreStanchionR,
          sternStanchionL,
          sternStanchionR,
          mainMastSpr,
          mastCrosstreeSpr,
          boatDeckSpr,
          foreSpr,
          sternSpr,
          nestSpr
        );

        const pirateSailSpr = addDeco('deco_pirate_sail', 1300, 502, 1.04, 3.6);
        pirateSailSpr.setAlpha(0.88);

        boatParts = [
          { spr: hullSpr, ox: 0, oy: 104 },
          { spr: foreCabinSpr, ox: -cabinOffX, oy: -42 },
          { spr: sternCabinSpr, ox: cabinOffX, oy: -42 },
          { spr: foreStanchionL, ox: -cabinOffX - 114, oy: -42 },
          { spr: foreStanchionR, ox: -cabinOffX + 114, oy: -42 },
          { spr: sternStanchionL, ox: cabinOffX - 114, oy: -42 },
          { spr: sternStanchionR, ox: cabinOffX + 114, oy: -42 },
          { spr: mainMastSpr, ox: 0, oy: -102 },
          { spr: mastCrosstreeSpr, ox: 0, oy: -206 },
          { spr: pirateSailSpr, ox: 0, oy: -148 },
          { body: deckBody, spr: boatDeckSpr, ox: 0, oy: 26 },
          { body: foreDeck, spr: foreSpr, ox: -cabinOffX, oy: -98 },
          { body: sternDeck, spr: sternSpr, ox: cabinOffX, oy: -98 },
          { body: crowsNest, spr: nestSpr, ox: 0, oy: -226 },
        ];

        spawnPoints = isGrand4P
          ? [
              { x: 1040, y: 604 },
              { x: 1560, y: 604 },
              { x: 410, y: 596 },
              { x: 2190, y: 596 },
              { x: 350, y: 380 },
              { x: 2250, y: 380 },
            ]
          : [
              { x: 1040, y: 604 },
              { x: 1560, y: 604 },
              { x: 1300 - cabinOffX, y: 500 },
              { x: 1300 + cabinOffX, y: 500 },
              { x: 350, y: 380 },
              { x: 2250, y: 380 },
            ];
        weaponSpawns = isGrand4P
          ? [
              { x: 410, y: 466 },
              { x: 1300 - cabinOffX, y: 506 },
              { x: 1300 + cabinOffX, y: 506 },
              { x: 2190, y: 466 },
              { x: 350, y: 340 },
              { x: 2250, y: 340 },
            ]
          : [
              { x: 1300 - cabinOffX, y: 506 },
              { x: 1300, y: 378 },
              { x: 1300 + cabinOffX, y: 506 },
              { x: 350, y: 340 },
              { x: 2250, y: 340 },
              { x: 1300, y: 720 },
            ];
        break;
      }

      case 'glass_bridge': {
        // =====================================================================
        // AETHER SPIRE CONSERVATORY — Grand 3120px 120th-Floor Sky-Tower Span!
        // =====================================================================
        hazardY = 965;
        hazardType = 'abyss';

        // Register lower conservatory span first so upper bridge columns seat cleanly onto y = 704!
        addPlatform(1300, 704, isGrand4P ? 1760 : 1480, 38, 0x1d2342, 0x00f5d4);

        addPlatform(740, 568, 660, 46, 0x262b54, 0x70e1f5);
        addPlatform(1300, 568, 130, 46, 0x262b54, 0xffbe0b);
        addPlatform(1860, 568, 660, 46, 0x262b54, 0x70e1f5);

        addGlassPanel(1150, 560, 165, 24);
        addGlassPanel(1450, 560, 165, 24);

        addPlatform(1300, 440, 480, 26, 0x262b54, 0xff6b81);
        addPlatform(1300, 308, 360, 24, 0x262b54, 0xffd32a);

        // Upper spire pinnacles — high-altitude sky combat!
        addPlatform(1300, 180, 260, 20, 0x262b54, 0xffd32a);
        addPlatform(520, 260, 200, 18, 0x222952, 0x70e1f5);
        addPlatform(2080, 260, 200, 18, 0x222952, 0x70e1f5);

        const skyBalcL = isGrand4P ? -40 : 80;
        const skyBalcR = isGrand4P ? 2640 : 2520;
        addPlatform(skyBalcL, 612, 420, 42, 0x222952, 0x70e1f5);
        addPlatform(skyBalcR, 612, 420, 42, 0x222952, 0x70e1f5);
        addPlatform(580, 440, 320, 24, 0x262b54, 0x00f5d4);
        addPlatform(2020, 440, 320, 24, 0x262b54, 0x00f5d4);

        // Lower glass atrium floors — under-bridge galleries!
        addPlatform(520, 790, 260, 24, 0x1d2342, 0x00f5d4);
        addPlatform(2080, 790, 260, 24, 0x1d2342, 0x00f5d4);
        addPlatform(1300, 830, 300, 20, 0x262b54, 0x70e1f5);

        // Side sky-walk catwalks — narrow glass spans along the tower edges!
        addPlatform(100, 600, 160, 20, 0x262b54, 0x70e1f5);
        addPlatform(2500, 600, 160, 20, 0x262b54, 0x70e1f5);
        addPlatform(100, 480, 140, 18, 0x222952, 0x00f5d4);
        addPlatform(2500, 480, 140, 18, 0x222952, 0x00f5d4);

        addRestZone(560, 486, 165, 110, true);
        addRestZone(2040, 486, 165, 110, true);
        addRestZone(1300, 220, 140, 90, true);
        addRestZone(1300, 850, 140, 90, true);
        addRestZone(100, 560, 130, 90, true);
        addRestZone(2500, 560, 130, 90, true);

        // Glass elevator moving platforms — vertical transit!
        addMovingPlatform(
          520, 520, 160, 20,
          520, 300, 520, 740,
          5, 0x262b54, 0x00f5d4
        );
        addMovingPlatform(
          2080, 520, 160, 20,
          2080, 300, 2080, 740,
          5, 0x262b54, 0x00f5d4
        );
        addMovingPlatform(
          1300, 600, 200, 20,
          1300, 420, 1300, 780,
          6, 0x262b54, 0xffd32a
        );
        addMovingPlatform(
          900, 560, 140, 18,
          700, 400, 1900, 720,
          4, 0x222952, 0x70e1f5
        );
        // Additional glass elevators — cross-sky vertical transit!
        addMovingPlatform(
          100, 520, 140, 20,
          100, 300, 100, 740,
          5, 0x262b54, 0x00f5d4
        );
        addMovingPlatform(
          2500, 520, 140, 20,
          2500, 300, 2500, 740,
          5, 0x262b54, 0x00f5d4
        );

        spawnPoints = isGrand4P
          ? [
              { x: 740, y: 496 },
              { x: 1860, y: 496 },
              { x: skyBalcL, y: 542 },
              { x: skyBalcR, y: 542 },
              { x: 1300, y: 180 },
              { x: 1300, y: 830 },
            ]
          : [
              { x: 760, y: 496 },
              { x: 1840, y: 496 },
              { x: 1300, y: 388 },
              { x: 1300, y: 642 },
              { x: 1300, y: 180 },
              { x: 1300, y: 830 },
            ];
        weaponSpawns = [
          { x: 580, y: 394 },
          { x: 1300, y: 394 },
          { x: 1300, y: 654 },
          { x: 2020, y: 394 },
          { x: 1300, y: 140 },
          { x: 1300, y: 870 },
        ];
        break;
      }

      case 'ricochet_cage': {
        // =====================================================================
        // MERIDIAN GOLD BULLION VAULT — Expanded 2240-2680px Ballistic Chamber!
        // - Preserves exact [980..1160] & [1440..1620] vertical jump chimneys!
        // =====================================================================
        hazardY = null;
        hazardType = 'none';
        enclosed = true;
        const vaultHalfW = isGrand4P ? 1340 : 1120;
        const topY = 110;
        const botY = 770;
        bounds = {
          minX: 1300 - vaultHalfW - 24,
          maxX: 1300 + vaultHalfW + 24,
          minY: topY - 20,
          maxY: botY + 30,
        };

        addPlatform(1300, botY, vaultHalfW * 2, 52, 0x222642, 0xffbe0b, 0.08);
        addPlatform(1300, topY, vaultHalfW * 2, 44, 0x222642, 0xffbe0b, 0.08);
        addPlatform(
          1300 - vaultHalfW + 24,
          (topY + botY) * 0.5,
          48,
          botY - topY,
          0x222642,
          0xff4757,
          0.12
        );
        addPlatform(
          1300 + vaultHalfW - 24,
          (topY + botY) * 0.5,
          48,
          botY - topY,
          0x222642,
          0xff4757,
          0.12
        );

        // 45-degree geometric bank-shot bevels in the upper vault corners!
        addPlatform(
          1300 - vaultHalfW + 96,
          topY + 72,
          205,
          24,
          0x2f365f,
          0x00f5d4,
          0.12,
          -Math.PI / 4
        );
        addPlatform(
          1300 + vaultHalfW - 96,
          topY + 72,
          205,
          24,
          0x2f365f,
          0x00f5d4,
          0.12,
          Math.PI / 4
        );

        // Multi-tier interior vault galleries (180px wide vertical jump chimneys!)
        addPlatform(820, 636, 320, 26, 0x2f365f, 0x00d2d3, 0.08);
        addPlatform(1780, 636, 320, 26, 0x2f365f, 0x00d2d3, 0.08);
        addPlatform(1300, 508, 280, 26, 0x2f365f, 0xff9f43, 0.08, 0, true);
        addPlatform(420, 508, 300, 26, 0x2f365f, 0xffbe0b, 0.08);
        addPlatform(2180, 508, 300, 26, 0x2f365f, 0xffbe0b, 0.08);
        addPlatform(1300, 368, 280, 24, 0x2f365f, 0x00f5d4, 0.08);

        // Upper vault crown shelves — clear of [980..1160] & [1440..1620] jump chimneys!
        addPlatform(420, 200, 240, 20, 0x2f365f, 0x00f5d4);
        addPlatform(2140, 200, 240, 20, 0x2f365f, 0x00f5d4);
        // Mid vault shelves
        addPlatform(640, 400, 220, 20, 0x2f365f, 0xff9f43);
        addPlatform(1960, 400, 220, 20, 0x2f365f, 0xff9f43);
        // Lower vault floor galleries
        addPlatform(560, 700, 240, 20, 0x222642, 0xffbe0b);
        addPlatform(2040, 700, 240, 20, 0x222642, 0xffbe0b);

        // Side vault bullion alcoves — narrow niches clear of jump chimneys!
        addPlatform(240, 400, 160, 18, 0x2f365f, 0x00f5d4);
        addPlatform(2360, 400, 160, 18, 0x2f365f, 0x00f5d4);
        addPlatform(240, 620, 140, 16, 0x222642, 0xffbe0b);
        addPlatform(2360, 620, 140, 16, 0x222642, 0xffbe0b);

        addRestZone(1300 - vaultHalfW + 175, 684, 160, 110, true);
        addRestZone(1300 + vaultHalfW - 175, 684, 160, 110, true);
        addRestZone(420, 240, 130, 90, true);
        addRestZone(2140, 240, 130, 90, true);
        addRestZone(240, 440, 130, 90, true);
        addRestZone(2360, 440, 130, 90, true);

        // Gold bullion elevators — vertical transit within vault bounds!
        addMovingPlatform(
          560, 480, 160, 20,
          560, 260, 560, 700,
          5, 0x2f365f, 0x00f5d4
        );
        addMovingPlatform(
          2040, 480, 160, 20,
          2040, 260, 2040, 700,
          5, 0x2f365f, 0x00f5d4
        );
        addMovingPlatform(
          1300, 300, 240, 20,
          1300, 170, 1300, 560,
          6, 0x2f365f, 0xff9f43
        );
        addMovingPlatform(
          900, 600, 200, 20,
          500, 600, 900, 600,
          4, 0x2f365f, 0x00d2d3
        );
        // Additional vault elevators — side-wall bullion lifts!
        addMovingPlatform(
          240, 500, 160, 20,
          240, 280, 240, 660,
          5, 0x2f365f, 0x00f5d4
        );
        addMovingPlatform(
          2360, 500, 160, 20,
          2360, 280, 2360, 660,
          5, 0x2f365f, 0x00f5d4
        );

        spawnPoints = isGrand4P
          ? [
              { x: 420, y: 696 },
              { x: 2180, y: 696 },
              { x: 820, y: 584 },
              { x: 1780, y: 584 },
              { x: 420, y: 200 },
              { x: 2140, y: 200 },
            ]
          : [
              { x: 820, y: 696 },
              { x: 1780, y: 696 },
              { x: 820, y: 584 },
              { x: 1780, y: 584 },
              { x: 420, y: 200 },
              { x: 2140, y: 200 },
            ];
        weaponSpawns = [
          { x: 420, y: 460 },
          { x: 820, y: 588 },
          { x: 1300, y: 320 },
          { x: 1780, y: 588 },
          { x: 2180, y: 460 },
          { x: 1300, y: 160 },
        ];
        break;
      }

      case 'box_warehouse': {
        // =====================================================================
        // LAZARUS BIO-ALCHEMICAL VATWORKS — Expanded 3080px Alchemical Complex!
        // =====================================================================
        hazardY = 955;
        waterLevelY = 815;
        hazardType = 'ocean';

        // Register lower vat-decks first so central bridge stanchions seat onto y = 700 where overlapping!
        addPlatform(690, 700, 620, 48, 0x22383c, 0x2ed573);
        addPlatform(1910, 700, 620, 48, 0x22383c, 0x2ed573);
        addPlatform(1300, 604, 680, 48, 0x1e4d3b, 0xffd32a);

        addPlatform(900, 476, 360, 26, 0x1e4d3b, 0x7bed9f);
        addPlatform(1700, 476, 360, 26, 0x1e4d3b, 0x7bed9f);
        addPlatform(1300, 348, 400, 24, 0x1e4d3b, 0xffd32a);

        const dockL = isGrand4P ? -40 : 80;
        const dockR = isGrand4P ? 2640 : 2520;
        addPlatform(dockL, 612, 420, 44, 0x1b3f34, 0x2ed573);
        addPlatform(dockR, 612, 420, 44, 0x1b3f34, 0x2ed573);

        // Upper vat catwalks — high-altitude alchemical combat!
        addPlatform(350, 300, 260, 20, 0x1e4d3b, 0x7bed9f);
        addPlatform(2250, 300, 260, 20, 0x1e4d3b, 0x7bed9f);
        addPlatform(1300, 220, 300, 24, 0x1e4d3b, 0xffd32a);

        // Lower vat-deck galleries — just above the hazard line!
        addPlatform(500, 860, 220, 20, 0x22383c, 0x2ed573);
        addPlatform(2100, 860, 220, 20, 0x22383c, 0x2ed573);
        addPlatform(1300, 900, 260, 18, 0x22383c, 0x7bed9f);

        // Side vat access ramps — narrow platforms along the vat walls!
        addPlatform(100, 680, 160, 20, 0x22383c, 0x2ed573);
        addPlatform(2500, 680, 160, 20, 0x22383c, 0x2ed573);
        addPlatform(100, 760, 140, 16, 0x1e4d3b, 0x7bed9f);
        addPlatform(2520, 760, 140, 16, 0x1e4d3b, 0x7bed9f);

        addRestZone(620, 616, 165, 110, true);
        addRestZone(1980, 616, 165, 110, true);
        addRestZone(350, 340, 130, 90, true);
        addRestZone(2250, 340, 130, 90, true);
        addRestZone(100, 720, 130, 90, true);
        addRestZone(2500, 720, 130, 90, true);

        addCrate(490, 646);
        addCrate(2110, 646);

        // Vat elevator moving platforms — vertical transit!
        addMovingPlatform(
          500, 780, 160, 20,
          500, 620, 500, 900,
          5, 0x22383c, 0x2ed573
        );
        addMovingPlatform(
          2100, 780, 160, 20,
          2100, 620, 2100, 900,
          5, 0x22383c, 0x2ed573
        );
        addMovingPlatform(
          1300, 400, 220, 20,
          1300, 260, 1300, 540,
          6, 0x1e4d3b, 0xffd32a
        );
        addMovingPlatform(
          900, 700, 180, 20,
          600, 500, 1600, 780,
          4, 0x1e4d3b, 0x7bed9f
        );
        // Additional vat transporters — side-wall vertical lifts!
        addMovingPlatform(
          100, 720, 160, 20,
          100, 500, 100, 900,
          5, 0x22383c, 0x2ed573
        );
        addMovingPlatform(
          2500, 720, 160, 20,
          2500, 500, 2500, 900,
          5, 0x22383c, 0x2ed573
        );

        spawnPoints = isGrand4P
          ? [
              { x: 700, y: 626 },
              { x: 1900, y: 626 },
              { x: dockL, y: 540 },
              { x: dockR, y: 540 },
              { x: 350, y: 300 },
              { x: 2250, y: 300 },
            ]
          : [
              { x: 740, y: 626 },
              { x: 1860, y: 626 },
              { x: 1300, y: 534 },
              { x: 900, y: 424 },
              { x: 350, y: 300 },
              { x: 2250, y: 300 },
            ];
        weaponSpawns = [
          { x: dockL, y: 558 },
          { x: 900, y: 430 },
          { x: 1300, y: 300 },
          { x: 1700, y: 430 },
          { x: dockR, y: 558 },
          { x: 1300, y: 180 },
        ];
        break;
      }

      case 'sky_shrine': {
        // =====================================================================
        // ASTRAL HORIZON RELIQUARY — Grand 3180px Eclipse Shrine & Sky-Isles!
        // =====================================================================
        hazardY = 955;
        hazardType = 'abyss';

        const shrineMainW = isGrand4P ? 1360 : 1240;
        addPlatform(360, 596, 440, 44, 0x3b2e5a, 0xff9ff3);
        addPlatform(1300, 656, shrineMainW, 50, 0x3b2e5a, 0xff6b81);
        addPlatform(2240, 596, 440, 44, 0x3b2e5a, 0xff9ff3);

        const outerIsleL = isGrand4P ? -120 : -20;
        const outerIsleR = isGrand4P ? 2720 : 2620;
        addPlatform(outerIsleL, 504, 340, 38, 0x32254f, 0x74f2ff);
        addPlatform(outerIsleR, 504, 340, 38, 0x32254f, 0x74f2ff);

        // Upper shrine pinnacles — astral high-ground combat!
        addPlatform(300, 220, 240, 20, 0x32254f, 0x74f2ff);
        addPlatform(2300, 220, 240, 20, 0x32254f, 0x74f2ff);
        addPlatform(1300, 160, 260, 20, 0xb33951, 0xffd32a);

        // Lower sky-isle galleries — under-shrine vaults!
        addPlatform(500, 780, 220, 20, 0x3b2e5a, 0xff9ff3);
        addPlatform(2100, 780, 220, 20, 0x3b2e5a, 0xff9ff3);
        addPlatform(1300, 840, 260, 18, 0x3b2e5a, 0x74f2ff);

        // Side shrine approach ramps — narrow astral paths along the edges!
        addPlatform(100, 520, 160, 20, 0x32254f, 0x74f2ff);
        addPlatform(2500, 520, 160, 20, 0x32254f, 0x74f2ff);
        addPlatform(100, 660, 140, 18, 0x3b2e5a, 0xff9ff3);
        addPlatform(2520, 660, 140, 18, 0x3b2e5a, 0xff9ff3);

        addRestZone(360, 514, 165, 110, true);
        addRestZone(2240, 514, 165, 110, true);
        addRestZone(300, 260, 130, 90, true);
        addRestZone(2300, 260, 130, 90, true);
        addRestZone(100, 580, 130, 90, true);
        addRestZone(2500, 580, 130, 90, true);

        addPlatform(950, 528, 340, 26, 0xb33951, 0xffd32a);
        addPlatform(1650, 528, 340, 26, 0xb33951, 0xffd32a);
        addPlatform(1300, 404, 420, 26, 0xb33951, 0xff9ff3);
        addPlatform(1300, 280, 320, 24, 0xb33951, 0x74f2ff);

        addDeco('deco_torii_gate', 360, 504, 0.98, 2.4).setAlpha(0.88);
        addDeco('deco_torii_gate', 2240, 504, 0.98, 2.4).setAlpha(0.88);
        if (this.scene.textures.exists('prop_astral_obelisk')) {
          addDeco('prop_astral_obelisk', 240, 480, 1.65, 2.5);
          addDeco('prop_astral_obelisk', 2360, 480, 1.65, 2.5);
        }

        // Astral elevator moving platforms — vertical transit between isles!
        addMovingPlatform(
          500, 560, 160, 20,
          500, 300, 500, 740,
          5, 0x3b2e5a, 0xff9ff3
        );
        addMovingPlatform(
          2100, 560, 160, 20,
          2100, 300, 2100, 740,
          5, 0x3b2e5a, 0xff9ff3
        );
        addMovingPlatform(
          1300, 480, 200, 20,
          1300, 240, 1300, 720,
          6, 0xb33951, 0xffd32a
        );
        addMovingPlatform(
          900, 440, 160, 18,
          600, 320, 1600, 560,
          4, 0x32254f, 0x74f2ff
        );
        // Additional astral elevators — side-isle vertical lifts!
        addMovingPlatform(
          100, 560, 140, 20,
          100, 300, 100, 740,
          5, 0x3b2e5a, 0xff9ff3
        );
        addMovingPlatform(
          2500, 560, 140, 20,
          2500, 300, 2500, 740,
          5, 0x3b2e5a, 0xff9ff3
        );

        spawnPoints = isGrand4P
          ? [
              { x: 920, y: 582 },
              { x: 1680, y: 582 },
              { x: 360, y: 524 },
              { x: 2240, y: 524 },
              { x: 300, y: 220 },
              { x: 2300, y: 220 },
            ]
          : [
              { x: 940, y: 582 },
              { x: 1660, y: 582 },
              { x: 360, y: 524 },
              { x: 2240, y: 524 },
              { x: 300, y: 220 },
              { x: 2300, y: 220 },
            ];
        weaponSpawns = [
          { x: 360, y: 540 },
          { x: 950, y: 482 },
          { x: 1300, y: 358 },
          { x: 1650, y: 482 },
          { x: 2240, y: 540 },
          { x: 1300, y: 160 },
        ];
        break;
      }

      case 'boss_citadel': {
        // =====================================================================
        // SOVEREIGN'S CORE RELIQUARY — Colossal 3280px 4-Tier Boss Colosseum!
        // =====================================================================
        hazardY = 965;
        hazardType = 'lava';

        // Tier 0: Colossal Central Colosseum Floor (2080px) + Flanking Reliquary Bastions (3280px total span!)
        addPlatform(1300, 708, 2080, 58, 0x2c1638, 0xff3f34);
        addPlatform(20, 620, 480, 46, 0x351a45, 0xffbe0b);
        addPlatform(2580, 620, 480, 46, 0x351a45, 0xffbe0b);

        // Tier 1: Flanking Shield-Conduit Decks (dy=128px) + Outer Sovereign Sky-Walks
        addPlatform(820, 580, 420, 28, 0x3d1e4d, 0xffbe0b);
        addPlatform(1780, 580, 420, 28, 0x3d1e4d, 0xffbe0b);
        addPlatform(340, 488, 340, 26, 0x3d1e4d, 0x74f2ff);
        addPlatform(2260, 488, 340, 26, 0x3d1e4d, 0x74f2ff);

        // Tier 2 & Tier 3: High Sovereign Command Archway + Supreme Astral Crown Span!
        addPlatform(1300, 448, 520, 28, 0x47225c, 0x00d2d3, 0.06, 0, true);
        addPlatform(1300, 312, 380, 24, 0x4f2666, 0xffd32a);

        // Lore Architectural Props: Sovereign's Throne Dais + Twin Astral Conduit Obelisks!
        if (this.scene.textures.exists('prop_astral_throne')) {
          addDeco('prop_astral_throne', 1300, 568, 2.05, 2.4).setAlpha(0.94);
        }
        if (this.scene.textures.exists('prop_astral_obelisk')) {
          addDeco('prop_astral_obelisk', 20, 490, 1.82, 2.5);
          addDeco('prop_astral_obelisk', 2580, 490, 1.82, 2.5);
          addDeco('prop_astral_obelisk', 560, 578, 1.52, 2.3).setAlpha(0.88);
          addDeco('prop_astral_obelisk', 2040, 578, 1.52, 2.3).setAlpha(0.88);
        }
        addDeco('deco_brazier', 460, 650, 0.95, 3.0);
        addDeco('deco_brazier', 2140, 650, 0.95, 3.0);

        // Exact 2 Destructible Reactor Shield Pylons feeding the Boss's barrier!
        addReactorPylon(820, 518);
        addReactorPylon(1780, 518);

        addRestZone(480, 622, 180, 110, true);
        addRestZone(2120, 622, 180, 110, true);
        addRestZone(300, 240, 130, 90, true);
        addRestZone(2740, 240, 130, 90, true);

        // Sovereign spire elevators — vertical transit through the tiers!
        addMovingPlatform(
          400, 480, 160, 20,
          400, 240, 400, 640,
          5, 0x3d1e4d, 0xffbe0b
        );
        addMovingPlatform(
          2200, 480, 160, 20,
          2200, 240, 2200, 640,
          5, 0x3d1e4d, 0xffbe0b
        );
        addMovingPlatform(
          1300, 380, 220, 20,
          1300, 180, 1300, 560,
          6, 0x4f2666, 0xffd32a
        );
        addMovingPlatform(
          900, 540, 180, 20,
          600, 420, 1600, 680,
          4, 0x3d1e4d, 0x74f2ff
        );

        // Upper crown spans + lower dungeon galleries inside existing colosseum bounds!
        addPlatform(300, 200, 240, 20, 0x3d1e4d, 0xffbe0b);
        addPlatform(2740, 200, 240, 20, 0x3d1e4d, 0xffbe0b);
        addPlatform(1300, 140, 300, 20, 0x4f2666, 0xffd32a);
        addPlatform(400, 800, 220, 20, 0x2c1638, 0xff3f34);
        addPlatform(2200, 800, 220, 20, 0x2c1638, 0xff3f34);
        addPlatform(1300, 860, 260, 18, 0x2c1638, 0x74f2ff);

        // Side colosseum approach ramps — sovereign access paths along the outer walls!
        addPlatform(100, 560, 160, 20, 0x351a45, 0xffbe0b);
        addPlatform(2700, 560, 160, 20, 0x351a45, 0xffbe0b);
        addPlatform(100, 700, 140, 16, 0x2c1638, 0xff3f34);
        addPlatform(2720, 700, 140, 16, 0x2c1638, 0xff3f34);

        addRestZone(480, 622, 180, 110, true);
        addRestZone(2120, 622, 180, 110, true);
        addRestZone(300, 240, 130, 90, true);
        addRestZone(2740, 240, 130, 90, true);
        addRestZone(100, 600, 130, 90, true);
        addRestZone(2700, 600, 130, 90, true);

        // Additional sovereign elevators — outer wall access lifts!
        addMovingPlatform(
          100, 620, 160, 20,
          100, 240, 100, 800,
          5, 0x351a45, 0xffbe0b
        );
        addMovingPlatform(
          2700, 620, 160, 20,
          2700, 240, 2700, 800,
          5, 0x351a45, 0xffbe0b
        );

        spawnPoints = [
          { x: 580, y: 632 },
          { x: 2020, y: 632 },
          { x: 20, y: 548 },
          { x: 2580, y: 548 },
          { x: 300, y: 200 },
          { x: 2740, y: 200 },
        ];
        weaponSpawns = [
          { x: 20, y: 566 },
          { x: 820, y: 528 },
          { x: 1300, y: 400 },
          { x: 1780, y: 528 },
          { x: 2580, y: 566 },
          { x: 1300, y: 160 },
        ];
        break;
      }

      // =======================================================================
      // ENCLOSED SKY — Permanently sealed celestial colosseum, no fall-off!
      // =======================================================================
      case 'enclosed_sky': {
        hazardY = null;
        hazardType = 'none';
        enclosed = true;
        bounds = { minX: 0, maxX: 2600, minY: 0, maxY: 900 };

        // Enclosed ceiling + floor + side walls (all solid, no fall-off!)
        addPlatform(1300, 30, 2600, 60, 0x1a254a, 0x74f2ff, 0.15);   // ceiling
        addPlatform(1300, 870, 2600, 60, 0x1a254a, 0x74f2ff, 0.15);   // floor
        addPlatform(30, 450, 60, 900, 0x1a254a, 0x74f2ff, 0.15);     // left wall
        addPlatform(2570, 450, 60, 900, 0x1a254a, 0x74f2ff, 0.15);   // right wall

        // Wide-spaced interior platforms for aerial combat — Main tier!
        addPlatform(650, 560, 420, 30, 0x2a3a5a, 0x48dbfb);
        addPlatform(1950, 560, 420, 30, 0x2a3a5a, 0x48dbfb);
        addPlatform(1300, 420, 360, 26, 0x2a3a5a, 0x74f2ff);
        addPlatform(1300, 280, 240, 24, 0x3a4a6a, 0x00f5d4);

        // Upper celestial terraces — more vertical combat layers!
        addPlatform(400, 200, 300, 24, 0x3a4a6a, 0x00f5d4);
        addPlatform(2200, 200, 300, 24, 0x3a4a6a, 0x00f5d4);
        addPlatform(500, 340, 260, 22, 0x2a3a5a, 0x48dbfb);
        addPlatform(2100, 340, 260, 22, 0x2a3a5a, 0x48dbfb);
        addPlatform(1300, 120, 200, 20, 0x4a5a6a, 0x74f2ff);

        // Lower celestial galleries — under-deck combat!
        addPlatform(450, 720, 320, 26, 0x2a3a5a, 0x48dbfb);
        addPlatform(2150, 720, 320, 26, 0x2a3a5a, 0x48dbfb);
        addPlatform(700, 790, 240, 22, 0x3a4a6a, 0x00f5d4);
        addPlatform(1900, 790, 240, 22, 0x3a4a6a, 0x00f5d4);

        // Side enclosed terraces — narrow celestial ledges along the sealed walls!
        addPlatform(100, 400, 160, 20, 0x2a3a5a, 0x00f5d4);
        addPlatform(2500, 400, 160, 20, 0x2a3a5a, 0x00f5d4);
        addPlatform(100, 560, 140, 18, 0x3a4a6a, 0x48dbfb);
        addPlatform(2520, 560, 140, 18, 0x3a4a6a, 0x48dbfb);

        // Moving platforms: slow celestial drift across multiple tiers!
        addMovingPlatform(
          1300, 360, 300, 24,
          700, 360, 1900, 360,
          8, 0x3a4a6a, 0x00f5d4
        );
        addMovingPlatform(
          500, 200, 220, 20,
          200, 200, 800, 200,
          10, 0x3a4a6a, 0x74f2ff
        );
        addMovingPlatform(
          2100, 200, 220, 20,
          1800, 200, 2400, 200,
          10, 0x3a4a6a, 0x74f2ff
        );
        addMovingPlatform(
          1300, 720, 280, 22,
          400, 720, 2200, 720,
          9, 0x2a3a5a, 0x00f5d4
        );
        // Additional celestial drifters — wall-hugging platforms!
        addMovingPlatform(
          100, 480, 160, 20,
          100, 180, 100, 720,
          7, 0x3a4a6a, 0x00f5d4
        );
        addMovingPlatform(
          2500, 480, 160, 20,
          2500, 180, 2500, 720,
          7, 0x3a4a6a, 0x00f5d4
        );

        addRestZone(500, 520, 170, 100, true);
        addRestZone(2100, 520, 170, 100, true);
        addRestZone(1300, 340, 140, 90, true);
        addRestZone(1300, 760, 140, 90, true);
        addRestZone(100, 440, 130, 90, true);
        addRestZone(2500, 440, 130, 90, true);

        spawnPoints = [
          { x: 600, y: 520 },
          { x: 2000, y: 520 },
          { x: 1300, y: 340 },
          { x: 1300, y: 680 },
          { x: 400, y: 200 },
          { x: 2200, y: 200 },
        ];
        weaponSpawns = [
          { x: 650, y: 480 },
          { x: 1300, y: 240 },
          { x: 1950, y: 480 },
          { x: 400, y: 160 },
          { x: 2200, y: 160 },
          { x: 700, y: 750 },
        ];
        break;
      }

      // =======================================================================
      // FLOATING ISLES — Drifting rock fragments on slow orbital currents!
      // =======================================================================
      case 'floating_isles': {
        hazardY = 1050;
        hazardType = 'abyss';
        bounds = { minX: -400, maxX: 3000, minY: -200, maxY: 1300 };

        // Wide-spaced floating rock platforms — Main tier!
        addPlatform(1300, 720, 600, 40, 0x2d2a3e, 0x00f5d4);
        addPlatform(400, 560, 340, 36, 0x2d2a3e, 0x48dbfb);
        addPlatform(2200, 560, 340, 36, 0x2d2a3e, 0x48dbfb);
        addPlatform(600, 400, 280, 30, 0x3d3a4e, 0x74f2ff);
        addPlatform(2000, 400, 280, 30, 0x3d3a4e, 0x74f2ff);
        addPlatform(1300, 260, 400, 28, 0x3d3a4e, 0x00f5d4);

        // Upper stratosphere rock fragments — high-altitude combat!
        addPlatform(300, 120, 260, 24, 0x3d3a4e, 0x74f2ff);
        addPlatform(2300, 120, 260, 24, 0x3d3a4e, 0x74f2ff);
        addPlatform(500, 80, 200, 20, 0x4d4a5e, 0x00f5d4);
        addPlatform(2100, 80, 200, 20, 0x4d4a5e, 0x00f5d4);
        addPlatform(1300, 40, 240, 18, 0x4d4a5e, 0x74f2ff);

        // Mid-drift rock shelves — vertical layering!
        addPlatform(200, 300, 240, 22, 0x2d2a3e, 0x48dbfb);
        addPlatform(2400, 300, 240, 22, 0x2d2a3e, 0x48dbfb);
        addPlatform(800, 450, 280, 24, 0x3d3a4e, 0x74f2ff);
        addPlatform(1800, 450, 280, 24, 0x3d3a4e, 0x74f2ff);
        addPlatform(350, 620, 260, 22, 0x2d2a3e, 0x48dbfb);
        addPlatform(2250, 620, 260, 22, 0x2d2a3e, 0x48dbfb);

        // Slowly drifting moving platforms between isles!
        addMovingPlatform(
          1300, 380, 260, 24,
          500, 380, 2100, 380,
          10, 0x3d3a4e, 0x48dbfb
        );
        addMovingPlatform(
          900, 500, 220, 22,
          400, 500, 1400, 500,
          12, 0x2d2a3e, 0x74f2ff
        );
        addMovingPlatform(
          1700, 500, 220, 22,
          1200, 500, 2200, 500,
          12, 0x2d2a3e, 0x74f2ff
        );
        addMovingPlatform(
          400, 300, 180, 18,
          100, 300, 700, 300,
          11, 0x3d3a4e, 0x74f2ff
        );
        addMovingPlatform(
          2200, 300, 180, 18,
          1900, 300, 2600, 300,
          11, 0x3d3a4e, 0x74f2ff
        );
        addMovingPlatform(
          1300, 600, 240, 20,
          300, 600, 2300, 600,
          13, 0x2d2a3e, 0x48dbfb
        );

        // Side floating rock spires — narrow orbital fragments along the edges!
        addPlatform(100, 400, 160, 20, 0x2d2a3e, 0x48dbfb);
        addPlatform(2600, 400, 160, 20, 0x2d2a3e, 0x48dbfb);
        addPlatform(100, 560, 140, 16, 0x3d3a4e, 0x74f2ff);
        addPlatform(2620, 560, 140, 16, 0x3d3a4e, 0x74f2ff);

        addRestZone(500, 520, 160, 90, true);
        addRestZone(2100, 520, 160, 90, true);
        addRestZone(1300, 150, 130, 80, true);
        addRestZone(1300, 880, 130, 80, true);
        addRestZone(100, 460, 130, 80, true);
        addRestZone(2600, 460, 130, 80, true);

        spawnPoints = [
          { x: 500, y: 520 },
          { x: 2100, y: 520 },
          { x: 1300, y: 450 },
          { x: 1300, y: 650 },
          { x: 300, y: 120 },
          { x: 2300, y: 120 },
        ];
        weaponSpawns = [
          { x: 400, y: 480 },
          { x: 1300, y: 220 },
          { x: 2200, y: 480 },
          { x: 300, y: 80 },
          { x: 2300, y: 80 },
          { x: 800, y: 410 },
        ];
        break;
      }

      // =======================================================================
      // CLOCKWORK SPIRE — Rotating gear platforms and piston-driven decks!
      // =======================================================================
      case 'clockwork_spire': {
        hazardY = 1000;
        hazardType = 'abyss';
        bounds = { minX: -200, maxX: 2800, minY: 0, maxY: 1200 };

        // Central clockwork main gear platform!
        addPlatform(1300, 640, 700, 50, 0x3a2e1e, 0xfacc15, 0.08);

        // Gear-tooth platforms around the central gear!
        addPlatform(500, 760, 300, 28, 0x3a2e1e, 0xd97706);
        addPlatform(2100, 760, 300, 28, 0x3a2e1e, 0xd97706);
        addPlatform(300, 600, 240, 24, 0x3a2e1e, 0xb45309);
        addPlatform(2300, 600, 240, 24, 0x3a2e1e, 0xb45309);
        addPlatform(1300, 460, 320, 26, 0x4a3828, 0xfacc15);
        addPlatform(1300, 320, 240, 22, 0x4a3828, 0xd97706);

        // Upper gear-tooth spires — high-altitude clockwork combat!
        addPlatform(400, 180, 260, 24, 0x4a3828, 0xfacc15);
        addPlatform(2200, 180, 260, 24, 0x4a3828, 0xfacc15);
        addPlatform(200, 260, 200, 20, 0x3a2e1e, 0xb45309);
        addPlatform(2400, 260, 200, 20, 0x3a2e1e, 0xb45309);
        addPlatform(1300, 120, 220, 18, 0x5a4838, 0xd97706);

        // Lower piston galleries — under-deck mechanical combat!
        addPlatform(400, 820, 280, 24, 0x3a2e1e, 0xd97706);
        addPlatform(2200, 820, 280, 24, 0x3a2e1e, 0xd97706);
        addPlatform(700, 900, 220, 20, 0x4a3828, 0xb45309);
        addPlatform(1900, 900, 220, 20, 0x4a3828, 0xb45309);

        // Side gear-wall platforms — narrow mechanical ledges along the spire walls!
        addPlatform(100, 600, 160, 20, 0x3a2e1e, 0xb45309);
        addPlatform(2600, 600, 160, 20, 0x3a2e1e, 0xb45309);
        addPlatform(100, 720, 140, 16, 0x4a3828, 0xd97706);
        addPlatform(2620, 720, 140, 16, 0x4a3828, 0xd97706);

        // Piston-driven moving platforms — horizontal!
        addMovingPlatform(
          1300, 520, 280, 26,
          600, 520, 2000, 520,
          6, 0x4a3828, 0xfacc15
        );
        addMovingPlatform(
          900, 380, 200, 22,
          400, 380, 1000, 380,
          8, 0x3a2e1e, 0xb45309
        );
        addMovingPlatform(
          1700, 380, 200, 22,
          1200, 380, 1800, 380,
          8, 0x3a2e1e, 0xb45309
        );

        // Vertical piston elevators — up-and-down clockwork movement!
        addMovingPlatform(
          300, 700, 160, 20,
          300, 400, 300, 1000,
          7, 0x3a2e1e, 0xfacc15
        );
        addMovingPlatform(
          2300, 700, 160, 20,
          2300, 400, 2300, 1000,
          7, 0x3a2e1e, 0xfacc15
        );
        addMovingPlatform(
          1300, 900, 200, 22,
          1300, 600, 1300, 1100,
          8, 0x4a3828, 0xd97706
        );

        addRestZone(500, 720, 160, 100, true);
        addRestZone(2100, 720, 160, 100, true);
        addRestZone(1300, 200, 130, 90, true);
        addRestZone(1300, 940, 130, 90, true);
        addRestZone(100, 660, 130, 90, true);
        addRestZone(2600, 660, 130, 90, true);

        spawnPoints = [
          { x: 500, y: 720 },
          { x: 2100, y: 720 },
          { x: 1300, y: 420 },
          { x: 1300, y: 600 },
          { x: 400, y: 180 },
          { x: 2200, y: 180 },
        ];
        weaponSpawns = [
          { x: 300, y: 560 },
          { x: 1300, y: 280 },
          { x: 2300, y: 560 },
          { x: 400, y: 140 },
          { x: 2200, y: 140 },
          { x: 700, y: 860 },
        ];
        break;
      }

      // =======================================================================
      // ANCIENT RUINS — Weathered megalithic stone over stellar abyss!
      // =======================================================================
      case 'ancient_ruins': {
        hazardY = 1020;
        hazardType = 'abyss';
        bounds = { minX: -300, maxX: 2900, minY: -100, maxY: 1300 };

        // Massive stone platforms with wide gaps — Main tier!
        addPlatform(1300, 740, 800, 52, 0x3d342c, 0xffd32a, 0.06);
        addPlatform(300, 620, 360, 38, 0x3d342c, 0xb8860b);
        addPlatform(2300, 620, 360, 38, 0x3d342c, 0xb8860b);
        addPlatform(200, 460, 280, 32, 0x4d443c, 0x8b7355);
        addPlatform(2400, 460, 280, 32, 0x4d443c, 0x8b7355);
        addPlatform(1300, 340, 400, 28, 0x4d443c, 0xffd32a);
        addPlatform(1300, 220, 280, 24, 0x5d544c, 0xf4a460);

        // Upper ruin monoliths — high-altitude stone combat!
        addPlatform(150, 80, 240, 24, 0x5d544c, 0xf4a460);
        addPlatform(2550, 80, 240, 24, 0x5d544c, 0xf4a460);
        addPlatform(350, 160, 200, 20, 0x4d443c, 0x8b7355);
        addPlatform(2250, 160, 200, 20, 0x4d443c, 0x8b7355);
        addPlatform(1300, 100, 260, 18, 0x5d544c, 0xffd32a);

        // Mid-ruin stone shelves — vertical layering!
        addPlatform(100, 300, 220, 22, 0x4d443c, 0x8b7355);
        addPlatform(2500, 300, 220, 22, 0x4d443c, 0x8b7355);
        addPlatform(600, 380, 240, 24, 0x3d342c, 0xb8860b);
        addPlatform(2000, 380, 240, 24, 0x3d342c, 0xb8860b);
        addPlatform(250, 520, 200, 20, 0x4d443c, 0x8b7355);
        addPlatform(2450, 520, 200, 20, 0x4d443c, 0x8b7355);

        // Lower ruin foundations — under-deck combat!
        addPlatform(400, 850, 280, 24, 0x3d342c, 0xb8860b);
        addPlatform(2200, 850, 280, 24, 0x3d342c, 0xb8860b);
        addPlatform(700, 920, 220, 20, 0x4d443c, 0x8b7355);
        addPlatform(1900, 920, 220, 20, 0x4d443c, 0x8b7355);

        // Side ruin wall niches — narrow stone alcoves along the ruin edges!
        addPlatform(100, 500, 160, 20, 0x4d443c, 0x8b7355);
        addPlatform(2600, 500, 160, 20, 0x4d443c, 0x8b7355);
        addPlatform(100, 660, 140, 16, 0x3d342c, 0xb8860b);
        addPlatform(2620, 660, 140, 16, 0x3d342c, 0xb8860b);

        // Ruin stone elevators — vertical transit through the tiers!
        addMovingPlatform(
          400, 600, 160, 20,
          400, 300, 400, 860,
          5, 0x4d443c, 0x8b7355
        );
        addMovingPlatform(
          2200, 600, 160, 20,
          2200, 300, 2200, 860,
          5, 0x4d443c, 0x8b7355
        );
        addMovingPlatform(
          1300, 420, 220, 20,
          1300, 180, 1300, 700,
          6, 0x3d342c, 0xb8860b
        );
        addMovingPlatform(
          700, 860, 180, 20,
          450, 700, 2050, 1000,
          4, 0x3d342c, 0xb8860b
        );
        // Additional ruin stone drifters — wall-hugging elevators!
        addMovingPlatform(
          100, 560, 160, 20,
          100, 180, 100, 840,
          5, 0x3d342c, 0xb8860b
        );
        addMovingPlatform(
          2600, 560, 160, 20,
          2600, 180, 2600, 840,
          5, 0x3d342c, 0xb8860b
        );

        addRestZone(350, 580, 170, 100, true);
        addRestZone(2250, 580, 170, 100, true);
        addRestZone(1300, 260, 140, 90, true);
        addRestZone(1300, 860, 140, 90, true);
        addRestZone(100, 560, 130, 90, true);
        addRestZone(2600, 560, 130, 90, true);

        spawnPoints = [
          { x: 350, y: 580 },
          { x: 2250, y: 580 },
          { x: 1300, y: 450 },
          { x: 1300, y: 700 },
          { x: 150, y: 80 },
          { x: 2550, y: 80 },
        ];
        weaponSpawns = [
          { x: 200, y: 420 },
          { x: 1300, y: 300 },
          { x: 2400, y: 420 },
          { x: 350, y: 120 },
          { x: 2250, y: 120 },
          { x: 700, y: 880 },
        ];
        break;
      }

      // =======================================================================
      // MOON BAY — Low gravity lunar crater, wide gaps, slow motion!
      // =======================================================================
      case 'moon_bay': {
        hazardY = 1100;
        hazardType = 'abyss';
        bounds = { minX: -400, maxX: 3000, minY: -200, maxY: 1400 };

        // Lunar regolith platforms with huge spacing for low-gravity combat!
        addPlatform(1300, 780, 700, 44, 0x2e2e38, 0x48dbfb, 0.04);
        addPlatform(350, 640, 320, 34, 0x2e2e38, 0x74f2ff);
        addPlatform(2250, 640, 320, 34, 0x2e2e38, 0x74f2ff);
        addPlatform(150, 500, 240, 28, 0x3e3e48, 0xbae6fd);
        addPlatform(2450, 500, 240, 28, 0x3e3e48, 0xbae6fd);
        addPlatform(1300, 360, 360, 26, 0x3e3e48, 0x48dbfb);
        addPlatform(1300, 240, 260, 22, 0x4e4e58, 0x00f5d4);

        // Upper lunar highlands — high-altitude low-gravity combat!
        addPlatform(100, 80, 220, 22, 0x4e4e58, 0x00f5d4);
        addPlatform(2500, 80, 220, 22, 0x4e4e58, 0x00f5d4);
        addPlatform(300, 160, 180, 20, 0x3e3e48, 0xbae6fd);
        addPlatform(2300, 160, 180, 20, 0x3e3e48, 0xbae6fd);
        addPlatform(1300, 100, 220, 18, 0x4e4e58, 0x48dbfb);

        // Mid-lunar regolith shelves — vertical layering!
        addPlatform(80, 300, 200, 20, 0x3e3e48, 0xbae6fd);
        addPlatform(2420, 300, 200, 20, 0x3e3e48, 0xbae6fd);
        addPlatform(500, 380, 240, 22, 0x2e2e38, 0x74f2ff);
        addPlatform(2100, 380, 240, 22, 0x2e2e38, 0x74f2ff);
        addPlatform(200, 550, 180, 18, 0x3e3e48, 0xbae6fd);
        addPlatform(2320, 550, 180, 18, 0x3e3e48, 0xbae6fd);

        // Lower lunar crater floor — under-deck combat!
        addPlatform(400, 900, 280, 24, 0x2e2e38, 0x74f2ff);
        addPlatform(2200, 900, 280, 24, 0x2e2e38, 0x74f2ff);
        addPlatform(700, 980, 200, 18, 0x3e3e48, 0xbae6fd);
        addPlatform(1900, 980, 200, 18, 0x3e3e48, 0xbae6fd);

        // Side lunar rim niches — narrow low-gravity alcoves along the crater walls!
        addPlatform(100, 600, 160, 20, 0x3e3e48, 0xbae6fd);
        addPlatform(2600, 600, 160, 20, 0x3e3e48, 0xbae6fd);
        addPlatform(100, 720, 140, 16, 0x2e2e38, 0x74f2ff);
        addPlatform(2620, 720, 140, 16, 0x2e2e38, 0x74f2ff);

        // Drifting lunar debris platforms — horizontal!
        addMovingPlatform(
          1300, 440, 240, 22,
          400, 440, 2200, 440,
          14, 0x3e3e48, 0xbae6fd
        );
        addMovingPlatform(
          200, 300, 160, 18,
          50, 300, 350, 300,
          12, 0x4e4e58, 0x00f5d4
        );
        addMovingPlatform(
          2400, 300, 160, 18,
          2250, 300, 2550, 300,
          12, 0x4e4e58, 0x00f5d4
        );
        addMovingPlatform(
          1300, 850, 220, 20,
          200, 850, 2400, 850,
          13, 0x3e3e48, 0xbae6fd
        );
        // Additional lunar drifters — wall-hugging debris!
        addMovingPlatform(
          100, 640, 160, 20,
          100, 200, 100, 900,
          6, 0x3e3e48, 0xbae6fd
        );
        addMovingPlatform(
          2600, 640, 160, 20,
          2600, 200, 2600, 900,
          6, 0x3e3e48, 0xbae6fd
        );

        addRestZone(400, 600, 160, 90, true);
        addRestZone(2200, 600, 160, 90, true);
        addRestZone(1300, 220, 130, 80, true);
        addRestZone(1300, 940, 130, 80, true);
        addRestZone(100, 640, 130, 80, true);
        addRestZone(2600, 640, 130, 80, true);

        spawnPoints = [
          { x: 400, y: 600 },
          { x: 2200, y: 600 },
          { x: 1300, y: 470 },
          { x: 1300, y: 740 },
          { x: 100, y: 80 },
          { x: 2500, y: 80 },
        ];
        weaponSpawns = [
          { x: 150, y: 460 },
          { x: 1300, y: 320 },
          { x: 2450, y: 460 },
          { x: 100, y: 40 },
          { x: 2500, y: 40 },
          { x: 700, y: 940 },
        ];
        break;
      }

      // =======================================================================
      // SOLAR FLARE — Superheated plasma decks with erupting flares!
      // =======================================================================
      case 'solar_flare': {
        hazardY = 950;
        hazardType = 'lava';
        bounds = { minX: -200, maxX: 2800, minY: 0, maxY: 1200 };

        // Plasma-hot platforms over solar corona — Main tier!
        addPlatform(1300, 720, 700, 44, 0x2e1204, 0xff5e00, 0.05);
        addPlatform(400, 600, 300, 28, 0x3e1a08, 0xff9f1a);
        addPlatform(2200, 600, 300, 28, 0x3e1a08, 0xff9f1a);
        addPlatform(200, 460, 260, 24, 0x4e240c, 0xffbe0b);
        addPlatform(2400, 460, 260, 24, 0x4e240c, 0xffbe0b);
        addPlatform(1300, 340, 340, 26, 0x4e240c, 0xffd32a);
        addPlatform(1300, 220, 240, 22, 0x5e2e10, 0xff5e00);

        // Upper solar prominence arches — high-altitude plasma combat!
        addPlatform(150, 80, 220, 22, 0x5e2e10, 0xff5e00);
        addPlatform(2450, 80, 220, 22, 0x5e2e10, 0xff5e00);
        addPlatform(350, 160, 180, 20, 0x4e240c, 0xffbe0b);
        addPlatform(2150, 160, 180, 20, 0x4e240c, 0xffbe0b);
        addPlatform(1300, 100, 220, 18, 0x5e2e10, 0xffd32a);

        // Mid-solar plasma shelves — vertical layering!
        addPlatform(80, 300, 200, 20, 0x4e240c, 0xffbe0b);
        addPlatform(2420, 300, 200, 20, 0x4e240c, 0xffbe0b);
        addPlatform(500, 380, 240, 22, 0x2e1204, 0xff5e00);
        addPlatform(2100, 380, 240, 22, 0x2e1204, 0xff5e00);
        addPlatform(200, 520, 180, 18, 0x4e240c, 0xffbe0b);
        addPlatform(2320, 520, 180, 18, 0x4e240c, 0xffbe0b);

        // Lower solar convection cells — under-deck combat!
        addPlatform(400, 850, 280, 24, 0x2e1204, 0xff5e00);
        addPlatform(2200, 850, 280, 24, 0x2e1204, 0xff5e00);
        addPlatform(700, 930, 200, 18, 0x3e1a08, 0xff9f1a);
        addPlatform(1900, 930, 200, 18, 0x3e1a08, 0xff9f1a);

        // Side solar prominence flares — narrow plasma ledges along the edges!
        addPlatform(100, 560, 160, 20, 0x4e240c, 0xffbe0b);
        addPlatform(2600, 560, 160, 20, 0x4e240c, 0xffbe0b);
        addPlatform(100, 720, 140, 16, 0x2e1204, 0xff5e00);
        addPlatform(2620, 720, 140, 16, 0x2e1204, 0xff5e00);

        // Moving plasma stream platforms — horizontal!
        addMovingPlatform(
          1300, 480, 280, 24,
          500, 480, 2100, 480,
          7, 0x4e240c, 0xff5e00
        );
        addMovingPlatform(
          150, 300, 160, 18,
          50, 300, 250, 300,
          8, 0x4e240c, 0xffbe0b
        );
        addMovingPlatform(
          2450, 300, 160, 18,
          2350, 300, 2550, 300,
          8, 0x4e240c, 0xffbe0b
        );
        addMovingPlatform(
          1300, 900, 240, 20,
          200, 900, 2400, 900,
          9, 0x2e1204, 0xff5e00
        );
        // Additional solar prominence drifters — wall-hugging plasma!
        addMovingPlatform(
          100, 620, 160, 20,
          100, 200, 100, 900,
          6, 0x4e240c, 0xff5e00
        );
        addMovingPlatform(
          2600, 620, 160, 20,
          2600, 200, 2600, 900,
          6, 0x4e240c, 0xff5e00
        );

        addRestZone(450, 560, 160, 100, true);
        addRestZone(2150, 560, 160, 100, true);
        addRestZone(1300, 220, 130, 90, true);
        addRestZone(1300, 890, 130, 90, true);
        addRestZone(100, 620, 130, 90, true);
        addRestZone(2600, 620, 130, 90, true);

        spawnPoints = [
          { x: 450, y: 560 },
          { x: 2150, y: 560 },
          { x: 1300, y: 450 },
          { x: 1300, y: 680 },
          { x: 150, y: 80 },
          { x: 2450, y: 80 },
        ];
        weaponSpawns = [
          { x: 200, y: 420 },
          { x: 1300, y: 300 },
          { x: 2400, y: 420 },
          { x: 150, y: 40 },
          { x: 2450, y: 40 },
          { x: 700, y: 890 },
        ];
        break;
      }

      // =======================================================================
      // VOID STATION — Zero-gravity orbital habitat ring!
      // =======================================================================
      case 'void_station': {
        hazardY = null;
        hazardType = 'none';
        enclosed = true;
        bounds = { minX: 0, maxX: 2600, minY: 0, maxY: 900 };

        // Enclosed station walls!
        addPlatform(1300, 30, 2600, 50, 0x12182a, 0x70e1f5, 0.1);
        addPlatform(1300, 870, 2600, 50, 0x12182a, 0x70e1f5, 0.1);
        addPlatform(30, 450, 50, 900, 0x12182a, 0x70e1f5, 0.1);
        addPlatform(2570, 450, 50, 900, 0x12182a, 0x70e1f5, 0.1);

        // Modular habitat deck sections — Main tier!
        addPlatform(650, 540, 400, 30, 0x1e2a3a, 0x48dbfb);
        addPlatform(1950, 540, 400, 30, 0x1e2a3a, 0x48dbfb);
        addPlatform(1300, 400, 340, 26, 0x1e2a3a, 0x70e1f5);
        addPlatform(1300, 260, 260, 24, 0x2e3a4a, 0x00f5d4);

        // Upper orbital deck rings — high-altitude zero-g combat!
        addPlatform(200, 100, 200, 20, 0x2e3a4a, 0x00f5d4);
        addPlatform(2200, 100, 200, 20, 0x2e3a4a, 0x00f5d4);
        addPlatform(400, 180, 160, 18, 0x1e2a3a, 0x48dbfb);
        addPlatform(2000, 180, 160, 18, 0x1e2a3a, 0x48dbfb);
        addPlatform(1300, 120, 220, 16, 0x2e3a4a, 0x70e1f5);

        // Mid-station module shelves — vertical layering!
        addPlatform(100, 300, 180, 18, 0x1e2a3a, 0x48dbfb);
        addPlatform(2320, 300, 180, 18, 0x1e2a3a, 0x48dbfb);
        addPlatform(500, 380, 220, 20, 0x2e3a4a, 0x00f5d4);
        addPlatform(2100, 380, 220, 20, 0x2e3a4a, 0x00f5d4);
        addPlatform(200, 500, 160, 16, 0x1e2a3a, 0x48dbfb);
        addPlatform(2240, 500, 160, 16, 0x1e2a3a, 0x48dbfb);

        // Lower station under-deck — zero-g maintenance!
        addPlatform(400, 720, 240, 22, 0x1e2a3a, 0x48dbfb);
        addPlatform(2200, 720, 240, 22, 0x1e2a3a, 0x48dbfb);
        addPlatform(700, 800, 180, 16, 0x2e3a4a, 0x00f5d4);
        addPlatform(1900, 800, 180, 16, 0x2e3a4a, 0x00f5d4);

        // Side void module niches — narrow orbital alcoves along the station walls!
        addPlatform(100, 400, 160, 20, 0x1e2a3a, 0x00f5d4);
        addPlatform(2500, 400, 160, 20, 0x1e2a3a, 0x00f5d4);
        addPlatform(100, 560, 140, 16, 0x2e3a4a, 0x48dbfb);
        addPlatform(2520, 560, 140, 16, 0x2e3a4a, 0x48dbfb);

        // Zero-g drifting habitat modules — horizontal!
        addMovingPlatform(
          1300, 340, 260, 22,
          700, 340, 1900, 340,
          9, 0x2e3a4a, 0x48dbfb
        );
        addMovingPlatform(
          150, 100, 140, 16,
          50, 100, 250, 100,
          10, 0x2e3a4a, 0x00f5d4
        );
        addMovingPlatform(
          2250, 100, 140, 16,
          2150, 100, 2350, 100,
          10, 0x2e3a4a, 0x00f5d4
        );
        addMovingPlatform(
          1300, 780, 200, 20,
          200, 780, 2400, 780,
          11, 0x1e2a3a, 0x48dbfb
        );
        // Additional void drifters — wall-hugging habitat pods!
        addMovingPlatform(
          100, 480, 160, 20,
          100, 180, 100, 720,
          7, 0x2e3a4a, 0x00f5d4
        );
        addMovingPlatform(
          2500, 480, 160, 20,
          2500, 180, 2500, 720,
          7, 0x2e3a4a, 0x00f5d4
        );

        addRestZone(500, 500, 160, 90, true);
        addRestZone(2100, 500, 160, 90, true);
        addRestZone(1300, 200, 120, 80, true);
        addRestZone(1300, 760, 120, 80, true);
        addRestZone(100, 440, 130, 80, true);
        addRestZone(2500, 440, 130, 80, true);

        spawnPoints = [
          { x: 600, y: 500 },
          { x: 2000, y: 500 },
          { x: 1300, y: 320 },
          { x: 1300, y: 660 },
          { x: 200, y: 100 },
          { x: 2200, y: 100 },
        ];
        weaponSpawns = [
          { x: 650, y: 460 },
          { x: 1300, y: 220 },
          { x: 1950, y: 460 },
          { x: 200, y: 60 },
          { x: 2200, y: 60 },
          { x: 700, y: 740 },
        ];
        break;
      }

      // =======================================================================
      // EARTH CORE — Subterranean mantle with magma bridges!
      // =======================================================================
      case 'earth_core': {
        hazardY = 980;
        hazardType = 'lava';
        bounds = { minX: -200, maxX: 2800, minY: 0, maxY: 1200 };

        // Obsidian platforms over molten core — Main tier!
        addPlatform(1300, 740, 800, 52, 0x22161a, 0xff9f43, 0.06);
        addPlatform(350, 620, 320, 32, 0x2a1c1e, 0xd97706);
        addPlatform(2250, 620, 320, 32, 0x2a1c1e, 0xd97706);
        addPlatform(150, 480, 260, 26, 0x3a221e, 0xff5e00);
        addPlatform(2450, 480, 260, 26, 0x3a221e, 0xff5e00);
        addPlatform(1300, 360, 380, 26, 0x3a221e, 0xff9f43);
        addPlatform(1300, 240, 280, 22, 0x4a2c1e, 0xffd32a);

        // Upper mantle obsidian ledges — high-altitude magma combat!
        addPlatform(100, 80, 200, 20, 0x4a2c1e, 0xffd32a);
        addPlatform(2500, 80, 200, 20, 0x4a2c1e, 0xffd32a);
        addPlatform(300, 160, 160, 18, 0x3a221e, 0xff5e00);
        addPlatform(2300, 160, 160, 18, 0x3a221e, 0xff5e00);
        addPlatform(1300, 100, 220, 16, 0x4a2c1e, 0xff9f43);

        // Mid-mantle magma shelves — vertical layering!
        addPlatform(80, 300, 180, 18, 0x3a221e, 0xff5e00);
        addPlatform(2440, 300, 180, 18, 0x3a221e, 0xff5e00);
        addPlatform(500, 380, 220, 20, 0x22161a, 0xff9f43);
        addPlatform(2100, 380, 220, 20, 0x22161a, 0xff9f43);
        addPlatform(180, 520, 160, 16, 0x3a221e, 0xff5e00);
        addPlatform(2360, 520, 160, 16, 0x3a221e, 0xff5e00);

        // Lower mantle magma pools — under-deck combat!
        addPlatform(400, 860, 260, 24, 0x22161a, 0xff9f43);
        addPlatform(2200, 860, 260, 24, 0x22161a, 0xff9f43);
        addPlatform(700, 940, 180, 18, 0x2a1c1e, 0xd97706);
        addPlatform(1900, 940, 180, 18, 0x2a1c1e, 0xd97706);

        // Side mantle wall niches — narrow obsidian alcoves along the core walls!
        addPlatform(100, 560, 160, 20, 0x3a221e, 0xff5e00);
        addPlatform(2600, 560, 160, 20, 0x3a221e, 0xff5e00);
        addPlatform(100, 720, 140, 16, 0x22161a, 0xff9f43);
        addPlatform(2620, 720, 140, 16, 0x22161a, 0xff9f43);

        // Magma-flow moving platforms — horizontal!
        addMovingPlatform(
          1300, 440, 260, 22,
          400, 440, 2200, 440,
          8, 0x3a221e, 0xff5e00
        );
        addMovingPlatform(
          120, 300, 140, 16,
          30, 300, 210, 300,
          9, 0x3a221e, 0xffbe0b
        );
        addMovingPlatform(
          2480, 300, 140, 16,
          2390, 300, 2570, 300,
          9, 0x3a221e, 0xffbe0b
        );
        addMovingPlatform(
          1300, 920, 220, 20,
          200, 920, 2400, 920,
          10, 0x22161a, 0xff5e00
        );
        // Additional magma drifters — wall-hugging obsidian!
        addMovingPlatform(
          100, 620, 160, 20,
          100, 180, 100, 900,
          6, 0x3a221e, 0xff5e00
        );
        addMovingPlatform(
          2600, 620, 160, 20,
          2600, 180, 2600, 900,
          6, 0x3a221e, 0xff5e00
        );

        addRestZone(400, 580, 160, 90, true);
        addRestZone(2200, 580, 160, 90, true);
        addRestZone(1300, 200, 120, 80, true);
        addRestZone(1300, 900, 120, 80, true);
        addRestZone(100, 620, 130, 80, true);
        addRestZone(2600, 620, 130, 80, true);

        spawnPoints = [
          { x: 400, y: 580 },
          { x: 2200, y: 580 },
          { x: 1300, y: 470 },
          { x: 1300, y: 700 },
          { x: 100, y: 80 },
          { x: 2500, y: 80 },
        ];
        weaponSpawns = [
          { x: 150, y: 440 },
          { x: 1300, y: 320 },
          { x: 2450, y: 440 },
          { x: 100, y: 40 },
          { x: 2500, y: 40 },
          { x: 700, y: 880 },
        ];
        break;
      }

      // =======================================================================
      // FROST PEAK — Icelandic glacier, slippery ice decks!
      // =======================================================================
      case 'frost_peak': {
        hazardY = 1050;
        hazardType = 'abyss';
        bounds = { minX: -300, maxX: 2900, minY: -100, maxY: 1300 };

        // Ice platforms with low friction — Main tier!
        addPlatform(1300, 760, 800, 44, 0x1e2a3a, 0xbae6fd, 0.02);
        addPlatform(350, 640, 340, 30, 0x2a3a4a, 0x74f2ff);
        addPlatform(2250, 640, 340, 30, 0x2a3a4a, 0x74f2ff);
        addPlatform(200, 500, 280, 26, 0x3a4a5a, 0x48dbfb);
        addPlatform(2400, 500, 280, 26, 0x3a4a5a, 0x48dbfb);
        addPlatform(1300, 360, 400, 26, 0x3a4a5a, 0xbae6fd);
        addPlatform(1300, 240, 300, 22, 0x4a5a6a, 0x00f5d4);

        // Upper glacier spires — high-altitude ice combat!
        addPlatform(100, 80, 200, 20, 0x4a5a6a, 0x00f5d4);
        addPlatform(2500, 80, 200, 20, 0x4a5a6a, 0x00f5d4);
        addPlatform(300, 160, 160, 18, 0x3a4a5a, 0x48dbfb);
        addPlatform(2300, 160, 160, 18, 0x3a4a5a, 0x48dbfb);
        addPlatform(1300, 100, 220, 16, 0x4a5a6a, 0xbae6fd);

        // Mid-glacier ice shelves — vertical layering!
        addPlatform(80, 300, 180, 18, 0x3a4a5a, 0x48dbfb);
        addPlatform(2440, 300, 180, 18, 0x3a4a5a, 0x48dbfb);
        addPlatform(500, 380, 220, 20, 0x2a3a4a, 0x74f2ff);
        addPlatform(2100, 380, 220, 20, 0x2a3a4a, 0x74f2ff);
        addPlatform(180, 520, 160, 16, 0x3a4a5a, 0x48dbfb);
        addPlatform(2360, 520, 160, 16, 0x3a4a5a, 0x48dbfb);

        // Lower glacier calving zones — under-deck combat!
        addPlatform(400, 880, 260, 24, 0x1e2a3a, 0xbae6fd);
        addPlatform(2200, 880, 260, 24, 0x1e2a3a, 0xbae6fd);
        addPlatform(700, 960, 180, 18, 0x3a4a5a, 0x48dbfb);
        addPlatform(1900, 960, 180, 18, 0x3a4a5a, 0x48dbfb);

        // Side glacier wall niches — narrow ice alcoves along the peak walls!
        addPlatform(100, 600, 160, 20, 0x3a4a5a, 0x48dbfb);
        addPlatform(2600, 600, 160, 20, 0x3a4a5a, 0x48dbfb);
        addPlatform(100, 740, 140, 16, 0x1e2a3a, 0xbae6fd);
        addPlatform(2620, 740, 140, 16, 0x1e2a3a, 0xbae6fd);

        // Drifting ice floe platforms — horizontal!
        addMovingPlatform(
          1300, 440, 240, 20,
          400, 440, 2200, 440,
          11, 0x3a4a5a, 0x48dbfb
        );
        addMovingPlatform(
          100, 300, 140, 16,
          20, 300, 180, 300,
          10, 0x3a4a5a, 0xbae6fd
        );
        addMovingPlatform(
          2460, 300, 140, 16,
          2380, 300, 2540, 300,
          10, 0x3a4a5a, 0xbae6fd
        );
        addMovingPlatform(
          1300, 940, 200, 20,
          200, 940, 2400, 940,
          12, 0x2a3a4a, 0x74f2ff
        );
        // Additional ice drifters — wall-hugging floes!
        addMovingPlatform(
          100, 640, 160, 20,
          100, 180, 100, 900,
          6, 0x3a4a5a, 0x48dbfb
        );
        addMovingPlatform(
          2600, 640, 160, 20,
          2600, 180, 2600, 900,
          6, 0x3a4a5a, 0x48dbfb
        );

        addRestZone(400, 600, 160, 90, true);
        addRestZone(2200, 600, 160, 90, true);
        addRestZone(1300, 200, 120, 80, true);
        addRestZone(1300, 920, 120, 80, true);
        addRestZone(100, 640, 130, 80, true);
        addRestZone(2600, 640, 130, 80, true);

        spawnPoints = [
          { x: 400, y: 600 },
          { x: 2200, y: 600 },
          { x: 1300, y: 470 },
          { x: 1300, y: 720 },
          { x: 100, y: 80 },
          { x: 2500, y: 80 },
        ];
        weaponSpawns = [
          { x: 200, y: 460 },
          { x: 1300, y: 320 },
          { x: 2400, y: 460 },
          { x: 100, y: 40 },
          { x: 2500, y: 40 },
          { x: 700, y: 880 },
        ];
        break;
      }

      // =======================================================================
      // HIGHWAY — Elevated neon expressway with guardrails & overtaking gaps!
      // =======================================================================
      case 'highway': {
        hazardY = 1050;
        hazardType = 'abyss';
        bounds = { minX: -200, maxX: 2800, minY: 0, maxY: 1200 };

        // Main highway lanes — wide elevated decks with guardrail barriers!
        addPlatform(1300, 720, 900, 52, 0x1e1e2e, 0x00f5d4, 0.03);
        addPlatform(1300, 600, 400, 28, 0x2e2e3e, 0x48dbfb);
        addPlatform(1300, 480, 400, 28, 0x2e2e3e, 0x48dbfb);

        // Exit ramp overpasses at varying heights!
        addPlatform(400, 560, 320, 26, 0x2e2e3e, 0x74f2ff);
        addPlatform(2200, 560, 320, 26, 0x2e2e3e, 0x74f2ff);
        addPlatform(200, 420, 260, 24, 0x3e3e4e, 0x00f5d4);
        addPlatform(2400, 420, 260, 24, 0x3e3e4e, 0x00f5d4);

        // Upper neon overpass lanes — high-altitude expressway combat!
        addPlatform(150, 100, 200, 20, 0x3e3e4e, 0x00f5d4);
        addPlatform(2450, 100, 200, 20, 0x3e3e4e, 0x00f5d4);
        addPlatform(350, 180, 160, 18, 0x2e2e3e, 0x48dbfb);
        addPlatform(2150, 180, 160, 18, 0x2e2e3e, 0x48dbfb);
        addPlatform(1300, 120, 220, 16, 0x3e3e4e, 0x74f2ff);

        // Mid-highway ramp shelves — vertical layering!
        addPlatform(80, 300, 180, 18, 0x2e2e3e, 0x48dbfb);
        addPlatform(2420, 300, 180, 18, 0x2e2e3e, 0x48dbfb);
        addPlatform(500, 380, 220, 20, 0x3e3e4e, 0x00f5d4);
        addPlatform(2100, 380, 220, 20, 0x3e3e4e, 0x00f5d4);
        addPlatform(200, 520, 160, 16, 0x2e2e3e, 0x48dbfb);
        addPlatform(2320, 520, 160, 16, 0x2e2e3e, 0x48dbfb);

        // Lower highway service lanes — under-deck combat!
        addPlatform(400, 860, 260, 24, 0x1e1e2e, 0x00f5d4);
        addPlatform(2200, 860, 260, 24, 0x1e1e2e, 0x00f5d4);
        addPlatform(700, 940, 180, 18, 0x2e2e3e, 0x48dbfb);
        addPlatform(1900, 940, 180, 18, 0x2e2e3e, 0x48dbfb);

        // Side highway shoulder lanes — narrow express alcoves along the road edges!
        addPlatform(100, 600, 160, 20, 0x2e2e3e, 0x48dbfb);
        addPlatform(2600, 600, 160, 20, 0x2e2e3e, 0x48dbfb);
        addPlatform(100, 740, 140, 16, 0x1e1e2e, 0x00f5d4);
        addPlatform(2620, 740, 140, 16, 0x1e1e2e, 0x00f5d4);

        // Express lane overpass — fastest moving platform!
        addMovingPlatform(
          1300, 340, 340, 24,
          400, 340, 2200, 340,
          6, 0x3e3e4e, 0x00f5d4
        );
        addMovingPlatform(
          700, 500, 240, 22,
          200, 500, 1200, 500,
          9, 0x2e2e3e, 0x48dbfb
        );
        addMovingPlatform(
          1900, 500, 240, 22,
          1400, 500, 2400, 500,
          9, 0x2e2e3e, 0x48dbfb
        );
        addMovingPlatform(
          100, 180, 140, 16,
          30, 180, 170, 180,
          8, 0x3e3e4e, 0x00f5d4
        );
        addMovingPlatform(
          2460, 180, 140, 16,
          2330, 180, 2470, 180,
          8, 0x3e3e4e, 0x00f5d4
        );
        addMovingPlatform(
          1300, 920, 200, 20,
          200, 920, 2400, 920,
          10, 0x1e1e2e, 0x00f5d4
        );

        addRestZone(450, 520, 160, 90, true);
        addRestZone(2150, 520, 160, 90, true);
        addRestZone(1300, 200, 120, 80, true);
        addRestZone(1300, 900, 120, 80, true);
        addRestZone(100, 640, 130, 80, true);
        addRestZone(2600, 640, 130, 80, true);

        // Neon highway border lights!
        if (this.scene.textures.exists('deco_neon_strip')) {
          addDeco('deco_neon_strip', 200, 420, 0.8, 2.5).setTint(0x00f5d4);
          addDeco('deco_neon_strip', 2400, 420, 0.8, 2.5).setTint(0xff2a85);
          addDeco('deco_neon_strip', 150, 60, 0.6, 2.0).setTint(0x00f5d4);
          addDeco('deco_neon_strip', 2450, 60, 0.6, 2.0).setTint(0xff2a85);
        }

        spawnPoints = [
          { x: 450, y: 520 },
          { x: 2150, y: 520 },
          { x: 1300, y: 470 },
          { x: 1300, y: 680 },
          { x: 150, y: 100 },
          { x: 2450, y: 100 },
        ];
        weaponSpawns = [
          { x: 200, y: 380 },
          { x: 1300, y: 300 },
          { x: 2400, y: 380 },
          { x: 150, y: 60 },
          { x: 2450, y: 60 },
          { x: 700, y: 880 },
        ];
        break;
      }

    }

    // ── Phase A: never inherit the default bounds rectangle ──
    //
    // Seven arenas (flat_dojo, lava_pit, ocean_boat, glass_bridge, box_warehouse,
    // sky_shrine, boss_citadel) never assigned `bounds` in their case above, so they
    // silently ran on the default `-1080..3680 × -540..1320` — 4760×1860, roughly
    // twice their real geometry (measured content extents 2510–3200 × 642–933).
    //
    // That was not cosmetic. `bounds` is the camera clamp rectangle and the
    // ring-out boundary, so the camera could centre on empty space a thousand pixels
    // from any platform, and a fighter had to be knocked ~800px past the last deck
    // before a horizontal blast KO registered — the sibling arenas that DO author
    // their bounds ring out ~290–390px past content.
    //
    // Rather than patch seven cases and leave the failure mode available to the
    // next arena, any case that leaves bounds at the default now takes them from the
    // layout data, which is derived from that arena's real content extent by
    // `ArenaBounds.deriveBounds`. `isDefaultBounds` makes the check exact, so an
    // arena that legitimately authors these same numbers would still be honoured.
    if (isDefaultBounds(bounds)) {
      const authored = ARENA_LAYOUTS[arenaId]?.bounds;
      if (authored) bounds = { ...authored };
    }

    // Assemble 10-Layer Hybrid (32-Bit Pixel Art + Vector + Stylized Realism) Parallax & Liquid FX Rig!
    const liquidSurf =
      hazardType === 'ocean' && waterLevelY !== null
        ? waterLevelY
        : hazardY !== null
        ? hazardY
        : null;
    const parallaxRig = ParallaxComposer.createRig(
      this.scene,
      arenaId,
      meta,
      liquidSurf
    );
    this.juice.onGlarePulse = parallaxRig.pulseGlare;

    // Zero mid-air plume clutter — skies & gaps stay 100% crisp and readable!
    const flowPlumeSprites: {
      spr: Phaser.GameObjects.Image;
      baseX: number;
      baseY: number;
      rot: number;
      kind: 'updraft' | 'geyser' | 'slipstream';
    }[] = [];

    // O(1) Spatial Support Query — replaces 12x Matter.Query.point world scans per fighter per frame!
    const querySupportAt = (x: number, y: number): SupportQueryHit => {
      for (let i = 0; i < fastSolidBoxes.length; i++) {
        const box = fastSolidBoxes[i];
        if (box.dp && box.dp.damageStage === 3) continue;
        if (box.gp && box.gp.broken) continue;
        if (x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY) {
          const dLeft = Math.abs(x - box.minX);
          const dRight = Math.abs(box.maxX - x);
          return {
            hit: true,
            slopeAngle: 0,
            supportVx: 0,
            normalX: dLeft < dRight ? -1 : 1,
            boxHeightPx: box.maxY - box.minY,
            oneWayTopY: box.oneWay ? box.minY : null,
            oneWaySurfaceId: box.oneWayId ?? null,
          };
        }
      }
      if (arenaId === 'ocean_boat' && boatParts.length > 0) {
        for (const bp of boatParts) {
          if (!bp.body) continue;
          const b = bp.body.bounds;
          if (x >= b.min.x && x <= b.max.x && y >= b.min.y && y <= b.max.y) {
            return {
              hit: true,
              slopeAngle: Phaser.Math.Clamp(bp.body.angle, -0.55, 0.55),
              supportVx: bp.body.velocity.x,
              normalX: x < bp.body.position.x ? -1 : 1,
              boxHeightPx: b.max.y - b.min.y,
              oneWayTopY: null,
              oneWaySurfaceId: null,
            };
          }
        }
      }
      for (const ss of seesaws) {
        const pb = ss.plankBody;
        const dx = x - pb.position.x;
        const dy = y - pb.position.y;
        if (Math.abs(dx) <= 230 && Math.abs(dy) <= 130) {
          const ca = Math.cos(-pb.angle);
          const sa = Math.sin(-pb.angle);
          const lx = dx * ca - dy * sa;
          const ly = dx * sa + dy * ca;
          const halfW = (pb.bounds.max.x - pb.bounds.min.x) * 0.52;
          if (Math.abs(lx) <= halfW && Math.abs(ly) <= 18) {
            return {
              hit: true,
              // Pillar 5 — tilt clamped to +/-22 degrees, per spec. The old +/-0.55
              // rad (+/-31.5 deg) let the plank tilt far enough that footing felt
              // like ice rather than a balanced bridge.
              slopeAngle: Phaser.Math.Clamp(
                pb.angle,
                -SEESAW_MAX_TILT_RAD,
                SEESAW_MAX_TILT_RAD
              ),
              supportVx: pb.velocity.x - pb.angularVelocity * dy,
              normalX: dx < 0 ? -1 : 1,
              // A seesaw plank is a thin tilting deck, never a kickable wall.
              boxHeightPx: pb.bounds.max.y - pb.bounds.min.y,
              oneWayTopY: null,
              oneWaySurfaceId: null,
            };
          }
        }
      }
      for (const pr of props) {
        if (pr.destroyed) continue;
        const b = pr.body.bounds;
        if (x >= b.min.x && x <= b.max.x && y >= b.min.y && y <= b.max.y) {
          return {
            hit: true,
            slopeAngle: 0,
            supportVx: pr.body.velocity.x,
            normalX: x < pr.body.position.x ? -1 : 1,
            boxHeightPx: b.max.y - b.min.y,
            oneWayTopY: null,
            oneWaySurfaceId: null,
          };
        }
      }
      // Moving platforms carry fighters with real deck-velocity transfer!
      for (const mp of movingPlatforms) {
        const b = mp.body.bounds;
        const halfW = (b.max.x - b.min.x) * 0.55;
        const halfH = (b.max.y - b.min.y) * 0.55;
        if (
          x >= mp.body.position.x - halfW &&
          x <= mp.body.position.x + halfW &&
          y >= mp.body.position.y - halfH &&
          y <= mp.body.position.y + halfH
        ) {
          return {
            hit: true,
            slopeAngle: 0,
            supportVx: mp.body.velocity.x,
            normalX: x < mp.body.position.x ? -1 : 1,
            boxHeightPx: b.max.y - b.min.y,
            oneWayTopY: null,
            oneWaySurfaceId: null,
          };
        }
      }
      return {
        hit: false,
        slopeAngle: 0,
        supportVx: 0,
        normalX: 0,
        boxHeightPx: 0,
        oneWayTopY: null,
        oneWaySurfaceId: null,
      };
    };

    const projectShadowY = (x: number, y: number): number | null => {
      let bestY: number | null = null;
      let bestDist = 280;
      for (let i = 0; i < allPlatformSurfaces.length; i++) {
        const sf = allPlatformSurfaces[i];
        if (sf.dp && sf.dp.damageStage === 3) continue;
        if (Math.abs(x - sf.x) <= sf.w * 0.49) {
          const dy = sf.topY - y;
          if (dy >= -18 && dy < bestDist) {
            bestDist = dy;
            bestY = sf.topY;
          }
        }
      }
      // Moving platforms cast shadows too!
      for (const mp of movingPlatforms) {
        const halfW = (mp.body.bounds.max.x - mp.body.bounds.min.x) * 0.55;
        const topY = mp.body.position.y - (mp.body.bounds.max.y - mp.body.bounds.min.y) * 0.55;
        if (Math.abs(x - mp.body.position.x) <= halfW) {
          const dy = topY - y;
          if (dy >= -18 && dy < bestDist) {
            bestDist = dy;
            bestY = topY;
          }
        }
      }
      return bestY;
    };

    const getFlowForceAt = (
      _x: number,
      _y: number,
      _time: number
    ): { fx: number; fy: number } => {
      // Zero invisible air currents/geysers — 100% crisp, predictable player movement!
      return { fx: 0, fy: 0 };
    };

    const isSolidAt = (x: number, y: number, ignoreCrates = false): boolean => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
      for (let i = 0; i < fastSolidBoxes.length; i++) {
        const box = fastSolidBoxes[i];
        if (box.dp && box.dp.damageStage === 3) continue;
        if (box.gp && box.gp.broken) continue;
        if (x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY) {
          return true;
        }
      }
      if (arenaId === 'ocean_boat' && boatParts.length > 0) {
        for (const bp of boatParts) {
          if (!bp.body) continue;
          const b = bp.body.bounds;
          if (x >= b.min.x && x <= b.max.x && y >= b.min.y && y <= b.max.y) {
            return true;
          }
        }
      }
      for (const ss of seesaws) {
        const b = ss.plankBody.bounds;
        if (x >= b.min.x && x <= b.max.x && y >= b.min.y && y <= b.max.y) {
          return true;
        }
      }
      for (const mp of movingPlatforms) {
        const b = mp.body.bounds;
        const halfW = (b.max.x - b.min.x) * 0.55;
        const halfH = (b.max.y - b.min.y) * 0.55;
        if (
          x >= mp.body.position.x - halfW &&
          x <= mp.body.position.x + halfW &&
          y >= mp.body.position.y - halfH &&
          y <= mp.body.position.y + halfH
        ) {
          return true;
        }
      }
      if (!ignoreCrates) {
        for (const pr of props) {
          if (pr.destroyed) continue;
          const b = pr.body.bounds;
          if (x >= b.min.x && x <= b.max.x && y >= b.min.y && y <= b.max.y) {
            return true;
          }
        }
      }
      return false;
    };

    const getWaterSurfaceY = (x: number, time: number): number | null => {
      if (waterLevelY === null) return null;
      return (
        waterLevelY +
        Math.sin(x * 0.0095 + time * 0.0032) * 7.5 +
        Math.cos(x * 0.021 - time * 0.0021) * 3.5
      );
    };

    // Convective Superheated Thermal Updraft Plumes rising through Lava Pit magma chasms!
    const getThermalUpdraft = (x: number, y: number): number => {
      if (arenaId !== 'lava_pit') return 0;
      if (y < 290 || y > 875) return 0;
      const dLeft = Math.abs(x - 1005);
      const dRight = Math.abs(x - 1595);
      const dMin = Math.min(dLeft, dRight);
      if (dMin > 160) return 0;
      const radial = 1 - dMin / 160;
      const heightFactor = Phaser.Math.Clamp((y - 290) / 520, 0.25, 1);
      return radial * heightFactor;
    };

    // Severable Pendulum Chains: explosions, drills, saws & blades snap iron chains to drop the 18kg ball!
    const severChainNear = (cx: number, cy: number, r: number): boolean => {
      let snappedAny = false;
      for (const pd of pendulums) {
        if (pd.chainBroken) continue;
        let hitChain = false;
        for (const lk of pd.chainSprites) {
          if (lk.visible && Math.hypot(lk.x - cx, lk.y - cy) <= r + 20) {
            hitChain = true;
            break;
          }
        }
        if (hitChain) {
          pd.chainBroken = true;
          snappedAny = true;
          this.scene.matter.world.removeConstraint(pd.constraint);
          pd.ballBody.frictionAir = 0.004;
          for (const lk of pd.chainSprites) {
            this.juice.impactBurst(lk.x, lk.y, 0xffd32a, 2);
            lk.setVisible(false);
          }
          sound.playGlassCrack();
          this.juice.comicPopup(
            pd.ballBody.position.x,
            pd.ballBody.position.y - 42,
            'CHAIN SNAPPED!!',
            '#ffd32a',
            22
          );
        }
      }
      return snappedAny;
    };

    // Zero-TileSprite GPU Image Update for Surface Hazard Zones!
    const updateSurfaceZoneVisual = (sz: SurfaceHazardZone, time: number) => {
      const shimmer =
        sz.kind === 'fire'
          ? 0.85 + 0.15 * Math.sin(time * 0.018)
          : sz.kind === 'shock'
          ? 0.8 + 0.2 * Math.cos(time * 0.032)
          : 0.94;
      const alpha = Phaser.Math.Clamp(sz.ttlMs / 900, 0.25, 0.94) * shimmer;
      sz.gfx.setAlpha(alpha);
    };

    // Elemental Environmental Cause & Effect: strictly clipped to underlying platform deck!
    const applySurfaceZone = (
      cx: number,
      cy: number,
      width: number,
      kind: SurfaceHazardKind
    ) => {
      if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;
      // Find nearest active platform top surface under or near (cx, cy)
      let bestSurf: { x: number; topY: number; w: number; dp?: DestructiblePlatform } | null = null;
      let bestDy = 145;
      for (const sf of allPlatformSurfaces) {
        if (sf.dp && sf.dp.damageStage === 3) continue;
        if (Math.abs(cx - sf.x) <= sf.w * 0.5) {
          const dy = Math.abs(sf.topY - cy);
          if (dy < bestDy) {
            bestDy = dy;
            bestSurf = sf;
          }
        }
      }
      if (!bestSurf) return;

      const maxSpan = Math.max(40, bestSurf.w - 16);
      const zoneW = Math.min(width, maxSpan);
      const minCenter = bestSurf.x - bestSurf.w * 0.5 + zoneW * 0.5 + 8;
      const maxCenter = bestSurf.x + bestSurf.w * 0.5 - zoneW * 0.5 - 8;
      const clampedX = Phaser.Math.Clamp(cx, minCenter, maxCenter);
      const zoneY = bestSurf.topY;

      // Elemental Counter-Reactions (Fire <-> Ice cancel into dramatic Steam Puff!)
      for (let i = surfaceZones.length - 1; i >= 0; i--) {
        const ex = surfaceZones[i];
        if (
          Math.abs(ex.y - zoneY) < 28 &&
          Math.abs(ex.x - clampedX) < (ex.w + zoneW) * 0.45
        ) {
          if (
            (ex.kind === 'fire' && kind === 'ice') ||
            (ex.kind === 'ice' && kind === 'fire')
          ) {
            this.juice.knockbackSmoke(clampedX, zoneY - 12, 0xdff9fb);
            this.juice.impactBurst(clampedX, zoneY - 8, 0xffffff, 6);
            ex.gfx.destroy();
            surfaceZones.splice(i, 1);
            return;
          }
          if (ex.kind === kind) {
            ex.ttlMs = ex.maxTtlMs;
            return;
          }
        }
      }

      if (surfaceZones.length >= 10) {
        const old = surfaceZones.shift()!;
        old.gfx.destroy();
      }
      const ttl = kind === 'ice' ? 6200 : kind === 'fire' ? 4400 : 3600;
      const texKey =
        kind === 'fire'
          ? 'fx_zone_fire'
          : kind === 'ice'
          ? 'fx_zone_ice'
          : 'fx_zone_shock';
      const fallbackKey = this.scene.textures.exists(texKey) ? texKey : 'fx_plasma_trail';
      const gfx = this.scene.add
        .image(clampedX, zoneY - 6, fallbackKey)
        .setDisplaySize(zoneW, 20)
        .setDepth(14);
      if (fallbackKey === 'fx_plasma_trail') {
        gfx.setTint(kind === 'fire' ? 0xff6348 : kind === 'ice' ? 0x74f2ff : 0xfff200);
      }
      worldObjs.push(gfx);
      const sz: SurfaceHazardZone = {
        x: clampedX,
        y: zoneY,
        w: zoneW,
        kind,
        ttlMs: ttl,
        maxTtlMs: ttl,
        gfx,
      };
      updateSurfaceZoneVisual(sz, 0);
      surfaceZones.push(sz);
    };

    const getSurfaceAt = (x: number, y: number): SurfaceHazardKind | null => {
      for (const sz of surfaceZones) {
        if (
          Math.abs(x - sz.x) <= sz.w * 0.52 &&
          Math.abs(y - sz.y) <= 44
        ) {
          return sz.kind;
        }
      }
      return null;
    };

    const damageDestructiblePlatform = (dp: DestructiblePlatform, dmg: number) => {
      if (dp.damageStage === 3 || dmg <= 0) return;
      dp.hp -= dmg;
      if (dp.hp <= 0) {
        dp.hp = 0;
        dp.damageStage = 3;
        // Pillar 5 — regenerate after 11s (was 6.5s), with a 2s holographic reform
        // telegraph (was 1.4s) so a bridge coming back is readable, not a pop-in.
        dp.rebuildMs = BREAKABLE_REBUILD_MS;
        dp.sprite.setVisible(false);
        for (const sObj of dp.supportObjs) sObj.setVisible(false);
        dp.crackSprite.setVisible(false);
        if (dp.body) {
          safeRemoveBody(dp.body);
          dp.body = null;
        }
        sound.playHeavyHit();
        this.juice.impactBurst(dp.x, dp.y, dp.trimHex, 10);
        this.juice.comicPopup(dp.x, dp.y - 20, 'BRIDGE COLLAPSED!!', '#ff9f43', 21);

        // Clear any surface zones resting on this collapsed bridge
        for (let i = surfaceZones.length - 1; i >= 0; i--) {
          if (
            Math.abs(surfaceZones[i].y - (dp.y - dp.h * 0.5)) < 20 &&
            Math.abs(surfaceZones[i].x - dp.x) <= dp.w * 0.55
          ) {
            surfaceZones[i].gfx.destroy();
            surfaceZones.splice(i, 1);
          }
        }

        // Spawn 3 physical tumbling Rubble Boulders that crush foes & trigger TNT below!
        const chunkCount = 3;
        for (let c = 0; c < chunkCount; c++) {
          if (rubbleChunks.length >= 12) {
            const oldR = rubbleChunks.shift()!;
            safeRemoveBody(oldR.body);
            oldR.sprite.destroy();
          }
          const rx = dp.x + (c - 1) * (dp.w * 0.28);
          const ry = dp.y + 4;
          const rb = this.scene.matter.bodies.rectangle(rx, ry, 34, 28, {
            restitution: 0.35,
            friction: 0.45,
            density: 0.001854,
            chamfer: { radius: 5 },
            label: 'falling_rubble',
          });
          this.scene.matter.world.add(rb);
          this.scene.matter.body.setVelocity(rb, {
            x: (c - 1) * 3.8 + (Math.random() - 0.5) * 2,
            y: 4.5 + Math.random() * 3,
          });
          this.scene.matter.body.setAngularVelocity(
            rb,
            (c === 1 ? 1 : -1) * 0.22
          );
          const rspr = this.scene.add
            .image(rx, ry, 'fx_rubble_chunk')
            .setTint(dp.fillHex)
            .setScale(HD_SCALE)
            .setDepth(15);
          worldObjs.push(rspr);
          rubbleChunks.push({ body: rb, sprite: rspr, ttlMs: 4200 });
        }
      } else {
        const ratio = dp.hp / dp.maxHp;
        const nextStage: 0 | 1 | 2 = ratio < 0.36 ? 2 : ratio < 0.74 ? 1 : 0;
        if (nextStage !== dp.damageStage) {
          dp.damageStage = nextStage;
          drawPlatformCracks(dp);
          sound.playGlassCrack();
          this.juice.impactBurst(dp.x, dp.y, dp.trimHex, 5);
        }
      }
    };

    const damageGlassPanel = (gp: GlassPanel, dmg: number) => {
      if (gp.broken) return;
      gp.hp -= dmg;
      if (gp.hp <= 0) {
        gp.broken = true;
        // Pillar 5 — breakable glass follows the same 11s regenerate / 2s telegraph
        // schedule as cracked slag decks, so both read as one consistent rule.
        gp.rebuildMs = BREAKABLE_REBUILD_MS;
        gp.sprite.setVisible(false);
        if (gp.body) {
          safeRemoveBody(gp.body);
          gp.body = null;
        }
        sound.playGlassShatter();
        this.juice.shatterFighter(gp.x, gp.y, 0x70e1f5, false);
        this.juice.comicPopup(gp.x, gp.y - 14, 'SHATTER!!', '#70e1f5', 22);
      } else {
        sound.playGlassCrack();
        const ratio = gp.hp / gp.maxHp;
        gp.sprite.setTexture(
          this.getGlassTexture(gp.w, gp.h, ratio < 0.48 ? 2 : 1)
        );
      }
    };

    // 100% Crash-Proof Recursive Explosion / Radius Handler!
    const damageAtRadius = (cx: number, cy: number, radius: number, dmg: number) => {
      if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(radius)) {
        return;
      }
      if (explosionRecursionDepth >= 6) return;
      explosionRecursionDepth++;

      try {
        for (const gp of glassPanels) {
          if (
            !gp.broken &&
            Math.hypot(gp.x - cx, gp.y - cy) <= radius + gp.w * 0.45
          ) {
            damageGlassPanel(gp, dmg);
          }
        }

        // Destructible Phase-Shield Reactor Pylons on Boss Citadel!
        for (const py of reactorPylons) {
          if (!py.destroyed && Math.hypot(py.x - cx, py.y - cy) <= radius + 44) {
            py.hp -= dmg;
            this.juice.impactBurst(py.x, py.y, 0x00f5d4, 5);
            if (py.hp <= 0) {
              py.destroyed = true;
              py.sprite.setTint(0x2f3542).setAlpha(0.45);
              this.juice.parryGlareFlash(py.x, py.y, 0xff2e93);
              this.juice.aiExplosionBurst(py.x, py.y, 160);
              sound.playGlassShatter();
              this.juice.comicPopup(
                py.x,
                py.y - 38,
                'PYLON SHATTERED!! OCTA SHIELD WEAKENED!',
                '#00f5d4',
                19
              );
            }
          }
        }

        // Structural Cause & Effect: heavy blasts, drills & slams crack and collapse interior bridges!
        if (dmg >= 22) {
          for (const dp of destructiblePlatforms) {
            if (dp.damageStage === 3) continue;
            const dxP = Math.max(0, Math.abs(cx - dp.x) - dp.w * 0.5);
            const dyP = Math.max(0, Math.abs(cy - dp.y) - dp.h * 0.5);
            if (Math.hypot(dxP, dyP) <= radius + 18) {
              damageDestructiblePlatform(dp, dmg * 0.95);
            }
          }
        }

        // Explosions & heavy blades near pendulum chains snap the chain!
        if (dmg >= 26) {
          severChainNear(cx, cy, radius * 0.55);
        }

        // Also blast swinging wrecking balls & seesaws!
        for (const pd of pendulums) {
          const dx = pd.ballBody.position.x - cx;
          const dy = pd.ballBody.position.y - cy;
          const d = Math.hypot(dx, dy);
          if (d > 1 && d <= radius + 44) {
            this.scene.matter.body.setVelocity(pd.ballBody, {
              x: Phaser.Math.Clamp(pd.ballBody.velocity.x + (dx / d) * 22, -34, 34),
              y: Phaser.Math.Clamp(pd.ballBody.velocity.y + (dy / d) * 18 - 4, -34, 34),
            });
          }
        }

        for (const ss of seesaws) {
          const dx = cx - ss.pivotX;
          const dy = ss.pivotY - cy;
          if (Math.hypot(dx, dy) <= radius + 190) {
            const torqueDir = dx >= 0 ? 0.14 : -0.14;
            this.scene.matter.body.setAngularVelocity(
              ss.plankBody,
              Phaser.Math.Clamp(ss.plankBody.angularVelocity + torqueDir, -0.35, 0.35)
            );
          }
        }

        // Snapshot props array so nested barrel chain explosions NEVER read undefined!
        const snapshot = [...props];
        const pendingExplosions: { x: number; y: number }[] = [];

        for (const p of snapshot) {
          if (!p || p.destroyed || p.exploded) continue;
          const px = p.body.position.x;
          const py = p.body.position.y;
          const dist = Math.hypot(px - cx, py - cy);
          if (dist <= radius + 34) {
            const push = (1 - dist / (radius + 45)) * 20;
            const ang = Math.atan2(py - cy, px - cx);
            p.hp -= dmg;

            if (p.hp <= 0) {
              p.destroyed = true;
              const idx = props.indexOf(p);
              if (idx >= 0) props.splice(idx, 1);
              safeRemoveBody(p.body);
              p.sprite.destroy();

              if (p.kind === 'barrel' && !p.exploded) {
                p.exploded = true;
                pendingExplosions.push({ x: px, y: py });
              } else {
                this.juice.impactBurst(px, py, 0xd49b54, 7);
              }
            } else {
              this.scene.matter.body.setVelocity(p.body, {
                x: Phaser.Math.Clamp(Math.cos(ang) * push, -32, 32),
                y: Phaser.Math.Clamp(Math.sin(ang) * push - 5, -32, 32),
              });
            }
          }
        }

        for (const ex of pendingExplosions) {
          onBarrelExplosion(ex.x, ex.y);
        }
      } finally {
        explosionRecursionDepth--;
      }
    };

    let thermalSparkTickMs = 0;

    const update = (time: number, dt: number) => {
      const safeDt = Math.min(50, Math.max(1, dt));
      const dtStep = safeDt / 16.667;

      // Ambient rising magma thermal embers in Lava Pit updraft columns!
      if (arenaId === 'lava_pit') {
        thermalSparkTickMs -= safeDt;
        if (thermalSparkTickMs <= 0) {
          thermalSparkTickMs = 150;
          const colX =
            (Math.random() < 0.5 ? 820 : 1780) + (Math.random() - 0.5) * 260;
          this.juice.plasmaTrail(colX, 855, (Math.random() - 0.5) * 1.5, -9, 0xff9f1a);
        }
      }

      for (let i = props.length - 1; i >= 0; i--) {
        const p = props[i];
        if (!p || p.destroyed) {
          props.splice(i, 1);
          continue;
        }
        const px = p.body.position.x;
        const py = p.body.position.y;

        // Archimedes Hydrodynamic Buoyancy + Wave Swell + Quadratic Water Drag on Ocean Props!
        const surfY = getWaterSurfaceY(px, time);
        if (surfY !== null) {
          const halfH = p.kind === 'barrel' ? 28 : 27;
          const subDepth = py + halfH - surfY;
          if (subDepth > 0) {
            const subFrac = Phaser.Math.Clamp(subDepth / (halfH * 2), 0, 1.15);
            if (!p.wasInWater && p.body.velocity.y > 2.8) {
              p.wasInWater = true;
              this.juice.impactBurst(px, surfY, 0x74f2ff, 6);
            } else {
              p.wasInWater = true;
            }
            // Displaced water > wood/barrel density -> floats with natural bobbing!
            const buoyUp = subFrac * 0.00215 * p.body.mass;
            const wavePushX = Math.cos(px * 0.0095 + time * 0.0032) * 0.00018 * p.body.mass;
            this.scene.matter.body.applyForce(p.body, p.body.position, {
              x: wavePushX,
              y: -buoyUp,
            });
            // Quadratic hydrodynamic water drag + upright metacentric righting torque!
            const vx = p.body.velocity.x * Math.pow(0.9, dtStep);
            const vy = p.body.velocity.y * Math.pow(0.84, dtStep);
            this.scene.matter.body.setVelocity(p.body, { x: vx, y: vy });
            const righting = Phaser.Math.Angle.Wrap(-p.body.angle) * 0.035;
            this.scene.matter.body.setAngularVelocity(
              p.body,
              p.body.angularVelocity * 0.86 + righting
            );
          } else {
            p.wasInWater = false;
          }
        }

        // Thermal updraft gentle lift on light crates/barrels in Lava Pit chasms!
        const updraft = getThermalUpdraft(px, py);
        if (updraft > 0.05) {
          this.scene.matter.body.applyForce(p.body, p.body.position, {
            x: 0,
            y: -0.00042 * updraft * p.body.mass,
          });
        }

        p.sprite.setPosition(px, py);
        p.sprite.setRotation(p.body.angle);

        if (
          hazardY !== null &&
          hazardType !== 'ocean' &&
          py > hazardY + 90
        ) {
          p.destroyed = true;
          safeRemoveBody(p.body);
          p.sprite.destroy();
          props.splice(i, 1);
        } else if (hazardY !== null && hazardType === 'ocean' && py > hazardY + 140) {
          p.destroyed = true;
          safeRemoveBody(p.body);
          p.sprite.destroy();
          props.splice(i, 1);
        }
      }

      // Update Swinging or Snapped Wrecking-Ball Pendulums!
      for (const pd of pendulums) {
        const bx = pd.ballBody.position.x;
        const by = pd.ballBody.position.y;
        pd.ballSprite.setPosition(bx, by);
        pd.ballSprite.setRotation(pd.ballBody.angle);

        if (pd.chainBroken) {
          // Growing surface warning drop-shadow beneath severed falling 18kg wrecking ball (#120)!
          if (pd.dropShadow) {
            const floorY = projectShadowY(bx, by);
            if (floorY !== null && by < floorY - 10) {
              const prox = Phaser.Math.Clamp(1 - (floorY - by) / 360, 0.2, 1);
              pd.dropShadow
                .setVisible(true)
                .setPosition(bx, floorY - 2)
                .setScale(HD_SCALE * (0.55 + prox * 0.95), HD_SCALE * (0.7 + prox * 0.35))
                .setAlpha(0.35 + prox * 0.55);
            } else {
              pd.dropShadow.setVisible(false);
            }
          }
          // Free-falling 18kg iron ball smashes crates & cracks platforms on high-speed impact!
          const bSpd = Math.hypot(pd.ballBody.velocity.x, pd.ballBody.velocity.y);
          if (bSpd > 9) {
            damageAtRadius(bx, by, 44, bSpd * 2.2);
          }
          continue;
        }

        const dist = Math.hypot(bx - pd.anchorX, by - pd.anchorY);
        // Real steel chain goes slack when ball is blasted closer than ropeLength, cushions smoothly taut at extension!
        pd.constraint.stiffness =
          dist < pd.ropeLength * 0.97
            ? 0.03
            : Math.min(0.88, pd.constraint.stiffness + 0.12);
        const bSpd = Math.hypot(pd.ballBody.velocity.x, pd.ballBody.velocity.y);
        if (bSpd > 22) {
          const kCap = 22 / bSpd;
          this.scene.matter.body.setVelocity(pd.ballBody, {
            x: pd.ballBody.velocity.x * kCap,
            y: pd.ballBody.velocity.y * kCap,
          });
        }
        const slack = Math.max(0, pd.ropeLength - dist);

        const n = pd.chainSprites.length;
        for (let k = 0; k < n; k++) {
          const frac = (k + 0.5) / n;
          const sagY = slack * 0.55 * 4 * frac * (1 - frac);
          const lx = pd.anchorX + (bx - pd.anchorX) * frac;
          const ly = pd.anchorY + (by - pd.anchorY) * frac + sagY;
          // Local tangent slope of parabolic catenary curve
          const dSag = slack * 0.55 * 4 * (1 - 2 * frac);
          const tx = bx - pd.anchorX;
          const ty = by - pd.anchorY + dSag;
          pd.chainSprites[k]
            .setPosition(lx, ly)
            .setRotation(Math.atan2(ty, tx) + Math.PI / 2);
        }
      }

      // Update Collapsed Platforms Reconstruction & Tumbling Rubble Chunks!
      for (const dp of destructiblePlatforms) {
        if (dp.damageStage === 3) {
          dp.rebuildMs -= safeDt;
          if (dp.rebuildMs > 0 && dp.rebuildMs < BREAKABLE_TELEGRAPH_MS) {
            // Blueprint holographic shimmer warning before platform reforms!
            dp.crackSprite
              .setTexture('ui_bar_cyan')
              .setDisplaySize(dp.w, dp.h)
              .setAlpha(0.28 + Math.sin(time * 0.02) * 0.18)
              .setVisible(true);
          } else if (dp.rebuildMs <= 0) {
            dp.hp = dp.maxHp;
            dp.damageStage = 0;
            dp.crackSprite.setVisible(false);
            dp.sprite.setVisible(true);
            for (const sObj of dp.supportObjs) sObj.setVisible(true);
            const nb = this.scene.matter.bodies.rectangle(dp.x, dp.y, dp.w, dp.h, {
              isStatic: true,
              angle: dp.angle,
              friction: 0.55,
              restitution: dp.restitution,
              label: 'arena_wall',
            });
            this.scene.matter.world.add(nb);
            staticBodies.push(nb);
            dp.body = nb;
            this.juice.impactBurst(dp.x, dp.y, 0x00f5d4, 6);
          }
        }
      }

      for (let i = rubbleChunks.length - 1; i >= 0; i--) {
        const rc = rubbleChunks[i];
        rc.ttlMs -= safeDt;
        const rx = rc.body.position.x;
        const ry = rc.body.position.y;
        rc.sprite.setPosition(rx, ry).setRotation(rc.body.angle);
        if (rc.ttlMs < 700) rc.sprite.setAlpha(Math.max(0, rc.ttlMs / 700));

        // Falling rubble detonates TNT barrels below on fast impact!
        if (rc.body.speed > 7.5) {
          for (const pr of props) {
            if (
              !pr.destroyed &&
              pr.kind === 'barrel' &&
              Math.hypot(pr.body.position.x - rx, pr.body.position.y - ry) < 46
            ) {
              damageAtRadius(rx, ry, 50, 40);
              break;
            }
          }
        }

        if (rc.ttlMs <= 0 || ry > bounds.maxY + 180) {
          safeRemoveBody(rc.body);
          rc.sprite.destroy();
          rubbleChunks.splice(i, 1);
        }
      }

      // Update Active Elemental Surface Zones (Fire / Ice / Shock)
      for (let i = surfaceZones.length - 1; i >= 0; i--) {
        const sz = surfaceZones[i];
        sz.ttlMs -= safeDt;
        if (sz.ttlMs <= 0) {
          sz.gfx.destroy();
          surfaceZones.splice(i, 1);
          continue;
        }
        updateSurfaceZoneVisual(sz, time);
      }

      // Update Hinged Catapult Seesaws (True Constraint Dynamics — never zero plank velocity!)
      for (const ss of seesaws) {
        const ang = ss.plankBody.angle;
        // Was a hardcoded 0.48 rad (27.5 deg) while `querySupportAt` projected the
        // plank surface using SEESAW_MAX_TILT_RAD (22 deg): past 22 deg the support
        // query clamped to an angle the body had not reached, so a fighter standing
        // on a fully-tilted plank was stood on geometry that did not match the
        // collider. Both sites now share the one spec constant.
        if (Math.abs(ang) > SEESAW_MAX_TILT_RAD) {
          const clampedAng = Phaser.Math.Clamp(
            ang,
            -SEESAW_MAX_TILT_RAD,
            SEESAW_MAX_TILT_RAD
          );
          this.scene.matter.body.setAngle(ss.plankBody, clampedAng);
          this.scene.matter.body.setAngularVelocity(
            ss.plankBody,
            ss.plankBody.angularVelocity * -0.35
          );
        } else {
          this.scene.matter.body.setAngularVelocity(
            ss.plankBody,
            ss.plankBody.angularVelocity * 0.965 - ang * 0.0085 * dtStep
          );
        }
        ss.plankSprite
          .setPosition(ss.plankBody.position.x, ss.plankBody.position.y)
          .setRotation(ss.plankBody.angle);
      }

      // Update Moving Platforms — velocity-based oscillation between waypoints!
      // Velocity-only movement lets Matter.js resolve fighter contact properly
      // (no teleportation = no glitching fighters standing on decks!).
      const tSec = time * 0.001;
      for (const mp of movingPlatforms) {
        const phase = (tSec / mp.periodSec) % 1;
        const s = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2); // smooth ease-in-out
        const targetX = mp.waypointA.x + (mp.waypointB.x - mp.waypointA.x) * s;
        const targetY = mp.waypointA.y + (mp.waypointB.y - mp.waypointA.y) * s;
        const dx = targetX - mp.body.position.x;
        const dy = targetY - mp.body.position.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.5) {
          const nx = dx / dist;
          const ny = dy / dist;
          // Velocity toward target, clamped to platform max speed.
          const maxV = mp.speed / 60; // Matter units per step
          const vx = Phaser.Math.Clamp(nx * maxV, -mp.speed / 60, mp.speed / 60);
          const vy = Phaser.Math.Clamp(ny * maxV, -mp.speed / 60, mp.speed / 60);
          this.scene.matter.body.setVelocity(mp.body, { x: vx, y: vy });
        } else {
          this.scene.matter.body.setVelocity(mp.body, { x: 0, y: 0 });
        }
        mp.sprite
          .setPosition(mp.body.position.x, mp.body.position.y)
          .setDepth(5);
      }

      if (arenaId === 'ocean_boat' && boatParts.length > 0) {
        // Gentle, realistic heavy warship roll (+/-1.25 deg) & ocean swell (+/-5px) — planted footing!
        const tilt = Math.sin(time * 0.0014) * 0.022;
        const dTiltPerStep = Math.cos(time * 0.0014) * 0.022 * 0.0014 * 16.667;
        const bobY = Math.sin(time * 0.0021) * 5;
        const dBobPerStep = Math.cos(time * 0.0021) * 5 * 0.0021 * 16.667;
        const pivotX = 1300;
        const pivotY = 650 + bobY;
        const cos = Math.cos(tilt);
        const sin = Math.sin(tilt);

        for (const part of boatParts) {
          const rx = part.ox * cos - part.oy * sin;
          const ry = part.ox * sin + part.oy * cos;
          const wx = pivotX + rx;
          const wy = pivotY + ry;
          if (part.body) {
            const vxStep = -dTiltPerStep * ry;
            const vyStep = dBobPerStep + dTiltPerStep * rx;
            this.scene.matter.body.setPosition(part.body, { x: wx, y: wy });
            this.scene.matter.body.setAngle(part.body, tilt);
            // Must follow setPosition/setAngle so Matter's contact solver sees true moving-deck velocity!
            this.scene.matter.body.setVelocity(part.body, { x: vxStep, y: vyStep });
            this.scene.matter.body.setAngularVelocity(part.body, dTiltPerStep);
          }
          part.spr?.setPosition(wx, wy).setRotation(tilt);
        }
      }

      // Recharge Capacitance Heal Pads & animate tactical flow plumes!
      const dtSec = safeDt * 0.001;
      for (const rz of restZones) {
        rz.charge = Math.min(100, rz.charge + dtSec * 12.5);
        if (rz.barFill) {
          const fullW = rz.w * 0.78 * 0.64;
          rz.barFill.setDisplaySize(
            Math.max(2, fullW * Phaser.Math.Clamp(rz.charge / 100, 0.04, 1)),
            3
          );
          rz.barFill.setTexture(
            rz.charge > 22
              ? rz.healsHp
                ? 'ui_bar_green'
                : 'ui_bar_cyan'
              : 'ui_bar_red'
          );
        }
      }
      for (const fp of flowPlumeSprites) {
        if (fp.kind === 'geyser') {
          const p = Math.max(0, Math.sin(time * 0.0022));
          fp.spr
            .setPosition(fp.baseX, fp.baseY - p * 55)
            .setScale(0.72, 0.55 + p * 0.95)
            .setAlpha(0.12 + p * 0.45);
        } else if (fp.kind === 'slipstream') {
          const dir = Math.sin(time * 0.00045) >= 0 ? 1 : -1;
          fp.spr
            .setFlipX(dir < 0)
            .setPosition(fp.baseX + Math.sin(time * 0.002) * 55, fp.baseY)
            .setScale(1.85, 0.72);
        } else {
          fp.spr
            .setPosition(fp.baseX, fp.baseY + Math.sin(time * 0.003) * 18)
            .setScale(0.88, 1.15);
        }
      }

      // Gentle wind-sway animation on Grand Pixel Dojo championship silk banners!
      for (let i = 0; i < swayingBanners.length; i++) {
        const sb = swayingBanners[i];
        sb.spr.setRotation(Math.sin(time * 0.0022 + sb.phase) * 0.075);
      }

      // Active 2-frame thruster/spirit-seal/gravitite pulse on elevated platform levitation pods!
      const levFrameIdx = Math.floor(time / 95) & 1;
      for (let i = 0; i < levPulseNodes.length; i++) {
        const lp = levPulseNodes[i];
        if (!lp.spr.visible) continue;
        const fKey = lp.frames[(levFrameIdx + (i & 1)) & 1];
        if (lp.spr.texture.key !== fKey) {
          lp.spr.setTexture(fKey);
        }
        const osc = Math.sin(time * 0.0065 + lp.phase);
        lp.spr.y = lp.baseY + osc * 2.2;
        lp.spr.setAlpha(0.76 + 0.18 * (0.5 + 0.5 * osc));
      }

      parallaxRig.update(this.scene.cameras.main, time, safeDt);
    };

    let arenaDestroyed = false;
    const destroy = () => {
      if (arenaDestroyed) return;
      arenaDestroyed = true;
      parallaxRig.destroy();
      for (const pd of pendulums) {
        if (!pd.chainBroken) {
          this.scene.matter?.world?.removeConstraint(pd.constraint);
        }
        safeRemoveBody(pd.ballBody);
      }
      pendulums.length = 0;
      for (const rc of rubbleChunks) {
        safeRemoveBody(rc.body);
        rc.sprite.destroy();
      }
      rubbleChunks.length = 0;
      for (const sz of surfaceZones) {
        sz.gfx.destroy();
      }
      surfaceZones.length = 0;
      for (const ss of seesaws) {
        this.scene.matter?.world?.removeConstraint(ss.constraint);
        safeRemoveBody(ss.plankBody);
      }
      seesaws.length = 0;
      for (const mp of movingPlatforms) {
        this.scene.matter?.world?.removeConstraint(mp.constraint);
        safeRemoveBody(mp.anchorBody);
        safeRemoveBody(mp.body);
      }
      movingPlatforms.length = 0;
      staticBodies.forEach((b) => safeRemoveBody(b));
      staticBodies.length = 0;
      props.forEach((p) => {
        p.destroyed = true;
        safeRemoveBody(p.body);
        p.sprite.destroy();
      });
      props.length = 0;
      worldObjs.forEach((o) => o.destroy());
      worldObjs.length = 0;
    };

    const cullToCamera = (view: Phaser.Geom.Rectangle, guardPx = 220) => {
      if (!view || view.width <= 0) return;
      const minX = view.x - guardPx;
      const maxX = view.right + guardPx;
      const minY = view.y - guardPx;
      const maxY = view.bottom + guardPx;
      for (let i = 0; i < props.length; i++) {
        const p = props[i];
        if (!p || p.destroyed) continue;
        const px = p.body.position.x;
        const py = p.body.position.y;
        p.sprite.setVisible(
          px >= minX && px <= maxX && py >= minY && py <= maxY
        );
      }
      for (let i = 0; i < bumpers.length; i++) {
        const b = bumpers[i];
        b.sprite.setVisible(
          b.x >= minX && b.x <= maxX && b.y >= minY && b.y <= maxY
        );
      }
      for (let i = 0; i < springPads.length; i++) {
        const sp = springPads[i];
        sp.sprite.setVisible(
          sp.x >= minX && sp.x <= maxX && sp.y >= minY && sp.y <= maxY
        );
      }
      for (let i = 0; i < movingPlatforms.length; i++) {
        const mp = movingPlatforms[i];
        const px = mp.body.position.x;
        const py = mp.body.position.y;
        mp.sprite.setVisible(
          px >= minX && px <= maxX && py >= minY && py <= maxY
        );
      }
    };

    // ── EXTRA CONTENT DENSITY ──
    // Additional playable content inside existing arena bounds — no width/length expansion.
    // Side-wall ledges, ceiling shelves, under-deck galleries, extra moving platforms,
    // and corner rest zones for every arena.
    const cx = (bounds.minX + bounds.maxX) * 0.5;
    const midY = (bounds.minY + bounds.maxY) * 0.5;
    const floorY = hazardY !== null ? Math.max(hazardY - 70, bounds.minY + 120) : bounds.maxY - 90;

    // Side wall ledges — narrow platforms along sealed edges!
    addPlatform(bounds.minX + 110, midY - 70, 200, 22, 0x2a3344, meta.accent);
    addPlatform(bounds.maxX - 110, midY + 70, 200, 22, 0x2a3344, meta.accent);

    // Ceiling shelf — high-altitude combat niche!
    addPlatform(cx, bounds.minY + 90, 280, 22, 0x333a4a, 0x74f2ff);

    // Under-deck gallery — combat just above hazard floor!
    addPlatform(cx, floorY, 260, 22, 0x2a3344, 0x00f5d4);

    // Wall-hugging moving platforms — vertical transit along sealed sides!
    const wallMoveY1 = Math.max(bounds.minY + 120, midY - 120);
    const wallMoveY2 = Math.min(bounds.maxY - 120, midY + 120);
    if (wallMoveY2 > wallMoveY1 + 60) {
      addMovingPlatform(
        bounds.minX + 80, (wallMoveY1 + wallMoveY2) * 0.5, 160, 18,
        bounds.minX + 80, wallMoveY1, bounds.minX + 80, wallMoveY2,
        8, 0x2a3344, meta.accent
      );
      addMovingPlatform(
        bounds.maxX - 80, (wallMoveY1 + wallMoveY2) * 0.5, 160, 18,
        bounds.maxX - 80, wallMoveY1, bounds.maxX - 80, wallMoveY2,
        8, 0x2a3344, meta.accent
      );
    }

    // Corner rest zones — safe alcoves in each corner!
    addRestZone(bounds.minX + 120, midY - 100, 140, 80, true);
    addRestZone(bounds.maxX - 120, midY + 100, 140, 80, true);

    /* ================================================================== */
    /* Pillar 5 — place the interactive elements the layout's `fx` flags     */
    /* advertise, on geometry that was actually built.                       */
    /*                                                                     */
    /* Driven from `ARENA_LAYOUTS[arenaId].fx` — the same data the round-intro */
    /* callout reads — so the banner and the stage cannot disagree about what  */
    /* exists. Positions come from the real deck list rather than authored per */
    /* arena, and each builder clearance-checks its own footprint, so an arena  */
    /* whose decks leave no legal spot simply gets fewer elements.             */
    /* ================================================================== */
    const populateStagePhysics = (): void => {
      const fx = ARENA_LAYOUTS[arenaId]?.fx;
      if (!fx) return;
      // Destructible decks are excluded: an element mounted on a platform that can
      // be destroyed would be left hanging in the air when it breaks.
      const decks: DeckSurface[] = allPlatformSurfaces
        .filter((sf) => !sf.dp)
        .map((sf) => ({ x: sf.x, topY: sf.topY, w: sf.w }));
      const boxes: SolidBox[] = fastSolidBoxes.map((b) => ({
        minX: b.minX,
        maxX: b.maxX,
        minY: b.minY,
        maxY: b.maxY,
      }));

      // All clearance, sizing and mutual-exclusion decisions live in the pure
      // planner so they are testable without a Phaser scene; this loop only creates
      // the bodies and sprites it was told to.
      const plan = planStagePhysics({
        fx: {
          seesawBridges: fx.seesawBridges,
          runeJumpPads: fx.runeJumpPads,
          breakableBridges: fx.breakableBridges,
          chainAnvils: fx.chainAnvils,
        },
        decks,
        boxes,
        bounds,
        hazardY,
      });

      for (const ss of plan.seesaws) addSeesaw(ss.pivotX, ss.pivotY, ss.plankW, ss.plankH);
      for (const sp of plan.springPads) addSpringPad(sp.x, sp.deckTopY);
      for (const b of plan.bumpers) addBumper(b.x, b.y, b.r);
      for (const pd of plan.pendulums) addPendulum(pd.anchorX, pd.anchorY, pd.ropeLength);
    };
    populateStagePhysics();

    // Pillar 1 — HUD-safe spawn / pickup exclusion. Pushes any anchor that sits
    // under the top HUD band, inside the outer wall inset, inside the hazard, or
    // embedded in a solid ledge to the nearest legal position. Keyed on authored
    // coordinates so the 4P variants are corrected too when they share one.
    spawnPoints = correctedAnchorList(arenaId, spawnPoints);
    weaponSpawns = correctedAnchorList(arenaId, weaponSpawns);
    const correctedBoss = correctedAnchor(arenaId, bossSpawn.x, bossSpawn.y);
    bossSpawn.x = correctedBoss.x;
    bossSpawn.y = correctedBoss.y;

    return {
      meta,
      spawnPoints,
      weaponSpawns,
      bossSpawn,
      restZones,
      hazardY,
      waterLevelY,
      hazardType,
      enclosed,
      bounds,
      glassPanels,
      destructiblePlatforms,
      rubbleChunks,
      surfaceZones,
      props,
      bumpers,
      springPads,
      pendulums,
      seesaws,
      movingPlatforms,
      reactorPylons,
      getWaterSurfaceY,
      getThermalUpdraft,
      getFlowForceAt,
      isNonNewtonianSlime: arenaId === 'box_warehouse',
      oneWaySurfaces,
      querySupportAt,
      projectShadowY,
      applySurfaceZone,
      getSurfaceAt,
      severChainNear,
      isSolidAt,
      cullToCamera,
      parallaxRig,
      addCrateAt: addCrate,
      update,
      damageAtRadius,
      destroy,
    };
  }
}
