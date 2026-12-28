import { t } from '../i18n';
import { WEAPON_ORDER, type Player, type PlayerInput, type Zombie } from '../sim/types';
import type { TouchControlsMode } from '../storage';

export const STICK_DEADZONE = 0.14;
export const AIM_FIRE_THRESHOLD = 0.28;

export interface StickVector {
  /** Scaled analog x (-1..1), 0 inside deadzone. */
  x: number;
  /** Scaled analog y (-1..1), 0 inside deadzone. */
  y: number;
  /** Unit aim vector x (0 when inside deadzone). */
  aimX: number;
  /** Unit aim vector y (0 when inside deadzone). */
  aimY: number;
  /** Raw normalized magnitude clamped to 0..1 before deadzone remap. */
  mag: number;
  /** True when displacement passes the auto-fire threshold. */
  firing: boolean;
  /** Visual thumb knob offset X in px, clamped to maxRadius. */
  knobX: number;
  /** Visual thumb knob offset Y in px, clamped to maxRadius. */
  knobY: number;
}

export interface TouchInputSample {
  moveX: number;
  moveY: number;
  aimX: number;
  aimY: number;
  fire: boolean;
  /** True while the mobile auto-aim & fire toggle is on. */
  autoAim: boolean;
  place: boolean;
  weaponNext: boolean;
  weaponPrev: boolean;
  weaponSlot: number;
}

export type AutoAimPlayerLike = Pick<Player, 'x' | 'y' | 'alive'>;
export type AutoAimZombieLike = Pick<Zombie, 'id' | 'x' | 'y' | 'hp'>;
export type LineOfSightCheck = (x0: number, y0: number, x1: number, y1: number) => boolean;

export interface AutoAimOptions {
  /**
   * Let an existing aim vector win over the auto target (default true).
   * Desktop auto-aim disables this so it can aim while the mouse cursor is resting.
   */
  manualAimOverrides?: boolean;
}

export interface TouchEnvLike {
  matchMedia?: (query: string) => { matches: boolean };
  navigator?: { maxTouchPoints?: number };
  hasTouchEvent?: boolean;
}

/** Compute analog stick output with radial deadzone, unit aim vector, fire threshold, and clamped knob offset. */
export function computeStickVector(
  dx: number,
  dy: number,
  maxRadius: number,
  deadzone = STICK_DEADZONE,
  fireThreshold = AIM_FIRE_THRESHOLD,
): StickVector {
  const safeMax = Math.max(1, maxRadius);
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) {
    return { x: 0, y: 0, aimX: 0, aimY: 0, mag: 0, firing: false, knobX: 0, knobY: 0 };
  }

  const clampedDist = Math.min(safeMax, dist);
  const nx = dx / dist;
  const ny = dy / dist;
  const mag = clampedDist / safeMax;
  const knobX = nx * clampedDist;
  const knobY = ny * clampedDist;

  if (mag < deadzone) {
    return { x: 0, y: 0, aimX: 0, aimY: 0, mag, firing: false, knobX, knobY };
  }

  const scaled = Math.min(1, (mag - deadzone) / Math.max(1e-6, 1 - deadzone));
  return {
    x: nx * scaled,
    y: ny * scaled,
    aimX: nx,
    aimY: ny,
    mag,
    firing: mag >= fireThreshold,
    knobX,
    knobY,
  };
}

/** Detect touch-primary / mobile device safely across browsers and headless environments. */
export function detectTouchDevice(env?: TouchEnvLike): boolean {
  const hasWin = typeof window !== 'undefined';
  const matchMedia = env ? env.matchMedia : hasWin ? window.matchMedia?.bind(window) : undefined;
  const nav = env ? env.navigator : typeof navigator !== 'undefined' ? navigator : undefined;
  const hasTouchEvent = env
    ? Boolean(env.hasTouchEvent)
    : hasWin && 'ontouchstart' in window;

  if (matchMedia) {
    try {
      if (matchMedia('(pointer: coarse)').matches) return true;
    } catch {
      // ignore unsupported media query
    }
  }
  if ((nav?.maxTouchPoints ?? 0) > 0) return true;
  return hasTouchEvent;
}

