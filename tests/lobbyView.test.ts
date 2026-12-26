import { describe, expect, it } from 'vitest';
import type { LobbySnapshot } from '../src/net/protocol';
import { DEFAULT_SETTINGS } from '../src/sim/types';
import { extractRoomCode, sameLobbyView } from '../src/ui/lobby';

function makeLobby(): LobbySnapshot {
  return {
    code: 'ABC234',
    settings: { ...DEFAULT_SETTINGS },
    players: [
      {
        id: 1,
        slot: 0,
        name: 'Host',
        peerId: 'host',
        isHost: true,
        pingMs: 0,
        appearance: { color: 0, hat: 0, hatColor: 0, face: 0, skin: 0, gear: 0 },
      },
      {
        id: 2,
        slot: 1,
        name: 'Guest',
        peerId: 'peer-2',
        isHost: false,
        pingMs: 40,
        appearance: { color: 1, hat: 1, hatColor: 1, face: 1, skin: 2, gear: 0 },
      },
    ],
    started: false,
  };
}

describe('extractRoomCode', () => {
  it('extracts room codes from invite links and plain codes', () => {
    expect(extractRoomCode('https://example.com/game/#join=ABC234')).toBe('ABC234');
    expect(extractRoomCode('https://example.com/game/?join=xyz789')).toBe('XYZ789');
    expect(extractRoomCode('#join=ab12')).toBe('AB12');
    expect(extractRoomCode('  AbC234  ')).toBe('ABC234');
  });

  it('rejects unrelated text', () => {
    expect(extractRoomCode('join my room')).toBe('');
    expect(extractRoomCode('https://example.com/game/')).toBe('');
  });
});

describe('sameLobbyView', () => {
  it('ignores measured ping changes so ping-only snapshots never rebuild the lobby DOM', () => {
    const prev = makeLobby();
    const next = makeLobby();
    next.players[1].pingMs = 123;
    next.players[0].pingMs = 7;
    expect(sameLobbyView(prev, next)).toBe(true);
  });

  it('detects roster changes that affect the rendered lobby', () => {
    const prev = makeLobby();

    const renamed = makeLobby();
    renamed.players[1].name = 'Guest2';
    expect(sameLobbyView(prev, renamed)).toBe(false);

    const recolored = makeLobby();
    recolored.players[1].appearance!.color = 4;
    expect(sameLobbyView(prev, recolored)).toBe(false);

    const extraPlayer = makeLobby();
    extraPlayer.players.push({ ...extraPlayer.players[1], id: 3, slot: 2, name: 'Third' });
    expect(sameLobbyView(prev, extraPlayer)).toBe(false);
  });

  it('detects settings, started and room-code changes', () => {
    const prev = makeLobby();

    const friendlyFire = makeLobby();
    friendlyFire.settings.friendlyFire = true;
    expect(sameLobbyView(prev, friendlyFire)).toBe(false);

    const started = makeLobby();
    started.started = true;
    expect(sameLobbyView(prev, started)).toBe(false);

    const code = makeLobby();
    code.code = 'XYZ789';
    expect(sameLobbyView(prev, code)).toBe(false);
  });

  it('treats a missing lobby as a view change', () => {
    expect(sameLobbyView(null, makeLobby())).toBe(false);
    expect(sameLobbyView(makeLobby(), null)).toBe(false);
    expect(sameLobbyView(null, null)).toBe(true);
  });
});
