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

export const GITHUB_REPO_URL = 'https://github.com/fredwangwang/zombie-rush-game';
export const GITHUB_ISSUES_URL = `${GITHUB_REPO_URL}/issues`;

const ICON_DOCK_HELP = `<svg class="menu-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true"><path d="M5.5 5.5a2.5 2.5 0 1 1 3.7 2.2c-.8.45-1.2 1-1.2 1.8V10"/><rect x="7.1" y="12.1" width="1.8" height="1.8" fill="currentColor" stroke="none"/></svg>`;
const ICON_THEME_SUN = `<svg class="menu-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="square" aria-hidden="true"><rect x="5" y="5" width="6" height="6" fill="currentColor" stroke="none"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.2 3.2l1.4 1.4M11.4 11.4l1.4 1.4M12.8 3.2l-1.4 1.4M4.6 11.4l-1.4 1.4"/></svg>`;
const ICON_THEME_ARCADE = `<svg class="menu-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="square" aria-hidden="true"><path d="M12.5 10.2A5.2 5.2 0 1 1 5.8 3.5a4.2 4.2 0 0 0 6.7 6.7Z" fill="currentColor" stroke="none"/></svg>`;
const ICON_STAR = `<svg class="menu-ico" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 .25a.75.75 0 0 1 .673.418l1.882 3.815 4.21.612a.75.75 0 0 1 .416 1.279l-3.046 2.97.719 4.192a.75.75 0 0 1-1.088.791L8 12.347l-3.766 1.98a.75.75 0 0 1-1.088-.79l.72-4.194L.818 6.374a.75.75 0 0 1 .416-1.28l4.21-.611L7.327.668A.75.75 0 0 1 8 .25Zm0 2.445L6.615 5.5a.75.75 0 0 1-.564.41l-3.097.45 2.24 2.184a.75.75 0 0 1 .216.664l-.528 3.084 2.769-1.456a.75.75 0 0 1 .698 0l2.77 1.456-.53-3.084a.75.75 0 0 1 .216-.664l2.24-2.183-3.096-.45a.75.75 0 0 1-.564-.41L8 2.694Z"/></svg>`;
const ICON_ISSUE = `<svg class="menu-ico" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z"/><path d="M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Z"/></svg>`;
const ICON_EXTERNAL = `<svg class="menu-ext-arrow" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M3.75 2h3.5a.75.75 0 0 1 0 1.5h-3.5a.25.25 0 0 0-.25.25v8.5c0 .138.112.25.25.25h8.5a.25.25 0 0 0 .25-.25v-3.5a.75.75 0 0 1 1.5 0v3.5A1.75 1.75 0 0 1 12.25 14h-8.5A1.75 1.75 0 0 1 2 12.25v-8.5C2 2.784 2.784 2 3.75 2Zm6.854-1h4.146a.25.25 0 0 1 .25.25v4.146a.25.25 0 0 1-.427.177L13.03 4.03 9.28 7.78a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042l3.75-3.75-1.543-1.543A.25.25 0 0 1 10.604 1Z"/></svg>`;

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

        <nav class="menu-footer" aria-label="${t('menu.community')}">
          <a class="menu-ext-link" data-link="github" href="${GITHUB_REPO_URL}" target="_blank" rel="noopener noreferrer" title="${t('menu.externalHint')}">
            ${ICON_STAR}<span>${t('menu.starGithub')}</span>${ICON_EXTERNAL}
          </a>
          <a class="menu-ext-link" data-link="issues" href="${GITHUB_ISSUES_URL}" target="_blank" rel="noopener noreferrer" title="${t('menu.externalHint')}">
            ${ICON_ISSUE}<span>${t('menu.reportIssue')}</span>${ICON_EXTERNAL}
          </a>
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
