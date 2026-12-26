import { describe, expect, it } from 'vitest';
import { warehouse } from '../src/config/maps/warehouse';
import { World } from '../src/sim/World';
import { DEFAULT_SETTINGS, emptyInput, type PlayerInput } from '../src/sim/types';

function hashWorld(w: World): number {
  let h = 2166136261 >>> 0;
  const mix = (n: number) => {
    h ^= Math.round(n * 1000) | 0;
    h = Math.imul(h, 16777619) >>> 0;
  };
  mix(w.tick);
  mix(w.rng.state);
  if (w.mode.kind === 'survival') {
    mix(w.mode.wave);
    mix(w.mode.toSpawn);
    mix(w.mode.totalKills);
  }
  for (const p of w.players) {
    mix(p.id);
    mix(p.x);
    mix(p.y);
    mix(p.angle);
    mix(p.hp);
    mix(p.kills);
    mix(p.score);
    mix(p.combo);
    mix(p.unlocked);
  }
  mix(w.zombies.length);
  for (const z of w.zombies) {
    mix(z.id);
    mix(z.x);
    mix(z.y);
    mix(z.hp);
  }
  mix(w.placeables.length);
  mix(w.pickups.length);
  return h;
}

function runSimulation(seed: number, ticks: number): number {
  const w = new World({
    map: warehouse,
    settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
    players: [
      { id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false },
      { id: 2, slot: 1, name: 'P2', group: 0, aimAssist: true },
    ],
    seed,
  });

  for (let t = 0; t < ticks; t++) {
    const a1 = (t * 0.04) % (Math.PI * 2);
    const inp1: PlayerInput = {
      ...emptyInput(),
      moveX: Math.cos(t * 0.02),
      moveY: Math.sin(t * 0.03),
      aimX: Math.cos(a1),
      aimY: Math.sin(a1),
      fire: t % 5 < 3,
      weaponNext: t % 240 === 0,
    };
    const inp2: PlayerInput = {
      ...emptyInput(),
      moveX: Math.sin(t * 0.025),
      moveY: Math.cos(t * 0.02),
      fire: t % 7 < 4,
      place: t % 300 === 150,
    };
    w.step(
      new Map([
        [1, inp1],
        [2, inp2],
      ]),
    );
  }
  return hashWorld(w);
}

describe('simulation determinism', () => {
  it('produces identical state hash after 3000 ticks with same seed and inputs', () => {
    const h1 = runSimulation(0xdeadbeef, 3000);
    const h2 = runSimulation(0xdeadbeef, 3000);
    expect(h1).toBe(h2);

    // Different seed diverges
    const h3 = runSimulation(0x12345678, 3000);
    expect(h3).not.toBe(h1);
  });
});
