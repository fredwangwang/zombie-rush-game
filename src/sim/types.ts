// Core simulation types. Pure data: no three.js / DOM imports allowed anywhere in src/sim or src/config.
import type { PlayerAppearance } from '../config/appearance';
import type { PerkId } from '../config/perks';

export type WeaponId =
  | 'pistol'
  | 'uzi'
  | 'shotgun'
  | 'grenade'
  | 'barricade'
  | 'barrel'
  | 'flamer'
  | 'mine'
  | 'rocket'
  | 'railgun';

export const WEAPON_ORDER: readonly WeaponId[] = [
  'pistol',
  'uzi',
  'shotgun',
  'grenade',
  'barricade',
  'barrel',
  'flamer',
  'mine',
  'rocket',
  'railgun',
];

export type ZombieKind =
  | 'walker'
  | 'runner'
  | 'brute'
  | 'bloater'
  | 'spitter'
  | 'devil'
  | 'boss'
  | 'matriarch'
  | 'overlord';
export const ZOMBIE_KINDS: readonly ZombieKind[] = [
  'walker',
  'runner',
  'brute',
  'bloater',
  'spitter',
  'devil',
  'boss',
  'matriarch',
  'overlord',
];

export type GameMode = 'survival' | 'deathmatch' | 'test';

export type TestSpawnMode = 'ratio' | 'random' | 'single';

export interface TestWeaponConfig {
  enabled: boolean;
  level: number; // 1..4
}

export interface TestModeConfig {
  weapons: Record<WeaponId, TestWeaponConfig>;
  armor: ArmorKind;
  invincible: boolean;
  infiniteAmmo: boolean;
  spawnCount: number;
  spawnMode: TestSpawnMode;
  singleKind: ZombieKind;
  ratios: Record<ZombieKind, number>;
  randomPool: Record<ZombieKind, boolean>;
}

/** Device-independent input. Every keyboard / gamepad / network client is reduced to this. */
export interface PlayerInput {
  moveX: number; // -1..1 (dead-zone already applied)
  moveY: number; // -1..1 (+y = "down" on the map = towards the camera)
  aimX: number; // unit vector, or 0,0 for "aim follows movement" (classic Boxhead)
  aimY: number;
  fire: boolean; // held
  place: boolean; // edge: pressed this tick
  weaponNext: boolean; // edge
  weaponPrev: boolean; // edge
  weaponSlot: number; // -1 none, 0..9 direct select (edge)
  strafe: boolean; // held: keep facing while moving
}

export function emptyInput(): PlayerInput {
  return { moveX: 0, moveY: 0, aimX: 0, aimY: 0, fire: false, place: false, weaponNext: false, weaponPrev: false, weaponSlot: -1, strafe: false };
}

export interface Vec2 {
  x: number;
  y: number;
}

export type ArmorKind = 'none' | 'kevlar' | 'thorns';

export interface Player {
  id: number;
  slot: number; // slot index 0..7
  name: string;
  appearance: PlayerAppearance;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number; // knockback velocity
  vy: number;
  angle: number; // facing, radians, 0 = +x, counter-clockwise towards +y
  radius: number;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  armorKind: ArmorKind;
  alive: boolean; // false = dead (waiting for respawn / next wave)
  downed: boolean; // co-op: down but revivable
  downTimer: number; // seconds until bleed-out
  reviveProgress: number; // 0..1
  beingRevived: boolean; // a teammate is currently in revive range (movement locked)
  respawnTimer: number;
  invuln: number; // seconds of invulnerability left
  weapon: WeaponId;
  placeItem: WeaponId | null; // what the dedicated "place" button drops
  ammo: number[]; // indexed by WEAPON_ORDER; -1 = infinite
  unlocked: number; // bitmask by WEAPON_ORDER index
  levels: number[]; // weapon upgrade level 1..3
  cooldown: number;
  charge: number; // railgun / grenade hold charge 0..1
  combo: number;
  comboTimer: number;
  bestCombo: number;
  kills: number;
  deaths: number;
  score: number;
  hurtFlash: number;
  moving: boolean;
  walkPhase: number;
  firing: number; // seconds since last shot (for animations)
  lastSeq: number; // last processed network input sequence
  burn: number;
  perks: Partial<Record<PerkId, number>>;
  pendingPerks: PerkId[] | null;
}

export type ZombieState = 'chase' | 'attack' | 'windup' | 'charge' | 'slam' | 'fuse' | 'spit';

export interface Zombie {
  id: number;
  kind: ZombieKind;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number; // knockback velocity
  vy: number;
  angle: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  attackCd: number;
  rangedCd: number;
  specialCd: number;
  state: ZombieState;
  stateTimer: number;
  attackHit: boolean;
  burn: number;
  burnOwner: number;
  /** Seconds of railgun slow remaining (0 = normal movement speed). */
  slow: number;
  hurtFlash: number;
  walkPhase: number;
  lastHitBy: number;
  wanderX: number;
  wanderY: number;
}

export type ProjectileKind = 'grenade' | 'rocket' | 'fireball' | 'acid' | 'bomblet';

export interface Projectile {
  id: number;
  kind: ProjectileKind;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  z: number; // height (for the grenade arc)
  vx: number;
  vy: number;
  vz: number;
  life: number;
  owner: number; // player id, or -1 for zombies
  damage: number;
  radius: number; // explosion radius (0 = direct hit only)
  /** Cluster bomblet only: explicit raw player damage carried over from the parent explosion. */
  playerDmg?: number;
}

export type PlaceableKind = 'barricade' | 'barrel' | 'mine';

