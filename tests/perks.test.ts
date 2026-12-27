import { describe, expect, it } from 'vitest';
import { DT } from '../src/config/balance';
import { warehouse } from '../src/config/maps/warehouse';
import {
  BLAST_MANIAC_HEAL_CHANCE,
  BLAST_MANIAC_HEAL_FRACTION,
  EXPLOSIVE_ROUNDS_BLAST,
  EXPLOSIVE_ROUNDS_CHANCE,
  PERKS,
  PERK_HOST_FORCE_DELAY,
  blastDamageTakenMult,
  blastRadiusMult,
  explosionDamageMult,
  hasSynergy,
  perkEligible,
  toxinDamageTakenMult,
  weaponDamageMult,
} from '../src/config/perks';
import { decodeSnapshot, encodeSnapshot } from '../src/net/codec';
import { forceFinishPerkSelect, pickPerk, rollPerksForPlayer } from '../src/sim/modes/survival';
import { dualWieldShots } from '../src/sim/systems/playerSystem';
import { DEFAULT_SETTINGS, WEAPON_ORDER, emptyInput, type PlayerInput, type WeaponId } from '../src/sim/types';
import { World } from '../src/sim/World';

function makeWorld(seed: number, players = 1): World {
  return new World({
    map: warehouse,
    settings: { ...DEFAULT_SETTINGS, mode: 'survival' },
    players: Array.from({ length: players }, (_, i) => ({
      id: i + 1,
      slot: i,
      name: `P${i + 1}`,
      group: 0,
      aimAssist: false,
    })),
    seed,
  });
}

function give(world: World, w: WeaponId, ammo: number): void {
  const p = world.players[0];
  const idx = WEAPON_ORDER.indexOf(w);
  p.unlocked |= 1 << idx;
  p.ammo[idx] = ammo;
  p.weapon = w;
  p.cooldown = 0;
}

function stubChance(world: World, value: boolean): () => void {
  const orig = world.rng.chance;
  world.rng.chance = () => value;
  return () => {
    world.rng.chance = orig;
  };
}

describe('perks and category synergies', () => {
  it('pauses on wave 2 clear for perk selection and lets host force-start after 10s', () => {
    const w = makeWorld(101, 2);

    if (w.mode.kind === 'survival') {
      w.mode.wave = 2;
      w.mode.phase = 'active';
      w.mode.toSpawn = 0;
      w.mode.bossSpawned = true;
    }
    w.zombies = [];

    w.step(new Map());
    expect(w.mode.kind === 'survival' && w.mode.phase).toBe('perk_select');
    expect(w.players[0].pendingPerks?.length).toBe(3);
    expect(w.players[1].pendingPerks?.length).toBe(3);

    // P1 picks, P2 still pending -> stays paused
    const p1Choice = w.players[0].pendingPerks![0];
    expect(pickPerk(w, 1, p1Choice)).toBe(true);
    expect(w.players[0].perks[p1Choice]).toBe(1);
    expect(w.mode.kind === 'survival' && w.mode.phase).toBe('perk_select');

    // Before 10s, force-start is rejected
    expect(forceFinishPerkSelect(w)).toBe(false);

    // Advance 10s while paused (players do not move)
    const p1x = w.players[0].x;
    for (let i = 0; i < Math.ceil(PERK_HOST_FORCE_DELAY / DT) + 2; i++) {
      w.step(new Map([[1, { ...emptyInput(), moveX: 1 }]]));
    }
    expect(w.players[0].x).toBe(p1x);

    // After 10s, host can force-start -> auto-picks for P2 and enters rest
    expect(forceFinishPerkSelect(w)).toBe(true);
    expect(w.players[1].pendingPerks).toBeNull();
    expect(w.mode.kind === 'survival' && w.mode.phase).toBe('rest');
  });

  it('splits blast radius and halves blast damage per stack (never 100% immune)', () => {
    expect(blastRadiusMult(0)).toBe(1);
    expect(blastRadiusMult(2)).toBeCloseTo(1.3, 5);
    expect(blastDamageTakenMult(0)).toBe(1);
    expect(blastDamageTakenMult(1)).toBeCloseTo(0.5, 5);
    expect(blastDamageTakenMult(3)).toBeCloseTo(0.125, 5);
    expect(blastDamageTakenMult(5)).toBeGreaterThan(0);

    const w = makeWorld(7);
    const p = w.players[0];
    p.invuln = 0;
    p.perks.blast_resist = 3;
    const hp0 = p.hp;
    w.damagePlayer(p, 40, -1, true);
    expect(hp0 - p.hp).toBeCloseTo(40 * Math.pow(0.5, 3), 4);
    expect(p.hp).toBeLessThan(hp0);
  });

  it('activates category synergies at 3 total stacks and round-trips perks through codec', () => {
    const perks = { piercing: 2, ricochet: 1, blast_radius: 2, napalm: 1 };
    expect(hasSynergy(perks, 'firepower')).toBe(true);
    expect(hasSynergy(perks, 'explosive')).toBe(true);
    expect(hasSynergy(perks, 'survival')).toBe(false);
    expect(weaponDamageMult(perks)).toBe(1.15);
    expect(explosionDamageMult(perks)).toBe(1.2);

    const w = makeWorld(9);
    w.players[0].perks = { blast_radius: 2, blast_resist: 1 };
    w.players[0].pendingPerks = ['piercing', 'napalm', 'magnet'];
    if (w.mode.kind === 'survival') {
      w.mode.phase = 'perk_select';
      w.mode.perkSelectElapsed = 6.5;
    }

    const snap = decodeSnapshot(encodeSnapshot(w, null));
    expect(snap.mode.kind === 'survival' && snap.mode.phase).toBe('perk_select');
    if (snap.mode.kind === 'survival') {
      expect(snap.mode.perkSelectElapsed).toBeCloseTo(6.5, 1);
    }
    expect(snap.players[0].perks).toEqual({ blast_radius: 2, blast_resist: 1 });
    expect(snap.players[0].pendingPerks).toEqual(['piercing', 'napalm', 'magnet']);
  });
});

