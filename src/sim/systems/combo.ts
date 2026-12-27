import { comboDuration, sharedComboDecayRate } from '../../config/balance';
import { perkStacks } from '../../config/perks';
import { MAX_WEAPON_LEVEL, UPGRADE_STEP, WEAPONS, ammoPerCrateFor, maxAmmoFor } from '../../config/weapons';
import { WEAPON_ORDER, type Player } from '../types';
import type { World } from '../World';
import { hasWeapon } from './playerSystem';

function applyWeaponUnlocks(
  p: Player,
  comboValue: number,
  emitUnlock: (wIdx: number, w: (typeof WEAPON_ORDER)[number]) => void,
  emitUpgrade: (wIdx: number, w: (typeof WEAPON_ORDER)[number], lvl: number) => void,
): void {
  for (let i = 0; i < WEAPON_ORDER.length; i++) {
    const w = WEAPON_ORDER[i];
    const def = WEAPONS[w];
    if (!hasWeapon(p, i)) {
      if (comboValue >= def.unlockCombo) {
        p.unlocked |= 1 << i;
        p.ammo[i] = def.startAmmo;
        if (def.kind === 'place' && !p.placeItem) p.placeItem = w;
        emitUnlock(i, w);
      }
    } else if (p.levels[i] < MAX_WEAPON_LEVEL) {
      const nextLvl = p.levels[i] + 1;
      const threshold = def.unlockCombo + UPGRADE_STEP * (nextLvl - 1);
      if (comboValue >= threshold) {
        p.levels[i] = nextLvl;
        if (def.maxAmmo > 0) {
          p.ammo[i] = Math.min(maxAmmoFor(def, nextLvl), p.ammo[i] + ammoPerCrateFor(def, nextLvl));
        }
        emitUpgrade(i, w, nextLvl);
      }
    }
  }
}

export function registerKill(world: World, p: Player, baseScore: number): void {
  p.kills++;
  const isSurvival = world.settings.mode === 'survival';
  const shareCombo = isSurvival && world.settings.shareCombo;
  const shareUnlock = isSurvival && world.settings.shareUnlock;

  if (shareCombo) {
    let cur = 0;
    for (const q of world.players) if (q.combo > cur) cur = q.combo;
    const next = cur + 1;
    let maxBl = 0;
    for (const q of world.players) maxBl = Math.max(maxBl, perkStacks(q.perks, 'bloodlust'));
    const dur = comboDuration(next) * (1 + 0.35 * maxBl);
    for (const q of world.players) {
      q.combo = next;
      if (next > q.bestCombo) q.bestCombo = next;
      q.comboTimer = dur;
    }
    p.score += baseScore * Math.max(1, next);
  } else {
    p.combo++;
    if (p.combo > p.bestCombo) p.bestCombo = p.combo;
    p.comboTimer = comboDuration(p.combo) * (1 + 0.35 * perkStacks(p.perks, 'bloodlust'));
    p.score += baseScore * Math.max(1, p.combo);
  }

  if (!isSurvival) return;

  const scav = perkStacks(p.perks, 'scavenger');
  if (scav > 0) {
    const every = Math.max(6, 18 - 3 * scav);
    if (p.kills % every === 0) {
      const wIdx = WEAPON_ORDER.indexOf(p.weapon);
      const def = WEAPONS[p.weapon];
      if (wIdx >= 0 && def.maxAmmo > 0) {
        const cap = maxAmmoFor(def, p.levels[wIdx]);
        const add = Math.max(1, Math.ceil(ammoPerCrateFor(def, p.levels[wIdx]) * 0.25));
        p.ammo[wIdx] = Math.min(cap, p.ammo[wIdx] + add);
      }
    }
  }

  if (shareUnlock) {
    const comboValue = p.combo;
    const unlockedEmitted = new Set<number>();
    const upgradedEmitted = new Set<string>();
    for (const q of world.players) {
      applyWeaponUnlocks(
        q,
        comboValue,
        (wIdx, w) => {
          if (!unlockedEmitted.has(wIdx)) {
            unlockedEmitted.add(wIdx);
            world.emit({ t: 'unlock', pid: p.id, w });
          }
        },
        (wIdx, w, lvl) => {
          const key = `${wIdx}:${lvl}`;
          if (!upgradedEmitted.has(key)) {
            upgradedEmitted.add(key);
            world.emit({ t: 'upgrade', pid: p.id, w, lvl });
          }
        },
      );
    }
  } else {
    applyWeaponUnlocks(
      p,
      p.combo,
      (_wIdx, w) => world.emit({ t: 'unlock', pid: p.id, w }),
      (_wIdx, w, lvl) => world.emit({ t: 'upgrade', pid: p.id, w, lvl }),
    );
  }
}

export function updateCombo(_world: World, p: Player, dt: number): void {
  if (p.combo <= 0) return;
  p.comboTimer -= dt;
  while (p.comboTimer <= 0 && p.combo > 0) {
    p.combo--;
    if (p.combo > 0) {
      p.comboTimer += comboDuration(p.combo);
    } else {
      p.comboTimer = 0;
    }
  }
}

export function updateSharedCombo(world: World, dt: number): void {
  if (world.players.length === 0) return;
  let combo = 0;
  let timer = 0;
  for (const q of world.players) {
    if (q.combo > combo || (q.combo === combo && q.comboTimer > timer)) {
      combo = q.combo;
      timer = q.comboTimer;
    }
  }
  if (combo > 0) {
    timer -= dt * sharedComboDecayRate(world.players.length);
    while (timer <= 0 && combo > 0) {
      combo--;
      if (combo > 0) {
        timer += comboDuration(combo);
      } else {
        timer = 0;
      }
    }
  }
  for (const q of world.players) {
    q.combo = combo;
    q.comboTimer = timer;
  }
}
