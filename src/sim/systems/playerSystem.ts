import { PLAYER } from '../../config/balance';
import { DUAL_WIELD_SHOTS, fireIntervalMult, perkStacks, playerSpeedMult } from '../../config/perks';
import { WEAPONS, chargeTimeFor, fireIntervalFor, isGunWeapon, mineArmTimeFor, placeHpFor } from '../../config/weapons';
import type { Grid } from '../grid';
import { OCC_NONE, TILE_FLOOR } from '../grid';
import { WEAPON_ORDER, type Player, type PlayerInput, type WeaponId } from '../types';
import type { World } from '../World';
import { circleOverlapsCell, moveCircle } from './collision';
import { fireFlame, fireHitscan, fireRail, launchProjectile } from './projectiles';

/**
 * Movement + facing only. Shared verbatim by the authoritative simulation and by client-side
 * prediction, so both produce identical results for identical inputs.
 */
export function movePlayer(grid: Grid, p: Player, input: PlayerInput, dt: number): void {
  if (!p.alive) {
    p.moving = false;
    p.vx = 0;
    p.vy = 0;
    return;
  }
  if (p.downed) {
    p.vx = 0;
    p.vy = 0;
  } else if (Math.abs(p.vx) > 0.02 || Math.abs(p.vy) > 0.02) {
    moveCircle(grid, p, p.radius, p.vx * dt, p.vy * dt);
    const damp = Math.exp(-PLAYER.knockbackDamp * dt);
    p.vx *= damp;
    p.vy *= damp;
  } else {
    p.vx = 0;
    p.vy = 0;
  }
  let mx = input.moveX;
  let my = input.moveY;
  const len = Math.hypot(mx, my);
  if (len > 1) {
    mx /= len;
    my /= len;
  }
  // A downed player crawls slowly; while a teammate is actively reviving them they cannot move.
  const locked = p.downed && p.beingRevived;
  const moving = len > 0.08 && !locked;
  if (moving) {
    const speed = p.downed ? PLAYER.speed * PLAYER.downSpeedMult : PLAYER.speed * playerSpeedMult(p.perks, p.hp / Math.max(1, p.maxHp));
    moveCircle(grid, p, p.radius, mx * speed * dt, my * speed * dt);
  }
  p.moving = moving;
  if (moving) p.walkPhase += dt * 11 * Math.min(1, len);
  // A charged grenade is released on the tick fire drops. On touch, lifting the aim stick clears
  // aimX/aimY in that same sample, so don't let the walk direction overwrite the aim facing before
  // the throw is launched.
  const chargingGrenade = p.weapon === 'grenade' && p.charge > 0;
  if (input.aimX !== 0 || input.aimY !== 0) p.angle = Math.atan2(input.aimY, input.aimX);
  else if (moving && !input.strafe && !chargingGrenade) p.angle = Math.atan2(my, mx);
}

export function hasWeapon(p: Player, i: number): boolean {
  return (p.unlocked & (1 << i)) !== 0;
}

function usable(p: Player, i: number): boolean {
  return hasWeapon(p, i) && p.ammo[i] !== 0;
}

/**
 * Dual Wield: guns fire DUAL_WIELD_SHOTS copies per trigger pull and spend that much ammo.
 * A finite weapon with only one round left fires a single shot (no free extra bullet).
 */
export function dualWieldShots(p: Player, w: WeaponId, ammo: number): number {
  if (p.downed || !isGunWeapon(w) || perkStacks(p.perks, 'dual_wield') <= 0) return 1;
  if (ammo < 0) return DUAL_WIELD_SHOTS;
  return ammo >= DUAL_WIELD_SHOTS ? DUAL_WIELD_SHOTS : 1;
}

export function switchWeapon(world: World, p: Player, w: WeaponId): void {
  if (p.weapon === w) return;
  p.weapon = w;
  p.charge = 0;
  p.cooldown = Math.max(p.cooldown, 0.12);
  if (WEAPONS[w].kind === 'place') p.placeItem = w;
  world.emit({ t: 'switch', pid: p.id, w });
}

/** Out of ammo: fall back to the strongest gun (not a placeable) that still has ammo, else the pistol. */
export function autoSwitch(world: World, p: Player): void {
  for (let i = WEAPON_ORDER.length - 1; i > 0; i--) {
    const w = WEAPON_ORDER[i];
    if (WEAPONS[w].kind !== 'place' && usable(p, i)) {
      switchWeapon(world, p, w);
      return;
    }
  }
  switchWeapon(world, p, 'pistol');
}

function cycle(world: World, p: Player, dir: 1 | -1): void {
  const n = WEAPON_ORDER.length;
  let i = WEAPON_ORDER.indexOf(p.weapon);
  for (let k = 0; k < n; k++) {
    i = (i + dir + n) % n;
    if (usable(p, i)) {
      switchWeapon(world, p, WEAPON_ORDER[i]);
      return;
    }
  }
}

