import * as THREE from 'three';
import {
  APPEARANCE_COLORS,
  APPEARANCE_FACES,
  APPEARANCE_GEARS,
  APPEARANCE_HATS,
  APPEARANCE_SKINS,
  appearanceHatColorNum,
  appearancesEqual,
  defaultAppearanceForSlot,
  sanitizeAppearance,
  type FaceStyle,
  type GearStyle,
  type HatStyle,
  type PlayerAppearance,
} from '../../config/appearance';
import { BOSS_ABILITIES, isBossKind, OVERLORD_ABILITIES, ZOMBIES } from '../../config/zombies';
import { ZOMBIE_SPIT_ANIM, zombieAttackAnim } from '../../sim/systems/zombieAI';
import { ZOMBIE_KINDS, type Player, type WeaponId, type Zombie, type ZombieKind } from '../../sim/types';
import { createFlamerBackpack, createWeaponArsenal, type WeaponRigEntry } from './weapons';

export const PLAYER_COLORS = APPEARANCE_COLORS.map((c) => c.num);
export const PLAYER_HEX = APPEARANCE_COLORS.map((c) => c.hex);

export const PLAYER_DEATH_ANIM = 0.65;

interface AppearanceMats {
  torsoIdx: number;
  armIdx: number;
  vestIdx: number;
  legIdx: number;
  headIdx: number;
  hatIdx: number;
  browIdx: number;
  ringMat: THREE.MeshBasicMaterial;
}

export interface PlayerRig {
  group: THREE.Group;
  bodyRoot: THREE.Group;
  head: THREE.Mesh;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  weapons: Record<WeaponId, WeaponRigEntry>;
  flamerPack: THREE.Group;
  kevlarGear: THREE.Group;
  thornsGear: THREE.Group;
  hatGroups: Record<HatStyle, THREE.Group>;
  faceGroups: Record<FaceStyle, THREE.Group>;
  gearGroups: Record<GearStyle, THREE.Group>;
  appearanceMats: AppearanceMats;
  appliedAppearance: PlayerAppearance;
  ring: THREE.Mesh;
  chargeGlow: THREE.Mesh;
  materials: THREE.MeshLambertMaterial[];
  baseColors: THREE.Color[];
  currentWeapon: WeaponId;
  flamerBlend: number;
  wasAlive: boolean;
  deathAnim: number;
  deathX: number;
  deathY: number;
  deathAngle: number;
}

interface PartBox {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  /** Shade multiplier (0..1.2) stored in vertex colors so instanceColor tints cleanly. */
  shade: number;
  /** Optional tint factor (defaults to neutral grayscale `shade`). */
  r?: number;
  g?: number;
  b?: number;
}

