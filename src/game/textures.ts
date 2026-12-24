import * as THREE from 'three';
import { TEXTURE_PATHS, type MapConfig } from './config';

export interface GameTextureSet {
  asphaltMap: THREE.Texture;
  sandMap: THREE.Texture;
  rockMap: THREE.Texture;
  roadBumpMap: THREE.CanvasTexture;
  roadMarkingsMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  smokePuffMap: THREE.CanvasTexture;
  sparkGlowMap: THREE.CanvasTexture;
  taxiCheckerMap: THREE.CanvasTexture;
  algerianPlateMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeAsphaltCrackBump(size = 512, intensity = 44): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 132 + (rand() - 0.5) * intensity * 2;
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  // Subtle branching hairline cracks & weathered seams for close-up realism
  ctx.strokeStyle = 'rgba(26, 26, 26, 0.72)';
  ctx.lineCap = 'round';
  for (let c = 0; c < 14; c++) {
    let x = rand() * size;
    let y = rand() * size;
    let angle = rand() * Math.PI * 2;
    ctx.lineWidth = 1.0 + rand() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    const steps = 6 + Math.floor(rand() * 10);
    for (let s = 0; s < steps; s++) {
      angle += (rand() - 0.5) * 0.9;
      x += Math.cos(angle) * (8 + rand() * 14);
      y += Math.sin(angle) * (8 + rand() * 14);
      ctx.lineTo(x, y);
      if (rand() < 0.25) {
        const bx = x + Math.cos(angle + (rand() - 0.5) * 1.4) * (10 + rand() * 14);
        const by = y + Math.sin(angle + (rand() - 0.5) * 1.4) * (10 + rand() * 14);
        ctx.moveTo(x, y);
        ctx.lineTo(bx, by);
        ctx.moveTo(x, y);
      }
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Generates crisp Algerian 3-lane highway striping + weathered shoulder rumble texture
 * designed to overlay on the road ribbon using alpha + polygonOffset.
 */
function makeRoadMarkingsTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 1024;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Dark tire-wear tracks + subtle sealed tar crack lines for weathered highway realism
  const laneXFractions = [0.22, 0.5, 0.78];
  for (const lf of laneXFractions) {
    for (const wheelOff of [-0.055, 0.055]) {
      const x = (lf + wheelOff) * w;
      const g = ctx.createLinearGradient(x - 26, 0, x + 26, 0);
      g.addColorStop(0, 'rgba(8, 10, 12, 0)');
      g.addColorStop(0.5, 'rgba(8, 10, 12, 0.30)');
      g.addColorStop(1, 'rgba(8, 10, 12, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - 26, 0, 52, h);
    }
  }

  // Fine sealed tar cracks across the lanes (gives real sense of asphalt grit & speed)
  let seed = 9041;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  ctx.strokeStyle = 'rgba(10, 12, 15, 0.42)';
  ctx.lineCap = 'round';
  for (let c = 0; c < 11; c++) {
    let cx = (0.1 + rand() * 0.8) * w;
    let cy = rand() * h;
    ctx.lineWidth = 1.6 + rand() * 2.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 7; s++) {
      cx += (rand() - 0.5) * 44;
      cy += (rand() - 0.25) * 58;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }

  // Solid outer white shoulder lines
  ctx.fillStyle = 'rgba(244, 241, 232, 0.88)';
  ctx.fillRect(w * 0.075, 0, w * 0.015, h);
  ctx.fillRect(w * 0.91, 0, w * 0.015, h);

  // Crisp subtle red/white shoulder edge curb blocks
  const blockH = h / 8;
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(196, 46, 46, 0.78)' : 'rgba(242, 242, 238, 0.78)';
    ctx.fillRect(0, i * blockH, w * 0.022, blockH);
    ctx.fillRect(w * 0.978, i * blockH, w * 0.022, blockH);
  }

  // Dashed lane divider stripes between the 3 lanes
  ctx.fillStyle = 'rgba(248, 244, 224, 0.92)';
  const dashCount = 4;
  const step = h / dashCount;
  for (const divX of [0.358, 0.642]) {
    for (let i = 0; i < dashCount; i++) {
      ctx.fillRect(w * divX - 7, i * step + step * 0.14, 14, step * 0.50);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  return tex;
}

function makeContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(6, 8, 10, 0.72)');
  grad.addColorStop(0.5, 'rgba(6, 8, 10, 0.34)');
  grad.addColorStop(1, 'rgba(6, 8, 10, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

function makeSmokePuffTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(238, 240, 244, 0.72)');
  grad.addColorStop(0.38, 'rgba(216, 220, 228, 0.42)');
  grad.addColorStop(0.75, 'rgba(180, 186, 198, 0.14)');
  grad.addColorStop(1, 'rgba(160, 166, 178, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

function makeSparkGlowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 248, 200, 1.0)');
  grad.addColorStop(0.35, 'rgba(255, 164, 48, 0.75)');
  grad.addColorStop(1, 'rgba(255, 90, 10, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

function makeTaxiCheckerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, 0, 256, 64);
  const sq = 16;
  ctx.fillStyle = '#14171a';
  for (let x = 0; x < 16; x++) {
    ctx.fillRect(x * sq, x % 2 === 0 ? 16 : 32, sq, sq);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/**
 * Generates authentic Algerian rear license plate (yellow rectangle with black numerals + wilaya code).
 */
function makeAlgerianPlateTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f2c12e';
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = '#111417';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 58);
  ctx.fillStyle = '#111417';
  ctx.font = 'bold 34px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('01842 124 16', 128, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Creates an authentic Algerian highway overhead gantry sign canvas texture (green N-route or blue A1).
 */
export function makeHighwaySignTexture(
  map: MapConfig,
  kmRemaining: number,
  anisotropy: number
): THREE.CanvasTexture {
  const w = 1024;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Background matching official Algerian signage
  ctx.fillStyle = map.signBgHex;
  ctx.fillRect(0, 0, w, h);

  // Outer white reflective border
  ctx.strokeStyle = '#f4f4f0';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, w - 28, h - 28);

  // Red route shield badge on right side
  ctx.fillStyle = map.routeCode.startsWith('A') ? '#d92626' : '#dc2626';
  ctx.fillRect(w - 196, 38, 148, 86);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.strokeRect(w - 196, 38, 148, 86);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 52px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(map.routeCode, w - 122, 82);

  // Distance badge bottom right
  ctx.fillStyle = '#f4f4f0';
  ctx.font = 'bold 44px monospace';
  ctx.fillText(`${Math.max(1, Math.round(kmRemaining))} KM`, w - 122, 184);

  // Arabic primary destination
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = 'bold 74px Cairo, sans-serif';
  ctx.fillText(map.destinationAr, w * 0.42, 92);

  // French/Latin secondary line as on real Algerian highway signage
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = 'bold 40px sans-serif';
  ctx.fillText(map.destinationEn, w * 0.42, 174);

  // Downward highway lane arrows on left
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 12;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const ax of [96, 168]) {
    ctx.beginPath();
    ctx.moveTo(ax, 58);
    ctx.lineTo(ax, 190);
    ctx.moveTo(ax - 22, 160);
    ctx.lineTo(ax, 194);
    ctx.lineTo(ax + 22, 160);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

export function createGameTextures(renderer: THREE.WebGLRenderer): GameTextureSet {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const loader = new THREE.TextureLoader();

  const configureAlbedo = (url: string, rx: number, ry: number): THREE.Texture => {
    const tex = loader.load(url);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(rx, ry);
    tex.anisotropy = maxAniso;
    return tex;
  };

  const asphaltMap = configureAlbedo(TEXTURE_PATHS.asphalt, 2, 1);
  const sandMap = configureAlbedo(TEXTURE_PATHS.sand, 1, 1);
  const rockMap = configureAlbedo(TEXTURE_PATHS.rock, 1, 1);
  const roadBumpMap = makeAsphaltCrackBump(512, 42);
  const roadMarkingsMap = makeRoadMarkingsTexture(maxAniso);
  const contactShadowMap = makeContactShadowTexture();
  const smokePuffMap = makeSmokePuffTexture();
  const sparkGlowMap = makeSparkGlowTexture();
  const taxiCheckerMap = makeTaxiCheckerTexture();
  const algerianPlateMap = makeAlgerianPlateTexture();

  return {
    asphaltMap,
    sandMap,
    rockMap,
    roadBumpMap,
    roadMarkingsMap,
    contactShadowMap,
    smokePuffMap,
    sparkGlowMap,
    taxiCheckerMap,
    algerianPlateMap,
    dispose: () => {
      asphaltMap.dispose();
      sandMap.dispose();
      rockMap.dispose();
      roadBumpMap.dispose();
      roadMarkingsMap.dispose();
      contactShadowMap.dispose();
      smokePuffMap.dispose();
      sparkGlowMap.dispose();
      taxiCheckerMap.dispose();
      algerianPlateMap.dispose();
    },
  };
}
