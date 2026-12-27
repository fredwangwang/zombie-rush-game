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
const KEYBOARD_AUTO_AIM_DEVICES: Record<string, readonly DeviceId[]> = {
  KeyT: ['kbm', 'kbLeft'],
  Numpad5: ['kbRight'],
};

export class InputManager {
  readonly kbm: KeyboardMouseState;
  readonly split: KeyboardSplitState;
  readonly gamepads: GamepadPoller;
  readonly virtualGamepad?: VirtualGamepad;
  private bindings = new Map<number, DeviceId>(); // playerId -> DeviceId
  private autoAimPlayers = new Set<number>();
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
    for (const pid of this.autoAimPlayers) {
      if (!this.bindings.has(pid)) this.autoAimPlayers.delete(pid);
    }
  }

  getDeviceFor(playerId: number): DeviceId | undefined {
    return this.bindings.get(playerId);
  }

  /** AUTO state for local HUD status indicators. Never replicated to other peers. */
  getAutoAimPlayerIds(): ReadonlySet<number> {
    return this.autoAimPlayers;
  }

  /** Toggle the AUTO player bound to a keyboard shortcut (T / Numpad5). */
  toggleAutoAimForKey(code: string): boolean {
    const devices = KEYBOARD_AUTO_AIM_DEVICES[code];
    if (!devices) return false;
    for (const [pid, dev] of this.bindings) {
      if (!devices.includes(dev)) continue;
      this.setAutoAim(pid, !this.autoAimPlayers.has(pid));
      return true;
    }
    return false;
  }

  /** Clear AUTO for every local player, e.g. when a new game starts. */
  resetAutoAim(): void {
    this.autoAimPlayers.clear();
    this.virtualGamepad?.setAutoAim(false);
  }

  private setAutoAim(playerId: number, enabled: boolean): void {
    if (enabled) this.autoAimPlayers.add(playerId);
    else this.autoAimPlayers.delete(playerId);
    // Keep the touch AUTO button in sync when the same player also uses a mouse/keyboard.
    if (this.bindings.get(playerId) === 'kbm') this.virtualGamepad?.setAutoAim(enabled);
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
    const touchOwner = touchSample ? [...this.bindings].find(([, dev]) => dev === 'kbm') : undefined;
    if (touchOwner) {
      // The touch AUTO button is the source of truth while the virtual gamepad is visible.
      if (touchSample?.autoAim) this.autoAimPlayers.add(touchOwner[0]);
      else this.autoAimPlayers.delete(touchOwner[0]);
    }

    for (const [pid, dev] of this.bindings) {
      const p = players.find((x) => x.id === pid);
      const px = p?.x ?? 0;
      const py = p?.y ?? 0;

      if (dev === 'kbm') {
        let inp = this.kbm.sample(px, py, (cx, cy) => resolveWorld(pid, cx, cy));
        if (touchSample && !touchApplied) {
          const touchAimActive = touchSample.aimX !== 0 || touchSample.aimY !== 0;
          inp = mergeTouchInput(inp, touchSample);
          if (this.autoAimPlayers.has(pid) && p) {
            inp = applyAutoAimToInput(inp, p, zombies, hasLineOfSight, {
              // Touch stick input wins. Mouse polling only assists when the pad is hidden.
              manualAimOverrides: touchAimActive,
            });
          }
          touchApplied = true;
        } else if (this.autoAimPlayers.has(pid) && p) {
          inp = applyAutoAimToInput(inp, p, zombies, hasLineOfSight, {
            manualAimOverrides: this.kbm.isPointerAiming(),
          });
        }
        out.set(pid, inp);
      } else if (dev === 'kbLeft') {
        const inp = this.split.sample('left', this.kbm.keys);
        out.set(pid, this.autoAimPlayers.has(pid) && p ? applyAutoAimToInput(inp, p, zombies, hasLineOfSight) : inp);
      } else if (dev === 'kbRight') {
        const inp = this.split.sample('right', this.kbm.keys);
        out.set(pid, this.autoAimPlayers.has(pid) && p ? applyAutoAimToInput(inp, p, zombies, hasLineOfSight) : inp);
      } else if (isGamepadDevice(dev)) {
        const res = this.gamepads.sampleForGame(gamepadIndexOf(dev));
        if (res.autoAimJustPressed) this.setAutoAim(pid, !this.autoAimPlayers.has(pid));
        out.set(pid, this.autoAimPlayers.has(pid) && p ? applyAutoAimToInput(res.input, p, zombies, hasLineOfSight) : res.input);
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
