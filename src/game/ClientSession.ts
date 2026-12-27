import { getMap } from '../config/maps';
import type { PerkId } from '../config/perks';
import { PLAYER } from '../config/balance';
import { WEAPONS, fireIntervalFor, rangeFor, spreadDegFor } from '../config/weapons';
import { decodeSnapshot, type DecodedSnapshot } from '../net/codec';
import { SnapshotInterpolator } from '../net/interpolation';
import { PlayerPredictor } from '../net/prediction';
import {
  MSG_EVENTS,
  MSG_HELLO,
  MSG_LOBBY,
  MSG_LOBBY_UPDATE_LOCAL,
  MSG_PERK_PICK,
  MSG_PING,
  MSG_PONG,
  MSG_RETURN_LOBBY,
  MSG_SNAPSHOT,
  MSG_START,
  MSG_WELCOME,
  PROTOCOL_VERSION,
  decodeJson,
  encodeInputs,
  encodeJson,
  type EventsMsg,
  type HelloMsg,
  type LobbySnapshot,
  type LocalPlayerOffer,
  type NetInputEntry,
  type PerkPickMsg,
  type PingMsg,
  type StartMsg,
  type WelcomeMsg,
} from '../net/protocol';
import type { Transport } from '../net/Transport';
import { Grid } from '../sim/grid';
import { WEAPON_ORDER, type PlayerInput, type SimEvent, type ViewState } from '../sim/types';
import type { GameSession } from './Session';

export interface ClientHooks {
  onWelcome?: (msg: WelcomeMsg) => void;
  onLobbyChange?: (lobby: LobbySnapshot) => void;
  onGameStart?: (msg: StartMsg) => void;
  onReturnLobby?: () => void;
  onHostDisconnect?: () => void;
}

export class ClientSession implements GameSession {
  readonly kind = 'client' as const;
  readonly transport: Transport;
  private hostPeerId: string | null = null;
  private _localPlayerIds: number[] = [];
  private lobby: LobbySnapshot | null = null;
  private grid: Grid | null = null;
  private interpolator: SnapshotInterpolator | null = null;
  private predictors = new Map<number, PlayerPredictor>();
  private seq = 0;
  private pendingEvents: SimEvent[] = [];
  private lastLocalFireAt = new Map<number, number>();
  private pingMs = 0;
  private pingTimer = 0;
  private unsubs: (() => void)[] = [];
  private hooks: ClientHooks;
  private latestView: ViewState | null = null;
  private initialOffers: LocalPlayerOffer[];
  private readonly clientToken?: string;
  private helloSent = false;
  /** True once the host has accepted this client's initial HELLO. */
  private joined = false;

  constructor(transport: Transport, initialOffers: LocalPlayerOffer[], hooks: ClientHooks = {}, clientToken?: string) {
    this.transport = transport;
    this.initialOffers = initialOffers;
    this.hooks = hooks;
    this.clientToken = clientToken;

    this.unsubs.push(
      transport.onPeerJoin((peerId) => {
        if (!this.hostPeerId) {
          this.hostPeerId = peerId;
          this.sendHello();
        }
      }),
      transport.onMessage((peerId, data) => this.handleMessage(peerId, data)),
      transport.onPeerLeave((peerId) => {
        if (peerId === this.hostPeerId) {
          this.hooks.onHostDisconnect?.();
        }
      }),
    );

    const existing = transport.getPeers();
    if (existing.length > 0) {
      this.hostPeerId = existing[0];
      this.sendHello();
    }
  }

  get localPlayerIds(): number[] {
    return this._localPlayerIds;
  }

  getLobby(): LobbySnapshot | null {
    return this.lobby;
  }

  getPredictor(playerId: number): PlayerPredictor | undefined {
    return this.predictors.get(playerId);
  }

  private sendHello(): void {
    if (!this.hostPeerId || this.helloSent) return;
    this.helloSent = true;
    const msg: HelloMsg = {
      v: PROTOCOL_VERSION,
      players: this.initialOffers,
      ...(this.clientToken ? { clientToken: this.clientToken } : {}),
    };
    this.transport.send(this.hostPeerId, encodeJson(MSG_HELLO, msg), 'reliable');
  }

