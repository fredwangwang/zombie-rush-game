import type { PlaceableKind, WeaponId } from '../sim/types';

export type WeaponKind = 'hitscan' | 'projectile' | 'flame' | 'place' | 'rail';

/** Per-level stat overrides for upgrade stages Lv.2..MAX_WEAPON_LEVEL. */
export interface WeaponUpgradeTier {
  damage?: number;
  fireInterval?: number;
  range?: number;
  pellets?: number;
  spreadDeg?: number;
  knockback?: number;
  projSpeed?: number;
  explosionRadius?: number;
  placeHp?: number;
  chargeTime?: number;
  maxAmmo?: number;
  ammoPerCrate?: number;
}

export interface WeaponDef {
  id: WeaponId;
  kind: WeaponKind;
  /** Damage per bullet / pellet / flame tick / explosion centre at Lv.1. */
  damage: number;
  /** Seconds between shots at upgrade level 1. */
  fireInterval: number;
  range: number;
  pellets: number;
  spreadDeg: number;
  knockback: number;
  pierce: boolean;
  projectile?: 'grenade' | 'rocket';
  projSpeed?: number;
  fuse?: number;
  explosionRadius?: number;
  placeKind?: PlaceableKind;
  placeHp?: number;
  /** Hold-to-charge time in seconds: railgun full charge / grenade full-power throw. */
  chargeTime?: number;
  /** Ammo granted by one ammo crate at Lv.1. */
  ammoPerCrate: number;
  /** -1 = infinite. */
  maxAmmo: number;
  /** Ammo when first unlocked. */
  startAmmo: number;
  /** Survival: combo multiplier needed to unlock. */
  unlockCombo: number;
  /** Tracer / effect colour (hex). */
  color: number;
  /** Fire stops from the muzzle this far in front of the player centre. */
  muzzle: number;
  /** Staged upgrade tiers [Lv.2, Lv.3, Lv.4]. */
  upgrades: readonly [WeaponUpgradeTier, WeaponUpgradeTier, WeaponUpgradeTier];
}

