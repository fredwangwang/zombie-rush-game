import type { Player, PlayerInput, SimEvent } from '../sim/types';
import { emptyInput } from '../sim/types';
import { GamepadPoller } from './gamepad';
import { KeyboardMouseState } from './keyboardMouse';
import { KeyboardSplitState } from './keyboardSplit';
import { gamepadIndexOf, isGamepadDevice, type DeviceId } from './types';
import {
  applyAutoAimToInput,
  mergeTouchInput,
  type AutoAimZombieLike,
  type LineOfSightCheck,
  type VirtualGamepad,
} from './virtualGamepad';

export interface InputManagerHooks {
  onPause?: () => boolean | void;
  onGamepadConnect?: (index: number) => void;
  onGamepadDisconnect?: (index: number) => void;
  onLobbyJoin?: (device: DeviceId) => void;
  virtualGamepad?: VirtualGamepad;
}

const LEFT_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'KeyE']);
const RIGHT_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Numpad0', 'Numpad1']);

export class InputManager {
  readonly kbm: KeyboardMouseState;
  readonly split: KeyboardSplitState;
  readonly gamepads: GamepadPoller;
  readonly virtualGamepad?: VirtualGamepad;
  private bindings = new Map<number, DeviceId>(); // playerId -> DeviceId
  private lobbyJoinActive = false;
  private hooks: InputManagerHooks;

  constructor(canvas: HTMLCanvasElement, hooks: InputManagerHooks = {}) {
    this.hooks = hooks;
    this.virtualGamepad = hooks.virtualGamepad;
    this.kbm = new KeyboardMouseState(canvas, {
      onPause: () => this.hooks.onPause?.(),
      onAnyKey: (code) => {
        if (!this.lobbyJoinActive) return;
        if (LEFT_KEYS.has(code)) this.hooks.onLobbyJoin?.('kbm');
        else if (RIGHT_KEYS.has(code)) this.hooks.onLobbyJoin?.('kbRight');
      },
    });
    this.split = new KeyboardSplitState();
    this.gamepads = new GamepadPoller({
      onConnect: (idx) => this.hooks.onGamepadConnect?.(idx),
      onDisconnect: (idx) => this.hooks.onGamepadDisconnect?.(idx),
    });
  }

  setLobbyJoinListening(active: boolean): void {
    if (active && !this.lobbyJoinActive) {
      this.gamepads.syncPrevState();
    }
    this.lobbyJoinActive = active;
  }

  setBindings(map: ReadonlyMap<number, DeviceId>): void {
    this.bindings = new Map(map);
    this.kbm.clearEdges();
  }

  getDeviceFor(playerId: number): DeviceId | undefined {
    return this.bindings.get(playerId);
  }

  /** Called every frame while in lobby to catch gamepad "press any button to join". */
  pollLobbyJoin(): void {
    if (!this.lobbyJoinActive) return;
    const joined = this.gamepads.detectJoiningPads();
    for (const idx of joined) {
      this.hooks.onLobbyJoin?.(`gamepad:${idx}`);
    }
  }

  /** Sample every locally-bound player into a `Map<playerId, PlayerInput>` for one sim tick. */
  sampleAll(
    players: readonly Player[],
    resolveWorld: (playerId: number, clientX: number, clientY: number) => { x: number; y: number } | null,
    zombies: readonly AutoAimZombieLike[] = [],
    hasLineOfSight?: LineOfSightCheck,
  ): Map<number, PlayerInput> {
    const out = new Map<number, PlayerInput>();
    let pauseTriggered = false;
    let touchApplied = false;
    const touchSample = this.virtualGamepad?.isVisible() ? this.virtualGamepad.sample() : null;

    for (const [pid, dev] of this.bindings) {
      const p = players.find((x) => x.id === pid);
      const px = p?.x ?? 0;
      const py = p?.y ?? 0;

      if (dev === 'kbm') {
        let inp = this.kbm.sample(px, py, (cx, cy) => resolveWorld(pid, cx, cy));
        if (touchSample && !touchApplied) {
          inp = mergeTouchInput(inp, touchSample);
          if (touchSample.autoAim && p) {
            inp = applyAutoAimToInput(inp, p, zombies, hasLineOfSight);
          }
          touchApplied = true;
        }
        out.set(pid, inp);
      } else if (dev === 'kbLeft') {
        out.set(pid, this.split.sample('left', this.kbm.keys));
      } else if (dev === 'kbRight') {
        out.set(pid, this.split.sample('right', this.kbm.keys));
      } else if (isGamepadDevice(dev)) {
        const res = this.gamepads.sampleForGame(gamepadIndexOf(dev));
        out.set(pid, res.input);
        if (res.pausePressed) pauseTriggered = true;
      } else {
        out.set(pid, emptyInput());
      }
    }

    this.split.endTick(this.kbm.keys);
    if (pauseTriggered) this.hooks.onPause?.();
    return out;
  }

  /** Trigger subtle gamepad rumble on player damage or nearby explosions. */
  rumbleForEvents(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.t === 'phurt' || e.t === 'pdown' || e.t === 'pdeath') {
        const dev = this.bindings.get(e.pid);
        if (dev && isGamepadDevice(dev)) this.gamepads.rumble(gamepadIndexOf(dev), 180, 0.5, 0.8);
      } else if (e.t === 'explosion' || e.t === 'bossSlam') {
        for (const dev of this.bindings.values()) {
          if (isGamepadDevice(dev)) this.gamepads.rumble(gamepadIndexOf(dev), 220, 0.45, 0.7);
        }
      }
    }
  }

  dispose(): void {
    this.kbm.dispose();
    this.gamepads.dispose();
    this.virtualGamepad?.dispose();
  }
}
