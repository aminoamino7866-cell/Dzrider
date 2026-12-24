import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { BikeRig } from './models';

export interface LoadedBikeMeta {
  fileName: string;
  meshCount: number;
  frontWheelName: string | null;
  rearWheelName: string | null;
  handlebarName: string | null;
  rearAxleLocalZ: number;
  wheelRadius: number;
  normalizedLengthM: number;
  flipped180: boolean;
}

export interface LoadedGltfBike {
  rig: BikeRig;
  meta: LoadedBikeMeta;
  dispose: () => void;
}

const FRONT_WHEEL_RE = /(front|fr|fwd|avant|av|del)[_\-\s]*(wheel|tire|tyre|rim|roue|pneu)|((wheel|tire|tyre|rim|roue)[_\-\s]*(front|fr|fwd|avant|av|f\b|1\b))/i;
const REAR_WHEEL_RE = /(rear|rr|back|arriere|ar|tras)[_\-\s]*(wheel|tire|tyre|rim|roue|pneu)|((wheel|tire|tyre|rim|roue)[_\-\s]*(rear|rr|back|arriere|ar|r\b|2\b))/i;
const HANDLEBAR_RE = /(handlebar|steer|fork|guidon|manillar|triple|front[_\-\s]*fork)/i;

function isDescendantOf(child: THREE.Object3D, ancestor: THREE.Object3D): boolean {
  let cur = child.parent;
  while (cur) {
    if (cur === ancestor) return true;
    cur = cur.parent;
  }
  return false;
}

/**
 * Re-parents an Object3D inside a pivot group centered at its world bounding-box center
 * so wheel spinning (X) and front steering (Y) rotate accurately with zero wobble.
 */
function wrapAtBoundsCenter(target: THREE.Object3D, spaceRoot: THREE.Object3D): THREE.Group {
  spaceRoot.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(target);
  const centerWorld = box.getCenter(new THREE.Vector3());
  const centerLocal = spaceRoot.worldToLocal(centerWorld.clone());

  const pivot = new THREE.Group();
  pivot.position.copy(centerLocal);
  spaceRoot.add(pivot);

  // Preserve visual world transform while re-parenting under pivot
  pivot.attach(target);
  return pivot;
}

/**
 * Loads an external GLB/GLTF motorcycle model, auto-normalizes scale to real T-MAX 560
 * dimensions (~2.22m length), grounds tires strictly at Y = 0, and automatically detects
 * & separates front wheel, rear wheel, and steering handlebars for Grau wheelie physics.
 */
