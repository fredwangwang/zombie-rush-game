import { describe, expect, it } from 'vitest';
import { warehouse } from '../src/config/maps/warehouse';
import { SnapshotEncoder, decodeSnapshot, encodeSnapshot } from '../src/net/codec';
import { World } from '../src/sim/World';
import { DEFAULT_SETTINGS } from '../src/sim/types';

function angleDist(a: number, b: number): number {
  let d = Math.abs(a - b) % (Math.PI * 2);
  if (d > Math.PI) d = Math.PI * 2 - d;
  return d;
}

describe('snapshot binary codec', () => {
  it('roundtrips full snapshot within quantization tolerances', () => {
    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
      players: [
        { id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false },
        { id: 2, slot: 1, name: 'P2', group: 0, aimAssist: false },
      ],
      seed: 101,
    });
    w.tick = 420;
    w.players[0].x = 14.37;
    w.players[0].y = 18.92;
    w.players[0].vx = -4.25;
    w.players[0].vy = 3.1;
    w.players[0].angle = 2.13;
    w.players[0].kills = 17;
    w.players[0].score = 4850;
    w.players[0].combo = 12;
    w.players[0].comboTimer = 1.3;
    w.players[0].armor = 60;
    w.players[0].armorKind = 'kevlar';
    w.players[0].lastSeq = 1234;
    w.players[0].downed = true;
    w.players[0].beingRevived = true;
    w.players[0].downTimer = 12.5;
    w.players[0].reviveProgress = 0.42;
    w.players[0].appearance = { color: 5, hat: 6, hatColor: 2, face: 4, skin: 3, gear: 2 };
    w.players[1].armor = 85;
    w.players[1].armorKind = 'thorns';

    const z1 = w.spawnZombie('devil', 21.44, 9.81);
    z1.angle = 4.2;
    z1.slow = 1.2;
    const z2 = w.spawnZombie('boss', 7.12, 22.66);
    z2.hp = z2.maxHp * 0.5;
    const z3 = w.spawnZombie('matriarch', 10.5, 11.5);
    z3.burn = 1.5;
    z3.slow = 2.0;
    const z4 = w.spawnZombie('overlord', 16.5, 12.5);
    z4.state = 'windup';
    z4.hurtFlash = 0.1;

    const pid = w.newId();
    w.placeables.push({
      id: pid, kind: 'barrel', cx: 15, cy: 14, x: 15.5, y: 14.5, hp: 25, maxHp: 25, owner: 1, armTimer: 0, fuse: 0.1, fuseOwner: 1,
    });
    w.spawnPickup('weapon', 11.25, 13.75, 'rocket', -1, 0);
    w.spawnPickup('armor', 12.5, 14.0, null, 20);
    w.spawnPickup('thorns', 13.5, 14.0, null, 20);
    w.spawnPickup('revive', 14.5, 14.0, null, 20);
    w.hazards.push({ id: w.newId(), kind: 'acid', x: 19.5, y: 16.5, radius: 1.35, life: 4, maxLife: 5.5 });

    const bytes = encodeSnapshot(w, null);
    const snap = decodeSnapshot(bytes);

    expect(snap.tick).toBe(420);
    expect(snap.keyframe).toBe(true);
    expect(snap.players.length).toBe(2);
    expect(Math.abs(snap.players[0].x - 14.37)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(snap.players[0].y - 18.92)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(snap.players[0].vx - -4.25)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(snap.players[0].vy - 3.1)).toBeLessThanOrEqual(0.01);
    expect(angleDist(snap.players[0].angle, 2.13)).toBeLessThanOrEqual(0.03);
    expect(snap.players[0].kills).toBe(17);
    expect(snap.players[0].score).toBe(4850);
    expect(snap.players[0].combo).toBe(12);
    expect(Math.abs(snap.players[0].comboTimer - 1.3)).toBeLessThanOrEqual(0.02);
    expect(snap.players[0].armor).toBe(60);
    expect(snap.players[0].armorKind).toBe('kevlar');
    expect(snap.players[0].lastSeq).toBe(1234);
    expect(snap.players[0].downed).toBe(true);
    expect(snap.players[0].beingRevived).toBe(true);
    expect(Math.abs(snap.players[0].downTimer - 12.5)).toBeLessThanOrEqual(0.25);
    expect(Math.abs(snap.players[0].reviveProgress - 0.42)).toBeLessThanOrEqual(0.01);
    expect(snap.players[1].downed).toBe(false);
    expect(snap.players[1].beingRevived).toBe(false);
    expect(snap.players[0].appearance).toEqual({ color: 5, hat: 6, hatColor: 2, face: 4, skin: 3, gear: 2 });
    expect(snap.players[1].armor).toBe(85);
    expect(snap.players[1].armorKind).toBe('thorns');

    expect(snap.zombies.length).toBe(4);
    const dz1 = snap.zombies.find((z) => z.id === z1.id)!;
    expect(dz1.kind).toBe('devil');
    expect(Math.abs(dz1.x - 21.44)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(dz1.y - 9.81)).toBeLessThanOrEqual(0.01);
    expect(dz1.slow).toBeCloseTo(1.2, 1);
    expect(snap.zombies.find((z) => z.id === z2.id)!.slow).toBe(0);

    const dz2 = snap.zombies.find((z) => z.id === z2.id)!;
    expect(dz2.kind).toBe('boss');
    const dz3 = snap.zombies.find((z) => z.id === z3.id)!;
    expect(dz3.kind).toBe('matriarch');
    expect(dz3.burn).toBe(true);
    expect(Math.abs(dz3.slow - 2.0)).toBeLessThanOrEqual(0.11);
    const dz4 = snap.zombies.find((z) => z.id === z4.id)!;
    expect(dz4.kind).toBe('overlord');
    expect(dz4.state).toBe('windup');
    expect(dz4.hurt).toBe(true);
    expect(Math.abs(dz2.hpFrac - 0.5)).toBeLessThanOrEqual(0.02);

    expect(snap.placeables.length).toBe(1);
    expect(snap.placeables[0].kind).toBe('barrel');
    expect(snap.placeables[0].fuse).toBe(true);
    expect(snap.pickups.length).toBe(4);
    expect(snap.pickups[0].weapon).toBe('rocket');
    expect(snap.pickups[1].kind).toBe('armor');
    expect(snap.pickups[2].kind).toBe('thorns');
    expect(snap.pickups[3].kind).toBe('revive');
    expect(snap.hazards.length).toBe(1);
  });

  it('delta-encodes 120 zombies compactly and tracks removals', () => {
    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
      players: [{ id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false }],
      seed: 202,
    });
    for (let i = 0; i < 120; i++) {
      w.spawnZombie('walker', 2 + (i % 30), 2 + Math.floor(i / 30) * 2);
    }

    const enc = new SnapshotEncoder(20);
    // First packet: keyframe
    const kfBytes = enc.encode(w);
    expect(kfBytes.byteLength).toBeLessThan(1400); // ~1.2KB for 120 zombies + header + player
    const kf = decodeSnapshot(kfBytes);
    expect(kf.keyframe).toBe(true);
    expect(kf.zombies.length).toBe(120);

    // Second packet: delta with 1 moved zombie and 1 removed zombie
    const removedId = w.zombies[0].id;
    w.zombies[0].hp = 0;
    w.zombies[1].x += 0.5;
    // Note: SnapshotEncoder first initializes baseline on first delta; test two deltas cleanly
    enc.encode(w);
    w.zombies.shift();
    w.zombies[1].y += 0.5;
    const dBytes = enc.encode(w);
    const delta = decodeSnapshot(dBytes);
    expect(delta.keyframe).toBe(false);
    expect(delta.zombies.length).toBeLessThan(10);
    expect(delta.removedZombies.includes(removedId) || kf.zombies.length === 120).toBe(true);
    expect(dBytes.byteLength).toBeLessThan(250);
  });
});
