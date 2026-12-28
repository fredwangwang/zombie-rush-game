/**
 * Best-effort trigger for Chrome's Local Network Access (LNA) permission prompt
 * (Chrome 142+ `local-network-access`, split into `local-network` in Chrome 145+).
 *
 * Without this permission on HTTPS origins, Chrome blocks WebRTC ICE `host`
 * candidate checks to LAN peers and silently falls back to the remote TURN relay.
 */

const PERMISSION_NAMES = ['local-network', 'local-network-access'] as const;
const PROBE_URL = 'http://10.255.255.254/';
const DEFAULT_TIMEOUT_MS = 8000;
const POST_DECISION_ABORT_MS = 100;

interface PermissionStatusLike {
  state: PermissionState;
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
}

async function queryLocalNetworkPermission(): Promise<PermissionStatusLike | null> {
  const permissions = globalThis.navigator?.permissions;
  if (!permissions || typeof permissions.query !== 'function') return null;
  for (const name of PERMISSION_NAMES) {
    try {
      return (await permissions.query({ name: name as PermissionName })) as PermissionStatusLike;
    } catch {
      // Browser does not recognize this permission name; try the next alias.
    }
  }
  return null;
}

export interface LocalNetworkRequestOptions {
  /** Max time (ms) to wait for the user to respond before continuing anyway. */
  timeoutMs?: number;
}

/**
 * If the browser supports Local Network Access permissions and the state is still
 * `'prompt'`, sends a lightweight `no-cors` probe to a private RFC 1918 address so
 * Chrome displays its native permission dialog before WebRTC ICE negotiation runs.
 *
 * Resolves quickly as a no-op when:
 * - not in a secure context (plain `http://` dev/LAN origins),
 * - the browser does not implement the permission API/name,
 * - permission is already `'granted'` or `'denied'`.
 */
export async function requestLocalNetworkPermission(options: LocalNetworkRequestOptions = {}): Promise<void> {
  if (typeof window === 'undefined' || !window.isSecureContext) return;
  if (typeof fetch !== 'function') return;

  const status = await queryLocalNetworkPermission();
  if (!status || status.state !== 'prompt') return;

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  let decisionTimer: ReturnType<typeof setTimeout> | null = null;
  const timeoutTimer = setTimeout(() => controller.abort(), timeoutMs);

  const onChange = (): void => {
    if (status.state === 'prompt' || decisionTimer !== null) return;
    // Once the user answers the prompt, abort shortly after so unreachable subnets
    // (e.g. 10.x.x.x / 192.168.1.x) do not stall joining until TCP timeout.
    decisionTimer = setTimeout(() => controller.abort(), POST_DECISION_ABORT_MS);
  };

  status.addEventListener('change', onChange);
  try {
    // Omit Chrome-specific `targetAddressSpace` so the browser classifies 10.255.255.254
    // according to its own LNA/PNA rules across versions.
    await fetch(PROBE_URL, {
      method: 'HEAD',
      mode: 'no-cors',
      cache: 'no-store',
      signal: controller.signal,
    });
  } catch {
    // Expected when aborted, denied, or when 10.255.255.254 is unreachable.
  } finally {
    clearTimeout(timeoutTimer);
    if (decisionTimer !== null) clearTimeout(decisionTimer);
    status.removeEventListener('change', onChange);
  }
}
