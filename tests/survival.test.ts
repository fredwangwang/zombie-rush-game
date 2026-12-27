import { describe, expect, it } from 'vitest';
import {
  bossWaveRoster,
  DT,
  hpScale,
  PLAYER,
  spawnInterval,
  speedScale,
  SURVIVAL,
  waveCount,
} from '../src/config/balance';
import { arena } from '../src/config/maps/arena';
import { warehouse } from '../src/config/maps/warehouse';
import { continueAfterVictory } from '../src/sim/modes/survival';
import { decodeSnapshot, encodeSnapshot } from '../src/net/codec';
import { World } from '../src/sim/World';
import { DEFAULT_SETTINGS, emptyInput } from '../src/sim/types';

describe('survival & deathmatch modes', () => {
  it('computes wave count formula and multiplayer multiplier accurately', () => {
    // 8 + 4n + 0.5n^2
    expect(waveCount(1, 1)).toBe(Math.floor(8 + 4 + 0.5));
    expect(waveCount(4, 1)).toBe(Math.floor(8 + 16 + 8));
    expect(waveCount(10, 1)).toBe(Math.floor(8 + 40 + 50));
    // Multiplayer: x (1 + 0.5 * (players - 1))
    expect(waveCount(4, 2)).toBe(Math.floor(32 * 1.5));
    expect(waveCount(4, 4)).toBe(Math.floor(32 * 2.5));
  });

  it('spawns wave 1 after rest period and ends game when solo player dies', () => {
    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
      players: [{ id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false }],
      seed: 42,
    });

    const empty = new Map([[1, emptyInput()]]);
    // Step past initial rest period (3s = 180 ticks) + a bit for first spawn
    for (let i = 0; i < Math.ceil((SURVIVAL.firstRest + 1.5) / DT); i++) {
      w.step(empty);
    }
    expect(w.mode.kind === 'survival' && w.mode.wave).toBe(1);
    expect(w.zombies.length).toBeGreaterThan(0);

    // Kill the solo player -> immediate gameOver
    w.players[0].invuln = 0;
    w.damagePlayer(w.players[0], 999, -1, false);
    expect(w.players[0].alive).toBe(false);
    expect(w.gameOver).toBe(true);
  });

  it('downs a co-op player instead of instant death and lets a teammate revive in 3s', () => {
    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
      players: [
        { id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false },
        { id: 2, slot: 1, name: 'P2', group: 0, aimAssist: false },
      ],
      seed: 7,
    });
    const [p1, p2] = w.players;
    p1.x = p1.prevX = 14.5;
    p1.y = p1.prevY = 14.5;
    p2.x = p2.prevX = 15.2; // within PLAYER.reviveRange (1.3)
    p2.y = p2.prevY = 14.5;
    p1.invuln = 0;

    w.damagePlayer(p1, 200, -1, false);
    expect(p1.downed).toBe(true);
    expect(w.gameOver).toBe(false);

    let revived = false;
    for (let i = 0; i < Math.ceil((PLAYER.reviveTime + 0.2) / DT); i++) {
      const evs = w.step(new Map());
      if (evs.some((e) => e.t === 'revive' && e.pid === 1)) revived = true;
    }
    expect(revived).toBe(true);
    expect(p1.downed).toBe(false);
    expect(p1.hp).toBeGreaterThan(0);
  });

  it('lets a downed player crawl and fire a slow pistol, but locks movement while a teammate revives them', () => {
    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
      players: [
        { id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false },
        { id: 2, slot: 1, name: 'P2', group: 0, aimAssist: false },
      ],
      seed: 21,
    });
    const [p1, p2] = w.players;
    p1.x = p1.prevX = 14.5;
    p1.y = p1.prevY = 14.5;
    p2.x = p2.prevX = 21.5;
    p2.y = p2.prevY = 14.5;
    p1.weapon = 'shotgun';
    p1.invuln = 0;
    w.damagePlayer(p1, 200, -1, false);
    expect(p1.downed).toBe(true);
    expect(p1.weapon).toBe('pistol');

    const startX = p1.x;
    let muzzleShots = 0;
    // 1.5s of held fire + crawl, in open floor before wave 1 spawns (3s initial rest).
    for (let i = 0; i < Math.ceil(1.5 / DT); i++) {
      const evs = w.step(new Map([[1, { ...emptyInput(), moveX: 1, aimX: 1, aimY: 0, fire: true }]]));
      for (const e of evs) if (e.t === 'muzzle' && e.pid === 1) {
        expect(e.w).toBe('pistol');
        muzzleShots++;
      }
    }
    const crawled = p1.x - startX;
    const expectedCrawl = PLAYER.speed * PLAYER.downSpeedMult * 1.5;
    expect(crawled).toBeGreaterThan(expectedCrawl * 0.85);
    expect(crawled).toBeLessThan(expectedCrawl * 1.15);
    expect(crawled).toBeLessThan(PLAYER.speed * 1.5);
    // Slow pistol: 0.32s * 2.5 = 0.8s between shots -> 2 shots in 1.5s (normal pistol would fire 5).
    expect(muzzleShots).toBe(2);
    expect(p1.angle).toBeCloseTo(0, 5);

    // Teammate steps into revive range: downed player is locked in place while being revived.
    p2.x = p2.prevX = p1.x + 0.5;
    p2.y = p2.prevY = p1.y;
    w.step(new Map());
    expect(p1.beingRevived).toBe(true);
    const lockedX = p1.x;
    const lockedY = p1.y;
    for (let i = 0; i < Math.ceil(0.5 / DT); i++) {
      w.step(new Map([[1, { ...emptyInput(), moveX: -1, moveY: 0.5, aimX: 0, aimY: 1 }]]));
    }
    expect(p1.beingRevived).toBe(true);
    expect(p1.x).toBe(lockedX);
    expect(p1.y).toBe(lockedY);
    expect(p1.moving).toBe(false);
    expect(p1.reviveProgress).toBeGreaterThan(0.1);
  });

  it('slowly drains partial revive progress after the reviver leaves range, and resumes on return', () => {
    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
      players: [
        { id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false },
        { id: 2, slot: 1, name: 'P2', group: 0, aimAssist: false },
      ],
      seed: 22,
    });
    const [p1, p2] = w.players;
    p1.x = p1.prevX = 14.5;
    p1.y = p1.prevY = 14.5;
    p2.x = p2.prevX = 15.0;
    p2.y = p2.prevY = 14.5;
    p1.invuln = 0;
    w.damagePlayer(p1, 200, -1, false);
    expect(p1.downed).toBe(true);

    // 1.5s of reviving fills ~50% of the bar.
    for (let i = 0; i < Math.ceil(1.5 / DT); i++) w.step(new Map());
    expect(p1.beingRevived).toBe(true);
    const before = p1.reviveProgress;
    expect(before).toBeGreaterThan(0.45);
    expect(before).toBeLessThan(0.55);

    // Reviver leaves range: progress drains slowly instead of resetting immediately.
    p2.x = p2.prevX = 22.5;
    w.step(new Map());
    expect(p1.beingRevived).toBe(false);
    expect(p1.reviveProgress).toBeLessThan(before);
    expect(p1.reviveProgress).toBeGreaterThan(before - 0.01);

    // 3s out of range drains 3/8 of the bar (old 0.5/s drain would have wiped it in 2s), keeping some progress.
    const afterLeave = p1.reviveProgress;
    for (let i = 0; i < Math.ceil(3 / DT); i++) w.step(new Map());
    const decayed = afterLeave - p1.reviveProgress;
    expect(decayed).toBeGreaterThan(0.3);
    expect(decayed).toBeLessThan(0.45);
    expect(p1.reviveProgress).toBeGreaterThan(0.05);
    expect(p1.downed).toBe(true);
    expect(p1.alive).toBe(true);

    // Returning to range resumes from the remaining progress and finishes the revive.
    p2.x = p2.prevX = p1.x + 0.5;
    p2.y = p2.prevY = p1.y;
    let revived = false;
    for (let i = 0; i < Math.ceil((PLAYER.reviveTime + 0.2) / DT); i++) {
      const evs = w.step(new Map());
      if (evs.some((e) => e.t === 'revive' && e.pid === 1 && e.by === 2)) revived = true;
      if (revived) break;
    }
    expect(revived).toBe(true);
    expect(p1.downed).toBe(false);
    expect(p1.beingRevived).toBe(false);
  });

  it('revives downed players immediately when a wave is cleared', () => {
    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
      players: [
        { id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false },
        { id: 2, slot: 1, name: 'P2', group: 0, aimAssist: false },
      ],
      seed: 23,
    });
    const [p1, p2] = w.players;
    for (let i = 0; i < 400; i++) {
      w.step(new Map());
      if (w.mode.kind === 'survival' && w.mode.wave === 1 && w.mode.phase === 'active') break;
    }
    expect(w.mode.kind === 'survival' && w.mode.phase).toBe('active');

    // Wave is over with no zombies left; P2 is mid-countdown and out of revive range.
    if (w.mode.kind === 'survival') {
      w.mode.toSpawn = 0;
      w.mode.bossSpawned = true;
    }
    w.zombies = [];
    p1.x = p1.prevX = 14.5;
    p1.y = p1.prevY = 14.5;
    p1.hp = 50;
    p2.x = p2.prevX = 22.5;
    p2.y = p2.prevY = 14.5;
    p2.downed = true;
    p2.downTimer = 8;
    p2.reviveProgress = 0.4;
    p2.hp = 0;
    p2.weapon = 'pistol';

    const evs = w.step(new Map());
    expect(evs.some((e) => e.t === 'waveClear' && e.n === 1)).toBe(true);
    expect(evs.some((e) => e.t === 'revive' && e.pid === 2)).toBe(true);
    expect(p2.downed).toBe(false);
    expect(p2.alive).toBe(true);
    expect(p2.hp).toBe(p2.maxHp * 0.5);
    expect(p2.reviveProgress).toBe(0);
    expect(p2.downTimer).toBe(0);
    expect(p2.beingRevived).toBe(false);
    expect(p1.hp).toBe(65);
    expect(w.mode.kind === 'survival' && w.mode.phase).toBe('rest');
  });

  it('revives a fully downed squad when it clears the last zombie instead of team-wiping', () => {
    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
      players: [
        { id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false },
        { id: 2, slot: 1, name: 'P2', group: 0, aimAssist: false },
      ],
      seed: 24,
    });
    const [p1, p2] = w.players;
    for (let i = 0; i < 400; i++) {
      w.step(new Map());
      if (w.mode.kind === 'survival' && w.mode.wave === 1 && w.mode.phase === 'active') break;
    }
    if (w.mode.kind === 'survival') {
      w.mode.toSpawn = 0;
      w.mode.bossSpawned = true;
    }
    w.zombies = [];
    for (const p of [p1, p2]) {
      p.downed = true;
      p.downTimer = 10;
      p.reviveProgress = 0;
      p.hp = 0;
    }

    const evs = w.step(new Map());
    expect(w.gameOver).toBe(false);
    expect(evs.some((e) => e.t === 'waveClear')).toBe(true);
    expect(p1.downed).toBe(false);
    expect(p2.downed).toBe(false);
    expect(p1.alive && p2.alive).toBe(true);
    expect(p1.hp).toBe(p1.maxHp * 0.5);
    expect(p2.hp).toBe(p2.maxHp * 0.5);
    expect(w.mode.kind === 'survival' && w.mode.phase).toBe('rest');
  });

  it('deathmatch awards winner at kill limit and spawns weapon crates', () => {
    const w = new World({
      map: arena,
      settings: { ...DEFAULT_SETTINGS, mode: 'deathmatch', mapId: 'arena', killLimit: 2, timeLimit: 120 },
      players: [
        { id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false },
        { id: 2, slot: 1, name: 'P2', group: 0, aimAssist: false },
      ],
      seed: 99,
    });

    expect(w.pickups.some((pk) => pk.kind === 'weapon')).toBe(true);
    const p2 = w.players[1];

    // Kill P2 twice by P1
    p2.invuln = 0;
    w.damagePlayer(p2, 200, 1, false);
    expect(w.players[0].kills).toBe(1);
    expect(w.gameOver).toBe(false);

    // Wait for respawn
    for (let i = 0; i < Math.ceil((PLAYER.respawnTime + 0.1) / DT); i++) w.step(new Map());
    expect(p2.alive).toBe(true);
    p2.invuln = 0;
    w.damagePlayer(p2, 200, 1, false);
    expect(w.players[0].kills).toBe(2);
    expect(w.gameOver).toBe(true);
    expect(w.mode.kind === 'deathmatch' && w.mode.winner).toBe(1);
  });

  it('revive pickup stays uncollected when everyone is alive, then revives a random downed/dead teammate', () => {
    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
      players: [
        { id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false },
        { id: 2, slot: 1, name: 'P2', group: 0, aimAssist: false },
        { id: 3, slot: 2, name: 'P3', group: 0, aimAssist: false },
      ],
      seed: 123,
    });
    const [p1, p2, p3] = w.players;
    p1.x = p1.prevX = 14.5;
    p1.y = p1.prevY = 14.5;
    p2.x = p2.prevX = 20.5;
    p2.y = p2.prevY = 14.5;
    p3.x = p3.prevX = 22.5;
    p3.y = p3.prevY = 14.5;

    // Healthy team: pickup must NOT be consumed
    w.spawnPickup('revive', 14.5, 14.5, null, 20);
    w.step(new Map());
    expect(w.pickups.some((pk) => pk.kind === 'revive' && pk.life > 0)).toBe(true);

    // One downed, one dead: picking up revive brings exactly one back
    p2.downed = true;
    p2.downTimer = 15;
    p2.hp = 1;
    p3.alive = false;
    p3.downed = false;
    p3.hp = 0;

    const evs = w.step(new Map());
    expect(evs.some((e) => e.t === 'pickup' && e.kind === 'revive' && e.pid === 1)).toBe(true);
    const revEv = evs.find((e) => e.t === 'revive' && e.by === 1);
    expect(revEv).toBeTruthy();

    const revivedPlayer = revEv && revEv.t === 'revive' ? w.players.find((p) => p.id === revEv.pid)! : null;
    expect(revivedPlayer).not.toBeNull();
    expect(revivedPlayer!.alive).toBe(true);
    expect(revivedPlayer!.downed).toBe(false);
    expect(revivedPlayer!.hp).toBe(revivedPlayer!.maxHp * 0.5);
    expect(revivedPlayer!.invuln).toBe(2);
    // If the dead teammate was revived, they spawn at the savior's location
    if (revivedPlayer!.id === p3.id) {
      expect(p3.x).toBe(p1.x);
      expect(p3.y).toBe(p1.y);
    }
    // Pickup is consumed
    expect(w.pickups.some((pk) => pk.kind === 'revive' && pk.life > 0)).toBe(false);
    // Exactly one teammate remains needing revive
    const stillNeeding = [p2, p3].filter((p) => !p.alive || p.downed);
    expect(stillNeeding.length).toBe(1);
  });

  it('drops revive pickup from boss in co-op only when a teammate is downed or dead', () => {
    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
      players: [
        { id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false },
        { id: 2, slot: 1, name: 'P2', group: 0, aimAssist: false },
      ],
      seed: 55,
    });
    const b1 = w.spawnZombie('boss', 15, 15);
    w.killZombie(b1, 1);
    expect(w.pickups.some((pk) => pk.kind === 'revive')).toBe(false);

    w.players[1].downed = true;
    const b2 = w.spawnZombie('boss', 16, 15);
    w.killZombie(b2, 1);
    expect(w.pickups.some((pk) => pk.kind === 'revive')).toBe(true);
  });

  it('captures a wave-start checkpoint and retries the current wave with preserved gear and fair stats', () => {
    const specs = [{ id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false }];
    const settings = { ...DEFAULT_SETTINGS, mode: 'survival' as const };
    const w = new World({ map: warehouse, settings, players: specs, seed: 88 });

    // Advance into Wave 1 so wave 1 starts, then simulate clearing Wave 1 and entering Wave 2 with upgraded gear
    for (let i = 0; i < 200; i++) {
      w.step(new Map());
      if (w.mode.kind === 'survival' && w.mode.wave === 1 && w.mode.phase === 'active') break;
    }
    expect(w.survivalCheckpoint?.wave).toBe(1);

    const p = w.players[0];
    p.unlocked = 0b111; // pistol, uzi, shotgun
    p.levels[1] = 3;
    p.ammo[1] = 120;
    p.ammo[2] = 28;
    p.weapon = 'shotgun';
    p.armor = 75;
    p.armorKind = 'thorns';
    p.score = 4200;
    p.kills = 18;
    p.bestCombo = 12;
    if (w.mode.kind === 'survival') {
      w.mode.toSpawn = 0;
      w.mode.totalKills = 18;
      w.zombies = [];
    }
    // Clear Wave 1 and advance through rest into Wave 2 active
    for (let i = 0; i < 400; i++) {
      w.step(new Map());
      if (w.mode.kind === 'survival' && w.mode.wave === 2 && w.mode.phase === 'active') break;
    }
    expect(w.mode.kind === 'survival' && w.mode.wave).toBe(2);
    expect(w.survivalCheckpoint?.wave).toBe(2);

    // Spend ammo, lose armor, gain mid-wave score, then die on Wave 2
    p.ammo[2] = 0;
    p.armor = 0;
    p.armorKind = 'none';
    p.score = 6500;
    p.kills = 25;
    p.invuln = 0;
    w.damagePlayer(p, 999, -1, false);
    expect(w.gameOver).toBe(true);

    // Retry from current wave using captured checkpoint
    const retry = new World({
      map: warehouse,
      settings,
      players: specs,
      seed: 89,
      survivalCheckpoint: w.survivalCheckpoint!,
    });
    const rp = retry.players[0];
    expect(retry.gameOver).toBe(false);
    expect(retry.mode.kind === 'survival' && retry.mode.wave).toBe(1);
    expect(retry.mode.kind === 'survival' && retry.mode.phase).toBe('rest');
    expect(retry.survivalCheckpoint?.wave).toBe(2);
    expect(rp.hp).toBe(rp.maxHp);
    expect(rp.alive).toBe(true);
    expect(rp.unlocked).toBe(0b111);
    expect(rp.levels[1]).toBe(3);
    expect(rp.ammo[1]).toBe(120);
    expect(rp.ammo[2]).toBe(28);
    expect(rp.weapon).toBe('shotgun');
    expect(rp.armor).toBe(75);
    expect(rp.armorKind).toBe('thorns');
    expect(rp.score).toBe(4200);
    expect(rp.kills).toBe(18);
    expect(rp.combo).toBe(0);

    // Advance past short rest -> enters Wave 2 fresh
    for (let i = 0; i < 150; i++) {
      retry.step(new Map());
      if (retry.mode.kind === 'survival' && retry.mode.wave === 2 && retry.mode.phase === 'active') break;
    }
    expect(retry.mode.kind === 'survival' && retry.mode.wave).toBe(2);
    expect(retry.mode.kind === 'survival' && retry.mode.phase).toBe('active');
    expect(retry.survivalCheckpoint?.wave).toBe(2);
  });

  it('spawns escalating boss rosters at waves 10, 20, and 30+', () => {
    expect(bossWaveRoster(9)).toEqual([]);
    expect(bossWaveRoster(10)).toEqual(['boss']);
    expect(bossWaveRoster(20)).toEqual(['boss', 'matriarch']);
    expect(bossWaveRoster(30)).toEqual(['boss', 'matriarch', 'overlord']);
    expect(bossWaveRoster(40)).toEqual(['boss', 'matriarch', 'overlord']);

    const checkWaveSpawns = (wave: number, expected: string[]) => {
      const w = new World({
        map: warehouse,
        settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
        players: [{ id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false }],
        seed: 70 + wave,
      });
      if (w.mode.kind === 'survival') {
        w.mode.wave = wave;
        w.mode.phase = 'active';
        w.mode.waveTotal = 40;
        w.mode.toSpawn = 20;
        w.mode.spawnTimer = 999;
        w.mode.bossSpawned = false;
      }
      w.step(new Map());
      const spawned = w.zombies.map((z) => z.kind).sort();
      expect(spawned).toEqual([...expected].sort());
    };

    checkWaveSpawns(10, ['boss']);
    checkWaveSpawns(20, ['boss', 'matriarch']);
    checkWaveSpawns(30, ['boss', 'matriarch', 'overlord']);
  });

  it('gives each boss its distinct summon pool', () => {
    const triggerSummon = (bossKind: 'boss' | 'matriarch' | 'overlord', seed: number) => {
      const w = new World({
        map: warehouse,
        settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
        players: [{ id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false }],
        seed,
      });
      // Keep player far enough that close-range slam/nova doesn't override ranged summon roll
      w.players[0].x = 2.5;
      w.players[0].y = 14.5;
      const boss = w.spawnZombie(bossKind, 18.5, 14.5);
      // Force several summon cycles across RNG rolls
      const seen = new Set<string>();
      for (let i = 0; i < 12; i++) {
        w.zombies = [boss];
        boss.state = 'chase';
        boss.specialCd = 0;
        w.step(new Map());
        for (const z of w.zombies) {
          if (z.id !== boss.id) seen.add(z.kind);
        }
      }
      return seen;
    };

    const bruteSummons = triggerSummon('boss', 11);
    expect(bruteSummons.size).toBeGreaterThan(0);
    expect([...bruteSummons].every((k) => k === 'walker')).toBe(true);

    const matriarchSummons = triggerSummon('matriarch', 22);
    expect(matriarchSummons.has('spitter')).toBe(true);
    expect(matriarchSummons.has('runner')).toBe(true);
    expect([...matriarchSummons].every((k) => k === 'spitter' || k === 'runner')).toBe(true);

    const overlordSummons = triggerSummon('overlord', 33);
    expect(overlordSummons.has('devil')).toBe(true);
  });

  it('triggers victory phase on clearing wave 30, replicates it, and ramps difficulty steeply after', () => {
    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
      players: [{ id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false }],
      seed: 99,
    });
    if (w.mode.kind === 'survival') {
      w.mode.wave = 30;
      w.mode.phase = 'active';
      w.mode.toSpawn = 0;
      w.mode.bossSpawned = true;
    }
    w.zombies = [];

    const events = w.step(new Map());
    expect(events.some((e) => e.t === 'victory' && e.wave === 30)).toBe(true);
    expect(w.mode.kind === 'survival' && w.mode.phase).toBe('victory');

    // Network codec preserves victory phase
    const snap = decodeSnapshot(encodeSnapshot(w, null));
    expect(snap.mode.kind === 'survival' && snap.mode.phase).toBe('victory');

    // World stays paused while waiting for player choice
    const prevTime = w.time;
    w.step(new Map());
    expect(w.time).toBe(prevTime);

    // Continuing transitions to perk_select (since wave 30 grants perks) or rest
    expect(continueAfterVictory(w)).toBe(true);
    expect(w.mode.kind === 'survival' && (w.mode.phase === 'perk_select' || w.mode.phase === 'rest')).toBe(true);

    // Post-30 scaling ramps steeply across HP, count, speed, and spawn rate without turning into bullet sponges
    expect(hpScale(31)).toBeGreaterThan(hpScale(30) * 1.07);
    expect(hpScale(35)).toBeGreaterThan(hpScale(30) * 1.4);
    expect(hpScale(35)).toBeLessThan(hpScale(30) * 2);
    expect(waveCount(32, 1) - waveCount(31, 1)).toBeGreaterThan((waveCount(30, 1) - waveCount(29, 1)) * 1.8);
    expect(speedScale(35)).toBeGreaterThan(speedScale(30));
    expect(spawnInterval(35, 1)).toBeLessThan(spawnInterval(30, 1));
  });
});
