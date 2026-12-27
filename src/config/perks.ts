// Pure perk & synergy config: no DOM / three.js imports allowed.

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
  | 'last_stand';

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
];

export type PerkCategory = 'firepower' | 'explosive' | 'survival';

export const PERK_CATEGORIES: readonly PerkCategory[] = ['firepower', 'explosive', 'survival'];

export interface PerkDef {
  id: PerkId;
  category: PerkCategory;
  /** Maximum stacks per player (0 = unlimited). */
  maxStacks: number;
  color: string;
}

export const PERKS: Record<PerkId, PerkDef> = {
  piercing:     { id: 'piercing',     category: 'firepower', maxStacks: 3, color: '#f59e0b' },
  ricochet:     { id: 'ricochet',     category: 'firepower', maxStacks: 3, color: '#fbbf24' },
  bloodlust:    { id: 'bloodlust',    category: 'firepower', maxStacks: 3, color: '#ef4444' },
  scavenger:    { id: 'scavenger',    category: 'firepower', maxStacks: 3, color: '#f97316' },
  blast_radius: { id: 'blast_radius', category: 'explosive', maxStacks: 5, color: '#fb923c' },
  blast_resist: { id: 'blast_resist', category: 'explosive', maxStacks: 5, color: '#38bdf8' },
  chain_boom:   { id: 'chain_boom',   category: 'explosive', maxStacks: 3, color: '#f43f5e' },
  napalm:       { id: 'napalm',       category: 'explosive', maxStacks: 3, color: '#ea580c' },
  engineer:     { id: 'engineer',     category: 'explosive', maxStacks: 3, color: '#a855f7' },
  magnet:       { id: 'magnet',       category: 'survival',  maxStacks: 3, color: '#22d3ee' },
  adrenaline:   { id: 'adrenaline',   category: 'survival',  maxStacks: 3, color: '#4ade80' },
  heavy_armor:  { id: 'heavy_armor',  category: 'survival',  maxStacks: 3, color: '#60a5fa' },
  last_stand:   { id: 'last_stand',   category: 'survival',  maxStacks: 3, color: '#ec4899' },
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

/** Incoming explosive damage multiplier: 0.75^stacks (never 100% immune). */
export function blastDamageTakenMult(stacks: number): number {
  return stacks <= 0 ? 1 : Math.pow(0.75, stacks);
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
