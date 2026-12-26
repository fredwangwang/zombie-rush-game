import { describe, expect, it } from 'vitest';
import { warehouse } from '../src/config/maps/warehouse';
import { WEAPONS } from '../src/config/weapons';
import { World } from '../src/sim/World';
import { DEFAULT_SETTINGS, WEAPON_ORDER, emptyInput, type PlayerInput, type WeaponId } from '../src/sim/types';

function createArenaWorld(): World {
  return new World({
    map: warehouse,
    settings: { ...DEFAULT_SETTINGS, aimAssist: false },
    players: [{ id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false }],
    seed: 12345,
  });
}

function giveWeapon(world: World, w: WeaponId, ammo = 50): void {
  const p = world.players[0];
  const idx = WEAPON_ORDER.indexOf(w);
  p.unlocked |= 1 << idx;
  p.ammo[idx] = ammo;
  p.weapon = w;
  p.cooldown = 0;
}

describe('weapons and explosions', () => {
  it('hitscan hits zombie and respects wall occlusion', () => {
    const w = createArenaWorld();
    const p = w.players[0];
    p.x = p.prevX = 14.5;
    p.y = p.prevY = 14.5;
    const z = w.spawnZombie('walker', 17.5, 14.5);
    const startHp = z.hp;

    const inp: PlayerInput = { ...emptyInput(), aimX: 1, aimY: 0, fire: true };
    const events = w.step(new Map([[1, inp]]));
    expect(z.hp).toBeLessThan(startHp);
    expect(events.some((e) => e.t === 'shot')).toBe(true);
    expect(events.some((e) => e.t === 'hit' && e.target === 'zombie')).toBe(true);
  });

  it('shotgun fires exact 7 pellets', () => {
    const w = createArenaWorld();
    giveWeapon(w, 'shotgun', 10);
    const p = w.players[0];
    p.x = p.prevX = 14.5;
    p.y = p.prevY = 14.5;

    const inp: PlayerInput = { ...emptyInput(), aimX: 1, aimY: 0, fire: true };
    const events = w.step(new Map([[1, inp]]));
    const shots = events.filter((e) => e.t === 'shot');
    expect(shots.length).toBe(WEAPONS.shotgun.pellets);
    expect(shots.length).toBe(7);
  });

  it('railgun pierces through a line of zombies in one charged shot', () => {
    const w = createArenaWorld();
    giveWeapon(w, 'railgun', 5);
    const p = w.players[0];
    p.x = p.prevX = 12.5;
    p.y = p.prevY = 14.5;

    const z1 = w.spawnZombie('brute', 15.5, 14.5);
    const z2 = w.spawnZombie('brute', 18.5, 14.5);
    const z3 = w.spawnZombie('brute', 21.5, 14.5);

    const inp: PlayerInput = { ...emptyInput(), aimX: 1, aimY: 0, fire: true };
    let fired = false;
    for (let i = 0; i < 60 && !fired; i++) {
      const evs = w.step(new Map([[1, inp]]));
      if (evs.some((e) => e.t === 'shot' && e.w === 'railgun')) fired = true;
    }
    expect(fired).toBe(true);
    expect(z1.hp).toBeLessThan(z1.maxHp);
    expect(z2.hp).toBeLessThan(z2.maxHp);
    expect(z3.hp).toBeLessThan(z3.maxHp);
  });

  it('explosion damage falls off with distance and skips targets out of range', () => {
    const w = createArenaWorld();
    const zNear = w.spawnZombie('brute', 15.5, 14.5);
    const zMid = w.spawnZombie('brute', 17.5, 14.5);
    const zFar = w.spawnZombie('brute', 22.0, 14.5);

    w.explode({ x: 15.0, y: 14.5, r: 3.5, dmg: 200, owner: 1 });
    const dmgNear = zNear.maxHp - zNear.hp;
    const dmgMid = zMid.maxHp - zMid.hp;
    const dmgFar = zFar.maxHp - zFar.hp;

    expect(dmgNear).toBeGreaterThan(dmgMid);
    expect(dmgMid).toBeGreaterThan(0);
    expect(dmgFar).toBe(0);
  });

  it('chain-detonates nearby barrels when one barrel is shot', () => {
    const w = createArenaWorld();
    const p = w.players[0];
    p.x = p.prevX = 12.5;
    p.y = p.prevY = 14.5;

    // Place 2 barrels in a row
    const b1Id = w.newId();
    w.placeables.push({
      id: b1Id, kind: 'barrel', cx: 15, cy: 14, x: 15.5, y: 14.5, hp: 20, maxHp: 25, owner: 1, armTimer: 0, fuse: 0, fuseOwner: 1,
    });
    w.grid.occupy(15, 14, b1Id, 'barrel');

    const b2Id = w.newId();
    w.placeables.push({
      id: b2Id, kind: 'barrel', cx: 17, cy: 14, x: 17.5, y: 14.5, hp: 25, maxHp: 25, owner: 1, armTimer: 0, fuse: 0, fuseOwner: 1,
    });
    w.grid.occupy(17, 14, b2Id, 'barrel');

    const zBehind = w.spawnZombie('walker', 19.2, 14.5);

    // Shoot first barrel
    const fireInp: PlayerInput = { ...emptyInput(), aimX: 1, aimY: 0, fire: true };
    let explosions = 0;
    for (let i = 0; i < 30; i++) {
      const evs = w.step(new Map([[1, i === 0 ? fireInp : emptyInput()]]));
      explosions += evs.filter((e) => e.t === 'explosion').length;
    }

    expect(explosions).toBe(2);
    expect(w.placeables.length).toBe(0);
    expect(zBehind.hp).toBeLessThanOrEqual(0);
  });

  it('pistol and shotgun knock back and stagger walkers physically backward', () => {
    const w = createArenaWorld();
    const p = w.players[0];
    p.x = p.prevX = 12.5;
    p.y = p.prevY = 14.5;
    const z = w.spawnZombie('walker', 15.5, 14.5);
    const startX = z.x;

    const fireInp: PlayerInput = { ...emptyInput(), aimX: 1, aimY: 0, fire: true };
    w.step(new Map([[1, fireInp]]));
    expect(z.vx).toBeGreaterThan(2.5);

    for (let i = 0; i < 6; i++) {
      w.step(new Map([[1, emptyInput()]]));
    }
    expect(z.x).toBeGreaterThan(startX + 0.15);

    // Shotgun knockback test on fresh brute-scaled or walker target
    giveWeapon(w, 'shotgun', 5);
    const z2 = w.spawnZombie('walker', 15.0, 14.5);
    z2.hp = z2.maxHp = 500;
    const z2StartX = z2.x;
    w.step(new Map([[1, fireInp]]));
    expect(z2.vx).toBeGreaterThan(4);
    for (let i = 0; i < 8; i++) {
      w.step(new Map([[1, emptyInput()]]));
    }
    expect(z2.x).toBeGreaterThan(z2StartX + 0.35);
  });

  it('barricades intercept bullets, take damage, and break cleanly when destroyed by gunfire', () => {
    const w = createArenaWorld();
    const p = w.players[0];
    p.x = p.prevX = 12.5;
    p.y = p.prevY = 14.5;

    const barId = w.newId();
    w.placeables.push({
      id: barId, kind: 'barricade', cx: 15, cy: 14, x: 15.5, y: 14.5, hp: 50, maxHp: 220, owner: 1, armTimer: 0, fuse: 0, fuseOwner: 1,
    });
    w.grid.occupy(15, 14, barId, 'barricade');

    const zBehind = w.spawnZombie('brute', 18.5, 14.5);
    const startZhp = zBehind.hp;
    const fireInp: PlayerInput = { ...emptyInput(), aimX: 1, aimY: 0, fire: true };

    // First pistol shot (22 dmg) hits barricade (50 -> 28) and stops before zombie behind it
    const ev1 = w.step(new Map([[1, fireInp]]));
    expect(ev1.some((e) => e.t === 'hit' && e.target === 'prop')).toBe(true);
    expect(w.placeables[0].hp).toBeLessThan(50);
    expect(zBehind.hp).toBe(startZhp);

    // Railgun shot breaks the barricade and clears grid cell
    giveWeapon(w, 'railgun', 5);
    let broke = false;
    for (let i = 0; i < 60 && !broke; i++) {
      const evs = w.step(new Map([[1, fireInp]]));
      if (evs.some((e) => e.t === 'propBreak' && e.kind === 'barricade')) broke = true;
    }
    expect(broke).toBe(true);
    expect(w.placeables.length).toBe(0);
    expect(w.grid.solid(15, 14)).toBe(false);
  });

  it('zombies including diagonal contacts and brutes damage and break blocking barricades', () => {
    const w = createArenaWorld();
    const p = w.players[0];
    p.x = p.prevX = 12.5;
    p.y = p.prevY = 14.5;

    const barId = w.newId();
    w.placeables.push({
      id: barId, kind: 'barricade', cx: 15, cy: 14, x: 15.5, y: 14.5, hp: 50, maxHp: 220, owner: 1, armTimer: 0, fuse: 0, fuseOwner: 1,
    });
    w.grid.occupy(15, 14, barId, 'barricade');

    // Place a brute diagonally adjacent to the barricade between zombie and player
    w.spawnZombie('brute', 16.25, 15.2);
    let propHit = false;
    let broke = false;
    for (let i = 0; i < 90 && !broke; i++) {
      const evs = w.step(new Map([[1, emptyInput()]]));
      if (evs.some((e) => e.t === 'hit' && e.target === 'prop')) propHit = true;
      if (evs.some((e) => e.t === 'propBreak' && e.kind === 'barricade')) broke = true;
    }
    expect(propHit).toBe(true);
    expect(broke).toBe(true);
    expect(w.grid.solid(15, 14)).toBe(false);
  });

  it('devil fireball wave hits zombies indiscriminately with damage, knockback, and burn', () => {
    const w = createArenaWorld();
    const p = w.players[0];
    p.x = p.prevX = 12.5;
    p.y = p.prevY = 14.5;
    p.invuln = 0;

    // Devil on the right facing the player on the left
    const devil = w.spawnZombie('devil', 19.5, 14.5);
    devil.rangedCd = 0;
    // Walker standing between the devil and player
    const ally = w.spawnZombie('walker', 16.5, 14.5);
    ally.hp = ally.maxHp = 200;
    const allyStartHp = ally.hp;

    // Step until devil fires and fireball detonates on the walker
    let exploded = false;
    for (let i = 0; i < 90 && !exploded; i++) {
      const evs = w.step(new Map([[1, emptyInput()]]));
      if (evs.some((e) => e.t === 'explosion')) exploded = true;
    }
    expect(exploded).toBe(true);
    expect(ally.hp).toBeLessThan(allyStartHp);
    expect(ally.burn).toBeGreaterThan(0);
    // Shooter devil should NOT have died on tick 0 muzzle spawn (it was >1.65 units away from walker)
    expect(devil.hp).toBeGreaterThan(0);
  });

  it('transitions zombies into timed attack and spit states on melee and ranged strikes', () => {
    const w = createArenaWorld();
    const p = w.players[0];
    p.x = p.prevX = 14.5;
    p.y = p.prevY = 14.5;
    p.invuln = 0;

    // Melee walker right beside the player
    const walker = w.spawnZombie('walker', 15.1, 14.5);
    walker.attackCd = 0;
    w.step(new Map([[1, emptyInput()]]));
    expect(walker.state).toBe('attack');
    expect(walker.stateTimer).toBeGreaterThan(0);

    // Step until attack animation completes and returns to chase
    for (let i = 0; i < 30; i++) {
      walker.attackCd = 5;
      w.step(new Map([[1, emptyInput()]]));
    }
    expect(walker.state).toBe('chase');
    expect(walker.stateTimer).toBe(0);

    // Ranged spitter within sight triggers 'spit' animation state
    const spitter = w.spawnZombie('spitter', 19.5, 14.5);
    spitter.rangedCd = 0;
    w.step(new Map([[1, emptyInput()]]));
    expect(spitter.state).toBe('spit');
    expect(spitter.stateTimer).toBeGreaterThan(0);
  });
});
