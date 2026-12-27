import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { warehouse } from '../src/config/maps/warehouse';
import { ZOMBIES } from '../src/config/zombies';
import { decodeSnapshot, encodeSnapshot } from '../src/net/codec';
import { SnapshotInterpolator } from '../src/net/interpolation';
import { GameCamera } from '../src/render/camera';
import { EffectsManager } from '../src/render/effects';
import { computeViewports } from '../src/render/Renderer';
import {
  PLAYER_DEATH_ANIM,
  ZombieBatchRenderer,
  createPlayerRig,
  updatePlayerRig,
} from '../src/render/models/boxPerson';
import { World } from '../src/sim/World';
import { ZOMBIE_ATTACK_ANIM } from '../src/sim/systems/zombieAI';
import { DEFAULT_SETTINGS, emptyInput } from '../src/sim/types';

function createWorld(): World {
  return new World({
    map: warehouse,
    settings: { ...DEFAULT_SETTINGS, aimAssist: false },
    players: [{ id: 1, slot: 0, name: 'P1', group: 0, aimAssist: false }],
    seed: 777,
  });
}

describe('zombie feedback, attack animations, and first-shot stability', () => {
  it('does not highlight zombies bright/white when hurt or knocked back', () => {
    const w = createWorld();
    const z = w.spawnZombie('walker', 15.5, 14.5);
    z.angle = 0;
    z.hurtFlash = 0;

    const renderer = new ZombieBatchRenderer(false);
    renderer.update([z], 1, 1.0);

    const walkerMeshes = renderer.group.children.filter(
      (c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh && c.count === 1,
    );
    expect(walkerMeshes.length).toBeGreaterThanOrEqual(6);

    const normalColors = walkerMeshes.map((m) => {
      const c = new THREE.Color();
      m.getColorAt(0, c);
      return c;
    });

    // Apply knockback & hurtFlash
    w.damageZombie(z, 10, 1, 8, 0);
    expect(z.hurtFlash).toBeGreaterThan(0);
    renderer.update([z], 1, 1.02);

    const expectedBody = new THREE.Color(ZOMBIES.walker.bodyColor);
    const expectedHead = new THREE.Color(ZOMBIES.walker.headColor);
    for (let i = 0; i < walkerMeshes.length; i++) {
      const c = new THREE.Color();
      walkerMeshes[i].getColorAt(0, c);
      expect(c.r).toBeCloseTo(normalColors[i].r, 4);
      expect(c.g).toBeCloseTo(normalColors[i].g, 4);
      expect(c.b).toBeCloseTo(normalColors[i].b, 4);
      expect(c.r).toBeLessThanOrEqual(1.0);
    }
    // Sanity check head & body kept their base colors
    const headCol = new THREE.Color();
    const bodyCol = new THREE.Color();
    walkerMeshes[0].getColorAt(0, headCol);
    walkerMeshes[1].getColorAt(0, bodyCol);
    expect(headCol.getHex()).toBe(expectedHead.getHex());
    expect(bodyCol.getHex()).toBe(expectedBody.getHex());
  });

  it('tints slowed zombies icy blue without turning them white', () => {
    const w = createWorld();
    const z = w.spawnZombie('walker', 15.5, 14.5);
    z.angle = 0;
    z.hurtFlash = 0;

    const renderer = new ZombieBatchRenderer(false);
    renderer.update([z], 1, 1.0);
    const walkerMeshes = renderer.group.children.filter(
      (c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh && c.count === 1,
    );
    const normal = new THREE.Color();
    walkerMeshes[0].getColorAt(0, normal);

    z.slow = 2;
    renderer.update([z], 1, 1.02);
    const chilled = new THREE.Color();
    walkerMeshes[0].getColorAt(0, chilled);
    expect(chilled.equals(normal)).toBe(false);
    expect(chilled.b).toBeGreaterThan(chilled.r);
    expect(chilled.r).toBeLessThan(0.95);
  });

  it('animates zombie pose and limbs during melee attack state', () => {
    const w = createWorld();
    const z = w.spawnZombie('boss', 15.5, 14.5);
    z.angle = 0;
    z.walkPhase = 0;

    const renderer = new ZombieBatchRenderer(false);
    renderer.update([z], 1, 1.0);
    const bossMeshes = renderer.group.children.filter(
      (c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh && c.count === 1,
    );
    // armR is index 3, weapon (cleaver) is last instanced mesh in boss batch
    const idleArmR = new THREE.Matrix4();
    const idleCleaver = new THREE.Matrix4();
    bossMeshes[3].getMatrixAt(0, idleArmR);
    bossMeshes[bossMeshes.length - 1].getMatrixAt(0, idleCleaver);

    // Mid-strike of melee attack
    z.state = 'attack';
    z.stateTimer = ZOMBIE_ATTACK_ANIM * 0.55;
    renderer.update([z], 1, 1.05);

    const attackArmR = new THREE.Matrix4();
    const attackCleaver = new THREE.Matrix4();
    bossMeshes[3].getMatrixAt(0, attackArmR);
    bossMeshes[bossMeshes.length - 1].getMatrixAt(0, attackCleaver);

    let armDiff = 0;
    let cleaverDiff = 0;
    for (let i = 0; i < 16; i++) {
      armDiff += Math.abs(attackArmR.elements[i] - idleArmR.elements[i]);
      cleaverDiff += Math.abs(attackCleaver.elements[i] - idleCleaver.elements[i]);
    }
    expect(armDiff).toBeGreaterThan(0.5);
    expect(cleaverDiff).toBeGreaterThan(0.5);
  });

  it('reconstructs smooth client attack animation timers in SnapshotInterpolator', () => {
    const w = createWorld();
    const p = w.players[0];
    p.x = p.prevX = 14.5;
    p.y = p.prevY = 14.5;
    p.invuln = 0;
    const z = w.spawnZombie('walker', 15.05, 14.5);
    z.attackCd = 0;

    const interp = new SnapshotInterpolator(w.settings, new Map([[1, 'P1']]), 0);
    w.step(new Map([[1, emptyInput()]]));
    expect(z.state).toBe('attack');
    interp.push(decodeSnapshot(encodeSnapshot(w, null)));

    const v1 = interp.sample(0.016);
    expect(v1?.zombies[0].state).toBe('attack');
    const t1 = v1?.zombies[0].stateTimer ?? 0;
    expect(t1).toBeGreaterThan(0.25);

    const v2 = interp.sample(0.1);
    const t2 = v2?.zombies[0].stateTimer ?? 0;
    expect(t2).toBeLessThan(t1);
    expect(t2).toBeGreaterThan(0);
  });

  it('keeps EffectsManager PointLights permanently visible on medium/high to prevent first-shot shader recompilation', () => {
    const effects = new EffectsManager();
    effects.setQuality('high');
    const camera = new GameCamera(16 / 9);

    const lights = effects.group.children.filter((c): c is THREE.PointLight => c instanceof THREE.PointLight);
    expect(lights.length).toBe(4);
    expect(lights.every((l) => l.visible && l.intensity === 0)).toBe(true);

    // First shot muzzle flash
    effects.consume([{ t: 'muzzle', pid: 1, w: 'pistol', x: 10, y: 10, a: 0 }], camera);
    expect(lights.every((l) => l.visible)).toBe(true);
    expect(lights.some((l) => l.intensity > 0)).toBe(true);

    // After flash expires, lights remain visible with intensity 0 (no NUM_POINT_LIGHTS toggle)
    effects.update(0.2);
    expect(lights.every((l) => l.visible && l.intensity === 0)).toBe(true);

    // Low quality turns off flash lights cleanly
    effects.setQuality('low');
    expect(lights.every((l) => !l.visible && l.intensity === 0)).toBe(true);
    effects.dispose();
  });

  it('computes non-overlapping split-screen viewports for 1 to 4 local players', () => {
    const v1 = computeViewports(1, 1280, 720);
    expect(v1).toEqual([{ x: 0, y: 0, w: 1280, h: 720 }]);

    const v2 = computeViewports(2, 1280, 720);
    expect(v2).toEqual([
      { x: 0, y: 0, w: 640, h: 720 },
      { x: 640, y: 0, w: 640, h: 720 },
    ]);

    const v3 = computeViewports(3, 1280, 720);
    expect(v3).toEqual([
      { x: 0, y: 0, w: 640, h: 360 },
      { x: 640, y: 0, w: 640, h: 360 },
      { x: 0, y: 360, w: 1280, h: 360 },
    ]);

    const v4 = computeViewports(4, 1280, 720);
    expect(v4).toEqual([
      { x: 0, y: 0, w: 640, h: 360 },
      { x: 640, y: 0, w: 640, h: 360 },
      { x: 0, y: 360, w: 640, h: 360 },
      { x: 640, y: 360, w: 640, h: 360 },
    ]);
  });

  it('plays player death collapse animation, spawns pdeath effects, and resets cleanly on respawn', () => {
    const w = createWorld();
    const p = w.players[0];
    p.x = p.prevX = 14.5;
    p.y = p.prevY = 14.5;
    p.angle = 0;

    const rig = createPlayerRig(0);
    updatePlayerRig(rig, p, 1, 0, 1 / 60);
    expect(rig.group.visible).toBe(true);
    expect(rig.bodyRoot.rotation.z).toBe(0);

    // Player dies: rig remains visible and collapses backward onto floor over PLAYER_DEATH_ANIM
    p.alive = false;
    updatePlayerRig(rig, p, 1, 0.05, 0.05);
    expect(rig.group.visible).toBe(true);
    expect(rig.deathAnim).toBeGreaterThan(0);

    for (let i = 0; i < 45; i++) {
      updatePlayerRig(rig, p, 1, 0.05 + i * 0.02, 0.02);
    }
    expect(rig.deathAnim).toBeGreaterThanOrEqual(PLAYER_DEATH_ANIM);
    expect(rig.bodyRoot.rotation.z).toBeCloseTo(Math.PI * 0.5, 2);
    expect((rig.ring.material as THREE.MeshBasicMaterial).opacity).toBe(0);

    // Respawn resets pose upright cleanly
    p.alive = true;
    p.hp = p.maxHp;
    updatePlayerRig(rig, p, 1, 2.0, 1 / 60);
    expect(rig.deathAnim).toBe(-1);
    expect(rig.bodyRoot.rotation.z).toBe(0);
    expect(rig.head.rotation.z).toBe(0);

    // pdeath event spawns particles, shock ring, decal, and camera shake
    const effects = new EffectsManager();
    let shook = 0;
    effects.consume([{ t: 'pdeath', pid: 1, x: 14.5, y: 14.5, killer: -1 }], {
      addShake: (a) => {
        shook = Math.max(shook, a);
      },
    });
    expect(shook).toBeGreaterThanOrEqual(0.4);
    expect(effects.group.children.length).toBeGreaterThan(10);
    effects.dispose();
  });

  it('aligns tracers to exact 3D weapon muzzle tips with thinner bullet streaks', () => {
    const effects = new EffectsManager();
    const noShake = { addShake: () => undefined };
    // Player at (10, 10) facing +X (angle = 0), sim muzzle = 0.55 => (10.55, 10.0)
    effects.consume(
      [
        { t: 'muzzle', pid: 1, w: 'shotgun', x: 10.55, y: 10, a: 0 },
        { t: 'shot', pid: 1, w: 'shotgun', x: 10.55, y: 10, ex: 18, ey: 10 },
      ],
      noShake,
    );

    const meshes = effects.group.children.filter((c): c is THREE.Mesh => c instanceof THREE.Mesh);
    // Tracer is the elongated BoxGeometry mesh with scale.x > 5
    const tracer = meshes.find((m) => m.scale.x > 5)!;
    expect(tracer).toBeDefined();
    // Exact shotgun barrel tip: px=10, lx=0.06+1.0=1.06, lz=0.25, ly=0.78+0.078=0.858
    const expectedStartX = 11.06;
    const expectedStartZ = 10.25;
    expect(tracer.position.x).toBeCloseTo((expectedStartX + 18) * 0.5, 2);
    expect(tracer.position.z).toBeCloseTo((expectedStartZ + 10) * 0.5, 2);
    expect(tracer.position.y).toBeCloseTo(0.858, 3);
    // Thinner tracer width
    expect(tracer.scale.y).toBeLessThan(0.5);
    expect(tracer.scale.z).toBeLessThan(0.5);
    effects.dispose();
  });

  it('spawns flame particles from the flamer nozzle tip and scales reach with upgraded range', () => {
    const noShake = { addShake: () => undefined };

    const sampleFlame = (range: number, spreadDeg: number, sampleDt: number) => {
      const effects = new EffectsManager();
      effects.consume(
        [{ t: 'flame', pid: 1, x: 10.55, y: 10, a: 0, range, spreadDeg }],
        noShake,
        () => ({ flamerBlend: 1, flamerLevel: 1, x: 10, y: 10 }),
      );
      const startXs = effects.group.children
        .filter((c): c is THREE.Mesh => c instanceof THREE.Mesh)
        .map((m) => m.position.x);
      const initAvg = startXs.reduce((s, v) => s + v, 0) / startXs.length;
      effects.update(sampleDt);
      const endXs = effects.group.children
        .filter((c): c is THREE.Mesh => c instanceof THREE.Mesh)
        .map((m) => m.position.x);
      const endAvg = endXs.length > 0 ? endXs.reduce((s, v) => s + v, 0) / endXs.length : 0;
      effects.dispose();
      return { initAvg, endAvg, alive: endXs.length };
    };

    const randSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    let lv1: ReturnType<typeof sampleFlame>;
    let lv4: ReturnType<typeof sampleFlame>;
    try {
      lv1 = sampleFlame(3.8, 30, 0.23);
      lv4 = sampleFlame(6.8, 46, 0.35);
    } finally {
      randSpy.mockRestore();
    }

    // Flamer nozzle tip when flamerBlend=1: px=10, armX=0.005, muzzleX=0.85 => 10.855
    expect(lv1.initAvg).toBeCloseTo(10.855, 2);
    expect(lv1.alive).toBeGreaterThan(0);
    expect(lv4.alive).toBeGreaterThan(0);
    // Lv.4 (range 6.8) visually travels ~3 units farther than Lv.1 (range 3.8)
    expect(lv4.endAvg).toBeGreaterThan(lv1.endAvg + 2.0);
    expect(lv4.endAvg).toBeGreaterThan(15.5);
  });

  it('does not flash player materials white when hurt', () => {
    const w = createWorld();
    const p = w.players[0];
    p.invuln = 0;
    p.burn = 0;
    p.hurtFlash = 0;

    const rig = createPlayerRig(0, p.appearance);
    updatePlayerRig(rig, p, 1, 0, 1 / 60);
    const baseHexes = rig.materials.map((m) => m.color.getHex());

    // Hit the player with knockback -> hurtFlash activates, but material colors must NOT flash white
    w.damagePlayer(p, 15, -1, false, undefined, true, -6, 0);
    expect(p.hurtFlash).toBeGreaterThan(0);
    expect(p.vx).toBeLessThan(0);
    updatePlayerRig(rig, p, 1, 0.02, 1 / 60);
    for (let i = 0; i < rig.materials.length; i++) {
      expect(rig.materials[i].color.getHex()).toBe(baseHexes[i]);
    }
    // Physical flinch lean is present instead of color flash
    expect(rig.bodyRoot.rotation.z).toBeGreaterThan(0);
  });
});
