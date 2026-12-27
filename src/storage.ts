import {
  defaultAppearanceForSlot,
  sanitizeAppearance,
  type PlayerAppearance,
} from './config/appearance';
import { cleanPlayerName, sanitizePlayerName } from './net/names';

export type QualityLevel = 'low' | 'medium' | 'high';
export type Lang = 'zh' | 'en';
export type TouchControlsMode = 'auto' | 'on' | 'off';
export type UiTheme = 'arcade' | 'comic';

export function applyTheme(theme: UiTheme): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme;
  }
}

export interface UserPrefs {
  lang: Lang;
  theme: UiTheme;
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

export type LeaderboardMode = 'survival' | 'deathmatch';

export interface LeaderboardEntry {
  id: string;
  player: string;
  mode: LeaderboardMode;
  mapId: string;
  score: number;
  kills: number;
  deaths: number;
  wave: number;
  bestCombo: number;
  createdAt: number;
}

export interface LeaderboardPlayerResult {
  name: string;
  score: number;
  kills: number;
  deaths: number;
  bestCombo: number;
}

export interface LeaderboardRun {
  id: string;
  mode: LeaderboardMode;
  mapId: string;
  wave: number;
  at: number;
  players: readonly LeaderboardPlayerResult[];
}

export const LEADERBOARD_LIMIT_PER_MODE = 50;

const PREFS_KEY = 'zombie-rush:prefs:v1';
const SCORES_KEY = 'zombie-rush:scores:v1';
const LEADERBOARD_KEY = 'zombie-rush:leaderboard:v1';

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
    theme: 'arcade',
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
      theme: parsed.theme === 'arcade' || parsed.theme === 'comic' ? parsed.theme : def.theme,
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

function nonNegativeInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(999_999_999, Math.floor(value)));
}

function safeMapId(value: unknown): string {
  return typeof value === 'string' && /^[a-z0-9_-]{1,32}$/i.test(value) ? value : 'warehouse';
}

function normalizeLeaderboardEntry(raw: unknown): LeaderboardEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<LeaderboardEntry>;
  if (r.mode !== 'survival' && r.mode !== 'deathmatch') return null;
  const id = typeof r.id === 'string' ? r.id.trim().slice(0, 80) : '';
  if (!id || typeof r.createdAt !== 'number' || !Number.isFinite(r.createdAt) || r.createdAt <= 0) return null;
  return {
    id,
    player: sanitizePlayerName(r.player, 'P1'),
    mode: r.mode,
    mapId: safeMapId(r.mapId),
    score: nonNegativeInt(r.score),
    kills: nonNegativeInt(r.kills),
    deaths: nonNegativeInt(r.deaths),
    wave: r.mode === 'survival' ? nonNegativeInt(r.wave) : 0,
    bestCombo: nonNegativeInt(r.bestCombo),
    createdAt: Math.floor(r.createdAt),
  };
}

