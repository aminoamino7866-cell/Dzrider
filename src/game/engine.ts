import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  BIKES,
  HITSTOP_CRASH_SEC,
  HITSTOP_NEARMISS_SEC,
  LANE_CENTERS,
  MAPS,
  SPRINT_CHECKPOINT_SPACING_M,
  SPRINT_TOTAL_CHECKPOINTS,
  TRAFFIC_ARCHETYPES,
  type BikeId,
  type CameraMode,
  type GameMode,
  type GamePhase,
  type MapId,
  type TrafficArchetype,
  type VinylId,
} from './config';
import { SoundEngine } from './audio';
import { createCameraRigState, updateDynamicCamera, type CameraRigState } from './camera';
import { loadGltfMotorcycle, type LoadedBikeMeta, type LoadedGltfBike } from './gltfBikeLoader';
import {
  buildGhostBikeRig,
  buildMotorcycle,
  buildNitroPickup,
  buildPoliceCarRig,
  buildStuntRamp,
  buildTrafficVehicle,
  disposeBikeRig,
  type BikeRig,
  type PoliceCarRig,
  type TrafficRig,
} from './models';
import { roadCenterX, roadHeadingYaw, roadHeightAt, roadSlopeY } from './roadMath';
import {
  applyNitroPickup,
  applyTrafficInteractions,
  createInitialRunState,
  msToKmh,
  stepSimulation,
  triggerStuntRampLaunch,
  type GrauZone,
  type PlayerInput,
  type RunState,
  type TrafficBox,
} from './rules';
import type { GhostSample } from './storage';
import { createGameTextures, type GameTextureSet } from './textures';
import { AlgerianWorld } from './worldBuilder';

export interface HudSnapshot {
  phase: GamePhase;
  mapId: MapId;
  bikeId: BikeId;
  mode: GameMode;
  cameraMode: CameraMode;
  speedKmh: number;
  rpmRatio: number;
  gear: number;
  nitroRatio: number;
  nitroActive: boolean;
  integrity: number;
  score: number;
  combo: number;
  nearMissCount: number;
  distanceM: number;
  topSpeedKmh: number;
  elapsedSec: number;
  timeRemainingSec: number;
  checkpointsPassed: number;
  totalCheckpoints: number;
  wheelieAngleDeg: number;
  grauZone: GrauZone;
  grauDistanceM: number;
  drifting: boolean;
  wantedLevel: number;
  policeGapM: number;
  bustedProgress: number;
  jumpsCompleted: number;
  airborne: boolean;
  hasGhost: boolean;
  customBikeMeta: LoadedBikeMeta | null;
  eventTag: 'none' | 'nearmiss' | 'checkpoint' | 'pickup' | 'crash' | 'flip' | 'stunt';
  eventSeq: number;
}

interface TrafficEntity {
  box: TrafficBox;
  rig: TrafficRig;
}

interface PickupEntity {
  laneOffset: number;
  z: number;
  mesh: THREE.Group;
  collected: boolean;
}

interface ParticleSlot {
  active: boolean;
  life: number;
  maxLife: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scale: number;
  color: THREE.Color;
}

interface SmokeSlot {
  active: boolean;
  life: number;
  maxLife: number;
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  baseScale: number;
}

const PARTICLE_POOL_SIZE = 72;
const SMOKE_POOL_SIZE = 28;
const TRAFFIC_COUNT = 12;
const PICKUP_COUNT = 3;

export class DzRiderEngine {
  private container: HTMLElement;
  private onHudUpdate: (snap: HudSnapshot) => void;
  private onRunEnd: (phase: 'victory' | 'gameover', snap: HudSnapshot) => void;

  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private hdrTarget: THREE.WebGLRenderTarget | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: GameTextureSet;
  private world: AlgerianWorld;
  private sound: SoundEngine;

  private bikeRig: BikeRig;
  private bikeContainer = new THREE.Group();
  private customBodyHex: number | null = null;
  private customVinylId: VinylId = 'none';
  private customBike: LoadedGltfBike | null = null;
  private customBikeFile: File | null = null;
  private customBikeMeta: LoadedBikeMeta | null = null;
  private customBikeFlipped = false;

  private trafficPool: TrafficEntity[] = [];
  private pickups: PickupEntity[] = [];

  // Police pursuit & stunt park entities
  private policeCar: PoliceCarRig | null = null;
  private policeLaneOffset = 0;
  private ramps: { mesh: THREE.Group; laneOffset: number; z: number; triggered: boolean }[] = [];

  // Local ghost replay racer
  private ghostRig: BikeRig | null = null;
  private ghostContainer = new THREE.Group();
  private playbackGhost: GhostSample[] = [];
  private recordedGhost: GhostSample[] = [];
  private lastGhostRecordDist = -999;

  // Pooled zero-GC additive spark streaks & soft billowing tire-smoke sprites
  private particleMesh: THREE.InstancedMesh;
  private particles: ParticleSlot[] = [];
  private particleCursor = 0;
  private smokePool: SmokeSlot[] = [];
  private smokeCursor = 0;
  private scrapeLight: THREE.PointLight;

  private phase: GamePhase = 'title';
  private mapId: MapId;
  private bikeId: BikeId;
  private mode: GameMode;
  private cameraMode: CameraMode = 'chase';
  private state: RunState;

  private input: PlayerInput = {
    throttle: false,
    brake: false,
    left: false,
    right: false,
    nitro: false,
    wheelie: false,
  };

  private keysHeld = new Set<string>();
  private touchSteer = 0; // -1, 0, 1
  private touchThrottle = false;
  private touchBrake = false;
  private touchNitro = false;

  private frameId = 0;
  private lastTimestamp = 0;
  private elapsedClock = 0;
  private hudEmitAccum = 0;
  private nextTrafficId = 1;
  private cameraRig: CameraRigState = createCameraRigState();
  private wheelSpin = 0;
  private suspensionY = 0;
  private suspensionVel = 0;
  private prevWheelieDeg = 0;
  private eventTag: HudSnapshot['eventTag'] = 'none';
  private eventSeq = 0;
  private disposed = false;

  // Pre-allocated scratch math helpers (zero GC inside render loop)
  private _cockpitWorld = new THREE.Vector3();
  private _targetCamPos = new THREE.Vector3();
  private _targetCamLook = new THREE.Vector3();
  private _dummy = new THREE.Object3D();
  private _tmpColor = new THREE.Color();