describe('new mitigation perks', () => {
  it('toxin resistance halves poison/acid damage per stack', () => {
    expect(toxinDamageTakenMult(0)).toBe(1);
    expect(toxinDamageTakenMult(1)).toBeCloseTo(0.5, 5);
    expect(toxinDamageTakenMult(3)).toBeCloseTo(0.125, 5);

    const w = makeWorld(55);
    const p = w.players[0];
    p.invuln = 0;
    p.armor = 0;
    p.armorKind = 'none';
    p.perks.toxin_resist = 2;
    p.hp = p.maxHp;

    // Poison channel is reduced (40 * 0.5^2 = 10), ordinary damage is not.
    w.damagePlayer(p, 40, -1, false, undefined, false, 0, 0, true);
    expect(p.hp).toBeCloseTo(90, 5);
    p.hp = p.maxHp;
    w.damagePlayer(p, 20, -1, false);
    expect(p.hp).toBeCloseTo(80, 5);

    // Acid hazard pools use the same poison channel.
    p.hp = p.maxHp;
    const hp0 = p.hp;
    w.hazards.push({ id: w.newId(), kind: 'acid', x: p.x, y: p.y, radius: 1.5, life: 1, maxLife: 1 });
    w.step(new Map());
    expect(hp0 - p.hp).toBeCloseTo(11 * DT * Math.pow(0.5, 2), 5);
  });

  it('blast maniac heals half of pre-mitigation explosion damage on a 30% roll and caps at max HP', () => {
    expect(BLAST_MANIAC_HEAL_CHANCE).toBe(0.3);
    expect(BLAST_MANIAC_HEAL_FRACTION).toBe(0.5);

    const w = makeWorld(31);
    const p = w.players[0];
    p.invuln = 0;
    p.armor = 0;
    p.armorKind = 'none';
    p.perks.blast_resist = 1;

    // No Blast Maniac: 40 * 0.5 = 20 damage, no heal.
    p.hp = 50;
    const restore = stubChance(w, true);
    w.damagePlayer(p, 40, -1, true);
    expect(p.hp).toBeCloseTo(30, 5);

    // With Blast Maniac: pre-mitigation 40 -> heal 20 (not 10 after mitigation).
    p.perks.blast_maniac = 1;
    p.hp = 50;
    w.damagePlayer(p, 40, -1, true);
    expect(p.hp).toBeCloseTo(50, 5);

    // Failed 30% roll: no heal.
    restore();
    const restoreFalse = stubChance(w, false);
    p.hp = 50;
    w.damagePlayer(p, 40, -1, true);
    expect(p.hp).toBeCloseTo(30, 5);
    restoreFalse();

    // Healing never exceeds max HP.
    const restoreCap = stubChance(w, true);
    p.hp = p.maxHp;
    p.perks.blast_resist = 5;
    w.damagePlayer(p, 40, -1, true);
    restoreCap();
    expect(p.hp).toBe(p.maxHp);
  });
});

