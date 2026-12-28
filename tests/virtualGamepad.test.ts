import { describe, expect, it } from 'vitest';
import { normalizeTiles, type MapDef } from '../src/config/maps/types';
import { Grid } from '../src/sim/grid';
import {
  AIM_FIRE_THRESHOLD,
  STICK_DEADZONE,
  applyAutoAimToInput,
  computeStickVector,
  detectTouchDevice,
  findNearestZombie,
  mergeTouchInput,
  shouldShowTouchControls,
  shouldSuppressTouchDefault,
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

  it('suppresses native touch defaults for touch controls, canvas, and multi-touch while playing', () => {
    expect(
      shouldSuppressTouchDefault({ visible: false, inTouchControls: true, isCanvas: true, touchCount: 2 }),
    ).toBe(false);
    expect(
      shouldSuppressTouchDefault({ visible: true, inTouchControls: true, isCanvas: false, touchCount: 1 }),
    ).toBe(true);
    expect(
      shouldSuppressTouchDefault({ visible: true, inTouchControls: false, isCanvas: true, touchCount: 1 }),
    ).toBe(true);
    expect(
      shouldSuppressTouchDefault({ visible: true, inTouchControls: false, isCanvas: false, touchCount: 2 }),
    ).toBe(true);
    expect(
      shouldSuppressTouchDefault({ visible: true, inTouchControls: false, isCanvas: false, touchCount: 1 }),
    ).toBe(false);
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

  function gridFromRows(rows: string[]): Grid {
    const map: MapDef = {
      id: 'autoaim-los-test',
      size: [rows[0].length, rows.length],
      modes: ['survival'],
      tiles: normalizeTiles(rows, rows[0].length, rows.length),
      theme: { floor: 0, floorAlt: 0, grime: 0, wall: 0, wallTop: 0, crate: 0, ambient: 0, sun: 0, fog: 0 },
    };
    return new Grid(map);
  }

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

  it('aims and fires at the target when manual aim is idle, preserving other inputs', () => {
    const base = {
      ...emptyInput(),
      moveX: 0.75,
      moveY: -0.25,
      aimX: 0,
      aimY: 0,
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
    expect(base.aimY).toBe(0);
  });

  it('lets manual aim override the auto-aim direction while AUTO keeps firing', () => {
    const base = {
      ...emptyInput(),
      moveX: 0.75,
      moveY: -0.25,
      aimX: 0.6,
      aimY: -0.8,
      fire: false,
      place: true,
      weaponNext: true,
      weaponSlot: 3,
      strafe: true,
    };
    const result = applyAutoAimToInput(base, { x: 1, y: 2, alive: true }, [zombie(5, 4, 6)]);

    expect(result.aimX).toBe(0.6);
    expect(result.aimY).toBe(-0.8);
    expect(result.fire).toBe(true);
    expect(result.moveX).toBe(0.75);
    expect(result.moveY).toBe(-0.25);
    expect(result.place).toBe(true);
    expect(result.weaponNext).toBe(true);
    expect(result.weaponSlot).toBe(3);
    expect(result.strafe).toBe(true);
    expect(base.fire).toBe(false);
  });

  it('treats a single-axis manual aim as an override', () => {
    const result = applyAutoAimToInput(
      { ...emptyInput(), aimX: 0.5, aimY: 0 },
      { x: 1, y: 2, alive: true },
      [zombie(5, 4, 6)],
    );
    expect(result.aimX).toBe(0.5);
    expect(result.aimY).toBe(0);
    expect(result.fire).toBe(true);
  });

  it('can let desktop AUTO take the target direction over mouse aim while preserving other inputs', () => {
    const base = {
      ...emptyInput(),
      moveX: 0.75,
      moveY: -0.25,
      aimX: 0.6,
      aimY: -0.8,
      fire: false,
      place: true,
      weaponNext: true,
      weaponSlot: 3,
      strafe: true,
    };
    const result = applyAutoAimToInput(
      base,
      { x: 1, y: 2, alive: true },
      [zombie(5, 4, 6)],
      undefined,
      { manualAimOverrides: false },
    );

    expect(result.aimX).toBeCloseTo(0.6, 5);
    expect(result.aimY).toBeCloseTo(0.8, 5);
    expect(result.fire).toBe(true);
    expect(result.moveX).toBe(0.75);
    expect(result.moveY).toBe(-0.25);
    expect(result.place).toBe(true);
    expect(result.weaponNext).toBe(true);
    expect(result.weaponSlot).toBe(3);
    expect(result.strafe).toBe(true);
    expect(base.fire).toBe(false);
    expect(base.aimX).toBe(0.6);
    expect(base.aimY).toBe(-0.8);
  });

  it('leaves manual input untouched with no live targets or while the player is dead', () => {
    const base = { ...emptyInput(), aimX: 0, aimY: -1, fire: true };
    const player = { x: 0, y: 0, alive: true };
    expect(applyAutoAimToInput(base, player, [])).toBe(base);
    expect(applyAutoAimToInput(base, player, [zombie(1, 1, 1, 0)])).toBe(base);
    expect(applyAutoAimToInput(base, { ...player, alive: false }, [zombie(1, 1, 1)])).toBe(base);
  });

  it('skips a closer zombie hidden behind a solid wall and targets the nearest visible one', () => {
    const grid = gridFromRows([
      '###########',
      '#....#....#',
      '#....#....#',
      '#....#....#',
      '#....#....#',
      '###########',
    ]);
    const player = { x: 4.5, y: 2.5, alive: true };
    const hidden = zombie(1, 6.5, 2.5); // straight-line distance 2, wall at x=5..6
    const visible = zombie(2, 1.5, 2.5); // straight-line distance 3, same room
    const hasLineOfSight = (x0: number, y0: number, x1: number, y1: number) => grid.los(x0, y0, x1, y1);

    expect(hasLineOfSight(player.x, player.y, hidden.x, hidden.y)).toBe(false);
    expect(hasLineOfSight(player.x, player.y, visible.x, visible.y)).toBe(true);
    expect(findNearestZombie(player, [hidden, visible], hasLineOfSight)?.id).toBe(visible.id);

    const aimed = applyAutoAimToInput({ ...emptyInput(), fire: false }, player, [hidden, visible], hasLineOfSight);
    expect(aimed.aimX).toBeCloseTo(-1, 5);
    expect(aimed.aimY).toBeCloseTo(0, 5);
    expect(aimed.fire).toBe(true);
  });

  it('does not auto-fire when every zombie is wall-blocked, leaving manual input untouched', () => {
    const grid = gridFromRows([
      '###########',
      '#....#....#',
      '#....#....#',
      '#....#....#',
      '#....#....#',
      '###########',
    ]);
    const player = { x: 4.5, y: 2.5, alive: true };
    const hidden = [zombie(1, 6.5, 2.5)];
    const hasLineOfSight = (x0: number, y0: number, x1: number, y1: number) => grid.los(x0, y0, x1, y1);
    const manual = { ...emptyInput(), aimX: 0, aimY: -1, fire: true };

    expect(findNearestZombie(player, hidden, hasLineOfSight)).toBeNull();
    expect(applyAutoAimToInput(manual, player, hidden, hasLineOfSight)).toBe(manual);
  });

  it('keeps targets behind crates eligible because bullets fly over crates', () => {
    const grid = gridFromRows([
      '###########',
      '#....c....#',
      '#.........#',
      '#.........#',
      '#.........#',
      '###########',
    ]);
    const player = { x: 4.5, y: 1.5, alive: true };
    const behindCrate = zombie(3, 6.5, 1.5);
    const hasLineOfSight = (x0: number, y0: number, x1: number, y1: number) => grid.los(x0, y0, x1, y1);

    expect(grid.blocksBullets(5, 1)).toBe(false);
    expect(hasLineOfSight(player.x, player.y, behindCrate.x, behindCrate.y)).toBe(true);
    expect(findNearestZombie(player, [behindCrate], hasLineOfSight)?.id).toBe(behindCrate.id);
  });
});
