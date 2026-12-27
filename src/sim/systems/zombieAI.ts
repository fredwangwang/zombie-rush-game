import { SURVIVAL } from '../../config/balance';
import { RAILGUN_SLOW } from '../../config/weapons';
import { BOSS_ABILITIES, isBossKind, MATRIARCH_ABILITIES, OVERLORD_ABILITIES, ZOMBIES } from '../../config/zombies';
import { DIR_X, DIR_Y } from '../flowfield';
import { OCC_BARREL, OCC_BARRICADE } from '../grid';
import type { Placeable, Zombie, ZombieKind } from '../types';
import type { World } from '../World';
import { circleOverlapsCell, moveCircle, resolveWalls } from './collision';
import { damagePlaceable } from './explosions';

export const ZOMBIE_ATTACK_ANIM = 0.42;
/** Normalized progress (0..1) through the melee animation when the strike connects. */
export const ZOMBIE_ATTACK_HIT_FRAC = 0.42;
/** Longer melee windup for standard walkers so players can bait a swing and walk away cleanly. */
export const WALKER_ATTACK_ANIM = 0.72;
export const WALKER_ATTACK_HIT_FRAC = 0.6;
export const ZOMBIE_SPIT_ANIM = 0.34;

export function zombieAttackAnim(kind: ZombieKind): number {
  return kind === 'walker' ? WALKER_ATTACK_ANIM : ZOMBIE_ATTACK_ANIM;
}

export function zombieAttackHitFrac(kind: ZombieKind): number {
  return kind === 'walker' ? WALKER_ATTACK_HIT_FRAC : ZOMBIE_ATTACK_HIT_FRAC;
}

function zombieMeleeKnockback(kind: ZombieKind): number {
  if (isBossKind(kind)) return 10.5;
  switch (kind) {
    case 'brute':
      return 8.8;
    case 'devil':
      return 7.2;
    case 'walker':
      return 6.2;
    case 'spitter':
      return 5.5;
    case 'runner':
      return 5.0;
    default:
      return 5.5;
  }
}

function findPropAt(world: World, cx: number, cy: number): Placeable | null {
  if (!world.grid.inBounds(cx, cy)) return null;
  const i = cy * world.grid.w + cx;
  const k = world.grid.occKind[i];
  if (k !== OCC_BARRICADE && k !== OCC_BARREL) return null;
  const id = world.grid.occId[i];
  return world.placeables.find((p) => p.id === id && p.hp > 0) ?? null;
}

function blockingProp(world: World, z: Zombie, sx: number, sy: number): Placeable | null {
  const reach = z.radius + 0.3;
  const x0 = Math.floor(z.x - reach);
  const x1 = Math.floor(z.x + reach);
  const y0 = Math.floor(z.y - reach);
  const y1 = Math.floor(z.y + reach);
  let best: Placeable | null = null;
  let bestScore = -0.35;
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      const p = findPropAt(world, cx, cy);
      if (!p || !circleOverlapsCell(z.x, z.y, z.radius + 0.24, cx, cy)) continue;
      const dx = p.x - z.x;
      const dy = p.y - z.y;
      const d = Math.max(1e-4, Math.hypot(dx, dy));
      const align = (dx * sx + dy * sy) / d;
      if (align > bestScore) {
        bestScore = align;
        best = p;
      }
    }
  }
  return best;
}

function steerDir(world: World, z: Zombie, tx: number, ty: number, dist: number): [number, number] {
  if (dist < 2.2 && world.grid.los(z.x, z.y, tx, ty)) {
    const d = Math.max(1e-5, dist);
    return [(tx - z.x) / d, (ty - z.y) / d];
  }
  const cx = Math.floor(z.x);
  const cy = Math.floor(z.y);
  if (world.grid.inBounds(cx, cy)) {
    const dIdx = world.flow.dir[cy * world.grid.w + cx];
    if (dIdx >= 0) {
      const dx = DIR_X[dIdx];
      const dy = DIR_Y[dIdx];
      const l = Math.hypot(dx, dy);
      return [dx / l, dy / l];
    }
  }
  const d = Math.max(1e-5, dist);
  return [(tx - z.x) / d, (ty - z.y) / d];
}