describe('cluster bomb', () => {
  it('launches one bounded bouncing bomblet per stack from player explosions only', () => {
    const w = makeWorld(202);
    const p = w.players[0];
    p.x = p.prevX = 5.5;
    p.y = p.prevY = 5.5;
    p.invuln = 10;
    p.perks.cluster_bomb = 2;

    w.explode({ x: 20.5, y: 14.5, r: 2, dmg: 100, owner: 1, playerDmg: 0 });
    const bomblets = w.projectiles.filter((pr) => pr.kind === 'bomblet');
    expect(bomblets.length).toBe(2);
    for (const b of bomblets) {
      expect(b.damage).toBeCloseTo(50, 5);
      expect(b.radius).toBe(2);
      expect(b.owner).toBe(1);
      expect(b.vz).toBeGreaterThan(0);
    }

    // Hostile explosions never launch bomblets.
    w.projectiles = [];
    w.explode({ x: 20.5, y: 14.5, r: 2, dmg: 100, owner: 1, hostile: true, playerDmg: 10 });
    expect(w.projectiles.filter((pr) => pr.kind === 'bomblet').length).toBe(0);

    // Fresh world: let the bomblets land and verify exactly one blast each, with no recursion.
    const w2 = makeWorld(203);
    const p2 = w2.players[0];
    p2.x = p2.prevX = 5.5;
    p2.y = p2.prevY = 5.5;
    p2.invuln = 10;
    p2.perks.cluster_bomb = 3;
    w2.explode({ x: 20.5, y: 14.5, r: 2, dmg: 100, owner: 1, playerDmg: 0 });
    expect(w2.projectiles.filter((pr) => pr.kind === 'bomblet').length).toBe(3);
    let blasts = 0;
    for (let i = 0; i < 120 && w2.projectiles.some((pr) => pr.kind === 'bomblet'); i++) {
      blasts += w2.step(new Map()).filter((e) => e.t === 'explosion').length;
    }
    expect(blasts).toBe(3);
    expect(w2.projectiles.some((pr) => pr.kind === 'bomblet')).toBe(false);
  });

  it('detonates a landed bomblet at half its stored damage and never chains', () => {
    const w = makeWorld(204);
    const p = w.players[0];
    p.invuln = 10;
    p.perks.cluster_bomb = 2;
    const boss = w.spawnZombie('boss', 20.5, 14.5);
    boss.speed = 0;
    boss.specialCd = 999;
    boss.attackCd = 999;
    const hp0 = boss.hp;
    w.projectiles.push({
      id: w.newId(),
      kind: 'bomblet',
      x: 20.5, y: 14.5, prevX: 20.5, prevY: 14.5,
      z: 0.15, vx: 0, vy: 0, vz: -1,
      life: 3, owner: 1, damage: 50, radius: 2, playerDmg: 0,
    });
    const evs = w.step(new Map());
    expect(evs.some((e) => e.t === 'explosion')).toBe(true);
    expect(boss.hp).toBeCloseTo(hp0 - 50, 4);
    expect(w.projectiles.some((pr) => pr.kind === 'bomblet')).toBe(false);
  });
});

