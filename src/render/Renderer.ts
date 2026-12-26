import * as THREE from 'three';
import type { MapDef } from '../config/maps/types';
import type { SimEvent, ViewState } from '../sim/types';
import type { QualityLevel } from '../storage';
import { GameCamera } from './camera';
import { EffectsManager } from './effects';
import { buildMapMesh, type MapMeshHandle } from './mapMesh';
import {
  PLAYER_HEX,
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

export class GameRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly gl: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: GameCamera;
  readonly effects: EffectsManager;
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
  private labelEls = new Map<number, HTMLDivElement>();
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

    this.camera = new GameCamera(window.innerWidth / Math.max(1, window.innerHeight));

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
    this.camera.setMapBounds(map.size[0], map.size[1]);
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
  }

  consumeEvents(events: readonly SimEvent[]): void {
    this.effects.consume(events, this.camera);
  }

  renderMenuBackground(dt: number): void {
    this.time += dt;
    this.camera.updateOrbit(this.time);
    this.syncSunToCamera();
    this.gl.render(this.scene, this.camera.cam);
  }

  render(state: ViewState, alpha: number, localIds: readonly number[], dt: number): void {
    this.time += dt;
    this.camera.update(state.players, localIds, alpha, dt);
    this.syncSunToCamera();
    this.effects.update(dt);

    // Players
    const seenPlayers = new Set<number>();
    for (const p of state.players) {
      seenPlayers.add(p.id);
      let rig = this.playerRigs.get(p.id);
      if (!rig) {
        rig = createPlayerRig(p.slot);
        this.scene.add(rig.group);
        this.playerRigs.set(p.id, rig);
      }
      updatePlayerRig(rig, p, alpha, this.time);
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

    this.gl.render(this.scene, this.camera.cam);
    this.updateWorldLabels(state, alpha);
  }

  private syncSunToCamera(): void {
    const t = this.camera.target;
    this.sun.target.position.set(t.x, 0, t.z);
    this.sun.position.set(t.x + 14, 28, t.z + 10);
  }

  private updateWorldLabels(state: ViewState, alpha: number): void {
    if (!this.worldLabels) return;
    const showNames = state.players.length > 1;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const active = new Set<number>();

    for (const p of state.players) {
      if (!p.alive || (!showNames && !p.downed)) continue;
      active.add(p.id);
      let el = this.labelEls.get(p.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'world-tag';
        this.worldLabels.appendChild(el);
        this.labelEls.set(p.id, el);
      }
      const ix = p.prevX + (p.x - p.prevX) * alpha;
      const iy = p.prevY + (p.y - p.prevY) * alpha;
      this.projVec.set(ix, p.downed ? 0.9 : 1.55, iy).project(this.camera.cam);
      if (this.projVec.z > 1) {
        el.style.display = 'none';
        continue;
      }
      const sx = (this.projVec.x * 0.5 + 0.5) * w;
      const sy = (-this.projVec.y * 0.5 + 0.5) * h;
      el.style.display = 'block';
      el.style.transform = `translate(${sx.toFixed(0)}px, ${sy.toFixed(0)}px) translate(-50%, -100%)`;
      el.style.borderColor = PLAYER_HEX[p.slot % PLAYER_HEX.length];
      if (p.downed) {
        el.classList.add('downed');
        const pct = Math.round(p.reviveProgress * 100);
        el.textContent = pct > 0 ? `+ ${pct}%` : `SOS ${Math.ceil(p.downTimer)}s`;
      } else {
        el.classList.remove('downed');
        el.textContent = p.name;
      }
    }

    for (const [id, el] of this.labelEls) {
      if (!active.has(id)) {
        el.remove();
        this.labelEls.delete(id);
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
