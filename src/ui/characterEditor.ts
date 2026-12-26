import {
  APPEARANCE_COLORS,
  APPEARANCE_FACES,
  APPEARANCE_GEARS,
  APPEARANCE_HATS,
  APPEARANCE_HAT_COLORS,
  APPEARANCE_SKINS,
  CHARACTER_PRESETS,
  appearancesEqual,
  randomAppearance,
  type PlayerAppearance,
} from '../config/appearance';
import { t, type TranslationKey } from '../i18n';
import { mountCharacterPreview, type CharacterPreviewHandle } from '../render/models/characterPreview';

export interface CharacterEditorProps {
  title: string;
  slot: number;
  appearance: PlayerAppearance;
  onChange: (next: PlayerAppearance) => void;
  onDone: () => void;
}

let activePreview: CharacterPreviewHandle | null = null;

export function disposeCharacterEditorPreview(): void {
  activePreview?.dispose();
  activePreview = null;
}

function renderSwatchRow(
  items: readonly { id: string; hex: string }[],
  selectedIdx: number,
  dataAttr: string,
  matchHex?: string,
): string {
  return items
    .map((item, idx) => {
      const bg = item.id === 'match' && matchHex ? matchHex : item.hex;
      const active = idx === selectedIdx ? 'active' : '';
      const label = item.id === 'match' ? t('char.hatColor.match') : item.id;
      return `<button type="button" class="char-swatch ${active}" data-${dataAttr}="${idx}" title="${label}" style="background:${bg}">${
        item.id === 'match' ? '↺' : ''
      }</button>`;
    })
    .join('');
}

function renderChipRow(
  keys: readonly string[],
  prefix: string,
  selectedIdx: number,
  dataAttr: string,
): string {
  return keys
    .map((k, idx) => {
      const active = idx === selectedIdx ? 'active' : '';
      const label = t(`${prefix}.${k}` as TranslationKey);
      return `<button type="button" class="small char-chip ${active}" data-${dataAttr}="${idx}">${label}</button>`;
    })
    .join('');
}

