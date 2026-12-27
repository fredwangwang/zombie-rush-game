import { CLUSTER_BOMB, EXPLOSIVE_ROUNDS_BLAST, EXPLOSIVE_ROUNDS_CHANCE, perkStacks, weaponDamageMult } from '../../config/perks';
import {
  damageFor,
  explosionRadiusFor,
  grenadeThrowSpeed,
  isGunWeapon,
  knockbackFor,
  pelletsFor,
  projSpeedFor,
  RAILGUN_SLOW,
  rangeFor,
  spreadDegFor,
  type WeaponDef,
} from '../../config/weapons';
import type { Placeable, Player, Projectile, WeaponId, Zombie } from '../types';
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

/** Explosive Rounds: roll the per-shot proc chance for a gun (never for downed players). */
function explosiveRoundProc(world: World, p: Player, weapon: WeaponId): boolean {
  if (p.downed || perkStacks(p.perks, 'explosive_rounds') <= 0 || !isGunWeapon(weapon)) return false;
  const chance = EXPLOSIVE_ROUNDS_CHANCE[weapon];
  return chance > 0 && world.rng.chance(chance);
}

function queueExplosiveRound(world: World, p: Player, x: number, y: number): void {
  world.pendingExplosions.push({
    x,
    y,
    r: EXPLOSIVE_ROUNDS_BLAST.radius,
    dmg: EXPLOSIVE_ROUNDS_BLAST.damage,
    playerDmg: EXPLOSIVE_ROUNDS_BLAST.playerDmg,
    owner: p.id,
    knock: EXPLOSIVE_ROUNDS_BLAST.knock,
  });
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

  const dmg = damageFor(def, level) * weaponDamageMult(p.perks);
  const spread = (spreadDegFor(def, level) * Math.PI) / 180;
  const pellets = pelletsFor(def, level);
  const knock = knockbackFor(def, level);
  const extraPierce = perkStacks(p.perks, 'piercing');
  const ricochetStacks = perkStacks(p.perks, 'ricochet');
  const explosiveProc = explosiveRoundProc(world, p, def.id);
  let explosiveAt: { x: number; y: number } | null = null;
  let explosiveZombieAt: { x: number; y: number } | null = null;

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

    let stopT = wallDist;
    let hitPlayer: Player | null = null;
    let hitProp: Placeable | null = null;

    for (const pl of world.placeables) {
      if (pl.hp <= 0 || pl.kind === 'mine') continue;
      const t = rayPlaceable(origin.x, origin.y, dx, dy, pl);
      if (t >= 0 && t < stopT) {
        stopT = t;
        hitProp = pl;
        hitPlayer = null;
      }
    }

    for (const o of world.players) {
      if (!world.bulletsHitPlayer(p.id, o)) continue;
      const t = rayCircle(origin.x, origin.y, dx, dy, o.x, o.y, o.radius + 0.06);
      if (t >= 0 && t < stopT) {
        stopT = t;
        hitPlayer = o;
        hitProp = null;
      }
    }

    const zHits: { z: Zombie; t: number }[] = [];
    for (const z of world.zombies) {
      if (z.hp <= 0) continue;
      const t = rayCircle(origin.x, origin.y, dx, dy, z.x, z.y, z.radius + 0.08);
      if (t >= 0 && t < stopT) {
        zHits.push({ z, t });
      }
    }
    zHits.sort((u, v) => u.t - v.t);

    const maxZombieHits = 1 + extraPierce;
    const struck = zHits.slice(0, maxZombieHits);
    const stoppedByZombie = zHits.length >= maxZombieHits;
    const endT = stoppedByZombie ? struck[struck.length - 1].t : stopT;
    const ex = origin.x + dx * endT;
    const ey = origin.y + dy * endT;
    world.emit({ t: 'shot', pid: p.id, w: def.id, x: origin.x, y: origin.y, ex, ey });
    if (!explosiveAt) explosiveAt = { x: ex, y: ey };
    if (!explosiveZombieAt && struck.length > 0) {
      explosiveZombieAt = { x: origin.x + dx * struck[0].t, y: origin.y + dy * struck[0].t };
    }

    let ricochetFrom: { x: number; y: number; excludeId: number } | null = null;
    for (const h of struck) {
      const wasAlive = h.z.hp > 0;
      world.damageZombie(h.z, dmg, p.id, dx * knock, dy * knock);
      const hx = origin.x + dx * h.t;
      const hy = origin.y + dy * h.t;
      world.emit({ t: 'hit', x: hx, y: hy, target: 'zombie', a });
      if (wasAlive && h.z.hp <= 0 && ricochetStacks > 0 && !ricochetFrom) {
        ricochetFrom = { x: hx, y: hy, excludeId: h.z.id };
      }
    }

    if (!stoppedByZombie) {
      if (hitProp) {
        damagePlaceable(world, hitProp, dmg, p.id);
        world.emit({ t: 'hit', x: ex, y: ey, target: 'prop', a });
      } else if (hitPlayer) {
        world.damagePlayer(hitPlayer, dmg * 0.75, p.id, false, undefined, true, dx * knock * 0.65, dy * knock * 0.65);
        world.emit({ t: 'hit', x: ex, y: ey, target: 'player', a });
      } else if (wallDist < range) {
        world.emit({ t: 'hit', x: ex, y: ey, target: 'wall', a });
        if (ricochetStacks > 0 && !ricochetFrom) {
          ricochetFrom = { x: ex, y: ey, excludeId: -1 };
        }
      }
    }

    if (ricochetFrom && world.rng.chance(0.25 * ricochetStacks)) {
      let bestZ: Zombie | null = null;
      let bestD2 = 7 * 7;
      for (const z of world.zombies) {
        if (z.hp <= 0 || z.id === ricochetFrom.excludeId) continue;
        const d2 = (z.x - ricochetFrom.x) ** 2 + (z.y - ricochetFrom.y) ** 2;
        if (d2 < bestD2 && world.grid.los(ricochetFrom.x, ricochetFrom.y, z.x, z.y)) {
          bestD2 = d2;
          bestZ = z;
        }
      }
      if (bestZ) {
        const ra = Math.atan2(bestZ.y - ricochetFrom.y, bestZ.x - ricochetFrom.x);
        world.emit({ t: 'shot', pid: p.id, w: def.id, x: ricochetFrom.x, y: ricochetFrom.y, ex: bestZ.x, ey: bestZ.y });
        world.damageZombie(bestZ, dmg * 0.75, p.id, Math.cos(ra) * knock * 0.7, Math.sin(ra) * knock * 0.7);
        world.emit({ t: 'hit', x: bestZ.x, y: bestZ.y, target: 'zombie', a: ra });
      }
    }
  }
  if (explosiveProc) {
    const at = explosiveZombieAt ?? explosiveAt;
    if (at) queueExplosiveRound(world, p, at.x, at.y);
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

  const dmg = damageFor(def, level) * weaponDamageMult(p.perks);
  const knock = knockbackFor(def, level);
  let explosiveAt: { x: number; y: number } | null = null;
  for (const z of world.zombies) {
    if (z.hp <= 0) continue;
    const t = rayCircle(origin.x, origin.y, dx, dy, z.x, z.y, z.radius + 0.14);
    if (t >= 0 && t <= wallDist) {
      if (!explosiveAt || t < Math.hypot(explosiveAt.x - origin.x, explosiveAt.y - origin.y)) {
        explosiveAt = { x: origin.x + dx * t, y: origin.y + dy * t };
      }
      world.damageZombie(z, dmg, p.id, dx * knock, dy * knock);
      if (z.hp > 0) z.slow = Math.max(z.slow, RAILGUN_SLOW.duration);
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
  if (explosiveRoundProc(world, p, def.id)) {
    const at = explosiveAt ?? { x: ex, y: ey };
    queueExplosiveRound(world, p, at.x, at.y);
  }
}

export function fireFlame(world: World, p: Player, def: WeaponDef, level: number): void {
  const maxR = rangeFor(def, level);
  const a = aimAngle(world, p, maxR);
  const origin = muzzleOrigin(world, p, a, def.muzzle);
  const spreadDeg = spreadDegFor(def, level);
  world.emit({ t: 'flame', pid: p.id, x: origin.x, y: origin.y, a, range: maxR, spreadDeg });

  const dmg = damageFor(def, level) * weaponDamageMult(p.perks);
  const knock = knockbackFor(def, level);
  const halfCone = ((spreadDeg * Math.PI) / 180) * 0.6;
  const burnDur = 2.6 + level * 0.5;
  const explosiveProc = explosiveRoundProc(world, p, def.id);
  let explosiveAt: { x: number; y: number } | null = null;
  let explosiveDist = Infinity;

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
    if (d < explosiveDist) {
      explosiveDist = d;
      explosiveAt = { x: z.x, y: z.y };
    }
  }
  if (explosiveProc && explosiveAt) queueExplosiveRound(world, p, explosiveAt.x, explosiveAt.y);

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

export function launchProjectile(world: World, p: Player, def: WeaponDef, level: number, charge = 1): void {
  const range = rangeFor(def, level);
  const a = aimAngle(world, p, range);
  const origin = muzzleOrigin(world, p, a, def.muzzle);
  world.emit({ t: 'muzzle', pid: p.id, w: def.id, x: origin.x, y: origin.y, a });

  const kind = def.projectile ?? 'rocket';
  // Only grenades use hold-to-charge power; rockets always launch at their full speed.
  const speed = kind === 'grenade' ? grenadeThrowSpeed(def, level, charge) : projSpeedFor(def, level);
  const dmg = damageFor(def, level) * weaponDamageMult(p.perks);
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
  // Explosive Rounds on the rocket launcher: a chance for one extra blast at the detonation point.
  if (pr.kind === 'rocket' && pr.owner >= 0) {
    const owner = world.getPlayer(pr.owner);
    if (owner && explosiveRoundProc(world, owner, 'rocket')) {
      queueExplosiveRound(world, owner, pr.x, pr.y);
    }
  }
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

const GRENADE_BODY_RADIUS = 0.11;
const GRENADE_BOUNCE = 0.5;
const GRENADE_BOUNCE_MIN_SPEED = 0.8;
const GRENADE_GRAVITY = 14;
const GRENADE_GROUND_Z = 0.15;
const GRENADE_GROUND_BOUNCE = 0.42;
const GRENADE_GROUND_FRICTION = 0.72;

/** Reflect a grenade off static wall/crate cells, pushing its body clear of the surface. */
function bounceGrenadeOffWalls(g: World['grid'], pr: Projectile, radius: number): boolean {
  let bounced = false;
  for (let pass = 0; pass < 2; pass++) {
    const x0 = Math.floor(pr.x - radius);
    const x1 = Math.floor(pr.x + radius);
    const y0 = Math.floor(pr.y - radius);
    const y1 = Math.floor(pr.y + radius);
    let touched = false;
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        if (!g.staticSolid(cx, cy)) continue;
        const px = Math.max(cx, Math.min(pr.x, cx + 1));
        const py = Math.max(cy, Math.min(pr.y, cy + 1));
        const dx = pr.x - px;
        const dy = pr.y - py;
        const d2 = dx * dx + dy * dy;
        if (d2 >= radius * radius) continue;
        let nx: number;
        let ny: number;
        if (d2 > 1e-12) {
          const d = Math.sqrt(d2);
          nx = dx / d;
          ny = dy / d;
          const push = radius - d + 0.001;
          pr.x += nx * push;
          pr.y += ny * push;
        } else {
          // Centre is inside the cell: exit through the nearest face.
          const left = pr.x - cx;
          const right = cx + 1 - pr.x;
          const top = pr.y - cy;
          const bottom = cy + 1 - pr.y;
          const m = Math.min(left, right, top, bottom);
          if (m === left) {
            nx = -1;
            ny = 0;
            pr.x = cx - radius - 0.001;
          } else if (m === right) {
            nx = 1;
            ny = 0;
            pr.x = cx + 1 + radius + 0.001;
          } else if (m === top) {
            nx = 0;
            ny = -1;
            pr.y = cy - radius - 0.001;
          } else {
            nx = 0;
            ny = 1;
            pr.y = cy + 1 + radius + 0.001;
          }
        }
        touched = true;
        const vn = pr.vx * nx + pr.vy * ny;
        if (vn < 0) {
          pr.vx -= (1 + GRENADE_BOUNCE) * vn * nx;
          pr.vy -= (1 + GRENADE_BOUNCE) * vn * ny;
          bounced = true;
        }
      }
    }
    if (!touched) break;
  }
  return bounced;
}

/** Reflect a grenade off a circular body, pushing it back to the contact surface. */
function bounceGrenadeOffCircle(pr: Projectile, cx: number, cy: number, radius: number): boolean {
  const minDist = radius + GRENADE_BODY_RADIUS;
  let dx = pr.x - cx;
  let dy = pr.y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= minDist * minDist) return false;
  const d = Math.sqrt(d2);
  if (d > 1e-6) {
    dx /= d;
    dy /= d;
  } else {
    const sp = Math.hypot(pr.vx, pr.vy);
    if (sp > 1e-6) {
      dx = -pr.vx / sp;
      dy = -pr.vy / sp;
    } else {
      dx = 0;
      dy = -1;
    }
  }
  pr.x = cx + dx * (minDist + 0.001);
  pr.y = cy + dy * (minDist + 0.001);
  const vn = pr.vx * dx + pr.vy * dy;
  if (vn >= 0) return false;
  pr.vx -= (1 + GRENADE_BOUNCE) * vn * dx;
  pr.vy -= (1 + GRENADE_BOUNCE) * vn * dy;
  return true;
}

