import { describe, expect, it } from 'vitest';
import { DT } from '../src/config/balance';
import { warehouse } from '../src/config/maps/warehouse';
import { WEAPONS } from '../src/config/weapons';
import { isZombieImmune } from '../src/config/zombies';
import { World } from '../src/sim/World';
import { fireFlame } from '../src/sim/systems/projectiles';
import { DEFAULT_SETTINGS, emptyInput } from '../src/sim/types';

function createWorld(): World {
  return new World({
    map: warehouse,
    settings: { ...DEFAULT_SETTINGS, aimAssist: false },
    players: [{ id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false }],
    seed: 12345,
  });
}

describe('boss immunities', () => {
  it('declares the intended immunity sets per boss kind', () => {
    expect(isZombieImmune('overlord', 'explosion')).toBe(true);
    expect(isZombieImmune('overlord', 'burn')).toBe(true);
    expect(isZombieImmune('overlord', 'poison')).toBe(false);

    expect(isZombieImmune('matriarch', 'poison')).toBe(true);
    expect(isZombieImmune('matriarch', 'explosion')).toBe(false);
    expect(isZombieImmune('matriarch', 'burn')).toBe(false);

    for (const kind of ['walker', 'runner', 'brute', 'bloater', 'spitter', 'devil', 'boss'] as const) {
      expect(isZombieImmune(kind, 'explosion')).toBe(false);
      expect(isZombieImmune(kind, 'burn')).toBe(false);
      expect(isZombieImmune(kind, 'poison')).toBe(false);
    }
  });

  it('overlord takes no explosion damage, knockback, or napalm burn', () => {
    const w = createWorld();
    const p = w.players[0];
    p.x = p.prevX = 12.5;
    p.y = p.prevY = 14.5;
    p.perks.napalm = 2;

    const overlord = w.spawnZombie('overlord', 20.5, 14.5);
    const matriarch = w.spawnZombie('matriarch', 21.5, 14.5);
    const walker = w.spawnZombie('walker', 19.5, 14.5);
    const hp = { overlord: overlord.hp, matriarch: matriarch.hp, walker: walker.hp };

    w.explode({ x: 20.5, y: 14.5, r: 3, dmg: 50, owner: p.id, playerDmg: 0 });

    expect(overlord.hp).toBe(hp.overlord);
    expect(overlord.vx).toBe(0);
    expect(overlord.vy).toBe(0);
    expect(overlord.burn).toBe(0);

    expect(matriarch.hp).toBeLessThan(hp.matriarch);
    expect(matriarch.burn).toBeGreaterThan(0);
    expect(walker.hp).toBeLessThan(hp.walker);
    expect(walker.burn).toBeGreaterThan(0);
  });

  it('flamer direct damage still hits the overlord but never sets it burning', () => {
    const w = createWorld();
    const p = w.players[0];
    p.x = p.prevX = 18.5;
    p.y = p.prevY = 14.5;
    p.angle = 0;

    const overlord = w.spawnZombie('overlord', 20.0, 14.5);
    const walker = w.spawnZombie('walker', 20.0, 14.6);
    const hp = { overlord: overlord.hp, walker: walker.hp };

    fireFlame(w, p, WEAPONS.flamer, 1);

    expect(overlord.hp).toBeLessThan(hp.overlord);
    expect(overlord.burn).toBe(0);
    expect(walker.hp).toBeLessThan(hp.walker);
    expect(walker.burn).toBeGreaterThan(0);
  });

  it('overlord ignores burn ticks while other zombies keep burning', () => {
    const w = createWorld();
    const p = w.players[0];
    p.x = p.prevX = 12.5;
    p.y = p.prevY = 14.5;

    const overlord = w.spawnZombie('overlord', 20.5, 14.5);
    const matriarch = w.spawnZombie('matriarch', 21.5, 14.5);
    const walker = w.spawnZombie('walker', 19.5, 14.5);

    w.burnZombie(overlord, 3, p.id);
    w.burnZombie(matriarch, 3, p.id);
    w.burnZombie(walker, 3, p.id);
    expect(overlord.burn).toBe(0);
    expect(matriarch.burn).toBe(3);
    expect(walker.burn).toBe(3);

    // Defense in depth: even a directly-forced burn must not tick on the Overlord.
    overlord.burn = 2;
    const hp = { overlord: overlord.hp, matriarch: matriarch.hp, walker: walker.hp };
    w.step(new Map([[1, emptyInput()]]));

    expect(overlord.hp).toBe(hp.overlord);
    expect(overlord.burn).toBe(0);
    expect(matriarch.hp).toBeCloseTo(hp.matriarch - 16 * DT, 5);
    expect(walker.hp).toBeCloseTo(hp.walker - 16 * DT, 5);
  });

  it('acid pools poison zombies, but the matriarch ignores the poison channel', () => {
    const w = createWorld();
    const p = w.players[0];
    p.x = p.prevX = 12.5;
    p.y = p.prevY = 14.5;

    const matriarch = w.spawnZombie('matriarch', 20.5, 14.5);
    const overlord = w.spawnZombie('overlord', 21.5, 14.5);
    const walker = w.spawnZombie('walker', 19.5, 14.5);
    w.hazards.push({ id: w.newId(), kind: 'acid', x: 20.5, y: 14.5, radius: 3, life: 1, maxLife: 1 });
    const hp = { matriarch: matriarch.hp, overlord: overlord.hp, walker: walker.hp };

    w.step(new Map([[1, emptyInput()]]));

    expect(matriarch.hp).toBe(hp.matriarch);
    expect(overlord.hp).toBeCloseTo(hp.overlord - 11 * DT, 5);
    expect(walker.hp).toBeCloseTo(hp.walker - 11 * DT, 5);

    // Direct poison-typed damage (and its knockback) is ignored too; ordinary damage still lands.
    const hpAfterPool = matriarch.hp;
    w.damageZombie(matriarch, 100, p.id, 5, 5, true, 'poison');
    expect(matriarch.hp).toBe(hpAfterPool);
    expect(matriarch.vx).toBe(0);
    expect(matriarch.vy).toBe(0);
    w.damageZombie(matriarch, 100, p.id, 0, 0, true, 'explosion');
    expect(matriarch.hp).toBe(hpAfterPool - 100);
  });
});
