import * as THREE from 'three';
import type { WeaponId } from '../../sim/types';

export interface WeaponMuzzleMeta {
  /** Forward X offset from armR origin to exact barrel/nozzle tip. */
  muzzleX: number;
  /** Vertical Y offset from armR origin to exact barrel/nozzle bore center. */
  muzzleY: number;
  /** Whether armR is elevated to shoulder height. */
  shoulderMounted?: boolean;
}

export interface WeaponRigEntry extends WeaponMuzzleMeta {
  group: THREE.Group;
  twoHanded: boolean;
  carryCentered?: boolean;
}

/** Exact barrel/nozzle tip coordinates inside `armR` local space (+X fwd, +Y up, +Z right). */
export const WEAPON_MUZZLES: Record<WeaponId, WeaponMuzzleMeta> = {
  pistol: { muzzleX: 0.56, muzzleY: 0.065 },
  uzi: { muzzleX: 0.69, muzzleY: 0.055 },
  shotgun: { muzzleX: 1.0, muzzleY: 0.078 },
  grenade: { muzzleX: 0.48, muzzleY: 0.02 },
  barricade: { muzzleX: 0.5, muzzleY: 0 },
  barrel: { muzzleX: 0.5, muzzleY: 0 },
  flamer: { muzzleX: 0.85, muzzleY: 0.055 },
  mine: { muzzleX: 0.5, muzzleY: 0 },
  rocket: { muzzleX: 1.06, muzzleY: 0.085, shoulderMounted: true },
  railgun: { muzzleX: 1.06, muzzleY: 0.06 },
};

/**
 * Convert player center `(px, py)` and aim angle `a` into the exact 3D world position
 * `(x, y, z)` of the weapon muzzle tip, matching `boxPerson.ts` armR offsets.
 */
export function weaponMuzzleWorldPos(
  px: number,
  py: number,
  a: number,
  w: WeaponId,
  flamerBlend = 0,
): { x: number; y: number; z: number } {
  const m = WEAPON_MUZZLES[w];
  const armX = w === 'flamer' ? 0.06 - flamerBlend * 0.055 : 0.06;
  const armY = m.shoulderMounted ? 0.86 : 0.78;
  const armZ = 0.25;
  const lx = armX + m.muzzleX;
  const ly = armY + m.muzzleY;
  const lz = armZ;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  return {
    x: px + lx * ca - lz * sa,
    y: ly,
    z: py + lx * sa + lz * ca,
  };
}

// Shared geometries & materials for zero-allocation weapon switching across players
const boxCache = new Map<string, THREE.BoxGeometry>();
const cylCache = new Map<string, THREE.CylinderGeometry>();
const coneCache = new Map<string, THREE.ConeGeometry>();
const matCache = new Map<string, THREE.Material>();

function box(w: number, h: number, d: number): THREE.BoxGeometry {
  const k = `${w},${h},${d}`;
  let g = boxCache.get(k);
  if (!g) {
    g = new THREE.BoxGeometry(w, h, d);
    boxCache.set(k, g);
  }
  return g;
}

function cyl(rt: number, rb: number, h: number, seg = 10): THREE.CylinderGeometry {
  const k = `${rt},${rb},${h},${seg}`;
  let g = cylCache.get(k);
  if (!g) {
    g = new THREE.CylinderGeometry(rt, rb, h, seg);
    cylCache.set(k, g);
  }
  return g;
}

function cone(r: number, h: number, seg = 10): THREE.ConeGeometry {
  const k = `${r},${h},${seg}`;
  let g = coneCache.get(k);
  if (!g) {
    g = new THREE.ConeGeometry(r, h, seg);
    coneCache.set(k, g);
  }
  return g;
}

function lamb(hex: number): THREE.MeshLambertMaterial {
  const k = `l:${hex}`;
  let m = matCache.get(k) as THREE.MeshLambertMaterial | undefined;
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color: hex });
    matCache.set(k, m);
  }
  return m;
}

