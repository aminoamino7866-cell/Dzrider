import * as THREE from 'three';
import { BIKES, type BikeId, type MapConfig, type TrafficArchetype, type VinylId } from './config';
import { makeHighwaySignTexture, type GameTextureSet } from './textures';

export interface BikeStyleOptions {
  bodyHex?: number | null;
  vinylId?: VinylId;
}

export interface BikeRig {
  root: THREE.Group;
  leanPivot: THREE.Group;
  wheeliePivot: THREE.Group;
  suspensionPivot?: THREE.Group;
  frontWheel: THREE.Group;
  frontWheelSteer?: THREE.Group;
  rearWheel: THREE.Group;
  handlebarPivot: THREE.Group;
  frontTireShadow?: THREE.Mesh;
  rearTireShadow?: THREE.Mesh;
  wheelRadius?: number;
  brakeLightMat: THREE.MeshStandardMaterial;
  nitroFlameL: THREE.Mesh;
  nitroFlameR: THREE.Mesh;
  riderGroup: THREE.Group;
  headlightGlow: THREE.Mesh;
  cockpitAnchor: THREE.Object3D;
}

export interface TrafficRig {
  root: THREE.Group;
  wheels: THREE.Object3D[];
}

export interface PoliceCarRig {
  root: THREE.Group;
  wheels: THREE.Object3D[];
  lightRedMat: THREE.MeshStandardMaterial;
  lightBlueMat: THREE.MeshStandardMaterial;
}

/**
 * Safely disposes geometries & materials belonging to a BikeRig (skips shared contact shadow texture).
 */
export function disposeBikeRig(rig: BikeRig, preserveTextures = true): void {
  const seenGeo = new Set<THREE.BufferGeometry>();
  const seenMat = new Set<THREE.Material>();
  rig.root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      if (m.geometry && !seenGeo.has(m.geometry)) {
        seenGeo.add(m.geometry);
        m.geometry.dispose();
      }
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) {
        if (!seenMat.has(mat)) {
          seenMat.add(mat);
          if (!preserveTextures && (mat as THREE.MeshStandardMaterial).map) {
            (mat as THREE.MeshStandardMaterial).map?.dispose();
          }
          mat.dispose();
        }
      }
    }
  });
}

/**
 * Extrudes a 2D side-profile THREE.Shape centered on X = 0 so its shape X maps cleanly to Z (front/back)
 * and shape Y maps to world Y (up). Beveled edges eliminate any harsh slab look.
 */
function extrudeSideProfile(
  shape: THREE.Shape,
  widthX: number,
  bevelThickness = 0.025,
  bevelSize = 0.022,
  bevelSegments = 4,
  curveSegments = 18
): THREE.BufferGeometry {
  const depth = Math.max(0.01, widthX - bevelThickness * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments,
    curveSegments,
  });
  // Center extrusion along Z, then rotate +90° around Y so local +X -> -Z (front) or align:
  // With rotateY(-Math.PI/2): local (x, y, z) -> (-z, y, x).
  // So shape.x maps to world +Z (positive = rear, negative = front), shape.y maps to world +Y, depth maps to world X!
  geo.translate(0, 0, -depth * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

interface LoftStation {
  z: number;
  yBot: number;
  yTop: number;
  hw: number;
  topW?: number;    // ratio of hw at top edge (default 0.62)
  botW?: number;    // ratio of hw at bottom edge (default 0.55)
  waistT?: number;  // 0..1 vertical height of widest shoulder (default 0.56)
  crownTop?: number; // extra convex dome height at top center
  crownBot?: number; // extra curve downward at bottom center
  crease?: number;  // subtle sporty horizontal character line pinch (0..0.15)
}

/**
 * Generates a doubly-curved, smoothly tapered organic motorcycle shell from lengthwise stations.
 * Eliminates flat slab/boxy silhouettes so PBR sunset reflections wrap realistically across every angle.
 */
function makeLoftedBody(stations: LoftStation[], ringSegs = 20, smoothCaps = true): THREE.BufferGeometry {
  const n = stations.length;
  const cols = ringSegs + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const sampleStation = (st: LoftStation, u: number): [number, number] => {
    // u in [0, 1] goes clockwise from top-center (0) -> right side (0.25) -> bottom (0.5) -> left (0.75) -> top (1)
    const ang = u * Math.PI * 2;
    const sinA = Math.sin(ang); // +1 right, -1 left
    const cosA = Math.cos(ang); // +1 top, -1 bottom
    const t = cosA * 0.5 + 0.5; // 1 top, 0 bottom

    const topW = st.topW ?? 0.62;
    const botW = st.botW ?? 0.55;
    const waistT = st.waistT ?? 0.56;
    const h = Math.max(0.004, st.yTop - st.yBot);

    // Superellipse width profile that smoothly bulges at waist and pinches into top/bottom crowns
    const signX = sinA >= 0 ? 1 : -1;
    const absSin = Math.abs(sinA);
    let wFactor = Math.pow(absSin, 0.78);
    if (t >= waistT) {
      const k = (t - waistT) / Math.max(0.05, 1 - waistT);
      wFactor *= THREE.MathUtils.lerp(1.0, topW, k * k);
    } else {
      const k = (waistT - t) / Math.max(0.05, waistT);
      wFactor *= THREE.MathUtils.lerp(1.0, botW, k * k);
    }
    if (st.crease) {
      const ridge = Math.exp(-Math.pow((t - 0.66) * 7.0, 2));
      wFactor += st.crease * ridge * absSin;
    }

    const x = signX * st.hw * wFactor;

    const crownTop = st.crownTop ?? h * 0.14;
    const crownBot = st.crownBot ?? h * 0.08;
    const smoothT = t;
    let y = st.yBot + smoothT * h;
    if (cosA > 0) y += crownTop * Math.pow(cosA, 1.8);
    else y -= crownBot * Math.pow(-cosA, 1.8);
    return [x, y];
  };

  for (let i = 0; i < n; i++) {
    const st = stations[i];
    const vCoord = i / Math.max(1, n - 1);
    for (let j = 0; j < cols; j++) {
      const u = j / ringSegs;
      const [x, y] = sampleStation(st, u);
      positions.push(x, y, st.z);
      uvs.push(u, vCoord);
    }
  }

  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < ringSegs; j++) {
      const a = i * cols + j;
      const b = a + 1;
      const c = (i + 1) * cols + j;
      const d = c + 1;
      // Outward winding when stations progress from front (-Z) to rear (+Z)
      indices.push(a, c, b, b, c, d);
    }
  }

  if (smoothCaps) {
    // Rounded nose cap
    const first = stations[0];
    const firstCenterIdx = positions.length / 3;
    const noseExtend = Math.min(0.035, Math.abs((stations[1]?.z ?? first.z) - first.z) * 0.35);
    positions.push(0, (first.yBot + first.yTop) * 0.5, first.z - noseExtend);
    uvs.push(0.5, 0);
    for (let j = 0; j < ringSegs; j++) {
      indices.push(firstCenterIdx, j, j + 1);
    }

    // Rounded tail cap
    const last = stations[n - 1];
    const lastRow = (n - 1) * cols;
    const lastCenterIdx = positions.length / 3;
    const tailExtend = Math.min(0.035, Math.abs(last.z - (stations[n - 2]?.z ?? last.z)) * 0.35);
    positions.push(0, (last.yBot + last.yTop) * 0.5, last.z + tailExtend);
    uvs.push(0.5, 1);
    for (let j = 0; j < ringSegs; j++) {
      indices.push(lastCenterIdx, lastRow + j + 1, lastRow + j);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a realistic curved wrap-around motorcycle windscreen shell (zero flat glass slab look).
 */
function makeCurvedWindscreen(
  rows: { z: number; y: number; hw: number; curveZ: number }[],
  arcSegs = 12
): THREE.BufferGeometry {
  const n = rows.length;
  const cols = arcSegs + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < n; i++) {
    const r = rows[i];
    const v = i / Math.max(1, n - 1);
    for (let j = 0; j < cols; j++) {
      const u = j / arcSegs;
      const t = u * 2 - 1; // -1 left .. +1 right
      const x = t * r.hw;
      const z = r.z + r.curveZ * t * t; // gracefully curves back around rider's sides!
      const y = r.y - 0.025 * t * t;
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < arcSegs; j++) {
      const a = i * cols + j;
      const b = a + 1;
      const c = (i + 1) * cols + j;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a sleek curved tire-hugging motorcycle fender arc.
 */
function makeCurvedFender(
  radius: number,
  width: number,
  startAngle: number,
  endAngle: number,
  arcSegs = 14
): THREE.BufferGeometry {
  const across = 8;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= arcSegs; i++) {
    const v = i / arcSegs;
    const ang = THREE.MathUtils.lerp(startAngle, endAngle, v);
    // Taper slightly near front and rear tips for a real sport fender look
    const tipTaper = 0.72 + 0.28 * Math.sin(v * Math.PI);
    const hw = width * 0.5 * tipTaper;
    const cy = Math.sin(ang) * radius;
    const cz = Math.cos(ang) * radius;

    for (let j = 0; j <= across; j++) {
      const u = j / across;
      const t = u * 2 - 1;
      const x = t * hw;
      const drop = 0.048 * t * t;
      const rLocal = radius - drop;
      positions.push(x, Math.sin(ang) * rLocal, Math.cos(ang) * rLocal);
      uvs.push(u, v);
      void cy;
      void cz;
    }
  }
  const cols = across + 1;
  for (let i = 0; i < arcSegs; i++) {
    for (let j = 0; j < across; j++) {
      const a = i * cols + j;
      const b = a + 1;
      const c = (i + 1) * cols + j;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a realistic sculpted motorcycle tire + dished alloy rim using LatheGeometry profiles,
 * curved split-Y racing spokes, floating wave brake discs, and anodized hub.
 */
function makeSculptedWheel(
  radius: number,
  width: number,
  rimColor: number,
  rimMetallic: number,
  rimRoughness: number,
  isKnobby = false,
  dualDisc = false
): THREE.Group {
  const g = new THREE.Group();
  const halfW = width * 0.5;
  const beadR = radius * 0.67;

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x14171b,
    bumpMap: getTireTreadBump(),
    bumpScale: 0.018,
    roughness: 0.90,
    metalness: 0.04,
  });
  const rimMat = new THREE.MeshPhysicalMaterial({
    color: rimColor,
    roughness: Math.min(0.14, rimRoughness),
    metalness: Math.max(0.88, rimMetallic),
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 2.15,
  });
  const discMat = new THREE.MeshStandardMaterial({
    color: 0xc2cbd4,
    bumpMap: getBrushedDiscBump(),
    bumpScale: 0.008,
    roughness: 0.19,
    metalness: 0.96,
    envMapIntensity: 1.8,
  });
  const carrierMat = new THREE.MeshStandardMaterial({
    color: 0x1f242c,
    roughness: 0.42,
    metalness: 0.84,
  });

  // 1. Curved sport-touring tire profile via LatheGeometry (axis Y -> rotated Z for X axle)
  const tireProfile: THREE.Vector2[] = [
    new THREE.Vector2(beadR, -halfW * 0.78),
    new THREE.Vector2(radius * 0.79, -halfW * 0.96),
    new THREE.Vector2(radius * 0.92, -halfW * 0.86),
    new THREE.Vector2(radius * 0.985, -halfW * 0.42),
    new THREE.Vector2(radius, 0),
    new THREE.Vector2(radius * 0.985, halfW * 0.42),
    new THREE.Vector2(radius * 0.92, halfW * 0.86),
    new THREE.Vector2(radius * 0.79, halfW * 0.96),
    new THREE.Vector2(beadR, halfW * 0.78),
    new THREE.Vector2(beadR * 0.97, 0),
    new THREE.Vector2(beadR, -halfW * 0.78),
  ];
  const tireGeo = new THREE.LatheGeometry(tireProfile, 32);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  g.add(tire);

  // 2. Dished alloy rim barrel with bright machined outer lip (iconic T-MAX blue rim band!)
  const rimProfile: THREE.Vector2[] = [
    new THREE.Vector2(beadR * 1.01, -halfW * 0.76),
    new THREE.Vector2(beadR * 1.015, -halfW * 0.62),
    new THREE.Vector2(beadR * 0.91, -halfW * 0.56),
    new THREE.Vector2(beadR * 0.88, 0),
    new THREE.Vector2(beadR * 0.91, halfW * 0.56),
    new THREE.Vector2(beadR * 1.015, halfW * 0.62),
    new THREE.Vector2(beadR * 1.01, halfW * 0.76),
    new THREE.Vector2(beadR * 0.93, halfW * 0.72),
    new THREE.Vector2(beadR * 0.84, halfW * 0.42),
    new THREE.Vector2(beadR * 0.84, -halfW * 0.42),
    new THREE.Vector2(beadR * 0.93, -halfW * 0.72),
    new THREE.Vector2(beadR * 1.01, -halfW * 0.76),
  ];
  const rimGeo = new THREE.LatheGeometry(rimProfile, 32);
  rimGeo.rotateZ(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.castShadow = true;
  g.add(rim);

  // 2b. Crisp outer racing-blue rim-lip stripe rings so blue pops vividly from side & rear chase angles
  const lipStripeGeo = new THREE.TorusGeometry(beadR * 0.99, radius * 0.022, 8, 32);
  lipStripeGeo.rotateY(Math.PI / 2);
  for (const s of [-1, 1]) {
    const lipStripe = new THREE.Mesh(lipStripeGeo, rimMat);
    lipStripe.position.x = s * (halfW * 0.78);
    g.add(lipStripe);
  }

  // 3. Sculpted central wheel hub
  const hubProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.025, -halfW * 0.70),
    new THREE.Vector2(radius * 0.19, -halfW * 0.62),
    new THREE.Vector2(radius * 0.22, -halfW * 0.30),
    new THREE.Vector2(radius * 0.20, 0),
    new THREE.Vector2(radius * 0.22, halfW * 0.30),
    new THREE.Vector2(radius * 0.19, halfW * 0.62),
    new THREE.Vector2(0.025, halfW * 0.70),
  ];
  const hubGeo = new THREE.LatheGeometry(hubProfile, 20);
  hubGeo.rotateZ(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, rimMat);
  g.add(hub);

  // 4. Five curved Y-split racing spokes using TubeGeometry
  const spokeCount = 5;
  for (let i = 0; i < spokeCount; i++) {
    const baseAng = (i / spokeCount) * Math.PI * 2;
    for (const branch of [-1, 1]) {
      const tipAng = baseAng + branch * 0.22;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, Math.sin(baseAng) * radius * 0.16, Math.cos(baseAng) * radius * 0.16),
        new THREE.Vector3(branch * width * 0.08, Math.sin(baseAng + branch * 0.09) * radius * 0.39, Math.cos(baseAng + branch * 0.09) * radius * 0.39),
        new THREE.Vector3(branch * width * 0.05, Math.sin(tipAng) * beadR * 0.90, Math.cos(tipAng) * beadR * 0.90),
      ]);
      const spoke = new THREE.Mesh(new THREE.TubeGeometry(curve, 6, radius * 0.044, 6, false), rimMat);
      g.add(spoke);
    }
  }

  // 5. Floating ventilated brake disc(s) + dark anodized inner carrier
  const discRingGeo = new THREE.RingGeometry(radius * 0.34, radius * 0.49, 28);
  const carrierRingGeo = new THREE.RingGeometry(radius * 0.18, radius * 0.35, 16);
  discRingGeo.rotateY(Math.PI / 2);
  carrierRingGeo.rotateY(Math.PI / 2);
  const sides = dualDisc ? [-1, 1] : [1];
  for (const s of sides) {
    const rotorMat = discMat.clone();
    rotorMat.side = THREE.DoubleSide;
    const rotor = new THREE.Mesh(discRingGeo, rotorMat);
    rotor.position.x = s * (halfW * 0.72);
    g.add(rotor);

    const carMat = carrierMat.clone();
    carMat.side = THREE.DoubleSide;
    const carrier = new THREE.Mesh(carrierRingGeo, carMat);
    carrier.position.x = s * (halfW * 0.71);
    g.add(carrier);
  }

  if (isKnobby) {
    const knobShape = new THREE.Shape();
    knobShape.moveTo(-0.025, -0.015);
    knobShape.lineTo(0.025, -0.015);
    knobShape.lineTo(0.02, 0.022);
    knobShape.lineTo(-0.02, 0.022);
    knobShape.closePath();
    const treadGeo = extrudeSideProfile(knobShape, width * 0.86, 0.006, 0.006, 1, 2);
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      const tread = new THREE.Mesh(treadGeo, tireMat);
      tread.position.set(0, Math.sin(ang) * radius * 0.985, Math.cos(ang) * radius * 0.985);
      tread.rotation.x = -ang + Math.PI * 0.5;
      g.add(tread);
    }
  }

  return g;
}

