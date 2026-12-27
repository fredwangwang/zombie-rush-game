// Pure perk & synergy config: no DOM / three.js imports allowed.
import type { WeaponId } from '../sim/types';

export type PerkId =
  | 'piercing'
  | 'ricochet'
  | 'bloodlust'
  | 'scavenger'
  | 'blast_radius'
  | 'blast_resist'
  | 'chain_boom'
  | 'napalm'
  | 'engineer'
  | 'magnet'
  | 'adrenaline'
  | 'heavy_armor'
  | 'last_stand'
  | 'toxin_resist'
  | 'cluster_bomb'
  | 'dual_wield'
  | 'explosive_rounds'
  | 'blast_maniac';

export const PERK_ORDER: readonly PerkId[] = [
  'piercing',
  'ricochet',
  'bloodlust',
  'scavenger',
  'blast_radius',
  'blast_resist',
  'chain_boom',
  'napalm',
  'engineer',
  'magnet',
  'adrenaline',
  'heavy_armor',
  'last_stand',
  'toxin_resist',
  'cluster_bomb',
  'dual_wield',
  'explosive_rounds',
  'blast_maniac',
];

export type PerkCategory = 'firepower' | 'explosive' | 'survival';

export const PERK_CATEGORIES: readonly PerkCategory[] = ['firepower', 'explosive', 'survival'];

export interface PerkDef {
  id: PerkId;
  category: PerkCategory;
  /** Maximum stacks per player (0 = unlimited). One-time cards use 1 and are never offered again. */
  maxStacks: number;
  color: string;
  /** Categories whose synergy must already be active (>= SYNERGY_THRESHOLD total stacks) to offer this card. */
  requires?: readonly PerkCategory[];
}

export const PERKS: Record<PerkId, PerkDef> = {
  piercing:         { id: 'piercing',         category: 'firepower', maxStacks: 3, color: '#f59e0b' },
  ricochet:         { id: 'ricochet',         category: 'firepower', maxStacks: 3, color: '#fbbf24' },
  bloodlust:        { id: 'bloodlust',        category: 'firepower', maxStacks: 3, color: '#ef4444' },
  scavenger:        { id: 'scavenger',        category: 'firepower', maxStacks: 3, color: '#f97316' },
  blast_radius:     { id: 'blast_radius',     category: 'explosive', maxStacks: 5, color: '#fb923c' },
  blast_resist:     { id: 'blast_resist',     category: 'explosive', maxStacks: 5, color: '#38bdf8' },
  chain_boom:       { id: 'chain_boom',       category: 'explosive', maxStacks: 3, color: '#f43f5e' },
  napalm:           { id: 'napalm',           category: 'explosive', maxStacks: 3, color: '#ea580c' },
  engineer:         { id: 'engineer',         category: 'explosive', maxStacks: 3, color: '#a855f7' },
  magnet:           { id: 'magnet',           category: 'survival',  maxStacks: 3, color: '#22d3ee' },
  adrenaline:       { id: 'adrenaline',       category: 'survival',  maxStacks: 3, color: '#4ade80' },
  heavy_armor:      { id: 'heavy_armor',      category: 'survival',  maxStacks: 3, color: '#60a5fa' },
  last_stand:       { id: 'last_stand',       category: 'survival',  maxStacks: 3, color: '#ec4899' },
  toxin_resist:     { id: 'toxin_resist',     category: 'survival',  maxStacks: 5, color: '#84cc16' },
  cluster_bomb:     { id: 'cluster_bomb',     category: 'explosive', maxStacks: 3, color: '#facc15' },
  dual_wield:       { id: 'dual_wield',       category: 'firepower', maxStacks: 1, color: '#ffd166', requires: ['firepower', 'survival'] },
  explosive_rounds: { id: 'explosive_rounds', category: 'explosive', maxStacks: 1, color: '#ff7a45', requires: ['firepower', 'explosive'] },
  blast_maniac:     { id: 'blast_maniac',     category: 'survival',  maxStacks: 1, color: '#c084fc', requires: ['explosive', 'survival'] },
};

export const CATEGORY_COLORS: Record<PerkCategory, string> = {
  firepower: '#f59e0b',
  explosive: '#fb7185',
  survival: '#38bdf8',
};

/** Total stacks in one category required to activate its synergy bonus. */
export const SYNERGY_THRESHOLD = 3;

/** Seconds before the host can force-start the next wave during perk selection. */
export const PERK_HOST_FORCE_DELAY = 10;

/** Number of projectiles fired per trigger pull with Dual Wield (and ammo spent per pull). */
export const DUAL_WIELD_SHOTS = 2;

/** Blast Maniac: chance for an explosion hit to heal, and the healed fraction of pre-mitigation damage. */
export const BLAST_MANIAC_HEAL_CHANCE = 0.3;
export const BLAST_MANIAC_HEAL_FRACTION = 0.5;

/**
 * Explosive Rounds: per-trigger-pull proc chance for each gun (one roll per shot; flamer rolls per flame tick,
 * rocket rolls on detonation). Tuned around the pistol's 20% baseline against fire interval and trajectory:
 * fast/low-spread uzi rolls lower, slow/wide shotgun and charged railgun roll higher, flamer ticks least.
 */
