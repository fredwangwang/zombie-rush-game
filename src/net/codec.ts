import {
  packAppearance,
  unpackAppearance,
  type PlayerAppearance,
} from '../config/appearance';
import { comboDuration } from '../config/balance';
import { PERK_ORDER, type PerkId } from '../config/perks';
import { ZOMBIES } from '../config/zombies';
import {
  WEAPON_ORDER,
  ZOMBIE_KINDS,
  type ArmorKind,
  type ModeState,
  type PickupKind,
  type PlaceableKind,
  type ProjectileKind,
  type ViewState,
  type WeaponId,
  type ZombieKind,
  type ZombieState,
} from '../sim/types';
import { MSG_SNAPSHOT } from './protocol';

const ZOMBIE_STATES: readonly ZombieState[] = ['chase', 'attack', 'windup', 'charge', 'slam', 'fuse', 'spit'];
const PROJ_KINDS: readonly ProjectileKind[] = ['grenade', 'rocket', 'fireball', 'acid', 'bomblet'];
const PLACE_KINDS: readonly PlaceableKind[] = ['barricade', 'barrel', 'mine'];
const PICKUP_KINDS: readonly PickupKind[] = ['ammo', 'health', 'weapon', 'armor', 'thorns', 'revive'];

const TWO_PI = Math.PI * 2;

export function quantCoord(v: number): number {
  return Math.max(-32767, Math.min(32767, Math.round(v * 100)));
}
export function dequantCoord(q: number): number {
  return q / 100;
}
export function quantAngle(a: number): number {
  const norm = ((a % TWO_PI) + TWO_PI) % TWO_PI;
  return Math.round((norm / TWO_PI) * 255) & 255;
}
export function dequantAngle(q: number): number {
  return (q / 255) * TWO_PI;
}

export interface SnapPlayer {
  id: number;
  slot: number;
  appearance: PlayerAppearance;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  hp: number;
  armor: number;
  armorKind: ArmorKind;
  alive: boolean;
  downed: boolean;
  downTimer: number;
  reviveProgress: number;
  beingRevived: boolean;
  respawnTimer: number;
  invuln: number;
  weapon: WeaponId;
  unlocked: number;
  ammo: number[];
  levels: number[];
  charge: number;
  combo: number;
  comboTimer: number;
  bestCombo: number;
  kills: number;
  deaths: number;
  score: number;
  hurtFlash: boolean;
  moving: boolean;
  burn: boolean;
  lastSeq: number;
  perks: Partial<Record<PerkId, number>>;
  pendingPerks: PerkId[] | null;
}

export interface SnapZombie {
  id: number;
  kind: ZombieKind;
  x: number;
  y: number;
  angle: number;
  hpFrac: number; // 0..1
  state: ZombieState;
  hurt: boolean;
  burn: boolean;
  /** Seconds of railgun slow left (quantized to 0.1s). */
  slow: number;
}

export interface SnapProjectile {
  id: number;
  kind: ProjectileKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
}

export interface SnapPlaceable {
  id: number;
  kind: PlaceableKind;
  cx: number;
  cy: number;
  hpFrac: number;
  armed: boolean;
  fuse: boolean;
}

export interface SnapPickup {
  id: number;
  kind: PickupKind;
  weapon: WeaponId | null;
  x: number;
  y: number;
  blinking: boolean;
}

export interface SnapHazard {
  id: number;
  x: number;
  y: number;
  radius: number;
  lifeFrac: number;
}

export interface DecodedSnapshot {
  tick: number;
  keyframe: boolean;
  gameOver: boolean;
  mode: ModeState;
  players: SnapPlayer[];
  zombies: SnapZombie[];
  removedZombies: number[];
  projectiles: SnapProjectile[];
  placeables: SnapPlaceable[];
  pickups: SnapPickup[];
  hazards: SnapHazard[];
}

class Writer {
  private buf: ArrayBuffer;
  private dv: DataView;
  private pos = 0;

  constructor(initial = 2048) {
    this.buf = new ArrayBuffer(initial);
    this.dv = new DataView(this.buf);
  }

