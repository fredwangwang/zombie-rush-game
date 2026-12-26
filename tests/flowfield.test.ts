import { describe, expect, it } from 'vitest';
import { normalizeTiles, type MapDef } from '../src/config/maps/types';
import { DIR_X, DIR_Y, PROP_COST, buildFlowField } from '../src/sim/flowfield';
import { Grid } from '../src/sim/grid';

function makeMap(rows: string[]): MapDef {
  const h = rows.length;
  const w = rows[0].length;
  return {
    id: 'test',
    size: [w, h],
    modes: ['survival'],
    tiles: normalizeTiles(rows, w, h),
    theme: { floor: 0, floorAlt: 0, grime: 0, wall: 0, wallTop: 0, crate: 0, ambient: 0, sun: 0, fog: 0 },
  };
}

describe('flowfield', () => {
  it('points every reachable cell strictly closer to the target', () => {
    const map = makeMap([
      '############',
      '#..........#',
      '#...####...#',
      '#...#..#...#',
      '#..........#',
      '#..........#',
      '############',
    ]);
    const grid = new Grid(map);
    const ff = buildFlowField(grid, [{ x: 1.5, y: 1.5 }]);

    for (let y = 1; y < grid.h - 1; y++) {
      for (let x = 1; x < grid.w - 1; x++) {
        if (grid.staticSolid(x, y)) continue;
        const idx = y * grid.w + x;
        if (x === 1 && y === 1) {
          expect(ff.dist[idx]).toBe(0);
          continue;
        }
        const d = ff.dir[idx];
        expect(d).toBeGreaterThanOrEqual(0);
        const nx = x + DIR_X[d];
        const ny = y + DIR_Y[d];
        expect(ff.dist[ny * grid.w + nx]).toBeLessThan(ff.dist[idx]);
      }
    }
  });

  it('assigns higher cost to barricades and routes around open gaps', () => {
    const map = makeMap([
      '#########',
      '#.......#',
      '#.......#',
      '#.......#',
      '#########',
    ]);
    const grid = new Grid(map);
    // Block middle column except bottom cell
    grid.occupy(4, 1, 1, 'barricade');
    grid.occupy(4, 2, 2, 'barricade');

    const ff = buildFlowField(grid, [{ x: 1.5, y: 1.5 }]);
    // Cell (4,1) is a barricade, so entering from right pays PROP_COST
    const directCost = ff.dist[1 * grid.w + 4];
    expect(directCost).toBeLessThan(PROP_COST); // dist at barricade itself is from left
    // From (5,1), going around via (4,3) (~44) is much cheaper than stepping through barricade at (4,1) (>120)
    const d51 = ff.dir[1 * grid.w + 5];
    expect(d51).toBeGreaterThanOrEqual(0);
    // Should move downwards toward row 3 rather than straight left into the barricade
    expect(DIR_Y[d51]).toBe(1);
    expect(ff.dist[1 * grid.w + 5]).toBeLessThan(PROP_COST);
  });

  it('routes through barricades when the player is completely walled off', () => {
    const map = makeMap([
      '#########',
      '#.......#',
      '#.......#',
      '#.......#',
      '#########',
    ]);
    const grid = new Grid(map);
    // Completely seal column 4 with barricades
    grid.occupy(4, 1, 1, 'barricade');
    grid.occupy(4, 2, 2, 'barricade');
    grid.occupy(4, 3, 3, 'barricade');

    const ff = buildFlowField(grid, [{ x: 1.5, y: 2.5 }]);
    const idx = 2 * grid.w + 6;
    expect(Number.isFinite(ff.dist[idx])).toBe(true);
    expect(ff.dist[idx]).toBeGreaterThanOrEqual(PROP_COST);
    expect(ff.dir[idx]).toBeGreaterThanOrEqual(0);
    // Follow directions from (6,2) — must reach (1,2) through the barricade
    let cx = 6;
    let cy = 2;
    let steps = 0;
    while ((cx !== 1 || cy !== 2) && steps < 30) {
      const d = ff.dir[cy * grid.w + cx];
      expect(d).toBeGreaterThanOrEqual(0);
      cx += DIR_X[d];
      cy += DIR_Y[d];
      steps++;
    }
    expect(cx).toBe(1);
    expect(cy).toBe(2);
  });
});
