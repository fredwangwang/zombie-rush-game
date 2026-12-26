/** Longest display name accepted from a local roster field or a remote peer. */
export const MAX_PLAYER_NAME_LENGTH = 16;

/** Names are sent by peers, so strip control/format characters and collapse whitespace. */
const NAME_STRIP_RE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

/**
 * Normalize a player name: single line, no invisible control/format characters, whitespace
 * collapsed, and capped at MAX_PLAYER_NAME_LENGTH code points (so an emoji is never split).
 * May return '' when the input had no visible characters.
 */
export function cleanPlayerName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.replace(NAME_STRIP_RE, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(cleaned).slice(0, MAX_PLAYER_NAME_LENGTH).join('');
}

/** Same as cleanPlayerName, but falls back to `fallback` (or 'P1') when the name is blank. */
export function sanitizePlayerName(raw: unknown, fallback = 'P1'): string {
  return cleanPlayerName(raw) || cleanPlayerName(fallback) || 'P1';
}
