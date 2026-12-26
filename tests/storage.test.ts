import { afterEach, describe, expect, it } from 'vitest';
import {
  LEADERBOARD_LIMIT_PER_MODE,
  clearLeaderboard,
  defaultPrefs,
  loadLeaderboard,
  loadPrefs,
  recordLeaderboardRun,
  savePrefs,
  type LeaderboardRun,
  type UserPrefs,
} from '../src/storage';

const memory = new Map<string, string>();
const storageStub = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => {
    memory.set(key, String(value));
  },
  removeItem: (key: string) => {
    memory.delete(key);
  },
  clear: () => memory.clear(),
};

const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;

function installStorage(): void {
  (globalThis as { localStorage?: unknown }).localStorage = storageStub;
}

afterEach(() => {
  memory.clear();
  (globalThis as { localStorage?: unknown }).localStorage = prevStorage;
});

describe('player name preferences', () => {
  it('defaults to blank names so slots fall back to P1..P4', () => {
    expect(defaultPrefs().names).toEqual(['', '', '', '']);
  });

  it('migrates prefs saved before custom names existed', () => {
    installStorage();
    storageStub.setItem('zombie-rush:prefs:v1', JSON.stringify({ quality: 'low', names: undefined }));
    const loaded = loadPrefs();
    expect(loaded.quality).toBe('low');
    expect(loaded.names).toEqual(['', '', '', '']);
  });

  it('loads sanitized names padded to four and round-trips them', () => {
    installStorage();
    storageStub.setItem(
      'zombie-rush:prefs:v1',
      JSON.stringify({ names: ['  Nova  ', 'x'.repeat(30), '  ', '玩家三号'] }),
    );
    const loaded = loadPrefs();
    expect(loaded.names).toEqual(['Nova', 'x'.repeat(16), '', '玩家三号']);

    const custom: UserPrefs = { ...loaded, names: ['Alice', 'Bob', '', ''] };
    savePrefs(custom);
    expect(loadPrefs().names).toEqual(['Alice', 'Bob', '', '']);
  });
});

describe('ui theme preference', () => {
  it('defaults to arcade, round-trips comic, and falls back on invalid values', () => {
    installStorage();
    expect(defaultPrefs().theme).toBe('arcade');

    savePrefs({ ...defaultPrefs(), theme: 'comic' });
    expect(loadPrefs().theme).toBe('comic');

    storageStub.setItem('zombie-rush:prefs:v1', JSON.stringify({ theme: 'neon-slop' }));
    expect(loadPrefs().theme).toBe('arcade');
  });
});

function run(overrides: Partial<LeaderboardRun> = {}): LeaderboardRun {
  return {
    id: 'run-1',
    mode: 'survival',
    mapId: 'warehouse',
    wave: 7,
    at: 1_700_000_000_000,
    players: [],
    ...overrides,
  };
}

