import Phaser from 'phaser';

export type PackCanvasFn = (
  scene: Phaser.Scene,
  key: string,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
) => void;

/**
 * Overlays crisp 32-bit 4x4 Bayer pixel dither grain onto opaque landmark pixels
 * while strictly clamping maximum RGB luminance <= 42% (#177, #187) so foreground
 * fighters, projectiles, and reticles ALWAYS pop with 100% silhouette contrast.
 */
function applyPixelDitherAndLuminanceClamp(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  maxLum = 112
): void {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const a = d[idx + 3];
      if (a < 8) continue;
      // Smooth anti-aliased luminance clamp (ZERO pixel-block dither noise!)
      let r = d[idx];
      let g = d[idx + 1];
      let b = d[idx + 2];
      const lum = r * 0.299 + g * 0.587 + b * 0.114;
      if (lum > maxLum) {
        const s = maxLum / lum;
        r = Math.round(r * s);
        g = Math.round(g * s);
        b = Math.round(b * s);
      }
      d[idx] = r;
      d[idx + 1] = g;
      d[idx + 2] = b;
    }
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * 100% Native Procedural Stage Cutouts, States-of-Matter & Optical Light/Glare Frames.
 * Zero external PNG/WebP raster files — every landmark, fluid crest, viscous slime tendril,
 * vapor plume, volumetric god-ray cone, starburst, and anamorphic glare is synthesized
 * programmatically via Canvas2D vector paths, 32-bit Bayer pixel dithering, and HDR gradients,
 * packed directly into the shared 2048x2048 WebGL texture atlas.
 */
