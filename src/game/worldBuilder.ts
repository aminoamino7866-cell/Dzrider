import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { MAPS, type MapId } from './config';
import {
  buildCoastalCliff,
  buildConstantineBridgeLandmark,
  buildHighwayGantry,
  buildHoggarSpire,
  buildKabylieHouse,
  buildOranBuilding,
  buildPalmTree,
  buildPineTree,
} from './models';
import { roadCenterX, roadHeadingYaw, roadHeightAt, terrainHeightAt } from './roadMath';
import type { GameTextureSet } from './textures';

const ROAD_SEGMENTS_Z = 96;
const ROAD_VISIBLE_AHEAD = 360;
const ROAD_VISIBLE_BEHIND = 45;
const TERRAIN_SEGMENTS_X = 36;
const TERRAIN_SEGMENTS_Z = 56;
const TERRAIN_WIDTH = 260;

const GUARDRAIL_POST_COUNT = 54;
const LAMP_COUNT = 26;
const PROP_COUNT = 42;
const GANTRY_COUNT = 3;

interface PropEntry {
  mesh: THREE.Object3D;
  z: number;
  side: number; // -1 left, +1 right
  offsetX: number;
  scale: number;
  yaw: number;
  alignToRoad?: boolean;
}

interface GantryEntry {
  group: THREE.Group;
  z: number;
}

export class AlgerianWorld {
  public readonly group = new THREE.Group();
  private mapId: MapId = 'corniche';
  private textures: GameTextureSet;
  private scene: THREE.Scene;
  private renderer: THREE.WebGLRenderer;
  private anisotropy: number;

  private sky!: Sky;
  private sunVec = new THREE.Vector3();
  private keyLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private rimLight!: THREE.DirectionalLight;

  // Dynamic curved ribbon geometries
  private roadGeo!: THREE.BufferGeometry;
  private roadMesh!: THREE.Mesh;
  private markingsGeo!: THREE.BufferGeometry;
  private markingsMesh!: THREE.Mesh;
  private terrainGeo!: THREE.BufferGeometry;
  private terrainMesh!: THREE.Mesh;
  private seaMesh: THREE.Mesh | null = null;
  private seaUniforms: { uTime: { value: number } } | null = null;

  // Instanced roadside highway hardware
  private postMesh!: THREE.InstancedMesh;
  private railLeftMesh!: THREE.InstancedMesh;
  private railRightMesh!: THREE.InstancedMesh;
  private lampPoleMesh!: THREE.InstancedMesh;
  private lampHeadMesh!: THREE.InstancedMesh;

  private propsGroup = new THREE.Group();
  private props: PropEntry[] = [];
  private gantriesGroup = new THREE.Group();
  private gantries: GantryEntry[] = [];

