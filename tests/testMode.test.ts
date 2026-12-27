import { describe, expect, it } from 'vitest';
import { getMap } from '../src/config/maps';
import { WEAPONS, maxAmmoFor } from '../src/config/weapons';
import { decodeSnapshot, encodeSnapshot } from '../src/net/codec';
import {
  applyTestConfigLive,
  clearTestZombies,
  computeRatioCounts,
  defaultTestConfig,
  spawnTestZombies,
} from '../src/sim/modes/testMode';
import { placeItem } from '../src/sim/systems/playerSystem';
import { DEFAULT_SETTINGS, WEAPON_ORDER, ZOMBIE_KINDS, emptyInput, type TestModeConfig, type ZombieKind } from '../src/sim/types';
import { World } from '../src/sim/World';

function makeTestWorld(cfg: TestModeConfig, seed = 42): World {
  return new World({
    map: getMap('warehouse'),
    settings: { ...DEFAULT_SETTINGS, mode: 'test', mapId: 'warehouse', test: cfg },
    players: [{ id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false }],
    seed,
  });
}

describe('test mode', () => {
  it('enables only selected weapons with exact levels and armor', () => {
    const cfg = defaultTestConfig();
    for (const w of WEAPON_ORDER) cfg.weapons[w] = { enabled: false, level: 1 };
    cfg.weapons.shotgun = { enabled: true, level: 4 };
    cfg.weapons.railgun = { enabled: true, level: 3 };
    cfg.weapons.barricade = { enabled: true, level: 2 };
    cfg.armor = 'thorns';
    cfg.spawnCount = 0;

    const world = makeTestWorld(cfg);
    const p = world.players[0];

    expect(world.mode.kind).toBe('test');
    expect(p.weapon).toBe('shotgun');
    expect(p.placeItem).toBe('barricade');
    expect(p.armorKind).toBe('thorns');
    expect(p.armor).toBe(100);

    const shotIdx = WEAPON_ORDER.indexOf('shotgun');
    const railIdx = WEAPON_ORDER.indexOf('railgun');
    const barIdx = WEAPON_ORDER.indexOf('barricade');
    const pistolIdx = WEAPON_ORDER.indexOf('pistol');

    expect((p.unlocked & (1 << shotIdx)) !== 0).toBe(true);
    expect((p.unlocked & (1 << railIdx)) !== 0).toBe(true);
    expect((p.unlocked & (1 << barIdx)) !== 0).toBe(true);
    expect((p.unlocked & (1 << pistolIdx)) !== 0).toBe(false);

    expect(p.levels[shotIdx]).toBe(4);
    expect(p.levels[railIdx]).toBe(3);
    expect(p.levels[barIdx]).toBe(2);
    expect(p.ammo[shotIdx]).toBe(maxAmmoFor(WEAPONS.shotgun, 4));
    expect(p.ammo[pistolIdx]).toBe(0);
  });

  it('falls back to pistol when all weapons are unchecked and supports infinite placeable ammo', () => {
    const cfg = defaultTestConfig();
    for (const w of WEAPON_ORDER) cfg.weapons[w] = { enabled: false, level: 1 };
    cfg.spawnCount = 0;

    const world = makeTestWorld(cfg);
    expect(world.players[0].weapon).toBe('pistol');
    expect(world.players[0].unlocked).toBe(1);

    // Enable infinite ammo + barricade and place one without depleting ammo
    cfg.weapons.barricade = { enabled: true, level: 3 };
    cfg.infiniteAmmo = true;
    applyTestConfigLive(world, cfg, true);
    const p = world.players[0];
    const barIdx = WEAPON_ORDER.indexOf('barricade');
    expect(p.ammo[barIdx]).toBe(-1);

    p.x = 14.5;
    p.y = 14.5;
    p.angle = 0;
    expect(placeItem(world, p, 'barricade')).toBe(true);
    expect(p.ammo[barIdx]).toBe(-1);
    expect(world.placeables.length).toBe(1);
  });

  it('allocates zombies proportionally in ratio mode using largest-remainder', () => {
    const counts = computeRatioCounts(20, {
      walker: 50,
      runner: 25,
      brute: 0,
      bloater: 0,
      spitter: 0,
      devil: 25,
      boss: 0,
      matriarch: 0,
      overlord: 0,
    });
    expect(counts.walker).toBe(10);
    expect(counts.runner).toBe(5);
    expect(counts.devil).toBe(5);
    expect(counts.boss).toBe(0);

    const cfg = defaultTestConfig();
    cfg.spawnMode = 'ratio';
    cfg.spawnCount = 20;
    cfg.ratios = {
      walker: 50,
      runner: 25,
      brute: 0,
      bloater: 0,
      spitter: 0,
      devil: 25,
      boss: 0,
      matriarch: 0,
      overlord: 0,
    };

    const world = makeTestWorld(cfg);
    expect(world.zombies.length).toBe(20);
    const byKind = Object.fromEntries(ZOMBIE_KINDS.map((k) => [k, 0])) as Record<ZombieKind, number>;
    for (const z of world.zombies) byKind[z.kind]++;
    expect(byKind.walker).toBe(10);
    expect(byKind.runner).toBe(5);
    expect(byKind.devil).toBe(5);
    expect(byKind.boss).toBe(0);
  });

  it('spawns zombies in random and single-kind modes and clears cleanly', () => {
    const cfg = defaultTestConfig();
    cfg.spawnMode = 'single';
    cfg.singleKind = 'devil';
    cfg.spawnCount = 12;

    const world = makeTestWorld(cfg);
    expect(world.zombies.length).toBe(12);
    expect(world.zombies.every((z) => z.kind === 'devil')).toBe(true);

    clearTestZombies(world);
    expect(world.zombies.length).toBe(0);

    cfg.spawnMode = 'random';
    cfg.spawnCount = 25;
    for (const k of ZOMBIE_KINDS) cfg.randomPool[k] = false;
    cfg.randomPool.spitter = true;
    cfg.randomPool.brute = true;

    const spawned = spawnTestZombies(world, cfg);
    expect(spawned).toBe(25);
    expect(world.zombies.length).toBe(25);
    expect(world.zombies.every((z) => z.kind === 'spitter' || z.kind === 'brute')).toBe(true);
    expect(world.zombies.some((z) => z.kind === 'spitter')).toBe(true);
    expect(world.zombies.some((z) => z.kind === 'brute')).toBe(true);
  });

  it('prevents all damage when invincible and respawns when vulnerable', () => {
    const cfg = defaultTestConfig();
    cfg.spawnCount = 0;
    cfg.invincible = true;
    cfg.armor = 'kevlar';

    const world = makeTestWorld(cfg);
    const p = world.players[0];
    p.invuln = 0;
    world.damagePlayer(p, 999, -1, true);
    expect(p.hp).toBe(100);
    expect(p.armor).toBe(100);
    expect(p.alive).toBe(true);

    // Disable invincibility live, kill player, verify auto-respawn
    cfg.invincible = false;
    applyTestConfigLive(world, cfg, false);
    p.invuln = 0;
    world.damagePlayer(p, 500, -1, true);
    expect(p.alive).toBe(false);
    expect(world.gameOver).toBe(false);

    const inputs = new Map([[1, emptyInput()]]);
    for (let i = 0; i < 180; i++) world.step(inputs);
    expect(p.alive).toBe(true);
    expect(p.hp).toBe(100);
    expect(p.armorKind).toBe('kevlar');
  });

  it('round-trips test mode state through snapshot codec', () => {
    const cfg = defaultTestConfig();
    cfg.spawnCount = 3;
    cfg.invincible = true;
    cfg.infiniteAmmo = true;
    const world = makeTestWorld(cfg);
    const bytes = encodeSnapshot(world, null);
    const decoded = decodeSnapshot(bytes);
    expect(decoded.mode.kind).toBe('test');
    if (decoded.mode.kind === 'test') {
      expect(decoded.mode.totalSpawned).toBe(3);
      expect(decoded.mode.invincible).toBe(true);
      expect(decoded.mode.infiniteAmmo).toBe(true);
    }
  });
});
