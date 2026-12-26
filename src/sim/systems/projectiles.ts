import {
  damageFor,
  explosionRadiusFor,
  knockbackFor,
  pelletsFor,
  projSpeedFor,
  rangeFor,
  spreadDegFor,
  type WeaponDef,
} from '../../config/weapons';
import type { Placeable, Player, Projectile, Zombie } from '../types';
import type { World } from '../World';
import { rayAABB, rayCircle } from './collision';
import { damagePlaceable } from './explosions';

const ASSIST_CONE = (8 * Math.PI) / 180;

function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Light aim-assist (±8° cone) for gamepad / keyboard-only players when enabled. */
function aimAngle(world: World, p: Player, range: number): number {
  const base = p.angle;
  if (!world.settings.aimAssist || !world.specs.get(p.id)?.aimAssist) return base;
  let bestAngle = base;
  let bestScore = Infinity;
  const maxR2 = range * range;

  const consider = (tx: number, ty: number) => {
    const dx = tx - p.x;
    const dy = ty - p.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < 0.04 || d2 > maxR2) return;
    const a = Math.atan2(dy, dx);
    const diff = Math.abs(angleDiff(a, base));
    if (diff > ASSIST_CONE) return;
    if (!world.grid.los(p.x, p.y, tx, ty)) return;
    const score = Math.sqrt(d2) * (0.4 + diff / ASSIST_CONE);
    if (score < bestScore) {
      bestScore = score;
      bestAngle = a;
    }
  };

  for (const z of world.zombies) if (z.hp > 0) consider(z.x, z.y);
  for (const o of world.players) if (world.bulletsHitPlayer(p.id, o)) consider(o.x, o.y);
  return bestAngle;
}

function muzzleOrigin(world: World, p: Player, angle: number, offset: number): { x: number; y: number } {
  const mx = p.x + Math.cos(angle) * offset;
  const my = p.y + Math.sin(angle) * offset;
  const mcx = Math.floor(mx);
  const mcy = Math.floor(my);
  if (world.grid.blocksBullets(mcx, mcy) || world.grid.hasSolidProp(mcx, mcy)) return { x: p.x, y: p.y };
  return { x: mx, y: my };
}

function rayPlaceable(ox: number, oy: number, dx: number, dy: number, pl: Placeable): number {
  if (pl.kind === 'barricade') {
    return rayAABB(ox, oy, dx, dy, pl.cx + 0.03, pl.cy + 0.03, pl.cx + 0.97, pl.cy + 0.97);
  }
  if (pl.kind === 'barrel') {
    return rayCircle(ox, oy, dx, dy, pl.x, pl.y, 0.42);
  }
  return -1;
}

