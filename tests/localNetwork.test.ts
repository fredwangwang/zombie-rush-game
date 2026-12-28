import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestLocalNetworkPermission } from '../src/net/localNetwork';

function makePermissionStatus(initial: PermissionState) {
  let listener: (() => void) | null = null;
  const status = {
    state: initial,
    addEventListener: vi.fn((type: string, fn: () => void) => {
      if (type === 'change') listener = fn;
    }),
    removeEventListener: vi.fn((type: string, fn: () => void) => {
      if (type === 'change' && listener === fn) listener = null;
    }),
    setState(next: PermissionState) {
      status.state = next;
      listener?.();
    },
  };
  return status;
}

describe('requestLocalNetworkPermission', () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevNavigator = (globalThis as { navigator?: unknown }).navigator;
  const prevFetch = globalThis.fetch;

  beforeEach(() => {
    vi.useFakeTimers();
    Object.defineProperty(globalThis, 'window', {
      value: { isSecureContext: true },
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(globalThis, 'window', {
      value: prevWindow,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'navigator', {
      value: prevNavigator,
      configurable: true,
      writable: true,
    });
    globalThis.fetch = prevFetch;
  });

  it('does nothing outside a secure context', async () => {
    Object.defineProperty(globalThis, 'window', {
      value: { isSecureContext: false },
      configurable: true,
      writable: true,
    });
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as typeof fetch;

    await requestLocalNetworkPermission();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('does nothing when the browser does not support LNA permission names', async () => {
    const query = vi.fn().mockRejectedValue(new TypeError('Unknown permission'));
    Object.defineProperty(globalThis, 'navigator', {
      value: { permissions: { query } },
      configurable: true,
      writable: true,
    });
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as typeof fetch;

    await requestLocalNetworkPermission();
    expect(query).toHaveBeenCalledTimes(2);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('skips probing when already granted or denied', async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as typeof fetch;

    for (const state of ['granted', 'denied'] as const) {
      const status = makePermissionStatus(state);
      Object.defineProperty(globalThis, 'navigator', {
        value: { permissions: { query: vi.fn().mockResolvedValue(status) } },
        configurable: true,
        writable: true,
      });
      await requestLocalNetworkPermission();
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('falls back to local-network-access and aborts shortly after user grants', async () => {
    const status = makePermissionStatus('prompt');
    const query = vi.fn(({ name }: { name: string }) => {
      if (name === 'local-network') return Promise.reject(new TypeError('Unsupported'));
      return Promise.resolve(status);
    });
    Object.defineProperty(globalThis, 'navigator', {
      value: { permissions: { query } },
      configurable: true,
      writable: true,
    });

    const fetchSpy = vi.fn((_url: string, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const done = requestLocalNetworkPermission({ timeoutMs: 8000 });
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));

    expect(fetchSpy).toHaveBeenCalledWith(
      'http://10.255.255.254/',
      expect.objectContaining({
        method: 'HEAD',
        mode: 'no-cors',
        cache: 'no-store',
      }),
    );

    status.setState('granted');
    await vi.advanceTimersByTimeAsync(150);
    await done;
    expect(status.removeEventListener).toHaveBeenCalledTimes(1);
  });

  it('times out cleanly if the prompt is ignored', async () => {
    const status = makePermissionStatus('prompt');
    Object.defineProperty(globalThis, 'navigator', {
      value: { permissions: { query: vi.fn().mockResolvedValue(status) } },
      configurable: true,
      writable: true,
    });

    const fetchSpy = vi.fn((_url: string, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const done = requestLocalNetworkPermission({ timeoutMs: 3000 });
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));

    await vi.advanceTimersByTimeAsync(3000);
    await done;
    expect(status.removeEventListener).toHaveBeenCalledTimes(1);
  });
});