let _plasticGrainBump: THREE.CanvasTexture | null = null;
function getPlasticGrainBump(): THREE.CanvasTexture {
  if (_plasticGrainBump) return _plasticGrainBump;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  let seed = 4421;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 112 + rand() * 38;
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  _plasticGrainBump = tex;
  return tex;
}

let _tireTreadBump: THREE.CanvasTexture | null = null;
function getTireTreadBump(): THREE.CanvasTexture {
  if (_tireTreadBump) return _tireTreadBump;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#9a9a9a';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#181818';
  ctx.lineWidth = 4;
  for (let y = -16; y < size + 16; y += 18) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size * 0.46, y + 14);
    ctx.moveTo(size, y);
    ctx.lineTo(size * 0.54, y + 14);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  _tireTreadBump = tex;
  return tex;
}

let _brushedDiscBump: THREE.CanvasTexture | null = null;
function getBrushedDiscBump(): THREE.CanvasTexture {
  if (_brushedDiscBump) return _brushedDiscBump;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#888888';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#404040';
  ctx.lineWidth = 2;
  for (let r = 20; r < 62; r += 4) {
    ctx.beginPath();
    ctx.arc(64, 64, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  _brushedDiscBump = tex;
  return tex;
}

function makeQuiltedSeatTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#181b20';
  ctx.fillRect(0, 0, 256, 256);
  const step = 32;
  for (let y = 0; y < 256; y += step) {
    for (let x = 0; x < 256; x += step) {
      const grad = ctx.createRadialGradient(x + step * 0.5, y + step * 0.5, 2, x + step * 0.5, y + step * 0.5, step * 0.72);
      grad.addColorStop(0, '#30363f');
      grad.addColorStop(0.75, '#171a1f');
      grad.addColorStop(1, '#090b0e');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(x + step * 0.5, y);
      ctx.lineTo(x + step, y + step * 0.5);
      ctx.lineTo(x + step * 0.5, y + step);
      ctx.lineTo(x, y + step * 0.5);
      ctx.closePath();
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeVmsTailBadgeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#13161b';
  ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = '#f2f4f7';
  ctx.font = 'bold 54px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('VMS', 128, 50);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds high-craft, photo-matched 3D Algerian motorcycles & scooters:
 * - tmax (Photo 4): Yamaha T-MAX 560 matte black + electric blue rims + tall windscreen + open wheel arches
 * - sym_symphony (Photo 1): SYM Symphony ST Nardo grey + chrome V-grille + red grips + tall 16" wheels
 * - cuxi (Photo 2): Yamaha Cuxi 115 cement grey + retro square headlight + amber blinkers + quilted diamond seat
 * - vms_driver (Photo 3): VMS Driver gloss black + silver lower accents + exposed CVT/shock + tail tidy
 * Local forward direction is -Z, grounded strictly at Y = 0 (bottom of tires).
 */
export function buildMotorcycle(
  bikeId: BikeId,
  contactShadowMap: THREE.Texture,
  style?: BikeStyleOptions
): BikeRig {
  const spec = BIKES[bikeId];
  const activeBodyHex = style?.bodyHex ?? spec.bodyHex;
  const activeVinyl: VinylId = style?.vinylId ?? 'none';
  const isTmax = bikeId === 'tmax';
  const isSym = bikeId === 'sym_symphony';
  const isCuxi = bikeId === 'cuxi';
  const isVms = bikeId === 'vms_driver';
  const isSuper = bikeId === 'superbike';
  const isRally = bikeId === 'rally';
  const root = new THREE.Group();

  // Strong multi-layer grounded contact shadow (chassis AO + tight front/rear tire contact patches)
  const shadowGeo = new THREE.PlaneGeometry(1.38, 2.85);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowMap,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.position.y = 0.022;
  root.add(shadowMesh);

  const tireShadowGeo = new THREE.PlaneGeometry(0.56, 1.05);
  tireShadowGeo.rotateX(-Math.PI / 2);
  const frontTireShadow = new THREE.Mesh(
    tireShadowGeo,
    new THREE.MeshBasicMaterial({ map: contactShadowMap, transparent: true, opacity: 0.88, depthWrite: false })
  );
  const rearTireShadow = new THREE.Mesh(
    tireShadowGeo,
    new THREE.MeshBasicMaterial({ map: contactShadowMap, transparent: true, opacity: 0.90, depthWrite: false })
  );
  frontTireShadow.position.y = 0.026;
  rearTireShadow.position.y = 0.026;
  root.add(frontTireShadow);
  root.add(rearTireShadow);

  const leanPivot = new THREE.Group();
  root.add(leanPivot);

  // Authentic wheel radii & wheelbases per real scooter photo
  const wheelRadius =
    isRally ? 0.36
    : isSym ? 0.34
    : isSuper ? 0.33
    : isTmax ? 0.32
    : isVms ? 0.285
    : 0.24; // Cuxi chunky compact wheels
  const frontAxleZ =
    isTmax ? -0.82
    : isSym ? -0.70
    : isVms ? -0.68
    : isCuxi ? -0.58
    : isSuper ? -0.74
    : -0.80;
  const rearAxleZ =
    isTmax ? 0.80
    : isSym ? 0.68
    : isVms ? 0.66
    : isCuxi ? 0.58
    : isSuper ? 0.72
    : 0.76;

  frontTireShadow.position.z = frontAxleZ;
  rearTireShadow.position.z = rearAxleZ;

  // Pivot wheelie strictly around real rear axle contact center
  const wheeliePivot = new THREE.Group();
  wheeliePivot.position.set(0, wheelRadius, rearAxleZ);
  leanPivot.add(wheeliePivot);

  // Suspension spring-damper group absorbs wheelie landings & high-speed chassis vibrations
  const suspensionPivot = new THREE.Group();
  wheeliePivot.add(suspensionPivot);

  const localFrame = new THREE.Group();
  localFrame.position.set(0, -wheelRadius, -rearAxleZ);
  suspensionPivot.add(localFrame);

  // Calibrated real PBR materials: satin matte-black, grained ABS plastic, reflective windscreen & deep metallic rims
  const plasticGrain = getPlasticGrainBump();
  const isCustomColor = style?.bodyHex != null;
  const bodyPaint = new THREE.MeshPhysicalMaterial({
    color: activeBodyHex,
    bumpMap: isTmax && !isCustomColor ? plasticGrain : null,
    bumpScale: isTmax && !isCustomColor ? 0.005 : 0,
    roughness: isTmax && !isCustomColor ? 0.22 : 0.08,
    metalness: isTmax && !isCustomColor ? 0.55 : 0.88,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    reflectivity: 0.95,
    envMapIntensity: 2.6,
  });
  const accentPaint = new THREE.MeshPhysicalMaterial({
    color: spec.accentHex,
    roughness: 0.10,
    metalness: 0.92,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 2.8,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: spec.trimHex,
    roughness: isSym ? 0.22 : 0.52,
    metalness: isSym ? 0.88 : 0.32,
  });
  const matteBlackMat = new THREE.MeshStandardMaterial({
    color: 0x16191e,
    bumpMap: plasticGrain,
    bumpScale: 0.015,
    roughness: 0.82,
    metalness: 0.12,
  });
  const darkMetal = new THREE.MeshStandardMaterial({
    color: 0x171b21,
    roughness: 0.36,
    metalness: 0.85,
  });
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0x7e8896,
    roughness: 0.22,
    metalness: 0.94,
    envMapIntensity: 1.7,
  });
  const goldForkMat = new THREE.MeshStandardMaterial({
    color: isTmax || isSym || isVms || isCuxi ? 0x1e232a : 0xd4a441,
    roughness: 0.22,
    metalness: 0.90,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.10,
    metalness: 0.98,
    envMapIntensity: 2.0,
  });
  const seatMat = new THREE.MeshStandardMaterial({
    color: isSym ? 0x7b4548 : 0x13161b, // Burgundy/maroon seat cover feel on SYM Symphony
    map: isCuxi ? makeQuiltedSeatTexture() : null,
    bumpMap: isCuxi ? null : plasticGrain,
    bumpScale: 0.008,
    roughness: isCuxi ? 0.62 : 0.86,
    metalness: 0.04,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: isTmax ? 0x8ea6c2 : 0xd0e8ff,
    roughness: 0.04,
    metalness: 0.10,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    reflectivity: 1.0,
    envMapIntensity: 2.2,
    transparent: true,
    opacity: isTmax ? 0.44 : 0.42,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const fenderMat = bodyPaint.clone();
  fenderMat.side = THREE.DoubleSide;
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0xea580c,
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });
  const clearLensMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    emissive: 0xe2e8f0,
    emissiveIntensity: 0.45,
    roughness: 0.1,
    metalness: 0.4,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xf8fbff,
    emissive: isCuxi ? 0xfff0c8 : 0xdbeafe,
    emissiveIntensity: 3.2,
    roughness: 0.1,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: 0xff2222,
    emissiveIntensity: 1.85,
    roughness: 0.22,
  });

  // Wheels matching each attached photograph
  const rimHex = isTmax ? spec.accentHex : 0x12151a;
  const rimMet = isTmax ? 0.92 : 0.65;
  const rimRgh = isTmax ? 0.18 : 0.26;
  const frontW = isSym ? 0.105 : isCuxi ? 0.14 : isVms ? 0.135 : 0.14;
  const rearW = isSym ? 0.125 : isCuxi ? 0.155 : isVms ? 0.185 : 0.20;

  const frontWheelSteer = new THREE.Group();
  frontWheelSteer.position.set(0, wheelRadius, frontAxleZ);
  localFrame.add(frontWheelSteer);

  const frontWheel = makeSculptedWheel(wheelRadius, frontW, rimHex, rimMet, rimRgh, isRally, isTmax || isSuper);
  frontWheelSteer.add(frontWheel);

  const rearWheel = makeSculptedWheel(wheelRadius, rearW, rimHex, rimMet, rimRgh, isRally, false);
  rearWheel.position.set(0, wheelRadius, rearAxleZ);
  localFrame.add(rearWheel);

  // Subtle red front axle slider on SYM Symphony (Photo 1 detail!)
  if (isSym) {
    const slider = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 0.24, 12).rotateZ(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.28, metalness: 0.72 })
    );
    frontWheelSteer.add(slider);
  }

  // Rear swingarm / CVT housing per archetype
  if (isTmax) {
    // Photo 4: long horizontal black belt-drive swingarm & visible circular clutch cover
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.15, wheelRadius + 0.04, 0.16),
      new THREE.Vector3(-0.155, wheelRadius + 0.02, 0.48),
      new THREE.Vector3(-0.155, wheelRadius, rearAxleZ),
    ]);
    localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(armCurve, 10, 0.056, 10, false), darkMetal));

    const rArm = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.145, wheelRadius + 0.05, 0.18),
      new THREE.Vector3(0.15, wheelRadius + 0.02, 0.48),
      new THREE.Vector3(0.15, wheelRadius, rearAxleZ),
    ]);
    localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(rArm, 10, 0.036, 8, false), darkMetal));

    // Exposed circular crankcase clutch cover + silver ring (exact Photo 4 side detail!)
    const clutch = new THREE.Mesh(
      new THREE.CylinderGeometry(0.115, 0.115, 0.08, 22).rotateZ(Math.PI / 2),
      darkMetal
    );
    clutch.position.set(-0.15, wheelRadius + 0.06, 0.06);
    localFrame.add(clutch);
    const clutchRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.105, 0.011, 8, 24).rotateY(Math.PI / 2),
      titaniumMat
    );
    clutchRing.position.set(-0.192, wheelRadius + 0.06, 0.06);
    localFrame.add(clutchRing);
  } else {
    // Silver/aluminum CVT transmission case on left + twin shock absorber on VMS/SYM/Cuxi
    const cvtCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.13, wheelRadius + 0.02, 0.14),
      new THREE.Vector3(-0.14, wheelRadius + 0.01, rearAxleZ * 0.65),
      new THREE.Vector3(-0.13, wheelRadius, rearAxleZ),
    ]);
    localFrame.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(cvtCurve, 10, isVms ? 0.068 : 0.052, 10, false),
        isVms ? chromeMat : darkMetal
      )
    );
    // Rear coil-over shock absorber (super prominent in Photo 3 VMS Driver!)
    const shockCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.125, wheelRadius + 0.04, rearAxleZ - 0.05),
      new THREE.Vector3(-0.125, wheelRadius + 0.34, rearAxleZ - 0.18),
    ]);
    localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(shockCurve, 6, 0.026, 8, false), matteBlackMat));
  }

  let headlightGlow: THREE.Mesh;

  if (isTmax) {
    // ── PHOTO 4: YAMAHA T-MAX 560 — SLEEK SCULPTED MAXI-SCOOTER ──
    // 1. Slimmer athletic V-waist center tunnel keeping BOTH wheel arches wide open!
    const tunnelGeo = makeLoftedBody([
      { z: -0.54, yBot: 0.36, yTop: 0.72, hw: 0.145, topW: 0.70, botW: 0.44, crease: 0.08 },
      { z: -0.30, yBot: 0.29, yTop: 0.64, hw: 0.175, topW: 0.74, botW: 0.56, crease: 0.09 },
      { z: -0.02, yBot: 0.29, yTop: 0.53, hw: 0.18, topW: 0.78, botW: 0.60, crease: 0.09 },
      { z: 0.26, yBot: 0.34, yTop: 0.61, hw: 0.185, topW: 0.76, botW: 0.54, crease: 0.10 },
      { z: 0.48, yBot: 0.43, yTop: 0.70, hw: 0.165, topW: 0.68, botW: 0.46, crease: 0.08 },
    ], 22);
    const tShell = new THREE.Mesh(tunnelGeo, bodyPaint);
    tShell.castShadow = true;
    localFrame.add(tShell);

    // 2. Sharp angular forward-raked aerodynamic nose cowl (exact Photo 4 hawk-like profile!)
    const noseGeo = makeLoftedBody([
      { z: -1.04, yBot: 0.76, yTop: 0.87, hw: 0.065, topW: 0.52, botW: 0.38, crownTop: 0.02 },
      { z: -0.88, yBot: 0.69, yTop: 1.00, hw: 0.18, topW: 0.66, botW: 0.46, crease: 0.12, crownTop: 0.03 },
      { z: -0.68, yBot: 0.63, yTop: 1.13, hw: 0.225, topW: 0.70, botW: 0.52, crease: 0.13, crownTop: 0.04 },
      { z: -0.48, yBot: 0.62, yTop: 1.08, hw: 0.205, topW: 0.72, botW: 0.56, crease: 0.10 },
      { z: -0.36, yBot: 0.66, yTop: 0.92, hw: 0.16, topW: 0.66, botW: 0.50 },
    ], 24);
    const noseShell = new THREE.Mesh(noseGeo, bodyPaint);
    noseShell.castShadow = true;
    localFrame.add(noseShell);

    // Flush-hugging layered T-MAX side "boomerang" trims (NO world-origin Y scale!)
    for (const sx of [-1, 1]) {
      const boomCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx * 0.205, 0.94, -0.62),
        new THREE.Vector3(sx * 0.195, 0.66, -0.26),
        new THREE.Vector3(sx * 0.185, 0.52, 0.04),
        new THREE.Vector3(sx * 0.195, 0.68, 0.36),
        new THREE.Vector3(sx * 0.155, 0.85, 0.74),
      ]);
      localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(boomCurve, 18, 0.020, 8, false), darkMetal));

      const pinCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx * 0.214, 0.86, -0.54),
        new THREE.Vector3(sx * 0.204, 0.62, -0.20),
        new THREE.Vector3(sx * 0.198, 0.56, 0.16),
      ]);
      localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(pinCurve, 12, 0.007, 6, false), accentPaint));
    }

    // 3. Curved wrap-around tall smoked sport windscreen (zero flat glass slab!)
    const screenGeo = makeCurvedWindscreen([
      { z: -0.84, y: 1.02, hw: 0.20, curveZ: 0.11 },
      { z: -0.71, y: 1.24, hw: 0.19, curveZ: 0.10 },
      { z: -0.58, y: 1.44, hw: 0.165, curveZ: 0.085 },
      { z: -0.47, y: 1.59, hw: 0.125, curveZ: 0.055 },
    ], 14);
    localFrame.add(new THREE.Mesh(screenGeo, glassMat));

    // 4. Sculpted doubly-curved dual-tier touring seat (rounded hip bolsters, zero square corners!)
    const seatGeo = makeLoftedBody([
      { z: -0.22, yBot: 0.58, yTop: 0.69, hw: 0.125, topW: 0.72, botW: 0.68, crownTop: 0.025 },
      { z: -0.02, yBot: 0.57, yTop: 0.72, hw: 0.18, topW: 0.78, botW: 0.74, crownTop: 0.03 },
      { z: 0.18, yBot: 0.60, yTop: 0.76, hw: 0.195, topW: 0.80, botW: 0.76, crownTop: 0.035 },
      { z: 0.30, yBot: 0.68, yTop: 0.89, hw: 0.18, topW: 0.78, botW: 0.72, crownTop: 0.035 },
      { z: 0.54, yBot: 0.75, yTop: 0.92, hw: 0.155, topW: 0.74, botW: 0.68, crownTop: 0.025 },
      { z: 0.78, yBot: 0.83, yTop: 0.93, hw: 0.10, topW: 0.65, botW: 0.58, crownTop: 0.02 },
    ], 22);
    const seatMesh = new THREE.Mesh(seatGeo, seatMat);
    seatMesh.castShadow = true;
    localFrame.add(seatMesh);

    // 5. Sleek pinched aero tail cowl (flows organically from hips to sharp rear point!)
    const tailGeo = makeLoftedBody([
      { z: 0.26, yBot: 0.56, yTop: 0.76, hw: 0.21, topW: 0.76, botW: 0.50, crease: 0.11 },
      { z: 0.50, yBot: 0.64, yTop: 0.84, hw: 0.20, topW: 0.74, botW: 0.46, crease: 0.12 },
      { z: 0.76, yBot: 0.73, yTop: 0.91, hw: 0.165, topW: 0.68, botW: 0.42, crease: 0.09 },
      { z: 0.96, yBot: 0.81, yTop: 0.95, hw: 0.11, topW: 0.62, botW: 0.38 },
      { z: 1.09, yBot: 0.88, yTop: 0.95, hw: 0.052, topW: 0.50, botW: 0.32 },
    ], 22);
    const tailMesh = new THREE.Mesh(tailGeo, bodyPaint);
    tailMesh.castShadow = true;
    localFrame.add(tailMesh);

    // Sculpted passenger grab rails hugging the pinched tail
    for (const gx of [-1, 1]) {
      const grab = new THREE.CatmullRomCurve3([
        new THREE.Vector3(gx * 0.165, 0.84, 0.48),
        new THREE.Vector3(gx * 0.175, 0.92, 0.74),
        new THREE.Vector3(gx * 0.115, 0.94, 0.96),
      ]);
      localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(grab, 10, 0.015, 8, false), darkMetal));
    }

    // Minimalist floating rear tail-tidy bracket + rear tire hugger fender
    const tidy = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.82, 0.96),
      new THREE.Vector3(0, 0.67, 1.15),
      new THREE.Vector3(0, 0.54, 1.22),
    ]);
    localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(tidy, 8, 0.018, 8, false), darkMetal));
    const rearHugger = new THREE.Mesh(makeCurvedFender(wheelRadius + 0.032, 0.21, 1.05, 2.15, 12), matteBlackMat);
    rearHugger.position.set(0, wheelRadius, rearAxleZ);
    rearHugger.material.side = THREE.DoubleSide;
    localFrame.add(rearHugger);

    // Sculpted curved front fender hugging the tire arc
    const fMesh = new THREE.Mesh(makeCurvedFender(wheelRadius + 0.028, 0.175, 0.78, 2.38, 14), fenderMat);
    frontWheelSteer.add(fMesh);

    // Twin sleek swept LED eye headlights + T-shaped signature T-MAX 560 LED tail blades!
    const hlCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.17, 0.86, -0.92),
      new THREE.Vector3(-0.07, 0.81, -0.98),
      new THREE.Vector3(0.07, 0.81, -0.98),
      new THREE.Vector3(0.17, 0.86, -0.92),
    ]);
    headlightGlow = new THREE.Mesh(new THREE.TubeGeometry(hlCurve, 14, 0.022, 8, false), headlightMat);
    localFrame.add(headlightGlow);

    const tBar = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.115, 0.915, 0.98),
      new THREE.Vector3(0, 0.935, 1.06),
      new THREE.Vector3(0.115, 0.915, 0.98),
    ]);
    const tStem = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.93, 1.05),
      new THREE.Vector3(0, 0.855, 1.04),
    ]);
    localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(tBar, 12, 0.015, 8, false), brakeLightMat));
    localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(tStem, 6, 0.014, 8, false), brakeLightMat));
  } else if (isSym) {
    // ── PHOTO 1: SYM SYMPHONY ST — SCULPTED NARDO GREY CITY SCOOTER ──
    // Rounded step-through floorboard deck
    const floorGeo = makeLoftedBody([
      { z: -0.40, yBot: 0.22, yTop: 0.34, hw: 0.17, topW: 0.90, botW: 0.72, crownTop: 0.01 },
      { z: -0.06, yBot: 0.22, yTop: 0.33, hw: 0.19, topW: 0.92, botW: 0.78, crownTop: 0.01 },
      { z: 0.24, yBot: 0.23, yTop: 0.35, hw: 0.18, topW: 0.88, botW: 0.72, crownTop: 0.01 },
    ], 18);
    localFrame.add(new THREE.Mesh(floorGeo, matteBlackMat));

    const redMatCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.14, 0.345, -0.22),
      new THREE.Vector3(0.14, 0.345, 0.08),
    ]);
    for (const sx of [-1, 1]) {
      const rm = new THREE.Mesh(new THREE.TubeGeometry(redMatCurve, 4, 0.011, 6, false), accentPaint);
      rm.scale.x = sx;
      localFrame.add(rm);
    }

    // Tall sleek sculpted Nardo-grey front leg shield apron (sleek raked crown, not egg-rounded)
    const apronGeo = makeLoftedBody([
      { z: -0.66, yBot: 0.64, yTop: 0.94, hw: 0.11, topW: 0.58, botW: 0.42, crownTop: 0.015 },
      { z: -0.54, yBot: 0.44, yTop: 1.09, hw: 0.195, topW: 0.72, botW: 0.54, crease: 0.09, crownTop: 0.02 },
      { z: -0.41, yBot: 0.30, yTop: 1.08, hw: 0.20, topW: 0.74, botW: 0.62, crownTop: 0.015 },
      { z: -0.29, yBot: 0.30, yTop: 1.00, hw: 0.17, topW: 0.68, botW: 0.60, crownTop: 0.01 },
    ], 22);
    const apronMesh = new THREE.Mesh(apronGeo, bodyPaint);
    apronMesh.castShadow = true;
    localFrame.add(apronMesh);

    // Signature Chrome V-Shaped SYM nose emblem grille
    const vCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.13, 1.06, -0.58),
      new THREE.Vector3(0, 0.85, -0.67),
      new THREE.Vector3(0.13, 1.06, -0.58),
    ]);
    localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(vCurve, 12, 0.022, 8, false), trimMat));
    const badgeDot = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 10), matteBlackMat);
    badgeDot.position.set(0, 0.98, -0.62);
    localFrame.add(badgeDot);

    for (const sx of [-0.17, 0.17]) {
      const blinker = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx, 0.92, -0.58),
        new THREE.Vector3(sx * 0.88, 0.76, -0.64),
      ]);
      localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(blinker, 6, 0.024, 8, false), clearLensMat));
    }

    // Flowing rounded rear Nardo-grey fairing (tapers smoothly toward rear taillight)
    const rearBodyGeo = makeLoftedBody([
      { z: 0.04, yBot: 0.28, yTop: 0.62, hw: 0.19, topW: 0.78, botW: 0.56 },
      { z: 0.30, yBot: 0.34, yTop: 0.74, hw: 0.22, topW: 0.80, botW: 0.52, crease: 0.07 },
      { z: 0.62, yBot: 0.48, yTop: 0.80, hw: 0.195, topW: 0.76, botW: 0.48 },
      { z: 0.84, yBot: 0.58, yTop: 0.80, hw: 0.135, topW: 0.68, botW: 0.44 },
      { z: 0.94, yBot: 0.66, yTop: 0.78, hw: 0.075, topW: 0.55, botW: 0.40 },
    ], 22);
    const rMesh = new THREE.Mesh(rearBodyGeo, bodyPaint);
    rMesh.castShadow = true;
    localFrame.add(rMesh);

    // Sculpted rounded burgundy/maroon touring seat
    const seatGeo = makeLoftedBody([
      { z: 0.04, yBot: 0.58, yTop: 0.71, hw: 0.125, topW: 0.72, botW: 0.68, crownTop: 0.03 },
      { z: 0.28, yBot: 0.62, yTop: 0.79, hw: 0.175, topW: 0.80, botW: 0.76, crownTop: 0.035 },
      { z: 0.58, yBot: 0.69, yTop: 0.84, hw: 0.17, topW: 0.78, botW: 0.74, crownTop: 0.03 },
      { z: 0.78, yBot: 0.72, yTop: 0.83, hw: 0.11, topW: 0.66, botW: 0.62, crownTop: 0.02 },
    ], 20);
    const sMesh = new THREE.Mesh(seatGeo, seatMat);
    sMesh.castShadow = true;
    localFrame.add(sMesh);

    const symGrab = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.13, 0.77, 0.72),
      new THREE.Vector3(-0.105, 0.81, 0.92),
      new THREE.Vector3(0.105, 0.81, 0.92),
      new THREE.Vector3(0.13, 0.77, 0.72),
    ]);
    localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(symGrab, 12, 0.015, 8, false), darkMetal));

    const fMesh = new THREE.Mesh(makeCurvedFender(wheelRadius + 0.028, 0.16, 0.82, 2.34, 14), fenderMat);
    frontWheelSteer.add(fMesh);

    const cowl = new THREE.Mesh(new THREE.SphereGeometry(0.14, 18, 14), bodyPaint);
    cowl.scale.set(1.32, 0.82, 0.96);
    cowl.position.set(0, 1.15, -0.44);
    localFrame.add(cowl);
    headlightGlow = new THREE.Mesh(new THREE.SphereGeometry(0.095, 18, 14), headlightMat);
    headlightGlow.scale.set(1.15, 0.80, 0.52);
    headlightGlow.position.set(0, 1.15, -0.54);
    localFrame.add(headlightGlow);

    const tailCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.11, 0.78, 0.89),
      new THREE.Vector3(0, 0.80, 0.945),
      new THREE.Vector3(0.11, 0.78, 0.89),
    ]);
    localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(tailCurve, 12, 0.022, 8, false), brakeLightMat));
  } else if (isCuxi) {
    // ── PHOTO 2: YAMAHA CUXI 115 — ROUNDED RETRO CEMENT GREY COMPACT ──
    const skirtGeo = makeLoftedBody([
      { z: -0.36, yBot: 0.19, yTop: 0.33, hw: 0.165, topW: 0.88, botW: 0.76 },
      { z: -0.02, yBot: 0.19, yTop: 0.33, hw: 0.18, topW: 0.90, botW: 0.80 },
      { z: 0.28, yBot: 0.20, yTop: 0.34, hw: 0.17, topW: 0.86, botW: 0.76 },
    ], 18);
    localFrame.add(new THREE.Mesh(skirtGeo, matteBlackMat));

    // Gently curved retro front apron
    const apronGeo = makeLoftedBody([
      { z: -0.56, yBot: 0.44, yTop: 0.88, hw: 0.145, topW: 0.72, botW: 0.58 },
      { z: -0.44, yBot: 0.29, yTop: 0.98, hw: 0.20, topW: 0.80, botW: 0.70 },
      { z: -0.28, yBot: 0.27, yTop: 0.94, hw: 0.18, topW: 0.78, botW: 0.68 },
    ], 20);
    const apMesh = new THREE.Mesh(apronGeo, bodyPaint);
    apMesh.castShadow = true;
    localFrame.add(apMesh);

    // Chrome curved top eyebrow trim across front apron
    const browCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.155, 0.925, -0.47),
      new THREE.Vector3(0, 0.94, -0.525),
      new THREE.Vector3(0.155, 0.925, -0.47),
    ]);
    localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(browCurve, 10, 0.022, 8, false), chromeMat));

    headlightGlow = new THREE.Mesh(new THREE.SphereGeometry(0.11, 18, 14), headlightMat);
    headlightGlow.scale.set(0.95, 1.02, 0.72);
    headlightGlow.position.set(0, 0.71, -0.56);
    localFrame.add(headlightGlow);

    for (const sx of [-0.155, 0.155]) {
      const amber = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx, 0.78, -0.51),
        new THREE.Vector3(sx, 0.62, -0.52),
      ]);
      localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(amber, 6, 0.026, 8, false), amberMat));
    }

    // Smoothly pillowed Cement Grey retro rear body pod (rounded Vespa/Cuxi silhouette, NOT a square box!)
    const rearPodGeo = makeLoftedBody([
      { z: 0.02, yBot: 0.28, yTop: 0.64, hw: 0.165, topW: 0.80, botW: 0.68 },
      { z: 0.26, yBot: 0.29, yTop: 0.69, hw: 0.215, topW: 0.84, botW: 0.68, crownTop: 0.02 },
      { z: 0.56, yBot: 0.32, yTop: 0.70, hw: 0.21, topW: 0.82, botW: 0.66, crownTop: 0.02 },
      { z: 0.77, yBot: 0.38, yTop: 0.67, hw: 0.16, topW: 0.74, botW: 0.58 },
      { z: 0.84, yBot: 0.44, yTop: 0.62, hw: 0.10, topW: 0.62, botW: 0.48 },
    ], 22);
    const rbMesh = new THREE.Mesh(rearPodGeo, bodyPaint);
    rbMesh.castShadow = true;
    localFrame.add(rbMesh);

    // Cushioned rounded diamond-quilted black leather saddle (replaced BoxGeometry!)
    const qSeatGeo = makeLoftedBody([
      { z: 0.06, yBot: 0.64, yTop: 0.79, hw: 0.135, topW: 0.82, botW: 0.76, crownTop: 0.035 },
      { z: 0.28, yBot: 0.66, yTop: 0.82, hw: 0.175, topW: 0.86, botW: 0.82, crownTop: 0.04 },
      { z: 0.54, yBot: 0.67, yTop: 0.82, hw: 0.172, topW: 0.85, botW: 0.82, crownTop: 0.04 },
      { z: 0.71, yBot: 0.68, yTop: 0.80, hw: 0.135, topW: 0.76, botW: 0.72, crownTop: 0.025 },
    ], 20);
    const qSeat = new THREE.Mesh(qSeatGeo, seatMat);
    qSeat.castShadow = true;
    localFrame.add(qSeat);

    const rackCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.12, 0.76, 0.66),
      new THREE.Vector3(-0.12, 0.80, 0.84),
      new THREE.Vector3(0.12, 0.80, 0.84),
      new THREE.Vector3(0.12, 0.76, 0.66),
    ]);
    localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(rackCurve, 12, 0.012, 8, false), darkMetal));

    const fMesh = new THREE.Mesh(makeCurvedFender(wheelRadius + 0.026, 0.19, 0.78, 2.38, 14), fenderMat);
    frontWheelSteer.add(fMesh);

    // Rounded ruby taillight capsule (replaced BoxGeometry!)
    const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.09, 6, 12).rotateZ(Math.PI / 2), brakeLightMat);
    tail.position.set(0, 0.61, 0.82);
    localFrame.add(tail);
  } else if (isVms) {
    // ── PHOTO 3: VMS DRIVER — SCULPTED GLOSS JET-BLACK STREET SCOOTER ──
    const floorGeo = makeLoftedBody([
      { z: -0.44, yBot: 0.22, yTop: 0.32, hw: 0.165, topW: 0.90, botW: 0.74 },
      { z: -0.08, yBot: 0.22, yTop: 0.32, hw: 0.18, topW: 0.92, botW: 0.76 },
      { z: 0.22, yBot: 0.23, yTop: 0.34, hw: 0.175, topW: 0.88, botW: 0.72 },
    ], 18);
    localFrame.add(new THREE.Mesh(floorGeo, matteBlackMat));

    const lowerAccentCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.19, 0.56, -0.49),
      new THREE.Vector3(0.195, 0.30, -0.34),
      new THREE.Vector3(0.19, 0.26, 0.16),
    ]);
    for (const sx of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.TubeGeometry(lowerAccentCurve, 12, 0.020, 8, false), accentPaint);
      strip.scale.x = sx;
      localFrame.add(strip);
    }

    // Sharp angular sculpted gloss-black front shield (aggressive street-sport stance)
    const frontGeo = makeLoftedBody([
      { z: -0.76, yBot: 0.66, yTop: 0.84, hw: 0.085, topW: 0.52, botW: 0.40, crownTop: 0.015 },
      { z: -0.58, yBot: 0.52, yTop: 1.02, hw: 0.19, topW: 0.72, botW: 0.52, crease: 0.13, crownTop: 0.02 },
      { z: -0.42, yBot: 0.44, yTop: 1.04, hw: 0.20, topW: 0.74, botW: 0.58, crease: 0.11, crownTop: 0.015 },
      { z: -0.29, yBot: 0.48, yTop: 0.94, hw: 0.16, topW: 0.68, botW: 0.54, crownTop: 0.01 },
    ], 22);
    const frMesh = new THREE.Mesh(frontGeo, bodyPaint);
    frMesh.castShadow = true;
    localFrame.add(frMesh);

    // Tapered sport-scooter rear cowl hovering cleanly over wide 13" wheel
    const rearGeo = makeLoftedBody([
      { z: 0.04, yBot: 0.38, yTop: 0.64, hw: 0.185, topW: 0.76, botW: 0.50 },
      { z: 0.28, yBot: 0.46, yTop: 0.76, hw: 0.21, topW: 0.78, botW: 0.48, crease: 0.11 },
      { z: 0.58, yBot: 0.58, yTop: 0.83, hw: 0.185, topW: 0.74, botW: 0.44, crease: 0.09 },
      { z: 0.84, yBot: 0.70, yTop: 0.87, hw: 0.125, topW: 0.66, botW: 0.40 },
      { z: 0.95, yBot: 0.75, yTop: 0.86, hw: 0.068, topW: 0.55, botW: 0.35 },
    ], 22);
    const rpMesh = new THREE.Mesh(rearGeo, bodyPaint);
    rpMesh.castShadow = true;
    localFrame.add(rpMesh);

    // Sculpted stepped matte-black seat
    const seatGeo = makeLoftedBody([
      { z: -0.02, yBot: 0.56, yTop: 0.69, hw: 0.125, topW: 0.74, botW: 0.68, crownTop: 0.03 },
      { z: 0.24, yBot: 0.60, yTop: 0.77, hw: 0.17, topW: 0.80, botW: 0.75, crownTop: 0.035 },
      { z: 0.56, yBot: 0.68, yTop: 0.84, hw: 0.16, topW: 0.76, botW: 0.72, crownTop: 0.03 },
      { z: 0.78, yBot: 0.73, yTop: 0.85, hw: 0.105, topW: 0.64, botW: 0.60, crownTop: 0.02 },
    ], 20);
    localFrame.add(new THREE.Mesh(seatGeo, seatMat));

    const vmsBadge = new THREE.Mesh(
      new THREE.PlaneGeometry(0.16, 0.06),
      new THREE.MeshBasicMaterial({ map: makeVmsTailBadgeTexture() })
    );
    vmsBadge.position.set(0, 0.80, 0.81);
    vmsBadge.rotation.x = -0.35;
    localFrame.add(vmsBadge);

    // Swept ruby LED taillight blade (replaced BoxGeometry!)
    const tlCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.10, 0.77, 0.90),
      new THREE.Vector3(0, 0.78, 0.955),
      new THREE.Vector3(0.10, 0.77, 0.90),
    ]);
    localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(tlCurve, 12, 0.020, 8, false), brakeLightMat));

    const reflector = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.015, 0.085, 4, 8).rotateZ(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xdc2626, emissive: 0x991b1b, emissiveIntensity: 0.95 })
    );
    reflector.position.set(0, 0.695, 0.955);
    localFrame.add(reflector);

    const tidyCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.72, 0.90),
      new THREE.Vector3(0, 0.56, 1.04),
      new THREE.Vector3(0, 0.46, 1.06),
    ]);
    localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(tidyCurve, 6, 0.022, 8, false), matteBlackMat));

    for (const sx of [-1, 1]) {
      const stalk = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.016, 0.09, 4, 6).rotateZ(Math.PI / 2),
        clearLensMat
      );
      stalk.position.set(sx * 0.155, 0.63, 0.96);
      localFrame.add(stalk);
    }

    const dash = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.028, 0.095, 4, 8).rotateZ(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x0b1117, emissive: 0x0ea5e9, emissiveIntensity: 0.65 })
    );
    dash.position.set(0, 1.12, -0.44);
    dash.rotation.x = -0.35;
    localFrame.add(dash);

    const fMesh = new THREE.Mesh(makeCurvedFender(wheelRadius + 0.026, 0.165, 0.80, 2.36, 14), fenderMat);
    frontWheelSteer.add(fMesh);

    const hlCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.12, 0.80, -0.74),
      new THREE.Vector3(0, 0.78, -0.79),
      new THREE.Vector3(0.12, 0.80, -0.74),
    ]);
    headlightGlow = new THREE.Mesh(new THREE.TubeGeometry(hlCurve, 10, 0.024, 8, false), headlightMat);
    localFrame.add(headlightGlow);
  } else if (isSuper) {
    // ── SCULPTED 1000RR SUPERBIKE — FULL AERODYNAMIC LOFTED FAIRING ──
    const fairingGeo = makeLoftedBody([
      { z: -0.98, yBot: 0.70, yTop: 0.86, hw: 0.08, topW: 0.52, botW: 0.40, crownTop: 0.02 },
      { z: -0.74, yBot: 0.50, yTop: 1.00, hw: 0.195, topW: 0.66, botW: 0.42, crease: 0.15, crownTop: 0.025 },
      { z: -0.40, yBot: 0.30, yTop: 1.02, hw: 0.215, topW: 0.70, botW: 0.40, crease: 0.14, crownTop: 0.025 },
      { z: -0.02, yBot: 0.29, yTop: 0.86, hw: 0.20, topW: 0.72, botW: 0.42, crease: 0.10, crownTop: 0.02 },
      { z: 0.28, yBot: 0.46, yTop: 0.72, hw: 0.155, topW: 0.66, botW: 0.46, crownTop: 0.02 },
    ], 24);
    const fMesh = new THREE.Mesh(fairingGeo, bodyPaint);
    fMesh.castShadow = true;
    localFrame.add(fMesh);

    const tankGeo = makeLoftedBody([
      { z: -0.44, yBot: 0.80, yTop: 1.04, hw: 0.145, topW: 0.65, botW: 0.76, crownTop: 0.04 },
      { z: -0.18, yBot: 0.76, yTop: 1.12, hw: 0.22, topW: 0.72, botW: 0.78, crownTop: 0.06 },
      { z: 0.12, yBot: 0.76, yTop: 0.96, hw: 0.16, topW: 0.68, botW: 0.72, crownTop: 0.04 },
    ], 22);
    localFrame.add(new THREE.Mesh(tankGeo, bodyPaint));

    const tailGeo = makeLoftedBody([
      { z: 0.20, yBot: 0.70, yTop: 0.86, hw: 0.16, topW: 0.70, botW: 0.48 },
      { z: 0.56, yBot: 0.82, yTop: 0.98, hw: 0.145, topW: 0.66, botW: 0.42, crease: 0.10 },
      { z: 0.88, yBot: 0.92, yTop: 1.06, hw: 0.095, topW: 0.58, botW: 0.36 },
      { z: 1.04, yBot: 0.99, yTop: 1.07, hw: 0.042, topW: 0.45, botW: 0.30 },
    ], 20);
    localFrame.add(new THREE.Mesh(tailGeo, accentPaint));

    const seatGeo = makeLoftedBody([
      { z: 0.06, yBot: 0.72, yTop: 0.83, hw: 0.125, topW: 0.76, botW: 0.70, crownTop: 0.02 },
      { z: 0.34, yBot: 0.74, yTop: 0.86, hw: 0.15, topW: 0.78, botW: 0.74, crownTop: 0.025 },
      { z: 0.56, yBot: 0.80, yTop: 0.92, hw: 0.115, topW: 0.68, botW: 0.64 },
    ], 18);
    localFrame.add(new THREE.Mesh(seatGeo, seatMat));

    const screenGeo = makeCurvedWindscreen([
      { z: -0.88, y: 0.92, hw: 0.18, curveZ: 0.10 },
      { z: -0.66, y: 1.12, hw: 0.165, curveZ: 0.09 },
      { z: -0.45, y: 1.24, hw: 0.125, curveZ: 0.06 },
    ], 12);
    localFrame.add(new THREE.Mesh(screenGeo, glassMat));

    const ff = new THREE.Mesh(makeCurvedFender(wheelRadius + 0.028, 0.17, 0.82, 2.34, 14), fenderMat);
    frontWheelSteer.add(ff);

    const hlCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.14, 0.88, -0.92),
      new THREE.Vector3(0, 0.86, -0.97),
      new THREE.Vector3(0.14, 0.88, -0.92),
    ]);
    headlightGlow = new THREE.Mesh(new THREE.TubeGeometry(hlCurve, 12, 0.024, 8, false), headlightMat);
    localFrame.add(headlightGlow);

    const tlCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.09, 1.00, 0.98),
      new THREE.Vector3(0, 1.02, 1.04),
      new THREE.Vector3(0.09, 1.00, 0.98),
    ]);
    localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(tlCurve, 10, 0.016, 8, false), brakeLightMat));
  } else {
    // ── SCULPTED SAHARA RALLY ADVENTURE ──
    const bodyGeo = makeLoftedBody([
      { z: -0.98, yBot: 0.88, yTop: 1.06, hw: 0.09, topW: 0.56, botW: 0.44 },
      { z: -0.66, yBot: 0.68, yTop: 1.32, hw: 0.19, topW: 0.66, botW: 0.48, crease: 0.09 },
      { z: -0.26, yBot: 0.60, yTop: 1.24, hw: 0.22, topW: 0.70, botW: 0.52, crease: 0.08 },
      { z: 0.14, yBot: 0.66, yTop: 1.02, hw: 0.18, topW: 0.72, botW: 0.52 },
      { z: 0.52, yBot: 0.76, yTop: 0.96, hw: 0.155, topW: 0.68, botW: 0.48 },
      { z: 0.86, yBot: 0.86, yTop: 0.98, hw: 0.095, topW: 0.58, botW: 0.40 },
    ], 22);
    const bMesh = new THREE.Mesh(bodyGeo, bodyPaint);
    bMesh.castShadow = true;
    localFrame.add(bMesh);

    const seatGeo = makeLoftedBody([
      { z: -0.10, yBot: 0.80, yTop: 0.94, hw: 0.125, topW: 0.74, botW: 0.68, crownTop: 0.02 },
      { z: 0.28, yBot: 0.82, yTop: 0.97, hw: 0.15, topW: 0.78, botW: 0.74, crownTop: 0.025 },
      { z: 0.76, yBot: 0.86, yTop: 1.00, hw: 0.12, topW: 0.68, botW: 0.62, crownTop: 0.02 },
    ], 18);
    localFrame.add(new THREE.Mesh(seatGeo, seatMat));

    const screenGeo = makeCurvedWindscreen([
      { z: -0.72, y: 1.18, hw: 0.18, curveZ: 0.09 },
      { z: -0.63, y: 1.42, hw: 0.17, curveZ: 0.08 },
      { z: -0.54, y: 1.62, hw: 0.14, curveZ: 0.06 },
    ], 12);
    localFrame.add(new THREE.Mesh(screenGeo, glassMat));

    // Rounded bevel aluminum expedition panniers (softer profile than square boxes)
    const pGeo = makeLoftedBody([
      { z: 0.46, yBot: 0.74, yTop: 1.04, hw: 0.095, topW: 0.82, botW: 0.78, crownTop: 0.02 },
      { z: 0.68, yBot: 0.73, yTop: 1.05, hw: 0.105, topW: 0.85, botW: 0.80, crownTop: 0.02 },
      { z: 0.88, yBot: 0.75, yTop: 1.03, hw: 0.092, topW: 0.80, botW: 0.76, crownTop: 0.02 },
    ], 16);
    for (const px of [-0.28, 0.28]) {
      const box = new THREE.Mesh(pGeo, chromeMat);
      box.position.x = px;
      box.castShadow = true;
      localFrame.add(box);
    }

    const rf = new THREE.Mesh(makeCurvedFender(wheelRadius + 0.055, 0.175, 0.90, 2.25, 14), fenderMat);
    frontWheelSteer.add(rf);

    const hlCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.14, 1.10, -0.88),
      new THREE.Vector3(0, 1.08, -0.92),
      new THREE.Vector3(0.14, 1.10, -0.88),
    ]);
    headlightGlow = new THREE.Mesh(new THREE.TubeGeometry(hlCurve, 12, 0.026, 8, false), headlightMat);
    localFrame.add(headlightGlow);

    const tlCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.09, 0.94, 0.89),
      new THREE.Vector3(0, 0.96, 0.94),
      new THREE.Vector3(0.09, 0.94, 0.89),
    ]);
    localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(tlCurve, 10, 0.02, 8, false), brakeLightMat));
  }

  // Front upside-down telescopic forks + handlebar steering pivot (always clearly visible!)
  const barAnchorY = isCuxi ? 1.02 : isSym ? 1.14 : isVms ? 1.08 : 1.06;
  const barAnchorZ = isCuxi ? -0.36 : isSym ? -0.44 : isVms ? -0.42 : -0.48;
  const handlebarPivot = new THREE.Group();
  handlebarPivot.position.set(0, barAnchorY, barAnchorZ);
  localFrame.add(handlebarPivot);

  for (const fx of [-0.115, 0.115]) {
    const forkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(fx, 0.0, -0.02),
      new THREE.Vector3(fx, wheelRadius - barAnchorY, frontAxleZ - barAnchorZ),
    ]);
    const forkUpper = new THREE.Mesh(new THREE.TubeGeometry(forkCurve, 6, isCuxi ? 0.022 : 0.026, 10, false), goldForkMat);
    forkUpper.castShadow = true;
    handlebarPivot.add(forkUpper);
  }

  // Sculpted swept handlebars via TubeGeometry
  const barHalf = isSuper ? 0.30 : isCuxi ? 0.31 : 0.36;
  const barCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-barHalf, 0.04, 0.08),
    new THREE.Vector3(-barHalf * 0.60, 0.07, -0.01),
    new THREE.Vector3(0, 0.01, -0.03),
    new THREE.Vector3(barHalf * 0.60, 0.07, -0.01),
    new THREE.Vector3(barHalf, 0.04, 0.08),
  ]);
  handlebarPivot.add(new THREE.Mesh(new THREE.TubeGeometry(barCurve, 18, 0.020, 8, false), darkMetal));

  // Crimson red grips on SYM Symphony (Photo 1!), black grips on all others
  const gripMat = isSym
    ? new THREE.MeshStandardMaterial({ color: 0x8e2932, roughness: 0.72 })
    : seatMat;
  for (const side of [-1, 1]) {
    const gripCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * barHalf * 0.72, 0.06, 0.02),
      new THREE.Vector3(side * barHalf * 1.02, 0.04, 0.08),
    ]);
    handlebarPivot.add(new THREE.Mesh(new THREE.TubeGeometry(gripCurve, 6, 0.026, 8, false), gripMat));

    // Rounded ergonomic switch housing + contoured brake lever + chrome bar-end weight
    const switchPod = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), matteBlackMat);
    switchPod.scale.set(0.95, 0.85, 1.05);
    switchPod.position.set(side * barHalf * 0.66, 0.065, 0.01);
    handlebarPivot.add(switchPod);

    const leverCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * barHalf * 0.68, 0.055, -0.015),
      new THREE.Vector3(side * barHalf * 0.82, 0.052, -0.032),
      new THREE.Vector3(side * barHalf * 0.96, 0.044, -0.004),
    ]);
    handlebarPivot.add(new THREE.Mesh(new THREE.TubeGeometry(leverCurve, 8, 0.007, 6, false), chromeMat));

    const barEnd = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.028, 10).rotateZ(Math.PI / 2), chromeMat);
    barEnd.position.set(side * (barHalf * 1.05), 0.038, 0.085);
    handlebarPivot.add(barEnd);

    const stalkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * barHalf * 0.56, 0.08, -0.02),
      new THREE.Vector3(side * barHalf * 0.80, 0.25, -0.06),
    ]);
    handlebarPivot.add(new THREE.Mesh(new THREE.TubeGeometry(stalkCurve, 6, 0.009, 6, false), darkMetal));

    const mirrorShape = new THREE.Shape();
    mirrorShape.moveTo(-0.04, -0.025);
    mirrorShape.quadraticCurveTo(0.0, 0.038, 0.045, 0.022);
    mirrorShape.quadraticCurveTo(0.055, -0.02, 0.02, -0.03);
    mirrorShape.closePath();
    const mirror = new THREE.Mesh(extrudeSideProfile(mirrorShape, 0.11, 0.01, 0.008, 2), matteBlackMat);
    mirror.position.set(side * barHalf * 0.86, 0.26, -0.07);
    mirror.rotation.y = Math.PI / 2;
    handlebarPivot.add(mirror);

    // Reflective mirror glass pane facing rider
    const mirrorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.095, 0.052), chromeMat);
    mirrorGlass.position.set(side * barHalf * 0.86, 0.26, -0.052);
    handlebarPivot.add(mirrorGlass);
  }

  // Authentic exhaust per bike (chunky chrome-shielded exhaust on Cuxi, stubby black on VMS, swept Akrapovic on T-MAX)
  const makeExhaust = (px: number): THREE.Mesh => {
    const startZ = isCuxi ? 0.18 : 0.08;
    const endZ = isCuxi ? 0.72 : isVms ? 0.78 : 1.06;
    const endY = isCuxi ? 0.36 : isVms ? 0.44 : 0.58;
    const canR = isCuxi ? 0.056 : isVms ? 0.046 : 0.050;

    const headerCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(px * 0.42, 0.26, startZ),
      new THREE.Vector3(px * 0.90, 0.26, startZ + 0.24),
      new THREE.Vector3(px * 1.04, wheelRadius + 0.02, endZ - 0.34),
    ]);
    localFrame.add(new THREE.Mesh(new THREE.TubeGeometry(headerCurve, 10, 0.022, 8, false), titaniumMat));

    const canCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(px * 1.04, wheelRadius + 0.02, endZ - 0.34),
      new THREE.Vector3(px * 1.06, endY, endZ),
    ]);
    const can = new THREE.Mesh(new THREE.TubeGeometry(canCurve, 8, canR, 12, false), darkMetal);
    can.castShadow = true;
    localFrame.add(can);

    // Recessed dark exhaust outlet tip ring & brushed titanium heat shield plate
    const tipRing = new THREE.Mesh(new THREE.TorusGeometry(canR * 0.72, canR * 0.18, 8, 16), titaniumMat);
    tipRing.position.set(px * 1.06, endY, endZ + 0.01);
    localFrame.add(tipRing);

    const tipInner = new THREE.Mesh(new THREE.CircleGeometry(canR * 0.62, 14), matteBlackMat);
    tipInner.position.set(px * 1.06, endY, endZ + 0.016);
    localFrame.add(tipInner);

    // Bright chrome exhaust heat shield (Photo 2 Cuxi iconic look!)
    if (isCuxi || isTmax || isVms) {
      const shield = new THREE.Mesh(
        new THREE.CapsuleGeometry(isCuxi ? 0.032 : 0.024, isCuxi ? 0.24 : 0.26, 4, 8).rotateX(Math.PI / 2 - 0.22),
        isCuxi ? chromeMat : titaniumMat
      );
      shield.position.set(px * (isCuxi ? 1.18 : 1.14), wheelRadius + (isCuxi ? 0.08 : 0.11), endZ - 0.15);
      localFrame.add(shield);
    }

    const flameGeo = new THREE.ConeGeometry(0.056, 0.42, 10);
    flameGeo.rotateX(Math.PI / 2);
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.9,
    });
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(px * 1.06, endY + 0.02, endZ + 0.24);
    flame.visible = false;
    localFrame.add(flame);
    return flame;
  };

  const singleSideExhaust = isTmax || isSym || isCuxi || isVms;
  const nitroFlameR = makeExhaust(isCuxi ? 0.19 : 0.21);
  const nitroFlameL = singleSideExhaust
    ? (() => {
        const dummy = new THREE.Mesh(new THREE.ConeGeometry(0.01, 0.01, 4), new THREE.MeshBasicMaterial({ visible: false }));
        dummy.visible = false;
        localFrame.add(dummy);
        return dummy;
      })()
    : makeExhaust(-0.21);

  // Cockpit camera anchor positioned over rider helmet height
  const cockpitAnchor = new THREE.Object3D();
  cockpitAnchor.position.set(0, isRally ? 1.58 : isCuxi ? 1.32 : 1.40, -0.22);
  localFrame.add(cockpitAnchor);

  // ── ANATOMICAL SCULPTED RIDER (tapered V-jacket torso, real shoulders, gloves, boots & aero spoiler helmet) ──
  const riderGroup = new THREE.Group();
  localFrame.add(riderGroup);

  const jacketMat = new THREE.MeshPhysicalMaterial({
    color: isSuper ? 0x1e2228 : 0x22272f,
    bumpMap: plasticGrain,
    bumpScale: 0.008,
    roughness: 0.62,
    metalness: 0.08,
    clearcoat: 0.18,
    clearcoatRoughness: 0.55,
  });
  const jeansMat = new THREE.MeshStandardMaterial({
    color: 0x1a2c44,
    bumpMap: plasticGrain,
    bumpScale: 0.01,
    roughness: 0.88,
  });
  const bootMat = new THREE.MeshStandardMaterial({
    color: 0x121519,
    roughness: 0.45,
    metalness: 0.2,
  });
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: isTmax ? 0x0d1015 : isSym ? 0x2a323d : isCuxi ? 0x161a20 : isVms ? 0x111419 : isSuper ? 0xd92626 : 0xe5dec9,
    roughness: 0.12,
    metalness: 0.34,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.9,
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: isTmax ? 0x0c66e4 : isSym ? 0x8e2932 : isCuxi ? 0xea7a15 : 0x0b1117,
    roughness: 0.05,
    metalness: 0.94,
    clearcoat: 1.0,
    envMapIntensity: 2.2,
  });
  const stripeMat =
    isTmax ? accentPaint
    : isSym ? new THREE.MeshStandardMaterial({ color: 0x8e2932, roughness: 0.42 })
    : isCuxi ? new THREE.MeshStandardMaterial({ color: 0xea7a15, roughness: 0.42 })
    : new THREE.MeshStandardMaterial({ color: 0x16803d, roughness: 0.42 });

  const riderForwardLean = isSuper ? 0.52 : isTmax ? 0.22 : 0.12;
  const riderZ = isSuper ? 0.10 : isCuxi ? 0.24 : 0.16;

  // Sculpted V-taper riding jacket torso (negative X rotation leans forward toward -Z handlebars!)
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, spec.seatHeight + 0.04, riderZ + 0.03);
  torsoPivot.rotation.x = -riderForwardLean;
  riderGroup.add(torsoPivot);

  // Sculpted V-taper riding jacket torso via LatheGeometry (athletic shoulders -> fitted waist -> curved hip hem)
  const jacket = new THREE.Mesh(
    new THREE.LatheGeometry([
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(0.155, 0.02),
      new THREE.Vector2(0.148, 0.14), // fitted waist taper
      new THREE.Vector2(0.175, 0.30), // mid back/chest flare
      new THREE.Vector2(0.205, 0.44), // broad shoulders
      new THREE.Vector2(0.155, 0.52), // collarbone slope
      new THREE.Vector2(0.072, 0.56), // neck collar
      new THREE.Vector2(0.01, 0.57),
    ], 22),
    jacketMat
  );
  jacket.scale.set(1.06, 1.0, 0.72);
  jacket.castShadow = true;
  torsoPivot.add(jacket);

  // Sleek subtle racing jacket chevron hugging the upper back cleanly (zero bulging egg backpack!)
  const stripeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.145, 0.405, 0.115),
    new THREE.Vector3(0, 0.365, 0.142),
    new THREE.Vector3(0.145, 0.405, 0.115),
  ]);
  torsoPivot.add(new THREE.Mesh(new THREE.TubeGeometry(stripeCurve, 10, 0.013, 6, false), stripeMat));

  // World-aligned shoulder joint coordinates matching rotated torsoPivot so arms connect seamlessly!
  const shoulderWorldY = spec.seatHeight + 0.04 + Math.cos(riderForwardLean) * 0.44;
  const shoulderWorldZ = (riderZ + 0.03) - Math.sin(riderForwardLean) * 0.44;

  // Natural rounded deltoid shoulder caps + articulated arms + riding gloves meeting handlebar grips
  for (const ax of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.072, 14, 12), jacketMat);
    cap.position.set(ax * 0.20, 0.44, -0.01);
    torsoPivot.add(cap);

    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(ax * 0.20, shoulderWorldY, shoulderWorldZ),
      new THREE.Vector3(ax * 0.27, (shoulderWorldY + barAnchorY) * 0.5 - 0.04, (shoulderWorldZ + barAnchorZ) * 0.5 + 0.08),
      new THREE.Vector3(ax * (isSuper ? 0.26 : 0.315), barAnchorY + 0.045, barAnchorZ + 0.075),
    ]);
    const arm = new THREE.Mesh(new THREE.TubeGeometry(armCurve, 12, 0.048, 10, false), jacketMat);
    arm.castShadow = true;
    riderGroup.add(arm);

    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), bootMat);
    glove.scale.set(1.0, 0.85, 1.25);
    glove.position.set(ax * (isSuper ? 0.26 : 0.315), barAnchorY + 0.045, barAnchorZ + 0.075);
    riderGroup.add(glove);
  }

  // Sculpted jeans thighs, bent knees, shins & riding boots planted on footboards/pegs
  const footY = isCuxi || isSym ? 0.38 : 0.36;
  const footZ = isCuxi ? -0.10 : isSym ? -0.14 : -0.16;
  for (const lx of [-1, 1]) {
    const hip = new THREE.Mesh(new THREE.SphereGeometry(0.084, 12, 10), jeansMat);
    hip.position.set(lx * 0.12, spec.seatHeight + 0.02, riderZ + 0.01);
    riderGroup.add(hip);

    const legCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(lx * 0.135, spec.seatHeight + 0.02, riderZ - 0.02),
      new THREE.Vector3(lx * 0.225, spec.seatHeight - 0.15, footZ + 0.065),
      new THREE.Vector3(lx * 0.21, footY + 0.02, footZ),
    ]);
    const leg = new THREE.Mesh(new THREE.TubeGeometry(legCurve, 12, 0.060, 10, false), jeansMat);
    leg.castShadow = true;
    riderGroup.add(leg);

    const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.10, 6, 10).rotateX(Math.PI / 2), bootMat);
    boot.position.set(lx * 0.21, footY - 0.02, footZ - 0.03);
    riderGroup.add(boot);
  }

  // Sleek aerodynamic full-face moto helmet anchored directly on torso neck collar (zero gap on any lean!)
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.068, 0.10, 12), bootMat);
  neck.position.set(0, 0.56, 0);
  torsoPivot.add(neck);

  const helmetGroup = new THREE.Group();
  helmetGroup.position.set(0, 0.67, -0.02);
  helmetGroup.rotation.x = riderForwardLean * 0.78; // keep visor looking straight down the road
  torsoPivot.add(helmetGroup);

  const hShell = new THREE.Mesh(new THREE.SphereGeometry(0.156, 24, 18), helmetMat);
  hShell.scale.set(0.92, 1.0, 1.16);
  hShell.castShadow = true;
  helmetGroup.add(hShell);

  // Flush integrated rear spoiler fin (NO world-origin scaling offset!)
  const spoilerCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.072, 0.038, 0.145),
    new THREE.Vector3(0, 0.056, 0.175),
    new THREE.Vector3(0.072, 0.038, 0.145),
  ]);
  helmetGroup.add(new THREE.Mesh(new THREE.TubeGeometry(spoilerCurve, 10, 0.015, 6, false), helmetMat));

  // Subtle accent helmet racing stripe curving flush over crown
  const hStripe = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.148, -0.05),
    new THREE.Vector3(0, 0.155, 0.05),
    new THREE.Vector3(0, 0.092, 0.158),
  ]);
  helmetGroup.add(new THREE.Mesh(new THREE.TubeGeometry(hStripe, 10, 0.013, 6, false), stripeMat));

  const visorCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.118, -0.01, -0.095),
    new THREE.Vector3(0, -0.012, -0.175),
    new THREE.Vector3(0.118, -0.01, -0.095),
  ]);
  helmetGroup.add(new THREE.Mesh(new THREE.TubeGeometry(visorCurve, 12, 0.036, 8, false), visorMat));

  // Real 3D vinyl decals applied cleanly across body side panels & nose fairing
  if (activeVinyl !== 'none') {
    const decalY = isCuxi ? 0.68 : isSuper ? 0.78 : 0.76;
    const decalSpread = isCuxi ? 0.19 : 0.21;
    if (activeVinyl === 'racing_stripe') {
      const sMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.24, metalness: 0.25 });
      const rMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.26, metalness: 0.25 });
      for (const sx of [-1, 1]) {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.042, 0.86), sMat);
        stripe.position.set(sx * decalSpread, decalY, 0.24);
        stripe.rotation.x = -0.14;
        localFrame.add(stripe);
        const pin = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.016, 0.84), rMat);
        pin.position.set(sx * decalSpread, decalY - 0.036, 0.24);
        pin.rotation.x = -0.14;
        localFrame.add(pin);
      }
      const noseStripe = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.26, 0.018), sMat);
      noseStripe.position.set(0, 0.88, isCuxi ? -0.64 : -0.82);
      noseStripe.rotation.x = -0.42;
      localFrame.add(noseStripe);
    } else if (activeVinyl === 'algeria_shield') {
      const gMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.28, metalness: 0.2 });
      const wMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.24, metalness: 0.15 });
      const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.28, metalness: 0.2 });
      for (const sx of [-1, 1]) {
        const bandG = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.032, 0.78), gMat);
        bandG.position.set(sx * decalSpread, decalY + 0.028, 0.24);
        bandG.rotation.x = -0.14;
        localFrame.add(bandG);
        const bandW = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.032, 0.78), wMat);
        bandW.position.set(sx * decalSpread, decalY - 0.004, 0.24);
        bandW.rotation.x = -0.14;
        localFrame.add(bandW);
        const bandR = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.022, 0.72), redMat);
        bandR.position.set(sx * decalSpread, decalY - 0.032, 0.24);
        bandR.rotation.x = -0.14;
        localFrame.add(bandR);
      }
    } else if (activeVinyl === 'gold_flames') {
      const goldDecal = new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        roughness: 0.16,
        metalness: 0.88,
        emissive: 0xca8a04,
        emissiveIntensity: 0.28,
      });
      for (const sx of [-1, 1]) {
        const blade1 = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.045, 0.64), goldDecal);
        blade1.position.set(sx * decalSpread, decalY + 0.02, 0.20);
        blade1.rotation.x = -0.22;
        localFrame.add(blade1);
        const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.030, 0.48), goldDecal);
        blade2.position.set(sx * decalSpread, decalY - 0.035, 0.32);
        blade2.rotation.x = -0.08;
        localFrame.add(blade2);
      }
    }
  }

  return {
    root,
    leanPivot,
    wheeliePivot,
    suspensionPivot,
    frontWheel,
    frontWheelSteer,
    rearWheel,
    handlebarPivot,
    frontTireShadow,
    rearTireShadow,
    wheelRadius,
    brakeLightMat,
    nitroFlameL,
    nitroFlameR,
    riderGroup,
    headlightGlow,
    cockpitAnchor,
  };
}

