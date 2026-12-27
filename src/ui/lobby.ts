import { appearanceHexColor, appearancesEqual, type PlayerAppearance } from '../config/appearance';
import { mapsForMode } from '../config/maps';
import { t, type TranslationKey } from '../i18n';
import { gamepadIndexOf, isGamepadDevice, type DeviceId } from '../input/types';
import { MAX_PLAYER_NAME_LENGTH } from '../net/names';
import type { SignalingState } from '../net/PeerTransport';
import type { LobbyPlayerInfo, LobbySnapshot } from '../net/protocol';
import type { GameMode, GameSettings } from '../sim/types';
import { loadRecords } from '../storage';
import { escapeHtml } from './escapeHtml';

export type LobbyVariant = 'single' | 'local' | 'host' | 'client';

export interface LocalRosterEntry {
  localIndex: number;
  device: DeviceId;
  name: string;
  /**
   * True while `name` is only the placeholder `P1`..`P4` for this device's local roster
   * position. Online offers send '' for auto names so the host can assign `P{slot+1}` from the
   * player's real room slot (host P1, first joiner P2, ...). A user-typed name clears this.
   */
  autoName: boolean;
  appearance: PlayerAppearance;
}

export interface LobbyViewProps {
  variant: LobbyVariant;
  roomCode?: string;
  settings: GameSettings;
  localEntries: LocalRosterEntry[];
  /** For online host/client: full roster synced from HostSession. */
  onlinePlayers?: LobbyPlayerInfo[];
  /** For online host/client: online player id -> this device's local roster index. */
  onlineLocalIndex?: Readonly<Record<number, number>>;
  connecting?: boolean;
  signalingState?: SignalingState;
  onUpdateSettings: (patch: Partial<GameSettings>) => void;
  onAddDevice: (device: DeviceId) => void;
  onRemoveLocal: (localIndex: number) => void;
  onCustomizeLocal?: (localIndex: number) => void;
  /** Rename one of this device's local players (its own online roster row edits this too). */
  onRenameLocal?: (localIndex: number, name: string) => void;
  onStart: () => void;
  onCopyInvite?: () => void;
  onReconnect?: () => void;
  onBack: () => void;
}

function deviceLabel(dev: DeviceId): string {
  if (dev === 'kbm') return t('device.kbm');
  if (dev === 'kbLeft') return t('device.kbLeft');
  if (dev === 'kbRight') return t('device.kbRight');
  if (isGamepadDevice(dev)) return t('device.gamepad', { n: gamepadIndexOf(dev) + 1 });
  return t('device.remote');
}

function mapTitle(id: string): string {
  return t(`map.${id}` as TranslationKey);
}

function settingsKey(s: GameSettings): string {
  return JSON.stringify([
    s.mode,
    s.mapId,
    s.friendlyFire,
    s.shareCombo,
    s.shareUnlock,
    s.zombiesInDeathmatch,
    s.killLimit,
    s.timeLimit,
    s.aimAssist,
    s.test ?? null,
  ]);
}

/**
 * True when two lobby snapshots should render identically. Measured ping values are ignored:
 * the host rebroadcasts the lobby every ~1.5s as pongs arrive, and rebuilding the DOM for those
 * snapshots resets the panel's scroll offset and drops in-flight taps. Ping-only changes are
 * applied in place by `updateLobbyPings` instead.
 */
export function sameLobbyView(a: LobbySnapshot | null, b: LobbySnapshot | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.code !== b.code || a.started !== b.started) return false;
  if (settingsKey(a.settings) !== settingsKey(b.settings)) return false;
  if (a.players.length !== b.players.length) return false;
  return a.players.every((p, i) => {
    const q = b.players[i];
    return (
      p.id === q.id &&
      p.slot === q.slot &&
      p.name === q.name &&
      p.peerId === q.peerId &&
      p.isHost === q.isHost &&
      p.localIndex === q.localIndex &&
      (p.appearance === q.appearance ||
        (!!p.appearance && !!q.appearance && appearancesEqual(p.appearance, q.appearance)))
    );
  });
}

/** Patch ping badges in place (no DOM rebuild) after a ping-only lobby snapshot arrives. */
export function updateLobbyPings(root: HTMLElement, players: readonly Pick<LobbyPlayerInfo, 'id' | 'pingMs'>[]): void {
  for (const p of players) {
    const badge = root.querySelector<HTMLElement>(`[data-ping-player="${p.id}"]`);
    if (badge) badge.textContent = t('lobby.ping', { ms: p.pingMs });
  }
}

const FOCUS_ATTRS = ['data-btn', 'data-ctl', 'data-add', 'data-remove', 'data-customize', 'data-name'] as const;

