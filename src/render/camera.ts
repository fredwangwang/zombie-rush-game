import * as THREE from 'three';
import type { Player } from '../sim/types';

export interface ShakeTarget {
  addShake(amount: number): void;
}

/**
 * Oblique top-down camera (~55° pitch).
 * Automatically pans & zooms out to frame all tracked players.
 */
export class GameCamera implements ShakeTarget {
  readonly cam: THREE.PerspectiveCamera;
  readonly target = new THREE.Vector3(20, 0, 15);
  dist = 18;
  private desiredTarget = new THREE.Vector3(20, 0, 15);
  private desiredDist = 18;
  private shake = 0;
  private mapW = 40;
  private mapH = 30;
  private readonly raycaster = new THREE.Raycaster();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.7);
  private readonly ndc = new THREE.Vector2();
  private readonly hit = new THREE.Vector3();

  // ~55 deg pitch from horizontal
  private readonly pitchSin = Math.sin((55 * Math.PI) / 180);
  private readonly pitchCos = Math.cos((55 * Math.PI) / 180);

  constructor(aspect: number) {
    this.cam = new THREE.PerspectiveCamera(42, aspect, 0.5, 160);
    this.applyTransform(0, 0);
  }

  setMapBounds(w: number, h: number): void {
    this.mapW = w;
    this.mapH = h;
    this.target.set(w / 2, 0, h / 2);
    this.desiredTarget.copy(this.target);
    this.dist = 19;
    this.desiredDist = 19;
    this.applyTransform(0, 0);
  }

  resize(aspect: number): void {
    this.cam.aspect = Math.max(0.2, aspect);
    this.cam.updateProjectionMatrix();
  }

  addShake(amount: number): void {
    this.shake = Math.min(1.2, Math.max(this.shake, amount));
  }

  /** Gentle attract-mode orbit while in menus. */
  updateOrbit(time: number): void {
    const cx = this.mapW / 2 + Math.cos(time * 0.15) * 4;
    const cz = this.mapH / 2 + Math.sin(time * 0.12) * 3;
    this.target.set(cx, 0, cz);
    this.dist = 21;
    this.applyTransform(0, 0);
  }

  update(players: readonly Player[], localIds: readonly number[], alpha: number, dt: number): void {
    // When tracking a single player (solo or split-screen pane), stay focused on them even while dead
    // so their death animation and respawn stay cleanly centered.
    const tracked: Player[] = [];
    const localSet = new Set(localIds);
    if (localIds.length === 1) {
      for (const p of players) if (p.id === localIds[0]) tracked.push(p);
    } else {
      for (const p of players) if (localSet.has(p.id) && p.alive) tracked.push(p);
      if (tracked.length === 0) for (const p of players) if (localSet.has(p.id)) tracked.push(p);
    }
    if (tracked.length === 0) for (const p of players) if (p.alive) tracked.push(p);
    if (tracked.length === 0) for (const p of players) tracked.push(p);

    if (tracked.length > 0) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of tracked) {
        const ix = p.prevX + (p.x - p.prevX) * alpha;
        const iy = p.prevY + (p.y - p.prevY) * alpha;
        if (ix < minX) minX = ix;
        if (ix > maxX) maxX = ix;
        if (iy < minY) minY = iy;
        if (iy > maxY) maxY = iy;
      }
      const cx = (minX + maxX) * 0.5;
      const cz = (minY + maxY) * 0.5;
      const spanX = maxX - minX;
      const spanZ = maxY - minY;

      const margin = 4;
      this.desiredTarget.set(
        Math.max(margin, Math.min(this.mapW - margin, cx)),
        0,
        Math.max(margin, Math.min(this.mapH - margin, cz)),
      );

      // Compute zoom distance needed to frame all players comfortably
      const aspect = Math.max(0.6, this.cam.aspect);
      const halfVFov = Math.tan(((this.cam.fov * Math.PI) / 180) * 0.5);
      const needZ = ((spanZ + 11) * 0.5 * this.pitchSin) / halfVFov;
      const needX = ((spanX + 14) * 0.5) / (halfVFov * aspect);
      this.desiredDist = Math.max(16.5, Math.min(34, Math.max(needX, needZ)));
    }

    const lerp = 1 - Math.exp(-7 * dt);
    this.target.lerp(this.desiredTarget, lerp);
    this.dist += (this.desiredDist - this.dist) * lerp;

    let sx = 0;
    let sz = 0;
    if (this.shake > 0.005) {
      sx = (Math.random() * 2 - 1) * this.shake * 0.55;
      sz = (Math.random() * 2 - 1) * this.shake * 0.55;
      this.shake *= Math.exp(-12 * dt);
    } else {
      this.shake = 0;
    }

    this.applyTransform(sx, sz);
  }

  private applyTransform(sx: number, sz: number): void {
    const y = this.dist * this.pitchSin;
    const z = this.dist * this.pitchCos;
    this.cam.position.set(this.target.x + sx, y, this.target.z + z + sz);
    this.cam.lookAt(this.target.x + sx * 0.3, 0, this.target.z + sz * 0.3);
  }

  /** Raycast mouse position onto the gameplay aim plane (y = 0.7) within a viewport rect. */
  screenToWorld(
    clientX: number,
    clientY: number,
    rect: { left: number; top: number; width: number; height: number },
  ): { x: number; y: number } | null {
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.ndc, this.cam);
    if (!this.raycaster.ray.intersectPlane(this.plane, this.hit)) return null;
    return { x: this.hit.x, y: this.hit.z };
  }
}
