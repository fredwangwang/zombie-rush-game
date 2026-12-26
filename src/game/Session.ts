import type { PlayerInput, SimEvent, ViewState } from '../sim/types';

export interface GameSession {
  readonly kind: 'local' | 'host' | 'client';
  readonly localPlayerIds: readonly number[];
  stepTick(localInputs: ReadonlyMap<number, PlayerInput>): SimEvent[];
  getViewState(dt: number): ViewState | null;
  getAlpha(rawAlpha: number): number;
  getPingMs(): number;
  dispose(): void;
}