  private ensure(n: number): void {
    if (this.pos + n <= this.buf.byteLength) return;
    let next = this.buf.byteLength * 2;
    while (next < this.pos + n) next *= 2;
    const nb = new ArrayBuffer(next);
    new Uint8Array(nb).set(new Uint8Array(this.buf, 0, this.pos));
    this.buf = nb;
    this.dv = new DataView(nb);
  }

  u8(v: number): void {
    this.ensure(1);
    this.dv.setUint8(this.pos++, v & 255);
  }
  u16(v: number): void {
    this.ensure(2);
    this.dv.setUint16(this.pos, v & 0xffff, true);
    this.pos += 2;
  }
  i16(v: number): void {
    this.ensure(2);
    this.dv.setInt16(this.pos, v, true);
    this.pos += 2;
  }
  u32(v: number): void {
    this.ensure(4);
    this.dv.setUint32(this.pos, v >>> 0, true);
    this.pos += 4;
  }
  finish(): Uint8Array {
    return new Uint8Array(this.buf, 0, this.pos);
  }
}

class Reader {
  private dv: DataView;
  private pos = 0;
  constructor(data: Uint8Array) {
    this.dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }
  u8(): number {
    return this.dv.getUint8(this.pos++);
  }
  u16(): number {
    const v = this.dv.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }
  i16(): number {
    const v = this.dv.getInt16(this.pos, true);
    this.pos += 2;
    return v;
  }
  u32(): number {
    const v = this.dv.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }
}

interface ZombieBaseline {
  qx: number;
  qy: number;
  qa: number;
  qhp: number;
  meta: number;
  qslow: number;
}

/**
 * Stateful delta encoder for host -> clients.
 * Emits a full keyframe every `keyframeEvery` snapshots (default 20 = 1s at 20Hz),
 * and compact delta updates in between.
 */
export class SnapshotEncoder {
  private baseline = new Map<number, ZombieBaseline>();
  private count = 0;
  private keyframeEvery: number;

  constructor(keyframeEvery = 20) {
    this.keyframeEvery = keyframeEvery;
  }

  reset(): void {
    this.baseline.clear();
    this.count = 0;
  }

  encode(state: ViewState, forceKeyframe = false): Uint8Array {
    const isKeyframe = forceKeyframe || this.count % this.keyframeEvery === 0;
    this.count++;
    return encodeSnapshot(state, isKeyframe ? null : this.baseline);
  }
}

/**
 * Encode `ViewState` into a compact binary packet.
 * Pass `baseline = null` for a full keyframe, or a `Map` for delta encoding (mutated to new state).
 */