function makeCarWheel(
  radius: number,
  width: number,
  rimColor = 0xc5cdd6,
  rimDarkInner = 0x1e242c
): THREE.Group {
  const g = new THREE.Group();
  const halfW = width * 0.5;
  const beadR = radius * 0.67;

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x15181d,
    bumpMap: getTireTreadBump(),
    bumpScale: 0.016,
    roughness: 0.88,
    metalness: 0.05,
  });
  const rimMat = new THREE.MeshPhysicalMaterial({
    color: rimColor,
    roughness: 0.20,
    metalness: 0.88,
    clearcoat: 0.75,
    envMapIntensity: 1.85,
  });
  const innerMat = new THREE.MeshStandardMaterial({
    color: rimDarkInner,
    roughness: 0.45,
    metalness: 0.68,
  });
  const discMat = new THREE.MeshStandardMaterial({
    color: 0xbcc5cf,
    bumpMap: getBrushedDiscBump(),
    bumpScale: 0.006,
    roughness: 0.22,
    metalness: 0.92,
  });

  // Sculpted tire profile via LatheGeometry (curved shoulder, zero sharp cylinder edges)
  const tireProf = [
    new THREE.Vector2(beadR, -halfW * 0.78),
    new THREE.Vector2(radius * 0.82, -halfW * 0.96),
    new THREE.Vector2(radius * 0.96, -halfW * 0.84),
    new THREE.Vector2(radius, -halfW * 0.35),
    new THREE.Vector2(radius, halfW * 0.35),
    new THREE.Vector2(radius * 0.96, halfW * 0.84),
    new THREE.Vector2(radius * 0.82, halfW * 0.96),
    new THREE.Vector2(beadR, halfW * 0.78),
  ];
  const tireGeo = new THREE.LatheGeometry(tireProf, 22);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  g.add(tire);

  // Outer alloy barrel & recessed dark inner barrel
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(beadR * 0.99, beadR * 0.99, width * 0.76, 18).rotateZ(Math.PI / 2),
    innerMat
  );
  g.add(barrel);

  const lipGeo = new THREE.TorusGeometry(beadR * 0.96, radius * 0.036, 6, 20);
  lipGeo.rotateY(Math.PI / 2);
  for (const s of [-1, 1]) {
    const lip = new THREE.Mesh(lipGeo, rimMat);
    lip.position.x = s * (halfW * 0.78);
    g.add(lip);

    // Ventilated steel brake disc visible behind alloy spokes
    const rotor = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.44, radius * 0.44, 0.024, 14).rotateZ(Math.PI / 2),
      discMat
    );
    rotor.position.x = s * (halfW * 0.36);
    g.add(rotor);

    // Center hub lug cap
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.17, radius * 0.19, 0.045, 10).rotateZ(Math.PI / 2),
      rimMat
    );
    cap.position.x = s * (halfW * 0.75);
    g.add(cap);
  }

  // 5-spoke split alloy face
  const spokeGeo = new THREE.BoxGeometry(width * 0.84, radius * 0.095, beadR * 1.72);
  for (let i = 0; i < 5; i++) {
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    spoke.rotation.x = (i / 5) * Math.PI;
    g.add(spoke);
  }

  return g;
}

