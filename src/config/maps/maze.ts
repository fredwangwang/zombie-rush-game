import { Rng } from '../../sim/rng';
import { normalizeTiles, type MapDef } from './types';

const CW = 18; // coarse columns
const CH = 13; // coarse rows
const W = CW * 3 + 1; // 55
const H = CH * 3 + 1; // 40

/**
 * Generated once, deterministically (fixed seed), so every client builds exactly the same maze.
 * 2-cell-wide corridors, a braided (loopy) maze so you can't get trapped in every dead end,
 * and an open room in the middle where the players start.
 */
function generate(): string[] {
  const rng = new Rng(0x5eed_3a2e);
  const g: string[][] = [];
  for (let y = 0; y < H; y++) g.push(new Array<string>(W).fill('#'));
  const open = (x: number, y: number) => {
    g[y][x] = '.';
  };
  for (let j = 0; j < CH; j++)
    for (let i = 0; i < CW; i++) {
      for (let dy = 1; dy <= 2; dy++) for (let dx = 1; dx <= 2; dx++) open(3 * i + dx, 3 * j + dy);
    }
  const carveBetween = (i: number, j: number, ni: number, nj: number) => {
    if (ni !== i) {
      const x = 3 * Math.max(i, ni);
      for (let dy = 1; dy <= 2; dy++) open(x, 3 * j + dy);
    } else {
      const y = 3 * Math.max(j, nj);
      for (let dx = 1; dx <= 2; dx++) open(3 * i + dx, y);
    }
  };
  // recursive backtracker
  const visited = new Uint8Array(CW * CH);
  const startI = Math.floor(CW / 2);
  const startJ = Math.floor(CH / 2);
  const stack: [number, number][] = [[startI, startJ]];
  visited[startJ * CW + startI] = 1;
  const dirs: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  while (stack.length) {
    const [i, j] = stack[stack.length - 1];
    const options = dirs
      .map(([dx, dy]) => [i + dx, j + dy] as [number, number])
      .filter(([ni, nj]) => ni >= 0 && nj >= 0 && ni < CW && nj < CH && !visited[nj * CW + ni]);
    if (!options.length) {
      stack.pop();
      continue;
    }
    const [ni, nj] = options[rng.int(options.length)];
    visited[nj * CW + ni] = 1;
    carveBetween(i, j, ni, nj);
    stack.push([ni, nj]);
  }
  // braid: knock out ~32% of the remaining inner walls so there are plenty of loops
  for (let j = 0; j < CH; j++)
    for (let i = 0; i < CW; i++) {
      if (i + 1 < CW && rng.chance(0.32)) carveBetween(i, j, i + 1, j);
      if (j + 1 < CH && rng.chance(0.32)) carveBetween(i, j, i, j + 1);
    }
  // spacious central room
  const midX = Math.floor(W / 2);
  const midY = Math.floor(H / 2);
  for (let y = midY - 4; y <= midY + 4; y++) {
    for (let x = midX - 5; x <= midX + 5; x++) open(x, y);
  }
  // crates for cover in the central room
  g[midY - 3][midX - 4] = 'c';
  g[midY - 3][midX + 4] = 'c';
  g[midY + 3][midX - 4] = 'c';
  g[midY + 3][midX + 4] = 'c';
  // player spawns
  g[midY - 1][midX - 2] = 'P';
  g[midY - 1][midX + 2] = 'P';
  g[midY + 1][midX - 2] = 'P';
  g[midY + 1][midX + 2] = 'P';
  // zombie spawns: corners + perimeter midpoints
  const spawns: [number, number][] = [
    [1, 1], [W - 2, 1], [1, H - 2], [W - 2, H - 2],
    [midX, 1], [midX, H - 2], [1, midY], [W - 2, midY],
    [13, 1], [W - 14, 1], [13, H - 2], [W - 14, H - 2],
  ];
  for (const [x, y] of spawns) g[y][x] = 'S';
  // weapon crate spawns for deathmatch
  const crates: [number, number][] = [
    [7, 7], [W - 8, 7], [7, H - 8], [W - 8, H - 8],
    [midX, 7], [midX, H - 8], [13, midY], [W - 14, midY],
  ];
  for (const [x, y] of crates) g[y][x] = 'W';
  return g.map((r) => r.join(''));
}

export const maze: MapDef = {
  id: 'maze',
  size: [W, H],
  modes: ['survival', 'deathmatch'],
  theme: {
    floor: 0x5a604e, floorAlt: 0x535946, grime: 0x363b2c, wall: 0x4e5a44, wallTop: 0x6c7a5a, crate: 0x7a5a3a,
    ambient: 0x8090a0, sun: 0xe8f0ff, fog: 0x121512,
  },
  tiles: normalizeTiles(generate(), W, H),
};
