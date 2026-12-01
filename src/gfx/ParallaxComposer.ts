import Phaser from 'phaser';
import { ArenaMeta } from '../data/catalog';
import { ArenaId } from '../types';
import { HD_SCALE, packProceduralCanvas } from './ProceduralTextures';
import {
  LayerSlotControl,
  StageDirectorControls,
  StageLayerDirector,
  StageLayerId,
} from './StageLayerDirector';
import {
  ensureStageAnimatedFxPack,
  ensureStageAtmoWispTexture,
  ensureStageFarVistaLayer,
  ensureStageFocalSourceLayer,
  ensureStageForegroundFramingLayer,
  ensureStageMidConduitLayer,
  ensureStageNearFoundationLayer,
  ensureStageSkyVaultLayer,
  ensureStageSubfloorDeckLayer,
  getHybridStagePalette,
} from './VectorPixelLayerArt';

export interface ParallaxStageRig {
  update: (cam: Phaser.Cameras.Scene2D.Camera, time: number, dt: number) => void;
  pulseGlare: (amount?: number, tint?: number) => void;
  setWind: (windX: number) => void;
  disturbAt: (worldX: number, worldY: number, impulseX?: number) => void;
  /** Exposes full per-layer ("per-image") & global FX controls! */
  readonly director: StageLayerDirector;
  getControls: () => StageDirectorControls;
  getLayerControls: () => LayerSlotControl[];
  setLayerControl: (
    id: StageLayerId,
    patch: Partial<Omit<LayerSlotControl, 'id' | 'label'>>
  ) => void;
  triggerCauseEffectSurge: (power?: number) => void;
  resetControls: () => void;
  destroy: () => void;
}

export type ParallaxRig = ParallaxStageRig;

function ensureFluidWaveTexture(
  scene: Phaser.Scene,
  kind: 'slime' | 'magma' | 'ocean',
  layer: 'back' | 'front'
): string {
  const key = `px_fluid_${kind}_${layer}`;
  if (scene.textures.exists(key)) return key;
  return packProceduralCanvas(scene, key, 320, 120, (ctx, W, H) => {
    ctx.lineJoin = 'round';

    const palette =
      kind === 'slime'
        ? {
            body: layer === 'front' ? '#1dd1a1' : '#10ac84',
            crest: '#a3ff12',
            deep: '#0b3d2e',
          }
        : kind === 'magma'
          ? {
              body: layer === 'front' ? '#eb2f06' : '#b71540',
              crest: '#ffd32a',
              deep: '#3c0d16',
            }
          : {
              body: layer === 'front' ? '#0984e3' : '#0652dd',
              crest: '#dff9fb',
              deep: '#071e3d',
            };

    const crests = 4;
    const stepW = W / crests;
    const topY = layer === 'front' ? 22 : 16;

    ctx.fillStyle = palette.body;
    ctx.beginPath();
    ctx.moveTo(0, H);
    ctx.lineTo(0, topY);
    for (let i = 1; i <= crests; i++) {
      const x0 = i * stepW;
      ctx.quadraticCurveTo(x0 - stepW * 0.5, topY + 18, x0, topY);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();

    // 2px pixel-art stepped foam / molten crust highlights along the wave belly
    ctx.fillStyle = palette.deep;
    for (let i = 0; i < crests; i++) {
      const bx = i * stepW + 30;
      ctx.fillRect(bx, 58, 36, 8);
      ctx.fillRect(bx + 8, 66, 20, 6);
      if (layer === 'front') {
        ctx.fillStyle = palette.crest;
        ctx.fillRect(bx + 12, 36, 12, 4);
        ctx.fillStyle = palette.deep;
      }
    }

    ctx.strokeStyle = palette.crest;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-6, topY + 4);
    for (let i = 0; i <= crests + 1; i++) {
      const x0 = i * stepW;
      if (i === 0) ctx.lineTo(0, topY + 4);
      else ctx.quadraticCurveTo(x0 - stepW * 0.5, topY + 22, x0, topY + 4);
    }
    ctx.stroke();

    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-6, topY);
    for (let i = 0; i <= crests + 1; i++) {
      const x0 = i * stepW;
      if (i === 0) ctx.lineTo(0, topY);
      else ctx.quadraticCurveTo(x0 - stepW * 0.5, topY + 18, x0, topY);
    }
    ctx.stroke();
  });
}

export class ParallaxComposer {
  static createRig(
    scene: Phaser.Scene,
    _arenaId: ArenaId,
    meta: ArenaMeta,
    liquidSurfaceY: number | null
  ): ParallaxStageRig {
    return ParallaxComposer.build(scene, meta, liquidSurfaceY);
  }

  static buildMenuPreviewTextures(
    scene: Phaser.Scene,
    arenaId: ArenaId
  ): { horizonKey: string; moonKey: string } {
    return {
      horizonKey: ensureStageFarVistaLayer(scene, arenaId),
      moonKey: ensureStageFocalSourceLayer(scene, arenaId),
    };
  }

