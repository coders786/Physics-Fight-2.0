import { describe, expect, it } from 'vitest';
import { WEAPONS } from '../src/data/catalog';
import {
  ALL_PROJECTILE_KINDS,
  getProjectileAttributionTable,
  PROJECTILE_SOURCE_WEAPON,
  resolveProjectileAttribution,
  UNATTRIBUTED_PROJECTILE_LABEL,
} from '../src/systems/ProjectileAttribution';

describe('projectile damage attribution', () => {
  it('labels every mapped kind with the exact catalog weapon name', () => {
    for (const [kind, weaponId] of Object.entries(PROJECTILE_SOURCE_WEAPON)) {
      const { label, weaponId: resolved } = resolveProjectileAttribution(
        kind as keyof typeof PROJECTILE_SOURCE_WEAPON
      );
      expect(label, kind).toBe(WEAPONS[weaponId]!.name);
      expect(resolved, kind).toBe(weaponId);
      // Never a hand-written short form, never an ellipsis.
      expect(label, kind).not.toContain('…');
      expect(label, kind).not.toContain('...');
    }
  });

  it('uses a matching HUD icon key per weapon', () => {
    for (const [kind, weaponId] of Object.entries(PROJECTILE_SOURCE_WEAPON)) {
      expect(
        resolveProjectileAttribution(kind as keyof typeof PROJECTILE_SOURCE_WEAPON).iconKey
      ).toBe(`weapon_${weaponId}`);
    }
  });

  it('resolves the specific drift named in the bug report', () => {
    expect(resolveProjectileAttribution('buzzsaw').label).toBe('NEON HECKSAW LAUNCHER');
    expect(resolveProjectileAttribution('smart_dart').label).toBe(
      'MK-14 TRACKER SMART-CARBINE'
    );
    expect(resolveProjectileAttribution('vulcan_slug').label).toBe(
      'GAU-8 VULCAN ROTARY GATLING'
    );
    expect(resolveProjectileAttribution('katana_wave').label).toBe(
      'MURAMASA GUNBLADE REVOLVER'
    );
  });

  it('never attributes a mapped kind to the generic fallback', () => {
    for (const kind of Object.keys(PROJECTILE_SOURCE_WEAPON)) {
      expect(
        resolveProjectileAttribution(kind as keyof typeof PROJECTILE_SOURCE_WEAPON).label
      ).not.toBe(UNATTRIBUTED_PROJECTILE_LABEL);
    }
  });

  it('falls back safely for kinds that are weapons in their own right', () => {
    // Rockets, bananas, harpoons, pianos and meteors are resolved from their own
    // spawn-time metadata, so they must not be forced through this table.
    for (const kind of ['banana_lob', 'harpoon', 'jet_piano', 'solar_meteor'] as const) {
      const r = resolveProjectileAttribution(kind);
      expect(r.label).toBe(UNATTRIBUTED_PROJECTILE_LABEL);
      expect(r.iconKey).toBe('ui_ico_shoot');
      expect(r.weaponId).toBeUndefined();
    }
  });

  it('only ever references real catalog weapon ids', () => {
    for (const [kind, id] of Object.entries(PROJECTILE_SOURCE_WEAPON)) {
      expect(WEAPONS[id], `${kind} → ${id}`).toBeDefined();
      expect(WEAPONS[id]!.name.length, kind).toBeGreaterThan(0);
    }
  });

  it('maps no two kinds onto the same weapon id (no ambiguous attribution)', () => {
    const ids = Object.values(PROJECTILE_SOURCE_WEAPON);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('exposes a stable, complete kind list', () => {
    expect(ALL_PROJECTILE_KINDS.length).toBe(23);
    expect(new Set(ALL_PROJECTILE_KINDS).size).toBe(ALL_PROJECTILE_KINDS.length);
    // Every mapped kind must be a declared kind.
    for (const kind of Object.keys(PROJECTILE_SOURCE_WEAPON)) {
      expect(ALL_PROJECTILE_KINDS).toContain(kind);
    }
  });

  it('returns a frozen-by-convention table snapshot without exposing mutation', () => {
    const table = getProjectileAttributionTable();
    expect(Object.keys(table).length).toBe(Object.keys(PROJECTILE_SOURCE_WEAPON).length);
    expect(table.pellet).toBe('shotgun');
  });
});
