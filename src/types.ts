export type ShapeId =
  | 'square'
  | 'anvil'
  | 'pentagon'
  | 'octagon'
  | 'cross'
  | 'triangle'
  | 'crescent'
  | 'diamond'
  | 'lightning'
  | 'shuriken_body'
  | 'circle'
  | 'slime'
  | 'capsule'
  | 'donut'
  | 'ghost'
  | 'hexagon'
  | 'cog'
  | 'heart'
  | 'crystal'
  | 'star';

export type FighterClass = 'heavy' | 'speed' | 'bounce' | 'tech';

export type SkinPatternId =
  | 'solid'
  | 'tiger_stripes'
  | 'cyber_circuit'
  | 'checker_racer'
  | 'hazard_stripes'
  | 'halftone_comic'
  | 'camo_tactical'
  | 'donut_sprinkles'
  | 'scales_dragon'
  | 'frost_crystal'
  | 'sakura_bloom'
  | 'lava_magma'
  | 'gold_chrome'
  | 'galaxy_nebula'
  | 'void_glitch'
  | 'skeleton_rib'
  | 'damascus_steel'
  | 'kintsugi_porcelain'
  | 'stained_cathedral'
  | 'mecha_gundam'
  | 'iridescent_pearl'
  | 'celestial_runes';

export interface SkinSpec {
  id: SkinPatternId;
  name: string;
  tier: 'core' | 'rare' | 'mythic';
  tagline: string;
  cost: number;
}

export type EyeStyleId =
  | 'anime'
  | 'western'
  | 'eastern'
  | 'southern'
  | 'starry'
  | 'cyber'
  | 'googly'
  | 'demon'
  | 'pixel_shades'
  | 'heart_idol'
  | 'laser_cyclops'
  | 'sleepy_zen'
  | 'sharingan_tomoe'
  | 'mecha_hud'
  | 'celestial_eclipse'
  | 'emerald_serpent';

export type HandStyleId =
  | 'toon_glove'
  | 'anime_wrap'
  | 'mech_fist'
  | 'golden_palm'
  | 'shadow_claw'
  | 'crab_pincer'
  | 'cryo_mitt'
  | 'magma_fist'
  | 'damascus_gauntlet'
  | 'jade_talon'
  | 'plasma_knuckle'
  | 'runic_hand';

export type HatArtStyle = 'realistic' | 'stylized' | 'vector' | 'pixel256';

export type HatId =
  | 'none'
  | 'headband'
  | 'straw_hat'
  | 'chef_toque'
  | 'leather_aviator'
  | 'beret_tactical'
  | 'pixel_knight'
  | 'vector_visor'
  | 'cowboy_stetson'
  | 'viking'
  | 'jester_cap'
  | 'samurai_kabuto'
  | 'wizard_hat'
  | 'cyber_headphones'
  | 'astronaut_helm'
  | 'propeller_beanie'
  | 'steampunk_tophat'
  | 'pixel_arcade_king'
  | 'oni_mask'
  | 'kitsune_mask'
  | 'plague_alchemist'
  | 'mecha_v_crest'
  | 'crown'
  | 'halo'
  | 'valkyrie_wings'
  | 'inferno_crown'
  | 'holo_cyber_halo'
  | 'glacial_diadem'
  | 'astral_orrery'
  | 'pixel_glitch_god';

export type WeaponId =
  | 'staff'
  | 'piano'
  | 'shotgun'
  | 'portal'
  | 'gauntlet'
  | 'laser'
  | 'banana'
  | 'blackhole'
  | 'shuriken'
  | 'hammer'
  | 'grapple'
  | 'magnet'
  | 'ice_ray'
  | 'tesla'
  | 'buzzsaw'
  | 'rocket'
  | 'flamethrower'
  | 'drill'
  | 'gravity_bomb'
  | 'boomerang_blade'
  | 'cryo_bomb'
  | 'shock_cannon'
  | 'spring_boxing'
  | 'meteor_staff'
  | 'homing_pod'
  | 'smart_rifle'
  | 'minigun'
  | 'katana_gun'
  | 'sword'
  | 'boxing'
  | 'aegis_shield'
  | 'axe'
  | 'pistol'
  | 'cards'
  | 'lollipop'
  | 'saber'
  | 'katana'
  | 'mage_staff';

export type ArenaId =
  | 'flat_dojo'
  | 'lava_pit'
  | 'ocean_boat'
  | 'glass_bridge'
  | 'ricochet_cage'
  | 'box_warehouse'
  | 'sky_shrine'
  | 'boss_citadel'
  | 'enclosed_sky'
  | 'floating_isles'
  | 'clockwork_spire'
  | 'ancient_ruins'
  | 'moon_bay'
  | 'solar_flare'
  | 'void_station'
  | 'earth_core'
  | 'frost_peak'
  | 'highway';

export type PhysicsEventId =
  | 'low_gravity'
  | 'piano_rain'
  | 'bouncy_world'
  | 'giant_overdrive'
  | 'wind_storm'
  | 'crate_frenzy';

export type GameMode = 'duel_1v1' | 'ffa_brawl' | 'boss_raid';

export type EyeExpression =
  | 'idle'
  | 'fierce'
  | 'hurt'
  | 'dizzy'
  | 'shield'
  | 'happy'
  | 'wink';

