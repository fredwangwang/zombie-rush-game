import * as THREE from 'three';
import { WEAPONS } from '../config/weapons';
import type { SimEvent, WeaponId } from '../sim/types';
import type { QualityLevel } from '../storage';
import type { ShakeTarget } from './camera';

interface Tracer {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  gravity: number;
  grow: number;
  spin?: number;
}

interface FlashLight {
  light: THREE.PointLight;
  life: number;
}

interface ShockRing {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  maxRadius: number;
}

const MAX_DECALS = 300;
const tracerGeo = new THREE.BoxGeometry(1, 0.055, 0.055);
const partGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
const casingGeo = new THREE.BoxGeometry(0.09, 0.04, 0.04);
const muzzleCoreGeo = new THREE.OctahedronGeometry(0.16, 0);
const muzzleConeGeo = new THREE.ConeGeometry(0.14, 0.42, 6);
muzzleConeGeo.rotateZ(-Math.PI / 2);
muzzleConeGeo.translate(0.18, 0, 0);
const decalGeo = new THREE.PlaneGeometry(1, 1);
decalGeo.rotateX(-Math.PI / 2);
const ringGeo = new THREE.RingGeometry(0.75, 1.0, 24);
ringGeo.rotateX(-Math.PI / 2);

export class EffectsManager {
  readonly group = new THREE.Group();
  readonly warmupGroup = new THREE.Group();
  private tracers: Tracer[] = [];
  private particles: Particle[] = [];
  private rings: ShockRing[] = [];
  private lights: FlashLight[] = [];
  private decals: THREE.Mesh[] = [];
  private warmupMaterials: THREE.Material[] = [];
  private decalCursor = 0;
  private quality: QualityLevel = 'high';