function fireZombieProjectile(world: World, z: Zombie, tx: number, ty: number): void {
  const ranged = ZOMBIES[z.kind].ranged;
  if (!ranged) return;
  const dx = tx - z.x;
  const dy = ty - z.y;
  const dist = Math.max(1e-5, Math.hypot(dx, dy));
  const nx = dx / dist;
  const ny = dy / dist;
  const isAcid = ranged.kind === 'acid';
  const flightTime = Math.min(1.4, dist / ranged.speed);
  world.projectiles.push({
    id: world.newId(),
    kind: ranged.kind,
    x: z.x + nx * (z.radius + 0.25),
    y: z.y + ny * (z.radius + 0.25),
    prevX: z.x,
    prevY: z.y,
    z: 0.75,
    vx: nx * ranged.speed,
    vy: ny * ranged.speed,
    vz: isAcid ? 0.5 * 9 * flightTime - 0.65 / Math.max(0.25, flightTime) : 0,
    life: isAcid ? flightTime + 0.6 : ranged.range / ranged.speed + 0.3,
    owner: -z.id,
    damage: ranged.damage,
    radius: isAcid ? 0 : 1.65,
  });
  world.emit({ t: 'spit', kind: ranged.kind, x: z.x, y: z.y });
}

function fireAcidBall(world: World, z: Zombie, tx: number, ty: number, damage: number, speed: number): void {
  const dx = tx - z.x;
  const dy = ty - z.y;
  const dist = Math.max(0.5, Math.hypot(dx, dy));
  const nx = dx / dist;
  const ny = dy / dist;
  const flightTime = Math.min(1.4, dist / speed);
  world.projectiles.push({
    id: world.newId(),
    kind: 'acid',
    x: z.x + nx * (z.radius + 0.25),
    y: z.y + ny * (z.radius + 0.25),
    prevX: z.x,
    prevY: z.y,
    z: 1.0,
    vx: nx * speed,
    vy: ny * speed,
    vz: 0.5 * 9 * flightTime - 0.85 / Math.max(0.25, flightTime),
    life: flightTime + 0.6,
    owner: -z.id,
    damage,
    radius: 0,
  });
}

function fireFireballDir(world: World, z: Zombie, angle: number, damage: number, speed: number, range: number): void {
  const nx = Math.cos(angle);
  const ny = Math.sin(angle);
  world.projectiles.push({
    id: world.newId(),
    kind: 'fireball',
    x: z.x + nx * (z.radius + 0.28),
    y: z.y + ny * (z.radius + 0.28),
    prevX: z.x,
    prevY: z.y,
    z: 0.9,
    vx: nx * speed,
    vy: ny * speed,
    vz: 0,
    life: range / speed + 0.3,
    owner: -z.id,
    damage,
    radius: 1.65,
  });
}

function spawnBossMinions(world: World, z: Zombie, kinds: readonly ZombieKind[]): void {
  const cap = SURVIVAL.maxAlive + 20;
  for (let i = 0; i < kinds.length && world.zombies.length < cap; i++) {
    const a = (i / kinds.length) * Math.PI * 2 + world.rng.range(-0.3, 0.3);
    const sx = z.x + Math.cos(a) * 1.6;
    const sy = z.y + Math.sin(a) * 1.6;
    if (!world.grid.solid(Math.floor(sx), Math.floor(sy))) {
      world.spawnZombie(kinds[i], sx, sy, 1, 1);
    }
  }
}