  static build(
    scene: Phaser.Scene,
    meta: ArenaMeta,
    liquidSurfaceY: number | null
  ): ParallaxStageRig {
    const arenaId = meta.id;
    const pal = getHybridStagePalette(arenaId);
    const director = new StageLayerDirector();
    const objs: Phaser.GameObjects.GameObject[] = [];

    // =========================================================================
    // LAYER 0: OVERHEAD SKY OR SUBTERRANEAN CAVERN VAULT (Depth -52)
    // =========================================================================
    const skyKey = ensureStageSkyVaultLayer(scene, arenaId);
    const sky = scene.add.image(1300, 480, skyKey).setDepth(-52);
    objs.push(sky);

    // =========================================================================
    // LAYER 1: FOCAL ENERGY / CELESTIAL / MECHANICAL SOURCE (Depth -48)
    // =========================================================================
    const focalKey = ensureStageFocalSourceLayer(scene, arenaId);
    const focalSource = scene.add
      .image(1300, 190, focalKey)
      .setDepth(-48)
      .setScale(0.84)
      .setAlpha(0.9);
    objs.push(focalSource);

    const focalXFrac =
      arenaId === 'boss_citadel' || arenaId === 'ricochet_cage' || arenaId === 'sky_shrine'
        ? 0.0
        : arenaId === 'flat_dojo' || arenaId === 'ocean_boat'
          ? 0.24
          : -0.24;
    const focalYFrac = arenaId === 'sky_shrine' ? -0.34 : pal.isEnclosed ? -0.27 : -0.29;

    // =========================================================================
    // LAYER 2: FAR GEOLOGY / SKYLINE SOURCE VISTA (Depth -43, 0.14x Parallax)
    // =========================================================================
    const vistaKey = ensureStageFarVistaLayer(scene, arenaId);
    const vistaTiles = [0, 1, 2, 3, 4, 5, 6].map(() => {
      const im = scene.add.image(1300, 500, vistaKey).setDepth(-43).setAlpha(0.92);
      objs.push(im);
      return im;
    });

    // =========================================================================
    // LAYER 3: MIDGROUND CAUSE-AND-EFFECT CONDUITS & BIOME CUTOUTS (Depth -35)
    // =========================================================================
    const conduitKey = ensureStageMidConduitLayer(scene, arenaId);
    const conduitTiles = [0, 1, 2, 3, 4, 5, 6].map(() => {
      const im = scene.add.image(1300, 560, conduitKey).setDepth(-35).setAlpha(0.94);
      objs.push(im);
      return im;
    });

    const landmarkKeyMap: Record<ArenaId, string> = {
      flat_dojo: 'proc_lm_sakura_pagoda',
      lava_pit: 'proc_lm_volcano_forge',
      box_warehouse: 'proc_lm_bioslime_vat',
      ocean_boat: 'proc_lm_pirate_galleon',
      glass_bridge: 'proc_lm_cyber_spire',
      ricochet_cage: 'proc_lm_pinball_dome',
      sky_shrine: 'proc_lm_sakura_pagoda',
      boss_citadel: 'proc_lm_octa_reactor',
      enclosed_sky: 'proc_lm_volcano_forge',
      floating_isles: 'proc_lm_sakura_pagoda',
      clockwork_spire: 'proc_lm_pinball_dome',
      ancient_ruins: 'proc_lm_sakura_pagoda',
      moon_bay: 'proc_lm_sakura_pagoda',
      solar_flare: 'proc_lm_volcano_forge',
      void_station: 'proc_lm_cyber_spire',
      earth_core: 'proc_lm_volcano_forge',
      frost_peak: 'proc_lm_sakura_pagoda',
      highway: 'proc_lm_cyber_spire',
    };
    const lmKey = landmarkKeyMap[arenaId];
    if (scene.textures.exists(lmKey)) {
      const lmPositions = [380, 2220];
      const lmWorldY = arenaId === 'ocean_boat' ? (liquidSurfaceY ?? 785) + 8 : 695;
      const lmScale = arenaId === 'ocean_boat' ? 1.32 : 1.42;
      for (let li = 0; li < lmPositions.length; li++) {
        const sp = scene.add
          .image(lmPositions[li], lmWorldY, lmKey)
          .setDepth(-33.5)
          .setOrigin(0.5, 0.96);
        director.addNode({
          layerId: 'L3_mid_conduits',
          sprite: sp,
          worldX: lmPositions[li],
          worldY: lmWorldY,
          parallaxX: 0.32,
          parallaxY: 0.16,
          baseScaleX: li === 1 ? -lmScale : lmScale,
          baseScaleY: lmScale,
          baseAlpha: 0.84,
          baseRotation: 0,
          motion: arenaId === 'ocean_boat' ? 'sway' : 'bob',
          amplitude: arenaId === 'ocean_boat' ? 0.032 : 3.2,
          speedHz: 0.22,
          phase: li * 1.4,
          reactsToGlare: true,
          reactsToWake: false,
          halfWidthWorld: 300,
        });
      }
    }

    // =========================================================================
    // LAYER 4: SUB-STAGE LOAD-BEARING FOUNDATIONS (Depth -25, 0.52x Parallax)
    // =========================================================================
    const foundKey = ensureStageNearFoundationLayer(scene, arenaId);
    const foundTiles = [0, 1, 2, 3, 4, 5, 6].map(() => {
      const im = scene.add
        .image(1300, 680, foundKey)
        .setOrigin(0.5, 0)
        .setDepth(-25)
        .setAlpha(0.95);
      objs.push(im);
      return im;
    });

    // =========================================================================
    // LAYER 4B: CONTINUOUS GROUND FLOOR / PENTHOUSE DECK / DEEP FLUID BASIN
    // =========================================================================
    const subfloorKey = ensureStageSubfloorDeckLayer(scene, arenaId);
    const subfloorDepth =
      pal.fluidKind !== 'none' && liquidSurfaceY !== null ? 30.8 : 3.1;
    const subfloorTiles = [0, 1, 2, 3, 4, 5, 6].map(() => {
      const im = scene.add
        .image(1300, 880, subfloorKey)
        .setOrigin(0.5, 0)
        .setDepth(subfloorDepth)
        .setAlpha(0.98);
      objs.push(im);
      return im;
    });

    // =========================================================================
    // LAYER 7: SUPPORTIVE FOREGROUND FRAMING SILL (Depth 36, 1.12x Parallax)
    // =========================================================================
    const fgFrameKey = ensureStageForegroundFramingLayer(scene, arenaId);
    const foregroundTiles = [0, 1, 2, 3, 4, 5, 6].map(() => {
      const im = scene.add
        .image(1300, 900, fgFrameKey)
        .setOrigin(0.5, 0)
        .setDepth(36)
        .setAlpha(0.97);
      objs.push(im);
      return im;
    });

    // Subtle Figure-Ground Contrast Veil (Depth -22) so physical platforms & fighters pop cleanly!
    const stageContrastVeil = scene.add
      .image(1300, 420, 'ui_bar_dark')
      .setDepth(-22)
      .setAlpha(0.18);
    objs.push(stageContrastVeil);

    // =========================================================================
    // LAYER 5: REAL MULTI-FRAME VECTOR + PIXEL-ART ANIMATED FX!
    // =========================================================================
    const fxPack = ensureStageAnimatedFxPack(scene, arenaId);
    const fluidTargetY = liquidSurfaceY ?? 920;

    // 5A) Live Rotating Rotor / Vault Gear / Exhaust Turbine / Astrolabe Rings!
    const hasFocalRotor =
      arenaId === 'lava_pit' ||
      arenaId === 'ricochet_cage' ||
      arenaId === 'box_warehouse' ||
      arenaId === 'sky_shrine' ||
      arenaId === 'boss_citadel' ||
      arenaId === 'clockwork_spire';
    const focalRotorSpr = hasFocalRotor
      ? scene.add.image(1300, 190, fxPack.rotorKey).setDepth(-47.4).setScale(0.92).setAlpha(0.86)
      : null;
    const focalCounterRotorSpr =
      arenaId === 'sky_shrine' || arenaId === 'boss_citadel'
        ? scene.add.image(1300, 190, fxPack.rotorKey).setDepth(-47.2).setScale(1.24).setAlpha(0.58)
        : null;
    if (focalRotorSpr) objs.push(focalRotorSpr);
    if (focalCounterRotorSpr) objs.push(focalCounterRotorSpr);

    // 5B) Cascading 4-Frame Pixel+Vector Spillways (emerging logically from L3 aqueducts/sluices into pool!)
    const streamDefs: { x: number; y: number; sx: number; sy: number; depth: number; parX: number }[] =
      arenaId === 'lava_pit'
        ? [
            { x: 580, y: fluidTargetY + 14, sx: 1.08, sy: 1.52, depth: -36, parX: 0.28 },
            { x: 1300, y: fluidTargetY + 14, sx: 1.16, sy: 1.52, depth: -36, parX: 0.28 },
            { x: 2020, y: fluidTargetY + 14, sx: 1.08, sy: 1.52, depth: -36, parX: 0.28 },
          ]
        : arenaId === 'box_warehouse'
          ? [
              { x: 560, y: fluidTargetY + 12, sx: 1.05, sy: 1.48, depth: -36, parX: 0.28 },
              { x: 1300, y: fluidTargetY + 12, sx: 1.12, sy: 1.48, depth: -36, parX: 0.28 },
              { x: 2040, y: fluidTargetY + 12, sx: 1.05, sy: 1.48, depth: -36, parX: 0.28 },
            ]
          : arenaId === 'boss_citadel'
            ? [
                { x: 360, y: fluidTargetY + 14, sx: 1.08, sy: 1.55, depth: -36, parX: 0.28 },
                { x: 2240, y: fluidTargetY + 14, sx: 1.08, sy: 1.55, depth: -36, parX: 0.28 },
              ]
            : arenaId === 'ocean_boat'
              ? [
                  // Breakwater sea-sluice spillways emerging from below the stone breakwater arch!
                  { x: 640, y: fluidTargetY + 10, sx: 0.86, sy: 0.56, depth: -34, parX: 0.28 },
                  { x: 1960, y: fluidTargetY + 10, sx: 0.86, sy: 0.56, depth: -34, parX: 0.28 },
                ]
              : arenaId === 'flat_dojo'
                ? [
                    { x: 640, y: fluidTargetY + 12, sx: 0.9, sy: 1.32, depth: -36, parX: 0.28 },
                    { x: 1960, y: fluidTargetY + 12, sx: 0.9, sy: 1.32, depth: -36, parX: 0.28 },
                  ]
                : [];
    for (let si = 0; si < streamDefs.length; si++) {
      const sd = streamDefs[si];
      const sp = scene.add
        .image(sd.x, sd.y, fxPack.fallFrames[0])
        .setOrigin(0.5, 1)
        .setDepth(sd.depth);
      director.addNode({
        layerId: 'L5_animated_fx',
        sprite: sp,
        worldX: sd.x,
        worldY: sd.y,
        parallaxX: sd.parX,
        parallaxY: 0.14,
        baseScaleX: sd.sx,
        baseScaleY: sd.sy,
        baseAlpha: 0.62,
        baseRotation: 0,
        motion: 'none',
        amplitude: 0,
        speedHz: 0,
        phase: si * 0.75,
        reactsToGlare: true,
        reactsToWake: true,
        halfWidthWorld: 120,
        frameKeys: fxPack.fallFrames,
        frameFps: 10,
      });
    }

    // 5C) 4-Frame Crackling High-Voltage / Astral Ley-Line / Reactor Conduit Plasma Arcs!
    const arcPlacements: { x: number; y: number; parX: number; scale: number }[] =
      arenaId === 'boss_citadel'
        ? [
            // Directly behind the twin Reactor Shield Pylons (x=820 & x=1780) showing power feed!
            { x: 820, y: 615, parX: 0.82, scale: 1.05 },
            { x: 1780, y: 615, parX: 0.82, scale: 1.05 },
          ]
        : arenaId === 'ricochet_cage'
          ? [
              { x: 640, y: 420, parX: 0.45, scale: 0.95 },
              { x: 1960, y: 420, parX: 0.45, scale: 0.95 },
            ]
          : arenaId === 'sky_shrine'
            ? [
                { x: 720, y: 480, parX: 0.38, scale: 1.08 },
                { x: 1880, y: 480, parX: 0.38, scale: 1.08 },
              ]
            : arenaId === 'glass_bridge'
              ? [
                  { x: 460, y: 390, parX: 0.32, scale: 0.88 },
                  { x: 2140, y: 390, parX: 0.32, scale: 0.88 },
                ]
              : [];

    for (let ai = 0; ai < arcPlacements.length; ai++) {
      const ap = arcPlacements[ai];
      const sp = scene.add
        .image(ap.x, ap.y, fxPack.arcFrames[0])
        .setDepth(-22);
      director.addNode({
        layerId: 'L5_animated_fx',
        sprite: sp,
        worldX: ap.x,
        worldY: ap.y,
        parallaxX: ap.parX,
        parallaxY: 0.45,
        baseScaleX: ai % 2 === 1 ? -ap.scale : ap.scale,
        baseScaleY: ap.scale,
        baseAlpha: 0.78,
        baseRotation: 0,
        motion: 'pulse',
        amplitude: 0.06,
        speedHz: 1.4,
        phase: ai * 1.3,
        reactsToGlare: true,
        reactsToWake: true,
        halfWidthWorld: 140,
        frameKeys: fxPack.arcFrames,
        frameFps: 12,
      });
    }

    // 5D) 4-Frame Roaring Forge / Sanctuary / Watchtower Fire Plumes!
    const fireXs =
      arenaId === 'lava_pit' || arenaId === 'boss_citadel'
        ? [380, 980, 1620, 2220]
        : arenaId === 'flat_dojo' || arenaId === 'ocean_boat'
          ? [480, 2120]
          : arenaId === 'solar_flare'
            ? [300, 700, 1100, 1500, 1900, 2300]
            : [];
    for (let fi = 0; fi < fireXs.length; fi++) {
      const fx = fireXs[fi];
      const fy = arenaId === 'ocean_boat' ? 485 : 535;
      const sp = scene.add
        .image(fx, fy, fxPack.fireFrames[0])
        .setOrigin(0.5, 1)
        .setDepth(-27);
      director.addNode({
        layerId: 'L5_animated_fx',
        sprite: sp,
        worldX: fx,
        worldY: fy,
        parallaxX: 0.36,
        parallaxY: 0.28,
        baseScaleX: 0.92,
        baseScaleY: 0.96,
        baseAlpha: 0.88,
        baseRotation: 0,
        motion: 'sway',
        amplitude: 0.05,
        speedHz: 0.9,
        phase: fi * 1.1,
        reactsToGlare: true,
        reactsToWake: true,
        halfWidthWorld: 90,
        frameKeys: fxPack.fireFrames,
        frameFps: 9,
      });
    }

    // 5E) Sweeping Volumetric Lighthouse / Searchlight / Eclipse / Floodlight Beams!
    const beamDefs: { x: number; y: number; rot: number; amp: number; spd: number }[] =
      arenaId === 'ocean_boat'
        ? [
            { x: 1860, y: 240, rot: 0.42, amp: 0.34, spd: 0.16 },
          ]
        : arenaId === 'glass_bridge'
          ? [
              { x: 680, y: 760, rot: Math.PI + 0.24, amp: 0.28, spd: 0.18 },
              { x: 1920, y: 760, rot: Math.PI - 0.24, amp: 0.28, spd: 0.15 },
            ]
          : arenaId === 'sky_shrine' || arenaId === 'ricochet_cage' || arenaId === 'flat_dojo'
            ? [
                { x: 960, y: 150, rot: -0.22, amp: 0.12, spd: 0.14 },
                { x: 1640, y: 150, rot: 0.22, amp: 0.12, spd: 0.14 },
              ]
            : [];
    for (let bi = 0; bi < beamDefs.length; bi++) {
      const bd = beamDefs[bi];
      const sp = scene.add
        .image(bd.x, bd.y, fxPack.beamKey)
        .setOrigin(0.5, 0)
        .setDepth(-30);
      director.addNode({
        layerId: 'L5_animated_fx',
        sprite: sp,
        worldX: bd.x,
        worldY: bd.y,
        parallaxX: 0.24,
        parallaxY: 0.14,
        baseScaleX: 1.25,
        baseScaleY: 1.35,
        baseAlpha: 0.34,
        baseRotation: bd.rot,
        motion: 'sweep',
        amplitude: bd.amp,
        speedHz: bd.spd,
        phase: bi * 1.7,
        reactsToGlare: true,
        reactsToWake: false,
        halfWidthWorld: 280,
      });
    }

    // Non-Newtonian Viscous Bio-Slime Ceiling Stretch-Drips (part of L5 Animated FX!)
    const slimeDrips: {
      sprite: Phaser.GameObjects.Image;
      anchorX: number;
      anchorY: number;
      cycleSec: number;
      offsetSec: number;
      baseScale: number;
    }[] = [];
    const hasSlimeCutout = scene.textures.exists('proc_state_slime_tendril');
    if (
      pal.fluidKind === 'slime' &&
      (hasSlimeCutout || scene.textures.exists('px_slime_drop'))
    ) {
      const dripAnchors = [
        { x: 640, y: 104, cyc: 2.9, off: 0.0 },
        { x: 1090, y: 88, cyc: 3.4, off: 1.1 },
        { x: 1510, y: 88, cyc: 3.1, off: 2.0 },
        { x: 1960, y: 104, cyc: 2.7, off: 0.6 },
      ];
      const dScale = hasSlimeCutout ? 0.55 : HD_SCALE;
      for (const da of dripAnchors) {
        const sp = hasSlimeCutout
          ? scene.add.image(da.x, da.y, 'proc_state_slime_tendril')
          : scene.add.image(da.x, da.y, 'px_slime_drop');
        sp.setOrigin(0.5, 0).setScale(dScale).setDepth(29);
        objs.push(sp);
        slimeDrips.push({
          sprite: sp,
          anchorX: da.x,
          anchorY: da.y,
          cycleSec: da.cyc,
          offsetSec: da.off,
          baseScale: dScale,
        });
      }
    }

    // =========================================================================
    // LAYER 6: DRIFTING WISPS / CLOUDS / CAVERN SMOKE, MOTES & 3-PLANE FLUIDS!
    // =========================================================================
    const wispKey = ensureStageAtmoWispTexture(scene, arenaId);
    const wisps = [-0.36, -0.04, 0.28, 0.56].map((xFrac, idx) => {
      const sp = scene.add
        .image(1300, 260, wispKey)
        .setDepth(pal.isEnclosed ? -20 : -40)
        .setAlpha(pal.isEnclosed ? 0.42 : 0.74)
        .setScale(idx % 2 === 0 ? 0.72 : 0.58);
      objs.push(sp);
      return {
        sp,
        driftX: (xFrac + 0.5) * 1600,
        yOff: pal.isEnclosed ? 90 + idx * 28 : -145 + idx * 32,
        spd: (pal.isEnclosed ? 7 : 11) + idx * 3.5,
      };
    });

    if (arenaId === 'sky_shrine' && scene.textures.exists('proc_state_sakura_cloud')) {
      for (const [ci, cxFlank] of [[0, 240], [1, 2360]] as const) {
        const cloudBank = scene.add
          .image(cxFlank, 735, 'proc_state_sakura_cloud')
          .setDepth(3.5)
          .setOrigin(0.5, 0.5);
        director.addNode({
          layerId: 'L6_atmo_fluids',
          sprite: cloudBank,
          worldX: cxFlank,
          worldY: 735,
          parallaxX: 1.0,
          parallaxY: 1.0,
          baseScaleX: ci === 1 ? -1.24 : 1.24,
          baseScaleY: 1.15,
          baseAlpha: 0.86,
          baseRotation: 0,
          motion: 'bob',
          amplitude: 5.0,
          speedHz: 0.25,
          phase: ci * 1.6,
          reactsToGlare: false,
          reactsToWake: true,
          halfWidthWorld: 210,
        });
      }
    }

    if (scene.textures.exists('proc_state_vapor_plume') && liquidSurfaceY !== null) {
      for (let vi = 0; vi < 3; vi++) {
        const wx = 660 + vi * 640;
        const wy = liquidSurfaceY - 18;
        const vap = scene.add.image(wx, wy, 'proc_state_vapor_plume').setDepth(32.8);
        director.addNode({
          layerId: 'L6_atmo_fluids',
          sprite: vap,
          worldX: wx,
          worldY: wy,
          parallaxX: 1.0,
          parallaxY: 1.0,
          baseScaleX: 1.08,
          baseScaleY: 0.84,
          baseAlpha: 0.16,
          baseRotation: 0,
          motion: 'bob',
          amplitude: 4.5,
          speedHz: 0.24,
          phase: vi * 1.2,
          reactsToGlare: false,
          reactsToWake: true,
          halfWidthWorld: 190,
        });
      }
    }

    // Lunar Dust Plumes for moon_bay — slow drifting dust clouds from crater floor!
    if (arenaId === 'moon_bay' && scene.textures.exists('proc_state_vapor_plume')) {
      for (let di = 0; di < 4; di++) {
        const wx = 400 + di * 480;
        const wy = 300 + (di % 2) * 120;
        const dust = scene.add.image(wx, wy, 'proc_state_vapor_plume').setDepth(30);
        director.addNode({
          layerId: 'L6_atmo_fluids',
          sprite: dust,
          worldX: wx,
          worldY: wy,
          parallaxX: 0.8,
          parallaxY: 0.4,
          baseScaleX: 1.15,
          baseScaleY: 0.7,
          baseAlpha: 0.14,
          baseRotation: 0,
          motion: 'bob',
          amplitude: 5.0,
          speedHz: 0.18,
          phase: di * 1.5,
          reactsToGlare: false,
          reactsToWake: false,
          halfWidthWorld: 200,
        });
      }
    }

    // Neon Light Streaks for highway — traffic light trails across expressway sky!
    if (arenaId === 'highway') {
      for (let ni = 0; ni < 6; ni++) {
        const streak = scene.add.image(1300, 120 + ni * 70, 'p_spark').setDepth(-38);
        streak.setScale(2.5, 0.15).setAlpha(0.5);
        objs.push(streak);
        director.addNode({
          layerId: 'L6_atmo_fluids',
          sprite: streak,
          worldX: 1300,
          worldY: 120 + ni * 70,
          parallaxX: 0.6,
          parallaxY: 0.1,
          baseScaleX: 2.5,
          baseScaleY: 0.15,
          baseAlpha: 0.5,
          baseRotation: 0,
          motion: 'sweep',
          amplitude: 0.15,
          speedHz: 0.4 + ni * 0.08,
          phase: ni * 1.1,
          reactsToGlare: true,
          reactsToWake: false,
          halfWidthWorld: 400,
        });
      }
    }

    const moteTex =
      pal.moteKind === 'petal' && scene.textures.exists('px_petal')
        ? 'px_petal'
        : 'p_spark';

    // Cloud Vortices for floating_isles — swirling cloud eddies around drifting isles!
    if (arenaId === 'floating_isles' && scene.textures.exists('proc_state_vapor_plume')) {
      for (let vi = 0; vi < 3; vi++) {
        const wx = 320 + vi * 640;
        const wy = 180 + (vi % 2) * 90;
        const vortex = scene.add.image(wx, wy, 'proc_state_vapor_plume').setDepth(-42);
        vortex.setScale(1.4, 0.9).setAlpha(0.2);
        objs.push(vortex);
        director.addNode({
          layerId: 'L6_atmo_fluids',
          sprite: vortex,
          worldX: wx,
          worldY: wy,
          parallaxX: 0.5,
          parallaxY: 0.2,
          baseScaleX: 1.4,
          baseScaleY: 0.9,
          baseAlpha: 0.2,
          baseRotation: 0,
          motion: 'bob',
          amplitude: 6.0,
          speedHz: 0.2,
          phase: vi * 1.8,
          reactsToGlare: false,
          reactsToWake: false,
          halfWidthWorld: 220,
        });
      }
    }

    // Glacial Calving for frost_peak — ice shelf break-off plumes at horizon!
    if (arenaId === 'frost_peak' && scene.textures.exists('proc_state_vapor_plume')) {
      for (let ci = 0; ci < 3; ci++) {
        const wx = 300 + ci * 620;
        const wy = 200 + (ci % 2) * 100;
        const calve = scene.add.image(wx, wy, 'proc_state_vapor_plume').setDepth(30);
        calve.setScale(1.2, 0.75).setAlpha(0.18);
        objs.push(calve);
        director.addNode({
          layerId: 'L6_atmo_fluids',
          sprite: calve,
          worldX: wx,
          worldY: wy,
          parallaxX: 0.9,
          parallaxY: 0.3,
          baseScaleX: 1.2,
          baseScaleY: 0.75,
          baseAlpha: 0.18,
          baseRotation: 0,
          motion: 'bob',
          amplitude: 4.0,
          speedHz: 0.22,
          phase: ci * 1.4,
          reactsToGlare: false,
          reactsToWake: false,
          halfWidthWorld: 200,
        });
      }
    }
    const motes = Array.from({ length: 10 }, (_, idx) => {
      const sp = scene.add
        .image(1300, 320, moteTex)
        .setDepth(-14)
        .setScale(moteTex === 'px_petal' ? HD_SCALE * 1.12 : HD_SCALE * 0.68)
        .setAlpha(0.78);
      if (moteTex !== 'px_petal' && scene.game.renderer.type === Phaser.WEBGL) {
        sp.setTint(pal.moteTint);
      }
      objs.push(sp);
      return {
        sp,
        u: idx / 10,
        v: ((idx * 37) % 100) / 100,
        phase: idx * 1.3,
      };
    });

    const fluidBackTiles: Phaser.GameObjects.Image[] = [];
    const fluidMidCrests: Phaser.GameObjects.Image[] = [];
    const fluidFrontTiles: Phaser.GameObjects.Image[] = [];
    if (pal.fluidKind !== 'none' && liquidSurfaceY !== null) {
      const backKey = ensureFluidWaveTexture(scene, pal.fluidKind, 'back');
      const frontKey = ensureFluidWaveTexture(scene, pal.fluidKind, 'front');
      const crestKey =
        pal.fluidKind === 'magma'
          ? 'proc_state_magma_crest'
          : pal.fluidKind === 'ocean'
            ? 'proc_state_ocean_crest'
            : '';
      const useCutoutCrests = crestKey !== '' && scene.textures.exists(crestKey);
      for (let i = 0; i < 10; i++) {
        const bIm = scene.add
          .image(1300, liquidSurfaceY, backKey)
          .setDepth(31)
          .setOrigin(0.5, 0);
        const fIm = scene.add
          .image(1300, liquidSurfaceY, frontKey)
          .setDepth(34)
          .setOrigin(0.5, 0);
        objs.push(bIm, fIm);
        fluidBackTiles.push(bIm);
        fluidFrontTiles.push(fIm);
        if (useCutoutCrests && i < 4) {
          const mIm = scene.add
            .image(760 + i * 360, liquidSurfaceY + 8, crestKey)
            .setDepth(32.4)
            .setOrigin(0.5, 0.78)
            .setScale(0.78)
            .setAlpha(0.9);
          objs.push(mIm);
          fluidMidCrests.push(mIm);
        }
      }
    }

    let windVelocityX = 0;
    let simClockSec = 0;

    return {
      director,
      getControls: () => director.controls,
      getLayerControls: () => director.getAllLayerControls(),
      setLayerControl: (id, patch) => director.setLayerControl(id, patch),
      triggerCauseEffectSurge: (power = 0.85) => director.triggerSurge(power),
      resetControls: () => director.resetAllControls(),
      pulseGlare: (amount = 0.25) => {
        if (amount > 0.4) {
          director.triggerSurge(Math.min(0.45, amount * 0.4));
        }
      },
      setWind: (windX: number) => {
        windVelocityX = windX;
      },
      disturbAt: (worldX: number, worldY: number, impulseX = 0) => {
        director.disturbAt(worldX, worldY, impulseX);
      },
      update: (cam: Phaser.Cameras.Scene2D.Camera, _time: number, dt: number) => {
        const wv = cam.worldView;
        const zoom = Math.max(0.25, cam.zoom || 1);
        const trueWorldW = Math.max(wv.width || 0, cam.width / zoom);
        const trueWorldH = Math.max(wv.height || 0, cam.height / zoom);
        const cx = cam.scrollX + cam.width * 0.5;
        const cy = cam.scrollY + cam.height * 0.5;
        const vw = Math.max(1520, trueWorldW + 560);
        const vh = Math.max(880, trueWorldH + 420);
        const dx = cx - 1300;
        const dy = cy - 480;
        const dtSec = Math.min(0.05, Math.max(0.001, (dt || 11.1) * 0.001));
        const viewLeft = cx - vw * 0.5;
        const viewRight = cx + vw * 0.5;
        const viewBottom = cy + vh * 0.5;

        const ctrl = director.controls;
        simClockSec += dtSec * ctrl.masterAnimSpeed;
        const netWind = windVelocityX + ctrl.windForce;
        const surge = director.getSurgeEnergy();

        // L0: Sky / Cavern Vault
        const l0 = director.getLayerControl('L0_sky_vault');
        sky.setVisible(l0.visible && l0.opacity > 0.01);
        if (sky.visible) {
          sky
            .setPosition(cx, cy)
            .setDisplaySize(vw, vh)
            .setAlpha(Phaser.Math.Clamp(l0.opacity * ctrl.bgBrightness, 0, 1));
        }
        stageContrastVeil
          .setPosition(cx, cy + vh * 0.16)
          .setDisplaySize(vw, vh * 0.68)
          .setAlpha(Phaser.Math.Clamp(0.16 - (ctrl.bgBrightness - 1) * 0.12, 0.05, 0.24));

        // L1: Focal Energy / Celestial / Mechanical Source (+ concentric L5 rotors!)
        const l1 = director.getLayerControl('L1_focal_source');
        const l1Par = ctrl.masterParallaxDepth * l1.parallaxMult;
        const focalRefW = Math.min(1960, Math.max(1280, trueWorldW));
        const focalRefH = Math.min(1120, Math.max(820, trueWorldH));
        const focalX = cx + focalRefW * focalXFrac - dx * 0.05 * l1Par;
        const focalY = cy + focalRefH * focalYFrac - dy * 0.03 * l1Par;
        focalSource.setVisible(l1.visible && l1.opacity > 0.01);
        if (focalSource.visible) {
          const l1Pulse =
            1 + Math.sin(simClockSec * l1.animSpeedMult * 1.6) * 0.025 + surge * 0.08;
          focalSource
            .setPosition(focalX, focalY)
            .setScale(0.84 * l1Pulse)
            .setAlpha(Phaser.Math.Clamp(0.88 * l1.opacity * ctrl.bgBrightness, 0, 1));
        }

        const l5 = director.getLayerControl('L5_animated_fx');
        const showRotors = l5.visible && l5.opacity > 0.01 && ctrl.fxIntensity > 0.02;
        if (focalRotorSpr) {
          focalRotorSpr.setVisible(showRotors);
          if (showRotors) {
            focalRotorSpr
              .setPosition(focalX, focalY)
              .setRotation(simClockSec * l5.animSpeedMult * (0.65 + surge * 0.8))
              .setAlpha(Phaser.Math.Clamp(0.86 * l5.opacity * ctrl.fxIntensity, 0, 1));
          }
        }
        if (focalCounterRotorSpr) {
          focalCounterRotorSpr.setVisible(showRotors);
          if (showRotors) {
            focalCounterRotorSpr
              .setPosition(focalX, focalY)
              .setRotation(-simClockSec * l5.animSpeedMult * (0.42 + surge * 0.6))
              .setAlpha(Phaser.Math.Clamp(0.56 * l5.opacity * ctrl.fxIntensity, 0, 1));
          }
        }

        // L2: Seamless Far Geology / Skyline Vista
        const l2 = director.getLayerControl('L2_far_vista');
        const vistaScale = Math.max(1.05, (vw * 0.34) / 960);
        const vistaSpan = 960 * vistaScale;
        const vistaScroll = dx * 0.14 * ctrl.masterParallaxDepth * l2.parallaxMult;
        const vistaU =
          ((((vistaScroll * vistaScale) % vistaSpan) + vistaSpan) % vistaSpan) -
          vistaSpan * 0.5;
        const vistaY = cy + vh * 0.05 - dy * 0.07 * ctrl.masterParallaxDepth * l2.parallaxMult;
        for (let i = 0; i < vistaTiles.length; i++) {
          if (!l2.visible || l2.opacity <= 0.01) {
            vistaTiles[i].setVisible(false);
            continue;
          }
          const tx = cx + (i - 3) * vistaSpan - vistaU;
          const vis = tx + vistaSpan * 0.55 >= viewLeft && tx - vistaSpan * 0.55 <= viewRight;
          vistaTiles[i].setVisible(vis);
          if (vis) {
            vistaTiles[i]
              .setPosition(tx, vistaY)
              .setScale(vistaScale)
              .setAlpha(Phaser.Math.Clamp(0.92 * l2.opacity * ctrl.bgBrightness, 0, 1));
          }
        }

        // L3: Seamless Midground Cause-and-Effect Conduits
        const l3 = director.getLayerControl('L3_mid_conduits');
        const condScale = Math.max(1.08, (vw * 0.36) / 960);
        const condSpan = 960 * condScale;
        const condScroll = dx * 0.28 * ctrl.masterParallaxDepth * l3.parallaxMult;
        const condU =
          ((((condScroll * condScale) % condSpan) + condSpan) % condSpan) -
          condSpan * 0.5;
        const condY = cy + vh * 0.15 - dy * 0.14 * ctrl.masterParallaxDepth * l3.parallaxMult;
        for (let i = 0; i < conduitTiles.length; i++) {
          if (!l3.visible || l3.opacity <= 0.01) {
            conduitTiles[i].setVisible(false);
            continue;
          }
          const tx = cx + (i - 3) * condSpan - condU;
          const vis = tx + condSpan * 0.55 >= viewLeft && tx - condSpan * 0.55 <= viewRight;
          conduitTiles[i].setVisible(vis);
          if (vis) {
            conduitTiles[i]
              .setPosition(tx, condY)
              .setScale(condScale)
              .setAlpha(
                Phaser.Math.Clamp(
                  (0.92 + surge * 0.08) * l3.opacity * ctrl.bgBrightness,
                  0,
                  1
                )
              );
          }
        }

        // L4: Near Sub-Stage Load-Bearing Foundations (anchored under arena deck!)
        const l4 = director.getLayerControl('L4_near_foundations');
        const foundScale = Math.max(1.1, (vw * 0.38) / 960);
        const foundSpan = 960 * foundScale;
        const foundScroll = dx * 0.52 * ctrl.masterParallaxDepth * l4.parallaxMult;
        const foundU =
          ((((foundScroll * foundScale) % foundSpan) + foundSpan) % foundSpan) -
          foundSpan * 0.5;
        const foundAnchorY =
          676 + dy * (1 - 0.52 * ctrl.masterParallaxDepth * l4.parallaxMult);
        for (let i = 0; i < foundTiles.length; i++) {
          if (!l4.visible || l4.opacity <= 0.01) {
            foundTiles[i].setVisible(false);
            continue;
          }
          const tx = cx + (i - 3) * foundSpan - foundU;
          const vis =
            tx + foundSpan * 0.55 >= viewLeft &&
            tx - foundSpan * 0.55 <= viewRight &&
            foundAnchorY < viewBottom + 180;
          foundTiles[i].setVisible(vis);
          if (vis) {
            foundTiles[i]
              .setPosition(tx, foundAnchorY)
              .setScale(foundScale)
              .setAlpha(Phaser.Math.Clamp(0.95 * l4.opacity * ctrl.bgBrightness, 0, 1));
          }
        }

        // L4B: Continuous Ground Courtyard / Penthouse Deck / Deep Fluid Abyss Basin (1:1 world Y!)
        const subScale = Math.max(1.12, (vw * 0.36) / 960);
        const subSpan = 960 * subScale;
        const subU = ((((dx * 0.96 * subScale) % subSpan) + subSpan) % subSpan) - subSpan * 0.5;
        const subWorldY =
          pal.fluidKind !== 'none' && liquidSurfaceY !== null
            ? liquidSurfaceY + 52
            : arenaId === 'ricochet_cage'
              ? 846
              : 874;
        for (let i = 0; i < subfloorTiles.length; i++) {
          if (!l4.visible || l4.opacity <= 0.01) {
            subfloorTiles[i].setVisible(false);
            continue;
          }
          const tx = cx + (i - 3) * subSpan - subU;
          const vis =
            tx + subSpan * 0.55 >= viewLeft &&
            tx - subSpan * 0.55 <= viewRight &&
            subWorldY < viewBottom + 240;
          subfloorTiles[i].setVisible(vis);
          if (vis) {
            subfloorTiles[i]
              .setPosition(tx, subWorldY)
              .setScale(subScale, 1.35)
              .setAlpha(Phaser.Math.Clamp(0.98 * l4.opacity * ctrl.bgBrightness, 0, 1));
          }
        }

        // L7: Supportive Foreground Framing Sill (Depth 36, 1.12x Parallax, safely below combat!)
        const fgScale = Math.max(1.12, (vw * 0.36) / 960);
        const fgSpan = 960 * fgScale;
        const fgScroll = dx * 1.12;
        const fgU = ((((fgScroll * fgScale) % fgSpan) + fgSpan) % fgSpan) - fgSpan * 0.5;
        const fgBaseY =
          pal.fluidKind !== 'none' && liquidSurfaceY !== null
            ? Math.max(915, liquidSurfaceY + 135)
            : 912;
        const fgWorldY = fgBaseY - dy * 0.08;
        for (let i = 0; i < foregroundTiles.length; i++) {
          if (!l4.visible || l4.opacity <= 0.01) {
            foregroundTiles[i].setVisible(false);
            continue;
          }
          const tx = cx + (i - 3) * fgSpan - fgU;
          const vis =
            tx + fgSpan * 0.55 >= viewLeft &&
            tx - fgSpan * 0.55 <= viewRight &&
            fgWorldY < viewBottom + 220;
          foregroundTiles[i].setVisible(vis);
          if (vis) {
            foregroundTiles[i]
              .setPosition(tx, fgWorldY)
              .setScale(fgScale, 1.18)
              .setAlpha(Phaser.Math.Clamp(0.96 * l4.opacity, 0, 1));
          }
        }

        // Update all Directed Layer Nodes (L3 cutouts, L5 animated flipbooks/beams, L6 plumes)
        director.update(cx, cy, viewLeft, viewRight, simClockSec, dtSec, 0, windVelocityX);

        // L5 Bio-Slime Ceiling Stretch-Drips
        for (const sd of slimeDrips) {
          const vis =
            showRotors && sd.anchorX > viewLeft - 60 && sd.anchorX < viewRight + 60;
          sd.sprite.setVisible(vis);
          if (!vis) continue;
          const bs = sd.baseScale;
          const phase =
            ((simClockSec * l5.animSpeedMult + sd.offsetSec) % sd.cycleSec) /
            sd.cycleSec;
          if (phase < 0.42) {
            const p = phase / 0.42;
            sd.sprite
              .setPosition(sd.anchorX, sd.anchorY)
              .setScale(bs * (0.95 - p * 0.18), bs * (0.35 + p * 0.95))
              .setAlpha(Phaser.Math.Clamp(0.95 * l5.opacity, 0, 1));
          } else {
            const f = (phase - 0.42) / 0.58;
            const fallDist = Math.max(120, (liquidSurfaceY ?? viewBottom) - sd.anchorY);
            const yNow = sd.anchorY + 24 + f * f * fallDist;
            sd.sprite
              .setPosition(sd.anchorX, yNow)
              .setScale(bs * 0.78, bs * (1.05 + f * 0.35))
              .setAlpha(Phaser.Math.Clamp((f > 0.9 ? (1 - f) * 9 : 0.98) * l5.opacity, 0, 1));
          }
        }

        // L6: Drifting Wisps, Ambient Motes & 3-Sublayer Fluids
        const l6 = director.getLayerControl('L6_atmo_fluids');
        const l6Vis = l6.visible && l6.opacity > 0.01;
        const l6Clock = simClockSec * l6.animSpeedMult;

        for (const ws of wisps) {
          ws.sp.setVisible(l6Vis);
          if (!l6Vis) continue;
          ws.driftX =
            (ws.driftX + (ws.spd + netWind * 95) * dtSec * ctrl.masterAnimSpeed * l6.animSpeedMult) %
            vw;
          const wx = viewLeft + ((ws.driftX + vw) % vw);
          ws.sp
            .setPosition(wx, cy + ws.yOff - dy * 0.08 * ctrl.masterParallaxDepth * l6.parallaxMult)
            .setAlpha(
              Phaser.Math.Clamp(
                (pal.isEnclosed ? 0.42 : 0.74) * l6.opacity * ctrl.bgBrightness,
                0,
                1
              )
            );
        }

        for (const m of motes) {
          m.sp.setVisible(l6Vis && ctrl.fxIntensity > 0.05);
          if (!m.sp.visible) continue;
          const dirY =
            pal.moteKind === 'ember' || pal.moteKind === 'bubble' ? -30 : 24;
          const mx =
            viewLeft +
            ((((m.u * vw + l6Clock * (26 + netWind * 140)) % vw) + vw) % vw);
          const my =
            cy -
            vh * 0.45 +
            ((((m.v * vh + l6Clock * dirY) % (vh * 0.9)) + vh * 0.9) % (vh * 0.9));
          m.sp
            .setPosition(mx + Math.sin(l6Clock * 1.8 + m.phase) * 18, my)
            .setRotation(l6Clock * 1.4 + m.phase)
            .setAlpha(Phaser.Math.Clamp(0.76 * l6.opacity * ctrl.fxIntensity, 0, 1));
        }

        if (fluidBackTiles.length > 0 && liquidSurfaceY !== null) {
          const visFluid = l6Vis && liquidSurfaceY < viewBottom + 110;
          const fScale = Math.max(1.25, (vw * 0.32) / 320);
          const fSpan = 320 * fScale;
          const waveWind = 1 + netWind * 0.45;
          const backU =
            ((((dx * 0.9 + l6Clock * 22 * waveWind) * fScale) % fSpan + fSpan) % fSpan) -
            fSpan * 0.5;
          const frontU =
            ((((dx * 1.02 - l6Clock * 36 * waveWind) * fScale) % fSpan + fSpan) % fSpan) -
            fSpan * 0.5;
          const bob = Math.sin(l6Clock * 2.4) * (4 + surge * 5);

          for (let i = 0; i < fluidBackTiles.length; i++) {
            if (!visFluid) {
              fluidBackTiles[i].setVisible(false);
              fluidFrontTiles[i].setVisible(false);
              continue;
            }
            const bx = cx + (i - 4.5) * fSpan - backU;
            const fx = cx + (i - 4.5) * fSpan - frontU;
            const bVis = bx + fSpan * 0.55 >= viewLeft && bx - fSpan * 0.55 <= viewRight;
            const fVis = fx + fSpan * 0.55 >= viewLeft && fx - fSpan * 0.55 <= viewRight;
            fluidBackTiles[i].setVisible(bVis);
            if (bVis) {
              fluidBackTiles[i]
                .setPosition(bx, liquidSurfaceY - 14 + bob)
                .setScale(fScale, 1.15)
                .setAlpha(Phaser.Math.Clamp(l6.opacity, 0, 1));
            }
            fluidFrontTiles[i].setVisible(fVis);
            if (fVis) {
              fluidFrontTiles[i]
                .setPosition(fx, liquidSurfaceY - 4 - bob * 0.8)
                .setScale(fScale, 1.18)
                .setAlpha(Phaser.Math.Clamp(l6.opacity, 0, 1));
            }
          }
          for (let ci = 0; ci < fluidMidCrests.length; ci++) {
            const crest = fluidMidCrests[ci];
            if (!visFluid) {
              crest.setVisible(false);
              continue;
            }
            const cSpan = 480;
            const cBase = 620 + ci * cSpan + Math.sin(l6Clock * 1.4 + ci * 2.1) * 48;
            const cVis = cBase + 220 >= viewLeft && cBase - 220 <= viewRight;
            crest.setVisible(cVis);
            if (cVis) {
              crest
                .setPosition(cBase, liquidSurfaceY + 24 + Math.cos(l6Clock * 2.1 + ci) * 5)
                .setScale(
                  ci % 2 === 0 ? 0.78 : -0.78,
                  0.76 + Math.sin(l6Clock * 2.6 + ci) * 0.05
                )
                .setAlpha(Phaser.Math.Clamp(0.9 * l6.opacity, 0, 1));
            }
          }
        }
      },
      destroy: () => {
        director.destroy();
        for (const o of objs) {
          o.destroy();
        }
        objs.length = 0;
      },
    };
  }
}
