import { COMBO, SURVIVAL, comboDuration } from '../config/balance';
import { CATEGORY_COLORS, PERKS, PERK_CATEGORIES, PERK_HOST_FORCE_DELAY, PERK_ORDER, SYNERGY_THRESHOLD, categoryStacks, hasSynergy, perkStacks, type PerkId } from '../config/perks';
import { appearanceHexColor } from '../config/appearance';
import { t, type TranslationKey } from '../i18n';
import { WEAPON_ORDER, type Player, type SimEvent, type ViewState } from '../sim/types';

export function formatCompactScore(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 100000) return `${Math.trunc(n / 1000)}k`;
  if (abs >= 1000) {
    const tenths = Math.trunc(n / 100) / 10;
    return Number.isInteger(tenths) ? `${tenths}k` : `${tenths.toFixed(1)}k`;
  }
  return String(Math.trunc(n));
}

export function orderHudPlayers(
  players: readonly Player[],
  localIds: readonly number[],
  prioritizeLocal: boolean,
): Player[] {
  const ordered: Player[] = [];
  if (prioritizeLocal && localIds.length > 0) {
    for (const id of localIds) {
      const found = players.find((p) => p.id === id);
      if (found && !ordered.includes(found)) ordered.push(found);
    }
    for (const p of players) {
      if (!ordered.includes(p)) ordered.push(p);
    }
    return ordered;
  }
  for (const p of players) ordered.push(p);
  return ordered;
}

export type ComboRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic' | 'blazing';

export interface ComboRarityStyle {
  tier: ComboRarity;
  fillStart: string;
  fillEnd: string;
  border: string;
  glow: string;
  blazing: boolean;
}

export function comboRarityFor(combo: number): ComboRarityStyle {
  if (combo >= COMBO.blazeThreshold) {
    return {
      tier: 'blazing',
      fillStart: '#dbeafe',
      fillEnd: '#ffffff',
      border: '#ffffff',
      glow: 'rgba(255, 255, 255, 0.95)',
      blazing: true,
    };
  }
  if (combo >= 40) {
    return {
      tier: 'mythic',
      fillStart: '#e11d48',
      fillEnd: '#fda4af',
      border: '#fb7185',
      glow: 'rgba(244, 63, 94, 0.82)',
      blazing: false,
    };
  }
  if (combo >= 30) {
    return {
      tier: 'legendary',
      fillStart: '#ea580c',
      fillEnd: '#fde047',
      border: '#fbbf24',
      glow: 'rgba(245, 158, 11, 0.82)',
      blazing: false,
    };
  }
  if (combo >= 20) {
    return {
      tier: 'epic',
      fillStart: '#9333ea',
      fillEnd: '#e879f9',
      border: '#c084fc',
      glow: 'rgba(168, 85, 247, 0.8)',
      blazing: false,
    };
  }
  if (combo >= 10) {
    return {
      tier: 'rare',
      fillStart: '#0284c7',
      fillEnd: '#7dd3fc',
      border: '#38bdf8',
      glow: 'rgba(14, 165, 233, 0.78)',
      blazing: false,
    };
  }
  if (combo >= 5) {
    return {
      tier: 'uncommon',
      fillStart: '#16a34a',
      fillEnd: '#86efac',
      border: '#4ade80',
      glow: 'rgba(34, 197, 94, 0.72)',
      blazing: false,
    };
  }
  return {
    tier: 'common',
    fillStart: '#94a3b8',
    fillEnd: '#f1f5f9',
    border: '#cbd5e1',
    glow: 'rgba(203, 213, 225, 0.55)',
    blazing: false,
  };
}

interface ComboBadgeView {
  root: HTMLDivElement;
  hollowNum: Text;
  fillNum: Text;
  lastCombo: number;
  baseClass: string;
}

function createComboLayer(className: string, ariaHidden: boolean): { el: HTMLSpanElement; numNode: Text } {
  const el = document.createElement('span');
  el.className = `combo-layer ${className}`;
  if (ariaHidden) el.setAttribute('aria-hidden', 'true');
  const numNode = document.createTextNode('');
  const xEl = document.createElement('span');
  xEl.className = 'combo-x';
  xEl.textContent = 'x';
  el.append(numNode, xEl);
  return { el, numNode };
}

function createComboBadge(baseClass: string): ComboBadgeView {
  const root = document.createElement('div');
  root.className = `combo-art ${baseClass}`;
  root.style.display = 'none';

  const flames = document.createElement('span');
  flames.className = 'combo-flames';
  flames.setAttribute('aria-hidden', 'true');
  for (let i = 1; i <= 5; i++) {
    const f = document.createElement('span');
    f.className = `flame f${i}`;
    flames.appendChild(f);
  }

  const hollow = createComboLayer('combo-hollow', true);
  const fill = createComboLayer('combo-fill-text', false);

  root.append(flames, hollow.el, fill.el);
  return { root, hollowNum: hollow.numNode, fillNum: fill.numNode, lastCombo: -1, baseClass };
}

