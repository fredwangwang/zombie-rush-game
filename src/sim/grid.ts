import type { MapDef } from '../config/maps/types';
import type { PlaceableKind, Vec2 } from './types';

export const TILE_FLOOR = 0;
export const TILE_WALL = 1;
export const TILE_CRATE = 2;

export const OCC_NONE = 0;
export const OCC_BARRICADE = 1;
export const OCC_BARREL = 2;
export const OCC_MINE = 3;

export function occForKind(kind: PlaceableKind): number {
  return kind === 'barricade' ? OCC_BARRICADE : kind === 'barrel' ? OCC_BARREL : OCC_MINE;
}

/** Static map tiles + dynamic placeable occupancy. One cell = one world unit. */
export class Grid {
  readonly w: number;
  readonly h: number;
  readonly tiles: Uint8Array;
  /** Placeable id occupying the cell (0 = none). */
  readonly occId: Int32Array;
  readonly occKind: Uint8Array;
  readonly zombieSpawns: Vec2[] = [];
  readonly playerSpawns: Vec2[] = [];
  readonly weaponSpawns: Vec2[] = [];
  /** Bumped whenever occupancy changes (flow fields cache on it). */
  version = 0;

  constructor(map: MapDef) {
    const [w, h] = map.size;
    this.w = w;
    this.h = h;
    this.tiles = new Uint8Array(w * h);
    this.occId = new Int32Array(w * h);
    this.occKind = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const row = map.tiles[y];
      for (let x = 0; x < w; x++) {
        const ch = row[x];
        let t = TILE_FLOOR;
        if (ch === '#') t = TILE_WALL;
        else if (ch === 'c') t = TILE_CRATE;
        else if (ch === 'S') this.zombieSpawns.push({ x: x + 0.5, y: y + 0.5 });
        else if (ch === 'P') this.playerSpawns.push({ x: x + 0.5, y: y + 0.5 });
        else if (ch === 'W') this.weaponSpawns.push({ x: x + 0.5, y: y + 0.5 });
        this.tiles[y * w + x] = t;
      }
    }
    if (this.playerSpawns.length === 0) this.playerSpawns.push({ x: w / 2, y: h / 2 });
  }

  inBounds(cx: number, cy: number): boolean {
    return cx >= 0 && cy >= 0 && cx < this.w && cy < this.h;
  }

  tile(cx: number, cy: number): number {
    if (!this.inBounds(cx, cy)) return TILE_WALL;
    return this.tiles[cy * this.w + cx];
  }

  /** Blocks movement for players and zombies (walls, crates, barricades, barrels). */
  solid(cx: number, cy: number): boolean {
    if (!this.inBounds(cx, cy)) return true;
    const i = cy * this.w + cx;
    if (this.tiles[i] !== TILE_FLOOR) return true;
    const k = this.occKind[i];
    return k === OCC_BARRICADE || k === OCC_BARREL;
  }

  /** Static solidity only (ignores placeables) - used for flow-field passability. */
  staticSolid(cx: number, cy: number): boolean {
    return this.tile(cx, cy) !== TILE_FLOOR;
  }

  /** Bullets stop on walls only (they fly over crates and barricades). */
  blocksBullets(cx: number, cy: number): boolean {
    return this.tile(cx, cy) === TILE_WALL;
  }

  hasSolidProp(cx: number, cy: number): boolean {
    if (!this.inBounds(cx, cy)) return false;
    const k = this.occKind[cy * this.w + cx];
    return k === OCC_BARRICADE || k === OCC_BARREL;
  }

  occupy(cx: number, cy: number, id: number, kind: PlaceableKind): void {
    const i = cy * this.w + cx;
    this.occId[i] = id;
    this.occKind[i] = occForKind(kind);
    this.version++;
  }

  vacate(cx: number, cy: number, id: number): void {
    const i = cy * this.w + cx;
    if (this.occId[i] !== id) return;
    this.occId[i] = 0;
    this.occKind[i] = OCC_NONE;
    this.version++;
  }

  clearOccupancy(): void {
    this.occId.fill(0);
    this.occKind.fill(0);
    this.version++;
  }

  /** Distance along the ray to the first bullet-blocking wall (DDA), capped at maxDist. */
  raycast(x0: number, y0: number, dx: number, dy: number, maxDist: number): number {
    let cx = Math.floor(x0);
    let cy = Math.floor(y0);
    if (this.blocksBullets(cx, cy)) return 0;
    const stepX = dx > 0 ? 1 : -1;
    const stepY = dy > 0 ? 1 : -1;
    const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
    const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
    let tMaxX = dx !== 0 ? (dx > 0 ? cx + 1 - x0 : x0 - cx) * tDeltaX : Infinity;
    let tMaxY = dy !== 0 ? (dy > 0 ? cy + 1 - y0 : y0 - cy) * tDeltaY : Infinity;
    let t = 0;
    while (t < maxDist) {
      if (tMaxX < tMaxY) {
        t = tMaxX;
        tMaxX += tDeltaX;
        cx += stepX;
      } else {
        t = tMaxY;
        tMaxY += tDeltaY;
        cy += stepY;
      }
      if (t >= maxDist) break;
      if (this.blocksBullets(cx, cy)) return t;
    }
    return maxDist;
  }

  /** Line of sight between two points (walls only). */
  los(x0: number, y0: number, x1: number, y1: number): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const d = Math.hypot(dx, dy);
    if (d < 1e-6) return true;
    return this.raycast(x0, y0, dx / d, dy / d, d) >= d - 1e-6;
  }
}
