import { emptyInput, type PlayerInput } from '../sim/types';

const DEADZONE = 0.2;
const TRIGGER_THRESHOLD = 0.25;

export interface GamepadSnapshot {
  index: number;
  id: string;
  standard: boolean;
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  fire: boolean;
  place: boolean;
  prevWeapon: boolean;
  nextWeapon: boolean;
  confirm: boolean;
  back: boolean;
  pause: boolean;
  autoAim: boolean;
  dpadX: number;
  dpadY: number;
  anyPressed: boolean;
}

function applyRadialDeadzone(x: number, y: number, dz = DEADZONE): [number, number] {
  const m = Math.hypot(x, y);
  if (m < dz) return [0, 0];
  const scaled = Math.min(1, (m - dz) / (1 - dz));
  return [(x / m) * scaled, (y / m) * scaled];
}

function btnPressed(gp: Gamepad, idx: number, threshold = 0.5): boolean {
  const b = gp.buttons[idx];
  if (!b) return false;
  return b.pressed || b.value >= threshold;
}

function readGamepad(gp: Gamepad): GamepadSnapshot {
  const standard = gp.mapping === 'standard';
  const ax = gp.axes;
  const [lx, ly] = applyRadialDeadzone(ax[0] ?? 0, ax[1] ?? 0);
  const [rx, ry] = applyRadialDeadzone(ax[2] ?? 0, ax[3] ?? 0);

  let fire: boolean;
  let place: boolean;
  let prevWeapon: boolean;
  let nextWeapon: boolean;
  let confirm: boolean;
  let back: boolean;
  let pause: boolean;
  let autoAim: boolean;
  let dpadX = 0;
  let dpadY = 0;

  if (standard) {
    fire = btnPressed(gp, 7, TRIGGER_THRESHOLD);
    place = btnPressed(gp, 6, TRIGGER_THRESHOLD) || btnPressed(gp, 0);
    prevWeapon = btnPressed(gp, 4);
    nextWeapon = btnPressed(gp, 5);
    confirm = btnPressed(gp, 0);
    back = btnPressed(gp, 1);
    pause = btnPressed(gp, 9);
    autoAim = btnPressed(gp, 10);
    dpadX = (btnPressed(gp, 15) ? 1 : 0) - (btnPressed(gp, 14) ? 1 : 0);
    dpadY = (btnPressed(gp, 13) ? 1 : 0) - (btnPressed(gp, 12) ? 1 : 0);
  } else {
    // Fallback mapping for non-standard gamepads
    fire = btnPressed(gp, 5, TRIGGER_THRESHOLD) || btnPressed(gp, 7, TRIGGER_THRESHOLD) || btnPressed(gp, 2);
    place = btnPressed(gp, 4, TRIGGER_THRESHOLD) || btnPressed(gp, 6, TRIGGER_THRESHOLD) || btnPressed(gp, 0);
    prevWeapon = btnPressed(gp, 4);
    nextWeapon = btnPressed(gp, 5);
    confirm = btnPressed(gp, 0);
    back = btnPressed(gp, 1);
    pause = btnPressed(gp, 9) || btnPressed(gp, 8);
    autoAim = btnPressed(gp, 10);
  }

  let anyPressed = false;
  for (let i = 0; i < gp.buttons.length; i++) {
    if (btnPressed(gp, i, 0.5)) {
      anyPressed = true;
      break;
    }
  }

  return {
    index: gp.index,
    id: gp.id,
    standard,
    lx,
    ly,
    rx,
    ry,
    fire,
    place,
    prevWeapon,
    nextWeapon,
    confirm,
    back,
    pause,
    autoAim,
    dpadX,
    dpadY,
    anyPressed,
  };
}

interface PrevPadButtons {
  place: boolean;
  prevWeapon: boolean;
  nextWeapon: boolean;
  pause: boolean;
  autoAim: boolean;
  anyPressed: boolean;
}

export class GamepadPoller {
  private prev = new Map<number, PrevPadButtons>();
  private knownConnected = new Set<number>();
  private onConnect?: (index: number) => void;
  private onDisconnect?: (index: number) => void;

  constructor(hooks?: { onConnect?: (index: number) => void; onDisconnect?: (index: number) => void }) {
    this.onConnect = hooks?.onConnect;
    this.onDisconnect = hooks?.onDisconnect;
    window.addEventListener('gamepadconnected', this.handleConnected);
    window.addEventListener('gamepaddisconnected', this.handleDisconnected);
  }

