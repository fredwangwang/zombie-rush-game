import { describe, expect, it } from 'vitest';
import { normalizeTiles, type MapDef } from '../src/config/maps/types';
import { Grid } from '../src/sim/grid';
import { moveCircle, resolveWalls } from '../src/sim/systems/collision';

function wallMap(): MapDef {
  const rows = [
    '###########',
    '#....#....#',
    '#....#....#',
    '#....#....#',
    '#....#....#',
    '###########',
  ];
  return {
    id: 'wall-test',
    size: [rows[0].length, rows.length],
    modes: ['survival'],
    tiles: normalizeTiles(rows, rows[0].length, rows.length),
    theme: { floor: 0, floorAlt: 0, grime: 0, wall: 0, wallTop: 0, crate: 0, ambient: 0, sun: 0, fog: 0 },
  };
}

describe('collision', () => {
  it('prevents normal movement from entering solid walls', () => {
    const grid = new Grid(wallMap());
    const body = { x: 2.5, y: 2.5 };
    const r = 0.33;
    for (let i = 0; i < 60; i++) {
      moveCircle(grid, body, r, 0.2, 0);
    }
    // Dividing wall is at x = 5..6, so body.x must remain <= 5 - r
    expect(body.x).toBeLessThanOrEqual(5 - r + 1e-4);
    expect(grid.solid(Math.floor(body.x), Math.floor(body.y))).toBe(false);
  });

  it('prevents tunneling even at extreme speed / huge low-fps step', () => {
    const grid = new Grid(wallMap());
    const body = { x: 2.5, y: 2.5 };
    const r = 0.33;
    // Try to jump 8 cells right across a 1-cell-thick wall in a single step
    const hit = moveCircle(grid, body, r, 8.0, 0);
    expect(hit).toBe(true);
    expect(body.x).toBeLessThanOrEqual(5 - r + 1e-4);
    expect(body.x).toBeGreaterThanOrEqual(1 + r - 1e-4);
  });

  it('pushes an overlapping body cleanly outside walls', () => {
    const grid = new Grid(wallMap());
    const body = { x: 5.05, y: 2.5 };
    const r = 0.33;
    expect(resolveWalls(grid, body, r)).toBe(true);
    expect(body.x).toBeLessThanOrEqual(5 - r + 1e-4);
  });
});