function basic(hex: number, opacity = 1): THREE.MeshBasicMaterial {
  const k = `b:${hex}:${opacity}`;
  let m = matCache.get(k) as THREE.MeshBasicMaterial | undefined;
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: hex, transparent: opacity < 1, opacity });
    matCache.set(k, m);
  }
  return m;
}

function part(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  return m;
}

/**
 * Local coordinate space inside `armR`:
 * +X = forward along barrel/aim
 * +Y = up
 * +Z = player's right
 * Right hand sits around (0.30, 0, 0).
 */
export function createWeaponArsenal(): Record<WeaponId, WeaponRigEntry> {
  // 1. PISTOL: sleek dark grip + bright brushed-steel slide + iron sights
  const pistol = new THREE.Group();
  pistol.add(
    part(box(0.08, 0.14, 0.065), lamb(0x1e222a), 0.3, -0.055, 0, 0, 0, -0.18), // angled grip
    part(box(0.24, 0.05, 0.07), lamb(0x272d38), 0.37, 0.02, 0), // lower frame
    part(box(0.06, 0.04, 0.03), lamb(0x272d38), 0.36, -0.02, 0), // trigger guard
    part(box(0.27, 0.068, 0.082), lamb(0xa8b5c4), 0.38, 0.068, 0), // bright steel slide
    part(box(0.07, 0.045, 0.045), lamb(0x111827), 0.525, 0.065, 0), // barrel bore tip
    part(box(0.03, 0.025, 0.055), lamb(0x1f2937), 0.27, 0.11, 0), // rear sight
    part(box(0.025, 0.025, 0.025), lamb(0xfef08a), 0.5, 0.11, 0), // front night sight dot
  );

  // 2. UZI: compact matte-black SMG + protruding mag + thick suppressor + folded wire stock
  const uzi = new THREE.Group();
  uzi.add(
    part(box(0.16, 0.035, 0.035), lamb(0x3f3f46), 0.17, 0.04, 0), // folded stock top bar
    part(box(0.04, 0.08, 0.035), lamb(0x3f3f46), 0.1, 0.015, 0), // stock buttplate
    part(box(0.26, 0.115, 0.1), lamb(0x23272e), 0.35, 0.05, 0), // boxy receiver
    part(box(0.18, 0.032, 0.06), lamb(0x4b5563), 0.35, 0.12, 0), // top rail/charging slot
    part(box(0.04, 0.04, 0.04), lamb(0xd1d5db), 0.31, 0.145, 0), // charging knob
    part(box(0.068, 0.19, 0.06), lamb(0x111318), 0.31, -0.09, 0), // pistol grip / mag well
    part(box(0.065, 0.22, 0.052), lamb(0x18181b), 0.43, -0.07, 0, 0, 0, 0.1), // extended forward mag
    part(cyl(0.038, 0.038, 0.2, 10), lamb(0x4b5563), 0.57, 0.055, 0, 0, 0, Math.PI / 2), // thick suppressor
    part(cyl(0.028, 0.028, 0.04, 8), lamb(0x111827), 0.67, 0.055, 0, 0, 0, Math.PI / 2), // muzzle ring
    part(box(0.08, 0.02, 0.085), lamb(0xd97706), 0.39, 0.075, -0.052), // brass ejection port accent
  );

  // 3. SHOTGUN: warm walnut stock + gunmetal receiver + twin barrel/mag tube + walnut pump
  const shotgun = new THREE.Group();
  shotgun.add(
    part(box(0.28, 0.11, 0.085), lamb(0x8a5226), 0.08, -0.015, 0, 0, 0, 0.18), // wood buttstock
    part(box(0.04, 0.13, 0.09), lamb(0x27272a), -0.06, -0.04, 0, 0, 0, 0.18), // buttpad
    part(box(0.11, 0.1, 0.075), lamb(0x7c4820), 0.22, -0.03, 0, 0, 0, -0.22), // wood grip neck
    part(box(0.26, 0.105, 0.105), lamb(0x334155), 0.37, 0.05, 0), // gunmetal receiver
    part(box(0.11, 0.055, 0.02), lamb(0xcbd5e1), 0.38, 0.065, 0.056), // silver bolt/ejection port
    part(cyl(0.033, 0.035, 0.56, 10), lamb(0x64748b), 0.72, 0.078, 0, 0, 0, Math.PI / 2), // long upper barrel
    part(cyl(0.026, 0.026, 0.44, 8), lamb(0x334155), 0.65, 0.018, 0, 0, 0, Math.PI / 2), // lower mag tube
    part(cyl(0.048, 0.048, 0.22, 10), lamb(0xa6632e), 0.64, 0.012, 0, 0, 0, Math.PI / 2), // ribbed walnut pump
    part(box(0.03, 0.035, 0.03), lamb(0xfacc15), 0.96, 0.115, 0), // brass bead front sight
  );

  // 4. GRENADE: chunky olive segmented body + metal fuse neck + silver spoon & pull ring
  const grenade = new THREE.Group();
  grenade.add(
    part(cyl(0.095, 0.095, 0.18, 10), lamb(0x4d6b3c), 0.38, 0.02, 0), // olive frag body
    part(cyl(0.104, 0.104, 0.03, 10), lamb(0x2f4324), 0.38, 0.05, 0), // upper rib
    part(cyl(0.104, 0.104, 0.03, 10), lamb(0x2f4324), 0.38, -0.02, 0), // lower rib
    part(cyl(0.048, 0.058, 0.06, 8), lamb(0x94a3b8), 0.38, 0.13, 0), // fuse neck
    part(box(0.05, 0.14, 0.03), lamb(0xcbd5e1), 0.46, 0.06, 0, 0, 0, 0.22), // safety spoon
    part(cyl(0.045, 0.045, 0.018, 10), lamb(0xe2e8f0), 0.32, 0.145, 0.045, Math.PI / 2, 0, 0), // pull ring
  );

  // 5. BARRICADE (carried miniature timber wall in front of torso)
  const barricade = new THREE.Group();
  barricade.add(
    part(box(0.11, 0.38, 0.085), lamb(0x5c3d1e), 0.42, 0.02, -0.31), // left post
    part(box(0.11, 0.38, 0.085), lamb(0x5c3d1e), 0.42, 0.02, 0.31), // right post
    part(box(0.08, 0.1, 0.68), lamb(0xb3834a), 0.44, 0.13, 0), // top plank
    part(box(0.08, 0.1, 0.68), lamb(0x966b38), 0.44, 0.01, 0), // mid plank
    part(box(0.08, 0.1, 0.68), lamb(0xa67842), 0.44, -0.11, 0), // bottom plank
    part(box(0.09, 0.32, 0.055), lamb(0x3f3f46), 0.45, 0.01, -0.16), // iron strap L
    part(box(0.09, 0.32, 0.055), lamb(0x3f3f46), 0.45, 0.01, 0.16), // iron strap R
  );

  // 6. BARREL (carried miniature red explosive drum)
  const barrel = new THREE.Group();
  barrel.add(
    part(cyl(0.2, 0.2, 0.42, 12), lamb(0xdc2626), 0.42, 0.02, -0.22), // red drum
    part(cyl(0.212, 0.212, 0.045, 12), lamb(0x3f3f46), 0.42, 0.21, -0.22), // top rim
    part(cyl(0.212, 0.212, 0.045, 12), lamb(0x3f3f46), 0.42, -0.17, -0.22), // bottom rim
    part(cyl(0.208, 0.208, 0.1, 12), lamb(0xfacc15), 0.42, 0.02, -0.22), // yellow hazard stripe
    part(cyl(0.04, 0.04, 0.05, 8), lamb(0x18181b), 0.42, 0.24, -0.16), // bung cap
  );

  // 7. FLAMER: industrial nozzle shroud + bright orange under-slung fuel tank + brass pipe + glowing pilot flame
  const flamer = new THREE.Group();
  flamer.add(
    part(box(0.32, 0.11, 0.12), lamb(0x3f3f46), 0.34, 0.04, 0), // main housing
    part(box(0.16, 0.07, 0.06), lamb(0x18181b), 0.18, 0.0, 0), // rear grip/brace
    part(cyl(0.068, 0.068, 0.26, 10), lamb(0xea580c), 0.5, -0.055, 0, 0, 0, Math.PI / 2), // under-slung orange fuel tank
    part(cyl(0.072, 0.072, 0.03, 10), lamb(0xfacc15), 0.5, -0.055, 0, 0, 0, Math.PI / 2), // tank warning ring
    part(cyl(0.048, 0.048, 0.34, 10), lamb(0x64748b), 0.63, 0.055, 0, 0, 0, Math.PI / 2), // perforated nozzle shroud
    part(cyl(0.062, 0.05, 0.08, 10), lamb(0x27272a), 0.81, 0.055, 0, 0, 0, Math.PI / 2), // wide nozzle bell
    part(box(0.24, 0.025, 0.025), lamb(0xd97706), 0.5, 0.04, 0.072), // brass fuel pipe
    part(cone(0.048, 0.13, 8), basic(0xff9a1f), 0.88, 0.055, 0, 0, 0, -Math.PI / 2), // glowing pilot flame
    part(cone(0.026, 0.08, 6), basic(0xfef08a), 0.87, 0.055, 0, 0, 0, -Math.PI / 2), // hot white-yellow core
  );

  // 8. MINE (held anti-tank mine disc)
  const mine = new THREE.Group();
  mine.add(
    part(cyl(0.22, 0.24, 0.09, 10), lamb(0x4b5563), 0.42, -0.01, -0.22), // outer casing
    part(cyl(0.13, 0.14, 0.045, 10), lamb(0x1f2937), 0.42, 0.045, -0.22), // pressure plate
    part(box(0.05, 0.05, 0.05), basic(0xff2222), 0.42, 0.08, -0.22), // blinking-look red LED
    part(box(0.045, 0.03, 0.045), lamb(0x9ca3af), 0.55, 0.04, -0.11), // lug 1
    part(box(0.045, 0.03, 0.045), lamb(0x9ca3af), 0.29, 0.04, -0.11), // lug 2
    part(box(0.045, 0.03, 0.045), lamb(0x9ca3af), 0.55, 0.04, -0.33), // lug 3
    part(box(0.045, 0.03, 0.045), lamb(0x9ca3af), 0.29, 0.04, -0.33), // lug 4
  );

  // 9. ROCKET (shoulder-mounted RPG/Bazooka with flared exhaust + protruding crimson warhead)
  const rocket = new THREE.Group();
  rocket.add(
    part(cyl(0.072, 0.072, 0.92, 12), lamb(0x4a5d3b), 0.22, 0.085, 0, 0, 0, Math.PI / 2), // main olive tube
    part(cyl(0.086, 0.086, 0.12, 12), lamb(0x27272a), 0.36, 0.085, 0, 0, 0, Math.PI / 2), // shoulder heat guard
    part(cyl(0.11, 0.072, 0.18, 12), lamb(0x3f3f46), -0.3, 0.085, 0, 0, 0, Math.PI / 2), // flared rear exhaust bell
    part(cyl(0.082, 0.074, 0.09, 12), lamb(0x1f2937), 0.68, 0.085, 0, 0, 0, Math.PI / 2), // front muzzle collar
    part(box(0.06, 0.1, 0.045), lamb(0x1f2937), 0.32, -0.02, 0), // vertical handgrip
    part(box(0.04, 0.09, 0.03), lamb(0x1f2937), 0.56, 0.17, -0.05), // front flip sight
    part(cyl(0.052, 0.085, 0.16, 10), lamb(0xdc2626), 0.78, 0.085, 0, 0, 0, -Math.PI / 2), // warhead collar
    part(cone(0.085, 0.22, 10), lamb(0xea580c), 0.92, 0.085, 0, 0, 0, -Math.PI / 2), // crimson-orange warhead cone
    part(cone(0.03, 0.06, 8), lamb(0xfacc15), 1.03, 0.085, 0, 0, 0, -Math.PI / 2), // fuse tip
  );

  // 10. RAILGUN: armored white/slate cannon + twin split magnetic rails + glowing cyan plasma core & coils
  const railgun = new THREE.Group();
  railgun.add(
    part(box(0.28, 0.16, 0.15), lamb(0x334155), 0.22, 0.055, 0), // rear power pack
    part(box(0.32, 0.13, 0.14), lamb(0xe2e8f0), 0.42, 0.06, 0), // white armored receiver
    part(box(0.18, 0.05, 0.152), lamb(0x0f172a), 0.26, 0.095, 0), // dark side vent
    part(box(0.56, 0.042, 0.052), lamb(0xf1f5f9), 0.78, 0.06, -0.068), // left magnetic rail
    part(box(0.56, 0.042, 0.052), lamb(0xf1f5f9), 0.78, 0.06, 0.068), // right magnetic rail
    part(box(0.52, 0.028, 0.062), basic(0x38bdf8), 0.76, 0.06, 0), // glowing cyan plasma core between rails
    part(box(0.045, 0.105, 0.19), lamb(0x0ea5e9), 0.62, 0.06, 0), // coil ring 1
    part(box(0.045, 0.105, 0.19), lamb(0x0ea5e9), 0.79, 0.06, 0), // coil ring 2
    part(box(0.045, 0.105, 0.19), basic(0x7dd3fc), 0.96, 0.06, 0), // glowing front coil ring 3
    part(box(0.12, 0.032, 0.08), basic(0x7dd3fc), 0.42, 0.13, 0), // top charge strip
  );

  return {
    pistol: { group: pistol, twoHanded: false, ...WEAPON_MUZZLES.pistol },
    uzi: { group: uzi, twoHanded: false, ...WEAPON_MUZZLES.uzi },
    shotgun: { group: shotgun, twoHanded: true, ...WEAPON_MUZZLES.shotgun },
    grenade: { group: grenade, twoHanded: false, ...WEAPON_MUZZLES.grenade },
    barricade: { group: barricade, twoHanded: true, ...WEAPON_MUZZLES.barricade, carryCentered: true },
    barrel: { group: barrel, twoHanded: true, ...WEAPON_MUZZLES.barrel, carryCentered: true },
    flamer: { group: flamer, twoHanded: true, ...WEAPON_MUZZLES.flamer },
    mine: { group: mine, twoHanded: true, ...WEAPON_MUZZLES.mine, carryCentered: true },
    rocket: { group: rocket, twoHanded: true, ...WEAPON_MUZZLES.rocket },
    railgun: { group: railgun, twoHanded: true, ...WEAPON_MUZZLES.railgun },
  };
}

