import './ui/styles.css';

import { SoundEngine } from './audio/sfx';
import { getMap, mapsForMode } from './config/maps';
import { ClientSession } from './game/ClientSession';
import { HostSession } from './game/HostSession';
import { LocalSession } from './game/LocalSession';
import { FixedLoop } from './game/loop';
import type { GameSession } from './game/Session';
import { getLang, onLangChange, setLang, t } from './i18n';
import { InputManager } from './input/InputManager';
import { MenuNavigator } from './input/menuNav';
import { deviceNeedsAimAssist, type DeviceId } from './input/types';
import { VirtualGamepad, detectTouchDevice, shouldShowTouchControls } from './input/virtualGamepad';
import { BroadcastTransport } from './net/BroadcastTransport';
import { requestLocalNetworkPermission } from './net/localNetwork';
import { cleanPlayerName, sanitizePlayerName } from './net/names';
import { PeerConnectError, PeerTransport, type SignalingState } from './net/PeerTransport';
import { PROTOCOL_VERSION, type LobbySnapshot, type LocalPlayerOffer } from './net/protocol';
import { generateRoomCode, normalizeRoomCode, type Transport } from './net/Transport';
import { GameRenderer } from './render/Renderer';
import { defaultAppearanceForSlot, sanitizeAppearance } from './config/appearance';
import {
  applyTestConfigLive,
  clearTestZombies,
  cloneTestConfig,
  defaultTestConfig,
  spawnTestZombies,
} from './sim/modes/testMode';
import {
  DEFAULT_SETTINGS,
  type GameSettings,
  type PlayerSpec,
  type SurvivalCheckpoint,
  type TestModeConfig,
  type ViewState,
} from './sim/types';
import {
  applyTheme,
  getOrCreateClientToken,
  loadPrefs,
  recordLeaderboardRun,
  saveMapRecord,
  savePrefs,
  type LeaderboardMode,
  type UserPrefs,
} from './storage';
import { disposeCharacterEditorPreview, renderCharacterEditor } from './ui/characterEditor';
import { renderGameOver } from './ui/gameOver';
import { renderHelp } from './ui/help';
import { HudView } from './ui/hud';
import { renderLeaderboard } from './ui/leaderboard';
import {
  renderJoinPrompt,
  renderLobby,
  sameLobbyView,
  updateLobbyPings,
  type LocalRosterEntry,
} from './ui/lobby';
import { renderMainMenu } from './ui/mainMenu';
import { renderPause } from './ui/pause';
import { renderSettings } from './ui/settings';
import { renderTestSetup } from './ui/testSetup';

type Screen =
  | 'menu'
  | 'lobby-single'
  | 'lobby-local'
  | 'lobby-host'
  | 'lobby-test'
  | 'join-prompt'
  | 'lobby-client'
  | 'char-editor'
  | 'playing'
  | 'paused'
  | 'test-panel'
  | 'gameover'
  | 'settings'
  | 'help'
  | 'leaderboard';

declare global {
  interface Window {
    __debug?: {
      getScreen: () => Screen;
      getState: () => {
        tick: number;
        mode: string;
        wave: number;
        zombies: number;
        players: { id: number; name: string; x: number; y: number; hp: number; alive: boolean; weapon: string; kills: number; score: number }[];
        placeables: number;
        pickups: number;
        gameOver: boolean;
        roomCode: string;
        fps: number;
        drawCalls: number;
        pingMs: number;
      } | null;
    };
  }
}

