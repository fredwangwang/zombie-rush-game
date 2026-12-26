import * as THREE from 'three';
import type { PlayerAppearance } from '../../config/appearance';
import { applyPlayerAppearance, createPlayerRig, type PlayerRig } from './boxPerson';

export interface CharacterPreviewHandle {
  update: (appearance: PlayerAppearance) => void;
  dispose: () => void;
}

/**
 * Lightweight live 3D rotating preview rendering the exact in-game PlayerRig.
 * Gracefully degrades to a no-op handle if WebGL cannot be initialized.
 */
export function mountCharacterPreview(
  canvas: HTMLCanvasElement,
  initial: PlayerAppearance,
  slot = 0,
): CharacterPreviewHandle {
  let gl: THREE.WebGLRenderer | null = null;
  try {
    gl = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  } catch {
    return { update: () => undefined, dispose: () => undefined };
  }

  const w = canvas.width || 220;
  const h = canvas.height || 230;
  gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  gl.setSize(w, h, false);
  gl.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, w / h, 0.1, 20);
  camera.position.set(2.35, 1.85, 2.35);
  camera.lookAt(0, 0.72, 0);

  const hemi = new THREE.HemisphereLight(0xeef4ff, 0x3b352c, 1.05);
  const key = new THREE.DirectionalLight(0xfff4e0, 1.45);
  key.position.set(3, 5, 4);
  const rim = new THREE.DirectionalLight(0x93c5fd, 0.55);
  rim.position.set(-3, 2, -3);
  scene.add(hemi, key, rim);

  // Subtle circular pedestal so the character stands grounded
  const pedestalGeo = new THREE.CylinderGeometry(0.68, 0.76, 0.12, 24);
  const pedestalMat = new THREE.MeshLambertMaterial({ color: 0x1e293b });
  const pedestal = new THREE.Mesh(pedestalGeo, pedestalMat);
  pedestal.position.y = -0.06;
  scene.add(pedestal);

  const rig: PlayerRig = createPlayerRig(slot, initial);
  rig.weapons.pistol.group.visible = true;
  rig.group.rotation.y = Math.PI * 0.25;
  scene.add(rig.group);

  let raf = 0;
  let disposed = false;
  let dragging = false;
  let lastX = 0;
  let yaw = -Math.PI * 0.2;
  let lastTime = performance.now();
  let t = 0;

  const onPointerDown = (e: PointerEvent) => {
    dragging = true;
    lastX = e.clientX;
    canvas.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    lastX = e.clientX;
    yaw += dx * 0.015;
  };
  const onPointerUp = () => {
    dragging = false;
  };
  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);

  const frame = (now: number) => {
    if (disposed || !gl) return;
    const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    t += dt;
    if (!dragging) yaw += dt * 0.65;
    rig.group.rotation.y = yaw;
    rig.bodyRoot.position.y = Math.sin(t * 2.4) * 0.02;
    gl.render(scene, camera);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return {
    update: (appearance: PlayerAppearance) => {
      applyPlayerAppearance(rig, appearance, slot);
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      pedestalGeo.dispose();
      pedestalMat.dispose();
      gl?.dispose();
      try {
        gl?.forceContextLoss();
      } catch {
        // ignore
      }
      gl = null;
    },
  };
}
