import { describe, expect, it } from 'vitest';
import { DT } from '../src/config/balance';
import { ClientSession } from '../src/game/ClientSession';
import { HostSession } from '../src/game/HostSession';
import { LoopbackHub } from '../src/net/LoopbackTransport';
import { MSG_HELLO, PROTOCOL_VERSION, encodeJson, type LobbySnapshot, type WelcomeMsg } from '../src/net/protocol';
import { DEFAULT_SETTINGS, emptyInput, type PlayerInput } from '../src/sim/types';

describe('network HostSession + ClientSession over LoopbackTransport', () => {
  it('syncs 1 host + 2 clients over 600 ticks under latency and packet loss with bounded prediction error', () => {
    const hub = new LoopbackHub({ latencyMs: 35, jitterMs: 8, dropRate: 0.1, seed: 777 });
    const hostTr = hub.createEndpoint('host');
    const c1Tr = hub.createEndpoint('c1');
    const c2Tr = hub.createEndpoint('c2');

    const host = new HostSession(hostTr, 'ABC234', { ...DEFAULT_SETTINGS, mode: 'survival', mapId: 'warehouse' });
    host.setHostLocalPlayers([{ localIndex: 0, name: 'HostP1', aimAssist: false }]);

    let c1Welcome: WelcomeMsg | undefined;
    let c2Welcome: WelcomeMsg | undefined;
    let c1Started = false;
    let c2Started = false;

    const c1 = new ClientSession(c1Tr, [{ localIndex: 0, name: 'Client1', aimAssist: false }], {
      onWelcome: (m) => {
        c1Welcome = m;
      },
      onGameStart: () => {
        c1Started = true;
      },
    });
    const c2 = new ClientSession(c2Tr, [{ localIndex: 0, name: 'Client2', aimAssist: false }], {
      onWelcome: (m) => {
        c2Welcome = m;
      },
      onGameStart: () => {
        c2Started = true;
      },
    });

    hub.connect('host', 'c1');
    hub.connect('host', 'c2');
    hub.flush();

    expect((c1Welcome as WelcomeMsg | undefined)?.ok).toBe(true);
    expect((c2Welcome as WelcomeMsg | undefined)?.ok).toBe(true);
    expect(host.getLobby().players.length).toBe(3);

    host.startGame(98765);
    hub.flush();

    expect(c1Started).toBe(true);
    expect(c2Started).toBe(true);

    const hostPid = host.localPlayerIds[0];
    const c1Pid = c1.localPlayerIds[0];
    const c2Pid = c2.localPlayerIds[0];

    let maxPredErrC1 = 0;
    let maxPredErrC2 = 0;

    for (let t = 0; t < 600; t++) {
      // Smooth curved movement in open middle area of warehouse
      const hInp: PlayerInput = {
        ...emptyInput(),
        moveX: Math.cos(t * 0.03) * 0.6,
        moveY: Math.sin(t * 0.03) * 0.4,
        aimX: 1,
        aimY: 0,
        fire: t % 20 === 0,
      };
      const c1Inp: PlayerInput = {
        ...emptyInput(),
        moveX: Math.sin(t * 0.025) * 0.5,
        moveY: 0,
        aimX: -1,
        aimY: 0,
        fire: t % 25 === 0,
      };
      const c2Inp: PlayerInput = {
        ...emptyInput(),
        moveX: 0,
        moveY: Math.sin(t * 0.02) * 0.4,
        aimX: 0,
        aimY: -1,
      };

      c1.stepTick(new Map([[c1Pid, c1Inp]]));
      c2.stepTick(new Map([[c2Pid, c2Inp]]));
      host.stepTick(new Map([[hostPid, hInp]]));

      hub.step(DT * 1000);
      c1.getViewState(DT);
      c2.getViewState(DT);

      if (t > 60) {
        const e1 = c1.getPredictor(c1Pid)?.lastCorrectionDist ?? 0;
        const e2 = c2.getPredictor(c2Pid)?.lastCorrectionDist ?? 0;
        if (e1 > maxPredErrC1) maxPredErrC1 = e1;
        if (e2 > maxPredErrC2) maxPredErrC2 = e2;
      }
    }

    // Drain final snapshots + let clients settle
    for (let i = 0; i < 30; i++) {
      host.stepTick(new Map([[hostPid, emptyInput()]]));
      c1.stepTick(new Map([[c1Pid, emptyInput()]]));
      c2.stepTick(new Map([[c2Pid, emptyInput()]]));
      hub.step(DT * 1000);
      c1.getViewState(DT);
      c2.getViewState(DT);
    }
    hub.flush();
    const v1 = c1.getViewState(0.15)!;
    const v2 = c2.getViewState(0.15)!;
    const hw = host.world!;

    expect(v1).toBeTruthy();
    expect(v2).toBeTruthy();
    expect(v1.players.length).toBe(3);
    expect(v2.players.length).toBe(3);
    expect(v1.mode.kind === 'survival' && hw.mode.kind === 'survival' && v1.mode.wave === hw.mode.wave).toBe(true);
    expect(v1.zombies.length).toBeGreaterThan(0);
    expect(Math.abs(v1.zombies.length - hw.zombies.length)).toBeLessThanOrEqual(2);
    expect(Math.abs(v2.zombies.length - hw.zombies.length)).toBeLessThanOrEqual(2);

    // Check predicted client player positions match host closely after settling
    const hp1 = hw.getPlayer(c1Pid)!;
    const cp1 = v1.players.find((p) => p.id === c1Pid)!;
    expect(Math.hypot(hp1.x - cp1.x, hp1.y - cp1.y)).toBeLessThan(0.35);

    const hp2 = hw.getPlayer(c2Pid)!;
    const cp2 = v2.players.find((p) => p.id === c2Pid)!;
    expect(Math.hypot(hp2.x - cp2.x, hp2.y - cp2.y)).toBeLessThan(0.35);

    // Prediction reconciliation correction stays bounded even with 35ms latency + 10% packet loss
    expect(maxPredErrC1).toBeLessThan(1.5);
    expect(maxPredErrC2).toBeLessThan(1.5);

    c1.dispose();
    c2.dispose();
    host.dispose();
  });

  it('rejects a client with mismatched protocol version', () => {
    const hub = new LoopbackHub();
    const hostTr = hub.createEndpoint('host');
    const badTr = hub.createEndpoint('bad');

    const host = new HostSession(hostTr, 'XYZ789', { ...DEFAULT_SETTINGS });
    let welcome: WelcomeMsg | null = null;
    badTr.onMessage((_from, data) => {
      welcome = JSON.parse(new TextDecoder().decode(data.subarray(1))) as WelcomeMsg;
    });

    hub.connect('host', 'bad');
    badTr.send('host', encodeJson(MSG_HELLO, { v: PROTOCOL_VERSION + 99, players: [] }), 'reliable');
    hub.flush();

    expect(welcome).not.toBeNull();
    expect(welcome!.ok).toBe(false);
    expect(welcome!.reason).toBe('version');

    host.dispose();
    badTr.close();
  });

  it('replicates beingRevived and directly revives a downed client on wave clear', () => {
    const hub = new LoopbackHub();
    const hostTr = hub.createEndpoint('host');
    const c1Tr = hub.createEndpoint('c1');
    const host = new HostSession(hostTr, 'ABC234', { ...DEFAULT_SETTINGS, mode: 'survival', mapId: 'warehouse' });
    host.setHostLocalPlayers([{ localIndex: 0, name: 'HostP1', aimAssist: false }]);
    const c1 = new ClientSession(c1Tr, [{ localIndex: 0, name: 'Client1', aimAssist: false }]);
    hub.connect('host', 'c1');
    hub.flush();
    host.startGame(123);
    hub.flush();

    const hostPid = host.localPlayerIds[0];
    const c1Pid = c1.localPlayerIds[0];
    const w = host.world!;
    if (w.mode.kind === 'survival') {
      w.mode.wave = 1;
      w.mode.phase = 'active';
      w.mode.toSpawn = 0;
      w.mode.waveTotal = 0;
      w.mode.bossSpawned = true;
    }
    // Keep one distant zombie alive so the wave does not clear yet.
    w.spawnZombie('walker', 2.5, 2.5);
    const hp = w.getPlayer(hostPid)!;
    const cp = w.getPlayer(c1Pid)!;
    hp.x = hp.prevX = 14.5;
    hp.y = hp.prevY = 14.5;
    hp.invuln = 0;
    cp.x = cp.prevX = 15.0;
    cp.y = cp.prevY = 14.5;
    cp.invuln = 0;
    cp.downed = true;
    cp.downTimer = 10;
    cp.reviveProgress = 0.25;
    cp.hp = 1;

    // Host ticks with the standing teammate in range: downed client becomes beingRevived.
    host.stepTick(new Map([[hostPid, emptyInput()]]));
    expect(cp.beingRevived).toBe(true);
    for (let i = 0; i < 3; i++) {
      host.stepTick(new Map([[hostPid, emptyInput()]]));
      c1.stepTick(new Map([[c1Pid, emptyInput()]]));
      hub.step(DT * 1000);
    }
    hub.flush();
    const v1 = c1.getViewState(0.05)!;
    const viewed1 = v1.players.find((p) => p.id === c1Pid)!;
    expect(viewed1.downed).toBe(true);
    expect(viewed1.beingRevived).toBe(true);

    // Wave clears while the client is still downed and counting down -> direct revive.
    w.zombies = [];
    const evs = host.stepTick(new Map([[hostPid, emptyInput()]]));
    expect(evs.some((e) => e.t === 'revive' && e.pid === c1Pid)).toBe(true);
    expect(cp.downed).toBe(false);
    expect(cp.hp).toBe(cp.maxHp * 0.5);
    for (let i = 0; i < 3; i++) {
      host.stepTick(new Map([[hostPid, emptyInput()]]));
      hub.step(DT * 1000);
    }
    const clientEvents = c1.stepTick(new Map([[c1Pid, emptyInput()]]));
    hub.flush();
    expect(clientEvents.some((e) => e.t === 'revive' && e.pid === c1Pid)).toBe(true);
    const v2 = c1.getViewState(0.05)!;
    const viewed2 = v2.players.find((p) => p.id === c1Pid)!;
    expect(viewed2.downed).toBe(false);
    expect(viewed2.beingRevived).toBe(false);

    c1.dispose();
    host.dispose();
  });

  it('treats only the first accepted WELCOME as the join handshake, not local-offer update acks', () => {
    const hub = new LoopbackHub();
    const hostTr = hub.createEndpoint('host');
    const clientTr = hub.createEndpoint('client');

    const host = new HostSession(hostTr, 'ABC234', { ...DEFAULT_SETTINGS });
    host.setHostLocalPlayers([{ localIndex: 0, name: 'HostP1', aimAssist: false }]);

    let welcomeCount = 0;
    let latestLobby: LobbySnapshot | null = null;
    const client = new ClientSession(
      clientTr,
      [
        {
          localIndex: 0,
          name: 'Guest',
          aimAssist: false,
          appearance: { color: 0, hat: 0, hatColor: 0, face: 0, skin: 0, gear: 0 },
        },
      ],
      {
        onWelcome: (m) => {
          if (m.ok) welcomeCount++;
        },
        onLobbyChange: (lobby) => {
          latestLobby = lobby;
        },
      },
    );

    hub.connect('host', 'client');
    hub.flush();
    expect(welcomeCount).toBe(1);
    expect(latestLobby!.players.find((p) => !p.isHost)!.appearance!.color).toBe(0);

    // Changing appearance makes the host ack the updated local offers with another WELCOME.
    client.updateLocalPlayers([
      {
        localIndex: 0,
        name: 'Guest',
        aimAssist: false,
        appearance: { color: 4, hat: 0, hatColor: 0, face: 0, skin: 0, gear: 0 },
      },
    ]);
    hub.flush();

    const clientSlot = host.getLobby().players.find((p) => !p.isHost)!;
    expect(clientSlot.appearance!.color).toBe(4);
    expect(latestLobby!.players.find((p) => !p.isHost)!.appearance!.color).toBe(4);
    expect(welcomeCount).toBe(1);

    client.dispose();
    host.dispose();
  });

  it('assigns slot-based default names to blank offers so joiners become P2/P3 instead of all P1', () => {
    const hub = new LoopbackHub();
    const host = new HostSession(hub.createEndpoint('host'), 'NM2345', { ...DEFAULT_SETTINGS });
    host.setHostLocalPlayers([{ localIndex: 0, name: '', aimAssist: false }]);

    const c1 = new ClientSession(hub.createEndpoint('c1'), [{ localIndex: 0, name: '', aimAssist: false }], {});
    const c2 = new ClientSession(hub.createEndpoint('c2'), [{ localIndex: 0, name: '', aimAssist: false }], {});
    hub.connect('host', 'c1');
    hub.flush();
    hub.connect('host', 'c2');
    hub.flush();

    // The host's own blank offer is P1, then joiners get the default for their real room slot.
    expect(host.getLobby().players.map((p) => `${p.slot}:${p.name}`)).toEqual(['0:P1', '1:P2', '2:P3']);
    expect(c1.getLobby()?.players.map((p) => p.name)).toEqual(['P1', 'P2', 'P3']);
    expect(c2.getLobby()?.players.map((p) => p.name)).toEqual(['P1', 'P2', 'P3']);

    // An explicit custom name is kept instead of receiving the slot default.
    c2.updateLocalPlayers([{ localIndex: 0, name: 'Rook', aimAssist: false }]);
    hub.flush();
    expect(host.getLobby().players.map((p) => p.name)).toEqual(['P1', 'P2', 'Rook']);

    // An auto-named client that later updates (e.g. appearance) still sends a blank name and keeps P2.
    c1.updateLocalPlayers([
      {
        localIndex: 0,
        name: '',
        aimAssist: false,
        appearance: { color: 3, hat: 0, hatColor: 0, face: 0, skin: 0, gear: 0 },
      },
    ]);
    hub.flush();
    expect(host.getLobby().players.map((p) => p.name)).toEqual(['P1', 'P2', 'Rook']);

    // When P2 leaves, the next blank joiner takes the freed slot 1 and becomes P2 again.
    hub.disconnect('host', 'c1');
    hub.flush();
    const c3 = new ClientSession(hub.createEndpoint('c3'), [{ localIndex: 0, name: '', aimAssist: false }], {});
    hub.connect('host', 'c3');
    hub.flush();
    expect(host.getLobby().players.map((p) => `${p.slot}:${p.name}`)).toEqual(['0:P1', '1:P2', '2:Rook']);

    c1.dispose();
    c2.dispose();
    c3.dispose();
    host.dispose();
  });

  it('allows a new player to join mid-game at a spawn point and syncs their name to existing clients', () => {
    const hub = new LoopbackHub();
    const host = new HostSession(hub.createEndpoint('host'), 'MID123', { ...DEFAULT_SETTINGS, mode: 'survival', mapId: 'warehouse' });
    host.setHostLocalPlayers([{ localIndex: 0, name: 'Host', aimAssist: false }]);

    let c1Started = false;
    const c1 = new ClientSession(
      hub.createEndpoint('c1'),
      [{ localIndex: 0, name: 'Alice', aimAssist: false }],
      { onGameStart: () => { c1Started = true; } },
      'tok-alice',
    );
    hub.connect('host', 'c1');
    hub.flush();

    host.startGame(42);
    hub.flush();
    expect(c1Started).toBe(true);

    // Mid-game join by Bob
    let c2Welcome: WelcomeMsg | undefined;
    let c2Started = false;
    const c2 = new ClientSession(
      hub.createEndpoint('c2'),
      [{ localIndex: 0, name: 'Bob', aimAssist: false }],
      {
        onWelcome: (m) => { c2Welcome = m; },
        onGameStart: () => { c2Started = true; },
      },
      'tok-bob',
    );
    hub.connect('host', 'c2');
    hub.flush();

    expect(c2Welcome?.ok).toBe(true);
    expect(c2Started).toBe(true);
    expect(host.world!.players.length).toBe(3);

    const bobId = c2.localPlayerIds[0];
    const bob = host.world!.getPlayer(bobId)!;
    const expectedSpawn = host.world!.grid.playerSpawns[bob.slot % host.world!.grid.playerSpawns.length];
    expect(bob.name).toBe('Bob');
    expect(bob.x).toBeCloseTo(expectedSpawn.x, 4);
    expect(bob.y).toBeCloseTo(expectedSpawn.y, 4);
    expect(bob.score).toBe(0);
    expect(bob.unlocked).toBe(1);
    expect(bob.alive).toBe(true);

    // Advance a few ticks so both clients receive snapshots
    for (let i = 0; i < 12; i++) {
      host.stepTick(new Map([[host.localPlayerIds[0], emptyInput()]]));
      hub.step(DT * 1000);
      c1.getViewState(DT);
      c2.getViewState(DT);
    }
    hub.flush();
    const viewOnAlice = c1.getViewState(0.1)!;
    const bobOnAlice = viewOnAlice.players.find((p) => p.id === bobId);
    expect(bobOnAlice?.name).toBe('Bob');

    const viewOnBob = c2.getViewState(0.1)!;
    expect(viewOnBob.players.find((p) => p.id === bobId)?.name).toBe('Bob');

    c1.dispose();
    c2.dispose();
    host.dispose();
  });

  it('restores a disconnected player weapons, unlocks, ammo, score, kills and perks at spawn point on reconnect', () => {
    const hub = new LoopbackHub();
    const reconnected: string[] = [];
    const host = new HostSession(
      hub.createEndpoint('host'),
      'REC456',
      { ...DEFAULT_SETTINGS, mode: 'survival', mapId: 'warehouse' },
      { onPeerReconnected: (names) => reconnected.push(...names) },
    );
    host.setHostLocalPlayers([{ localIndex: 0, name: 'Host', aimAssist: false }]);

    const c1 = new ClientSession(
      hub.createEndpoint('c1'),
      [{ localIndex: 0, name: 'Alice', aimAssist: false }],
      {},
      'tok-alice-reconnect',
    );
    hub.connect('host', 'c1');
    hub.flush();

    host.startGame(99);
    hub.flush();

    const origId = c1.localPlayerIds[0];
    const pBefore = host.world!.getPlayer(origId)!;
    const origSlot = pBefore.slot;
    pBefore.x = 20;
    pBefore.y = 14;
    pBefore.hp = 35;
    pBefore.unlocked = 0b1111; // pistol + uzi + shotgun + grenade
    pBefore.levels[1] = 3;
    pBefore.levels[2] = 2;
    pBefore.ammo[1] = 88;
    pBefore.ammo[2] = 17;
    pBefore.weapon = 'shotgun';
    pBefore.score = 12345;
    pBefore.kills = 42;
    pBefore.deaths = 1;
    pBefore.bestCombo = 19;
    pBefore.perks = { piercing: 2 };

    // Disconnect Alice
    hub.disconnect('host', 'c1');
    hub.flush();
    expect(host.world!.getPlayer(origId)).toBeUndefined();

    // Reconnect Alice with the same token (e.g. reopened share link on phone)
    let c1bStarted = false;
    const c1b = new ClientSession(
      hub.createEndpoint('c1b'),
      [{ localIndex: 0, name: 'Alice', aimAssist: false }],
      { onGameStart: () => { c1bStarted = true; } },
      'tok-alice-reconnect',
    );
    hub.connect('host', 'c1b');
    hub.flush();

    expect(c1bStarted).toBe(true);
    expect(reconnected).toEqual(['Alice']);
    expect(c1b.localPlayerIds).toEqual([origId]);

    const pAfter = host.world!.getPlayer(origId)!;
    const sp = host.world!.grid.playerSpawns[origSlot % host.world!.grid.playerSpawns.length];
    expect(pAfter.slot).toBe(origSlot);
    expect(pAfter.x).toBeCloseTo(sp.x, 4);
    expect(pAfter.y).toBeCloseTo(sp.y, 4);
    expect(pAfter.alive).toBe(true);
    expect(pAfter.hp).toBe(pAfter.maxHp);
    expect(pAfter.invuln).toBeGreaterThan(0);
    expect(pAfter.unlocked).toBe(0b1111);
    expect(pAfter.levels[1]).toBe(3);
    expect(pAfter.levels[2]).toBe(2);
    expect(pAfter.ammo[0]).toBe(-1); // pistol stays infinite
    expect(pAfter.ammo[1]).toBe(88);
    expect(pAfter.ammo[2]).toBe(17);
    expect(pAfter.weapon).toBe('shotgun');
    expect(pAfter.score).toBe(12345);
    expect(pAfter.kills).toBe(42);
    expect(pAfter.deaths).toBe(1);
    expect(pAfter.bestCombo).toBe(19);
    expect(pAfter.perks).toEqual({ piercing: 2 });

    c1.dispose();
    c1b.dispose();
    host.dispose();
  });

  it('treats a duplicate clientToken as a new player while the original owner is still connected', () => {
    const hub = new LoopbackHub();
    const host = new HostSession(hub.createEndpoint('host'), 'DUP789', { ...DEFAULT_SETTINGS, mode: 'survival', mapId: 'warehouse' });
    host.setHostLocalPlayers([{ localIndex: 0, name: 'Host', aimAssist: false }]);

    const tab1 = new ClientSession(hub.createEndpoint('tab1'), [{ localIndex: 0, name: 'Tab1', aimAssist: false }], {}, 'shared-tok');
    hub.connect('host', 'tab1');
    hub.flush();
    host.startGame(7);
    hub.flush();

    const p1 = host.world!.getPlayer(tab1.localPlayerIds[0])!;
    p1.score = 500;
    p1.unlocked = 0b111;

    // Second tab sharing the same localStorage token joins mid-game
    const tab2 = new ClientSession(hub.createEndpoint('tab2'), [{ localIndex: 0, name: 'Tab2', aimAssist: false }], {}, 'shared-tok');
    hub.connect('host', 'tab2');
    hub.flush();

    expect(tab2.localPlayerIds[0]).not.toBe(tab1.localPlayerIds[0]);
    const p2 = host.world!.getPlayer(tab2.localPlayerIds[0])!;
    expect(p2.score).toBe(0);
    expect(p2.unlocked).toBe(1);
    expect(host.world!.getPlayer(tab1.localPlayerIds[0])!.score).toBe(500);

    tab1.dispose();
    tab2.dispose();
    host.dispose();
  });

  it('keeps requested custom names when unique and assigns a free P{n} name only on collision', () => {
    const hub = new LoopbackHub();
    const host = new HostSession(hub.createEndpoint('host'), 'UNQ123', { ...DEFAULT_SETTINGS, mode: 'survival', mapId: 'warehouse' });
    host.setHostLocalPlayers([{ localIndex: 0, name: 'Alice', aimAssist: false }]);

    // Unique custom name + appearance are preserved
    const bob = new ClientSession(
      hub.createEndpoint('bob'),
      [
        {
          localIndex: 0,
          name: 'Bob',
          aimAssist: false,
          appearance: { color: 3, hat: 2, hatColor: 1, face: 1, skin: 2, gear: 1 },
        },
      ],
      {},
    );
    hub.connect('host', 'bob');
    hub.flush();
    expect(host.getLobby().players.map((p) => `${p.slot}:${p.name}`)).toEqual(['0:Alice', '1:Bob']);
    expect(host.getLobby().players[1].appearance).toMatchObject({ color: 3, hat: 2, hatColor: 1, face: 1, skin: 2, gear: 1 });

    // Updating appearance keeps Bob's own name (does not self-collide)
    bob.updateLocalPlayers([
      {
        localIndex: 0,
        name: 'Bob',
        aimAssist: false,
        appearance: { color: 5, hat: 2, hatColor: 1, face: 1, skin: 2, gear: 1 },
      },
    ]);
    hub.flush();
    expect(host.getLobby().players.map((p) => p.name)).toEqual(['Alice', 'Bob']);

    // Case-insensitive duplicate name falls back to host-assigned P{slot+1}
    const aliceClone = new ClientSession(
      hub.createEndpoint('clone'),
      [{ localIndex: 0, name: 'alice', aimAssist: false }],
      {},
    );
    hub.connect('host', 'clone');
    hub.flush();
    expect(host.getLobby().players.map((p) => `${p.slot}:${p.name}`)).toEqual(['0:Alice', '1:Bob', '2:P3']);

    // If preferred P4 is already taken, fallback picks the first free P{n}
    host.setHostLocalPlayers([{ localIndex: 0, name: 'P4', aimAssist: false }]);
    const bobClone = new ClientSession(
      hub.createEndpoint('bob2'),
      [{ localIndex: 0, name: 'bob', aimAssist: false }],
      {},
    );
    hub.connect('host', 'bob2');
    hub.flush();
    expect(host.getLobby().players.map((p) => `${p.slot}:${p.name}`)).toEqual(['0:P4', '1:Bob', '2:P3', '3:P1']);

    bob.dispose();
    aliceClone.dispose();
    bobClone.dispose();
    host.dispose();
  });
});