export function shouldShowTouchControls(mode: TouchControlsMode, isTouchDevice: boolean): boolean {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return isTouchDevice;
}

/**
 * True when a touch event should suppress iOS Safari native zoom/scroll/callout during gameplay.
 * Leaves single-finger taps on HUD buttons (e.g. perk popover toggle) working normally.
 */
export function shouldSuppressTouchDefault(opts: {
  visible: boolean;
  inTouchControls: boolean;
  isCanvas: boolean;
  touchCount: number;
}): boolean {
  if (!opts.visible) return false;
  return opts.inTouchControls || opts.isCanvas || opts.touchCount > 1;
}

/** Overlay virtual gamepad input onto a base (kbm) input without breaking keyboard/mouse fallback. */
export function mergeTouchInput(base: PlayerInput, touch: TouchInputSample): PlayerInput {
  const hasTouchMove = touch.moveX !== 0 || touch.moveY !== 0;
  const hasTouchAim = touch.aimX !== 0 || touch.aimY !== 0;
  return {
    moveX: hasTouchMove ? touch.moveX : base.moveX,
    moveY: hasTouchMove ? touch.moveY : base.moveY,
    aimX: hasTouchAim ? touch.aimX : base.aimX,
    aimY: hasTouchAim ? touch.aimY : base.aimY,
    fire: base.fire || touch.fire,
    place: base.place || touch.place,
    weaponNext: base.weaponNext || touch.weaponNext,
    weaponPrev: base.weaponPrev || touch.weaponPrev,
    weaponSlot: touch.weaponSlot >= 0 ? touch.weaponSlot : base.weaponSlot,
    strafe: base.strafe,
  };
}

/**
 * Pick the closest living zombie that is not blocked by walls; ties are resolved by lower id.
 * Pass the grid's wall-only line-of-sight check so zombies behind solid walls are skipped.
 */
export function findNearestZombie(
  player: Pick<AutoAimPlayerLike, 'x' | 'y'>,
  zombies: readonly AutoAimZombieLike[],
  hasLineOfSight?: LineOfSightCheck,
): AutoAimZombieLike | null {
  let nearest: AutoAimZombieLike | null = null;
  let nearestDistSq = Infinity;
  for (const z of zombies) {
    if (z.hp <= 0) continue;
    const dx = z.x - player.x;
    const dy = z.y - player.y;
    const distSq = dx * dx + dy * dy;
    // A farther (or equal-distance higher-id) candidate cannot win, so skip its wall raycast.
    if (distSq > nearestDistSq || (distSq === nearestDistSq && nearest !== null && z.id >= nearest.id)) continue;
    if (hasLineOfSight && !hasLineOfSight(player.x, player.y, z.x, z.y)) continue;
    nearest = z;
    nearestDistSq = distSq;
  }
  return nearest;
}

/**
 * Mobile auto-aim: aim/fire at the nearest living zombie while preserving movement and
 * one-shot buttons. An active manual aim vector takes priority over the target direction by
 * default, while AUTO keeps auto-firing. With no target (or while the player is dead) input
 * is untouched.
 */
export function applyAutoAimToInput(
  input: PlayerInput,
  player: AutoAimPlayerLike,
  zombies: readonly AutoAimZombieLike[],
  hasLineOfSight?: LineOfSightCheck,
  options?: AutoAimOptions,
): PlayerInput {
  if (!player.alive) return input;
  const target = findNearestZombie(player, zombies, hasLineOfSight);
  if (!target) return input;

  // The right stick is the manual override: keep its direction and only keep AUTO firing.
  const manualAimOverrides = options?.manualAimOverrides ?? true;
  if (manualAimOverrides && (input.aimX !== 0 || input.aimY !== 0)) {
    return { ...input, fire: true };
  }

  const dx = target.x - player.x;
  const dy = target.y - player.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) {
    return { ...input, aimX: 1, aimY: 0, fire: true };
  }
  return { ...input, aimX: dx / dist, aimY: dy / dist, fire: true };
}

interface StickState {
  pointerId: number | null;
  originX: number;
  originY: number;
  maxRadius: number;
  vec: StickVector;
  zone: HTMLDivElement;
  base: HTMLDivElement;
  knob: HTMLDivElement;
}