export interface ShapeSpec {
  id: ShapeId;
  name: string;
  archetypeClass: FighterClass;
  passiveName: string;
  tagline: string;
  cost: number;
  maxHp: number;
  maxStamina: number;
  speed: number;
  jumpForce: number;
  mass: number;
  bounce: number;
  manaBonus: number;
  radius: number;
}

export interface EyeSpec {
  id: EyeStyleId;
  name: string;
  regionLabel: string;
  cost: number;
}

export interface HandSpec {
  id: HandStyleId;
  name: string;
  cost: number;
  fillColor: number;
  trimColor: number;
}

export interface HatSpec {
  id: HatId;
  name: string;
  tier: 'core' | 'rare' | 'mythic';
  artStyle: HatArtStyle;
  animated: boolean;
  tagline: string;
  cost: number;
  vfxHex?: number;
}

export type AuraId =
  | 'none'
  | 'ember_flame'
  | 'frost_snow'
  | 'volt_sparks'
  | 'sakura_petals'
  | 'shadow_void'
  | 'starlight_idol'
  | 'cyber_matrix'
  | 'crimson_oni'
  | 'emerald_alchemy'
  | 'astral_runes'
  | 'prismatic_glitch'
  | 'ki_supernova'
  | 'seraph_wings'
  | 'phantom_blades'
  | 'black_hole';

export interface AuraSpec {
  id: AuraId;
  name: string;
  tier: 'core' | 'rare' | 'mythic';
  tagline: string;
  cost: number;
  colorHex: number;
  dashHex: number;
  koHex: number;
  motion: 'none' | 'rise' | 'orbit' | 'spark' | 'petal';
}

export interface ColorSwatch {
  id: string;
  name: string;
  hex: number;
  css: string;
}

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  barLabel: string; // e.g. 'MANA', 'BATTERY', 'REFILL', 'AMMO', 'ENERGY'
  barType: 'ammo' | 'battery' | 'refill';
  maxCharge: number;
  costPerUse: number;
  rechargePerSec: number; // >0 for battery/mana/refill weapons
  cooldownMs: number;
  reloadDelayMs?: number; // Pause before charge/ammo begins refilling after a shot
  damage: number;
  knockback: number;
  recoil: number;
  shieldDamageMult?: number;
  color: number;
  description: string;
}

export interface FighterLoadout {
  shape: ShapeId;
  colorHex: number;
  accentColorHex?: number;
  skin?: SkinPatternId;
  aura?: AuraId;
  eyeStyle: EyeStyleId;
  handStyle: HandStyleId;
  hat: HatId;
}

export interface RivalChampionSpec {
  id: string;
  name: string;
  title: string;
  loadout: FighterLoadout;
}

export interface PlayerInputState {
  moveX: number; // -1..1
  moveY: number; // -1..1
  aimX: number;
  aimY: number;
  aimClutch?: boolean; // Hold LShift/C/Alt (P1) or RShift/Num0 (P2) for pure 360° reticle steering
  aimPitchRate?: number; // -1 (elevate barrel skyward) .. +1 (depress barrel downward)
  directAim?: boolean; // True when analog stick / twin-stick supplies exact 360° vector
  turretSnap?: boolean; // True when 1P Arrow-Key Turret or 8-way chord snaps fast to compass angle
  jumpPressed: boolean; // Ground / wall / water jump OR dedicated air-jump key
  jumpHeld?: boolean; // True while jump key remains held (enables crisp variable short-hops!)
  airJumpAllowed?: boolean; // False when single W/Up tap in mid-air is used purely for aiming upward
  crouchShield: boolean;
  explicitShield?: boolean;
  shieldPressed?: boolean;
  attackPressed: boolean;
  attackHeld: boolean;
  dashPressed: boolean;
  throwPressed: boolean;
}

export interface MatchConfig {
  mode: GameMode;
  humanCount: 1 | 2 | 3 | 4;
  totalFighters: 2 | 3 | 4; // in boss_raid, ally count (2 or 4)
  roundsToWin: number;
  selectedArena?: ArenaId | 'random';
}

export interface FighterMatchStats {
  slot: number;
  name: string;
  colorHex: number;
  roundWins: number;
  kos: number;
  damageDealt: number;
  damageTaken: number;
  pianosDropped: number;
  portalsUsed: number;
  weaponsThrown: number;
  blocksDone: number;
}

export interface DamageCauseEvent {
  id: number;
  victimSlot: number;
  amount: number;
  sourceLabel: string;
  attackerName?: string;
  iconKey: string;
  accentHex: number;
  sourceX?: number;
  sourceY?: number;
  isKo?: boolean;
}

export interface SaveData {
  coins: number;
  unlockedShapes: ShapeId[];
  unlockedSkins: SkinPatternId[];
  unlockedAuras: AuraId[];
  unlockedEyes: EyeStyleId[];
  unlockedHands: HandStyleId[];
  unlockedHats: HatId[];
  p1Loadout: FighterLoadout;
  p2Loadout: FighterLoadout;
  p3Loadout?: FighterLoadout;
  p4Loadout?: FighterLoadout;
  soundOn: boolean;
  musicOn: boolean;
  touchControlsMode: 'auto' | 'on' | 'off';
  p2KeyboardLayout?: 'auto' | 'ijkl' | 'arrows';
  matchesPlayed: number;
  bossesDefeated: number;
}