export function fireHitscan(world: World, p: Player, def: WeaponDef, level: number): void {
  const range = rangeFor(def, level);
  const base = aimAngle(world, p, range);
  const origin = muzzleOrigin(world, p, base, def.muzzle);
  world.emit({ t: 'muzzle', pid: p.id, w: def.id, x: origin.x, y: origin.y, a: base });

  const dmg = damageFor(def, level);
  const spread = (spreadDegFor(def, level) * Math.PI) / 180;
  const pellets = pelletsFor(def, level);
  const knock = knockbackFor(def, level);

  for (let i = 0; i < pellets; i++) {
    let offset = 0;
    if (pellets > 1) {
      const slot = i / (pellets - 1) - 0.5;
      const jitter = world.rng.range(-0.4, 0.4) / pellets;
      offset = (slot + jitter) * spread;
    } else if (spread > 0) {
      offset = world.rng.range(-0.5, 0.5) * spread;
    }
    const a = base + offset;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const wallDist = world.grid.raycast(origin.x, origin.y, dx, dy, range);

    let bestT = wallDist;
    let hitZombie: Zombie | null = null;
    let hitPlayer: Player | null = null;
    let hitProp: Placeable | null = null;

    for (const z of world.zombies) {
      if (z.hp <= 0) continue;
      const t = rayCircle(origin.x, origin.y, dx, dy, z.x, z.y, z.radius + 0.08);
      if (t >= 0 && t < bestT) {
        bestT = t;
        hitZombie = z;
        hitPlayer = null;
        hitProp = null;
      }
    }

    for (const pl of world.placeables) {
      if (pl.hp <= 0 || pl.kind === 'mine') continue;
      const t = rayPlaceable(origin.x, origin.y, dx, dy, pl);
      if (t >= 0 && t < bestT) {
        bestT = t;
        hitZombie = null;
        hitPlayer = null;
        hitProp = pl;
      }
    }

    for (const o of world.players) {
      if (!world.bulletsHitPlayer(p.id, o)) continue;
      const t = rayCircle(origin.x, origin.y, dx, dy, o.x, o.y, o.radius + 0.06);
      if (t >= 0 && t < bestT) {
        bestT = t;
        hitZombie = null;
        hitPlayer = o;
        hitProp = null;
      }
    }

    const ex = origin.x + dx * bestT;
    const ey = origin.y + dy * bestT;
    world.emit({ t: 'shot', pid: p.id, w: def.id, x: origin.x, y: origin.y, ex, ey });

    if (hitZombie) {
      world.damageZombie(hitZombie, dmg, p.id, dx * knock, dy * knock);
      world.emit({ t: 'hit', x: ex, y: ey, target: 'zombie', a });
    } else if (hitProp) {
      damagePlaceable(world, hitProp, dmg, p.id);
      world.emit({ t: 'hit', x: ex, y: ey, target: 'prop', a });
    } else if (hitPlayer) {
      world.damagePlayer(hitPlayer, dmg * 0.75, p.id, false, undefined, true, dx * knock * 0.65, dy * knock * 0.65);
      world.emit({ t: 'hit', x: ex, y: ey, target: 'player', a });
    } else if (wallDist < range) {
      world.emit({ t: 'hit', x: ex, y: ey, target: 'wall', a });
    }
  }
}

export function fireRail(world: World, p: Player, def: WeaponDef, level: number): void {
  const range = rangeFor(def, level);
  const a = aimAngle(world, p, range);
  const origin = muzzleOrigin(world, p, a, def.muzzle);
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  const wallDist = world.grid.raycast(origin.x, origin.y, dx, dy, range);
  const ex = origin.x + dx * wallDist;
  const ey = origin.y + dy * wallDist;

  world.emit({ t: 'muzzle', pid: p.id, w: def.id, x: origin.x, y: origin.y, a });
  world.emit({ t: 'shot', pid: p.id, w: def.id, x: origin.x, y: origin.y, ex, ey });

  const dmg = damageFor(def, level);
  const knock = knockbackFor(def, level);
  for (const z of world.zombies) {
    if (z.hp <= 0) continue;
    const t = rayCircle(origin.x, origin.y, dx, dy, z.x, z.y, z.radius + 0.14);
    if (t >= 0 && t <= wallDist) {
      world.damageZombie(z, dmg, p.id, dx * knock, dy * knock);
      world.emit({ t: 'hit', x: origin.x + dx * t, y: origin.y + dy * t, target: 'zombie', a });
    }
  }

  for (const pl of world.placeables) {
    if (pl.hp <= 0 || pl.kind === 'mine') continue;
    const t = rayPlaceable(origin.x, origin.y, dx, dy, pl);
    if (t >= 0 && t <= wallDist) {
      damagePlaceable(world, pl, dmg, p.id);
      world.emit({ t: 'hit', x: origin.x + dx * t, y: origin.y + dy * t, target: 'prop', a });
    }
  }

  for (const o of world.players) {
    if (!world.bulletsHitPlayer(p.id, o)) continue;
    const t = rayCircle(origin.x, origin.y, dx, dy, o.x, o.y, o.radius + 0.1);
    if (t >= 0 && t <= wallDist) {
      world.damagePlayer(o, dmg * 0.65, p.id, false, undefined, true, dx * knock * 0.7, dy * knock * 0.7);
      world.emit({ t: 'hit', x: origin.x + dx * t, y: origin.y + dy * t, target: 'player', a });
    }
  }

  if (wallDist < range) world.emit({ t: 'hit', x: ex, y: ey, target: 'wall', a });
}