/** Reflect a grenade off an axis-aligned box (barricades), pushing it clear of the surface. */
function bounceGrenadeOffBox(pr: Projectile, minX: number, minY: number, maxX: number, maxY: number): boolean {
  const px = Math.max(minX, Math.min(pr.x, maxX));
  const py = Math.max(minY, Math.min(pr.y, maxY));
  let dx = pr.x - px;
  let dy = pr.y - py;
  const d2 = dx * dx + dy * dy;
  if (d2 > 1e-12) {
    if (d2 >= GRENADE_BODY_RADIUS * GRENADE_BODY_RADIUS) return false;
    const d = Math.sqrt(d2);
    dx /= d;
    dy /= d;
    pr.x = px + dx * (GRENADE_BODY_RADIUS + 0.001);
    pr.y = py + dy * (GRENADE_BODY_RADIUS + 0.001);
  } else {
    // Centre is inside the box: exit through the nearest face.
    const left = pr.x - minX;
    const right = maxX - pr.x;
    const top = pr.y - minY;
    const bottom = maxY - pr.y;
    const m = Math.min(left, right, top, bottom);
    if (m === left) {
      dx = -1;
      dy = 0;
      pr.x = minX - GRENADE_BODY_RADIUS - 0.001;
    } else if (m === right) {
      dx = 1;
      dy = 0;
      pr.x = maxX + GRENADE_BODY_RADIUS + 0.001;
    } else if (m === top) {
      dx = 0;
      dy = -1;
      pr.y = minY - GRENADE_BODY_RADIUS - 0.001;
    } else {
      dx = 0;
      dy = 1;
      pr.y = maxY + GRENADE_BODY_RADIUS + 0.001;
    }
  }
  const vn = pr.vx * dx + pr.vy * dy;
  if (vn >= 0) return false;
  pr.vx -= (1 + GRENADE_BOUNCE) * vn * dx;
  pr.vy -= (1 + GRENADE_BOUNCE) * vn * dy;
  return true;
}