function updateBoss(world: World, z: Zombie, dt: number): boolean {
  const target = world.nearestTarget(z.x, z.y);
  if (!target) return false;
  const dx = target.x - z.x;
  const dy = target.y - z.y;
  const dist = Math.hypot(dx, dy);

  if (z.state === 'windup') {
    z.angle = Math.atan2(dy, dx);
    z.stateTimer -= dt;
    if (z.stateTimer <= 0) {
      z.state = 'charge';
      z.stateTimer = BOSS_ABILITIES.chargeTime;
      world.emit({ t: 'bossRoar', x: z.x, y: z.y });
    }
    return true;
  }

  if (z.state === 'charge') {
    z.stateTimer -= dt;
    const slowMul = z.slow > 0 ? RAILGUN_SLOW.speedMult : 1;
    const vx = Math.cos(z.angle) * BOSS_ABILITIES.chargeSpeed * slowMul;
    const vy = Math.sin(z.angle) * BOSS_ABILITIES.chargeSpeed * slowMul;
    // Smash barricades/barrels in path
    const prop = blockingProp(world, z, Math.cos(z.angle), Math.sin(z.angle));
    if (prop) damagePlaceable(world, prop, 400, -1);
    const hitWall = moveCircle(world.grid, z, z.radius, vx * dt, vy * dt);
    z.walkPhase += dt * 16 * slowMul;
    for (const p of world.players) {
      if (!world.isTargetable(p)) continue;
      const pdx = p.x - z.x;
      const pdy = p.y - z.y;
      const pd = Math.hypot(pdx, pdy);
      if (pd <= z.radius + p.radius + 0.25 && z.attackCd <= 0) {
        const nx = pd > 1e-4 ? pdx / pd : Math.cos(z.angle);
        const ny = pd > 1e-4 ? pdy / pd : Math.sin(z.angle);
        world.damagePlayer(p, BOSS_ABILITIES.chargeDamage, -1, false, z, true, nx * 10.5, ny * 10.5);
        z.attackCd = 0.5;
      }
    }
    if (hitWall || z.stateTimer <= 0) {
      z.state = 'chase';
      z.specialCd = BOSS_ABILITIES.interval;
    }
    return true;
  }

  if (z.state === 'slam') {
    z.stateTimer -= dt;
    if (z.stateTimer <= 0) {
      world.emit({ t: 'bossSlam', x: z.x, y: z.y, r: BOSS_ABILITIES.slamRadius });
      for (const p of world.players) {
        if (!world.isTargetable(p)) continue;
        const pdx = p.x - z.x;
        const pdy = p.y - z.y;
        const d = Math.hypot(pdx, pdy);
        if (d <= BOSS_ABILITIES.slamRadius + p.radius) {
          const nx = d > 1e-4 ? pdx / d : 1;
          const ny = d > 1e-4 ? pdy / d : 0;
          const fall = Math.max(0.4, 1 - d / BOSS_ABILITIES.slamRadius);
          world.damagePlayer(p, BOSS_ABILITIES.slamDamage * fall, -1, true, z, true, nx * 10.5 * fall, ny * 10.5 * fall);
        }
      }
      for (const pl of world.placeables) {
        if (pl.hp > 0 && Math.hypot(pl.x - z.x, pl.y - z.y) <= BOSS_ABILITIES.slamRadius) {
          damagePlaceable(world, pl, 220, -1);
        }
      }
      z.state = 'chase';
      z.specialCd = BOSS_ABILITIES.interval;
    }
    return true;
  }

  z.specialCd -= dt;
  if (z.specialCd <= 0) {
    if (dist <= 3.6) {
      z.state = 'slam';
      z.stateTimer = BOSS_ABILITIES.slamWindup;
      world.emit({ t: 'bossRoar', x: z.x, y: z.y });
      return true;
    }
    const roll = world.rng.next();
    if (roll < 0.55 && dist <= 12 && world.grid.los(z.x, z.y, target.x, target.y)) {
      z.state = 'windup';
      z.stateTimer = 0.55;
      z.angle = Math.atan2(dy, dx);
      return true;
    }
    // Summon walkers only
    spawnBossMinions(world, z, Array.from({ length: BOSS_ABILITIES.summonCount }, () => 'walker' as ZombieKind));
    world.emit({ t: 'bossRoar', x: z.x, y: z.y });
    z.specialCd = BOSS_ABILITIES.interval;
  }
  return false;
}

