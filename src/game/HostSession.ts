import { sanitizeAppearance, type PlayerAppearance } from '../config/appearance';
import { PLAYER } from '../config/balance';
import { getMap } from '../config/maps';
import { bonusMaxArmor, type PerkId } from '../config/perks';
import { WEAPONS } from '../config/weapons';
import { continueAfterVictory, forceFinishPerkSelect, pickPerk } from '../sim/modes/survival';
import { SnapshotEncoder } from '../net/codec';
import { cleanPlayerName } from '../net/names';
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
  WEAPON_ORDER,
  emptyInput,
  type GameSettings,
  type PlayerInput,
  type PlayerSpec,
  type SimEvent,
  type SurvivalCheckpoint,
  type ViewState,
  type WeaponId,
} from '../sim/types';
import { World, weaponIndex } from '../sim/World';
import type { GameSession } from './Session';

export const MAX_PLAYERS = 4;

function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Use the player's requested nickname when it is unique in the room (case-insensitive).
 * Only fall back to a host-assigned `P{n}` name when the request is blank or collides.
 */
function resolveSlotName(requested: string, slot: number, taken: ReadonlySet<string>): string {
  const clean = cleanPlayerName(requested);
  if (clean && !taken.has(nameKey(clean))) {
    return clean;
  }
  const preferred = `P${slot + 1}`;
  if (!taken.has(nameKey(preferred))) {
    return preferred;
  }
  for (let n = 1; n <= MAX_PLAYERS + taken.size + 1; n++) {
    const candidate = `P${n}`;
    if (!taken.has(nameKey(candidate))) {
      return candidate;
    }
  }
  return preferred;
}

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

