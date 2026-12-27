import * as THREE from 'three';
import type { Hazard, Pickup, Placeable, Projectile } from '../../sim/types';

// Shared procedural geometries for props, pickups, projectiles, and hazards
const sandbagGeo = new THREE.BoxGeometry(0.42, 0.2, 0.34);
const postGeo = new THREE.BoxGeometry(0.14, 1.0, 0.14);
const plankGeo = new THREE.BoxGeometry(0.92, 0.2, 0.11);
const braceGeo = new THREE.BoxGeometry(0.82, 0.08, 0.09);
const bracketGeo = new THREE.BoxGeometry(0.16, 0.14, 0.14);

const barrelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.86, 12);
const barrelRimGeo = new THREE.CylinderGeometry(0.375, 0.375, 0.06, 12);
const barrelStripeGeo = new THREE.CylinderGeometry(0.362, 0.362, 0.2, 12);
const bungGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.06, 8);
const hazardDiamondGeo = new THREE.BoxGeometry(0.16, 0.16, 0.04);

const mineGeo = new THREE.CylinderGeometry(0.3, 0.34, 0.11, 8);
const minePlateGeo = new THREE.CylinderGeometry(0.19, 0.2, 0.055, 8);
const mineClampGeo = new THREE.BoxGeometry(0.08, 0.06, 0.08);
const mineLedGeo = new THREE.BoxGeometry(0.08, 0.07, 0.08);

const ammoGeo = new THREE.BoxGeometry(0.48, 0.28, 0.36);
const ammoLidGeo = new THREE.BoxGeometry(0.52, 0.07, 0.4);
const ammoStripeGeo = new THREE.BoxGeometry(0.5, 0.08, 0.38);
const ammoHandleGeo = new THREE.BoxGeometry(0.06, 0.08, 0.16);
const medGeo = new THREE.BoxGeometry(0.46, 0.28, 0.42);
const medHandleGeo = new THREE.BoxGeometry(0.16, 0.06, 0.06);
const crossAGeo = new THREE.BoxGeometry(0.28, 0.05, 0.09);
const crossBGeo = new THREE.BoxGeometry(0.09, 0.05, 0.28);
const weaponCrateGeo = new THREE.BoxGeometry(0.56, 0.42, 0.56);
const weaponTrimGeo = new THREE.BoxGeometry(0.6, 0.08, 0.6);
const vestBodyGeo = new THREE.BoxGeometry(0.36, 0.42, 0.2);
const vestStrapGeo = new THREE.BoxGeometry(0.1, 0.14, 0.22);
const vestPlateGeo = new THREE.BoxGeometry(0.24, 0.26, 0.24);
const vestBeltGeo = new THREE.BoxGeometry(0.4, 0.08, 0.23);
const thornSpikeGeo = new THREE.ConeGeometry(0.055, 0.19, 5);
const beaconRingGeo = new THREE.RingGeometry(0.38, 0.52, 18);
beaconRingGeo.rotateX(-Math.PI / 2);

const grenadeBodyGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.22, 8);
const grenadeBandGeo = new THREE.CylinderGeometry(0.122, 0.122, 0.04, 8);
const grenadeCapGeo = new THREE.CylinderGeometry(0.05, 0.06, 0.07, 8);
const grenadeSpoonGeo = new THREE.BoxGeometry(0.04, 0.15, 0.03);

const rocketBodyGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.44, 8);
const rocketTipGeo = new THREE.ConeGeometry(0.08, 0.2, 8);
const rocketFinGeo = new THREE.BoxGeometry(0.14, 0.02, 0.2);
const rocketExhaustGeo = new THREE.ConeGeometry(0.085, 0.32, 8);

const fireballCoreGeo = new THREE.SphereGeometry(0.2, 10, 8);
const fireballArcGeo = new THREE.TorusGeometry(0.34, 0.085, 8, 14, Math.PI * 1.15);
const fireballOuterArcGeo = new THREE.TorusGeometry(0.46, 0.055, 6, 14, Math.PI * 1.0);

