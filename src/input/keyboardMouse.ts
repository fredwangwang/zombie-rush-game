import { emptyInput, type PlayerInput } from '../sim/types';

/** Keep manual mouse aim in control briefly after the last pointer movement/click. */
export const POINTER_AIM_OVERRIDE_MS = 300;

export interface WorldCursorResolver {
  (clientX: number, clientY: number): { x: number; y: number } | null;
}

/** Keyboard + Mouse provider for a single player (WASD + Mouse aim/fire + RMB/E place + Wheel/Q/1-0 weapon). */
export class KeyboardMouseState {
  readonly keys = new Set<string>();
  mouseX = 0;
  mouseY = 0;
  mouseMoved = false;
  lmb = false;
  private lastPointerAimAt = -Infinity;
  private pendingPlace = false;
  private pendingNext = false;
  private pendingPrev = false;
  private pendingSlot = -1;
  private onPause?: () => boolean | void;
  private onAnyKey?: (code: string) => void;
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement, hooks?: { onPause?: () => boolean | void; onAnyKey?: (code: string) => void }) {
    this.canvas = canvas;
    this.onPause = hooks?.onPause;
    this.onAnyKey = hooks?.onAnyKey;
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    canvas.addEventListener('mousemove', this.handleMouseMove);
    canvas.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    canvas.addEventListener('contextmenu', this.handleContextMenu);
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    // Ignore typing in text inputs
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    const first = !this.keys.has(e.code);
    this.keys.add(e.code);
    if (first && !e.repeat) {
      this.onAnyKey?.(e.code);
      if (e.code === 'Escape') {
        if (this.onPause?.()) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      }
      if (e.code === 'KeyE') this.pendingPlace = true;
      if (e.code === 'KeyQ') this.pendingNext = true;
      if (e.code.startsWith('Digit')) {
        const d = Number(e.code.slice(5));
        this.pendingSlot = d === 0 ? 9 : d - 1;
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.keys.clear();
    this.lmb = false;
    this.lastPointerAimAt = -Infinity;
  };

  private handleMouseMove = (e: MouseEvent): void => {
    this.mouseX = e.clientX;
    this.mouseY = e.clientY;
    this.mouseMoved = true;
    this.lastPointerAimAt = performance.now();
  };

  private handleMouseDown = (e: MouseEvent): void => {
    this.mouseX = e.clientX;
    this.mouseY = e.clientY;
    this.mouseMoved = true;
    this.lastPointerAimAt = performance.now();
    if (e.button === 0) this.lmb = true;
    else if (e.button === 2) this.pendingPlace = true;
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.lmb = false;
  };

  private handleWheel = (e: WheelEvent): void => {
    if (Math.abs(e.deltaY) < 1) return;
    e.preventDefault();
    if (e.deltaY > 0) this.pendingNext = true;
    else this.pendingPrev = true;
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  sample(playerX: number, playerY: number, resolveWorld: WorldCursorResolver): PlayerInput {
    const inp = emptyInput();
    const k = this.keys;
    inp.moveX = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    inp.moveY = (k.has('KeyS') ? 1 : 0) - (k.has('KeyW') ? 1 : 0);
    if (this.mouseMoved) {
      const world = resolveWorld(this.mouseX, this.mouseY);
      if (world) {
        const dx = world.x - playerX;
        const dy = world.y - playerY;
        const d = Math.hypot(dx, dy);
        if (d > 0.05) {
          inp.aimX = dx / d;
          inp.aimY = dy / d;
        }
      }
    }
    inp.fire = this.lmb;
    inp.place = this.pendingPlace;
    inp.weaponNext = this.pendingNext;
    inp.weaponPrev = this.pendingPrev;
    inp.weaponSlot = this.pendingSlot;
    this.pendingPlace = false;
    this.pendingNext = false;
    this.pendingPrev = false;
    this.pendingSlot = -1;
    return inp;
  }

  /** True while the mouse is steering/firing manually after recent pointer activity. */
  isPointerAiming(now = performance.now()): boolean {
    return now - this.lastPointerAimAt <= POINTER_AIM_OVERRIDE_MS;
  }

  clearEdges(): void {
    this.pendingPlace = false;
    this.pendingNext = false;
    this.pendingPrev = false;
    this.pendingSlot = -1;
    this.lastPointerAimAt = -Infinity;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.canvas.removeEventListener('mousemove', this.handleMouseMove);
    this.canvas.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    this.canvas.removeEventListener('wheel', this.handleWheel);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
  }
}