describe('local leaderboard', () => {
  it('records every player and ranks Survival by score/wave and Deathmatch by kills', () => {
    installStorage();
    recordLeaderboardRun(
      run({
        players: [
          { name: 'Alice', score: 1200, kills: 32, deaths: 1, bestCombo: 18 },
          { name: 'Bob', score: 900, kills: 20, deaths: 2, bestCombo: 12 },
        ],
      }),
    );
    recordLeaderboardRun(
      run({
        id: 'run-2',
        mode: 'survival',
        wave: 11,
        players: [{ name: 'Carol', score: 1200, kills: 15, deaths: 0, bestCombo: 9 }],
      }),
    );
    recordLeaderboardRun(
      run({
        id: 'run-3',
        mode: 'deathmatch',
        mapId: 'arena',
        wave: 0,
        players: [
          { name: 'Cy', score: 450, kills: 9, deaths: 4, bestCombo: 8 },
          { name: 'Dee', score: 700, kills: 9, deaths: 6, bestCombo: 11 },
          { name: 'Eve', score: 200, kills: 2, deaths: 8, bestCombo: 3 },
        ],
      }),
    );

    expect(loadLeaderboard('survival').map((e) => [e.player, e.wave])).toEqual([
      ['Carol', 11],
      ['Alice', 7],
      ['Bob', 7],
    ]);
    expect(loadLeaderboard('deathmatch').map((e) => e.player)).toEqual(['Dee', 'Cy', 'Eve']);
    expect(loadLeaderboard().map((e) => e.mode)).toEqual([
      'survival',
      'survival',
      'survival',
      'deathmatch',
      'deathmatch',
      'deathmatch',
    ]);
  });

  it('is idempotent for a repeated run id and sanitizes stored names/counts', () => {
    installStorage();
    const results = [
      { name: '  \u0000Rook\u200b  ', score: 42.9, kills: -3, deaths: 2.8, bestCombo: 7 },
    ];
    expect(recordLeaderboardRun(run({ players: results }))).toBe(1);
    expect(recordLeaderboardRun(run({ players: results }))).toBe(0);

    const entries = loadLeaderboard('survival');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      id: 'run-1:0',
      player: 'Rook',
      score: 42,
      kills: 0,
      deaths: 2,
      bestCombo: 7,
    });
  });

  it('keeps the best 50 entries per mode without letting one board evict the other', () => {
    installStorage();
    storageStub.setItem(
      'zombie-rush:leaderboard:v1',
      JSON.stringify(
        Array.from({ length: 60 }, (_, i) => ({
          id: `old-survival-${i}`,
          player: `S${i}`,
          mode: 'survival',
          mapId: 'warehouse',
          score: i,
          kills: i,
          deaths: 0,
          wave: 1,
          bestCombo: i,
          createdAt: 1_700_000_000_000 + i,
        })),
      ),
    );
    recordLeaderboardRun(
      run({
        id: 'dm-run',
        mode: 'deathmatch',
        players: [{ name: 'Duelist', score: 10, kills: 1, deaths: 0, bestCombo: 1 }],
      }),
    );
    recordLeaderboardRun(
      run({
        id: 'new-survival',
        mode: 'survival',
        players: [{ name: 'Top', score: 999, kills: 99, deaths: 0, bestCombo: 99 }],
      }),
    );

    const survival = loadLeaderboard('survival');
    const deathmatch = loadLeaderboard('deathmatch');
    expect(survival).toHaveLength(LEADERBOARD_LIMIT_PER_MODE);
    expect(deathmatch).toHaveLength(1);
    expect(survival[0].player).toBe('Top');
    expect(survival.some((e) => e.id === 'old-survival-0')).toBe(false);
    expect(deathmatch[0].player).toBe('Duelist');
  });

  it('drops malformed rows and falls back safely for corrupt map ids', () => {
    installStorage();
    storageStub.setItem(
      'zombie-rush:leaderboard:v1',
      JSON.stringify([
        null,
        { id: 'bad-mode', mode: 'test', createdAt: 10 },
        { id: 'no-date', mode: 'survival' },
        {
          id: 'valid',
          player: '',
          mode: 'survival',
          mapId: '<script>',
          score: 'lots',
          kills: -1,
          deaths: 5,
          wave: 3,
          bestCombo: 2,
          createdAt: 10,
        },
      ]),
    );
    const entries = loadLeaderboard();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      id: 'valid',
      player: 'P1',
      mapId: 'warehouse',
      score: 0,
      kills: 0,
      deaths: 5,
      wave: 3,
    });
  });

  it('can clear one mode or the whole board', () => {
    installStorage();
    recordLeaderboardRun(
      run({
        players: [{ name: 'Alice', score: 10, kills: 1, deaths: 0, bestCombo: 1 }],
      }),
    );
    recordLeaderboardRun(
      run({
        id: 'dm',
        mode: 'deathmatch',
        players: [{ name: 'Bob', score: 20, kills: 2, deaths: 1, bestCombo: 2 }],
      }),
    );
    clearLeaderboard('survival');
    expect(loadLeaderboard('survival')).toHaveLength(0);
    expect(loadLeaderboard('deathmatch')).toHaveLength(1);
    clearLeaderboard();
    expect(loadLeaderboard()).toEqual([]);
  });
});
