import { afterEach, describe, expect, it } from 'vitest';
import { defaultPrefs, loadPrefs, savePrefs, type UserPrefs } from '../src/storage';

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
