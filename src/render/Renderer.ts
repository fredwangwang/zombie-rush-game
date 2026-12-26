import * as THREE from 'three';
import { appearanceHexColor } from '../config/appearance';
import type { MapDef } from '../config/maps/types';
import { WEAPON_ORDER, type SimEvent, type ViewState } from '../sim/types';
import type { QualityLevel } from '../storage';
import { GameCamera, type ShakeTarget } from './camera';
import { EffectsManager } from './effects';
import { buildMapMesh, type MapMeshHandle } from './mapMesh';
import {
  ZombieBatchRenderer,
  createPlayerRig,
  updatePlayerRig,
  type PlayerRig,
} from './models/boxPerson';
import {
  createHazardMesh,
  createPickupMesh,
  createPlaceableMesh,
  createProjectileMesh,
  updateHazardMesh,
  updatePickupMesh,
  updatePlaceableMesh,
  updateProjectileMesh,
} from './models/props';

export interface ViewportRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Compute CSS-coordinate (top-left origin) split-screen viewports for 1..4 local players.
 * 1P: full screen; 2P: left/right; 3P: 2 top + 1 wide bottom; 4P: 2x2 quadrants.
 */
export function computeViewports(count: number, w: number, h: number): ViewportRect[] {
  const n = Math.max(1, Math.min(4, count));
  if (n === 1) return [{ x: 0, y: 0, w, h }];
  const w2 = Math.floor(w / 2);
  if (n === 2) {
    return [
      { x: 0, y: 0, w: w2, h },
      { x: w2, y: 0, w: w - w2, h },
    ];
  }
  const h2 = Math.floor(h / 2);
  if (n === 3) {
    return [
      { x: 0, y: 0, w: w2, h: h2 },
      { x: w2, y: 0, w: w - w2, h: h2 },
      { x: 0, y: h2, w, h: h - h2 },
    ];
  }
  return [
    { x: 0, y: 0, w: w2, h: h2 },
    { x: w2, y: 0, w: w - w2, h: h2 },
    { x: 0, y: h2, w: w2, h: h - h2 },
    { x: w2, y: h2, w: w - w2, h: h - h2 },
  ];
}

