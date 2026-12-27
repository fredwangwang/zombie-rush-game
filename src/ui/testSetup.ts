import { mapsForMode } from '../config/maps';
import { MAX_WEAPON_LEVEL } from '../config/weapons';
import { t, type TranslationKey } from '../i18n';
import { TEST_MAX_SPAWN, cloneTestConfig, computeRatioCounts } from '../sim/modes/testMode';
import {
  WEAPON_ORDER,
  ZOMBIE_KINDS,
  type ArmorKind,
  type TestModeConfig,
  type TestSpawnMode,
  type WeaponId,
  type ZombieKind,
} from '../sim/types';

export interface TestSetupProps {
  inGame: boolean;
  mapId: string;
  config: TestModeConfig;
  aliveZombies?: number;
  onChangeMap?: (mapId: string) => void;
  onChangeConfig: (cfg: TestModeConfig) => void;
  onStart?: () => void;
  onBack: () => void;
  onSpawnNow?: (cfg: TestModeConfig) => void;
  onClearZombies?: () => void;
  onRefill?: () => void;
}

const COUNT_PRESETS = [0, 5, 10, 20, 50, 100];

const RATIO_PRESETS: Record<'balanced' | 'elites' | 'equal', Record<ZombieKind, number>> = {
  balanced: { walker: 35, runner: 20, brute: 10, bloater: 10, spitter: 10, devil: 15, boss: 0, matriarch: 0, overlord: 0 },
  elites: { walker: 0, runner: 10, brute: 25, bloater: 15, spitter: 20, devil: 25, boss: 5, matriarch: 0, overlord: 0 },
  equal: { walker: 12, runner: 12, brute: 12, bloater: 12, spitter: 12, devil: 12, boss: 10, matriarch: 9, overlord: 9 },
};

function updateRatioPreviews(root: HTMLElement, cfg: TestModeConfig): void {
  const counts = computeRatioCounts(cfg.spawnCount, cfg.ratios);
  let sum = 0;
  for (const k of ZOMBIE_KINDS) sum += Math.max(0, cfg.ratios[k] || 0);
  for (const k of ZOMBIE_KINDS) {
    const el = root.querySelector<HTMLElement>(`[data-ratio-preview="${k}"]`);
    if (!el) continue;
    const w = Math.max(0, cfg.ratios[k] || 0);
    const pct = sum > 0 ? Math.round((w / sum) * 100) : k === 'walker' ? 100 : 0;
    el.textContent = t('test.preview', { pct, n: counts[k] });
  }
  const spawnBtn = root.querySelector<HTMLButtonElement>('[data-btn="spawn-now"]');
  if (spawnBtn) {
    spawnBtn.textContent = t('test.spawnNow', { n: cfg.spawnCount });
    spawnBtn.disabled = cfg.spawnCount <= 0;
  }
}