function boot(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const worldLabels = document.getElementById('world-labels') as HTMLElement;
  const hudRoot = document.getElementById('hud') as HTMLElement;
  const touchRoot = document.getElementById('touch-controls') as HTMLElement;
  const uiRoot = document.getElementById('ui') as HTMLElement;
  const toastRoot = document.getElementById('toast') as HTMLElement;
  const debugRoot = document.getElementById('debug-overlay') as HTMLElement;

  let prefs: UserPrefs = loadPrefs();
  applyTheme(prefs.theme);
  setLang(prefs.lang);

  const toggleLocalTheme = (): void => {
    const next = prefs.theme === 'arcade' ? 'comic' : 'arcade';
    prefs = { ...prefs, theme: next };
    applyTheme(next);
    savePrefs(prefs);
    renderCurrentScreen();
  };

  const sfx = new SoundEngine();
  sfx.setVolume(prefs.volume);

  const unlockAudio = () => sfx.unlock();
  const unlockOpts: AddEventListenerOptions = { passive: true, capture: true };
  window.addEventListener('pointerdown', unlockAudio, unlockOpts);
  window.addEventListener('pointerup', unlockAudio, unlockOpts);
  window.addEventListener('touchstart', unlockAudio, unlockOpts);
  window.addEventListener('touchend', unlockAudio, unlockOpts);
  window.addEventListener('click', unlockAudio, unlockOpts);
  window.addEventListener('keydown', unlockAudio, unlockOpts);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) sfx.unlock();
  });

  const renderer = new GameRenderer(canvas, prefs.quality, worldLabels);
  renderer.loadMap(getMap(DEFAULT_SETTINGS.mapId));

  const hud = new HudView(hudRoot, {
    onOpenTestPanel: () => openTestPanel(),
    onPickPerk: (pid, perkId) => {
      sfx.playUiClick();
      session?.pickPerk(pid, perkId);
    },
    onForceStartWave: () => {
      sfx.playUiClick();
      session?.forceStartNextWave();
    },
    onContinueAfterVictory: () => {
      sfx.playUiClick();
      session?.continueAfterVictory();
    },
    onVictoryQuit: () => {
      sfx.playUiClick();
      openMenu();
    },
    onOverlayChange: () => {
      updateTouchVisibility();
    },
  });

  const useBroadcast = new URLSearchParams(window.location.search).get('transport') === 'broadcast';

  let screen: Screen = 'menu';
  let settingsReturn: Screen = 'menu';
  let helpReturn: Screen = 'menu';
  let leaderboardMode: LeaderboardMode = 'survival';
  let charEditorReturn: Screen = 'lobby-single';
  let charEditorLocalIdx = 0;
  let settings: GameSettings = { ...DEFAULT_SETTINGS, aimAssist: prefs.aimAssist };
  let testConfig: TestModeConfig = defaultTestConfig();
  let testMapId: string = DEFAULT_SETTINGS.mapId;
  const savedAppearanceFor = (slot: number) =>
    sanitizeAppearance(prefs.appearances[slot] ?? defaultAppearanceForSlot(slot), slot);
  const newLocalEntry = (localIndex: number, device: DeviceId, slot: number): LocalRosterEntry => {
    const customName = cleanPlayerName(prefs.names[slot]);
    return {
      localIndex,
      device,
      name: customName || `P${slot + 1}`,
      autoName: !customName,
      appearance: savedAppearanceFor(slot),
    };
  };
  let localEntries: LocalRosterEntry[] = [newLocalEntry(0, 'kbm', 0)];
  let nextLocalIdx = 1;

  let session: GameSession | null = null;
  let hostSession: HostSession | null = null;
  let clientSession: ClientSession | null = null;
  let activeLobby: LobbySnapshot | null = null;
  /** The online lobby snapshot the on-screen lobby was last built from. */
  let renderedLobby: LobbySnapshot | null = null;
  let roomCode = '';
  let joinError = '';
  let connecting = false;
  let signalingState: SignalingState = 'connected';
  let hiddenAt = 0;
  let autoFocusPause = false;
  let lastView: ViewState | null = null;
  let showDebug = false;
  let gameOverHandled = false;
  let gameOverDelay = 0;
  let gameOverNewRecord = false;
  let finishedRunSeq = 0;
  let suppressMenuConfirmOnce = false;

  const showToast = (msg: string, durationMs = 3200): void => {
    const el = document.createElement('div');
    el.className = 'toast-item';
    el.textContent = msg;
    toastRoot.appendChild(el);
    window.setTimeout(() => el.remove(), durationMs);
  };

  const connectErrorText = (err: unknown): string => {
    if (err instanceof PeerConnectError) {
      if (err.code === 'signaling-timeout' || err.code === 'connection-timeout') return t('toast.connectTimeout');
      if (err.code === 'peer-unavailable') return t('toast.roomNotFound');
      if (err.code === 'unavailable-id') return t('toast.roomCodeTaken');
      if (err.code === 'webrtc' || err.code === 'network') return t('toast.connectNetwork');
    }
    const msg = err instanceof Error ? err.message : String(err);
    return t('toast.connectError', { msg });
  };

  const isTouchActive = (): boolean => shouldShowTouchControls(prefs.touchControls, detectTouchDevice());

  const makeLocalOffers = (): LocalPlayerOffer[] =>
    localEntries.map((e) => ({
      localIndex: e.localIndex,
      // Auto names are sent blank so the host fills in P{slot+1} from the assigned room slot.
      // Otherwise every device's first player would join as "P1".
      name: e.autoName ? '' : e.name,
      aimAssist: deviceNeedsAimAssist(e.device) || isTouchActive(),
      appearance: e.appearance,
    }));

  /** Copy host-assigned default names (P1/P2/...) back into this device's auto-named entries. */
  const syncLocalAutoNames = (): void => {
    if (!activeLobby) return;
    const ids = hostSession ? hostSession.localPlayerIds : clientSession ? clientSession.localPlayerIds : null;
    if (!ids || ids.length === 0) return;
    const ownIds = new Set(ids);
    for (const entry of localEntries) {
      if (!entry.autoName) continue;
      const p = activeLobby.players.find((pl) => ownIds.has(pl.id) && pl.localIndex === entry.localIndex);
      if (p && p.name) entry.name = p.name;
    }
  };

  const syncOnlineLocalOffers = (): void => {
    if (hostSession) {
      hostSession.setHostLocalPlayers(makeLocalOffers());
      activeLobby = hostSession.getLobby();
      syncLocalAutoNames();
    } else if (clientSession) {
      clientSession.updateLocalPlayers(makeLocalOffers());
    }
  };

  /**
   * Rename one of this device's local players (from its lobby row). The name is saved per
   * appearance slot and pushed to the host as part of the local roster offer, so every peer
   * (and the in-game HUD) sees it. Blank input keeps the previous name.
   */
  const renameLocalEntry = (localIndex: number, rawName: string): void => {
    const entryIdx = localEntries.findIndex((e) => e.localIndex === localIndex);
    const entry = localEntries[entryIdx];
    if (!entry) return;
    const nextName = sanitizePlayerName(rawName, entry.name);
    if (nextName === entry.name) {
      // Normalize the field's displayed value (e.g. trimmed whitespace) after change/blur.
      renderCurrentScreen();
      return;
    }
    entry.name = nextName;
    entry.autoName = false;
    const updatedNames = [0, 1, 2, 3].map((slot) => prefs.names[slot] ?? '');
    updatedNames[entryIdx % 4] = nextName;
    prefs = { ...prefs, names: updatedNames };
    savePrefs(prefs);
    if (hostSession || clientSession) {
      // Online: the host's authoritative roster echo rebuilds the lobby with the new name
      // (host updates arrive synchronously via onLobbyChange).
      syncOnlineLocalOffers();
    } else {
      renderCurrentScreen();
    }
  };

  const addLocalDevice = (device: DeviceId): boolean => {
    const totalNow = activeLobby ? activeLobby.players.length : localEntries.length;
    if (localEntries.some((e) => e.device === device)) return false;

    if (screen === 'lobby-single') {
      // Single player: allow switching P1 to a pressed gamepad
      if (device.startsWith('gamepad:')) {
        localEntries = [newLocalEntry(0, device, 0)];
        renderCurrentScreen();
        return true;
      }
      return false;
    }

    if (totalNow >= 4) return false;

    // Seamless keyboard splitting: if P1 is kbm and P2 joins as kbRight, auto-switch P1 to kbLeft
    if (device === 'kbRight') {
      const kbm = localEntries.find((e) => e.device === 'kbm');
      if (kbm) kbm.device = 'kbLeft';
    } else if (device === 'kbLeft') {
      const kbm = localEntries.find((e) => e.device === 'kbm');
      if (kbm) {
        kbm.device = 'kbLeft';
        renderCurrentScreen();
        return true;
      }
    } else if (device === 'kbm') {
      if (localEntries.some((e) => e.device === 'kbLeft')) return false;
    }

    const slotIdx = activeLobby ? activeLobby.players.length : localEntries.length;
    localEntries.push(newLocalEntry(nextLocalIdx++, device, slotIdx));
    syncOnlineLocalOffers();
    renderCurrentScreen();
    return true;
  };

  const removeLocalEntry = (localIndex: number): void => {
    if ((screen === 'lobby-host' || screen === 'lobby-client') && localEntries.length <= 1) return;
    localEntries = localEntries.filter((e) => e.localIndex !== localIndex);
    syncOnlineLocalOffers();
    renderCurrentScreen();
  };

  const virtualGamepad = new VirtualGamepad(touchRoot, {
    onPause: () => {
      if (screen === 'playing') openPause(false);
    },
  });

  const updateTouchVisibility = (): void => {
    const touchOn = isTouchActive();
    hud.setTouchActive(touchOn);
    const hasKbmLocal = !session || localEntries.some((e) => e.device === 'kbm');
    virtualGamepad.setVisible(screen === 'playing' && touchOn && hasKbmLocal && !hud.isOverlayOpen());
  };

  try {
    const coarseMq = window.matchMedia('(pointer: coarse)');
    coarseMq.addEventListener?.('change', () => updateTouchVisibility());
  } catch {
    // ignore unsupported matchMedia
  }

  const inputManager = new InputManager(canvas, {
    virtualGamepad,
    onPause: () => {
      if (screen === 'playing') {
        openPause(false);
        return true;
      }
      if (screen === 'paused' || screen === 'test-panel') {
        resumeGame();
        return true;
      }
      return false;
    },
    onGamepadConnect: (idx) => showToast(t('toast.gpConnected', { n: idx + 1 })),
    onGamepadDisconnect: (idx) => showToast(t('toast.gpDisconnected', { n: idx + 1 })),
    onLobbyJoin: (dev) => {
      if (screen !== 'lobby-local' && screen !== 'lobby-host' && screen !== 'lobby-client' && screen !== 'lobby-single') {
        return;
      }
      const added = addLocalDevice(dev);
      if (added) {
        sfx.playUiClick();
        if (dev.startsWith('gamepad:')) suppressMenuConfirmOnce = true;
      }
    },
  });

  const menuNav = new MenuNavigator(uiRoot, inputManager.gamepads, {
    onMove: () => sfx.playUiMove(),
    onClick: () => sfx.playUiClick(),
  });

  const cleanupNetwork = (): void => {
    hostSession?.dispose();
    hostSession = null;
    clientSession?.dispose();
    clientSession = null;
    activeLobby = null;
    renderedLobby = null;
    roomCode = '';
    connecting = false;
    signalingState = 'connected';
  };

  const stopSession = (keepNet = false): void => {
    if (session && session.kind === 'local') session.dispose();
    session = null;
    lastView = null;
    gameOverHandled = false;
    gameOverDelay = 0;
    gameOverNewRecord = false;
    hud.setVisible(false);
    updateTouchVisibility();
    renderer.clearDynamicEntities();
    if (!keepNet) cleanupNetwork();
  };

  const applyLocalBindings = (assignedIds: readonly number[]): void => {
    const map = new Map<number, DeviceId>();
    for (let i = 0; i < assignedIds.length && i < localEntries.length; i++) {
      map.set(assignedIds[i], localEntries[i].device);
    }
    inputManager.setBindings(map);
  };

  const updateSettings = (patch: Partial<GameSettings>): void => {
    settings = { ...settings, ...patch };
    const validMaps = mapsForMode(settings.mode);
    if (!validMaps.some((m) => m.id === settings.mapId)) {
      settings.mapId = validMaps[0].id;
    }
    renderer.loadMap(getMap(settings.mapId));
    if (hostSession) {
      hostSession.setSettings(settings);
      activeLobby = hostSession.getLobby();
    }
    renderCurrentScreen();
  };

  const startLocalGame = (survivalCheckpoint?: SurvivalCheckpoint): void => {
    if (localEntries.length === 0) return;
    const touchOn = isTouchActive();
    const specs: PlayerSpec[] = localEntries.map((e, idx) => ({
      id: idx + 1,
      slot: idx,
      name: e.name,
      group: 0,
      aimAssist: deviceNeedsAimAssist(e.device) || (touchOn && e.device === 'kbm'),
      appearance: e.appearance,
    }));
    const gameSettings: GameSettings = { ...settings, aimAssist: prefs.aimAssist };
    renderer.loadMap(getMap(gameSettings.mapId));
    const local = new LocalSession(gameSettings, specs, Date.now() >>> 0, survivalCheckpoint);
    session = local;
    applyLocalBindings(local.localPlayerIds);
    enterPlaying();
  };

  const startTestGame = (): void => {
    localEntries = [newLocalEntry(0, 'kbm', 0)];
    nextLocalIdx = 1;
    const specs: PlayerSpec[] = [
      { id: 1, slot: 0, name: 'P1', group: 0, aimAssist: isTouchActive(), appearance: localEntries[0].appearance },
    ];
    const gameSettings: GameSettings = {
      ...DEFAULT_SETTINGS,
      mode: 'test',
      mapId: testMapId,
      aimAssist: prefs.aimAssist,
      test: cloneTestConfig(testConfig),
    };
    renderer.loadMap(getMap(gameSettings.mapId));
    const local = new LocalSession(gameSettings, specs);
    session = local;
    applyLocalBindings(local.localPlayerIds);
    enterPlaying();
  };

  const getActiveTestSession = (): LocalSession | null => {
    if (session instanceof LocalSession && session.world.mode.kind === 'test') return session;
    return null;
  };

  const openTestPanel = (): void => {
    if (!getActiveTestSession()) return;
    if (screen !== 'playing' && screen !== 'paused') return;
    sfx.stopLoops();
    screen = 'test-panel';
    updateTouchVisibility();
    loop.setPaused(true);
    renderCurrentScreen();
  };

  const startHostGame = (survivalCheckpoint?: SurvivalCheckpoint): void => {
    if (!hostSession) return;
    hostSession.setSettings({ ...settings, aimAssist: prefs.aimAssist });
    renderer.loadMap(getMap(settings.mapId));
    hostSession.startGame(Date.now() >>> 0, survivalCheckpoint);
    session = hostSession;
    applyLocalBindings(hostSession.localPlayerIds);
    enterPlaying();
  };

  /** Persist the finished run once: legacy per-map best plus the per-player local leaderboard. */
  const recordFinishedRun = (view: ViewState): void => {
    if (view.mode.kind === 'test') return;
    const mapId = settings.mapId;
    let newRecord = false;
    if (view.mode.kind === 'survival') {
      const bestScore = Math.max(0, ...view.players.map((p) => p.score));
      const bestCombo = Math.max(0, ...view.players.map((p) => p.bestCombo));
      newRecord = saveMapRecord(mapId, {
        wave: view.mode.wave,
        score: bestScore,
        kills: view.mode.totalKills,
        bestCombo,
      });
    }
    gameOverNewRecord = newRecord;
    const now = Date.now();
    recordLeaderboardRun({
      id: `${now.toString(36)}-${(++finishedRunSeq).toString(36)}-${view.tick.toString(36)}`,
      mode: view.mode.kind,
      mapId,
      wave: view.mode.kind === 'survival' ? view.mode.wave : 0,
      at: now,
      players: view.players.map((p) => ({
        name: p.name,
        score: p.score,
        kills: p.kills,
        deaths: p.deaths,
        bestCombo: p.bestCombo,
      })),
    });
  };

  const enterPlaying = (): void => {
    disposeCharacterEditorPreview();
    sfx.unlock();
    inputManager.resetAutoAim();
    screen = 'playing';
    gameOverHandled = false;
    gameOverDelay = 0;
    gameOverNewRecord = false;
    autoFocusPause = false;
    lastView = session?.getViewState(0) ?? null;
    uiRoot.innerHTML = '';
    hud.setVisible(true);
    updateTouchVisibility();
    menuNav.setActive(false);
    inputManager.setLobbyJoinListening(false);
    loop.setPaused(false);
    canvas.focus?.();
  };

  const openPause = (fromBlur: boolean): void => {
    if (screen !== 'playing' || !session) return;
    sfx.stopLoops();
    screen = 'paused';
    updateTouchVisibility();
    autoFocusPause = fromBlur;
    if (session.kind === 'local') loop.setPaused(true);
    renderCurrentScreen();
  };

  const resumeGame = (): void => {
    if ((screen !== 'paused' && screen !== 'test-panel') || !session) return;
    screen = 'playing';
    autoFocusPause = false;
    uiRoot.innerHTML = '';
    updateTouchVisibility();
    menuNav.setActive(false);
    loop.setPaused(false);
    canvas.focus?.();
  };

  const openMenu = (): void => {
    disposeCharacterEditorPreview();
    sfx.stopLoops();
    stopSession(false);
    screen = 'menu';
    updateTouchVisibility();
    loop.setPaused(false);
    if (window.location.hash.startsWith('#join=')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    renderCurrentScreen();
  };

  const copyRoomInvite = (): void => {
    const url = `${window.location.origin}${window.location.pathname}${window.location.search}#join=${roomCode}`;
    void navigator.clipboard?.writeText(url).catch(() => undefined);
  };

  const triggerReconnect = (kind: 'host' | 'client', allowRecreate: boolean): void => {
    const active = kind === 'host' ? hostSession : clientSession;
    const tr = active?.transport;
    if (tr instanceof PeerTransport && tr.ensureConnected(true)) return;
    if (!allowRecreate) return;
    if (kind === 'host' && roomCode) {
      void openHostLobby(roomCode);
    } else if (kind === 'client' && roomCode) {
      void joinOnlineRoom(roomCode);
    }
  };

  const handleSignalingState = (next: SignalingState, lobbyScreen: Screen): void => {
    if (signalingState === next) return;
    signalingState = next;
    if (screen === lobbyScreen || (screen === 'paused' && (session?.kind === 'host' || session?.kind === 'client'))) {
      renderCurrentScreen();
    }
  };

  const openHostLobby = async (preserveCode?: string): Promise<void> => {
    const keepState = typeof preserveCode === 'string' && preserveCode.length > 0;
    const savedEntries = keepState ? localEntries : [newLocalEntry(0, 'kbm', 0)];
    const savedNextIdx = keepState ? nextLocalIdx : 1;
    const targetCode = keepState ? normalizeRoomCode(preserveCode) : generateRoomCode();
    cleanupNetwork();
    localEntries = savedEntries;
    nextLocalIdx = savedNextIdx;
    roomCode = targetCode;
    connecting = true;
    signalingState = 'connected';
    screen = 'lobby-host';
    renderCurrentScreen();

    try {
      let tr: Transport;
      if (useBroadcast) {
        tr = await new Promise<Transport>((resolve) => {
          const b = new BroadcastTransport(roomCode, true, () => resolve(b));
        });
      } else {
        void requestLocalNetworkPermission();
        tr = await PeerTransport.createHost(
          roomCode,
          prefs,
          (msg) => showToast(t('toast.connectError', { msg })),
          (state) => handleSignalingState(state, 'lobby-host'),
        );
      }
      if (screen !== 'lobby-host') {
        tr.close();
        return;
      }
      connecting = false;
      signalingState = 'connected';
      hostSession = new HostSession(tr, roomCode, settings, {
        onLobbyChange: (lobby) => {
          activeLobby = lobby;
          syncLocalAutoNames();
          if (screen !== 'lobby-host') return;
          // Ping RTT snapshots arrive every ~1.5s. Patch those badges in place instead of
          // rebuilding the lobby panel (which would reset its scroll position and drop taps).
          if (sameLobbyView(renderedLobby, lobby)) updateLobbyPings(uiRoot, lobby.players);
          else renderCurrentScreen();
        },
        onPeerJoined: () => showToast(t('toast.peerJoined')),
        onPeerReconnected: (names) => showToast(t('toast.peerReconnected', { name: names.join(', ') })),
        onPeerLeft: (names) => showToast(t('toast.peerDisconnected', { name: names.join(', ') })),
      });
      hostSession.setHostLocalPlayers(makeLocalOffers());
      activeLobby = hostSession.getLobby();
      syncLocalAutoNames();
      renderCurrentScreen();
    } catch (err) {
      connecting = false;
      showToast(connectErrorText(err));
      openMenu();
    }
  };

  const joinOnlineRoom = async (rawCode: string): Promise<void> => {
    const clean = normalizeRoomCode(rawCode);
    if (clean.length < 4) return;
    cleanupNetwork();
    localEntries = [newLocalEntry(0, 'kbm', 0)];
    nextLocalIdx = 1;
    roomCode = clean;
    joinError = '';
    connecting = true;
    screen = 'join-prompt';
    renderCurrentScreen();

    try {
      let tr: Transport;
      if (useBroadcast) {
        tr = await new Promise<Transport>((resolve, reject) => {
          let done = false;
          const timer = window.setTimeout(() => {
            if (!done) {
              done = true;
              b.close();
              reject(new Error('Room not found'));
            }
          }, 8000);
          const b = new BroadcastTransport(clean, false, () => {
            if (!done) {
              done = true;
              window.clearTimeout(timer);
              resolve(b);
            }
          });
        });
      } else {
        await requestLocalNetworkPermission({ timeoutMs: 8000 });
        if (screen !== 'join-prompt' || roomCode !== clean) return;
        tr = await PeerTransport.joinRoom(
          clean,
          prefs,
          (msg) => showToast(t('toast.connectError', { msg })),
          (state) => handleSignalingState(state, 'lobby-client'),
        );
      }

      if (screen !== 'join-prompt') {
        tr.close();
        return;
      }

      clientSession = new ClientSession(
        tr,
        makeLocalOffers(),
        {
          onWelcome: (msg) => {
            connecting = false;
            if (!msg.ok) {
              if (msg.reason === 'version') {
                joinError = t('toast.protoMismatch', { local: PROTOCOL_VERSION, remote: msg.v });
              } else if (msg.reason === 'full') {
                joinError = t('toast.roomFull');
              } else {
                joinError = t('toast.connectError', { msg: msg.reason ?? 'rejected' });
              }
              cleanupNetwork();
              screen = 'join-prompt';
              renderCurrentScreen();
              return;
            }
            if (msg.lobby) {
              activeLobby = msg.lobby;
              syncLocalAutoNames();
              settings = { ...msg.lobby.settings };
              renderer.loadMap(getMap(settings.mapId));
            }
            screen = 'lobby-client';
            renderCurrentScreen();
          },
          onLobbyChange: (lobby) => {
            activeLobby = lobby;
            syncLocalAutoNames();
            if (lobby.settings.mapId !== settings.mapId) {
              renderer.loadMap(getMap(lobby.settings.mapId));
            }
            settings = { ...lobby.settings };
            if (screen !== 'lobby-client') return;
            // Only rebuild the lobby when something visible changed; ping-only snapshots are patched.
            if (sameLobbyView(renderedLobby, lobby)) updateLobbyPings(uiRoot, lobby.players);
            else renderCurrentScreen();
          },
          onGameStart: (msg) => {
            if (!clientSession) return;
            settings = { ...msg.settings };
            renderer.loadMap(getMap(msg.settings.mapId));
            session = clientSession;
            applyLocalBindings(clientSession.localPlayerIds);
            enterPlaying();
          },
          onReturnLobby: () => {
            stopSession(true);
            screen = 'lobby-client';
            renderCurrentScreen();
          },
          onHostDisconnect: () => {
            showToast(t('toast.hostDisconnected'), 4500);
            openMenu();
          },
        },
        getOrCreateClientToken(),
      );
    } catch (err) {
      connecting = false;
      joinError = connectErrorText(err);
      cleanupNetwork();
      screen = 'join-prompt';
      renderCurrentScreen();
    }
  };

  const renderCurrentScreen = (): void => {
    const inLobby = screen === 'lobby-single' || screen === 'lobby-local' || screen === 'lobby-host' || screen === 'lobby-client';
    inputManager.setLobbyJoinListening(inLobby);
    if (screen !== 'char-editor') disposeCharacterEditorPreview();

    if (screen === 'playing') {
      uiRoot.innerHTML = '';
      menuNav.setActive(false);
      return;
    }

    if (screen === 'menu') {
      renderMainMenu(uiRoot, {
        theme: prefs.theme,
        onSinglePlayer: () => {
          settings = { ...settings, mode: 'survival', mapId: mapsForMode('survival').some((m) => m.id === settings.mapId) ? settings.mapId : 'warehouse' };
          localEntries = [newLocalEntry(0, 'kbm', 0)];
          nextLocalIdx = 1;
          screen = 'lobby-single';
          renderCurrentScreen();
        },
        onLocalCoop: () => {
          localEntries = [newLocalEntry(0, 'kbm', 0)];
          nextLocalIdx = 1;
          screen = 'lobby-local';
          renderCurrentScreen();
        },
        onHostRoom: () => {
          void openHostLobby();
        },
        onJoinRoom: () => {
          joinError = '';
          roomCode = '';
          screen = 'join-prompt';
          renderCurrentScreen();
        },
        onLeaderboard: () => {
          screen = 'leaderboard';
          renderCurrentScreen();
        },
        onTestMode: () => {
          renderer.loadMap(getMap(testMapId));
          screen = 'lobby-test';
          renderCurrentScreen();
        },
        onSettings: () => {
          settingsReturn = 'menu';
          screen = 'settings';
          renderCurrentScreen();
        },
        onHelp: () => {
          helpReturn = 'menu';
          screen = 'help';
          renderCurrentScreen();
        },
        onToggleTheme: toggleLocalTheme,
        onToggleLang: () => {
          const next = getLang() === 'zh' ? 'en' : 'zh';
          prefs = { ...prefs, lang: next };
          savePrefs(prefs);
          setLang(next);
        },
      });
    } else if (screen === 'lobby-single' || screen === 'lobby-local' || screen === 'lobby-host' || screen === 'lobby-client') {
      const variant =
        screen === 'lobby-single'
          ? 'single'
          : screen === 'lobby-local'
            ? 'local'
            : screen === 'lobby-host'
              ? 'host'
              : 'client';
      // Mark this device's online roster rows so the Customize button sits on the player's own
      // row (instead of only in the local-device chips below the fold on a portrait phone).
      const localOnlineIds =
        variant === 'host'
          ? hostSession?.localPlayerIds
          : variant === 'client'
            ? clientSession?.localPlayerIds
            : undefined;
      const onlineLocalIndex: Record<number, number> = {};
      if (localOnlineIds) {
        for (const p of activeLobby?.players ?? []) {
          const i = localOnlineIds.indexOf(p.id);
          if (i < 0) continue;
          const localIdx = p.localIndex ?? localEntries[i]?.localIndex;
          if (localIdx !== undefined) onlineLocalIndex[p.id] = localIdx;
        }
      }
      renderLobby(uiRoot, {
        variant,
        roomCode,
        settings,
        localEntries,
        onlinePlayers: variant === 'host' || variant === 'client' ? (activeLobby?.players ?? []) : undefined,
        onlineLocalIndex,
        connecting,
        signalingState: variant === 'host' || variant === 'client' ? signalingState : undefined,
        onUpdateSettings: updateSettings,
        onAddDevice: (d) => {
          addLocalDevice(d);
        },
        onRemoveLocal: removeLocalEntry,
        onCustomizeLocal: (localIndex) => {
          charEditorReturn = screen;
          charEditorLocalIdx = localIndex;
          screen = 'char-editor';
          renderCurrentScreen();
        },
        onRenameLocal: renameLocalEntry,
        onStart: () => {
          if (variant === 'host') startHostGame();
          else startLocalGame();
        },
        onCopyInvite: copyRoomInvite,
        onReconnect:
          variant === 'host' || variant === 'client'
            ? () => triggerReconnect(variant, true)
            : undefined,
        onBack: () => {
          openMenu();
        },
      });
      renderedLobby = variant === 'host' || variant === 'client' ? activeLobby : null;
    } else if (screen === 'char-editor') {
      const entryIdx = Math.max(0, localEntries.findIndex((e) => e.localIndex === charEditorLocalIdx));
      const entry = localEntries[entryIdx];
      if (!entry) {
        screen = charEditorReturn;
        renderCurrentScreen();
        return;
      }
      renderCharacterEditor(uiRoot, {
        title: t('char.title', { name: entry.name }),
        slot: entryIdx,
        appearance: entry.appearance,
        onChange: (next) => {
          entry.appearance = next;
          const updatedApps = [...prefs.appearances];
          while (updatedApps.length < 4) updatedApps.push(defaultAppearanceForSlot(updatedApps.length));
          updatedApps[entryIdx % 4] = next;
          prefs = { ...prefs, appearances: updatedApps };
          savePrefs(prefs);
          syncOnlineLocalOffers();
        },
        onDone: () => {
          screen = charEditorReturn;
          renderCurrentScreen();
        },
      });
    } else if (screen === 'join-prompt') {
      renderJoinPrompt(uiRoot, {
        initialCode: roomCode,
        error: joinError,
        connecting,
        onJoin: (code) => {
          void joinOnlineRoom(code);
        },
        onBack: () => openMenu(),
      });
    } else if (screen === 'lobby-test') {
      renderTestSetup(uiRoot, {
        inGame: false,
        mapId: testMapId,
        config: testConfig,
        onChangeMap: (id) => {
          testMapId = id;
          renderer.loadMap(getMap(testMapId));
        },
        onChangeConfig: (cfg) => {
          testConfig = cfg;
        },
        onStart: () => startTestGame(),
        onBack: () => openMenu(),
      });
    } else if (screen === 'test-panel') {
      const testSess = getActiveTestSession();
      if (!testSess) {
        resumeGame();
        return;
      }
      renderTestSetup(uiRoot, {
        inGame: true,
        mapId: testMapId,
        config: testConfig,
        aliveZombies: testSess.world.zombies.length,
        onChangeConfig: (cfg) => {
          testConfig = cfg;
          applyTestConfigLive(testSess.world, testConfig, false);
        },
        onSpawnNow: (cfg) => {
          testConfig = cfg;
          const n = spawnTestZombies(testSess.world, testConfig);
          showToast(t('toast.testSpawned', { n }));
          const badge = uiRoot.querySelector<HTMLElement>('[data-alive-badge]');
          if (badge) badge.textContent = t('test.aliveBadge', { n: testSess.world.zombies.length });
        },
        onClearZombies: () => {
          clearTestZombies(testSess.world);
          showToast(t('toast.testCleared'));
          const badge = uiRoot.querySelector<HTMLElement>('[data-alive-badge]');
          if (badge) badge.textContent = t('test.aliveBadge', { n: testSess.world.zombies.length });
        },
        onRefill: () => {
          applyTestConfigLive(testSess.world, testConfig, true);
          showToast(t('toast.testRefilled'));
        },
        onBack: () => resumeGame(),
      });
    } else if (screen === 'paused') {
      const isTest = getActiveTestSession() !== null;
      const onlineKind = session?.kind === 'host' || session?.kind === 'client' ? session.kind : null;
      renderPause(uiRoot, {
        theme: prefs.theme,
        autoFocus: autoFocusPause,
        canRestart: session?.kind === 'local' || session?.kind === 'host',
        isTestMode: isTest,
        roomCode: onlineKind && roomCode ? roomCode : undefined,
        signalingState: onlineKind ? signalingState : undefined,
        onCopyInvite: onlineKind && roomCode ? copyRoomInvite : undefined,
        onReconnect: onlineKind ? () => triggerReconnect(onlineKind, false) : undefined,
        onOpenTestPanel: openTestPanel,
        onToggleTheme: toggleLocalTheme,
        onResume: resumeGame,
        onRestart: () => {
          if (session?.kind === 'host') startHostGame();
          else if (isTest) startTestGame();
          else startLocalGame();
        },
        onSettings: () => {
          settingsReturn = 'paused';
          screen = 'settings';
          renderCurrentScreen();
        },
        onHelp: () => {
          helpReturn = 'paused';
          screen = 'help';
          renderCurrentScreen();
        },
        onQuit: () => openMenu(),
      });
    } else if (screen === 'gameover' && lastView) {
      const retryCp =
        lastView.mode.kind === 'survival'
          ? session instanceof LocalSession
            ? session.world.survivalCheckpoint
            : session instanceof HostSession
              ? (session.world?.survivalCheckpoint ?? null)
              : null
          : null;
      renderGameOver(uiRoot, {
        state: lastView,
        newRecord: gameOverNewRecord,
        canRestart: session?.kind === 'local' || session?.kind === 'host',
        retryWave: retryCp ? retryCp.wave : undefined,
        onRetryWave: retryCp
          ? () => {
              if (session?.kind === 'host') startHostGame(retryCp);
              else startLocalGame(retryCp);
            }
          : undefined,
        onRestart: () => {
          if (session?.kind === 'host') startHostGame();
          else startLocalGame();
        },
        onQuit: () => openMenu(),
      });
    } else if (screen === 'settings') {
      renderSettings(uiRoot, {
        prefs,
        onChange: (patch) => {
          prefs = { ...prefs, ...patch };
          savePrefs(prefs);
          if (patch.theme) applyTheme(patch.theme);
          if (patch.lang) setLang(patch.lang);
          if (patch.quality) renderer.setQuality(patch.quality);
          if (patch.volume !== undefined) sfx.setVolume(patch.volume);
          if (patch.aimAssist !== undefined) settings.aimAssist = patch.aimAssist;
          if (patch.touchControls !== undefined) {
            updateTouchVisibility();
            syncOnlineLocalOffers();
          }
        },
        onBack: () => {
          screen = settingsReturn;
          renderCurrentScreen();
        },
      });
    } else if (screen === 'help') {
      renderHelp(uiRoot, {
        onBack: () => {
          screen = helpReturn;
          renderCurrentScreen();
        },
      });
    } else if (screen === 'leaderboard') {
      renderLeaderboard(uiRoot, {
        mode: leaderboardMode,
        onModeChange: (mode) => {
          leaderboardMode = mode;
          renderCurrentScreen();
          uiRoot.querySelector<HTMLElement>('.lb-tab.active')?.focus({ preventScroll: true });
        },
        onBack: () => openMenu(),
      });
    }

    menuNav.setActive(true);
  };

  onLangChange(() => {
    virtualGamepad.refreshLabels();
    if (screen !== 'playing') renderCurrentScreen();
  });

  // Recover PeerJS signaling when returning from mobile background / bfcache / offline
  const ensureOnlineSignaling = (forceReconnect = false): void => {
    if (connecting) return;
    if (hostSession && hostSession.transport instanceof PeerTransport) {
      const ok = hostSession.transport.ensureConnected(forceReconnect);
      if (!ok && screen === 'lobby-host' && roomCode && hostSession.transport.getPeers().length === 0) {
        void openHostLobby(roomCode);
      }
      return;
    }
    if (clientSession && clientSession.transport instanceof PeerTransport) {
      clientSession.transport.ensureConnected(forceReconnect);
    }
  };

  // Auto-pause single / local multiplayer when window loses focus
  const handleFocusLoss = (): void => {
    if (screen === 'playing' && session?.kind === 'local') {
      openPause(true);
    }
  };
  const handleForegroundReturn = (): void => {
    const awayMs = hiddenAt > 0 ? Date.now() - hiddenAt : 0;
    hiddenAt = 0;
    // PeerJS uses a 5s heartbeat; a longer background suspend often leaves a half-open socket.
    ensureOnlineSignaling(awayMs >= 5000);
  };
  window.addEventListener('blur', handleFocusLoss);
  window.addEventListener('pageshow', () => {
    if (!document.hidden) handleForegroundReturn();
  });
  window.addEventListener('online', () => {
    ensureOnlineSignaling(true);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (hiddenAt === 0) hiddenAt = Date.now();
      handleFocusLoss();
    } else {
      handleForegroundReturn();
    }
  });

  // Resize, F2 test panel & F3 debug overlay
  window.addEventListener('resize', () => renderer.resize());
  window.addEventListener('keydown', (e) => {
    if (e.code === 'F3') {
      e.preventDefault();
      showDebug = !showDebug;
      debugRoot.classList.toggle('show', showDebug);
    } else if (e.code === 'F2' && !e.repeat) {
      if (screen === 'playing' && getActiveTestSession()) {
        e.preventDefault();
        openTestPanel();
      } else if (screen === 'test-panel') {
        e.preventDefault();
        resumeGame();
      }
    } else if (screen === 'playing' && !e.repeat && (e.code === 'KeyT' || e.code === 'Slash')) {
      if (inputManager.toggleAutoAimForKey(e.code)) e.preventDefault();
    }
  });

  const resolveWorld = (pid: number, cx: number, cy: number) => renderer.screenToWorldForPlayer(pid, cx, cy);
  const hasLineOfSight = (fromX: number, fromY: number, toX: number, toY: number): boolean =>
    session?.hasBulletLineOfSight(fromX, fromY, toX, toY) ?? false;

  const loop = new FixedLoop(
    () => {
      if (!session || (screen !== 'playing' && screen !== 'paused' && screen !== 'test-panel' && screen !== 'gameover')) return;
      if ((screen === 'paused' || screen === 'test-panel') && session.kind === 'local') return;

      const curPlayers = lastView?.players ?? [];
      const curZombies = lastView?.zombies ?? [];
      const inputs =
        screen === 'playing'
          ? inputManager.sampleAll(curPlayers, resolveWorld, curZombies, hasLineOfSight)
          : new Map();
      const events = session.stepTick(inputs);
      if (events.length > 0) {
        sfx.consume(events);
        renderer.consumeEvents(events);
        hud.consumeEvents(events);
        inputManager.rumbleForEvents(events);
      }
    },
    (alpha, dt) => {
      const now = performance.now();
      sfx.update();

      // Poll network pings & lobby gamepad joins
      hostSession?.pollPing(dt);
      clientSession?.pollPing(dt);

      if (screen !== 'playing') {
        inputManager.pollLobbyJoin();
        if (suppressMenuConfirmOnce) {
          // Sync gamepad button state so holding the join press doesn't immediately click Start
          suppressMenuConfirmOnce = false;
          menuNav.syncGamepadButtons();
        } else {
          menuNav.poll(now);
        }
      }

      if (session && (screen === 'playing' || screen === 'paused' || screen === 'test-panel' || screen === 'gameover')) {
        const view = session.getViewState(dt);
        if (view) {
          lastView = view;
          renderer.render(view, session.getAlpha(alpha), session.localPlayerIds, dt);
          hud.update(
            view,
            dt,
            session.localPlayerIds,
            inputManager.getAutoAimPlayerIds(),
            session.kind === 'host' || session.kind === 'local',
          );
          if (screen === 'playing' && virtualGamepad.isVisible()) {
            const kbmIdx = localEntries.findIndex((e) => e.device === 'kbm');
            const touchPid = kbmIdx >= 0 ? session.localPlayerIds[kbmIdx] : session.localPlayerIds[0];
            const tp = touchPid !== undefined ? view.players.find((p) => p.id === touchPid) : view.players[0];
            virtualGamepad.updatePlayerState(tp);
          }
          if (view.gameOver && !gameOverHandled && screen !== 'gameover') {
            // Brief dramatic delay so the player's death collapse animation plays before showing Game Over
            gameOverDelay += dt;
            if (gameOverDelay >= 1.15) {
              gameOverHandled = true;
              recordFinishedRun(view);
              sfx.stopLoops();
              screen = 'gameover';
              updateTouchVisibility();
              renderCurrentScreen();
            }
          }
        } else {
          renderer.renderMenuBackground(dt);
        }
      } else {
        renderer.renderMenuBackground(dt);
      }

      if (showDebug) {
        const v = lastView;
        const wave = v && v.mode.kind === 'survival' ? v.mode.wave : 0;
        const zCount = v ? v.zombies.length : 0;
        const pCount = v ? v.players.length : 0;
        const ping = session ? session.getPingMs() : 0;
        debugRoot.innerHTML = `<div class="debug-box">FPS: ${loop.stats.fps} (${loop.stats.frameMs.toFixed(1)}ms) | Draws: ${renderer.getDrawCalls()}<br>Screen: ${screen} | Tick: ${v?.tick ?? 0} | Wave: ${wave}<br>Players: ${pCount} | Zombies: ${zCount} | Ping: ${ping}ms</div>`;
      }
    },
  );

  // Read-only debug interface for Playwright E2E smoke tests & perf inspection
  window.__debug = {
    getScreen: () => screen,
    getState: () => {
      const v = lastView ?? session?.getViewState(0) ?? null;
      if (!v) return null;
      return {
        tick: v.tick,
        mode: v.mode.kind,
        wave: v.mode.kind === 'survival' ? v.mode.wave : 0,
        zombies: v.zombies.length,
        players: v.players.map((p) => ({
          id: p.id,
          name: p.name,
          x: p.x,
          y: p.y,
          hp: p.hp,
          alive: p.alive,
          weapon: p.weapon,
          kills: p.kills,
          score: p.score,
        })),
        placeables: v.placeables.length,
        pickups: v.pickups.length,
        gameOver: v.gameOver,
        roomCode,
        fps: loop.stats.fps,
        drawCalls: renderer.getDrawCalls(),
        pingMs: session ? session.getPingMs() : 0,
      };
    },
  };

  renderCurrentScreen();
  updateTouchVisibility();
  loop.start();

  // Check invite hash `#join=ABC234`
  const checkJoinHash = () => {
    const m = window.location.hash.match(/^#join=([A-Za-z0-9]{4,8})$/);
    if (m && m[1]) {
      void joinOnlineRoom(m[1]);
    }
  };
  window.addEventListener('hashchange', checkJoinHash);
  checkJoinHash();
}

boot();
