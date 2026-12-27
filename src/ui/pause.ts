import { t } from '../i18n';
import type { SignalingState } from '../net/PeerTransport';
import type { UiTheme } from '../storage';

export interface PauseActions {
  theme: UiTheme;
  autoFocus?: boolean;
  canRestart: boolean;
  isTestMode?: boolean;
  roomCode?: string;
  signalingState?: SignalingState;
  onCopyInvite?: () => void;
  onReconnect?: () => void;
  onOpenTestPanel?: () => void;
  onToggleTheme: () => void;
  onResume: () => void;
  onRestart: () => void;
  onSettings: () => void;
  onHelp: () => void;
  onQuit: () => void;
}

export function renderPause(root: HTMLElement, actions: PauseActions): void {
  const themeLabel = actions.theme === 'arcade' ? t('settings.theme.comic') : t('settings.theme.arcade');
  let roomHtml = '';
  if (actions.roomCode) {
    const sigState = actions.signalingState ?? 'connected';
    let actionHtml = `<button class="small secondary" data-btn="copy">${t('lobby.copyLink')}</button>`;
    if (sigState === 'reconnecting') {
      actionHtml = `<div class="row" style="gap:8px;align-items:center"><span class="badge gold">${t('lobby.reconnecting')}</span><button class="small secondary" data-btn="copy">${t('lobby.copyLink')}</button></div>`;
    } else if (sigState === 'disconnected') {
      actionHtml = `<div class="row" style="gap:8px;align-items:center"><span class="badge red">${t('lobby.disconnected')}</span>${actions.onReconnect ? `<button class="small primary" data-btn="reconnect">${t('lobby.reconnect')}</button>` : ''}</div>`;
    }
    roomHtml = `
      <div class="room-banner">
        <div>
          <div class="muted">${t('lobby.roomCode')}</div>
          <div class="room-code" data-testid="room-code">${actions.roomCode}</div>
        </div>
        ${actionHtml}
      </div>
    `;
  }

  root.innerHTML = `
    <div class="panel">
      <h2 style="text-align:center">${t('pause.title')}</h2>
      ${actions.autoFocus ? `<div class="muted" style="text-align:center;margin-bottom:14px">${t('pause.autoFocus')}</div>` : ''}
      ${roomHtml}
      <div class="stack">
        <button class="primary" data-btn="resume" data-autofocus="true" data-back="true">${t('menu.resume')}</button>
        ${actions.isTestMode ? `<button class="test-accent" data-btn="test-panel">${t('test.openPanel')}</button>` : ''}
        ${actions.canRestart ? `<button data-btn="restart">${t('menu.restart')}</button>` : ''}
        <button class="secondary" data-btn="theme">${t('settings.theme')}: ${themeLabel}</button>
        <button data-btn="help">${t('menu.help')}</button>
        <button data-btn="settings">${t('menu.settings')}</button>
        <button data-btn="quit">${t('menu.quitToMenu')}</button>
      </div>
    </div>
  `;

  root.querySelector('[data-btn="copy"]')?.addEventListener('click', () => {
    actions.onCopyInvite?.();
    const btn = root.querySelector('[data-btn="copy"]');
    if (btn) btn.textContent = t('lobby.copied');
  });
  root.querySelector('[data-btn="reconnect"]')?.addEventListener('click', () => {
    actions.onReconnect?.();
  });
  root.querySelector('[data-btn="resume"]')?.addEventListener('click', actions.onResume);
  root.querySelector('[data-btn="test-panel"]')?.addEventListener('click', () => actions.onOpenTestPanel?.());
  root.querySelector('[data-btn="restart"]')?.addEventListener('click', actions.onRestart);
  root.querySelector('[data-btn="theme"]')?.addEventListener('click', actions.onToggleTheme);
  root.querySelector('[data-btn="help"]')?.addEventListener('click', actions.onHelp);
  root.querySelector('[data-btn="settings"]')?.addEventListener('click', actions.onSettings);
  root.querySelector('[data-btn="quit"]')?.addEventListener('click', actions.onQuit);
}