function focusSelector(root: HTMLElement, el: Element | null): string | null {
  if (!(el instanceof HTMLElement) || !root.contains(el)) return null;
  for (const attr of FOCUS_ATTRS) {
    if (el.hasAttribute(attr)) return `[${attr}="${el.getAttribute(attr)}"]`;
  }
  return null;
}

export function renderLobby(root: HTMLElement, props: LobbyViewProps): void {
  const { variant, settings } = props;
  const isHostOrLocal = variant !== 'client';
  const availMaps = mapsForMode(settings.mode);
  const records = loadRecords();
  const rec = records[settings.mapId];

  // A lobby re-render replaces the whole panel. Keep the user's scroll position and focused
  // control so host-driven updates (settings, roster) don't yank a scrolled mobile menu to the top.
  const prevPanel = root.querySelector<HTMLElement>('.lobby-panel');
  const prevScrollTop = prevPanel?.scrollTop ?? 0;
  const prevFocus = focusSelector(root, document.activeElement);

  const totalCount = props.onlinePlayers ? props.onlinePlayers.length : props.localEntries.length;
  const canStart =
    isHostOrLocal &&
    !props.connecting &&
    (settings.mode === 'deathmatch' ? totalCount >= 2 : totalCount >= 1);

  const titleKey: TranslationKey =
    variant === 'single'
      ? 'lobby.title.single'
      : variant === 'local'
        ? 'lobby.title.local'
        : variant === 'host'
          ? 'lobby.title.host'
          : 'lobby.title.client';

  const modeHtml =
    variant === 'single'
      ? `<div class="badge gold">${t('mode.survival')}</div>`
      : `<select data-ctl="mode" ${isHostOrLocal ? '' : 'disabled'}>
          <option value="survival" ${settings.mode === 'survival' ? 'selected' : ''}>${t('mode.survival')}</option>
          <option value="deathmatch" ${settings.mode === 'deathmatch' ? 'selected' : ''}>${t('mode.deathmatch')}</option>
        </select>`;

  const mapOptions = availMaps
    .map((m) => `<option value="${m.id}" ${m.id === settings.mapId ? 'selected' : ''}>${mapTitle(m.id)}</option>`)
    .join('');

  const modeExtraHtml =
    settings.mode === 'survival'
      ? `<div class="field">
          <label>${t('opt.friendlyFire')}</label>
          <select data-ctl="ff" ${isHostOrLocal ? '' : 'disabled'}>
            <option value="off" ${!settings.friendlyFire ? 'selected' : ''}>${t('opt.off')}</option>
            <option value="on" ${settings.friendlyFire ? 'selected' : ''}>${t('opt.on')}</option>
          </select>
        </div>${
          variant !== 'single'
            ? `<div class="field">
                <label>${t('opt.shareCombo')}</label>
                <select data-ctl="shareCombo" ${isHostOrLocal ? '' : 'disabled'}>
                  <option value="off" ${!settings.shareCombo ? 'selected' : ''}>${t('opt.separate')}</option>
                  <option value="on" ${settings.shareCombo ? 'selected' : ''}>${t('opt.shared')}</option>
                </select>
              </div>
              <div class="field">
                <label>${t('opt.shareUnlock')}</label>
                <select data-ctl="shareUnlock" ${isHostOrLocal ? '' : 'disabled'}>
                  <option value="off" ${!settings.shareUnlock ? 'selected' : ''}>${t('opt.separate')}</option>
                  <option value="on" ${settings.shareUnlock ? 'selected' : ''}>${t('opt.shared')}</option>
                </select>
              </div>`
            : ''
        }`
      : `<div class="field">
          <label>${t('opt.killLimit')}</label>
          <select data-ctl="killLimit" ${isHostOrLocal ? '' : 'disabled'}>
            ${[5, 10, 15, 20].map((n) => `<option value="${n}" ${settings.killLimit === n ? 'selected' : ''}>${n}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>${t('opt.timeLimit')}</label>
          <select data-ctl="timeLimit" ${isHostOrLocal ? '' : 'disabled'}>
            ${[180, 300, 480].map((s) => `<option value="${s}" ${settings.timeLimit === s ? 'selected' : ''}>${s / 60}m</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>${t('opt.dmZombies')}</label>
          <select data-ctl="dmZombies" ${isHostOrLocal ? '' : 'disabled'}>
            <option value="off" ${!settings.zombiesInDeathmatch ? 'selected' : ''}>${t('opt.off')}</option>
            <option value="on" ${settings.zombiesInDeathmatch ? 'selected' : ''}>${t('opt.on')}</option>
          </select>
        </div>`;

  // Room banner for online host/client
  let roomHtml = '';
  if (variant === 'host' || variant === 'client') {
    const sigState = props.signalingState ?? 'connected';
    let roomActionHtml = `<button class="small secondary" data-btn="copy">${t('lobby.copyLink')}</button>`;
    if (props.connecting) {
      roomActionHtml = `<div class="muted">${t('lobby.connecting')}</div>`;
    } else if (sigState === 'reconnecting') {
      roomActionHtml = `<div class="row" style="gap:8px;align-items:center"><span class="badge gold">${t('lobby.reconnecting')}</span><button class="small secondary" data-btn="copy">${t('lobby.copyLink')}</button></div>`;
    } else if (sigState === 'disconnected') {
      roomActionHtml = `<div class="row" style="gap:8px;align-items:center"><span class="badge red">${t('lobby.disconnected')}</span>${props.onReconnect ? `<button class="small primary" data-btn="reconnect">${t('lobby.reconnect')}</button>` : ''}</div>`;
    }
    roomHtml = `
      <div class="room-banner">
        <div>
          <div class="muted">${t('lobby.roomCode')}</div>
          <div class="room-code" data-testid="room-code">${props.connecting ? '......' : (props.roomCode ?? '')}</div>
        </div>
        ${roomActionHtml}
      </div>
    `;
  }

  // Player roster list
  let playersHtml = '';
  if (props.onlinePlayers) {
    playersHtml = props.onlinePlayers
      .map((p) => {
        const col = appearanceHexColor(p.appearance, p.slot);
        const hostBadge = p.isHost ? `<span class="badge gold">${t('lobby.hostTag')}</span>` : '';
        const pingBadge = !p.isHost
          ? `<span class="badge" data-ping-player="${p.id}">${t('lobby.ping', { ms: p.pingMs })}</span>`
          : '';
        const localIndex = props.onlineLocalIndex?.[p.id];
        const customBtn =
          localIndex !== undefined && props.onCustomizeLocal
            ? `<button class="small secondary" data-customize="${localIndex}">${t('char.customize')}</button>`
            : '';
        const removeBtn =
          localIndex !== undefined && props.localEntries.length > 1
            ? `<button class="small" data-remove="${localIndex}" aria-label="${escapeHtml(t('lobby.remove'))}">×</button>`
            : '';
        const nameHtml =
          localIndex !== undefined && props.onRenameLocal
            ? `<input class="lobby-name-input" type="text" data-name="${localIndex}" maxlength="${MAX_PLAYER_NAME_LENGTH}" value="${escapeHtml(p.name)}" placeholder="${escapeHtml(t('lobby.namePlaceholder'))}" aria-label="${escapeHtml(t('lobby.nameLabel'))}" autocomplete="off" spellcheck="false" />`
            : `<strong>${escapeHtml(p.name)}</strong>`;
        return `
          <div class="player-row">
            <div class="player-row-main">
              <span class="player-dot" style="background:${col}"></span>
              ${nameHtml}
              ${hostBadge}
            </div>
            <div class="player-row-actions">${pingBadge}${customBtn}${removeBtn}</div>
          </div>
        `;
      })
      .join('');
  } else {
    playersHtml = props.localEntries
      .map((entry, idx) => {
        const col = appearanceHexColor(entry.appearance, idx);
        const customBtn = props.onCustomizeLocal
          ? `<button class="small secondary" data-customize="${entry.localIndex}">${t('char.customize')}</button>`
          : '';
        const removeBtn =
          variant !== 'single' && props.localEntries.length > 0
            ? `<button class="small" data-remove="${entry.localIndex}">${t('lobby.remove')}</button>`
            : '';
        const nameHtml = props.onRenameLocal
          ? `<input class="lobby-name-input" type="text" data-name="${entry.localIndex}" maxlength="${MAX_PLAYER_NAME_LENGTH}" value="${escapeHtml(entry.name)}" placeholder="${escapeHtml(t('lobby.namePlaceholder'))}" aria-label="${escapeHtml(t('lobby.nameLabel'))}" autocomplete="off" spellcheck="false" />`
          : `<strong>${escapeHtml(entry.name)}</strong>`;
        return `
          <div class="player-row">
            <div class="player-row-main">
              <span class="player-dot" style="background:${col}"></span>
              ${nameHtml}
              <span class="badge cyan">${deviceLabel(entry.device)}</span>
            </div>
            <div class="player-row-actions lobby-char-actions">${customBtn}${removeBtn}</div>
          </div>
        `;
      })
      .join('');
  }

  // Local device management buttons (also available for online host/client to bring extra local players!)
  const localDevHtml =
    variant !== 'single'
      ? `
      <div class="lobby-dev-tools">
        <div class="muted" style="margin-top:8px">${t('lobby.pressToJoin')}</div>
        <div class="row" style="margin-top:8px">
          <button class="small" data-add="kbm" ${totalCount >= 4 ? 'disabled' : ''}>${t('lobby.addKbMouse')}</button>
          <button class="small" data-add="kbLeft" ${totalCount >= 4 ? 'disabled' : ''}>${t('lobby.addKbLeft')}</button>
          <button class="small" data-add="kbRight" ${totalCount >= 4 ? 'disabled' : ''}>${t('lobby.addKbRight')}</button>
        </div>
      </div>
    `
      : '';

  const warnMsg =
    settings.mode === 'deathmatch' && totalCount < 2
      ? `<div class="muted" style="color:#fca5a5">${t('lobby.needTwoPlayers')}</div>`
      : totalCount < 1
        ? `<div class="muted" style="color:#fca5a5">${t('lobby.needOnePlayer')}</div>`
        : '';

  const footerBtn =
    variant === 'client'
      ? `<div class="muted">${t('lobby.waitingHost')}</div>`
      : `<button class="primary" data-btn="start" data-autofocus="true" ${canStart ? '' : 'disabled'}>${t('menu.start')}</button>`;

  root.innerHTML = `
    <div class="panel wide lobby-panel">
      <div class="row-between" style="margin-bottom:12px">
        <h2 style="margin:0">${t(titleKey)}</h2>
        <button class="small" data-back="true" data-btn="back">${variant === 'host' || variant === 'client' ? t('lobby.leave') : t('menu.back')}</button>
      </div>
      ${roomHtml}
      <div class="grid-2" style="margin-bottom:14px">
        <div class="section-box stack">
          <div class="field">
            <label>${t('mode.label')}</label>
            ${modeHtml}
          </div>
          <div class="field">
            <label>${t('map.label')}</label>
            <select data-ctl="map" ${isHostOrLocal ? '' : 'disabled'}>${mapOptions}</select>
            ${rec ? `<div class="muted">${t('map.best', { wave: rec.wave, score: rec.score })}</div>` : ''}
          </div>
          ${modeExtraHtml}
        </div>
        <div class="section-box">
          <div class="row-between">
            <strong>${t('lobby.players', { count: totalCount })}</strong>
          </div>
          <div class="player-list">${playersHtml}</div>
          ${localDevHtml}
        </div>
      </div>
      <div class="row-between">
        <div>${warnMsg}</div>
        <div class="row">${footerBtn}</div>
      </div>
    </div>
  `;

  root.querySelector('[data-btn="back"]')?.addEventListener('click', props.onBack);
  root.querySelector('[data-btn="start"]')?.addEventListener('click', props.onStart);
  root.querySelector('[data-btn="copy"]')?.addEventListener('click', () => {
    props.onCopyInvite?.();
    const btn = root.querySelector('[data-btn="copy"]');
    if (btn) btn.textContent = t('lobby.copied');
  });
  root.querySelector('[data-btn="reconnect"]')?.addEventListener('click', () => {
    props.onReconnect?.();
  });

  root.querySelector<HTMLSelectElement>('[data-ctl="mode"]')?.addEventListener('change', (e) => {
    const mode = (e.target as HTMLSelectElement).value as GameMode;
    const maps = mapsForMode(mode);
    const mapId = maps.some((m) => m.id === settings.mapId) ? settings.mapId : maps[0].id;
    props.onUpdateSettings({ mode, mapId });
  });
  root.querySelector<HTMLSelectElement>('[data-ctl="map"]')?.addEventListener('change', (e) => {
    props.onUpdateSettings({ mapId: (e.target as HTMLSelectElement).value });
  });
  root.querySelector<HTMLSelectElement>('[data-ctl="ff"]')?.addEventListener('change', (e) => {
    props.onUpdateSettings({ friendlyFire: (e.target as HTMLSelectElement).value === 'on' });
  });
  root.querySelector<HTMLSelectElement>('[data-ctl="shareCombo"]')?.addEventListener('change', (e) => {
    props.onUpdateSettings({ shareCombo: (e.target as HTMLSelectElement).value === 'on' });
  });
  root.querySelector<HTMLSelectElement>('[data-ctl="shareUnlock"]')?.addEventListener('change', (e) => {
    props.onUpdateSettings({ shareUnlock: (e.target as HTMLSelectElement).value === 'on' });
  });
  root.querySelector<HTMLSelectElement>('[data-ctl="killLimit"]')?.addEventListener('change', (e) => {
    props.onUpdateSettings({ killLimit: Number((e.target as HTMLSelectElement).value) });
  });
  root.querySelector<HTMLSelectElement>('[data-ctl="timeLimit"]')?.addEventListener('change', (e) => {
    props.onUpdateSettings({ timeLimit: Number((e.target as HTMLSelectElement).value) });
  });
  root.querySelector<HTMLSelectElement>('[data-ctl="dmZombies"]')?.addEventListener('change', (e) => {
    props.onUpdateSettings({ zombiesInDeathmatch: (e.target as HTMLSelectElement).value === 'on' });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-add]').forEach((btn) => {
    btn.addEventListener('click', () => props.onAddDevice(btn.dataset.add as DeviceId));
  });
  root.querySelectorAll<HTMLButtonElement>('[data-remove]').forEach((btn) => {
    btn.addEventListener('click', () => props.onRemoveLocal(Number(btn.dataset.remove)));
  });
  root.querySelectorAll<HTMLButtonElement>('[data-customize]').forEach((btn) => {
    btn.addEventListener('click', () => props.onCustomizeLocal?.(Number(btn.dataset.customize)));
  });

  // Player names commit on blur / Enter (change), so a host-driven lobby rebuild never yanks
  // focus or drops keystrokes mid-edit. Escape cancels the edit instead of leaving the lobby.
  root.querySelectorAll<HTMLInputElement>('[data-name]').forEach((input) => {
    const initialValue = input.value;
    input.addEventListener('change', () => {
      props.onRenameLocal?.(Number(input.dataset.name), input.value);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        input.blur();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        input.value = initialValue;
        input.blur();
      }
    });
  });

  const panelEl = root.querySelector<HTMLElement>('.lobby-panel');
  if (panelEl && prevPanel) panelEl.scrollTop = prevScrollTop;
  if (prevFocus) root.querySelector<HTMLElement>(prevFocus)?.focus({ preventScroll: true });
}

