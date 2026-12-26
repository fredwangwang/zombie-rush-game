import { t } from '../i18n';
import type { Lang, QualityLevel, TouchControlsMode, UiTheme, UserPrefs } from '../storage';

export interface SettingsActions {
  prefs: UserPrefs;
  onChange: (patch: Partial<UserPrefs>) => void;
  onBack: () => void;
}

export function renderSettings(root: HTMLElement, actions: SettingsActions): void {
  const p = actions.prefs;
  root.innerHTML = `
    <div class="panel wide">
      <div class="row-between" style="margin-bottom:14px">
        <h2 style="margin:0">${t('settings.title')}</h2>
        <button class="small" data-btn="back" data-back="true" data-autofocus="true">${t('menu.back')}</button>
      </div>
      <div class="stack">
        <div class="section-box stack">
          <div class="row-between">
            <label>${t('settings.lang')}</label>
            <select data-ctl="lang">
              <option value="zh" ${p.lang === 'zh' ? 'selected' : ''}>中文</option>
              <option value="en" ${p.lang === 'en' ? 'selected' : ''}>English</option>
            </select>
          </div>
          <div class="row-between">
            <label>${t('settings.theme')}</label>
            <div class="seg-group" role="group" aria-label="${t('settings.theme')}">
              <button type="button" class="small seg-btn${p.theme === 'arcade' ? ' active' : ''}" data-theme-opt="arcade" aria-pressed="${p.theme === 'arcade'}">${t('settings.theme.arcade')}</button>
              <button type="button" class="small seg-btn${p.theme === 'comic' ? ' active' : ''}" data-theme-opt="comic" aria-pressed="${p.theme === 'comic'}">${t('settings.theme.comic')}</button>
            </div>
          </div>
          <div class="row-between">
            <label>${t('settings.quality')}</label>
            <select data-ctl="quality">
              <option value="low" ${p.quality === 'low' ? 'selected' : ''}>${t('settings.quality.low')}</option>
              <option value="medium" ${p.quality === 'medium' ? 'selected' : ''}>${t('settings.quality.medium')}</option>
              <option value="high" ${p.quality === 'high' ? 'selected' : ''}>${t('settings.quality.high')}</option>
            </select>
          </div>
          <div class="row-between">
            <label>${t('settings.volume')} (<span data-vol-val>${Math.round(p.volume * 100)}%</span>)</label>
            <input type="range" min="0" max="1" step="0.05" value="${p.volume}" data-ctl="volume" />
          </div>
          <div class="row-between">
            <label>${t('settings.aimAssist')}</label>
            <select data-ctl="aimAssist">
              <option value="on" ${p.aimAssist ? 'selected' : ''}>${t('opt.on')}</option>
              <option value="off" ${!p.aimAssist ? 'selected' : ''}>${t('opt.off')}</option>
            </select>
          </div>
          <div class="row-between">
            <label>${t('settings.touchControls')}</label>
            <select data-ctl="touchControls">
              <option value="auto" ${p.touchControls === 'auto' ? 'selected' : ''}>${t('settings.touchControls.auto')}</option>
              <option value="on" ${p.touchControls === 'on' ? 'selected' : ''}>${t('settings.touchControls.on')}</option>
              <option value="off" ${p.touchControls === 'off' ? 'selected' : ''}>${t('settings.touchControls.off')}</option>
            </select>
          </div>
        </div>

        <div class="section-box stack">
          <strong>${t('settings.netSection')}</strong>
          <div class="muted">${t('settings.netNote')}</div>
          <div class="grid-2">
            <div class="field">
              <label>${t('settings.peerHost')}</label>
              <input type="text" data-ctl="peerHost" value="${p.peerHost}" placeholder="0.peerjs.com" />
            </div>
            <div class="row">
              <div class="field" style="flex:1">
                <label>${t('settings.peerPort')}</label>
                <input type="text" data-ctl="peerPort" value="${p.peerPort}" placeholder="443" />
              </div>
              <div class="field" style="flex:1">
                <label>${t('settings.peerPath')}</label>
                <input type="text" data-ctl="peerPath" value="${p.peerPath}" placeholder="/" />
              </div>
            </div>
            <div class="field">
              <label>${t('settings.turnUrl')}</label>
              <input type="text" data-ctl="turnUrl" value="${p.turnUrl}" placeholder="turn:example.com:3478" />
            </div>
            <div class="row">
              <div class="field" style="flex:1">
                <label>${t('settings.turnUser')}</label>
                <input type="text" data-ctl="turnUser" value="${p.turnUser}" />
              </div>
              <div class="field" style="flex:1">
                <label>${t('settings.turnPass')}</label>
                <input type="password" data-ctl="turnPass" value="${p.turnPass}" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  root.querySelector('[data-btn="back"]')?.addEventListener('click', actions.onBack);

  root.querySelector<HTMLSelectElement>('[data-ctl="lang"]')?.addEventListener('change', (e) => {
    actions.onChange({ lang: (e.target as HTMLSelectElement).value as Lang });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-theme-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const theme = btn.dataset.themeOpt as UiTheme;
      root.querySelectorAll<HTMLButtonElement>('[data-theme-opt]').forEach((b) => {
        const active = b.dataset.themeOpt === theme;
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      actions.onChange({ theme });
    });
  });
  root.querySelector<HTMLSelectElement>('[data-ctl="quality"]')?.addEventListener('change', (e) => {
    actions.onChange({ quality: (e.target as HTMLSelectElement).value as QualityLevel });
  });
  const volInput = root.querySelector<HTMLInputElement>('[data-ctl="volume"]');
  const volLabel = root.querySelector('[data-vol-val]');
  volInput?.addEventListener('input', () => {
    const v = Number(volInput.value);
    if (volLabel) volLabel.textContent = `${Math.round(v * 100)}%`;
    actions.onChange({ volume: v });
  });
  root.querySelector<HTMLSelectElement>('[data-ctl="aimAssist"]')?.addEventListener('change', (e) => {
    actions.onChange({ aimAssist: (e.target as HTMLSelectElement).value === 'on' });
  });
  root.querySelector<HTMLSelectElement>('[data-ctl="touchControls"]')?.addEventListener('change', (e) => {
    actions.onChange({ touchControls: (e.target as HTMLSelectElement).value as TouchControlsMode });
  });

  const bindText = (ctl: string, key: keyof UserPrefs) => {
    root.querySelector<HTMLInputElement>(`[data-ctl="${ctl}"]`)?.addEventListener('change', (e) => {
      actions.onChange({ [key]: (e.target as HTMLInputElement).value } as Partial<UserPrefs>);
    });
  };
  bindText('peerHost', 'peerHost');
  bindText('peerPort', 'peerPort');
  bindText('peerPath', 'peerPath');
  bindText('turnUrl', 'turnUrl');
  bindText('turnUser', 'turnUser');
  bindText('turnPass', 'turnPass');
}