  private lastSnapZ = 99999;
  private dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, textures: GameTextureSet, mapId: MapId) {
    this.scene = scene;
    this.renderer = renderer;
    this.textures = textures;
    this.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.mapId = mapId;

    this.initLightsAndSky();
    this.initRoadAndTerrainMeshes();
    this.initGuardrailsAndLamps();
    this.group.add(this.propsGroup);
    this.group.add(this.gantriesGroup);
    scene.add(this.group);

    this.applyMap(mapId, 0);
  }

  private initLightsAndSky(): void {
    this.sky = new Sky();
    this.sky.scale.setScalar(2600);
    this.scene.add(this.sky);

    this.hemiLight = new THREE.HemisphereLight(0x9ecdf5, 0x8b7355, 1.05);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffa85c, 3.35);
    this.keyLight.castShadow = this.renderer.shadowMap.enabled;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.radius = 3.5;
    const d = 55;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.camera.near = 1;
    this.keyLight.shadow.camera.far = 220;
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.024;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    // Warm golden sunset rim/backlight to carve sleek highlights across matte-black fairing & blue rims
    this.rimLight = new THREE.DirectionalLight(0xffb56e, 1.35);
    this.rimLight.position.set(-28, 12, 26);
    this.scene.add(this.rimLight);
  }

  private initRoadAndTerrainMeshes(): void {
    // 1. Road asphalt base ribbon
    this.roadGeo = this.createRibbonGeometry(1, ROAD_SEGMENTS_Z);
    const roadMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.asphaltMap,
      bumpMap: this.textures.roadBumpMap,
      bumpScale: 0.14,
      roughness: 0.64,
      metalness: 0.14,
      envMapIntensity: 0.85,
      side: THREE.DoubleSide,
    });
    this.roadMesh = new THREE.Mesh(this.roadGeo, roadMat);
    this.roadMesh.receiveShadow = true;
    this.group.add(this.roadMesh);

    // 2. Road lane markings overlay (offset +0.035m Y + polygonOffset to guarantee zero Z-fighting)
    this.markingsGeo = this.createRibbonGeometry(1, ROAD_SEGMENTS_Z);
    const markingsMat = new THREE.MeshStandardMaterial({
      map: this.textures.roadMarkingsMap,
      transparent: true,
      roughness: 0.7,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.markingsMesh = new THREE.Mesh(this.markingsGeo, markingsMat);
    this.markingsMesh.receiveShadow = true;
    this.group.add(this.markingsMesh);

    // 3. Surrounding natural terrain grid extending far into horizon fog
    this.terrainGeo = this.createRibbonGeometry(TERRAIN_SEGMENTS_X, TERRAIN_SEGMENTS_Z);
    const terrainMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.sandMap,
      bumpMap: this.textures.roadBumpMap,
      bumpScale: 0.16,
      roughness: 0.94,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    this.terrainMesh = new THREE.Mesh(this.terrainGeo, terrainMat);
    this.terrainMesh.receiveShadow = true;
    this.group.add(this.terrainMesh);

    // 4. Mediterranean Sea plane (used on Corniche map)
    this.seaUniforms = { uTime: { value: 0 } };
    const seaGeo = new THREE.PlaneGeometry(580, 720, 1, 1);
    seaGeo.rotateX(-Math.PI / 2);
    const seaMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.seaUniforms.uTime,
        uDeepColor: { value: new THREE.Color('#135886') },
        uShallowColor: { value: new THREE.Color('#2d95b0') },
        uSunColor: { value: new THREE.Color('#ffc47a') },
        uHorizonColor: { value: new THREE.Color('#e0a67c') },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uDeepColor;
        uniform vec3 uShallowColor;
        uniform vec3 uSunColor;
        uniform vec3 uHorizonColor;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          // Layered coastal waves scrolling softly toward shore
          float w1 = sin(vUv.y * 90.0 + uTime * 1.8 + sin(vUv.x * 28.0) * 1.6);
          float w2 = cos(vUv.x * 58.0 - uTime * 1.2 + vUv.y * 46.0);
          float w3 = sin((vUv.x + vUv.y) * 110.0 - uTime * 2.4);
          float ripple = (w1 * 0.45 + w2 * 0.35 + w3 * 0.20) * 0.5 + 0.5;

          float shore = smoothstep(0.0, 0.28, vUv.x);
          vec3 col = mix(uShallowColor, uDeepColor, shore);

          // Soft sunlit wave crests rather than harsh isolated dots
          float crest = smoothstep(0.55, 0.92, ripple) * 0.22;
          col = mix(col, uSunColor, crest);

          // Golden sunset reflection path along the distant coastal horizon
          float sunPath = smoothstep(0.45, 0.0, abs(vUv.y - 0.58)) * smoothstep(0.15, 0.72, vUv.x);
          col = mix(col, uSunColor * 1.15, sunPath * (0.28 + 0.16 * ripple));

          // Crystal clear HD sea water without fog
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.seaMesh = new THREE.Mesh(seaGeo, seaMat);
    this.seaMesh.position.set(270, -9.8, -160);
    this.group.add(this.seaMesh);
  }

  private createRibbonGeometry(segX: number, segZ: number): THREE.BufferGeometry {
    const vertCount = (segX + 1) * (segZ + 1);
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices: number[] = [];

    for (let iz = 0; iz <= segZ; iz++) {
      for (let ix = 0; ix <= segX; ix++) {
        const idx = iz * (segX + 1) + ix;
        uvs[idx * 2] = ix / segX;
        uvs[idx * 2 + 1] = iz / segZ;
      }
    }

    // Winding order (a, b, c, b, d, c) with +X right and -Z forward produces UP (+Y) normals!
    for (let iz = 0; iz < segZ; iz++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = iz * (segX + 1) + ix;
        const b = a + 1;
        const c = (iz + 1) * (segX + 1) + ix;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  private initGuardrailsAndLamps(): void {
    // Red-white reflective highway posts (Algerian style)
    const postGeo = new THREE.BoxGeometry(0.14, 0.92, 0.14);
    const postMat = new THREE.MeshStandardMaterial({ color: 0xe6e6e1, roughness: 0.6, metalness: 0.1 });
    this.postMesh = new THREE.InstancedMesh(postGeo, postMat, GUARDRAIL_POST_COUNT * 2);
    this.postMesh.frustumCulled = false;
    this.group.add(this.postMesh);

    const railGeo = new THREE.BoxGeometry(0.16, 0.30, 8.2);
    const railMat = new THREE.MeshStandardMaterial({ color: 0xc2cbd2, roughness: 0.42, metalness: 0.68 });
    this.railLeftMesh = new THREE.InstancedMesh(railGeo, railMat, GUARDRAIL_POST_COUNT);
    this.railRightMesh = new THREE.InstancedMesh(railGeo, railMat, GUARDRAIL_POST_COUNT);
    this.railLeftMesh.frustumCulled = false;
    this.railRightMesh.frustumCulled = false;
    this.group.add(this.railLeftMesh);
    this.group.add(this.railRightMesh);

    // Tall curved Algerian highway lighting poles
    const lampPoleGeo = new THREE.CylinderGeometry(0.09, 0.14, 8.5, 6);
    const lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x5c6672, roughness: 0.45, metalness: 0.72 });
    this.lampPoleMesh = new THREE.InstancedMesh(lampPoleGeo, lampPoleMat, LAMP_COUNT);
    this.lampPoleMesh.frustumCulled = false;
    this.group.add(this.lampPoleMesh);

    const lampHeadGeo = new THREE.BoxGeometry(1.5, 0.16, 0.34);
    const lampHeadMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffd58f,
      emissiveIntensity: 0.85,
      roughness: 0.28,
    });
    this.lampHeadMesh = new THREE.InstancedMesh(lampHeadGeo, lampHeadMat, LAMP_COUNT);
    this.lampHeadMesh.frustumCulled = false;
    this.group.add(this.lampHeadMesh);
  }

  public applyMap(mapId: MapId, currentPlayerZ: number): void {
    this.mapId = mapId;
    const cfg = MAPS[mapId];

    // Crystal-clear fog-free North African sky (zero atmospheric haze / whiteout on horizon)
    const skyUniforms = this.sky.material.uniforms;
    skyUniforms['rayleigh'].value = mapId === 'constantine' ? 0.55 : 0.72;
    skyUniforms['mieCoefficient'].value = 0.0012;
    skyUniforms['mieDirectionalG'].value = 0.74;
    if (skyUniforms['cloudCoverage']) skyUniforms['cloudCoverage'].value = 0.14;
    if (skyUniforms['cloudDensity']) skyUniforms['cloudDensity'].value = 0.16;
    const phi = THREE.MathUtils.degToRad(90 - cfg.sunElevation);
    const theta = THREE.MathUtils.degToRad(cfg.sunAzimuth);
    this.sunVec.setFromSphericalCoords(1, phi, theta);
    skyUniforms['sunPosition'].value.copy(this.sunVec);

    // Completely remove fog for crystal-clear HD visibility across the screen
    this.scene.fog = null;
    this.scene.background = new THREE.Color(cfg.fogColor);

    // Crisp sunlight & sky hemisphere balance
    this.keyLight.color.setHex(cfg.keyLightColor);
    this.keyLight.intensity = cfg.keyLightIntensity;
    this.hemiLight.color.setHex(cfg.hemiSkyColor);
    this.hemiLight.groundColor.setHex(cfg.hemiGroundColor);
    this.hemiLight.intensity = cfg.hemiIntensity;
    this.rimLight.color.setHex(mapId === 'constantine' ? 0xa5cbf5 : 0xffcc88);
    this.rimLight.intensity = mapId === 'constantine' ? 0.90 : 1.15;

    // Terrain PBR map swap with rich natural North African earth tones
    const terrainMat = this.terrainMesh.material as THREE.MeshStandardMaterial;
    if (mapId === 'hoggar') {
      terrainMat.map = this.textures.sandMap;
      terrainMat.color.setHex(0xffffff);
    } else if (mapId === 'oran' || mapId === 'corniche') {
      terrainMat.map = this.textures.rockMap;
      terrainMat.color.setHex(0x767d5e); // rich olive-dusk Mediterranean hillside
    } else {
      terrainMat.map = this.textures.rockMap;
      terrainMat.color.setHex(0x808d70);
    }
    terrainMat.needsUpdate = true;

    if (this.seaMesh) {
      this.seaMesh.visible = mapId === 'oran' || mapId === 'corniche';
    }

    this.rebuildProps(currentPlayerZ);
    this.rebuildGantries(currentPlayerZ);
    this.lastSnapZ = 99999;
    this.update(currentPlayerZ, 0);
  }

  private clearGroup(g: THREE.Group): void {
    while (g.children.length > 0) {
      g.remove(g.children[0]);
    }
  }

  private rebuildProps(playerZ: number): void {
    this.clearGroup(this.propsGroup);
    this.props = [];

    for (let i = 0; i < PROP_COUNT; i++) {
      const z = playerZ - 14 - (i / PROP_COUNT) * (ROAD_VISIBLE_AHEAD + 30);
      let mesh: THREE.Object3D;
      let side = i % 2 === 0 ? -1 : 1;
      let offsetX = 14 + (i % 7) * 6.5;
      let scale = 0.88 + ((i * 37) % 100) / 310;
      let alignToRoad = false;

      if (this.mapId === 'oran') {
        if (side === 1) {
          // Oran seafront promenade: palms framing the Mediterranean coast
          mesh = buildPalmTree();
          offsetX = 11.4 + (i % 3) * 1.4;
          scale = 0.88 + (i % 4) * 0.1;
        } else if (i % 4 === 0) {
          // White Haussmann Front-de-Mer coastal buildings aligned parallel to the boulevard
          mesh = buildOranBuilding();
          offsetX = 18.5 + (i % 3) * 4.5;
          scale = 0.92 + (i % 3) * 0.12;
          alignToRoad = true;
        } else if (i % 4 === 2) {
          mesh = buildCoastalCliff(this.textures.rockMap);
          offsetX = 28 + (i % 4) * 8;
          scale = 0.95 + (i % 3) * 0.18;
        } else {
          mesh = buildPalmTree();
          offsetX = 13.0 + (i % 4) * 3.0;
        }
      } else if (this.mapId === 'corniche') {
        if (side === 1) {
          // Sea side: scenic palm trees framing the right coastal shoulder without blocking camera
          mesh = buildPalmTree();
          offsetX = 11.4 + (i % 3) * 1.6;
          scale = 0.84 + (i % 4) * 0.1;
        } else if (i % 6 === 0) {
          mesh = buildKabylieHouse();
          offsetX = 20 + (i % 5) * 6;
          scale = 0.9 + (i % 3) * 0.14;
          alignToRoad = true;
        } else {
          mesh = buildPineTree();
          offsetX = 13.5 + (i % 5) * 5.2;
        }
      } else if (this.mapId === 'hoggar') {
        if (i % 4 === 0) {
          // Epic towering Hoggar volcanic sandstone spires framing the horizon
          const h = 24 + (i % 5) * 12;
          const r = 9 + (i % 4) * 4;
          mesh = buildHoggarSpire(this.textures.rockMap, h, r);
          offsetX = 32 + (i % 5) * 16;
          scale = 1.0;
        } else {
          mesh = buildPalmTree();
          offsetX = 13 + (i % 6) * 4.5;
          scale = 0.9 + (i % 3) * 0.15;
        }
      } else {
        // Constantine & Chifa gorges: monumental bridge arches + alpine pines
        if (i % 14 === 0) {
          mesh = buildConstantineBridgeLandmark(this.textures.rockMap);
          side = 0;
          offsetX = 0;
          scale = 1.0;
        } else {
          mesh = buildPineTree();
          offsetX = 13.5 + (i % 6) * 5.4;
          scale = 0.95 + (i % 4) * 0.18;
        }
      }

      const entry: PropEntry = {
        mesh,
        z,
        side,
        offsetX,
        scale,
        yaw: ((i * 73) % 360) * (Math.PI / 180),
        alignToRoad,
      };
      this.placeProp(entry);
      this.props.push(entry);
      this.propsGroup.add(mesh);
    }
  }

  private placeProp(p: PropEntry): void {
    const cx = roadCenterX(p.z, this.mapId);
    if (p.side === 0) {
      // Landmark spanning over the highway (Constantine bridge pylon)
      p.mesh.position.set(cx, roadHeightAt(p.z, this.mapId) - 1.5, p.z);
      p.mesh.rotation.y = roadHeadingYaw(p.z, this.mapId);
      p.mesh.scale.setScalar(p.scale);
      return;
    }
    const x = cx + p.side * p.offsetX;
    const y = terrainHeightAt(x, p.z, this.mapId);
    // Sink props slightly deeper into hillside terrain so slopes never leave floating corners
    p.mesh.position.set(x, y - 1.25, p.z);
    p.mesh.rotation.y = p.alignToRoad ? roadHeadingYaw(p.z, this.mapId) : p.yaw;
    p.mesh.scale.setScalar(p.scale);
  }

  private rebuildGantries(playerZ: number): void {
    this.clearGroup(this.gantriesGroup);
    this.gantries = [];
    const cfg = MAPS[this.mapId];
    for (let i = 0; i < GANTRY_COUNT; i++) {
      const z = playerZ - 85 - i * 165;
      const kmLeft = Math.max(2, cfg.signDistanceStartKm - i * 6);
      const group = buildHighwayGantry(cfg, kmLeft, this.anisotropy);
      this.placeGantry(group, z);
      this.gantries.push({ group, z });
      this.gantriesGroup.add(group);
    }
  }

  private placeGantry(g: THREE.Group, z: number): void {
    const cx = roadCenterX(z, this.mapId);
    const ry = roadHeightAt(z, this.mapId);
    g.position.set(cx, ry - 0.08, z);
    g.rotation.y = roadHeadingYaw(z, this.mapId);
  }

  public update(playerZ: number, elapsedSec: number): void {
    const cfg = MAPS[this.mapId];

    // Keep sun directional shadow frustum locked tightly around player
    this.keyLight.position.set(
      this.sunVec.x * 95 + roadCenterX(playerZ, this.mapId),
      Math.max(30, this.sunVec.y * 95),
      playerZ + this.sunVec.z * 95
    );
    this.keyLight.target.position.set(roadCenterX(playerZ, this.mapId), roadHeightAt(playerZ, this.mapId), playerZ - 24);
    this.keyLight.target.updateMatrixWorld();

    if (this.seaMesh && this.seaMesh.visible && this.seaUniforms) {
      this.seaUniforms.uTime.value = elapsedSec;
      this.seaMesh.position.set(roadCenterX(playerZ - 140, this.mapId) + 275, -9.8, playerZ - 140);
    }

    // Recycle props seamlessly ahead of the player
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      if (p.z > playerZ + 38) {
        p.z -= ROAD_VISIBLE_AHEAD + 42;
        this.placeProp(p);
      }
    }

    // Recycle overhead Algerian highway gantries
    for (let i = 0; i < this.gantries.length; i++) {
      const gt = this.gantries[i];
      if (gt.z > playerZ + 32) {
        gt.z -= GANTRY_COUNT * 165;
        this.placeGantry(gt.group, gt.z);
      }
    }

    // Update road, lane markings, terrain, guardrails & streetlamps smoothly with scrolling UV phase
    const zStart = playerZ + ROAD_VISIBLE_BEHIND;
    const zEnd = playerZ - ROAD_VISIBLE_AHEAD;
    const uvPhase = playerZ * 0.085;
    const terrainUvPhase = playerZ * 0.032;

    const rPos = this.roadGeo.attributes.position as THREE.BufferAttribute;
    const rUv = this.roadGeo.attributes.uv as THREE.BufferAttribute;
    const mPos = this.markingsGeo.attributes.position as THREE.BufferAttribute;
    const mUv = this.markingsGeo.attributes.uv as THREE.BufferAttribute;
    const halfW = cfg.roadWidth * 0.5;

    for (let iz = 0; iz <= ROAD_SEGMENTS_Z; iz++) {
      const t = iz / ROAD_SEGMENTS_Z;
      const z = zStart + (zEnd - zStart) * t;
      const cx = roadCenterX(z, this.mapId);
      const ry = roadHeightAt(z, this.mapId);
      const vRoad = z * 0.085;
      const vMark = z * 0.085;

      const iL = iz * 2;
      const iR = iL + 1;

      rPos.setXYZ(iL, cx - halfW, ry, z);
      rPos.setXYZ(iR, cx + halfW, ry, z);
      rUv.setXY(iL, 0, vRoad);
      rUv.setXY(iR, 1, vRoad);

      mPos.setXYZ(iL, cx - halfW, ry + 0.028, z);
      mPos.setXYZ(iR, cx + halfW, ry + 0.028, z);
      mUv.setXY(iL, 0, vMark);
      mUv.setXY(iR, 1, vMark);
    }
    rPos.needsUpdate = true;
    rUv.needsUpdate = true;
    this.roadGeo.computeVertexNormals();
    mPos.needsUpdate = true;
    mUv.needsUpdate = true;

    // Only recompute full terrain grid when player moves >= 1.5m to keep software GL snappy
    if (Math.abs(playerZ - this.lastSnapZ) >= 1.5) {
      this.lastSnapZ = playerZ;
      const tPos = this.terrainGeo.attributes.position as THREE.BufferAttribute;
      const tUv = this.terrainGeo.attributes.uv as THREE.BufferAttribute;

      for (let iz = 0; iz <= TERRAIN_SEGMENTS_Z; iz++) {
        const tz = iz / TERRAIN_SEGMENTS_Z;
        const z = zStart + (zEnd - zStart) * tz;
        const cx = roadCenterX(z, this.mapId);
        const vCoord = z * 0.055;

        for (let ix = 0; ix <= TERRAIN_SEGMENTS_X; ix++) {
          const tx = ix / TERRAIN_SEGMENTS_X - 0.5;
          // Non-linear concentration near road shoulder for crisp hills & valleys
          const lateral = Math.sign(tx) * Math.pow(Math.abs(tx * 2), 1.45) * (TERRAIN_WIDTH * 0.5);
          const x = cx + lateral;
          const y = terrainHeightAt(x, z, this.mapId);
          const idx = iz * (TERRAIN_SEGMENTS_X + 1) + ix;
          tPos.setXYZ(idx, x, y, z);
          tUv.setXY(idx, lateral * 0.065, vCoord);
        }
      }
      tPos.needsUpdate = true;
      tUv.needsUpdate = true;
      this.terrainGeo.computeVertexNormals();
    }

    // Snap guardrails and streetlamps to fixed world Z spacing so they never slide!
    const railStep = 7.4;
    const baseRailZ = Math.floor((playerZ + 32) / railStep) * railStep;
    const railHalfW = halfW + 0.42;

    for (let i = 0; i < GUARDRAIL_POST_COUNT; i++) {
      const z = baseRailZ - i * railStep;
      const cx = roadCenterX(z, this.mapId);
      const ry = roadHeightAt(z, this.mapId);
      const yaw = roadHeadingYaw(z, this.mapId);

      // Left post & rail
      this.dummy.position.set(cx - railHalfW, ry + 0.45, z);
      this.dummy.rotation.set(0, yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.postMesh.setMatrixAt(i * 2, this.dummy.matrix);

      this.dummy.position.set(cx - railHalfW, ry + 0.62, z - railStep * 0.5);
      this.dummy.updateMatrix();
      this.railLeftMesh.setMatrixAt(i, this.dummy.matrix);

      // Right post & rail
      this.dummy.position.set(cx + railHalfW, ry + 0.45, z);
      this.dummy.updateMatrix();
      this.postMesh.setMatrixAt(i * 2 + 1, this.dummy.matrix);

      this.dummy.position.set(cx + railHalfW, ry + 0.62, z - railStep * 0.5);
      this.dummy.updateMatrix();
      this.railRightMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.postMesh.instanceMatrix.needsUpdate = true;
    this.railLeftMesh.instanceMatrix.needsUpdate = true;
    this.railRightMesh.instanceMatrix.needsUpdate = true;

    const lampStep = 16;
    const baseLampZ = Math.floor((playerZ + 28) / lampStep) * lampStep;
    for (let i = 0; i < LAMP_COUNT; i++) {
      const z = baseLampZ - i * lampStep;
      const side = this.mapId === 'oran' || this.mapId === 'corniche' ? -1 : i % 2 === 0 ? -1 : 1;
      const cx = roadCenterX(z, this.mapId);
      const ry = roadHeightAt(z, this.mapId);
      const yaw = roadHeadingYaw(z, this.mapId);

      this.dummy.position.set(cx + side * (halfW + 1.1), ry + 4.1, z);
      this.dummy.rotation.set(0, yaw, 0);
      this.dummy.updateMatrix();
      this.lampPoleMesh.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(cx + side * (halfW + 0.35), ry + 8.35, z);
      this.dummy.updateMatrix();
      this.lampHeadMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.lampPoleMesh.instanceMatrix.needsUpdate = true;
    this.lampHeadMesh.instanceMatrix.needsUpdate = true;

    // Suppress unused variable warnings cleanly
    void uvPhase;
    void terrainUvPhase;
  }

  public dispose(): void {
    this.roadGeo.dispose();
    this.markingsGeo.dispose();
    this.terrainGeo.dispose();
    this.scene.remove(this.group);
    this.scene.remove(this.sky);
  }
}
