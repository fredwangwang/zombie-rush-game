import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserPrefs } from '../src/storage';
import type { SignalingState } from '../src/net/PeerTransport';

type Listener = (...args: unknown[]) => void;

class MockPeer {
  static instances: MockPeer[] = [];

  id: string;
  open = false;
  disconnected = false;
  destroyed = false;
  socket: { _socket: { readyState: number } | null } = { _socket: { readyState: 1 } };
  reconnectCalls = 0;
  disconnectCalls = 0;
  destroyCalls = 0;

  private listeners = new Map<string, Listener[]>();

  constructor(idOrOpts?: unknown) {
    this.id = typeof idOrOpts === 'string' ? idOrOpts : 'mock-client';
    MockPeer.instances.push(this);
  }

  on(event: string, fn: Listener): this {
    const list = this.listeners.get(event) ?? [];
    list.push(fn);
    this.listeners.set(event, list);
    return this;
  }

  emit(event: string, ...args: unknown[]): void {
    const list = this.listeners.get(event) ?? [];
    for (const fn of list) fn(...args);
  }

  disconnect(): void {
    if (this.disconnected) return;
    this.disconnectCalls++;
    this.disconnected = true;
    this.open = false;
    this.emit('disconnected', this.id);
  }

  reconnect(): void {
    this.reconnectCalls++;
    this.disconnected = false;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyCalls++;
    this.destroyed = true;
    this.disconnected = true;
    this.open = false;
    this.emit('close');
  }
}

vi.mock('peerjs', () => ({ default: MockPeer }));

const PREFS = {
  peerHost: '',
  peerPort: '',
  peerPath: '',
  turnUrl: '',
  turnUser: '',
  turnPass: '',
} as UserPrefs;

describe('PeerTransport signaling reconnect', () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevWebSocket = (globalThis as { WebSocket?: unknown }).WebSocket;

  beforeEach(() => {
    MockPeer.instances = [];
    vi.useFakeTimers();
    (globalThis as { window: unknown }).window = globalThis;
    (globalThis as { WebSocket: unknown }).WebSocket = { OPEN: 1, CLOSED: 3 };
  });

  afterEach(() => {
    vi.useRealTimers();
    (globalThis as { window?: unknown }).window = prevWindow;
    (globalThis as { WebSocket?: unknown }).WebSocket = prevWebSocket;
  });

  it('reconnects automatically with backoff after signaling disconnect and recovers to connected', async () => {
    const { PeerTransport } = await import('../src/net/PeerTransport');
    const states: SignalingState[] = [];
    const errors: string[] = [];

    const promise = PeerTransport.createHost('ABC234', PREFS, (m) => errors.push(m), (s) => states.push(s));
    const peer = MockPeer.instances[0];
    peer.open = true;
    peer.emit('open', peer.id);
    const tr = await promise;

    expect(tr.getSignalingState()).toBe('connected');

    // Simulate mobile OS dropping the signaling WebSocket in background.
    peer.disconnect();
    expect(tr.getSignalingState()).toBe('reconnecting');
    expect(states).toEqual(['reconnecting']);

    // First reconnect attempt fires after 1000ms.
    vi.advanceTimersByTime(1000);
    expect(peer.reconnectCalls).toBe(1);

    // Server temporarily reports unavailable-id and disconnects again.
    peer.emit('error', { type: 'unavailable-id', message: 'ID taken' });
    peer.disconnect();
    expect(errors).toEqual([]);

    // Second attempt uses 2000ms backoff.
    vi.advanceTimersByTime(1999);
    expect(peer.reconnectCalls).toBe(1);
    vi.advanceTimersByTime(1);
    expect(peer.reconnectCalls).toBe(2);

    // Server accepts the reconnected peer.
    peer.open = true;
    peer.emit('open', peer.id);
    expect(tr.getSignalingState()).toBe('connected');
    expect(states).toEqual(['reconnecting', 'connected']);

    tr.close();
  });

  it('marks signaling disconnected after exhausting retries and allows manual ensureConnected()', async () => {
    const { PeerTransport } = await import('../src/net/PeerTransport');
    const states: SignalingState[] = [];

    const promise = PeerTransport.createHost('XYZ789', PREFS, undefined, (s) => states.push(s));
    const peer = MockPeer.instances[0];
    peer.open = true;
    peer.emit('open', peer.id);
    const tr = await promise;

    peer.disconnect();
    for (const delay of [1000, 2000, 4000, 8000, 12000]) {
      vi.advanceTimersByTime(delay);
      peer.disconnect();
    }
    expect(peer.reconnectCalls).toBe(5);
    expect(tr.getSignalingState()).toBe('disconnected');

    // Returning to foreground / tapping Reconnect restarts immediately.
    expect(tr.ensureConnected(false)).toBe(true);
    expect(tr.getSignalingState()).toBe('reconnecting');
    vi.advanceTimersByTime(200);
    expect(peer.reconnectCalls).toBe(6);

    tr.close();
  });

  it('forces a fresh signaling socket on ensureConnected(true) for suspected half-open sockets', async () => {
    const { PeerTransport } = await import('../src/net/PeerTransport');

    const promise = PeerTransport.createHost('HALF12', PREFS);
    const peer = MockPeer.instances[0];
    peer.open = true;
    peer.emit('open', peer.id);
    const tr = await promise;

    // Socket still appears OPEN, but app resumed after a long background suspend.
    expect(tr.ensureConnected(true)).toBe(true);
    expect(peer.disconnectCalls).toBe(1);
    expect(tr.getSignalingState()).toBe('reconnecting');

    // A duplicate pageshow right after visibilitychange does not disturb the 200ms timer.
    expect(tr.ensureConnected(true)).toBe(true);
    vi.advanceTimersByTime(200);
    expect(peer.reconnectCalls).toBe(1);

    tr.close();
  });

  it('returns false from ensureConnected() once the underlying Peer is destroyed', async () => {
    const { PeerTransport } = await import('../src/net/PeerTransport');
    const states: SignalingState[] = [];

    const promise = PeerTransport.createHost('DEAD99', PREFS, undefined, (s) => states.push(s));
    const peer = MockPeer.instances[0];
    peer.open = true;
    peer.emit('open', peer.id);
    const tr = await promise;

    peer.destroy();
    expect(tr.getSignalingState()).toBe('disconnected');
    expect(tr.ensureConnected(true)).toBe(false);

    tr.close();
  });

  it('cancels pending reconnect timers when closed', async () => {
    const { PeerTransport } = await import('../src/net/PeerTransport');

    const promise = PeerTransport.createHost('STOP01', PREFS);
    const peer = MockPeer.instances[0];
    peer.open = true;
    peer.emit('open', peer.id);
    const tr = await promise;

    peer.disconnect();
    tr.close();
    vi.advanceTimersByTime(30000);
    expect(peer.reconnectCalls).toBe(0);
  });
});