export const EXPLOSIVE_ROUNDS_CHANCE: Record<WeaponId, number> = {
  pistol: 0.2,
  uzi: 0.08,
  shotgun: 0.16,
  flamer: 0.015,
  railgun: 0.3,
  rocket: 0.25,
  grenade: 0,
  barricade: 0,
  barrel: 0,
  mine: 0,
};

/** Small player-safe blast triggered by Explosive Rounds. */
export const EXPLOSIVE_ROUNDS_BLAST = {
  radius: 1.8,
  damage: 80,
  playerDmg: 0,
  knock: 5,
} as const;

/** Cluster Bomb: one bouncing bomblet per stack beside each player-caused explosion. */
export const CLUSTER_BOMB = {
  /** Horizontal launch speed (cells/s). */
  speed: 4.4,
  /** Initial upward speed (cells/s). */
  upSpeed: 3.4,
  gravity: 14,
  startZ: 0.35,
  groundZ: 0.15,
  /** Bomblet explosion damage as a fraction of the original explosion damage. */
  damageFactor: 0.5,
  /** Safety fuse in seconds if a bomblet never lands. */
  fuse: 3,
} as const;

export function perkStacks(perks: Partial<Record<PerkId, number>> | undefined, id: PerkId): number {
  return perks?.[id] ?? 0;
}

export function categoryStacks(perks: Partial<Record<PerkId, number>> | undefined, category: PerkCategory): number {
  if (!perks) return 0;
  let total = 0;
  for (const id of PERK_ORDER) {
    if (PERKS[id].category === category) {
      total += perks[id] ?? 0;
    }
  }
  return total;
}

export function hasSynergy(perks: Partial<Record<PerkId, number>> | undefined, category: PerkCategory): boolean {
  return categoryStacks(perks, category) >= SYNERGY_THRESHOLD;
}

/** A card can be offered/picked only below its stack cap and once all required synergies are active. */
export function perkEligible(perks: Partial<Record<PerkId, number>> | undefined, id: PerkId): boolean {
  const def = PERKS[id];
  const cur = perkStacks(perks, id);
  if (def.maxStacks > 0 && cur >= def.maxStacks) return false;
  if (def.requires) {
    for (const cat of def.requires) {
      if (!hasSynergy(perks, cat)) return false;
    }
  }
  return true;
}

export function clonePerks(perks: Partial<Record<PerkId, number>> | undefined): Partial<Record<PerkId, number>> {
  const out: Partial<Record<PerkId, number>> = {};
  if (!perks) return out;
  for (const id of PERK_ORDER) {
    const v = perks[id];
    if (v && v > 0) out[id] = v;
  }
  return out;
}

/** Blast radius multiplier: +15% per stack. */
export function blastRadiusMult(stacks: number): number {
  return 1 + 0.15 * Math.max(0, stacks);
}

/** Incoming explosive damage multiplier: 0.5^stacks (50% less per stack, never 100% immune). */
export function blastDamageTakenMult(stacks: number): number {
  return stacks <= 0 ? 1 : Math.pow(0.5, stacks);
}

/** Incoming poison/acid damage multiplier: 0.5^stacks (50% less per stack, never 100% immune). */
export function toxinDamageTakenMult(stacks: number): number {
  return stacks <= 0 ? 1 : Math.pow(0.5, stacks);
}

/** Firepower synergy (3+ firepower stacks): +15% weapon damage. */
export function weaponDamageMult(perks: Partial<Record<PerkId, number>> | undefined): number {
  return hasSynergy(perks, 'firepower') ? 1.15 : 1;
}

/** Explosive synergy (3+ explosive stacks): +20% explosion damage. */
export function explosionDamageMult(perks: Partial<Record<PerkId, number>> | undefined): number {
  return hasSynergy(perks, 'explosive') ? 1.2 : 1;
}

/** Player movement speed multiplier (adrenaline + last_stand + survival synergy). */
export function playerSpeedMult(
  perks: Partial<Record<PerkId, number>> | undefined,
  hpFrac: number,
): number {
  let mult = 1 + 0.12 * perkStacks(perks, 'adrenaline');
  const ls = perkStacks(perks, 'last_stand');
  if (ls > 0 && hpFrac <= 0.35) mult += 0.15 * ls;
  if (hasSynergy(perks, 'survival')) mult += 0.08;
  return mult;
}

/** Weapon fire interval multiplier (adrenaline: -8% per stack, floored at 0.55x). */
export function fireIntervalMult(perks: Partial<Record<PerkId, number>> | undefined): number {
  const adr = perkStacks(perks, 'adrenaline');
  return Math.max(0.55, 1 - 0.08 * adr);
}

/** Extra max armor from Heavy Armor (+40 per stack). */
export function bonusMaxArmor(perks: Partial<Record<PerkId, number>> | undefined): number {
  return 40 * perkStacks(perks, 'heavy_armor');
}