const base = {
  pellets: 1,
  spreadDeg: 0,
  knockback: 0,
  pierce: false,
  muzzle: 0.55,
};

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  pistol: {
    ...base, id: 'pistol', kind: 'hitscan', damage: 22, fireInterval: 0.32, range: 13, spreadDeg: 2.5, knockback: 3.8,
    ammoPerCrate: 0, maxAmmo: -1, startAmmo: -1, unlockCombo: 0, color: 0xffe9a0,
    upgrades: [
      { damage: 26, fireInterval: 0.24, range: 14.5, spreadDeg: 1.8, knockback: 4.2 },
      { damage: 31, fireInterval: 0.19, range: 16, spreadDeg: 1.2, knockback: 4.8 },
      { damage: 38, fireInterval: 0.15, range: 18, spreadDeg: 0.8, knockback: 5.4 },
    ],
  },
  uzi: {
    ...base, id: 'uzi', kind: 'hitscan', damage: 11, fireInterval: 0.135, range: 11, spreadDeg: 9, knockback: 1.9,
    ammoPerCrate: 60, maxAmmo: 200, startAmmo: 120, unlockCombo: 5, color: 0xfff0b0,
    upgrades: [
      { damage: 12.5, fireInterval: 0.105, range: 12.5, spreadDeg: 7.5, knockback: 2.1, maxAmmo: 300, ammoPerCrate: 85 },
      { damage: 14, fireInterval: 0.082, range: 14.5, spreadDeg: 6.0, knockback: 2.4, maxAmmo: 420, ammoPerCrate: 110 },
      { damage: 16, fireInterval: 0.064, range: 16.5, spreadDeg: 5.0, knockback: 2.7, maxAmmo: 560, ammoPerCrate: 140 },
    ],
  },
  shotgun: {
    ...base, id: 'shotgun', kind: 'hitscan', damage: 15, fireInterval: 0.8, range: 8.5, pellets: 7, spreadDeg: 28, knockback: 3.0,
    ammoPerCrate: 10, maxAmmo: 48, startAmmo: 20, unlockCombo: 10, color: 0xffd080,
    upgrades: [
      { damage: 17, pellets: 8, fireInterval: 0.65, range: 9.8, spreadDeg: 26, knockback: 3.4, maxAmmo: 68, ammoPerCrate: 14 },
      { damage: 19, pellets: 9, fireInterval: 0.52, range: 11.2, spreadDeg: 24, knockback: 3.8, maxAmmo: 90, ammoPerCrate: 18 },
      { damage: 22, pellets: 11, fireInterval: 0.42, range: 12.8, spreadDeg: 23, knockback: 4.3, maxAmmo: 120, ammoPerCrate: 24 },
    ],
  },
  grenade: {
    ...base, id: 'grenade', kind: 'projectile', damage: 135, fireInterval: 0.85, range: 8, projectile: 'grenade', projSpeed: 8.5,
    fuse: 1.1, explosionRadius: 2.7, knockback: 9, chargeTime: 0.7, ammoPerCrate: 5, maxAmmo: 20, startAmmo: 8, unlockCombo: 15, color: 0x88aa66,
    upgrades: [
      { damage: 165, fireInterval: 0.7, projSpeed: 9.5, explosionRadius: 3.1, knockback: 10.5, maxAmmo: 30, ammoPerCrate: 7 },
      { damage: 200, fireInterval: 0.56, projSpeed: 10.5, explosionRadius: 3.6, knockback: 12, maxAmmo: 42, ammoPerCrate: 9 },
      { damage: 245, fireInterval: 0.45, projSpeed: 11.5, explosionRadius: 4.1, knockback: 13.5, maxAmmo: 56, ammoPerCrate: 12 },
    ],
  },
  barricade: {
    ...base, id: 'barricade', kind: 'place', damage: 0, fireInterval: 0.4, range: 1, placeKind: 'barricade', placeHp: 220,
    ammoPerCrate: 4, maxAmmo: 16, startAmmo: 6, unlockCombo: 20, color: 0xb08850,
    upgrades: [
      { placeHp: 320, fireInterval: 0.32, maxAmmo: 24, ammoPerCrate: 6 },
      { placeHp: 450, fireInterval: 0.26, maxAmmo: 34, ammoPerCrate: 8 },
      { placeHp: 620, fireInterval: 0.2, maxAmmo: 46, ammoPerCrate: 10 },
    ],
  },
  barrel: {
    ...base, id: 'barrel', kind: 'place', damage: 170, fireInterval: 0.4, range: 1, placeKind: 'barrel', placeHp: 25,
    explosionRadius: 3.2, knockback: 12, ammoPerCrate: 3, maxAmmo: 12, startAmmo: 5, unlockCombo: 25, color: 0xcc3322,
    upgrades: [
      { damage: 210, explosionRadius: 3.6, knockback: 13.5, fireInterval: 0.32, maxAmmo: 18, ammoPerCrate: 4 },
      { damage: 260, explosionRadius: 4.1, knockback: 15, fireInterval: 0.26, maxAmmo: 25, ammoPerCrate: 5 },
      { damage: 320, explosionRadius: 4.7, knockback: 16.5, fireInterval: 0.2, maxAmmo: 34, ammoPerCrate: 7 },
    ],
  },
  flamer: {
    ...base, id: 'flamer', kind: 'flame', damage: 3.6, fireInterval: 0.065, range: 3.8, spreadDeg: 30, knockback: 0.7,
    pierce: true, ammoPerCrate: 90, maxAmmo: 320, startAmmo: 160, unlockCombo: 30, color: 0xff8822,
    upgrades: [
      { damage: 4.5, fireInterval: 0.055, range: 4.7, spreadDeg: 35, knockback: 0.85, maxAmmo: 460, ammoPerCrate: 130 },
      { damage: 5.5, fireInterval: 0.048, range: 5.7, spreadDeg: 40, knockback: 1.0, maxAmmo: 620, ammoPerCrate: 175 },
      { damage: 6.8, fireInterval: 0.04, range: 6.8, spreadDeg: 46, knockback: 1.2, maxAmmo: 800, ammoPerCrate: 220 },
    ],
  },
  mine: {
    ...base, id: 'mine', kind: 'place', damage: 160, fireInterval: 0.4, range: 1, placeKind: 'mine', placeHp: 1,
    explosionRadius: 2.6, knockback: 10, ammoPerCrate: 4, maxAmmo: 16, startAmmo: 6, unlockCombo: 35, color: 0x666655,
    upgrades: [
      { damage: 200, explosionRadius: 3.0, knockback: 11.5, fireInterval: 0.32, maxAmmo: 24, ammoPerCrate: 5 },
      { damage: 250, explosionRadius: 3.5, knockback: 13, fireInterval: 0.26, maxAmmo: 32, ammoPerCrate: 7 },
      { damage: 310, explosionRadius: 4.1, knockback: 14.5, fireInterval: 0.2, maxAmmo: 42, ammoPerCrate: 9 },
    ],
  },
  rocket: {
    ...base, id: 'rocket', kind: 'projectile', damage: 220, fireInterval: 1.05, range: 22, projectile: 'rocket', projSpeed: 15,
    explosionRadius: 3.4, knockback: 12, ammoPerCrate: 4, maxAmmo: 18, startAmmo: 8, unlockCombo: 45, color: 0xff6633,
    upgrades: [
      { damage: 265, fireInterval: 0.86, range: 25, projSpeed: 17.5, explosionRadius: 3.9, knockback: 13.5, maxAmmo: 26, ammoPerCrate: 6 },
      { damage: 320, fireInterval: 0.7, range: 28, projSpeed: 20, explosionRadius: 4.4, knockback: 15, maxAmmo: 36, ammoPerCrate: 8 },
      { damage: 390, fireInterval: 0.56, range: 32, projSpeed: 23, explosionRadius: 5.0, knockback: 16.5, maxAmmo: 48, ammoPerCrate: 10 },
    ],
  },
  railgun: {
    ...base, id: 'railgun', kind: 'rail', damage: 390, fireInterval: 0.95, range: 28, pierce: true, chargeTime: 0.45, knockback: 11,
    ammoPerCrate: 4, maxAmmo: 18, startAmmo: 8, unlockCombo: 60, color: 0x66ccff,
    upgrades: [
      { damage: 475, fireInterval: 0.76, chargeTime: 0.35, range: 32, knockback: 13, maxAmmo: 26, ammoPerCrate: 6 },
      { damage: 575, fireInterval: 0.6, chargeTime: 0.26, range: 36, knockback: 15, maxAmmo: 36, ammoPerCrate: 8 },
      { damage: 700, fireInterval: 0.46, chargeTime: 0.18, range: 42, knockback: 17, maxAmmo: 48, ammoPerCrate: 10 },
    ],
  },
};