  private handleConnected = (e: GamepadEvent): void => {
    const idx = e.gamepad.index;
    if (!this.knownConnected.has(idx)) {
      this.knownConnected.add(idx);
      this.onConnect?.(idx);
    }
  };

  private handleDisconnected = (e: GamepadEvent): void => {
    const idx = e.gamepad.index;
    this.knownConnected.delete(idx);
    this.prev.delete(idx);
    this.onDisconnect?.(idx);
  };

  pollAll(): GamepadSnapshot[] {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return [];
    const raw = navigator.getGamepads();
    const out: GamepadSnapshot[] = [];
    for (let i = 0; i < raw.length; i++) {
      const gp = raw[i];
      if (!gp || !gp.connected) continue;
      out.push(readGamepad(gp));
    }
    return out;
  }

  sampleForGame(padIndex: number): {
    input: PlayerInput;
    pausePressed: boolean;
    autoAimJustPressed: boolean;
    anyJustPressed: boolean;
  } {
    const inp = emptyInput();
    const pads = this.pollAll();
    const snap = pads.find((p) => p.index === padIndex);
    if (!snap) return { input: inp, pausePressed: false, autoAimJustPressed: false, anyJustPressed: false };

    const p = this.prev.get(padIndex) ?? {
      place: false,
      prevWeapon: false,
      nextWeapon: false,
      pause: false,
      autoAim: false,
      anyPressed: false,
    };

    inp.moveX = snap.lx;
    inp.moveY = snap.ly;
    const rm = Math.hypot(snap.rx, snap.ry);
    if (rm > 0.01) {
      inp.aimX = snap.rx / rm;
      inp.aimY = snap.ry / rm;
    }
    inp.fire = snap.fire;
    inp.place = snap.place && !p.place;
    inp.weaponPrev = snap.prevWeapon && !p.prevWeapon;
    inp.weaponNext = snap.nextWeapon && !p.nextWeapon;

    const pausePressed = snap.pause && !p.pause;
    const autoAimJustPressed = snap.autoAim && !p.autoAim;
    const anyJustPressed = snap.anyPressed && !p.anyPressed;

    this.prev.set(padIndex, {
      place: snap.place,
      prevWeapon: snap.prevWeapon,
      nextWeapon: snap.nextWeapon,
      pause: snap.pause,
      autoAim: snap.autoAim,
      anyPressed: snap.anyPressed,
    });

    return { input: inp, pausePressed, autoAimJustPressed, anyJustPressed };
  }

  /** Record current pressed state without emitting edges (call when entering lobby). */
  syncPrevState(): void {
    for (const snap of this.pollAll()) {
      this.prev.set(snap.index, {
        place: snap.place,
        prevWeapon: snap.prevWeapon,
        nextWeapon: snap.nextWeapon,
        pause: snap.pause,
        autoAim: snap.autoAim,
        anyPressed: snap.anyPressed,
      });
    }
  }

  /** Detect any gamepad that just had a button pressed (for lobby "press any button to join"). */
  detectJoiningPads(): number[] {
    const joined: number[] = [];
    for (const snap of this.pollAll()) {
      const p = this.prev.get(snap.index);
      const just = snap.anyPressed && !(p?.anyPressed ?? false);
      this.prev.set(snap.index, {
        place: snap.place,
        prevWeapon: snap.prevWeapon,
        nextWeapon: snap.nextWeapon,
        pause: snap.pause,
        autoAim: snap.autoAim,
        anyPressed: snap.anyPressed,
      });
      if (just) joined.push(snap.index);
    }
    return joined;
  }

  rumble(padIndex: number, durationMs: number, weak = 0.4, strong = 0.6): void {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    const gp = navigator.getGamepads()[padIndex];
    const act = gp?.vibrationActuator as
      | { playEffect?: (type: string, params: Record<string, number>) => Promise<unknown> }
      | undefined;
    if (act && typeof act.playEffect === 'function') {
      void act
        .playEffect('dual-rumble', {
          startDelay: 0,
          duration: durationMs,
          weakMagnitude: Math.min(1, Math.max(0, weak)),
          strongMagnitude: Math.min(1, Math.max(0, strong)),
        })
        .catch(() => undefined);
    }
  }

  dispose(): void {
    window.removeEventListener('gamepadconnected', this.handleConnected);
    window.removeEventListener('gamepaddisconnected', this.handleDisconnected);
  }
}
