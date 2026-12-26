// Pure character appearance config: no DOM / three.js imports allowed.

export const APPEARANCE_COLORS = [
  { id: 'blue', hex: '#3b82f6', num: 0x3b82f6 },
  { id: 'red', hex: '#ef4444', num: 0xef4444 },
  { id: 'green', hex: '#22c55e', num: 0x22c55e },
  { id: 'yellow', hex: '#eab308', num: 0xeab308 },
  { id: 'purple', hex: '#a855f7', num: 0xa855f7 },
  { id: 'cyan', hex: '#06b6d4', num: 0x06b6d4 },
  { id: 'orange', hex: '#f97316', num: 0xf97316 },
  { id: 'pink', hex: '#ec4899', num: 0xec4899 },
] as const;

export const APPEARANCE_HATS = [
  'cap',
  'hair',
  'helmet',
  'beanie',
  'bandana',
  'mohawk',
  'cowboy',
  'none',
] as const;
export type HatStyle = (typeof APPEARANCE_HATS)[number];

export const APPEARANCE_HAT_COLORS = [
  { id: 'match', hex: '#3b82f6', num: 0x3b82f6 }, // resolves dynamically to outfit color
  { id: 'dark', hex: '#2b221e', num: 0x2b221e },
  { id: 'brown', hex: '#7c4a25', num: 0x7c4a25 },
  { id: 'blonde', hex: '#eab658', num: 0xeab658 },
  { id: 'crimson', hex: '#dc2626', num: 0xdc2626 },
  { id: 'white', hex: '#e5e7eb', num: 0xe5e7eb },
  { id: 'olive', hex: '#556b2f', num: 0x556b2f },
  { id: 'cyan', hex: '#22d3ee', num: 0x22d3ee },
] as const;

export const APPEARANCE_FACES = [
  'stern',
  'shades',
  'visor',
  'goggles',
  'mask',
  'angry',
  'cyclops',
  'happy',
] as const;
export type FaceStyle = (typeof APPEARANCE_FACES)[number];

export const APPEARANCE_SKINS = [
  { id: 'light', hex: '#f2c9a0', num: 0xf2c9a0 },
  { id: 'fair', hex: '#fae0c8', num: 0xfae0c8 },
  { id: 'warm', hex: '#e0ac7c', num: 0xe0ac7c },
  { id: 'tan', hex: '#c68642', num: 0xc68642 },
  { id: 'deep', hex: '#8d5524', num: 0x8d5524 },
  { id: 'pale', hex: '#e8dfd6', num: 0xe8dfd6 },
] as const;

export const APPEARANCE_GEARS = ['vest', 'jacket', 'medic', 'hazard'] as const;
export type GearStyle = (typeof APPEARANCE_GEARS)[number];

export interface PlayerAppearance {
  color: number; // 0..7 index into APPEARANCE_COLORS
  hat: number; // 0..7 index into APPEARANCE_HATS
  hatColor: number; // 0..7 index into APPEARANCE_HAT_COLORS (0 = match outfit)
  face: number; // 0..7 index into APPEARANCE_FACES
  skin: number; // 0..5 index into APPEARANCE_SKINS
  gear: number; // 0..3 index into APPEARANCE_GEARS
}

export interface CharacterPreset {
  id: string;
  appearance: PlayerAppearance;
}

/** Built-in presets; indices 0..3 are the default looks for P1..P4. */
export const CHARACTER_PRESETS: readonly CharacterPreset[] = [
  { id: 'p1', appearance: { color: 0, hat: 0, hatColor: 0, face: 0, skin: 0, gear: 0 } },
  { id: 'p2', appearance: { color: 1, hat: 1, hatColor: 1, face: 1, skin: 2, gear: 0 } },
  { id: 'p3', appearance: { color: 2, hat: 2, hatColor: 6, face: 3, skin: 1, gear: 2 } },
  { id: 'p4', appearance: { color: 3, hat: 6, hatColor: 2, face: 4, skin: 3, gear: 1 } },
  { id: 'cyber', appearance: { color: 5, hat: 4, hatColor: 7, face: 2, skin: 5, gear: 3 } },
  { id: 'punk', appearance: { color: 4, hat: 5, hatColor: 4, face: 5, skin: 4, gear: 3 } },
];

