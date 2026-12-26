import { t } from '../i18n';
import type { UiTheme } from '../storage';

export interface PauseActions {
  theme: UiTheme;
  autoFocus?: boolean;
  canRestart: boolean;
  isTestMode?: boolean;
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
  root.innerHTML = `
    <div class="panel">
      <h2 style="text-align:center">${t('pause.title')}</h2>
      ${actions.autoFocus ? `<div class="muted" style="text-align:center;margin-bottom:14px">${t('pause.autoFocus')}</div>` : ''}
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

  root.querySelector('[data-btn="resume"]')?.addEventListener('click', actions.onResume);
  root.querySelector('[data-btn="test-panel"]')?.addEventListener('click', () => actions.onOpenTestPanel?.());
  root.querySelector('[data-btn="restart"]')?.addEventListener('click', actions.onRestart);
  root.querySelector('[data-btn="theme"]')?.addEventListener('click', actions.onToggleTheme);
  root.querySelector('[data-btn="help"]')?.addEventListener('click', actions.onHelp);
  root.querySelector('[data-btn="settings"]')?.addEventListener('click', actions.onSettings);
  root.querySelector('[data-btn="quit"]')?.addEventListener('click', actions.onQuit);
}
