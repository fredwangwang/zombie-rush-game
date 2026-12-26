import type { Grid } from '../grid';

export interface Body {
  x: number;
  y: number;
}

/**
 * Push a circle out of every solid cell it overlaps (closest-point resolution, two passes).
 * Returns true if anything was touched.
 */
export function resolveWalls(grid: Grid, b: Body, r: number): boolean {
  let touched = false;
  for (let pass = 0; pass < 2; pass++) {
    const x0 = Math.floor(b.x - r);
    const x1 = Math.floor(b.x + r);
    const y0 = Math.floor(b.y - r);
    const y1 = Math.floor(b.y + r);
    let any = false;
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        if (!grid.solid(cx, cy)) continue;
        const px = Math.max(cx, Math.min(b.x, cx + 1));
        const py = Math.max(cy, Math.min(b.y, cy + 1));
        let dx = b.x - px;
        let dy = b.y - py;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        any = true;
        if (d2 > 1e-12) {
          const d = Math.sqrt(d2);
          const push = r - d;
          b.x += (dx / d) * push;
          b.y += (dy / d) * push;
        } else {
          // centre inside the cell: push out along the axis of least penetration
          const left = b.x - cx;
          const right = cx + 1 - b.x;
          const top = b.y - cy;
          const bottom = cy + 1 - b.y;
          const m = Math.min(left, right, top, bottom);
          if (m === left) b.x = cx - r;
          else if (m === right) b.x = cx + 1 + r;
          else if (m === top) b.y = cy - r;
          else b.y = cy + 1 + r;
          dx = dy = 0;
        }
      }
    if (!any) break;
    touched = true;
  }
  return touched;
}

/**
 * Move a circle by (dx, dy) against the grid. Sub-steps so a fast mover can never tunnel through
 * a 1-cell wall regardless of speed.
 */
export function moveCircle(grid: Grid, b: Body, r: number, dx: number, dy: number): boolean {
  const len = Math.max(Math.abs(dx), Math.abs(dy));
  const maxStep = Math.max(0.05, r * 0.5);
  const steps = Math.max(1, Math.ceil(len / maxStep));
  const sx = dx / steps;
  const sy = dy / steps;
  let hit = false;
  for (let i = 0; i < steps; i++) {
    b.x += sx;
    b.y += sy;
    if (resolveWalls(grid, b, r)) hit = true;
  }
  return hit;
}

/** Ray vs circle: distance along the (unit) ray to the first intersection, or -1. */
export function rayCircle(ox: number, oy: number, dx: number, dy: number, cx: number, cy: number, r: number): number {
  const fx = ox - cx;
  const fy = oy - cy;
  const b = fx * dx + fy * dy;
  const c = fx * fx + fy * fy - r * r;
  if (c <= 0) return 0; // origin inside
  const disc = b * b - c;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : -1;
}

/** Ray vs axis-aligned 2D box: distance along the (unit) ray to first hit, or -1. */
export function rayAABB(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): number {
  if (ox >= minX && ox <= maxX && oy >= minY && oy <= maxY) return 0;

  let tmin = -Infinity;
  let tmax = Infinity;

  if (dx !== 0) {
    const tx1 = (minX - ox) / dx;
    const tx2 = (maxX - ox) / dx;
    tmin = Math.max(tmin, Math.min(tx1, tx2));
    tmax = Math.min(tmax, Math.max(tx1, tx2));
  } else if (ox < minX || ox > maxX) {
    return -1;
  }

  if (dy !== 0) {
    const ty1 = (minY - oy) / dy;
    const ty2 = (maxY - oy) / dy;
    tmin = Math.max(tmin, Math.min(ty1, ty2));
    tmax = Math.min(tmax, Math.max(ty1, ty2));
  } else if (oy < minY || oy > maxY) {
    return -1;
  }

  if (tmax >= Math.max(0, tmin)) {
    return Math.max(0, tmin);
  }
  return -1;
}

/** Does a circle overlap the axis-aligned unit cell? */
export function circleOverlapsCell(x: number, y: number, r: number, cx: number, cy: number): boolean {
  const px = Math.max(cx, Math.min(x, cx + 1));
  const py = Math.max(cy, Math.min(y, cy + 1));
  const dx = x - px;
  const dy = y - py;
  return dx * dx + dy * dy < r * r;
}