  constructor() {
    // Keep flash PointLights permanently visible (modulated via intensity = 0) so
    // Three.js never recompiles scene MeshLambertMaterial shaders when NUM_POINT_LIGHTS changes.
    for (let i = 0; i < 4; i++) {
      const light = new THREE.PointLight(0xffcc66, 0, 7, 2);
      light.visible = true;
      this.group.add(light);
      this.lights.push({ light, life: 0 });
    }

    // Pinned warmup meshes covering every effect material variant & shared geometry so
    // gl.compile() precompiles their WebGLPrograms and refcounts stay >= 1 between shots.
    const transMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 });
    const decalMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false });
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.warmupMaterials.push(transMat, decalMat, ringMat);
    for (const geo of [tracerGeo, partGeo, casingGeo, muzzleCoreGeo, muzzleConeGeo]) {
      this.warmupGroup.add(new THREE.Mesh(geo, transMat));
    }
    this.warmupGroup.add(new THREE.Mesh(decalGeo, decalMat));
    this.warmupGroup.add(new THREE.Mesh(ringGeo, ringMat));
  }

  setQuality(q: QualityLevel): void {
    this.quality = q;
    const useLights = q !== 'low';
    for (const fl of this.lights) {
      fl.light.visible = useLights;
      fl.light.intensity = 0;
      fl.life = 0;
    }
  }

  clear(): void {
    for (const tr of this.tracers) {
      this.group.remove(tr.mesh);
      (tr.mesh.material as THREE.Material).dispose();
    }
    this.tracers = [];
    for (const pt of this.particles) {
      this.group.remove(pt.mesh);
      (pt.mesh.material as THREE.Material).dispose();
    }
    this.particles = [];
    for (const rg of this.rings) {
      this.group.remove(rg.mesh);
      (rg.mesh.material as THREE.Material).dispose();
    }
    this.rings = [];
    for (const d of this.decals) {
      this.group.remove(d);
      (d.material as THREE.Material).dispose();
    }
    this.decals = [];
    this.decalCursor = 0;
    for (const fl of this.lights) {
      fl.light.intensity = 0;
      fl.life = 0;
    }
  }

  dispose(): void {
    this.clear();
    for (const m of this.warmupMaterials) m.dispose();
    this.warmupMaterials = [];
  }

  private maxParticles(): number {
    return this.quality === 'low' ? 60 : this.quality === 'medium' ? 140 : 260;
  }

  private spawnLight(x: number, y: number, color: number, intensity: number, life: number): void {
    if (this.quality === 'low') return;
    let pick = this.lights[0];
    for (const fl of this.lights) if (fl.life < pick.life) pick = fl;
    pick.light.position.set(x, 0.9, y);
    pick.light.color.setHex(color);
    pick.light.intensity = intensity;
    pick.life = life;
  }

  private spawnTracer(x0: number, y0: number, x1: number, y1: number, w: WeaponId): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 0.05) return;
    const isRail = w === 'railgun';
    const col = WEAPONS[w].color;
    const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: isRail ? 0.95 : 0.85 });
    const mesh = new THREE.Mesh(tracerGeo, mat);
    mesh.position.set((x0 + x1) * 0.5, 0.78, (y0 + y1) * 0.5);
    mesh.rotation.y = -Math.atan2(dy, dx);
    mesh.scale.set(len, isRail ? 2.8 : 1.25, isRail ? 2.8 : 1.25);
    this.group.add(mesh);
    this.tracers.push({ mesh, life: isRail ? 0.28 : 0.08, maxLife: isRail ? 0.28 : 0.08 });
  }

  private spawnMuzzleBurst(x: number, y: number, a: number, w: WeaponId): void {
    const isRail = w === 'railgun';
    const isBig = w === 'shotgun' || w === 'rocket' || isRail;
    const coreColor = isRail ? 0x7dd3fc : 0xfff7cc;
    const flareColor = isRail ? 0x0ea5e9 : 0xff9a1f;

    const coreMat = new THREE.MeshBasicMaterial({ color: coreColor, transparent: true, opacity: 0.95 });
    const core = new THREE.Mesh(muzzleCoreGeo, coreMat);
    core.position.set(x, 0.78, y);
    core.rotation.y = -a;
    core.scale.setScalar(isBig ? 1.55 : 0.95);
    this.group.add(core);
    this.tracers.push({ mesh: core, life: 0.05, maxLife: 0.05 });

    const coneMat = new THREE.MeshBasicMaterial({ color: flareColor, transparent: true, opacity: 0.9 });
    const flare = new THREE.Mesh(muzzleConeGeo, coneMat);
    flare.position.set(x, 0.78, y);
    flare.rotation.y = -a;
    const s = isBig ? 1.55 : w === 'uzi' ? 0.85 : 1.05;
    flare.scale.set(s, s * 0.85, s * 0.85);
    this.group.add(flare);
    this.tracers.push({ mesh: flare, life: 0.055, maxLife: 0.055 });
  }

  private spawnCasing(x: number, y: number, a: number, w: WeaponId): void {
    if (this.particles.length >= this.maxParticles()) return;
    const isShell = w === 'shotgun';
    const mat = new THREE.MeshBasicMaterial({ color: isShell ? 0xdc2626 : 0xfacc15, transparent: true, opacity: 1 });
    const mesh = new THREE.Mesh(casingGeo, mat);
    // Offset slightly back toward ejection port
    const bx = x - Math.cos(a) * 0.25;
    const by = y - Math.sin(a) * 0.25;
    mesh.position.set(bx, 0.82, by);
    mesh.scale.setScalar(isShell ? 1.35 : 0.95);
    this.group.add(mesh);
    const ejectA = a + Math.PI * 0.45 + (Math.random() - 0.5) * 0.45;
    const spd = 2.0 + Math.random() * 1.4;
    this.particles.push({
      mesh,
      vx: Math.cos(ejectA) * spd,
      vy: 2.8 + Math.random() * 1.4,
      vz: Math.sin(ejectA) * spd,
      life: 0.48,
      maxLife: 0.48,
      gravity: 14,
      grow: 0,
      spin: 18 + Math.random() * 12,
    });
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    color: number,
    scale: number,
    life: number,
    gravity = 9,
    grow = 0,
  ): void {
    if (this.particles.length >= this.maxParticles()) return;
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 });
    const mesh = new THREE.Mesh(partGeo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(scale);
    this.group.add(mesh);
    this.particles.push({ mesh, vx, vy, vz, life, maxLife: life, gravity, grow });
  }

  private spawnRing(x: number, y: number, r: number, color: number, dur: number): void {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.position.set(x, 0.05, y);
    mesh.scale.setScalar(0.2);
    this.group.add(mesh);
    this.rings.push({ mesh, life: dur, maxLife: dur, maxRadius: r });
  }

  private spawnDecal(x: number, y: number, size: number, color: number, opacity: number): void {
    let mesh: THREE.Mesh;
    if (this.decals.length < MAX_DECALS) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
      mesh = new THREE.Mesh(decalGeo, mat);
      this.group.add(mesh);
      this.decals.push(mesh);
    } else {
      mesh = this.decals[this.decalCursor % MAX_DECALS];
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.color.setHex(color);
      mat.opacity = opacity;
    }
    const slot = this.decalCursor % MAX_DECALS;
    this.decalCursor++;
    mesh.position.set(x, 0.014 + slot * 0.00004, y);
    mesh.rotation.y = Math.random() * Math.PI * 2;
    mesh.scale.set(size * (0.8 + Math.random() * 0.4), 1, size * (0.8 + Math.random() * 0.4));
  }

  consume(events: readonly SimEvent[], camera: ShakeTarget): void {
    const mult = this.quality === 'low' ? 0.35 : this.quality === 'medium' ? 0.7 : 1;

    for (const e of events) {
      switch (e.t) {
        case 'shot':
          this.spawnTracer(e.x, e.y, e.ex, e.ey, e.w);
          break;

        case 'muzzle': {
          const isRail = e.w === 'railgun';
          this.spawnLight(e.x, e.y, isRail ? 0x66ccff : 0xffcc66, isRail ? 5.5 : 3.6, 0.065);
          if (e.w !== 'barricade' && e.w !== 'barrel' && e.w !== 'mine') {
            this.spawnMuzzleBurst(e.x, e.y, e.a, e.w);
          }
          if (e.w === 'pistol' || e.w === 'uzi' || e.w === 'shotgun') {
            this.spawnCasing(e.x, e.y, e.a, e.w);
          }
          if (e.w === 'shotgun') camera.addShake(0.22);
          else if (isRail) camera.addShake(0.32);
          else if (e.w === 'rocket') camera.addShake(0.16);
          else if (e.w === 'pistol') camera.addShake(0.055);
          else if (e.w === 'grenade') camera.addShake(0.05);
          else if (e.w === 'uzi') camera.addShake(0.035);
          break;
        }

        case 'flame': {
          this.spawnLight(e.x, e.y, 0xff7722, 2.2, 0.08);
          const count = Math.max(1, Math.round(3 * mult));
          for (let i = 0; i < count; i++) {
            const a = e.a + (Math.random() - 0.5) * 0.55;
            const spd = 6 + Math.random() * 4;
            const col = i === 0 ? 0xffe066 : Math.random() < 0.5 ? 0xff7722 : 0xef4444;
            this.spawnParticle(e.x, 0.78, e.y, Math.cos(a) * spd, 0.4 + Math.random() * 0.6, Math.sin(a) * spd, col, 1.1, 0.28, -1.5, 2.4);
          }
          break;
        }

        case 'hit': {
          const blood = e.target === 'zombie' || e.target === 'player';
          const count = Math.max(2, Math.round((blood ? 6 : 4) * mult));
          for (let i = 0; i < count; i++) {
            if (blood) {
              const a = e.a + (Math.random() - 0.5) * 1.15;
              const spd = 3.0 + Math.random() * 4.5;
              const col = i % 3 === 0 ? 0xef4444 : 0x991b1b;
              this.spawnParticle(e.x, 0.78, e.y, Math.cos(a) * spd, 1.8 + Math.random() * 2.5, Math.sin(a) * spd, col, 0.85, 0.28, 10, 0);
            } else {
              // Reflect sparks & wood splinters outward from the struck surface
              const a = e.a + Math.PI + (Math.random() - 0.5) * 1.3;
              const spd = 2.6 + Math.random() * 3.8;
              const col = e.target === 'prop' ? (i % 2 === 0 ? 0xd97706 : 0x92400e) : i % 2 === 0 ? 0xfef08a : 0xe5e7eb;
              this.spawnParticle(e.x, 0.74, e.y, Math.cos(a) * spd, 1.8 + Math.random() * 2.6, Math.sin(a) * spd, col, e.target === 'prop' ? 0.72 : 0.55, 0.24, 11, 0);
            }
          }
          if (blood && Math.random() < 0.55) {
            this.spawnDecal(e.x + (Math.random() - 0.5) * 0.45, e.y + (Math.random() - 0.5) * 0.45, 0.45, 0x7f1d1d, 0.58);
          }
          break;
        }

        case 'zdeath': {
          const isAcid = e.kind === 'bloater' || e.kind === 'spitter';
          const col = isAcid ? 0x4d7c0f : 0x881337;
          const size = e.kind === 'boss' ? 2.4 : e.kind === 'brute' ? 1.25 : 0.82;
          this.spawnDecal(e.x, e.y, size, col, 0.7);
          camera.addShake(e.kind === 'boss' ? 0.55 : e.kind === 'brute' ? 0.12 : 0.04);
          const count = Math.max(3, Math.round((e.kind === 'boss' ? 24 : 10) * mult));
          for (let i = 0; i < count; i++) {
            const a = Math.random() * Math.PI * 2;
            const spd = 1.8 + Math.random() * 5.0;
            this.spawnParticle(e.x, 0.65, e.y, Math.cos(a) * spd, 2.8 + Math.random() * 3.5, Math.sin(a) * spd, col, 1.15, 0.48);
          }
          break;
        }

        case 'explosion': {
          const shake = e.r < 2.0 ? 0.12 + e.r * 0.08 : Math.min(1.0, 0.35 + e.r * 0.14);
          camera.addShake(shake);
          this.spawnLight(e.x, e.y, 0xff8822, 8, 0.24);
          this.spawnRing(e.x, e.y, e.r, 0xffa033, 0.32);
          this.spawnDecal(e.x, e.y, e.r * 1.1, 0x18181b, 0.65);
          const count = Math.max(6, Math.round(24 * mult));
          for (let i = 0; i < count; i++) {
            const a = Math.random() * Math.PI * 2;
            const spd = 2 + Math.random() * (e.r * 3.1);
            const col = i % 3 === 0 ? 0xfff08a : i % 3 === 1 ? 0xff6b22 : 0x3f3f46;
            this.spawnParticle(
              e.x,
              0.45,
              e.y,
              Math.cos(a) * spd,
              3 + Math.random() * 5,
              Math.sin(a) * spd,
              col,
              1.4 + Math.random() * 1.4,
              0.42 + Math.random() * 0.3,
              11,
              1.2,
            );
          }
          break;
        }

        case 'bossSlam': {
          camera.addShake(0.75);
          this.spawnRing(e.x, e.y, e.r, 0xef4444, 0.4);
          const count = Math.max(6, Math.round(18 * mult));
          for (let i = 0; i < count; i++) {
            const a = (i / count) * Math.PI * 2;
            this.spawnParticle(e.x, 0.25, e.y, Math.cos(a) * 7, 3.5, Math.sin(a) * 7, 0xa8a29e, 1.4, 0.45);
          }
          break;
        }

        case 'propBreak': {
          camera.addShake(0.1);
          const count = Math.max(5, Math.round(14 * mult));
          for (let i = 0; i < count; i++) {
            const a = Math.random() * Math.PI * 2;
            const spd = 2.0 + Math.random() * 4.2;
            const col = e.kind === 'barricade' ? (i % 3 === 0 ? 0x785028 : i % 3 === 1 ? 0xa67842 : 0xd6d3d1) : 0x71717a;
            this.spawnParticle(e.x, 0.55, e.y, Math.cos(a) * spd, 2.8 + Math.random() * 3.0, Math.sin(a) * spd, col, e.kind === 'barricade' ? 1.25 : 1.05, 0.48);
          }
          break;
        }

        case 'phurt':
          camera.addShake(0.2);
          break;

        case 'pdown':
          camera.addShake(0.28);
          break;

        case 'pdeath': {
          camera.addShake(0.5);
          this.spawnLight(e.x, e.y, 0xef4444, 4.0, 0.22);
          this.spawnRing(e.x, e.y, 1.35, 0xef4444, 0.36);
          this.spawnDecal(e.x, e.y, 1.35, 0x7f1d1d, 0.78);
          const count = Math.max(6, Math.round(18 * mult));
          for (let i = 0; i < count; i++) {
            const a = Math.random() * Math.PI * 2;
            const spd = 2.0 + Math.random() * 4.8;
            const col = i % 3 === 0 ? 0xef4444 : i % 3 === 1 ? 0x991b1b : 0x450a0a;
            this.spawnParticle(e.x, 0.72, e.y, Math.cos(a) * spd, 2.5 + Math.random() * 3.6, Math.sin(a) * spd, col, 1.15, 0.55);
          }
          break;
        }

        case 'thorns': {
          this.spawnLight(e.x, e.y, 0xc084fc, 4.5, 0.14);
          this.spawnRing(e.x, e.y, 1.35, 0xc084fc, 0.24);
          const dirA = Math.atan2(e.ty - e.y, e.tx - e.x);
          const count = Math.max(4, Math.round(10 * mult));
          for (let i = 0; i < count; i++) {
            const a = dirA + (Math.random() - 0.5) * 1.4;
            const spd = 3.5 + Math.random() * 4.5;
            const col = i % 2 === 0 ? 0xfde047 : 0xc084fc;
            this.spawnParticle(e.x, 0.78, e.y, Math.cos(a) * spd, 1.8 + Math.random() * 2.4, Math.sin(a) * spd, col, 0.85, 0.28, 9, 0);
          }
          break;
        }

        default:
          break;
      }
    }
  }

  update(dt: number): void {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.group.remove(tr.mesh);
        (tr.mesh.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      } else {
        (tr.mesh.material as THREE.MeshBasicMaterial).opacity = tr.life / tr.maxLife;
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.group.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y = Math.max(0.06, p.mesh.position.y + p.vy * dt);
      p.mesh.position.z += p.vz * dt;
      if (p.spin) {
        p.mesh.rotation.x += p.spin * dt;
        p.mesh.rotation.z += p.spin * 0.7 * dt;
      }
      if (p.grow !== 0) p.mesh.scale.addScalar(p.grow * dt);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, (p.life / p.maxLife) * 1.4);
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.group.remove(r.mesh);
        (r.mesh.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const p = 1 - r.life / r.maxLife;
      r.mesh.scale.setScalar(0.2 + r.maxRadius * p);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.85;
    }

    for (const fl of this.lights) {
      if (fl.life <= 0) continue;
      fl.life -= dt;
      if (fl.life <= 0) {
        fl.life = 0;
        fl.light.intensity = 0;
      }
    }
  }
}
