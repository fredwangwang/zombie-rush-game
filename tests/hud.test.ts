import { describe, expect, it } from 'vitest';
import { formatCompactScore, orderHudPlayers } from '../src/ui/hud';
import type { Player } from '../src/sim/types';

function makePlayer(id: number, name: string): Player {
  return { id, name } as unknown as Player;
}

describe('formatCompactScore', () => {
  it('keeps small scores exact and abbreviates thousands cleanly without rounding up', () => {
    expect(formatCompactScore(0)).toBe('0');
    expect(formatCompactScore(960)).toBe('960');
    expect(formatCompactScore(999)).toBe('999');
    expect(formatCompactScore(1000)).toBe('1k');
    expect(formatCompactScore(1280)).toBe('1.2k');
    expect(formatCompactScore(2450)).toBe('2.4k');
    expect(formatCompactScore(12000)).toBe('12k');
    expect(formatCompactScore(105900)).toBe('105k');
  });
});

describe('orderHudPlayers', () => {
  it('preserves server order when prioritizeLocal is false', () => {
    const players = [makePlayer(1, 'P1'), makePlayer(2, 'P2'), makePlayer(3, 'fff')];
    const ordered = orderHudPlayers(players, [3], false);
    expect(ordered.map((p) => p.name)).toEqual(['P1', 'P2', 'fff']);
  });

  it('pins local player first in mobile single-local online co-op without dropping teammates', () => {
    const players = [makePlayer(1, 'P1'), makePlayer(2, 'P2'), makePlayer(3, 'fff')];
    const ordered = orderHudPlayers(players, [3], true);
    expect(ordered.map((p) => p.name)).toEqual(['fff', 'P1', 'P2']);
  });

  it('pins multiple local players in order ahead of remote teammates and deduplicates', () => {
    const players = [makePlayer(1, 'P1'), makePlayer(2, 'P2'), makePlayer(3, 'P3'), makePlayer(4, 'P4')];
    const ordered = orderHudPlayers(players, [4, 2, 4], true);
    expect(ordered.map((p) => p.name)).toEqual(['P4', 'P2', 'P1', 'P3']);
  });

  it('falls back to original order when localIds is empty or missing', () => {
    const players = [makePlayer(1, 'P1'), makePlayer(2, 'P2')];
    expect(orderHudPlayers(players, [], true).map((p) => p.name)).toEqual(['P1', 'P2']);
    expect(orderHudPlayers(players, [99], true).map((p) => p.name)).toEqual(['P1', 'P2']);
  });
});
