import { bossWaveRoster, PLAYER, SURVIVAL, hpScale, spawnInterval, speedScale, waveCount, waveWeights } from '../../config/balance';
import { PERKS, PERK_CATEGORIES, PERK_HOST_FORCE_DELAY, PERK_ORDER, bonusMaxArmor, clonePerks, perkEligible, perkStacks, type PerkId } from '../../config/perks';
import { WEAPON_ORDER, type Player, type SurvivalCheckpoint, type SurvivalState, type Zombie, type ZombieKind } from '../types';
import type { World } from '../World';

export function initSurvival(_world: World): SurvivalState {
  return {
    kind: 'survival',
    wave: 0,
    phase: 'rest',
    restTimer: SURVIVAL.firstRest,
    perkSelectElapsed: 0,
    toSpawn: 0,
    spawnTimer: 0,
    waveTotal: 0,
    killsThisWave: 0,
    totalKills: 0,
    bossSpawned: false,
    victoryCleared: false,
  };
}

export function captureSurvivalCheckpoint(world: World, wave: number): SurvivalCheckpoint {
  const totalKills = world.mode?.kind === 'survival' ? world.mode.totalKills : 0;
  return {
    wave: Math.max(1, wave),
    totalKills,
    players: world.players.map((p) => ({
      id: p.id,
      slot: p.slot,
      weapon: p.weapon,
      placeItem: p.placeItem,
      ammo: [...p.ammo],
      unlocked: p.unlocked,
      levels: [...p.levels],
      armor: p.armor,
      armorKind: p.armorKind,
      bestCombo: p.bestCombo,
      kills: p.kills,
      deaths: p.deaths,
      score: p.score,
      perks: clonePerks(p.perks),
    })),
  };
}

export function cloneSurvivalCheckpoint(cp: SurvivalCheckpoint): SurvivalCheckpoint {
  return {
    wave: cp.wave,
    totalKills: cp.totalKills,
    players: cp.players.map((p) => ({
      ...p,
      ammo: [...p.ammo],
      levels: [...p.levels],
      perks: clonePerks(p.perks),
    })),
  };
}

