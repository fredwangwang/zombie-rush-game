import type { PerkId } from '../config/perks';
import type { PlayerInput, SimEvent, ViewState } from '../sim/types';

export interface GameSession {
  readonly kind: 'local' | 'host' | 'client';
  readonly localPlayerIds: readonly number[];
  stepTick(localInputs: ReadonlyMap<number, PlayerInput>): SimEvent[];
  getViewState(dt: number): ViewState | null;
  getAlpha(rawAlpha: number): number;
  getPingMs(): number;
  /** True when a straight shot line between the two world points is not blocked by a solid wall. */
  hasBulletLineOfSight(fromX: number, fromY: number, toX: number, toY: number): boolean;
  pickPerk(playerId: number, perkId: PerkId): void;
  forceStartNextWave(): void;
  continueAfterVictory(): void;
  dispose(): void;
}