type AlgerianCarModel = 'doblo' | 'peugeot207' | 'symbol' | 'leon' | 'logan';

interface SculptedCarSpec {
  model: AlgerianCarModel;
  width: number;
  frontZ: number;
  rearZ: number;
  frontAxleZ: number;
  rearAxleZ: number;
  wheelR: number;
  wheelW: number;
  groundClear: number;
  hoodFrontY: number;
  hoodCowlY: number;
  windshieldTopZ: number;
  roofRearZ: number;
  roofY: number;
  beltY: number;
  trunkZ: number;
  trunkY: number;
  rearDeckY: number;
  cabinW: number;
  rimColor: number;
  hasRoofRails?: boolean;
  hasSpoiler?: boolean;
  dualExhaust?: boolean;
  isTaxi?: boolean;
  isPolice?: boolean;
}

function buildSculptedCarRig(
  spec: SculptedCarSpec,
  colorHex: number,
  textures: GameTextureSet
): { root: THREE.Group; wheels: THREE.Object3D[]; lightRedMat?: THREE.MeshStandardMaterial; lightBlueMat?: THREE.MeshStandardMaterial } {
  const root = new THREE.Group();
  const wheels: THREE.Object3D[] = [];

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    roughness: 0.24,
    metalness: 0.50,
    clearcoat: 0.92,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.55,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x181c22,
    roughness: 0.72,
    metalness: 0.14,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xdbe3ec,
    roughness: 0.16,
    metalness: 0.94,
    envMapIntensity: 1.9,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f1a28,
    roughness: 0.06,
    metalness: 0.45,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 2.1,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xef4444,
    emissiveIntensity: 1.55,
    roughness: 0.18,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xf8fbff,
    emissive: spec.model === 'leon' ? 0xfff8e6 : 0xfff2cf,
    emissiveIntensity: 1.75,
    roughness: 0.12,
  });
  const plateMat = new THREE.MeshBasicMaterial({ map: textures.algerianPlateMap });

  // Ground contact shadow
  const len = spec.rearZ - spec.frontZ;
  const sh = new THREE.Mesh(
    new THREE.PlaneGeometry(spec.width + 0.62, len + 0.75).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: textures.contactShadowMap, transparent: true, opacity: 0.64, depthWrite: false })
  );
  sh.position.y = 0.02;
  root.add(sh);

  const archR = spec.wheelR + 0.068;

  // 1. Sculpted lower & beltline chassis with circular wheel-arch cutouts!
  const lowerShape = new THREE.Shape();
  lowerShape.moveTo(spec.frontZ + 0.06, spec.groundClear + 0.02);
  lowerShape.lineTo(spec.frontAxleZ - archR, spec.groundClear);
  lowerShape.absarc(spec.frontAxleZ, spec.wheelR, archR, Math.PI, 0, true);
  lowerShape.lineTo(spec.rearAxleZ - archR, spec.groundClear);
  lowerShape.absarc(spec.rearAxleZ, spec.wheelR, archR, Math.PI, 0, true);
  lowerShape.lineTo(spec.rearZ - 0.06, spec.groundClear + 0.04);
  lowerShape.lineTo(spec.rearZ, spec.groundClear + 0.22);
  lowerShape.lineTo(spec.rearZ - 0.03, spec.rearDeckY);
  lowerShape.lineTo(spec.trunkZ, spec.trunkY);
  lowerShape.lineTo(spec.hoodCowlY ? spec.frontAxleZ + 0.42 : -0.45, spec.beltY);
  lowerShape.lineTo(spec.frontAxleZ + 0.42, spec.hoodCowlY);
  lowerShape.quadraticCurveTo(spec.frontAxleZ - 0.12, spec.hoodFrontY + 0.06, spec.frontZ + 0.06, spec.hoodFrontY);
  lowerShape.quadraticCurveTo(spec.frontZ - 0.03, (spec.hoodFrontY + spec.groundClear) * 0.5, spec.frontZ + 0.06, spec.groundClear + 0.02);
  lowerShape.closePath();

  const lowerMesh = new THREE.Mesh(extrudeSideProfile(lowerShape, spec.width, 0.045, 0.04, 3, 12), bodyMat);
  lowerMesh.castShadow = true;
  lowerMesh.receiveShadow = true;
  root.add(lowerMesh);

  // Dark inner wheel-well liners + flared fender arch lip rings
  const linerGeo = new THREE.CylinderGeometry(archR * 0.96, archR * 0.96, spec.width - 0.14, 14).rotateZ(Math.PI / 2);
  for (const wz of [spec.frontAxleZ, spec.rearAxleZ]) {
    const liner = new THREE.Mesh(linerGeo, trimMat);
    liner.position.set(0, spec.wheelR, wz);
    root.add(liner);
  }

  // 2. Sculpted upper greenhouse cabin with curved raked windshield & rear hatch/trunk slope
  const cabinShape = new THREE.Shape();
  const cowlZ = spec.frontAxleZ + 0.44;
  cabinShape.moveTo(cowlZ, spec.hoodCowlY - 0.04);
  cabinShape.lineTo(spec.windshieldTopZ, spec.roofY);
  cabinShape.lineTo(spec.roofRearZ, spec.roofY - (spec.model === 'doblo' ? 0.01 : 0.02));
  cabinShape.lineTo(spec.trunkZ + (spec.model === 'doblo' ? 0.04 : 0.06), spec.trunkY - 0.03);
  cabinShape.lineTo(cowlZ, spec.beltY - 0.06);
  cabinShape.closePath();

  const cabinMesh = new THREE.Mesh(extrudeSideProfile(cabinShape, spec.cabinW, 0.04, 0.035, 3, 10), bodyMat);
  cabinMesh.castShadow = true;
  root.add(cabinMesh);

  // 3. Flush front windshield & rear glass panels (real clearcoated dark glass, non-boxy!)
  const wDx = spec.windshieldTopZ - cowlZ;
  const wDy = spec.roofY - spec.hoodCowlY;
  const wLen = Math.hypot(wDx, wDy) * 0.92;
  const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(spec.cabinW - 0.14, 0.025, wLen), glassMat);
  frontGlass.position.set(0, (spec.hoodCowlY + spec.roofY) * 0.5 + 0.012, (cowlZ + spec.windshieldTopZ) * 0.5);
  frontGlass.rotation.x = Math.atan2(wDy, wDx);
  root.add(frontGlass);

  const rDx = spec.trunkZ - spec.roofRearZ;
  const rDy = spec.roofY - spec.trunkY;
  const rLen = Math.hypot(rDx, rDy) * 0.90;
  const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(spec.cabinW - 0.16, 0.025, rLen), glassMat);
  rearGlass.position.set(0, (spec.roofY + spec.trunkY) * 0.5 + 0.012, (spec.roofRearZ + spec.trunkZ) * 0.5);
  rearGlass.rotation.x = -Math.atan2(rDy, rDx);
  root.add(rearGlass);

  // Continuous tapered side window greenhouse ribbon + B-pillar divider
  const sideWinStartZ = spec.windshieldTopZ + 0.06;
  const sideWinEndZ = (spec.roofRearZ + spec.trunkZ) * 0.52;
  const sideWinLen = Math.max(0.95, sideWinEndZ - sideWinStartZ);
  const sideWinH = (spec.roofY - spec.beltY) * 0.72;
  const sideWin = new THREE.Mesh(
    new THREE.BoxGeometry(spec.cabinW + 0.012, sideWinH, sideWinLen),
    glassMat
  );
  sideWin.position.set(0, spec.beltY + sideWinH * 0.55, (sideWinStartZ + sideWinEndZ) * 0.5);
  root.add(sideWin);

  const bPillar = new THREE.Mesh(
    new THREE.BoxGeometry(spec.cabinW + 0.018, sideWinH + 0.02, 0.11),
    trimMat
  );
  bPillar.position.set(0, spec.beltY + sideWinH * 0.55, (sideWinStartZ + sideWinEndZ) * 0.52);
  root.add(bPillar);

  // 4. Lower matte-black front chin / rear bumper diffuser + dark side rub strips
  const frontChin = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.94, 0.16, 0.14), trimMat);
  frontChin.position.set(0, spec.groundClear + 0.09, spec.frontZ + 0.03);
  root.add(frontChin);

  const rearDiffuser = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.93, 0.18, 0.14), trimMat);
  rearDiffuser.position.set(0, spec.groundClear + 0.11, spec.rearZ - 0.03);
  root.add(rearDiffuser);

  // Side rub strips on Doblo / Logan / Symbol / 207
  if (spec.model !== 'leon') {
    for (const sx of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.06, 1.85), trimMat);
      strip.position.set(sx * (spec.width * 0.502), spec.wheelR + 0.18, 0.04);
      root.add(strip);
    }
  }

  // 5. Wing mirrors at A-pillars
  for (const sx of [-1, 1]) {
    const mirrorHousing = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.10, 0.13),
      spec.model === 'leon' ? trimMat : bodyMat
    );
    mirrorHousing.position.set(sx * (spec.width * 0.54), spec.beltY + 0.08, cowlZ + 0.12);
    root.add(mirrorHousing);
  }

  // 6. Signature front grille, headlights, taillights & brand cues per Algerian car model!
  const halfW = spec.width * 0.5;
  const frontY = (spec.hoodFrontY + spec.groundClear) * 0.55;

  if (spec.model === 'doblo') {
    // Fiat Doblo: twin horizontal nose grille + high bumper + roof rails + tall upright rear lamps
    const upperGrille = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.56, 0.15, 0.05), trimMat);
    upperGrille.position.set(0, spec.hoodFrontY - 0.10, spec.frontZ);
    root.add(upperGrille);
    const chromeBar = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.54, 0.028, 0.058), chromeMat);
    chromeBar.position.set(0, spec.hoodFrontY - 0.08, spec.frontZ - 0.004);
    root.add(chromeBar);
    const lowerGrille = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.66, 0.18, 0.06), trimMat);
    lowerGrille.position.set(0, spec.groundClear + 0.22, spec.frontZ - 0.005);
    root.add(lowerGrille);

    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.07), headMat);
      hl.position.set(sx * (halfW - 0.24), spec.hoodFrontY - 0.08, spec.frontZ + 0.01);
      root.add(hl);
      // Iconic Doblo tall vertical dual-cluster rear lamps
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.62, 0.06), tailMat);
      tl.position.set(sx * (halfW - 0.13), spec.beltY + 0.12, spec.rearZ);
      root.add(tl);
    }
  } else if (spec.model === 'peugeot207') {
    // Peugeot 207: wide "smiling" lower mouth grille + swept back teardrop headlights + rear roof spoiler + ruby boomerang lights
    const mouthGrille = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.68, 0.22, 0.06), trimMat);
    mouthGrille.position.set(0, spec.groundClear + 0.22, spec.frontZ - 0.004);
    root.add(mouthGrille);
    const mouthBar = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.62, 0.03, 0.068), chromeMat);
    mouthBar.position.set(0, spec.groundClear + 0.23, spec.frontZ - 0.006);
    root.add(mouthBar);

    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.24), headMat);
      hl.position.set(sx * (halfW - 0.24), frontY + 0.08, spec.frontZ + 0.10);
      hl.rotation.y = sx * -0.25;
      root.add(hl);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.07), tailMat);
      tl.position.set(sx * (halfW - 0.19), spec.rearDeckY - 0.04, spec.rearZ);
      root.add(tl);
    }
  } else if (spec.model === 'leon') {
    // SEAT Leon ("Lion"): sharp black hexagonal grille, angled triangle LED DRLs, hatch spoiler & twin chrome exhaust!
    const hexGrille = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.46, 0.16, 0.05), trimMat);
    hexGrille.position.set(0, frontY + 0.08, spec.frontZ - 0.004);
    root.add(hexGrille);
    const grilleRim = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.48, 0.024, 0.056), chromeMat);
    grilleRim.position.set(0, frontY + 0.01, spec.frontZ - 0.006);
    root.add(grilleRim);

    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.095, 0.08), headMat);
      hl.position.set(sx * (halfW - 0.24), frontY + 0.09, spec.frontZ + 0.01);
      hl.rotation.z = sx * 0.12;
      root.add(hl);
      // Wide sleek Leon LED taillight blades
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.11, 0.06), tailMat);
      tl.position.set(sx * (halfW - 0.30), spec.rearDeckY - 0.02, spec.rearZ);
      root.add(tl);
    }
  } else if (spec.model === 'symbol') {
    // Renault Symbol: sleek twin chrome horizontal nose grille + center diamond badge + wide trunk bar + rounded sedan lamps
    const upperGrille = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.58, 0.12, 0.05), trimMat);
    upperGrille.position.set(0, frontY + 0.10, spec.frontZ - 0.004);
    root.add(upperGrille);
    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.065), chromeMat);
    badge.position.set(0, frontY + 0.10, spec.frontZ - 0.006);
    badge.rotation.z = Math.PI / 4;
    root.add(badge);
    const trunkChrome = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.52, 0.032, 0.04), chromeMat);
    trunkChrome.position.set(0, spec.rearDeckY - 0.08, spec.rearZ + 0.006);
    root.add(trunkChrome);

    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.14, 0.07), headMat);
      hl.position.set(sx * (halfW - 0.24), frontY + 0.10, spec.frontZ + 0.01);
      root.add(hl);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.06), tailMat);
      tl.position.set(sx * (halfW - 0.24), spec.rearDeckY - 0.04, spec.rearZ);
      root.add(tl);
    }
  } else {
    // Dacia Logan: horizontal twin chrome-accent grille bars + chunky upright sedan taillights
    const grille = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.60, 0.14, 0.05), trimMat);
    grille.position.set(0, frontY + 0.09, spec.frontZ - 0.004);
    root.add(grille);
    const slat = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.54, 0.03, 0.06), chromeMat);
    slat.position.set(0, frontY + 0.11, spec.frontZ - 0.008);
    root.add(slat);

    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.07), headMat);
      hl.position.set(sx * (halfW - 0.23), frontY + 0.09, spec.frontZ + 0.01);
      root.add(hl);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.06), tailMat);
      tl.position.set(sx * (halfW - 0.20), spec.rearDeckY - 0.06, spec.rearZ);
      root.add(tl);
    }
  }

  // Optional longitudinal roof rails (Doblo) or rear sport spoiler (207 / Leon)
  if (spec.hasRoofRails) {
    for (const sx of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, (spec.roofRearZ - spec.windshieldTopZ) * 0.88), trimMat);
      rail.position.set(sx * (spec.cabinW * 0.40), spec.roofY + 0.04, (spec.windshieldTopZ + spec.roofRearZ) * 0.5);
      root.add(rail);
    }
  }
  if (spec.hasSpoiler) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(spec.cabinW * 0.92, 0.055, 0.20), spec.model === 'leon' ? trimMat : bodyMat);
    wing.position.set(0, spec.roofY + 0.02, spec.roofRearZ + 0.04);
    wing.rotation.x = 0.12;
    root.add(wing);
  }

  // Exhaust tips
  const exhaustOffsets = spec.dualExhaust ? [-0.52, -0.40] : [-0.48];
  for (const ex of exhaustOffsets) {
    const pipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, 0.12, 10).rotateX(Math.PI / 2),
      chromeMat
    );
    pipe.position.set(ex, spec.groundClear + 0.06, spec.rearZ + 0.01);
    root.add(pipe);
  }

  // Algerian taxi livery & lightbox
  if (spec.isTaxi) {
    const checkerMat = new THREE.MeshBasicMaterial({ map: textures.taxiCheckerMap });
    const band = new THREE.Mesh(new THREE.BoxGeometry(spec.width + 0.018, 0.14, 2.35), checkerMat);
    band.position.set(0, spec.wheelR + 0.24, 0.04);
    root.add(band);

    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.13, 0.18),
      new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 0.95 })
    );
    sign.position.set(0, spec.roofY + 0.075, -0.10);
    root.add(sign);
  }

  // Police interceptor livery & strobes
  let lightRedMat: THREE.MeshStandardMaterial | undefined;
  let lightBlueMat: THREE.MeshStandardMaterial | undefined;
  if (spec.isPolice) {
    const navyMat = new THREE.MeshPhysicalMaterial({ color: 0x0f2b5c, roughness: 0.25, metalness: 0.45, clearcoat: 0.8 });
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(spec.width + 0.016, 0.19, len * 0.72), navyMat);
    stripe.position.set(0, spec.wheelR + 0.22, 0.05);
    root.add(stripe);

    const hoodOverlay = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.76, 0.04, 1.05), navyMat);
    hoodOverlay.position.set(0, (spec.hoodFrontY + spec.hoodCowlY) * 0.5 + 0.02, spec.frontAxleZ - 0.14);
    hoodOverlay.rotation.x = 0.12;
    root.add(hoodOverlay);

    const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.07, 0.24), trimMat);
    barBase.position.set(0, spec.roofY + 0.045, 0.04);
    root.add(barBase);

    lightBlueMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, emissive: 0x3b82f6, emissiveIntensity: 4.5 });
    lightRedMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, emissive: 0xef4444, emissiveIntensity: 4.5 });
    const domeB = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.10, 0.22), lightBlueMat);
    domeB.position.set(-0.32, spec.roofY + 0.095, 0.04);
    root.add(domeB);
    const domeR = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.10, 0.22), lightRedMat);
    domeR.position.set(0.32, spec.roofY + 0.095, 0.04);
    root.add(domeR);
  }

  // Spinning alloy wheels + yellow Algerian rear plate + white front plate
  const wheelOffsetX = spec.width * 0.5 - spec.wheelW * 0.42;
  for (const wz of [spec.frontAxleZ, spec.rearAxleZ]) {
    for (const wx of [-wheelOffsetX, wheelOffsetX]) {
      const w = makeCarWheel(spec.wheelR, spec.wheelW, spec.rimColor);
      w.position.set(wx, spec.wheelR, wz);
      root.add(w);
      wheels.push(w);
    }
  }

  const rearPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.50, 0.125), plateMat);
  rearPlate.position.set(0, spec.groundClear + 0.29, spec.rearZ + 0.008);
  root.add(rearPlate);

  const frontPlateMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9 });
  const frontPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.115), frontPlateMat);
  frontPlate.position.set(0, spec.groundClear + 0.18, spec.frontZ - 0.012);
  frontPlate.rotation.y = Math.PI;
  root.add(frontPlate);

  return { root, wheels, lightRedMat, lightBlueMat };
}

