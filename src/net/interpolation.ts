import { PLAYER } from '../config/balance';
import { bonusMaxArmor } from '../config/perks';
import { BOSS_ABILITIES, ZOMBIES } from '../config/zombies';
import { ZOMBIE_SPIT_ANIM, zombieAttackAnim } from '../sim/systems/zombieAI';
import type { GameSettings, Hazard, ModeState, Pickup, Placeable, Player, Projectile, ViewState, Zombie, ZombieState } from '../sim/types';
import type { DecodedSnapshot, SnapZombie } from './codec';

interface MaterializedSnap {
  tick: number;
  snap: DecodedSnapshot;
  zombiesById: Map<number, SnapZombie>;
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/**
 * Snapshot ring buffer + ~100ms entity interpolation for smooth client rendering.
 * Materializes delta frames onto a full zombie map so any packet in the buffer can be sampled cleanly.
 */
export class SnapshotInterpolator {
  private frames: MaterializedSnap[] = [];
  private latestZombies = new Map<number, SnapZombie>();
  private latestTick = 0;
  private renderTick = 0;
  private initialized = false;
  private readonly delayTicks: number;
  private readonly playerNames = new Map<number, string>();
  private walkPhases = new Map<number, number>();
  private zombieAnim = new Map<number, { state: ZombieState; timer: number }>();
  private readonly settings: GameSettings;

  constructor(settings: GameSettings, playerNames: ReadonlyMap<number, string>, delayTicks = 6) {
    this.settings = settings;
    this.delayTicks = delayTicks;
    for (const [id, name] of playerNames) this.playerNames.set(id, name);
  }

  /** Sync latest player names when someone joins or reconnects mid-game. */
  setPlayers(players: readonly { id: number; name: string }[]): void {
    for (const p of players) this.playerNames.set(p.id, p.name);
  }

  push(snap: DecodedSnapshot): void {
    if (snap.tick <= this.latestTick) return; // ignore out-of-order / duplicate UDP-style packets
    this.latestTick = snap.tick;

    if (snap.keyframe) {
      this.latestZombies = new Map();
      for (const z of snap.zombies) this.latestZombies.set(z.id, z);
      for (const id of this.zombieAnim.keys()) {
        if (!this.latestZombies.has(id)) this.zombieAnim.delete(id);
      }
    } else {
      for (const id of snap.removedZombies) {
        this.latestZombies.delete(id);
        this.zombieAnim.delete(id);
      }
      for (const z of snap.zombies) this.latestZombies.set(z.id, z);
    }

    const copy = new Map<number, SnapZombie>(this.latestZombies);
    this.frames.push({ tick: snap.tick, snap, zombiesById: copy });
    if (this.frames.length > 32) this.frames.shift();

    if (!this.initialized) {
      this.initialized = true;
      this.renderTick = Math.max(0, snap.tick - this.delayTicks);
    }
  }

  getLatest(): DecodedSnapshot | null {
    return this.frames.length > 0 ? this.frames[this.frames.length - 1].snap : null;
  }

