import type { PlayerAppearance } from '../config/appearance';
import type { PerkId } from '../config/perks';
import type { GameSettings, PlayerInput, PlayerSpec, SimEvent } from '../sim/types';

export const PROTOCOL_VERSION = 1;

export const MSG_HELLO = 1;
export const MSG_WELCOME = 2;
export const MSG_LOBBY = 3;
export const MSG_LOBBY_UPDATE_LOCAL = 4;
export const MSG_START = 5;
export const MSG_INPUT = 6;
export const MSG_SNAPSHOT = 7;
export const MSG_EVENTS = 8;
export const MSG_PING = 9;
export const MSG_PONG = 10;
export const MSG_RETURN_LOBBY = 11;
export const MSG_PERK_PICK = 12;

export interface LocalPlayerOffer {
  localIndex: number;
  name: string;
  aimAssist: boolean;
  appearance?: PlayerAppearance;
}

export interface LobbyPlayerInfo {
  id: number;
  slot: number;
  name: string;
  peerId: string; // 'host' for host players
  isHost: boolean;
  pingMs: number;
  /** The owning device's local roster index (lets each device show Customize on its own rows). */
  localIndex?: number;
  appearance?: PlayerAppearance;
}

export interface LobbySnapshot {
  code: string;
  settings: GameSettings;
  players: LobbyPlayerInfo[];
  started: boolean;
}

export interface HelloMsg {
  v: number;
  players: LocalPlayerOffer[];
  /** Stable per-browser token used to match disconnected players on mid-game reconnect. */
  clientToken?: string;
}

export interface WelcomeMsg {
  v: number;
  ok: boolean;
  reason?: 'version' | 'full' | 'started';
  assignedIds: number[];
  lobby?: LobbySnapshot;
}

export interface StartMsg {
  settings: GameSettings;
  seed: number;
  players: PlayerSpec[];
}

export interface EventsMsg {
  tick: number;
  events: SimEvent[];
}

export interface PingMsg {
  ts: number;
}

export interface PerkPickMsg {
  playerId: number;
  perkId: PerkId;
}

export interface NetInputEntry {
  playerId: number;
  seq: number;
  input: PlayerInput;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export function encodeJson(type: number, payload: unknown): Uint8Array {
  const body = enc.encode(JSON.stringify(payload));
  const out = new Uint8Array(1 + body.length);
  out[0] = type;
  out.set(body, 1);
  return out;
}

export function decodeJson<T>(data: Uint8Array): T {
  return JSON.parse(dec.decode(data.subarray(1))) as T;
}

function clampI8(v: number): number {
  return Math.max(-127, Math.min(127, Math.round(v * 127)));
}

/**
 * Compact binary encoding for client -> host inputs:
 * Header: [MSG_INPUT(1), count(1)]
 * Per entry (12 bytes): playerId(u16), seq(u32), moveX(i8), moveY(i8), aimX(i8), aimY(i8), flags(u8), weaponSlot(i8)
 */
export function encodeInputs(entries: readonly NetInputEntry[]): Uint8Array {
  const n = Math.min(8, entries.length);
  const buf = new ArrayBuffer(2 + n * 12);
  const dv = new DataView(buf);
  dv.setUint8(0, MSG_INPUT);
  dv.setUint8(1, n);
  let o = 2;
  for (let i = 0; i < n; i++) {
    const e = entries[i];
    const inp = e.input;
    dv.setUint16(o, e.playerId, true);
    o += 2;
    dv.setUint32(o, e.seq >>> 0, true);
    o += 4;
    dv.setInt8(o++, clampI8(inp.moveX));
    dv.setInt8(o++, clampI8(inp.moveY));
    dv.setInt8(o++, clampI8(inp.aimX));
    dv.setInt8(o++, clampI8(inp.aimY));
    let flags = 0;
    if (inp.fire) flags |= 1;
    if (inp.place) flags |= 2;
    if (inp.weaponNext) flags |= 4;
    if (inp.weaponPrev) flags |= 8;
    if (inp.strafe) flags |= 16;
    dv.setUint8(o++, flags);
    dv.setInt8(o++, inp.weaponSlot);
  }
  return new Uint8Array(buf);
}

export function decodeInputs(data: Uint8Array): NetInputEntry[] {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const n = dv.getUint8(1);
  const out: NetInputEntry[] = [];
  let o = 2;
  for (let i = 0; i < n; i++) {
    const playerId = dv.getUint16(o, true);
    o += 2;
    const seq = dv.getUint32(o, true);
    o += 4;
    const moveX = dv.getInt8(o++) / 127;
    const moveY = dv.getInt8(o++) / 127;
    const aimX = dv.getInt8(o++) / 127;
    const aimY = dv.getInt8(o++) / 127;
    const flags = dv.getUint8(o++);
    const weaponSlot = dv.getInt8(o++);
    out.push({
      playerId,
      seq,
      input: {
        moveX,
        moveY,
        aimX,
        aimY,
        fire: (flags & 1) !== 0,
        place: (flags & 2) !== 0,
        weaponNext: (flags & 4) !== 0,
        weaponPrev: (flags & 8) !== 0,
        strafe: (flags & 16) !== 0,
        weaponSlot,
      },
    });
  }
  return out;
}