export function encodeSnapshot(state: ViewState, baseline: Map<number, ZombieBaseline> | null = null): Uint8Array {
  const isKeyframe = baseline === null;
  const w = new Writer(2048);

  w.u8(MSG_SNAPSHOT);
  w.u32(state.tick);
  w.u8(
    (isKeyframe ? 1 : 0) |
      (state.gameOver ? 2 : 0) |
      (state.mode.kind === 'deathmatch' ? 4 : state.mode.kind === 'test' ? 8 : 0),
  );

  // Mode header
  if (state.mode.kind === 'survival') {
    w.u16(state.mode.wave);
    w.u8(
      state.mode.phase === 'active'
        ? 1
        : state.mode.phase === 'perk_select'
          ? 2
          : state.mode.phase === 'victory'
            ? 3
            : 0,
    );
    w.u16(Math.round(Math.max(0, state.mode.restTimer) * 10));
    w.u16(Math.round(Math.max(0, state.mode.perkSelectElapsed) * 10));
    w.u16(state.mode.toSpawn);
    w.u16(state.mode.waveTotal);
    w.u16(state.mode.totalKills);
  } else if (state.mode.kind === 'deathmatch') {
    w.u16(Math.round(Math.max(0, state.mode.timeLeft) * 10));
    w.u16(state.mode.killLimit);
    w.i16(state.mode.winner);
  } else {
    w.u16(Math.min(65535, state.mode.totalSpawned));
    w.u16(Math.min(65535, state.mode.totalKills));
    w.u8((state.mode.invincible ? 1 : 0) | (state.mode.infiniteAmmo ? 2 : 0));
  }

  // Players (always full — max 4)
  w.u8(state.players.length);
  for (const p of state.players) {
    w.u16(p.id);
    w.u8(p.slot);
    w.u32(packAppearance(p.appearance));
    w.i16(quantCoord(p.x));
    w.i16(quantCoord(p.y));
    w.i16(quantCoord(p.vx));
    w.i16(quantCoord(p.vy));
    w.u8(quantAngle(p.angle));
    w.u8(Math.max(0, Math.min(255, Math.round(p.hp))));
    w.u8(Math.max(0, Math.min(255, Math.round(p.armor))));
    let pflags = 0;
    if (p.alive) pflags |= 1;
    if (p.downed) pflags |= 2;
    if (p.hurtFlash > 0) pflags |= 4;
    if (p.moving) pflags |= 8;
    if (p.burn > 0) pflags |= 16;
    if (p.invuln > 0) pflags |= 32;
    if (p.armor > 0 && p.armorKind === 'thorns') pflags |= 64;
    if (p.beingRevived) pflags |= 128;
    w.u8(pflags);
    w.u8(Math.min(255, Math.round(p.downTimer * 4)));
    w.u8(Math.min(255, Math.round(p.reviveProgress * 255)));
    w.u8(Math.min(255, Math.round(p.respawnTimer * 10)));
    w.u8(WEAPON_ORDER.indexOf(p.weapon));
    w.u16(p.unlocked);
    for (let i = 0; i < WEAPON_ORDER.length; i++) {
      w.u16(p.ammo[i] < 0 ? 0xffff : Math.min(65534, p.ammo[i]));
    }
    // Pack 10 weapon levels (2 bits each -> 3 bytes)
    let lvls = 0;
    for (let i = 0; i < WEAPON_ORDER.length; i++) lvls |= ((p.levels[i] - 1) & 3) << (i * 2);
    w.u32(lvls);
    w.u8(Math.min(255, Math.round(p.charge * 255)));
    w.u16(Math.min(65535, p.combo));
    const cDur = p.combo > 0 ? comboDuration(p.combo) : 1;
    w.u8(p.combo > 0 ? Math.max(0, Math.min(255, Math.round((Math.min(cDur, Math.max(0, p.comboTimer)) / cDur) * 255))) : 0);
    w.u16(Math.min(65535, p.bestCombo));
    w.u16(Math.min(65535, p.kills));
    w.u16(Math.min(65535, p.deaths));
    w.u32(Math.min(0xffffffff, Math.round(p.score)));
    w.u32(p.lastSeq >>> 0);
    const perkEntries: [number, number][] = [];
    for (let k = 0; k < PERK_ORDER.length; k++) {
      const cnt = p.perks?.[PERK_ORDER[k]] ?? 0;
      if (cnt > 0) perkEntries.push([k, Math.min(255, cnt)]);
    }
    w.u8(perkEntries.length);
    for (const [k, cnt] of perkEntries) {
      w.u8(k);
      w.u8(cnt);
    }
    const pend = p.pendingPerks;
    w.u8(pend ? Math.min(8, pend.length) : 0);
    if (pend) {
      for (let k = 0; k < Math.min(8, pend.length); k++) {
        w.u8(Math.max(0, PERK_ORDER.indexOf(pend[k])));
      }
    }
  }

  // Zombies (10 bytes each; delta-compressed when baseline provided)
  const sentZombies: { id: number; qx: number; qy: number; qa: number; qhp: number; meta: number; qslow: number }[] = [];
  const currentIds = new Set<number>();
  for (const z of state.zombies) {
    if (z.hp <= 0) continue;
    currentIds.add(z.id);
    const qx = quantCoord(z.x);
    const qy = quantCoord(z.y);
    const qa = quantAngle(z.angle);
    const qhp = Math.max(1, Math.min(255, Math.round((z.hp / Math.max(1, z.maxHp)) * 255)));
    const kindIdx = ZOMBIE_KINDS.indexOf(z.kind) & 15;
    const stateIdx = ZOMBIE_STATES.indexOf(z.state) & 7;
    // Pack kind (4b) + state (3b) + hurtFlash (1b) into meta; burn (1b) shares the high bit of qslow (7b).
    const meta = kindIdx | (stateIdx << 4) | (z.hurtFlash > 0 ? 128 : 0);
    const qslow = Math.min(127, Math.max(0, Math.round(z.slow * 10))) | (z.burn > 0 ? 128 : 0);

    if (baseline) {
      const prev = baseline.get(z.id);
      if (prev && prev.qx === qx && prev.qy === qy && prev.qa === qa && prev.qhp === qhp && prev.meta === meta && prev.qslow === qslow) {
        continue;
      }
      baseline.set(z.id, { qx, qy, qa, qhp, meta, qslow });
    }
    sentZombies.push({ id: z.id, qx, qy, qa, qhp, meta, qslow });
  }

  const removedIds: number[] = [];
  if (baseline) {
    for (const id of baseline.keys()) {
      if (!currentIds.has(id)) {
        removedIds.push(id);
        baseline.delete(id);
      }
    }
  }

  w.u16(sentZombies.length);
  for (const z of sentZombies) {
    w.u16(z.id);
    w.i16(z.qx);
    w.i16(z.qy);
    w.u8(z.qa);
    w.u8(z.qhp);
    w.u8(z.meta);
    w.u8(z.qslow);
  }
  w.u16(removedIds.length);
  for (const id of removedIds) w.u16(id);

  // Projectiles
  const activeProjs = state.projectiles.filter((p) => p.life > 0);
  w.u16(activeProjs.length);
  for (const pr of activeProjs) {
    w.u16(pr.id);
    w.u8(PROJ_KINDS.indexOf(pr.kind));
    w.i16(quantCoord(pr.x));
    w.i16(quantCoord(pr.y));
    w.u8(Math.max(0, Math.min(255, Math.round(pr.z * 50))));
    w.i16(quantCoord(pr.vx));
    w.i16(quantCoord(pr.vy));
  }

  // Placeables
  const activePl = state.placeables.filter((p) => p.hp > 0);
  w.u16(activePl.length);
  for (const pl of activePl) {
    w.u16(pl.id);
    const kindIdx = PLACE_KINDS.indexOf(pl.kind) & 3;
    const pmeta = kindIdx | (pl.armTimer <= 0 ? 4 : 0) | (pl.fuse > 0 ? 8 : 0);
    w.u8(pmeta);
    w.u8(pl.cx);
    w.u8(pl.cy);
    w.u8(Math.max(1, Math.min(255, Math.round((pl.hp / Math.max(1, pl.maxHp)) * 255))));
  }

  // Pickups
  const activePk = state.pickups.filter((p) => p.life !== 0);
  w.u16(activePk.length);
  for (const pk of activePk) {
    w.u16(pk.id);
    const kIdx = PICKUP_KINDS.indexOf(pk.kind) & 7;
    const wIdx = pk.weapon ? WEAPON_ORDER.indexOf(pk.weapon) : 15;
    const blink = pk.life > 0 && pk.life < 4 ? 128 : 0;
    w.u8(kIdx | ((wIdx & 15) << 3) | blink);
    w.i16(quantCoord(pk.x));
    w.i16(quantCoord(pk.y));
  }

  // Hazards
  const activeHz = state.hazards.filter((h) => h.life > 0);
  w.u8(Math.min(255, activeHz.length));
  for (let i = 0; i < Math.min(255, activeHz.length); i++) {
    const h = activeHz[i];
    w.u16(h.id);
    w.i16(quantCoord(h.x));
    w.i16(quantCoord(h.y));
    w.u8(Math.min(255, Math.round(h.radius * 50)));
    w.u8(Math.min(255, Math.round((h.life / Math.max(0.1, h.maxLife)) * 255)));
  }

  return w.finish();
}

