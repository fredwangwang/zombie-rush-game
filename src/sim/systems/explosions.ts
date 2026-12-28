import { CLUSTER_BOMB, blastRadiusMult, explosionDamageMult, perkStacks } from '../../config/perks';
import { WEAPONS, damageFor, explosionRadiusFor, knockbackFor } from '../../config/weapons';
import { WEAPON_ORDER, type Placeable } from '../types';
import type { World } from '../World';

export const MINE_TRIGGER_DELAY = 0.45;

export interface ExplosionSpec {
  x: number;
  y: number;
  r: number;
  dmg: number;
  /** Override damage dealt to players (defaults to 60% of dmg). */
  playerDmg?: number;
  /** Player id who owns the explosion, or -1 for hostile / environment. */
  owner: number;
  knock?: number;
  /** If true, damages players unconditionally (e.g. Bloater explosion). */
  hostile?: boolean;
  /** Set on Cluster Bomb secondary blasts so they never spawn more bomblets. */
  noCluster?: boolean;
}

export function damagePlaceable(world: World, pl: Placeable, dmg: number, by: number): void {
  if (pl.hp <= 0) return;
  pl.hp -= dmg;
  if (pl.hp > 0) return;
  pl.hp = 0;
  world.emit({ t: 'propBreak', kind: pl.kind, x: pl.x, y: pl.y });
  const def = WEAPONS.mine;
  const lvl = world.getPlayer(pl.owner)?.levels[WEAPON_ORDER.indexOf('mine')] ?? 1;
  world.pendingExplosions.push({
    x: pl.x,
    y: pl.y,
    r: explosionRadiusFor(def, lvl),
    dmg: damageFor(def, lvl),
    owner: by >= 0 ? by : pl.owner,
    knock: knockbackFor(def, lvl),
  });
}

/**
 * Launch `stacks` bomblets outward from just inside the blast edge. Each carries HALF the parent's raw
 * damage; explodeNow re-applies the same explosion multipliers, so the final blast is exactly half.
 */
function spawnClusterBomblets(world: World, spec: ExplosionSpec, r: number, stacks: number): void {
  const count = Math.min(8, stacks);
  const phase = world.rng.range(0, Math.PI * 2);
  const offset = Math.min(0.45 * r, 1.0);
  for (let i = 0; i < count; i++) {
    const a = phase + (i * Math.PI * 2) / count;
    const x = spec.x + Math.cos(a) * offset;
    const y = spec.y + Math.sin(a) * offset;
    world.projectiles.push({
      id: world.newId(),
      kind: 'bomblet',
      x, y, prevX: x, prevY: y,
      z: CLUSTER_BOMB.startZ,
      vx: Math.cos(a) * CLUSTER_BOMB.speed,
      vy: Math.sin(a) * CLUSTER_BOMB.speed,
      vz: CLUSTER_BOMB.upSpeed,
      life: CLUSTER_BOMB.fuse,
      owner: spec.owner,
      damage: spec.dmg * CLUSTER_BOMB.damageFactor,
      radius: spec.r,
      playerDmg: spec.playerDmg !== undefined ? spec.playerDmg * CLUSTER_BOMB.damageFactor : undefined,
    });
  }
}

export function explodeNow(world: World, spec: ExplosionSpec): void {
  const ownerP = !spec.hostile && spec.owner >= 0 ? world.getPlayer(spec.owner) : undefined;
  const r = spec.r * (ownerP ? blastRadiusMult(perkStacks(ownerP.perks, 'blast_radius')) : 1);
  const dmg = spec.dmg * (ownerP ? explosionDamageMult(ownerP.perks) : 1);
  const napalm = ownerP ? perkStacks(ownerP.perks, 'napalm') : 0;
  const { x, y } = spec;
  const knock = spec.knock ?? 6;
  world.emit({ t: 'explosion', x, y, r });

  // Cluster Bomb: every explosion caused by a player launches one bouncing bomblet per stack.
  const cluster = ownerP && !spec.noCluster ? perkStacks(ownerP.perks, 'cluster_bomb') : 0;
  if (cluster > 0) spawnClusterBomblets(world, spec, r, cluster);

  // Zombies
  for (const z of world.zombies) {
    if (z.hp <= 0) continue;
    const dx = z.x - x;
    const dy = z.y - y;
    const d = Math.hypot(dx, dy);
    const maxR = r + z.radius;
    if (d >= maxR) continue;
    const falloff = Math.max(0.15, 1 - d / maxR);
    const nx = d > 1e-5 ? dx / d : 1;
    const ny = d > 1e-5 ? dy / d : 0;
    if (napalm > 0) {
      world.burnZombie(z, 2.0 + napalm * 1.2, spec.owner);
    }
    world.damageZombie(z, dmg * falloff, spec.owner, nx * knock * falloff, ny * knock * falloff, false, 'explosion');
  }

  // Players
  const basePlayerDmg = spec.playerDmg ?? dmg * 0.6;
  const by = spec.hostile ? -1 : spec.owner;
  for (const p of world.players) {
    if (!world.isTargetable(p)) continue;
    const dx = p.x - x;
    const dy = p.y - y;
    const d = Math.hypot(dx, dy);
    const maxR = r + p.radius;
    if (d >= maxR) continue;
    const falloff = Math.max(0.15, 1 - d / maxR);
    const nx = d > 1e-5 ? dx / d : 1;
    const ny = d > 1e-5 ? dy / d : 0;
    const pKnock = knock * falloff * 0.9;
    world.damagePlayer(p, basePlayerDmg * falloff, by, true, undefined, false, nx * pKnock, ny * pKnock);
  }
}

export function processExplosions(world: World): void {
  let guard = 0;
  while (world.pendingExplosions.length > 0 && guard < 64) {
    guard++;
    const batch = world.pendingExplosions;
    world.pendingExplosions = [];
    for (const spec of batch) explodeNow(world, spec);
  }
}

export function updatePlaceables(world: World, dt: number): void {
  for (const pl of world.placeables) {
    if (pl.hp <= 0) continue;
    if (pl.fuse > 0) {
      pl.fuse -= dt;
      if (pl.fuse <= 0) {
        damagePlaceable(world, pl, pl.hp + 1, pl.fuseOwner);
      }
      continue;
    }
    if (pl.kind === 'mine') {
      if (pl.armTimer > 0) {
        pl.armTimer = Math.max(0, pl.armTimer - dt);
        continue;
      }
      let triggered = false;
      for (const z of world.zombies) {
        if (z.hp <= 0) continue;
        const r = z.radius + 0.55;
        if ((z.x - pl.x) ** 2 + (z.y - pl.y) ** 2 < r * r) {
          triggered = true;
          break;
        }
      }
      if (!triggered && (world.settings.mode === 'deathmatch' || world.settings.friendlyFire)) {
        for (const p of world.players) {
          if (!world.isTargetable(p) || p.id === pl.owner) continue;
          const r = p.radius + 0.45;
          if ((p.x - pl.x) ** 2 + (p.y - pl.y) ** 2 < r * r) {
            triggered = true;
            break;
          }
        }
      }
      if (triggered) {
        // Triggered mines detonate after a short delay rather than instantaneously
        pl.fuse = MINE_TRIGGER_DELAY;
        pl.fuseOwner = pl.owner;
      }
    }
  }
}
