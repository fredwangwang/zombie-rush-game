import Peer, { type DataConnection, type PeerOptions } from 'peerjs';
import type { UserPrefs } from '../storage';
import { buildIceServers } from './iceServers';
import { hostPeerIdForCode, normalizeRoomCode, type Channel, type MessageHandler, type PeerHandler, type Transport } from './Transport';

interface PeerPair {
  reliable?: DataConnection;
  unreliable?: DataConnection;
  joined: boolean;
}

/** Time to wait for the PeerJS signaling socket to open. */
const SIGNALING_TIMEOUT_MS = 15000;
/** Time to wait for the WebRTC data channel (includes the TURN relay fallback). */
const CONNECTION_TIMEOUT_MS = 20000;
/** Backoff delays for automatic signaling reconnection after a background drop. */
const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 12000];
/** Short delay before reconnecting after we actively closed a stale/half-open socket. */
const FORCE_RECONNECT_DELAY_MS = 200;

export type SignalingState = 'connected' | 'reconnecting' | 'disconnected';

export type PeerConnectErrorCode =
  | 'signaling-timeout'
  | 'connection-timeout'
  | 'peer-unavailable'
  | 'unavailable-id'
  | 'webrtc'
  | 'network'
  | 'other';

/** Error carrying a stable code so the UI can show a localized explanation. */
export class PeerConnectError extends Error {
  readonly code: PeerConnectErrorCode;

  constructor(code: PeerConnectErrorCode, message: string) {
    super(message);
    this.name = 'PeerConnectError';
    this.code = code;
  }
}

function codeForPeerError(type: string | undefined): PeerConnectErrorCode {
  switch (type) {
    case 'peer-unavailable':
      return 'peer-unavailable';
    case 'unavailable-id':
      return 'unavailable-id';
    case 'webrtc':
      return 'webrtc';
    case 'network':
    case 'socket-error':
    case 'socket-closed':
    case 'server-error':
      return 'network';
    default:
      return 'other';
  }
}

function buildPeerOptions(prefs: UserPrefs): PeerOptions {
  const opts: PeerOptions = {
    // Passing `config` replaces PeerJS's own (now-dead) default TURN list, so the
    // STUN + public TURN relay list must be built explicitly for cross-network play.
    config: { iceServers: buildIceServers(prefs) },
  };
  if (prefs.peerHost.trim()) {
    opts.host = prefs.peerHost.trim();
    if (prefs.peerPort.trim()) opts.port = Number(prefs.peerPort.trim());
    if (prefs.peerPath.trim()) opts.path = prefs.peerPath.trim();
  }
  return opts;
}

async function toBytes(data: unknown): Promise<Uint8Array | null> {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    return new Uint8Array(await data.arrayBuffer());
  }
  return null;
}

/**
 * WebRTC P2P transport backed by PeerJS.
 * Opens two DataChannels per peer: `rel` (ordered/reliable) and `unrel` (unordered/unreliable),
 * both using `serialization: 'raw'` for compact binary payloads.
 */
export class PeerTransport implements Transport {
  id = '';
  private peer: Peer;
  private pairs = new Map<string, PeerPair>();
  private msgHandlers = new Set<MessageHandler>();
  private joinHandlers = new Set<PeerHandler>();
  private leaveHandlers = new Set<PeerHandler>();
  private closed = false;
  private signalingState: SignalingState = 'connected';
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private lifecycleAttached = false;
  private onError?: (msg: string) => void;
  private onSignalingState?: (state: SignalingState) => void;

  private constructor(peer: Peer, onError?: (msg: string) => void, onSignalingState?: (state: SignalingState) => void) {
    this.peer = peer;
    this.onError = onError;
    this.onSignalingState = onSignalingState;
  }

  static createHost(
    code: string,
    prefs: UserPrefs,
    onError?: (msg: string) => void,
    onSignalingState?: (state: SignalingState) => void,
  ): Promise<PeerTransport> {
    return new Promise((resolve, reject) => {
      const hostId = hostPeerIdForCode(normalizeRoomCode(code));
      const peer = new Peer(hostId, buildPeerOptions(prefs));
      const tr = new PeerTransport(peer, onError, onSignalingState);
      let settled = false;

      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          peer.destroy();
          reject(new PeerConnectError('signaling-timeout', 'Signaling timeout'));
        }
      }, SIGNALING_TIMEOUT_MS);

