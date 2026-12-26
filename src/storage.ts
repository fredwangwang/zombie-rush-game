import {
  defaultAppearanceForSlot,
  sanitizeAppearance,
  type PlayerAppearance,
} from './config/appearance';
import { cleanPlayerName } from './net/names';

export type QualityLevel = 'low' | 'medium' | 'high';
export type Lang = 'zh' | 'en';
export type TouchControlsMode = 'auto' | 'on' | 'off';

export interface UserPrefs {
  lang: Lang;
  quality: QualityLevel;
  volume: number;
  aimAssist: boolean;
  touchControls: TouchControlsMode;
  appearances: PlayerAppearance[];
  /** Per-slot custom player names ('' = use the default `P1`..`P4`); synced in online lobbies. */
  names: string[];
  peerHost: string;
  peerPort: string;
  peerPath: string;
  turnUrl: string;
  turnUser: string;
  turnPass: string;
}

export interface MapRecord {
  wave: number;
  score: number;
  kills: number;
  bestCombo: number;
}

const PREFS_KEY = 'zombie-rush:prefs:v1';
const SCORES_KEY = 'zombie-rush:scores:v1';

function detectLang(): Lang {
  try {
    if (typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('zh')) return 'zh';
  } catch {
    // ignore
  }
  return 'en';
}

function defaultAppearances(): PlayerAppearance[] {
  return [0, 1, 2, 3].map((s) => defaultAppearanceForSlot(s));
}

export function defaultPrefs(): UserPrefs {
  return {
    lang: detectLang(),
    quality: 'high',
    volume: 0.65,
    aimAssist: true,
    touchControls: 'auto',
    appearances: defaultAppearances(),
    names: ['', '', '', ''],
    peerHost: '',
    peerPort: '',
    peerPath: '',
    turnUrl: '',
    turnUser: '',
    turnPass: '',
  };
}

export function loadPrefs(): UserPrefs {
  const def = defaultPrefs();
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<UserPrefs>;
    const appearances = Array.isArray(parsed.appearances)
      ? [0, 1, 2, 3].map((s) => sanitizeAppearance(parsed.appearances?.[s], s))
      : def.appearances;
    const names = [0, 1, 2, 3].map((s) =>
      cleanPlayerName(Array.isArray(parsed.names) ? parsed.names[s] : ''),
    );
    return {
      ...def,
      ...parsed,
      lang: parsed.lang === 'zh' || parsed.lang === 'en' ? parsed.lang : def.lang,
      quality: parsed.quality === 'low' || parsed.quality === 'medium' || parsed.quality === 'high' ? parsed.quality : def.quality,
      volume: typeof parsed.volume === 'number' ? Math.max(0, Math.min(1, parsed.volume)) : def.volume,
      aimAssist: typeof parsed.aimAssist === 'boolean' ? parsed.aimAssist : def.aimAssist,
      touchControls:
        parsed.touchControls === 'auto' || parsed.touchControls === 'on' || parsed.touchControls === 'off'
          ? parsed.touchControls
          : def.touchControls,
      appearances,
      names,
    };
  } catch {
    return def;
  }
}

export function savePrefs(prefs: UserPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export function loadRecords(): Record<string, MapRecord> {
  try {
    const raw = localStorage.getItem(SCORES_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, MapRecord>;
  } catch {
    return {};
  }
}

export function saveMapRecord(mapId: string, rec: MapRecord): boolean {
  const all = loadRecords();
  const prev = all[mapId];
  const better = !prev || rec.wave > prev.wave || (rec.wave === prev.wave && rec.score > prev.score);
  if (better) {
    all[mapId] = {
      wave: Math.max(rec.wave, prev?.wave ?? 0),
      score: Math.max(rec.score, prev?.score ?? 0),
      kills: Math.max(rec.kills, prev?.kills ?? 0),
      bestCombo: Math.max(rec.bestCombo, prev?.bestCombo ?? 0),
    };
    try {
      localStorage.setItem(SCORES_KEY, JSON.stringify(all));
    } catch {
      // ignore
    }
  }
  return better;
}