const acidCoreGeo = new THREE.DodecahedronGeometry(0.13, 0);
const acidShellGeo = new THREE.DodecahedronGeometry(0.2, 0);
const puddleGeo = new THREE.CircleGeometry(1, 18);
puddleGeo.rotateX(-Math.PI / 2);

export function createPlaceableMesh(pl: Placeable, shadows: boolean): THREE.Group {
  const g = new THREE.Group();
  if (pl.kind === 'barricade') {
    const postMat = new THREE.MeshLambertMaterial({ color: 0x5c3d1e });
    const plankMatA = new THREE.MeshLambertMaterial({ color: 0xa67842 });
    const plankMatB = new THREE.MeshLambertMaterial({ color: 0x8f6232 });
    const ironMat = new THREE.MeshLambertMaterial({ color: 0x3f3f46 });
    const bagMat = new THREE.MeshLambertMaterial({ color: 0x8c826b });

    // Sandbag base blocks
    const bagL = new THREE.Mesh(sandbagGeo, bagMat);
    bagL.position.set(-0.22, 0.1, 0.22);
    const bagR = new THREE.Mesh(sandbagGeo, bagMat);
    bagR.position.set(0.22, 0.1, 0.22);
    const bagBL = new THREE.Mesh(sandbagGeo, bagMat);
    bagBL.position.set(-0.22, 0.1, -0.22);
    const bagBR = new THREE.Mesh(sandbagGeo, bagMat);
    bagBR.position.set(0.22, 0.1, -0.22);
    for (const m of [bagL, bagR, bagBL, bagBR]) {
      m.castShadow = shadows;
      m.receiveShadow = shadows;
    }

    // Two sturdy corner posts
    const postL = new THREE.Mesh(postGeo, postMat);
    postL.position.set(-0.36, 0.5, 0);
    const postR = new THREE.Mesh(postGeo, postMat);
    postR.position.set(0.36, 0.5, 0);
    postL.castShadow = shadows;
    postR.castShadow = shadows;

    // 3 stacked plank tiers (front & back offset for thickness)
    const plankBot = new THREE.Mesh(plankGeo, plankMatB);
    plankBot.position.set(0, 0.3, 0);
    const plankMid = new THREE.Mesh(plankGeo, plankMatA);
    plankMid.position.set(0, 0.56, 0.03);
    const plankMidBack = new THREE.Mesh(plankGeo, plankMatB);
    plankMidBack.position.set(0, 0.56, -0.05);
    const plankTop = new THREE.Mesh(plankGeo, plankMatA);
    plankTop.position.set(0, 0.82, 0);

    const braceA = new THREE.Mesh(braceGeo, postMat);
    braceA.position.set(0, 0.56, 0.08);
    braceA.rotation.z = 0.55;
    const braceB = new THREE.Mesh(braceGeo, postMat);
    braceB.position.set(0, 0.56, -0.09);
    braceB.rotation.z = -0.55;

    const brkL = new THREE.Mesh(bracketGeo, ironMat);
    brkL.position.set(-0.36, 0.56, 0.02);
    const brkR = new THREE.Mesh(bracketGeo, ironMat);
    brkR.position.set(0.36, 0.56, 0.02);

    // Side cross-slats so barrier reads well from any camera angle
    const sideTop = new THREE.Mesh(plankGeo, plankMatA);
    sideTop.position.set(0, 0.82, 0);
    sideTop.rotation.y = Math.PI / 2;
    sideTop.scale.set(0.6, 0.9, 1);

    for (const m of [plankBot, plankMid, plankMidBack, plankTop, braceA, braceB, sideTop]) {
      m.castShadow = shadows;
      m.receiveShadow = shadows;
    }

    g.add(bagL, bagR, bagBL, bagBR, postL, postR, plankBot, plankMid, plankMidBack, plankTop, braceA, braceB, brkL, brkR, sideTop);

    g.userData.topParts = [plankTop, sideTop];
    g.userData.midParts = [plankMid, plankMidBack, braceA, braceB];
    g.userData.plankMats = [plankMatA, plankMatB];
    g.userData.baseColors = [0xa67842, 0x8f6232];
    g.userData.prevHpRatio = pl.hp / Math.max(1, pl.maxHp);
    g.userData.hitTimer = 0;
  } else if (pl.kind === 'barrel') {
    const bodyMat = new THREE.MeshLambertMaterial({ color: 0xcc2b22 });
    const rimMat = new THREE.MeshLambertMaterial({ color: 0x3f3f46 });
    const body = new THREE.Mesh(barrelGeo, bodyMat);
    body.position.y = 0.43;
    body.castShadow = shadows;
    body.receiveShadow = shadows;

    const rimTop = new THREE.Mesh(barrelRimGeo, rimMat);
    rimTop.position.y = 0.84;
    const rimMid = new THREE.Mesh(barrelRimGeo, rimMat);
    rimMid.position.y = 0.62;
    rimMid.scale.set(0.97, 0.7, 0.97);
    const rimLow = new THREE.Mesh(barrelRimGeo, rimMat);
    rimLow.position.y = 0.24;
    rimLow.scale.set(0.97, 0.7, 0.97);
    const rimBot = new THREE.Mesh(barrelRimGeo, rimMat);
    rimBot.position.y = 0.03;

    const stripe = new THREE.Mesh(barrelStripeGeo, new THREE.MeshLambertMaterial({ color: 0xfacc15 }));
    stripe.position.y = 0.43;
    const bung = new THREE.Mesh(bungGeo, new THREE.MeshLambertMaterial({ color: 0x18181b }));
    bung.position.set(0.14, 0.88, 0.08);
    const diamond = new THREE.Mesh(hazardDiamondGeo, new THREE.MeshBasicMaterial({ color: 0xfef08a }));
    diamond.position.set(0, 0.43, 0.36);
    diamond.rotation.z = Math.PI / 4;

    g.add(body, rimTop, rimMid, rimLow, rimBot, stripe, bung, diamond);
    g.userData.mainMat = bodyMat;
  } else {
    const disc = new THREE.Mesh(mineGeo, new THREE.MeshLambertMaterial({ color: 0x4b5563 }));
    disc.position.y = 0.055;
    disc.castShadow = shadows;
    const plate = new THREE.Mesh(minePlateGeo, new THREE.MeshLambertMaterial({ color: 0x1f2937 }));
    plate.position.y = 0.125;
    const clampMat = new THREE.MeshLambertMaterial({ color: 0x9ca3af });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const cl = new THREE.Mesh(mineClampGeo, clampMat);
      cl.position.set(Math.cos(a) * 0.24, 0.1, Math.sin(a) * 0.24);
      g.add(cl);
    }
    const led = new THREE.Mesh(mineLedGeo, new THREE.MeshBasicMaterial({ color: 0xef4444 }));
    led.position.y = 0.165;
    g.add(disc, plate, led);
    g.userData.ledMat = led.material;
  }
  g.position.set(pl.x, 0, pl.y);
  return g;
}

