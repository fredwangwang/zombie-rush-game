import { getMap } from '../config/maps';
import type { PerkId } from '../config/perks';
import { continueAfterVictory, forceFinishPerkSelect, pickPerk } from '../sim/modes/survival';
import type { GameSettings, PlayerInput, PlayerSpec, SimEvent, SurvivalCheckpoint, ViewState } from '../sim/types';
import { World } from '../sim/World';
import type { GameSession } from './Session';

export class LocalSession implements GameSession {
  readonly kind = 'local' as const;
  readonly world: World;
  readonly localPlayerIds: number[];

  constructor(
    settings: GameSettings,
    players: PlayerSpec[],
    seed = Date.now() >>> 0,
    survivalCheckpoint?: SurvivalCheckpoint,
  ) {
    this.world = new World({
      map: getMap(settings.mapId),
      settings,
      players,
      seed,
      survivalCheckpoint,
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

  hasBulletLineOfSight(fromX: number, fromY: number, toX: number, toY: number): boolean {
    return this.world.grid.los(fromX, fromY, toX, toY);
  }

  pickPerk(playerId: number, perkId: PerkId): void {
    pickPerk(this.world, playerId, perkId);
  }

  forceStartNextWave(): void {
    forceFinishPerkSelect(this.world);
  }

  continueAfterVictory(): void {
    continueAfterVictory(this.world);
  }

  dispose(): void {
    // nothing to close
  }
}
