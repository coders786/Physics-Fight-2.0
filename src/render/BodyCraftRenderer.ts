import type { EntityKind, EntityRecord, PortalEndpoint } from '../core/EntityManager';
import { PIXELS_PER_METER, type SimulationWorld } from '../core/SimulationWorld';
import { ENEMY_REGISTRY } from '../registries/EnemyRegistry';
import { MATERIAL_REGISTRY } from '../registries/MaterialRegistry';
import { PLAYER_PALETTES, SHAPE_REGISTRY } from '../registries/ShapeRegistry';
import type { AtlasCache } from './AtlasCache';
import type { ExpressionRenderer } from './ExpressionRenderer';

const SENSOR_KINDS: ReadonlySet<EntityKind> = new Set<EntityKind>([
  'fluid_sensor',
  'wind_sensor',
  'portal_sensor'
]);

export class BodyCraftRenderer {
  constructor(
    private atlas: AtlasCache,
    private expr: ExpressionRenderer
  ) {}

  public renderWorld(
    sceneCtx: CanvasRenderingContext2D,
    emissiveCtx: CanvasRenderingContext2D,
    world: SimulationWorld,
    alpha: number,
    cameraZoom: number,
    timeSec: number
  ): void {
    const outlineW = 2.0 / (PIXELS_PER_METER * cameraZoom);
    const shadowOff = 4.0 / (PIXELS_PER_METER * cameraZoom);

    // 1. Background Fluid Pass (behind blocks/bodies, or translucent)
    // 2. Portals & Pedestals
    this.renderPortalsAndPedestals(sceneCtx, emissiveCtx, world, outlineW, timeSec);

    // 3. Soft-Body Slime Cubes
    this.renderSlimeLattices(sceneCtx, world, outlineW);

    // 4. Cast Offset Shadows (+4px, +4px) for Blocks, Props, Fighters, Enemies
    sceneCtx.save();
    sceneCtx.fillStyle = 'rgba(14, 19, 26, 0.28)';
    for (const ent of world.entities.entities.values()) {
      if (ent.projectile || SENSOR_KINDS.has(ent.kind)) continue;
      const p = this.interpPos(ent, alpha);
      const r = this.interpRot(ent, alpha);
      sceneCtx.save();
      sceneCtx.translate(p.x + shadowOff, p.y + shadowOff);
      sceneCtx.rotate(r);
      this.traceEntityPath(sceneCtx, ent, world);
      sceneCtx.fill();
      sceneCtx.restore();
    }
    sceneCtx.restore();

    // 5. Blocks & Voronoi Shards
    for (const ent of world.entities.entities.values()) {
      if (!ent.block && !ent.debris) continue;
      this.renderBlockOrDebris(sceneCtx, emissiveCtx, ent, alpha, outlineW, timeSec);
    }

    // 6. Joints (bridges, ropes, tethers, polymer welds, boss links)
    this.renderJoints(sceneCtx, emissiveCtx, world, outlineW, timeSec);

    // 7. Props (handled cleanly in Craft + Prop details)
    for (const ent of world.entities.entities.values()) {
      if (!ent.prop) continue;
      this.renderProp(sceneCtx, emissiveCtx, ent, alpha, outlineW, timeSec);
    }

    // 8. Pickups / Supply Pods
    for (const ent of world.entities.entities.values()) {
      if (!ent.pickup) continue;
      this.renderPickup(sceneCtx, emissiveCtx, ent, alpha, outlineW, timeSec);
    }

    // 9. Enemies & Articulated Bosses
    for (const ent of world.entities.entities.values()) {
      if (!ent.enemy) continue;
      this.renderEnemy(sceneCtx, emissiveCtx, world, ent, alpha, outlineW, timeSec);
    }

    // 10. Fighters (with Squash/Stretch + 4-Layer Craft + 8-State Face!)
    for (const ent of world.entities.entities.values()) {
      if (!ent.fighter) continue;
      this.renderFighter(sceneCtx, emissiveCtx, world, ent, alpha, outlineW, timeSec);
    }

    // 11. Foreground Translucent Fluid Volumes (32-node surface wave spline)
    this.renderFluids(sceneCtx, emissiveCtx, world, outlineW, timeSec);
  }

  private enemyRadius(ent: EntityRecord): number {
    const def = ent.enemy ? ENEMY_REGISTRY[ent.enemy.archetypeId] : undefined;
    if (def) return def.radius;
    return Math.max(0.25, (ent.block?.width ?? 0.6) * 0.5);
  }

  private interpPos(ent: EntityRecord, alpha: number): { x: number; y: number } {
    const p = ent.body.translation();
    return {
      x: ent.transform.prevX + (p.x - ent.transform.prevX) * alpha,
      y: ent.transform.prevY + (p.y - ent.transform.prevY) * alpha
    };
  }

  private interpRot(ent: EntityRecord, alpha: number): number {
    const r = ent.body.rotation();
    let diff = r - ent.transform.prevAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return ent.transform.prevAngle + diff * alpha;
  }