const CAR_MODEL_SPECS: Record<AlgerianCarModel, SculptedCarSpec> = {
  doblo: {
    model: 'doblo',
    width: 1.82,
    frontZ: -2.14,
    rearZ: 2.16,
    frontAxleZ: -1.30,
    rearAxleZ: 1.38,
    wheelR: 0.32,
    wheelW: 0.22,
    groundClear: 0.19,
    hoodFrontY: 0.88,
    hoodCowlY: 1.04,
    windshieldTopZ: -0.58,
    roofRearZ: 1.86,
    roofY: 1.79,
    beltY: 1.08,
    trunkZ: 2.08,
    trunkY: 1.05,
    rearDeckY: 0.96,
    cabinW: 1.62,
    rimColor: 0xc2cbd4,
    hasRoofRails: true,
  },
  peugeot207: {
    model: 'peugeot207',
    width: 1.74,
    frontZ: -1.98,
    rearZ: 1.98,
    frontAxleZ: -1.24,
    rearAxleZ: 1.24,
    wheelR: 0.305,
    wheelW: 0.21,
    groundClear: 0.16,
    hoodFrontY: 0.68,
    hoodCowlY: 0.88,
    windshieldTopZ: -0.22,
    roofRearZ: 1.22,
    roofY: 1.44,
    beltY: 0.92,
    trunkZ: 1.84,
    trunkY: 0.96,
    rearDeckY: 0.84,
    cabinW: 1.48,
    rimColor: 0xd1d8e0,
    hasSpoiler: true,
  },
  symbol: {
    model: 'symbol',
    width: 1.74,
    frontZ: -2.10,
    rearZ: 2.10,
    frontAxleZ: -1.26,
    rearAxleZ: 1.28,
    wheelR: 0.305,
    wheelW: 0.21,
    groundClear: 0.17,
    hoodFrontY: 0.72,
    hoodCowlY: 0.90,
    windshieldTopZ: -0.24,
    roofRearZ: 0.95,
    roofY: 1.47,
    beltY: 0.94,
    trunkZ: 1.64,
    trunkY: 0.99,
    rearDeckY: 0.94,
    cabinW: 1.48,
    rimColor: 0xc8d0d8,
  },
  leon: {
    model: 'leon',
    width: 1.78,
    frontZ: -2.08,
    rearZ: 2.08,
    frontAxleZ: -1.30,
    rearAxleZ: 1.32,
    wheelR: 0.315,
    wheelW: 0.23,
    groundClear: 0.15,
    hoodFrontY: 0.64,
    hoodCowlY: 0.86,
    windshieldTopZ: -0.18,
    roofRearZ: 1.26,
    roofY: 1.41,
    beltY: 0.91,
    trunkZ: 1.92,
    trunkY: 0.96,
    rearDeckY: 0.86,
    cabinW: 1.50,
    rimColor: 0x7a8492,
    hasSpoiler: true,
    dualExhaust: true,
  },
  logan: {
    model: 'logan',
    width: 1.75,
    frontZ: -2.12,
    rearZ: 2.12,
    frontAxleZ: -1.28,
    rearAxleZ: 1.30,
    wheelR: 0.31,
    wheelW: 0.21,
    groundClear: 0.18,
    hoodFrontY: 0.74,
    hoodCowlY: 0.92,
    windshieldTopZ: -0.28,
    roofRearZ: 0.98,
    roofY: 1.50,
    beltY: 0.96,
    trunkZ: 1.70,
    trunkY: 1.02,
    rearDeckY: 0.97,
    cabinW: 1.50,
    rimColor: 0xc2cbd4,
  },
};