export function decodeSnapshot(data: Uint8Array): DecodedSnapshot {
  const r = new Reader(data);
  const type = r.u8();
  if (type !== MSG_SNAPSHOT) throw new Error(`Expected snapshot message, got ${type}`);

  const tick = r.u32();
  const flags = r.u8();
  const keyframe = (flags & 1) !== 0;
  const gameOver = (flags & 2) !== 0;
  const isDm = (flags & 4) !== 0;
  const isTest = (flags & 8) !== 0;

  let mode: ModeState;
  if (isTest) {
    const totalSpawned = r.u16();
    const totalKills = r.u16();
    const tflags = r.u8();
    mode = {
      kind: 'test',
      totalSpawned,
      totalKills,
      invincible: (tflags & 1) !== 0,
      infiniteAmmo: (tflags & 2) !== 0,
    };
  } else if (!isDm) {
    const wave = r.u16();
    const phaseByte = r.u8();
    const phase =
      phaseByte === 1 ? 'active' : phaseByte === 2 ? 'perk_select' : phaseByte === 3 ? 'victory' : 'rest';
    const restTimer = r.u16() / 10;
    const perkSelectElapsed = r.u16() / 10;
    const toSpawn = r.u16();
    const waveTotal = r.u16();
    const totalKills = r.u16();
    mode = {
      kind: 'survival',
      wave,
      phase,
      restTimer,
      perkSelectElapsed,
      toSpawn,
      spawnTimer: 0,
      waveTotal,
      killsThisWave: 0,
      totalKills,
      bossSpawned: false,
    };
  } else {
    const timeLeft = r.u16() / 10;
    const killLimit = r.u16();
    const winner = r.i16();
    mode = { kind: 'deathmatch', timeLeft, killLimit, winner, zombieTimer: 0, crateTimers: [] };
  }

  const pCount = r.u8();
  const players: SnapPlayer[] = [];
  for (let i = 0; i < pCount; i++) {
    const id = r.u16();
    const slot = r.u8();
    const appearance = unpackAppearance(r.u32(), slot);
    const x = dequantCoord(r.i16());
    const y = dequantCoord(r.i16());
    const vx = dequantCoord(r.i16());
    const vy = dequantCoord(r.i16());
    const angle = dequantAngle(r.u8());
    const hp = r.u8();
    const armor = r.u8();
    const pf = r.u8();
    const armorKind: ArmorKind = armor > 0 ? ((pf & 64) !== 0 ? 'thorns' : 'kevlar') : 'none';
    const downTimer = r.u8() / 4;
    const reviveProgress = r.u8() / 255;
    const respawnTimer = r.u8() / 10;
    const weapon = WEAPON_ORDER[r.u8()] ?? 'pistol';
    const unlocked = r.u16();
    const ammo: number[] = [];
    for (let k = 0; k < WEAPON_ORDER.length; k++) {
      const a = r.u16();
      ammo.push(a === 0xffff ? -1 : a);
    }
    const lvlsRaw = r.u32();
    const levels: number[] = [];
    for (let k = 0; k < WEAPON_ORDER.length; k++) levels.push(((lvlsRaw >>> (k * 2)) & 3) + 1);
    const charge = r.u8() / 255;
    const combo = r.u16();
    const comboTimerRaw = r.u8();
    const comboTimer = combo > 0 ? (comboTimerRaw / 255) * comboDuration(combo) : 0;
    const bestCombo = r.u16();
    const kills = r.u16();
    const deaths = r.u16();
    const score = r.u32();
    const lastSeq = r.u32();
    const perkCount = r.u8();
    const perks: Partial<Record<PerkId, number>> = {};
    for (let k = 0; k < perkCount; k++) {
      const pidx = r.u8();
      const cnt = r.u8();
      const pid = PERK_ORDER[pidx];
      if (pid && cnt > 0) perks[pid] = cnt;
    }
    const pendCount = r.u8();
    const pendingPerks: PerkId[] | null = pendCount > 0 ? [] : null;
    for (let k = 0; k < pendCount; k++) {
      const pid = PERK_ORDER[r.u8()];
      if (pid && pendingPerks) pendingPerks.push(pid);
    }
    players.push({
      id,
      slot,
      appearance,
      x,
      y,
      vx,
      vy,
      angle,
      hp,
      armor,
      armorKind,
      alive: (pf & 1) !== 0,
      downed: (pf & 2) !== 0,
      downTimer,
      reviveProgress,
      beingRevived: (pf & 128) !== 0,
      respawnTimer,
      invuln: (pf & 32) !== 0 ? 1 : 0,
      weapon,
      unlocked,
      ammo,
      levels,
      charge,
      combo,
      comboTimer,
      bestCombo,
      kills,
      deaths,
      score,
      hurtFlash: (pf & 4) !== 0,
      moving: (pf & 8) !== 0,
      burn: (pf & 16) !== 0,
      lastSeq,
      perks,
      pendingPerks,
    });
  }

  const zCount = r.u16();
  const zombies: SnapZombie[] = [];
  for (let i = 0; i < zCount; i++) {
    const id = r.u16();
    const x = dequantCoord(r.i16());
    const y = dequantCoord(r.i16());
    const angle = dequantAngle(r.u8());
    const hpFrac = r.u8() / 255;
    const meta = r.u8();
    const slowByte = r.u8();
    zombies.push({
      id,
      kind: ZOMBIE_KINDS[meta & 15] ?? 'walker',
      x,
      y,
      angle,
      hpFrac,
      state: ZOMBIE_STATES[(meta >> 4) & 7] ?? 'chase',
      hurt: (meta & 128) !== 0,
      burn: (slowByte & 128) !== 0,
      slow: (slowByte & 127) / 10,
    });
  }

  const remCount = r.u16();
  const removedZombies: number[] = [];
  for (let i = 0; i < remCount; i++) removedZombies.push(r.u16());

  const prCount = r.u16();
  const projectiles: SnapProjectile[] = [];
  for (let i = 0; i < prCount; i++) {
    projectiles.push({
      id: r.u16(),
      kind: PROJ_KINDS[r.u8()] ?? 'rocket',
      x: dequantCoord(r.i16()),
      y: dequantCoord(r.i16()),
      z: r.u8() / 50,
      vx: dequantCoord(r.i16()),
      vy: dequantCoord(r.i16()),
    });
  }

  const plCount = r.u16();
  const placeables: SnapPlaceable[] = [];
  for (let i = 0; i < plCount; i++) {
    const id = r.u16();
    const pmeta = r.u8();
    placeables.push({
      id,
      kind: PLACE_KINDS[pmeta & 3] ?? 'barricade',
      cx: r.u8(),
      cy: r.u8(),
      hpFrac: r.u8() / 255,
      armed: (pmeta & 4) !== 0,
      fuse: (pmeta & 8) !== 0,
    });
  }

  const pkCount = r.u16();
  const pickups: SnapPickup[] = [];
  for (let i = 0; i < pkCount; i++) {
    const id = r.u16();
    const meta = r.u8();
    const kind = PICKUP_KINDS[meta & 7] ?? 'ammo';
    const wIdx = (meta >> 3) & 15;
    pickups.push({
      id,
      kind,
      weapon: wIdx < WEAPON_ORDER.length ? WEAPON_ORDER[wIdx] : null,
      x: dequantCoord(r.i16()),
      y: dequantCoord(r.i16()),
      blinking: (meta & 128) !== 0,
    });
  }

  const hzCount = r.u8();
  const hazards: SnapHazard[] = [];
  for (let i = 0; i < hzCount; i++) {
    hazards.push({
      id: r.u16(),
      x: dequantCoord(r.i16()),
      y: dequantCoord(r.i16()),
      radius: r.u8() / 50,
      lifeFrac: r.u8() / 255,
    });
  }

  return {
    tick,
    keyframe,
    gameOver,
    mode,
    players,
    zombies,
    removedZombies,
    projectiles,
    placeables,
    pickups,
    hazards,
  };
}

/** Max HP helper for reconstructed zombies on clients. */
export function approxZombieMaxHp(kind: ZombieKind): number {
  return ZOMBIES[kind].hp;
}
