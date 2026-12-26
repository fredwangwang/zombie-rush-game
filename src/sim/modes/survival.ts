import { PLAYER, SURVIVAL, hpScale, spawnInterval, speedScale, waveCount, waveWeights } from '../../config/balance';
import type { Player, SurvivalState, Zombie, ZombieKind } from '../types';
import type { World } from '../World';

export function initSurvival(_world: World): SurvivalState {
  return {
    kind: 'survival',
    wave: 0,
    phase: 'rest',
    restTimer: SURVIVAL.firstRest,
    toSpawn: 0,
    spawnTimer: 0,
    waveTotal: 0,
    killsThisWave: 0,
    totalKills: 0,
    bossSpawned: false,
  };
}

function pickWeightedKind(world: World, wave: number): ZombieKind {
  const weights = waveWeights(wave);
  let total = 0;
  for (const [, w] of weights) total += w;
  let r = world.rng.next() * total;
  for (const [k, w] of weights) {
    r -= w;
    if (r <= 0) return k;
  }
  return weights[0][0];
}

function pickZombieSpawn(world: World): { x: number; y: number } {
  const spawns = world.grid.zombieSpawns;
  if (spawns.length === 0) return { x: 1.5, y: 1.5 };
  const far = spawns.filter((s) =>
    world.players.every((p) => !world.isTargetable(p) || (p.x - s.x) ** 2 + (p.y - s.y) ** 2 > 36),
  );
  const pool = far.length > 0 ? far : spawns;
  return world.rng.pick(pool);
}

function checkTeamWipe(world: World): boolean {
  if (world.players.length === 0) return false;
  if (world.players.some((p) => p.alive && !p.downed)) return false;
  for (const p of world.players) {
    if (p.downed) {
      p.downed = false;
      p.alive = false;
      world.emit({ t: 'pdeath', pid: p.id, x: p.x, y: p.y, killer: -1 });
    }
  }
  world.gameOver = true;
  world.emit({ t: 'gameOver', winner: -1 });
  return true;
}

export function updateSurvival(world: World, m: SurvivalState, dt: number): void {
  // Co-op bleed-out and revive
  for (const p of world.players) {
    if (!p.alive || !p.downed) continue;
    let reviver: Player | null = null;
    for (const o of world.players) {
      if (o.id === p.id || !world.isTargetable(o)) continue;
      if ((o.x - p.x) ** 2 + (o.y - p.y) ** 2 <= PLAYER.reviveRange * PLAYER.reviveRange) {
        reviver = o;
        break;
      }
    }
    if (reviver) {
      p.reviveProgress += dt / PLAYER.reviveTime;
      if (p.reviveProgress >= 1) {
        p.downed = false;
        p.hp = p.maxHp * 0.5;
        p.invuln = 2;
        p.reviveProgress = 0;
        world.emit({ t: 'revive', pid: p.id, by: reviver.id });
      }
    } else {
      p.reviveProgress = Math.max(0, p.reviveProgress - dt * 0.5);
      p.downTimer -= dt;
      if (p.downTimer <= 0) {
        p.downed = false;
        p.alive = false;
        world.emit({ t: 'pdeath', pid: p.id, x: p.x, y: p.y, killer: -1 });
      }
    }
  }

  if (checkTeamWipe(world)) return;

  if (m.phase === 'rest') {
    m.restTimer -= dt;
    if (m.restTimer <= 0) {
      m.wave++;
      m.phase = 'active';
      const total = waveCount(m.wave, Math.max(1, world.players.length));
      m.toSpawn = total;
      m.waveTotal = total;
      m.killsThisWave = 0;
      m.spawnTimer = 0.2;
      m.bossSpawned = false;

      // Bring bled-out co-op teammates back at half health for the new wave
      for (const p of world.players) {
        if (!p.alive) {
          const s = world.grid.playerSpawns[p.slot % world.grid.playerSpawns.length];
          p.alive = true;
          p.downed = false;
          p.hp = p.maxHp * 0.5;
          p.invuln = 2;
          p.x = p.prevX = s.x;
          p.y = p.prevY = s.y;
          world.emit({ t: 'respawn', pid: p.id });
        }
      }

      const isBoss = m.wave % SURVIVAL.bossEvery === 0;
      world.emit({ t: 'wave', n: m.wave, boss: isBoss });
    }
    return;
  }

  const isBossWave = m.wave % SURVIVAL.bossEvery === 0;
  if (isBossWave && !m.bossSpawned && m.toSpawn <= Math.ceil(m.waveTotal * 0.75)) {
    const sp = pickZombieSpawn(world);
    world.spawnZombie('boss', sp.x, sp.y, hpScale(m.wave), speedScale(m.wave));
    m.bossSpawned = true;
    world.emit({ t: 'bossRoar', x: sp.x, y: sp.y });
  }

  if (m.toSpawn > 0 && world.zombies.length < SURVIVAL.maxAlive) {
    m.spawnTimer -= dt;
    if (m.spawnTimer <= 0) {
      const sp = pickZombieSpawn(world);
      const kind = pickWeightedKind(world, m.wave);
      const jx = world.rng.range(-0.25, 0.25);
      const jy = world.rng.range(-0.25, 0.25);
      world.spawnZombie(kind, sp.x + jx, sp.y + jy, hpScale(m.wave), speedScale(m.wave));
      m.toSpawn--;
      m.spawnTimer = spawnInterval(m.wave, Math.max(1, world.players.length));
    }
  }

  if (m.toSpawn === 0 && (!isBossWave || m.bossSpawned) && world.zombies.length === 0) {
    m.phase = 'rest';
    m.restTimer = SURVIVAL.restTime;
    for (const p of world.players) {
      if (p.alive && !p.downed) p.hp = Math.min(p.maxHp, p.hp + 15);
    }
    world.emit({ t: 'waveClear', n: m.wave });
  }
}

export function onPlayerKilledSurvival(world: World, p: Player, by: number): void {
  p.deaths++;
  const teammateStanding = world.players.some((o) => o.id !== p.id && o.alive && !o.downed);
  if (world.settings.shareCombo) {
    if (!teammateStanding) {
      for (const q of world.players) {
        q.combo = 0;
        q.comboTimer = 0;
      }
    }
  } else {
    p.combo = 0;
    p.comboTimer = 0;
  }
  if (teammateStanding) {
    p.downed = true;
    p.downTimer = PLAYER.downTime;
    p.reviveProgress = 0;
    world.emit({ t: 'pdown', pid: p.id });
  } else {
    p.alive = false;
    p.downed = false;
    world.emit({ t: 'pdeath', pid: p.id, x: p.x, y: p.y, killer: by });
    checkTeamWipe(world);
  }
}

export function onZombieKilledSurvival(_world: World, m: SurvivalState, _z: Zombie): void {
  m.killsThisWave++;
  m.totalKills++;
}
