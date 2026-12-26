import * as THREE from 'three';
import type { MapDef, MapTheme } from '../config/maps/types';
import { Rng } from '../sim/rng';

interface BoxSpec {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  sideColor: THREE.Color;
  topColor: THREE.Color;
}

/** Merge axis-aligned boxes into a single indexed BufferGeometry with per-vertex colors (no external addons). */
function buildMergedBoxes(boxes: BoxSpec[]): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const n = boxes.length;
  // 24 vertices, 36 indices per box
  const positions = new Float32Array(n * 24 * 3);
  const normals = new Float32Array(n * 24 * 3);
  const colors = new Float32Array(n * 24 * 3);
  const indices = new Uint32Array(n * 36);

  // 6 faces: [normal, 4 corners in [-0.5, 0.5], isTop, faceContrast]
  const faces: [number[], number[][], boolean, number][] = [
    [[0, 1, 0], [[-0.5, 0.5, -0.5], [-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5]], true, 1.0],
    [[0, 0, 1], [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]], false, 1.0],
    [[0, 0, -1], [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]], false, 0.94],
    [[1, 0, 0], [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]], false, 0.91],
    [[-1, 0, 0], [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]], false, 0.91],
    [[0, -1, 0], [[-0.5, -0.5, 0.5], [-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5]], false, 0.72],
  ];

  let vOff = 0;
  let iOff = 0;
  for (const b of boxes) {
    for (const [norm, corners, isTop, contrast] of faces) {
      const col = isTop ? b.topColor : b.sideColor;
      const baseV = vOff;
      for (const c of corners) {
        const p = vOff * 3;
        positions[p] = b.x + c[0] * b.w;
        positions[p + 1] = b.y + c[1] * b.h;
        positions[p + 2] = b.z + c[2] * b.d;
        normals[p] = norm[0];
        normals[p + 1] = norm[1];
        normals[p + 2] = norm[2];
        // Subtle vertical ambient occlusion on side faces for grounded depth
        const ao = isTop ? 1.0 : c[1] < 0 ? 0.78 : 1.0;
        const mul = ao * contrast;
        colors[p] = col.r * mul;
        colors[p + 1] = col.g * mul;
        colors[p + 2] = col.b * mul;
        vOff++;
      }
      indices[iOff++] = baseV;
      indices[iOff++] = baseV + 1;
      indices[iOff++] = baseV + 2;
      indices[iOff++] = baseV;
      indices[iOff++] = baseV + 2;
      indices[iOff++] = baseV + 3;
    }
  }

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  return geo;
}

