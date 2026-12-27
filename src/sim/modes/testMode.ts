import { PLAYER } from '../../config/balance';
import { MAX_WEAPON_LEVEL, WEAPONS, maxAmmoFor } from '../../config/weapons';
import { isBossKind } from '../../config/zombies';
import { resolveWalls } from '../systems/collision';
import {
  WEAPON_ORDER,
  ZOMBIE_KINDS,
  type Player,
  type TestModeConfig,
  type TestModeState,
  type TestWeaponConfig,
  type WeaponId,
  type Zombie,
  type ZombieKind,
} from '../types';
import type { World } from '../World';

export const TEST_MAX_SPAWN = 250;
const TEST_RESPAWN_TIME = 2.5;

const DEFAULT_RATIOS: Record<ZombieKind, number> = {
  walker: 35,
  runner: 20,
  brute: 10,
  bloater: 10,
  spitter: 10,
  devil: 15,
  boss: 0,
  matriarch: 0,
  overlord: 0,
};

export function defaultTestConfig(): TestModeConfig {
  const weapons = {} as Record<WeaponId, TestWeaponConfig>;
  for (const w of WEAPON_ORDER) {
    weapons[w] = { enabled: true, level: 1 };
  }
  const ratios = { ...DEFAULT_RATIOS };
  const randomPool = {} as Record<ZombieKind, boolean>;
  for (const k of ZOMBIE_KINDS) {
    randomPool[k] = true;
  }
  return {
    weapons,
    armor: 'none',
    invincible: false,
    infiniteAmmo: false,
    spawnCount: 15,
    spawnMode: 'ratio',
    singleKind: 'walker',
    ratios,
    randomPool,
  };
}

export function cloneTestConfig(cfg?: TestModeConfig): TestModeConfig {
  const base = defaultTestConfig();
  if (!cfg) return base;
  const weapons = {} as Record<WeaponId, TestWeaponConfig>;
  for (const w of WEAPON_ORDER) {
    const src = cfg.weapons?.[w];
    weapons[w] = {
      enabled: src ? Boolean(src.enabled) : base.weapons[w].enabled,
      level: src ? Math.max(1, Math.min(MAX_WEAPON_LEVEL, Math.round(src.level))) : 1,
    };
  }
  const ratios = {} as Record<ZombieKind, number>;
  const randomPool = {} as Record<ZombieKind, boolean>;
  for (const k of ZOMBIE_KINDS) {
    const raw = cfg.ratios?.[k];
    ratios[k] = typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : base.ratios[k];
    randomPool[k] = cfg.randomPool?.[k] !== undefined ? Boolean(cfg.randomPool[k]) : true;
  }
  return {
    weapons,
    armor: cfg.armor === 'kevlar' || cfg.armor === 'thorns' ? cfg.armor : 'none',
    invincible: Boolean(cfg.invincible),
    infiniteAmmo: Boolean(cfg.infiniteAmmo),
    spawnCount: Math.max(0, Math.min(TEST_MAX_SPAWN, Math.floor(Number.isFinite(cfg.spawnCount) ? cfg.spawnCount : base.spawnCount))),
    spawnMode: cfg.spawnMode === 'random' || cfg.spawnMode === 'single' ? cfg.spawnMode : 'ratio',
    singleKind: ZOMBIE_KINDS.includes(cfg.singleKind) ? cfg.singleKind : 'walker',
    ratios,
    randomPool,
  };
}

/**
 * Deterministic largest-remainder (Hamilton) allocation so proportional ratios
 * sum strictly to `total` with minimal rounding error.
 */
export function computeRatioCounts(total: number, ratios: Record<ZombieKind, number>): Record<ZombieKind, number> {
  const counts = {} as Record<ZombieKind, number>;
  for (const k of ZOMBIE_KINDS) counts[k] = 0;
  const n = Math.max(0, Math.floor(total));
  if (n === 0) return counts;

  let weightSum = 0;
  for (const k of ZOMBIE_KINDS) {
    const w = ratios[k];
    if (Number.isFinite(w) && w > 0) weightSum += w;
  }
  if (weightSum <= 0) {
    counts.walker = n;
    return counts;
  }

  const remainders: { kind: ZombieKind; rem: number; idx: number }[] = [];
  let assigned = 0;
  for (let i = 0; i < ZOMBIE_KINDS.length; i++) {
    const k = ZOMBIE_KINDS[i];
    const w = Number.isFinite(ratios[k]) && ratios[k] > 0 ? ratios[k] : 0;
    const exact = (n * w) / weightSum;
    const base = Math.floor(exact);
    counts[k] = base;
    assigned += base;
    remainders.push({ kind: k, rem: exact - base, idx: i });
  }

  remainders.sort((a, b) => b.rem - a.rem || a.idx - b.idx);
  const left = n - assigned;
  for (let i = 0; i < left && i < remainders.length; i++) {
    counts[remainders[i].kind]++;
  }
  return counts;
}

