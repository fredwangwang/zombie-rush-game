import { Grid, OCC_BARREL, OCC_BARRICADE } from './grid';

/** 8 directions: index -> (dx, dy). Even indices are orthogonal. */
export const DIR_X = [1, 1, 0, -1, -1, -1, 0, 1];
export const DIR_Y = [0, 1, 1, 1, 0, -1, -1, -1];
const STEP_COST = [10, 14, 10, 14, 10, 14, 10, 14];

/** Extra cost for routing through a barricade / barrel cell (zombies will smash through when no cheaper path exists). */
export const PROP_COST = 120;

export interface FlowField {
  /** Per cell: direction index 0..7 towards the nearest source, -1 = source cell or unreachable. */
  dir: Int8Array;
  /** Per cell: path cost to the nearest source (Infinity = unreachable). */
  dist: Float32Array;
  w: number;
  h: number;
}

export function createFlowField(w: number, h: number): FlowField {
  return { dir: new Int8Array(w * h).fill(-1), dist: new Float32Array(w * h).fill(Infinity), w, h };
}

/** Minimal binary heap keyed by float priority. */
class Heap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size(): number {
    return this.vals.length;
  }
  push(v: number, k: number): void {
    const keys = this.keys;
    const vals = this.vals;
    let i = vals.length;
    keys.push(k);
    vals.push(v);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= k) break;
      keys[i] = keys[p];
      vals[i] = vals[p];
      i = p;
    }
    keys[i] = k;
    vals[i] = v;
  }
  pop(): number {
    const keys = this.keys;
    const vals = this.vals;
    const top = vals[0];
    const lk = keys.pop()!;
    const lv = vals.pop()!;
    const n = vals.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && keys[r] < keys[l] ? r : l;
        if (keys[c] >= lk) break;
        keys[i] = keys[c];
        vals[i] = vals[c];
        i = c;
      }
      keys[i] = lk;
      vals[i] = lv;
    }
    return top;
  }
  peekKey(): number {
    return this.keys[0];
  }
}

function propCell(grid: Grid, i: number): boolean {
  const k = grid.occKind[i];
  return k === OCC_BARRICADE || k === OCC_BARREL;
}

/**
 * Multi-source Dijkstra from the player cells outwards. Each cell stores the direction
 * a zombie standing there should walk to get closer to a player. Diagonals never cut wall corners.
 * Barricade / barrel cells are passable at a high cost, so a fully walled-in team still gets attacked
 * (zombies route into the props and chew through them).
 */
export function buildFlowField(grid: Grid, sources: { x: number; y: number }[], out?: FlowField): FlowField {
  const { w, h } = grid;
  const ff = out && out.w === w && out.h === h ? out : createFlowField(w, h);
  const dir = ff.dir;
  const dist = ff.dist;
  dir.fill(-1);
  dist.fill(Infinity);
  const heap = new Heap();
  for (const s of sources) {
    const cx = Math.floor(s.x);
    const cy = Math.floor(s.y);
    if (!grid.inBounds(cx, cy) || grid.staticSolid(cx, cy)) continue;
    const i = cy * w + cx;
    if (dist[i] === 0) continue;
    dist[i] = 0;
    heap.push(i, 0);
  }
  while (heap.size) {
    const k = heap.peekKey();
    const u = heap.pop();
    if (k > dist[u]) continue;
    const ux = u % w;
    const uy = (u - ux) / w;
    // a zombie stepping from neighbour v into u pays the step + the cost of entering u
    const enter = propCell(grid, u) ? PROP_COST : 0;
    for (let d = 0; d < 8; d++) {
      const vx = ux + DIR_X[d];
      const vy = uy + DIR_Y[d];
      if (vx < 0 || vy < 0 || vx >= w || vy >= h) continue;
      if (grid.staticSolid(vx, vy)) continue;
      if (d & 1) {
        // diagonal: both orthogonal cells must be free (no corner cutting, also not through props)
        if (grid.solid(ux, vy) || grid.solid(vx, uy)) continue;
        if (propCell(grid, u) || propCell(grid, vy * w + vx)) continue;
      }
      const v = vy * w + vx;
      const nd = dist[u] + STEP_COST[d] + enter;
      if (nd < dist[v]) {
        dist[v] = nd;
        // from v, walk opposite of d to reach u
        dir[v] = (d + 4) & 7;
        heap.push(v, nd);
      }
    }
  }
  return ff;
}