export function fireFlame(world: World, p: Player, def: WeaponDef, level: number): void {
  const maxR = rangeFor(def, level);
  const a = aimAngle(world, p, maxR);
  const origin = muzzleOrigin(world, p, a, def.muzzle);
  const spreadDeg = spreadDegFor(def, level);
  world.emit({ t: 'flame', pid: p.id, x: origin.x, y: origin.y, a, range: maxR, spreadDeg });

  const dmg = damageFor(def, level);
  const knock = knockbackFor(def, level);
  const halfCone = ((spreadDeg * Math.PI) / 180) * 0.6;
  const burnDur = 2.6 + level * 0.5;

  for (const z of world.zombies) {
    if (z.hp <= 0) continue;
    const dx = z.x - p.x;
    const dy = z.y - p.y;
    const d = Math.hypot(dx, dy);
    if (d > maxR + z.radius) continue;
    const diff = Math.abs(angleDiff(Math.atan2(dy, dx), a));
    if (d > 0.6 && diff > halfCone) continue;
    if (!world.grid.los(p.x, p.y, z.x, z.y)) continue;
    z.burn = Math.max(z.burn, burnDur);
    z.burnOwner = p.id;
    world.damageZombie(z, dmg, p.id, Math.cos(a) * knock, Math.sin(a) * knock, true);
    if (world.tick % 4 === 0) z.hurtFlash = Math.max(z.hurtFlash, 0.06);
  }

  for (const pl of world.placeables) {
    if (pl.hp <= 0 || pl.kind === 'mine') continue;
    const dx = pl.x - p.x;
    const dy = pl.y - p.y;
    const d = Math.hypot(dx, dy);
    if (d > maxR + 0.45) continue;
    if (Math.abs(angleDiff(Math.atan2(dy, dx), a)) > halfCone) continue;
    if (!world.grid.los(p.x, p.y, pl.x, pl.y)) continue;
    damagePlaceable(world, pl, pl.kind === 'barricade' ? dmg * 2.2 : 10, p.id);
    if (world.tick % 4 === 0) world.emit({ t: 'hit', x: pl.x, y: pl.y, target: 'prop', a });
  }

  for (const o of world.players) {
    if (!world.bulletsHitPlayer(p.id, o)) continue;
    const dx = o.x - p.x;
    const dy = o.y - p.y;
    const d = Math.hypot(dx, dy);
    if (d > maxR + o.radius) continue;
    if (Math.abs(angleDiff(Math.atan2(dy, dx), a)) > halfCone) continue;
    if (!world.grid.los(p.x, p.y, o.x, o.y)) continue;
    o.burn = Math.max(o.burn, 2.0);
    world.damagePlayer(o, dmg * 0.7, p.id, false, undefined, true, Math.cos(a) * knock * 0.6, Math.sin(a) * knock * 0.6);
  }
}

export function launchProjectile(world: World, p: Player, def: WeaponDef, level: number): void {
  const range = rangeFor(def, level);
  const a = aimAngle(world, p, range);
  const origin = muzzleOrigin(world, p, a, def.muzzle);
  world.emit({ t: 'muzzle', pid: p.id, w: def.id, x: origin.x, y: origin.y, a });

  const kind = def.projectile ?? 'rocket';
  const speed = projSpeedFor(def, level);
  const dmg = damageFor(def, level);
  const pr: Projectile = {
    id: world.newId(),
    kind,
    x: origin.x,
    y: origin.y,
    prevX: origin.x,
    prevY: origin.y,
    z: kind === 'grenade' ? 0.7 : 0.75,
    vx: Math.cos(a) * speed,
    vy: Math.sin(a) * speed,
    vz: kind === 'grenade' ? 4.4 : 0,
    life: kind === 'grenade' ? (def.fuse ?? 1.1) : range / speed,
    owner: p.id,
    damage: dmg,
    radius: explosionRadiusFor(def, level),
  };
  world.projectiles.push(pr);
}

