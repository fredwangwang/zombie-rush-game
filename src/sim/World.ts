import { DT, PLAYER } from '../config/balance';
import { sanitizeAppearance } from '../config/appearance';
import { BLAST_MANIAC_HEAL_CHANCE, BLAST_MANIAC_HEAL_FRACTION, blastDamageTakenMult, hasSynergy, perkStacks, toxinDamageTakenMult } from '../config/perks';
import type { MapDef } from '../config/maps/types';
import { WEAPONS } from '../config/weapons';
import { ZOMBIES, isZombieImmune, type ZombieDamageType } from '../config/zombies';
import { buildFlowField, createFlowField, type FlowField } from './flowfield';
import { Grid } from './grid';
import { initDeathmatch, onPlayerKilledDM, updateDeathmatch } from './modes/deathmatch';
import {
  applySurvivalCheckpoint,
  cloneSurvivalCheckpoint,
  initSurvival,
  onPlayerKilledSurvival,
  onZombieKilledSurvival,
  updateSurvival,
} from './modes/survival';
import { initTestMode, onPlayerKilledTest, onZombieKilledTest, spawnInitialTestZombies, updateTestMode } from './modes/testMode';
import { Rng } from './rng';
import { SpatialHash } from './spatialHash';
import { registerKill, updateCombo, updateSharedCombo } from './systems/combo';
import { processExplosions, updatePlaceables, type ExplosionSpec, explodeNow } from './systems/explosions';
import { maybeDrop, updatePickups } from './systems/pickups';
import { updatePlayers } from './systems/playerSystem';
import { updateProjectiles } from './systems/projectiles';
import { separateBodies, updateZombies } from './systems/zombieAI';
import {
  WEAPON_ORDER,
  emptyInput,
  type GameSettings,
  type Hazard,
  type ModeState,
  type Pickup,
  type PickupKind,
  type Placeable,
  type Player,
  type PlayerInput,
  type PlayerSpec,
  type Projectile,
  type SimEvent,
  type SurvivalCheckpoint,
  type ViewState,
  type WeaponId,
  type Zombie,
  type ZombieKind,
} from './types';

export interface WorldOptions {
  map: MapDef;
  settings: GameSettings;
  players: PlayerSpec[];
  seed: number;
  survivalCheckpoint?: SurvivalCheckpoint;
}

const EMPTY = emptyInput();

export function createPlayer(spec: PlayerSpec, x: number, y: number): Player {
  const ammo = WEAPON_ORDER.map((w) => (WEAPONS[w].maxAmmo < 0 ? -1 : 0));
  return {
    id: spec.id, slot: spec.slot, name: spec.name,
    appearance: sanitizeAppearance(spec.appearance, spec.slot),
    x, y, prevX: x, prevY: y, vx: 0, vy: 0, angle: -Math.PI / 2, radius: PLAYER.radius,
    hp: PLAYER.maxHp, maxHp: PLAYER.maxHp, armor: 0, maxArmor: PLAYER.maxArmor, armorKind: 'none',
    alive: true, downed: false, downTimer: 0, reviveProgress: 0, beingRevived: false,
    respawnTimer: 0, invuln: 1, weapon: 'pistol', placeItem: null, ammo, unlocked: 1,
    levels: WEAPON_ORDER.map(() => 1), cooldown: 0, charge: 0, combo: 0, comboTimer: 0, bestCombo: 0,
    kills: 0, deaths: 0, score: 0, hurtFlash: 0, moving: false, walkPhase: 0, firing: 10, lastSeq: 0, burn: 0,
    perks: {}, pendingPerks: null,
  };
}

export function weaponIndex(w: WeaponId): number {
  return WEAPON_ORDER.indexOf(w);
}

export class World implements ViewState {
  tick = 0;
  time = 0;
  readonly map: MapDef;
  readonly grid: Grid;
  readonly settings: GameSettings;
  readonly rng: Rng;
  players: Player[] = [];
  zombies: Zombie[] = [];
  projectiles: Projectile[] = [];
  placeables: Placeable[] = [];
  pickups: Pickup[] = [];
  hazards: Hazard[] = [];
  mode: ModeState;
  gameOver = false;
  events: SimEvent[] = [];
  survivalCheckpoint: SurvivalCheckpoint | null = null;
  readonly specs = new Map<number, PlayerSpec>();
  nextId = 1;
  flow: FlowField;
  readonly hash: SpatialHash;
  pendingExplosions: ExplosionSpec[] = [];
  private flowKey = '';
  private flowAge = 0;