export class GameRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly gl: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: GameCamera;
  readonly effects: EffectsManager;
  private readonly splitCameras: GameCamera[];
  private readonly shakeSink: ShakeTarget;
  private activeLocalIds: number[] = [];
  private readonly zombies: ZombieBatchRenderer;
  private readonly hemi: THREE.HemisphereLight;
  private readonly sun: THREE.DirectionalLight;
  private readonly worldLabels: HTMLElement | null;
  private mapHandle: MapMeshHandle | null = null;
  private playerRigs = new Map<number, PlayerRig>();
  private placeableMeshes = new Map<number, THREE.Group>();
  private pickupMeshes = new Map<number, THREE.Group>();
  private projectileMeshes = new Map<number, THREE.Group>();
  private hazardMeshes = new Map<number, THREE.Mesh>();
  private flamerTimers = new Map<number, number>();
  private shooterCache = new Map<number, { x: number; y: number; flamerLevel: number }>();
  private labelEls = new Map<string, HTMLDivElement>();
  private quality: QualityLevel = 'high';
  private time = 0;
  private projVec = new THREE.Vector3();
  private warmupGroup = new THREE.Group();
  private warmupGeo = new THREE.BoxGeometry(0.01, 0.01, 0.01);
  private warmupLambertMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  private warmupBasicMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  private warmupLambertMesh: THREE.Mesh;

  constructor(canvas: HTMLCanvasElement, quality: QualityLevel, worldLabels: HTMLElement | null = null) {
    this.canvas = canvas;
    this.worldLabels = worldLabels;
    this.quality = quality;

    this.gl = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance' });
    this.gl.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x16181d);

    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    this.camera = new GameCamera(aspect);
    this.splitCameras = [
      this.camera,
      new GameCamera(aspect),
      new GameCamera(aspect),
      new GameCamera(aspect),
    ];
    this.shakeSink = {
      addShake: (amount: number) => {
        const active = Math.max(1, Math.min(4, this.activeLocalIds.length));
        for (let i = 0; i < active; i++) this.splitCameras[i].addShake(amount);
      },
    };

    this.hemi = new THREE.HemisphereLight(0xdde6ff, 0x3b352c, 0.85);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfff4e0, 1.35);
    this.sun.position.set(16, 28, 12);
    this.sun.shadow.camera.near = 2;
    this.sun.shadow.camera.far = 75;
    const d = 24;
    this.sun.shadow.camera.left = -d;
    this.sun.shadow.camera.right = d;
    this.sun.shadow.camera.top = d;
    this.sun.shadow.camera.bottom = -d;
    this.sun.shadow.bias = -0.0008;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    this.zombies = new ZombieBatchRenderer(quality !== 'low');
    this.scene.add(this.zombies.group);

    this.effects = new EffectsManager();
    this.scene.add(this.effects.group);

    this.warmupLambertMesh = new THREE.Mesh(this.warmupGeo, this.warmupLambertMat);
    const warmupBasicMesh = new THREE.Mesh(this.warmupGeo, this.warmupBasicMat);
    this.warmupGroup.add(this.warmupLambertMesh, warmupBasicMesh, this.effects.warmupGroup);

    this.setQuality(quality);
    this.resize();
  }

  setQuality(q: QualityLevel): void {
    this.quality = q;
    const shadows = q !== 'low';
    this.gl.shadowMap.enabled = shadows;
    this.gl.shadowMap.type = q === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    const maxDpr = q === 'low' ? 1 : q === 'medium' ? 1.5 : 2;
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));

    this.sun.castShadow = shadows;
    const mapSize = q === 'high' ? 2048 : 1024;
    if (this.sun.shadow.mapSize.width !== mapSize) {
      this.sun.shadow.mapSize.set(mapSize, mapSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.zombies.setShadows(shadows);
    this.mapHandle?.setShadows(shadows);
    this.effects.setQuality(q);
    if (this.mapHandle) this.precompile();
  }

  private precompile(): void {
    const shadows = this.quality !== 'low';
    this.warmupLambertMesh.castShadow = shadows;
    this.warmupLambertMesh.receiveShadow = shadows;
    this.scene.add(this.warmupGroup);
    this.gl.compile(this.scene, this.camera.cam);
    this.scene.remove(this.warmupGroup);
  }

  resize(): void {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.gl.setSize(w, h, false);
    this.camera.resize(w / h);
  }

  loadMap(map: MapDef): void {
    if (this.mapHandle) {
      this.scene.remove(this.mapHandle.group);
      this.mapHandle.dispose();
    }
    this.clearDynamicEntities();
    this.effects.clear();

    this.mapHandle = buildMapMesh(map, this.quality !== 'low');
    this.scene.add(this.mapHandle.group);
    this.scene.background = new THREE.Color(map.theme.fog);
    this.scene.fog = new THREE.Fog(map.theme.fog, 32, 72);
    this.hemi.color.setHex(map.theme.ambient);
    this.sun.color.setHex(map.theme.sun);
    for (const cam of this.splitCameras) cam.setMapBounds(map.size[0], map.size[1]);
    this.precompile();
  }

  clearDynamicEntities(): void {
    for (const r of this.playerRigs.values()) this.scene.remove(r.group);
    this.playerRigs.clear();
    for (const m of this.placeableMeshes.values()) this.scene.remove(m);
    this.placeableMeshes.clear();
    for (const m of this.pickupMeshes.values()) this.scene.remove(m);
    this.pickupMeshes.clear();
    for (const m of this.projectileMeshes.values()) this.scene.remove(m);
    this.projectileMeshes.clear();
    for (const m of this.hazardMeshes.values()) this.scene.remove(m);
    this.hazardMeshes.clear();
    for (const el of this.labelEls.values()) el.remove();
    this.labelEls.clear();
    this.flamerTimers.clear();
    this.shooterCache.clear();
  }

  consumeEvents(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.t === 'flame') {
        this.flamerTimers.set(e.pid, 0.16);
      }
    }
    this.effects.consume(events, this.shakeSink, (pid) => {
      const rig = this.playerRigs.get(pid);
      const cached = this.shooterCache.get(pid);
      return {
        flamerBlend: rig?.flamerBlend ?? 0,
        flamerLevel: cached?.flamerLevel ?? 1,
        x: cached?.x,
        y: cached?.y,
      };
    });
  }

  /** Raycast mouse screen position onto the aim plane using the viewport & camera of `playerId`. */
  screenToWorldForPlayer(playerId: number, clientX: number, clientY: number): { x: number; y: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    const count = Math.max(1, Math.min(4, this.activeLocalIds.length));
    const idx = Math.max(0, this.activeLocalIds.indexOf(playerId));
    const vpIdx = idx < count ? idx : 0;
    const vps = computeViewports(count, rect.width, rect.height);
    const vp = vps[vpIdx];
    return this.splitCameras[vpIdx].screenToWorld(clientX, clientY, {
      left: rect.left + vp.x,
      top: rect.top + vp.y,
      width: vp.w,
      height: vp.h,
    });
  }

  renderMenuBackground(dt: number): void {
    this.time += dt;
    this.activeLocalIds = [];
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.gl.setScissorTest(false);
    this.gl.setViewport(0, 0, w, h);
    this.camera.resize(w / h);
    this.camera.updateOrbit(this.time);
    this.syncSunToCamera(this.camera);
    this.gl.render(this.scene, this.camera.cam);
  }

  render(state: ViewState, alpha: number, localIds: readonly number[], dt: number): void {
    this.time += dt;
    this.effects.update(dt);
    this.activeLocalIds = localIds.slice(0, 4);

    // Decay per-player flamethrower active timers
    for (const [pid, rem] of this.flamerTimers) {
      if (rem <= dt) this.flamerTimers.delete(pid);
      else this.flamerTimers.set(pid, rem - dt);
    }

    // Players (keep dead rigs visible while their death animation plays)
    const flamerIdx = WEAPON_ORDER.indexOf('flamer');
    const seenPlayers = new Set<number>();
    for (const p of state.players) {
      seenPlayers.add(p.id);
      this.shooterCache.set(p.id, { x: p.x, y: p.y, flamerLevel: p.levels[flamerIdx] ?? 1 });
      let rig = this.playerRigs.get(p.id);
      if (!rig) {
        rig = createPlayerRig(p.slot, p.appearance);
        this.scene.add(rig.group);
        this.playerRigs.set(p.id, rig);
      }
      const flameHeld = (this.flamerTimers.get(p.id) ?? 0) > 0;
      updatePlayerRig(rig, p, alpha, this.time, dt, flameHeld);
    }
    for (const [id, rig] of this.playerRigs) {
      if (!seenPlayers.has(id)) {
        this.scene.remove(rig.group);
        this.playerRigs.delete(id);
      }
    }

    // Zombies (InstancedMesh)
    this.zombies.update(state.zombies, alpha, this.time);

    // Placeables
    const seenPl = new Set<number>();
    for (const pl of state.placeables) {
      if (pl.hp <= 0) continue;
      seenPl.add(pl.id);
      let mesh = this.placeableMeshes.get(pl.id);
      if (!mesh) {
        mesh = createPlaceableMesh(pl, this.quality !== 'low');
        this.scene.add(mesh);
        this.placeableMeshes.set(pl.id, mesh);
      }
      updatePlaceableMesh(mesh, pl, this.time);
    }
    for (const [id, mesh] of this.placeableMeshes) {
      if (!seenPl.has(id)) {
        this.scene.remove(mesh);
        this.placeableMeshes.delete(id);
      }
    }

    // Pickups
    const seenPk = new Set<number>();
    for (const pk of state.pickups) {
      if (pk.life === 0) continue;
      seenPk.add(pk.id);
      let mesh = this.pickupMeshes.get(pk.id);
      if (!mesh) {
        mesh = createPickupMesh(pk);
        this.scene.add(mesh);
        this.pickupMeshes.set(pk.id, mesh);
      }
      updatePickupMesh(mesh, pk, this.time);
    }
    for (const [id, mesh] of this.pickupMeshes) {
      if (!seenPk.has(id)) {
        this.scene.remove(mesh);
        this.pickupMeshes.delete(id);
      }
    }

    // Projectiles
    const seenPr = new Set<number>();
    for (const pr of state.projectiles) {
      if (pr.life <= 0) continue;
      seenPr.add(pr.id);
      let mesh = this.projectileMeshes.get(pr.id);
      if (!mesh) {
        mesh = createProjectileMesh(pr);
        this.scene.add(mesh);
        this.projectileMeshes.set(pr.id, mesh);
      }
      updateProjectileMesh(mesh, pr, alpha, this.time);
    }
    for (const [id, mesh] of this.projectileMeshes) {
      if (!seenPr.has(id)) {
        this.scene.remove(mesh);
        this.projectileMeshes.delete(id);
      }
    }

    // Hazards
    const seenHz = new Set<number>();
    for (const h of state.hazards) {
      if (h.life <= 0) continue;
      seenHz.add(h.id);
      let mesh = this.hazardMeshes.get(h.id);
      if (!mesh) {
        mesh = createHazardMesh(h);
        this.scene.add(mesh);
        this.hazardMeshes.set(h.id, mesh);
      }
      updateHazardMesh(mesh, h);
    }
    for (const [id, mesh] of this.hazardMeshes) {
      if (!seenHz.has(id)) {
        this.scene.remove(mesh);
        this.hazardMeshes.delete(id);
      }
    }

    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    const splitCount = Math.max(1, Math.min(4, this.activeLocalIds.length));
    const vps = computeViewports(splitCount, w, h);

    if (splitCount === 1) {
      this.gl.setScissorTest(false);
      this.gl.setViewport(0, 0, w, h);
      this.camera.resize(w / h);
      this.camera.update(state.players, this.activeLocalIds, alpha, dt);
      this.syncSunToCamera(this.camera);
      this.gl.render(this.scene, this.camera.cam);
    } else {
      this.gl.setScissorTest(true);
      for (let i = 0; i < splitCount; i++) {
        const vp = vps[i];
        const cam = this.splitCameras[i];
        cam.resize(vp.w / Math.max(1, vp.h));
        cam.update(state.players, [this.activeLocalIds[i]], alpha, dt);
        this.syncSunToCamera(cam);
        const glY = h - vp.y - vp.h;
        this.gl.setViewport(vp.x, glY, vp.w, vp.h);
        this.gl.setScissor(vp.x, glY, vp.w, vp.h);
        this.gl.render(this.scene, cam.cam);
      }
      this.gl.setScissorTest(false);
    }

    this.updateWorldLabels(state, alpha, vps);
  }

  private syncSunToCamera(cam: GameCamera): void {
    const t = cam.target;
    this.sun.target.position.set(t.x, 0, t.z);
    this.sun.position.set(t.x + 14, 28, t.z + 10);
  }

  private updateWorldLabels(state: ViewState, alpha: number, vps: readonly ViewportRect[]): void {
    if (!this.worldLabels) return;
    const showNames = state.players.length > 1;
    const active = new Set<string>();

    for (let vpIdx = 0; vpIdx < vps.length; vpIdx++) {
      const vp = vps[vpIdx];
      const cam = this.splitCameras[vpIdx].cam;
      for (const p of state.players) {
        if (!p.alive || (!showNames && !p.downed)) continue;
        this.projVec.set(
          p.prevX + (p.x - p.prevX) * alpha,
          p.downed ? 0.9 : 1.55,
          p.prevY + (p.y - p.prevY) * alpha,
        ).project(cam);
        if (this.projVec.z > 1 || this.projVec.x < -0.98 || this.projVec.x > 0.98 || this.projVec.y < -0.98 || this.projVec.y > 0.98) {
          continue;
        }
        const key = `${vpIdx}:${p.id}`;
        active.add(key);
        let el = this.labelEls.get(key);
        if (!el) {
          el = document.createElement('div');
          el.className = 'world-tag';
          this.worldLabels.appendChild(el);
          this.labelEls.set(key, el);
        }
        const sx = vp.x + (this.projVec.x * 0.5 + 0.5) * vp.w;
        const sy = vp.y + (-this.projVec.y * 0.5 + 0.5) * vp.h;
        el.style.display = 'block';
        el.style.transform = `translate(${sx.toFixed(0)}px, ${sy.toFixed(0)}px) translate(-50%, -100%)`;
        el.style.borderColor = appearanceHexColor(p.appearance, p.slot);
        if (p.downed) {
          el.classList.add('downed');
          const pct = Math.round(p.reviveProgress * 100);
          el.textContent = pct > 0 ? `+ ${pct}%` : `SOS ${Math.ceil(p.downTimer)}s`;
        } else {
          el.classList.remove('downed');
          el.textContent = p.name;
        }
      }
    }

    for (const [key, el] of this.labelEls) {
      if (!active.has(key)) {
        el.remove();
        this.labelEls.delete(key);
      }
    }
  }

  getDrawCalls(): number {
    return this.gl.info.render.calls;
  }

  dispose(): void {
    this.clearDynamicEntities();
    this.effects.dispose();
    this.warmupGeo.dispose();
    this.warmupLambertMat.dispose();
    this.warmupBasicMat.dispose();
    this.mapHandle?.dispose();
    this.gl.dispose();
  }
}