function updateComboBadge(badge: ComboBadgeView, combo: number, timer: number, visible: boolean): void {
  if (!visible || combo < 2) {
    if (badge.root.style.display !== 'none') badge.root.style.display = 'none';
    return;
  }
  const dur = comboDuration(combo);
  const pct = dur > 0 ? Math.max(0, Math.min(100, (timer / dur) * 100)) : 0;
  const style = comboRarityFor(combo);
  const nextClass = `combo-art ${badge.baseClass} tier-${style.tier}${style.blazing ? ' blazing' : ''}`;
  if (badge.root.className !== nextClass) badge.root.className = nextClass;
  if (badge.root.style.display !== 'inline-grid') badge.root.style.display = 'inline-grid';

  badge.root.style.setProperty('--c-start', style.fillStart);
  badge.root.style.setProperty('--c-end', style.fillEnd);
  badge.root.style.setProperty('--c-stroke', style.border);
  badge.root.style.setProperty('--c-glow', style.glow);
  badge.root.style.setProperty('--pct', `${pct.toFixed(2)}%`);

  if (badge.lastCombo !== combo) {
    const text = String(combo);
    badge.hollowNum.nodeValue = text;
    badge.fillNum.nodeValue = text;
    badge.lastCombo = combo;
  }
}

interface CornerView {
  root: HTMLDivElement;
  nameEl: HTMLElement;
  comboBadge: ComboBadgeView;
  statEl: HTMLSpanElement;
  hpFillEl: HTMLDivElement;
  armorRowEl: HTMLDivElement;
  armorFillEl: HTMLDivElement;
  armorTagEl: HTMLSpanElement;
  chargeTrackEl: HTMLDivElement;
  chargeFillEl: HTMLDivElement;
  statusEl: HTMLDivElement;
  autoEl: HTMLSpanElement;
  statusTextEl: HTMLSpanElement;
  weaponNameEl: HTMLSpanElement;
  weaponLvlEl: HTMLSpanElement;
  ammoEl: HTMLElement;
  slots: HTMLDivElement[];
  perkBarEl: HTMLDivElement;
  perkCompactEl: HTMLDivElement;
  perkSynWrapEl: HTMLSpanElement;
  perkToggleBtn: HTMLButtonElement;
  lastPerkHtml: string;
  lastPerkCompactSig: string;
  lastPerkCount: number;
  lastSynCount: number;
  lastColor: string;
  lastHpWidth: string;
  lastArmorWidth: string;
  lastArmorTag: string;
  lastChargeWidth: string;
  lastStatusColor: string;
  lastStatClass: string;
  lastRootClass: string;
  baseRootClass: string;
}