  constructor(
    container: HTMLElement,
    initialMapId: MapId,
    initialBikeId: BikeId,
    initialMode: GameMode,
    muted: boolean,
    initialBodyHex: number | null,
    initialVinylId: VinylId,
    initialGhostSamples: GhostSample[],
    onHudUpdate: (snap: HudSnapshot) => void,
    onRunEnd: (phase: 'victory' | 'gameover', snap: HudSnapshot, recordedGhost: GhostSample[]) => void
  ) {
    this.container = container;
    this.mapId = initialMapId;
    this.bikeId = initialBikeId;
    this.mode = initialMode;
    this.customBodyHex = initialBodyHex;
    this.customVinylId = initialVinylId;
    this.playbackGhost = initialGhostSamples;
    this.onHudUpdate = onHudUpdate;
    this.onRunEnd = (phase, snap) => onRunEnd(phase, snap, this.recordedGhost);

    this.sound = new SoundEngine();
    this.sound.setMuted(muted);

    // Detect software WebGL (SwiftShader / llvmpipe) strictly for rendering cost guards
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.domElement.setAttribute('data-testid', 'game-canvas');
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    // Procedural sunset reflection environment (warm amber horizon strips + cool sky zenith) for satin matte-black & rims
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new RoomEnvironment();
    const warmStripGeo = new THREE.PlaneGeometry(18, 4);
    const warmStripMat = new THREE.MeshBasicMaterial({ color: 0xffa654, side: THREE.DoubleSide });
    const warmStripL = new THREE.Mesh(warmStripGeo, warmStripMat);
    warmStripL.position.set(-10, 2.2, 0);
    warmStripL.rotation.y = Math.PI / 2;
    envScene.add(warmStripL);
    const warmStripBMat = new THREE.MeshBasicMaterial({ color: 0xffcc88, side: THREE.DoubleSide });
    const warmStripB = new THREE.Mesh(warmStripGeo, warmStripBMat);
    warmStripB.position.set(0, 3.0, -10);
    envScene.add(warmStripB);
    const coolStripMat = new THREE.MeshBasicMaterial({ color: 0x6ca4e8, side: THREE.DoubleSide });
    const coolStrip = new THREE.Mesh(warmStripGeo, coolStripMat);
    coolStrip.position.set(10, 5.5, 2);
    coolStrip.rotation.y = -Math.PI / 2;
    envScene.add(coolStrip);
    this.scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    warmStripGeo.dispose();
    warmStripMat.dispose();
    warmStripBMat.dispose();
    coolStripMat.dispose();
    pmrem.dispose();

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(62, w / Math.max(1, h), 0.15, 3200);

    this.textures = createGameTextures(this.renderer);
    this.world = new AlgerianWorld(this.scene, this.renderer, this.textures, this.mapId);

    this.bikeContainer.rotation.order = 'YXZ';
    this.scene.add(this.bikeContainer);
    this.bikeRig = buildMotorcycle(this.bikeId, this.textures.contactShadowMap, {
      bodyHex: this.customBodyHex,
      vinylId: this.customVinylId,
    });
    this.bikeContainer.add(this.bikeRig.root);

    this.ghostContainer.rotation.order = 'YXZ';
    this.ghostContainer.visible = false;
    this.scene.add(this.ghostContainer);
    this.ghostRig = buildGhostBikeRig(this.bikeId, this.textures.contactShadowMap);
    this.ghostContainer.add(this.ghostRig.root);

    // Pooled fine fiery spark streaks (additive blending glows warmly against dusk asphalt)
    const pGeo = new THREE.BoxGeometry(0.028, 0.024, 0.24);
    const pMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.90,
      depthWrite: false,
    });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, PARTICLE_POOL_SIZE);
    this.particleMesh.frustumCulled = false;
    this.scene.add(this.particleMesh);
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.particles.push({
        active: false,
        life: 0,
        maxLife: 1,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        scale: 0,
        color: new THREE.Color(0xffffff),
      });
      this._dummy.scale.set(0, 0, 0);
      this._dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this._dummy.matrix);
    }

    // Dedicated soft radial billboard tire-smoke pool (billows smoothly behind rear tire)
    for (let i = 0; i < SMOKE_POOL_SIZE; i++) {
      const sMat = new THREE.SpriteMaterial({
        map: this.textures.smokePuffMap,
        color: 0xe6e8ed,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(sMat);
      sprite.visible = false;
      this.scene.add(sprite);
      this.smokePool.push({
        active: false,
        life: 0,
        maxLife: 1,
        sprite,
        vel: new THREE.Vector3(),
        baseScale: 0.55,
      });
    }

    // Warm orange tail-scrape glow light (only active when scraping in Grau danger zone)
    this.scrapeLight = new THREE.PointLight(0xff8c2a, 0, 6.5);
    this.scene.add(this.scrapeLight);

    this.state = createInitialRunState(this.mode, this.bikeId);
    this.spawnInitialTraffic();
    this.spawnInitialPickups();
    this.initPursuitEntities();
    this.positionBikeOnRoad();

    // Initialize title camera at a dramatic 3/4 side hero angle leaving clear asphalt breathing room above the dock
    this.cameraRig.currentPos.set(roadCenterX(0, this.mapId) + 3.9, roadHeightAt(0, this.mapId) + 1.42, 1.6);
    this.cameraRig.currentLook.set(roadCenterX(-0.2, this.mapId), roadHeightAt(0, this.mapId) + 0.42, -0.25);
    this.camera.position.copy(this.cameraRig.currentPos);
    this.camera.lookAt(this.cameraRig.currentLook);

    if (!this.isSoftwareGl) {
      // True HDR HalfFloat render target + crisp high-threshold UnrealBloomPass (zero sky haze/bleed)
      this.hdrTarget = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType,
        samples: 2,
      });
      this.composer = new EffectComposer(this.renderer, this.hdrTarget);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5))),
        0.12,
        0.20,
        1.55
      );
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.emitHud();
    this.lastTimestamp = performance.now();
    this.tick();
  }

  private resizeObserver: ResizeObserver | null = null;

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleFocusLoss);
    document.addEventListener('visibilitychange', this.handleFocusLoss);
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer && this.bloomPass) {
      this.composer.setSize(w, h);
      this.bloomPass.resolution.set(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
    }
  };

  private handleFocusLoss = (): void => {
    this.keysHeld.clear();
    this.touchSteer = 0;
    this.touchThrottle = false;
    this.touchBrake = false;
    this.touchNitro = false;
    this.syncInputFlags();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }

    if (this.phase === 'title') {
      if (code === 'Enter' || code === 'Space') {
        this.startRun();
      }
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      if (this.phase === 'playing') this.setPaused(true);
      else if (this.phase === 'paused') this.setPaused(false);
      return;
    }

    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }

    if (code === 'KeyC' && this.phase === 'playing') {
      this.cycleCameraMode();
      return;
    }

    if (code === 'KeyH' && this.phase === 'playing') {
      this.sound.unlock();
      this.sound.playHorn();
      return;
    }

    if (code === 'KeyR' && (this.phase === 'playing' || this.phase === 'paused' || this.phase === 'gameover' || this.phase === 'victory')) {
      this.startRun();
      return;
    }

    this.keysHeld.add(code);
    this.syncInputFlags();
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keysHeld.delete(e.code);
    this.syncInputFlags();
  };

  private syncInputFlags(): void {
    this.input.throttle =
      this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp') || this.touchThrottle;
    this.input.brake =
      this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown') || this.touchBrake;
    this.input.left =
      this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft') || this.touchSteer < 0;
    this.input.right =
      this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight') || this.touchSteer > 0;
    // Shift = Nitro Boost / Drift assist, Space / E / Q = Projeto Grau Wheelie control!
    this.input.nitro =
      this.keysHeld.has('ShiftLeft') || this.keysHeld.has('ShiftRight') || this.touchNitro;
    this.input.wheelie =
      this.keysHeld.has('Space') || this.keysHeld.has('KeyE') || this.keysHeld.has('KeyQ') || this.touchWheelie;
  }

  private touchWheelie = false;

  public setTouchControl(control: 'left' | 'right' | 'throttle' | 'brake' | 'nitro' | 'wheelie', active: boolean): void {
    if (control === 'left') this.touchSteer = active ? -1 : this.touchSteer === -1 ? 0 : this.touchSteer;
    else if (control === 'right') this.touchSteer = active ? 1 : this.touchSteer === 1 ? 0 : this.touchSteer;
    else if (control === 'throttle') this.touchThrottle = active;
    else if (control === 'brake') this.touchBrake = active;
    else if (control === 'nitro') this.touchNitro = active;
    else if (control === 'wheelie') this.touchWheelie = active;
    this.syncInputFlags();
  }

  public selectMap(mapId: MapId): void {
    if (this.mapId === mapId) return;
    this.mapId = mapId;
    this.world.applyMap(mapId, this.state.z);
    this.positionBikeOnRoad();
    this.emitHud();
  }

  public selectBike(bikeId: BikeId): void {
    if (this.bikeId === bikeId && !this.customBike) return;
    this.bikeId = bikeId;
    this.rebuildActiveBikeRig();
    this.state = createInitialRunState(this.mode, bikeId);
    this.positionBikeOnRoad();
    this.emitHud();
  }

  public setBikeStyle(bodyHex: number | null, vinylId: VinylId): void {
    this.customBodyHex = bodyHex;
    this.customVinylId = vinylId;
    if (!this.customBike) {
      this.rebuildActiveBikeRig();
      this.positionBikeOnRoad();
    }
    this.emitHud();
  }

  public setGhostSamples(samples: GhostSample[]): void {
    this.playbackGhost = samples;
    this.emitHud();
  }

  private rebuildActiveBikeRig(): void {
    this.disposeCurrentBike();
    this.customBikeFile = null;
    this.customBikeMeta = null;
    this.customBikeFlipped = false;
    this.bikeRig = buildMotorcycle(this.bikeId, this.textures.contactShadowMap, {
      bodyHex: this.customBodyHex,
      vinylId: this.customVinylId,
    });
    this.bikeContainer.add(this.bikeRig.root);
    if (this.ghostRig) {
      this.ghostContainer.remove(this.ghostRig.root);
      disposeBikeRig(this.ghostRig);
    }
    this.ghostRig = buildGhostBikeRig(this.bikeId, this.textures.contactShadowMap);
    this.ghostContainer.add(this.ghostRig.root);
  }

  private disposeCurrentBike(): void {
    this.bikeContainer.remove(this.bikeRig.root);
    if (this.customBike) {
      this.customBike.dispose();
      this.customBike = null;
    } else {
      disposeBikeRig(this.bikeRig);
    }
  }

  public async loadCustomBikeFile(file: File, flip180 = false): Promise<LoadedBikeMeta> {
    const loaded = await loadGltfMotorcycle(file, this.textures.contactShadowMap, flip180);
    if (this.disposed) {
      loaded.dispose();
      return loaded.meta;
    }
    this.disposeCurrentBike();
    this.customBike = loaded;
    this.customBikeFile = file;
    this.customBikeMeta = loaded.meta;
    this.customBikeFlipped = flip180;
    this.bikeRig = loaded.rig;
    this.bikeContainer.add(this.bikeRig.root);
    this.positionBikeOnRoad();
    this.emitHud();
    return loaded.meta;
  }

  public async flipCustomBike(): Promise<LoadedBikeMeta | null> {
    if (!this.customBikeFile) return null;
    return this.loadCustomBikeFile(this.customBikeFile, !this.customBikeFlipped);
  }

  public clearCustomBike(): void {
    if (!this.customBike) return;
    this.disposeCurrentBike();
    this.customBikeFile = null;
    this.customBikeMeta = null;
    this.customBikeFlipped = false;
    this.bikeRig = buildMotorcycle(this.bikeId, this.textures.contactShadowMap);
    this.bikeContainer.add(this.bikeRig.root);
    this.positionBikeOnRoad();
    this.emitHud();
  }

  public selectMode(mode: GameMode): void {
    this.mode = mode;
    this.state.mode = mode;
    this.emitHud();
  }

  public cycleCameraMode(): void {
    const order: CameraMode[] = ['chase', 'cockpit', 'cinematic'];
    const idx = order.indexOf(this.cameraMode);
    this.cameraMode = order[(idx + 1) % order.length];
    this.emitHud();
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.emitHud();
  }

  public toggleMute(): boolean {
    const next = !this.sound.isMuted();
    this.sound.setMuted(next);
    return next;
  }

  public isMuted(): boolean {
    return this.sound.isMuted();
  }

  public startRun(): void {
    this.sound.unlock();
    this.keysHeld.clear();
    this.touchSteer = 0;
    this.touchThrottle = false;
    this.touchBrake = false;
    this.touchNitro = false;
    this.touchWheelie = false;
    this.syncInputFlags();

    this.state = createInitialRunState(this.mode, this.bikeId);
    this.phase = 'playing';
    this.eventTag = 'none';
    this.cameraRig.trauma = 0;
    this.recordedGhost = [];
    this.lastGhostRecordDist = -999;
    this.clearParticles();
    this.resetTrafficForRun();
    this.resetPickupsForRun();
    this.resetPursuitForRun();
    this.world.applyMap(this.mapId, 0);
    this.positionBikeOnRoad();

    // Immediately snap camera straight behind bike tangent for Projeto Grau start feel
    const startYaw = roadHeadingYaw(0, this.mapId);
    this.cameraRig.currentPos.set(
      roadCenterX(0, this.mapId) + Math.sin(startYaw) * 4.9,
      roadHeightAt(0, this.mapId) + 2.12,
      Math.cos(startYaw) * 4.9
    );
    this.cameraRig.currentLook.set(roadCenterX(-22, this.mapId), roadHeightAt(-22, this.mapId) + 1.05, -22);
    this.camera.position.copy(this.cameraRig.currentPos);
    this.camera.lookAt(this.cameraRig.currentLook);

    this.syncBodyState();
    this.emitHud();
  }

  public setPaused(paused: boolean): void {
    if (paused && this.phase === 'playing') {
      this.phase = 'paused';
      this.sound.updateContinuous(false, this.bikeId, 0, 0, 1, false);
      this.syncBodyState();
      this.emitHud();
    } else if (!paused && this.phase === 'paused') {
      this.phase = 'playing';
      this.lastTimestamp = performance.now();
      this.syncBodyState();
      this.emitHud();
    }
  }

  public returnToTitle(): void {
    this.phase = 'title';
    this.sound.updateContinuous(false, this.bikeId, 0, 0, 1, false);
    this.state = createInitialRunState(this.mode, this.bikeId);
    this.world.applyMap(this.mapId, 0);
    this.resetTrafficForRun();
    this.positionBikeOnRoad();
    this.syncBodyState();
    this.emitHud();
  }

  private syncBodyState(): void {
    if (this.phase === 'victory') {
      document.body.dataset.state = 'gameover';
    } else {
      document.body.dataset.state = this.phase;
    }
  }

  private chooseArchetype(idx: number): TrafficArchetype['id'] {
    const fleet: TrafficArchetype['id'][] = [
      'peugeot207',
      'doblo',
      'symbol',
      'leon',
      'logan',
      'taxi',
      'leon',
      'doblo',
      'symbol',
      'peugeot207',
      'truck',
      'bike',
    ];
    return fleet[idx % fleet.length];
  }

  private spawnInitialTraffic(): void {
    for (let i = 0; i < TRAFFIC_COUNT; i++) {
      const arch = this.chooseArchetype(i);
      const spec = TRAFFIC_ARCHETYPES[arch];
      const color = spec.colors[i % spec.colors.length];
      const rig = buildTrafficVehicle(arch, color, this.textures);
      this.scene.add(rig.root);
      const laneIdx = i % 3;
      const box: TrafficBox = {
        id: this.nextTrafficId++,
        archetype: arch,
        laneOffset: LANE_CENTERS[laneIdx],
        z: -34 - i * 24,
        speedMs: (spec.baseSpeedKmh + ((i * 11) % spec.speedVarianceKmh)) / 3.6,
        nearMissed: false,
        collided: false,
      };
      this.trafficPool.push({ box, rig });
      this.placeTrafficEntity(this.trafficPool[i]);
    }
  }

  private resetTrafficForRun(): void {
    for (let i = 0; i < this.trafficPool.length; i++) {
      const t = this.trafficPool[i];
      const spec = TRAFFIC_ARCHETYPES[t.box.archetype];
      // Clear opening center lane near player spawn while keeping side lanes lively & scenic
      const laneIdx = i === 0 ? 2 : i === 1 ? 0 : (i * 2) % 3;
      t.box.laneOffset = LANE_CENTERS[laneIdx];
      t.box.z = -34 - i * 24;
      t.box.speedMs = (spec.baseSpeedKmh + ((i * 13) % spec.speedVarianceKmh)) / 3.6;
      t.box.nearMissed = false;
      t.box.collided = false;
      this.placeTrafficEntity(t);
    }
  }

  private placeTrafficEntity(t: TrafficEntity): void {
    const cx = roadCenterX(t.box.z, this.mapId);
    const ry = roadHeightAt(t.box.z, this.mapId);
    const yaw = roadHeadingYaw(t.box.z, this.mapId);
    const pitch = roadSlopeY(t.box.z, this.mapId);
    t.rig.root.rotation.order = 'YXZ';
    t.rig.root.position.set(cx + t.box.laneOffset, ry + 0.01, t.box.z);
    t.rig.root.rotation.set(-pitch * 0.7, yaw, 0);
  }

  private spawnInitialPickups(): void {
    for (let i = 0; i < PICKUP_COUNT; i++) {
      const mesh = buildNitroPickup(this.textures.contactShadowMap);
      this.scene.add(mesh);
      const p: PickupEntity = {
        laneOffset: LANE_CENTERS[(i + 1) % 3],
        z: -95 - i * 110,
        mesh,
        collected: false,
      };
      this.pickups.push(p);
      this.placePickup(p);
    }
  }

  private resetPickupsForRun(): void {
    for (let i = 0; i < this.pickups.length; i++) {
      const p = this.pickups[i];
      p.laneOffset = LANE_CENTERS[(i + 1) % 3];
      p.z = -95 - i * 110;
      p.collected = false;
      p.mesh.visible = true;
      this.placePickup(p);
    }
  }

  private placePickup(p: PickupEntity): void {
    const cx = roadCenterX(p.z, this.mapId);
    const ry = roadHeightAt(p.z, this.mapId);
    p.mesh.position.set(cx + p.laneOffset, ry, p.z);
  }

  private initPursuitEntities(): void {
    this.policeCar = buildPoliceCarRig(this.textures);
    this.policeCar.root.visible = false;
    this.scene.add(this.policeCar.root);

    for (let i = 0; i < 3; i++) {
      const mesh = buildStuntRamp();
      mesh.visible = false;
      this.scene.add(mesh);
      this.ramps.push({
        mesh,
        laneOffset: LANE_CENTERS[i % 3],
        z: -85 - i * 115,
        triggered: false,
      });
    }
  }

  private resetPursuitForRun(): void {
    const active = this.mode === 'pursuit';
    if (this.policeCar) {
      this.policeCar.root.visible = active;
      this.policeLaneOffset = 0;
    }
    for (let i = 0; i < this.ramps.length; i++) {
      const r = this.ramps[i];
      r.mesh.visible = active;
      r.laneOffset = LANE_CENTERS[i % 3];
      r.z = -85 - i * 115;
      r.triggered = false;
      const cx = roadCenterX(r.z, this.mapId);
      const ry = roadHeightAt(r.z, this.mapId);
      r.mesh.position.set(cx + r.laneOffset, ry, r.z);
      r.mesh.rotation.y = roadHeadingYaw(r.z, this.mapId);
    }
    if (this.ghostContainer) {
      this.ghostContainer.visible = this.playbackGhost.length > 2;
    }
  }

  private clearParticles(): void {
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.particles[i].active = false;
      this._dummy.scale.set(0, 0, 0);
      this._dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < SMOKE_POOL_SIZE; i++) {
      this.smokePool[i].active = false;
      this.smokePool[i].sprite.visible = false;
    }
    this.scrapeLight.intensity = 0;
  }

  private emitSmoke(originX: number, originY: number, originZ: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const slot = this.smokePool[this.smokeCursor];
      this.smokeCursor = (this.smokeCursor + 1) % SMOKE_POOL_SIZE;
      slot.active = true;
      slot.maxLife = 0.60 + Math.random() * 0.35;
      slot.life = slot.maxLife;
      slot.baseScale = 0.52 + Math.random() * 0.28;
      slot.sprite.position.set(
        originX + (Math.random() - 0.5) * 0.26,
        originY + Math.random() * 0.14,
        originZ + (Math.random() - 0.5) * 0.26
      );
      slot.vel.set(
        (Math.random() - 0.5) * 1.3,
        0.65 + Math.random() * 0.85,
        2.8 + Math.random() * 2.2
      );
      slot.sprite.scale.setScalar(slot.baseScale);
      (slot.sprite.material as THREE.SpriteMaterial).opacity = 0.72;
      slot.sprite.visible = true;
    }
  }

  private emitParticles(
    originX: number,
    originY: number,
    originZ: number,
    count: number,
    colorHex: number,
    spread: number,
    upSpeed: number,
    maxLife: number
  ): void {
    this._tmpColor.setHex(colorHex);
    for (let i = 0; i < count; i++) {
      const slot = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;
      slot.active = true;
      slot.life = maxLife;
      slot.maxLife = maxLife;
      slot.pos.set(
        originX + (Math.random() - 0.5) * 0.45,
        originY + Math.random() * 0.3,
        originZ + (Math.random() - 0.5) * 0.45
      );
      slot.vel.set(
        (Math.random() - 0.5) * spread,
        upSpeed * (0.5 + Math.random() * 0.7),
        (Math.random() - 0.5) * spread + 4.5
      );
      slot.scale = 0.75 + Math.random() * 0.7;
      slot.color.copy(this._tmpColor);
    }
  }

  private updateParticles(dt: number): void {
    let anyChange = false;
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyChange = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        this._dummy.scale.set(0, 0, 0);
        this._dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, this._dummy.matrix);
        continue;
      }
      p.vel.y -= 11.5 * dt;
      p.pos.addScaledVector(p.vel, dt);
      const s = p.scale * (p.life / p.maxLife) * 0.72;
      this._dummy.position.copy(p.pos);
      // Orient spark streaks along their travel trajectory instead of tumbling wildly
      this._dummy.rotation.set(
        THREE.MathUtils.clamp(-p.vel.y * 0.08, -0.55, 0.55),
        THREE.MathUtils.clamp(p.vel.x * 0.12, -0.6, 0.6),
        0
      );
      this._dummy.scale.set(s, s, s);
      this._dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this._dummy.matrix);
      this.particleMesh.setColorAt(i, p.color);
    }
    if (anyChange) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) {
        this.particleMesh.instanceColor.needsUpdate = true;
      }
    }

    for (let i = 0; i < SMOKE_POOL_SIZE; i++) {
      const s = this.smokePool[i];
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        s.sprite.visible = false;
        continue;
      }
      const prog = 1 - s.life / s.maxLife;
      s.sprite.position.addScaledVector(s.vel, dt);
      s.vel.y += 0.35 * dt;
      const sc = s.baseScale * (1 + prog * 2.1);
      s.sprite.scale.setScalar(sc);
      (s.sprite.material as THREE.SpriteMaterial).opacity = (1 - prog) * (1 - prog) * 0.36;
    }
  }

  private positionBikeOnRoad(): void {
    const cx = roadCenterX(this.state.z, this.mapId);
    const ry = roadHeightAt(this.state.z, this.mapId) + this.state.airborneY;
    const yaw = roadHeadingYaw(this.state.z, this.mapId);
    const slope = roadSlopeY(this.state.z, this.mapId);

    // Turn & lean naturally as one cohesive whole motorcycle following the road tangent & corner direction
    const visualLean = THREE.MathUtils.clamp(this.state.leanRad, -0.82, 0.82);
    const turnYaw = visualLean * 0.22 + this.state.driftSlipRad * 0.65;

    this.bikeContainer.position.set(cx + this.state.laneOffset, ry, this.state.z);
    // YXZ order: align heading with road + natural turn yaw first, then pitch with hill slope + jump arc
    const airPitch = this.state.airborneY > 0 ? THREE.MathUtils.clamp(this.state.airborneVelY * 0.028, -0.22, 0.28) : 0;
    this.bikeContainer.rotation.set(-slope * 0.72 + airPitch, yaw + turnYaw, 0);

    this.bikeRig.leanPivot.rotation.z = visualLean;
    this.bikeRig.wheeliePivot.rotation.x = this.state.wheeliePitchRad;
    // Front fork, handlebars & front wheel steer smoothly INTO the turn (0 when straight)
    const barSteer = visualLean * 0.16;
    this.bikeRig.handlebarPivot.rotation.y = barSteer;
    if (this.bikeRig.frontWheelSteer) {
      this.bikeRig.frontWheelSteer.rotation.y = barSteer;
    }

    // Keep rider seated solidly with the bike as one unit + gentle aerodynamic tuck at speed
    const speedTuck = Math.min(1, msToKmh(this.state.speedMs) / 210);
    this.bikeRig.riderGroup.position.x = -visualLean * 0.05;
    this.bikeRig.riderGroup.position.y = -Math.abs(visualLean) * 0.03 - speedTuck * 0.05;
    this.bikeRig.riderGroup.rotation.z = visualLean * 0.10;
    this.bikeRig.riderGroup.rotation.x = speedTuck * 0.14;

    // Spin wheels at true 1:1 angular velocity matching road speed & wheel radius
    this.bikeRig.frontWheel.rotation.x = -this.wheelSpin;
    this.bikeRig.rearWheel.rotation.x = -this.wheelSpin;

    // Suspension shock absorption + subtle engine/high-acceleration chassis vibration
    if (this.bikeRig.suspensionPivot) {
      const accelVib =
        this.phase === 'playing' && (this.input.throttle || this.state.nitroActive)
          ? Math.sin(this.elapsedClock * 68) * (this.state.nitroActive ? 0.0085 : 0.0042) * Math.min(1, this.state.speedMs / 35)
          : 0;
      const roadRipple =
        this.phase === 'playing'
          ? Math.sin(this.state.distanceM * 1.45) * 0.006 * Math.min(1, this.state.speedMs / 48)
          : 0;
      this.bikeRig.suspensionPivot.position.y = THREE.MathUtils.clamp(
        this.suspensionY + accelVib + roadRipple,
        -0.11,
        0.06
      );
    }

    // Dynamic front-tire contact shadow: rock-solid dark patch on asphalt, softens as wheel lifts in Grau
    if (this.bikeRig.frontTireShadow) {
      const liftRatio = THREE.MathUtils.clamp(this.state.wheelieAngleDeg / 45, 0, 1);
      (this.bikeRig.frontTireShadow.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.lerp(0.88, 0.12, liftRatio);
      this.bikeRig.frontTireShadow.scale.set(1 + liftRatio * 0.45, 1, 1 + liftRatio * 0.35);
    }

    // Brake light & nitro flame feedback (calibrated HDR emissive intensity for bloom)
    this.bikeRig.brakeLightMat.emissiveIntensity = this.input.brake ? 5.2 : 1.7;
    const showFlame = this.phase === 'playing' && this.state.nitroActive;
    this.bikeRig.nitroFlameL.visible = showFlame;
    this.bikeRig.nitroFlameR.visible = showFlame;
    if (showFlame) {
      const fScale = 0.8 + Math.sin(this.elapsedClock * 42) * 0.35;
      this.bikeRig.nitroFlameL.scale.set(1, 1, fScale);
      this.bikeRig.nitroFlameR.scale.set(1, 1, fScale);
    }

    // Invulnerability blink after non-fatal collision
    this.bikeRig.root.visible =
      this.state.invulnTimer <= 0 || Math.floor(this.state.invulnTimer * 14) % 2 === 0;
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.ALREADY_SIGNALED;
      if (status === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = (now - this.lastTimestamp) / 1000;
    this.lastTimestamp = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    this.elapsedClock += dt;

    if (this.phase === 'title') {
      // Live Hero Showcase camera sweeping cleanly along side 3/4 showing full open wheel arches & electric-blue rims
      const angle = this.elapsedClock * 0.22;
      const cx = roadCenterX(0, this.mapId);
      const ry = roadHeightAt(0, this.mapId);
      this._targetCamPos.set(
        cx + 3.75 + Math.sin(angle * 0.6) * 0.95,
        ry + 1.38 + Math.sin(angle * 0.5) * 0.14,
        1.15 + Math.cos(angle * 0.55) * 1.15
      );
      this._targetCamLook.set(cx - 0.15, ry + 0.44, -0.35);
      this.cameraRig.currentPos.lerp(this._targetCamPos, 1 - Math.exp(-3 * dt));
      this.cameraRig.currentLook.lerp(this._targetCamLook, 1 - Math.exp(-3 * dt));
      this.camera.position.copy(this.cameraRig.currentPos);
      this.camera.lookAt(this.cameraRig.currentLook);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 46, 4, dt);
      this.camera.updateProjectionMatrix();

      // Gentle ambient passing traffic on title horizon
      for (let i = 0; i < this.trafficPool.length; i++) {
        const t = this.trafficPool[i];
        t.box.z -= t.box.speedMs * dt * 0.35;
        if (t.box.z < -310) t.box.z = -38;
        this.placeTrafficEntity(t);
      }
      this.world.update(0, this.elapsedClock);
      this.positionBikeOnRoad();
    } else if (this.phase === 'playing') {
      // Hitstop freeze on heavy crash/near-miss impacts keeps juice sharp
      if (this.state.hitstopTimer > 0) {
        this.state.hitstopTimer = Math.max(0, this.state.hitstopTimer - dt);
      } else {
        const simRes = stepSimulation(this.state, this.input, dt);
        const wRadius = this.bikeRig.wheelRadius ?? 0.32;
        this.wheelSpin += (this.state.speedMs / wRadius) * dt;

        // Damped spring-damper suspension compresses realistically when landing from a Grau wheelie!
        if (this.prevWheelieDeg > 6 && this.state.wheelieAngleDeg <= 0.8) {
          this.suspensionVel -= Math.min(1.6, 0.45 + this.prevWheelieDeg * 0.025);
        }
        this.prevWheelieDeg = this.state.wheelieAngleDeg;
        const springAcc = -140 * this.suspensionY - 14 * this.suspensionVel;
        this.suspensionVel += springAcc * dt;
        this.suspensionY += this.suspensionVel * dt;

        // Advance traffic AI smoothly & recycle far behind camera
        for (let i = 0; i < this.trafficPool.length; i++) {
          const t = this.trafficPool[i];
          t.box.z -= t.box.speedMs * dt;
          if (t.box.z > this.state.z + 24) {
            const spec = TRAFFIC_ARCHETYPES[t.box.archetype];
            t.box.z = this.state.z - 255 - Math.random() * 95;
            t.box.laneOffset = LANE_CENTERS[Math.floor(Math.random() * 3)];
            t.box.speedMs = (spec.baseSpeedKmh + Math.random() * spec.speedVarianceKmh) / 3.6;
            t.box.nearMissed = false;
            t.box.collided = false;
          }
          for (let w = 0; w < t.rig.wheels.length; w++) {
            t.rig.wheels[w].rotation.x -= t.box.speedMs * dt * 2.6;
          }
          this.placeTrafficEntity(t);
        }

        // Check pickups & recycle
        for (let i = 0; i < this.pickups.length; i++) {
          const p = this.pickups[i];
          p.mesh.rotation.y += dt * 2.2;
          if (!p.collected && Math.abs(p.z - this.state.z) < 2.2 && Math.abs(p.laneOffset - this.state.laneOffset) < 1.55) {
            p.collected = true;
            p.mesh.visible = false;
            applyNitroPickup(this.state);
            this.sound.playPickup();
            this.triggerEvent('pickup');
            const px = roadCenterX(this.state.z, this.mapId) + p.laneOffset;
            this.emitParticles(px, roadHeightAt(this.state.z, this.mapId) + 0.8, p.z, 12, 0x38bdf8, 6.5, 5.2, 0.55);
          }
          if (p.z > this.state.z + 20) {
            p.z = this.state.z - 260 - Math.random() * 140;
            p.laneOffset = LANE_CENTERS[Math.floor(Math.random() * 3)];
            p.collected = false;
            p.mesh.visible = true;
            this.placePickup(p);
          }
        }

        // Stunt ramp triggers, Police pursuit cruiser, & Ghost replay tracking
        if (this.mode === 'pursuit') {
          for (let i = 0; i < this.ramps.length; i++) {
            const r = this.ramps[i];
            if (!r.triggered && Math.abs(r.z - this.state.z) < 3.4 && Math.abs(r.laneOffset - this.state.laneOffset) < 1.55) {
              r.triggered = true;
              triggerStuntRampLaunch(this.state);
              this.sound.playPickup();
              this.triggerEvent('stunt');
              const rx = roadCenterX(this.state.z, this.mapId) + r.laneOffset;
              this.emitParticles(rx, roadHeightAt(this.state.z, this.mapId) + 1.0, r.z, 18, 0xfacc15, 7.5, 6.2, 0.55);
            }
            if (r.z > this.state.z + 24) {
              r.z = this.state.z - 280 - Math.random() * 140;
              r.laneOffset = LANE_CENTERS[Math.floor(Math.random() * 3)];
              r.triggered = false;
              r.mesh.position.set(roadCenterX(r.z, this.mapId) + r.laneOffset, roadHeightAt(r.z, this.mapId), r.z);
              r.mesh.rotation.y = roadHeadingYaw(r.z, this.mapId);
            }
          }

          if (this.policeCar) {
            // Police cruiser pursues tightly behind/beside player with strobing red/blue sirens
            const pz = this.state.z + this.state.policeGapM;
            this.policeLaneOffset += (this.state.laneOffset - this.policeLaneOffset) * (1 - Math.exp(-3.4 * dt));
            const pcx = roadCenterX(pz, this.mapId);
            const pry = roadHeightAt(pz, this.mapId);
            const pyaw = roadHeadingYaw(pz, this.mapId);
            const ppitch = roadSlopeY(pz, this.mapId);
            this.policeCar.root.rotation.order = 'YXZ';
            this.policeCar.root.position.set(pcx + this.policeLaneOffset, pry + 0.01, pz);
            this.policeCar.root.rotation.set(-ppitch * 0.7, pyaw, 0);
            for (let w = 0; w < this.policeCar.wheels.length; w++) {
              this.policeCar.wheels[w].rotation.x -= this.state.speedMs * dt * 2.5;
            }
            const flash = Math.floor(this.elapsedClock * 9) % 2 === 0;
            this.policeCar.lightRedMat.emissiveIntensity = flash ? 6.5 : 0.4;
            this.policeCar.lightBlueMat.emissiveIntensity = flash ? 0.4 : 6.5;
          }
        }

        if (simRes.events.stuntLanded) {
          this.suspensionVel -= 1.35;
          this.cameraRig.trauma = Math.min(1, this.cameraRig.trauma + 0.25);
        }

        // Record Ghost Replay sample every ~15m & animate local best-run Ghost Bike
        if (this.state.distanceM - this.lastGhostRecordDist >= 15 && this.recordedGhost.length < 320) {
          this.lastGhostRecordDist = this.state.distanceM;
          this.recordedGhost.push({
            d: Math.round(this.state.distanceM),
            x: Number(this.state.laneOffset.toFixed(2)),
            l: Number(this.state.leanRad.toFixed(2)),
            w: Number(this.state.wheeliePitchRad.toFixed(2)),
          });
        }
        if (this.ghostRig && this.playbackGhost.length >= 2) {
          // Interpolate ghost position based on elapsed time/distance lead
          const targetD = this.state.distanceM + 2.5;
          let idx = 0;
          while (idx < this.playbackGhost.length - 2 && this.playbackGhost[idx + 1].d < targetD) {
            idx++;
          }
          const a = this.playbackGhost[idx];
          const b = this.playbackGhost[idx + 1];
          const span = Math.max(0.1, b.d - a.d);
          const alpha = THREE.MathUtils.clamp((targetD - a.d) / span, 0, 1);
          const gxOff = THREE.MathUtils.lerp(a.x, b.x, alpha);
          const gz = -THREE.MathUtils.lerp(a.d, b.d, alpha);
          this.ghostContainer.visible = true;
          this.ghostContainer.position.set(roadCenterX(gz, this.mapId) + gxOff, roadHeightAt(gz, this.mapId), gz);
          this.ghostContainer.rotation.set(-roadSlopeY(gz, this.mapId) * 0.72, roadHeadingYaw(gz, this.mapId), 0);
          this.ghostRig.leanPivot.rotation.z = THREE.MathUtils.lerp(a.l, b.l, alpha);
          this.ghostRig.wheeliePivot.rotation.x = THREE.MathUtils.lerp(a.w, b.w, alpha);
        } else if (this.ghostContainer) {
          this.ghostContainer.visible = false;
        }

        // Traffic collision & near-miss combo check
        const inter = applyTrafficInteractions(
          this.state,
          this.trafficPool.map((e) => e.box)
        );

        const bikeWorldX = roadCenterX(this.state.z, this.mapId) + this.state.laneOffset;
        const bikeWorldY = roadHeightAt(this.state.z, this.mapId);

        if (simRes.events.flippedOver) {
          this.cameraRig.trauma = Math.min(1, this.cameraRig.trauma + 0.92);
          this.state.hitstopTimer = HITSTOP_CRASH_SEC;
          this.sound.playCrash();
          this.triggerEvent('flip');
          this.emitParticles(bikeWorldX, bikeWorldY + 0.65, this.state.z + 0.6, 26, 0xef4444, 12, 9.0, 0.72);
        } else if (inter.crashed) {
          this.cameraRig.trauma = Math.min(1, this.cameraRig.trauma + 0.85);
          this.state.hitstopTimer = HITSTOP_CRASH_SEC;
          this.sound.playCrash();
          this.triggerEvent('crash');
          this.emitParticles(bikeWorldX, bikeWorldY + 0.8, this.state.z, 24, 0xf59e0b, 12, 8.5, 0.65);
        } else if (inter.nearMisses > 0) {
          this.cameraRig.trauma = Math.min(1, this.cameraRig.trauma + 0.24);
          this.state.hitstopTimer = HITSTOP_NEARMISS_SEC;
          this.sound.playNearMiss(this.state.combo);
          this.triggerEvent('nearmiss');
          this.emitParticles(bikeWorldX, bikeWorldY + 0.6, this.state.z, 8, 0xfef08a, 7, 3.8, 0.35);
        } else if (simRes.events.checkpointReached) {
          this.sound.playCheckpoint();
          this.triggerEvent('checkpoint');
        }

        // Continuous nitro exhaust sparks
        if (this.state.nitroActive && Math.random() < 0.65) {
          this.emitParticles(bikeWorldX, bikeWorldY + 0.62, this.state.z + 1.25, 2, 0x38bdf8, 1.8, 1.4, 0.26);
        }

        // Billowing soft tire smoke when drifting, braking hard, or launching a Grau wheelie
        if (this.state.drifting || (this.input.brake && this.state.speedMs > 18)) {
          if (Math.random() < 0.85) {
            this.emitSmoke(bikeWorldX, bikeWorldY + 0.14, this.state.z + 0.86, 1);
          }
        } else if (this.state.wheelieAngleDeg > 20 && Math.random() < 0.32) {
          this.emitSmoke(bikeWorldX, bikeWorldY + 0.12, this.state.z + 0.88, 1);
        }

        // Fiery tail-scrape sparks + warm dynamic asphalt bounce light when approaching Grau flip-over angle!
        if (this.state.grauZone === 'danger') {
          this.scrapeLight.position.set(bikeWorldX, bikeWorldY + 0.32, this.state.z + 1.12);
          this.scrapeLight.intensity = 4.2 + Math.sin(this.elapsedClock * 55) * 1.4;
          this.emitParticles(bikeWorldX, bikeWorldY + 0.12, this.state.z + 1.12, 3, 0xffaa33, 4.8, 3.2, 0.36);
        } else {
          this.scrapeLight.intensity = Math.max(0, this.scrapeLight.intensity - dt * 18);
        }

        // Peg/knee sparks when carving hard high-speed corners
        if (Math.abs(this.state.leanRad) > 0.42 && this.state.speedMs > 30 && Math.random() < 0.65) {
          const sparkSide = this.state.leanRad > 0 ? -0.58 : 0.58;
          this.emitParticles(bikeWorldX + sparkSide, bikeWorldY + 0.12, this.state.z + 0.18, 2, 0xffc845, 3.6, 2.5, 0.30);
        }

        if (simRes.events.ended === 'victory' || inter.ended === 'gameover' || simRes.events.ended === 'gameover') {
          const outcome = simRes.events.ended === 'victory' ? 'victory' : 'gameover';
          this.phase = outcome;
          this.sound.updateContinuous(false, this.bikeId, 0, 0, 1, false);
          this.syncBodyState();
          const finalSnap = this.buildSnapshot();
          this.onHudUpdate(finalSnap);
          this.onRunEnd(outcome, finalSnap);
        }
      }

      this.world.update(this.state.z, this.elapsedClock);
      this.positionBikeOnRoad();
      this.bikeRig.cockpitAnchor.getWorldPosition(this._cockpitWorld);
      updateDynamicCamera(this.camera, this.cameraRig, this.state, this.mapId, this.cameraMode, this._cockpitWorld, dt);
      this.updateParticles(dt);

      const speedKmh = msToKmh(this.state.speedMs);
      this.sound.updateContinuous(
        this.phase === 'playing',
        this.bikeId,
        speedKmh,
        this.state.rpmRatio,
        this.state.gear,
        this.state.nitroActive
      );

      // Throttle React HUD updates cleanly (~12Hz) so simulation runs unblocked
      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.08) {
        this.hudEmitAccum = 0;
        this.emitHud();
      }
    }

    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private triggerEvent(tag: HudSnapshot['eventTag']): void {
    this.eventTag = tag;
    this.eventSeq += 1;
    this.emitHud();
  }

  private buildSnapshot(): HudSnapshot {
    const bike = BIKES[this.bikeId];
    return {
      phase: this.phase,
      mapId: this.mapId,
      bikeId: this.bikeId,
      mode: this.mode,
      cameraMode: this.cameraMode,
      speedKmh: Math.round(msToKmh(this.state.speedMs)),
      rpmRatio: this.state.rpmRatio,
      gear: this.state.gear,
      nitroRatio: this.state.nitro / bike.nitroCapacity,
      nitroActive: this.state.nitroActive,
      integrity: this.state.integrity,
      score: Math.floor(this.state.score),
      combo: this.state.combo,
      nearMissCount: this.state.nearMissCount,
      distanceM: this.state.distanceM,
      topSpeedKmh: Math.round(this.state.topSpeedKmh),
      elapsedSec: this.state.elapsedSec,
      timeRemainingSec: this.state.timeRemainingSec,
      checkpointsPassed: this.state.checkpointsPassed,
      totalCheckpoints: SPRINT_TOTAL_CHECKPOINTS,
      wheelieAngleDeg: Math.round(this.state.wheelieAngleDeg),
      grauZone: this.state.grauZone,
      grauDistanceM: Math.round(this.state.grauDistanceM),
      drifting: this.state.drifting,
      wantedLevel: this.state.wantedLevel,
      policeGapM: Math.round(this.state.policeGapM),
      bustedProgress: this.state.bustedProgress,
      jumpsCompleted: this.state.jumpsCompleted,
      airborne: this.state.airborneY > 0.2,
      hasGhost: this.playbackGhost.length >= 2,
      customBikeMeta: this.customBikeMeta,
      eventTag: this.eventTag,
      eventSeq: this.eventSeq,
    };
  }

  private emitHud(): void {
    this.onHudUpdate(this.buildSnapshot());
    void MAPS;
    void SPRINT_CHECKPOINT_SPACING_M;
  }

  private disposeObject3D(obj: THREE.Object3D): void {
    obj.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.geometry?.dispose();
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => m.dispose());
        } else {
          mesh.material?.dispose();
        }
      }
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleResize);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleFocusLoss);
    document.removeEventListener('visibilitychange', this.handleFocusLoss);
    this.disposeCurrentBike();
    for (const t of this.trafficPool) {
      this.scene.remove(t.rig.root);
      this.disposeObject3D(t.rig.root);
    }
    if (this.policeCar) {
      this.scene.remove(this.policeCar.root);
      this.disposeObject3D(this.policeCar.root);
    }
    for (const r of this.ramps) {
      this.scene.remove(r.mesh);
      this.disposeObject3D(r.mesh);
    }
    if (this.ghostContainer) {
      this.scene.remove(this.ghostContainer);
      this.disposeObject3D(this.ghostContainer);
    }
    for (const s of this.smokePool) {
      s.sprite.material.dispose();
    }
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.sound.dispose();
    this.world.dispose();
    this.textures.dispose();
    this.bloomPass?.dispose();
    this.composer?.dispose();
    this.hdrTarget?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