/**
 * Builds composite 3D Algerian highway traffic vehicles (Fiat Doblo, Peugeot 207, Renault Symbol,
 * SEAT Leon, Dacia Logan, yellow Algerian Taxi, Semi-Truck, and rival TMAX).
 * Forward direction is -Z, bottom-center grounded at Y = 0.
 */
export function buildTrafficVehicle(
  archetype: TrafficArchetype['id'],
  colorHex: number,
  textures: GameTextureSet
): TrafficRig {
  if (archetype === 'truck') {
    const root = new THREE.Group();
    const wheels: THREE.Object3D[] = [];
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: colorHex,
      roughness: 0.32,
      metalness: 0.45,
      clearcoat: 0.65,
    });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.78 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd8e0e8, roughness: 0.16, metalness: 0.92 });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x111c28, roughness: 0.08, metalness: 0.6, clearcoat: 0.9 });
    const tailMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, emissive: 0xef4444, emissiveIntensity: 1.4 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0c2, emissiveIntensity: 1.3 });
    const plateMat = new THREE.MeshBasicMaterial({ map: textures.algerianPlateMap });

    const sh = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 11.4).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: textures.contactShadowMap, transparent: true, opacity: 0.6, depthWrite: false })
    );
    sh.position.y = 0.02;
    root.add(sh);

    // Sculpted cab silhouette
    const cabShape = new THREE.Shape();
    cabShape.moveTo(-4.95, 0.38);
    cabShape.lineTo(-2.45, 0.38);
    cabShape.lineTo(-2.45, 2.75);
    cabShape.lineTo(-4.52, 2.75);
    cabShape.lineTo(-4.88, 1.56);
    cabShape.lineTo(-4.95, 0.95);
    cabShape.closePath();
    const cab = new THREE.Mesh(extrudeSideProfile(cabShape, 2.38, 0.05, 0.04, 3, 8), bodyMat);
    cab.castShadow = true;
    root.add(cab);

    const wind = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.88, 0.06), glassMat);
    wind.position.set(0, 2.12, -4.74);
    wind.rotation.x = 0.28;
    root.add(wind);

    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.56, 0.06), trimMat);
    grille.position.set(0, 1.15, -4.96);
    root.add(grille);

    for (const hx of [-0.88, 0.88]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.06), headMat);
      hl.position.set(hx, 0.72, -4.96);
      root.add(hl);
    }
    for (const sx of [-1.12, 1.12]) {
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.45, 8), chromeMat);
      stack.position.set(sx, 2.65, -2.56);
      root.add(stack);
    }

    const trailerMat = new THREE.MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.65, metalness: 0.15 });
    const trailer = new THREE.Mesh(new THREE.BoxGeometry(2.48, 2.86, 7.6), trailerMat);
    trailer.position.set(0, 2.05, 1.25);
    trailer.castShadow = true;
    root.add(trailer);

    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(2.52, 0.24, 7.62),
      new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.55 })
    );
    stripe.position.set(0, 1.35, 1.25);
    root.add(stripe);

    for (const wz of [-4.0, -1.8, 2.6, 3.85]) {
      for (const wx of [-1.18, 1.18]) {
        const w = makeCarWheel(0.46, 0.34, 0x9aa4ae);
        w.position.set(wx, 0.46, wz);
        root.add(w);
        wheels.push(w);
      }
    }
    for (const tx of [-0.95, 0.95]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.06), tailMat);
      tl.position.set(tx, 0.82, 5.06);
      root.add(tl);
    }
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.14), plateMat);
    plate.position.set(0, 0.72, 5.07);
    root.add(plate);
    return { root, wheels };
  }

  if (archetype === 'bike') {
    const root = new THREE.Group();
    const rival = buildMotorcycle('tmax', textures.contactShadowMap);
    rival.root.scale.setScalar(0.95);
    root.add(rival.root);
    return { root, wheels: [rival.frontWheel, rival.rearWheel] };
  }

  if (archetype === 'doblo' || archetype === 'van') {
    return buildSculptedCarRig(CAR_MODEL_SPECS.doblo, colorHex, textures);
  }
  if (archetype === 'peugeot207') {
    return buildSculptedCarRig(CAR_MODEL_SPECS.peugeot207, colorHex, textures);
  }
  if (archetype === 'leon') {
    return buildSculptedCarRig(CAR_MODEL_SPECS.leon, colorHex, textures);
  }
  if (archetype === 'symbol') {
    return buildSculptedCarRig(CAR_MODEL_SPECS.symbol, colorHex, textures);
  }
  if (archetype === 'taxi') {
    return buildSculptedCarRig({ ...CAR_MODEL_SPECS.symbol, isTaxi: true }, 0xeab308, textures);
  }

  // 'logan' or backwards-compatible 'sedan'
  return buildSculptedCarRig(CAR_MODEL_SPECS.logan, colorHex, textures);
}