export async function loadGltfMotorcycle(
  file: File,
  contactShadowMap: THREE.Texture,
  flip180 = false
): Promise<LoadedGltfBike> {
  const objectUrl = URL.createObjectURL(file);
  const loader = new GLTFLoader();

  try {
    const gltf = await loader.loadAsync(objectUrl);
    const rawScene = gltf.scene;

    // Collect mesh info for shadows + smart fallback wheel detection
    const meshes: THREE.Mesh[] = [];
    rawScene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
        meshes.push(m);
      }
    });

    if (meshes.length === 0) {
      throw new Error('الملف لا يحتوي على مجسمات ثلاثية الأبعاد صالحة.');
    }

    // Measure raw bounds & auto-orient longest horizontal axis along Z (-Z forward)
    rawScene.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(rawScene);
    const rawSize = rawBox.getSize(new THREE.Vector3());
    if (rawSize.x > rawSize.z * 1.15) {
      rawScene.rotation.y = Math.PI / 2;
    }
    if (flip180) {
      rawScene.rotation.y += Math.PI;
    }
    rawScene.updateMatrixWorld(true);

    // Normalize scale to authentic Yamaha T-MAX length (~2.22m)
    const orientedBox = new THREE.Box3().setFromObject(rawScene);
    const orientedSize = orientedBox.getSize(new THREE.Vector3());
    const targetLengthM = 2.22;
    const scaleFactor = orientedSize.z > 0.001 ? targetLengthM / orientedSize.z : 1;
    rawScene.scale.setScalar(scaleFactor);
    rawScene.updateMatrixWorld(true);

    // Center X/Z and place bottom of tires flush on Y = 0
    const scaledBox = new THREE.Box3().setFromObject(rawScene);
    const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
    rawScene.position.set(
      -scaledCenter.x,
      -scaledBox.min.y,
      -scaledCenter.z
    );
    rawScene.updateMatrixWorld(true);

    // Inspect node names for front/rear wheels and handlebars
    let frontWheelNode: THREE.Object3D | null = null;
    let rearWheelNode: THREE.Object3D | null = null;
    let handlebarNode: THREE.Object3D | null = null;

    rawScene.traverse((obj) => {
      if (obj === rawScene || !obj.name) return;
      if (!frontWheelNode && FRONT_WHEEL_RE.test(obj.name)) {
        frontWheelNode = obj;
      } else if (!rearWheelNode && REAR_WHEEL_RE.test(obj.name)) {
        rearWheelNode = obj;
      } else if (!handlebarNode && HANDLEBAR_RE.test(obj.name)) {
        handlebarNode = obj;
      }
    });

    // If model was flipped 180°, double check wheel Z order matches front (-Z) / rear (+Z)
    if (frontWheelNode && rearWheelNode) {
      const fz = new THREE.Box3().setFromObject(frontWheelNode).getCenter(new THREE.Vector3()).z;
      const rz = new THREE.Box3().setFromObject(rearWheelNode).getCenter(new THREE.Vector3()).z;
      if (fz > rz) {
        const tmp = frontWheelNode;
        frontWheelNode = rearWheelNode;
        rearWheelNode = tmp;
      }
    }

    // Spatial fallback if GLB wheels are unnamed: pick lowest circular/compact front & rear meshes
    if (!frontWheelNode || !rearWheelNode) {
      const candidates = meshes
        .map((m) => {
          const b = new THREE.Box3().setFromObject(m);
          const s = b.getSize(new THREE.Vector3());
          const c = b.getCenter(new THREE.Vector3());
          const aspectMatch = Math.abs(s.y - s.z) < Math.max(s.y, s.z) * 0.45 && s.x < s.y * 0.85;
          const isLow = c.y < 0.65 && s.y > 0.25 && s.y < 0.94;
          return { mesh: m, center: c, size: s, score: (aspectMatch ? 2 : 0) + (isLow ? 2 : 0) };
        })
        .filter((item) => item.score >= 3)
        .sort((a, b) => a.center.z - b.center.z);

      if (candidates.length >= 2) {
        if (!frontWheelNode) frontWheelNode = candidates[0].mesh;
        if (!rearWheelNode) rearWheelNode = candidates[candidates.length - 1].mesh;
      }
    }

    // Build standardized BikeRig hierarchy matching engine physics & Grau wheelie pivot
    const root = new THREE.Group();
    const shadowGeo = new THREE.PlaneGeometry(1.5, 3.2);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: contactShadowMap,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.position.y = 0.025;
    root.add(shadowMesh);

    const leanPivot = new THREE.Group();
    root.add(leanPivot);

    // Measure rear axle center Z/Y for physically accurate Grau wheelie pivot
    let rearAxleZ = 0.72;
    let rearAxleY = 0.32;
    if (rearWheelNode) {
      const rb = new THREE.Box3().setFromObject(rearWheelNode);
      const rc = rb.getCenter(new THREE.Vector3());
      rearAxleZ = rc.z;
      rearAxleY = Math.max(0.24, rc.y);
    }

    const wheeliePivot = new THREE.Group();
    wheeliePivot.position.set(0, rearAxleY, rearAxleZ);
    leanPivot.add(wheeliePivot);

    const localFrame = new THREE.Group();
    localFrame.position.set(0, -rearAxleY, -rearAxleZ);
    wheeliePivot.add(localFrame);
    localFrame.add(rawScene);
    localFrame.updateMatrixWorld(true);

    // Wrap handlebar first so front wheel hierarchy stays intact if nested under fork/handlebars
    const handlebarPivot = handlebarNode
      ? wrapAtBoundsCenter(handlebarNode, localFrame)
      : new THREE.Group();

    const frontNestedInBar =
      Boolean(frontWheelNode && handlebarNode) && isDescendantOf(frontWheelNode!, handlebarNode!);

    let frontWheelSteer: THREE.Group | undefined;
    let frontWheel: THREE.Group;

    if (frontWheelNode) {
      if (frontNestedInBar) {
        frontWheel = wrapAtBoundsCenter(frontWheelNode, handlebarNode!);
      } else {
        // Independent frontWheelSteer pivot lets the wheel steer around Y even if not parented to handlebars
        frontWheelSteer = wrapAtBoundsCenter(frontWheelNode, localFrame);
        frontWheel = new THREE.Group();
        frontWheelSteer.add(frontWheel);
        frontWheel.attach(frontWheelNode);
      }
    } else {
      frontWheel = new THREE.Group();
    }

    const rearWheel = rearWheelNode
      ? wrapAtBoundsCenter(rearWheelNode, localFrame)
      : new THREE.Group();

    // Subtle nitro exhaust flames attached near rear tail
    const flameGeo = new THREE.ConeGeometry(0.06, 0.44, 10);
    flameGeo.rotateX(Math.PI / 2);
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.9,
    });
    const nitroFlameL = new THREE.Mesh(flameGeo, flameMat);
    nitroFlameL.position.set(-0.22, 0.62, rearAxleZ + 0.48);
    nitroFlameL.visible = false;
    localFrame.add(nitroFlameL);
    const nitroFlameR = new THREE.Mesh(flameGeo, flameMat);
    nitroFlameR.position.set(0.22, 0.62, rearAxleZ + 0.48);
    nitroFlameR.visible = false;
    localFrame.add(nitroFlameR);

    // Standard brake light material & cockpit camera anchor
    const brakeLightMat = new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xff2222,
      emissiveIntensity: 1.4,
    });
    const hlGeo = new THREE.BoxGeometry(0.01, 0.01, 0.01);
    const headlightGlow = new THREE.Mesh(hlGeo);
    headlightGlow.visible = false;
    localFrame.add(headlightGlow);

    const cockpitAnchor = new THREE.Object3D();
    cockpitAnchor.position.set(0, 1.42, -0.26);
    localFrame.add(cockpitAnchor);

    const riderGroup = new THREE.Group();
    localFrame.add(riderGroup);

    const rig: BikeRig = {
      root,
      leanPivot,
      wheeliePivot,
      frontWheel,
      frontWheelSteer,
      rearWheel,
      handlebarPivot,
      brakeLightMat,
      nitroFlameL,
      nitroFlameR,
      riderGroup,
      headlightGlow,
      cockpitAnchor,
    };

    const meta: LoadedBikeMeta = {
      fileName: file.name,
      meshCount: meshes.length,
      frontWheelName: frontWheelNode ? (frontWheelNode as THREE.Object3D).name || 'Auto-Front' : null,
      rearWheelName: rearWheelNode ? (rearWheelNode as THREE.Object3D).name || 'Auto-Rear' : null,
      handlebarName: handlebarNode ? (handlebarNode as THREE.Object3D).name || 'Auto-Steer' : null,
      rearAxleLocalZ: rearAxleZ,
      wheelRadius: rearAxleY,
      normalizedLengthM: targetLengthM,
      flipped180: flip180,
    };

    const dispose = () => {
      rawScene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mat) => mat.dispose());
          } else {
            m.material?.dispose();
          }
        }
      });
      shadowGeo.dispose();
      shadowMat.dispose();
      flameGeo.dispose();
      flameMat.dispose();
      brakeLightMat.dispose();
      hlGeo.dispose();
    };

    return { rig, meta, dispose };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
