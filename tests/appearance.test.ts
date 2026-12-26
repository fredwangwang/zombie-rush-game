import { describe, expect, it } from 'vitest';
import {
  APPEARANCE_COLORS,
  APPEARANCE_FACES,
  APPEARANCE_GEARS,
  APPEARANCE_HATS,
  APPEARANCE_HAT_COLORS,
  APPEARANCE_SKINS,
  CHARACTER_PRESETS,
  appearancesEqual,
  defaultAppearanceForSlot,
  packAppearance,
  randomAppearance,
  sanitizeAppearance,
  unpackAppearance,
} from '../src/config/appearance';
import { warehouse } from '../src/config/maps/warehouse';
import { applyPlayerAppearance, createPlayerRig, updatePlayerRig } from '../src/render/models/boxPerson';
import { World } from '../src/sim/World';
import { DEFAULT_SETTINGS } from '../src/sim/types';

describe('character appearance customization', () => {
  it('packs and unpacks all valid appearance fields losslessly', () => {
    for (let c = 0; c < APPEARANCE_COLORS.length; c++) {
      for (let h = 0; h < APPEARANCE_HATS.length; h++) {
        const a = {
          color: c,
          hat: h,
          hatColor: (c + h) % APPEARANCE_HAT_COLORS.length,
          face: (h * 3 + c) % APPEARANCE_FACES.length,
          skin: (c + h) % APPEARANCE_SKINS.length,
          gear: (c + h) % APPEARANCE_GEARS.length,
        };
        const packed = packAppearance(a);
        const unpacked = unpackAppearance(packed);
        expect(unpacked).toEqual(a);
      }
    }
  });

  it('sanitizes invalid or out-of-range fields and gives distinct P1-P4 presets', () => {
    const clean = sanitizeAppearance({ color: 99, hat: -3, face: NaN, skin: 42, gear: 99, hatColor: -1 }, 1);
    expect(clean.color).toBeGreaterThanOrEqual(0);
    expect(clean.color).toBeLessThan(APPEARANCE_COLORS.length);
    expect(clean.hat).toBeGreaterThanOrEqual(0);
    expect(clean.hat).toBeLessThan(APPEARANCE_HATS.length);
    expect(clean.skin).toBeLessThan(APPEARANCE_SKINS.length);
    expect(clean.gear).toBeLessThan(APPEARANCE_GEARS.length);

    expect(CHARACTER_PRESETS.length).toBeGreaterThanOrEqual(4);
    const p1 = defaultAppearanceForSlot(0);
    const p2 = defaultAppearanceForSlot(1);
    const p3 = defaultAppearanceForSlot(2);
    const p4 = defaultAppearanceForSlot(3);
    expect(appearancesEqual(p1, p2)).toBe(false);
    expect(appearancesEqual(p1, p3)).toBe(false);
    expect(appearancesEqual(p2, p4)).toBe(false);
  });

  it('generates valid randomized appearances across all parts', () => {
    let seed = 12345;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };
    const seenHats = new Set<number>();
    const seenFaces = new Set<number>();
    for (let i = 0; i < 60; i++) {
      const a = randomAppearance(rng);
      expect(a.color).toBeGreaterThanOrEqual(0);
      expect(a.color).toBeLessThan(APPEARANCE_COLORS.length);
      expect(a.hat).toBeGreaterThanOrEqual(0);
      expect(a.hat).toBeLessThan(APPEARANCE_HATS.length);
      expect(a.hatColor).toBeGreaterThanOrEqual(0);
      expect(a.hatColor).toBeLessThan(APPEARANCE_HAT_COLORS.length);
      expect(a.face).toBeGreaterThanOrEqual(0);
      expect(a.face).toBeLessThan(APPEARANCE_FACES.length);
      expect(a.skin).toBeGreaterThanOrEqual(0);
      expect(a.skin).toBeLessThan(APPEARANCE_SKINS.length);
      expect(a.gear).toBeGreaterThanOrEqual(0);
      expect(a.gear).toBeLessThan(APPEARANCE_GEARS.length);
      seenHats.add(a.hat);
      seenFaces.add(a.face);
    }
    expect(seenHats.size).toBeGreaterThanOrEqual(6);
    expect(seenFaces.size).toBeGreaterThanOrEqual(6);
  });

  it('updates PlayerRig visible hat, face, gear, and colors cleanly', () => {
    const app = { color: 4, hat: 5, hatColor: 4, face: 2, skin: 3, gear: 2 };
    const rig = createPlayerRig(0, app);

    expect(rig.hatGroups.mohawk.visible).toBe(true);
    expect(rig.hatGroups.cap.visible).toBe(false);
    expect(rig.faceGroups.visor.visible).toBe(true);
    expect(rig.faceGroups.stern.visible).toBe(false);
    expect(rig.gearGroups.medic.visible).toBe(true);
    expect(rig.gearGroups.vest.visible).toBe(false);
    expect(rig.appearanceMats.ringMat.color.getHex()).toBe(APPEARANCE_COLORS[4].num);

    const next = { color: 2, hat: 6, hatColor: 2, face: 4, skin: 1, gear: 3 };
    applyPlayerAppearance(rig, next, 0);
    expect(rig.hatGroups.mohawk.visible).toBe(false);
    expect(rig.hatGroups.cowboy.visible).toBe(true);
    expect(rig.faceGroups.visor.visible).toBe(false);
    expect(rig.faceGroups.mask.visible).toBe(true);
    expect(rig.gearGroups.medic.visible).toBe(false);
    expect(rig.gearGroups.hazard.visible).toBe(true);
    expect(rig.appearanceMats.ringMat.color.getHex()).toBe(APPEARANCE_COLORS[2].num);
  });

  it('holds flamethrower smoothly without per-shot recoil jumping', () => {
    const w = new World({
      map: warehouse,
      settings: { ...DEFAULT_SETTINGS, aimAssist: false },
      players: [{ id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false }],
      seed: 42,
    });
    const p = w.players[0];
    p.weapon = 'flamer';
    p.angle = 0;

    const rig = createPlayerRig(0, p.appearance);
    // Warm up smooth hold blend across several consecutive ticks where p.firing resets to 0
    const xs: number[] = [];
    const rots: number[] = [];
    for (let i = 0; i < 20; i++) {
      p.firing = i % 3 === 0 ? 0 : 0.03; // simulates flamer resetting firing every ~50ms
      updatePlayerRig(rig, p, 1, i * (1 / 60), 1 / 60, false);
      xs.push(rig.armR.position.x);
      rots.push(rig.armR.rotation.z);
    }

    // After ramp-up, consecutive frames must stay super smooth (no big recoil spikes)
    for (let i = 10; i < xs.length; i++) {
      expect(Math.abs(xs[i] - xs[i - 1])).toBeLessThan(0.015);
      expect(Math.abs(rots[i] - rots[i - 1])).toBeLessThan(0.02);
    }
    expect(rig.flamerBlend).toBeGreaterThan(0.95);
    expect(rig.armR.position.x).toBeLessThan(0.06);
  });
});