function hexCss(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

function buildFloorTexture(theme: MapTheme, w: number, h: number): THREE.CanvasTexture {
  const tilePx = 64;
  const cellsPerRepeat = 4;
  const size = tilePx * cellsPerRepeat;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const rng = new Rng(0x7001_beef ^ theme.floor);
    for (let y = 0; y < cellsPerRepeat; y++) {
      for (let x = 0; x < cellsPerRepeat; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? hexCss(theme.floor) : hexCss(theme.floorAlt);
        ctx.fillRect(x * tilePx, y * tilePx, tilePx, tilePx);
        ctx.strokeStyle = 'rgba(0,0,0,0.16)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x * tilePx + 1, y * tilePx + 1, tilePx - 2, tilePx - 2);
      }
    }
    // Procedural grime & floor scuff marks
    ctx.fillStyle = hexCss(theme.grime);
    for (let i = 0; i < 160; i++) {
      ctx.globalAlpha = rng.range(0.06, 0.22);
      const rx = rng.range(0, size);
      const ry = rng.range(0, size);
      const rw = rng.range(3, 18);
      const rh = rng.range(3, 18);
      ctx.fillRect(rx, ry, rw, rh);
    }
    ctx.globalAlpha = 1;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(w / cellsPerRepeat, h / cellsPerRepeat);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface MapMeshHandle {
  group: THREE.Group;
  setShadows(enabled: boolean): void;
  dispose(): void;
}

export function buildMapMesh(map: MapDef, shadows: boolean): MapMeshHandle {
  const [w, h] = map.size;
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];

  // Procedural tiled floor
  const floorTex = buildFloorTexture(map.theme, w, h);
  disposables.push(floorTex);
  const floorGeo = new THREE.PlaneGeometry(w, h);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMat = new THREE.MeshLambertMaterial({ map: floorTex });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.set(w / 2, 0, h / 2);
  floor.receiveShadow = shadows;
  group.add(floor);
  disposables.push(floorGeo, floorMat);

  // Merge all walls and crates
  const wallSide = new THREE.Color(map.theme.wall);
  const wallTop = new THREE.Color(map.theme.wallTop);
  const wallTrim = new THREE.Color(map.theme.wall).multiplyScalar(0.72);
  const wallCapTop = new THREE.Color(map.theme.wallTop).offsetHSL(0, 0, 0.06);
  const crateSide = new THREE.Color(map.theme.crate);
  const crateTop = new THREE.Color(map.theme.crate).offsetHSL(0, 0, 0.08);
  const crateFrame = new THREE.Color(map.theme.crate).multiplyScalar(0.68);
  const crateFrameTop = new THREE.Color(map.theme.crate).multiplyScalar(0.8);
  const spawnMarkerColor = new THREE.Color(0x8a2c24);
  const padColor = new THREE.Color(0x0ea5e9);

  const wallBoxes: BoxSpec[] = [];
  const crateBoxes: BoxSpec[] = [];
  const markerBoxes: BoxSpec[] = [];

  for (let y = 0; y < h; y++) {
    const row = map.tiles[y];
    for (let x = 0; x < w; x++) {
      const ch = row[x];
      if (ch === '#') {
        const cx = x + 0.5;
        const cz = y + 0.5;
        const openL = x === 0 || row[x - 1] !== '#';
        const openR = x === w - 1 || row[x + 1] !== '#';
        const openU = y === 0 || map.tiles[y - 1][x] !== '#';
        const openD = y === h - 1 || map.tiles[y + 1][x] !== '#';
        const addTrim = (yPos: number, height: number, ext: number, side: THREE.Color, top: THREE.Color) => {
          const x0 = x - (openL ? ext : 0);
          const x1 = x + 1 + (openR ? ext : 0);
          const z0 = y - (openU ? ext : 0);
          const z1 = y + 1 + (openD ? ext : 0);
          wallBoxes.push({ x: (x0 + x1) * 0.5, y: yPos, z: (z0 + z1) * 0.5, w: x1 - x0, h: height, d: z1 - z0, sideColor: side, topColor: top });
        };
        // Seamless baseboard plinth + wall body + overhanging architectural coping cap
        addTrim(0.07, 0.14, 0.025, wallTrim, wallTrim);
        wallBoxes.push({ x: cx, y: 0.93, z: cz, w: 1.0, h: 1.62, d: 1.0, sideColor: wallSide, topColor: wallTop });
        addTrim(1.79, 0.12, 0.03, wallTop, wallCapTop);
      } else if (ch === 'c') {
        const cx = x + 0.5;
        const cz = y + 0.5;
        // Framed cargo crate: recessed inner box + top/bottom wooden frame bands + top center slat
        crateBoxes.push({ x: cx, y: 0.38, z: cz, w: 0.84, h: 0.72, d: 0.84, sideColor: crateSide, topColor: crateTop });
        crateBoxes.push({ x: cx, y: 0.72, z: cz, w: 0.92, h: 0.11, d: 0.92, sideColor: crateFrame, topColor: crateFrameTop });
        crateBoxes.push({ x: cx, y: 0.06, z: cz, w: 0.92, h: 0.12, d: 0.92, sideColor: crateFrame, topColor: crateFrameTop });
        crateBoxes.push({ x: cx, y: 0.785, z: cz, w: 0.76, h: 0.04, d: 0.22, sideColor: crateFrame, topColor: crateTop });
      } else if (ch === 'S') {
        markerBoxes.push({ x: x + 0.5, y: 0.01, z: y + 0.5, w: 0.76, h: 0.02, d: 0.76, sideColor: spawnMarkerColor, topColor: spawnMarkerColor });
      } else if (ch === 'W') {
        markerBoxes.push({ x: x + 0.5, y: 0.012, z: y + 0.5, w: 0.72, h: 0.024, d: 0.72, sideColor: padColor, topColor: padColor });
      }
    }
  }

  const meshes: THREE.Mesh[] = [floor];
  const makeMerged = (boxes: BoxSpec[], castShadow: boolean, receiveShadow: boolean) => {
    if (boxes.length === 0) return;
    const geo = buildMergedBoxes(boxes);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = castShadow && shadows;
    mesh.receiveShadow = receiveShadow && shadows;
    group.add(mesh);
    meshes.push(mesh);
    disposables.push(geo, mat);
  };

  makeMerged(wallBoxes, true, true);
  makeMerged(crateBoxes, true, true);
  makeMerged(markerBoxes, false, false);

  return {
    group,
    setShadows(enabled: boolean) {
      floor.receiveShadow = enabled;
      for (let i = 1; i < meshes.length; i++) {
        meshes[i].castShadow = enabled && i <= 2;
        meshes[i].receiveShadow = enabled && i <= 2;
      }
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
