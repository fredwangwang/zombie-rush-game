export type Channel = 'reliable' | 'unreliable';

export type MessageHandler = (peerId: string, data: Uint8Array, channel: Channel) => void;
export type PeerHandler = (peerId: string) => void;

export interface Transport {
  readonly id: string;
  send(peerId: string, data: Uint8Array, channel: Channel): void;
  broadcast(data: Uint8Array, channel: Channel): void;
  onMessage(fn: MessageHandler): () => void;
  onPeerJoin(fn: PeerHandler): () => void;
  onPeerLeave(fn: PeerHandler): () => void;
  getPeers(): string[];
  close(): void;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 6): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

export function normalizeRoomCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

export function hostPeerIdForCode(code: string): string {
  return `zr-room-${normalizeRoomCode(code)}`;
}
