import { sanitizeAppearance, type PlayerAppearance } from '../config/appearance';
import { getMap } from '../config/maps';
import type { PerkId } from '../config/perks';
import { forceFinishPerkSelect, pickPerk } from '../sim/modes/survival';
import { SnapshotEncoder } from '../net/codec';
import { sanitizePlayerName } from '../net/names';
import {
  MSG_EVENTS,
  MSG_HELLO,
  MSG_INPUT,
  MSG_LOBBY,
  MSG_LOBBY_UPDATE_LOCAL,
  MSG_PERK_PICK,
  MSG_PING,
  MSG_PONG,
  MSG_RETURN_LOBBY,
  MSG_START,
  MSG_WELCOME,
  PROTOCOL_VERSION,
  decodeInputs,
  decodeJson,
  encodeJson,
  type EventsMsg,
  type HelloMsg,
  type LobbyPlayerInfo,
  type LobbySnapshot,
  type LocalPlayerOffer,
  type PerkPickMsg,
  type PingMsg,
  type StartMsg,
  type WelcomeMsg,
} from '../net/protocol';
import type { Transport } from '../net/Transport';
import {
  emptyInput,
  type GameSettings,
  type PlayerInput,
  type PlayerSpec,
  type SimEvent,
  type SurvivalCheckpoint,
  type ViewState,
} from '../sim/types';
import { World } from '../sim/World';
import type { GameSession } from './Session';

export const MAX_PLAYERS = 4;

interface ManagedSlot {
  id: number;
  slot: number;
  peerId: string; // 'host' or remote peerId
  localIndex: number;
  name: string;
  aimAssist: boolean;
  group: number;
  appearance: PlayerAppearance;
}

interface RemoteInputState {
  lastSeq: number;
  held: PlayerInput;
  pendingPlace: boolean;
  pendingNext: boolean;
  pendingPrev: boolean;
  pendingSlot: number;
}

export interface HostHooks {
  onLobbyChange?: (lobby: LobbySnapshot) => void;
  onPeerLeft?: (names: string[]) => void;
  onPeerJoined?: () => void;
}

export class HostSession implements GameSession {
  readonly kind = 'host' as const;
  readonly transport: Transport;
  readonly code: string;
  settings: GameSettings;
  world: World | null = null;

  private slots: ManagedSlot[] = [];
  private nextPlayerId = 1;
  private peerGroupMap = new Map<string, number>();
  private nextGroup = 1;
  private peerPings = new Map<string, number>();
  private remoteInputs = new Map<number, RemoteInputState>();
  private encoder = new SnapshotEncoder(20);
  private snapCounter = 0;
  private pingTimer = 0;
  private unsubs: (() => void)[] = [];
  private hooks: HostHooks;

  constructor(transport: Transport, code: string, settings: GameSettings, hooks: HostHooks = {}) {
    this.transport = transport;
    this.code = code;
    this.settings = { ...settings };
    this.hooks = hooks;
    this.peerGroupMap.set('host', 0);

    this.unsubs.push(
      transport.onMessage((peerId, data) => this.handleMessage(peerId, data)),
      transport.onPeerLeave((peerId) => this.handlePeerLeave(peerId)),
    );
  }

  get localPlayerIds(): number[] {
    return this.slots.filter((s) => s.peerId === 'host').map((s) => s.id);
  }

  getLobby(): LobbySnapshot {
    const players: LobbyPlayerInfo[] = this.slots.map((s) => ({
      id: s.id,
      slot: s.slot,
      name: s.name,
      peerId: s.peerId,
      isHost: s.peerId === 'host',
      pingMs: s.peerId === 'host' ? 0 : (this.peerPings.get(s.peerId) ?? 0),
      localIndex: s.localIndex,
      appearance: s.appearance,
    }));
    return {
      code: this.code,
      settings: { ...this.settings },
      players,
      started: this.world !== null,
    };
  }

  setSettings(patch: Partial<GameSettings>): void {
    this.settings = { ...this.settings, ...patch };
    this.broadcastLobby();
  }

  /** Replace host's own local players in the lobby. */
  setHostLocalPlayers(offers: LocalPlayerOffer[]): number[] {
    return this.replacePeerPlayers('host', offers);
  }

  private nextFreeSlot(): number {
    const used = new Set(this.slots.map((s) => s.slot));
    for (let i = 0; i < MAX_PLAYERS; i++) if (!used.has(i)) return i;
    return this.slots.length;
  }

