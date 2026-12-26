import type { GamepadPoller } from './gamepad';

const FOCUS_SELECTOR = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), [data-focusable="true"]';

/**
 * Spatial/list focus navigation for menus so every screen is 100% playable with keyboard arrows
 * or any connected Gamepad (Left Stick / D-Pad to move focus, A/Enter to activate, B/Esc to go back).
 */
export class MenuNavigator {
  private container: HTMLElement;
  private gamepads: GamepadPoller;
  private active = false;
  private prevConfirm = false;
  private prevBack = false;
  private holdDir: 'up' | 'down' | 'left' | 'right' | null = null;
  private nextRepeatAt = 0;
  private onMove?: () => void;
  private onClick?: () => void;

  constructor(
    container: HTMLElement,
    gamepads: GamepadPoller,
    hooks?: { onMove?: () => void; onClick?: () => void },
  ) {
    this.container = container;
    this.gamepads = gamepads;
    this.onMove = hooks?.onMove;
    this.onClick = hooks?.onClick;
    window.addEventListener('keydown', this.handleKeyDown);
  }

  syncGamepadButtons(): void {
    const pads = this.gamepads.pollAll();
    this.prevConfirm = pads.some((p) => p.confirm);
    this.prevBack = pads.some((p) => p.back);
  }

  setActive(active: boolean): void {
    this.active = active;
    if (active) {
      // Seed current gamepad buttons so holding A across screen transitions doesn't double-click
      this.syncGamepadButtons();
      this.ensureFocus();
    }
  }