export function applySurvivalCheckpoint(world: World, cp: SurvivalCheckpoint): SurvivalState {
  for (const p of world.players) {
    const saved = cp.players.find((s) => s.id === p.id) ?? cp.players.find((s) => s.slot === p.slot);
    if (!saved) continue;
    p.unlocked = saved.unlocked | 1;
    p.levels = WEAPON_ORDER.map((_, i) => Math.max(1, Math.min(4, saved.levels[i] ?? 1)));
    p.ammo = WEAPON_ORDER.map((_, i) => (saved.ammo[i] !== undefined ? saved.ammo[i] : i === 0 ? -1 : 0));
    const wIdx = WEAPON_ORDER.indexOf(saved.weapon);
    const weaponValid = wIdx >= 0 && (p.unlocked & (1 << wIdx)) !== 0 && p.ammo[wIdx] !== 0;
    p.weapon = weaponValid ? saved.weapon : 'pistol';
    p.placeItem = saved.placeItem;
    p.perks = clonePerks(saved.perks);
    p.pendingPerks = null;
    p.maxArmor = PLAYER.maxArmor + bonusMaxArmor(p.perks);
    p.armor = Math.max(0, Math.min(p.maxArmor, saved.armor));
    p.armorKind = p.armor > 0 ? saved.armorKind : 'none';
    p.bestCombo = saved.bestCombo;
    p.kills = saved.kills;
    p.deaths = saved.deaths;
    p.score = saved.score;
    p.hp = p.maxHp;
    p.alive = true;
    p.downed = false;
    p.invuln = PLAYER.spawnInvuln;
    p.combo = 0;
    p.comboTimer = 0;
    p.vx = 0;
    p.vy = 0;
    p.burn = 0;
    p.hurtFlash = 0;
  }
  return {
    kind: 'survival',
    wave: Math.max(0, cp.wave - 1),
    phase: 'rest',
    restTimer: 2,
    perkSelectElapsed: 0,
    toSpawn: 0,
    spawnTimer: 0,
    waveTotal: 0,
    killsThisWave: 0,
    totalKills: cp.totalKills,
    bossSpawned: false,
    victoryCleared: cp.wave > SURVIVAL.victoryWave,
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
      p.beingRevived = false;
      p.reviveProgress = 0;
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
    if (!p.alive || !p.downed) {
      p.beingRevived = false;
      continue;
    }
    let reviver: Player | null = null;
    for (const o of world.players) {
      if (o.id === p.id || !world.isTargetable(o)) continue;
      if ((o.x - p.x) ** 2 + (o.y - p.y) ** 2 <= PLAYER.reviveRange * PLAYER.reviveRange) {
        reviver = o;
        break;
      }
    }
    if (reviver) {
      p.beingRevived = true;
      p.reviveProgress += dt / PLAYER.reviveTime;
      if (p.reviveProgress >= 1) {
        p.downed = false;
        p.beingRevived = false;
        p.downTimer = 0;
        p.hp = p.maxHp * 0.5;
        p.invuln = 2;
        p.reviveProgress = 0;
        world.emit({ t: 'revive', pid: p.id, by: reviver.id });
      }
    } else {
      p.beingRevived = false;
      // Dropping out of range slowly drains progress so a teammate can kite zombies away and return.
      p.reviveProgress = Math.max(0, p.reviveProgress - dt / PLAYER.reviveDecayTime);
      p.downTimer -= dt;
      if (p.downTimer <= 0) {
        p.downTimer = 0;
        p.downed = false;
        p.alive = false;
        p.reviveProgress = 0;
        world.emit({ t: 'pdeath', pid: p.id, x: p.x, y: p.y, killer: -1 });
      }
    }
  }

  if (m.phase === 'victory') {
    return;
  }

  if (m.phase === 'perk_select') {
    m.perkSelectElapsed += dt;
    if (world.players.every((p) => !p.pendingPerks || p.pendingPerks.length === 0)) {
      m.phase = 'rest';
      m.restTimer = 1.5;
      m.perkSelectElapsed = 0;
      world.survivalCheckpoint = captureSurvivalCheckpoint(world, m.wave + 1);
    }
    return;
  }

  if (m.phase === 'rest') {
    if (checkTeamWipe(world)) return;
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
          p.beingRevived = false;
          p.reviveProgress = 0;
          p.downTimer = 0;
          p.hp = p.maxHp * 0.5;
          p.invuln = 2;
          p.vx = 0;
          p.vy = 0;
          p.x = p.prevX = s.x;
          p.y = p.prevY = s.y;
          world.emit({ t: 'respawn', pid: p.id });
        }
      }

      world.survivalCheckpoint = captureSurvivalCheckpoint(world, m.wave);

      const isBoss = m.wave % SURVIVAL.bossEvery === 0;
      world.emit({ t: 'wave', n: m.wave, boss: isBoss });
    }
    return;
  }

  const isBossWave = m.wave % SURVIVAL.bossEvery === 0;

  // Wave cleared: downed teammates are revived right away instead of bleeding out through the rest
  // period (checked before team wipe so a downed squad that finishes the last zombie still gets up).
  if (m.toSpawn === 0 && (!isBossWave || m.bossSpawned) && world.zombies.length === 0) {
    m.phase = 'rest';
    m.restTimer = SURVIVAL.restTime;
    for (const p of world.players) {
      if (!p.alive) continue;
      if (p.downed) {
        p.downed = false;
        p.beingRevived = false;
        p.reviveProgress = 0;
        p.downTimer = 0;
        p.hp = p.maxHp * 0.5;
        p.invuln = 2;
        p.vx = 0;
        p.vy = 0;
        p.charge = 0;
        world.emit({ t: 'revive', pid: p.id, by: -1 });
      } else {
        p.hp = Math.min(p.maxHp, p.hp + 15);
      }
    }
    if (checkTeamWipe(world)) return;
    if (m.wave % 2 === 0 || isBossWave) {
      let anyOffered = false;
      for (const p of world.players) {
        const choices = rollPerksForPlayer(world, p);
        if (choices.length > 0) {
          p.pendingPerks = choices;
          anyOffered = true;
        } else {
          p.pendingPerks = null;
        }
      }
      if (anyOffered) {
        m.phase = 'perk_select';
        m.perkSelectElapsed = 0;
      }
    }
    world.survivalCheckpoint = captureSurvivalCheckpoint(world, m.wave + 1);
    world.emit({ t: 'waveClear', n: m.wave });
    if (m.wave === SURVIVAL.victoryWave && !m.victoryCleared) {
      m.victoryCleared = true;
      m.phase = 'victory';
      world.emit({ t: 'victory', wave: m.wave });
    }
    return;
  }

  if (checkTeamWipe(world)) return;

  if (isBossWave && !m.bossSpawned && m.toSpawn <= Math.ceil(m.waveTotal * 0.75)) {
    const roster = bossWaveRoster(m.wave);
    const hp = hpScale(m.wave);
    const spd = speedScale(m.wave);
    let roarPos = { x: 0, y: 0 };
    for (let i = 0; i < roster.length; i++) {
      const sp = pickZombieSpawn(world);
      const jx = roster.length > 1 ? world.rng.range(-0.6, 0.6) : 0;
      const jy = roster.length > 1 ? world.rng.range(-0.6, 0.6) : 0;
      world.spawnZombie(roster[i], sp.x + jx, sp.y + jy, hp, spd);
      roarPos = sp;
    }
    m.bossSpawned = true;
    world.emit({ t: 'bossRoar', x: roarPos.x, y: roarPos.y });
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
    p.beingRevived = false;
    // Downed players keep only a slow sidearm until revived.
    p.weapon = 'pistol';
    p.charge = 0;
    world.emit({ t: 'pdown', pid: p.id });
  } else {
    p.alive = false;
    p.downed = false;
    p.beingRevived = false;
    p.reviveProgress = 0;
    world.emit({ t: 'pdeath', pid: p.id, x: p.x, y: p.y, killer: by });
    checkTeamWipe(world);
  }
}

