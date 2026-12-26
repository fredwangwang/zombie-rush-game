import { hostPeerIdForCode, normalizeRoomCode, type Channel, type MessageHandler, type PeerHandler, type Transport } from './Transport';

type WirePacket =
  | { kind: 'join'; from: string; to: string }
  | { kind: 'ack'; from: string; to: string }
  | { kind: 'leave'; from: string; to?: string }
  | { kind: 'data'; from: string; to: string; ch: Channel; buf: ArrayBuffer };

/**
 * Same-browser BroadcastChannel transport (`?transport=broadcast`).
 * Used for deterministic multi-tab E2E tests and offline local multi-window testing.
 */
export class BroadcastTransport implements Transport {
  readonly id: string;
  private readonly isHost: boolean;
  private readonly hostId: string;
  private readonly bc: BroadcastChannel;
  private readonly peers = new Set<string>();
  private readonly msgHandlers = new Set<MessageHandler>();
  private readonly joinHandlers = new Set<PeerHandler>();
  private readonly leaveHandlers = new Set<PeerHandler>();
  private closed = false;
  private retryTimer: number | null = null;

  constructor(code: string, isHost: boolean, onConnected?: () => void) {
    const clean = normalizeRoomCode(code);
    this.isHost = isHost;
    this.hostId = hostPeerIdForCode(clean);
    this.id = isHost ? this.hostId : `bc-${Math.random().toString(36).slice(2, 10)}`;
    this.bc = new BroadcastChannel(`zombie-rush-net:${clean}`);

    this.bc.onmessage = (ev: MessageEvent<WirePacket>) => {
      if (this.closed) return;
      const pkt = ev.data;
      if (!pkt || pkt.from === this.id) return;

      if (pkt.kind === 'join' && this.isHost && pkt.to === this.id) {
        const added = !this.peers.has(pkt.from);
        this.peers.add(pkt.from);
        this.bc.postMessage({ kind: 'ack', from: this.id, to: pkt.from } satisfies WirePacket);
        if (added) for (const fn of this.joinHandlers) fn(pkt.from);
      } else if (pkt.kind === 'ack' && !this.isHost && pkt.to === this.id) {
        if (this.retryTimer !== null) {
          window.clearInterval(this.retryTimer);
          this.retryTimer = null;
        }
        const added = !this.peers.has(pkt.from);
        this.peers.add(pkt.from);
        if (added) {
          onConnected?.();
          for (const fn of this.joinHandlers) fn(pkt.from);
        }
      } else if (pkt.kind === 'leave') {
        if (this.peers.delete(pkt.from)) {
          for (const fn of this.leaveHandlers) fn(pkt.from);
        }
      } else if (pkt.kind === 'data' && pkt.to === this.id) {
        if (!this.peers.has(pkt.from)) return;
        const arr = new Uint8Array(pkt.buf);
        for (const fn of this.msgHandlers) fn(pkt.from, arr, pkt.ch);
      }
    };

    window.addEventListener('beforeunload', this.handleUnload);

    if (isHost) {
      queueMicrotask(() => onConnected?.());
    } else {
      const sendJoin = () => {
        if (this.closed || this.peers.has(this.hostId)) return;
        this.bc.postMessage({ kind: 'join', from: this.id, to: this.hostId } satisfies WirePacket);
      };
      sendJoin();
      this.retryTimer = window.setInterval(sendJoin, 250);
    }
  }

  private handleUnload = (): void => {
    this.close();
  };

  send(peerId: string, data: Uint8Array, channel: Channel): void {
    if (this.closed || !this.peers.has(peerId)) return;
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    this.bc.postMessage({ kind: 'data', from: this.id, to: peerId, ch: channel, buf: copy.buffer } satisfies WirePacket);
  }

  broadcast(data: Uint8Array, channel: Channel): void {
    for (const pid of this.peers) this.send(pid, data, channel);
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
    return Array.from(this.peers);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    window.removeEventListener('beforeunload', this.handleUnload);
    if (this.retryTimer !== null) {
      window.clearInterval(this.retryTimer);
      this.retryTimer = null;
    }
    try {
      this.bc.postMessage({ kind: 'leave', from: this.id } satisfies WirePacket);
    } catch {
      // channel already closed
    }
    this.bc.close();
    this.peers.clear();
  }
}
