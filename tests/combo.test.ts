import { describe, expect, it } from 'vitest';
import { COMBO, comboDuration, sharedComboDecayRate } from '../src/config/balance';
import { warehouse } from '../src/config/maps/warehouse';
import { WEAPONS } from '../src/config/weapons';
import { World } from '../src/sim/World';
import { registerKill, updateCombo, updateSharedCombo } from '../src/sim/systems/combo';
import { hasWeapon } from '../src/sim/systems/playerSystem';
import { DEFAULT_SETTINGS, WEAPON_ORDER } from '../src/sim/types';
import { comboRarityFor } from '../src/ui/hud';

describe('combo system', () => {
  it('increments multiplier, unlocks all weapons at thresholds, and upgrades them', () => {
    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
      players: [{ id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false }],
      seed: 1,
    });
    const p = w.players[0];

    for (let k = 1; k <= 65; k++) {
      registerKill(w, p, 10);
      expect(p.combo).toBe(k);
      for (let i = 0; i < WEAPON_ORDER.length; i++) {
        const wid = WEAPON_ORDER[i];
        if (k >= WEAPONS[wid].unlockCombo) {
          expect(hasWeapon(p, i)).toBe(true);
        }
      }
    }

    // Pistol (unlock 0) reaches max level 4 at combo 45 (0 + 15*3)
    expect(p.levels[0]).toBe(4);
    // Uzi (unlock 5) reaches max level 4 at combo 50 (5 + 15*3)
    expect(p.levels[1]).toBe(4);
    // Shotgun (unlock 10) reaches max level 4 at combo 55 (10 + 15*3)
    expect(p.levels[2]).toBe(4);
    expect(p.bestCombo).toBe(65);
  });

  it('decays non-linearly: low combos hold long, high combos drop faster and refill per step', () => {
    expect(comboDuration(1)).toBeGreaterThan(7.5);
    expect(comboDuration(2)).toBeGreaterThan(7.0);
    expect(comboDuration(5)).toBeGreaterThan(comboDuration(15));
    expect(comboDuration(15)).toBeGreaterThan(comboDuration(30));
    expect(comboDuration(30)).toBeGreaterThan(comboDuration(50));
    expect(comboDuration(50)).toBeGreaterThan(comboDuration(100));
    expect(comboDuration(100)).toBeGreaterThanOrEqual(COMBO.minDuration);

    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
      players: [
        { id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false },
        { id: 2, slot: 1, name: 'P2', group: 0, aimAssist: false },
      ],
      seed: 1,
    });
    const [lowP, highP] = w.players;
    for (let i = 0; i < 3; i++) registerKill(w, lowP, 10);
    for (let i = 0; i < 50; i++) registerKill(w, highP, 10);

    // Low combo (3x) easily survives 5 seconds without dropping
    updateCombo(w, lowP, 5);
    expect(lowP.combo).toBe(3);
    expect(lowP.comboTimer).toBeGreaterThan(0);

    // Stepping just past remaining timer drops 3 -> 2 and refills timer for 2x
    const rem = lowP.comboTimer;
    updateCombo(w, lowP, rem + 0.05);
    expect(lowP.combo).toBe(2);
    expect(lowP.comboTimer).toBeCloseTo(comboDuration(2) - 0.05, 5);

    // High combo (50x) loses multiple levels within 3 seconds
    updateCombo(w, highP, 3);
    expect(highP.combo).toBeLessThan(47);

    // After plenty of time, decays all the way to 0
    updateCombo(w, lowP, 40);
    expect(lowP.combo).toBe(0);
    expect(lowP.comboTimer).toBe(0);
  });

  it('maps combo tiers to rarity colors and activates white flames at 50x+', () => {
    expect(comboRarityFor(2).tier).toBe('common');
    expect(comboRarityFor(5).tier).toBe('uncommon');
    expect(comboRarityFor(10).tier).toBe('rare');
    expect(comboRarityFor(20).tier).toBe('epic');
    expect(comboRarityFor(30).tier).toBe('legendary');
    expect(comboRarityFor(40).tier).toBe('mythic');
    expect(comboRarityFor(49).blazing).toBe(false);
    expect(comboRarityFor(50).tier).toBe('blazing');
    expect(comboRarityFor(50).blazing).toBe(true);
    expect(comboRarityFor(99).blazing).toBe(true);
  });

  it('keeps combos and unlocks independent by default in co-op', () => {
    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, mode: 'survival', shareCombo: false, shareUnlock: false },
      players: [
        { id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false },
        { id: 2, slot: 1, name: 'P2', group: 0, aimAssist: false },
      ],
      seed: 2,
    });
    const [p1, p2] = w.players;
    const uziIdx = WEAPON_ORDER.indexOf('uzi');
    const uziUnlock = WEAPONS.uzi.unlockCombo;

    for (let i = 0; i < uziUnlock; i++) registerKill(w, p1, 10);
    registerKill(w, p2, 10);

    expect(p1.combo).toBe(uziUnlock);
    expect(p2.combo).toBe(1);
    expect(hasWeapon(p1, uziIdx)).toBe(true);
    expect(hasWeapon(p2, uziIdx)).toBe(false);
    expect(p2.score).toBe(10);
  });

  it('shares combo multiplier and decays once per tick when shareCombo is on', () => {
    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, mode: 'survival', shareCombo: true, shareUnlock: false },
      players: [
        { id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false },
        { id: 2, slot: 1, name: 'P2', group: 0, aimAssist: false },
      ],
      seed: 3,
    });
    const [p1, p2] = w.players;
    const uziIdx = WEAPON_ORDER.indexOf('uzi');

    // Alternating kills build a single shared multiplier
    registerKill(w, p1, 10);
    registerKill(w, p2, 10);
    registerKill(w, p1, 10);
    expect(p1.combo).toBe(3);
    expect(p2.combo).toBe(3);
    expect(p1.bestCombo).toBe(3);
    expect(p2.bestCombo).toBe(3);
    expect(p1.score).toBe(10 * 1 + 10 * 3);
    expect(p2.score).toBe(10 * 2);

    // Reaching uzi threshold via P1 unlocks only P1 when shareUnlock is off
    const uziUnlock = WEAPONS.uzi.unlockCombo;
    while (p1.combo < uziUnlock) registerKill(w, p1, 10);
    expect(hasWeapon(p1, uziIdx)).toBe(true);
    expect(hasWeapon(p2, uziIdx)).toBe(false);

    // Stepping 1s keeps shared combo intact (would decay early if decayed per player)
    const empty = new Map();
    for (let t = 0; t < 60; t++) w.step(empty);
    expect(p1.combo).toBe(uziUnlock);
    expect(p2.combo).toBe(uziUnlock);

    // P2 going down while P1 is standing preserves shared combo
    w.damagePlayer(p2, 999, -1, false);
    expect(p2.downed).toBe(true);
    expect(p1.combo).toBe(uziUnlock);
    expect(p2.combo).toBe(uziUnlock);

    // Team wipe (P1 also goes down) resets shared combo
    w.damagePlayer(p1, 999, -1, false);
    expect(w.gameOver).toBe(true);
    expect(p1.combo).toBe(0);
    expect(p2.combo).toBe(0);
  });

  it('shares weapon unlocks and upgrades without duplicating events when shareUnlock is on', () => {
    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, mode: 'survival', shareCombo: false, shareUnlock: true },
      players: [
        { id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false },
        { id: 2, slot: 1, name: 'P2', group: 0, aimAssist: false },
      ],
      seed: 4,
    });
    const [p1, p2] = w.players;
    const uziIdx = WEAPON_ORDER.indexOf('uzi');
    const uziUnlock = WEAPONS.uzi.unlockCombo;

    w.events = [];
    for (let i = 0; i < uziUnlock; i++) registerKill(w, p1, 10);

    // Combos remain independent, weapons unlock for both players, event emitted once
    expect(p1.combo).toBe(uziUnlock);
    expect(p2.combo).toBe(0);
    expect(hasWeapon(p1, uziIdx)).toBe(true);
    expect(hasWeapon(p2, uziIdx)).toBe(true);
    expect(p2.ammo[uziIdx]).toBe(WEAPONS.uzi.startAmmo);
    const unlockEvents = w.events.filter((e) => e.t === 'unlock' && e.w === 'uzi');
    expect(unlockEvents.length).toBe(1);

    // Reach upgrade threshold for uzi Lv.2
    w.events = [];
    while (p1.combo < uziUnlock + 15) registerKill(w, p1, 10);
    expect(p1.levels[uziIdx]).toBe(2);
    expect(p2.levels[uziIdx]).toBe(2);
    const upgradeEvents = w.events.filter((e) => e.t === 'upgrade' && e.w === 'uzi' && e.lvl === 2);
    expect(upgradeEvents.length).toBe(1);
  });

  it('scales shared combo decay rate smoothly with squad size (matching spawn rate scaling)', () => {
    expect(sharedComboDecayRate(1)).toBeCloseTo(1.0, 5);
    expect(sharedComboDecayRate(2)).toBeCloseTo(1.35, 5);
    expect(sharedComboDecayRate(3)).toBeCloseTo(1.7, 5);
    expect(sharedComboDecayRate(4)).toBeCloseTo(2.05, 5);

    const makeWorld = (count: number) =>
      new World({
        map: warehouse,
        settings: { ...DEFAULT_SETTINGS, mode: 'survival', shareCombo: true, shareUnlock: false },
        players: Array.from({ length: count }, (_, i) => ({
          id: i + 1,
          slot: i,
          name: `P${i + 1}`,
          group: 0,
          aimAssist: false,
        })),
        seed: 5,
      });

    const w1 = makeWorld(1);
    const w2 = makeWorld(2);
    const w4 = makeWorld(4);
    for (const w of [w1, w2, w4]) {
      for (let i = 0; i < 10; i++) registerKill(w, w.players[0], 10);
    }
    const startDur = comboDuration(10);

    updateSharedCombo(w1, 1);
    updateSharedCombo(w2, 1);
    updateSharedCombo(w4, 1);

    expect(w1.players[0].comboTimer).toBeCloseTo(startDur - 1.0, 5);
    expect(w2.players[0].comboTimer).toBeCloseTo(startDur - 1.35, 5);
    expect(w4.players[0].comboTimer).toBeCloseTo(startDur - 2.05, 5);
    expect(w4.players[0].comboTimer).toBeLessThan(w2.players[0].comboTimer);
    expect(w2.players[0].comboTimer).toBeLessThan(w1.players[0].comboTimer);
  });
});