  private replacePeerPlayers(peerId: string, offers: LocalPlayerOffer[]): number[] {
    const otherSlots = this.slots.filter((s) => s.peerId !== peerId);
    const existing = this.slots.filter((s) => s.peerId === peerId);
    const capacity = MAX_PLAYERS - otherSlots.length;
    const accepted = offers.slice(0, Math.max(0, capacity));

    let group = this.peerGroupMap.get(peerId);
    if (group === undefined) {
      group = this.nextGroup++;
      this.peerGroupMap.set(peerId, group);
    }

    const updated: ManagedSlot[] = [...otherSlots];
    const usedSlots = new Set(otherSlots.map((s) => s.slot));
    const assignedIds: number[] = [];

    for (const off of accepted) {
      const reuse = existing.find((e) => e.localIndex === off.localIndex);
      let slot: number;
      if (reuse && !usedSlots.has(reuse.slot)) {
        slot = reuse.slot;
      } else {
        slot = 0;
        while (usedSlots.has(slot)) slot++;
      }
      usedSlots.add(slot);
      const id = reuse ? reuse.id : this.nextPlayerId++;
      assignedIds.push(id);
      updated.push({
        id,
        slot,
        peerId,
        localIndex: off.localIndex,
        name: sanitizePlayerName(off.name, `P${slot + 1}`),
        aimAssist: off.aimAssist,
        group,
        appearance: sanitizeAppearance(off.appearance ?? reuse?.appearance, slot),
      });
    }

    updated.sort((a, b) => a.slot - b.slot);
    this.slots = updated;
    this.broadcastLobby();
    return assignedIds;
  }

  private broadcastLobby(): void {
    const snap = this.getLobby();
    this.hooks.onLobbyChange?.(snap);
    this.transport.broadcast(encodeJson(MSG_LOBBY, snap), 'reliable');
  }

  private handleMessage(peerId: string, data: Uint8Array): void {
    if (data.length === 0) return;
    const type = data[0];

    if (type === MSG_HELLO) {
      const msg = decodeJson<HelloMsg>(data);
      if (msg.v !== PROTOCOL_VERSION) {
        const reply: WelcomeMsg = { v: PROTOCOL_VERSION, ok: false, reason: 'version', assignedIds: [] };
        this.transport.send(peerId, encodeJson(MSG_WELCOME, reply), 'reliable');
        return;
      }
      if (this.world !== null) {
        const reply: WelcomeMsg = { v: PROTOCOL_VERSION, ok: false, reason: 'started', assignedIds: [] };
        this.transport.send(peerId, encodeJson(MSG_WELCOME, reply), 'reliable');
        return;
      }
      const otherCount = this.slots.filter((s) => s.peerId !== peerId).length;
      if (otherCount >= MAX_PLAYERS) {
        const reply: WelcomeMsg = { v: PROTOCOL_VERSION, ok: false, reason: 'full', assignedIds: [] };
        this.transport.send(peerId, encodeJson(MSG_WELCOME, reply), 'reliable');
        return;
      }
      const assignedIds = this.replacePeerPlayers(peerId, msg.players.length > 0 ? msg.players : [{ localIndex: 0, name: `P${this.nextFreeSlot() + 1}`, aimAssist: false }]);
      const reply: WelcomeMsg = { v: PROTOCOL_VERSION, ok: true, assignedIds, lobby: this.getLobby() };
      this.transport.send(peerId, encodeJson(MSG_WELCOME, reply), 'reliable');
      this.hooks.onPeerJoined?.();
      return;
    }

    if (type === MSG_LOBBY_UPDATE_LOCAL) {
      if (this.world !== null) return;
      const msg = decodeJson<{ players: LocalPlayerOffer[] }>(data);
      const assignedIds = this.replacePeerPlayers(peerId, msg.players);
      const reply: WelcomeMsg = { v: PROTOCOL_VERSION, ok: true, assignedIds, lobby: this.getLobby() };
      this.transport.send(peerId, encodeJson(MSG_WELCOME, reply), 'reliable');
      return;
    }

    if (type === MSG_INPUT) {
      const entries = decodeInputs(data);
      for (const e of entries) {
        const slot = this.slots.find((s) => s.id === e.playerId && s.peerId === peerId);
        if (!slot) continue;
        let st = this.remoteInputs.get(e.playerId);
        if (!st) {
          st = {
            lastSeq: 0,
            held: emptyInput(),
            pendingPlace: false,
            pendingNext: false,
            pendingPrev: false,
            pendingSlot: -1,
          };
          this.remoteInputs.set(e.playerId, st);
        }
        if (e.seq <= st.lastSeq) continue; // drop stale/duplicate input
        st.lastSeq = e.seq;
        st.held = {
          moveX: e.input.moveX,
          moveY: e.input.moveY,
          aimX: e.input.aimX,
          aimY: e.input.aimY,
          fire: e.input.fire,
          strafe: e.input.strafe,
          place: false,
          weaponNext: false,
          weaponPrev: false,
          weaponSlot: -1,
        };
        if (e.input.place) st.pendingPlace = true;
        if (e.input.weaponNext) st.pendingNext = true;
        if (e.input.weaponPrev) st.pendingPrev = true;
        if (e.input.weaponSlot >= 0) st.pendingSlot = e.input.weaponSlot;
      }
      return;
    }

    if (type === MSG_PONG) {
      const msg = decodeJson<PingMsg>(data);
      const rtt = Math.max(0, Math.round(performance.now() - msg.ts));
      this.peerPings.set(peerId, rtt);
      if (!this.world) this.broadcastLobby();
      return;
    }

    if (type === MSG_PERK_PICK) {
      if (!this.world) return;
      const msg = decodeJson<PerkPickMsg>(data);
      const slot = this.slots.find((s) => s.id === msg.playerId && s.peerId === peerId);
      if (slot && pickPerk(this.world, msg.playerId, msg.perkId)) {
        if (this.transport.getPeers().length > 0) {
          this.transport.broadcast(this.encoder.encode(this.world, true), 'unreliable');
        }
      }
      return;
    }

    if (type === MSG_PING) {
      this.transport.send(peerId, encodeJson(MSG_PONG, decodeJson<PingMsg>(data)), 'unreliable');
    }
  }

