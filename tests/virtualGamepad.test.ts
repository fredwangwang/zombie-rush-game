import { describe, expect, it } from 'vitest';
import {
  AIM_FIRE_THRESHOLD,
  STICK_DEADZONE,
  applyAutoAimToInput,
  computeStickVector,
  detectTouchDevice,
  findNearestZombie,
  mergeTouchInput,
  shouldShowTouchControls,
  type TouchInputSample,
} from '../src/input/virtualGamepad';
import { emptyInput } from '../src/sim/types';

function emptyTouch(): TouchInputSample {
  return {
    moveX: 0,
    moveY: 0,
    aimX: 0,
    aimY: 0,
    fire: false,
    autoAim: false,
    place: false,
    weaponNext: false,
    weaponPrev: false,
    weaponSlot: -1,
  };
}

describe('computeStickVector', () => {
  it('returns zero vector and no fire at rest and inside deadzone', () => {
    expect(computeStickVector(0, 0, 50)).toEqual({
      x: 0,
      y: 0,
      aimX: 0,
      aimY: 0,
      mag: 0,
      firing: false,
      knobX: 0,
      knobY: 0,
    });

    const inside = computeStickVector(50 * (STICK_DEADZONE * 0.5), 0, 50);
    expect(inside.x).toBe(0);
    expect(inside.y).toBe(0);
    expect(inside.aimX).toBe(0);
    expect(inside.aimY).toBe(0);
    expect(inside.firing).toBe(false);
    expect(inside.knobX).toBeCloseTo(50 * STICK_DEADZONE * 0.5, 4);
  });

  it('produces aim without firing between deadzone and fire threshold', () => {
    const midMag = (STICK_DEADZONE + AIM_FIRE_THRESHOLD) * 0.5;
    const v = computeStickVector(0, 50 * midMag, 50);
    expect(v.aimX).toBeCloseTo(0, 5);
    expect(v.aimY).toBeCloseTo(1, 5);
    expect(v.y).toBeGreaterThan(0);
    expect(v.y).toBeLessThan(0.5);
    expect(v.firing).toBe(false);
  });

  it('fires and clamps knob/magnitude beyond maxRadius', () => {
    const v = computeStickVector(80, 60, 50); // dist = 100 > maxRadius 50
    expect(v.mag).toBeCloseTo(1, 5);
    expect(v.x).toBeCloseTo(0.8, 5);
    expect(v.y).toBeCloseTo(0.6, 5);
    expect(v.aimX).toBeCloseTo(0.8, 5);
    expect(v.aimY).toBeCloseTo(0.6, 5);
    expect(v.firing).toBe(true);
    expect(Math.hypot(v.knobX, v.knobY)).toBeCloseTo(50, 5);
  });
});

describe('touch device detection & visibility mode', () => {
  it('detects coarse pointer, maxTouchPoints, or ontouchstart', () => {
    expect(
      detectTouchDevice({
        matchMedia: (q) => ({ matches: q === '(pointer: coarse)' }),
        navigator: { maxTouchPoints: 0 },
        hasTouchEvent: false,
      }),
    ).toBe(true);

    expect(
      detectTouchDevice({
        matchMedia: () => ({ matches: false }),
        navigator: { maxTouchPoints: 5 },
        hasTouchEvent: false,
      }),
    ).toBe(true);

    expect(
      detectTouchDevice({
        matchMedia: () => ({ matches: false }),
        navigator: { maxTouchPoints: 0 },
        hasTouchEvent: true,
      }),
    ).toBe(true);

    expect(
      detectTouchDevice({
        matchMedia: () => ({ matches: false }),
        navigator: { maxTouchPoints: 0 },
        hasTouchEvent: false,
      }),
    ).toBe(false);
  });

  it('respects auto / on / off preferences', () => {
    expect(shouldShowTouchControls('auto', true)).toBe(true);
    expect(shouldShowTouchControls('auto', false)).toBe(false);
    expect(shouldShowTouchControls('on', false)).toBe(true);
    expect(shouldShowTouchControls('off', true)).toBe(false);
  });
});

