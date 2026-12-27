import { COMBO, DROPS, PLAYER, SURVIVAL } from '../config/balance';
import {
  MAX_WEAPON_LEVEL,
  RAILGUN_SLOW,
  UPGRADE_STEP,
  WEAPONS,
  ammoPerCrateFor,
  damageFor,
  maxAmmoFor,
  pelletsFor,
  placeHpFor,
} from '../config/weapons';
import { ZOMBIES } from '../config/zombies';
import { t, type TranslationKey } from '../i18n';
import { WEAPON_ORDER, ZOMBIE_KINDS } from '../sim/types';

export type HelpTab = 'rules' | 'weapons' | 'zombies' | 'controls';

export interface HelpActions {
  onBack: () => void;
}

const ZOMBIE_TRAIT_KEY: Record<(typeof ZOMBIE_KINDS)[number], TranslationKey> = {
  walker: 'help.trait.walker',
  runner: 'help.trait.runner',
  brute: 'help.trait.brute',
  bloater: 'help.trait.bloater',
  spitter: 'help.trait.spitter',
  devil: 'help.trait.devil',
  boss: 'help.trait.boss',
  matriarch: 'help.trait.matriarch',
  overlord: 'help.trait.overlord',
};

function hexColor(c: number): string {
  return `#${c.toString(16).padStart(6, '0')}`;
}

function formatPct(value: number): string {
  const pct = value * 100;
  return Number.isInteger(pct) ? String(pct) : pct.toFixed(1);
}

function renderRulesTab(): string {
  return `
    <div class="help-section">
      <h3>${t('help.section.pickups')}</h3>
      <div class="help-card-list">
        <div class="help-card">
          <div class="help-card-title"><span class="help-dot" style="background:#22c55e"></span>${t('help.rule.ammo.title')}</div>
          <div class="help-card-body">${t('help.rule.ammo.body', { score: 25 })}</div>
        </div>
        <div class="help-card">
          <div class="help-card-title"><span class="help-dot" style="background:#ef4444"></span>${t('help.rule.health.title')}</div>
          <div class="help-card-body">${t('help.rule.health.body', {
            hp: DROPS.healthAmount,
            pct: formatPct(DROPS.health),
            life: DROPS.pickupLife,
          })}</div>
        </div>
        <div class="help-card">
          <div class="help-card-title"><span class="help-dot" style="background:#38bdf8"></span>${t('help.rule.armor.title')}</div>
          <div class="help-card-body">${t('help.rule.armor.body', {
            amount: DROPS.armorAmount,
            max: PLAYER.maxArmor,
            absorb: Math.round(PLAYER.kevlarAbsorb * 100),
          })}</div>
        </div>
        <div class="help-card">
          <div class="help-card-title"><span class="help-dot" style="background:#a855f7"></span>${t('help.rule.thorns.title')}</div>
          <div class="help-card-body">${t('help.rule.thorns.body', {
            amount: DROPS.thornsAmount,
            absorb: Math.round(PLAYER.thornsAbsorb * 100),
            zMult: PLAYER.thornsReflectZombie,
            pMult: PLAYER.thornsReflectPlayer,
            bossEvery: SURVIVAL.bossEvery,
          })}</div>
        </div>
        <div class="help-card">
          <div class="help-card-title"><span class="help-dot" style="background:#34d399"></span>${t('help.rule.revive.title')}</div>
          <div class="help-card-body">${t('help.rule.revive.body', {
            pct: formatPct(DROPS.revive),
          })}</div>
        </div>
      </div>
    </div>

    <div class="help-section">
      <h3>${t('help.section.mechanics')}</h3>
      <div class="help-card-list">
        <div class="help-card">
          <div class="help-card-title">${t('help.rule.combo.title')}</div>
          <div class="help-card-body">${t('help.rule.combo.body', {
            maxDur: COMBO.maxDuration,
            blaze: COMBO.blazeThreshold,
            step: UPGRADE_STEP,
            maxLv: MAX_WEAPON_LEVEL,
          })}</div>
        </div>
        <div class="help-card">
          <div class="help-card-title">${t('help.rule.place.title')}</div>
          <div class="help-card-body">${t('help.rule.place.body', {
            selfPct: 50,
            fullPct: 100,
          })}</div>
        </div>
        <div class="help-card">
          <div class="help-card-title">${t('help.rule.coop.title')}</div>
          <div class="help-card-body">${t('help.rule.coop.body', {
            down: PLAYER.downTime,
            revive: PLAYER.reviveTime,
          })}</div>
        </div>
      </div>
    </div>
  `;
}

