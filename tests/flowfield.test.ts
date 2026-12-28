import { describe, expect, it } from 'vitest';
import { normalizeTiles, type MapDef } from '../src/config/maps/types';
import { DIR_X, DIR_Y, buildFlowField } from '../src/sim/flowfield';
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

  it('treats mines as non-blocking passable floor cells', () => {
    const map = makeMap([
      '#########',
      '#.......#',
      '#.......#',
      '#.......#',
      '#########',
    ]);
    const grid = new Grid(map);
    const ffBefore = buildFlowField(grid, [{ x: 1.5, y: 2.5 }]);
    grid.occupy(4, 1, 1, 'mine');
    grid.occupy(4, 2, 2, 'mine');
    grid.occupy(4, 3, 3, 'mine');
    const ffAfter = buildFlowField(grid, [{ x: 1.5, y: 2.5 }]);

    const idx = 2 * grid.w + 6;
    expect(grid.solid(4, 2)).toBe(false);
    expect(ffAfter.dist[idx]).toBe(ffBefore.dist[idx]);
  });
});