function zeroStickVec(): StickVector {
  return { x: 0, y: 0, aimX: 0, aimY: 0, mag: 0, firing: false, knobX: 0, knobY: 0 };
}

function haptic(ms = 10): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {
    // ignore unsupported vibration API
  }
}

const MINE_INDEX = WEAPON_ORDER.indexOf('mine');

/**
 * Multi-touch twin-stick virtual gamepad for mobile/tablet browsers:
 * - Left floating stick: movement
 * - Right floating stick: aim + auto-fire when dragged past AIM_FIRE_THRESHOLD
 * - Right-side buttons: Auto-aim/fire toggle, Mine Place (with remaining ammo badge, grayed out when locked/empty)
 * - Bottom tappable weapon strip (diff-updated, never rebuilt per frame)
 * - Top-right Pause button (triggers on pointerup to avoid ghost clicks onto pause menu)
 */
export class VirtualGamepad {
  private readonly root: HTMLElement;
  private readonly onPause?: () => void;
  private readonly moveStick: StickState;
  private readonly aimStick: StickState;
  private readonly placeBtn: HTMLButtonElement;
  private readonly placeLabel: HTMLSpanElement;
  private readonly placeCount: HTMLSpanElement;
  private readonly autoBtn: HTMLButtonElement;
  private readonly autoLabel: HTMLSpanElement;
  private readonly pauseBtn: HTMLButtonElement;
  private readonly slotButtons: HTMLButtonElement[] = [];

  private visible = false;
  private pendingPlace = false;
  private pendingSlot = -1;
  private pausePointerId: number | null = null;
  private autoAim = false;
  private canPlaceMine = false;
  private lastHudSig = '';
  private disposed = false;