function createCornerView(idx: number): CornerView {
  const baseRootClass = `hud-corner c${idx}`;
  const root = document.createElement('div');
  root.className = baseRootClass;
  root.style.display = 'none';

  const header = document.createElement('div');
  header.className = 'hud-corner-head';
  const nameEl = document.createElement('strong');
  nameEl.className = 'hud-player-name';
  const rightWrap = document.createElement('div');
  rightWrap.className = 'hud-corner-meta';
  const comboBadge = createComboBadge('combo-chip');
  const statEl = document.createElement('span');
  statEl.className = 'hud-stat';
  rightWrap.append(comboBadge.root, statEl);
  header.append(nameEl, rightWrap);

  const hpTrack = document.createElement('div');
  hpTrack.className = 'hp-track';
  const hpFillEl = document.createElement('div');
  hpFillEl.className = 'hp-fill';
  hpTrack.appendChild(hpFillEl);

  const armorRowEl = document.createElement('div');
  armorRowEl.className = 'armor-row';
  armorRowEl.style.display = 'none';
  const armorTrack = document.createElement('div');
  armorTrack.className = 'armor-track';
  const armorFillEl = document.createElement('div');
  armorFillEl.className = 'armor-fill';
  armorTrack.appendChild(armorFillEl);
  const armorTagEl = document.createElement('span');
  armorTagEl.className = 'armor-tag';
  armorRowEl.append(armorTrack, armorTagEl);

  const chargeTrackEl = document.createElement('div');
  chargeTrackEl.className = 'charge-track';
  chargeTrackEl.style.display = 'none';
  const chargeFillEl = document.createElement('div');
  chargeFillEl.className = 'charge-fill';
  chargeTrackEl.appendChild(chargeFillEl);

  const statusEl = document.createElement('div');
  statusEl.className = 'hud-status';
  statusEl.style.display = 'none';
  const autoEl = document.createElement('span');
  autoEl.className = 'hud-auto';
  autoEl.hidden = true;
  const statusTextEl = document.createElement('span');
  statusTextEl.className = 'hud-status-text';
  statusTextEl.hidden = true;
  statusEl.append(autoEl, statusTextEl);

  const weaponRow = document.createElement('div');
  weaponRow.className = 'hud-weapon-row';
  const weaponWrap = document.createElement('span');
  weaponWrap.className = 'hud-weapon-label';
  const weaponNameEl = document.createElement('span');
  const weaponLvlEl = document.createElement('span');
  weaponLvlEl.className = 'hud-weapon-lvl';
  weaponWrap.append(weaponNameEl, weaponLvlEl);
  const ammoEl = document.createElement('strong');
  ammoEl.className = 'hud-ammo';
  weaponRow.append(weaponWrap, ammoEl);

  const strip = document.createElement('div');
  strip.className = 'weapon-strip';
  const slots: HTMLDivElement[] = [];
  for (let i = 0; i < WEAPON_ORDER.length; i++) {
    const slot = document.createElement('div');
    slot.className = 'w-slot';
    slot.textContent = i === 9 ? '0' : String(i + 1);
    strip.appendChild(slot);
    slots.push(slot);
  }

  const perkBarEl = document.createElement('div');
  perkBarEl.className = 'hud-perk-bar';

  const perkCompactEl = document.createElement('div');
  perkCompactEl.className = 'hud-perk-compact';
  perkCompactEl.style.display = 'none';
  const perkSynWrapEl = document.createElement('span');
  perkSynWrapEl.className = 'hud-perk-syn-wrap';
  const perkToggleBtn = document.createElement('button');
  perkToggleBtn.type = 'button';
  perkToggleBtn.className = 'hud-perk-toggle';
  perkToggleBtn.setAttribute('aria-expanded', 'false');
  perkCompactEl.append(perkSynWrapEl, perkToggleBtn);

  root.append(header, hpTrack, armorRowEl, chargeTrackEl, statusEl, weaponRow, strip, perkBarEl, perkCompactEl);
  return {
    root,
    nameEl,
    comboBadge,
    statEl,
    hpFillEl,
    armorRowEl,
    armorFillEl,
    armorTagEl,
    chargeTrackEl,
    chargeFillEl,
    statusEl,
    autoEl,
    statusTextEl,
    weaponNameEl,
    weaponLvlEl,
    ammoEl,
    slots,
    perkBarEl,
    perkCompactEl,
    perkSynWrapEl,
    perkToggleBtn,
    lastPerkHtml: '',
    lastPerkCompactSig: '',
    lastPerkCount: 0,
    lastSynCount: 0,
    lastColor: '',
    lastHpWidth: '',
    lastArmorWidth: '',
    lastArmorTag: '',
    lastChargeWidth: '',
    lastStatusColor: '',
    lastStatClass: 'hud-stat',
    lastRootClass: baseRootClass,
    baseRootClass,
  };
}

export interface HudHooks {
  onOpenTestPanel?: () => void;
  onPickPerk?: (playerId: number, perkId: PerkId) => void;
  onForceStartWave?: () => void;
  onContinueAfterVictory?: () => void;
  onVictoryQuit?: () => void;
  onOverlayChange?: (open: boolean) => void;
}

export class HudView {
  private root: HTMLElement;
  private topTitle: HTMLSpanElement;
  private topSub: HTMLSpanElement;
  private ffBadge: HTMLSpanElement;
  private testPanelBtn: HTMLButtonElement;
  private centerCombo: ComboBadgeView;
  private bannerEl: HTMLDivElement;
  private splitDividersEl: HTMLDivElement;
  private corners: CornerView[] = [];
  private bannerTimer = 0;
  private perkOverlayEl: HTMLDivElement;
  private perkPopoverEl: HTMLDivElement;
  private perkPopoverTitleEl: HTMLSpanElement;
  private perkPopoverGridEl: HTMLDivElement;
  private perkPopoverOpen = false;
  private lastPopoverSig = '';
  private touchActive = false;
  private lastPerkSig = '';
  private activePerkTarget: { pid: number; choices: PerkId[] } | null = null;
  private overlayOpen = false;
  private hooks: HudHooks;