  /** Advance interpolation clock by `dt` seconds and produce a render-ready `ViewState`. */
  sample(dt: number, localOverrides?: ReadonlyMap<number, { x: number; y: number; angle: number; moving: boolean }>): ViewState | null {
    if (this.frames.length === 0) return null;

    // Smoothly track targetTick = latestTick - delayTicks
    const targetTick = Math.max(this.frames[0].tick, this.latestTick - this.delayTicks);
    this.renderTick += dt * 60;
    const drift = targetTick - this.renderTick;
    if (Math.abs(drift) > 18) {
      this.renderTick = targetTick;
    } else {
      this.renderTick += drift * Math.min(1, dt * 6);
    }

    // Find bracketing frames f0.tick <= renderTick <= f1.tick
    let f0 = this.frames[0];
    let f1 = this.frames[this.frames.length - 1];
    for (let i = 0; i < this.frames.length - 1; i++) {
      if (this.frames[i].tick <= this.renderTick && this.frames[i + 1].tick >= this.renderTick) {
        f0 = this.frames[i];
        f1 = this.frames[i + 1];
        break;
      }
    }
    if (this.renderTick >= f1.tick) f0 = f1;
    const span = Math.max(1, f1.tick - f0.tick);
    const t = f0 === f1 ? 1 : Math.max(0, Math.min(1, (this.renderTick - f0.tick) / span));

    const latest = this.frames[this.frames.length - 1].snap;

    // Players
    const p0Map = new Map(f0.snap.players.map((p) => [p.id, p]));
    const players: Player[] = [];
    for (const p1 of f1.snap.players) {
      const p0 = p0Map.get(p1.id) ?? p1;
      const ov = localOverrides?.get(p1.id);
      const x = ov ? ov.x : p0.x + (p1.x - p0.x) * t;
      const y = ov ? ov.y : p0.y + (p1.y - p0.y) * t;
      const angle = ov ? ov.angle : lerpAngle(p0.angle, p1.angle, t);
      const moving = ov ? ov.moving : p1.moving;

      let wp = this.walkPhases.get(p1.id) ?? 0;
      if (moving) wp += dt * 11;
      this.walkPhases.set(p1.id, wp);

      // Use freshest HUD stats from latest snapshot
      const fresh = latest.players.find((p) => p.id === p1.id) ?? p1;
      players.push({
        id: fresh.id,
        slot: fresh.slot,
        name: this.playerNames.get(fresh.id) ?? `P${fresh.slot + 1}`,
        appearance: fresh.appearance,
        x,
        y,
        prevX: x,
        prevY: y,
        vx: fresh.vx,
        vy: fresh.vy,
        angle,
        radius: PLAYER.radius,
        hp: fresh.hp,
        maxHp: PLAYER.maxHp,
        armor: fresh.armor,
        maxArmor: PLAYER.maxArmor + bonusMaxArmor(fresh.perks),
        armorKind: fresh.armorKind,
        alive: fresh.alive,
        downed: fresh.downed,
        downTimer: fresh.downTimer,
        reviveProgress: fresh.reviveProgress,
        beingRevived: fresh.beingRevived,
        respawnTimer: fresh.respawnTimer,
        invuln: fresh.invuln,
        weapon: fresh.weapon,
        placeItem: null,
        ammo: fresh.ammo,
        unlocked: fresh.unlocked,
        levels: fresh.levels,
        cooldown: 0,
        charge: fresh.charge,
        combo: fresh.combo,
        comboTimer: fresh.comboTimer,
        bestCombo: fresh.bestCombo,
        kills: fresh.kills,
        deaths: fresh.deaths,
        score: fresh.score,
        hurtFlash: fresh.hurtFlash ? 0.1 : 0,
        moving,
        walkPhase: wp,
        firing: 10,
        lastSeq: fresh.lastSeq,
        burn: fresh.burn ? 1 : 0,
        perks: fresh.perks,
        pendingPerks: fresh.pendingPerks,
      });
    }

    // Zombies
    const zombies: Zombie[] = [];
    for (const [id, z1] of f1.zombiesById) {
      const z0 = f0.zombiesById.get(id) ?? z1;
      const x = z0.x + (z1.x - z0.x) * t;
      const y = z0.y + (z1.y - z0.y) * t;
      const angle = lerpAngle(z0.angle, z1.angle, t);
      const def = ZOMBIES[z1.kind];
      let wp = this.walkPhases.get(100000 + id) ?? (id % 6);
      wp += dt * (4 + def.speed * 3);
      this.walkPhases.set(100000 + id, wp);

      const prevAnim = this.zombieAnim.get(id);
      let stateTimer = 0;
      if (z1.state === 'attack' || z1.state === 'spit' || z1.state === 'slam' || z1.state === 'windup') {
        const dur =
          z1.state === 'attack'
            ? zombieAttackAnim(z1.kind)
            : z1.state === 'spit'
              ? ZOMBIE_SPIT_ANIM
              : z1.state === 'slam'
                ? BOSS_ABILITIES.slamWindup
                : 0.55;
        if (!prevAnim || prevAnim.state !== z1.state) {
          stateTimer = dur;
        } else {
          stateTimer = Math.max(0, prevAnim.timer - dt);
        }
      }
      this.zombieAnim.set(id, { state: z1.state, timer: stateTimer });

      zombies.push({
        id,
        kind: z1.kind,
        x,
        y,
        prevX: x,
        prevY: y,
        vx: 0,
        vy: 0,
        angle,
        radius: def.radius,
        hp: Math.max(1, z1.hpFrac * def.hp),
        maxHp: def.hp,
        speed: def.speed,
        attackCd: 0,
        rangedCd: 0,
        specialCd: 0,
        state: z1.state,
        stateTimer,
        attackHit: false,
        burn: z1.burn ? 1 : 0,
        burnOwner: -1,
        slow: z1.slow,
        hurtFlash: z1.hurt ? 0.1 : 0,
        walkPhase: wp,
        lastHitBy: -1,
        wanderX: x,
        wanderY: y,
      });
    }

    // Projectiles
    const pr0Map = new Map(f0.snap.projectiles.map((p) => [p.id, p]));
    const projectiles: Projectile[] = f1.snap.projectiles.map((p1) => {
      const p0 = pr0Map.get(p1.id) ?? p1;
      const x = p0.x + (p1.x - p0.x) * t;
      const y = p0.y + (p1.y - p0.y) * t;
      const z = p0.z + (p1.z - p0.z) * t;
      return {
        id: p1.id,
        kind: p1.kind,
        x,
        y,
        prevX: x,
        prevY: y,
        z,
        vx: p1.vx,
        vy: p1.vy,
        vz: 0,
        life: 1,
        owner: -1,
        damage: 0,
        radius: 0,
      };
    });

    // Placeables
    const placeables: Placeable[] = latest.placeables.map((pl) => ({
      id: pl.id,
      kind: pl.kind,
      cx: pl.cx,
      cy: pl.cy,
      x: pl.cx + 0.5,
      y: pl.cy + 0.5,
      hp: Math.max(1, pl.hpFrac * 100),
      maxHp: 100,
      owner: -1,
      armTimer: pl.armed ? 0 : 0.5,
      fuse: pl.fuse ? 0.1 : 0,
      fuseOwner: -1,
    }));

    // Pickups
    const pickups: Pickup[] = latest.pickups.map((pk) => ({
      id: pk.id,
      kind: pk.kind,
      weapon: pk.weapon,
      x: pk.x,
      y: pk.y,
      life: pk.blinking ? 2 : 15,
      spawnIndex: -1,
    }));

    // Hazards
    const hazards: Hazard[] = latest.hazards.map((h) => ({
      id: h.id,
      kind: 'acid',
      x: h.x,
      y: h.y,
      radius: h.radius,
      life: Math.max(0.05, h.lifeFrac * 5.5),
      maxLife: 5.5,
    }));

    const mode: ModeState = latest.mode;
    return {
      tick: latest.tick,
      players,
      zombies,
      projectiles,
      placeables,
      pickups,
      hazards,
      mode,
      gameOver: latest.gameOver,
      settings: this.settings,
    };
  }
}
