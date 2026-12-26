import { describe, expect, it } from 'vitest';
import { COMBO } from '../src/config/balance';
import { warehouse } from '../src/config/maps/warehouse';
import { WEAPONS } from '../src/config/weapons';
import { World } from '../src/sim/World';
import { registerKill, updateCombo } from '../src/sim/systems/combo';
import { hasWeapon } from '../src/sim/systems/playerSystem';
import { DEFAULT_SETTINGS, WEAPON_ORDER } from '../src/sim/types';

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

  it('decays combo after window expires without kills', () => {
    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
      players: [{ id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false }],
      seed: 1,
    });
    const p = w.players[0];
    for (let i = 0; i < 10; i++) registerKill(w, p, 10);
    expect(p.combo).toBe(10);

    // Just before window ends: still 10
    updateCombo(w, p, COMBO.window - 0.1);
    expect(p.combo).toBe(10);

    // Past window + several decay steps
    updateCombo(w, p, 0.1 + COMBO.decayStep * 5);
    expect(p.combo).toBeLessThan(10);

    // After plenty of time: decays all the way to 0
    updateCombo(w, p, 10);
    expect(p.combo).toBe(0);
  });
});
