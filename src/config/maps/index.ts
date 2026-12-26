import type { GameMode } from '../../sim/types';
import { arena } from './arena';
import { maze } from './maze';
import { town } from './town';
import type { MapDef } from './types';
import { warehouse } from './warehouse';

export type { MapDef, MapTheme } from './types';

export const MAPS: readonly MapDef[] = [warehouse, town, maze, arena];

export function getMap(id: string): MapDef {
  return MAPS.find((m) => m.id === id) ?? warehouse;
}

export function mapsForMode(mode: GameMode): MapDef[] {
  if (mode === 'test') return [...MAPS];
  return MAPS.filter((m) => m.modes.includes(mode));
}
