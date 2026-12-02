import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CAR_LIVERIES, CarLivery, LevelConfig } from './levels';
import { MAX_LATERAL_OFFSET, ROAD_HALF_WIDTH, sampleTrack } from './trackMath';
import { createContactShadowTexture } from './textures';
import { CarModelRig, buildSportsCar } from './carBuilder';
import { LevelWorld, buildLevelWorld } from './worldBuilder';
import { RacingAudioEngine } from './audio';

export type GamePhase = 'showcase' | 'countdown' | 'racing' | 'paused' | 'finished';
export type CameraMode = 'chase' | 'hood' | 'high';

export interface HudTelemetry {
  phase: GamePhase;
  levelId: number;
  speedKmh: number;
  gear: number;
  rpmRatio: number; // 0..1
  nitro: number; // 0..100
  nitroActive: boolean;
  position: number;
  totalCars: number;
  progress: number; // 0..1
  elapsedSec: number;
  countdownValue: number; // 3, 2, 1, 0 (GO)
  offRoad: boolean;
  boostFlash: boolean;
  cameraMode: CameraMode;
  finishStars: number;
  finishPosition: number;
  finishTimeSec: number;
}

export interface RaceCallbacks {
  onTelemetry: (t: HudTelemetry) => void;
  onFinish: (result: { levelId: number; position: number; timeSec: number; stars: number }) => void;
  onWebglError?: (msg: string) => void;
}

interface RivalState {
  id: number;
  rig: CarModelRig;
  s: number;
  lat: number;
  targetLat: number;
  speed: number;
  baseMaxSpeed: number;
  laneTimer: number;
  finished: boolean;
}

export interface ControlInputState {
  accelerate: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  nitro: boolean;
}

// Pre-allocated math helpers outside the render loop (Zero GC)
const _camTargetPos = new THREE.Vector3();
const _camLookAt = new THREE.Vector3();
const _currentLookAt = new THREE.Vector3();

const RIVAL_LIVERIES: CarLivery[] = [
  { id: 'r1', name: 'R1', bodyHex: '#f97316', stripeHex: '#18181b', caliperHex: '#fbbf24' },
  { id: 'r2', name: 'R2', bodyHex: '#06b6d4', stripeHex: '#f8fafc', caliperHex: '#38bdf8' },
  { id: 'r3', name: 'R3', bodyHex: '#eab308', stripeHex: '#18181b', caliperHex: '#ef4444' },
  { id: 'r4', name: 'R4', bodyHex: '#8b5cf6', stripeHex: '#e2e8f0', caliperHex: '#a855f7' },
  { id: 'r5', name: 'R5', bodyHex: '#ec4899', stripeHex: '#ffffff', caliperHex: '#f43f5e' },
  { id: 'r6', name: 'R6', bodyHex: '#10b981', stripeHex: '#09090b', caliperHex: '#34d399' },
  { id: 'r7', name: 'R7', bodyHex: '#e2e8f0', stripeHex: '#0284c7', caliperHex: '#38bdf8' },
  { id: 'r8', name: 'R8', bodyHex: '#ef4444', stripeHex: '#fde047', caliperHex: '#fbbf24' },
  { id: 'r9', name: 'R9', bodyHex: '#3b82f6', stripeHex: '#fde047', caliperHex: '#f97316' },
];

export class RacingEngine {
  private container: HTMLElement;
  private callbacks: RaceCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private maxAnisotropy: number;

  // Lighting rig
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;

  // Shared procedural textures
  private contactShadowTex: THREE.CanvasTexture;

  // Dynamic level world & vehicles
  private currentLevel: LevelConfig;
  private currentLivery: CarLivery;
  private world: LevelWorld | null = null;
  private playerRig: CarModelRig;
  private rivals: RivalState[] = [];

  // Audio
  public audio: RacingAudioEngine;

  // Race state
  private phase: GamePhase = 'showcase';
  private cameraMode: CameraMode = 'chase';
  private playerS = 0;
  private playerLat = 0;
  private playerSpeed = 0; // m/s (1 m/s = 3.6 km/h; top speed ~82 m/s = 295 km/h)
  private playerLatVel = 0;
  private steerAngle = 0;
  private nitro = 100;
  private boostTimer = 0;
  private elapsedSec = 0;
  private countdownTimer = 0;
  private lastCountdownBeep = 4;
  private finishStars = 0;
  private finishPosition = 1;
  private finishTimeSec = 0;
  private showcaseAngle = 0;
  private camRoll = 0;
  private lastHudPush = 0;
  private usedBoostPads = new Set<number>();