  private traceEntityPath(ctx: CanvasRenderingContext2D, ent: EntityRecord, _world: SimulationWorld): void {
    if (ent.block) {
      const hw = ent.block.width * 0.5;
      const hh = ent.block.height * 0.5;
      ctx.beginPath();
      ctx.roundRect(-hw, -hh, ent.block.width, ent.block.height, Math.min(0.08, hw * 0.25));
    } else if (ent.debris) {
      const verts = ent.debris.vertices;
      ctx.beginPath();
      if (verts.length >= 3) {
        ctx.moveTo(verts[0][0], verts[0][1]);
        for (let i = 1; i < verts.length; i++) ctx.lineTo(verts[i][0], verts[i][1]);
        ctx.closePath();
      }
    } else if (ent.fighter) {
      this.traceShapePath(ctx, ent.fighter.shapeId, ent.fighter.scaleMultiplier);
    } else if (ent.prop) {
      ctx.beginPath();
      if (ent.prop.width && ent.prop.height) {
        ctx.roundRect(-ent.prop.width * 0.5, -ent.prop.height * 0.5, ent.prop.width, ent.prop.height, 0.06);
      } else {
        ctx.arc(0, 0, ent.prop.radius ?? 0.4, 0, Math.PI * 2);
      }
    } else if (ent.enemy) {
      ctx.beginPath();
      ctx.arc(0, 0, this.enemyRadius(ent), 0, Math.PI * 2);
    } else if (ent.pickup) {
      ctx.beginPath();
      ctx.roundRect(-0.32, -0.32, 0.64, 0.64, 0.12);
    }
  }