/** Drop a barricade / barrel / mine in the cell in front of the player. */
export function placeItem(world: World, p: Player, w: WeaponId): boolean {
  const def = WEAPONS[w];
  const idx = WEAPON_ORDER.indexOf(w);
  if (!def.placeKind || !hasWeapon(p, idx) || p.ammo[idx] === 0) return false;
  const g = world.grid;
  const ca = Math.cos(p.angle);
  const sa = Math.sin(p.angle);
  let cx = Math.floor(p.x + ca * 0.95);
  let cy = Math.floor(p.y + sa * 0.95);
  if (cx === Math.floor(p.x) && cy === Math.floor(p.y)) {
    cx = Math.floor(p.x + ca * 1.45);
    cy = Math.floor(p.y + sa * 1.45);
  }
  if (!g.inBounds(cx, cy) || g.tile(cx, cy) !== TILE_FLOOR || g.occKind[cy * g.w + cx] !== OCC_NONE) return false;
  const solid = def.placeKind !== 'mine';
  if (solid) {
    for (const o of world.players) if (o.alive && circleOverlapsCell(o.x, o.y, o.radius * 0.9, cx, cy)) return false;
    for (const z of world.zombies) if (z.hp > 0 && circleOverlapsCell(z.x, z.y, z.radius * 0.9, cx, cy)) return false;
  }
  const id = world.newId();
  const level = p.levels[idx] ?? 1;
  const eng = perkStacks(p.perks, 'engineer');
  const hp = Math.round(placeHpFor(def, level) * (def.placeKind === 'barricade' ? 1 + 0.5 * eng : 1));
  world.placeables.push({
    id, kind: def.placeKind, cx, cy, x: cx + 0.5, y: cy + 0.5, hp, maxHp: hp,
    owner: p.id, armTimer: def.placeKind === 'mine' ? mineArmTimeFor(level) : 0, fuse: 0, fuseOwner: p.id,
  });
  g.occupy(cx, cy, id, def.placeKind);
  if (p.ammo[idx] > 0) p.ammo[idx]--;
  world.emit({ t: 'place', kind: def.placeKind, x: cx + 0.5, y: cy + 0.5 });
  if (p.ammo[idx] === 0 && p.weapon === w) autoSwitch(world, p);
  return true;
}