export function generateProceduralStageCutouts(
  scene: Phaser.Scene,
  packRaw: PackCanvasFn
): void {
  // =========================================================================
  // 1. OPTICAL LIGHT / FLARE / GLARE SHEETS (#000000-backed BlendModes.ADD)
  // =========================================================================

  packRaw(scene, 'proc_fx_starburst', 256, 256, (ctx, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';

    const halo = ctx.createRadialGradient(cx, cy, 4, cx, cy, cx * 0.94);
    halo.addColorStop(0, 'rgba(255,252,235,0.95)');
    halo.addColorStop(0.18, 'rgba(116,242,255,0.52)');
    halo.addColorStop(0.45, 'rgba(165,94,234,0.22)');
    halo.addColorStop(0.76, 'rgba(255,190,11,0.07)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);

    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(0,245,212,0.28)';
    ctx.beginPath();
    ctx.arc(cx, cy, 56, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4;
      const len = i % 2 === 0 ? cx * 0.92 : cx * 0.62;
      const halfW = i % 2 === 0 ? 5.5 : 3.2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      const rg = ctx.createLinearGradient(0, 0, len, 0);
      rg.addColorStop(0, 'rgba(255,255,255,0.85)');
      rg.addColorStop(0.35, i % 2 === 0 ? 'rgba(116,242,255,0.45)' : 'rgba(255,211,42,0.38)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.moveTo(0, -halfW);
      ctx.lineTo(len, 0);
      ctx.lineTo(0, halfW);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  });

  packRaw(scene, 'proc_fx_anamorphic', 320, 96, (ctx, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, 0.16);
    const wing = ctx.createRadialGradient(0, 0, 2, 0, 0, cx * 0.96);
    wing.addColorStop(0, 'rgba(255,255,255,1)');
    wing.addColorStop(0.22, 'rgba(0,245,212,0.78)');
    wing.addColorStop(0.58, 'rgba(112,161,255,0.34)');
    wing.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = wing;
    ctx.beginPath();
    ctx.arc(0, 0, cx * 0.96, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const core = ctx.createRadialGradient(cx, cy, 1, cx, cy, 36);
    core.addColorStop(0, 'rgba(255,255,255,0.98)');
    core.addColorStop(0.35, 'rgba(255,234,167,0.55)');
    core.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(cx, cy, 36, 0, Math.PI * 2);
    ctx.fill();
  });

  packRaw(scene, 'proc_fx_volumetric_cone', 192, 320, (ctx, w, h) => {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';

    const cx = w * 0.5;
    for (let pass = 0; pass < 3; pass++) {
      const topW = 14 + pass * 8;
      const botW = 68 + pass * 16;
      const lg = ctx.createLinearGradient(cx, 12, cx, h - 14);
      const a0 = 0.24 - pass * 0.06;
      lg.addColorStop(0, `rgba(255,250,230,${a0.toFixed(3)})`);
      lg.addColorStop(0.45, `rgba(140,225,255,${(a0 * 0.58).toFixed(3)})`);
      lg.addColorStop(0.88, `rgba(110,180,255,${(a0 * 0.16).toFixed(3)})`);
      lg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(cx - topW, 12);
      ctx.lineTo(cx + topW, 12);
      ctx.lineTo(cx + botW, h - 14);
      ctx.lineTo(cx - botW, h - 14);
      ctx.closePath();
      ctx.fill();
    }

    ctx.globalCompositeOperation = 'destination-in';
    const mask = ctx.createRadialGradient(cx, h * 0.46, 18, cx, h * 0.48, h * 0.49);
    mask.addColorStop(0, 'rgba(255,255,255,1)');
    mask.addColorStop(0.78, 'rgba(255,255,255,0.85)');
    mask.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = mask;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
  });

  packRaw(scene, 'proc_state_vapor_plume', 256, 96, (ctx, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';

    for (const [ox, oy, rx, ry, a] of [
      [0, 0, 108, 34, 0.36],
      [-42, 4, 62, 24, 0.24],
      [46, -3, 58, 22, 0.24],
    ]) {
      ctx.save();
      ctx.translate(cx + ox, cy + oy);
      ctx.scale(1, ry / rx);
      const rg = ctx.createRadialGradient(0, 0, 2, 0, 0, rx);
      rg.addColorStop(0, `rgba(195,225,255,${a})`);
      rg.addColorStop(0.55, `rgba(120,165,220,${(a * 0.45).toFixed(3)})`);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  });

  // =========================================================================
  // 2. STATES-OF-MATTER DYNAMIC CUTOUTS (Transparent RGBA + Ink Rim + Pixel Grain)
  // =========================================================================

  packRaw(scene, 'proc_state_magma_crest', 256, 96, (ctx, _w, h) => {
    const g = ctx.createLinearGradient(0, 12, 0, h - 4);
    g.addColorStop(0, '#fff3b0');
    g.addColorStop(0.24, '#ff9f1c');
    g.addColorStop(0.62, '#e71d36');
    g.addColorStop(1, '#3d0814');

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(8, h - 6);
    ctx.quadraticCurveTo(28, 38, 68, 26);
    ctx.quadraticCurveTo(106, 14, 132, 34);
    ctx.quadraticCurveTo(114, 38, 118, 52);
    ctx.quadraticCurveTo(156, 22, 198, 28);
    ctx.quadraticCurveTo(234, 34, 248, h - 6);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#070914';
    ctx.stroke();

    ctx.fillStyle = '#1b0b14';
    for (const [bx, by, bw, bh] of [
      [42, 54, 28, 10],
      [144, 58, 34, 11],
      [196, 64, 24, 9],
    ]) {
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = '#ffbe0b';
      ctx.fillRect(bx + 2, by - 2, bw - 6, 2);
      ctx.fillStyle = '#1b0b14';
    }
  });

  packRaw(scene, 'proc_state_ocean_crest', 256, 96, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 10, 0, h - 4);
    g.addColorStop(0, '#74f2ff');
    g.addColorStop(0.32, '#00a8cc');
    g.addColorStop(0.75, '#0c4271');
    g.addColorStop(1, '#071a36');

    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(8, h - 6);
    ctx.quadraticCurveTo(36, 30, 86, 18);
    ctx.quadraticCurveTo(128, 12, 142, 34);
    ctx.quadraticCurveTo(118, 34, 120, 50);
    ctx.quadraticCurveTo(162, 24, 206, 24);
    ctx.quadraticCurveTo(236, 28, 248, h - 6);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#070914';
    ctx.stroke();

    ctx.fillStyle = '#ebfeff';
    for (const [fx, fy, fr] of [
      [78, 20, 9],
      [98, 18, 10],
      [118, 22, 8],
      [136, 30, 7],
      [192, 24, 9],
      [212, 28, 8],
    ]) {
      ctx.beginPath();
      ctx.arc(fx, fy, fr, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  packRaw(scene, 'proc_state_slime_tendril', 72, 168, (ctx, w, h) => {
    const cx = w * 0.5;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#104f2c');
    g.addColorStop(0.45, '#2ed573');
    g.addColorStop(0.88, '#a3ff12');
    g.addColorStop(1, '#dcff7d');

    ctx.beginPath();
    ctx.moveTo(cx - 26, 4);
    ctx.lineTo(cx + 26, 4);
    ctx.bezierCurveTo(cx + 12, 34, cx + 6, 86, cx + 15, h - 30);
    ctx.arc(cx, h - 24, 15, 0, Math.PI, false);
    ctx.bezierCurveTo(cx - 6, 86, cx - 12, 34, cx - 26, 4);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#070914';
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.78)';
    ctx.fillRect(cx - 6, h - 34, 4, 11);
    ctx.beginPath();
    ctx.arc(cx + 4, h - 20, 3, 0, Math.PI * 2);
    ctx.fill();
  });

  packRaw(scene, 'proc_state_sakura_cloud', 256, 96, (ctx, w, h) => {
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#070914';
    const g = ctx.createLinearGradient(0, 14, 0, h - 8);
    g.addColorStop(0, '#592954');
    g.addColorStop(0.45, '#341939');
    g.addColorStop(1, '#1a0c22');

    ctx.beginPath();
    ctx.moveTo(22, h - 14);
    ctx.arc(48, 56, 24, Math.PI * 0.85, Math.PI * 1.85);
    ctx.arc(96, 44, 32, Math.PI * 1.05, Math.PI * 1.92);
    ctx.arc(152, 42, 34, Math.PI * 1.08, Math.PI * 1.95);
    ctx.arc(204, 56, 24, Math.PI * 1.15, Math.PI * 0.15);
    ctx.lineTo(22, h - 14);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 159, 243, 0.42)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(96, 44, 29, Math.PI * 1.18, Math.PI * 1.82);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(152, 42, 31, Math.PI * 1.18, Math.PI * 1.84);
    ctx.stroke();
  });

  // =========================================================================
  // 3. 7 BIOME HERO LANDMARK CUTOUTS (Hybrid Vector + Pixel Dither <= 42% Lum)
  // =========================================================================

  // 1) Volcano Magma Forge: Stepped obsidian twin-anvil volcano fortress + forge chains
  packRaw(scene, 'proc_lm_volcano_forge', 280, 230, (ctx, w, h) => {
    ctx.lineJoin = 'round';
    const bg = ctx.createLinearGradient(0, 24, 0, h);
    bg.addColorStop(0, '#3a1b24');
    bg.addColorStop(0.55, '#21111b');
    bg.addColorStop(1, '#120912');

    // Craggy volcano cone + carved dwarf-forge anvil horns
    ctx.beginPath();
    ctx.moveTo(10, h - 4);
    ctx.lineTo(54, 128);
    ctx.lineTo(74, 78);
    ctx.lineTo(44, 58);
    ctx.lineTo(106, 42);
    ctx.lineTo(140, 56);
    ctx.lineTo(174, 42);
    ctx.lineTo(236, 58);
    ctx.lineTo(206, 78);
    ctx.lineTo(226, 128);
    ctx.lineTo(w - 10, h - 4);
    ctx.closePath();
    ctx.fillStyle = bg;
    ctx.fill();

    // Faceted basalt ridge shadows
    ctx.fillStyle = '#140a12';
    ctx.beginPath();
    ctx.moveTo(140, 56);
    ctx.lineTo(206, 78);
    ctx.lineTo(w - 14, h - 4);
    ctx.lineTo(148, h - 4);
    ctx.closePath();
    ctx.fill();

    // Iron chain stays hanging from anvil horns
    ctx.strokeStyle = '#2d232e';
    ctx.lineWidth = 4;
    for (const [x0, y0, x1, y1] of [
      [58, 64, 46, 152],
      [222, 64, 234, 152],
    ]) {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }

    // Convective caldera glow & branching magma rivers
    ctx.strokeStyle = '#c4451c';
    ctx.lineWidth = 4;
    for (const pts of [
      [126, 52, 110, 108, 82, 188],
      [154, 52, 172, 114, 202, 192],
      [140, 56, 138, 134, 144, 206],
    ]) {
      ctx.beginPath();
      ctx.moveTo(pts[0], pts[1]);
      ctx.lineTo(pts[2], pts[3]);
      ctx.lineTo(pts[4], pts[5]);
      ctx.stroke();
    }
    ctx.fillStyle = '#e06024';
    ctx.fillRect(114, 44, 52, 7);

    applyPixelDitherAndLuminanceClamp(ctx, w, h, 106);

    // Crisp outer vector ink silhouette
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(10, h - 4);
    ctx.lineTo(54, 128);
    ctx.lineTo(74, 78);
    ctx.lineTo(44, 58);
    ctx.lineTo(106, 42);
    ctx.lineTo(140, 56);
    ctx.lineTo(174, 42);
    ctx.lineTo(236, 58);
    ctx.lineTo(206, 78);
    ctx.lineTo(226, 128);
    ctx.lineTo(w - 10, h - 4);
    ctx.closePath();
    ctx.stroke();
  });

  // 2) Bio-Slime Refinery: Cylindrical riveted bioreactor tank + pipes, gauge & chevrons
  packRaw(scene, 'proc_lm_bioslime_vat', 210, 250, (ctx, w, h) => {
    const cx = w * 0.5;

    // External side coolant pipes
    ctx.fillStyle = '#182832';
    ctx.fillRect(cx - 78, 56, 14, 142);
    ctx.fillRect(cx + 64, 56, 14, 142);

    // Main steel bioreactor cylinder
    const cyl = ctx.createLinearGradient(cx - 58, 0, cx + 58, 0);
    cyl.addColorStop(0, '#121f28');
    cyl.addColorStop(0.35, '#263b48');
    cyl.addColorStop(1, '#0e1820');
    ctx.fillStyle = cyl;
    ctx.beginPath();
    ctx.roundRect(cx - 58, 22, 116, 198, 16);
    ctx.fill();

    // Glowing emerald bio-gel sight window (convective caustic gradient)
    const sg = ctx.createLinearGradient(cx - 42, 54, cx + 42, 186);
    sg.addColorStop(0, '#0f3d26');
    sg.addColorStop(0.5, '#1e7848');
    sg.addColorStop(1, '#0b2e1c');
    ctx.fillStyle = sg;
    ctx.fillRect(cx - 42, 54, 84, 130);

    // Meniscus wave + suspended bubbles + vertical glass specular bar
    ctx.fillStyle = '#34a866';
    ctx.fillRect(cx - 42, 62, 84, 5);
    for (const [bx, by, br] of [
      [cx - 18, 152, 8],
      [cx + 15, 126, 10],
      [cx - 6, 98, 6],
      [cx + 18, 80, 5],
    ]) {
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(180,255,220,0.28)';
    ctx.fillRect(cx - 34, 58, 7, 120);

    // Top dome & bottom hazard chevron collar
    ctx.fillStyle = '#20323e';
    ctx.fillRect(cx - 66, 28, 132, 22);
    ctx.fillRect(cx - 66, 188, 132, 28);
    ctx.fillStyle = '#7a6218';
    for (let hx = cx - 58; hx < cx + 52; hx += 18) {
      ctx.fillRect(hx, 195, 9, 14);
    }

    // Pressure dial gauge on top collar
    ctx.fillStyle = '#2d4654';
    ctx.beginPath();
    ctx.arc(cx, 24, 13, 0, Math.PI * 2);
    ctx.fill();

    applyPixelDitherAndLuminanceClamp(ctx, w, h, 105);

    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 4;
    ctx.strokeRect(cx - 66, 28, 132, 22);
    ctx.strokeRect(cx - 58, 50, 116, 138);
    ctx.strokeRect(cx - 66, 188, 132, 28);
  });

  // 3) Galleon & Maelstrom Isles: 3-mast Spanish warship silhouette + rigging & stern gallery
  packRaw(scene, 'proc_lm_pirate_galleon', 290, 245, (ctx, w, h) => {
    ctx.lineJoin = 'round';

    // Bowsprit & 3 tall masts
    ctx.fillStyle = '#1b1528';
    for (const mx of [88, 146, 204]) {
      ctx.fillRect(mx - 3, 22, 6, 158);
    }
    ctx.beginPath();
    ctx.moveTo(74, 174);
    ctx.lineTo(14, 146);
    ctx.lineTo(18, 152);
    ctx.lineTo(78, 180);
    ctx.closePath();
    ctx.fill();

    // Diagonal shroud rigging lines
    ctx.strokeStyle = '#141122';
    ctx.lineWidth = 2;
    for (const mx of [88, 146, 204]) {
      ctx.beginPath();
      ctx.moveTo(mx, 34);
      ctx.lineTo(mx - 24, 174);
      ctx.moveTo(mx, 34);
      ctx.lineTo(mx + 24, 174);
      ctx.stroke();
    }

    // Billowing twilight square-rigged sails
    const sailGrad = ctx.createLinearGradient(0, 32, 0, 165);
    sailGrad.addColorStop(0, '#2c3252');
    sailGrad.addColorStop(1, '#181c33');
    ctx.fillStyle = sailGrad;
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 3.5;
    for (const [mx, sy, sw, sh] of [
      [88, 54, 48, 54],
      [88, 116, 44, 40],
      [146, 34, 62, 66],
      [146, 108, 56, 48],
      [204, 58, 44, 54],
    ]) {
      ctx.beginPath();
      ctx.moveTo(mx - sw * 0.5, sy);
      ctx.quadraticCurveTo(mx + 9, sy + sh * 0.5, mx - sw * 0.5, sy + sh);
      ctx.lineTo(mx + sw * 0.5, sy + sh);
      ctx.quadraticCurveTo(mx + sw * 0.5 + 11, sy + sh * 0.5, mx + sw * 0.5, sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // High-poop galleon timber hull + gunwale cannon ports
    ctx.fillStyle = '#211726';
    ctx.beginPath();
    ctx.moveTo(28, 166);
    ctx.lineTo(86, 176);
    ctx.lineTo(194, 176);
    ctx.lineTo(256, 144);
    ctx.lineTo(242, 216);
    ctx.lineTo(56, 216);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Warm golden stern gallery windows & gunport glints
    ctx.fillStyle = '#c98b27';
    for (const wx of [206, 220, 234]) {
      ctx.fillRect(wx, 162, 7, 11);
    }
    ctx.fillStyle = '#7a4b1e';
    for (let gx = 88; gx <= 184; gx += 24) {
      ctx.fillRect(gx, 190, 8, 7);
    }

    applyPixelDitherAndLuminanceClamp(ctx, w, h, 104);
  });

  // 4) Neon Glass Skyway: Layered neo-Tokyo arcology tower + spire antennas & pixel windows
  packRaw(scene, 'proc_lm_cyber_spire', 190, 285, (ctx, w, h) => {
    const cx = w * 0.5;
    const bg = ctx.createLinearGradient(0, 20, 0, h);
    bg.addColorStop(0, '#1d2b4a');
    bg.addColorStop(0.55, '#121b33');
    bg.addColorStop(1, '#0a0f1f');
    ctx.fillStyle = bg;

    ctx.beginPath();
    ctx.moveTo(cx - 64, h - 4);
    ctx.lineTo(cx - 56, 134);
    ctx.lineTo(cx - 42, 122);
    ctx.lineTo(cx - 42, 78);
    ctx.lineTo(cx - 22, 54);
    ctx.lineTo(cx - 3, 54);
    ctx.lineTo(cx, 10);
    ctx.lineTo(cx + 3, 54);
    ctx.lineTo(cx + 22, 54);
    ctx.lineTo(cx + 42, 78);
    ctx.lineTo(cx + 42, 122);
    ctx.lineTo(cx + 56, 134);
    ctx.lineTo(cx + 64, h - 4);
    ctx.closePath();
    ctx.fill();

    // Subdued cyan & magenta vertical neon channels + pixel office grid
    ctx.fillStyle = '#118ab2';
    ctx.fillRect(cx - 32, 86, 5, h - 98);
    ctx.fillRect(cx + 27, 86, 5, h - 98);
    ctx.fillStyle = '#8338ec';
    ctx.fillRect(cx - 2, 60, 4, h - 72);

    ctx.fillStyle = '#22577a';
    for (let wy = 96; wy < h - 24; wy += 16) {
      for (const wx of [cx - 48, cx - 18, cx + 10, cx + 40]) {
        ctx.fillRect(wx, wy, 7, 5);
      }
    }

    applyPixelDitherAndLuminanceClamp(ctx, w, h, 104);

    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 64, h - 4);
    ctx.lineTo(cx - 56, 134);
    ctx.lineTo(cx - 42, 122);
    ctx.lineTo(cx - 42, 78);
    ctx.lineTo(cx - 22, 54);
    ctx.lineTo(cx, 10);
    ctx.lineTo(cx + 22, 54);
    ctx.lineTo(cx + 42, 78);
    ctx.lineTo(cx + 42, 122);
    ctx.lineTo(cx + 56, 134);
    ctx.lineTo(cx + 64, h - 4);
    ctx.closePath();
    ctx.stroke();
  });

  // 5) Pinball Ricochet Colosseum: Gilded Art-Deco arcade dome + bumper crown
  packRaw(scene, 'proc_lm_pinball_dome', 280, 215, (ctx, w, h) => {
    const cx = w * 0.5;
    const dg = ctx.createLinearGradient(0, 36, 0, h);
    dg.addColorStop(0, '#2c1e4a');
    dg.addColorStop(1, '#140d26');
    ctx.fillStyle = dg;

    ctx.beginPath();
    ctx.arc(cx, h - 18, 114, Math.PI, 0, false);
    ctx.lineTo(cx + 126, h - 4);
    ctx.lineTo(cx - 126, h - 4);
    ctx.closePath();
    ctx.fill();

    // Crown bumper finial + ribbed steel dome arches
    ctx.fillStyle = '#7c581e';
    ctx.beginPath();
    ctx.arc(cx, h - 134, 18, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#7c581e';
    ctx.lineWidth = 3.5;
    for (const rad of [94, 72]) {
      ctx.beginPath();
      ctx.arc(cx, h - 18, rad, Math.PI * 1.08, Math.PI * 1.92, false);
      ctx.stroke();
    }

    ctx.fillStyle = '#0d091a';
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.roundRect(cx + i * 38 - 11, h - 68, 22, 60, [10, 10, 0, 0]);
      ctx.fill();
    }

    applyPixelDitherAndLuminanceClamp(ctx, w, h, 104);

    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, h - 18, 114, Math.PI, 0, false);
    ctx.lineTo(cx + 126, h - 4);
    ctx.lineTo(cx - 126, h - 4);
    ctx.closePath();
    ctx.stroke();
  });

  // 6) Floating Sakura Wind-Citadel: 5-tier cliffside wooden pagoda + sakura boughs
  packRaw(scene, 'proc_lm_sakura_pagoda', 230, 275, (ctx, w, h) => {
    const cx = w * 0.5;
    ctx.lineJoin = 'round';

    // Craggy cliff pedestal base
    ctx.fillStyle = '#1c1226';
    ctx.beginPath();
    ctx.moveTo(cx - 86, h - 4);
    ctx.lineTo(cx - 68, h - 42);
    ctx.lineTo(cx + 68, h - 42);
    ctx.lineTo(cx + 86, h - 4);
    ctx.closePath();
    ctx.fill();

    // Bronze spire sorin finial
    ctx.fillStyle = '#4a3248';
    ctx.fillRect(cx - 3, 8, 6, 36);

    for (let tier = 0; tier < 5; tier++) {
      const ty = 40 + tier * 39;
      const rw = 42 + tier * 14;
      const bw = rw * 0.62;

      ctx.fillStyle = '#1c1026';
      ctx.fillRect(cx - bw, ty + 13, bw * 2, 26);

      ctx.fillStyle = '#331a42';
      ctx.beginPath();
      ctx.moveTo(cx - rw - 9, ty + 13);
      ctx.quadraticCurveTo(cx - rw * 0.4, ty + 1, cx, ty);
      ctx.quadraticCurveTo(cx + rw * 0.4, ty + 1, cx + rw + 9, ty + 13);
      ctx.lineTo(cx + bw + 6, ty + 19);
      ctx.lineTo(cx - bw - 6, ty + 19);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#b87d28';
      ctx.fillRect(cx - 5, ty + 21, 10, 11);
    }

    // Muted twilight sakura blossom clusters flanking base cliff
    ctx.fillStyle = '#5e2b5c';
    for (const [sx, sy, sr] of [
      [cx - 66, h - 48, 18],
      [cx - 48, h - 56, 15],
      [cx + 64, h - 46, 17],
    ]) {
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }

    applyPixelDitherAndLuminanceClamp(ctx, w, h, 104);

    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 3.5;
    for (let tier = 0; tier < 5; tier++) {
      const ty = 40 + tier * 39;
      const rw = 42 + tier * 14;
      const bw = rw * 0.62;
      ctx.strokeRect(cx - bw, ty + 13, bw * 2, 26);
      ctx.beginPath();
      ctx.moveTo(cx - rw - 9, ty + 13);
      ctx.quadraticCurveTo(cx - rw * 0.4, ty + 1, cx, ty);
      ctx.quadraticCurveTo(cx + rw * 0.4, ty + 1, cx + rw + 9, ty + 13);
      ctx.stroke();
    }
  });

  // 7) Emperor Octa Dreadnought: Armored octagonal singularity reactor core tower
  packRaw(scene, 'proc_lm_octa_reactor', 240, 265, (ctx, w, h) => {
    const cx = w * 0.5;

    // Diagonal hydraulic struts + central armored tower
    ctx.fillStyle = '#190e29';
    ctx.beginPath();
    ctx.moveTo(cx - 88, h - 4);
    ctx.lineTo(cx - 48, 42);
    ctx.lineTo(cx + 48, 42);
    ctx.lineTo(cx + 88, h - 4);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#221338';
    ctx.fillRect(cx - 46, 20, 92, h - 24);

    // Octagonal containment shroud
    const cy = 122;
    const r = 66;
    ctx.fillStyle = '#2d1646';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();

    const rg = ctx.createRadialGradient(cx, cy, 4, cx, cy, 36);
    rg.addColorStop(0, '#c23054');
    rg.addColorStop(0.55, '#62184e');
    rg.addColorStop(1, '#140820');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(cx, cy, 36, 0, Math.PI * 2);
    ctx.fill();

    applyPixelDitherAndLuminanceClamp(ctx, w, h, 104);

    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 4;
    ctx.strokeRect(cx - 46, 20, 92, h - 24);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  });

  // Neon Strip Deco — vertical glowing neon border light for highway arena guardrails!
  packRaw(scene, 'deco_neon_strip', 12, 96, (ctx, w, h) => {
    const cx = w * 0.5;
    // Neon tube glass
    ctx.fillStyle = '#0a0f1a';
    ctx.fillRect(2, 4, w - 4, h - 8);
    // Neon glow core (cyan / magenta depending on tint at use-site)
    const ng = ctx.createLinearGradient(cx, 0, cx, h);
    ng.addColorStop(0, '#ffffff');
    ng.addColorStop(0.5, '#00f5d4');
    ng.addColorStop(1, '#ffffff');
    ctx.fillStyle = ng;
    ctx.fillRect(cx - 1.5, 8, 3, h - 16);
    // Bright hot core pixel
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - 1, 40, 2, 2);
    ctx.fillRect(cx - 1, 56, 2, 2);
    // Outer bloom
    ctx.fillStyle = 'rgba(0,245,212,0.35)';
    ctx.fillRect(0, 6, w, 4);
    ctx.fillRect(0, h - 10, w, 4);
    applyPixelDitherAndLuminanceClamp(ctx, w, h, 110);
    ctx.strokeStyle = '#070914';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 4, w - 4, h - 8);
  });
}