  constructor(opts: WorldOptions) {
    this.map = opts.map;
    this.grid = new Grid(opts.map);
    this.settings = { ...opts.settings };
    this.rng = new Rng(opts.seed);
    this.flow = createFlowField(this.grid.w, this.grid.h);
    this.hash = new SpatialHash(this.grid.w, this.grid.h, 1.5);
    for (const spec of opts.players) this.addPlayer(spec);
    if (this.settings.mode === 'deathmatch') {
      this.mode = initDeathmatch(this);
    } else if (this.settings.mode === 'test') {
      this.mode = initTestMode(this);
    } else if (opts.survivalCheckpoint) {
      this.mode = applySurvivalCheckpoint(this, opts.survivalCheckpoint);
      this.survivalCheckpoint = cloneSurvivalCheckpoint(opts.survivalCheckpoint);
    } else {
      this.mode = initSurvival(this);
    }
    if (this.mode.kind === 'test') {
      spawnInitialTestZombies(this);
    }
    if (this.mode.kind === 'deathmatch') {
      // spread players over the spawn points
      for (const p of this.players) {
        const s = this.pickSpawn(p.id);
        p.x = p.prevX = s.x;
        p.y = p.prevY = s.y;
      }
    }
    this.updateFlow(true);
  }

  newId(): number {
    const id = this.nextId++;
    if (this.nextId > 60000) this.nextId = 1; // ids are u16 on the wire
    return id;
  }

  emit(e: SimEvent): void {
    this.events.push(e);
  }

  addPlayer(spec: PlayerSpec): Player {
    this.specs.set(spec.id, spec);
    const spawns = this.grid.playerSpawns;
    const idx = this.players.length;
    const s = spawns[idx % spawns.length];
    const ring = Math.floor(idx / spawns.length);
    const p = createPlayer(spec, s.x + ring * 0.7, s.y);
    this.players.push(p);
    return p;
  }

  removePlayer(id: number): void {
    this.players = this.players.filter((p) => p.id !== id);
    this.specs.delete(id);
  }

  getPlayer(id: number): Player | undefined {
    return this.players.find((p) => p.id === id);
  }

  /** Players that zombies can see / chase. */
  isTargetable(p: Player): boolean {
    return p.alive && !p.downed;
  }