describe('one-time cards', () => {
  const firepower = { piercing: 3 };
  const explosive = { blast_radius: 3 };
  const survival = { magnet: 3 };

  it('gates each one-time card behind both required synergies', () => {
    expect(PERKS.dual_wield.maxStacks).toBe(1);
    expect(PERKS.explosive_rounds.maxStacks).toBe(1);
    expect(PERKS.blast_maniac.maxStacks).toBe(1);

    expect(perkEligible({ ...firepower }, 'dual_wield')).toBe(false);
    expect(perkEligible({ ...firepower, ...survival }, 'dual_wield')).toBe(true);
    expect(perkEligible({ ...firepower, ...explosive }, 'explosive_rounds')).toBe(true);
    expect(perkEligible({ ...explosive, ...survival }, 'blast_maniac')).toBe(true);
    expect(perkEligible({ ...firepower, ...explosive }, 'blast_maniac')).toBe(false);

    // Owning it once makes it permanently ineligible.
    expect(perkEligible({ ...firepower, ...survival, dual_wield: 1 }, 'dual_wield')).toBe(false);
  });

  it('only offers a one-time card once its prerequisites are met and never again after it is owned', () => {
    const w = makeWorld(404);
    const p = w.players[0];
    p.perks = { piercing: 3, magnet: 3 };
    const rolls = Array.from({ length: 300 }, () => rollPerksForPlayer(w, p));
    expect(rolls.some((r) => r.includes('dual_wield'))).toBe(true);
    for (const r of rolls) {
      expect(r).not.toContain('explosive_rounds');
      expect(r).not.toContain('blast_maniac');
    }

    p.perks.dual_wield = 1;
    const after = Array.from({ length: 300 }, () => rollPerksForPlayer(w, p));
    for (const r of after) expect(r).not.toContain('dual_wield');
  });

  it('validates prerequisites and one-time ownership in pickPerk', () => {
    const w = makeWorld(405);
    const p = w.players[0];
    if (w.mode.kind === 'survival') w.mode.phase = 'perk_select';

    // Prerequisites unmet: pick rejected even if the card is in the pending list.
    p.perks = {};
    p.pendingPerks = ['dual_wield'];
    expect(pickPerk(w, 1, 'dual_wield')).toBe(false);
    expect(p.perks.dual_wield).toBeUndefined();

    // Prerequisites met: pick succeeds once, then the card cannot be picked again.
    p.perks = { piercing: 3, magnet: 3 };
    p.pendingPerks = ['dual_wield'];
    expect(pickPerk(w, 1, 'dual_wield')).toBe(true);
    expect(p.perks.dual_wield).toBe(1);

    if (w.mode.kind === 'survival') w.mode.phase = 'perk_select';
    p.pendingPerks = ['dual_wield'];
    expect(pickPerk(w, 1, 'dual_wield')).toBe(false);
    expect(p.perks.dual_wield).toBe(1);
  });
});