export function updatePlaceableMesh(g: THREE.Group, pl: Placeable, time: number): void {
  if (pl.kind === 'barricade') {
    const hpRatio = Math.max(0.05, Math.min(1, pl.hp / Math.max(1, pl.maxHp)));
    const prevRatio = (g.userData.prevHpRatio as number) ?? hpRatio;
    if (hpRatio < prevRatio - 0.005) {
      g.userData.hitTimer = 0.09;
    }
    g.userData.prevHpRatio = hpRatio;

    let hitTimer = (g.userData.hitTimer as number) ?? 0;
    let jx = 0;
    let jz = 0;
    if (hitTimer > 0) {
      hitTimer = Math.max(0, hitTimer - 0.016);
      g.userData.hitTimer = hitTimer;
      jx = Math.sin(time * 95) * 0.035;
      jz = Math.cos(time * 80) * 0.035;
    }
    g.position.set(pl.x + jx, 0, pl.y + jz);

    // Multi-stage damage look
    const topParts = g.userData.topParts as THREE.Mesh[] | undefined;
    const midParts = g.userData.midParts as THREE.Mesh[] | undefined;
    if (topParts) {
      const showTop = hpRatio > 0.66;
      for (const m of topParts) m.visible = showTop;
    }
    if (midParts) {
      const battered = hpRatio <= 0.34;
      midParts[0].rotation.z = hpRatio <= 0.66 ? (battered ? -0.22 : -0.09) : 0;
      midParts[1].rotation.z = hpRatio <= 0.66 ? (battered ? 0.18 : 0.07) : 0;
      midParts[2].visible = !battered;
      midParts[3].visible = hpRatio > 0.2;
    }
    g.scale.y = 0.72 + 0.28 * hpRatio;

    const plankMats = g.userData.plankMats as THREE.MeshLambertMaterial[] | undefined;
    const baseColors = g.userData.baseColors as number[] | undefined;
    if (plankMats && baseColors) {
      const darken = hpRatio <= 0.34 ? 0.68 : hpRatio <= 0.66 ? 0.85 : 1;
      for (let i = 0; i < plankMats.length; i++) {
        if (hitTimer > 0.02) {
          plankMats[i].color.setHex(0xfff1d6);
        } else {
          plankMats[i].color.setHex(baseColors[i]).multiplyScalar(darken);
        }
      }
    }
  } else if (pl.kind === 'barrel') {
    g.position.set(pl.x, 0, pl.y);
    const mat = g.userData.mainMat as THREE.MeshLambertMaterial | undefined;
    if (mat) {
      const flash = pl.fuse > 0 && Math.floor(time * 28) % 2 === 0;
      mat.color.setHex(flash ? 0xffffff : 0xcc2b22);
    }
  } else if (pl.kind === 'mine') {
    g.position.set(pl.x, 0, pl.y);
    const led = g.userData.ledMat as THREE.MeshBasicMaterial | undefined;
    if (led) {
      if (pl.fuse > 0) led.color.setHex(Math.floor(time * 24) % 2 === 0 ? 0xffffff : 0xff2222);
      else if (pl.armTimer > 0) led.color.setHex(0xfacc15);
      else led.color.setHex(Math.floor(time * 6) % 2 === 0 ? 0xff2222 : 0x440000);
    }
  }
}