function compareLeaderboardEntries(mode: LeaderboardMode, a: LeaderboardEntry, b: LeaderboardEntry): number {
  const diff =
    mode === 'survival'
      ? b.score - a.score || b.wave - a.wave || b.kills - a.kills
      : b.kills - a.kills || b.score - a.score || a.deaths - b.deaths;
  if (diff !== 0) return diff;
  if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function sortedForMode(entries: readonly LeaderboardEntry[], mode: LeaderboardMode): LeaderboardEntry[] {
  return entries
    .filter((entry) => entry.mode === mode)
    .sort((a, b) => compareLeaderboardEntries(mode, a, b))
    .slice(0, LEADERBOARD_LIMIT_PER_MODE);
}

/**
 * Read the local leaderboard. Without a mode, both boards are returned (Survival then Deathmatch);
 * each mode is capped at LEADERBOARD_LIMIT_PER_MODE and ranked with its own rules.
 */
export function loadLeaderboard(mode?: LeaderboardMode): LeaderboardEntry[] {
  try {
    const raw = localStorage.getItem(LEADERBOARD_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const valid: LeaderboardEntry[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      const entry = normalizeLeaderboardEntry(item);
      if (!entry || seen.has(entry.id)) continue;
      seen.add(entry.id);
      valid.push(entry);
    }
    const survival = sortedForMode(valid, 'survival');
    const deathmatch = sortedForMode(valid, 'deathmatch');
    if (mode === 'survival') return survival;
    if (mode === 'deathmatch') return deathmatch;
    return [...survival, ...deathmatch];
  } catch {
    return [];
  }
}

function writeLeaderboard(entries: readonly LeaderboardEntry[]): void {
  try {
    localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(entries));
  } catch {
    // ignore storage errors
  }
}

/**
 * Persist every player's result from one completed run. Entry ids include the run id and player
 * index, so rendering the same result again or calling this twice is idempotent. Only the best
 * LEADERBOARD_LIMIT_PER_MODE entries for each mode are kept.
 */
export function recordLeaderboardRun(run: LeaderboardRun): number {
  if (!run || !Array.isArray(run.players)) return 0;
  const mode: LeaderboardMode = run.mode === 'deathmatch' ? 'deathmatch' : 'survival';
  const at = typeof run.at === 'number' && Number.isFinite(run.at) && run.at > 0 ? Math.floor(run.at) : Date.now();
  const runId =
    typeof run.id === 'string' && run.id.trim()
      ? run.id.trim().slice(0, 60)
      : `${at.toString(36)}-${mode}`;
  const mapId = safeMapId(run.mapId);
  const wave = mode === 'survival' ? nonNegativeInt(run.wave) : 0;

  const existing = loadLeaderboard();
  const existingIds = new Set(existing.map((entry) => entry.id));
  const fresh: LeaderboardEntry[] = [];
  run.players.forEach((player, index) => {
    if (!player || typeof player !== 'object') return;
    fresh.push({
      id: `${runId}:${index}`,
      player: sanitizePlayerName(player.name, `P${index + 1}`),
      mode,
      mapId,
      score: nonNegativeInt(player.score),
      kills: nonNegativeInt(player.kills),
      deaths: nonNegativeInt(player.deaths),
      wave,
      bestCombo: nonNegativeInt(player.bestCombo),
      createdAt: at,
    });
  });
  if (fresh.length === 0) return 0;

  const newIds = new Set(fresh.filter((entry) => !existingIds.has(entry.id)).map((entry) => entry.id));
  const byId = new Map(existing.map((entry) => [entry.id, entry]));
  for (const entry of fresh) byId.set(entry.id, entry);
  const all = [...byId.values()];
  const kept = [...sortedForMode(all, 'survival'), ...sortedForMode(all, 'deathmatch')];
  writeLeaderboard(kept);
  const keptIds = new Set(kept.map((entry) => entry.id));
  return [...newIds].filter((id) => keptIds.has(id)).length;
}

/** Remove every locally stored leaderboard entry, or just one mode's board. */
export function clearLeaderboard(mode?: LeaderboardMode): void {
  if (!mode) {
    try {
      localStorage.removeItem(LEADERBOARD_KEY);
    } catch {
      // ignore storage errors
    }
    return;
  }
  writeLeaderboard(loadLeaderboard().filter((entry) => entry.mode !== mode));
}

const CLIENT_TOKEN_KEY = 'zombie-rush:client-token:v1';

/**
 * Stable per-browser identifier sent in MSG_HELLO so a player who dropped out
 * mid-game (e.g. mobile background kill or tab reload) can reconnect and reclaim
 * their weapon unlocks and score.
 */
export function getOrCreateClientToken(): string {
  try {
    const existing = localStorage.getItem(CLIENT_TOKEN_KEY)?.trim() ?? '';
    if (existing.length >= 8 && existing.length <= 64) return existing;
  } catch {
    // ignore storage errors
  }
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  try {
    localStorage.setItem(CLIENT_TOKEN_KEY, token);
  } catch {
    // ignore storage errors
  }
  return token;
}
