import { DT } from '../config/balance';
import type { Grid } from '../sim/grid';
import { movePlayer } from '../sim/systems/playerSystem';
import type { Player, PlayerInput } from '../sim/types';
import { createPlayer } from '../sim/World';
import type { SnapPlayer } from './codec';

interface PendingInput {
  seq: number;
  input: PlayerInput;
}

/**
 * Client-side movement prediction + server reconciliation for one local player.
 * Runs the exact same `movePlayer` function as the authoritative host, rolls back on each
 * snapshot using `lastSeq`, replays unacknowledged inputs, and smoothly blends small errors.
 */
export class PlayerPredictor {
  readonly playerId: number;
  private state: Player;
  private pending: PendingInput[] = [];
  private errX = 0;
  private errY = 0;
  private initialized = false;
  lastCorrectionDist = 0;

  constructor(playerId: number, slot: number, name: string, startX: number, startY: number) {
    this.playerId = playerId;
    this.state = createPlayer({ id: playerId, slot, name, group: 0, aimAssist: false }, startX, startY);
  }

  /** Step local prediction forward by one 60Hz tick. */
  predict(grid: Grid, seq: number, input: PlayerInput): void {
    this.pending.push({ seq, input: { ...input } });
    if (this.pending.length > 180) this.pending.shift();
    movePlayer(grid, this.state, input, DT);
  }

  /** Reconcile against authoritative host state. */
  reconcile(grid: Grid, auth: SnapPlayer): void {
    const prevVisX = this.state.x + this.errX;
    const prevVisY = this.state.y + this.errY;

    this.state.x = auth.x;
    this.state.y = auth.y;
    this.state.vx = auth.vx;
    this.state.vy = auth.vy;
    this.state.alive = auth.alive;
    this.state.downed = auth.downed;
    this.state.beingRevived = auth.beingRevived;
    this.state.hp = auth.hp;
    this.state.perks = auth.perks;
    if (!this.initialized) {
      this.state.angle = auth.angle;
      this.initialized = true;
    }

    // Drop acknowledged inputs
    while (this.pending.length > 0 && this.pending[0].seq <= auth.lastSeq) {
      this.pending.shift();
    }

    // Replay unacknowledged inputs on top of authoritative pose
    for (const p of this.pending) {
      movePlayer(grid, this.state, p.input, DT);
    }

    const dx = prevVisX - this.state.x;
    const dy = prevVisY - this.state.y;
    const dist = Math.hypot(dx, dy);
    this.lastCorrectionDist = dist;

    if (!auth.alive || dist > 2.5) {
      // Snap on respawn / large teleport
      this.errX = 0;
      this.errY = 0;
    } else {
      this.errX = dx;
      this.errY = dy;
    }
  }

  /** Smoothly decay any visual reconciliation offset and return render pose. */
  sample(dt: number): { x: number; y: number; angle: number; moving: boolean } {
    const decay = Math.exp(-14 * dt);
    this.errX *= decay;
    this.errY *= decay;
    if (Math.abs(this.errX) < 0.002) this.errX = 0;
    if (Math.abs(this.errY) < 0.002) this.errY = 0;
    return {
      x: this.state.x + this.errX,
      y: this.state.y + this.errY,
      angle: this.state.angle,
      moving: this.state.moving,
    };
  }

  getAuthoritativeSimPos(): { x: number; y: number } {
    return { x: this.state.x, y: this.state.y };
  }
}