  updateLocalPlayers(offers: LocalPlayerOffer[]): void {
    this.initialOffers = offers;
    if (!this.hostPeerId) return;
    this.transport.send(this.hostPeerId, encodeJson(MSG_LOBBY_UPDATE_LOCAL, { players: offers }), 'reliable');
  }

  private handleMessage(peerId: string, data: Uint8Array): void {
    if (data.length === 0) return;
    const type = data[0];

    if (type === MSG_WELCOME) {
      const msg = decodeJson<WelcomeMsg>(data);
      if (!msg.ok) {
        this.hooks.onWelcome?.(msg);
        return;
      }
      this._localPlayerIds = [...msg.assignedIds];
      if (msg.lobby) {
        this.lobby = msg.lobby;
        this.hooks.onLobbyChange?.(msg.lobby);
      }
      // The host also answers every local roster update (appearance, added devices...) with a
      // WELCOME. Only the first accepted one is the join handshake — later acks must not be
      // treated as "you just joined", or they would kick the client out of screens like the
      // character editor and rebuild the lobby underneath the user.
      if (!this.joined) {
        this.joined = true;
        this.hooks.onWelcome?.(msg);
      }
      return;
    }

    if (type === MSG_LOBBY) {
      const snap = decodeJson<LobbySnapshot>(data);
      this.lobby = snap;
      this.interpolator?.setPlayers(snap.players);
      this.hooks.onLobbyChange?.(snap);
      return;
    }

    if (type === MSG_START) {
      const msg = decodeJson<StartMsg>(data);
      const map = getMap(msg.settings.mapId);
      this.grid = new Grid(map);
      const names = new Map<number, string>();
      for (const p of msg.players) names.set(p.id, p.name);
      this.interpolator = new SnapshotInterpolator(msg.settings, names, 6);
      this.predictors.clear();
      this.pendingEvents = [];
      this.latestView = null;
      this.seq = 0;
      for (const pid of this._localPlayerIds) {
        const spec = msg.players.find((p) => p.id === pid);
        const sp = this.grid.playerSpawns[(spec?.slot ?? 0) % this.grid.playerSpawns.length];
        this.predictors.set(pid, new PlayerPredictor(pid, spec?.slot ?? 0, spec?.name ?? `P${pid}`, sp.x, sp.y));
      }
      this.hooks.onGameStart?.(msg);
      return;
    }

    if (type === MSG_RETURN_LOBBY) {
      this.grid = null;
      this.interpolator = null;
      this.predictors.clear();
      this.latestView = null;
      this.hooks.onReturnLobby?.();
      return;
    }

    if (type === MSG_SNAPSHOT) {
      if (!this.interpolator || !this.grid) return;
      const snap = decodeSnapshot(data);
      this.applySnapshot(snap);
      return;
    }

    if (type === MSG_EVENTS) {
      const msg = decodeJson<EventsMsg>(data);
      const now = performance.now();
      for (const ev of msg.events) {
        // Skip duplicate muzzle flash if we already played local immediate feedback
        if (ev.t === 'muzzle' && this._localPlayerIds.includes(ev.pid)) {
          const last = this.lastLocalFireAt.get(ev.pid) ?? 0;
          if (now - last < 220) continue;
        }
        this.pendingEvents.push(ev);
      }
      return;
    }

    if (type === MSG_PING) {
      const msg = decodeJson<PingMsg>(data);
      this.transport.send(peerId, encodeJson(MSG_PONG, msg), 'unreliable');
      return;
    }

    if (type === MSG_PONG) {
      const msg = decodeJson<PingMsg>(data);
      this.pingMs = Math.max(0, Math.round(performance.now() - msg.ts));
    }
  }

  private applySnapshot(snap: DecodedSnapshot): void {
    if (!this.grid || !this.interpolator) return;

    // Mirror placeable occupancy into local prediction grid so predicted movement collides with barricades/barrels
    this.grid.clearOccupancy();
    for (const pl of snap.placeables) {
      this.grid.occupy(pl.cx, pl.cy, pl.id, pl.kind);
    }

    this.interpolator.push(snap);

    for (const [pid, pred] of this.predictors) {
      const auth = snap.players.find((p) => p.id === pid);
      if (auth) pred.reconcile(this.grid, auth);
    }
  }

