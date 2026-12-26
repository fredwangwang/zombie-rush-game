import type { PlaceableKind, WeaponId } from '../sim/types';

export type WeaponKind = 'hitscan' | 'projectile' | 'flame' | 'place' | 'rail';

export interface WeaponDef {
  id: WeaponId;
  kind: WeaponKind;
  /** Damage per bullet / pellet / flame tick / explosion centre. */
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
  chargeTime?: number;
  /** Ammo granted by one ammo crate. */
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
    ...base, id: 'pistol', kind: 'hitscan', damage: 22, fireInterval: 0.3, range: 14, spreadDeg: 2, knockback: 3.8,
    ammoPerCrate: 0, maxAmmo: -1, startAmmo: -1, unlockCombo: 0, color: 0xffe9a0,
  },
  uzi: {
    ...base, id: 'uzi', kind: 'hitscan', damage: 12, fireInterval: 0.075, range: 13, spreadDeg: 7, knockback: 2.2,
    ammoPerCrate: 90, maxAmmo: 400, startAmmo: 150, unlockCombo: 5, color: 0xfff0b0,
  },
  shotgun: {
    ...base, id: 'shotgun', kind: 'hitscan', damage: 15, fireInterval: 0.75, range: 9, pellets: 7, spreadDeg: 28, knockback: 3.2,
    ammoPerCrate: 12, maxAmmo: 60, startAmmo: 24, unlockCombo: 10, color: 0xffd080,
  },
  grenade: {
    ...base, id: 'grenade', kind: 'projectile', damage: 140, fireInterval: 0.8, range: 8, projectile: 'grenade', projSpeed: 9,
    fuse: 1.1, explosionRadius: 2.9, knockback: 10, ammoPerCrate: 6, maxAmmo: 30, startAmmo: 10, unlockCombo: 15, color: 0x88aa66,
  },
  barricade: {
    ...base, id: 'barricade', kind: 'place', damage: 0, fireInterval: 0.35, range: 1, placeKind: 'barricade', placeHp: 220,
    ammoPerCrate: 4, maxAmmo: 20, startAmmo: 6, unlockCombo: 20, color: 0xb08850,
  },
  barrel: {
    ...base, id: 'barrel', kind: 'place', damage: 170, fireInterval: 0.35, range: 1, placeKind: 'barrel', placeHp: 25,
    explosionRadius: 3.2, knockback: 12, ammoPerCrate: 3, maxAmmo: 15, startAmmo: 5, unlockCombo: 25, color: 0xcc3322,
  },
  flamer: {
    ...base, id: 'flamer', kind: 'flame', damage: 4, fireInterval: 0.05, range: 4.2, spreadDeg: 34, knockback: 0.75,
    pierce: true, ammoPerCrate: 120, maxAmmo: 500, startAmmo: 200, unlockCombo: 30, color: 0xff8822,
  },
  mine: {
    ...base, id: 'mine', kind: 'place', damage: 160, fireInterval: 0.35, range: 1, placeKind: 'mine', placeHp: 1,
    explosionRadius: 2.6, knockback: 10, ammoPerCrate: 4, maxAmmo: 20, startAmmo: 6, unlockCombo: 35, color: 0x666655,
  },
  rocket: {
    ...base, id: 'rocket', kind: 'projectile', damage: 230, fireInterval: 1.0, range: 24, projectile: 'rocket', projSpeed: 17,
    explosionRadius: 3.6, knockback: 13, ammoPerCrate: 5, maxAmmo: 25, startAmmo: 8, unlockCombo: 45, color: 0xff6633,
  },
  railgun: {
    ...base, id: 'railgun', kind: 'rail', damage: 320, fireInterval: 0.9, range: 32, pierce: true, chargeTime: 0.55, knockback: 12,
    ammoPerCrate: 5, maxAmmo: 25, startAmmo: 8, unlockCombo: 60, color: 0x66ccff,
  },
};

/** Upgrade levels: reached at unlockCombo + UPGRADE_STEP * (level - 1). */
export const UPGRADE_STEP = 30;
export const MAX_WEAPON_LEVEL = 3;

/** Level multipliers: faster fire and bigger magazines. */
export function fireIntervalFor(def: WeaponDef, level: number): number {
  return def.fireInterval * (level >= 3 ? 0.65 : level >= 2 ? 0.8 : 1);
}
export function maxAmmoFor(def: WeaponDef, level: number): number {
  if (def.maxAmmo < 0) return -1;
  return Math.round(def.maxAmmo * (level >= 3 ? 2 : level >= 2 ? 1.5 : 1));
}
export function damageFor(def: WeaponDef, level: number): number {
  return def.damage * (level >= 3 ? 1.3 : level >= 2 ? 1.15 : 1);
}