/**
 * Builds a realistic overhead Algerian highway gantry with green/blue bilingual sign board.
 */
export function buildHighwayGantry(map: MapConfig, kmRemaining: number, anisotropy: number): THREE.Group {
  const g = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x8d99a6,
    roughness: 0.42,
    metalness: 0.78,
  });

  const pillarGeo = new THREE.CylinderGeometry(0.24, 0.32, 9.2, 8);
  const halfSpan = map.roadWidth * 0.5 + 1.4;
  for (const sx of [-halfSpan, halfSpan]) {
    const p = new THREE.Mesh(pillarGeo, steelMat);
    p.position.set(sx, 4.6, 0);
    p.castShadow = true;
    g.add(p);
  }

  const beam = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 2 + 0.8, 0.42, 0.46), steelMat);
  beam.position.set(0, 8.9, 0);
  g.add(beam);

  const signTex = makeHighwaySignTexture(map, kmRemaining, anisotropy);
  const signBoard = new THREE.Mesh(
    new THREE.BoxGeometry(11.6, 2.85, 0.18),
    [
      steelMat,
      steelMat,
      steelMat,
      steelMat,
      new THREE.MeshBasicMaterial({ map: signTex }),
      steelMat,
    ]
  );
  signBoard.position.set(0, 8.2, 0.24);
  g.add(signBoard);

  return g;
}

