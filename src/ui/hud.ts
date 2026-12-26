import { COMBO, SURVIVAL } from '../config/balance';
import { appearanceHexColor } from '../config/appearance';
import { t, type TranslationKey } from '../i18n';
import { WEAPON_ORDER, type Player, type SimEvent, type ViewState } from '../sim/types';

export class HudView {
  private root: HTMLElement;
  private topTitle: HTMLSpanElement;
  private topSub: HTMLSpanElement;
  private ffBadge: HTMLSpanElement;
  private testPanelBtn: HTMLButtonElement;
  private comboEl: HTMLDivElement;
  private bannerEl: HTMLDivElement;
  private splitDividersEl: HTMLDivElement;
  private corners: HTMLDivElement[] = [];
  private bannerTimer = 0;

  constructor(root: HTMLElement, onOpenTestPanel?: () => void) {
    this.root = root;
    this.root.innerHTML = '';

    this.splitDividersEl = document.createElement('div');
    this.splitDividersEl.className = 'split-dividers';
    this.splitDividersEl.innerHTML = '<div class="split-v"></div><div class="split-h"></div>';
    this.root.appendChild(this.splitDividersEl);

    const top = document.createElement('div');
    top.className = 'hud-top';
    const bar = document.createElement('div');
    bar.className = 'hud-wave-bar';
    this.topTitle = document.createElement('span');
    this.topTitle.className = 'hud-wave-title';
    this.topSub = document.createElement('span');
    this.topSub.className = 'hud-wave-sub';
    this.ffBadge = document.createElement('span');
    this.ffBadge.className = 'badge red';
    this.ffBadge.style.display = 'none';
    this.testPanelBtn = document.createElement('button');
    this.testPanelBtn.className = 'hud-test-btn';
    this.testPanelBtn.style.display = 'none';
    this.testPanelBtn.addEventListener('click', () => onOpenTestPanel?.());
    bar.append(this.topTitle, this.topSub, this.ffBadge, this.testPanelBtn);

    this.comboEl = document.createElement('div');
    this.comboEl.className = 'hud-combo';
    top.append(bar, this.comboEl);
    this.root.appendChild(top);

    this.bannerEl = document.createElement('div');
    this.bannerEl.className = 'hud-banner';
    this.root.appendChild(this.bannerEl);

    for (let i = 0; i < 4; i++) {
      const c = document.createElement('div');
      c.className = `hud-corner c${i}`;
      c.style.display = 'none';
      this.root.appendChild(c);
      this.corners.push(c);
    }
    this.setVisible(false);
  }

  setVisible(visible: boolean): void {
    this.root.style.display = visible ? 'block' : 'none';
    if (!visible) {
      this.bannerTimer = 0;
      this.bannerEl.classList.remove('show');
    }
  }

  setTouchActive(active: boolean): void {
    this.root.classList.toggle('touch-active', active);
  }

  showBanner(text: string, duration = 2.4): void {
    this.bannerEl.textContent = text;
    this.bannerEl.classList.add('show');
    this.bannerTimer = duration;
  }