  nearestTarget(x: number, y: number): Player | null {
    let best: Player | null = null;
    let bd = Infinity;
    for (const p of this.players) {
      if (!this.isTargetable(p)) continue;
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  /** Deathmatch: spawn point farthest from every other living player. */
  pickSpawn(forId: number): { x: number; y: number } {
    const g = this.grid;
    const cands = [...g.playerSpawns, ...g.zombieSpawns];
    let best = cands[0];
    let bestScore = -Infinity;
    for (const c of cands) {
      let md = 1e9;
      for (const p of this.players) {
        if (p.id === forId || !p.alive) continue;
        md = Math.min(md, (p.x - c.x) ** 2 + (p.y - c.y) ** 2);
      }
      const score = md + this.rng.next() * 4;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- tick

  step(inputs: ReadonlyMap<number, PlayerInput>): SimEvent[] {
    this.events = [];
    this.tick++;
    if (this.gameOver) return this.events;
    if (this.mode.kind === 'survival' && (this.mode.phase === 'perk_select' || this.mode.phase === 'victory')) {
      updateSurvival(this, this.mode, DT);
      return this.events;
    }
    this.time += DT;
    for (const p of this.players) {
      p.prevX = p.x;
      p.prevY = p.y;
    }
    for (const z of this.zombies) {
      z.prevX = z.x;
      z.prevY = z.y;
    }
    for (const pr of this.projectiles) {
      pr.prevX = pr.x;
      pr.prevY = pr.y;
    }

    updatePlayers(this, (id) => inputs.get(id) ?? EMPTY, DT);
    this.updateFlow(false);
    updateZombies(this, DT);
    separateBodies(this);
    updateProjectiles(this, DT);
    updatePlaceables(this, DT);
    processExplosions(this);
    this.updateHazards(DT);
    this.updateBurning(DT);
    for (const p of this.players) {
      if (this.isTargetable(p) && p.hp < p.maxHp && hasSynergy(p.perks, 'survival')) {
        p.hp = Math.min(p.maxHp, p.hp + 1.5 * DT);
      }
    }
    updatePickups(this, DT);
    if (this.settings.mode === 'survival' && this.settings.shareCombo) {
      updateSharedCombo(this, DT);
    } else {
      for (const p of this.players) updateCombo(this, p, DT);
    }
    if (this.mode.kind === 'survival') updateSurvival(this, this.mode, DT);
    else if (this.mode.kind === 'deathmatch') updateDeathmatch(this, this.mode, DT);
    else updateTestMode(this, this.mode, DT);
    processExplosions(this);
    this.cleanup();
    return this.events;
  }

  private updateFlow(force: boolean): void {
    this.flowAge += DT;
    const sources: { x: number; y: number }[] = [];
    let key = String(this.grid.version);
    for (const p of this.players) {
      if (!this.isTargetable(p)) continue;
      const cx = Math.floor(p.x);
      const cy = Math.floor(p.y);
      sources.push({ x: cx + 0.5, y: cy + 0.5 });
      key += `|${cx},${cy}`;
    }
    if (!force && key === this.flowKey && this.flowAge < 1) return;
    if (!force && this.flowAge < 0.1 && key !== this.flowKey && this.flowKey !== '') {
      // throttle to max 10 rebuilds/s
      return;
    }
    this.flowKey = key;
    this.flowAge = 0;
    buildFlowField(this.grid, sources, this.flow);
  }

  private updateHazards(dt: number): void {
    for (const h of this.hazards) {
      h.life -= dt;
      for (const p of this.players) {
        if (!this.isTargetable(p)) continue;
        if ((p.x - h.x) ** 2 + (p.y - h.y) ** 2 < (h.radius + p.radius * 0.5) ** 2) this.damagePlayer(p, 11 * dt, -1, false, undefined, false, 0, 0, true);
      }
      for (const z of this.zombies) {
        if (z.hp <= 0) continue;
        if ((z.x - h.x) ** 2 + (z.y - h.y) ** 2 < (h.radius + z.radius * 0.5) ** 2) {
          this.damageZombie(z, 11 * dt, -1, 0, 0, true, 'poison');
        }
      }
    }
  }

  private updateBurning(dt: number): void {
    for (const z of this.zombies) {
      if (z.burn > 0 && z.hp > 0) {
        if (isZombieImmune(z.kind, 'burn')) {
          z.burn = 0;
          continue;
        }
        z.burn -= dt;
        this.damageZombie(z, 16 * dt, z.burnOwner, 0, 0, true, 'burn');
      }
    }
    for (const p of this.players) {
      if (p.burn > 0) {
        p.burn -= dt;
        this.damagePlayer(p, 8 * dt, -2, false, undefined, false);
      }
    }
  }

  private cleanup(): void {
    if (this.zombies.some((z) => z.hp <= 0)) this.zombies = this.zombies.filter((z) => z.hp > 0);
    if (this.projectiles.some((p) => p.life <= 0)) this.projectiles = this.projectiles.filter((p) => p.life > 0);
    if (this.hazards.some((h) => h.life <= 0)) this.hazards = this.hazards.filter((h) => h.life > 0);
    if (this.pickups.some((p) => p.life === 0)) this.pickups = this.pickups.filter((p) => p.life !== 0);
    if (this.placeables.some((p) => p.hp <= 0)) {
      for (const pl of this.placeables) if (pl.hp <= 0) this.grid.vacate(pl.cx, pl.cy, pl.id);
      this.placeables = this.placeables.filter((p) => p.hp > 0);
    }
  }

  // ---------------------------------------------------------------- entities

  spawnZombie(kind: ZombieKind, x: number, y: number, hpMul = 1, speedMul = 1): Zombie {
    const d = ZOMBIES[kind];
    const z: Zombie = {
      id: this.newId(), kind, x, y, prevX: x, prevY: y, vx: 0, vy: 0, angle: this.rng.range(0, Math.PI * 2),
      radius: d.radius, hp: d.hp * hpMul, maxHp: d.hp * hpMul, speed: d.speed * speedMul * this.rng.range(0.9, 1.1),
      attackCd: 0, rangedCd: d.ranged ? this.rng.range(0.5, d.ranged.interval) : 0, specialCd: 3, state: 'chase', stateTimer: 0, attackHit: false,
      burn: 0, burnOwner: -1, slow: 0, hurtFlash: 0, walkPhase: this.rng.range(0, 6), lastHitBy: -1, wanderX: x, wanderY: y,
    };
    this.zombies.push(z);
    return z;
  }

  spawnPickup(kind: PickupKind, x: number, y: number, weapon: WeaponId | null = null, life = 22, spawnIndex = -1): Pickup {
    const p: Pickup = { id: this.newId(), kind, weapon, x, y, life, spawnIndex };
    this.pickups.push(p);
    return p;
  }

  // ---------------------------------------------------------------- damage

  /** Apply or refresh burn on a zombie, unless its kind is immune to burning. */
  burnZombie(z: Zombie, seconds: number, owner: number): void {
    if (z.hp <= 0 || isZombieImmune(z.kind, 'burn')) return;
    z.burn = Math.max(z.burn, seconds);
    z.burnOwner = owner;
  }

  /**
   * How much of a hit from `by` (player id, -1 zombie, -2 environment/burn) applies to `victim`.
   * Explosions (rockets, barrels, mines, grenades) always damage any player in blast radius
   * (50% self / co-op non-FF, 100% DM or co-op FF on).
   * Bullets/flames: DM 100%, co-op FF on 50%, co-op FF off 0%.
   */
  playerDamageScale(by: number, victim: Player, explosive: boolean): number {
    if (by < 0) return 1;
    const dm = this.settings.mode === 'deathmatch';
    if (by === victim.id) return explosive ? 0.5 : 0;
    if (dm) return 1;
    if (explosive) return this.settings.friendlyFire ? 1 : 0.5;
    return this.settings.friendlyFire ? 0.5 : 0;
  }

  /** Can bullets fired by `by` hit `victim` at all? (otherwise they pass through) */
  bulletsHitPlayer(by: number, victim: Player): boolean {
    if (by === victim.id || !victim.alive || victim.downed) return false;
    return this.settings.mode === 'deathmatch' || this.settings.friendlyFire;
  }

  damagePlayer(
    p: Player,
    dmg: number,
    by: number,
    explosive: boolean,
    attackerZombie?: Zombie,
    reflectable = true,
    kx = 0,
    ky = 0,
    poison = false,
  ): void {
    if (this.mode.kind === 'test' && this.mode.invincible) return;
    if (!p.alive || p.downed || p.invuln > 0 || this.gameOver || dmg <= 0) return;
    const s = this.playerDamageScale(by, p, explosive);
    if (s <= 0) return;

    let incoming = dmg * s;
    /** Explosion damage aimed at this player BEFORE any damage reduction (Blast Maniac heal basis). */
    const preMitigationExplosion = explosive ? incoming : 0;
    if (explosive) {
      incoming *= blastDamageTakenMult(perkStacks(p.perks, 'blast_resist'));
    }
    if (poison) {
      incoming *= toxinDamageTakenMult(perkStacks(p.perks, 'toxin_resist'));
    }
    const ls = perkStacks(p.perks, 'last_stand');
    if (ls > 0 && p.hp / Math.max(1, p.maxHp) <= 0.35) {
      incoming *= Math.pow(0.85, ls);
    }
    let hpDmg = incoming;
    let reflected = false;

    if (p.armor > 0) {
      const isThorns = p.armorKind === 'thorns';
      const absorbRatio = isThorns ? PLAYER.thornsAbsorb : PLAYER.kevlarAbsorb;
      const absorbed = Math.min(p.armor, incoming * absorbRatio);
      p.armor = Math.max(0, p.armor - absorbed);
      hpDmg = Math.max(0, incoming - absorbed);
      if (isThorns && absorbed > 0 && reflectable) {
        reflected = true;
      }
      if (p.armor <= 0) {
        p.armor = 0;
        p.armorKind = 'none';
      }
    }

    p.hp -= hpDmg;
    // Blast Maniac: 30% chance on any explosion hit to heal half of the pre-mitigation explosion damage.
    if (explosive && preMitigationExplosion > 0 && perkStacks(p.perks, 'blast_maniac') > 0 && this.rng.chance(BLAST_MANIAC_HEAL_CHANCE)) {
      p.hp = Math.min(p.maxHp, p.hp + preMitigationExplosion * BLAST_MANIAC_HEAL_FRACTION);
    }
    if (p.hurtFlash <= 0) this.emit({ t: 'phurt', pid: p.id, dmg: Math.round(hpDmg) });
    p.hurtFlash = 0.2;

    if (kx !== 0 || ky !== 0) {
      p.vx += kx;
      p.vy += ky;
      const kSpd = Math.hypot(p.vx, p.vy);
      if (kSpd > PLAYER.knockbackMaxSpeed) {
        p.vx = (p.vx / kSpd) * PLAYER.knockbackMaxSpeed;
        p.vy = (p.vy / kSpd) * PLAYER.knockbackMaxSpeed;
      }
    }

    if (reflected) {
      if (attackerZombie && attackerZombie.hp > 0) {
        const dx = attackerZombie.x - p.x;
        const dy = attackerZombie.y - p.y;
        const d = Math.max(1e-4, Math.hypot(dx, dy));
        const nx = dx / d;
        const ny = dy / d;
        const reflectDmg = Math.max(12, incoming * PLAYER.thornsReflectZombie);
        this.damageZombie(attackerZombie, reflectDmg, p.id, nx * PLAYER.thornsKnockback, ny * PLAYER.thornsKnockback);
        this.emit({ t: 'hit', x: attackerZombie.x, y: attackerZombie.y, target: 'zombie', a: Math.atan2(ny, nx) });
        this.emit({ t: 'thorns', x: p.x, y: p.y, tx: attackerZombie.x, ty: attackerZombie.y });
      } else if (by >= 0 && by !== p.id) {
        const attacker = this.getPlayer(by);
        if (attacker && this.isTargetable(attacker)) {
          this.damagePlayer(attacker, incoming * PLAYER.thornsReflectPlayer, p.id, false, undefined, false);
          this.emit({ t: 'thorns', x: p.x, y: p.y, tx: attacker.x, ty: attacker.y });
        }
      }
    }

    if (p.hp <= 0) {
      p.hp = 0;
      p.armor = 0;
      p.armorKind = 'none';
      p.vx = 0;
      p.vy = 0;
      if (this.mode.kind === 'survival') onPlayerKilledSurvival(this, p, by);
      else if (this.mode.kind === 'deathmatch') onPlayerKilledDM(this, this.mode, p, by);
      else onPlayerKilledTest(this, p, by);
    }
  }

  damageZombie(
    z: Zombie,
    dmg: number,
    by: number,
    kx: number,
    ky: number,
    silent = false,
    damageType?: ZombieDamageType,
  ): void {
    if (z.hp <= 0) return;
    if (damageType && isZombieImmune(z.kind, damageType)) return;
    z.hp -= dmg;
    if (!silent) z.hurtFlash = 0.14;
    if (by >= 0) z.lastHitBy = by;
    const mass = ZOMBIES[z.kind].mass;
    z.vx += kx / mass;
    z.vy += ky / mass;
    const kSpd = Math.hypot(z.vx, z.vy);
    if (kSpd > 13) {
      z.vx = (z.vx / kSpd) * 13;
      z.vy = (z.vy / kSpd) * 13;
    }
    if (z.hp <= 0) this.killZombie(z, by >= 0 ? by : z.lastHitBy);
  }

  killZombie(z: Zombie, by: number): void {
    z.hp = 0;
    const def = ZOMBIES[z.kind];
    this.emit({ t: 'zdeath', kind: z.kind, x: z.x, y: z.y, a: z.angle, killer: by });
    if (def.explode) {
      this.pendingExplosions.push({
        x: z.x, y: z.y, r: def.explode.radius, dmg: 110, playerDmg: def.explode.damage, owner: by, knock: 5, hostile: true,
      });
    }
    const killer = by >= 0 ? this.getPlayer(by) : undefined;
    if (killer) {
      registerKill(this, killer, def.score);
      const cb = perkStacks(killer.perks, 'chain_boom');
      if (cb > 0 && !def.explode && this.rng.chance(0.12 * cb)) {
        this.pendingExplosions.push({
          x: z.x, y: z.y, r: 2.1, dmg: 75 + cb * 25, playerDmg: 0, owner: killer.id, knock: 5,
        });
      }
    }
    if (this.mode.kind === 'survival') onZombieKilledSurvival(this, this.mode, z);
    else if (this.mode.kind === 'test') onZombieKilledTest(this, this.mode, z);
    maybeDrop(this, z);
  }

  explode(spec: ExplosionSpec): void {
    explodeNow(this, spec);
  }
}
