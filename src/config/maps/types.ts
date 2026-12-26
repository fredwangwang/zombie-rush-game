import type { GameMode } from '../../sim/types';

export interface MapTheme {
  floor: number;
  floorAlt: number;
  grime: number;
  wall: number;
  wallTop: number;
  crate: number;
  ambient: number;
  sun: number;
  fog: number;
}

/**
 * Tile legend:
 *   #  wall (blocks movement and bullets)
 *   c  crate / low cover (blocks movement, bullets fly over)
 *   .  floor
 *   S  zombie spawn point
 *   P  player spawn point
 *   W  weapon crate spawn (deathmatch)
 */
export interface MapDef {
  id: string;
  size: [number, number];
  modes: GameMode[];
  tiles: string[];
  theme: MapTheme;
}

/** Pads / truncates rows to the declared size and forces a solid border, so hand-edited maps can't leak. */
export function normalizeTiles(rows: string[], w: number, h: number): string[] {
  const out: string[] = [];
  for (let y = 0; y < h; y++) {
    let row = (rows[y] ?? '').padEnd(w, '.').slice(0, w);
    if (y === 0 || y === h - 1) row = '#'.repeat(w);
    else row = '#' + row.slice(1, w - 1) + '#';
    out.push(row);
  }
  return out;
}