describe('mergeTouchInput', () => {
  it('preserves base kbm input when touch input is idle', () => {
    const base = {
      ...emptyInput(),
      moveX: -1,
      aimX: 1,
      aimY: 0,
      fire: true,
      weaponSlot: 2,
    };
    const merged = mergeTouchInput(base, emptyTouch());
    expect(merged).toEqual(base);
  });

  it('overlays active touch axes, ORs buttons, and prioritizes direct touch weapon slot', () => {
    const base = {
      ...emptyInput(),
      moveX: -1,
      aimX: 1,
      aimY: 0,
      fire: false,
      place: false,
      weaponSlot: 1,
    };
    const touch: TouchInputSample = {
      moveX: 0.6,
      moveY: 0.8,
      aimX: 0,
      aimY: -1,
      fire: true,
      autoAim: false,
      place: true,
      weaponNext: true,
      weaponPrev: false,
      weaponSlot: 4,
    };
    const merged = mergeTouchInput(base, touch);
    expect(merged.moveX).toBe(0.6);
    expect(merged.moveY).toBe(0.8);
    expect(merged.aimX).toBe(0);
    expect(merged.aimY).toBe(-1);
    expect(merged.fire).toBe(true);
    expect(merged.place).toBe(true);
    expect(merged.weaponNext).toBe(true);
    expect(merged.weaponPrev).toBe(false);
    expect(merged.weaponSlot).toBe(4);
  });
});

describe('mobile auto-aim & fire', () => {
  const zombie = (id: number, x: number, y: number, hp = 10) => ({ id, x, y, hp });

  it('tracks the nearest living zombie and ignores dead ones', () => {
    const zombies = [
      zombie(9, 0.5, 0, 0), // nearest by distance, but dead
      zombie(4, 3, 4), // distance 5
      zombie(2, -3, -4), // distance 5, wins the tie by lower id
      zombie(7, 10, 10),
    ];
    expect(findNearestZombie({ x: 0, y: 0 }, zombies)?.id).toBe(2);
    expect(findNearestZombie({ x: 0, y: 0 }, [zombie(9, 0.5, 0, 0)])).toBeNull();
  });

  it('re-tracks the closest zombie when targets move', () => {
    const player = { x: 0, y: 0, alive: true };
    const first = [zombie(1, 10, 0), zombie(2, 2, 0)];
    expect(applyAutoAimToInput(emptyInput(), player, first).aimX).toBe(1);

    const moved = [
      zombie(1, 10, 0),
      { ...zombie(2, 2, 0), x: -3, y: 4 }, // now closer than zombie 1
    ];
    const next = applyAutoAimToInput(emptyInput(), player, moved);
    expect(next.aimX).toBeCloseTo(-0.6, 5);
    expect(next.aimY).toBeCloseTo(0.8, 5);
    expect(next.fire).toBe(true);
  });

  it('overrides aim/fire with a normalized target vector while preserving other inputs', () => {
    const base = {
      ...emptyInput(),
      moveX: 0.75,
      moveY: -0.25,
      aimX: 0,
      aimY: -1,
      fire: false,
      place: true,
      weaponNext: true,
      weaponSlot: 3,
      strafe: true,
    };
    const result = applyAutoAimToInput(base, { x: 1, y: 2, alive: true }, [zombie(5, 4, 6)]);
    expect(result.aimX).toBeCloseTo(0.6, 5);
    expect(result.aimY).toBeCloseTo(0.8, 5);
    expect(Math.hypot(result.aimX, result.aimY)).toBeCloseTo(1, 5);
    expect(result.fire).toBe(true);
    expect(result.moveX).toBe(0.75);
    expect(result.moveY).toBe(-0.25);
    expect(result.place).toBe(true);
    expect(result.weaponNext).toBe(true);
    expect(result.weaponSlot).toBe(3);
    expect(result.strafe).toBe(true);
    expect(base.fire).toBe(false);
    expect(base.aimY).toBe(-1);
  });

  it('leaves manual input untouched with no live targets or while the player is dead', () => {
    const base = { ...emptyInput(), aimX: 0, aimY: -1, fire: true };
    const player = { x: 0, y: 0, alive: true };
    expect(applyAutoAimToInput(base, player, [])).toBe(base);
    expect(applyAutoAimToInput(base, player, [zombie(1, 1, 1, 0)])).toBe(base);
    expect(applyAutoAimToInput(base, { ...player, alive: false }, [zombie(1, 1, 1)])).toBe(base);
  });
});
