import { Rng } from '../sim/rng';
import type { Channel, MessageHandler, PeerHandler, Transport } from './Transport';

export interface LoopbackOptions {
  latencyMs?: number;
  jitterMs?: number;
  /** Packet drop probability (0..1) applied ONLY to the unreliable channel. */
  dropRate?: number;
  seed?: number;
}

interface QueuedPacket {
  deliverAt: number;
  from: string;
  to: string;
  data: Uint8Array;
  channel: Channel;
}

class LoopbackEndpoint implements Transport {
  readonly id: string;
  private hub: LoopbackHub;
  private peers = new Set<string>();
  private msgHandlers = new Set<MessageHandler>();
  private joinHandlers = new Set<PeerHandler>();
  private leaveHandlers = new Set<PeerHandler>();
  private closed = false;

  constructor(hub: LoopbackHub, id: string) {
    this.hub = hub;
    this.id = id;
  }

  send(peerId: string, data: Uint8Array, channel: Channel): void {
    if (this.closed || !this.peers.has(peerId)) return;
    this.hub._enqueue(this.id, peerId, data, channel);
  }

  broadcast(data: Uint8Array, channel: Channel): void {
    if (this.closed) return;
    for (const pid of this.peers) this.hub._enqueue(this.id, pid, data, channel);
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
    const oldPeers = Array.from(this.peers);
    this.peers.clear();
    for (const pid of oldPeers) this.hub._notifyDisconnect(this.id, pid);
  }

  _addPeer(peerId: string): void {
    if (this.closed || this.peers.has(peerId)) return;
    this.peers.add(peerId);
    for (const fn of this.joinHandlers) fn(peerId);
  }

  _removePeer(peerId: string): void {
    if (!this.peers.delete(peerId)) return;
    for (const fn of this.leaveHandlers) fn(peerId);
  }

  _deliver(from: string, data: Uint8Array, channel: Channel): void {
    if (this.closed || !this.peers.has(from)) return;
    for (const fn of this.msgHandlers) fn(from, data, channel);
  }
}

/**
 * In-memory transport hub with deterministic latency, jitter, and unreliable packet loss.
 * Ideal for Vitest deterministic network simulation tests and offline debugging.
 */
export class LoopbackHub {
  private endpoints = new Map<string, LoopbackEndpoint>();
  private queue: QueuedPacket[] = [];
  private nowMs = 0;
  private latencyMs: number;
  private jitterMs: number;
  private dropRate: number;
  private rng: Rng;

  constructor(opts: LoopbackOptions = {}) {
    this.latencyMs = opts.latencyMs ?? 0;
    this.jitterMs = opts.jitterMs ?? 0;
    this.dropRate = opts.dropRate ?? 0;
    this.rng = new Rng(opts.seed ?? 0x100b_ac4);
  }

  createEndpoint(id: string): Transport {
    const ep = new LoopbackEndpoint(this, id);
    this.endpoints.set(id, ep);
    return ep;
  }

  connect(aId: string, bId: string): void {
    const a = this.endpoints.get(aId);
    const b = this.endpoints.get(bId);
    if (!a || !b) throw new Error(`Unknown loopback endpoint: ${aId} / ${bId}`);
    a._addPeer(bId);
    b._addPeer(aId);
  }

  disconnect(aId: string, bId: string): void {
    this.endpoints.get(aId)?._removePeer(bId);
    this.endpoints.get(bId)?._removePeer(aId);
  }

  _notifyDisconnect(fromId: string, peerId: string): void {
    this.endpoints.get(peerId)?._removePeer(fromId);
  }

  _enqueue(from: string, to: string, data: Uint8Array, channel: Channel): void {
    if (channel === 'unreliable' && this.dropRate > 0 && this.rng.chance(this.dropRate)) return;
    const jitter = this.jitterMs > 0 ? this.rng.range(-this.jitterMs, this.jitterMs) : 0;
    const delay = Math.max(0, this.latencyMs + jitter);
    const copy = new Uint8Array(data.length);
    copy.set(data);
    this.queue.push({ deliverAt: this.nowMs + delay, from, to, data: copy, channel });
  }

  /** Advance virtual network clock and deliver all packets due by now. */
  step(dtMs: number): void {
    this.nowMs += dtMs;
    this.deliverDue();
  }

  /** Deliver every pending packet regardless of timestamp. */
  flush(): void {
    while (this.queue.length > 0) {
      let maxT = this.nowMs;
      for (const q of this.queue) if (q.deliverAt > maxT) maxT = q.deliverAt;
      this.nowMs = maxT;
      this.deliverDue();
    }
  }

  private deliverDue(): void {
    // Keep reliable channel ordered per (from, to) by sorting stably on deliverAt
    const ready: QueuedPacket[] = [];
    const remaining: QueuedPacket[] = [];
    for (const pkt of this.queue) {
      if (pkt.deliverAt <= this.nowMs) ready.push(pkt);
      else remaining.push(pkt);
    }
    this.queue = remaining;
    ready.sort((a, b) => a.deliverAt - b.deliverAt);
    for (const pkt of ready) {
      this.endpoints.get(pkt.to)?._deliver(pkt.from, pkt.data, pkt.channel);
    }
  }
}