  // Input state
  public input: ControlInputState = {
    accelerate: false,
    brake: false,
    left: false,
    right: false,
    nitro: false,
  };

  // Loop management
  private frameId = 0;
  private disposed = false;
  private lastTimeMs = performance.now();

  constructor(
    container: HTMLElement,
    initialLevel: LevelConfig,
    initialLivery: CarLivery,
    callbacks: RaceCallbacks
  ) {
    this.container = container;
    this.currentLevel = initialLevel;
    this.currentLivery = initialLivery;
    this.callbacks = callbacks;
    this.audio = new RacingAudioEngine();

    // Detect software WebGL via GPU renderer string (Three.js skill protocol)
    this.isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.renderer.setSize(width, height);
    this.maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // WebGL context loss safety
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    // Scene & PMREM Studio Environment Map for crisp car clearcoat/chrome reflections
    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(62, width / height, 0.25, 720);

    // Balanced 3-point outdoor lighting rig
    this.hemiLight = new THREE.HemisphereLight(0xbfe3ff, 0x3f4f5f, 1.0);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff7ed, 2.2);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = 1024;
    this.sunLight.shadow.mapSize.height = 1024;
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 180;
    const d = 38;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0x93c5fd, 0.55);
    this.rimLight.position.set(-40, 28, 45);
    this.scene.add(this.rimLight);

    // Contact shadow texture & player car
    this.contactShadowTex = createContactShadowTexture();
    this.playerRig = buildSportsCar(this.currentLivery, this.contactShadowTex, true);
    this.scene.add(this.playerRig.root);

    // Load initial level in showcase mode
    this.loadLevel(initialLevel, 'showcase');

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    window.addEventListener('resize', this.handleResize);
    this.lastTimeMs = performance.now();
    this.tick();
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.callbacks.onWebglError?.('WebGL context interrupted — attempting recovery.');
  };

  private handleContextRestored = () => {
    this.loadLevel(this.currentLevel, this.phase);
  };

  private handleResize = () => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  public setLivery(livery: CarLivery): void {
    this.currentLivery = livery;
    this.playerRig.bodyMaterial.color.set(livery.bodyHex);
    this.playerRig.stripeMaterial.color.set(livery.stripeHex);
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.pushTelemetry(true);
  }

  public cycleCamera(): void {
    const order: CameraMode[] = ['chase', 'hood', 'high'];
    const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    this.setCameraMode(next);
  }

  public togglePause(): void {
    if (this.phase === 'racing') {
      this.phase = 'paused';
      this.audio.updateTelemetry(false, 0, 0, 0, false);
      this.pushTelemetry(true);
    } else if (this.phase === 'paused') {
      this.phase = 'racing';
      this.lastTimeMs = performance.now();
      this.pushTelemetry(true);
    }
  }

  public returnToShowcase(): void {
    this.loadLevel(this.currentLevel, 'showcase');
  }

  public startRace(level?: LevelConfig): void {
    this.audio.unlock();
    this.loadLevel(level ?? this.currentLevel, 'countdown');
  }

  /**
   * Loads any of the 40 levels cleanly: disposes previous biome geometry/textures/rivals
   * and builds the fresh 3D world, sky, fog, lights, and AI rival grid.
   */
  public loadLevel(level: LevelConfig, targetPhase: GamePhase): void {
    this.currentLevel = level;
    this.phase = targetPhase;

    // Dispose old level world
    if (this.world) {
      this.scene.remove(this.world.root);
      this.world.dispose();
      this.world = null;
    }

    // Dispose old rival cars
    for (const rival of this.rivals) {
      this.scene.remove(rival.rig.root);
      rival.rig.dispose();
    }
    this.rivals = [];

    // Build new 3D biome world
    this.world = buildLevelWorld(level, this.maxAnisotropy);
    this.scene.add(this.world.root);

    // Apply atmosphere, fog & lighting for this specific level
    this.scene.background = new THREE.Color(level.fogColor);
    this.scene.fog = new THREE.FogExp2(level.fogColor, level.fogDensity);

    this.sunLight.color.set(level.sunColor);
    this.sunLight.intensity = level.sunIntensity;
    this.hemiLight.color.set(level.hemiSky);
    this.hemiLight.groundColor.set(level.hemiGround);
    this.hemiLight.intensity = level.hemiIntensity;

    const showBeams = level.timeOfDay === 'night' || level.timeOfDay === 'twilight';
    this.playerRig.headlightBeamGroup.visible = showBeams;

    // Reset player on starting grid
    this.playerS = 0;
    this.playerLat = 0;
    this.playerSpeed = 0;
    this.playerLatVel = 0;
    this.steerAngle = 0;
    this.nitro = 100;
    this.boostTimer = 0;
    this.elapsedSec = 0;
    this.countdownTimer = 3.2;
    this.lastCountdownBeep = 4;
    this.finishStars = 0;
    this.finishPosition = 1;
    this.finishTimeSec = 0;
    this.usedBoostPads.clear();

    // Spawn staggered AI Rivals ahead on the starting grid
    const lanes = [-4.6, 0, 4.6];
    for (let i = 0; i < level.rivalCount; i++) {
      const livery = RIVAL_LIVERIES[(i + level.id) % RIVAL_LIVERIES.length];
      const rig = buildSportsCar(livery, this.contactShadowTex, false);
      rig.headlightBeamGroup.visible = showBeams;
      this.scene.add(rig.root);

      const gridRow = Math.floor(i / 2) + 1;
      const startS = 9 + gridRow * 9.5 + (i % 2) * 3.5;
      const startLat = lanes[(i + level.id) % lanes.length] + (i % 2 === 0 ? -0.4 : 0.4);

      // Spread rival top speeds around the level's pace curve (63–81 m/s)
      const tierSpread = 0.88 + (i / Math.max(1, level.rivalCount - 1)) * 0.19;
      const baseMaxSpeed = 68.5 * level.rivalSpeedFactor * tierSpread;

      this.rivals.push({
        id: i,
        rig,
        s: startS,
        lat: startLat,
        targetLat: startLat,
        speed: 0,
        baseMaxSpeed,
        laneTimer: 1.5 + (i % 4) * 0.9,
        finished: false,
      });
    }

    // Place player & rivals on initial track transforms immediately
    this.syncCarTransform(this.playerRig, this.playerS, this.playerLat, 0, 0, false);
    for (const r of this.rivals) {
      this.syncCarTransform(r.rig, r.s, r.lat, 0, 0, false);
    }

    // Snap camera cleanly for initial frame
    const startSample = sampleTrack(level, this.playerS);
    _currentLookAt.set(startSample.x, startSample.y + 1.2, startSample.z - 8);
    if (targetPhase === 'showcase') {
      this.camera.position.set(startSample.x + 5.8, startSample.y + 2.6, startSample.z + 6.4);
      this.camera.lookAt(startSample.x, startSample.y + 0.9, startSample.z);
    } else {
      this.camera.position.set(startSample.x, startSample.y + 3.8, startSample.z + 9.2);
      this.camera.lookAt(_currentLookAt);
    }

    this.audio.updateTelemetry(false, 0, 0, 0, false);
    this.pushTelemetry(true);
  }

  private syncCarTransform(
    rig: CarModelRig,
    s: number,
    lat: number,
    yawOffset: number,
    rollAngle: number,
    braking: boolean
  ): void {
    const sample = sampleTrack(this.currentLevel, s);
    const len = Math.hypot(1, sample.dx);
    const rx = 1 / len;
    const rz = sample.dx / len;

    rig.root.position.set(sample.x + rx * lat, sample.y + 0.02, sample.z + rz * lat);
    rig.root.rotation.order = 'YXZ';
    rig.root.rotation.y = sample.heading + yawOffset;
    rig.root.rotation.x = Math.atan(sample.dy);
    rig.root.rotation.z = 0;

    rig.bodyGroup.rotation.z = rollAngle;
    rig.brakeLightMat.emissiveIntensity = braking ? 4.4 : 1.35;
  }

  private computeRacePosition(): number {
    let ahead = 0;
    for (const r of this.rivals) {
      if (r.s > this.playerS) ahead++;
    }
    return ahead + 1;
  }

  private stepSimulation(dt: number): void {
    const level = this.currentLevel;

    // Keep sky dome & directional sun shadow box anchored around the player
    const playerTrack = sampleTrack(level, this.playerS);
    if (this.world) {
      this.world.skyDome.position.set(playerTrack.x, playerTrack.y, playerTrack.z);
    }
    this.sunLight.position.set(
      playerTrack.x + level.sunPosition[0],
      playerTrack.y + level.sunPosition[1],
      playerTrack.z + level.sunPosition[2]
    );
    this.sunLight.target.position.set(playerTrack.x, playerTrack.y, playerTrack.z - 20);
    this.sunLight.target.updateMatrixWorld();

    if (this.phase === 'showcase') {
      this.showcaseAngle += dt * 0.36;
      const radius = 8.4;
      const px = playerTrack.x;
      const py = playerTrack.y;
      const pz = playerTrack.z;
      this.camera.position.set(
        px + Math.sin(this.showcaseAngle) * radius,
        py + 2.55 + Math.sin(this.showcaseAngle * 0.6) * 0.35,
        pz + Math.cos(this.showcaseAngle) * radius
      );
      this.camera.lookAt(px, py + 0.95, pz - 1.5);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 54, 4, dt);
      this.camera.updateProjectionMatrix();

      this.world?.weather?.update(dt, px, py, pz, 8);
      return;
    }

    if (this.phase === 'paused') {
      return;
    }

    // Countdown sequence (3 -> 2 -> 1 -> GO!)
    if (this.phase === 'countdown') {
      this.countdownTimer -= dt;
      const ceilVal = Math.max(0, Math.ceil(this.countdownTimer));
      if (ceilVal < this.lastCountdownBeep && ceilVal >= 0) {
        this.lastCountdownBeep = ceilVal;
        this.audio.playCountdownBeep(ceilVal === 0);
        this.pushTelemetry(true);
      }
      if (this.countdownTimer <= 0) {
        this.phase = 'racing';
        this.pushTelemetry(true);
      }
      this.updateRacingCamera(dt, 0, false);
      this.world?.weather?.update(dt, playerTrack.x, playerTrack.y, playerTrack.z, 4);
      return;
    }

    const isRacing = this.phase === 'racing';
    if (isRacing) {
      this.elapsedSec += dt;
    }

    // --- Player Car Driving Physics ---
    const absLat = Math.abs(this.playerLat);
    const offRoad = absLat > ROAD_HALF_WIDTH - 0.65;

    const wantsNitro = isRacing && this.input.nitro && this.nitro > 1 && this.playerSpeed > 10;
    const nitroActive = wantsNitro || this.boostTimer > 0;

    if (wantsNitro) {
      this.nitro = Math.max(0, this.nitro - dt * 26);
    } else if (isRacing) {
      // Steady nitro regeneration + bonus regen while cornering fast
      const driftBonus = Math.abs(this.steerAngle) > 0.35 && this.playerSpeed > 32 ? 6.5 : 0;
      this.nitro = Math.min(100, this.nitro + dt * (5.2 + driftBonus));
    }

    if (this.boostTimer > 0) {
      this.boostTimer = Math.max(0, this.boostTimer - dt);
    }

    // Top speed & acceleration (arcade-sim crisp feel: up to ~288 km/h normal, ~342 km/h nitro)
    const baseMaxSpeed = offRoad ? 44 : 79.5;
    const maxSpeed = nitroActive ? baseMaxSpeed + 16.5 : baseMaxSpeed;
    const accelRate = nitroActive ? 42 : offRoad ? 16 : 27;

    if (isRacing) {
      if (this.input.accelerate || nitroActive) {
        const speedRatio = Math.max(0, 1 - (this.playerSpeed / maxSpeed) * 0.68);
        this.playerSpeed += accelRate * speedRatio * dt;
      } else if (this.input.brake) {
        this.playerSpeed -= 44 * dt;
      } else {
        // Aerodynamic coasting drag
        this.playerSpeed -= (8.5 + this.playerSpeed * 0.14) * dt;
      }

      if (offRoad && this.playerSpeed > maxSpeed) {
        this.playerSpeed = THREE.MathUtils.damp(this.playerSpeed, maxSpeed, 3.2, dt);
      }
      if (!nitroActive && this.playerSpeed > baseMaxSpeed) {
        this.playerSpeed = THREE.MathUtils.damp(this.playerSpeed, baseMaxSpeed, 2.2, dt);
      }

      this.playerSpeed = THREE.MathUtils.clamp(this.playerSpeed, 0, maxSpeed + 4);
    } else if (this.phase === 'finished') {
      // Graceful post-finish cruise
      this.playerSpeed = THREE.MathUtils.damp(this.playerSpeed, 22, 1.5, dt);
    }

    // Steering with biome-specific grip (icy snow has wider drift slide; dry tarmac bites crisp)
    const steerInput = isRacing ? (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0) : 0;
    const grip = level.grip * (offRoad ? 0.72 : 1.0);
    const steerResponse = 6.5 * grip;
    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, steerInput, steerResponse, dt);

    const speedTurnFactor = Math.min(1, this.playerSpeed / 18);
    const targetLatVel = this.steerAngle * (16.5 + Math.min(11, this.playerSpeed * 0.12)) * speedTurnFactor;

    // Centrifugal curve pull: pushes car slightly outward on high-speed corners!
    const centrifugalPush = -playerTrack.curvature * this.playerSpeed * this.playerSpeed * 0.11 * (1.25 - grip * 0.45);
    const lateralDamping = 5.5 * grip;
    this.playerLatVel = THREE.MathUtils.damp(
      this.playerLatVel,
      targetLatVel + centrifugalPush,
      lateralDamping,
      dt
    );

    this.playerLat += this.playerLatVel * dt;
    if (Math.abs(this.playerLat) > MAX_LATERAL_OFFSET) {
      this.playerLat = Math.sign(this.playerLat) * MAX_LATERAL_OFFSET;
      this.playerLatVel *= -0.25;
      this.playerSpeed *= 0.94;
    }

    // Advance longitudinal track progress
    this.playerS += this.playerSpeed * dt;

    // Check Boost Pad pickups
    if (isRacing && this.world) {
      const pads = this.world.boostPads;
      for (let i = 0; i < pads.length; i++) {
        if (this.usedBoostPads.has(i)) continue;
        const pad = pads[i];
        if (Math.abs(this.playerS - pad.s) < 6.5 && Math.abs(this.playerLat - pad.laneOffset) < 2.6) {
          this.usedBoostPads.add(i);
          this.boostTimer = 1.45;
          this.nitro = Math.min(100, this.nitro + 26);
          this.playerSpeed = Math.min(96, this.playerSpeed + 12);
          this.audio.playBoostPad();
        }
      }
    }

    // Animate player car wheels, steering angle, body roll & nitro flames
    const wheelSpin = (this.playerSpeed / 0.36) * dt;
    for (const w of this.playerRig.wheels) {
      w.rotation.x -= wheelSpin;
    }
    for (const fp of this.playerRig.frontWheelPivots) {
      fp.rotation.y = -this.steerAngle * 0.36;
    }
    const visualYaw = -this.steerAngle * 0.14 * speedTurnFactor;
    const bodyRoll = this.steerAngle * 0.08 * speedTurnFactor;
    const isBraking = isRacing && this.input.brake && this.playerSpeed > 4;
    this.syncCarTransform(this.playerRig, this.playerS, this.playerLat, visualYaw, bodyRoll, isBraking);

    for (const flame of this.playerRig.nitroFlames) {
      flame.visible = nitroActive;
      if (nitroActive) {
        const flicker = 0.82 + Math.random() * 0.45;
        flame.scale.set(1, 1, flicker * 1.3);
      }
    }

    // --- Step AI Rivals & Handle Rival Collisions ---
    for (const rival of this.rivals) {
      const rSample = sampleTrack(level, rival.s);
      // Gentle rubber-banding keeps races exciting without feeling unfair
      const distGap = this.playerS - rival.s;
      const catchup = THREE.MathUtils.clamp(distGap * 0.045, -5.5, 7.5);
      const curveSlow = Math.min(10, Math.abs(rSample.curvature) * 1400);
      const desiredSpeed = Math.max(38, rival.baseMaxSpeed + catchup - curveSlow);

      rival.speed = THREE.MathUtils.damp(rival.speed, desiredSpeed, 1.35, dt);
      rival.s += rival.speed * dt;

      // Occasional smart lane shifting
      rival.laneTimer -= dt;
      if (rival.laneTimer <= 0) {
        rival.laneTimer = 2.4 + Math.random() * 2.8;
        const choices = [-5.2, -1.8, 1.8, 5.2];
        rival.targetLat = choices[Math.floor(Math.random() * choices.length)];
      }
      const prevLat = rival.lat;
      rival.lat = THREE.MathUtils.damp(rival.lat, rival.targetLat, 2.2, dt);

      // Player <-> Rival collision resolution (bumper & side rub)
      if (isRacing) {
        const ds = rival.s - this.playerS;
        const dLat = rival.lat - this.playerLat;
        if (Math.abs(ds) < 4.5 && Math.abs(dLat) < 2.15) {
          this.audio.playCollision();
          const pushSign = dLat >= 0 ? -1 : 1;
          this.playerLat += pushSign * 0.65;
          this.playerLatVel += pushSign * 4.5;
          rival.lat -= pushSign * 0.55;
          if (ds > 0 && this.playerSpeed > rival.speed) {
            // Rear-ended rival: lose a bit of speed and shove them slightly
            this.playerSpeed *= 0.84;
            rival.speed = Math.min(rival.baseMaxSpeed + 8, rival.speed + 5);
          } else {
            this.playerSpeed *= 0.94;
          }
        }
      }

      const rWheelSpin = (rival.speed / 0.36) * dt;
      for (const w of rival.rig.wheels) {
        w.rotation.x -= rWheelSpin;
      }
      const rSteer = THREE.MathUtils.clamp((rival.lat - prevLat) / Math.max(0.001, dt) * 0.05, -0.25, 0.25);
      this.syncCarTransform(rival.rig, rival.s, rival.lat, -rSteer, rSteer * 0.25, false);
    }

    // Check Finish Line crossing
    if (isRacing && this.playerS >= level.trackLength) {
      this.phase = 'finished';
      this.finishPosition = this.computeRacePosition();
      this.finishTimeSec = this.elapsedSec;
      this.finishStars =
        this.finishPosition === 1 ? 3 : this.finishPosition <= 3 ? 2 : 1;
      this.audio.playFinishFanfare(this.finishPosition <= 3);
      this.audio.updateTelemetry(false, 0, 0, 0, false);
      this.callbacks.onFinish({
        levelId: level.id,
        position: this.finishPosition,
        timeSec: this.finishTimeSec,
        stars: this.finishStars,
      });
      this.pushTelemetry(true);
    }

    // Update Camera & Dynamic Weather
    this.updateRacingCamera(dt, this.steerAngle * speedTurnFactor, nitroActive);
    this.world?.weather?.update(dt, playerTrack.x, playerTrack.y, playerTrack.z, this.playerSpeed);

    // Update Procedural Web Audio Engine
    if (isRacing) {
      const kmh = this.playerSpeed * 3.6;
      const { rpmRatio } = this.computeGearAndRpm(kmh);
      const driftMag = Math.abs(this.steerAngle) > 0.45 && kmh > 95 ? Math.abs(this.steerAngle) * (1.2 - grip * 0.4) : 0;
      this.audio.updateTelemetry(true, kmh, rpmRatio, driftMag, nitroActive);
    }
  }

  private updateRacingCamera(dt: number, steerFactor: number, nitroActive: boolean): void {
    const sample = sampleTrack(this.currentLevel, this.playerS);
    const len = Math.hypot(1, sample.dx);
    const rx = 1 / len;
    const rz = sample.dx / len;

    const carX = sample.x + rx * this.playerLat;
    const carY = sample.y;
    const carZ = sample.z + rz * this.playerLat;

    // Forward unit vector along track (-Z with dx)
    const fx = sample.dx / len;
    const fz = -1 / len;

    if (this.cameraMode === 'hood') {
      _camTargetPos.set(carX + fx * 0.4, carY + 1.48, carZ + fz * 0.4);
      _camLookAt.set(carX + fx * 28, carY + 1.35 + sample.dy * 24, carZ + fz * 28);
    } else if (this.cameraMode === 'high') {
      _camTargetPos.set(carX - fx * 11.5, carY + 6.8, carZ - fz * 11.5);
      _camLookAt.set(carX + fx * 18, carY + 1.1, carZ + fz * 18);
    } else {
      // Dynamic Third-Person Chase Cam
      const speedPullback = Math.min(2.2, (this.playerSpeed / 85) * 1.9) + (nitroActive ? 0.9 : 0);
      const dist = 7.9 + speedPullback;
      _camTargetPos.set(
        carX - fx * dist + rx * steerFactor * 0.85,
        carY + 3.05 + sample.dy * -1.4,
        carZ - fz * dist + rz * steerFactor * 0.85
      );
      _camLookAt.set(
        carX + fx * 22 + rx * steerFactor * 1.2,
        carY + 1.35 + sample.dy * 18,
        carZ + fz * 22 + rz * steerFactor * 1.2
      );
    }

    const posLambda = this.cameraMode === 'hood' ? 28 : 11;
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camTargetPos.x, posLambda, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camTargetPos.y, posLambda, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camTargetPos.z, posLambda, dt);

    _currentLookAt.x = THREE.MathUtils.damp(_currentLookAt.x, _camLookAt.x, 14, dt);
    _currentLookAt.y = THREE.MathUtils.damp(_currentLookAt.y, _camLookAt.y, 14, dt);
    _currentLookAt.z = THREE.MathUtils.damp(_currentLookAt.z, _camLookAt.z, 14, dt);
    this.camera.lookAt(_currentLookAt);

    // Subtle dynamic bank tilt into sharp turns
    this.camRoll = THREE.MathUtils.damp(this.camRoll, -steerFactor * 0.042, 7, dt);
    this.camera.rotation.z += this.camRoll;

    // Speed-responsive FOV widening + Nitro punch
    const baseFov = this.cameraMode === 'hood' ? 68 : 60;
    const speedFov = Math.min(14, (this.playerSpeed / 85) * 13) + (nitroActive ? 8.5 : 0);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, baseFov + speedFov, 6, dt);
    this.camera.updateProjectionMatrix();
  }

  private computeGearAndRpm(kmh: number): { gear: number; rpmRatio: number } {
    const thresholds = [0, 52, 98, 148, 198, 250, 360];
    let gear = 1;
    for (let g = 1; g <= 6; g++) {
      if (kmh >= thresholds[g - 1]) gear = g;
    }
    const low = thresholds[gear - 1];
    const high = thresholds[gear];
    const rpmRatio = THREE.MathUtils.clamp((kmh - low) / Math.max(1, high - low), 0.14, 1);
    return { gear, rpmRatio };
  }

  private pushTelemetry(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastHudPush < 55) return;
    this.lastHudPush = now;

    const kmh = Math.round(this.playerSpeed * 3.6);
    const { gear, rpmRatio } = this.computeGearAndRpm(kmh);
    const offRoad = Math.abs(this.playerLat) > ROAD_HALF_WIDTH - 0.65;

    this.callbacks.onTelemetry({
      phase: this.phase,
      levelId: this.currentLevel.id,
      speedKmh: kmh,
      gear,
      rpmRatio,
      nitro: Math.round(this.nitro),
      nitroActive: (this.input.nitro && this.nitro > 1 && this.phase === 'racing') || this.boostTimer > 0,
      position: this.phase === 'finished' ? this.finishPosition : this.computeRacePosition(),
      totalCars: this.rivals.length + 1,
      progress: THREE.MathUtils.clamp(this.playerS / this.currentLevel.trackLength, 0, 1),
      elapsedSec: this.elapsedSec,
      countdownValue: Math.max(0, Math.ceil(this.countdownTimer)),
      offRoad,
      boostFlash: this.boostTimer > 0.6,
      cameraMode: this.cameraMode,
      finishStars: this.finishStars,
      finishPosition: this.finishPosition,
      finishTimeSec: this.finishTimeSec,
    });
  }

  /**
   * Software-WebGL-safe frame pacing using fenceSync + 80ms rest so CPU rendering
   * never starves UI interaction, and full 60fps requestAnimationFrame on GPUs.
   */
  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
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
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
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
    // Clamp delta to 50ms so tab switches or software GL pauses never cause physics explosions
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTimeMs) / 1000));
    this.lastTimeMs = now;

    this.stepSimulation(dt);
    this.renderer.render(this.scene, this.camera);
    this.pushTelemetry(false);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.audio.dispose();
    if (this.world) {
      this.world.dispose();
      this.world = null;
    }
    this.playerRig.dispose();
    for (const r of this.rivals) {
      r.rig.dispose();
    }
    this.contactShadowTex.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

export { CAR_LIVERIES };