export function renderTestSetup(root: HTMLElement, props: TestSetupProps): void {
  const cfg = cloneTestConfig(props.config);
  const availMaps = mapsForMode('test');

  const rerender = () => {
    props.onChangeConfig(cloneTestConfig(cfg));
    renderTestSetup(root, { ...props, config: cloneTestConfig(cfg) });
  };

  const mapFieldHtml = props.inGame
    ? ''
    : `<div class="field">
        <label>${t('map.label')}</label>
        <select data-ctl="map">
          ${availMaps
            .map((m) => `<option value="${m.id}" ${m.id === props.mapId ? 'selected' : ''}>${t(`map.${m.id}` as TranslationKey)}</option>`)
            .join('')}
        </select>
      </div>`;

  const weaponRowsHtml = WEAPON_ORDER.map((w) => {
    const entry = cfg.weapons[w];
    const lvlOptions = Array.from({ length: MAX_WEAPON_LEVEL }, (_, i) => {
      const lv = i + 1;
      return `<option value="${lv}" ${entry.level === lv ? 'selected' : ''}>Lv.${lv}</option>`;
    }).join('');
    return `
      <div class="test-weapon-row ${entry.enabled ? 'enabled' : 'disabled'}" data-wrow="${w}">
        <label class="test-check-label">
          <input type="checkbox" data-w-enable="${w}" ${entry.enabled ? 'checked' : ''} />
          <span>${t(`weapon.${w}` as TranslationKey)}</span>
        </label>
        <select class="test-lvl-select" data-w-lvl="${w}" ${entry.enabled ? '' : 'disabled'}>${lvlOptions}</select>
      </div>
    `;
  }).join('');

  const counts = computeRatioCounts(cfg.spawnCount, cfg.ratios);
  let ratioSum = 0;
  for (const k of ZOMBIE_KINDS) ratioSum += Math.max(0, cfg.ratios[k] || 0);

  let spawnModeDetailHtml = '';
  if (cfg.spawnMode === 'ratio') {
    spawnModeDetailHtml = `
      <div class="row-between" style="margin:6px 0 8px">
        <span class="muted">${t('test.ratioHint')}</span>
        <div class="row" style="gap:6px">
          <button class="small" data-ratio-preset="balanced">${t('test.ratioBalanced')}</button>
          <button class="small" data-ratio-preset="elites">${t('test.ratioElites')}</button>
          <button class="small" data-ratio-preset="equal">${t('test.ratioEqual')}</button>
        </div>
      </div>
      <div class="test-ratio-grid">
        ${ZOMBIE_KINDS.map((k) => {
          const w = Math.max(0, cfg.ratios[k] || 0);
          const pct = ratioSum > 0 ? Math.round((w / ratioSum) * 100) : k === 'walker' ? 100 : 0;
          return `
            <div class="test-ratio-item">
              <div class="row-between">
                <strong>${t(`zombie.${k}` as TranslationKey)}</strong>
                <span class="badge cyan" data-ratio-preview="${k}">${t('test.preview', { pct, n: counts[k] })}</span>
              </div>
              <input type="number" min="0" max="999" step="5" data-ratio="${k}" value="${w}" />
            </div>
          `;
        }).join('')}
      </div>
    `;
  } else if (cfg.spawnMode === 'random') {
    spawnModeDetailHtml = `
      <div class="muted" style="margin:6px 0 8px">${t('test.randomHint')}</div>
      <div class="test-chip-row">
        ${ZOMBIE_KINDS.map(
          (k) => `
          <button class="small test-chip ${cfg.randomPool[k] ? 'active' : ''}" data-rand-kind="${k}">
            ${t(`zombie.${k}` as TranslationKey)}
          </button>
        `,
        ).join('')}
      </div>
    `;
  } else {
    spawnModeDetailHtml = `
      <div class="muted" style="margin:6px 0 8px">${t('test.singleHint')}</div>
      <div class="test-chip-row">
        ${ZOMBIE_KINDS.map(
          (k) => `
          <button class="small test-chip ${cfg.singleKind === k ? 'active' : ''}" data-single-kind="${k}">
            ${t(`zombie.${k}` as TranslationKey)}
          </button>
        `,
        ).join('')}
      </div>
    `;
  }

  const footerHtml = props.inGame
    ? `
      <div class="row-between" style="margin-top:14px;flex-wrap:wrap;gap:10px">
        <div class="row" style="gap:8px">
          <button class="secondary" data-btn="clear-zombies">${t('test.clearZombies')}</button>
          <button class="secondary" data-btn="refill">${t('test.refill')}</button>
        </div>
        <div class="row" style="gap:8px">
          <button class="primary" data-btn="spawn-now" ${cfg.spawnCount <= 0 ? 'disabled' : ''}>${t('test.spawnNow', { n: cfg.spawnCount })}</button>
          <button data-btn="back" data-back="true">${t('menu.resume')}</button>
        </div>
      </div>
    `
    : `
      <div class="row-between" style="margin-top:14px">
        <span class="muted">${t('test.openPanel')}</span>
        <button class="primary" data-btn="start" data-autofocus="true">${t('test.start')}</button>
      </div>
    `;

  root.innerHTML = `
    <div class="panel xwide">
      <div class="row-between" style="margin-bottom:12px">
        <div class="row" style="gap:10px">
          <h2 style="margin:0">${t(props.inGame ? 'test.panelTitle' : 'test.title')}</h2>
          ${props.inGame ? `<span class="badge gold" data-alive-badge>${t('test.aliveBadge', { n: props.aliveZombies ?? 0 })}</span>` : ''}
        </div>
        <button class="small" data-back="true" data-btn="top-back">${t(props.inGame ? 'menu.resume' : 'menu.back')}</button>
      </div>

      <div class="section-box" style="margin-bottom:12px">
        <div class="test-top-grid ${props.inGame ? 'cols-3' : 'cols-4'}">
          ${mapFieldHtml}
          <div class="field">
            <label>${t('test.invincible')}</label>
            <select data-ctl="invincible">
              <option value="off" ${!cfg.invincible ? 'selected' : ''}>${t('opt.off')}</option>
              <option value="on" ${cfg.invincible ? 'selected' : ''}>${t('opt.on')}</option>
            </select>
          </div>
          <div class="field">
            <label>${t('test.infiniteAmmo')}</label>
            <select data-ctl="infiniteAmmo">
              <option value="off" ${!cfg.infiniteAmmo ? 'selected' : ''}>${t('opt.off')}</option>
              <option value="on" ${cfg.infiniteAmmo ? 'selected' : ''}>${t('opt.on')}</option>
            </select>
          </div>
          <div class="field">
            <label>${t('test.armor')}</label>
            <select data-ctl="armor">
              <option value="none" ${cfg.armor === 'none' ? 'selected' : ''}>${t('test.armor.none')}</option>
              <option value="kevlar" ${cfg.armor === 'kevlar' ? 'selected' : ''}>${t('test.armor.kevlar')}</option>
              <option value="thorns" ${cfg.armor === 'thorns' ? 'selected' : ''}>${t('test.armor.thorns')}</option>
            </select>
          </div>
        </div>
      </div>

      <div class="section-box" style="margin-bottom:12px">
        <div class="row-between" style="margin-bottom:8px;flex-wrap:wrap;gap:8px">
          <strong>${t('test.weaponsSection')}</strong>
          <div class="row" style="gap:6px">
            <button class="small" data-wbulk="all">${t('test.selectAll')}</button>
            <button class="small" data-wbulk="pistol">${t('test.pistolOnly')}</button>
            <button class="small" data-wbulk="lv1">${t('test.allLv1')}</button>
            <button class="small" data-wbulk="lv4">${t('test.allLv4')}</button>
          </div>
        </div>
        <div class="test-weapons-grid">${weaponRowsHtml}</div>
      </div>

      <div class="section-box">
        <div class="row-between" style="margin-bottom:8px;flex-wrap:wrap;gap:8px">
          <strong>${t('test.zombiesSection')}</strong>
          <div class="row" style="gap:6px">
            ${(['ratio', 'random', 'single'] as TestSpawnMode[])
              .map(
                (m) => `
              <button class="small test-tab ${cfg.spawnMode === m ? 'active' : ''}" data-spawn-mode="${m}">
                ${t(`test.spawnMode.${m}` as TranslationKey)}
              </button>
            `,
              )
              .join('')}
          </div>
        </div>

        <div class="row" style="gap:8px;margin-bottom:8px;align-items:center">
          <label class="muted" style="font-weight:700">${t('test.spawnCount')}</label>
          <input type="number" class="test-count-input" min="0" max="${TEST_MAX_SPAWN}" step="1" data-ctl="spawnCount" value="${cfg.spawnCount}" />
          <div class="row" style="gap:4px">
            ${COUNT_PRESETS.map(
              (n) => `<button class="small test-chip ${cfg.spawnCount === n ? 'active' : ''}" data-count-preset="${n}">${n}</button>`,
            ).join('')}
          </div>
        </div>

        ${spawnModeDetailHtml}
      </div>

      ${footerHtml}
    </div>
  `;

  // Back / Start / Live buttons
  root.querySelector('[data-btn="top-back"]')?.addEventListener('click', props.onBack);
  root.querySelector('[data-btn="back"]')?.addEventListener('click', props.onBack);
  root.querySelector('[data-btn="start"]')?.addEventListener('click', () => props.onStart?.());
  root.querySelector('[data-btn="spawn-now"]')?.addEventListener('click', () => {
    props.onSpawnNow?.(cloneTestConfig(cfg));
  });
  root.querySelector('[data-btn="clear-zombies"]')?.addEventListener('click', () => {
    props.onClearZombies?.();
  });
  root.querySelector('[data-btn="refill"]')?.addEventListener('click', () => {
    props.onRefill?.();
  });

  // Top selects
  root.querySelector<HTMLSelectElement>('[data-ctl="map"]')?.addEventListener('change', (e) => {
    props.onChangeMap?.((e.target as HTMLSelectElement).value);
  });
  root.querySelector<HTMLSelectElement>('[data-ctl="invincible"]')?.addEventListener('change', (e) => {
    cfg.invincible = (e.target as HTMLSelectElement).value === 'on';
    props.onChangeConfig(cloneTestConfig(cfg));
  });
  root.querySelector<HTMLSelectElement>('[data-ctl="infiniteAmmo"]')?.addEventListener('change', (e) => {
    cfg.infiniteAmmo = (e.target as HTMLSelectElement).value === 'on';
    props.onChangeConfig(cloneTestConfig(cfg));
  });
  root.querySelector<HTMLSelectElement>('[data-ctl="armor"]')?.addEventListener('change', (e) => {
    cfg.armor = (e.target as HTMLSelectElement).value as ArmorKind;
    props.onChangeConfig(cloneTestConfig(cfg));
  });

  // Weapons bulk actions
  root.querySelectorAll<HTMLButtonElement>('[data-wbulk]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const act = btn.dataset.wbulk;
      for (const w of WEAPON_ORDER) {
        if (act === 'all') cfg.weapons[w].enabled = true;
        else if (act === 'pistol') cfg.weapons[w].enabled = w === 'pistol';
        else if (act === 'lv1') cfg.weapons[w].level = 1;
        else if (act === 'lv4') cfg.weapons[w].level = MAX_WEAPON_LEVEL;
      }
      rerender();
    });
  });

  // Per-weapon enable & level
  root.querySelectorAll<HTMLInputElement>('[data-w-enable]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const w = cb.dataset.wEnable as WeaponId;
      cfg.weapons[w].enabled = cb.checked;
      const row = root.querySelector<HTMLElement>(`[data-wrow="${w}"]`);
      const sel = root.querySelector<HTMLSelectElement>(`[data-w-lvl="${w}"]`);
      row?.classList.toggle('enabled', cb.checked);
      row?.classList.toggle('disabled', !cb.checked);
      if (sel) sel.disabled = !cb.checked;
      props.onChangeConfig(cloneTestConfig(cfg));
    });
  });
  root.querySelectorAll<HTMLSelectElement>('[data-w-lvl]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const w = sel.dataset.wLvl as WeaponId;
      cfg.weapons[w].level = Number(sel.value);
      props.onChangeConfig(cloneTestConfig(cfg));
    });
  });

  // Spawn mode tabs
  root.querySelectorAll<HTMLButtonElement>('[data-spawn-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cfg.spawnMode = btn.dataset.spawnMode as TestSpawnMode;
      rerender();
    });
  });

  // Spawn count input + presets
  const countInput = root.querySelector<HTMLInputElement>('[data-ctl="spawnCount"]');
  countInput?.addEventListener('input', () => {
    const raw = Number(countInput.value);
    cfg.spawnCount = Number.isFinite(raw) ? Math.max(0, Math.min(TEST_MAX_SPAWN, Math.floor(raw))) : 0;
    props.onChangeConfig(cloneTestConfig(cfg));
    updateRatioPreviews(root, cfg);
    root.querySelectorAll<HTMLButtonElement>('[data-count-preset]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.countPreset) === cfg.spawnCount);
    });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-count-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cfg.spawnCount = Number(btn.dataset.countPreset);
      if (countInput) countInput.value = String(cfg.spawnCount);
      props.onChangeConfig(cloneTestConfig(cfg));
      updateRatioPreviews(root, cfg);
      root.querySelectorAll<HTMLButtonElement>('[data-count-preset]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
    });
  });

  // Ratio inputs & presets
  root.querySelectorAll<HTMLInputElement>('[data-ratio]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const k = inp.dataset.ratio as ZombieKind;
      const v = Number(inp.value);
      cfg.ratios[k] = Number.isFinite(v) && v >= 0 ? v : 0;
      props.onChangeConfig(cloneTestConfig(cfg));
      updateRatioPreviews(root, cfg);
    });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-ratio-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.ratioPreset as keyof typeof RATIO_PRESETS;
      cfg.ratios = { ...RATIO_PRESETS[key] };
      rerender();
    });
  });

  // Random pool chips
  root.querySelectorAll<HTMLButtonElement>('[data-rand-kind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.randKind as ZombieKind;
      cfg.randomPool[k] = !cfg.randomPool[k];
      // Prevent unchecking the very last kind
      if (!ZOMBIE_KINDS.some((z) => cfg.randomPool[z])) {
        cfg.randomPool[k] = true;
      }
      btn.classList.toggle('active', cfg.randomPool[k]);
      props.onChangeConfig(cloneTestConfig(cfg));
    });
  });

  // Single kind chips
  root.querySelectorAll<HTMLButtonElement>('[data-single-kind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.singleKind as ZombieKind;
      cfg.singleKind = k;
      root.querySelectorAll<HTMLButtonElement>('[data-single-kind]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      props.onChangeConfig(cloneTestConfig(cfg));
    });
  });
}