function renderWeaponsTab(): string {
  const rows = WEAPON_ORDER.map((id) => {
    const def = WEAPONS[id];
    const unlock = def.unlockCombo === 0 ? t('help.default') : `${def.unlockCombo}x`;
    const isBarricade = def.id === 'barricade';
    const power1 = isBarricade
      ? `${placeHpFor(def, 1)} HP`
      : pelletsFor(def, 1) > 1
        ? `${damageFor(def, 1)}×${pelletsFor(def, 1)}`
        : `${damageFor(def, 1)}`;
    const power4 = isBarricade
      ? `${placeHpFor(def, MAX_WEAPON_LEVEL)} HP`
      : pelletsFor(def, MAX_WEAPON_LEVEL) > 1
        ? `${damageFor(def, MAX_WEAPON_LEVEL)}×${pelletsFor(def, MAX_WEAPON_LEVEL)}`
        : `${damageFor(def, MAX_WEAPON_LEVEL)}`;
    const ammo =
      def.maxAmmo < 0
        ? t('help.infinite')
        : `+${ammoPerCrateFor(def, 1)}/${maxAmmoFor(def, 1)} → +${ammoPerCrateFor(def, MAX_WEAPON_LEVEL)}/${maxAmmoFor(def, MAX_WEAPON_LEVEL)}`;

    return `
      <tr>
        <td><span class="help-dot" style="background:${hexColor(def.color)}"></span>${t(`weapon.${id}` as TranslationKey)}</td>
        <td class="num">${unlock}</td>
        <td class="num">${power1} → ${power4}</td>
        <td class="num">${ammo}</td>
      </tr>
    `;
  }).join('');

  return `
    <p class="help-note">${t('help.weapons.note', { step: UPGRADE_STEP })}</p>
    <p class="help-note">${t('help.weapons.grenade')}</p>
    <p class="help-note">${t('help.weapons.railgun', {
      slowPct: Math.round((1 - RAILGUN_SLOW.speedMult) * 100),
      sec: RAILGUN_SLOW.duration,
    })}</p>
    <div class="help-table-wrap">
      <table class="help-table">
        <thead>
          <tr>
            <th>${t('help.col.weapon')}</th>
            <th class="num">${t('help.col.unlock')}</th>
            <th class="num">${t('help.col.power')}</th>
            <th class="num">${t('help.col.ammo')}</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function renderZombiesTab(): string {
  const rows = ZOMBIE_KINDS.map((kind) => {
    const def = ZOMBIES[kind];
    const dmg = def.ranged
      ? `${def.damage} / ${def.ranged.damage}`
      : def.explode
        ? `${def.explode.damage}`
        : `${def.damage}`;
    const range = def.ranged?.range ?? def.explode?.radius ?? 0;
    const trait = t(ZOMBIE_TRAIT_KEY[kind], { r: range });

    return `
      <tr>
        <td><span class="help-dot" style="background:${hexColor(def.bodyColor)}"></span>${t(`zombie.${kind}` as TranslationKey)}</td>
        <td class="num">${def.hp}</td>
        <td class="num">${def.speed.toFixed(2)}</td>
        <td class="num">${dmg}</td>
        <td>${trait}</td>
      </tr>
    `;
  }).join('');

  return `
    <p class="help-note">${t('help.zombies.note', { bossEvery: SURVIVAL.bossEvery })}</p>
    <div class="help-table-wrap">
      <table class="help-table">
        <thead>
          <tr>
            <th>${t('help.col.zombie')}</th>
            <th class="num">${t('help.col.hp')}</th>
            <th class="num">${t('help.col.speed')}</th>
            <th class="num">${t('help.col.dmg')}</th>
            <th>${t('help.col.trait')}</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function renderControlsTab(): string {
  return `
    <div class="help-card-list">
      <div class="help-card"><div class="help-card-body">${t('controls.kbm')}</div></div>
      <div class="help-card"><div class="help-card-body">${t('controls.splitL')}</div></div>
      <div class="help-card"><div class="help-card-body">${t('controls.splitR')}</div></div>
      <div class="help-card"><div class="help-card-body">${t('controls.gamepad')}</div></div>
      <div class="help-card"><div class="help-card-body">${t('controls.touch')}</div></div>
    </div>
  `;
}

export function renderHelp(root: HTMLElement, actions: HelpActions, initialTab: HelpTab = 'rules'): void {
  let activeTab: HelpTab = initialTab;

  const paint = (): void => {
    const body =
      activeTab === 'rules'
        ? renderRulesTab()
        : activeTab === 'weapons'
          ? renderWeaponsTab()
          : activeTab === 'zombies'
            ? renderZombiesTab()
            : renderControlsTab();

    root.innerHTML = `
      <div class="panel wide help-panel">
        <div class="help-header">
          <h2>${t('help.title')}</h2>
          <button class="small" data-btn="back" data-back="true" data-autofocus="true">${t('menu.back')}</button>
        </div>
        <div class="help-tabs" role="tablist">
          <button class="small help-tab ${activeTab === 'rules' ? 'active' : ''}" data-tab="rules" role="tab">${t('help.tab.rules')}</button>
          <button class="small help-tab ${activeTab === 'weapons' ? 'active' : ''}" data-tab="weapons" role="tab">${t('help.tab.weapons')}</button>
          <button class="small help-tab ${activeTab === 'zombies' ? 'active' : ''}" data-tab="zombies" role="tab">${t('help.tab.zombies')}</button>
          <button class="small help-tab ${activeTab === 'controls' ? 'active' : ''}" data-tab="controls" role="tab">${t('help.tab.controls')}</button>
        </div>
        <div class="help-content">${body}</div>
      </div>
    `;

    root.querySelector('[data-btn="back"]')?.addEventListener('click', actions.onBack);
    root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.tab as HelpTab | undefined;
        if (next && next !== activeTab) {
          activeTab = next;
          paint();
        }
      });
    });
  };

  paint();
}