function detonateProjectile(world: World, pr: Projectile): void {
  pr.life = 0;
  world.pendingExplosions.push({
    x: pr.x,
    y: pr.y,
    r: pr.radius,
    dmg: pr.damage,
    owner: pr.owner,
    knock: pr.kind === 'rocket' ? 8 : 6,
  });
}

function detonateFireball(world: World, pr: Projectile): void {
  pr.life = 0;
  const r = pr.radius > 0 ? pr.radius : 1.65;
  for (const z of world.zombies) {
    if (z.hp <= 0) continue;
    const maxR = r + z.radius;
    if ((z.x - pr.x) ** 2 + (z.y - pr.y) ** 2 < maxR * maxR) {
      z.burn = Math.max(z.burn, 2.2);
    }
  }
  for (const o of world.players) {
    if (!world.isTargetable(o)) continue;
    const maxR = r + o.radius;
    if ((o.x - pr.x) ** 2 + (o.y - pr.y) ** 2 < maxR * maxR) {
      o.burn = Math.max(o.burn, 1.5);
    }
  }
  world.pendingExplosions.push({
    x: pr.x,
    y: pr.y,
    r,
    dmg: pr.damage * 3.2,
    playerDmg: pr.damage,
    owner: -1,
    knock: 5.5,
    hostile: true,
  });
}

function splatAcid(world: World, pr: Projectile): void {
  pr.life = 0;
  world.hazards.push({
    id: world.newId(),
    kind: 'acid',
    x: pr.x,
    y: pr.y,
    radius: 1.35,
    life: 5.5,
    maxLife: 5.5,
  });
  world.emit({ t: 'hit', x: pr.x, y: pr.y, target: 'wall', a: Math.atan2(pr.vy, pr.vx) });
}