export function createPickupMesh(pk: Pickup): THREE.Group {
  const g = new THREE.Group();
  const spin = new THREE.Group();
  g.add(spin);
  g.userData.spin = spin;

  if (pk.kind === 'ammo') {
    const box = new THREE.Mesh(ammoGeo, new THREE.MeshLambertMaterial({ color: 0x4d6b3c }));
    const lid = new THREE.Mesh(ammoLidGeo, new THREE.MeshLambertMaterial({ color: 0x3b522e }));
    lid.position.y = 0.145;
    const stripe = new THREE.Mesh(ammoStripeGeo, new THREE.MeshLambertMaterial({ color: 0xfacc15 }));
    stripe.position.y = 0.01;
    const hL = new THREE.Mesh(ammoHandleGeo, new THREE.MeshLambertMaterial({ color: 0x1f2937 }));
    hL.position.set(-0.25, 0.02, 0);
    const hR = new THREE.Mesh(ammoHandleGeo, new THREE.MeshLambertMaterial({ color: 0x1f2937 }));
    hR.position.set(0.25, 0.02, 0);
    spin.add(box, lid, stripe, hL, hR);
  } else if (pk.kind === 'health') {
    const box = new THREE.Mesh(medGeo, new THREE.MeshLambertMaterial({ color: 0xf4f4f5 }));
    const handle = new THREE.Mesh(medHandleGeo, new THREE.MeshLambertMaterial({ color: 0x3f3f46 }));
    handle.position.set(0, 0.17, -0.17);
    const redMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const ca = new THREE.Mesh(crossAGeo, redMat);
    const cb = new THREE.Mesh(crossBGeo, redMat);
    ca.position.y = 0.145;
    cb.position.y = 0.145;
    spin.add(box, handle, ca, cb);
  } else if (pk.kind === 'armor') {
    // Tactical Kevlar ballistic vest pickup
    const vestMat = new THREE.MeshLambertMaterial({ color: 0x1d4ed8 });
    const plateMat = new THREE.MeshLambertMaterial({ color: 0x60a5fa });
    const strapMat = new THREE.MeshLambertMaterial({ color: 0x1e293b });
    const body = new THREE.Mesh(vestBodyGeo, vestMat);
    const plate = new THREE.Mesh(vestPlateGeo, plateMat);
    plate.position.y = 0.02;
    const strapL = new THREE.Mesh(vestStrapGeo, strapMat);
    strapL.position.set(-0.12, 0.24, 0);
    const strapR = new THREE.Mesh(vestStrapGeo, strapMat);
    strapR.position.set(0.12, 0.24, 0);
    const belt = new THREE.Mesh(vestBeltGeo, strapMat);
    belt.position.y = -0.15;
    spin.add(body, plate, strapL, strapR, belt);
    const ring = new THREE.Mesh(
      beaconRingGeo,
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72, depthWrite: false }),
    );
    ring.position.y = 0.03;
    g.add(ring);
  } else if (pk.kind === 'thorns') {
    // Rare Spiked Thorns Armor pickup
    const bodyMat = new THREE.MeshLambertMaterial({ color: 0x4c1d95 });
    const plateMat = new THREE.MeshLambertMaterial({ color: 0x9333ea });
    const trimMat = new THREE.MeshLambertMaterial({ color: 0xfacc15 });
    const spikeMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
    const body = new THREE.Mesh(vestBodyGeo, bodyMat);
    const plate = new THREE.Mesh(vestPlateGeo, plateMat);
    plate.position.y = 0.02;
    const strapL = new THREE.Mesh(vestStrapGeo, trimMat);
    strapL.position.set(-0.12, 0.24, 0);
    const strapR = new THREE.Mesh(vestStrapGeo, trimMat);
    strapR.position.set(0.12, 0.24, 0);
    const belt = new THREE.Mesh(vestBeltGeo, trimMat);
    belt.position.y = -0.15;
    spin.add(body, plate, strapL, strapR, belt);
    // Protruding front, back, and shoulder spikes
    const spikeSpecs: [number, number, number, number, number, number][] = [
      [-0.08, 0.06, 0.16, Math.PI / 2, 0, 0],
      [0.08, 0.06, 0.16, Math.PI / 2, 0, 0],
      [0, -0.05, 0.16, Math.PI / 2, 0, 0],
      [-0.08, 0.06, -0.16, -Math.PI / 2, 0, 0],
      [0.08, 0.06, -0.16, -Math.PI / 2, 0, 0],
      [-0.18, 0.24, 0, 0, 0, 0.55],
      [0.18, 0.24, 0, 0, 0, -0.55],
    ];
    for (const [sx, sy, sz, rx, ry, rz] of spikeSpecs) {
      const sp = new THREE.Mesh(thornSpikeGeo, spikeMat);
      sp.position.set(sx, sy, sz);
      sp.rotation.set(rx, ry, rz);
      spin.add(sp);
    }
    const ring = new THREE.Mesh(
      beaconRingGeo,
      new THREE.MeshBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    ring.position.y = 0.03;
    g.add(ring);
  } else if (pk.kind === 'revive') {
    // Rare Co-op Revive Kit / Defibrillator Beacon
    const box = new THREE.Mesh(medGeo, new THREE.MeshLambertMaterial({ color: 0x059669 }));
    const lid = new THREE.Mesh(ammoLidGeo, new THREE.MeshLambertMaterial({ color: 0xfacc15 }));
    lid.position.y = 0.145;
    lid.scale.set(0.92, 0.7, 1.1);
    const handle = new THREE.Mesh(medHandleGeo, new THREE.MeshLambertMaterial({ color: 0x1e293b }));
    handle.position.set(0, 0.2, -0.17);
    const crossMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    const ca = new THREE.Mesh(crossAGeo, crossMat);
    const cb = new THREE.Mesh(crossBGeo, crossMat);
    ca.position.y = 0.175;
    cb.position.y = 0.175;
    spin.add(box, lid, handle, ca, cb);
    const ring = new THREE.Mesh(
      beaconRingGeo,
      new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    ring.position.y = 0.03;
    g.add(ring);
  } else {
    const box = new THREE.Mesh(weaponCrateGeo, new THREE.MeshLambertMaterial({ color: 0x0284c7 }));
    const trimTop = new THREE.Mesh(weaponTrimGeo, new THREE.MeshLambertMaterial({ color: 0x1e293b }));
    trimTop.position.y = 0.2;
    const trimBot = new THREE.Mesh(weaponTrimGeo, new THREE.MeshLambertMaterial({ color: 0x1e293b }));
    trimBot.position.y = -0.2;
    const stripe = new THREE.Mesh(ammoStripeGeo, new THREE.MeshBasicMaterial({ color: 0x7dd3fc }));
    stripe.scale.set(1.2, 1.2, 1.56);
    spin.add(box, trimTop, trimBot, stripe);
    const ring = new THREE.Mesh(
      beaconRingGeo,
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.7, depthWrite: false }),
    );
    ring.position.y = 0.03;
    g.add(ring);
  }
  g.position.set(pk.x, 0, pk.y);
  return g;
}