  constructor(root: HTMLElement, hooksOrCb?: HudHooks | (() => void)) {
    this.hooks = typeof hooksOrCb === 'function' ? { onOpenTestPanel: hooksOrCb } : (hooksOrCb ?? {});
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
    this.testPanelBtn.addEventListener('click', () => this.hooks.onOpenTestPanel?.());
    bar.append(this.topTitle, this.topSub, this.ffBadge, this.testPanelBtn);

    this.centerCombo = createComboBadge('hud-combo');
    top.append(bar, this.centerCombo.root);
    this.root.appendChild(top);

    this.bannerEl = document.createElement('div');
    this.bannerEl.className = 'hud-banner';
    this.root.appendChild(this.bannerEl);

    const selfCorner = createCornerView(0);
    this.root.appendChild(selfCorner.root);
    this.corners.push(selfCorner);

    this.perkPopoverEl = document.createElement('div');
    this.perkPopoverEl.className = 'hud-perk-popover';
    this.perkPopoverEl.style.display = 'none';
    const popHead = document.createElement('div');
    popHead.className = 'hud-perk-pop-head';
    this.perkPopoverTitleEl = document.createElement('span');
    const popClose = document.createElement('button');
    popClose.type = 'button';
    popClose.className = 'hud-perk-pop-close';
    popClose.setAttribute('aria-label', 'Close');
    popClose.textContent = '✕';
    popHead.append(this.perkPopoverTitleEl, popClose);
    this.perkPopoverGridEl = document.createElement('div');
    this.perkPopoverGridEl.className = 'hud-perk-pop-grid';
    this.perkPopoverEl.append(popHead, this.perkPopoverGridEl);
    selfCorner.root.appendChild(this.perkPopoverEl);

    const stopTouchLeak = (e: Event) => e.stopPropagation();
    selfCorner.perkToggleBtn.addEventListener('pointerdown', stopTouchLeak);
    selfCorner.perkToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setPerkPopoverOpen(!this.perkPopoverOpen);
    });
    this.perkPopoverEl.addEventListener('pointerdown', stopTouchLeak);
    this.perkPopoverEl.addEventListener('click', stopTouchLeak);
    popClose.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setPerkPopoverOpen(false);
    });

    const matesWrap = document.createElement('div');
    matesWrap.className = 'hud-mates-wrap';
    for (let i = 1; i < 4; i++) {
      const corner = createCornerView(i);
      matesWrap.appendChild(corner.root);
      this.corners.push(corner);
    }
    this.root.appendChild(matesWrap);

    this.perkOverlayEl = document.createElement('div');
    this.perkOverlayEl.className = 'perk-overlay';
    this.perkOverlayEl.style.display = 'none';
    this.root.appendChild(this.perkOverlayEl);

    window.addEventListener('keydown', (e) => {
      if (!this.activePerkTarget) return;
      if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') {
        const idx = Number(e.code.slice(5)) - 1;
        const perk = this.activePerkTarget.choices[idx];
        if (perk) {
          e.preventDefault();
          e.stopPropagation();
          this.hooks.onPickPerk?.(this.activePerkTarget.pid, perk);
        }
      }
    });

    this.setVisible(false);
  }

  private setPerkPopoverOpen(open: boolean): void {
    this.perkPopoverOpen = open;
    this.perkPopoverEl.style.display = open ? 'block' : 'none';
    const c0 = this.corners[0];
    if (c0) {
      c0.perkToggleBtn.setAttribute('aria-expanded', String(open));
      c0.lastPerkCompactSig = '';
    }
  }

  isOverlayOpen(): boolean {
    return this.overlayOpen;
  }

  private setOverlayOpen(open: boolean): void {
    if (this.overlayOpen === open) return;
    this.overlayOpen = open;
    this.hooks.onOverlayChange?.(open);
  }

  setVisible(visible: boolean): void {
    this.root.style.display = visible ? 'block' : 'none';
    if (!visible) {
      this.bannerTimer = 0;
      this.bannerEl.classList.remove('show');
      this.perkOverlayEl.style.display = 'none';
      this.setPerkPopoverOpen(false);
      this.activePerkTarget = null;
      this.lastPerkSig = '';
      this.setOverlayOpen(false);
    }
  }

  setTouchActive(active: boolean): void {
    this.touchActive = active;
    this.root.classList.toggle('touch-active', active);
    if (!active) this.setPerkPopoverOpen(false);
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
        if (e.boss) {
          const key: TranslationKey =
            e.n >= 30 ? 'hud.bossIncoming30' : e.n >= 20 ? 'hud.bossIncoming20' : 'hud.bossIncoming';
          this.showBanner(t(key), 3.4);
        } else {
          this.showBanner(t('hud.wave', { n: e.n }), 2.0);
        }
      } else if (e.t === 'waveClear') {
        this.showBanner(t('hud.waveClear', { n: e.n }), 2.2);
      } else if (e.t === 'pickup' && (e.kind === 'armor' || e.kind === 'thorns')) {
        this.showBanner(t(e.kind === 'thorns' ? 'hud.pickupThorns' : 'hud.pickupArmor'), 1.6);
      } else if (e.t === 'pickup' && e.kind === 'revive') {
        this.showBanner(t('hud.pickupRevive'), 2.4);
      }
    }
  }

  update(
    state: ViewState,
    dt: number,
    localIds: readonly number[] = [],
    autoAimIds: ReadonlySet<number> = new Set(),
    canForceStart = false,
  ): void {
    const splitCount = Math.max(1, Math.min(4, localIds.length));
    this.root.classList.toggle('split-2', splitCount === 2);
    this.root.classList.toggle('split-3', splitCount === 3);
    this.root.classList.toggle('split-4', splitCount === 4);

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerEl.classList.remove('show');
    }

    // Top bar
    const compactTop = this.touchActive;
    if (state.mode.kind === 'survival') {
      const m = state.mode;
      const isBoss = m.wave > 0 && m.wave % SURVIVAL.bossEvery === 0;
      this.topTitle.className = `hud-wave-title${isBoss ? ' boss' : ''}`;
      if (m.wave === 0) {
        this.topTitle.textContent = t('mode.survival');
      } else if (isBoss) {
        this.topTitle.textContent = t(compactTop ? 'hud.bossWaveShort' : 'hud.bossWave', { n: m.wave });
      } else {
        this.topTitle.textContent = t('hud.wave', { n: m.wave });
      }
      if (m.phase === 'victory') {
        this.topSub.textContent = t('hud.victoryStatus');
      } else if (m.phase === 'perk_select') {
        this.topSub.textContent = t('hud.perkSelect');
      } else if (m.phase === 'rest') {
        this.topSub.textContent = t(compactTop ? 'hud.restShort' : 'hud.rest', { s: Math.ceil(m.restTimer) });
      } else {
        this.topSub.textContent = t(compactTop ? 'hud.remainingShort' : 'hud.remaining', {
          n: m.toSpawn + state.zombies.length,
        });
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
      updateComboBadge(this.centerCombo, bestCombo, bestTimer, true);
    } else {
      updateComboBadge(this.centerCombo, 0, 0, false);
    }

    // Per-player corners: in split-screen or mobile touch HUD, pin local player(s) first so c0 is always "me".
    const orderedPlayers = orderHudPlayers(state.players, localIds, splitCount > 1 || this.touchActive);

    const isDm = state.mode.kind === 'deathmatch' || state.mode.kind === 'test';
    for (let i = 0; i < 4; i++) {
      const corner = this.corners[i];
      const p = orderedPlayers[i];
      if (!p) {
        if (corner.root.style.display !== 'none') corner.root.style.display = 'none';
        if (i === 0 && this.perkPopoverOpen) this.setPerkPopoverOpen(false);
        continue;
      }
      if (corner.root.style.display !== 'block') corner.root.style.display = 'block';
      const isTouchMate = this.touchActive && i > 0;
      const isTouchSelf = this.touchActive && i === 0;
      this.renderPlayerCorner(
        corner,
        p,
        isDm,
        showPersonalCombo && !isTouchMate,
        autoAimIds.has(p.id),
        isTouchSelf,
        isTouchMate,
      );
    }

    this.updatePerkOverlay(state, localIds, canForceStart);
  }

  private updatePerkOverlay(state: ViewState, localIds: readonly number[], canForceStart: boolean): void {
    if (state.mode.kind === 'survival' && state.mode.phase === 'victory') {
      this.activePerkTarget = null;
      const m = state.mode;
      const sig = `victory|${m.wave}|${m.totalKills}|${canForceStart ? 'H' : 'C'}`;
      if (this.perkOverlayEl.style.display !== 'flex') this.perkOverlayEl.style.display = 'flex';
      this.setOverlayOpen(true);
      if (sig === this.lastPerkSig) return;
      this.lastPerkSig = sig;

      const actionsHtml = canForceStart
        ? `<div class="victory-actions">
             <button type="button" class="primary" data-btn="victory-continue">${t('victory.continue')}</button>
             <button type="button" data-btn="victory-lobby">${t('victory.lobby')}</button>
           </div>`
        : `<div class="muted" style="margin:6px 0 14px">${t('victory.waitingHost')}</div>
           <div class="victory-actions">
             <button type="button" data-btn="victory-lobby">${t('victory.lobby')}</button>
           </div>`;

      this.perkOverlayEl.innerHTML = `
        <div class="panel victory-panel">
          <span class="badge gold">${t('victory.badge')}</span>
          <h2 class="victory-title">${t('victory.title', { n: m.wave })}</h2>
          <div class="victory-sub">${t('victory.subtitle')}</div>
          <div class="victory-stats">${t('victory.kills', { n: m.totalKills })}</div>
          <div class="victory-warn">${t('victory.warning')}</div>
          ${actionsHtml}
        </div>
      `;
      this.perkOverlayEl.querySelector('[data-btn="victory-continue"]')?.addEventListener('click', () => {
        this.hooks.onContinueAfterVictory?.();
      });
      this.perkOverlayEl.querySelector('[data-btn="victory-lobby"]')?.addEventListener('click', () => {
        this.hooks.onVictoryQuit?.();
      });
      return;
    }

    if (state.mode.kind !== 'survival' || state.mode.phase !== 'perk_select') {
      if (this.perkOverlayEl.style.display !== 'none') {
        this.perkOverlayEl.style.display = 'none';
        this.perkOverlayEl.innerHTML = '';
        this.lastPerkSig = '';
      }
      this.activePerkTarget = null;
      this.setOverlayOpen(false);
      return;
    }

    const total = state.players.length;
    const done = state.players.filter((p) => !p.pendingPerks || p.pendingPerks.length === 0).length;
    const localSet = new Set(localIds);
    const pendingLocal = state.players.find(
      (p) => (localSet.size === 0 || localSet.has(p.id)) && p.pendingPerks && p.pendingPerks.length > 0,
    );
    const elapsed = state.mode.perkSelectElapsed;
    const remainForce = Math.max(0, Math.ceil(PERK_HOST_FORCE_DELAY - elapsed));
    const canForceNow = canForceStart && elapsed >= PERK_HOST_FORCE_DELAY;

    this.activePerkTarget = pendingLocal?.pendingPerks
      ? { pid: pendingLocal.id, choices: pendingLocal.pendingPerks }
      : null;

    const sig = `${pendingLocal?.id ?? 0}|${pendingLocal?.pendingPerks?.join(',') ?? ''}|${done}/${total}|${canForceNow ? 'F' : remainForce}`;
    if (this.perkOverlayEl.style.display !== 'flex') this.perkOverlayEl.style.display = 'flex';
    this.setOverlayOpen(true);
    if (sig === this.lastPerkSig) return;
    this.lastPerkSig = sig;

    if (pendingLocal && pendingLocal.pendingPerks) {
      const cardsHtml = pendingLocal.pendingPerks
        .map((id, idx) => {
          const def = PERKS[id];
          const cur = perkStacks(pendingLocal.perks, id);
          const catCur = categoryStacks(pendingLocal.perks, def.category);
          const catNext = catCur + 1;
          const catName = t(`perk.cat.${def.category}` as TranslationKey);
          const synDesc = t(`perk.synergy.${def.category}` as TranslationKey);
          const synNote =
            catCur >= SYNERGY_THRESHOLD
              ? t('perk.synergy.active', { cat: catName })
              : `${t('perk.synergy.label', { cat: catName, cur: catNext, req: SYNERGY_THRESHOLD })}: ${synDesc}`;
          return `
            <button type="button" class="perk-card" data-perk-pick="${id}" style="--perk-col:${def.color};--cat-col:${CATEGORY_COLORS[def.category]}">
              <div class="perk-card-top">
                <span class="perk-cat">${catName}</span>
                <span class="perk-key">${idx + 1}</span>
              </div>
              <div class="perk-name">${t(`perk.${id}.name` as TranslationKey)}</div>
              <div class="perk-lvl">${def.maxStacks === 1 ? t('perk.unique') : t('perk.stack', { cur, next: cur + 1 })}</div>
              <div class="perk-desc">${t(`perk.${id}.desc` as TranslationKey)}</div>
              <div class="perk-syn ${catNext >= SYNERGY_THRESHOLD ? 'ready' : ''}">${synNote}</div>
            </button>
          `;
        })
        .join('');

      this.perkOverlayEl.innerHTML = `
        <div class="panel wide perk-panel">
          <div class="row-between" style="margin-bottom:10px">
            <div>
              <h2 style="margin:0">${t('perk.title')}</h2>
              <div class="muted">${total > 1 ? t('perk.forPlayer', { name: pendingLocal.name }) : t('perk.keyHint')}</div>
            </div>
            <span class="badge gold">${done}/${total}</span>
          </div>
          <div class="perk-grid">${cardsHtml}</div>
          ${total > 1 ? `<div class="muted" style="text-align:center;margin-top:10px">${t('perk.keyHint')}</div>` : ''}
        </div>
      `;

      this.perkOverlayEl.querySelectorAll<HTMLButtonElement>('[data-perk-pick]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const pid = btn.dataset.perkPick as PerkId | undefined;
          if (pid) this.hooks.onPickPerk?.(pendingLocal.id, pid);
        });
      });
    } else {
      const forceHtml = canForceStart
        ? canForceNow
          ? `<button type="button" class="primary" data-btn="force-wave">${t('perk.forceStart')}</button>`
          : `<div class="muted">${t('perk.forceWait', { s: remainForce })}</div>`
        : '';
      this.perkOverlayEl.innerHTML = `
        <div class="panel perk-wait-panel">
          <h2 style="margin:0 0 8px">${t('hud.perkSelect')}</h2>
          <div class="muted" style="margin-bottom:12px">${t('perk.waiting', { done, total })}</div>
          ${forceHtml}
        </div>
      `;
      this.perkOverlayEl.querySelector('[data-btn="force-wave"]')?.addEventListener('click', () => {
        this.hooks.onForceStartWave?.();
      });
    }
  }

  private renderPlayerCorner(
    c: CornerView,
    p: Player,
    isDm: boolean,
    showPersonalCombo: boolean,
    autoAimOn: boolean,
    isTouchSelf = false,
    isTouchMate = false,
  ): void {
    const nextRootClass = isTouchMate
      ? `${c.baseRootClass} mate${p.downed ? ' is-downed' : !p.alive ? ' is-dead' : ''}`
      : c.baseRootClass;
    if (c.lastRootClass !== nextRootClass) {
      c.lastRootClass = nextRootClass;
      c.root.className = nextRootClass;
    }

    const col = appearanceHexColor(p.appearance, p.slot);
    if (c.lastColor !== col) {
      c.lastColor = col;
      c.root.style.borderLeftColor = col;
      c.nameEl.style.color = col;
    }

    if (c.nameEl.textContent !== p.name) c.nameEl.textContent = p.name;

    let rightStat: string;
    let statClass = 'hud-stat';
    if (isTouchMate) {
      if (p.downed) {
        rightStat = t('hud.downShort');
        statClass = 'hud-stat mate-state-down';
      } else if (!p.alive) {
        rightStat = t('hud.deadShort');
        statClass = 'hud-stat mate-state-dead';
      } else {
        rightStat = formatCompactScore(isDm ? p.kills : p.score);
      }
    } else if (isTouchSelf) {
      rightStat = (isDm ? p.kills : p.score).toLocaleString();
    } else {
      rightStat = isDm ? t('hud.kills', { n: p.kills }) : t('hud.score', { n: p.score });
    }
    if (c.lastStatClass !== statClass) {
      c.lastStatClass = statClass;
      c.statEl.className = statClass;
    }
    if (c.statEl.textContent !== rightStat) c.statEl.textContent = rightStat;

    updateComboBadge(c.comboBadge, p.combo, p.comboTimer, showPersonalCombo);

    const hpPct = Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100));
    const hpClass = p.downed ? 'hp-fill down' : hpPct <= 30 ? 'hp-fill low' : 'hp-fill';
    if (c.hpFillEl.className !== hpClass) c.hpFillEl.className = hpClass;
    const hpWidth = `${hpPct.toFixed(0)}%`;
    if (c.lastHpWidth !== hpWidth) {
      c.lastHpWidth = hpWidth;
      c.hpFillEl.style.width = hpWidth;
    }

    if (isTouchMate) return;

    if (p.armor > 0) {
      const armorPct = Math.max(0, Math.min(100, (p.armor / Math.max(1, p.maxArmor)) * 100));
      const isThorns = p.armorKind === 'thorns';
      if (c.armorRowEl.style.display !== 'flex') c.armorRowEl.style.display = 'flex';
      const armorClass = isThorns ? 'armor-fill thorns' : 'armor-fill';
      if (c.armorFillEl.className !== armorClass) c.armorFillEl.className = armorClass;
      const armorWidth = `${armorPct.toFixed(0)}%`;
      if (c.lastArmorWidth !== armorWidth) {
        c.lastArmorWidth = armorWidth;
        c.armorFillEl.style.width = armorWidth;
      }
      const tagClass = isThorns ? 'armor-tag thorns' : 'armor-tag';
      if (c.armorTagEl.className !== tagClass) c.armorTagEl.className = tagClass;
      const armorKey: TranslationKey = isTouchSelf
        ? isThorns ? 'hud.thornsShort' : 'hud.armorShort'
        : isThorns ? 'hud.thorns' : 'hud.armor';
      const armorTag = `${t(armorKey)} ${Math.ceil(p.armor)}`;
      if (c.lastArmorTag !== armorTag) {
        c.lastArmorTag = armorTag;
        c.armorTagEl.textContent = armorTag;
      }
    } else if (c.armorRowEl.style.display !== 'none') {
      c.armorRowEl.style.display = 'none';
    }

    if (p.charge > 0.01) {
      if (c.chargeTrackEl.style.display !== 'block') c.chargeTrackEl.style.display = 'block';
      const chargeWidth = `${(p.charge * 100).toFixed(0)}%`;
      if (c.lastChargeWidth !== chargeWidth) {
        c.lastChargeWidth = chargeWidth;
        c.chargeFillEl.style.width = chargeWidth;
      }
      const fillClass = p.weapon === 'grenade' ? 'charge-fill grenade' : 'charge-fill';
      if (c.chargeFillEl.className !== fillClass) c.chargeFillEl.className = fillClass;
    } else if (c.chargeTrackEl.style.display !== 'none') {
      c.chargeTrackEl.style.display = 'none';
    }

    let statusText = '';
    let statusColor = '';
    if (p.downed) {
      if (p.beingRevived) {
        statusColor = '#4ade80';
        statusText = t('hud.reviving', { pct: Math.round(p.reviveProgress * 100) });
      } else {
        statusColor = '#fde047';
        statusText = t('hud.downed', { s: Math.ceil(p.downTimer) });
      }
    } else if (!p.alive) {
      statusColor = '#fca5a5';
      statusText = isDm ? t('hud.respawn', { s: Math.ceil(p.respawnTimer) }) : t('hud.dead');
    }
    if (statusText) {
      if (c.statusTextEl.textContent !== statusText) c.statusTextEl.textContent = statusText;
      if (c.lastStatusColor !== statusColor) {
        c.lastStatusColor = statusColor;
        c.statusTextEl.style.color = statusColor;
      }
      if (c.statusTextEl.hidden) c.statusTextEl.hidden = false;
    } else if (!c.statusTextEl.hidden) {
      c.statusTextEl.hidden = true;
      c.statusTextEl.textContent = '';
    }
    const autoText = t('hud.autoAimOn');
    if (c.autoEl.textContent !== autoText) c.autoEl.textContent = autoText;
    if (c.autoEl.hidden !== !autoAimOn) c.autoEl.hidden = !autoAimOn;
    if (statusText || autoAimOn) {
      if (c.statusEl.style.display !== 'flex') c.statusEl.style.display = 'flex';
    } else if (c.statusEl.style.display !== 'none') {
      c.statusEl.style.display = 'none';
    }

    const wIdx = WEAPON_ORDER.indexOf(p.weapon);
    const ammo = p.ammo[wIdx];
    const ammoTxt = ammo < 0 ? '∞' : String(ammo);
    const lvl = p.levels[wIdx] ?? 1;
    const lvlTxt = lvl > 1 ? ` Lv.${lvl}` : '';
    const wLabel = t(`weapon.${p.weapon}` as TranslationKey);
    if (c.weaponNameEl.textContent !== wLabel) c.weaponNameEl.textContent = wLabel;
    if (c.weaponLvlEl.textContent !== lvlTxt) c.weaponLvlEl.textContent = lvlTxt;
    if (c.ammoEl.textContent !== ammoTxt) c.ammoEl.textContent = ammoTxt;

    for (let idx = 0; idx < WEAPON_ORDER.length; idx++) {
      const w = WEAPON_ORDER[idx];
      const unlocked = (p.unlocked & (1 << idx)) !== 0;
      const active = p.weapon === w;
      const empty = unlocked && p.ammo[idx] === 0;
      const cls = active ? 'w-slot active' : empty ? 'w-slot empty' : unlocked ? 'w-slot unlocked' : 'w-slot';
      if (c.slots[idx].className !== cls) c.slots[idx].className = cls;
    }

    const synBadges: string[] = [];
    const synShortBadges: string[] = [];
    const badges: string[] = [];
    let perkCount = 0;
    for (const cat of PERK_CATEGORIES) {
      if (hasSynergy(p.perks, cat)) {
        const chip = `<span class="perk-chip syn" style="border-color:${CATEGORY_COLORS[cat]};color:${CATEGORY_COLORS[cat]}">★ ${t(`perk.cat.${cat}` as TranslationKey)}</span>`;
        synBadges.push(chip);
        badges.push(chip);
        synShortBadges.push(
          `<span class="hud-syn-pill" style="--cat-col:${CATEGORY_COLORS[cat]}">★${t(`hud.perkCatShort.${cat}` as TranslationKey)}</span>`,
        );
      }
    }
    for (const id of PERK_ORDER) {
      const n = perkStacks(p.perks, id);
      if (n > 0) {
        perkCount += 1;
        const label = t(`perk.${id}.name` as TranslationKey);
        const text = PERKS[id].maxStacks === 1 ? label : `${label}×${n}`;
        badges.push(`<span class="perk-chip" style="border-color:${PERKS[id].color}">${text}</span>`);
      }
    }
    const perkHtml = badges.join('');
    // Compare against the cached raw string, not perkBarEl.innerHTML: browsers serialize
    // inline hex colors as rgb(...), which would otherwise rebuild the perk bar every frame.
    if (c.lastPerkHtml !== perkHtml) {
      c.lastPerkHtml = perkHtml;
      c.lastPerkCount = perkCount;
      c.lastSynCount = synBadges.length;
      c.perkBarEl.innerHTML = perkHtml;
      c.perkBarEl.style.display = badges.length > 0 ? 'flex' : 'none';
    }

    if (isTouchSelf) {
      if (badges.length === 0) {
        if (c.perkCompactEl.style.display !== 'none') c.perkCompactEl.style.display = 'none';
        if (this.perkPopoverOpen) this.setPerkPopoverOpen(false);
        return;
      }
      if (c.perkCompactEl.style.display !== 'flex') c.perkCompactEl.style.display = 'flex';
      const compactSig = `${synShortBadges.join('')}|${perkCount}|${this.perkPopoverOpen ? '1' : '0'}`;
      if (c.lastPerkCompactSig !== compactSig) {
        c.lastPerkCompactSig = compactSig;
        const synHtml = synShortBadges.join('');
        if (c.perkSynWrapEl.innerHTML !== synHtml) c.perkSynWrapEl.innerHTML = synHtml;
        const arrow = this.perkPopoverOpen ? '▴' : '▾';
        c.perkToggleBtn.textContent = `${t('hud.perksBtn', { n: perkCount })} ${arrow}`;
      }
      const popSig = `${perkHtml}|${perkCount}|${synBadges.length}`;
      if (this.lastPopoverSig !== popSig) {
        this.lastPopoverSig = popSig;
        this.perkPopoverTitleEl.textContent = t('hud.perksPopoverTitle', {
          n: perkCount,
          s: synBadges.length,
        });
        this.perkPopoverGridEl.innerHTML = perkHtml;
      }
    } else if (c.perkCompactEl.style.display !== 'none') {
      c.perkCompactEl.style.display = 'none';
    }
  }
}
