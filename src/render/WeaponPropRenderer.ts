import { PIXELS_PER_METER, type SimulationWorld } from '../core/SimulationWorld';
import { WEAPON_REGISTRY } from '../registries/WeaponRegistry';

export class WeaponPropRenderer {
  public render(
    sceneCtx: CanvasRenderingContext2D,
    emissiveCtx: CanvasRenderingContext2D,
    world: SimulationWorld,
    alpha: number,
    cameraZoom: number,
    timeSec: number
  ): void {
    const outlineW = 2.0 / (PIXELS_PER_METER * cameraZoom);

    // 1. Projectiles
    for (const ent of world.entities.entities.values()) {
      const proj = ent.projectile;
      if (!proj) continue;
      const p = ent.body.translation();
      const px = ent.transform.prevX + (p.x - ent.transform.prevX) * alpha;
      const py = ent.transform.prevY + (p.y - ent.transform.prevY) * alpha;
      const vel = ent.body.linvel();
      const ang = Math.atan2(vel.y, vel.x);

      const drawProj = (ctx: CanvasRenderingContext2D, isEmissive: boolean): void => {
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(ang);

        const pid = proj.projectileId;
        if (pid === 'sonic_wave' || pid === 'saw_disc') {
          ctx.strokeStyle = proj.color;
          ctx.lineWidth = outlineW * 2.0;
          ctx.beginPath();
          if (pid === 'saw_disc') {
            ctx.arc(0, 0, Math.max(0.12, proj.radius), 0, Math.PI * 2);
          } else {
            ctx.arc(-0.2, 0, 0.55, -0.75, 0.75);
          }
          ctx.stroke();
        } else if (
          pid === 'polymer_blob' ||
          pid === 'gel_lob' ||
          pid === 'frost_plume' ||
          pid === 'portal_bolt' ||
          pid === 'polarity_dart'
        ) {
          ctx.fillStyle = proj.color;
          ctx.beginPath();
          ctx.arc(0, 0, Math.max(0.06, proj.radius), 0, Math.PI * 2);
          ctx.fill();
          if (!isEmissive) {
            ctx.strokeStyle = '#14181F';
            ctx.lineWidth = outlineW;
            ctx.stroke();
          }
        } else {
          // Elongated bolt / rocket / spear
          ctx.fillStyle = proj.color;
          ctx.beginPath();
          ctx.roundRect(-0.26, -0.07, 0.52, 0.14, 0.05);
          ctx.fill();
          if (!isEmissive) {
            ctx.strokeStyle = '#14181F';
            ctx.lineWidth = outlineW * 0.9;
            ctx.stroke();
          }
        }
        ctx.restore();
      };

      drawProj(sceneCtx, false);
      drawProj(emissiveCtx, true);
    }

    // 2. Held Weapons on Fighters
    for (const ent of world.entities.entities.values()) {
      const f = ent.fighter;
      if (!f || !f.alive) continue;
      const p = ent.body.translation();
      const px = ent.transform.prevX + (p.x - ent.transform.prevX) * alpha;
      const py = ent.transform.prevY + (p.y - ent.transform.prevY) * alpha;

      const aimAng = Math.atan2(f.aimY, f.aimX);
      const slot = f.weapons[f.activeWeaponIndex];
      const activeWeaponId = slot ? slot.weaponId : 'p9_pistol';
      const weaponDef = WEAPON_REGISTRY[activeWeaponId] ?? WEAPON_REGISTRY.p9_pistol;
      const recoilOff = -(slot ? slot.recoilOffset : 0) * 0.16;

      // Rail Sniper continuous red laser sight raycast
      if (activeWeaponId === 'l40_rail_sniper') {
        const hit = world.physicsWorld.castRay(
          new world.rapier.Ray(
            { x: px + f.aimX * 0.75, y: py + f.aimY * 0.75 },
            { x: f.aimX, y: f.aimY }
          ),
          22.0,
          true
        );
        const dist = hit ? hit.timeOfImpact : 22.0;
        emissiveCtx.save();
        emissiveCtx.strokeStyle = 'rgba(255, 42, 85, 0.7)';
        emissiveCtx.lineWidth = outlineW * 0.75;
        emissiveCtx.beginPath();
        emissiveCtx.moveTo(px + f.aimX * 0.75, py + f.aimY * 0.75);
        emissiveCtx.lineTo(px + f.aimX * (0.75 + dist), py + f.aimY * (0.75 + dist));
        emissiveCtx.stroke();
        emissiveCtx.restore();
      }

      sceneCtx.save();
      sceneCtx.translate(px, py);
      sceneCtx.rotate(aimAng);
      sceneCtx.translate(0.58 + recoilOff, 0.05);
      if (Math.cos(aimAng) < 0) {
        sceneCtx.scale(1, -1);
      }

      // Draw distinct silhouette by weapon category
      this.drawWeaponSilhouette(
        sceneCtx,
        emissiveCtx,
        activeWeaponId,
        weaponDef.category,
        slot ? slot.staffNextPropId : '',
        outlineW,
        timeSec
      );
      sceneCtx.restore();
    }
  }

