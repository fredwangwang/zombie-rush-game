import { emptyInput, type PlayerInput } from '../sim/types';

/**
 * Shared-keyboard 2-player layout:
 * - Left:  WASD move, ShiftLeft strafe/lock, Space fire, E place, Q/R weapon prev/next
 * - Right: Arrows move, ControlRight/ShiftRight strafe/lock, Enter/Numpad0 fire,
 *          Numpad1/Period place, Numpad2/BracketLeft prev, Numpad3/BracketRight next
 */
export class KeyboardSplitState {
  private prevKeys = new Set<string>();

  sample(side: 'left' | 'right', held: ReadonlySet<string>): PlayerInput {
    const inp = emptyInput();
    const pressed = (code: string) => held.has(code) && !this.prevKeys.has(code);

    if (side === 'left') {
      inp.moveX = (held.has('KeyD') ? 1 : 0) - (held.has('KeyA') ? 1 : 0);
      inp.moveY = (held.has('KeyS') ? 1 : 0) - (held.has('KeyW') ? 1 : 0);
      inp.strafe = held.has('ShiftLeft');
      inp.fire = held.has('Space');
      inp.place = pressed('KeyE');
      inp.weaponPrev = pressed('KeyQ');
      inp.weaponNext = pressed('KeyR');
    } else {
      inp.moveX = (held.has('ArrowRight') ? 1 : 0) - (held.has('ArrowLeft') ? 1 : 0);
      inp.moveY = (held.has('ArrowDown') ? 1 : 0) - (held.has('ArrowUp') ? 1 : 0);
      inp.strafe = held.has('ControlRight') || held.has('ShiftRight');
      inp.fire = held.has('Enter') || held.has('Numpad0');
      inp.place = pressed('Numpad1') || pressed('Period');
      inp.weaponPrev = pressed('Numpad2') || pressed('BracketLeft');
      inp.weaponNext = pressed('Numpad3') || pressed('BracketRight');
    }
    return inp;
  }

  endTick(held: ReadonlySet<string>): void {
    this.prevKeys.clear();
    for (const k of held) this.prevKeys.add(k);
  }
}
