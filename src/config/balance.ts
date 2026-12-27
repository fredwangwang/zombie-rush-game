import type { ZombieKind } from '../sim/types';

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;

export const PLAYER = {
  radius: 0.33,
  speed: 4.3,
  maxHp: 100,
  maxArmor: 100,
  /** Fraction of incoming damage absorbed by Kevlar body armor. */
  kevlarAbsorb: 0.7,
  /** Fraction of incoming damage absorbed by Thorns armor. */
  thornsAbsorb: 0.6,
  /** Reflected damage multiplier vs attacking zombies (pre-mitigation incoming dmg). */
  thornsReflectZombie: 2.8,
  /** Reflected damage multiplier vs attacking players (PvP / friendly fire). */
  thornsReflectPlayer: 0.45,
  /** Knockback impulse dealt to melee zombies hitting Thorns armor. */
  thornsKnockback: 5.5,
  downTime: 30, // seconds before a downed player bleeds out
  reviveTime: 3,
  reviveRange: 1.3,
  /** Seconds for a full revive bar to drain once no teammate is in range (slow so a reviver can kite and return). */
  reviveDecayTime: 8,
  /** Downed crawl movement speed as a fraction of normal speed. */
  downSpeedMult: 0.35,
  /** Downed pistol fire-interval multiplier vs. a Lv.1 pistol (slow sidearm). */
  downPistolIntervalMult: 2.5,
  respawnTime: 3, // deathmatch
  spawnInvuln: 2,
  /** Exponential decay rate for player knockback velocity. */
  knockbackDamp: 10,
  /** Maximum player knockback velocity magnitude (cells/s). */
  knockbackMaxSpeed: 11,
  /** Local multiplayer: players sharing a screen can't spread further than this (cells). */
  leashW: 30,
  leashH: 19,
};

export const COMBO = {
  /** Hold duration (seconds) for 1x combo before stepping down to 0. */
  maxDuration: 5.5,
  /** Asymptotic minimum step duration (seconds) at extreme combos. */
  minDuration: 0.05,
  /** Combo level where duration reaches roughly halfway between max and min. */
  halfPoint: 8,
  /** Steepness exponent: generous at low combos, accelerating at high combos. */
  exponent: 1.7,
  /** Combo threshold where radiant white flame tier activates. */
  blazeThreshold: 50,
  /** Extra decay speed per additional player when co-op shared combo is on (matches spawn rate scaling). */
  sharedDecayPerExtraPlayer: 0.35,
};

/**
 * Duration (seconds) that combo level `n` lasts before stepping down to `n - 1`.
 * Low combos hold generously; higher combos drain progressively faster.
 */
export function comboDuration(n: number): number {
  if (n <= 0) return 0;
  const x = Math.max(0, n - 1) / COMBO.halfPoint;
  return COMBO.minDuration + (COMBO.maxDuration - COMBO.minDuration) / (1 + x ** COMBO.exponent);
}

/**
 * Decay speed multiplier for shared co-op combo based on squad size.
 * Matches spawn rate scaling (`1 + 0.35 * (players - 1)`):
 * 1P: 1.00x, 2P: 1.35x, 3P: 1.70x, 4P: 2.05x.
 */
export function sharedComboDecayRate(players: number): number {
  return 1 + COMBO.sharedDecayPerExtraPlayer * Math.max(0, players - 1);
}

export const DROPS = {
  ammo: 0.11,
  health: 0.045,
  armor: 0.032,
  thorns: 0.015,
  revive: 0.012,
  pickupLife: 22,
  healthAmount: 35,
  armorAmount: 60,
  thornsAmount: 75,
};

export const SURVIVAL = {
  restTime: 5,
  firstRest: 3,
  maxAlive: 120,
  bossEvery: 10,
  victoryWave: 30,
};

/** Boss roster spawned on a survival boss wave (empty on non-boss waves). */
export function bossWaveRoster(wave: number): ZombieKind[] {
  if (wave <= 0 || wave % SURVIVAL.bossEvery !== 0) return [];
  if (wave < 20) return ['boss'];
  if (wave < 30) return ['boss', 'matriarch'];
  return ['boss', 'matriarch', 'overlord'];
}

/** Wave n (1-based): total zombie count (ramps sharply after wave 30). */
export function waveCount(n: number, players: number): number {
  const over = Math.max(0, n - SURVIVAL.victoryWave);
  const base = 8 + 4 * n + 0.5 * n * n + over * 35 + over * over * 6;
  return Math.floor(base * (1 + 0.5 * Math.max(0, players - 1)));
}

/** Seconds between spawns during wave n (compresses further after wave 30). */
export function spawnInterval(n: number, players: number): number {
  const over = Math.max(0, n - SURVIVAL.victoryWave);
  const base = over > 0 ? Math.max(0.07, 0.18 - over * 0.02) : Math.max(0.18, 1.15 - 0.055 * n);
  return base / (1 + 0.35 * Math.max(0, players - 1));
}

/** HP multiplier for wave n (steeper curve after wave 30). */
export function hpScale(n: number): number {
  if (n <= SURVIVAL.victoryWave) return 1 + 0.07 * (n - 1);
  const base30 = 1 + 0.07 * (SURVIVAL.victoryWave - 1);
  return base30 * Math.pow(1.1, n - SURVIVAL.victoryWave);
}

export function speedScale(n: number): number {
  if (n <= SURVIVAL.victoryWave) return Math.min(1.3, 1 + 0.015 * (n - 1));
  return Math.min(2.0, 1.3 + (n - SURVIVAL.victoryWave) * 0.06);
}

/** Spawn weights per zombie kind for wave n (boss handled separately). */
export function waveWeights(n: number): [ZombieKind, number][] {
  const over = Math.max(0, n - SURVIVAL.victoryWave);
  const w: [ZombieKind, number][] = [['walker', Math.max(2, 10 - over * 0.8)]];
  if (n >= 3) w.push(['runner', 3 + n * 0.3 + over * 1.1]);
  if (n >= 4) w.push(['bloater', 1.4 + n * 0.05 + over * 0.6]);
  if (n >= 5) w.push(['brute', 1 + n * 0.15 + over * 0.9]);
  if (n >= 6) w.push(['spitter', 1.5 + n * 0.05 + over * 0.8]);
  if (n >= 8) w.push(['devil', 1 + n * 0.1 + over * 1.2]);
  return w;
}

export const DEATHMATCH = {
  crateRespawn: 14,
  zombieCap: 8,
  zombieInterval: 4,
};