export function defaultAppearanceForSlot(slot: number): PlayerAppearance {
  const preset = CHARACTER_PRESETS[Math.abs(slot) % 4];
  return { ...preset.appearance };
}

function clampIdx(v: unknown, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(0, Math.min(max - 1, Math.floor(v)));
}

export function sanitizeAppearance(raw: Partial<PlayerAppearance> | undefined | null, slot = 0): PlayerAppearance {
  const def = defaultAppearanceForSlot(slot);
  if (!raw || typeof raw !== 'object') return def;
  return {
    color: clampIdx(raw.color, APPEARANCE_COLORS.length, def.color),
    hat: clampIdx(raw.hat, APPEARANCE_HATS.length, def.hat),
    hatColor: clampIdx(raw.hatColor, APPEARANCE_HAT_COLORS.length, def.hatColor),
    face: clampIdx(raw.face, APPEARANCE_FACES.length, def.face),
    skin: clampIdx(raw.skin, APPEARANCE_SKINS.length, def.skin),
    gear: clampIdx(raw.gear, APPEARANCE_GEARS.length, def.gear),
  };
}

export function appearancesEqual(a: PlayerAppearance, b: PlayerAppearance): boolean {
  return (
    a.color === b.color &&
    a.hat === b.hat &&
    a.hatColor === b.hatColor &&
    a.face === b.face &&
    a.skin === b.skin &&
    a.gear === b.gear
  );
}

export function randomAppearance(rng: () => number = Math.random): PlayerAppearance {
  const pick = (n: number) => Math.floor(rng() * n) % n;
  return {
    color: pick(APPEARANCE_COLORS.length),
    hat: pick(APPEARANCE_HATS.length),
    hatColor: pick(APPEARANCE_HAT_COLORS.length),
    face: pick(APPEARANCE_FACES.length),
    skin: pick(APPEARANCE_SKINS.length),
    gear: pick(APPEARANCE_GEARS.length),
  };
}

/**
 * Pack appearance into 17 bits (fits inside u32):
 * color(3) | hat(3<<3) | face(3<<6) | skin(3<<9) | gear(2<<12) | hatColor(3<<14)
 */
export function packAppearance(a: PlayerAppearance): number {
  const s = sanitizeAppearance(a, 0);
  return (
    (s.color & 7) |
    ((s.hat & 7) << 3) |
    ((s.face & 7) << 6) |
    ((s.skin & 7) << 9) |
    ((s.gear & 3) << 12) |
    ((s.hatColor & 7) << 14)
  );
}

export function unpackAppearance(bits: number, slot = 0): PlayerAppearance {
  return sanitizeAppearance(
    {
      color: bits & 7,
      hat: (bits >>> 3) & 7,
      face: (bits >>> 6) & 7,
      skin: (bits >>> 9) & 7,
      gear: (bits >>> 12) & 3,
      hatColor: (bits >>> 14) & 7,
    },
    slot,
  );
}

export function appearanceHexColor(a: PlayerAppearance | undefined, slot: number): string {
  const idx = a ? a.color : slot;
  return APPEARANCE_COLORS[Math.abs(idx) % APPEARANCE_COLORS.length].hex;
}

export function appearanceColorNum(a: PlayerAppearance | undefined, slot: number): number {
  const idx = a ? a.color : slot;
  return APPEARANCE_COLORS[Math.abs(idx) % APPEARANCE_COLORS.length].num;
}

export function appearanceHatColorNum(a: PlayerAppearance): number {
  if (a.hatColor === 0) return APPEARANCE_COLORS[a.color % APPEARANCE_COLORS.length].num;
  return APPEARANCE_HAT_COLORS[a.hatColor % APPEARANCE_HAT_COLORS.length].num;
}
