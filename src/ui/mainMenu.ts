import { getLang, t } from '../i18n';

export interface MainMenuActions {
  onSinglePlayer: () => void;
  onLocalCoop: () => void;
  onHostRoom: () => void;
  onJoinRoom: () => void;
  onLeaderboard: () => void;
  onTestMode: () => void;
  onSettings: () => void;
  onHelp: () => void;
  onToggleLang: () => void;
}

export function renderMainMenu(root: HTMLElement, actions: MainMenuActions): void {
  const langLabel = getLang() === 'zh' ? 'EN' : '中文';
  root.innerHTML = `
    <div class="panel">
      <div class="title-row">
        <div>
          <h1 class="game-title">${t('game.title')}</h1>
          <div class="game-subtitle">${t('game.subtitle')}</div>
        </div>
        <div class="title-actions">
          <button class="small help-icon-btn" data-btn="help" title="${t('menu.help')}" aria-label="${t('menu.help')}">?</button>
          <button class="small" data-btn="lang">${langLabel}</button>
        </div>
      </div>
      <div class="stack">
        <button class="primary" data-btn="single" data-autofocus="true">${t('menu.singlePlayer')}</button>
        <button data-btn="local">${t('menu.localCoop')}</button>
        <button class="secondary" data-btn="host">${t('menu.hostRoom')}</button>
        <button class="secondary" data-btn="join">${t('menu.joinRoom')}</button>
        <button data-btn="leaderboard">${t('menu.leaderboard')}</button>
        <button class="test-accent" data-btn="test">${t('menu.testMode')}</button>
        <button data-btn="settings">${t('menu.settings')}</button>
      </div>
      <div class="controls-box">
        <div>${t('controls.kbm')}</div>
        <div>${t('controls.splitL')}</div>
        <div>${t('controls.splitR')}</div>
        <div>${t('controls.gamepad')}</div>
        <div>${t('controls.touch')}</div>
      </div>
    </div>
  `;

  root.querySelector('[data-btn="single"]')?.addEventListener('click', actions.onSinglePlayer);
  root.querySelector('[data-btn="local"]')?.addEventListener('click', actions.onLocalCoop);
  root.querySelector('[data-btn="host"]')?.addEventListener('click', actions.onHostRoom);
  root.querySelector('[data-btn="join"]')?.addEventListener('click', actions.onJoinRoom);
  root.querySelector('[data-btn="leaderboard"]')?.addEventListener('click', actions.onLeaderboard);
  root.querySelector('[data-btn="test"]')?.addEventListener('click', actions.onTestMode);
  root.querySelector('[data-btn="settings"]')?.addEventListener('click', actions.onSettings);
  root.querySelector('[data-btn="help"]')?.addEventListener('click', actions.onHelp);
  root.querySelector('[data-btn="lang"]')?.addEventListener('click', actions.onToggleLang);
}