/** Move a lobbed grenade for one tick: walls, solid props, zombies and other players all bounce it. */
function updateGrenade(world: World, pr: Projectile, dt: number): void {
  const g = world.grid;
  const dist = Math.hypot(pr.vx * dt, pr.vy * dt);
  const steps = Math.max(1, Math.ceil(dist / 0.1));
  const sdt = dt / steps;
  for (let s = 0; s < steps; s++) {
    const impactSpeed = Math.hypot(pr.vx, pr.vy);
    const impactAngle = Math.atan2(pr.vy, pr.vx);
    const loud = impactSpeed >= GRENADE_BOUNCE_MIN_SPEED;

    // Static walls and crates.
    pr.x += pr.vx * sdt;
    pr.y += pr.vy * sdt;
    if (bounceGrenadeOffWalls(g, pr, GRENADE_BODY_RADIUS) && loud) {
      world.emit({ t: 'hit', x: pr.x, y: pr.y, target: 'wall', a: impactAngle });
    }

    // Solid placeables: barrels as circles, barricades as boxes (mines are walked over).
    for (const pl of world.placeables) {
      if (pl.hp <= 0 || pl.kind === 'mine') continue;
      const hit =
        pl.kind === 'barrel'
          ? bounceGrenadeOffCircle(pr, pl.x, pl.y, 0.42)
          : bounceGrenadeOffBox(pr, pl.cx + 0.03, pl.cy + 0.03, pl.cx + 0.97, pl.cy + 0.97);
      if (hit && loud) {
        world.emit({ t: 'hit', x: pr.x, y: pr.y, target: 'prop', a: impactAngle });
      }
    }

    // Zombies.
    for (const z of world.zombies) {
      if (z.hp <= 0) continue;
      if (bounceGrenadeOffCircle(pr, z.x, z.y, z.radius) && loud) {
        world.emit({ t: 'hit', x: pr.x, y: pr.y, target: 'zombie', a: impactAngle });
      }
    }

    // Other living players (the thrower is skipped so it can leave their own body cleanly).
    for (const o of world.players) {
      if (o.id === pr.owner || !o.alive || o.downed) continue;
      if (bounceGrenadeOffCircle(pr, o.x, o.y, o.radius) && loud) {
        world.emit({ t: 'hit', x: pr.x, y: pr.y, target: 'player', a: impactAngle });
      }
    }
  }

  pr.vz -= GRENADE_GRAVITY * dt;
  pr.z += pr.vz * dt;
  if (pr.z < GRENADE_GROUND_Z) {
    pr.z = GRENADE_GROUND_Z;
    pr.vz = Math.abs(pr.vz) * GRENADE_GROUND_BOUNCE;
    pr.vx *= GRENADE_GROUND_FRICTION;
    pr.vy *= GRENADE_GROUND_FRICTION;
  }
  if (pr.life <= 0) detonateProjectile(world, pr);
}