function updateMatriarch(world: World, z: Zombie, dt: number): boolean {
  const target = world.nearestTarget(z.x, z.y);
  if (!target) return false;
  const dx = target.x - z.x;
  const dy = target.y - z.y;
  const dist = Math.hypot(dx, dy);

  z.specialCd -= dt;
  if (z.specialCd <= 0) {
    if (dist <= 4.5) {
      // Radial acid nova to clear close-range pressure
      const n = MATRIARCH_ABILITIES.acidNovaCount;
      const baseAngle = world.rng.range(0, Math.PI * 2);
      for (let i = 0; i < n; i++) {
        const a = baseAngle + (i / n) * Math.PI * 2;
        fireAcidBall(
          world,
          z,
          z.x + Math.cos(a) * 4.5,
          z.y + Math.sin(a) * 4.5,
          MATRIARCH_ABILITIES.acidDamage,
          MATRIARCH_ABILITIES.acidSpeed,
        );
      }
      z.angle = Math.atan2(dy, dx);
      z.state = 'spit';
      z.stateTimer = ZOMBIE_SPIT_ANIM;
      world.emit({ t: 'spit', kind: 'acid', x: z.x, y: z.y });
      world.emit({ t: 'bossRoar', x: z.x, y: z.y });
      z.specialCd = MATRIARCH_ABILITIES.interval;
      return false;
    }

    const roll = world.rng.next();
    if (roll < 0.55) {
      // Targeted acid mortar volley around the target
      const n = MATRIARCH_ABILITIES.acidVolleyCount;
      for (let i = 0; i < n; i++) {
        const ox = i === 0 ? 0 : world.rng.range(-2.6, 2.6);
        const oy = i === 0 ? 0 : world.rng.range(-2.6, 2.6);
        fireAcidBall(
          world,
          z,
          target.x + ox,
          target.y + oy,
          MATRIARCH_ABILITIES.acidDamage,
          MATRIARCH_ABILITIES.acidSpeed,
        );
      }
      z.angle = Math.atan2(dy, dx);
      z.state = 'spit';
      z.stateTimer = ZOMBIE_SPIT_ANIM;
      world.emit({ t: 'spit', kind: 'acid', x: z.x, y: z.y });
      z.specialCd = MATRIARCH_ABILITIES.interval;
      return false;
    }

    // Summon spitter & runner only
    const kinds: ZombieKind[] = Array.from({ length: MATRIARCH_ABILITIES.summonCount }, (_, i) =>
      i % 2 === 0 ? 'spitter' : 'runner',
    );
    spawnBossMinions(world, z, kinds);
    world.emit({ t: 'bossRoar', x: z.x, y: z.y });
    z.specialCd = MATRIARCH_ABILITIES.interval;
  }
  return false;
}

function updateOverlord(world: World, z: Zombie, dt: number): boolean {
  const target = world.nearestTarget(z.x, z.y);
  if (!target) return false;
  const dx = target.x - z.x;
  const dy = target.y - z.y;
  const dist = Math.hypot(dx, dy);
  const enrageCd =
    z.hp < z.maxHp * 0.5 ? OVERLORD_ABILITIES.interval * OVERLORD_ABILITIES.enrageCdMult : OVERLORD_ABILITIES.interval;

  if (z.state === 'windup') {
    z.angle = Math.atan2(dy, dx);
    z.stateTimer -= dt;
    if (z.stateTimer <= 0) {
      const n = OVERLORD_ABILITIES.novaCount;
      const baseAngle = z.angle;
      for (let i = 0; i < n; i++) {
        fireFireballDir(
          world,
          z,
          baseAngle + (i / n) * Math.PI * 2,
          OVERLORD_ABILITIES.fireballDamage,
          OVERLORD_ABILITIES.fireballSpeed,
          OVERLORD_ABILITIES.fireballRange,
        );
      }
      world.emit({ t: 'spit', kind: 'fireball', x: z.x, y: z.y });
      world.emit({ t: 'bossRoar', x: z.x, y: z.y });
      z.state = 'chase';
      z.specialCd = enrageCd;
    }
    return true;
  }

  if (z.state === 'slam') {
    z.stateTimer -= dt;
    if (z.stateTimer <= 0) {
      world.emit({ t: 'bossSlam', x: z.x, y: z.y, r: OVERLORD_ABILITIES.slamRadius });
      for (const p of world.players) {
        if (!world.isTargetable(p)) continue;
        const pdx = p.x - z.x;
        const pdy = p.y - z.y;
        const d = Math.hypot(pdx, pdy);
        if (d <= OVERLORD_ABILITIES.slamRadius + p.radius) {
          const nx = d > 1e-4 ? pdx / d : 1;
          const ny = d > 1e-4 ? pdy / d : 0;
          const fall = Math.max(0.4, 1 - d / OVERLORD_ABILITIES.slamRadius);
          world.damagePlayer(p, OVERLORD_ABILITIES.slamDamage * fall, -1, true, z, true, nx * 10.5 * fall, ny * 10.5 * fall);
        }
      }
      for (const pl of world.placeables) {
        if (pl.hp > 0 && Math.hypot(pl.x - z.x, pl.y - z.y) <= OVERLORD_ABILITIES.slamRadius) {
          damagePlaceable(world, pl, 260, -1);
        }
      }
      z.state = 'chase';
      z.specialCd = enrageCd;
    }
    return true;
  }

  z.specialCd -= dt;
  if (z.specialCd <= 0) {
    if (dist <= 3.8) {
      z.state = 'slam';
      z.stateTimer = OVERLORD_ABILITIES.slamWindup;
      world.emit({ t: 'bossRoar', x: z.x, y: z.y });
      return true;
    }
    const roll = world.rng.next();
    if (roll < 0.45) {
      // Fan volley of fireballs
      const baseAngle = Math.atan2(dy, dx);
      const n = OVERLORD_ABILITIES.fanCount;
      const spread = OVERLORD_ABILITIES.fanSpread;
      for (let i = 0; i < n; i++) {
        const offset = n > 1 ? (i / (n - 1) - 0.5) * spread : 0;
        fireFireballDir(
          world,
          z,
          baseAngle + offset,
          OVERLORD_ABILITIES.fireballDamage,
          OVERLORD_ABILITIES.fireballSpeed,
          OVERLORD_ABILITIES.fireballRange,
        );
      }
      z.angle = baseAngle;
      z.state = 'spit';
      z.stateTimer = ZOMBIE_SPIT_ANIM;
      world.emit({ t: 'spit', kind: 'fireball', x: z.x, y: z.y });
      z.specialCd = enrageCd;
      return false;
    }
    if (roll < 0.72) {
      // Charge up for radial fireball nova
      z.state = 'windup';
      z.stateTimer = OVERLORD_ABILITIES.windupTime;
      z.angle = Math.atan2(dy, dx);
      world.emit({ t: 'bossRoar', x: z.x, y: z.y });
      return true;
    }
    // Summon squad including devils
    const kinds: ZombieKind[] = (['devil', 'devil', 'runner', 'walker'] as ZombieKind[]).slice(
      0,
      OVERLORD_ABILITIES.summonCount,
    );
    spawnBossMinions(world, z, kinds);
    world.emit({ t: 'bossRoar', x: z.x, y: z.y });
    z.specialCd = enrageCd;
  }
  return false;
}