export function renderCharacterEditor(root: HTMLElement, props: CharacterEditorProps): void {
  disposeCharacterEditorPreview();
  let cur: PlayerAppearance = { ...props.appearance };

  const matchHex = APPEARANCE_COLORS[cur.color % APPEARANCE_COLORS.length].hex;

  const presetHtml = CHARACTER_PRESETS.map((preset, idx) => {
    const col = APPEARANCE_COLORS[preset.appearance.color].hex;
    const active = appearancesEqual(cur, preset.appearance) ? 'active' : '';
    return `<button type="button" class="small char-preset ${active}" data-preset="${idx}">
      <span class="player-dot" style="background:${col}"></span>
      <span>${t(`char.preset.${preset.id}` as TranslationKey)}</span>
    </button>`;
  }).join('');

  root.innerHTML = `
    <div class="panel xwide char-editor-panel">
      <div class="row-between" style="margin-bottom:12px">
        <h2 style="margin:0">${props.title}</h2>
        <button class="small" data-back="true" data-btn="done">${t('char.done')}</button>
      </div>
      <div class="char-editor-grid">
        <div class="char-preview-col section-box">
          <canvas class="char-preview-canvas" width="240" height="260"></canvas>
          <div class="muted" style="text-align:center;font-size:12px">${t('char.dragHint')}</div>
          <div class="row" style="justify-content:center;margin-top:8px;width:100%">
            <button type="button" class="small secondary icon-btn" style="flex:1" data-btn="random">
              <svg class="btn-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" aria-hidden="true"><rect x="2" y="2" width="12" height="12"/><rect x="5" y="5" width="1.8" height="1.8" fill="currentColor" stroke="none"/><rect x="9.2" y="5" width="1.8" height="1.8" fill="currentColor" stroke="none"/><rect x="7.1" y="7.1" width="1.8" height="1.8" fill="currentColor" stroke="none"/><rect x="5" y="9.2" width="1.8" height="1.8" fill="currentColor" stroke="none"/><rect x="9.2" y="9.2" width="1.8" height="1.8" fill="currentColor" stroke="none"/></svg>
              <span>${t('char.randomAll')}</span>
            </button>
          </div>
          <div class="char-section-label" style="margin-top:10px">${t('char.presets')}</div>
          <div class="char-preset-grid">${presetHtml}</div>
        </div>
        <div class="char-parts-col stack">
          <div class="section-box char-part-box">
            <div class="char-section-label">${t('char.part.color')}</div>
            <div class="char-swatch-row">${renderSwatchRow(APPEARANCE_COLORS, cur.color, 'color')}</div>
          </div>
          <div class="section-box char-part-box">
            <div class="char-section-label">${t('char.part.hat')}</div>
            <div class="char-chip-row">${renderChipRow(APPEARANCE_HATS, 'char.hat', cur.hat, 'hat')}</div>
            <div class="char-section-label" style="margin-top:8px">${t('char.part.hatColor')}</div>
            <div class="char-swatch-row">${renderSwatchRow(APPEARANCE_HAT_COLORS, cur.hatColor, 'hatcolor', matchHex)}</div>
          </div>
          <div class="section-box char-part-box">
            <div class="char-section-label">${t('char.part.face')}</div>
            <div class="char-chip-row">${renderChipRow(APPEARANCE_FACES, 'char.face', cur.face, 'face')}</div>
          </div>
          <div class="section-box char-part-box">
            <div class="char-section-label">${t('char.part.skin')}</div>
            <div class="char-swatch-row">${renderSwatchRow(APPEARANCE_SKINS, cur.skin, 'skin')}</div>
          </div>
          <div class="section-box char-part-box">
            <div class="char-section-label">${t('char.part.gear')}</div>
            <div class="char-chip-row">${renderChipRow(APPEARANCE_GEARS, 'char.gear', cur.gear, 'gear')}</div>
          </div>
        </div>
      </div>
      <div class="row-between" style="margin-top:14px">
        <div class="muted">${t('char.savedHint')}</div>
        <button class="primary" data-btn="done-primary" data-autofocus="true">${t('char.done')}</button>
      </div>
    </div>
  `;

  const canvas = root.querySelector<HTMLCanvasElement>('.char-preview-canvas');
  if (canvas) {
    activePreview = mountCharacterPreview(canvas, cur, props.slot);
  }

  const syncUi = () => {
    const mHex = APPEARANCE_COLORS[cur.color % APPEARANCE_COLORS.length].hex;
    root.querySelectorAll<HTMLButtonElement>('[data-color]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.color) === cur.color);
    });
    root.querySelectorAll<HTMLButtonElement>('[data-hat]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.hat) === cur.hat);
    });
    root.querySelectorAll<HTMLButtonElement>('[data-hatcolor]').forEach((b) => {
      const idx = Number(b.dataset.hatcolor);
      b.classList.toggle('active', idx === cur.hatColor);
      if (idx === 0) b.style.background = mHex;
    });
    root.querySelectorAll<HTMLButtonElement>('[data-face]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.face) === cur.face);
    });
    root.querySelectorAll<HTMLButtonElement>('[data-skin]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.skin) === cur.skin);
    });
    root.querySelectorAll<HTMLButtonElement>('[data-gear]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.gear) === cur.gear);
    });
    root.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((b) => {
      const p = CHARACTER_PRESETS[Number(b.dataset.preset)];
      b.classList.toggle('active', p ? appearancesEqual(cur, p.appearance) : false);
    });
    activePreview?.update(cur);
    props.onChange({ ...cur });
  };

  const close = () => {
    disposeCharacterEditorPreview();
    props.onDone();
  };

  root.querySelector('[data-btn="done"]')?.addEventListener('click', close);
  root.querySelector('[data-btn="done-primary"]')?.addEventListener('click', close);
  root.querySelector('[data-btn="random"]')?.addEventListener('click', () => {
    cur = randomAppearance();
    syncUi();
  });

  root.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = CHARACTER_PRESETS[Number(btn.dataset.preset)];
      if (!p) return;
      cur = { ...p.appearance };
      syncUi();
    });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cur.color = Number(btn.dataset.color);
      syncUi();
    });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-hat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cur.hat = Number(btn.dataset.hat);
      syncUi();
    });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-hatcolor]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cur.hatColor = Number(btn.dataset.hatcolor);
      syncUi();
    });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-face]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cur.face = Number(btn.dataset.face);
      syncUi();
    });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-skin]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cur.skin = Number(btn.dataset.skin);
      syncUi();
    });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-gear]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cur.gear = Number(btn.dataset.gear);
      syncUi();
    });
  });
}