/** Twin pressurized fuel cylinders strapped to the player's back when holding the Flamer. */
export function createFlamerBackpack(): THREE.Group {
  const pack = new THREE.Group();
  pack.add(
    part(box(0.11, 0.34, 0.28), lamb(0x27272a), -0.17, 0.67, 0), // harness plate
    part(cyl(0.082, 0.082, 0.38, 10), lamb(0xea580c), -0.25, 0.67, -0.095), // left tank
    part(cyl(0.082, 0.082, 0.38, 10), lamb(0xea580c), -0.25, 0.67, 0.095), // right tank
    part(cyl(0.088, 0.088, 0.06, 10), lamb(0xfacc15), -0.25, 0.72, -0.095), // yellow hazard band L
    part(cyl(0.088, 0.088, 0.06, 10), lamb(0xfacc15), -0.25, 0.72, 0.095), // yellow hazard band R
    part(cyl(0.036, 0.036, 0.08, 8), lamb(0xd97706), -0.25, 0.89, -0.095), // valve L
    part(cyl(0.036, 0.036, 0.08, 8), lamb(0xd97706), -0.25, 0.89, 0.095), // valve R
    part(box(0.05, 0.04, 0.24), lamb(0x52525b), -0.25, 0.88, 0), // top manifold bar
  );
  return pack;
}
