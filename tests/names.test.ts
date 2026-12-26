import { describe, expect, it } from 'vitest';
import { MAX_PLAYER_NAME_LENGTH, cleanPlayerName, sanitizePlayerName } from '../src/net/names';

describe('player names', () => {
  it('trims, collapses whitespace and strips control / invisible format characters', () => {
    expect(cleanPlayerName('  Alice   Smith  ')).toBe('Alice Smith');
    expect(cleanPlayerName('Bad\u0000Name')).toBe('Bad Name');
    expect(cleanPlayerName('Zero\u200bWidth')).toBe('Zero Width');
    expect(cleanPlayerName('RTL\u202eOverride')).toBe('RTL Override');
    expect(cleanPlayerName('Line\nBreak')).toBe('Line Break');
  });

  it('caps names at the max length by code point (emoji stay intact)', () => {
    const long = 'a'.repeat(MAX_PLAYER_NAME_LENGTH + 10);
    expect(cleanPlayerName(long)).toHaveLength(MAX_PLAYER_NAME_LENGTH);

    const emoji = '😀'.repeat(MAX_PLAYER_NAME_LENGTH + 2);
    expect(Array.from(cleanPlayerName(emoji))).toHaveLength(MAX_PLAYER_NAME_LENGTH);
    expect(cleanPlayerName(emoji)).toBe('😀'.repeat(MAX_PLAYER_NAME_LENGTH));
  });

  it('falls back when the name is blank or not a string', () => {
    expect(cleanPlayerName('   ')).toBe('');
    expect(cleanPlayerName(undefined)).toBe('');
    expect(sanitizePlayerName('   ', 'P2')).toBe('P2');
    expect(sanitizePlayerName(42, 'P3')).toBe('P3');
    expect(sanitizePlayerName('', '')).toBe('P1');
    expect(sanitizePlayerName('  Nova  ')).toBe('Nova');
  });

  it('also sanitizes the fallback so remote names cannot bypass the limit', () => {
    const fallback = 'x'.repeat(MAX_PLAYER_NAME_LENGTH + 5);
    expect(sanitizePlayerName('', fallback)).toHaveLength(MAX_PLAYER_NAME_LENGTH);
  });
});
