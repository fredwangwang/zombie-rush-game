import { describe, expect, it } from 'vitest';
import { DT } from '../src/config/balance';
import { warehouse } from '../src/config/maps/warehouse';
import {
  PERK_HOST_FORCE_DELAY,
  blastDamageTakenMult,
  blastRadiusMult,
  explosionDamageMult,
  hasSynergy,
  weaponDamageMult,
} from '../src/config/perks';
import { decodeSnapshot, encodeSnapshot } from '../src/net/codec';
import { forceFinishPerkSelect, pickPerk } from '../src/sim/modes/survival';
import { DEFAULT_SETTINGS, emptyInput } from '../src/sim/types';
import { World } from '../src/sim/World';

describe('perks and category synergies', () => {
  it('pauses on wave 2 clear for perk selection and lets host force-start after 10s', () => {
    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
      players: [
        { id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false },
        { id: 2, slot: 1, name: 'P2', group: 0, aimAssist: false },
      ],
      seed: 101,
    });

    if (w.mode.kind === 'survival') {
      w.mode.wave = 2;
      w.mode.phase = 'active';
      w.mode.toSpawn = 0;
      w.mode.bossSpawned = true;
    }
    w.zombies = [];

    w.step(new Map());
    expect(w.mode.kind === 'survival' && w.mode.phase).toBe('perk_select');
    expect(w.players[0].pendingPerks?.length).toBe(3);
    expect(w.players[1].pendingPerks?.length).toBe(3);

    // P1 picks, P2 still pending -> stays paused
    const p1Choice = w.players[0].pendingPerks![0];
    expect(pickPerk(w, 1, p1Choice)).toBe(true);
    expect(w.players[0].perks[p1Choice]).toBe(1);
    expect(w.mode.kind === 'survival' && w.mode.phase).toBe('perk_select');

    // Before 10s, force-start is rejected
    expect(forceFinishPerkSelect(w)).toBe(false);

    // Advance 10s while paused (players do not move)
    const p1x = w.players[0].x;
    for (let i = 0; i < Math.ceil(PERK_HOST_FORCE_DELAY / DT) + 2; i++) {
      w.step(new Map([[1, { ...emptyInput(), moveX: 1 }]]));
    }
    expect(w.players[0].x).toBe(p1x);

    // After 10s, host can force-start -> auto-picks for P2 and enters rest
    expect(forceFinishPerkSelect(w)).toBe(true);
    expect(w.players[1].pendingPerks).toBeNull();
    expect(w.mode.kind === 'survival' && w.mode.phase).toBe('rest');
  });

  it('splits blast radius and multiplicative blast resistance (never 100% immune)', () => {
    expect(blastRadiusMult(0)).toBe(1);
    expect(blastRadiusMult(2)).toBeCloseTo(1.3, 5);
    expect(blastDamageTakenMult(0)).toBe(1);
    expect(blastDamageTakenMult(1)).toBeCloseTo(0.75, 5);
    expect(blastDamageTakenMult(5)).toBeGreaterThan(0.2);

    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
      players: [{ id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false }],
      seed: 7,
    });
    const p = w.players[0];
    p.invuln = 0;
    p.perks.blast_resist = 3;
    const hp0 = p.hp;
    w.damagePlayer(p, 40, -1, true);
    expect(hp0 - p.hp).toBeCloseTo(40 * Math.pow(0.75, 3), 4);
    expect(p.hp).toBeLessThan(hp0);
  });

  it('activates category synergies at 3 total stacks and round-trips perks through codec', () => {
    const perks = { piercing: 2, ricochet: 1, blast_radius: 2, napalm: 1 };
    expect(hasSynergy(perks, 'firepower')).toBe(true);
    expect(hasSynergy(perks, 'explosive')).toBe(true);
    expect(hasSynergy(perks, 'survival')).toBe(false);
    expect(weaponDamageMult(perks)).toBe(1.15);
    expect(explosionDamageMult(perks)).toBe(1.2);

    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
      players: [{ id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false }],
      seed: 9,
    });
    w.players[0].perks = { blast_radius: 2, blast_resist: 1 };
    w.players[0].pendingPerks = ['piercing', 'napalm', 'magnet'];
    if (w.mode.kind === 'survival') {
      w.mode.phase = 'perk_select';
      w.mode.perkSelectElapsed = 6.5;
    }

    const snap = decodeSnapshot(encodeSnapshot(w, null));
    expect(snap.mode.kind === 'survival' && snap.mode.phase).toBe('perk_select');
    if (snap.mode.kind === 'survival') {
      expect(snap.mode.perkSelectElapsed).toBeCloseTo(6.5, 1);
    }
    expect(snap.players[0].perks).toEqual({ blast_radius: 2, blast_resist: 1 });
    expect(snap.players[0].pendingPerks).toEqual(['piercing', 'napalm', 'magnet']);
  });
});