/**
 * Builds a glowing nitro canister pickup sitting flush on the asphalt road.
 */
export function buildNitroPickup(contactShadowMap: THREE.Texture): THREE.Group {
  const g = new THREE.Group();
  const sh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: contactShadowMap, transparent: true, opacity: 0.55, depthWrite: false })
  );
  sh.position.y = 0.03;
  g.add(sh);

  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.26, 0.26, 0.86, 12),
    new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0284c7,
      emissiveIntensity: 0.9,
      roughness: 0.22,
      metalness: 0.75,
    })
  );
  body.position.y = 0.78;
  g.add(body);

  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.24, 0.22, 10),
    new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.28, metalness: 0.85 })
  );
  cap.position.y = 1.32;
  g.add(cap);

  return g;
}

/**
 * Builds a composite Constantine suspension bridge pylon arch inspired by Sidi M'Cid / Salah Bey.
 */
export function buildConstantineBridgeLandmark(rockMap: THREE.Texture): THREE.Group {
  const g = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({
    map: rockMap,
    color: 0xe0d6c2,
    roughness: 0.92,
  });
  const cableMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.35,
    metalness: 0.8,
  });

  // Two monumental stone pylons flanking the highway
  for (const sx of [-10.5, 10.5]) {
    const legA = new THREE.Mesh(new THREE.BoxGeometry(2.4, 34, 2.8), stoneMat);
    legA.position.set(sx, 17, 0);
    g.add(legA);
  }
  const topArch = new THREE.Mesh(new THREE.BoxGeometry(24, 3.6, 2.6), stoneMat);
  topArch.position.set(0, 32, 0);
  g.add(topArch);

  const deckArch = new THREE.Mesh(new THREE.BoxGeometry(23, 1.4, 3.2), stoneMat);
  deckArch.position.set(0, 22, 0);
  g.add(deckArch);

  // Diagonal suspension cables fanning across the sky
  for (let i = 1; i <= 5; i++) {
    const cableLen = 18 + i * 5.2;
    for (const sx of [-10.2, 10.2]) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, cableLen, 6), cableMat);
      c.position.set(sx, 31 - i * 1.4, i * 4.2);
      c.rotation.x = 0.72 + i * 0.06;
      g.add(c);
    }
  }

  return g;
}

/**
 * Builds a Hoggar sandstone volcanic spire / butte for epic Sahara spawn vista depth.
 */
export function buildHoggarSpire(rockMap: THREE.Texture, height: number, radius: number): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    map: rockMap,
    color: 0xc47b52,
    roughness: 0.96,
    metalness: 0.02,
  });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.72, radius * 1.15, height * 0.52, 7), mat);
  base.position.y = height * 0.25;
  g.add(base);

  const mid = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.42, radius * 0.72, height * 0.34, 6), mat);
  mid.position.y = height * 0.62;
  mid.rotation.y = 0.4;
  g.add(mid);

  const cap = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.42, height * 0.28, 6), mat);
  cap.position.y = height * 0.88;
  g.add(cap);

  return g;
}

/**
 * Builds a Mediterranean whitewashed Algerian villa / coastal house for the Bejaia-Jijel Corniche.
 */
export function buildKabylieHouse(): THREE.Group {
  const g = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x9e9583, roughness: 0.94 });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.86 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xb45333, roughness: 0.78 });
  const winMat = new THREE.MeshStandardMaterial({ color: 0x1d4e89, roughness: 0.35 });

  // Deep stone foundation plinth so villa never floats on sloping hills
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(7.2, 5.2, 6.0), baseMat);
  plinth.position.y = -2.2;
  g.add(plinth);

  const body = new THREE.Mesh(new THREE.BoxGeometry(6.8, 4.8, 5.6), wallMat);
  body.position.y = 2.4;
  body.castShadow = true;
  g.add(body);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(5.1, 1.8, 4), roofMat);
  roof.position.y = 5.65;
  roof.rotation.y = Math.PI / 4;
  g.add(roof);

  for (const wx of [-1.7, 1.7]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.2, 0.14), winMat);
    win.position.set(wx, 3.0, 2.82);
    g.add(win);
  }
  return g;
}

/**
 * Builds a realistic Algerian date palm with gracefully arched blade fronds.
 */
export function buildPalmTree(): THREE.Group {
  const g = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6f4e37, roughness: 0.94 });
  const frondMat = new THREE.MeshStandardMaterial({ color: 0x316d36, roughness: 0.78, side: THREE.DoubleSide });

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.28, 7.6, 8), trunkMat);
  trunk.position.y = 3.8;
  trunk.rotation.z = 0.05;
  trunk.castShadow = true;
  g.add(trunk);

  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    const pivot = new THREE.Group();
    pivot.position.set(0.18, 7.4, 0);
    pivot.rotation.y = ang;

    const seg1 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 2.0), frondMat);
    seg1.position.set(0, 0.18, 1.0);
    seg1.rotation.x = -0.22;
    pivot.add(seg1);

    const seg2 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, 1.7), frondMat);
    seg2.position.set(0, -0.08, 2.65);
    seg2.rotation.x = 0.36;
    pivot.add(seg2);

    g.add(pivot);
  }
  return g;
}

export function buildPineTree(): THREE.Group {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2, 0.32, 3.2, 6),
    new THREE.MeshStandardMaterial({ color: 0x5c402c, roughness: 0.94 })
  );
  trunk.position.y = 1.6;
  g.add(trunk);

  const foliageMat = new THREE.MeshStandardMaterial({ color: 0x285432, roughness: 0.85 });
  const c1 = new THREE.Mesh(new THREE.ConeGeometry(2.3, 4.2, 7), foliageMat);
  c1.position.y = 4.2;
  g.add(c1);
  const c2 = new THREE.Mesh(new THREE.ConeGeometry(1.7, 3.5, 7), foliageMat);
  c2.position.y = 6.3;
  g.add(c2);
  return g;
}

/**
 * Builds an Oran Front-de-Mer seafront boulevard Haussmann-style coastal building.
 */
export function buildOranBuilding(): THREE.Group {
  const g = new THREE.Group();
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xf4f0e8, roughness: 0.82 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xd6cbb8, roughness: 0.78 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xb84e32, roughness: 0.74 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.25, metalness: 0.6 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x1e242b, roughness: 0.5, metalness: 0.7 });

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(10.5, 6.0, 9.0), trimMat);
  plinth.position.y = -2.4;
  g.add(plinth);

  const body = new THREE.Mesh(new THREE.BoxGeometry(9.8, 12.5, 8.2), wallMat);
  body.position.y = 6.2;
  body.castShadow = true;
  g.add(body);

  const cornice = new THREE.Mesh(new THREE.BoxGeometry(10.4, 0.7, 8.8), trimMat);
  cornice.position.y = 12.6;
  g.add(cornice);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(9.6, 1.1, 8.0), roofMat);
  roof.position.y = 13.4;
  g.add(roof);

  for (let floor = 0; floor < 3; floor++) {
    const wy = 3.2 + floor * 3.3;
    for (const wx of [-2.7, 0, 2.7]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.7, 0.16), glassMat);
      win.position.set(wx, wy, 4.12);
      g.add(win);
      const balcony = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.55, 0.45), ironMat);
      balcony.position.set(wx, wy - 0.65, 4.28);
      g.add(balcony);
    }
    for (const wz of [-2.4, 0, 2.4]) {
      const winSide = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.7, 1.3), glassMat);
      winSide.position.set(4.92, wy, wz);
      g.add(winSide);
      const balcSide = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.55, 1.75), ironMat);
      balcSide.position.set(5.08, wy - 0.65, wz);
      g.add(balcSide);
    }
  }
  return g;
}

/**
 * Builds layered Oran Mediterranean limestone coastal cliff formations.
 */
export function buildCoastalCliff(rockMap: THREE.Texture): THREE.Group {
  const g = new THREE.Group();
  const cliffMat = new THREE.MeshStandardMaterial({
    map: rockMap,
    color: 0xc8b599,
    roughness: 0.94,
    metalness: 0.02,
  });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 11.5, 16, 7), cliffMat);
  base.position.y = 7.5;
  g.add(base);
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(4.8, 7.6, 9, 6), cliffMat);
  crown.position.set(1.2, 18.5, -0.8);
  crown.rotation.y = 0.6;
  g.add(crown);
  return g;
}

/**
 * Builds an Algerian Police / DGSN sculpted interceptor cruiser with alternating red/blue roof lightbar strobes.
 */
export function buildPoliceCarRig(textures: GameTextureSet): PoliceCarRig {
  const built = buildSculptedCarRig({ ...CAR_MODEL_SPECS.leon, isPolice: true }, 0xf4f7fb, textures);
  return {
    root: built.root,
    wheels: built.wheels,
    lightRedMat: built.lightRedMat!,
    lightBlueMat: built.lightBlueMat!,
  };
}

/**
 * Builds an angled stunt launch ramp for Police Pursuit & Stunt mode.
 */
export function buildStuntRamp(): THREE.Group {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(6.0, 0);
  shape.lineTo(6.0, 1.35);
  shape.closePath();

  const rampGeo = new THREE.ExtrudeGeometry(shape, { depth: 2.75, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2 });
  rampGeo.translate(0, 0, -1.375);
  rampGeo.rotateY(Math.PI / 2); // ramp climbs toward -Z!
  rampGeo.computeVertexNormals();

  const steelMat = new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.48, metalness: 0.62 });
  const rampMesh = new THREE.Mesh(rampGeo, steelMat);
  rampMesh.castShadow = true;
  rampMesh.receiveShadow = true;
  g.add(rampMesh);

  // Glowing yellow/amber hazard deck stripe facing approaching rider (+Z -> -Z)
  const deckMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xeab308,
    emissiveIntensity: 0.85,
    roughness: 0.35,
  });
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.05, 5.8), deckMat);
  stripe.position.set(0, 0.68, -3.0);
  stripe.rotation.x = Math.atan2(1.35, 6.0);
  g.add(stripe);

  return g;
}

/**
 * Builds a translucent cyan holographic Ghost Replay motorcycle for racing your best time/score.
 */
export function buildGhostBikeRig(bikeId: BikeId, contactShadowMap: THREE.Texture): BikeRig {
  const rig = buildMotorcycle(bikeId, contactShadowMap);
  const ghostMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  rig.root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.castShadow = false;
      m.material = ghostMat;
    }
  });
  return rig;
}