export interface Placeable {
  id: number;
  kind: PlaceableKind;
  cx: number;
  cy: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  owner: number;
  armTimer: number; // mines arm after a short delay
  fuse: number; // >0: going to explode (chain reaction delay)
  fuseOwner: number;
}

export type PickupKind = 'ammo' | 'health' | 'weapon' | 'armor' | 'thorns' | 'revive';

export interface Pickup {
  id: number;
  kind: PickupKind;
  weapon: WeaponId | null;
  x: number;
  y: number;
  life: number;
  spawnIndex: number; // deathmatch weapon-crate spawn point, -1 otherwise
}

export interface Hazard {
  id: number;
  kind: 'acid';
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
}

export interface SurvivalState {
  kind: 'survival';
  wave: number;
  phase: 'rest' | 'active' | 'perk_select' | 'victory';
  restTimer: number;
  perkSelectElapsed: number;
  toSpawn: number;
  spawnTimer: number;
  waveTotal: number;
  killsThisWave: number;
  totalKills: number;
  bossSpawned: boolean;
  victoryCleared?: boolean;
}

export interface SurvivalPlayerCheckpoint {
  id: number;
  slot: number;
  weapon: WeaponId;
  placeItem: WeaponId | null;
  ammo: number[];
  unlocked: number;
  levels: number[];
  armor: number;
  armorKind: ArmorKind;
  bestCombo: number;
  kills: number;
  deaths: number;
  score: number;
  perks?: Partial<Record<PerkId, number>>;
}

export interface SurvivalCheckpoint {
  wave: number;
  totalKills: number;
  players: SurvivalPlayerCheckpoint[];
}

export interface DeathmatchState {
  kind: 'deathmatch';
  timeLeft: number;
  killLimit: number;
  winner: number; // player id, -1 none / draw
  zombieTimer: number;
  crateTimers: number[]; // per weapon spawn point
}

export interface TestModeState {
  kind: 'test';
  totalSpawned: number;
  totalKills: number;
  invincible: boolean;
  infiniteAmmo: boolean;
}

export type ModeState = SurvivalState | DeathmatchState | TestModeState;

export interface GameSettings {
  mode: GameMode;
  mapId: string;
  friendlyFire: boolean;
  shareCombo: boolean;
  shareUnlock: boolean;
  zombiesInDeathmatch: boolean;
  killLimit: number;
  timeLimit: number; // seconds
  aimAssist: boolean;
  test?: TestModeConfig;
}

export const DEFAULT_SETTINGS: GameSettings = {
  mode: 'survival',
  mapId: 'warehouse',
  friendlyFire: false,
  shareCombo: false,
  shareUnlock: false,
  zombiesInDeathmatch: false,
  killLimit: 10,
  timeLimit: 300,
  aimAssist: true,
};

export interface PlayerSpec {
  id: number;
  slot: number;
  name: string;
  /** Machine-local group: players sharing one screen are leashed together. */
  group: number;
  /** Gamepads/keyboard-only players get light aim assist. */
  aimAssist: boolean;
  /** Optional custom character model appearance. */
  appearance?: PlayerAppearance;
}

// ---- events -------------------------------------------------------------

export type SimEvent =
  | { t: 'shot'; pid: number; w: WeaponId; x: number; y: number; ex: number; ey: number }
  | { t: 'muzzle'; pid: number; w: WeaponId; x: number; y: number; a: number }
  | { t: 'flame'; pid: number; x: number; y: number; a: number; range?: number; spreadDeg?: number }
  | { t: 'hit'; x: number; y: number; target: 'zombie' | 'player' | 'wall' | 'prop'; a: number }
  | { t: 'explosion'; x: number; y: number; r: number }
  | { t: 'zdeath'; kind: ZombieKind; x: number; y: number; a: number; killer: number }
  | { t: 'pdeath'; pid: number; x: number; y: number; killer: number }
  | { t: 'pdown'; pid: number }
  | { t: 'revive'; pid: number; by: number }
  | { t: 'respawn'; pid: number }
  | { t: 'phurt'; pid: number; dmg: number }
  | { t: 'thorns'; x: number; y: number; tx: number; ty: number }
  | { t: 'wave'; n: number; boss: boolean }
  | { t: 'waveClear'; n: number }
  | { t: 'victory'; wave: number }
  | { t: 'unlock'; pid: number; w: WeaponId }
  | { t: 'upgrade'; pid: number; w: WeaponId; lvl: number }
  | { t: 'perkPick'; pid: number; perk: PerkId }
  | { t: 'pickup'; pid: number; kind: PickupKind; w: WeaponId | null }
  | { t: 'place'; kind: PlaceableKind; x: number; y: number }
  | { t: 'propBreak'; kind: PlaceableKind; x: number; y: number }
  | { t: 'zattack'; x: number; y: number }
  | { t: 'spit'; kind: ProjectileKind; x: number; y: number }
  | { t: 'charge'; pid: number }
  | { t: 'empty'; pid: number }
  | { t: 'switch'; pid: number; w: WeaponId }
  | { t: 'bossSlam'; x: number; y: number; r: number }
  | { t: 'bossRoar'; x: number; y: number }
  | { t: 'kill'; killer: number; victim: number }
  | { t: 'gameOver'; winner: number };

/** The read-only view the renderer / HUD consume. `World` satisfies it, and so does the network client mirror. */
export interface ViewState {
  tick: number;
  players: readonly Player[];
  zombies: readonly Zombie[];
  projectiles: readonly Projectile[];
  placeables: readonly Placeable[];
  pickups: readonly Pickup[];
  hazards: readonly Hazard[];
  mode: ModeState;
  gameOver: boolean;
  settings: GameSettings;
}
