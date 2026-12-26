import { DEATHMATCH, PLAYER } from '../../config/balance';
import { WEAPONS } from '../../config/weapons';
import { WEAPON_ORDER, type DeathmatchState, type Player, type WeaponId } from '../types';
import type { World } from '../World';

const DM_WEAPONS: readonly WeaponId[] = [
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

function spawnWeaponCrate(world: World, index: number): void {
  const sp = world.grid.weaponSpawns[index];
  if (!sp) return;
  const w = world.rng.pick(DM_WEAPONS);
  world.spawnPickup('weapon', sp.x, sp.y, w, -1, index);
}

export function initDeathmatch(world: World): DeathmatchState {
  const crateTimers = world.grid.weaponSpawns.map(() => 0);
  for (let i = 0; i < crateTimers.length; i++) spawnWeaponCrate(world, i);
  return {
    kind: 'deathmatch',
    timeLeft: world.settings.timeLimit,
    killLimit: world.settings.killLimit,
    winner: -1,
    zombieTimer: DEATHMATCH.zombieInterval,
    crateTimers,
  };
}

function resolveLeader(world: World): number {
  let best: Player | null = null;
  let tied = false;
  for (const p of world.players) {
    if (!best || p.kills > best.kills || (p.kills === best.kills && p.score > best.score)) {
      best = p;
      tied = false;
    } else if (p.kills === best.kills && p.score === best.score) {
      tied = true;
    }
  }
  return best && !tied ? best.id : -1;
}

export function updateDeathmatch(world: World, m: DeathmatchState, dt: number): void {
  m.timeLeft = Math.max(0, m.timeLeft - dt);

  // Player respawns
  for (const p of world.players) {
    if (p.alive) continue;
    p.respawnTimer -= dt;
    if (p.respawnTimer <= 0) {
      const sp = world.pickSpawn(p.id);
      p.alive = true;
      p.downed = false;
      p.hp = p.maxHp;
      p.armor = 0;
      p.armorKind = 'none';
      p.invuln = PLAYER.spawnInvuln;
      p.x = p.prevX = sp.x;
      p.y = p.prevY = sp.y;
      p.weapon = 'pistol';
      p.placeItem = null;
      p.unlocked = 1;
      p.ammo = WEAPON_ORDER.map((w) => (WEAPONS[w].maxAmmo < 0 ? -1 : 0));
      p.charge = 0;
      p.burn = 0;
      world.emit({ t: 'respawn', pid: p.id });
    }
  }

  // Weapon crate respawns
  for (let i = 0; i < m.crateTimers.length; i++) {
    if (m.crateTimers[i] <= 0) continue;
    m.crateTimers[i] -= dt;
    if (m.crateTimers[i] <= 0) {
      m.crateTimers[i] = 0;
      spawnWeaponCrate(world, i);
    }
  }

  // Optional zombie interference
  if (world.settings.zombiesInDeathmatch && world.grid.zombieSpawns.length > 0) {
    m.zombieTimer -= dt;
    if (m.zombieTimer <= 0 && world.zombies.length < DEATHMATCH.zombieCap) {
      const sp = world.rng.pick(world.grid.zombieSpawns);
      const kind = world.rng.pick(['walker', 'walker', 'runner', 'bloater'] as const);
      world.spawnZombie(kind, sp.x, sp.y, 0.85, 1);
      m.zombieTimer = DEATHMATCH.zombieInterval;
    }
  }

  // Time limit
  if (m.timeLeft <= 0) {
    m.winner = resolveLeader(world);
    world.gameOver = true;
    world.emit({ t: 'gameOver', winner: m.winner });
  }
}

export function onPlayerKilledDM(world: World, m: DeathmatchState, p: Player, by: number): void {
  p.alive = false;
  p.downed = false;
  p.deaths++;
  p.respawnTimer = PLAYER.respawnTime;
  p.combo = 0;
  p.comboTimer = 0;
  world.emit({ t: 'pdeath', pid: p.id, x: p.x, y: p.y, killer: by });

  if (by >= 0 && by !== p.id) {
    const killer = world.getPlayer(by);
    if (killer) {
      killer.kills++;
      killer.score += 100;
      world.emit({ t: 'kill', killer: by, victim: p.id });
      if (killer.kills >= m.killLimit) {
        m.winner = killer.id;
        world.gameOver = true;
        world.emit({ t: 'gameOver', winner: killer.id });
      }
    }
  }
}