function resolveZombieMeleeHit(world: World, z: Zombie): void {
  const def = ZOMBIES[z.kind];
  const fx = Math.cos(z.angle);
  const fy = Math.sin(z.angle);

  // Check if any targetable player is still in strike reach & front arc when the swing lands
  if (def.damage > 0) {
    let hitPlayer = null;
    let bestD2 = Infinity;
    for (const p of world.players) {
      if (!world.isTargetable(p)) continue;
      const dx = p.x - z.x;
      const dy = p.y - z.y;
      const reach = z.radius + p.radius + 0.42;
      const d2 = dx * dx + dy * dy;
      if (d2 > reach * reach) continue;
      const d = Math.sqrt(d2);
      const closeEnough = d <= z.radius + p.radius + 0.16;
      const inFront = d > 1e-4 && (dx * fx + dy * fy) / d >= 0.15;
      if ((closeEnough || inFront) && d2 < bestD2) {
        bestD2 = d2;
        hitPlayer = p;
      }
    }
    if (hitPlayer) {
      const kdx = hitPlayer.x - z.x;
      const kdy = hitPlayer.y - z.y;
      const kd = Math.hypot(kdx, kdy);
      const nx = kd > 1e-4 ? kdx / kd : fx;
      const ny = kd > 1e-4 ? kdy / kd : fy;
      const knock = zombieMeleeKnockback(z.kind);
      world.damagePlayer(hitPlayer, def.damage, -1, false, z, true, nx * knock, ny * knock);
      return;
    }
  }

  // Otherwise check if a blocking barricade / barrel is in front of the swing
  const prop = blockingProp(world, z, fx, fy);
  if (prop) {
    damagePlaceable(world, prop, def.propDamage, -1);
    const ha = Math.atan2(prop.y - z.y, prop.x - z.x);
    world.emit({ t: 'hit', x: z.x + Math.cos(ha) * z.radius, y: z.y + Math.sin(ha) * z.radius, target: 'prop', a: ha });
  }
}

