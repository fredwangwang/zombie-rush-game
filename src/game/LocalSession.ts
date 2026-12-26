import { getMap } from '../config/maps';
import type { GameSettings, PlayerInput, PlayerSpec, SimEvent, ViewState } from '../sim/types';
import { World } from '../sim/World';
import type { GameSession } from './Session';

export class LocalSession implements GameSession {
  readonly kind = 'local' as const;
  readonly world: World;
  readonly localPlayerIds: number[];

  constructor(settings: GameSettings, players: PlayerSpec[], seed = Date.now() >>> 0) {
    this.world = new World({
      map: getMap(settings.mapId),
      settings,
      players,
      seed,
    });
    this.localPlayerIds = players.map((p) => p.id);
  }

  stepTick(localInputs: ReadonlyMap<number, PlayerInput>): SimEvent[] {
    return this.world.step(localInputs);
  }

  getViewState(_dt: number): ViewState {
    return this.world;
  }

  getAlpha(rawAlpha: number): number {
    return rawAlpha;
  }

  getPingMs(): number {
    return 0;
  }

  dispose(): void {
    // nothing to close
  }
}