  consumeEvents(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.t === 'unlock') {
        this.showBanner(t('hud.unlock', { w: t(`weapon.${e.w}` as TranslationKey) }), 2.6);
      } else if (e.t === 'upgrade') {
        this.showBanner(t('hud.upgrade', { w: t(`weapon.${e.w}` as TranslationKey), lvl: e.lvl }), 2.2);
      } else if (e.t === 'wave') {
        this.showBanner(e.boss ? t('hud.bossIncoming') : t('hud.wave', { n: e.n }), e.boss ? 3.2 : 2.0);
      } else if (e.t === 'waveClear') {
        this.showBanner(t('hud.waveClear', { n: e.n }), 2.2);
      } else if (e.t === 'pickup' && (e.kind === 'armor' || e.kind === 'thorns')) {
        this.showBanner(t(e.kind === 'thorns' ? 'hud.pickupThorns' : 'hud.pickupArmor'), 1.6);
      } else if (e.t === 'pickup' && e.kind === 'revive') {
        this.showBanner(t('hud.pickupRevive'), 2.4);
      }
    }
  }

  update(state: ViewState, dt: number, localIds: readonly number[] = []): void {
    const splitCount = Math.max(1, Math.min(4, localIds.length));
    this.root.classList.toggle('split-2', splitCount === 2);
    this.root.classList.toggle('split-3', splitCount === 3);
    this.root.classList.toggle('split-4', splitCount === 4);

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerEl.classList.remove('show');
    }

    // Top bar
    if (state.mode.kind === 'survival') {
      const m = state.mode;
      const isBoss = m.wave > 0 && m.wave % SURVIVAL.bossEvery === 0;
      this.topTitle.className = `hud-wave-title${isBoss ? ' boss' : ''}`;
      this.topTitle.textContent = m.wave === 0 ? t('mode.survival') : t(isBoss ? 'hud.bossWave' : 'hud.wave', { n: m.wave });
      if (m.phase === 'rest') {
        this.topSub.textContent = t('hud.rest', { s: Math.ceil(m.restTimer) });
      } else {
        this.topSub.textContent = t('hud.remaining', { n: m.toSpawn + state.zombies.length });
      }
      this.ffBadge.className = 'badge red';
      this.ffBadge.style.display = state.settings.friendlyFire ? 'inline-block' : 'none';
      this.ffBadge.textContent = t('hud.friendlyFireOn');
      this.testPanelBtn.style.display = 'none';
    } else if (state.mode.kind === 'deathmatch') {
      const m = state.mode;
      const mins = Math.floor(m.timeLeft / 60);
      const secs = Math.floor(m.timeLeft % 60);
      this.topTitle.className = 'hud-wave-title';
      this.topTitle.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      this.topSub.textContent = t('hud.dmGoal', { n: m.killLimit });
      this.ffBadge.style.display = 'none';
      this.testPanelBtn.style.display = 'none';
    } else {
      const m = state.mode;
      this.topTitle.className = 'hud-wave-title test';
      this.topTitle.textContent = t('mode.test');
      this.topSub.textContent = t('hud.testStats', { alive: state.zombies.length, kills: m.totalKills });
      this.ffBadge.className = 'badge gold';
      this.ffBadge.style.display = m.invincible ? 'inline-block' : 'none';
      this.ffBadge.textContent = t('hud.invincible');
      this.testPanelBtn.style.display = 'inline-block';
      this.testPanelBtn.textContent = t('test.openPanel');
    }

    const isMulti = state.players.length > 1 || splitCount > 1;
    const isSharedCombo = state.settings.mode === 'survival' && state.settings.shareCombo && isMulti;
    const showCenterCombo = !isMulti || isSharedCombo;
    const showPersonalCombo = isMulti && !isSharedCombo;

    if (showCenterCombo) {
      let bestCombo = 0;
      let bestTimer = 0;
      for (const p of state.players) {
        if (p.combo > bestCombo || (p.combo === bestCombo && p.comboTimer > bestTimer)) {
          bestCombo = p.combo;
          bestTimer = p.comboTimer;
        }
      }
      if (bestCombo >= 2) {
        const pct = Math.max(0, Math.min(100, (bestTimer / COMBO.window) * 100));
        const label = t(isSharedCombo ? 'hud.sharedCombo' : 'hud.combo', { n: bestCombo });
        this.comboEl.style.display = 'flex';
        this.comboEl.innerHTML = `<span>${label}</span><div class="hud-combo-bar"><div class="hud-combo-fill" style="width:${pct.toFixed(0)}%"></div></div>`;
      } else {
        this.comboEl.style.display = 'none';
        this.comboEl.innerHTML = '';
      }
    } else {
      this.comboEl.style.display = 'none';
      this.comboEl.innerHTML = '';
    }

    // Per-player corners: in split-screen, align each local player's HUD card to their viewport corner
    const orderedPlayers: (Player | undefined)[] = [];
    if (splitCount > 1) {
      for (const id of localIds) {
        const found = state.players.find((p) => p.id === id);
        if (found) orderedPlayers.push(found);
      }
      for (const p of state.players) {
        if (!orderedPlayers.includes(p)) orderedPlayers.push(p);
      }
    } else {
      for (const p of state.players) orderedPlayers.push(p);
    }

    for (let i = 0; i < 4; i++) {
      const el = this.corners[i];
      const p = orderedPlayers[i];
      if (!p) {
        el.style.display = 'none';
        continue;
      }
      el.style.display = 'block';
      this.renderPlayerCorner(el, p, state.mode.kind === 'deathmatch' || state.mode.kind === 'test', showPersonalCombo);
    }
  }

  private renderPlayerCorner(el: HTMLDivElement, p: Player, isDm: boolean, showPersonalCombo: boolean): void {
    const col = appearanceHexColor(p.appearance, p.slot);
    el.style.borderLeftColor = col;

    const hpPct = Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100));
    const hpClass = p.downed ? 'down' : hpPct <= 30 ? 'low' : '';
    const armorPct = p.armor > 0 ? Math.max(0, Math.min(100, (p.armor / Math.max(1, p.maxArmor)) * 100)) : 0;
    const isThorns = p.armorKind === 'thorns';
    const armorHtml =
      p.armor > 0
        ? `<div class="armor-row">
            <div class="armor-track"><div class="armor-fill ${isThorns ? 'thorns' : ''}" style="width:${armorPct.toFixed(0)}%"></div></div>
            <span class="armor-tag ${isThorns ? 'thorns' : ''}">${t(isThorns ? 'hud.thorns' : 'hud.armor')} ${Math.ceil(p.armor)}</span>
          </div>`
        : '';
    const wIdx = WEAPON_ORDER.indexOf(p.weapon);
    const ammo = p.ammo[wIdx];
    const ammoTxt = ammo < 0 ? '∞' : String(ammo);
    const lvl = p.levels[wIdx] ?? 1;
    const lvlTxt = lvl > 1 ? ` Lv.${lvl}` : '';

    let statusLine = '';
    if (p.downed) {
      statusLine =
        p.reviveProgress > 0.01
          ? `<div style="color:#4ade80;font-weight:700">${t('hud.reviving', { pct: Math.round(p.reviveProgress * 100) })}</div>`
          : `<div style="color:#fde047;font-weight:700">${t('hud.downed', { s: Math.ceil(p.downTimer) })}</div>`;
    } else if (!p.alive) {
      statusLine = isDm
        ? `<div style="color:#fca5a5;font-weight:700">${t('hud.respawn', { s: Math.ceil(p.respawnTimer) })}</div>`
        : `<div style="color:#fca5a5;font-weight:700">${t('hud.dead')}</div>`;
    }

    const chargeHtml =
      p.charge > 0.01
        ? `<div class="charge-track"><div class="charge-fill" style="width:${(p.charge * 100).toFixed(0)}%"></div></div>`
        : '';

    const strip = WEAPON_ORDER.map((w, idx) => {
      const unlocked = (p.unlocked & (1 << idx)) !== 0;
      const active = p.weapon === w;
      const empty = unlocked && p.ammo[idx] === 0;
      const cls = active ? 'active' : empty ? 'empty' : unlocked ? 'unlocked' : '';
      const label = idx === 9 ? '0' : String(idx + 1);
      return `<div class="w-slot ${cls}">${label}</div>`;
    }).join('');

    const rightStat = isDm ? t('hud.kills', { n: p.kills }) : t('hud.score', { n: p.score });
    const comboChipHtml =
      showPersonalCombo && p.combo >= 2
        ? (() => {
            const pct = Math.max(0, Math.min(100, (p.comboTimer / COMBO.window) * 100));
            return `<span class="combo-chip"><span>${p.combo}x</span><span class="combo-chip-bar"><span class="combo-chip-fill" style="width:${pct.toFixed(0)}%"></span></span></span>`;
          })()
        : '';

    el.innerHTML = `
      <div class="row-between">
        <strong style="color:${col}">${p.name}</strong>
        <div class="row" style="gap:6px;flex-wrap:nowrap">
          ${comboChipHtml}
          <span style="font-weight:700;white-space:nowrap">${rightStat}</span>
        </div>
      </div>
      <div class="hp-track"><div class="hp-fill ${hpClass}" style="width:${hpPct.toFixed(0)}%"></div></div>
      ${armorHtml}
      ${chargeHtml}
      ${statusLine}
      <div class="row-between">
        <span>${t(`weapon.${p.weapon}` as TranslationKey)}<span style="color:#facc15">${lvlTxt}</span></span>
        <strong style="font-family:monospace;font-size:14px">${ammoTxt}</strong>
      </div>
      <div class="weapon-strip">${strip}</div>
    `;
  }
}
