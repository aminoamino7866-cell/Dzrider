import { MAPS, type MapId } from './config';

/**
 * Computes the horizontal centerline offset X of the Algerian highway at world Z.
 * Note: Player travels toward negative Z (forward into screen).
 */
export function roadCenterX(z: number, mapId: MapId): number {
  const m = MAPS[mapId];
  return (
    Math.sin(z * m.curveFreqA) * m.curveAmpA +
    Math.sin(z * m.curveFreqB + 1.15) * m.curveAmpB
  );
}

/**
 * Derivative dX/dZ of roadCenterX for orienting vehicles, gantries, and guardrails
 * smoothly along the highway curve.
 */
export function roadSlopeX(z: number, mapId: MapId): number {
  const m = MAPS[mapId];
  return (
    Math.cos(z * m.curveFreqA) * m.curveAmpA * m.curveFreqA +
    Math.cos(z * m.curveFreqB + 1.15) * m.curveAmpB * m.curveFreqB
  );
}

/**
 * Yaw angle (in radians) facing forward (-Z direction) tangent to the road curve.
 */
export function roadHeadingYaw(z: number, mapId: MapId): number {
  const dxDz = roadSlopeX(z, mapId);
  return Math.atan2(dxDz, 1);
}

/**
 * Computes the vertical road elevation Y at world Z.
 * Gentle rolling Mediterranean cliffs, desert dunes, and Atlas mountain grades.
 */
export function roadHeightAt(z: number, mapId: MapId): number {
  const m = MAPS[mapId];
  return (
    Math.sin(z * m.hillFreqA) * m.hillAmpA +
    Math.cos(z * m.hillFreqB + 0.6) * m.hillAmpB
  );
}

/**
 * Derivative dY/dZ of roadHeightAt for bike and vehicle pitch grounding.
 */
export function roadSlopeY(z: number, mapId: MapId): number {
  const m = MAPS[mapId];
  return (
    Math.cos(z * m.hillFreqA) * m.hillAmpA * m.hillFreqA -
    Math.sin(z * m.hillFreqB + 0.6) * m.hillAmpB * m.hillFreqB
  );
}

/**
 * Smoothly blends road height into surrounding natural terrain height at lateral offset `dx`.
 */
export function terrainHeightAt(x: number, z: number, mapId: MapId): number {
  const cx = roadCenterX(z, mapId);
  const ry = roadHeightAt(z, mapId);
  const dx = x - cx;
  const absDx = Math.abs(dx);
  const roadEdge = MAPS[mapId].roadWidth * 0.5 + 1.8;

  if (absDx <= roadEdge) {
    return ry - 0.14;
  }

  const blend = Math.min(1, (absDx - roadEdge) / 14);
  const smooth = blend * blend * (3 - 2 * blend);
  const distFromEdge = absDx - roadEdge;

  if (mapId === 'oran' || mapId === 'corniche') {
    if (dx > 0) {
      // Right side slopes gently down to the Mediterranean sea level (Y = -9.5)
      const drop = Math.min(1, distFromEdge / 28);
      return ry - 0.2 - drop * drop * 11.2;
    }
    // Left side rises into rolling Mediterranean Kabylie hills (never a sheer wall!)
    const hillside = Math.min(34, Math.pow(distFromEdge, 0.78) * 1.15);
    const ridgeNoise =
      Math.sin(z * 0.015 + x * 0.025) * 4.2 +
      Math.cos(z * 0.036 - x * 0.018) * 2.1;
    return ry - 0.15 + smooth * (hillside + ridgeNoise * 0.55);
  }

  if (mapId === 'hoggar') {
    // Sweeping Sahara dunes rising gracefully on both sides
    const duneA = Math.sin(z * 0.012 + x * 0.020) * 6.2;
    const duneB = Math.cos(z * 0.025 - x * 0.016) * 3.5;
    const rise = Math.min(distFromEdge * 0.16, 18);
    return ry - 0.2 + smooth * (rise + duneA * 0.65 + duneB * 0.45);
  }

  // Constantine & Chifa gorges: realistic layered limestone slopes & valley drop
  if (dx > 0 && distFromEdge < 55) {
    const valley = Math.sin((distFromEdge / 55) * Math.PI) * 14;
    const crag = Math.sin(z * 0.028 + x * 0.038) * 2.2;
    return ry - 0.2 - smooth * (valley - crag * 0.5);
  }
  const slopeRise = Math.min(38, Math.pow(distFromEdge, 0.80) * 1.22);
  const cragNoise =
    Math.sin(z * 0.019 + x * 0.031) * 4.6 +
    Math.cos(z * 0.044 + x * 0.024) * 2.1;
  return ry - 0.15 + smooth * (slopeRise + cragNoise * 0.55);
}