export function updateZombies(world: World, dt: number): void {
  const damp = Math.exp(-8.5 * dt);
  for (const z of world.zombies) {
    if (z.hp <= 0) continue;
    const animDur = zombieAttackAnim(z.kind);
    const hitFrac = zombieAttackHitFrac(z.kind);
    z.attackCd = Math.max(0, z.attackCd - dt);
    z.rangedCd = Math.max(0, z.rangedCd - dt);
    z.hurtFlash = Math.max(0, z.hurtFlash - dt);
    z.slow = Math.max(0, z.slow - dt);
    const slowMul = z.slow > 0 ? RAILGUN_SLOW.speedMult : 1;
    if (z.state === 'attack' || z.state === 'spit') {
      z.stateTimer = Math.max(0, z.stateTimer - dt);
      if (z.state === 'attack' && !z.attackHit && z.stateTimer <= animDur * (1 - hitFrac)) {
        z.attackHit = true;
        resolveZombieMeleeHit(world, z);
      }
      if (z.stateTimer <= 0) {
        z.state = 'chase';
        z.attackHit = false;
      }
    }

    // Apply knockback
    if (Math.abs(z.vx) > 0.02 || Math.abs(z.vy) > 0.02) {
      moveCircle(world.grid, z, z.radius, z.vx * dt, z.vy * dt);
      z.vx *= damp;
      z.vy *= damp;
    } else {
      z.vx = z.vy = 0;
    }

    const def = ZOMBIES[z.kind];

    // Bloater fuse
    if (z.state === 'fuse') {
      z.stateTimer -= dt;
      if (z.stateTimer <= 0) {
        world.killZombie(z, z.lastHitBy);
      }
      continue;
    }

    // Boss special abilities
    if (z.kind === 'boss' && updateBoss(world, z, dt)) continue;
    if (z.kind === 'matriarch' && updateMatriarch(world, z, dt)) continue;
    if (z.kind === 'overlord' && updateOverlord(world, z, dt)) continue;

    const target = world.nearestTarget(z.x, z.y);
    if (!target) {
      // Gentle idle wander when no target is alive
      const d = Math.hypot(z.wanderX - z.x, z.wanderY - z.y);
      if (d < 0.5) {
        z.wanderX = z.x + world.rng.range(-3, 3);
        z.wanderY = z.y + world.rng.range(-3, 3);
      } else {
        const nx = (z.wanderX - z.x) / d;
        const ny = (z.wanderY - z.y) / d;
        moveCircle(world.grid, z, z.radius, nx * z.speed * 0.35 * slowMul * dt, ny * z.speed * 0.35 * slowMul * dt);
        z.angle = Math.atan2(ny, nx);
        z.walkPhase += dt * 4 * slowMul;
      }
      continue;
    }

    const dx = target.x - z.x;
    const dy = target.y - z.y;
    const dist = Math.hypot(dx, dy);

    // Bloater proximity fuse
    if (def.explode && dist <= def.explode.trigger + target.radius) {
      z.state = 'fuse';
      z.stateTimer = def.explode.fuse;
      z.angle = Math.atan2(dy, dx);
      continue;
    }

    // Ranged attack (Spitter / Devil)
    let moveScale = 1;
    if (def.ranged && dist <= def.ranged.range && world.grid.los(z.x, z.y, target.x, target.y)) {
      if (z.rangedCd <= 0) {
        z.angle = Math.atan2(dy, dx);
        fireZombieProjectile(world, z, target.x, target.y);
        z.rangedCd = def.ranged.interval * world.rng.range(0.85, 1.15);
        z.state = 'spit';
        z.stateTimer = ZOMBIE_SPIT_ANIM;
      }
      if (dist <= def.ranged.keepDistance) {
        moveScale = 0.25;
      }
    }

    const kSpd = Math.hypot(z.vx, z.vy);
    if (z.hurtFlash > 0 || kSpd > 0.6) {
      moveScale *= isBossKind(z.kind) ? 0.85 : z.kind === 'brute' ? 0.35 : 0.08;
    }
    if (z.state === 'attack') {
      // Plant/slow down while executing melee swing so the windup and lunge read clearly
      moveScale *= z.kind === 'walker' && !z.attackHit ? 0.12 : 0.2;
    }

    const [sx, sy] = steerDir(world, z, target.x, target.y, dist);
    if (moveScale > 0) {
      moveCircle(world.grid, z, z.radius, sx * z.speed * moveScale * slowMul * dt, sy * z.speed * moveScale * slowMul * dt);
      z.walkPhase += dt * (4 + z.speed * 3) * moveScale * slowMul;
    }
    if (z.state !== 'attack') {
      z.angle = Math.atan2(dist < 3.5 ? dy : sy, dist < 3.5 ? dx : sx);
    } else if (!z.attackHit && z.stateTimer > animDur * (1 - hitFrac * 0.45)) {
      // Briefly track target during early windup, then lock strike direction
      z.angle = Math.atan2(dy, dx);
    }

    // Start melee swing vs target player (damage lands on animation hit frame)
    if (z.state !== 'attack' && def.damage > 0 && dist <= z.radius + target.radius + 0.28 && z.attackCd <= 0) {
      z.angle = Math.atan2(dy, dx);
      z.attackCd = def.attackInterval;
      z.state = 'attack';
      z.stateTimer = animDur;
      z.attackHit = false;
      world.emit({ t: 'zattack', x: z.x, y: z.y });
      continue;
    }

    // Start melee swing vs blocking barricade / barrel
    if (z.state !== 'attack' && z.attackCd <= 0) {
      const prop = blockingProp(world, z, sx, sy);
      if (prop) {
        const ha = Math.atan2(prop.y - z.y, prop.x - z.x);
        z.angle = ha;
        z.attackCd = def.attackInterval;
        z.state = 'attack';
        z.stateTimer = animDur;
        z.attackHit = false;
        world.emit({ t: 'zattack', x: z.x, y: z.y });
      }
    }
  }
}