interface DisconnectedPlayerState {
  token: string;
  localIndex: number;
  id: number;
  slot: number;
  group: number;
  name: string;
  aimAssist: boolean;
  appearance: PlayerAppearance;
  weapon: WeaponId;
  ammo: number[];
  unlocked: number;
  levels: number[];
  score: number;
  kills: number;
  deaths: number;
  bestCombo: number;
  perks: Partial<Record<PerkId, number>>;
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
  onPeerReconnected?: (names: string[]) => void;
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
  private peerTokens = new Map<string, string>();
  private disconnectedPlayers = new Map<string, DisconnectedPlayerState>();
  private nextGroup = 1;
  private peerPings = new Map<string, number>();
  private remoteInputs = new Map<number, RemoteInputState>();
  private encoder = new SnapshotEncoder(20);
  private snapCounter = 0;
  private pingTimer = 0;
  private currentSeed = 0;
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
    const takenNames = new Set(otherSlots.map((s) => nameKey(s.name)));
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
      const name = resolveSlotName(off.name, slot, takenNames);
      takenNames.add(nameKey(name));
      updated.push({
        id,
        slot,
        peerId,
        localIndex: off.localIndex,
        name,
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
      const otherCount = this.slots.filter((s) => s.peerId !== peerId).length;
      if (otherCount >= MAX_PLAYERS) {
        const reply: WelcomeMsg = { v: PROTOCOL_VERSION, ok: false, reason: 'full', assignedIds: [] };
        this.transport.send(peerId, encodeJson(MSG_WELCOME, reply), 'reliable');
        return;
      }
      const offers: LocalPlayerOffer[] =
        msg.players.length > 0 ? msg.players : [{ localIndex: 0, name: '', aimAssist: false }];
      const token = typeof msg.clientToken === 'string' ? msg.clientToken.trim() : '';

      if (this.world !== null) {
        if (this.world.gameOver) {
          const reply: WelcomeMsg = { v: PROTOCOL_VERSION, ok: false, reason: 'started', assignedIds: [] };
          this.transport.send(peerId, encodeJson(MSG_WELCOME, reply), 'reliable');
          return;
        }
        this.handleMidGameJoin(peerId, offers, token);
        return;
      }

      if (token && !this.slots.some((s) => s.peerId !== peerId && this.peerTokens.get(s.peerId) === token)) {
        this.peerTokens.set(peerId, token);
      }
      const assignedIds = this.replacePeerPlayers(peerId, offers);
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

  private handleMidGameJoin(peerId: string, offers: LocalPlayerOffer[], token: string): void {
    const world = this.world;
    if (!world) return;

    const otherSlots = this.slots.filter((s) => s.peerId !== peerId);
    const capacity = MAX_PLAYERS - otherSlots.length;
    const accepted = offers.slice(0, Math.max(0, capacity));

    // Only treat a token as a reconnect identity if no currently connected peer already uses it.
    // This keeps two tabs sharing localStorage from colliding during local testing.
    const tokenInUse = token !== '' && otherSlots.some((s) => this.peerTokens.get(s.peerId) === token);
    const canResume = token !== '' && !tokenInUse;
    if (canResume) this.peerTokens.set(peerId, token);

    let defaultGroup = this.peerGroupMap.get(peerId);
    if (defaultGroup === undefined) {
      defaultGroup = this.nextGroup++;
      this.peerGroupMap.set(peerId, defaultGroup);
    }

    const usedIds = new Set(otherSlots.map((s) => s.id));
    const usedSlots = new Set(otherSlots.map((s) => s.slot));
    const takenNames = new Set(otherSlots.map((s) => nameKey(s.name)));
    const addedSlots: ManagedSlot[] = [];
    const assignedIds: number[] = [];
    const reconnectedNames: string[] = [];

    for (const off of accepted) {
      const resumeKey = `${token}:${off.localIndex}`;
      const saved = canResume ? this.disconnectedPlayers.get(resumeKey) : undefined;
      if (saved) this.disconnectedPlayers.delete(resumeKey);

      let slot: number;
      if (saved && !usedSlots.has(saved.slot)) {
        slot = saved.slot;
      } else {
        slot = 0;
        while (usedSlots.has(slot)) slot++;
      }
      usedSlots.add(slot);

      let id: number;
      if (saved && !usedIds.has(saved.id)) {
        id = saved.id;
        this.nextPlayerId = Math.max(this.nextPlayerId, id + 1);
      } else {
        while (usedIds.has(this.nextPlayerId)) this.nextPlayerId++;
        id = this.nextPlayerId++;
      }
      usedIds.add(id);

      const group = saved ? saved.group : defaultGroup;
      const requestedName = saved ? (off.name.trim() ? off.name : saved.name) : off.name;
      const name = resolveSlotName(requestedName, slot, takenNames);
      takenNames.add(nameKey(name));
      const appearance = sanitizeAppearance(off.appearance ?? saved?.appearance, slot);

      const managed: ManagedSlot = {
        id,
        slot,
        peerId,
        localIndex: off.localIndex,
        name,
        aimAssist: off.aimAssist,
        group,
        appearance,
      };
      addedSlots.push(managed);
      assignedIds.push(id);

      const spec: PlayerSpec = { id, slot, name, group, aimAssist: off.aimAssist, appearance };
      const p = world.addPlayer(spec);
      const sp =
        world.mode.kind === 'deathmatch'
          ? world.pickSpawn(p.id)
          : world.grid.playerSpawns[slot % world.grid.playerSpawns.length];
      p.x = p.prevX = sp.x;
      p.y = p.prevY = sp.y;
      p.vx = 0;
      p.vy = 0;
      p.hp = p.maxHp;
      p.alive = true;
      p.downed = false;
      p.downTimer = 0;
      p.reviveProgress = 0;
      p.beingRevived = false;
      p.respawnTimer = 0;
      p.invuln = PLAYER.spawnInvuln;

      if (saved) {
        p.unlocked = saved.unlocked;
        p.levels = WEAPON_ORDER.map((_, i) => saved.levels[i] ?? 1);
        p.ammo = WEAPON_ORDER.map((w, i) => (WEAPONS[w].maxAmmo < 0 ? -1 : (saved.ammo[i] ?? 0)));
        const savedWIdx = weaponIndex(saved.weapon);
        p.weapon = savedWIdx >= 0 && (p.unlocked & (1 << savedWIdx)) !== 0 ? saved.weapon : 'pistol';
        p.score = saved.score;
        p.kills = saved.kills;
        p.deaths = saved.deaths;
        p.bestCombo = saved.bestCombo;
        p.perks = { ...saved.perks };
        p.maxArmor = PLAYER.maxArmor + bonusMaxArmor(p.perks);
        p.pendingPerks = null;
        reconnectedNames.push(name);
      }
    }

    this.slots = [...otherSlots, ...addedSlots].sort((a, b) => a.slot - b.slot);

    const lobby = this.getLobby();
    const welcome: WelcomeMsg = { v: PROTOCOL_VERSION, ok: true, assignedIds, lobby };
    this.transport.send(peerId, encodeJson(MSG_WELCOME, welcome), 'reliable');

    const specs: PlayerSpec[] = this.slots.map((s) => ({
      id: s.id,
      slot: s.slot,
      name: s.name,
      group: s.group,
      aimAssist: s.aimAssist,
      appearance: s.appearance,
    }));
    const startMsg: StartMsg = { settings: { ...this.settings }, seed: this.currentSeed, players: specs };
    this.transport.send(peerId, encodeJson(MSG_START, startMsg), 'reliable');
    // Send the initial keyframe on the reliable channel so it always arrives ordered after MSG_START.
    this.transport.send(peerId, this.encoder.encode(world, true), 'reliable');

    this.broadcastLobby();
    if (reconnectedNames.length > 0) this.hooks.onPeerReconnected?.(reconnectedNames);
    else this.hooks.onPeerJoined?.();
  }

  private handlePeerLeave(peerId: string): void {
    const token = this.peerTokens.get(peerId);
    this.peerTokens.delete(peerId);
    const leaving = this.slots.filter((s) => s.peerId === peerId);
    if (leaving.length === 0) return;

    if (this.world && !this.world.gameOver && token) {
      for (const s of leaving) {
        const p = this.world.getPlayer(s.id);
        if (!p) continue;
        this.disconnectedPlayers.set(`${token}:${s.localIndex}`, {
          token,
          localIndex: s.localIndex,
          id: s.id,
          slot: s.slot,
          group: s.group,
          name: s.name,
          aimAssist: s.aimAssist,
          appearance: sanitizeAppearance(p.appearance, s.slot),
          weapon: p.weapon,
          ammo: [...p.ammo],
          unlocked: p.unlocked,
          levels: [...p.levels],
          score: p.score,
          kills: p.kills,
          deaths: p.deaths,
          bestCombo: p.bestCombo,
          perks: { ...p.perks },
        });
      }
    }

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
    this.currentSeed = seed;
    this.disconnectedPlayers.clear();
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
    this.disconnectedPlayers.clear();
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

  continueAfterVictory(): void {
    if (!this.world) return;
    if (continueAfterVictory(this.world) && this.transport.getPeers().length > 0) {
      this.transport.broadcast(this.encoder.encode(this.world, true), 'unreliable');
    }
  }

  dispose(): void {
    for (const u of this.unsubs) u();
    this.unsubs = [];
    this.transport.close();
  }
}
