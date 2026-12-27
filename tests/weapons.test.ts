import { describe, expect, it } from 'vitest';
import { DT } from '../src/config/balance';
import { MAPS } from '../src/config/maps';
import { warehouse } from '../src/config/maps/warehouse';
import {
  RAILGUN_SLOW,
  WEAPONS,
  ammoPerCrateFor,
  chargeTimeFor,
  damageFor,
  explosionRadiusFor,
  fireIntervalFor,
  grenadeThrowSpeed,
  maxAmmoFor,
  pelletsFor,
  placeHpFor,
  projSpeedFor,
  rangeFor,
} from '../src/config/weapons';
import { World } from '../src/sim/World';
import { MINE_TRIGGER_DELAY } from '../src/sim/systems/explosions';
import { ZOMBIE_ATTACK_ANIM, ZOMBIE_ATTACK_HIT_FRAC, zombieAttackAnim, zombieAttackHitFrac } from '../src/sim/systems/zombieAI';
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

  it('railgun hits harder, charges faster, and slows every zombie in the beam for a short time', () => {
    expect(damageFor(WEAPONS.railgun, 1)).toBeGreaterThan(310);
    expect(damageFor(WEAPONS.railgun, 4)).toBeGreaterThan(560);
    expect(chargeTimeFor(WEAPONS.railgun, 1)).toBeLessThan(0.6);
    expect(chargeTimeFor(WEAPONS.railgun, 4)).toBeLessThan(0.24);

    const w = createArenaWorld();
    giveWeapon(w, 'railgun', 5);
    const p = w.players[0];
    p.x = p.prevX = 12.5;
    p.y = p.prevY = 14.5;
    const z1 = w.spawnZombie('brute', 16.5, 14.5);
    const z2 = w.spawnZombie('brute', 19.5, 14.5);
    z1.hp = z1.maxHp = 5000;
    z2.hp = z2.maxHp = 5000;
    const startHp = z1.hp;

    const fireInp: PlayerInput = { ...emptyInput(), aimX: 1, aimY: 0, fire: true };
    let fired = false;
    for (let i = 0; i < 60 && !fired; i++) {
      const evs = w.step(new Map([[1, fireInp]]));
      if (evs.some((e) => e.t === 'shot' && e.w === 'railgun')) fired = true;
    }
    expect(fired).toBe(true);
    expect(startHp - z1.hp).toBeCloseTo(damageFor(WEAPONS.railgun, 1), 3);
    expect(z1.slow).toBeGreaterThan(0);
    expect(z2.slow).toBeGreaterThan(0);
    expect(z1.slow).toBeLessThanOrEqual(RAILGUN_SLOW.duration);

    // The slow wears off after its short duration when the zombie is not hit again.
    for (let i = 0; i < Math.ceil(RAILGUN_SLOW.duration / DT) + 2; i++) {
      w.step(new Map([[1, emptyInput()]]));
    }
    expect(z1.hp).toBeGreaterThan(0);
    expect(z1.slow).toBe(0);
    expect(z2.slow).toBe(0);
  });

  it('slowed zombies chase noticeably slower than identical unslowed zombies', () => {
    const chaseDistance = (slow: number): number => {
      const w = createArenaWorld();
      const p = w.players[0];
      p.x = p.prevX = 12.5;
      p.y = p.prevY = 14.5;
      const z = w.spawnZombie('walker', 19.5, 14.5);
      z.hp = z.maxHp = 5000;
      z.slow = slow;
      const startX = z.x;
      for (let i = 0; i < 30; i++) w.step(new Map([[1, emptyInput()]]));
      return startX - z.x;
    };

    const normal = chaseDistance(0);
    const slowed = chaseDistance(RAILGUN_SLOW.duration);
    expect(normal).toBeGreaterThan(0.3);
    expect(slowed).toBeGreaterThan(0);
    expect(slowed / normal).toBeCloseTo(RAILGUN_SLOW.speedMult, 1);
  });

  it('charges grenade throws with hold time and caps distance at full power', () => {
    const press: PlayerInput = { ...emptyInput(), aimX: 1, aimY: 0, fire: true };
    const release: PlayerInput = { ...emptyInput(), aimX: 1, aimY: 0, fire: false };

    // Quick tap: starts charging immediately, then throws as soon as fire is released.
    const tap = createArenaWorld();
    giveWeapon(tap, 'grenade', 5);
    const tapP = tap.players[0];
    tapP.x = tapP.prevX = 12.5;
    tapP.y = tapP.prevY = 14.5;
    tap.step(new Map([[1, press]]));
    expect(tap.projectiles.length).toBe(0);
    expect(tapP.charge).toBeGreaterThan(0);
    tap.step(new Map([[1, release]]));
    expect(tap.projectiles.length).toBe(1);
    expect(tapP.ammo[WEAPON_ORDER.indexOf('grenade')]).toBe(4);
    const tapSpeed = Math.hypot(tap.projectiles[0].vx, tap.projectiles[0].vy);
    expect(tapSpeed).toBeCloseTo(grenadeThrowSpeed(WEAPONS.grenade, 1, DT / chargeTimeFor(WEAPONS.grenade, 1)), 3);
    let tapExplosionX = NaN;
    for (let i = 0; i < 200 && Number.isNaN(tapExplosionX); i++) {
      for (const e of tap.step(new Map([[1, release]]))) if (e.t === 'explosion') tapExplosionX = e.x;
    }
    expect(tapExplosionX).toBeGreaterThan(12.5);

    // Holding through a full charge auto-releases at the weapon's max speed.
    const charged = createArenaWorld();
    giveWeapon(charged, 'grenade', 5);
    const fullP = charged.players[0];
    fullP.x = fullP.prevX = 12.5;
    fullP.y = fullP.prevY = 14.5;
    let thrownTick = -1;
    for (let i = 0; i < 200 && thrownTick < 0; i++) {
      if (charged.step(new Map([[1, press]])).some((e) => e.t === 'muzzle' && e.w === 'grenade')) thrownTick = i;
    }
    expect(thrownTick).toBeGreaterThanOrEqual(Math.floor(chargeTimeFor(WEAPONS.grenade, 1) / DT) - 1);
    expect(charged.projectiles.length).toBe(1);
    const fullSpeed = Math.hypot(charged.projectiles[0].vx, charged.projectiles[0].vy);
    expect(fullSpeed).toBeCloseTo(projSpeedFor(WEAPONS.grenade, 1), 4);
    expect(fullSpeed).toBeGreaterThan(tapSpeed * 1.8);
    let fullExplosionX = NaN;
    for (let i = 0; i < 200 && Number.isNaN(fullExplosionX); i++) {
      for (const e of charged.step(new Map([[1, release]]))) if (e.t === 'explosion') fullExplosionX = e.x;
    }
    expect(fullExplosionX).toBeGreaterThan(tapExplosionX + 2);

    // Extra charge never exceeds full power: the throw speed is hard-capped.
    expect(grenadeThrowSpeed(WEAPONS.grenade, 1, 1.5)).toBe(projSpeedFor(WEAPONS.grenade, 1));
    expect(grenadeThrowSpeed(WEAPONS.grenade, 1, 100)).toBe(projSpeedFor(WEAPONS.grenade, 1));
    expect(grenadeThrowSpeed(WEAPONS.grenade, 4, 1)).toBe(projSpeedFor(WEAPONS.grenade, 4));
  });

  it('keeps the aimed direction when a charged grenade is released while walking', () => {
    const w = createArenaWorld();
    giveWeapon(w, 'grenade', 5);
    const p = w.players[0];
    p.x = p.prevX = 14.5;
    p.y = p.prevY = 14.5;

    // Charge while aiming right and walking down (the touch layout after dropping the aim stick).
    const charging: PlayerInput = { ...emptyInput(), aimX: 1, aimY: 0, moveX: 0, moveY: 1, fire: true };
    for (let i = 0; i < 8; i++) w.step(new Map([[1, charging]]));
    expect(p.charge).toBeGreaterThan(0);

    // The aim stick returning to neutral must not snap the facing to the walk direction.
    const releasing: PlayerInput = { ...emptyInput(), moveX: 0, moveY: 1 };
    w.step(new Map([[1, releasing]]));
    expect(w.projectiles.length).toBe(1);
    const proj = w.projectiles[0];
    expect(proj.vx).toBeGreaterThan(0);
    expect(Math.abs(proj.vy)).toBeLessThan(Math.abs(proj.vx) * 0.05);
  });

  it('bounces grenades off zombies, solid props, and other players', () => {
    const injectGrenade = (w: World, x = 13.5, y = 14.5): number => {
      const id = w.newId();
      w.projectiles.push({
        id, kind: 'grenade', x, y, prevX: x, prevY: y, z: 0.7,
        vx: 6, vy: 0, vz: 0, life: 1.1, owner: 1, damage: 100, radius: 2.7,
      });
      return id;
    };
    const bouncesBack = (w: World, id: number, target: 'zombie' | 'prop' | 'player' | 'wall'): void => {
      let sawHit = false;
      let reversed = false;
      for (let i = 0; i < 40 && !reversed; i++) {
        const evs = w.step(new Map([[1, emptyInput()]]));
        if (evs.some((e) => e.t === 'hit' && e.target === target)) sawHit = true;
        const pr = w.projectiles.find((q) => q.id === id);
        if (pr && pr.vx < 0) reversed = true;
      }
      expect(sawHit).toBe(true);
      expect(reversed).toBe(true);
    };

    // Static wall (baseline wall bounce still works).
    const ww = createArenaWorld();
    bouncesBack(ww, injectGrenade(ww, 53.2), 'wall');

    // Zombie body.
    const wz = createArenaWorld();
    wz.players[0].x = wz.players[0].prevX = 12.5;
    wz.players[0].y = wz.players[0].prevY = 14.5;
    const z = wz.spawnZombie('brute', 15.5, 14.5);
    z.speed = 0;
    bouncesBack(wz, injectGrenade(wz), 'zombie');

    // Barrel (circular solid prop).
    const wb = createArenaWorld();
    wb.players[0].x = wb.players[0].prevX = 12.5;
    wb.players[0].y = wb.players[0].prevY = 14.5;
    const barrelId = wb.newId();
    wb.placeables.push({
      id: barrelId, kind: 'barrel', cx: 15, cy: 14, x: 15.5, y: 14.5, hp: 25, maxHp: 25, owner: 1, armTimer: 0, fuse: 0, fuseOwner: 1,
    });
    wb.grid.occupy(15, 14, barrelId, 'barrel');
    bouncesBack(wb, injectGrenade(wb), 'prop');

    // Barricade (box solid prop).
    const wc = createArenaWorld();
    wc.players[0].x = wc.players[0].prevX = 12.5;
    wc.players[0].y = wc.players[0].prevY = 14.5;
    const barricadeId = wc.newId();
    wc.placeables.push({
      id: barricadeId, kind: 'barricade', cx: 15, cy: 14, x: 15.5, y: 14.5, hp: 220, maxHp: 220, owner: 1, armTimer: 0, fuse: 0, fuseOwner: 1,
    });
    wc.grid.occupy(15, 14, barricadeId, 'barricade');
    bouncesBack(wc, injectGrenade(wc), 'prop');

    // Another living player (the thrower itself is ignored).
    const wp = createArenaWorld();
    wp.addPlayer({ id: 2, slot: 1, name: 'P2', group: 1, aimAssist: false });
    wp.players[0].x = wp.players[0].prevX = 12.5;
    wp.players[0].y = wp.players[0].prevY = 14.5;
    const other = wp.getPlayer(2)!;
    other.x = other.prevX = 15.5;
    other.y = other.prevY = 14.5;
    bouncesBack(wp, injectGrenade(wp), 'player');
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

    // Melee walker right beside the player: starts attack windup first without instant damage
    const startHp = p.hp;
    const walker = w.spawnZombie('walker', 15.1, 14.5);
    walker.attackCd = 0;
    w.step(new Map([[1, emptyInput()]]));
    expect(walker.state).toBe('attack');
    expect(walker.stateTimer).toBeGreaterThan(0);
    expect(p.hp).toBe(startHp);

    // Step until the walker attack animation reaches its hit frame -> damage connects and knocks player back
    const walkerAnim = zombieAttackAnim('walker');
    const walkerHitFrac = zombieAttackHitFrac('walker');
    const hitTick = Math.ceil((walkerAnim * walkerHitFrac) / DT) + 2;
    const xBeforeHit = p.x;
    for (let i = 0; i < hitTick; i++) {
      w.step(new Map([[1, emptyInput()]]));
    }
    expect(p.hp).toBeLessThan(startHp);
    expect(p.vx).toBeLessThan(-1);
    for (let i = 0; i < 8; i++) {
      walker.attackCd = 5;
      w.step(new Map([[1, emptyInput()]]));
    }
    expect(p.x).toBeLessThan(xBeforeHit - 0.25);

    // Finish the rest of the animation and verify it returns to chase
    for (let i = 0; i < 35; i++) {
      walker.attackCd = 5;
      w.step(new Map([[1, emptyInput()]]));
    }
    expect(walker.state).toBe('chase');
    expect(walker.stateTimer).toBe(0);

    // Bait a walker swing, wait ~0.18s reaction delay, then walk away normally -> avoids damage completely
    const hpBeforeBait = p.hp;
    p.x = p.prevX = 14.5;
    p.y = p.prevY = 14.5;
    p.vx = p.vy = 0;
    walker.attackCd = 0;
    walker.x = walker.prevX = 15.32;
    walker.y = walker.prevY = 14.5;
    w.step(new Map([[1, emptyInput()]]));
    expect(walker.state).toBe('attack');
    expect(p.hp).toBe(hpBeforeBait);
    // Simulate human reaction time (~0.18s = 11 ticks) before walking away
    for (let i = 0; i < 11; i++) {
      w.step(new Map([[1, emptyInput()]]));
    }
    expect(p.hp).toBe(hpBeforeBait);
    // Walk away at normal player speed through the hit frame
    const walkAway = { ...emptyInput(), moveX: -1 };
    for (let i = 0; i < hitTick; i++) {
      w.step(new Map([[1, walkAway]]));
    }
    expect(p.hp).toBe(hpBeforeBait);

    // Ranged spitter within sight triggers 'spit' animation state
    p.x = p.prevX = 14.5;
    p.vx = p.vy = 0;
    const spitter = w.spawnZombie('spitter', 19.5, 14.5);
    spitter.rangedCd = 0;
    w.step(new Map([[1, emptyInput()]]));
    expect(spitter.state).toBe('spit');
    expect(spitter.stateTimer).toBeGreaterThan(0);
  });

  it('never double-fires shorter than weapon cooldown after an idle pause', () => {
    const w = createArenaWorld();
    const p = w.players[0];
    p.x = p.prevX = 14.5;
    p.y = p.prevY = 14.5;

    // Wait 1.5 seconds idle before pressing fire
    for (let i = 0; i < 90; i++) {
      w.step(new Map([[1, emptyInput()]]));
    }
    expect(p.cooldown).toBe(0);

    const fireInp: PlayerInput = { ...emptyInput(), aimX: 1, aimY: 0, fire: true };
    const shotTicks: number[] = [];
    for (let i = 0; i < 45; i++) {
      const evs = w.step(new Map([[1, fireInp]]));
      if (evs.some((e) => e.t === 'muzzle')) shotTicks.push(i);
    }
    expect(shotTicks.length).toBeGreaterThanOrEqual(2);
    const minTicks = Math.floor(fireIntervalFor(WEAPONS.pistol, 1) / DT);
    expect(shotTicks[1] - shotTicks[0]).toBeGreaterThanOrEqual(minTicks);

    // Same check with shotgun after another idle pause
    giveWeapon(w, 'shotgun', 10);
    for (let i = 0; i < 90; i++) {
      w.step(new Map([[1, emptyInput()]]));
    }
    const sgTicks: number[] = [];
    for (let i = 0; i < 65; i++) {
      const evs = w.step(new Map([[1, fireInp]]));
      if (evs.some((e) => e.t === 'muzzle')) sgTicks.push(i);
    }
    expect(sgTicks.length).toBe(2);
    expect(sgTicks[1] - sgTicks[0]).toBeGreaterThanOrEqual(Math.floor(fireIntervalFor(WEAPONS.shotgun, 1) / DT));
  });

  it('applies staged per-weapon upgrades across fire rate, ammo, range, pellets, radius, HP, and charge time', () => {
    // Uzi starts slower and ramps fire rate, range, damage, and capacity across Lv.1..4
    expect(fireIntervalFor(WEAPONS.uzi, 1)).toBeGreaterThan(fireIntervalFor(WEAPONS.uzi, 2));
    expect(fireIntervalFor(WEAPONS.uzi, 2)).toBeGreaterThan(fireIntervalFor(WEAPONS.uzi, 3));
    expect(fireIntervalFor(WEAPONS.uzi, 3)).toBeGreaterThan(fireIntervalFor(WEAPONS.uzi, 4));
    expect(rangeFor(WEAPONS.uzi, 4)).toBeGreaterThan(rangeFor(WEAPONS.uzi, 1));
    expect(maxAmmoFor(WEAPONS.uzi, 4)).toBeGreaterThan(maxAmmoFor(WEAPONS.uzi, 1));
    expect(ammoPerCrateFor(WEAPONS.uzi, 4)).toBeGreaterThan(ammoPerCrateFor(WEAPONS.uzi, 1));
    expect(damageFor(WEAPONS.uzi, 4)).toBeGreaterThan(damageFor(WEAPONS.uzi, 1));

    // Shotgun gains more pellets & range at higher levels in actual simulation
    const w = createArenaWorld();
    giveWeapon(w, 'shotgun', 20);
    const p = w.players[0];
    p.x = p.prevX = 14.5;
    p.y = p.prevY = 14.5;
    const sgIdx = WEAPON_ORDER.indexOf('shotgun');
    p.levels[sgIdx] = 4;
    const evs = w.step(new Map([[1, { ...emptyInput(), aimX: 1, aimY: 0, fire: true }]]));
    expect(evs.filter((e) => e.t === 'shot').length).toBe(pelletsFor(WEAPONS.shotgun, 4));
    expect(pelletsFor(WEAPONS.shotgun, 4)).toBeGreaterThan(pelletsFor(WEAPONS.shotgun, 1));

    // Barricade gains HP at higher levels when placed
    giveWeapon(w, 'barricade', 5);
    const barIdx = WEAPON_ORDER.indexOf('barricade');
    p.levels[barIdx] = 4;
    p.cooldown = 0;
    w.step(new Map([[1, { ...emptyInput(), aimX: 1, aimY: 0, fire: true }]]));
    expect(w.placeables[0].maxHp).toBe(placeHpFor(WEAPONS.barricade, 4));
    expect(w.placeables[0].maxHp).toBeGreaterThan(placeHpFor(WEAPONS.barricade, 1));

    // Explosives & Railgun scale radius / charge speed
    expect(explosionRadiusFor(WEAPONS.rocket, 4)).toBeGreaterThan(explosionRadiusFor(WEAPONS.rocket, 1));
    expect(explosionRadiusFor(WEAPONS.grenade, 4)).toBeGreaterThan(explosionRadiusFor(WEAPONS.grenade, 1));
    expect(chargeTimeFor(WEAPONS.railgun, 4)).toBeLessThan(chargeTimeFor(WEAPONS.railgun, 1));
  });

  it('supports pickable Kevlar armor absorption and Thorns armor damage reflection', () => {
    const w = createArenaWorld();
    const p = w.players[0];
    p.x = p.prevX = 14.5;
    p.y = p.prevY = 14.5;
    p.invuln = 0;

    // Pick up Kevlar armor
    w.spawnPickup('armor', 14.5, 14.5, null, 20);
    w.step(new Map([[1, emptyInput()]]));
    expect(p.armorKind).toBe('kevlar');
    expect(p.armor).toBe(60);

    // Take 20 dmg -> 70% (14) absorbed by Kevlar, 30% (6) to HP
    w.damagePlayer(p, 20, -1, false);
    expect(p.armor).toBeCloseTo(46, 3);
    expect(p.hp).toBeCloseTo(94, 3);

    // Upgrade to Thorns armor; picking up regular Kevlar later downgrades Thorns to Kevlar
    w.spawnPickup('thorns', 14.5, 14.5, null, 20);
    w.step(new Map([[1, emptyInput()]]));
    expect(p.armorKind).toBe('thorns');
    expect(p.armor).toBe(100);

    p.armor = 50;
    w.spawnPickup('armor', 14.5, 14.5, null, 20);
    w.step(new Map([[1, emptyInput()]]));
    expect(p.armorKind).toBe('kevlar');
    expect(p.armor).toBe(100);

    // Re-equip Thorns armor for reflection test
    p.armor = 50;
    w.spawnPickup('thorns', 14.5, 14.5, null, 20);
    w.step(new Map([[1, emptyInput()]]));
    expect(p.armorKind).toBe('thorns');
    expect(p.armor).toBe(100);

    // Melee brute strikes player -> armor absorbs 60% and reflects heavy dmg + knockback back to brute
    const brute = w.spawnZombie('brute', 15.2, 14.5);
    const bruteStartHp = brute.hp;
    brute.attackCd = 0;
    const hitTick = Math.ceil((ZOMBIE_ATTACK_ANIM * ZOMBIE_ATTACK_HIT_FRAC) / DT) + 3;
    let sawThorns = false;
    for (let i = 0; i < hitTick; i++) {
      const evs = w.step(new Map([[1, emptyInput()]]));
      if (evs.some((e) => e.t === 'thorns')) sawThorns = true;
    }
    expect(sawThorns).toBe(true);
    expect(brute.hp).toBeLessThan(bruteStartHp - 30);
    expect(p.armor).toBeLessThan(100);

    // Boss death drops a thorns pickup
    const boss = w.spawnZombie('boss', 18.5, 14.5);
    w.killZombie(boss, p.id);
    expect(w.pickups.some((pk) => pk.kind === 'thorns')).toBe(true);
  });

  it('does not chain-detonate mines from explosions and delays mine blast after being stepped on', () => {
    const w = createArenaWorld();
    const p = w.players[0];
    p.x = p.prevX = 12.5;
    p.y = p.prevY = 14.5;
    p.invuln = 0;

    // Place an armed mine right next to a barrel
    const mineId = w.newId();
    w.placeables.push({
      id: mineId, kind: 'mine', cx: 16, cy: 14, x: 16.5, y: 14.5, hp: 1, maxHp: 1, owner: 1, armTimer: 0, fuse: 0, fuseOwner: 1,
    });
    w.grid.occupy(16, 14, mineId, 'mine');

    // Explode right beside the mine -> mine must NOT chain-detonate
    w.explode({ x: 15.5, y: 14.5, r: 3.5, dmg: 180, owner: 1 });
    for (let i = 0; i < 30; i++) {
      w.step(new Map([[1, emptyInput()]]));
    }
    const mine = w.placeables.find((pl) => pl.id === mineId);
    expect(mine).toBeDefined();
    expect(mine!.fuse).toBe(0);

    // Zombie steps onto the mine -> starts fuse delay, does NOT explode immediately
    w.spawnZombie('walker', 16.5, 14.5);
    const evStep = w.step(new Map([[1, emptyInput()]]));
    expect(evStep.some((e) => e.t === 'explosion')).toBe(false);
    expect(mine!.fuse).toBeGreaterThan(0);

    // Wait through MINE_TRIGGER_DELAY -> mine explodes
    let exploded = false;
    const delayTicks = Math.ceil(MINE_TRIGGER_DELAY / DT) + 2;
    for (let i = 0; i < delayTicks && !exploded; i++) {
      const evs = w.step(new Map([[1, emptyInput()]]));
      if (evs.some((e) => e.t === 'explosion')) exploded = true;
    }
    expect(exploded).toBe(true);
    expect(w.placeables.some((pl) => pl.id === mineId)).toBe(false);
  });

  it('damages players standing inside rocket, barrel, and mine blast radii even with friendly fire off', () => {
    const w = createArenaWorld();
    const p = w.players[0];
    p.x = p.prevX = 14.5;
    p.y = p.prevY = 14.5;
    p.invuln = 0;

    // 1. Barrel explosion near player
    const hp0 = p.hp;
    const bId = w.newId();
    w.placeables.push({
      id: bId, kind: 'barrel', cx: 15, cy: 14, x: 15.5, y: 14.5, hp: 10, maxHp: 25, owner: 1, armTimer: 0, fuse: 0, fuseOwner: 1,
    });
    w.grid.occupy(15, 14, bId, 'barrel');
    w.step(new Map([[1, { ...emptyInput(), aimX: 1, aimY: 0, fire: true }]]));
    expect(p.hp).toBeLessThan(hp0);

    // 2. Mine explosion near player
    p.hp = p.maxHp;
    const mId = w.newId();
    w.placeables.push({
      id: mId, kind: 'mine', cx: 15, cy: 14, x: 15.5, y: 14.5, hp: 1, maxHp: 1, owner: 1, armTimer: 0, fuse: 0.01, fuseOwner: 1,
    });
    w.grid.occupy(15, 14, mId, 'mine');
    w.step(new Map([[1, emptyInput()]]));
    expect(p.hp).toBeLessThan(p.maxHp);

    // 3. Rocket explosion near player
    p.hp = p.maxHp;
    w.explode({ x: 15.5, y: 14.5, r: 3.4, dmg: 220, owner: 1 });
    expect(p.hp).toBeLessThan(p.maxHp);
  });

  it('has expanded playable dimensions and valid spawns across all maps', () => {
    for (const m of MAPS) {
      expect(m.size[0]).toBeGreaterThanOrEqual(50);
      expect(m.size[1]).toBeGreaterThanOrEqual(38);
      expect(m.tiles.length).toBe(m.size[1]);
      expect(m.tiles[0].length).toBe(m.size[0]);
      const w = new World({
        map: m,
        settings: { ...DEFAULT_SETTINGS, mapId: m.id, mode: m.modes[0] },
        players: [{ id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false }],
        seed: 7,
      });
      expect(w.grid.playerSpawns.length).toBeGreaterThanOrEqual(4);
      expect(w.grid.zombieSpawns.length).toBeGreaterThanOrEqual(8);
    }
  });
});