export function renderJoinPrompt(
  root: HTMLElement,
  opts: { initialCode?: string; error?: string; connecting?: boolean; onJoin: (code: string) => void; onBack: () => void },
): void {
  root.innerHTML = `
    <div class="panel">
      <div class="row-between" style="margin-bottom:14px">
        <h2 style="margin:0">${t('menu.joinRoom')}</h2>
        <button class="small" data-back="true" data-btn="back">${t('menu.back')}</button>
      </div>
      <div class="stack">
        <div class="field">
          <label>${t('lobby.enterCode')}</label>
          <input type="text" maxlength="2048" data-input="code" value="${opts.initialCode ?? ''}" placeholder="ABC234" style="text-transform:uppercase;font-size:22px;letter-spacing:0.18em;text-align:center;font-weight:800" data-autofocus="true" />
        </div>
        ${opts.error ? `<div class="muted" style="color:#fca5a5">${opts.error}</div>` : ''}
        <button class="primary" data-btn="join" ${opts.connecting ? 'disabled' : ''}>${opts.connecting ? t('lobby.connecting') : t('lobby.join')}</button>
      </div>
    </div>
  `;

  const input = root.querySelector<HTMLInputElement>('[data-input="code"]');
  const submit = () => {
    const val = (input?.value ?? '').trim().toUpperCase();
    if (val.length >= 4) opts.onJoin(val);
  };
  const applyInvitePaste = (raw: string): boolean => {
    const code = extractRoomCode(raw);
    if (!code || raw.trim().toUpperCase() === code) return false;
    if (input) input.value = code;
    submit();
    return true;
  };
  input?.addEventListener('paste', (e) => {
    const raw = e.clipboardData?.getData('text') ?? '';
    if (applyInvitePaste(raw)) e.preventDefault();
  });
  input?.addEventListener('input', () => {
    const raw = input.value.trim();
    if (raw.includes('://') || raw.includes('#join=') || raw.includes('?join=') || raw.includes('?room=')) applyInvitePaste(raw);
  });
  root.querySelector('[data-btn="join"]')?.addEventListener('click', submit);
  root.querySelector('[data-btn="back"]')?.addEventListener('click', opts.onBack);
  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submit();
  });
}

export function extractRoomCode(raw: string): string {
  const text = raw.trim();
  if (!text) return '';

  const inviteMatch = text.match(/(?:[#&?]join=|[#&?]room=)([A-Za-z0-9]{4,8})/i);
  if (inviteMatch) return inviteMatch[1].toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

  if (/^[A-Za-z0-9]{4,8}$/.test(text)) {
    return text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  }

  return '';
}