/** Merge multiple axis-aligned boxes into one indexed BufferGeometry with shaded vertex colors. */
function mergeBoxParts(parts: PartBox[]): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const n = parts.length;
  const positions = new Float32Array(n * 24 * 3);
  const normals = new Float32Array(n * 24 * 3);
  const colors = new Float32Array(n * 24 * 3);
  const indices = new Uint16Array(n * 36);

  const faces: [number[], number[][], number][] = [
    [[0, 1, 0], [[-0.5, 0.5, -0.5], [-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5]], 1.06],
    [[0, 0, 1], [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]], 0.96],
    [[0, 0, -1], [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]], 0.9],
    [[1, 0, 0], [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]], 1.0],
    [[-1, 0, 0], [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]], 0.85],
    [[0, -1, 0], [[-0.5, -0.5, 0.5], [-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5]], 0.72],
  ];

  let vOff = 0;
  let iOff = 0;
  for (const p of parts) {
    const cr = p.r ?? p.shade;
    const cg = p.g ?? p.shade;
    const cb = p.b ?? p.shade;
    for (const [norm, corners, faceShade] of faces) {
      const baseV = vOff;
      for (const c of corners) {
        const k = vOff * 3;
        positions[k] = p.x + c[0] * p.w;
        positions[k + 1] = p.y + c[1] * p.h;
        positions[k + 2] = p.z + c[2] * p.d;
        normals[k] = norm[0];
        normals[k + 1] = norm[1];
        normals[k + 2] = norm[2];
        // Slight vertical gradient for crisp volume
        const vGrad = c[1] > 0 ? 1.04 : 0.86;
        const mul = faceShade * vGrad;
        colors[k] = Math.min(1, cr * mul);
        colors[k + 1] = Math.min(1, cg * mul);
        colors[k + 2] = Math.min(1, cb * mul);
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

const legGeo = new THREE.BoxGeometry(0.16, 0.3, 0.16);
const bootGeo = new THREE.BoxGeometry(0.21, 0.13, 0.17);
const torsoGeo = new THREE.BoxGeometry(0.28, 0.44, 0.4);
const vestGeo = new THREE.BoxGeometry(0.32, 0.28, 0.43);
const beltGeo = new THREE.BoxGeometry(0.31, 0.08, 0.42);
const pouchGeo = new THREE.BoxGeometry(0.1, 0.1, 0.09);
const shoulderPadGeo = new THREE.BoxGeometry(0.22, 0.1, 0.14);
const armorPlateGeo = new THREE.BoxGeometry(0.36, 0.31, 0.47);
const armorCollarGeo = new THREE.BoxGeometry(0.32, 0.09, 0.45);
const armorPauldronGeo = new THREE.BoxGeometry(0.25, 0.13, 0.18);
const rigSpikeGeo = new THREE.ConeGeometry(0.045, 0.16, 5);
const headGeo = new THREE.BoxGeometry(0.36, 0.36, 0.36);
const armGeo = new THREE.BoxGeometry(0.14, 0.28, 0.14);
const gloveGeo = new THREE.BoxGeometry(0.13, 0.12, 0.13);
const ringGeo = new THREE.RingGeometry(0.39, 0.5, 24);
ringGeo.rotateX(-Math.PI / 2);

// Hat & hair geometries (cached)
const hairCapGeo = new THREE.BoxGeometry(0.39, 0.11, 0.39);
const visorGeo = new THREE.BoxGeometry(0.15, 0.04, 0.34);
const capButtonGeo = new THREE.BoxGeometry(0.06, 0.035, 0.06);
const hairQuiffGeo = new THREE.BoxGeometry(0.16, 0.08, 0.3);
const hairNapeGeo = new THREE.BoxGeometry(0.09, 0.15, 0.36);
const helmetDomeGeo = new THREE.BoxGeometry(0.43, 0.13, 0.43);
const helmetRimGeo = new THREE.BoxGeometry(0.45, 0.045, 0.45);
const helmetCrestGeo = new THREE.BoxGeometry(0.08, 0.05, 0.16);
const beanieCuffGeo = new THREE.BoxGeometry(0.41, 0.075, 0.41);
const beanieTopGeo = new THREE.BoxGeometry(0.37, 0.12, 0.37);
const beaniePomGeo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
const bandanaGeo = new THREE.BoxGeometry(0.39, 0.075, 0.39);
const bandanaKnotGeo = new THREE.BoxGeometry(0.09, 0.08, 0.12);
const bandanaTailGeo = new THREE.BoxGeometry(0.16, 0.05, 0.055);
const mohawkFrontGeo = new THREE.BoxGeometry(0.12, 0.19, 0.095);
const mohawkMidGeo = new THREE.BoxGeometry(0.14, 0.22, 0.095);
const mohawkBackGeo = new THREE.BoxGeometry(0.12, 0.16, 0.095);
const cowboyBrimGeo = new THREE.BoxGeometry(0.56, 0.04, 0.58);
const cowboyBrimEdgeGeo = new THREE.BoxGeometry(0.5, 0.055, 0.045);
const cowboyCrownGeo = new THREE.BoxGeometry(0.33, 0.16, 0.31);
const cowboyBandGeo = new THREE.BoxGeometry(0.35, 0.05, 0.33);

// Face geometries (cached)
const eyeGeo = new THREE.BoxGeometry(0.045, 0.065, 0.065);
const browGeo = new THREE.BoxGeometry(0.05, 0.03, 0.085);
const shadesGeo = new THREE.BoxGeometry(0.055, 0.095, 0.34);
const shadesGlintGeo = new THREE.BoxGeometry(0.06, 0.022, 0.075);
const cyberFrameGeo = new THREE.BoxGeometry(0.05, 0.1, 0.37);
const cyberLensGeo = new THREE.BoxGeometry(0.056, 0.062, 0.33);
const goggleStrapGeo = new THREE.BoxGeometry(0.38, 0.045, 0.38);
const goggleRimGeo = new THREE.BoxGeometry(0.065, 0.1, 0.115);
const goggleLensGeo = new THREE.BoxGeometry(0.072, 0.072, 0.085);
const maskBodyGeo = new THREE.BoxGeometry(0.075, 0.14, 0.28);
const maskFilterGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.06, 6);
maskFilterGeo.rotateZ(Math.PI / 2);
const mouthBarGeo = new THREE.BoxGeometry(0.03, 0.04, 0.14);
const patchGeo = new THREE.BoxGeometry(0.055, 0.08, 0.09);
const patchStrapGeo = new THREE.BoxGeometry(0.38, 0.03, 0.38);
const cheekGeo = new THREE.BoxGeometry(0.03, 0.035, 0.055);

// Gear accent geometries (cached)
const crossHGeo = new THREE.BoxGeometry(0.35, 0.055, 0.16);
const crossVGeo = new THREE.BoxGeometry(0.35, 0.16, 0.055);
const hazardBandGeo = new THREE.BoxGeometry(0.345, 0.05, 0.45);
const hazardStripeVGeo = new THREE.BoxGeometry(0.345, 0.24, 0.055);
const fieldPocketGeo = new THREE.BoxGeometry(0.345, 0.11, 0.11);

const GEAR_STYLES: Record<GearStyle, { vest: number; leg: number }> = {
  vest: { vest: 0x27303f, leg: 0x2d3340 },
  jacket: { vest: 0x8a7355, leg: 0x252a33 },
  medic: { vest: 0xe5e7eb, leg: 0x334155 },
  hazard: { vest: 0x1e293b, leg: 0x18181b },
};

function buildHatGroups(hatMat: THREE.MeshLambertMaterial, darkTrimMat: THREE.MeshLambertMaterial): Record<HatStyle, THREE.Group> {
  const cap = new THREE.Group();
  const capCrown = new THREE.Mesh(hairCapGeo, hatMat);
  capCrown.position.set(0, 0.16, 0);
  capCrown.castShadow = true;
  const capVisor = new THREE.Mesh(visorGeo, hatMat);
  capVisor.position.set(0.19, 0.125, 0);
  const capBtn = new THREE.Mesh(capButtonGeo, darkTrimMat);
  capBtn.position.set(0, 0.22, 0);
  cap.add(capCrown, capVisor, capBtn);

  const hair = new THREE.Group();
  const hairTop = new THREE.Mesh(hairCapGeo, hatMat);
  hairTop.position.set(0, 0.16, 0);
  hairTop.castShadow = true;
  const hairQuiff = new THREE.Mesh(hairQuiffGeo, hatMat);
  hairQuiff.position.set(0.08, 0.225, 0);
  hairQuiff.rotation.z = -0.18;
  const hairNape = new THREE.Mesh(hairNapeGeo, hatMat);
  hairNape.position.set(-0.165, 0.06, 0);
  hair.add(hairTop, hairQuiff, hairNape);

  const helmet = new THREE.Group();
  const hDome = new THREE.Mesh(helmetDomeGeo, hatMat);
  hDome.position.set(0, 0.175, 0);
  hDome.castShadow = true;
  const hRim = new THREE.Mesh(helmetRimGeo, hatMat);
  hRim.position.set(0.01, 0.115, 0);
  const hCrest = new THREE.Mesh(helmetCrestGeo, darkTrimMat);
  hCrest.position.set(0.205, 0.165, 0);
  helmet.add(hDome, hRim, hCrest);

  const beanie = new THREE.Group();
  const bCuff = new THREE.Mesh(beanieCuffGeo, darkTrimMat);
  bCuff.position.set(0, 0.135, 0);
  bCuff.castShadow = true;
  const bTop = new THREE.Mesh(beanieTopGeo, hatMat);
  bTop.position.set(-0.01, 0.215, 0);
  bTop.castShadow = true;
  const bPom = new THREE.Mesh(beaniePomGeo, hatMat);
  bPom.position.set(-0.02, 0.295, 0);
  beanie.add(bCuff, bTop, bPom);

  const bandana = new THREE.Group();
  const bnBand = new THREE.Mesh(bandanaGeo, hatMat);
  bnBand.position.set(0, 0.11, 0);
  const bnKnot = new THREE.Mesh(bandanaKnotGeo, hatMat);
  bnKnot.position.set(-0.205, 0.11, 0);
  const bnTailL = new THREE.Mesh(bandanaTailGeo, hatMat);
  bnTailL.position.set(-0.285, 0.08, -0.055);
  bnTailL.rotation.set(0, -0.35, 0.35);
  const bnTailR = new THREE.Mesh(bandanaTailGeo, hatMat);
  bnTailR.position.set(-0.285, 0.065, 0.055);
  bnTailR.rotation.set(0, 0.35, 0.5);
  bandana.add(bnBand, bnKnot, bnTailL, bnTailR);

  const mohawk = new THREE.Group();
  const mFront = new THREE.Mesh(mohawkFrontGeo, hatMat);
  mFront.position.set(0.11, 0.255, 0);
  mFront.rotation.z = -0.18;
  mFront.castShadow = true;
  const mMid = new THREE.Mesh(mohawkMidGeo, hatMat);
  mMid.position.set(-0.01, 0.285, 0);
  mMid.castShadow = true;
  const mBack = new THREE.Mesh(mohawkBackGeo, hatMat);
  mBack.position.set(-0.13, 0.245, 0);
  mBack.rotation.z = 0.22;
  mBack.castShadow = true;
  mohawk.add(mFront, mMid, mBack);

  const cowboy = new THREE.Group();
  const cBrim = new THREE.Mesh(cowboyBrimGeo, hatMat);
  cBrim.position.set(0, 0.155, 0);
  cBrim.castShadow = true;
  const cEdgeL = new THREE.Mesh(cowboyBrimEdgeGeo, hatMat);
  cEdgeL.position.set(0, 0.18, -0.275);
  const cEdgeR = new THREE.Mesh(cowboyBrimEdgeGeo, hatMat);
  cEdgeR.position.set(0, 0.18, 0.275);
  const cCrown = new THREE.Mesh(cowboyCrownGeo, hatMat);
  cCrown.position.set(0, 0.24, 0);
  cCrown.castShadow = true;
  const cBand = new THREE.Mesh(cowboyBandGeo, darkTrimMat);
  cBand.position.set(0, 0.185, 0);
  cowboy.add(cBrim, cEdgeL, cEdgeR, cCrown, cBand);

  const none = new THREE.Group();

  return { cap, hair, helmet, beanie, bandana, mohawk, cowboy, none };
}

function buildFaceGroups(browMat: THREE.MeshLambertMaterial): Record<FaceStyle, THREE.Group> {
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
  const shadeMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
  const cyberMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
  const brassMat = new THREE.MeshLambertMaterial({ color: 0xb4843e });
  const goggleLensMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
  const maskMat = new THREE.MeshLambertMaterial({ color: 0x27272a });
  const filterMat = new THREE.MeshLambertMaterial({ color: 0x52525b });
  const teethMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  const cheekMat = new THREE.MeshBasicMaterial({ color: 0xf87171 });

  const stern = new THREE.Group();
  const sEyeL = new THREE.Mesh(eyeGeo, eyeMat);
  sEyeL.position.set(0.175, 0.015, -0.075);
  const sEyeR = new THREE.Mesh(eyeGeo, eyeMat);
  sEyeR.position.set(0.175, 0.015, 0.075);
  const sBrowL = new THREE.Mesh(browGeo, browMat);
  sBrowL.position.set(0.18, 0.068, -0.075);
  sBrowL.rotation.x = 0.12;
  const sBrowR = new THREE.Mesh(browGeo, browMat);
  sBrowR.position.set(0.18, 0.068, 0.075);
  sBrowR.rotation.x = -0.12;
  stern.add(sEyeL, sEyeR, sBrowL, sBrowR);

  const shades = new THREE.Group();
  const shFrame = new THREE.Mesh(shadesGeo, shadeMat);
  shFrame.position.set(0.18, 0.025, 0);
  const shGlintL = new THREE.Mesh(shadesGlintGeo, glintMat);
  shGlintL.position.set(0.19, 0.048, -0.085);
  const shGlintR = new THREE.Mesh(shadesGlintGeo, glintMat);
  shGlintR.position.set(0.19, 0.048, 0.085);
  shades.add(shFrame, shGlintL, shGlintR);

  const visor = new THREE.Group();
  const vFrame = new THREE.Mesh(cyberFrameGeo, shadeMat);
  vFrame.position.set(0.18, 0.02, 0);
  const vLens = new THREE.Mesh(cyberLensGeo, cyberMat);
  vLens.position.set(0.192, 0.02, 0);
  visor.add(vFrame, vLens);

  const goggles = new THREE.Group();
  const gStrap = new THREE.Mesh(goggleStrapGeo, maskMat);
  gStrap.position.set(0, 0.022, 0);
  const gRimL = new THREE.Mesh(goggleRimGeo, brassMat);
  gRimL.position.set(0.182, 0.022, -0.085);
  const gRimR = new THREE.Mesh(goggleRimGeo, brassMat);
  gRimR.position.set(0.182, 0.022, 0.085);
  const gLensL = new THREE.Mesh(goggleLensGeo, goggleLensMat);
  gLensL.position.set(0.192, 0.022, -0.085);
  const gLensR = new THREE.Mesh(goggleLensGeo, goggleLensMat);
  gLensR.position.set(0.192, 0.022, 0.085);
  goggles.add(gStrap, gRimL, gRimR, gLensL, gLensR);

  const mask = new THREE.Group();
  const mEyeL = new THREE.Mesh(eyeGeo, eyeMat);
  mEyeL.position.set(0.175, 0.032, -0.075);
  const mEyeR = new THREE.Mesh(eyeGeo, eyeMat);
  mEyeR.position.set(0.175, 0.032, 0.075);
  const mBody = new THREE.Mesh(maskBodyGeo, maskMat);
  mBody.position.set(0.175, -0.085, 0);
  const mFilL = new THREE.Mesh(maskFilterGeo, filterMat);
  mFilL.position.set(0.21, -0.095, -0.105);
  mFilL.rotation.y = -0.35;
  const mFilR = new THREE.Mesh(maskFilterGeo, filterMat);
  mFilR.position.set(0.21, -0.095, 0.105);
  mFilR.rotation.y = 0.35;
  mask.add(mEyeL, mEyeR, mBody, mFilL, mFilR);

  const angry = new THREE.Group();
  const aEyeL = new THREE.Mesh(eyeGeo, eyeMat);
  aEyeL.position.set(0.175, 0.02, -0.075);
  const aEyeR = new THREE.Mesh(eyeGeo, eyeMat);
  aEyeR.position.set(0.175, 0.02, 0.075);
  const aBrowL = new THREE.Mesh(browGeo, browMat);
  aBrowL.position.set(0.184, 0.068, -0.072);
  aBrowL.rotation.x = 0.38;
  const aBrowR = new THREE.Mesh(browGeo, browMat);
  aBrowR.position.set(0.184, 0.068, 0.072);
  aBrowR.rotation.x = -0.38;
  const aTeeth = new THREE.Mesh(mouthBarGeo, teethMat);
  aTeeth.position.set(0.175, -0.085, 0);
  angry.add(aEyeL, aEyeR, aBrowL, aBrowR, aTeeth);

  const cyclops = new THREE.Group();
  const cEyeR = new THREE.Mesh(eyeGeo, eyeMat);
  cEyeR.position.set(0.175, 0.015, 0.078);
  const cBrowR = new THREE.Mesh(browGeo, browMat);
  cBrowR.position.set(0.18, 0.068, 0.078);
  cBrowR.rotation.x = -0.14;
  const cPatch = new THREE.Mesh(patchGeo, shadeMat);
  cPatch.position.set(0.182, 0.015, -0.078);
  const cStrap = new THREE.Mesh(patchStrapGeo, shadeMat);
  cStrap.position.set(0, 0.052, 0);
  cStrap.rotation.x = -0.24;
  cyclops.add(cEyeR, cBrowR, cPatch, cStrap);

  const happy = new THREE.Group();
  const hEyeL = new THREE.Mesh(eyeGeo, eyeMat);
  hEyeL.position.set(0.175, 0.022, -0.078);
  const hEyeR = new THREE.Mesh(eyeGeo, eyeMat);
  hEyeR.position.set(0.175, 0.022, 0.078);
  const hCheekL = new THREE.Mesh(cheekGeo, cheekMat);
  hCheekL.position.set(0.174, -0.032, -0.125);
  const hCheekR = new THREE.Mesh(cheekGeo, cheekMat);
  hCheekR.position.set(0.174, -0.032, 0.125);
  const hSmile = new THREE.Mesh(mouthBarGeo, teethMat);
  hSmile.position.set(0.175, -0.075, 0);
  happy.add(hEyeL, hEyeR, hCheekL, hCheekR, hSmile);

  return { stern, shades, visor, goggles, mask, angry, cyclops, happy };
}

function buildGearGroups(): Record<GearStyle, THREE.Group> {
  const redCrossMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const hazardMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  const fieldMat = new THREE.MeshLambertMaterial({ color: 0x4b3f30 });

  const vest = new THREE.Group();

  const jacket = new THREE.Group();
  const pL = new THREE.Mesh(fieldPocketGeo, fieldMat);
  pL.position.set(0, 0.64, -0.1);
  const pR = new THREE.Mesh(fieldPocketGeo, fieldMat);
  pR.position.set(0, 0.64, 0.1);
  jacket.add(pL, pR);

  const medic = new THREE.Group();
  const mH = new THREE.Mesh(crossHGeo, redCrossMat);
  mH.position.set(0, 0.7, 0);
  const mV = new THREE.Mesh(crossVGeo, redCrossMat);
  mV.position.set(0, 0.7, 0);
  medic.add(mH, mV);

  const hazard = new THREE.Group();
  const hBandTop = new THREE.Mesh(hazardBandGeo, hazardMat);
  hBandTop.position.set(0, 0.78, 0);
  const hBandBot = new THREE.Mesh(hazardBandGeo, hazardMat);
  hBandBot.position.set(0, 0.59, 0);
  const hStrL = new THREE.Mesh(hazardStripeVGeo, hazardMat);
  hStrL.position.set(0, 0.69, -0.11);
  const hStrR = new THREE.Mesh(hazardStripeVGeo, hazardMat);
  hStrR.position.set(0, 0.69, 0.11);
  hazard.add(hBandTop, hBandBot, hStrL, hStrR);

  return { vest, jacket, medic, hazard };
}

export function applyPlayerAppearance(rig: PlayerRig, raw: PlayerAppearance | undefined, slot = 0): void {
  const a = sanitizeAppearance(raw, slot);
  rig.appliedAppearance = { ...a };

  const outfitHex = APPEARANCE_COLORS[a.color].num;
  const skinHex = APPEARANCE_SKINS[a.skin].num;
  const hatHex = appearanceHatColorNum(a);
  const gearKey = APPEARANCE_GEARS[a.gear];
  const gearColors = GEAR_STYLES[gearKey];

  const m = rig.appearanceMats;
  rig.baseColors[m.torsoIdx].setHex(outfitHex);
  rig.baseColors[m.armIdx].setHex(outfitHex);
  rig.baseColors[m.vestIdx].setHex(gearColors.vest);
  rig.baseColors[m.legIdx].setHex(gearColors.leg);
  rig.baseColors[m.headIdx].setHex(skinHex);
  rig.baseColors[m.hatIdx].setHex(hatHex);
  rig.baseColors[m.browIdx].setHex(a.hatColor === 0 ? 0x2b221e : hatHex);
  m.ringMat.color.setHex(outfitHex);

  for (let i = 0; i < rig.materials.length; i++) {
    rig.materials[i].color.copy(rig.baseColors[i]);
  }

  const activeHat = APPEARANCE_HATS[a.hat];
  for (const h of APPEARANCE_HATS) {
    rig.hatGroups[h].visible = h === activeHat;
  }
  const activeFace = APPEARANCE_FACES[a.face];
  for (const f of APPEARANCE_FACES) {
    rig.faceGroups[f].visible = f === activeFace;
  }
  for (const g of APPEARANCE_GEARS) {
    rig.gearGroups[g].visible = g === gearKey;
  }
}

export function createPlayerRig(slot: number, appearance?: PlayerAppearance): PlayerRig {
  const initApp = sanitizeAppearance(appearance ?? defaultAppearanceForSlot(slot), slot);
  const group = new THREE.Group();
  const bodyRoot = new THREE.Group();
  group.add(bodyRoot);

  const materials: THREE.MeshLambertMaterial[] = [];
  const baseColors: THREE.Color[] = [];
  const makeMat = (hex: number) => {
    const mat = new THREE.MeshLambertMaterial({ color: hex });
    const idx = materials.length;
    materials.push(mat);
    baseColors.push(new THREE.Color(hex));
    return { mat, idx };
  };

  const torsoEntry = makeMat(APPEARANCE_COLORS[initApp.color].num);
  const vestEntry = makeMat(0x27303f);
  const headEntry = makeMat(APPEARANCE_SKINS[initApp.skin].num);
  const hatEntry = makeMat(appearanceHatColorNum(initApp));
  const browEntry = makeMat(0x2b221e);
  const legEntry = makeMat(0x2d3340);
  const bootEntry = makeMat(0x18181b);
  const armEntry = makeMat(APPEARANCE_COLORS[initApp.color].num);

  // Legs with combat boots
  const legL = new THREE.Group();
  legL.position.set(0, 0.42, -0.11);
  const legLMesh = new THREE.Mesh(legGeo, legEntry.mat);
  legLMesh.position.y = -0.15;
  legLMesh.castShadow = true;
  const bootL = new THREE.Mesh(bootGeo, bootEntry.mat);
  bootL.position.set(0.025, -0.35, 0);
  bootL.castShadow = true;
  legL.add(legLMesh, bootL);
  bodyRoot.add(legL);

  const legR = new THREE.Group();
  legR.position.set(0, 0.42, 0.11);
  const legRMesh = new THREE.Mesh(legGeo, legEntry.mat);
  legRMesh.position.y = -0.15;
  legRMesh.castShadow = true;
  const bootR = new THREE.Mesh(bootGeo, bootEntry.mat);
  bootR.position.set(0.025, -0.35, 0);
  bootR.castShadow = true;
  legR.add(legRMesh, bootR);
  bodyRoot.add(legR);

  // Torso + tactical vest + belt + pouches + shoulder pads
  const torso = new THREE.Mesh(torsoGeo, torsoEntry.mat);
  torso.position.y = 0.64;
  torso.castShadow = true;
  const vest = new THREE.Mesh(vestGeo, vestEntry.mat);
  vest.position.y = 0.69;
  vest.castShadow = true;
  const belt = new THREE.Mesh(beltGeo, bootEntry.mat);
  belt.position.y = 0.49;
  const pouchL = new THREE.Mesh(pouchGeo, vestEntry.mat);
  pouchL.position.set(0.08, 0.51, -0.22);
  const pouchR = new THREE.Mesh(pouchGeo, vestEntry.mat);
  pouchR.position.set(0.08, 0.51, 0.22);
  const padL = new THREE.Mesh(shoulderPadGeo, torsoEntry.mat);
  padL.position.set(0, 0.84, -0.22);
  const padR = new THREE.Mesh(shoulderPadGeo, torsoEntry.mat);
  padR.position.set(0, 0.84, 0.22);
  bodyRoot.add(torso, vest, belt, pouchL, pouchR, padL, padR);

  const gearGroups = buildGearGroups();
  for (const g of APPEARANCE_GEARS) {
    gearGroups[g].visible = false;
    bodyRoot.add(gearGroups[g]);
  }

  // Flamer pressurized twin backpack (shown only when flamer equipped)
  const flamerPack = createFlamerBackpack();
  flamerPack.visible = false;
  bodyRoot.add(flamerPack);

  // Kevlar body armor overlay (shown when wearing Kevlar vest)
  const kevlarGear = new THREE.Group();
  const kevlarMat = new THREE.MeshLambertMaterial({ color: 0x2563eb });
  const kevlarTrimMat = new THREE.MeshLambertMaterial({ color: 0x93c5fd });
  const kPlate = new THREE.Mesh(armorPlateGeo, kevlarMat);
  kPlate.position.y = 0.69;
  kPlate.castShadow = true;
  const kCollar = new THREE.Mesh(armorCollarGeo, kevlarTrimMat);
  kCollar.position.y = 0.85;
  const kPadL = new THREE.Mesh(armorPauldronGeo, kevlarMat);
  kPadL.position.set(0, 0.85, -0.24);
  const kPadR = new THREE.Mesh(armorPauldronGeo, kevlarMat);
  kPadR.position.set(0, 0.85, 0.24);
  kevlarGear.add(kPlate, kCollar, kPadL, kPadR);
  kevlarGear.visible = false;
  bodyRoot.add(kevlarGear);

  // Spiked Thorns Armor overlay (shown when wearing Thorns armor)
  const thornsGear = new THREE.Group();
  const thornsMat = new THREE.MeshLambertMaterial({ color: 0x6d28d9 });
  const thornsTrimMat = new THREE.MeshLambertMaterial({ color: 0xfacc15 });
  const thornsSpikeMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const tPlate = new THREE.Mesh(armorPlateGeo, thornsMat);
  tPlate.position.y = 0.69;
  tPlate.castShadow = true;
  const tCollar = new THREE.Mesh(armorCollarGeo, thornsTrimMat);
  tCollar.position.y = 0.85;
  const tPadL = new THREE.Mesh(armorPauldronGeo, thornsMat);
  tPadL.position.set(0, 0.85, -0.24);
  const tPadR = new THREE.Mesh(armorPauldronGeo, thornsMat);
  tPadR.position.set(0, 0.85, 0.24);
  thornsGear.add(tPlate, tCollar, tPadL, tPadR);
  const rigSpikes: [number, number, number, number, number, number][] = [
    [0.22, 0.74, -0.1, 0, 0, -Math.PI / 2],
    [0.22, 0.74, 0.1, 0, 0, -Math.PI / 2],
    [-0.22, 0.74, -0.1, 0, 0, Math.PI / 2],
    [-0.22, 0.74, 0.1, 0, 0, Math.PI / 2],
    [0, 0.94, -0.28, -0.45, 0, 0],
    [0, 0.94, 0.28, 0.45, 0, 0],
    [0, 0.72, -0.29, -Math.PI / 2, 0, 0],
    [0, 0.72, 0.29, Math.PI / 2, 0, 0],
  ];
  for (const [sx, sy, sz, rx, ry, rz] of rigSpikes) {
    const sp = new THREE.Mesh(rigSpikeGeo, thornsSpikeMat);
    sp.position.set(sx, sy, sz);
    sp.rotation.set(rx, ry, rz);
    thornsGear.add(sp);
  }
  thornsGear.visible = false;
  bodyRoot.add(thornsGear);

  // Head + modular hats + modular faces facing +X
  const head = new THREE.Mesh(headGeo, headEntry.mat);
  head.position.y = 1.05;
  head.castShadow = true;

  const hatGroups = buildHatGroups(hatEntry.mat, bootEntry.mat);
  for (const h of APPEARANCE_HATS) {
    hatGroups[h].visible = false;
    head.add(hatGroups[h]);
  }
  const faceGroups = buildFaceGroups(browEntry.mat);
  for (const f of APPEARANCE_FACES) {
    faceGroups[f].visible = false;
    head.add(faceGroups[f]);
  }
  bodyRoot.add(head);

  // Left arm with tactical glove
  const armL = new THREE.Group();
  armL.position.set(0.02, 0.8, -0.27);
  const armLMesh = new THREE.Mesh(armGeo, armEntry.mat);
  armLMesh.position.y = -0.12;
  armLMesh.castShadow = true;
  const handL = new THREE.Mesh(gloveGeo, bootEntry.mat);
  handL.position.y = -0.28;
  handL.castShadow = true;
  armL.add(armLMesh, handL);
  bodyRoot.add(armL);

  // Right arm holding detailed multi-part weapon arsenal
  const armR = new THREE.Group();
  armR.position.set(0.06, 0.78, 0.25);
  const armRMesh = new THREE.Mesh(armGeo, armEntry.mat);
  armRMesh.rotation.z = Math.PI / 2;
  armRMesh.position.set(0.12, 0, 0);
  armRMesh.castShadow = true;
  const handR = new THREE.Mesh(gloveGeo, bootEntry.mat);
  handR.position.set(0.27, 0, 0);
  handR.castShadow = true;
  armR.add(armRMesh, handR);

  const weapons = createWeaponArsenal();
  for (const k of Object.keys(weapons) as WeaponId[]) {
    const entry = weapons[k];
    entry.group.visible = k === 'pistol';
    armR.add(entry.group);
  }

  const chargeGlow = new THREE.Mesh(
    new THREE.SphereGeometry(0.12, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0x66ddff, transparent: true, opacity: 0.9 }),
  );
  chargeGlow.position.set(weapons.railgun.muzzleX, 0.06, 0);
  chargeGlow.visible = false;
  armR.add(chargeGlow);

  bodyRoot.add(armR);

  // Identity ring on floor
  const ringMat = new THREE.MeshBasicMaterial({
    color: APPEARANCE_COLORS[initApp.color].num,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.025;
  group.add(ring);

  const rig: PlayerRig = {
    group,
    bodyRoot,
    head,
    armL,
    armR,
    legL,
    legR,
    weapons,
    flamerPack,
    kevlarGear,
    thornsGear,
    hatGroups,
    faceGroups,
    gearGroups,
    appearanceMats: {
      torsoIdx: torsoEntry.idx,
      armIdx: armEntry.idx,
      vestIdx: vestEntry.idx,
      legIdx: legEntry.idx,
      headIdx: headEntry.idx,
      hatIdx: hatEntry.idx,
      browIdx: browEntry.idx,
      ringMat,
    },
    appliedAppearance: { ...initApp },
    ring,
    chargeGlow,
    materials,
    baseColors,
    currentWeapon: 'pistol',
    flamerBlend: 0,
    wasAlive: true,
    deathAnim: -1,
    deathX: 0,
    deathY: 0,
    deathAngle: 0,
  };
  applyPlayerAppearance(rig, initApp, slot);
  return rig;
}

const DEAD_TINT = new THREE.Color(0x3a2024);

export function updatePlayerRig(
  rig: PlayerRig,
  p: Player,
  alpha: number,
  time: number,
  dt = 1 / 60,
  flameHeld = false,
): void {
  if (p.appearance && !appearancesEqual(rig.appliedAppearance, p.appearance)) {
    applyPlayerAppearance(rig, p.appearance, p.slot);
  }

  if (!p.alive) {
    rig.flamerBlend = 0;
    if (rig.wasAlive) {
      rig.wasAlive = false;
      rig.deathAnim = 0;
      rig.deathX = p.x;
      rig.deathY = p.y;
      rig.deathAngle = p.angle;
    }
    if (rig.deathAnim < 0) {
      rig.group.visible = false;
      return;
    }

    rig.group.visible = true;
    rig.deathAnim += dt;
    const t = Math.min(1, rig.deathAnim / PLAYER_DEATH_ANIM);

    // Phase 1 (0..0.22): backward jolt + small air pop; Phase 2 (0.22..1.0): collapse flat onto back with ground bounce
    const recoilBack = t < 0.22 ? (t / 0.22) * 0.22 : 0.22 + (1 - Math.pow(1 - (t - 0.22) / 0.78, 2)) * 0.34;
    const fallFrac = t < 0.16 ? 0 : Math.min(1, (t - 0.16) / 0.68);
    const fallEase = fallFrac * fallFrac; // gravity acceleration
    const bounce = t > 0.84 ? Math.sin(((t - 0.84) / 0.16) * Math.PI) * 0.08 : 0;
    const airPop = t < 0.24 ? Math.sin((t / 0.24) * Math.PI) * 0.18 : 0;

    const fx = Math.cos(rig.deathAngle);
    const fy = Math.sin(rig.deathAngle);
    rig.group.position.set(rig.deathX - fx * recoilBack, 0, rig.deathY - fy * recoilBack);

    // Topple backward around local +Z (tilts +Y toward -X, laying player flat on their back)
    const fallTilt = 0.22 * Math.min(1, t / 0.16) + fallEase * (Math.PI * 0.5 - 0.22) - bounce * 0.45;
    rig.bodyRoot.rotation.set(0, -rig.deathAngle, fallTilt);
    rig.bodyRoot.position.y = Math.max(0.16, airPop + bounce + 0.16 * fallEase);

    // Head snaps back, limbs splay outward limply
    rig.head.rotation.set(0, 0, 0.35 * Math.min(1, t * 2));
    rig.armL.position.set(0.02, 0.8, -0.27);
    rig.armL.rotation.set(-0.65 * fallEase, -0.5 * fallEase, 1.35 * Math.min(1, t * 2.5) - 0.55 * fallEase);
    rig.armR.position.set(0.06, 0.78, 0.25);
    rig.armR.rotation.set(0.55 * fallEase, 0.45 * fallEase, 0.9 * Math.min(1, t * 2.5) - 1.35 * fallEase);
    rig.legL.rotation.set(-0.22 * fallEase, 0, -0.45 * fallEase);
    rig.legR.rotation.set(0.26 * fallEase, 0, 0.32 * fallEase);

    rig.kevlarGear.visible = false;
    rig.thornsGear.visible = false;
    rig.chargeGlow.visible = false;
    const ringMat = rig.ring.material as THREE.MeshBasicMaterial;
    ringMat.opacity = Math.max(0, 0.55 * (1 - t * 1.4));
    rig.ring.scale.setScalar(1 + t * 0.45);

    const flash = rig.deathAnim < 0.12;
    const dim = Math.min(0.65, t * 0.75);
    for (let i = 0; i < rig.materials.length; i++) {
      if (flash) rig.materials[i].color.setHex(0xff5555);
      else rig.materials[i].color.copy(rig.baseColors[i]).lerp(DEAD_TINT, dim);
    }
    return;
  }

  // Alive: reset death animation state cleanly on respawn
  if (!rig.wasAlive) {
    rig.wasAlive = true;
    rig.deathAnim = -1;
    rig.flamerBlend = 0;
    rig.head.rotation.set(0, 0, 0);
    rig.armR.rotation.set(0, 0, 0);
    rig.legL.rotation.set(0, 0, 0);
    rig.legR.rotation.set(0, 0, 0);
    rig.ring.scale.setScalar(1);
  }
  rig.group.visible = true;

  const ix = p.prevX + (p.x - p.prevX) * alpha;
  const iy = p.prevY + (p.y - p.prevY) * alpha;
  rig.group.position.set(ix, 0, iy);

  if (p.weapon !== rig.currentWeapon) {
    rig.weapons[rig.currentWeapon].group.visible = false;
    rig.currentWeapon = p.weapon;
    rig.weapons[p.weapon].group.visible = true;
    rig.flamerPack.visible = p.weapon === 'flamer';
    rig.flamerBlend = 0;
  }

  const activeW = rig.weapons[rig.currentWeapon];
  rig.kevlarGear.visible = p.armor > 0 && p.armorKind === 'kevlar';
  rig.thornsGear.visible = p.armor > 0 && p.armorKind === 'thorns';

  // Downed posture: fallen sideways on the floor
  if (p.downed) {
    rig.flamerBlend = 0;
    rig.bodyRoot.rotation.set(0, -p.angle, Math.PI * 0.45);
    rig.bodyRoot.position.y = 0.16;
    rig.legL.rotation.z = 0;
    rig.legR.rotation.z = 0;
    rig.armL.rotation.set(0, 0, 0.4);
    rig.armR.position.set(0.06, 0.78, 0.25);
    rig.armR.rotation.z = 0;
    rig.chargeGlow.visible = false;
    (rig.ring.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.35 * Math.sin(time * 8);
  } else {
    const isFlamer = p.weapon === 'flamer';
    if (isFlamer && (flameHeld || p.firing < 0.14)) {
      rig.flamerBlend = Math.min(1, rig.flamerBlend + dt * 9.5);
    } else {
      rig.flamerBlend = Math.max(0, rig.flamerBlend - dt * 6);
    }

    const recoil = isFlamer ? 0 : p.firing < 0.11 ? 1 - p.firing / 0.11 : 0;
    const kickScale =
      p.weapon === 'shotgun' || p.weapon === 'rocket' || p.weapon === 'railgun'
        ? 1.5
        : p.weapon === 'uzi'
          ? 0.65
          : 1.0;

    const fb = isFlamer ? rig.flamerBlend : 0;
    const torsoKick = isFlamer
      ? fb * 0.045 + Math.sin(time * 8) * 0.01 * fb
      : recoil * 0.16 * kickScale;

    const flinch = p.hurtFlash > 0 ? Math.min(1, p.hurtFlash / 0.2) : 0;
    rig.bodyRoot.rotation.set(0, -p.angle + torsoKick, flinch * 0.2);
    const swing = p.moving ? Math.sin(p.walkPhase) * 0.65 : 0;
    rig.bodyRoot.position.y = p.moving ? Math.abs(Math.sin(p.walkPhase)) * 0.06 : 0;
    rig.legL.rotation.z = swing;
    rig.legR.rotation.z = -swing;

    // Two-handed grip pose vs swinging left arm
    if (activeW.twoHanded) {
      rig.armL.rotation.set(0, -0.78, 1.35);
      rig.armL.position.set(0.04 - fb * 0.02, 0.78, -0.25);
    } else {
      rig.armL.rotation.set(0, 0, -swing * 0.7);
      rig.armL.position.set(0.02, 0.8, -0.27);
    }

    if (isFlamer) {
      // Smooth continuous braced hold while streaming flame (no per-shot recoil jump)
      rig.armR.position.x = 0.06 - fb * 0.055 + Math.sin(time * 24) * 0.005 * fb;
      rig.armR.position.y = activeW.shoulderMounted ? 0.86 : 0.78;
      rig.armR.rotation.z = fb * 0.055;
    } else {
      rig.armR.position.x = 0.06 - recoil * 0.16 * kickScale;
      rig.armR.position.y = activeW.shoulderMounted ? 0.86 : 0.78;
      rig.armR.rotation.z = recoil * 0.22 * kickScale;
    }

    if (p.charge > 0.02 && p.weapon === 'railgun') {
      rig.chargeGlow.visible = true;
      rig.chargeGlow.position.set(rig.weapons.railgun.muzzleX, 0.06, 0);
      const s = 0.45 + p.charge * 1.15;
      rig.chargeGlow.scale.setScalar(s);
    } else {
      rig.chargeGlow.visible = false;
    }

    rig.bodyRoot.visible = true;
    (rig.ring.material as THREE.MeshBasicMaterial).opacity =
      p.invuln > 0 ? 0.35 + 0.55 * (Math.floor(time * 12) % 2) : 0.55;
  }

  // Burn / invuln tint (no hurt highlight flash — hits convey feedback via knockback & flinch)
  const invulnPulse = p.invuln > 0 && Math.floor(time * 12) % 2 === 0;
  const burn = p.burn > 0;
  for (let i = 0; i < rig.materials.length; i++) {
    const m = rig.materials[i];
    if (invulnPulse) m.color.copy(rig.baseColors[i]).lerp(WHITE, 0.4);
    else if (burn) m.color.copy(rig.baseColors[i]).lerp(BURN_COLOR, 0.45);
    else m.color.copy(rig.baseColors[i]);
  }
}

interface ZombieKindBatch {
  kind: ZombieKind;
  capacity: number;
  head: THREE.InstancedMesh;
  body: THREE.InstancedMesh;
  armL: THREE.InstancedMesh;
  armR: THREE.InstancedMesh;
  legL: THREE.InstancedMesh;
  legR: THREE.InstancedMesh;
  eyes: THREE.InstancedMesh;
  feature?: THREE.InstancedMesh;
  weapon?: THREE.InstancedMesh;
  count: number;
  headBase: THREE.Color;
  bodyBase: THREE.Color;
  legBase: THREE.Color;
  eyeColor: THREE.Color;
  featureBase: THREE.Color;
}

const WHITE = new THREE.Color(0xffffff);
const BURN_COLOR = new THREE.Color(0xff7722);
const SLOW_COLOR = new THREE.Color(0x7fd4ff);
const FUSE_COLOR = new THREE.Color(0xd9ff33);
const RAGE_COLOR = new THREE.Color(0xff3333);
const TMP_COLOR = new THREE.Color();

function makeZombieHeadGeo(kind: ZombieKind): THREE.BufferGeometry {
  const parts: PartBox[] = [
    { x: 0, y: 0.02, z: 0, w: 0.35, h: 0.34, d: 0.35, shade: 1.0 }, // skull
    { x: 0.14, y: 0.08, z: 0, w: 0.11, h: 0.06, d: 0.34, shade: 0.8 }, // heavy brow ridge
    { x: 0.09, y: -0.14, z: 0, w: 0.22, h: 0.1, d: 0.24, shade: 0.72 }, // sagging jaw
  ];
  if (kind === 'walker' || kind === 'runner') {
    parts.push({ x: -0.02, y: 0.2, z: 0.02, w: 0.32, h: 0.07, d: 0.32, shade: 0.55 }); // ragged hair
  } else if (kind === 'brute' || isBossKind(kind)) {
    parts.push(
      { x: 0.02, y: 0.19, z: 0, w: 0.39, h: 0.09, d: 0.39, shade: 0.62 }, // thick brow/plate
      { x: 0.11, y: -0.15, z: 0, w: 0.26, h: 0.12, d: 0.3, shade: 0.65 }, // heavy jaw
    );
  }
  return mergeBoxParts(parts);
}

function makeZombieBodyGeo(kind: ZombieKind): THREE.BufferGeometry {
  if (kind === 'bloater' || kind === 'matriarch') {
    return mergeBoxParts([
      { x: 0, y: 0.02, z: 0, w: 0.36, h: 0.46, d: 0.48, shade: 1.0 }, // wide chest
      { x: 0.12, y: -0.06, z: 0, w: 0.32, h: 0.34, d: 0.42, shade: 1.1 }, // huge bulging belly
      { x: -0.08, y: 0.14, z: 0, w: 0.26, h: 0.24, d: 0.44, shade: 0.88 }, // hunched back
      { x: 0, y: -0.22, z: 0, w: 0.3, h: 0.08, d: 0.42, shade: 0.55 }, // torn waist
    ]);
  }
  if (kind === 'brute' || kind === 'boss' || kind === 'overlord') {
    return mergeBoxParts([
      { x: 0, y: 0.02, z: 0, w: 0.36, h: 0.48, d: 0.54, shade: 1.0 }, // massive torso
      { x: 0.03, y: 0.14, z: 0, w: 0.4, h: 0.26, d: 0.58, shade: 1.08 }, // muscular upper chest
      { x: 0, y: -0.21, z: 0, w: 0.34, h: 0.1, d: 0.48, shade: 0.5 }, // heavy belt/apron rim
      { x: 0.06, y: 0.23, z: -0.27, w: 0.26, h: 0.14, d: 0.18, shade: 0.62 }, // armor pauldron L
      { x: 0.06, y: 0.23, z: 0.27, w: 0.26, h: 0.14, d: 0.18, shade: 0.62 }, // armor pauldron R
    ]);
  }
  if (kind === 'spitter') {
    return mergeBoxParts([
      { x: -0.03, y: 0.0, z: 0, w: 0.26, h: 0.44, d: 0.36, shade: 1.0 },
      { x: -0.08, y: 0.14, z: 0, w: 0.24, h: 0.22, d: 0.34, shade: 0.86 }, // hunch
      { x: 0.13, y: 0.06, z: 0, w: 0.16, h: 0.22, d: 0.22, shade: 1.1 }, // swollen chest sac base
      { x: 0, y: -0.21, z: 0, w: 0.28, h: 0.07, d: 0.38, shade: 0.55 },
    ]);
  }
  if (kind === 'devil') {
    return mergeBoxParts([
      { x: 0, y: 0.02, z: 0, w: 0.3, h: 0.46, d: 0.44, shade: 1.0 },
      { x: 0.04, y: 0.14, z: 0, w: 0.32, h: 0.2, d: 0.48, shade: 1.1 }, // broad muscular upper chest
      { x: 0, y: -0.2, z: 0, w: 0.28, h: 0.08, d: 0.4, shade: 0.52 },
      { x: -0.18, y: 0.1, z: 0, w: 0.1, h: 0.36, d: 0.2, shade: 0.72 }, // spine ridge
    ]);
  }
  // walker / runner
  return mergeBoxParts([
    { x: 0, y: 0, z: 0, w: 0.27, h: 0.44, d: 0.38, shade: 1.0 },
    { x: 0.13, y: 0.08, z: 0, w: 0.05, h: 0.16, d: 0.28, shade: 0.7 }, // torn jacket lapels
    { x: 0, y: -0.2, z: 0, w: 0.29, h: 0.08, d: 0.4, shade: 0.58 }, // ragged belt
    { x: -0.04, y: 0.2, z: 0, w: 0.22, h: 0.08, d: 0.4, shade: 0.78 }, // collar
  ]);
}

function makeZombieArmGeo(kind: ZombieKind): THREE.BufferGeometry {
  const thick = kind === 'brute' || isBossKind(kind) ? 1.38 : 1.0;
  return mergeBoxParts([
    { x: 0.14, y: 0, z: 0, w: 0.28, h: 0.14 * thick, d: 0.14 * thick, shade: 1.0 }, // upper sleeve
    { x: 0.33, y: -0.01, z: 0, w: 0.14, h: 0.12 * thick, d: 0.12 * thick, shade: 0.85 }, // forearm/wrist
    { x: 0.42, y: -0.02, z: 0, w: 0.08, h: 0.1 * thick, d: 0.1 * thick, shade: 0.65 }, // clawed hand
  ]);
}

function makeZombieLegGeo(kind: ZombieKind): THREE.BufferGeometry {
  const thick = kind === 'brute' || isBossKind(kind) ? 1.32 : 1.0;
  return mergeBoxParts([
    { x: 0, y: -0.15, z: 0, w: 0.16 * thick, h: 0.3, d: 0.16 * thick, shade: 1.0 },
    { x: 0.025, y: -0.35, z: 0, w: 0.21 * thick, h: 0.13, d: 0.17 * thick, shade: 0.58 }, // boot
  ]);
}

function makeZombieEyesGeo(): THREE.BufferGeometry {
  return mergeBoxParts([
    { x: 0.19, y: 0.02, z: -0.08, w: 0.04, h: 0.055, d: 0.068, shade: 1.0 },
    { x: 0.19, y: 0.02, z: 0.08, w: 0.04, h: 0.055, d: 0.068, shade: 1.0 },
  ]);
}

function makeFeatureGeo(kind: ZombieKind): THREE.BufferGeometry | null {
  if (kind === 'devil') {
    return mergeBoxParts([
      // Left curved horn
      { x: 0.03, y: 0.23, z: -0.14, w: 0.09, h: 0.12, d: 0.09, shade: 0.9 },
      { x: 0.0, y: 0.33, z: -0.2, w: 0.07, h: 0.12, d: 0.07, shade: 1.05 },
      { x: 0.05, y: 0.41, z: -0.22, w: 0.05, h: 0.1, d: 0.05, shade: 1.2 },
      // Right curved horn
      { x: 0.03, y: 0.23, z: 0.14, w: 0.09, h: 0.12, d: 0.09, shade: 0.9 },
      { x: 0.0, y: 0.33, z: 0.2, w: 0.07, h: 0.12, d: 0.07, shade: 1.05 },
      { x: 0.05, y: 0.41, z: 0.22, w: 0.05, h: 0.1, d: 0.05, shade: 1.2 },
      // Shoulder spikes
      { x: 0.02, y: -0.14, z: -0.29, w: 0.1, h: 0.14, d: 0.09, shade: 0.95 },
      { x: 0.02, y: -0.14, z: 0.29, w: 0.1, h: 0.14, d: 0.09, shade: 0.95 },
    ]);
  }
  if (kind === 'boss') {
    return mergeBoxParts([
      // Heavy crown horns
      { x: 0.04, y: 0.25, z: -0.18, w: 0.11, h: 0.18, d: 0.11, shade: 1.0 },
      { x: 0.08, y: 0.39, z: -0.24, w: 0.08, h: 0.16, d: 0.08, shade: 1.15 },
      { x: 0.04, y: 0.25, z: 0.18, w: 0.11, h: 0.18, d: 0.11, shade: 1.0 },
      { x: 0.08, y: 0.39, z: 0.24, w: 0.08, h: 0.16, d: 0.08, shade: 1.15 },
      // Spiked shoulder ridges
      { x: 0.06, y: -0.11, z: -0.32, w: 0.12, h: 0.18, d: 0.1, shade: 0.85 },
      { x: 0.06, y: -0.11, z: 0.32, w: 0.12, h: 0.18, d: 0.1, shade: 0.85 },
    ]);
  }
  if (kind === 'matriarch') {
    return mergeBoxParts([
      // Large glowing plague sacs clustered across back, shoulders, and crown
      { x: -0.2, y: -0.28, z: -0.14, w: 0.22, h: 0.22, d: 0.22, shade: 1.0 },
      { x: -0.2, y: -0.28, z: 0.14, w: 0.22, h: 0.22, d: 0.22, shade: 1.05 },
      { x: -0.16, y: -0.1, z: 0.0, w: 0.24, h: 0.22, d: 0.24, shade: 1.1 },
      { x: 0.24, y: -0.4, z: 0.0, w: 0.18, h: 0.18, d: 0.24, shade: 0.95 },
      { x: -0.02, y: 0.25, z: -0.12, w: 0.11, h: 0.12, d: 0.11, shade: 1.05 },
      { x: -0.02, y: 0.25, z: 0.12, w: 0.11, h: 0.12, d: 0.11, shade: 1.0 },
    ]);
  }
  if (kind === 'overlord') {
    return mergeBoxParts([
      // Towering swept demon horns
      { x: 0.04, y: 0.26, z: -0.17, w: 0.12, h: 0.2, d: 0.11, shade: 0.9 },
      { x: -0.02, y: 0.42, z: -0.26, w: 0.09, h: 0.2, d: 0.09, shade: 1.05 },
      { x: 0.06, y: 0.56, z: -0.28, w: 0.07, h: 0.14, d: 0.07, shade: 1.2 },
      { x: 0.04, y: 0.26, z: 0.17, w: 0.12, h: 0.2, d: 0.11, shade: 0.9 },
      { x: -0.02, y: 0.42, z: 0.26, w: 0.09, h: 0.2, d: 0.09, shade: 1.05 },
      { x: 0.06, y: 0.56, z: 0.28, w: 0.07, h: 0.14, d: 0.07, shade: 1.2 },
      // Glowing molten chest core & shoulder vents
      { x: 0.23, y: -0.34, z: 0, w: 0.07, h: 0.18, d: 0.18, shade: 1.15 },
      { x: 0.06, y: -0.1, z: -0.32, w: 0.14, h: 0.2, d: 0.11, shade: 1.05 },
      { x: 0.06, y: -0.1, z: 0.32, w: 0.14, h: 0.2, d: 0.11, shade: 1.05 },
    ]);
  }
  if (kind === 'bloater') {
    return mergeBoxParts([
      // Glowing volatile toxic boils across back & belly
      { x: 0.23, y: -0.44, z: -0.12, w: 0.15, h: 0.15, d: 0.15, shade: 1.0 },
      { x: 0.22, y: -0.36, z: 0.14, w: 0.12, h: 0.12, d: 0.12, shade: 1.05 },
      { x: -0.16, y: -0.32, z: 0.08, w: 0.17, h: 0.17, d: 0.17, shade: 0.95 },
      { x: -0.12, y: -0.22, z: -0.16, w: 0.13, h: 0.13, d: 0.13, shade: 1.1 },
    ]);
  }
  if (kind === 'spitter') {
    return mergeBoxParts([
      // Acid throat sac + dorsal spines
      { x: 0.18, y: -0.26, z: 0, w: 0.18, h: 0.2, d: 0.24, shade: 1.0 },
      { x: -0.14, y: -0.22, z: 0, w: 0.11, h: 0.11, d: 0.07, shade: 1.1 },
      { x: -0.16, y: -0.38, z: 0, w: 0.11, h: 0.1, d: 0.07, shade: 1.0 },
    ]);
  }
  if (kind === 'runner') {
    return mergeBoxParts([
      // Ragged swept-back crest
      { x: -0.1, y: 0.22, z: 0, w: 0.22, h: 0.09, d: 0.1, shade: 0.85 },
      { x: -0.16, y: 0.16, z: 0, w: 0.12, h: 0.08, d: 0.08, shade: 0.75 },
    ]);
  }
  return null;
}

function makeBossCleaverGeo(): THREE.BufferGeometry {
  return mergeBoxParts([
    { x: 0.42, y: -0.02, z: 0.0, w: 0.08, h: 0.28, d: 0.07, shade: 0.55, r: 0.36, g: 0.24, b: 0.15 }, // handle
    { x: 0.54, y: 0.22, z: 0.0, w: 0.26, h: 0.48, d: 0.04, shade: 1.0, r: 0.78, g: 0.82, b: 0.88 }, // steel blade
    { x: 0.65, y: 0.22, z: 0.0, w: 0.07, h: 0.48, d: 0.046, shade: 1.0, r: 0.78, g: 0.12, b: 0.12 }, // bloody edge
  ]);
}

function makeOverlordBladeGeo(): THREE.BufferGeometry {
  return mergeBoxParts([
    { x: 0.42, y: -0.02, z: 0.0, w: 0.08, h: 0.3, d: 0.07, shade: 0.6, r: 0.18, g: 0.14, b: 0.14 }, // obsidian hilt
    { x: 0.56, y: 0.26, z: 0.0, w: 0.22, h: 0.56, d: 0.05, shade: 1.0, r: 0.96, g: 0.32, b: 0.08 }, // molten blade
    { x: 0.66, y: 0.26, z: 0.0, w: 0.06, h: 0.56, d: 0.056, shade: 1.0, r: 1.0, g: 0.86, b: 0.28 }, // white-hot edge
  ]);
}

const EYE_COLORS: Record<ZombieKind, number> = {
  walker: 0xfef08a,
  runner: 0xfb923c,
  brute: 0xef4444,
  bloater: 0xbeff33,
  spitter: 0xa3e635,
  devil: 0xffd60a,
  boss: 0xff2222,
  matriarch: 0xd9ff33,
  overlord: 0xffb703,
};

const FEATURE_COLORS: Record<ZombieKind, number> = {
  walker: 0xffffff,
  runner: 0x6b5c28,
  brute: 0xffffff,
  bloater: 0xbef264,
  spitter: 0x84cc16,
  devil: 0x2a0808,
  boss: 0xe5e5e5,
  matriarch: 0xa3e635,
  overlord: 0xff6b22,
};

const BOSS_BAR_COLORS: Partial<Record<ZombieKind, number>> = {
  boss: 0xef4444,
  matriarch: 0x84cc16,
  overlord: 0xf97316,
};

const MAX_BOSS_BARS = 6;

interface BossBar {
  group: THREE.Group;
  fill: THREE.Mesh;
  fillMat: THREE.MeshBasicMaterial;
}

/**
 * InstancedMesh renderer for all zombie kinds + Bosses.
 * Keeps draw calls constant regardless of zombie count while delivering rich distinct silhouettes.
 */
export class ZombieBatchRenderer {
  readonly group = new THREE.Group();
  private batches = new Map<ZombieKind, ZombieKindBatch>();
  private dummy = new THREE.Object3D();
  private partMatrix = new THREE.Matrix4();
  private rootMatrix = new THREE.Matrix4();
  private worldMatrix = new THREE.Matrix4();
  private bossBars: BossBar[] = [];

  constructor(shadows: boolean) {
    for (const kind of ZOMBIE_KINDS) {
      const def = ZOMBIES[kind];
      const cap = isBossKind(kind) ? 128 : 256;
      const makeInst = (geo: THREE.BufferGeometry, mat: THREE.Material, castShadow: boolean) => {
        const mesh = new THREE.InstancedMesh(geo, mat, cap);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.castShadow = castShadow && shadows;
        mesh.receiveShadow = false;
        mesh.frustumCulled = false;
        mesh.count = 0;
        for (let i = 0; i < cap; i++) mesh.setColorAt(i, WHITE);
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        this.group.add(mesh);
        return mesh;
      };

      const vMat = () => new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
      const bMat = () => new THREE.MeshBasicMaterial({ color: 0xffffff });

      const batch: ZombieKindBatch = {
        kind,
        capacity: cap,
        head: makeInst(makeZombieHeadGeo(kind), vMat(), true),
        body: makeInst(makeZombieBodyGeo(kind), vMat(), true),
        armL: makeInst(makeZombieArmGeo(kind), vMat(), false),
        armR: makeInst(makeZombieArmGeo(kind), vMat(), false),
        legL: makeInst(makeZombieLegGeo(kind), vMat(), false),
        legR: makeInst(makeZombieLegGeo(kind), vMat(), false),
        eyes: makeInst(makeZombieEyesGeo(), bMat(), false),
        count: 0,
        headBase: new THREE.Color(def.headColor),
        bodyBase: new THREE.Color(def.bodyColor),
        legBase: new THREE.Color(def.legColor),
        eyeColor: new THREE.Color(EYE_COLORS[kind]),
        featureBase: new THREE.Color(FEATURE_COLORS[kind]),
      };

      const fGeo = makeFeatureGeo(kind);
      if (fGeo) {
        const emissive = kind === 'bloater' || kind === 'spitter' || kind === 'matriarch' || kind === 'overlord';
        batch.feature = makeInst(fGeo, emissive ? bMat() : vMat(), kind === 'devil' || isBossKind(kind));
      }
      if (kind === 'boss') {
        batch.weapon = makeInst(makeBossCleaverGeo(), vMat(), true);
      } else if (kind === 'overlord') {
        batch.weapon = makeInst(
          makeOverlordBladeGeo(),
          new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }),
          true,
        );
      }

      this.batches.set(kind, batch);
    }

    // Floating 3D Boss health bars (pooled to support multi-boss waves cleanly)
    const bgGeo = new THREE.PlaneGeometry(2.6, 0.28);
    const bgMat = new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.DoubleSide });
    const fillGeo = new THREE.PlaneGeometry(2.48, 0.18);
    fillGeo.translate(1.24, 0, 0);
    for (let i = 0; i < MAX_BOSS_BARS; i++) {
      const group = new THREE.Group();
      const bg = new THREE.Mesh(bgGeo, bgMat);
      const fillMat = new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide });
      const fill = new THREE.Mesh(fillGeo, fillMat);
      fill.position.set(-1.24, 0, 0.01);
      group.add(bg, fill);
      group.rotation.x = -Math.PI * 0.3;
      group.visible = false;
      this.group.add(group);
      this.bossBars.push({ group, fill, fillMat });
    }
  }

  setShadows(enabled: boolean): void {
    for (const b of this.batches.values()) {
      b.head.castShadow = enabled;
      b.body.castShadow = enabled;
      if (b.weapon) b.weapon.castShadow = enabled;
    }
  }

  update(zombies: readonly Zombie[], alpha: number, time: number): void {
    for (const b of this.batches.values()) b.count = 0;
    const activeBosses: Zombie[] = [];
    const d = this.dummy;

    for (const z of zombies) {
      if (z.hp <= 0) continue;
      if (isBossKind(z.kind)) activeBosses.push(z);
      const b = this.batches.get(z.kind);
      if (!b || b.count >= b.capacity) continue;
      const idx = b.count++;
      const def = ZOMBIES[z.kind];

      const ix = z.prevX + (z.x - z.prevX) * alpha;
      const iy = z.prevY + (z.y - z.prevY) * alpha;
      const flinch = z.hurtFlash > 0;
      const pulse = z.state === 'fuse' ? 1 + 0.2 * Math.sin(time * 28) : 1;
      const swing = Math.sin(z.walkPhase) * 0.55;

      // Attack / ability pose offsets (in local rig space: +X forward, +Y up, +Z right)
      let lunge = 0;
      let attackLeanZ = 0;
      let attackYaw = 0;
      let extraHop = 0;
      let extraSquashY = 1;
      let armLX = 0.08;
      let armRX = 0.08;
      let armLRz = 0.15 + swing * 0.25;
      let armRRz = 0.15 - swing * 0.25;
      let armLRy = 0;
      let armRRy = 0;
      let headRz = flinch ? 0.14 : 0;

      if (z.state === 'attack') {
        const p = Math.max(0, Math.min(1, 1 - z.stateTimer / zombieAttackAnim(z.kind)));
        if (z.kind === 'boss' || z.kind === 'overlord') {
          // Mighty overhead cleaver chop + torso twist
          if (p < 0.22) {
            const u = p / 0.22;
            attackLeanZ = 0.18 * u;
            attackYaw = -0.22 * u;
            armRRz = 0.15 + 1.45 * u;
            armRRy = -0.35 * u;
            armLRz = 0.15 + 0.25 * u;
            armLRy = 0.3 * u;
          } else if (p < 0.56) {
            const s = Math.sin(((p - 0.22) / 0.34) * Math.PI * 0.5);
            lunge = 0.24 * s;
            attackLeanZ = 0.18 - 0.54 * s;
            attackYaw = -0.22 + 0.54 * s;
            armRX = 0.08 + 0.14 * s;
            armRRz = 1.6 - 2.65 * s;
            armRRy = -0.35 + 0.9 * s;
            armLRz = 0.4 - 0.55 * s;
            armLRy = 0.3 - 0.1 * s;
            headRz -= 0.18 * s;
          } else {
            const r = 1 - (p - 0.56) / 0.44;
            lunge = 0.24 * r;
            attackLeanZ = -0.36 * r;
            attackYaw = 0.32 * r;
            armRX = 0.08 + 0.14 * r;
            armRRz = -1.05 * r + (0.15 - swing * 0.25) * (1 - r);
            armRRy = 0.55 * r;
            armLRz = -0.15 * r + (0.15 + swing * 0.25) * (1 - r);
            armLRy = 0.2 * r;
            headRz -= 0.18 * r;
          }
        } else if (z.kind === 'brute') {
          // Heavy two-handed overhead smash
          if (p < 0.24) {
            const u = p / 0.24;
            attackLeanZ = 0.16 * u;
            extraHop = 0.06 * def.scale * u;
            armLRz = 0.15 + 1.25 * u;
            armRRz = 0.15 + 1.25 * u;
            armLRy = 0.22 * u;
            armRRy = -0.22 * u;
          } else if (p < 0.56) {
            const s = Math.sin(((p - 0.24) / 0.32) * Math.PI * 0.5);
            lunge = 0.28 * s;
            attackLeanZ = 0.16 - 0.54 * s;
            extraHop = 0.06 * def.scale * (1 - s);
            extraSquashY = 1 - 0.08 * s;
            armLX = 0.08 + 0.12 * s;
            armRX = 0.08 + 0.12 * s;
            armLRz = 1.4 - 2.35 * s;
            armRRz = 1.4 - 2.35 * s;
            armLRy = 0.22 - 0.58 * s;
            armRRy = -0.22 + 0.58 * s;
            headRz -= 0.24 * s;
          } else {
            const r = 1 - (p - 0.56) / 0.44;
            lunge = 0.28 * r;
            attackLeanZ = -0.38 * r;
            extraSquashY = 1 - 0.08 * r;
            armLX = 0.08 + 0.12 * r;
            armRX = 0.08 + 0.12 * r;
            armLRz = -0.95 * r + (0.15 + swing * 0.25) * (1 - r);
            armRRz = -0.95 * r + (0.15 - swing * 0.25) * (1 - r);
            armLRy = -0.36 * r;
            armRRy = 0.36 * r;
            headRz -= 0.24 * r;
          }
        } else if (z.kind === 'walker') {
          // Telegraphed walker windup (hits at p = 0.60) so players can bait and step back
          if (p < 0.45) {
            const u = p / 0.45;
            const e = Math.sin(u * Math.PI * 0.5);
            attackLeanZ = 0.22 * e;
            armLRz = 0.15 + 1.25 * e;
            armRRz = 0.15 + 1.15 * e;
            armLRy = 0.42 * e;
            armRRy = -0.42 * e;
            headRz += 0.12 * e;
          } else if (p < 0.68) {
            const s = Math.sin(((p - 0.45) / 0.23) * Math.PI * 0.5);
            lunge = 0.28 * s;
            attackLeanZ = 0.22 - 0.58 * s;
            armLX = 0.08 + 0.14 * s;
            armRX = 0.08 + 0.14 * s;
            armLRz = 1.4 - 2.25 * s;
            armRRz = 1.3 - 2.2 * s;
            armLRy = 0.42 - 0.94 * s;
            armRRy = -0.42 + 0.94 * s;
            headRz += 0.12 - 0.4 * s;
          } else {
            const r = 1 - (p - 0.68) / 0.32;
            lunge = 0.28 * r;
            attackLeanZ = -0.36 * r;
            armLX = 0.08 + 0.14 * r;
            armRX = 0.08 + 0.14 * r;
            armLRz = -0.85 * r + (0.15 + swing * 0.25) * (1 - r);
            armRRz = -0.9 * r + (0.15 - swing * 0.25) * (1 - r);
            armLRy = -0.52 * r;
            armRRy = 0.52 * r;
            headRz -= 0.28 * r;
          }
        } else {
          // Standard melee lunge + double-arm claw/bite slash
          if (p < 0.2) {
            const u = p / 0.2;
            attackLeanZ = 0.12 * u;
            armLRz = 0.15 + 1.0 * u;
            armRRz = 0.15 + 0.85 * u;
            armLRy = 0.35 * u;
            armRRy = -0.35 * u;
          } else if (p < 0.56) {
            const s = Math.sin(((p - 0.2) / 0.36) * Math.PI * 0.5);
            lunge = 0.26 * s;
            attackLeanZ = 0.12 - 0.46 * s;
            armLX = 0.08 + 0.13 * s;
            armRX = 0.08 + 0.13 * s;
            armLRz = 1.15 - 1.95 * s;
            armRRz = 1.0 - 1.85 * s;
            armLRy = 0.35 - 0.85 * s;
            armRRy = -0.35 + 0.85 * s;
            headRz -= 0.28 * s;
          } else {
            const r = 1 - (p - 0.56) / 0.44;
            lunge = 0.26 * r;
            attackLeanZ = -0.34 * r;
            armLX = 0.08 + 0.13 * r;
            armRX = 0.08 + 0.13 * r;
            armLRz = -0.8 * r + (0.15 + swing * 0.25) * (1 - r);
            armRRz = -0.85 * r + (0.15 - swing * 0.25) * (1 - r);
            armLRy = -0.5 * r;
            armRRy = 0.5 * r;
            headRz -= 0.28 * r;
          }
        }
      } else if (z.state === 'spit') {
        const p = Math.max(0, Math.min(1, 1 - z.stateTimer / ZOMBIE_SPIT_ANIM));
        const snap = p < 0.28 ? Math.sin((p / 0.28) * Math.PI * 0.5) : Math.max(0, 1 - (p - 0.28) / 0.72);
        if (z.kind === 'devil') {
          // Two-handed demonic energy wave cast
          lunge = 0.16 * snap;
          attackLeanZ = -0.26 * snap;
          armLX = 0.08 + 0.18 * snap;
          armRX = 0.08 + 0.18 * snap;
          armLRz = 0.15 + 0.35 * snap;
          armRRz = 0.15 + 0.35 * snap;
          armLRy = -0.28 * snap;
          armRRy = 0.28 * snap;
          headRz -= 0.15 * snap;
        } else {
          // Acid spit forward heave
          lunge = 0.14 * snap;
          attackLeanZ = -0.34 * snap;
          armLRz = 0.15 - 0.5 * snap;
          armRRz = 0.15 - 0.5 * snap;
          armLRy = 0.5 * snap;
          armRRy = -0.5 * snap;
          headRz -= 0.42 * snap;
        }
      } else if (z.state === 'slam') {
        const slamDur = z.kind === 'overlord' ? OVERLORD_ABILITIES.slamWindup : BOSS_ABILITIES.slamWindup;
        const p = Math.max(0, Math.min(1, 1 - z.stateTimer / slamDur));
        if (p < 0.78) {
          const u = p / 0.78;
          attackLeanZ = 0.26 * u;
          extraHop = 0.22 * def.scale * u;
          armLRz = 0.15 + 1.5 * u;
          armRRz = 0.15 + 1.55 * u;
        } else {
          const s = Math.sin(((p - 0.78) / 0.22) * Math.PI * 0.5);
          attackLeanZ = 0.26 - 0.7 * s;
          extraHop = 0.22 * def.scale * (1 - s);
          extraSquashY = 1 - 0.14 * s;
          armLRz = 1.65 - 2.75 * s;
          armRRz = 1.7 - 2.85 * s;
        }
      } else if (z.state === 'windup') {
        extraSquashY = 0.9;
        attackLeanZ = -0.2;
        armLRz = -0.45;
        armRRz = -0.45;
        armLRy = 0.45;
        armRRy = -0.45;
      }

      const sx =
        def.scale *
        (z.kind === 'runner' ? 0.85 : z.kind === 'bloater' || z.kind === 'matriarch' ? 1.24 : 1) *
        pulse *
        (flinch ? 1.07 : 1);
      const sy =
        def.scale *
        (z.kind === 'bloater' || z.kind === 'matriarch' ? 0.96 : 1) *
        pulse *
        (flinch ? 0.92 : 1) *
        extraSquashY;
      const sz = sx;

      const hop = Math.abs(Math.sin(z.walkPhase)) * 0.05 * def.scale + extraHop;
      const baseLeanZ = z.state === 'charge' ? -0.26 : z.kind === 'runner' ? -0.18 : 0;
      const leanZ = baseLeanZ + (flinch ? 0.26 : 0) + attackLeanZ;
      const lx = ix + Math.cos(z.angle) * lunge * def.scale;
      const ly = iy + Math.sin(z.angle) * lunge * def.scale;
      d.position.set(lx, hop, ly);
      d.rotation.set(0, -z.angle + attackYaw, leanZ);
      d.scale.set(sx, sy, sz);
      d.updateMatrix();
      this.rootMatrix.copy(d.matrix);

      const setPart = (mesh: THREE.InstancedMesh, px: number, py: number, pz: number, rx: number, ry: number, rz: number) => {
        d.position.set(px, py, pz);
        d.rotation.set(rx, ry, rz);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.partMatrix.copy(d.matrix);
        this.worldMatrix.multiplyMatrices(this.rootMatrix, this.partMatrix);
        mesh.setMatrixAt(idx, this.worldMatrix);
      };

      const armSpreadZ = z.kind === 'brute' || z.kind === 'boss' || z.kind === 'overlord' ? 0.34 : z.kind === 'bloater' || z.kind === 'matriarch' ? 0.31 : 0.26;
      setPart(b.body, 0, 0.64, 0, 0, 0, 0);
      setPart(b.head, 0, 1.05, 0, 0, 0, headRz);
      setPart(b.eyes, 0, 1.05, 0, 0, 0, headRz);
      setPart(b.armL, armLX, 0.78, -armSpreadZ, 0, armLRy, armLRz);
      setPart(b.armR, armRX, 0.78, armSpreadZ, 0, armRRy, armRRz);
      setPart(b.legL, 0, 0.42, -0.11, 0, 0, swing);
      setPart(b.legR, 0, 0.42, 0.11, 0, 0, -swing);
      if (b.feature) {
        const headMounted = z.kind === 'devil' || z.kind === 'boss' || z.kind === 'overlord' || z.kind === 'runner';
        setPart(b.feature, 0, 1.05, 0, 0, 0, headMounted ? headRz : 0);
      }
      if (b.weapon) setPart(b.weapon, armRX, 0.78, armSpreadZ, 0, armRRy, armRRz);

      const setTint = (mesh: THREE.InstancedMesh, base: THREE.Color) => {
        if (z.state === 'fuse' && Math.floor(time * 20) % 2 === 0) {
          mesh.setColorAt(idx, FUSE_COLOR);
        } else if ((z.state === 'windup' || z.state === 'slam' || z.state === 'charge') && Math.floor(time * 14) % 2 === 0) {
          TMP_COLOR.copy(base).lerp(RAGE_COLOR, 0.6);
          mesh.setColorAt(idx, TMP_COLOR);
        } else if (z.burn > 0) {
          TMP_COLOR.copy(base).lerp(BURN_COLOR, 0.5);
          mesh.setColorAt(idx, TMP_COLOR);
        } else if (z.slow > 0) {
          TMP_COLOR.copy(base).lerp(SLOW_COLOR, 0.5);
          mesh.setColorAt(idx, TMP_COLOR);
        } else {
          mesh.setColorAt(idx, base);
        }
      };

      setTint(b.head, b.headBase);
      setTint(b.body, b.bodyBase);
      setTint(b.armL, b.bodyBase);
      setTint(b.armR, b.bodyBase);
      setTint(b.legL, b.legBase);
      setTint(b.legR, b.legBase);
      b.eyes.setColorAt(idx, b.eyeColor);
      if (b.feature) {
        if (z.kind === 'bloater' && z.state === 'fuse' && Math.floor(time * 22) % 2 === 0) {
          b.feature.setColorAt(idx, WHITE);
        } else {
          b.feature.setColorAt(idx, b.featureBase);
        }
      }
      if (b.weapon) b.weapon.setColorAt(idx, WHITE);
    }

    for (const b of this.batches.values()) {
      const meshes = [b.head, b.body, b.armL, b.armR, b.legL, b.legR, b.eyes];
      if (b.feature) meshes.push(b.feature);
      if (b.weapon) meshes.push(b.weapon);
      for (const m of meshes) {
        m.count = b.count;
        if (b.count > 0) {
          m.instanceMatrix.needsUpdate = true;
          if (m.instanceColor) m.instanceColor.needsUpdate = true;
        }
      }
    }

    for (let i = 0; i < this.bossBars.length; i++) {
      const bar = this.bossBars[i];
      const boss = activeBosses[i];
      if (boss) {
        const ix = boss.prevX + (boss.x - boss.prevX) * alpha;
        const iy = boss.prevY + (boss.y - boss.prevY) * alpha;
        bar.group.visible = true;
        bar.group.position.set(ix, 4.35, iy);
        bar.fillMat.color.setHex(BOSS_BAR_COLORS[boss.kind] ?? 0xef4444);
        const frac = Math.max(0.001, boss.hp / Math.max(1, boss.maxHp));
        bar.fill.scale.x = frac;
      } else {
        bar.group.visible = false;
      }
    }
  }
}