function detonateBomblet(world: World, pr: Projectile): void {
  pr.life = 0;
  world.pendingExplosions.push({
    x: pr.x,
    y: pr.y,
    r: pr.radius,
    dmg: pr.damage,
    playerDmg: pr.playerDmg,
    owner: pr.owner,
    knock: 5,
    noCluster: true,
  });
}

/** Cluster Bomb bomblet: short arc outward, detonating the instant it touches the ground or a wall. */
function updateBomblet(world: World, pr: Projectile, dt: number): void {
  const g = world.grid;
  const dist = Math.hypot(pr.vx * dt, pr.vy * dt);
  const steps = Math.max(1, Math.ceil(dist / 0.2));
  const sdt = dt / steps;
  for (let s = 0; s < steps; s++) {
    const nx = pr.x + pr.vx * sdt;
    const ny = pr.y + pr.vy * sdt;
    if (g.blocksBullets(Math.floor(nx), Math.floor(ny))) {
      detonateBomblet(world, pr);
      return;
    }
    pr.x = nx;
    pr.y = ny;
    pr.vz -= CLUSTER_BOMB.gravity * sdt;
    pr.z += pr.vz * sdt;
    if (pr.z <= CLUSTER_BOMB.groundZ) {
      pr.z = CLUSTER_BOMB.groundZ;
      detonateBomblet(world, pr);
      return;
    }
  }
  // Safety fuse: explode in place if it never touched down in time.
  if (pr.life <= 0) detonateBomblet(world, pr);
}

export function updateProjectiles(world: World, dt: number): void {
  const g = world.grid;
  for (const pr of world.projectiles) {
    if (pr.life <= 0) continue;
    pr.life -= dt;

    if (pr.kind === 'grenade') {
      updateGrenade(world, pr, dt);
      continue;
    }
    if (pr.kind === 'bomblet') {
      updateBomblet(world, pr, dt);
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
            world.damagePlayer(o, pr.damage, -1, false, undefined, true, (pr.vx / pSpd) * 3.8, (pr.vy / pSpd) * 3.8, true);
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