export function onZombieKilledSurvival(_world: World, m: SurvivalState, _z: Zombie): void {
  m.killsThisWave++;
  m.totalKills++;
}

export function rollPerksForPlayer(world: World, p: Player): PerkId[] {
  // One-time cards are filtered out once owned, and never offered before their category synergies are active.
  const eligible = PERK_ORDER.filter((id) => perkEligible(p.perks, id));
  if (eligible.length <= 3) return [...eligible];

  const chosen: PerkId[] = [];
  const cats = [...PERK_CATEGORIES];
  // Shuffle categories deterministically so 3 choices span distinct categories when possible
  for (let i = cats.length - 1; i > 0; i--) {
    const j = world.rng.int(i + 1);
    const tmp = cats[i];
    cats[i] = cats[j];
    cats[j] = tmp;
  }
  for (const cat of cats) {
    const pool = eligible.filter((id) => PERKS[id].category === cat && !chosen.includes(id));
    if (pool.length > 0 && chosen.length < 3) {
      chosen.push(world.rng.pick(pool));
    }
  }
  while (chosen.length < 3) {
    const rem = eligible.filter((id) => !chosen.includes(id));
    if (rem.length === 0) break;
    chosen.push(world.rng.pick(rem));
  }
  return chosen;
}

export function pickPerk(world: World, playerId: number, perkId: PerkId): boolean {
  if (world.mode.kind !== 'survival' || world.mode.phase !== 'perk_select') return false;
  const p = world.getPlayer(playerId);
  if (!p || !p.pendingPerks || !p.pendingPerks.includes(perkId)) return false;
  if (!perkEligible(p.perks, perkId)) return false;
  const cur = perkStacks(p.perks, perkId);
  p.perks[perkId] = cur + 1;
  p.pendingPerks = null;
  if (perkId === 'heavy_armor') {
    p.maxArmor = PLAYER.maxArmor + bonusMaxArmor(p.perks);
    p.armor = Math.min(p.maxArmor, p.armor + 40);
    if (p.armorKind === 'none') p.armorKind = 'kevlar';
  }
  world.emit({ t: 'perkPick', pid: p.id, perk: perkId });
  if (world.players.every((q) => !q.pendingPerks || q.pendingPerks.length === 0)) {
    world.mode.phase = 'rest';
    world.mode.restTimer = 1.5;
    world.mode.perkSelectElapsed = 0;
    world.survivalCheckpoint = captureSurvivalCheckpoint(world, world.mode.wave + 1);
  }
  return true;
}

export function forceFinishPerkSelect(world: World): boolean {
  if (world.mode.kind !== 'survival' || world.mode.phase !== 'perk_select') return false;
  if (world.mode.perkSelectElapsed < PERK_HOST_FORCE_DELAY) return false;
  for (const p of world.players) {
    if (p.pendingPerks && p.pendingPerks.length > 0) {
      pickPerk(world, p.id, p.pendingPerks[0]);
    }
  }
  if (world.mode.phase === 'perk_select') {
    world.mode.phase = 'rest';
    world.mode.restTimer = 1.5;
    world.mode.perkSelectElapsed = 0;
    world.survivalCheckpoint = captureSurvivalCheckpoint(world, world.mode.wave + 1);
  }
  return true;
}

export function continueAfterVictory(world: World): boolean {
  if (world.mode.kind !== 'survival' || world.mode.phase !== 'victory') return false;
  const hasPendingPerks = world.players.some((p) => p.pendingPerks && p.pendingPerks.length > 0);
  if (hasPendingPerks) {
    world.mode.phase = 'perk_select';
    world.mode.perkSelectElapsed = 0;
  } else {
    world.mode.phase = 'rest';
    world.mode.restTimer = 2.0;
  }
  return true;
}
