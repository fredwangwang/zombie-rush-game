import type { ZombieKind } from '../sim/types';

/** Damage categories that a zombie kind can be immune to. */
export type ZombieDamageType = 'explosion' | 'burn' | 'poison';

export interface ZombieDef {
  kind: ZombieKind;
  hp: number;
  speed: number; // cells / second
  radius: number;
  scale: number; // render scale of the box-person
  damage: number; // melee damage per hit
  attackInterval: number;
  propDamage: number; // damage per hit vs barricades
  mass: number; // for crowd pushing
  score: number;
  /** Ranged attack (spitter / devil). */
  ranged?: { kind: 'acid' | 'fireball'; range: number; interval: number; damage: number; speed: number; keepDistance: number };
  /** Bloater: explode near players / on death. */
  explode?: { radius: number; damage: number; trigger: number; fuse: number };
  /** Damage types this kind ignores completely (no damage, knockback, or burn). */
  immunities?: readonly ZombieDamageType[];
  bodyColor: number;
  headColor: number;
  legColor: number;
}

export const ZOMBIES: Record<ZombieKind, ZombieDef> = {
  walker: {
    kind: 'walker', hp: 55, speed: 1.55, radius: 0.32, scale: 1, damage: 9, attackInterval: 0.9, propDamage: 18, mass: 1, score: 10,
    bodyColor: 0x4f6b45, headColor: 0x8fa878, legColor: 0x3b3f4a,
  },
  runner: {
    kind: 'runner', hp: 32, speed: 3.1, radius: 0.28, scale: 0.92, damage: 6, attackInterval: 0.6, propDamage: 10, mass: 0.7, score: 15,
    bodyColor: 0x8a7d3a, headColor: 0xc9c07a, legColor: 0x4a4030,
  },
  brute: {
    kind: 'brute', hp: 340, speed: 1.25, radius: 0.5, scale: 1.6, damage: 22, attackInterval: 1.3, propDamage: 65, mass: 4, score: 40,
    bodyColor: 0x5a3f36, headColor: 0x8c7a66, legColor: 0x2c2626,
  },
  bloater: {
    kind: 'bloater', hp: 70, speed: 1.35, radius: 0.42, scale: 1.25, damage: 0, attackInterval: 1, propDamage: 22, mass: 2, score: 25,
    explode: { radius: 2.6, damage: 45, trigger: 1.05, fuse: 0.55 },
    bodyColor: 0x6fae3a, headColor: 0xa6d860, legColor: 0x3e5a2a,
  },
  spitter: {
    kind: 'spitter', hp: 60, speed: 1.7, radius: 0.3, scale: 1, damage: 7, attackInterval: 0.9, propDamage: 12, mass: 1, score: 30,
    ranged: { kind: 'acid', range: 7.5, interval: 2.4, damage: 12, speed: 7, keepDistance: 4.5 },
    bodyColor: 0x6a3f86, headColor: 0xa77cc4, legColor: 0x2f2440,
  },
  devil: {
    kind: 'devil', hp: 160, speed: 2.5, radius: 0.34, scale: 1.08, damage: 14, attackInterval: 0.8, propDamage: 26, mass: 1.5, score: 60,
    ranged: { kind: 'fireball', range: 9, interval: 1.6, damage: 18, speed: 7.5, keepDistance: 5 },
    bodyColor: 0xa3201c, headColor: 0xd8483a, legColor: 0x3a1010,
  },
  boss: {
    kind: 'boss', hp: 3200, speed: 1.4, radius: 0.95, scale: 2.8, damage: 35, attackInterval: 1.4, propDamage: 120, mass: 20, score: 600,
    bodyColor: 0x4d5a3a, headColor: 0x9a8f70, legColor: 0x262a20,
  },
  matriarch: {
    kind: 'matriarch', hp: 2600, speed: 1.15, radius: 0.92, scale: 2.55, damage: 24, attackInterval: 1.5, propDamage: 90, mass: 18, score: 750,
    immunities: ['poison'],
    bodyColor: 0x3f6b3a, headColor: 0x86c959, legColor: 0x263826,
  },
  overlord: {
    kind: 'overlord', hp: 3600, speed: 1.65, radius: 0.95, scale: 2.75, damage: 38, attackInterval: 1.25, propDamage: 140, mass: 22, score: 1000,
    immunities: ['explosion', 'burn'],
    bodyColor: 0x6b1414, headColor: 0xb82e24, legColor: 0x1e0b0b,
  },
};

export function isZombieImmune(kind: ZombieKind, type: ZombieDamageType): boolean {
  return ZOMBIES[kind].immunities?.includes(type) ?? false;
}

export function isBossKind(kind: ZombieKind): boolean {
  return kind === 'boss' || kind === 'matriarch' || kind === 'overlord';
}

export const BOSS_ABILITIES = {
  interval: 5.5,
  chargeSpeed: 7.5,
  chargeTime: 1.1,
  chargeDamage: 40,
  slamWindup: 0.8,
  slamRadius: 3.6,
  slamDamage: 45,
  summonCount: 4,
};

export const MATRIARCH_ABILITIES = {
  interval: 5.5,
  acidVolleyCount: 4,
  acidNovaCount: 8,
  acidDamage: 14,
  acidSpeed: 7.5,
  summonCount: 4,
};

export const OVERLORD_ABILITIES = {
  interval: 5.0,
  enrageCdMult: 0.72,
  fanCount: 5,
  fanSpread: 0.84,
  novaCount: 8,
  windupTime: 0.65,
  fireballDamage: 20,
  fireballSpeed: 8.2,
  fireballRange: 13,
  slamWindup: 0.7,
  slamRadius: 3.8,
  slamDamage: 48,
  summonCount: 4,
};
