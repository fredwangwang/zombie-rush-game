import { DEATHMATCH, DROPS } from '../../config/balance';
import { WEAPONS, ammoPerCrateFor, maxAmmoFor } from '../../config/weapons';
import { WEAPON_ORDER, type Zombie } from '../types';
import type { World } from '../World';
import { hasWeapon, switchWeapon } from './playerSystem';

export function maybeDrop(world: World, z: Zombie): void {
  if (world.settings.mode !== 'survival') return;
  const hasDownOrDead = world.players.length >= 2 && world.players.some((p) => !p.alive || p.downed);
  if (z.kind === 'boss') {
    world.spawnPickup('ammo', z.x - 0.5, z.y, null, DROPS.pickupLife);
    world.spawnPickup('ammo', z.x + 0.5, z.y, null, DROPS.pickupLife);
    world.spawnPickup('health', z.x, z.y + 0.5, null, DROPS.pickupLife);
    world.spawnPickup('thorns', z.x, z.y - 0.5, null, DROPS.pickupLife);
    if (hasDownOrDead) {
      world.spawnPickup('revive', z.x + 0.5, z.y - 0.5, null, DROPS.pickupLife);
    }
    return;
  }
  const r = world.rng.next();
  if (r < DROPS.ammo) {
    world.spawnPickup('ammo', z.x, z.y, null, DROPS.pickupLife);
  } else if (r < DROPS.ammo + DROPS.health) {
    world.spawnPickup('health', z.x, z.y, null, DROPS.pickupLife);
  } else if (r < DROPS.ammo + DROPS.health + DROPS.armor) {
    world.spawnPickup('armor', z.x, z.y, null, DROPS.pickupLife);
  } else if (r < DROPS.ammo + DROPS.health + DROPS.armor + DROPS.thorns) {
    world.spawnPickup('thorns', z.x, z.y, null, DROPS.pickupLife);
  } else if (hasDownOrDead && r < DROPS.ammo + DROPS.health + DROPS.armor + DROPS.thorns + DROPS.revive) {
    world.spawnPickup('revive', z.x, z.y, null, DROPS.pickupLife);
  }
}

export function updatePickups(world: World, dt: number): void {
  for (const pk of world.pickups) {
    if (pk.life === 0) continue;
    if (pk.life > 0) {
      pk.life = Math.max(0, pk.life - dt);
      if (pk.life === 0) continue;
    }

    for (const p of world.players) {
      if (!world.isTargetable(p)) continue;
      const r = p.radius + 0.55;
      if ((p.x - pk.x) ** 2 + (p.y - pk.y) ** 2 > r * r) continue;

      if (pk.kind === 'health') {
        if (p.hp >= p.maxHp) continue;
        p.hp = Math.min(p.maxHp, p.hp + DROPS.healthAmount);
        pk.life = 0;
        world.emit({ t: 'pickup', pid: p.id, kind: 'health', w: null });
        break;
      }

      if (pk.kind === 'armor') {
        if (p.armor >= p.maxArmor) continue;
        p.armor = Math.min(p.maxArmor, p.armor + DROPS.armorAmount);
        p.armorKind = 'kevlar';
        pk.life = 0;
        world.emit({ t: 'pickup', pid: p.id, kind: 'armor', w: null });
        break;
      }

      if (pk.kind === 'thorns') {
        if (p.armor >= p.maxArmor && p.armorKind === 'thorns') continue;
        p.armor = Math.min(p.maxArmor, p.armor + DROPS.thornsAmount);
        p.armorKind = 'thorns';
        pk.life = 0;
        world.emit({ t: 'pickup', pid: p.id, kind: 'thorns', w: null });
        break;
      }

      if (pk.kind === 'revive') {
        const candidates = world.players.filter((o) => o.id !== p.id && (!o.alive || o.downed));
        if (candidates.length === 0) continue;
        const target = world.rng.pick(candidates);
        const wasDead = !target.alive;
        target.alive = true;
        target.downed = false;
        target.downTimer = 0;
        target.reviveProgress = 0;
        target.beingRevived = false;
        target.hp = target.maxHp * 0.5;
        target.invuln = 2;
        target.burn = 0;
        if (wasDead) {
          target.x = target.prevX = p.x;
          target.y = target.prevY = p.y;
        }
        pk.life = 0;
        world.emit({ t: 'pickup', pid: p.id, kind: 'revive', w: null });
        world.emit({ t: 'revive', pid: target.id, by: p.id });
        break;
      }

      if (pk.kind === 'ammo') {
        let refilled = false;
        for (let i = 0; i < WEAPON_ORDER.length; i++) {
          if (!hasWeapon(p, i)) continue;
          const def = WEAPONS[WEAPON_ORDER[i]];
          if (def.maxAmmo < 0) continue;
          const cap = maxAmmoFor(def, p.levels[i]);
          if (p.ammo[i] < cap) {
            p.ammo[i] = Math.min(cap, p.ammo[i] + ammoPerCrateFor(def, p.levels[i]));
            refilled = true;
          }
        }
        if (!refilled) p.score += 25;
        pk.life = 0;
        world.emit({ t: 'pickup', pid: p.id, kind: 'ammo', w: null });
        break;
      }

      if (pk.kind === 'weapon' && pk.weapon) {
        const w = pk.weapon;
        const idx = WEAPON_ORDER.indexOf(w);
        const def = WEAPONS[w];
        const had = hasWeapon(p, idx);
        p.unlocked |= 1 << idx;
        const cap = maxAmmoFor(def, p.levels[idx]);
        if (cap > 0) {
          const add = had ? ammoPerCrateFor(def, p.levels[idx]) : def.startAmmo;
          p.ammo[idx] = Math.min(cap, p.ammo[idx] + add);
        }
        if (def.kind === 'place') {
          p.placeItem = w;
        } else if (p.weapon === 'pistol') {
          switchWeapon(world, p, w);
        }
        if (world.mode.kind === 'deathmatch' && pk.spawnIndex >= 0) {
          world.mode.crateTimers[pk.spawnIndex] = DEATHMATCH.crateRespawn;
        }
        pk.life = 0;
        world.emit({ t: 'pickup', pid: p.id, kind: 'weapon', w });
        break;
      }
    }
  }
}