  pollPing(dt: number): void {
    if (!this.hostPeerId) return;
    this.pingTimer += dt;
    if (this.pingTimer < 1.5) return;
    this.pingTimer = 0;
    this.transport.send(this.hostPeerId, encodeJson(MSG_PING, { ts: performance.now() } satisfies PingMsg), 'unreliable');
  }

  stepTick(localInputs: ReadonlyMap<number, PlayerInput>): SimEvent[] {
    const out = this.pendingEvents;
    this.pendingEvents = [];

    if (!this.hostPeerId || !this.grid) return out;

    this.seq++;
    const entries: NetInputEntry[] = [];
    const now = performance.now();
    const latestSnap = this.interpolator?.getLatest();

    for (const pid of this._localPlayerIds) {
      const inp = localInputs.get(pid);
      if (!inp) continue;
      const pred = this.predictors.get(pid);
      if (pred) pred.predict(this.grid, this.seq, inp);
      entries.push({ playerId: pid, seq: this.seq, input: inp });

      // Immediate client-side firing feedback (muzzle flash & sound) for snappy feel; damage remains host-authoritative
      if (inp.fire && latestSnap) {
        const sp = latestSnap.players.find((p) => p.id === pid);
        if (sp && sp.alive) {
          // Downed locals keep a slow pistol; mirror the host's slow fire cadence.
          const w = sp.downed ? 'pistol' : sp.weapon;
          const def = WEAPONS[w];
          const idx = WEAPON_ORDER.indexOf(w);
          const intervalMs =
            fireIntervalFor(def, sp.downed ? 1 : (sp.levels[idx] ?? 1)) *
            (sp.downed ? PLAYER.downPistolIntervalMult : 1) *
            1000;
          const prev = this.lastLocalFireAt.get(pid) ?? 0;
          if (def.kind !== 'place' && def.kind !== 'rail' && sp.ammo[idx] !== 0 && now - prev >= intervalMs * 0.95) {
            this.lastLocalFireAt.set(pid, now);
            const pos = pred ? pred.sample(0) : { x: sp.x, y: sp.y, angle: sp.angle };
            const mx = pos.x + Math.cos(pos.angle) * def.muzzle;
            const my = pos.y + Math.sin(pos.angle) * def.muzzle;
            if (def.kind === 'flame') {
              const lvl = sp.levels[idx] ?? 1;
              out.push({
                t: 'flame',
                pid,
                x: mx,
                y: my,
                a: pos.angle,
                range: rangeFor(def, lvl),
                spreadDeg: spreadDegFor(def, lvl),
              });
            } else {
              out.push({ t: 'muzzle', pid, w, x: mx, y: my, a: pos.angle });
            }
          }
        }
      }
    }

    if (entries.length > 0) {
      this.transport.send(this.hostPeerId, encodeInputs(entries), 'unreliable');
    }

    return out;
  }

  getViewState(dt: number): ViewState | null {
    if (!this.interpolator) return this.latestView;
    const overrides = new Map<number, { x: number; y: number; angle: number; moving: boolean }>();
    for (const [pid, pred] of this.predictors) {
      overrides.set(pid, pred.sample(dt));
    }
    const view = this.interpolator.sample(dt, overrides);
    if (view) this.latestView = view;
    return this.latestView;
  }

  getAlpha(_rawAlpha: number): number {
    return 1; // SnapshotInterpolator + PlayerPredictor already interpolate smoothly
  }

  getPingMs(): number {
    return this.pingMs;
  }

  hasBulletLineOfSight(fromX: number, fromY: number, toX: number, toY: number): boolean {
    return this.grid?.los(fromX, fromY, toX, toY) ?? false;
  }

  pickPerk(playerId: number, perkId: PerkId): void {
    if (!this.hostPeerId) return;
    const msg: PerkPickMsg = { playerId, perkId };
    this.transport.send(this.hostPeerId, encodeJson(MSG_PERK_PICK, msg), 'reliable');
  }

  forceStartNextWave(): void {
    // Host-only action
  }

  continueAfterVictory(): void {
    // Host-only action
  }

  dispose(): void {
    for (const u of this.unsubs) u();
    this.unsubs = [];
    this.transport.close();
  }
}
