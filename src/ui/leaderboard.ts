import { t, type TranslationKey } from '../i18n';
import {
  LEADERBOARD_LIMIT_PER_MODE,
  clearLeaderboard,
  loadLeaderboard,
  type LeaderboardEntry,
  type LeaderboardMode,
} from '../storage';
import { escapeHtml } from './escapeHtml';

export interface LeaderboardActions {
  mode: LeaderboardMode;
  onModeChange: (mode: LeaderboardMode) => void;
  onBack: () => void;
}

const TROPHY_ICON = `
  <svg class="lb-empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M8 21h8M12 17v4M7 4h10v4a5 5 0 0 1-10 0V4Z"/>
    <path d="M7 6H4v1a4 4 0 0 0 4 4M17 6h3v1a4 4 0 0 1-4 4"/>
  </svg>
`;

function mapTitle(id: string): string {
  const key = `map.${id}` as TranslationKey;
  const title = t(key);
  return title === key ? id : title;
}

function formatRunDate(createdAt: number): string {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return '—';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function renderRows(entries: readonly LeaderboardEntry[]): string {
  return entries
    .map((entry, index) => {
      const rank = index + 1;
      const rankTone = rank <= 3 ? ` lb-rank-top lb-rank-${rank}` : '';
      const rowTone = rank <= 3 ? ` lb-row-top lb-row-${rank}` : '';
      if (entry.mode === 'survival') {
        return `
          <tr class="lb-row${rowTone}">
            <td><span class="lb-rank${rankTone}">${rank}</span></td>
            <td><strong class="lb-player" title="${escapeHtml(entry.player)}">${escapeHtml(entry.player)}</strong></td>
            <td class="lb-num lb-primary">${entry.score}</td>
            <td class="lb-num">${entry.wave}</td>
            <td class="lb-num">${entry.kills}</td>
            <td class="lb-num lb-opt">${entry.bestCombo}x</td>
            <td class="lb-opt"><span class="lb-map">${escapeHtml(mapTitle(entry.mapId))}</span></td>
            <td class="lb-date lb-opt">${formatRunDate(entry.createdAt)}</td>
          </tr>
        `;
      }
      return `
        <tr class="lb-row${rowTone}">
          <td><span class="lb-rank${rankTone}">${rank}</span></td>
          <td><strong class="lb-player" title="${escapeHtml(entry.player)}">${escapeHtml(entry.player)}</strong></td>
          <td class="lb-num lb-primary">${entry.kills}</td>
          <td class="lb-num">${entry.score}</td>
          <td class="lb-num lb-opt">${entry.deaths}</td>
          <td class="lb-opt"><span class="lb-map">${escapeHtml(mapTitle(entry.mapId))}</span></td>
          <td class="lb-date lb-opt">${formatRunDate(entry.createdAt)}</td>
        </tr>
      `;
    })
    .join('');
}

export function renderLeaderboard(root: HTMLElement, actions: LeaderboardActions): void {
  const { mode } = actions;
  const entries = loadLeaderboard(mode);

  const table =
    entries.length === 0
      ? `
        <div class="lb-empty" role="status">
          ${TROPHY_ICON}
          <strong>${t('leaderboard.empty.title', { mode: t(mode === 'survival' ? 'mode.survival' : 'mode.deathmatch') })}</strong>
          <span>${t('leaderboard.empty.body')}</span>
        </div>
      `
      : mode === 'survival'
        ? `
          <div class="lb-table-wrap">
            <table class="lb-table">
              <thead>
                <tr>
                  <th>${t('leaderboard.rank')}</th>
                  <th>${t('over.player')}</th>
                  <th class="lb-num">${t('over.score')}</th>
                  <th class="lb-num">${t('leaderboard.wave')}</th>
                  <th class="lb-num">${t('over.kills')}</th>
                  <th class="lb-num lb-opt">${t('over.bestCombo')}</th>
                  <th class="lb-opt">${t('leaderboard.map')}</th>
                  <th class="lb-opt">${t('leaderboard.date')}</th>
                </tr>
              </thead>
              <tbody>${renderRows(entries)}</tbody>
            </table>
          </div>
        `
        : `
          <div class="lb-table-wrap">
            <table class="lb-table">
              <thead>
                <tr>
                  <th>${t('leaderboard.rank')}</th>
                  <th>${t('over.player')}</th>
                  <th class="lb-num">${t('over.kills')}</th>
                  <th class="lb-num">${t('over.score')}</th>
                  <th class="lb-num lb-opt">${t('over.deaths')}</th>
                  <th class="lb-opt">${t('leaderboard.map')}</th>
                  <th class="lb-opt">${t('leaderboard.date')}</th>
                </tr>
              </thead>
              <tbody>${renderRows(entries)}</tbody>
            </table>
          </div>
        `;

  root.innerHTML = `
    <div class="panel xwide lb-panel">
      <div class="lb-head">
        <div>
          <div class="lb-kicker">${t('leaderboard.kicker')}</div>
          <h2>${t('leaderboard.title')}</h2>
          <p class="lb-subtitle">${t('leaderboard.subtitle')}</p>
        </div>
        <button type="button" class="small" data-btn="back" data-back="true" data-autofocus="true">${t('menu.back')}</button>
      </div>
      <div class="lb-toolbar">
        <div class="lb-tabs" role="group" aria-label="${t('menu.leaderboard')}">
          <button
            type="button"
            class="lb-tab${mode === 'survival' ? ' active' : ''}"
            data-mode="survival"
            aria-pressed="${mode === 'survival'}"
          >${t('mode.survival')}</button>
          <button
            type="button"
            class="lb-tab${mode === 'deathmatch' ? ' active' : ''}"
            data-mode="deathmatch"
            aria-pressed="${mode === 'deathmatch'}"
          >${t('mode.deathmatch')}</button>
        </div>
        <span class="lb-count">${t('leaderboard.count', { n: entries.length })}</span>
      </div>
      ${table}
      <div class="lb-footer">
        <span class="lb-note"><span class="lb-note-dot" aria-hidden="true"></span>${t('leaderboard.localNote', { n: LEADERBOARD_LIMIT_PER_MODE })}</span>
        ${
          entries.length > 0
            ? `<button type="button" class="small lb-clear" data-btn="clear">${t('leaderboard.clear')}</button>`
            : ''
        }
      </div>
    </div>
  `;

  root.querySelector('[data-btn="back"]')?.addEventListener('click', actions.onBack);
  root.querySelectorAll<HTMLButtonElement>('.lb-tab').forEach((button) => {
    button.addEventListener('click', () => {
      const next = button.dataset.mode;
      if ((next === 'survival' || next === 'deathmatch') && next !== mode) actions.onModeChange(next);
    });
  });

  let confirmingClear = false;
  const clearButton = root.querySelector<HTMLButtonElement>('[data-btn="clear"]');
  clearButton?.addEventListener('click', () => {
    if (!confirmingClear) {
      confirmingClear = true;
      clearButton.classList.add('is-confirming');
      clearButton.textContent = t('leaderboard.clearConfirm');
      return;
    }
    clearLeaderboard();
    renderLeaderboard(root, actions);
    root.querySelector<HTMLElement>('.lb-tab.active')?.focus({ preventScroll: true });
  });
}