export function updatePickupMesh(g: THREE.Group, pk: Pickup, time: number): void {
  g.position.set(pk.x, 0, pk.y);
  const spin = g.userData.spin as THREE.Group;
  spin.position.y = 0.36 + Math.sin(time * 4 + pk.id) * 0.08;
  spin.rotation.y = time * 2.1 + pk.id;
  if (pk.life > 0 && pk.life < 4) {
    g.visible = Math.floor(time * 12) % 2 === 0;
  } else {
    g.visible = true;
  }
}

export function createProjectileMesh(pr: Projectile): THREE.Group {
  const g = new THREE.Group();
  if (pr.kind === 'grenade') {
    const body = new THREE.Mesh(grenadeBodyGeo, new THREE.MeshLambertMaterial({ color: 0x4d6b3c }));
    const band = new THREE.Mesh(grenadeBandGeo, new THREE.MeshLambertMaterial({ color: 0x26331e }));
    const cap = new THREE.Mesh(grenadeCapGeo, new THREE.MeshLambertMaterial({ color: 0x94a3b8 }));
    cap.position.y = 0.14;
    const spoon = new THREE.Mesh(grenadeSpoonGeo, new THREE.MeshLambertMaterial({ color: 0xe2e8f0 }));
    spoon.position.set(0.11, 0.05, 0);
    spoon.rotation.z = 0.25;
    g.add(body, band, cap, spoon);
  } else if (pr.kind === 'rocket') {
    const body = new THREE.Mesh(rocketBodyGeo, new THREE.MeshLambertMaterial({ color: 0x4a5d3b }));
    body.rotation.z = Math.PI / 2;
    const tip = new THREE.Mesh(rocketTipGeo, new THREE.MeshLambertMaterial({ color: 0xdc2626 }));
    tip.rotation.z = -Math.PI / 2;
    tip.position.x = 0.3;
    const finMat = new THREE.MeshLambertMaterial({ color: 0x27272a });
    const finH = new THREE.Mesh(rocketFinGeo, finMat);
    finH.position.x = -0.18;
    const finV = new THREE.Mesh(rocketFinGeo, finMat);
    finV.position.x = -0.18;
    finV.rotation.x = Math.PI / 2;
    const exhaust = new THREE.Mesh(rocketExhaustGeo, new THREE.MeshBasicMaterial({ color: 0xffd038 }));
    exhaust.rotation.z = Math.PI / 2;
    exhaust.position.x = -0.34;
    g.add(body, tip, finH, finV, exhaust);
    g.userData.exhaust = exhaust;
  } else if (pr.kind === 'bomblet') {
    // Cluster Bomb bomblet: compact orange charge with a bright warning band.
    const body = new THREE.Mesh(grenadeBodyGeo, new THREE.MeshLambertMaterial({ color: 0xea580c }));
    const band = new THREE.Mesh(grenadeBandGeo, new THREE.MeshBasicMaterial({ color: 0xfde047 }));
    band.position.y = 0.02;
    const cap = new THREE.Mesh(grenadeCapGeo, new THREE.MeshLambertMaterial({ color: 0x1f2937 }));
    cap.position.y = 0.14;
    g.add(body, band, cap);
  } else if (pr.kind === 'fireball') {
    // Devil's indiscriminate demonic energy wave (bright core + sweeping crescent flame arcs)
    const core = new THREE.Mesh(fireballCoreGeo, new THREE.MeshBasicMaterial({ color: 0xfff3a0 }));
    const arc = new THREE.Mesh(
      fireballArcGeo,
      new THREE.MeshBasicMaterial({ color: 0xff3b14, transparent: true, opacity: 0.92 }),
    );
    arc.rotation.x = Math.PI / 2;
    arc.rotation.z = -Math.PI * 0.575;
    arc.position.x = -0.04;
    const outer = new THREE.Mesh(
      fireballOuterArcGeo,
      new THREE.MeshBasicMaterial({ color: 0xff8c1a, transparent: true, opacity: 0.72 }),
    );
    outer.rotation.x = Math.PI / 2;
    outer.rotation.z = -Math.PI * 0.5;
    outer.position.x = -0.1;
    g.add(core, arc, outer);
    g.userData.arc = arc;
    g.userData.outer = outer;
  } else {
    const core = new THREE.Mesh(acidCoreGeo, new THREE.MeshBasicMaterial({ color: 0xd9f99d }));
    const shell = new THREE.Mesh(
      acidShellGeo,
      new THREE.MeshBasicMaterial({ color: 0x65a30d, transparent: true, opacity: 0.6 }),
    );
    g.add(core, shell);
  }
  return g;
}

