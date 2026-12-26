/** Uniform-grid spatial hash rebuilt every tick. Stores indices into a caller-owned list. */
export class SpatialHash {
  readonly cell: number;
  readonly cols: number;
  readonly rows: number;
  private head: Int32Array;
  private next: Int32Array = new Int32Array(256);
  private count = 0;

  constructor(width: number, height: number, cell = 1.5) {
    this.cell = cell;
    this.cols = Math.ceil(width / cell) + 1;
    this.rows = Math.ceil(height / cell) + 1;
    this.head = new Int32Array(this.cols * this.rows).fill(-1);
  }

  clear(): void {
    this.head.fill(-1);
    this.count = 0;
  }

  private key(x: number, y: number): number {
    const cx = Math.min(this.cols - 1, Math.max(0, Math.floor(x / this.cell)));
    const cy = Math.min(this.rows - 1, Math.max(0, Math.floor(y / this.cell)));
    return cy * this.cols + cx;
  }

  /** Insert item `index` at (x, y). Indices must be inserted as 0..n-1 in order. */
  insert(index: number, x: number, y: number): void {
    if (index >= this.next.length) {
      const n = new Int32Array(this.next.length * 2);
      n.set(this.next);
      this.next = n;
    }
    const k = this.key(x, y);
    this.next[index] = this.head[k];
    this.head[k] = index;
    this.count = Math.max(this.count, index + 1);
  }

  /** Calls fn(index) for every item in cells overlapping the square [x-r, x+r] x [y-r, y+r]. */
  query(x: number, y: number, r: number, fn: (index: number) => void): void {
    const c = this.cell;
    const x0 = Math.max(0, Math.floor((x - r) / c));
    const x1 = Math.min(this.cols - 1, Math.floor((x + r) / c));
    const y0 = Math.max(0, Math.floor((y - r) / c));
    const y1 = Math.min(this.rows - 1, Math.floor((y + r) / c));
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        for (let i = this.head[cy * this.cols + cx]; i !== -1; i = this.next[i]) fn(i);
      }
  }
}