export function updatePlayers(world: World, getInput: (id: number) => PlayerInput, dt: number): void {
  for (const p of world.players) {
    p.invuln = Math.max(0, p.invuln - dt);
    p.hurtFlash = Math.max(0, p.hurtFlash - dt);
    p.firing += dt;
    if (p.cooldown > 0) p.cooldown -= dt;
    if (!p.alive) {
      if (p.cooldown < 0) p.cooldown = 0;
      p.charge = 0;
      p.moving = false;
      continue;
    }
    const input = getInput(p.id);
    movePlayer(world.grid, p, input, dt);

    // Downed: only a slow pistol is available (no switching, placing, or heavy weapons).
    if (p.downed) {
      p.charge = 0;
      const def = WEAPONS.pistol;
      if (input.fire && p.cooldown <= 0) {
        fireHitscan(world, p, def, 1);
        p.cooldown = fireIntervalFor(def, 1) * PLAYER.downPistolIntervalMult;
        p.firing = 0;
      } else if (p.cooldown < 0) {
        p.cooldown = 0;
      }
      continue;
    }

    // weapon selection
    if (input.weaponSlot >= 0 && input.weaponSlot < WEAPON_ORDER.length) {
      if (usable(p, input.weaponSlot)) switchWeapon(world, p, WEAPON_ORDER[input.weaponSlot]);
    }
    if (input.weaponNext) cycle(world, p, 1);
    if (input.weaponPrev) cycle(world, p, -1);

    // dedicated place button: last selected placeable, else any placeable with ammo
    if (input.place) {
      let item: WeaponId | null = p.placeItem;
      if (!item || p.ammo[WEAPON_ORDER.indexOf(item)] === 0) {
        item = null;
        for (const w of ['barricade', 'barrel', 'mine'] as const) {
          if (usable(p, WEAPON_ORDER.indexOf(w))) {
            item = w;
            break;
          }
        }
      }
      if (item) placeItem(world, p, item);
    }

    const def = WEAPONS[p.weapon];
    const idx = WEAPON_ORDER.indexOf(p.weapon);
    const level = p.levels[idx];
    if (def.kind === 'rail') {
      if (input.fire && p.ammo[idx] !== 0 && p.cooldown <= 0) {
        if (p.charge === 0) world.emit({ t: 'charge', pid: p.id });
        p.charge = Math.min(1, p.charge + dt / chargeTimeFor(def, level));
        if (p.charge >= 1) {
          const shots = dualWieldShots(p, 'railgun', p.ammo[idx]);
          for (let k = 0; k < shots; k++) fireRail(world, p, def, level);
          p.charge = 0;
          p.cooldown = fireIntervalFor(def, level) * fireIntervalMult(p.perks);
          p.firing = 0;
          if (p.ammo[idx] > 0) p.ammo[idx] = Math.max(0, p.ammo[idx] - shots);
          if (p.ammo[idx] === 0) autoSwitch(world, p);
        }
      } else {
        if (p.cooldown < 0) p.cooldown = 0;
        p.charge = Math.max(0, p.charge - dt * 3);
        if (input.fire && p.ammo[idx] === 0 && p.cooldown <= 0) {
          world.emit({ t: 'empty', pid: p.id });
          autoSwitch(world, p);
        }
      }
      continue;
    }
    if (def.kind === 'projectile' && def.projectile === 'grenade') {
      if (!input.fire) {
        // Release throws with the charge built up so far (a quick tap still lobs a short one).
        if (p.charge > 0) {
          if (p.ammo[idx] !== 0) {
            launchProjectile(world, p, def, level, p.charge);
            p.cooldown = fireIntervalFor(def, level) * fireIntervalMult(p.perks);
            p.firing = 0;
            if (p.ammo[idx] > 0) p.ammo[idx]--;
            if (p.ammo[idx] === 0) autoSwitch(world, p);
          } else {
            autoSwitch(world, p);
          }
          p.charge = 0;
        }
        if (p.cooldown < 0) p.cooldown = 0;
        continue;
      }
      if (p.cooldown > 0) continue;
      if (p.ammo[idx] === 0) {
        p.charge = 0;
        world.emit({ t: 'empty', pid: p.id });
        autoSwitch(world, p);
        p.cooldown = 0.25;
        continue;
      }
      if (p.charge === 0) world.emit({ t: 'charge', pid: p.id });
      p.charge = Math.min(1, p.charge + dt / chargeTimeFor(def, level));
      if (p.charge >= 1) {
        // Full charge auto-releases at the capped max throw speed (also keeps auto-fire working).
        launchProjectile(world, p, def, level, 1);
        p.charge = 0;
        p.cooldown = fireIntervalFor(def, level) * fireIntervalMult(p.perks);
        p.firing = 0;
        if (p.ammo[idx] > 0) p.ammo[idx]--;
        if (p.ammo[idx] === 0) autoSwitch(world, p);
      }
      continue;
    }
    if (!input.fire) {
      if (p.cooldown < 0) p.cooldown = 0;
      continue;
    }
    if (p.cooldown > 0) continue;
    if (p.ammo[idx] === 0) {
      world.emit({ t: 'empty', pid: p.id });
      autoSwitch(world, p);
      p.cooldown = 0.25;
      continue;
    }
    const shots = dualWieldShots(p, p.weapon, p.ammo[idx]);
    switch (def.kind) {
      case 'hitscan':
        for (let k = 0; k < shots; k++) fireHitscan(world, p, def, level);
        break;
      case 'projectile':
        for (let k = 0; k < shots; k++) launchProjectile(world, p, def, level, p.charge);
        break;
      case 'flame':
        for (let k = 0; k < shots; k++) fireFlame(world, p, def, level);
        break;
      case 'place':
        // placing with the fire button; the item handles its own ammo
        placeItem(world, p, p.weapon);
        p.cooldown = fireIntervalFor(def, level);
        continue;
    }
    p.cooldown += fireIntervalFor(def, level) * fireIntervalMult(p.perks);
    if (p.cooldown < 0) p.cooldown = 0;
    p.firing = 0;
    if (p.ammo[idx] > 0) p.ammo[idx] = Math.max(0, p.ammo[idx] - shots);
    if (p.ammo[idx] === 0) autoSwitch(world, p);
  }
}

/** Players sharing one screen can't drift further apart than the camera can frame. */
export function applyLeash(world: World): void {
  if (world.players.length < 2) return;
  const groups = new Map<number, Player[]>();
  for (const p of world.players) {
    if (!p.alive) continue;
    const g = world.specs.get(p.id)?.group ?? p.id;
    let arr = groups.get(g);
    if (!arr) groups.set(g, (arr = []));
    arr.push(p);
  }
  for (const arr of groups.values()) {
    if (arr.length < 2) continue;
    for (const p of arr) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const o of arr) {
        if (o === p) continue;
        minX = Math.min(minX, o.x);
        maxX = Math.max(maxX, o.x);
        minY = Math.min(minY, o.y);
        maxY = Math.max(maxY, o.y);
      }
      const newW = Math.max(maxX, p.x) - Math.min(minX, p.x);
      const oldW = Math.max(maxX, p.prevX) - Math.min(minX, p.prevX);
      if (newW > PLAYER.leashW && newW > oldW) p.x = p.prevX;
      const newH = Math.max(maxY, p.y) - Math.min(minY, p.y);
      const oldH = Math.max(maxY, p.prevY) - Math.min(minY, p.prevY);
      if (newH > PLAYER.leashH && newH > oldH) p.y = p.prevY;
    }
  }
}