  public traceShapePath(ctx: CanvasRenderingContext2D, shapeId: string, scale = 1.0): void {
    const def = SHAPE_REGISTRY[shapeId] ?? SHAPE_REGISTRY.hex_cube;
    const r = def.boundingRadius * scale;
    ctx.beginPath();

    if (shapeId === 'orb_sphere') {
      ctx.arc(0, 0, r, 0, Math.PI * 2);
    } else if (shapeId === 'torus_ring') {
      ctx.arc(0, 0, r, 0, Math.PI * 2, false);
      ctx.arc(0, 0, r * 0.44, 0, Math.PI * 2, true);
    } else if (shapeId === 'capsule_pill') {
      const hh = r * 1.15;
      const hw = r * 0.72;
      ctx.roundRect(-hw, -hh, hw * 2, hh * 2, hw);
    } else if (shapeId === 'hex_cube') {
      const hw = r * 0.92;
      ctx.roundRect(-hw, -hw, hw * 2, hw * 2, 0.09 * scale);
    } else if (shapeId === 'apex_triangle') {
      ctx.moveTo(0, -r * 1.12);
      ctx.lineTo(r * 1.0, r * 0.88);
      ctx.lineTo(-r * 1.0, r * 0.88);
      ctx.closePath();
    } else if (shapeId === 'bastion_hexagon') {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 - Math.PI / 6;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else if (shapeId === 'star_shuriken') {
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        const rad = i % 2 === 0 ? r * 1.12 : r * 0.48;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else if (shapeId === 'crescent_moon') {
      ctx.arc(0, 0, r * 1.05, -Math.PI * 0.75, Math.PI * 0.75, false);
      ctx.arc(r * 0.35, 0, r * 0.72, Math.PI * 0.65, -Math.PI * 0.65, true);
      ctx.closePath();
    } else if (shapeId === 'tetra_l') {
      const s = r * 0.88;
      ctx.moveTo(-s, -s);
      ctx.lineTo(0, -s);
      ctx.lineTo(0, 0.1 * s);
      ctx.lineTo(s, 0.1 * s);
      ctx.lineTo(s, s);
      ctx.lineTo(-s, s);
      ctx.closePath();
    } else if (shapeId === 'kite_rhombus') {
      ctx.moveTo(0, -r * 1.2);
      ctx.lineTo(r * 0.82, -r * 0.1);
      ctx.lineTo(0, r * 1.1);
      ctx.lineTo(-r * 0.82, -r * 0.1);
      ctx.closePath();
    } else if (shapeId === 'cog_octagon') {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const rad = i % 2 === 0 ? r * 1.08 : r * 0.86;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else if (shapeId === 'rotor_cross') {
      const a = r * 0.36;
      const b = r * 1.08;
      ctx.moveTo(-a, -b);
      ctx.lineTo(a, -b);
      ctx.lineTo(a, -a);
      ctx.lineTo(b, -a);
      ctx.lineTo(b, a);
      ctx.lineTo(a, a);
      ctx.lineTo(a, b);
      ctx.lineTo(-a, b);
      ctx.lineTo(-a, a);
      ctx.lineTo(-b, a);
      ctx.lineTo(-b, -a);
      ctx.lineTo(-a, -a);
      ctx.closePath();
    }
  }

  private renderBlockOrDebris(
    sceneCtx: CanvasRenderingContext2D,
    emissiveCtx: CanvasRenderingContext2D,
    ent: EntityRecord,
    alpha: number,
    outlineW: number,
    timeSec: number
  ): void {
    const matId = ent.block?.materialId ?? ent.debris?.materialId ?? 'pine_wood';
    const mat = MATERIAL_REGISTRY[matId] ?? MATERIAL_REGISTRY.pine_wood;
    const p = this.interpPos(ent, alpha);
    const r = this.interpRot(ent, alpha);

    const drawOn = (ctx: CanvasRenderingContext2D, isEmissivePass: boolean): void => {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(r);

      if (ent.block) {
        const hw = ent.block.width * 0.5;
        const hh = ent.block.height * 0.5;
        ctx.beginPath();
        ctx.roundRect(-hw, -hh, ent.block.width, ent.block.height, Math.min(0.08, hw * 0.25));
      } else if (ent.debris && ent.debris.vertices.length >= 3) {
        const vs = ent.debris.vertices;
        ctx.beginPath();
        ctx.moveTo(vs[0][0], vs[0][1]);
        for (let i = 1; i < vs.length; i++) ctx.lineTo(vs[i][0], vs[i][1]);
        ctx.closePath();
      }

      if (isEmissivePass) {
        if (matId === 'nitro_barrel') {
          ctx.fillStyle = 'rgba(255, 80, 30, 0.35)';
          ctx.fill();
        } else if (ent.block && (ent.block.isConveyor || ent.block.isSpringPad)) {
          ctx.fillStyle = ent.block.isSpringPad ? 'rgba(255, 90, 210, 0.45)' : 'rgba(60, 230, 255, 0.35)';
          ctx.fill();
        }
        ctx.restore();
        return;
      }

      // Layer 1: Base Color + Alpha
      ctx.save();
      if (matId === 'tempered_glass') ctx.globalAlpha = 0.74;
      ctx.fillStyle = mat.colorPrimary;
      ctx.fill();

      // Pattern Mask clipped inside
      ctx.clip();
      const pat = this.atlas.getPattern(ctx, matId);
      if (pat) {
        ctx.save();
        ctx.scale(1 / PIXELS_PER_METER, 1 / PIXELS_PER_METER);
        ctx.fillStyle = pat;
        ctx.fillRect(-400, -400, 800, 800);
        ctx.restore();
      }

      // Layer 2: 3-Tone Cel Bevel (highlight top-left, shadow bottom-right)
      if (ent.block) {
        const hw = ent.block.width * 0.5;
        const hh = ent.block.height * 0.5;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.fillRect(-hw, -hh, ent.block.width, Math.min(0.14, hh * 0.35));
        ctx.fillStyle = 'rgba(14, 19, 26, 0.24)';
        ctx.fillRect(-hw, hh - Math.min(0.14, hh * 0.35), ent.block.width, Math.min(0.14, hh * 0.35));

        // Layer 3: Hardware Accents (Conveyor arrows, Bounce springs, Nitro hazard diamond, Steel bolts)
        if (matId === 'steel_girder') {
          ctx.fillStyle = '#E2E8F0';
          ctx.beginPath();
          ctx.arc(-hw + 0.14, -hh + 0.14, 0.045, 0, Math.PI * 2);
          ctx.arc(hw - 0.14, -hh + 0.14, 0.045, 0, Math.PI * 2);
          ctx.arc(-hw + 0.14, hh - 0.14, 0.045, 0, Math.PI * 2);
          ctx.arc(hw - 0.14, hh - 0.14, 0.045, 0, Math.PI * 2);
          ctx.fill();
        } else if (matId === 'nitro_barrel') {
          ctx.fillStyle = '#FFD166';
          ctx.beginPath();
          ctx.moveTo(0, -0.18);
          ctx.lineTo(0.18, 0);
          ctx.lineTo(0, 0.18);
          ctx.lineTo(-0.18, 0);
          ctx.closePath();
          ctx.fill();
        } else if (ent.block.isConveyor) {
          const dir = Math.sign(ent.block.conveyorSpeed || 1);
          const shift = ((timeSec * 3.5 * dir) % 0.6 + 0.6) % 0.6;
          ctx.strokeStyle = '#38BDF8';
          ctx.lineWidth = outlineW * 1.1;
          for (let cx = -hw + shift - 0.6; cx < hw + 0.6; cx += 0.6) {
            ctx.beginPath();
            ctx.moveTo(cx - 0.12 * dir, -0.09);
            ctx.lineTo(cx + 0.12 * dir, 0);
            ctx.lineTo(cx - 0.12 * dir, 0.09);
            ctx.stroke();
          }
        } else if (ent.block.isSpringPad) {
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = outlineW * 1.2;
          ctx.beginPath();
          ctx.moveTo(-hw * 0.5, 0.06);
          ctx.lineTo(0, -0.09);
          ctx.lineTo(hw * 0.5, 0.06);
          ctx.stroke();
        }

        // Layer 4: Progressive Damage Cracks
        const hpRatio = ent.block.hp / Math.max(1, ent.block.maxHp);
        if (hpRatio < 0.72) {
          ctx.strokeStyle = '#14181F';
          ctx.lineWidth = outlineW * 0.85;
          ctx.beginPath();
          ctx.moveTo(-hw * 0.3, -hh * 0.4);
          ctx.lineTo(0, 0);
          ctx.lineTo(hw * 0.25, hh * 0.35);
          if (hpRatio < 0.38) {
            ctx.moveTo(hw * 0.4, -hh * 0.3);
            ctx.lineTo(0, 0);
            ctx.lineTo(-hw * 0.35, hh * 0.45);
          }
          ctx.stroke();
        }
      }
      ctx.restore();

      // Screen-Invariant #14181F Outline
      ctx.strokeStyle = '#14181F';
      ctx.lineWidth = outlineW;
      ctx.stroke();

      // Status tint overlays (Burning, Cryo, Electrified)
      if (ent.block) {
        if (ent.chemistry.statuses.has('BURNING')) {
          ctx.fillStyle = 'rgba(255, 110, 30, 0.28)';
          ctx.fill();
        }
        if (ent.chemistry.statuses.has('CRYO_BRITTLE')) {
          ctx.fillStyle = 'rgba(130, 230, 255, 0.32)';
          ctx.fill();
        }
        if (ent.chemistry.statuses.has('ELECTRIFIED')) {
          ctx.strokeStyle = '#67E8F9';
          ctx.lineWidth = outlineW * 1.3;
          ctx.stroke();
        }
      }

      ctx.restore();
    };

    drawOn(sceneCtx, false);
    if (
      matId === 'nitro_barrel' ||
      (ent.block && (ent.block.isConveyor || ent.block.isSpringPad))
    ) {
      drawOn(emissiveCtx, true);
    }
  }

  private renderFighter(
    sceneCtx: CanvasRenderingContext2D,
    emissiveCtx: CanvasRenderingContext2D,
    world: SimulationWorld,
    ent: EntityRecord,
    alpha: number,
    outlineW: number,
    timeSec: number
  ): void {
    const f = ent.fighter;
    if (!f) return;
    const shapeDef = SHAPE_REGISTRY[f.shapeId] ?? SHAPE_REGISTRY.hex_cube;
    const pal = PLAYER_PALETTES[f.playerIndex % PLAYER_PALETTES.length];
    const p = this.interpPos(ent, alpha);
    const r = this.interpRot(ent, alpha);

    // Squash & Stretch (volume-preserving)
    const sx = f.squashX > 0.05 ? f.squashX : 1;
    const sy = 1 / sx;

    // 1. Main Craft Layer
    sceneCtx.save();
    sceneCtx.translate(p.x, p.y);
    sceneCtx.rotate(r);
    sceneCtx.scale(sx, sy);

    this.traceShapePath(sceneCtx, f.shapeId, f.scaleMultiplier);

    sceneCtx.save();
    // Base fill
    sceneCtx.fillStyle = f.flashTimer > 0 ? '#FFFFFF' : pal.primary;
    sceneCtx.fill('evenodd');
    sceneCtx.clip('evenodd');

    // Pattern Overlay
    const pat = this.atlas.getPattern(sceneCtx, pal.patternId);
    if (pat && f.flashTimer <= 0) {
      sceneCtx.save();
      sceneCtx.scale(1 / PIXELS_PER_METER, 1 / PIXELS_PER_METER);
      sceneCtx.fillStyle = pat;
      sceneCtx.fillRect(-200, -200, 400, 400);
      sceneCtx.restore();
    }

    // 3-Tone Cel Highlight & Shadow
    const rad = shapeDef.boundingRadius * f.scaleMultiplier;
    sceneCtx.fillStyle = 'rgba(255, 255, 255, 0.26)';
    sceneCtx.beginPath();
    sceneCtx.arc(-rad * 0.35, -rad * 0.35, rad * 0.72, 0, Math.PI * 2);
    sceneCtx.fill();

    sceneCtx.fillStyle = 'rgba(14, 19, 26, 0.18)';
    sceneCtx.beginPath();
    sceneCtx.arc(rad * 0.38, rad * 0.38, rad * 0.78, 0, Math.PI * 2);
    sceneCtx.fill();
    sceneCtx.restore();

    // Screen-Invariant Outline
    sceneCtx.strokeStyle = '#14181F';
    sceneCtx.lineWidth = outlineW;
    sceneCtx.stroke();

    // Status rings & Polarity indicator
    const statuses = ent.chemistry.statuses;
    if (statuses.has('MAGNETIZED_NORTH') || statuses.has('MAGNETIZED_SOUTH')) {
      sceneCtx.strokeStyle = '#CBD5E1';
      sceneCtx.lineWidth = outlineW * 1.4;
      sceneCtx.stroke();
    }
    const polarity = ent.chemistry.chargeSign;
    if (polarity !== 0) {
      sceneCtx.fillStyle = polarity > 0 ? '#FF4D6D' : '#38BDF8';
      sceneCtx.beginPath();
      sceneCtx.arc(0, -rad - 0.18, 0.08, 0, Math.PI * 2);
      sceneCtx.fill();
    }

    // Reactive 8-State Face (counter-rotated slightly so eyes stay readable unless tumbling fast)
    this.expr.renderFace(sceneCtx, world, ent, timeSec, outlineW);

    sceneCtx.restore();

    // Emissive Aura for Dash, Energy Shield, or Burning/Shocked
    if (
      f.dashTimer > 0 ||
      f.shieldHp > 0 ||
      statuses.has('BURNING') ||
      statuses.has('ELECTRIFIED')
    ) {
      emissiveCtx.save();
      emissiveCtx.translate(p.x, p.y);
      if (f.shieldHp > 0) {
        emissiveCtx.strokeStyle = '#38BDF8';
        emissiveCtx.lineWidth = outlineW * 1.8;
        emissiveCtx.beginPath();
        emissiveCtx.arc(0, 0, rad + 0.18, 0, Math.PI * 2);
        emissiveCtx.stroke();
      }
      if (f.dashTimer > 0) {
        emissiveCtx.fillStyle = pal.highlight;
        emissiveCtx.globalAlpha = 0.45;
        emissiveCtx.beginPath();
        emissiveCtx.arc(0, 0, rad * 1.2, 0, Math.PI * 2);
        emissiveCtx.fill();
      }
      emissiveCtx.restore();
    }
  }

  private renderEnemy(
    sceneCtx: CanvasRenderingContext2D,
    emissiveCtx: CanvasRenderingContext2D,
    world: SimulationWorld,
    ent: EntityRecord,
    alpha: number,
    outlineW: number,
    timeSec: number
  ): void {
    const en = ent.enemy;
    if (!en) return;
    const p = this.interpPos(ent, alpha);
    const r = this.interpRot(ent, alpha);

    // Colors come from ENEMY_REGISTRY via the EntityRecord, so every archetype renders true.
    const baseColor = ent.colorPrimary;
    const eRadius = this.enemyRadius(ent);
    const eHp = ent.block ? ent.block.hp : 0;
    const eMaxHp = ent.block ? Math.max(1, ent.block.maxHp) : 1;
    const eFlash = ent.block ? ent.block.flashTimer : 0;

    sceneCtx.save();
    sceneCtx.translate(p.x, p.y);
    sceneCtx.rotate(r);

    sceneCtx.beginPath();
    if (en.archetypeId === 'leviathan_prism') {
      sceneCtx.moveTo(0, -eRadius * 1.2);
      sceneCtx.lineTo(eRadius * 1.1, 0);
      sceneCtx.lineTo(0, eRadius * 1.2);
      sceneCtx.lineTo(-eRadius * 1.1, 0);
      sceneCtx.closePath();
    } else if (en.archetypeId === 'the_architect' || en.archetypeId === 'twin_gyro_colossi') {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const px = Math.cos(a) * eRadius;
        const py = Math.sin(a) * eRadius;
        if (i === 0) sceneCtx.moveTo(px, py);
        else sceneCtx.lineTo(px, py);
      }
      sceneCtx.closePath();
    } else {
      sceneCtx.arc(0, 0, eRadius, 0, Math.PI * 2);
    }

    sceneCtx.fillStyle = eFlash > 0 ? '#FFFFFF' : baseColor;
    sceneCtx.fill();
    sceneCtx.strokeStyle = '#14181F';
    sceneCtx.lineWidth = outlineW;
    sceneCtx.stroke();

    // Glowing Cyclops Core / Telegraph Eye
    sceneCtx.fillStyle = '#0F172A';
    sceneCtx.beginPath();
    sceneCtx.arc(0, 0, eRadius * 0.42, 0, Math.PI * 2);
    sceneCtx.fill();

    const eyeColor = en.telegraphTimer > 0 ? '#FF2A55' : '#FDE047';
    sceneCtx.fillStyle = eyeColor;
    sceneCtx.beginPath();
    sceneCtx.arc(0, 0, eRadius * 0.22, 0, Math.PI * 2);
    sceneCtx.fill();

    sceneCtx.restore();

    // Emissive Telegraph or Boss Core Glow
    if (en.isBoss || en.telegraphTimer > 0) {
      emissiveCtx.save();
      emissiveCtx.translate(p.x, p.y);
      emissiveCtx.fillStyle = en.telegraphTimer > 0 ? '#FF2A55' : '#F472B6';
      emissiveCtx.globalAlpha = 0.55 + Math.sin(timeSec * 10) * 0.2;
      emissiveCtx.beginPath();
      emissiveCtx.arc(0, 0, eRadius * 0.26, 0, Math.PI * 2);
      emissiveCtx.fill();
      emissiveCtx.restore();
    }

    // Mini HP bar above enemy
    if (eHp < eMaxHp || en.isBoss) {
      const bw = en.isBoss ? 2.2 : 0.9;
      const pct = Math.max(0, eHp / eMaxHp);
      sceneCtx.save();
      sceneCtx.translate(p.x, p.y - eRadius - 0.25);
      sceneCtx.fillStyle = '#14181F';
      sceneCtx.fillRect(-bw * 0.5, -0.07, bw, 0.14);
      sceneCtx.fillStyle = '#FF4D6D';
      sceneCtx.fillRect(-bw * 0.5 + 0.02, -0.05, (bw - 0.04) * pct, 0.1);
      sceneCtx.restore();
    }

    // Check offscreen target indicator if needed (handled in DiegeticCueRenderer)
    void world;
  }

  private renderProp(
    sceneCtx: CanvasRenderingContext2D,
    emissiveCtx: CanvasRenderingContext2D,
    ent: EntityRecord,
    alpha: number,
    outlineW: number,
    timeSec: number
  ): void {
    const pr = ent.prop;
    if (!pr) return;
    const p = this.interpPos(ent, alpha);
    const r = this.interpRot(ent, alpha);

    sceneCtx.save();
    sceneCtx.translate(p.x, p.y);
    sceneCtx.rotate(r);

    if (pr.propId === 'grand_slam_piano') {
      // Grand Piano Craft Silhouette: Gloss black body, brass legs, red felt strip, 8 white keys!
      const w = pr.width ?? 1.8;
      const h = pr.height ?? 1.25;
      sceneCtx.fillStyle = '#1E2430';
      sceneCtx.strokeStyle = '#14181F';
      sceneCtx.lineWidth = outlineW;
      sceneCtx.beginPath();
      sceneCtx.roundRect(-w * 0.5, -h * 0.5, w, h * 0.72, 0.08);
      sceneCtx.fill();
      sceneCtx.stroke();

      // Red felt trim
      sceneCtx.fillStyle = '#E11D48';
      sceneCtx.fillRect(-w * 0.46, 0.02, w * 0.92, 0.08);

      // 8 keys
      const keyW = (w * 0.88) / 8;
      for (let k = 0; k < 8; k++) {
        sceneCtx.fillStyle = '#F8FAFC';
        sceneCtx.fillRect(-w * 0.44 + k * keyW, 0.1, keyW - 0.02, 0.22);
        sceneCtx.strokeRect(-w * 0.44 + k * keyW, 0.1, keyW - 0.02, 0.22);
      }
      // Brass legs
      sceneCtx.fillStyle = '#F59E0B';
      sceneCtx.fillRect(-w * 0.42, 0.32, 0.1, h * 0.5 - 0.32);
      sceneCtx.fillRect(w * 0.32, 0.32, 0.1, h * 0.5 - 0.32);
    } else if (pr.propId === 'containment_cage') {
      const w = pr.width ?? 1.85;
      const h = pr.height ?? 1.85;
      sceneCtx.strokeStyle = '#475569';
      sceneCtx.lineWidth = outlineW * 1.4;
      sceneCtx.strokeRect(-w * 0.5, -h * 0.5, w, h);
      for (let b = -0.6; b <= 0.65; b += 0.4) {
        sceneCtx.beginPath();
        sceneCtx.moveTo(b, -h * 0.5);
        sceneCtx.lineTo(b, h * 0.5);
        sceneCtx.stroke();
      }
    } else if (pr.propId === 'singularity_core') {
      sceneCtx.fillStyle = '#0B0D14';
      sceneCtx.beginPath();
      sceneCtx.arc(0, 0, pr.radius ?? 0.35, 0, Math.PI * 2);
      sceneCtx.fill();
      emissiveCtx.save();
      emissiveCtx.translate(p.x, p.y);
      emissiveCtx.strokeStyle = '#C084FC';
      emissiveCtx.lineWidth = outlineW * 1.8;
      emissiveCtx.beginPath();
      emissiveCtx.arc(0, 0, (pr.radius ?? 0.35) * (1.5 + Math.sin(timeSec * 12) * 0.2), 0, Math.PI * 2);
      emissiveCtx.stroke();
      emissiveCtx.restore();
    } else if (pr.propId === 'gravity_crown') {
      sceneCtx.fillStyle = '#FACC15';
      sceneCtx.strokeStyle = '#14181F';
      sceneCtx.lineWidth = outlineW;
      sceneCtx.beginPath();
      sceneCtx.moveTo(-0.35, 0.22);
      sceneCtx.lineTo(-0.38, -0.22);
      sceneCtx.lineTo(-0.15, 0.0);
      sceneCtx.lineTo(0, -0.32);
      sceneCtx.lineTo(0.15, 0.0);
      sceneCtx.lineTo(0.38, -0.22);
      sceneCtx.lineTo(0.35, 0.22);
      sceneCtx.closePath();
      sceneCtx.fill();
      sceneCtx.stroke();

      emissiveCtx.save();
      emissiveCtx.translate(p.x, p.y);
      emissiveCtx.fillStyle = 'rgba(250, 204, 21, 0.45)';
      emissiveCtx.beginPath();
      emissiveCtx.arc(0, 0, 0.45, 0, Math.PI * 2);
      emissiveCtx.fill();
      emissiveCtx.restore();
    } else {
      const color =
        pr.propId === 'green_orb'
          ? '#22C55E'
          : pr.propId === 'spider_mine'
            ? '#EF4444'
            : pr.propId === 'granite_boulder'
              ? '#78716C'
              : '#F97316';
      sceneCtx.fillStyle = color;
      sceneCtx.strokeStyle = '#14181F';
      sceneCtx.lineWidth = outlineW;
      sceneCtx.beginPath();
      if (pr.width && pr.height) {
        sceneCtx.roundRect(-pr.width * 0.5, -pr.height * 0.5, pr.width, pr.height, 0.06);
      } else {
        sceneCtx.arc(0, 0, pr.radius ?? 0.35, 0, Math.PI * 2);
      }
      sceneCtx.fill();
      sceneCtx.stroke();

      // Specular glint on Green Orb
      if (pr.propId === 'green_orb') {
        sceneCtx.fillStyle = 'rgba(255, 255, 255, 0.7)';
        sceneCtx.beginPath();
        sceneCtx.arc(-0.12, -0.12, 0.1, 0, Math.PI * 2);
        sceneCtx.fill();
      }
    }

    sceneCtx.restore();
  }

  private renderPickup(
    sceneCtx: CanvasRenderingContext2D,
    emissiveCtx: CanvasRenderingContext2D,
    ent: EntityRecord,
    alpha: number,
    outlineW: number,
    timeSec: number
  ): void {
    const pk = ent.pickup;
    if (!pk) return;
    const p = this.interpPos(ent, alpha);
    const bob = Math.sin(timeSec * 4 + ent.id) * 0.06;

    sceneCtx.save();
    sceneCtx.translate(p.x, p.y + bob);
    sceneCtx.fillStyle = '#E2E8F0';
    sceneCtx.strokeStyle = '#14181F';
    sceneCtx.lineWidth = outlineW;
    sceneCtx.beginPath();
    sceneCtx.roundRect(-0.32, -0.32, 0.64, 0.64, 0.12);
    sceneCtx.fill();
    sceneCtx.stroke();

    sceneCtx.fillStyle = pk.pickupId === 'med_gel' ? '#22C55E' : pk.pickupId === 'shield_cell' ? '#38BDF8' : '#F59E0B';
    sceneCtx.fillRect(-0.18, -0.06, 0.36, 0.12);
    sceneCtx.fillRect(-0.06, -0.18, 0.12, 0.36);
    sceneCtx.restore();

    emissiveCtx.save();
    emissiveCtx.translate(p.x, p.y + bob);
    emissiveCtx.fillStyle = 'rgba(120, 230, 255, 0.3)';
    emissiveCtx.beginPath();
    emissiveCtx.arc(0, 0, 0.48, 0, Math.PI * 2);
    emissiveCtx.fill();
    emissiveCtx.restore();
  }

  private renderJoints(
    sceneCtx: CanvasRenderingContext2D,
    emissiveCtx: CanvasRenderingContext2D,
    world: SimulationWorld,
    outlineW: number,
    timeSec: number
  ): void {
    for (const j of world.entities.joints.values()) {
      const a = world.entities.entities.get(j.entityA);
      const b = world.entities.entities.get(j.entityB);
      if (!a || !b) continue;
      const pa = a.body.translation();
      const pb = b.body.translation();

      const stressRatio = j.breakForce > 0 ? Math.min(1, j.stressRatio / (j.restLength * 0.4 + 0.1)) : 0;
      const color =
        j.jointType === 'tether'
          ? '#38BDF8'
          : j.jointType === 'polymer_weld'
            ? '#FACC15'
            : stressRatio > 0.65 && Math.sin(timeSec * 20) > 0
              ? '#FF4D6D'
              : j.jointType === 'rope'
                ? '#B45309'
                : '#64748B';

      sceneCtx.save();
      sceneCtx.strokeStyle = '#14181F';
      sceneCtx.lineWidth = outlineW * 2.2;
      sceneCtx.lineCap = 'round';
      sceneCtx.beginPath();
      sceneCtx.moveTo(pa.x, pa.y);
      sceneCtx.lineTo(pb.x, pb.y);
      sceneCtx.stroke();

      sceneCtx.strokeStyle = color;
      sceneCtx.lineWidth = outlineW * 1.1;
      sceneCtx.stroke();
      sceneCtx.restore();

      if (j.jointType === 'tether' || j.jointType === 'polymer_weld') {
        emissiveCtx.save();
        emissiveCtx.strokeStyle = color;
        emissiveCtx.lineWidth = outlineW * 1.2;
        emissiveCtx.beginPath();
        emissiveCtx.moveTo(pa.x, pa.y);
        emissiveCtx.lineTo(pb.x, pb.y);
        emissiveCtx.stroke();
        emissiveCtx.restore();
      }
    }
  }

  private renderSlimeLattices(
    sceneCtx: CanvasRenderingContext2D,
    world: SimulationWorld,
    outlineW: number
  ): void {
    for (const lattice of world.entities.softBodies.values()) {
      const nodes = lattice.nodeIds
        .map((id) => world.entities.entities.get(id))
        .filter((e): e is EntityRecord => e !== undefined);
      if (nodes.length < 4) continue;
      const p0 = nodes[0].body.translation();
      const p1 = nodes[1].body.translation();
      const p2 = nodes[2].body.translation();
      const p3 = nodes[3].body.translation();

      sceneCtx.save();
      sceneCtx.fillStyle = lattice.color ?? 'rgba(52, 211, 153, 0.85)';
      sceneCtx.strokeStyle = '#14181F';
      sceneCtx.lineWidth = outlineW;
      sceneCtx.beginPath();
      // Perimeter order: 0 (TL) -> 1 (TR) -> 3 (BR) -> 2 (BL)
      sceneCtx.moveTo(p0.x, p0.y);
      sceneCtx.lineTo(p1.x, p1.y);
      sceneCtx.lineTo(p3.x, p3.y);
      sceneCtx.lineTo(p2.x, p2.y);
      sceneCtx.closePath();
      sceneCtx.fill();
      sceneCtx.stroke();
      sceneCtx.restore();
    }
  }

  private renderFluids(
    sceneCtx: CanvasRenderingContext2D,
    emissiveCtx: CanvasRenderingContext2D,
    world: SimulationWorld,
    outlineW: number,
    timeSec: number
  ): void {
    for (const fl of world.entities.fluidVolumes.values()) {
      if (fl.height <= 0.05) continue;
      const left = fl.x - fl.width * 0.5;
      const bottom = fl.y + fl.height * 0.5;
      const top = fl.surfaceY;

      const fill =
        fl.fluidType === 'magma'
          ? 'rgba(255, 92, 26, 0.78)'
          : fl.fluidType === 'slime'
            ? 'rgba(52, 211, 153, 0.65)'
            : 'rgba(56, 189, 248, 0.52)';


      sceneCtx.save();
      sceneCtx.fillStyle = fill;
      sceneCtx.beginPath();
      sceneCtx.moveTo(left, bottom);
      const count = fl.waveHeights.length;
      for (let i = 0; i < count; i++) {
        const wx = left + (i / (count - 1)) * fl.width;
        const wy = top + fl.waveHeights[i] + Math.sin(timeSec * 3 + i * 0.45) * 0.03;
        sceneCtx.lineTo(wx, wy);
      }
      sceneCtx.lineTo(left + fl.width, bottom);
      sceneCtx.closePath();
      sceneCtx.fill();

      // Surface foam highlight
      sceneCtx.strokeStyle = fl.fluidType === 'magma' ? '#FDE047' : 'rgba(255, 255, 255, 0.75)';
      sceneCtx.lineWidth = outlineW * 1.1;
      sceneCtx.beginPath();
      for (let i = 0; i < count; i++) {
        const wx = left + (i / (count - 1)) * fl.width;
        const wy = top + fl.waveHeights[i] + Math.sin(timeSec * 3 + i * 0.45) * 0.03;
        if (i === 0) sceneCtx.moveTo(wx, wy);
        else sceneCtx.lineTo(wx, wy);
      }
      sceneCtx.stroke();
      sceneCtx.restore();

      if (fl.fluidType === 'magma') {
        emissiveCtx.save();
        emissiveCtx.fillStyle = 'rgba(255, 92, 26, 0.45)';
        emissiveCtx.fillRect(left, top, fl.width, Math.max(0, bottom - top));
        emissiveCtx.restore();
      }
    }
  }

  private renderPortalsAndPedestals(
    sceneCtx: CanvasRenderingContext2D,
    emissiveCtx: CanvasRenderingContext2D,
    world: SimulationWorld,
    outlineW: number,
    timeSec: number
  ): void {
    for (const pair of world.entities.portals.values()) {
      const endpoints: Array<{ ep: PortalEndpoint; col: string }> = [
        { ep: pair.portalA, col: '#22D3EE' },
        { ep: pair.portalB, col: '#FB923C' }
      ];
      for (const { ep, col } of endpoints) {
        const drawPortal = (ctx: CanvasRenderingContext2D, isEmissive: boolean): void => {
          ctx.save();
          ctx.translate(ep.x, ep.y);
          ctx.rotate(Math.atan2(ep.normalY, ep.normalX));
          ctx.strokeStyle = col;
          ctx.fillStyle = isEmissive ? col : 'rgba(15, 23, 42, 0.8)';
          ctx.globalAlpha = ep.active ? 1 : 0.4;
          ctx.lineWidth = outlineW * 1.6;
          ctx.beginPath();
          ctx.ellipse(0, 0, 0.18, 0.62, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        };
        drawPortal(sceneCtx, false);
        drawPortal(emissiveCtx, true);
      }
    }

    for (const ped of world.pedestals) {
      sceneCtx.save();
      sceneCtx.translate(ped.x, ped.y);
      sceneCtx.fillStyle = '#475569';
      sceneCtx.strokeStyle = '#14181F';
      sceneCtx.lineWidth = outlineW;
      sceneCtx.fillRect(-0.4, 0.15, 0.8, 0.2);
      sceneCtx.strokeRect(-0.4, 0.15, 0.8, 0.2);

      if (ped.cooldownTimer <= 0) {
        const bob = Math.sin(timeSec * 3.5 + ped.x) * 0.06;
        sceneCtx.fillStyle = '#FACC15';
        sceneCtx.beginPath();
        sceneCtx.roundRect(-0.26, -0.22 + bob, 0.52, 0.24, 0.06);
        sceneCtx.fill();
        sceneCtx.stroke();
      }
      sceneCtx.restore();
    }
  }
}