describe('dual wield and explosive rounds', () => {
  it('dual wield fires two copies per pull and spends two ammo for guns only', () => {
    const w = makeWorld(77);
    const p = w.players[0];
    p.x = p.prevX = 14.5;
    p.y = p.prevY = 14.5;
    p.invuln = 10;
    p.perks.dual_wield = 1;
    const fire: PlayerInput = { ...emptyInput(), aimX: 1, aimY: 0, fire: true };

    // Pistol: infinite ammo still fires two bullets per trigger pull.
    let evs = w.step(new Map([[1, fire]]));
    expect(evs.filter((e) => e.t === 'shot').length).toBe(2);
    expect(p.ammo[WEAPON_ORDER.indexOf('pistol')]).toBe(-1);

    // Uzi: 5 -> 3 ammo for the double shot.
    give(w, 'uzi', 5);
    evs = w.step(new Map([[1, fire]]));
    expect(evs.filter((e) => e.t === 'shot').length).toBe(2);
    expect(p.ammo[WEAPON_ORDER.indexOf('uzi')]).toBe(3);

    // Only one round left: single shot, no free bullet.
    p.cooldown = 0;
    p.ammo[WEAPON_ORDER.indexOf('uzi')] = 1;
    evs = w.step(new Map([[1, fire]]));
    expect(evs.filter((e) => e.t === 'shot').length).toBe(1);
    expect(p.ammo[WEAPON_ORDER.indexOf('uzi')]).toBe(0);

    // Rocket launcher counts as a gun: two rockets, two ammo.
    give(w, 'rocket', 5);
    w.step(new Map([[1, fire]]));
    expect(w.projectiles.filter((pr) => pr.kind === 'rocket').length).toBe(2);
    expect(p.ammo[WEAPON_ORDER.indexOf('rocket')]).toBe(3);

    // Non-guns never double.
    expect(dualWieldShots(p, 'grenade', 5)).toBe(1);
    expect(dualWieldShots(p, 'barricade', 5)).toBe(1);
    expect(dualWieldShots(p, 'barrel', 5)).toBe(1);
    expect(dualWieldShots(p, 'mine', 5)).toBe(1);
    expect(dualWieldShots(p, 'rocket', 5)).toBe(2);
  });

  it('explosive rounds set a 20% pistol baseline, tune other guns, and trigger a player-safe blast', () => {
    expect(EXPLOSIVE_ROUNDS_CHANCE.pistol).toBe(0.2);
    expect(EXPLOSIVE_ROUNDS_CHANCE.uzi).toBeLessThan(EXPLOSIVE_ROUNDS_CHANCE.pistol);
    expect(EXPLOSIVE_ROUNDS_CHANCE.flamer).toBeLessThan(EXPLOSIVE_ROUNDS_CHANCE.uzi);
    expect(EXPLOSIVE_ROUNDS_CHANCE.railgun).toBeGreaterThan(EXPLOSIVE_ROUNDS_CHANCE.pistol);
    expect(EXPLOSIVE_ROUNDS_CHANCE.rocket).toBeGreaterThan(EXPLOSIVE_ROUNDS_CHANCE.pistol);
    expect(EXPLOSIVE_ROUNDS_CHANCE.grenade).toBe(0);
    expect(EXPLOSIVE_ROUNDS_CHANCE.barricade).toBe(0);
    expect(EXPLOSIVE_ROUNDS_CHANCE.barrel).toBe(0);
    expect(EXPLOSIVE_ROUNDS_CHANCE.mine).toBe(0);
    expect(EXPLOSIVE_ROUNDS_BLAST.playerDmg).toBe(0);

    const w = makeWorld(88);
    const p = w.players[0];
    p.x = p.prevX = 14.5;
    p.y = p.prevY = 14.5;
    p.invuln = 10;
    p.perks.explosive_rounds = 1;
    const fire: PlayerInput = { ...emptyInput(), aimX: 1, aimY: 0, fire: true };

    let restore = stubChance(w, true);
    let evs = w.step(new Map([[1, fire]]));
    restore();
    expect(evs.some((e) => e.t === 'explosion')).toBe(true);

    // Failed proc roll: no blast.
    p.cooldown = 0;
    restore = stubChance(w, false);
    evs = w.step(new Map([[1, fire]]));
    restore();
    expect(evs.some((e) => e.t === 'explosion')).toBe(false);
  });
});

describe('codec coverage for the new content', () => {
  it('round-trips the new perks and bomblet projectiles', () => {
    const w = makeWorld(11);
    w.players[0].perks = { dual_wield: 1, explosive_rounds: 1, blast_maniac: 1, toxin_resist: 2, cluster_bomb: 3 };
    w.projectiles.push({
      id: w.newId(),
      kind: 'bomblet',
      x: 20.5, y: 14.5, prevX: 20.5, prevY: 14.5,
      z: 0.4, vx: 1, vy: 2, vz: 3,
      life: 1, owner: 1, damage: 50, radius: 2,
    });
    const snap = decodeSnapshot(encodeSnapshot(w, null));
    expect(snap.players[0].perks).toEqual({ dual_wield: 1, explosive_rounds: 1, blast_maniac: 1, toxin_resist: 2, cluster_bomb: 3 });
    expect(snap.projectiles.length).toBe(1);
    expect(snap.projectiles[0].kind).toBe('bomblet');
  });
});