/** "Gun" weapons for Dual Wield / Explosive Rounds: every direct-fire weapon, including the rocket launcher,
 *  but excluding thrown grenades and placed items (barricade / barrel / mine). */
export function isGunWeapon(id: WeaponId): boolean {
  return id !== 'grenade' && WEAPONS[id].kind !== 'place';
}

/** Railgun hits chill every zombie in the beam: movement speed multiplier for `duration` seconds. */
export const RAILGUN_SLOW = { duration: 2, speedMult: 0.55 } as const;

/** Upgrade levels: reached at unlockCombo + UPGRADE_STEP * (level - 1). */
export const UPGRADE_STEP = 15;
export const MAX_WEAPON_LEVEL = 4;

function tierFor(def: WeaponDef, level: number): WeaponUpgradeTier | null {
  const clamped = Math.max(1, Math.min(MAX_WEAPON_LEVEL, Math.floor(level)));
  return clamped >= 2 ? def.upgrades[clamped - 2] : null;
}

export function fireIntervalFor(def: WeaponDef, level: number): number {
  return tierFor(def, level)?.fireInterval ?? def.fireInterval;
}

export function maxAmmoFor(def: WeaponDef, level: number): number {
  if (def.maxAmmo < 0) return -1;
  return tierFor(def, level)?.maxAmmo ?? def.maxAmmo;
}

export function ammoPerCrateFor(def: WeaponDef, level: number): number {
  return tierFor(def, level)?.ammoPerCrate ?? def.ammoPerCrate;
}

export function damageFor(def: WeaponDef, level: number): number {
  return tierFor(def, level)?.damage ?? def.damage;
}

export function rangeFor(def: WeaponDef, level: number): number {
  return tierFor(def, level)?.range ?? def.range;
}

export function pelletsFor(def: WeaponDef, level: number): number {
  return tierFor(def, level)?.pellets ?? def.pellets;
}

export function spreadDegFor(def: WeaponDef, level: number): number {
  return tierFor(def, level)?.spreadDeg ?? def.spreadDeg;
}

export function knockbackFor(def: WeaponDef, level: number): number {
  return tierFor(def, level)?.knockback ?? def.knockback;
}

export function projSpeedFor(def: WeaponDef, level: number): number {
  return tierFor(def, level)?.projSpeed ?? def.projSpeed ?? 12;
}

export function explosionRadiusFor(def: WeaponDef, level: number): number {
  return tierFor(def, level)?.explosionRadius ?? def.explosionRadius ?? 3;
}

export function placeHpFor(def: WeaponDef, level: number): number {
  return tierFor(def, level)?.placeHp ?? def.placeHp ?? 100;
}

export function chargeTimeFor(def: WeaponDef, level: number): number {
  return tierFor(def, level)?.chargeTime ?? def.chargeTime ?? 0.5;
}

/** Fraction of max launch speed for a zero-charge (quick tap) grenade throw. */
export const GRENADE_MIN_THROW_FRACTION = 0.42;

/**
 * Grenade launch speed for a hold charge in 0..1. Holding longer throws farther, and the
 * result is clamped at the weapon's full-power `projSpeedFor` value (never overcharged).
 */
export function grenadeThrowSpeed(def: WeaponDef, level: number, charge: number): number {
  const t = Math.max(0, Math.min(1, charge));
  return projSpeedFor(def, level) * (GRENADE_MIN_THROW_FRACTION + (1 - GRENADE_MIN_THROW_FRACTION) * t);
}

export function mineArmTimeFor(level: number): number {
  if (level >= 4) return 0.35;
  if (level >= 3) return 0.5;
  if (level >= 2) return 0.7;
  return 0.9;
}