  constructor(root: HTMLElement, hooks: { onPause?: () => void } = {}) {
    this.root = root;
    this.onPause = hooks.onPause;

    this.root.innerHTML = `
      <button type="button" class="vg-pause-btn" data-vg="pause" aria-label="Pause">⏸</button>
      <div class="vg-zone vg-zone-move" data-vg-zone="move">
        <div class="vg-stick-base vg-base-move">
          <div class="vg-stick-knob"></div>
        </div>
      </div>
      <div class="vg-zone vg-zone-aim" data-vg-zone="aim">
        <div class="vg-stick-base vg-base-aim">
          <div class="vg-stick-knob"><span class="vg-crosshair"></span></div>
        </div>
      </div>
      <div class="vg-actions">
        <button type="button" class="vg-btn vg-btn-auto" data-vg="auto" aria-pressed="false">
          <span class="vg-auto-icon" aria-hidden="true"></span>
          <span class="vg-auto-label"></span>
        </button>
        <button type="button" class="vg-btn vg-btn-place disabled" data-vg="place" aria-disabled="true">
          <span class="vg-place-label"></span>
          <span class="vg-place-count">0</span>
        </button>
      </div>
      <div class="vg-weapons" data-vg="weapons"></div>
    `;

    const moveZone = this.root.querySelector('[data-vg-zone="move"]') as HTMLDivElement;
    const moveBase = moveZone.querySelector('.vg-stick-base') as HTMLDivElement;
    const moveKnob = moveBase.querySelector('.vg-stick-knob') as HTMLDivElement;

    const aimZone = this.root.querySelector('[data-vg-zone="aim"]') as HTMLDivElement;
    const aimBase = aimZone.querySelector('.vg-stick-base') as HTMLDivElement;
    const aimKnob = aimBase.querySelector('.vg-stick-knob') as HTMLDivElement;

    this.moveStick = {
      pointerId: null,
      originX: 0,
      originY: 0,
      maxRadius: 48,
      vec: zeroStickVec(),
      zone: moveZone,
      base: moveBase,
      knob: moveKnob,
    };

    this.aimStick = {
      pointerId: null,
      originX: 0,
      originY: 0,
      maxRadius: 48,
      vec: zeroStickVec(),
      zone: aimZone,
      base: aimBase,
      knob: aimKnob,
    };

    this.pauseBtn = this.root.querySelector('[data-vg="pause"]') as HTMLButtonElement;
    this.autoBtn = this.root.querySelector('[data-vg="auto"]') as HTMLButtonElement;
    this.autoLabel = this.autoBtn.querySelector('.vg-auto-label') as HTMLSpanElement;
    this.placeBtn = this.root.querySelector('[data-vg="place"]') as HTMLButtonElement;
    this.placeLabel = this.placeBtn.querySelector('.vg-place-label') as HTMLSpanElement;
    this.placeCount = this.placeBtn.querySelector('.vg-place-count') as HTMLSpanElement;

    const strip = this.root.querySelector('[data-vg="weapons"]') as HTMLDivElement;
    for (let i = 0; i < WEAPON_ORDER.length; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'vg-wslot';
      btn.dataset.slot = String(i);
      btn.textContent = i === 9 ? '0' : String(i + 1);
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!btn.classList.contains('unlocked') || btn.classList.contains('empty')) return;
        this.pendingSlot = i;
        haptic(8);
      });
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      strip.appendChild(btn);
      this.slotButtons.push(btn);
    }

    this.bindStick(this.moveStick, false);
    this.bindStick(this.aimStick, true);
    this.bindActionButtons();
    this.refreshLabels();

    // iOS Safari ignores `user-scalable=no` and does not block double-tap/pinch zoom
    // from pointerdown preventDefault alone; cancel touch & gesture events while playing.
    const nonPassive: AddEventListenerOptions = { passive: false };
    document.addEventListener('touchstart', this.handleTouchGuard, nonPassive);
    document.addEventListener('touchmove', this.handleTouchGuard, nonPassive);
    document.addEventListener('touchend', this.handleTouchGuard, nonPassive);
    document.addEventListener('gesturestart', this.handleGestureGuard, nonPassive);
    document.addEventListener('gesturechange', this.handleGestureGuard, nonPassive);
    document.addEventListener('gestureend', this.handleGestureGuard, nonPassive);
    document.addEventListener('dblclick', this.handleDoubleClickGuard, nonPassive);
    window.addEventListener('blur', this.handleReset);
    document.addEventListener('visibilitychange', this.handleVisibility);
  }

  refreshLabels(): void {
    this.placeLabel.textContent = t('touch.place');
    this.pauseBtn.setAttribute('aria-label', t('touch.pause'));
    this.autoLabel.textContent = t('touch.autoAim');
    const autoLabel = t('touch.autoAimLabel');
    this.autoBtn.setAttribute('aria-label', autoLabel);
    this.autoBtn.title = autoLabel;
  }

  isVisible(): boolean {
    return this.visible;
  }

  setVisible(visible: boolean): void {
    if (this.visible === visible) return;
    this.visible = visible;
    this.root.classList.toggle('show', visible);
    if (!visible) this.reset();
    else this.lastHudSig = '';
  }

  isAutoAimEnabled(): boolean {
    return this.autoAim;
  }

  setAutoAim(enabled: boolean): void {
    if (this.autoAim === enabled) return;
    this.autoAim = enabled;
    this.autoBtn.classList.toggle('active', enabled);
    this.autoBtn.setAttribute('aria-pressed', String(enabled));
    this.root.classList.toggle('auto-aim-on', enabled);
  }

  /** Consume current analog axes and one-shot edge buttons for one simulation tick. */
  sample(): TouchInputSample {
    const out: TouchInputSample = {
      moveX: this.moveStick.vec.x,
      moveY: this.moveStick.vec.y,
      aimX: this.aimStick.vec.aimX,
      aimY: this.aimStick.vec.aimY,
      fire: this.aimStick.vec.firing,
      autoAim: this.autoAim,
      place: this.pendingPlace,
      weaponNext: false,
      weaponPrev: false,
      weaponSlot: this.pendingSlot,
    };
    this.pendingPlace = false;
    this.pendingSlot = -1;
    return out;
  }

  /** Diff-updated weapon slot bar & mine place badge (avoids 60Hz DOM recreation). */
  updatePlayerState(p: Player | undefined): void {
    if (!this.visible || !p) return;

    const mineUnlocked = (p.unlocked & (1 << MINE_INDEX)) !== 0;
    const rawMineAmmo = mineUnlocked ? (p.ammo[MINE_INDEX] ?? 0) : 0;
    const mineAmmo = rawMineAmmo < 0 ? 99 : rawMineAmmo;
    const canPlace = mineUnlocked && mineAmmo !== 0;

    const sig = `${p.weapon}|${p.unlocked}|${p.ammo.join(',')}|${canPlace ? 1 : 0}|${mineAmmo}`;
    if (sig === this.lastHudSig) return;
    this.lastHudSig = sig;

    for (let i = 0; i < WEAPON_ORDER.length; i++) {
      const btn = this.slotButtons[i];
      const w = WEAPON_ORDER[i];
      const unlocked = (p.unlocked & (1 << i)) !== 0;
      const active = p.weapon === w;
      const empty = unlocked && p.ammo[i] === 0;
      btn.classList.toggle('unlocked', unlocked);
      btn.classList.toggle('active', active);
      btn.classList.toggle('empty', empty);
    }

    this.canPlaceMine = canPlace;
    this.placeBtn.setAttribute('aria-disabled', String(!canPlace));
    this.placeBtn.classList.toggle('disabled', !canPlace);
    this.placeCount.textContent = canPlace ? (mineAmmo >= 99 ? '∞' : String(mineAmmo)) : '0';
  }

  reset(): void {
    this.releaseStick(this.moveStick, false);
    this.releaseStick(this.aimStick, true);
    this.pausePointerId = null;
    this.pendingPlace = false;
    this.pendingSlot = -1;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.reset();
    this.setAutoAim(false);
    document.removeEventListener('touchstart', this.handleTouchGuard);
    document.removeEventListener('touchmove', this.handleTouchGuard);
    document.removeEventListener('touchend', this.handleTouchGuard);
    document.removeEventListener('gesturestart', this.handleGestureGuard);
    document.removeEventListener('gesturechange', this.handleGestureGuard);
    document.removeEventListener('gestureend', this.handleGestureGuard);
    document.removeEventListener('dblclick', this.handleDoubleClickGuard);
    window.removeEventListener('blur', this.handleReset);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    this.root.innerHTML = '';
    this.root.classList.remove('show');
  }

  private handleReset = (): void => {
    this.reset();
  };

  private handleVisibility = (): void => {
    if (document.hidden) this.reset();
  };

  private isTouchZoomTarget(target: EventTarget | null): { inTouchControls: boolean; isCanvas: boolean } {
    const inTouchControls = target instanceof Node && this.root.contains(target);
    const isCanvas = target instanceof Element && target.id === 'game-canvas';
    return { inTouchControls, isCanvas };
  }

  private handleTouchGuard = (e: TouchEvent): void => {
    const { inTouchControls, isCanvas } = this.isTouchZoomTarget(e.target);
    if (shouldSuppressTouchDefault({ visible: this.visible, inTouchControls, isCanvas, touchCount: e.touches.length })) {
      e.preventDefault();
    }
  };

  private handleGestureGuard = (e: Event): void => {
    if (this.visible) e.preventDefault();
  };

  private handleDoubleClickGuard = (e: MouseEvent): void => {
    const { inTouchControls, isCanvas } = this.isTouchZoomTarget(e.target);
    if (this.visible && (inTouchControls || isCanvas)) {
      e.preventDefault();
    }
  };

  private bindStick(stick: StickState, isAim: boolean): void {
    const updateVisual = () => {
      stick.knob.style.transform = `translate(${stick.vec.knobX.toFixed(1)}px, ${stick.vec.knobY.toFixed(1)}px)`;
      if (isAim) {
        stick.base.classList.toggle('firing', stick.vec.firing);
      }
    };

    const onDown = (e: PointerEvent) => {
      if (!this.visible || stick.pointerId !== null) return;
      e.preventDefault();
      e.stopPropagation();

      stick.pointerId = e.pointerId;
      try {
        stick.zone.setPointerCapture(e.pointerId);
      } catch {
        // ignore capture errors in synthetic events
      }

      const zr = stick.zone.getBoundingClientRect();
      const baseHalf = Math.max(36, stick.base.offsetWidth / 2 || 56);
      stick.maxRadius = Math.max(30, baseHalf * 0.82);

      // Anchor floating stick base near the touch point, clamped comfortably inside the zone
      const minX = Math.min(zr.width / 2, baseHalf + 6);
      const maxX = Math.max(zr.width / 2, zr.width - baseHalf - 6);
      const minY = Math.min(zr.height / 2, baseHalf + 6);
      const maxY = Math.max(zr.height / 2, zr.height - baseHalf - 6);
      const lx = Math.max(minX, Math.min(maxX, e.clientX - zr.left));
      const ly = Math.max(minY, Math.min(maxY, e.clientY - zr.top));

      stick.originX = zr.left + lx;
      stick.originY = zr.top + ly;
      stick.base.style.left = `${lx}px`;
      stick.base.style.top = `${ly}px`;
      stick.base.style.right = 'auto';
      stick.base.style.bottom = 'auto';
      stick.base.style.transform = 'translate(-50%, -50%)';
      stick.base.classList.add('active');

      stick.vec = computeStickVector(e.clientX - stick.originX, e.clientY - stick.originY, stick.maxRadius);
      updateVisual();
    };

    const onMove = (e: PointerEvent) => {
      if (stick.pointerId !== e.pointerId) return;
      e.preventDefault();
      e.stopPropagation();
      stick.vec = computeStickVector(e.clientX - stick.originX, e.clientY - stick.originY, stick.maxRadius);
      updateVisual();
    };

    const onUp = (e: PointerEvent) => {
      if (stick.pointerId !== e.pointerId) return;
      e.preventDefault();
      e.stopPropagation();
      this.releaseStick(stick, isAim);
    };

    stick.zone.addEventListener('pointerdown', onDown);
    stick.zone.addEventListener('pointermove', onMove);
    stick.zone.addEventListener('pointerup', onUp);
    stick.zone.addEventListener('pointercancel', onUp);
    stick.zone.addEventListener('lostpointercapture', onUp);
  }

  private releaseStick(stick: StickState, isAim: boolean): void {
    stick.pointerId = null;
    stick.vec = zeroStickVec();
    stick.base.classList.remove('active');
    if (isAim) stick.base.classList.remove('firing');
    // Snap back to CSS default resting position
    stick.base.style.left = '';
    stick.base.style.top = '';
    stick.base.style.right = '';
    stick.base.style.bottom = '';
    stick.base.style.transform = '';
    stick.knob.style.transform = 'translate(0px, 0px)';
  }

  private bindActionButtons(): void {
    // Auto-aim is a one-tap toggle (not hold-to-activate), with haptic confirmation.
    this.autoBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.visible) return;
      this.setAutoAim(!this.autoAim);
      this.autoBtn.classList.add('pressed');
      haptic(this.autoAim ? 14 : 8);
    });
    const clearAuto = () => this.autoBtn.classList.remove('pressed');
    this.autoBtn.addEventListener('pointerup', clearAuto);
    this.autoBtn.addEventListener('pointercancel', clearAuto);
    this.autoBtn.addEventListener('pointerleave', clearAuto);
    this.autoBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    this.placeBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.canPlaceMine) return;
      this.pendingPlace = true;
      this.placeBtn.classList.add('pressed');
      haptic(12);
    });
    const clearPlace = () => this.placeBtn.classList.remove('pressed');
    this.placeBtn.addEventListener('pointerup', (e) => {
      e.preventDefault();
      e.stopPropagation();
      clearPlace();
    });
    this.placeBtn.addEventListener('pointercancel', clearPlace);
    this.placeBtn.addEventListener('pointerleave', clearPlace);
    this.placeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    // Pause fires on pointerup (with preventDefault) so synthetic click doesn't bounce into Resume
    this.pauseBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.pausePointerId = e.pointerId;
      this.pauseBtn.classList.add('pressed');
    });
    this.pauseBtn.addEventListener('pointerup', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.pauseBtn.classList.remove('pressed');
      if (this.pausePointerId === e.pointerId && this.visible) {
        this.pausePointerId = null;
        haptic(10);
        this.onPause?.();
      }
    });
    const clearPause = () => {
      this.pausePointerId = null;
      this.pauseBtn.classList.remove('pressed');
    };
    this.pauseBtn.addEventListener('pointercancel', clearPause);
    this.pauseBtn.addEventListener('pointerleave', clearPause);
    this.pauseBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
  }
}
