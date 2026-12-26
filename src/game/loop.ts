import { DT } from '../config/balance';

export interface LoopStats {
  fps: number;
  frameMs: number;
  simTicks: number;
}

export class FixedLoop {
  private rafId: number | null = null;
  private lastTs = 0;
  private accum = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  readonly stats: LoopStats = { fps: 60, frameMs: 16.6, simTicks: 0 };

  private onTick: () => void;
  private onRender: (alpha: number, dt: number) => void;
  private paused = false;

  constructor(onTick: () => void, onRender: (alpha: number, dt: number) => void) {
    this.onTick = onTick;
    this.onRender = onRender;
  }

  start(): void {
    if (this.rafId !== null) return;
    this.lastTs = performance.now();
    this.accum = 0;
    const step = (now: number) => {
      this.rafId = window.requestAnimationFrame(step);
      const rawDt = Math.max(0, (now - this.lastTs) / 1000);
      this.lastTs = now;
      const dt = Math.min(0.1, rawDt);

      this.fpsAccum += rawDt;
      this.fpsFrames++;
      if (this.fpsAccum >= 0.4) {
        this.stats.fps = Math.round(this.fpsFrames / this.fpsAccum);
        this.stats.frameMs = (this.fpsAccum / this.fpsFrames) * 1000;
        this.fpsAccum = 0;
        this.fpsFrames = 0;
      }

      let ticks = 0;
      if (!this.paused) {
        this.accum = Math.min(0.15, this.accum + dt);
        while (this.accum >= DT) {
          this.onTick();
          this.accum -= DT;
          ticks++;
        }
      }
      this.stats.simTicks = ticks;
      this.onRender(this.accum / DT, dt);
    };
    this.rafId = window.requestAnimationFrame(step);
  }

  setPaused(p: boolean): void {
    this.paused = p;
    if (!p) this.accum = 0;
  }

  stop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}
