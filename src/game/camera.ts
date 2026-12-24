import * as THREE from 'three';
import type { CameraMode, MapId } from './config';
import { roadCenterX, roadHeadingYaw, roadHeightAt } from './roadMath';
import { msToKmh, type RunState } from './rules';

export interface CameraRigState {
  currentPos: THREE.Vector3;
  currentLook: THREE.Vector3;
  targetPos: THREE.Vector3;
  targetLook: THREE.Vector3;
  trauma: number;
}

export function createCameraRigState(): CameraRigState {
  return {
    currentPos: new THREE.Vector3(0, 2.4, 5.5),
    currentLook: new THREE.Vector3(0, 1.1, -18),
    targetPos: new THREE.Vector3(),
    targetLook: new THREE.Vector3(),
    trauma: 0,
  };
}

/**
 * Dynamic Projeto Grau + high-speed camera controller:
 * - Close immersive framing directly behind the bike heading (straight on straights & curves)
 * - Pulls backward & widens FOV dynamically with speed
 * - Swings slightly outside the apex & banks into turns when actively leaning/drifting
 * - Applies decaying trauma^2 shake on crashes, flips, and near-misses
 */
export function updateDynamicCamera(
  camera: THREE.PerspectiveCamera,
  rig: CameraRigState,
  state: RunState,
  mapId: MapId,
  cameraMode: CameraMode,
  cockpitWorldPos: THREE.Vector3,
  dt: number
): void {
  const cx = roadCenterX(state.z, mapId);
  const ry = roadHeightAt(state.z, mapId);
  const yaw = roadHeadingYaw(state.z, mapId);
  const bx = cx + state.laneOffset;
  const speedKmh = msToKmh(state.speedMs);
  const speedFactor = Math.min(1, speedKmh / 260);
  const wheelieRatio = Math.min(1, Math.max(0, state.wheelieAngleDeg / 55));

  // Dynamic FOV widening with speed & nitro boost
  const baseFov = cameraMode === 'cockpit' ? 75 : cameraMode === 'cinematic' ? 68 : 60;
  const targetFov = baseFov + speedFactor * 18 + (state.nitroActive ? 9 : 0) + wheelieRatio * 4;
  camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7.5, dt);
  camera.updateProjectionMatrix();

  if (cameraMode === 'cockpit') {
    rig.currentPos.copy(cockpitWorldPos);
    const aheadZ = state.z - 28;
    rig.currentLook.set(
      roadCenterX(aheadZ, mapId) + state.laneOffset * 0.92,
      roadHeightAt(aheadZ, mapId) + 1.15 + wheelieRatio * 2.1,
      aheadZ
    );
    camera.position.copy(rig.currentPos);
    camera.lookAt(rig.currentLook);
    camera.rotation.z += state.leanRad * 0.36;
  } else if (cameraMode === 'cinematic') {
    const lookZ = state.z - 20;
    const pullZ = 3.95 + speedFactor * 1.1;
    rig.targetPos.set(
      bx + Math.sin(yaw) * pullZ + state.leanRad * 2.2 + 1.2 - wheelieRatio * 0.4,
      ry + 1.26 - Math.abs(state.leanRad) * 0.22 - wheelieRatio * 0.28,
      state.z + Math.cos(yaw) * pullZ
    );
    rig.targetLook.set(
      roadCenterX(lookZ, mapId) + state.laneOffset * 0.9,
      roadHeightAt(lookZ, mapId) + 1.28 + wheelieRatio * 0.55,
      lookZ
    );
    rig.currentPos.lerp(rig.targetPos, 1 - Math.exp(-9.0 * dt));
    rig.currentLook.lerp(rig.targetLook, 1 - Math.exp(-10.5 * dt));
    camera.position.copy(rig.currentPos);
    camera.lookAt(rig.currentLook);
    camera.rotation.z += state.leanRad * 0.19;
  } else {
    // Close Projeto Grau chase cam aligned strictly behind the bike tangent so it never looks crooked
    const lookZ = state.z - 22 - speedFactor * 6;
    const pullBackZ = 4.65 + speedFactor * 1.85 + (state.nitroActive ? 0.65 : 0) - wheelieRatio * 0.45;
    const camHeight = 2.08 + speedFactor * 0.35 - Math.abs(state.leanRad) * 0.22 - wheelieRatio * 0.26;
    rig.targetPos.set(
      bx + Math.sin(yaw) * pullBackZ + state.leanRad * 1.15 + state.driftSlipRad * 0.85,
      ry + camHeight,
      state.z + Math.cos(yaw) * pullBackZ
    );
    rig.targetLook.set(
      roadCenterX(lookZ, mapId) + state.laneOffset * 0.95 - state.leanRad * 1.25,
      roadHeightAt(lookZ, mapId) + 1.05 + wheelieRatio * 0.48,
      lookZ
    );
    rig.currentPos.lerp(rig.targetPos, 1 - Math.exp(-10.0 * dt));
    rig.currentLook.lerp(rig.targetLook, 1 - Math.exp(-12.5 * dt));
    camera.position.copy(rig.currentPos);
    camera.lookAt(rig.currentLook);
    camera.rotation.z += state.leanRad * 0.15;
  }

  // Decaying trauma^2 camera shake on crash, flip-over & near-miss
  if (rig.trauma > 0) {
    const shake = rig.trauma * rig.trauma;
    camera.position.x += (Math.random() - 0.5) * shake * 0.58;
    camera.position.y += (Math.random() - 0.5) * shake * 0.48;
    camera.rotation.z += (Math.random() - 0.5) * shake * 0.065;
    rig.trauma = Math.max(0, rig.trauma - dt * 2.1);
  }
}