export function updateProjectiles(world: World, dt: number): void {
  const g = world.grid;
  for (const pr of world.projectiles) {
    if (pr.life <= 0) continue;
    pr.life -= dt;

    if (pr.kind === 'grenade') {
      const nx = pr.x + pr.vx * dt;
      if (g.solid(Math.floor(nx), Math.floor(pr.y))) {
        pr.vx = -pr.vx * 0.5;
      } else {
        pr.x = nx;
      }
      const ny = pr.y + pr.vy * dt;
      if (g.solid(Math.floor(pr.x), Math.floor(ny))) {
        pr.vy = -pr.vy * 0.5;
      } else {
        pr.y = ny;
      }
      pr.vz -= 14 * dt;
      pr.z += pr.vz * dt;
      if (pr.z < 0.15) {
        pr.z = 0.15;
        pr.vz = Math.abs(pr.vz) * 0.42;
        pr.vx *= 0.72;
        pr.vy *= 0.72;
      }
      if (pr.life <= 0) detonateProjectile(world, pr);
      continue;
    }

    // Sub-step straight/arcing projectiles to avoid tunnelling through thin walls or entities
    const dist = Math.hypot(pr.vx * dt, pr.vy * dt);
    const steps = Math.max(1, Math.ceil(dist / 0.25));
    const sdt = dt / steps;
    let dead = false;

    for (let s = 0; s < steps && !dead; s++) {
      pr.x += pr.vx * sdt;
      pr.y += pr.vy * sdt;
      if (pr.kind === 'acid') {
        pr.vz -= 9 * sdt;
        pr.z += pr.vz * sdt;
        if (pr.z <= 0.08) {
          splatAcid(world, pr);
          dead = true;
          break;
        }
      }
      if (g.blocksBullets(Math.floor(pr.x), Math.floor(pr.y))) {
        if (pr.kind === 'rocket') detonateProjectile(world, pr);
        else if (pr.kind === 'fireball') detonateFireball(world, pr);
        else if (pr.kind === 'acid') splatAcid(world, pr);
        else {
          pr.life = 0;
          world.emit({ t: 'hit', x: pr.x, y: pr.y, target: 'wall', a: Math.atan2(pr.vy, pr.vx) });
        }
        dead = true;
        break;
      }

      if (pr.kind === 'rocket') {
        for (const z of world.zombies) {
          if (z.hp <= 0) continue;
          const r = z.radius + 0.22;
          if ((z.x - pr.x) ** 2 + (z.y - pr.y) ** 2 <= r * r) {
            detonateProjectile(world, pr);
            dead = true;
            break;
          }
        }
        if (dead) break;
        for (const pl of world.placeables) {
          if (pl.hp <= 0 || pl.kind === 'mine') continue;
          if ((pl.x - pr.x) ** 2 + (pl.y - pr.y) ** 2 <= 0.48 * 0.48) {
            detonateProjectile(world, pr);
            dead = true;
            break;
          }
        }
        if (dead) break;
        for (const o of world.players) {
          if (!world.bulletsHitPlayer(pr.owner, o)) continue;
          const r = o.radius + 0.2;
          if ((o.x - pr.x) ** 2 + (o.y - pr.y) ** 2 <= r * r) {
            detonateProjectile(world, pr);
            dead = true;
            break;
          }
        }
      } else if (pr.kind === 'fireball') {
        // Devil's wave: indiscriminate hit against other zombies, players, and solid placeables
        for (const z of world.zombies) {
          if (z.hp <= 0 || z.id === -pr.owner) continue;
          const r = z.radius + 0.24;
          if ((z.x - pr.x) ** 2 + (z.y - pr.y) ** 2 <= r * r) {
            detonateFireball(world, pr);
            dead = true;
            break;
          }
        }
        if (dead) break;
        for (const o of world.players) {
          if (!world.isTargetable(o)) continue;
          const r = o.radius + 0.24;
          if ((o.x - pr.x) ** 2 + (o.y - pr.y) ** 2 <= r * r) {
            detonateFireball(world, pr);
            dead = true;
            break;
          }
        }
        if (dead) break;
        for (const pl of world.placeables) {
          if (pl.hp <= 0 || pl.kind === 'mine') continue;
          if ((pl.x - pr.x) ** 2 + (pl.y - pr.y) ** 2 <= 0.48 * 0.48) {
            detonateFireball(world, pr);
            dead = true;
            break;
          }
        }
      } else {
        // Hostile acid projectile
        for (const o of world.players) {
          if (!world.isTargetable(o)) continue;
          const r = o.radius + 0.24;
          if ((o.x - pr.x) ** 2 + (o.y - pr.y) ** 2 <= r * r) {
            const pSpd = Math.max(1e-4, Math.hypot(pr.vx, pr.vy));
            world.damagePlayer(o, pr.damage, -1, false, undefined, true, (pr.vx / pSpd) * 3.8, (pr.vy / pSpd) * 3.8);
            splatAcid(world, pr);
            dead = true;
            break;
          }
        }
        if (dead) break;
        for (const pl of world.placeables) {
          if (pl.hp <= 0 || pl.kind === 'mine') continue;
          if ((pl.x - pr.x) ** 2 + (pl.y - pr.y) ** 2 <= 0.48 * 0.48) {
            damagePlaceable(world, pl, pr.damage * 1.2, -1);
            splatAcid(world, pr);
            dead = true;
            break;
          }
        }
      }
    }

    if (!dead && pr.life <= 0) {
      if (pr.kind === 'rocket') detonateProjectile(world, pr);
      else if (pr.kind === 'fireball') detonateFireball(world, pr);
      else if (pr.kind === 'acid') splatAcid(world, pr);
    }
  }
}