  private handlePeerLeave(peerId: string): void {
    const leaving = this.slots.filter((s) => s.peerId === peerId);
    if (leaving.length === 0) return;
    this.slots = this.slots.filter((s) => s.peerId !== peerId);
    this.peerPings.delete(peerId);
    for (const s of leaving) {
      this.remoteInputs.delete(s.id);
      this.world?.removePlayer(s.id);
    }
    this.hooks.onPeerLeft?.(leaving.map((l) => l.name));
    this.broadcastLobby();
  }

  /** Start the authoritative World and broadcast MSG_START to all connected clients. */
  startGame(seed = Date.now() >>> 0, survivalCheckpoint?: SurvivalCheckpoint): World {
    const specs: PlayerSpec[] = this.slots.map((s) => ({
      id: s.id,
      slot: s.slot,
      name: s.name,
      group: s.group,
      aimAssist: s.aimAssist,
      appearance: s.appearance,
    }));
    this.world = new World({
      map: getMap(this.settings.mapId),
      settings: this.settings,
      players: specs,
      seed,
      survivalCheckpoint,
    });
    this.remoteInputs.clear();
    this.encoder.reset();
    this.snapCounter = 0;

    const msg: StartMsg = { settings: { ...this.settings }, seed, players: specs };
    this.transport.broadcast(encodeJson(MSG_START, msg), 'reliable');
    // Immediately send an initial keyframe so clients have tick 0 state right away
    this.transport.broadcast(this.encoder.encode(this.world, true), 'unreliable');
    this.broadcastLobby();
    return this.world;
  }

  returnToLobby(): void {
    this.world = null;
    this.transport.broadcast(encodeJson(MSG_RETURN_LOBBY, {}), 'reliable');
    this.broadcastLobby();
  }

  /** Send periodic pings to measure peer RTTs (call from lobby or gameplay). */
  pollPing(dt: number): void {
    this.pingTimer += dt;
    if (this.pingTimer < 1.5) return;
    this.pingTimer = 0;
    const msg: PingMsg = { ts: performance.now() };
    this.transport.broadcast(encodeJson(MSG_PING, msg), 'unreliable');
  }

  stepTick(localInputs: ReadonlyMap<number, PlayerInput>): SimEvent[] {
    if (!this.world) return [];

    const merged = new Map<number, PlayerInput>();
    for (const [id, inp] of localInputs) merged.set(id, inp);

    for (const slot of this.slots) {
      if (slot.peerId === 'host') continue;
      const st = this.remoteInputs.get(slot.id);
      if (st) {
        merged.set(slot.id, {
          ...st.held,
          place: st.pendingPlace,
          weaponNext: st.pendingNext,
          weaponPrev: st.pendingPrev,
          weaponSlot: st.pendingSlot,
        });
        st.pendingPlace = false;
        st.pendingNext = false;
        st.pendingPrev = false;
        st.pendingSlot = -1;
        const p = this.world.getPlayer(slot.id);
        if (p) p.lastSeq = st.lastSeq;
      }
    }

    const events = this.world.step(merged);

    if (events.length > 0 && this.transport.getPeers().length > 0) {
      const msg: EventsMsg = { tick: this.world.tick, events };
      this.transport.broadcast(encodeJson(MSG_EVENTS, msg), 'reliable');
    }

    // Broadcast snapshots at 20Hz (every 3 ticks at 60Hz)
    this.snapCounter++;
    if (this.snapCounter >= 3 && this.transport.getPeers().length > 0) {
      this.snapCounter = 0;
      const bytes = this.encoder.encode(this.world);
      this.transport.broadcast(bytes, 'unreliable');
    }

    return events;
  }

  getViewState(_dt: number): ViewState | null {
    return this.world;
  }

  getAlpha(rawAlpha: number): number {
    return rawAlpha;
  }

  getPingMs(): number {
    return 0;
  }

  hasBulletLineOfSight(fromX: number, fromY: number, toX: number, toY: number): boolean {
    return this.world?.grid.los(fromX, fromY, toX, toY) ?? false;
  }

  pickPerk(playerId: number, perkId: PerkId): void {
    if (!this.world) return;
    if (pickPerk(this.world, playerId, perkId) && this.transport.getPeers().length > 0) {
      this.transport.broadcast(this.encoder.encode(this.world, true), 'unreliable');
    }
  }

  forceStartNextWave(): void {
    if (!this.world) return;
    if (forceFinishPerkSelect(this.world) && this.transport.getPeers().length > 0) {
      this.transport.broadcast(this.encoder.encode(this.world, true), 'unreliable');
    }
  }

  dispose(): void {
    for (const u of this.unsubs) u();
    this.unsubs = [];
    this.transport.close();
  }
}