/** Crowd separation: zombies push each other apart (mass-weighted) and lightly push against players. */
export function separateBodies(world: World): void {
  const zombies = world.zombies;
  const hash = world.hash;
  hash.clear();
  for (let i = 0; i < zombies.length; i++) {
    const z = zombies[i];
    if (z.hp > 0) hash.insert(i, z.x, z.y);
  }

  for (let i = 0; i < zombies.length; i++) {
    const a = zombies[i];
    if (a.hp <= 0) continue;
    const ma = ZOMBIES[a.kind].mass;
    hash.query(a.x, a.y, a.radius + 1.0, (j) => {
      if (j <= i) return;
      const b = zombies[j];
      if (b.hp <= 0) return;
      const minD = a.radius + b.radius;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= minD * minD) return;
      const d = Math.sqrt(d2);
      if (d < 1e-5) {
        dx = 1;
        dy = 0;
      } else {
        dx /= d;
        dy /= d;
      }
      const overlap = (minD - d) * 0.6;
      const mb = ZOMBIES[b.kind].mass;
      const total = ma + mb;
      const ra = mb / total;
      const rb = ma / total;
      a.x -= dx * overlap * ra;
      a.y -= dy * overlap * ra;
      b.x += dx * overlap * rb;
      b.y += dy * overlap * rb;
    });
  }

  // Zombie vs Player separation
  for (const p of world.players) {
    if (!world.isTargetable(p)) continue;
    hash.query(p.x, p.y, p.radius + 1.1, (j) => {
      const z = zombies[j];
      if (z.hp <= 0) return;
      const minD = p.radius + z.radius;
      let dx = z.x - p.x;
      let dy = z.y - p.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= minD * minD) return;
      const d = Math.sqrt(d2);
      if (d < 1e-5) {
        dx = 1;
        dy = 0;
      } else {
        dx /= d;
        dy /= d;
      }
      const overlap = (minD - d) * 0.7;
      const mz = ZOMBIES[z.kind].mass;
      const mp = 1.6;
      const tot = mp + mz;
      p.x -= dx * overlap * (mz / tot);
      p.y -= dy * overlap * (mz / tot);
      z.x += dx * overlap * (mp / tot);
      z.y += dy * overlap * (mp / tot);
    });
  }

  // Player vs Player separation
  for (let i = 0; i < world.players.length; i++) {
    const a = world.players[i];
    if (!world.isTargetable(a)) continue;
    for (let j = i + 1; j < world.players.length; j++) {
      const b = world.players[j];
      if (!world.isTargetable(b)) continue;
      const minD = a.radius + b.radius;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= minD * minD) continue;
      const d = Math.sqrt(d2);
      if (d < 1e-5) {
        dx = 1;
        dy = 0;
      } else {
        dx /= d;
        dy /= d;
      }
      const push = (minD - d) * 0.5;
      a.x -= dx * push;
      a.y -= dy * push;
      b.x += dx * push;
      b.y += dy * push;
    }
  }

  // Re-clamp everything out of walls after crowd pushing
  for (const z of zombies) if (z.hp > 0) resolveWalls(world.grid, z, z.radius);
  for (const p of world.players) if (p.alive) resolveWalls(world.grid, p, p.radius);
}
