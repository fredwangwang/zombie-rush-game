import type { UserPrefs } from '../storage';

/**
 * Public STUN servers: let each peer discover its own public address so two
 * peers on different networks can try to punch a direct UDP path to each other.
 */
export const DEFAULT_STUN_URLS = [
  'stun:stun.l.google.com:19302',
  'stun:stun.cloudflare.com:3478',
  'stun:global.stun.twilio.com:3478',
] as const;

/**
 * Free community TURN relay (https://github.com/evan-brass/swbrd, best effort,
 * no account required). STUN alone only works when NAT hole punching succeeds;
 * behind symmetric NAT / CGNAT the relay is the only way to connect across
 * networks, so it is enabled by default. UDP, TCP and TURN-over-TLS on 443 are
 * included so UDP-blocking firewalls still have a path.
 */
export const PUBLIC_TURN_URLS = [
  'turn:turn.evan-brass.net',
  'turn:turn.evan-brass.net?transport=tcp',
  'turns:turn.evan-brass.net:443?transport=tcp',
] as const;

export const PUBLIC_TURN_USERNAME = 'user';
export const PUBLIC_TURN_CREDENTIAL = 'password';

/** Split a user-entered TURN list (`turn:a:3478, turns:b:443?transport=tcp`) into URLs. */
export function splitTurnUrls(raw: string): string[] {
  return (raw ?? '')
    .split(/[\s,;]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function addServer(
  servers: RTCIceServer[],
  seen: Set<string>,
  urls: readonly string[],
  username?: string,
  credential?: string,
): void {
  const fresh: string[] = [];
  for (const url of urls) {
    const trimmed = url.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    fresh.push(trimmed);
  }
  if (fresh.length === 0) return;
  const server: RTCIceServer = { urls: fresh };
  if (username) server.username = username;
  if (credential) server.credential = credential;
  servers.push(server);
}

/**
 * ICE server list for PeerJS / RTCPeerConnection: STUN discovery first, then
 * the built-in public TURN relay, then any custom TURN servers from settings.
 * Direct (host/srflx) candidate pairs are still preferred by ICE; the relay is
 * only used when no direct path exists.
 */
export function buildIceServers(turn: Partial<Pick<UserPrefs, 'turnUrl' | 'turnUser' | 'turnPass'>> = {}): RTCIceServer[] {
  const servers: RTCIceServer[] = [];
  const seen = new Set<string>();

  for (const url of DEFAULT_STUN_URLS) addServer(servers, seen, [url]);
  addServer(servers, seen, PUBLIC_TURN_URLS, PUBLIC_TURN_USERNAME, PUBLIC_TURN_CREDENTIAL);

  const customUrls = splitTurnUrls(turn.turnUrl ?? '');
  if (customUrls.length > 0) {
    addServer(
      servers,
      seen,
      customUrls,
      (turn.turnUser ?? '').trim() || undefined,
      (turn.turnPass ?? '').trim() || undefined,
    );
  }

  return servers;
}
