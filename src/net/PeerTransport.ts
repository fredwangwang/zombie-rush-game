import Peer, { type DataConnection, type PeerOptions } from 'peerjs';
import type { UserPrefs } from '../storage';
import { hostPeerIdForCode, normalizeRoomCode, type Channel, type MessageHandler, type PeerHandler, type Transport } from './Transport';

interface PeerPair {
  reliable?: DataConnection;
  unreliable?: DataConnection;
  joined: boolean;
}

function buildPeerOptions(prefs: UserPrefs): PeerOptions {
  const iceServers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];
  if (prefs.turnUrl.trim()) {
    const server: RTCIceServer = { urls: prefs.turnUrl.trim() };
    if (prefs.turnUser.trim()) server.username = prefs.turnUser.trim();
    if (prefs.turnPass.trim()) server.credential = prefs.turnPass.trim();
    iceServers.push(server);
  }
  const opts: PeerOptions = {
    config: { iceServers },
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

  private constructor(peer: Peer) {
    this.peer = peer;
  }

  static createHost(code: string, prefs: UserPrefs, onError?: (msg: string) => void): Promise<PeerTransport> {
    return new Promise((resolve, reject) => {
      const hostId = hostPeerIdForCode(normalizeRoomCode(code));
      const peer = new Peer(hostId, buildPeerOptions(prefs));
      const tr = new PeerTransport(peer);
      let settled = false;

      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          peer.destroy();
          reject(new Error('Signaling timeout'));
        }
      }, 15000);

      peer.on('open', (id) => {
        tr.id = id;
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(tr);
        }
      });

      peer.on('connection', (conn) => tr.attachConnection(conn));

      peer.on('error', (err) => {
        const msg = err.message || String(err.type || 'Peer error');
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          peer.destroy();
          reject(new Error(msg));
        } else {
          onError?.(msg);
        }
      });
    });
  }

  static joinRoom(code: string, prefs: UserPrefs, onError?: (msg: string) => void): Promise<PeerTransport> {
    return new Promise((resolve, reject) => {
      const targetId = hostPeerIdForCode(normalizeRoomCode(code));
      const peer = new Peer(buildPeerOptions(prefs));
      const tr = new PeerTransport(peer);
      let settled = false;

      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          peer.destroy();
          reject(new Error('Connection timeout'));
        }
      }, 15000);

      peer.on('open', (id) => {
        tr.id = id;
        const rel = peer.connect(targetId, { label: 'rel', reliable: true, serialization: 'raw' });
        const unrel = peer.connect(targetId, { label: 'unrel', reliable: false, serialization: 'raw' });
        tr.attachConnection(rel);
        tr.attachConnection(unrel);
        tr.onPeerJoin(() => {
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            resolve(tr);
          }
        });
      });

      peer.on('error', (err) => {
        const msg = err.message || String(err.type || 'Peer error');
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          peer.destroy();
          reject(new Error(msg));
        } else {
          onError?.(msg);
        }
      });
    });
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
