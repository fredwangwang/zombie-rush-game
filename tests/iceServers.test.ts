import { describe, expect, it } from 'vitest';
import {
  buildIceServers,
  DEFAULT_STUN_URLS,
  PUBLIC_TURN_CREDENTIAL,
  PUBLIC_TURN_URLS,
  PUBLIC_TURN_USERNAME,
  splitTurnUrls,
} from '../src/net/iceServers';

function urlsOf(server: RTCIceServer): string[] {
  return Array.isArray(server.urls) ? server.urls : [server.urls];
}

describe('buildIceServers', () => {
  it('always includes STUN plus the public TURN relay fallback (UDP, TCP and TLS/443)', () => {
    const servers = buildIceServers({ turnUrl: '', turnUser: '', turnPass: '' });
    const allUrls = servers.flatMap(urlsOf);

    for (const url of DEFAULT_STUN_URLS) expect(allUrls).toContain(url);
    for (const url of PUBLIC_TURN_URLS) expect(allUrls).toContain(url);
    expect(PUBLIC_TURN_URLS.some((u) => u.startsWith('turns:') && u.includes(':443'))).toBe(true);

    const relay = servers.find((s) => urlsOf(s).includes('turns:turn.evan-brass.net:443?transport=tcp'));
    expect(relay?.username).toBe(PUBLIC_TURN_USERNAME);
    expect(relay?.credential).toBe(PUBLIC_TURN_CREDENTIAL);
    expect(urlsOf(relay!)).toContain('turn:turn.evan-brass.net');
    expect(urlsOf(relay!)).toContain('turn:turn.evan-brass.net?transport=tcp');
  });

  it('appends comma/whitespace separated custom TURN urls with credentials and keeps the relay fallback', () => {
    const servers = buildIceServers({
      turnUrl: 'turn:my-turn.example:3478, turns:my-turn.example:443?transport=tcp',
      turnUser: ' alice ',
      turnPass: ' s3cret ',
    });
    const custom = servers.find((s) => urlsOf(s).includes('turn:my-turn.example:3478'));
    expect(custom).toBeDefined();
    expect(urlsOf(custom!).sort()).toEqual(['turn:my-turn.example:3478', 'turns:my-turn.example:443?transport=tcp'].sort());
    expect(custom!.username).toBe('alice');
    expect(custom!.credential).toBe('s3cret');

    const allUrls = servers.flatMap(urlsOf);
    expect(allUrls).toContain('turn:turn.evan-brass.net');
    expect(allUrls).toContain('stun:stun.l.google.com:19302');
  });

  it('omits empty credentials and deduplicates URLs across entries', () => {
    const servers = buildIceServers({
      turnUrl: 'turn:my-turn.example:3478 turn:my-turn.example:3478, TURN:my-turn.example:3478?transport=tcp',
      turnUser: '',
      turnPass: '',
    });
    const custom = servers.find((s) => urlsOf(s).includes('turn:my-turn.example:3478'));
    expect(custom).toBeDefined();
    expect('username' in custom!).toBe(false);
    expect('credential' in custom!).toBe(false);
    expect(urlsOf(custom!)).toEqual(['turn:my-turn.example:3478', 'TURN:my-turn.example:3478?transport=tcp']);

    const allUrls = servers.flatMap(urlsOf).map((u) => u.toLowerCase());
    expect(new Set(allUrls).size).toBe(allUrls.length);

    // A custom TURN that repeats the built-in relay must not duplicate it.
    const repeated = buildIceServers({ turnUrl: 'turn:turn.evan-brass.net', turnUser: 'user', turnPass: 'password' });
    const relayUrls = repeated.flatMap(urlsOf).filter((u) => u.includes('turn.evan-brass.net'));
    expect(relayUrls.length).toBe(PUBLIC_TURN_URLS.length);
  });

  it('splits user-entered TURN lists and tolerates empty input', () => {
    expect(splitTurnUrls('')).toEqual([]);
    expect(splitTurnUrls('  , ; \n')).toEqual([]);
    expect(splitTurnUrls('turn:a:3478, turns:b:443?transport=tcp; turn:c:80')).toEqual([
      'turn:a:3478',
      'turns:b:443?transport=tcp',
      'turn:c:80',
    ]);
    const defaults = buildIceServers();
    expect(defaults.flatMap(urlsOf)).toContain('turn:turn.evan-brass.net');
  });
});
