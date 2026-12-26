import { COMBO } from '../../config/balance';
import { MAX_WEAPON_LEVEL, UPGRADE_STEP, WEAPONS, ammoPerCrateFor, maxAmmoFor } from '../../config/weapons';
import { WEAPON_ORDER, type Player } from '../types';
import type { World } from '../World';
import { hasWeapon } from './playerSystem';

export function registerKill(world: World, p: Player, baseScore: number): void {
  p.kills++;
  p.combo++;
  if (p.combo > p.bestCombo) p.bestCombo = p.combo;
  p.comboTimer = COMBO.window;
  p.score += baseScore * Math.max(1, p.combo);

  if (world.settings.mode !== 'survival') return;

  for (let i = 0; i < WEAPON_ORDER.length; i++) {
    const w = WEAPON_ORDER[i];
    const def = WEAPONS[w];
    if (!hasWeapon(p, i)) {
      if (p.combo >= def.unlockCombo) {
        p.unlocked |= 1 << i;
        p.ammo[i] = def.startAmmo;
        if (def.kind === 'place' && !p.placeItem) p.placeItem = w;
        world.emit({ t: 'unlock', pid: p.id, w });
      }
    } else if (p.levels[i] < MAX_WEAPON_LEVEL) {
      const nextLvl = p.levels[i] + 1;
      const threshold = def.unlockCombo + UPGRADE_STEP * (nextLvl - 1);
      if (p.combo >= threshold) {
        p.levels[i] = nextLvl;
        if (def.maxAmmo > 0) {
          p.ammo[i] = Math.min(maxAmmoFor(def, nextLvl), p.ammo[i] + ammoPerCrateFor(def, nextLvl));
        }
        world.emit({ t: 'upgrade', pid: p.id, w, lvl: nextLvl });
      }
    }
  }
}

export function updateCombo(_world: World, p: Player, dt: number): void {
  if (p.combo <= 0) return;
  p.comboTimer -= dt;
  while (p.comboTimer <= 0 && p.combo > 0) {
    p.combo--;
    p.comboTimer += COMBO.decayStep;
  }
  if (p.combo === 0) p.comboTimer = 0;
}