      peer.on('open', (id) => {
        tr.id = id;
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          tr.attachLifecycle();
          resolve(tr);
        }
      });

      peer.on('connection', (conn) => tr.attachConnection(conn));

      peer.on('error', (err) => {
        const msg = err.message || String(err.type || 'Peer error');
        const code = codeForPeerError(err.type);
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          peer.destroy();
          reject(new PeerConnectError(code, msg));
        } else {
          tr.handleRuntimeError(code, msg);
        }
      });
    });
  }

  static joinRoom(
    code: string,
    prefs: UserPrefs,
    onError?: (msg: string) => void,
    onSignalingState?: (state: SignalingState) => void,
  ): Promise<PeerTransport> {
    return new Promise((resolve, reject) => {
      const targetId = hostPeerIdForCode(normalizeRoomCode(code));
      const peer = new Peer(buildPeerOptions(prefs));
      const tr = new PeerTransport(peer, onError, onSignalingState);
      let settled = false;

      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          peer.destroy();
          reject(new PeerConnectError('connection-timeout', 'Connection timeout'));
        }
      }, CONNECTION_TIMEOUT_MS);

      peer.on('open', (id) => {
        tr.id = id;
        if (settled) return;
        const rel = peer.connect(targetId, { label: 'rel', reliable: true, serialization: 'raw' });
        const unrel = peer.connect(targetId, { label: 'unrel', reliable: false, serialization: 'raw' });
        tr.attachConnection(rel);
        tr.attachConnection(unrel);
        tr.onPeerJoin(() => {
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            tr.attachLifecycle();
            resolve(tr);
          }
        });
      });

      peer.on('error', (err) => {
        const msg = err.message || String(err.type || 'Peer error');
        const code = codeForPeerError(err.type);
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          peer.destroy();
          reject(new PeerConnectError(code, msg));
        } else {
          tr.handleRuntimeError(code, msg);
        }
      });
    });
  }

  getSignalingState(): SignalingState {
    return this.signalingState;
  }

  /**
   * Ensure the PeerJS signaling socket is connected.
   * Returns `false` if the underlying Peer has been destroyed/closed and must be recreated.
   * Pass `forceReconnect = true` after returning from a long mobile background suspend to
   * replace potentially half-open WebSockets while preserving existing P2P DataChannels.
   */
  ensureConnected(forceReconnect = false): boolean {
    if (this.closed || this.peer.destroyed) {
      this.clearReconnectTimer();
      this.setSignalingState('disconnected');
      return false;
    }

    if (this.peer.disconnected) {
      if (this.reconnectTimer === null) {
        this.scheduleReconnect(true, FORCE_RECONNECT_DELAY_MS);
      }
      return true;
    }

    if (!this.peer.open) {
      // Initial or in-flight reconnection already in progress.
      return true;
    }

    if (forceReconnect || !this.isSocketHealthy()) {
      try {
        // Peer.disconnect() closes only the signaling socket; active DataChannels stay alive.
        this.peer.disconnect();
      } catch {
        // Fall through to scheduling a reconnect.
      }
      this.scheduleReconnect(true, FORCE_RECONNECT_DELAY_MS);
    }

    return true;
  }

  private setSignalingState(next: SignalingState): void {
    if (this.signalingState === next) return;
    this.signalingState = next;
    this.onSignalingState?.(next);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private isSocketHealthy(): boolean {
    const sock = (this.peer as unknown as { socket?: { _socket?: WebSocket | null } }).socket;
    const ws = sock?._socket;
    return !!ws && ws.readyState === WebSocket.OPEN;
  }

  private attachLifecycle(): void {
    if (this.lifecycleAttached) return;
    this.lifecycleAttached = true;

    this.peer.on('open', (id) => {
      if (this.closed) return;
      this.id = id;
      this.reconnectAttempt = 0;
      this.clearReconnectTimer();
      this.setSignalingState('connected');
    });

    this.peer.on('disconnected', () => {
      if (this.closed) return;
      this.scheduleReconnect(false);
    });

    this.peer.on('close', () => {
      if (this.closed) return;
      this.clearReconnectTimer();
      this.setSignalingState('disconnected');
    });

    // Cover the case where the signaling socket dropped during the short join handshake.
    if (this.peer.destroyed) {
      this.setSignalingState('disconnected');
    } else if (this.peer.disconnected) {
      this.scheduleReconnect(false);
    } else {
      this.setSignalingState('connected');
    }
  }

  private handleRuntimeError(code: PeerConnectErrorCode, msg: string): void {
    if (this.closed) return;
    const isReconnectable = code === 'network' || code === 'unavailable-id';
    if (isReconnectable && !this.peer.destroyed) {
      this.scheduleReconnect(false);
      return;
    }
    this.onError?.(msg);
  }

  private scheduleReconnect(resetAttempts: boolean, overrideDelayMs?: number): void {
    if (this.closed) return;
    if (this.peer.destroyed) {
      this.clearReconnectTimer();
      this.setSignalingState('disconnected');
      return;
    }
    if (resetAttempts) {
      this.clearReconnectTimer();
      this.reconnectAttempt = 0;
    } else if (this.reconnectTimer !== null) {
      return;
    }

    if (this.reconnectAttempt >= RECONNECT_DELAYS_MS.length) {
      this.setSignalingState('disconnected');
      return;
    }

    const delay =
      overrideDelayMs !== undefined ? overrideDelayMs : RECONNECT_DELAYS_MS[this.reconnectAttempt++];
    if (overrideDelayMs !== undefined) {
      this.reconnectAttempt = Math.max(this.reconnectAttempt, 1);
    }
    this.setSignalingState('reconnecting');
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.tryReconnect();
    }, delay);
  }

  private tryReconnect(): void {
    if (this.closed) return;
    if (this.peer.destroyed) {
      this.setSignalingState('disconnected');
      return;
    }
    if (!this.peer.disconnected) {
      if (this.peer.open) {
        this.reconnectAttempt = 0;
        this.setSignalingState('connected');
      }
      return;
    }
    try {
      this.peer.reconnect();
    } catch {
      this.scheduleReconnect(false);
    }
  }

  private attachConnection(conn: DataConnection): void {
    const pid = conn.peer;
    const ch: Channel = conn.label === 'unrel' ? 'unreliable' : 'reliable';
    let pair = this.pairs.get(pid);
    if (!pair) {
      pair = { joined: false };
      this.pairs.set(pid, pair);
    }
    if (ch === 'reliable') pair.reliable = conn;
    else pair.unreliable = conn;

    conn.on('open', () => {
      if (this.closed) return;
      const cur = this.pairs.get(pid);
      if (!cur || cur.joined) return;
      if (cur.reliable?.open) {
        cur.joined = true;
        for (const fn of this.joinHandlers) fn(pid);
      }
    });

    conn.on('data', (raw) => {
      if (this.closed) return;
      void toBytes(raw).then((bytes) => {
        if (!bytes || this.closed) return;
        for (const fn of this.msgHandlers) fn(pid, bytes, ch);
      });
    });

    const handleDrop = () => {
      const cur = this.pairs.get(pid);
      if (!cur) return;
      if (ch === 'reliable') {
        // Reliable channel closing means peer disconnected
        this.pairs.delete(pid);
        try {
          cur.unreliable?.close();
        } catch {
          // ignore
        }
        if (cur.joined) {
          for (const fn of this.leaveHandlers) fn(pid);
        }
      } else {
        cur.unreliable = undefined;
      }
    };

    conn.on('close', handleDrop);
    conn.on('error', handleDrop);
  }

  send(peerId: string, data: Uint8Array, channel: Channel): void {
    if (this.closed) return;
    const pair = this.pairs.get(peerId);
    if (!pair) return;
    const conn = channel === 'unreliable' && pair.unreliable?.open ? pair.unreliable : pair.reliable;
    if (!conn || !conn.open) return;
    try {
      conn.send(data);
    } catch {
      // ignore transient send errors on closing channel
    }
  }

  broadcast(data: Uint8Array, channel: Channel): void {
    for (const [pid, pair] of this.pairs) {
      if (pair.joined) this.send(pid, data, channel);
    }
  }

  onMessage(fn: MessageHandler): () => void {
    this.msgHandlers.add(fn);
    return () => this.msgHandlers.delete(fn);
  }

  onPeerJoin(fn: PeerHandler): () => void {
    this.joinHandlers.add(fn);
    return () => this.joinHandlers.delete(fn);
  }

  onPeerLeave(fn: PeerHandler): () => void {
    this.leaveHandlers.add(fn);
    return () => this.leaveHandlers.delete(fn);
  }

  getPeers(): string[] {
    const out: string[] = [];
    for (const [pid, pair] of this.pairs) if (pair.joined) out.push(pid);
    return out;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.clearReconnectTimer();
    for (const pair of this.pairs.values()) {
      try {
        pair.reliable?.close();
        pair.unreliable?.close();
      } catch {
        // ignore
      }
    }
    this.pairs.clear();
    try {
      this.peer.destroy();
    } catch {
      // ignore
    }
  }
}
