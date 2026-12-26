import { t } from '../i18n';

export interface PauseActions {
  autoFocus?: boolean;
  canRestart: boolean;
  onResume: () => void;
  onRestart: () => void;
  onSettings: () => void;
  onQuit: () => void;
}

export function renderPause(root: HTMLElement, actions: PauseActions): void {
  root.innerHTML = `
    <div class="panel">
      <h2 style="text-align:center">${t('pause.title')}</h2>
      ${actions.autoFocus ? `<div class="muted" style="text-align:center;margin-bottom:14px">${t('pause.autoFocus')}</div>` : ''}
      <div class="stack">
        <button class="primary" data-btn="resume" data-autofocus="true" data-back="true">${t('menu.resume')}</button>
        ${actions.canRestart ? `<button data-btn="restart">${t('menu.restart')}</button>` : ''}
        <button data-btn="settings">${t('menu.settings')}</button>
        <button data-btn="quit">${t('menu.quitToMenu')}</button>
      </div>
    </div>
  `;

  root.querySelector('[data-btn="resume"]')?.addEventListener('click', actions.onResume);
  root.querySelector('[data-btn="restart"]')?.addEventListener('click', actions.onRestart);
  root.querySelector('[data-btn="settings"]')?.addEventListener('click', actions.onSettings);
  root.querySelector('[data-btn="quit"]')?.addEventListener('click', actions.onQuit);
}
