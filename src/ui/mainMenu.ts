import { getLang, t } from '../i18n';
import type { UiTheme } from '../storage';

export interface MainMenuActions {
  theme: UiTheme;
  onSinglePlayer: () => void;
  onLocalCoop: () => void;
  onHostRoom: () => void;
  onJoinRoom: () => void;
  onLeaderboard: () => void;
  onTestMode: () => void;
  onSettings: () => void;
  onHelp: () => void;
  onToggleTheme: () => void;
  onToggleLang: () => void;
}

const ICON_DOCK_HELP = `<svg class="menu-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true"><path d="M5.5 5.5a2.5 2.5 0 1 1 3.7 2.2c-.8.45-1.2 1-1.2 1.8V10"/><rect x="7.1" y="12.1" width="1.8" height="1.8" fill="currentColor" stroke="none"/></svg>`;
const ICON_THEME_SUN = `<svg class="menu-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="square" aria-hidden="true"><rect x="5" y="5" width="6" height="6" fill="currentColor" stroke="none"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.2 3.2l1.4 1.4M11.4 11.4l1.4 1.4M12.8 3.2l-1.4 1.4M4.6 11.4l-1.4 1.4"/></svg>`;
const ICON_THEME_ARCADE = `<svg class="menu-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="square" aria-hidden="true"><path d="M12.5 10.2A5.2 5.2 0 1 1 5.8 3.5a4.2 4.2 0 0 0 6.7 6.7Z" fill="currentColor" stroke="none"/></svg>`;

export function renderMainMenu(root: HTMLElement, actions: MainMenuActions): void {
  const langLabel = getLang() === 'zh' ? 'EN' : '中文';
  const nextThemeLabel =
    actions.theme === 'arcade' ? t('settings.theme.comic') : t('settings.theme.arcade');
  const themeIcon = actions.theme === 'arcade' ? ICON_THEME_SUN : ICON_THEME_ARCADE;

  root.innerHTML = `
    <div class="menu-stage">
      <div class="menu-topbar">
        <button class="menu-chip" data-btn="theme" title="${t('settings.theme')}" aria-label="${t('settings.theme')}: ${nextThemeLabel}">
          ${themeIcon}<span>${nextThemeLabel}</span>
        </button>
        <button class="menu-chip icon-only" data-btn="help" title="${t('menu.help')}" aria-label="${t('menu.help')}">
          ${ICON_DOCK_HELP}
        </button>
        <button class="menu-chip" data-btn="lang">${langLabel}</button>
      </div>

      <div class="menu-column">
        <div class="menu-hero">
          <div class="menu-burst" aria-hidden="true"></div>
          <h1 class="game-title">${t('game.title')}</h1>
        </div>

        <nav class="menu-nav" aria-label="${t('game.title')}">
          <button class="menu-btn primary hero" data-btn="single" data-autofocus="true">
            <span>${t('menu.singlePlayer')}</span>
            <span class="menu-arrow" aria-hidden="true">▶</span>
          </button>

          <div class="menu-group">
            <button class="menu-btn" data-btn="local">${t('menu.localCoop')}</button>
            <div class="menu-pair">
              <button class="menu-btn secondary" data-btn="host">${t('menu.hostRoom')}</button>
              <button class="menu-btn secondary" data-btn="join">${t('menu.joinRoom')}</button>
            </div>
          </div>

          <div class="menu-util-row">
            <button class="menu-util" data-btn="leaderboard">${t('menu.leaderboard')}</button>
            <button class="menu-util test-accent" data-btn="test">${t('menu.testMode')}</button>
            <button class="menu-util" data-btn="settings">${t('menu.settings')}</button>
          </div>
        </nav>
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
  root.querySelector('[data-btn="theme"]')?.addEventListener('click', actions.onToggleTheme);
  root.querySelector('[data-btn="lang"]')?.addEventListener('click', actions.onToggleLang);
}
