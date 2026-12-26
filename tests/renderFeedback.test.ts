import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { warehouse } from '../src/config/maps/warehouse';
import { ZOMBIES } from '../src/config/zombies';
import { decodeSnapshot, encodeSnapshot } from '../src/net/codec';
import { SnapshotInterpolator } from '../src/net/interpolation';
import { GameCamera } from '../src/render/camera';
import { EffectsManager } from '../src/render/effects';
import { ZombieBatchRenderer } from '../src/render/models/boxPerson';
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
});