  private drawWeaponSilhouette(
    sceneCtx: CanvasRenderingContext2D,
    emissiveCtx: CanvasRenderingContext2D,
    weaponId: string,
    category: string,
    staffProp: string,
    outlineW: number,
    timeSec: number
  ): void {
    sceneCtx.strokeStyle = '#14181F';
    sceneCtx.lineWidth = outlineW * 0.9;

    if (weaponId === 'flux_katana') {
      sceneCtx.fillStyle = '#E2E8F0';
      sceneCtx.beginPath();
      sceneCtx.moveTo(0, -0.06);
      sceneCtx.lineTo(1.15, -0.04);
      sceneCtx.lineTo(1.25, 0.02);
      sceneCtx.lineTo(0, 0.04);
      sceneCtx.closePath();
      sceneCtx.fill();
      sceneCtx.stroke();
      // Hilt
      sceneCtx.fillStyle = '#0EA5E9';
      sceneCtx.fillRect(-0.14, -0.08, 0.16, 0.16);
      sceneCtx.strokeRect(-0.14, -0.08, 0.16, 0.16);
    } else if (weaponId === 'gravity_hammer') {
      sceneCtx.fillStyle = '#64748B';
      sceneCtx.fillRect(-0.1, -0.04, 0.72, 0.08);
      sceneCtx.strokeRect(-0.1, -0.04, 0.72, 0.08);
      sceneCtx.fillStyle = '#38BDF8';
      sceneCtx.fillRect(0.55, -0.26, 0.34, 0.52);
      sceneCtx.strokeRect(0.55, -0.26, 0.34, 0.52);
    } else if (weaponId === 'matter_staff') {
      sceneCtx.fillStyle = '#78350F';
      sceneCtx.fillRect(-0.12, -0.04, 0.85, 0.08);
      sceneCtx.strokeRect(-0.12, -0.04, 0.85, 0.08);
      // Floating crystal preview color based on queued prop!
      const previewCol =
        staffProp === 'grand_slam_piano'
          ? '#1E293B'
          : staffProp === 'green_orb'
            ? '#22C55E'
            : staffProp === 'containment_cage'
              ? '#94A3B8'
              : '#D97706';
      const bob = Math.sin(timeSec * 6) * 0.04;
      sceneCtx.fillStyle = previewCol;
      sceneCtx.beginPath();
      sceneCtx.roundRect(0.76, -0.14 + bob, 0.28, 0.28, 0.04);
      sceneCtx.fill();
      sceneCtx.stroke();
      void emissiveCtx;
    } else {
      // Standard & Heavy Firearms / Launchers / Tools
      const len =
        category === 'ballistic'
          ? weaponId === 'l40_rail_sniper'
            ? 0.92
            : weaponId === 'p9_pistol'
              ? 0.36
              : 0.62
          : 0.56;
      const thickness = weaponId === 'b88_bazooka' || weaponId === 'sonic_boombox' ? 0.22 : 0.13;
      sceneCtx.fillStyle =
        weaponId === 'portal_gun'
          ? '#F8FAFC'
          : weaponId === 'tesla_arc_thrower' || weaponId === 't1_laser_rifle'
            ? '#0EA5E9'
            : weaponId === 'pyro_flamethrower'
              ? '#EA580C'
              : weaponId === 'cryo_freeze_ray'
                ? '#7DD3FC'
                : '#475569';
      sceneCtx.beginPath();
      sceneCtx.roundRect(-0.08, -thickness * 0.5, len, thickness, 0.04);
      sceneCtx.fill();
      sceneCtx.stroke();

      // Grip
      sceneCtx.fillStyle = '#1E293B';
      sceneCtx.fillRect(-0.04, thickness * 0.4, 0.12, 0.16);
      sceneCtx.strokeRect(-0.04, thickness * 0.4, 0.12, 0.16);
    }
  }
}
