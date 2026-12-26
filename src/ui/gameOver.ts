import { t } from '../i18n';
import { PLAYER_HEX } from '../render/models/boxPerson';
import type { ViewState } from '../sim/types';
import { escapeHtml } from './escapeHtml';

export interface GameOverActions {
  state: ViewState;
  newRecord: boolean;
  canRestart: boolean;
  retryWave?: number;
  onRetryWave?: () => void;
  onRestart: () => void;
  onQuit: () => void;
}

export function renderGameOver(root: HTMLElement, actions: GameOverActions): void {
  const { state, newRecord } = actions;
  const isSurv = state.mode.kind === 'survival';
  const sorted = [...state.players].sort((a, b) => (isSurv ? b.score - a.score : b.kills - a.kills || b.score - a.score));

  let headerSub = '';
  if (isSurv && state.mode.kind === 'survival') {
    headerSub = `
      <div class="row" style="justify-content:center;margin-bottom:10px">
        <span class="badge gold">${t('over.waveReached')}: ${state.mode.wave}</span>
        <span class="badge cyan">${t('over.totalKills')}: ${state.mode.totalKills}</span>
        ${newRecord ? `<span class="badge red">${t('over.newRecord')}</span>` : ''}
      </div>
    `;
  } else if (state.mode.kind === 'deathmatch') {
    const winPlayer = state.players.find((p) => p.id === (state.mode.kind === 'deathmatch' ? state.mode.winner : -1));
    headerSub = `<div style="text-align:center;font-size:18px;font-weight:800;color:#fde047;margin-bottom:10px">${
      winPlayer ? escapeHtml(t('over.winner', { name: winPlayer.name })) : t('over.draw')
    }</div>`;
  }

  const rows = sorted
    .map((p) => {
      const col = PLAYER_HEX[p.slot % PLAYER_HEX.length];
      return `
        <tr>
          <td><span class="player-dot" style="background:${col};margin-right:6px"></span><strong>${escapeHtml(p.name)}</strong></td>
          <td>${p.kills}</td>
          <td>${p.deaths}</td>
          <td>${p.bestCombo}x</td>
          <td>${p.score}</td>
        </tr>
      `;
    })
    .join('');

  const canRetryWave = Boolean(actions.canRestart && isSurv && actions.retryWave && actions.retryWave > 0 && actions.onRetryWave);

  root.innerHTML = `
    <div class="panel wide">
      <h2 style="text-align:center;font-size:28px;color:#f87171">${t(isSurv ? 'over.survival' : 'over.deathmatch')}</h2>
      ${headerSub}
      <table class="score-table">
        <thead>
          <tr>
            <th>${t('over.player')}</th>
            <th>${t('over.kills')}</th>
            <th>${t('over.deaths')}</th>
            <th>${t('over.bestCombo')}</th>
            <th>${t('over.score')}</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="row" style="justify-content:flex-end;margin-top:16px">
        <button data-btn="quit" data-back="true">${t('menu.quitToMenu')}</button>
        ${
          actions.canRestart
            ? `<button${canRetryWave ? '' : ' class="primary" data-autofocus="true"'} data-btn="restart">${t('menu.restart')}</button>`
            : ''
        }
        ${
          canRetryWave
            ? `<button class="primary" data-btn="retry-wave" data-autofocus="true">${t('over.retryWave', { wave: actions.retryWave! })}</button>`
            : ''
        }
      </div>
    </div>
  `;

  root.querySelector('[data-btn="retry-wave"]')?.addEventListener('click', () => actions.onRetryWave?.());
  root.querySelector('[data-btn="restart"]')?.addEventListener('click', actions.onRestart);
  root.querySelector('[data-btn="quit"]')?.addEventListener('click', actions.onQuit);
}