  getFocusables(): HTMLElement[] {
    const els = Array.from(this.container.querySelectorAll<HTMLElement>(FOCUS_SELECTOR));
    return els.filter((el) => {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
  }

  ensureFocus(): void {
    const list = this.getFocusables();
    if (list.length === 0) return;
    const cur = document.activeElement as HTMLElement | null;
    if (cur && list.includes(cur)) return;
    const preferred = list.find((el) => el.dataset.autofocus === 'true') ?? list[0];
    preferred.focus({ preventScroll: true });
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (!this.active) return;
    const active = document.activeElement as HTMLElement | null;
    const inputType = active?.tagName === 'INPUT' ? (active as HTMLInputElement).type : '';
    const isTextInput = inputType === 'text' || inputType === 'password' || inputType === 'number';

    if (e.key === 'ArrowDown' && inputType !== 'number') {
      e.preventDefault();
      this.move('down');
    } else if (e.key === 'ArrowUp' && inputType !== 'number') {
      e.preventDefault();
      this.move('up');
    } else if (e.key === 'ArrowLeft' && !isTextInput) {
      if (this.adjustControl(-1)) {
        e.preventDefault();
      } else {
        e.preventDefault();
        this.move('left');
      }
    } else if (e.key === 'ArrowRight' && !isTextInput) {
      if (this.adjustControl(1)) {
        e.preventDefault();
      } else {
        e.preventDefault();
        this.move('right');
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (!e.repeat) this.triggerBack();
    }
  };

  /** Poll connected gamepads every frame while a menu is open. */
  poll(now: number): void {
    if (!this.active) return;
    const pads = this.gamepads.pollAll();
    if (pads.length === 0) {
      this.holdDir = null;
      this.prevConfirm = false;
      this.prevBack = false;
      return;
    }

    let dx = 0;
    let dy = 0;
    let confirm = false;
    let back = false;
    for (const p of pads) {
      const px = Math.abs(p.dpadX) > 0 ? p.dpadX : Math.abs(p.lx) > 0.45 ? Math.sign(p.lx) : 0;
      const py = Math.abs(p.dpadY) > 0 ? p.dpadY : Math.abs(p.ly) > 0.45 ? Math.sign(p.ly) : 0;
      if (px !== 0) dx = px;
      if (py !== 0) dy = py;
      if (p.confirm) confirm = true;
      if (p.back) back = true;
    }

    let dir: 'up' | 'down' | 'left' | 'right' | null = null;
    if (dy < 0) dir = 'up';
    else if (dy > 0) dir = 'down';
    else if (dx < 0) dir = 'left';
    else if (dx > 0) dir = 'right';

    if (dir !== this.holdDir) {
      this.holdDir = dir;
      if (dir) {
        this.handleDirection(dir);
        this.nextRepeatAt = now + 320;
      }
    } else if (dir && now >= this.nextRepeatAt) {
      this.handleDirection(dir);
      this.nextRepeatAt = now + 140;
    }

    if (confirm && !this.prevConfirm) this.activateFocused();
    if (back && !this.prevBack) this.triggerBack();

    this.prevConfirm = confirm;
    this.prevBack = back;
  }

  private handleDirection(dir: 'up' | 'down' | 'left' | 'right'): void {
    if (dir === 'left' && this.adjustControl(-1)) return;
    if (dir === 'right' && this.adjustControl(1)) return;
    this.move(dir);
  }

  private adjustControl(delta: -1 | 1): boolean {
    const el = document.activeElement as HTMLElement | null;
    if (!el || !this.container.contains(el)) return false;
    if (el instanceof HTMLInputElement && el.type === 'range') {
      const step = Number(el.step) || 0.05;
      const min = Number(el.min) || 0;
      const max = Number(el.max) || 1;
      const next = Math.max(min, Math.min(max, Number(el.value) + delta * step));
      el.value = String(next);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      this.onMove?.();
      return true;
    }
    if (el instanceof HTMLSelectElement) {
      const idx = (el.selectedIndex + delta + el.options.length) % el.options.length;
      el.selectedIndex = idx;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      this.onMove?.();
      return true;
    }
    return false;
  }

  move(dir: 'up' | 'down' | 'left' | 'right'): void {
    const list = this.getFocusables();
    if (list.length === 0) return;
    const cur = document.activeElement as HTMLElement | null;
    const curIdx = cur ? list.indexOf(cur) : -1;
    if (curIdx === -1) {
      list[0].focus({ preventScroll: true });
      this.onMove?.();
      return;
    }

    const r0 = list[curIdx].getBoundingClientRect();
    const cx0 = r0.left + r0.width * 0.5;
    const cy0 = r0.top + r0.height * 0.5;

    let best: HTMLElement | null = null;
    let bestScore = Infinity;
    for (const el of list) {
      if (el === list[curIdx]) continue;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width * 0.5;
      const cy = r.top + r.height * 0.5;
      const dx = cx - cx0;
      const dy = cy - cy0;
      if (dir === 'up' && dy >= -6) continue;
      if (dir === 'down' && dy <= 6) continue;
      if (dir === 'left' && dx >= -6) continue;
      if (dir === 'right' && dx <= 6) continue;
      const primary = dir === 'up' || dir === 'down' ? Math.abs(dy) : Math.abs(dx);
      const ortho = dir === 'up' || dir === 'down' ? Math.abs(dx) : Math.abs(dy);
      const score = primary + ortho * 2.2;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }

    if (!best) {
      // Wrap around linearly for up/down
      if (dir === 'down' || dir === 'right') best = list[(curIdx + 1) % list.length];
      else best = list[(curIdx - 1 + list.length) % list.length];
    }

    best.focus({ preventScroll: true });
    best.scrollIntoView({ block: 'nearest' });
    this.onMove?.();
  }

  activateFocused(): void {
    this.ensureFocus();
    const el = document.activeElement as HTMLElement | null;
    if (!el || !this.container.contains(el)) return;
    this.onClick?.();
    if (el instanceof HTMLSelectElement) {
      const next = (el.selectedIndex + 1) % el.options.length;
      el.selectedIndex = next;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      el.click();
    }
  }

  triggerBack(): void {
    const backBtn = this.container.querySelector<HTMLElement>('[data-back="true"]');
    if (backBtn) {
      this.onClick?.();
      backBtn.click();
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
  }
}