export function updateProjectileMesh(g: THREE.Group, pr: Projectile, alpha: number, time: number): void {
  const ix = pr.prevX + (pr.x - pr.prevX) * alpha;
  const iy = pr.prevY + (pr.y - pr.prevY) * alpha;
  g.position.set(ix, Math.max(0.12, pr.z), iy);
  if (pr.kind === 'rocket') {
    g.rotation.set(0, -Math.atan2(pr.vy, pr.vx), 0);
    const ex = g.userData.exhaust as THREE.Mesh | undefined;
    if (ex) {
      ex.scale.set(0.8 + 0.35 * Math.sin(time * 50), 0.75 + 0.5 * Math.sin(time * 42 + 1), 0.8 + 0.35 * Math.cos(time * 48));
    }
  } else if (pr.kind === 'grenade') {
    g.rotation.set(time * 10, 0, time * 7);
  } else if (pr.kind === 'bomblet') {
    g.rotation.set(time * 14, 0, time * 9);
    const s = 1 + 0.14 * Math.sin(time * 30 + pr.id);
    g.scale.setScalar(s);
  } else if (pr.kind === 'fireball') {
    g.rotation.set(0, -Math.atan2(pr.vy, pr.vx), 0);
    const s = 0.95 + 0.22 * Math.sin(time * 28 + pr.id);
    g.scale.set(1, 1, s);
    const outer = g.userData.outer as THREE.Mesh | undefined;
    if (outer) outer.scale.setScalar(0.95 + 0.18 * Math.cos(time * 32 + pr.id));
  } else {
    const s = 0.9 + 0.22 * Math.sin(time * 24 + pr.id);
    g.scale.setScalar(s);
  }
}

export function createHazardMesh(h: Hazard): THREE.Mesh {
  const m = new THREE.Mesh(
    puddleGeo,
    new THREE.MeshBasicMaterial({ color: 0x84cc16, transparent: true, opacity: 0.52, depthWrite: false }),
  );
  m.position.set(h.x, 0.025, h.y);
  m.scale.setScalar(h.radius);
  return m;
}

export function updateHazardMesh(m: THREE.Mesh, h: Hazard): void {
  const frac = Math.max(0.05, Math.min(1, h.life / Math.max(0.1, h.maxLife)));
  const fade = frac < 0.25 ? frac / 0.25 : 1;
  m.scale.setScalar(h.radius * (0.7 + 0.3 * fade));
  (m.material as THREE.MeshBasicMaterial).opacity = 0.52 * fade;
}