export function buildTestSpawnList(world: World, cfg: TestModeConfig): ZombieKind[] {
  const count = Math.max(0, Math.min(TEST_MAX_SPAWN, Math.floor(cfg.spawnCount)));
  if (count === 0) return [];

  if (cfg.spawnMode === 'single') {
    return Array.from({ length: count }, () => cfg.singleKind);
  }

  if (cfg.spawnMode === 'random') {
    const pool = ZOMBIE_KINDS.filter((k) => cfg.randomPool[k]);
    const activePool = pool.length > 0 ? pool : ZOMBIE_KINDS;
    const out: ZombieKind[] = [];
    for (let i = 0; i < count; i++) out.push(world.rng.pick(activePool));
    return out;
  }

  // ratio mode
  const counts = computeRatioCounts(count, cfg.ratios);
  const out: ZombieKind[] = [];
  for (const k of ZOMBIE_KINDS) {
    for (let i = 0; i < counts[k]; i++) out.push(k);
  }
  // Deterministic Fisher-Yates shuffle so kinds mix across spawn points
  for (let i = out.length - 1; i > 0; i--) {
    const j = world.rng.int(i + 1);
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

export function applyTestLoadout(p: Player, cfg: TestModeConfig, refillVitals = true): void {
  let unlocked = 0;
  let firstGun: WeaponId | null = null;
  let firstAny: WeaponId | null = null;
  let firstPlace: WeaponId | null = null;

  for (let i = 0; i < WEAPON_ORDER.length; i++) {
    const w = WEAPON_ORDER[i];
    const entry = cfg.weapons[w];
    const lvl = Math.max(1, Math.min(MAX_WEAPON_LEVEL, Math.round(entry?.level ?? 1)));
    p.levels[i] = lvl;
    const def = WEAPONS[w];
    if (entry?.enabled) {
      unlocked |= 1 << i;
      p.ammo[i] = def.maxAmmo < 0 || cfg.infiniteAmmo ? -1 : maxAmmoFor(def, lvl);
      if (!firstAny) firstAny = w;
      if (!firstGun && def.kind !== 'place') firstGun = w;
      if (!firstPlace && def.kind === 'place') firstPlace = w;
    } else {
      p.ammo[i] = 0;
    }
  }

  // Fallback: always ensure at least pistol is usable if user unchecked every weapon
  if (unlocked === 0) {
    unlocked = 1;
    p.ammo[0] = -1;
    firstGun = 'pistol';
    firstAny = 'pistol';
  }

  p.unlocked = unlocked;
  const curIdx = WEAPON_ORDER.indexOf(p.weapon);
  if (curIdx < 0 || (unlocked & (1 << curIdx)) === 0) {
    p.weapon = firstGun ?? firstAny ?? 'pistol';
    p.charge = 0;
  }
  if (p.placeItem) {
    const plIdx = WEAPON_ORDER.indexOf(p.placeItem);
    if (plIdx < 0 || (unlocked & (1 << plIdx)) === 0) p.placeItem = firstPlace;
  } else {
    p.placeItem = firstPlace;
  }

  if (refillVitals) {
    p.hp = p.maxHp;
    p.burn = 0;
    if (cfg.armor === 'none') {
      p.armor = 0;
      p.armorKind = 'none';
    } else {
      p.armor = PLAYER.maxArmor;
      p.armorKind = cfg.armor;
    }
  }
}

function pickTestSpawnPoint(world: World, index: number): { x: number; y: number } {
  const spawns = world.grid.zombieSpawns;
  if (spawns.length === 0) return { x: 1.5, y: 1.5 };
  const far = spawns.filter((s) =>
    world.players.every((p) => !world.isTargetable(p) || (p.x - s.x) ** 2 + (p.y - s.y) ** 2 > 25),
  );
  const pool = far.length > 0 ? far : spawns;
  return pool[index % pool.length];
}

export function spawnTestZombies(world: World, cfg: TestModeConfig): number {
  const kinds = buildTestSpawnList(world, cfg);
  let spawnedBoss = false;
  let bossX = 0;
  let bossY = 0;
  for (let i = 0; i < kinds.length; i++) {
    const kind = kinds[i];
    const sp = pickTestSpawnPoint(world, i + world.rng.int(8));
    const jx = world.rng.range(-0.45, 0.45);
    const jy = world.rng.range(-0.45, 0.45);
    const z = world.spawnZombie(kind, sp.x + jx, sp.y + jy, 1, 1);
    resolveWalls(world.grid, z, z.radius);
    if (isBossKind(kind)) {
      spawnedBoss = true;
      bossX = z.x;
      bossY = z.y;
    }
  }
  if (world.mode.kind === 'test') {
    world.mode.totalSpawned += kinds.length;
  }
  if (spawnedBoss) {
    world.emit({ t: 'bossRoar', x: bossX, y: bossY });
  }
  return kinds.length;
}

export function clearTestZombies(world: World): void {
  world.zombies = [];
  world.hazards = [];
  world.projectiles = world.projectiles.filter((pr) => pr.owner >= 0);
}

export function applyTestConfigLive(world: World, rawCfg: TestModeConfig, refillVitals = false): void {
  const prevArmor = world.settings.test?.armor ?? 'none';
  const cfg = cloneTestConfig(rawCfg);
  world.settings.test = cfg;
  if (world.mode.kind === 'test') {
    world.mode.invincible = cfg.invincible;
    world.mode.infiniteAmmo = cfg.infiniteAmmo;
  }
  const armorChanged = cfg.armor !== prevArmor;
  for (const p of world.players) {
    if (!p.alive && (cfg.invincible || refillVitals)) {
      const s = world.grid.playerSpawns[p.slot % world.grid.playerSpawns.length];
      p.alive = true;
      p.downed = false;
      p.respawnTimer = 0;
      p.x = p.prevX = s.x;
      p.y = p.prevY = s.y;
      world.emit({ t: 'respawn', pid: p.id });
    }
    applyTestLoadout(p, cfg, refillVitals);
    if (cfg.invincible) {
      p.hp = p.maxHp;
      p.burn = 0;
    }
    if (!refillVitals && armorChanged) {
      if (cfg.armor === 'none') {
        p.armor = 0;
        p.armorKind = 'none';
      } else {
        p.armor = PLAYER.maxArmor;
        p.armorKind = cfg.armor;
      }
    }
  }
}

export function initTestMode(world: World): TestModeState {
  const cfg = cloneTestConfig(world.settings.test);
  world.settings.test = cfg;
  const state: TestModeState = {
    kind: 'test',
    totalSpawned: 0,
    totalKills: 0,
    invincible: cfg.invincible,
    infiniteAmmo: cfg.infiniteAmmo,
  };
  for (const p of world.players) {
    applyTestLoadout(p, cfg, true);
  }
  return state;
}

export function spawnInitialTestZombies(world: World): void {
  if (world.mode.kind !== 'test') return;
  const cfg = world.settings.test ?? defaultTestConfig();
  if (cfg.spawnCount > 0) {
    spawnTestZombies(world, cfg);
  }
}

export function updateTestMode(world: World, m: TestModeState, dt: number): void {
  const cfg = world.settings.test ?? defaultTestConfig();
  for (const p of world.players) {
    if (m.invincible) {
      p.burn = 0;
      if (!p.alive || p.downed) {
        p.alive = true;
        p.downed = false;
        p.respawnTimer = 0;
        p.hp = p.maxHp;
      } else if (p.hp < p.maxHp) {
        p.hp = p.maxHp;
      }
      continue;
    }

    if (!p.alive) {
      p.respawnTimer -= dt;
      if (p.respawnTimer <= 0) {
        const s = world.grid.playerSpawns[p.slot % world.grid.playerSpawns.length];
        p.alive = true;
        p.downed = false;
        p.invuln = 1.5;
        p.x = p.prevX = s.x;
        p.y = p.prevY = s.y;
        applyTestLoadout(p, cfg, true);
        world.emit({ t: 'respawn', pid: p.id });
      }
    }
  }
}

export function onPlayerKilledTest(world: World, p: Player, by: number): void {
  p.alive = false;
  p.downed = false;
  p.deaths++;
  p.combo = 0;
  p.comboTimer = 0;
  p.respawnTimer = TEST_RESPAWN_TIME;
  world.emit({ t: 'pdeath', pid: p.id, x: p.x, y: p.y, killer: by });
}

export function onZombieKilledTest(_world: World, m: TestModeState, _z: Zombie): void {
  m.totalKills++;
}
