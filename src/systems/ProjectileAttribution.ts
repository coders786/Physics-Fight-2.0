/**
 * Projectile → weapon attribution (pure data module).
 *
 * Split out of `WeaponSystem` so the HUD `LAST HIT` labelling can be unit-tested
 * in plain Node without booting Phaser. `WeaponSystem` re-exports everything
 * from here, so existing import sites are unaffected.
 *
 * The label is derived from the weapon catalog rather than hand-written, so the
 * HUD always spells a weapon exactly the way the ARSENAL shop does. The previous
 * inline map had drifted from the catalog (`NEON HECKSAW` vs
 * `NEON HECKSAW LAUNCHER`, `MK-14 SMART CARBINE` vs
 * `MK-14 TRACKER SMART-CARBINE`, `GAU-8 VULCAN GATLING` vs
 * `GAU-8 VULCAN ROTARY GATLING`, `MURAMASA GUNBLADE` vs
 * `MURAMASA GUNBLADE REVOLVER`) — exactly the class of drift that produces a
 * `HACKSAW` / `HECKSAW` inconsistency between screens.
 */
import { WEAPONS } from '../data/catalog';
import { WeaponId } from '../types';

/** Every projectile flavour the weapon system can spawn. */
export type ProjectileKind =
  | 'pellet'
  | 'laser'
  | 'portal_shot'
  | 'shuriken'
  | 'banana_lob'
  | 'harpoon'
  | 'ice_bolt'
  | 'magnet_orb'
  | 'buzzsaw'
  | 'rocket'
  | 'fireball'
  | 'mortar_shell'
  | 'gale_glaive'
  | 'cryo_grenade'
  | 'shock_orb'
  | 'solar_meteor'
  | 'jet_piano'
  | 'micro_missile'
  | 'smart_dart'
  | 'vulcan_slug'
  | 'katana_wave'
  | 'razor_card'
  | 'astral_bolt';

/**
 * Which weapon each projectile kind belongs to.
 *
 * Deliberately partial: kinds that are themselves weapons rather than a
 * weapon's shot (rockets, bananas, harpoons, pianos, meteors …) are resolved
 * from their own spawn-time metadata elsewhere, and must not be forced through
 * this table.
 */
export const PROJECTILE_SOURCE_WEAPON: Partial<Record<ProjectileKind, WeaponId>> = {
  pellet: 'shotgun',
  laser: 'laser',
  portal_shot: 'portal',
  shuriken: 'shuriken',
  ice_bolt: 'ice_ray',
  magnet_orb: 'magnet',
  buzzsaw: 'buzzsaw',
  fireball: 'flamethrower',
  gale_glaive: 'boomerang_blade',
  shock_orb: 'shock_cannon',
  smart_dart: 'smart_rifle',
  vulcan_slug: 'minigun',
  katana_wave: 'katana_gun',
  razor_card: 'cards',
  astral_bolt: 'mage_staff',
};

/** Fallback label when a projectile kind has no catalogued source weapon. */
export const UNATTRIBUTED_PROJECTILE_LABEL = 'PROJECTILE';

export interface ProjectileAttribution {
  /** Full catalog weapon name, e.g. `MK-14 TRACKER SMART-CARBINE`. */
  label: string;
  /** HUD icon texture key. */
  iconKey: string;
  /** The resolved catalog id, when there is one. */
  weaponId: WeaponId | undefined;
}

/** Resolve the HUD label + icon for a projectile impact. */
export function resolveProjectileAttribution(
  kind: ProjectileKind
): ProjectileAttribution {
  const id = PROJECTILE_SOURCE_WEAPON[kind];
  const spec = id ? WEAPONS[id] : undefined;
  return {
    label: spec?.name ?? UNATTRIBUTED_PROJECTILE_LABEL,
    iconKey: id ? `weapon_${id}` : 'ui_ico_shoot',
    weaponId: spec ? id : undefined,
  };
}

/** The full projectile→weapon attribution table, for verification. */
export function getProjectileAttributionTable(): Readonly<
  Partial<Record<ProjectileKind, WeaponId>>
> {
  return PROJECTILE_SOURCE_WEAPON;
}

/** Every projectile kind declared above, for exhaustive checks. */
export const ALL_PROJECTILE_KINDS: readonly ProjectileKind[] = [
  'pellet',
  'laser',
  'portal_shot',
  'shuriken',
  'banana_lob',
  'harpoon',
  'ice_bolt',
  'magnet_orb',
  'buzzsaw',
  'rocket',
  'fireball',
  'mortar_shell',
  'gale_glaive',
  'cryo_grenade',
  'shock_orb',
  'solar_meteor',
  'jet_piano',
  'micro_missile',
  'smart_dart',
  'vulcan_slug',
  'katana_wave',
  'razor_card',
  'astral_bolt',
];
