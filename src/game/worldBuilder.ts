import * as THREE from 'three';
import { LevelConfig } from './levels';
import {
  BoostPadDef,
  ROAD_HALF_WIDTH,
  ROAD_WIDTH,
  createSeededRng,
  getBoostPads,
  getTerrainHeightAtOffset,
  sampleTrack,
} from './trackMath';
import {
  createBoostPadTexture,
  createGantryBannerTexture,
  createParticleTexture,
  createRoadTexture,
  createSkyTexture,
} from './textures';

export interface WeatherSystem {
  points: THREE.Points;
  velocities: Float32Array;
  update: (dt: number, anchorX: number, anchorY: number, anchorZ: number, speed: number) => void;
}

export interface LevelWorld {
  root: THREE.Group;
  skyDome: THREE.Mesh;
  boostPads: BoostPadDef[];
  weather: WeatherSystem | null;
  dispose: () => void;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

/**
 * Builds the entire 3D world for a given LevelConfig:
 * sky dome, curved ribbon road, vertex-colored sculpted terrain extending ±175m,
 * ocean/lava planes where applicable, biome-specific InstancedMesh props,
 * start/finish gantries, boost pads, and dynamic weather particles.
 */
export function buildLevelWorld(
  level: LevelConfig,
  maxAnisotropy: number
): LevelWorld {
  const root = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  // 1. Procedural Sky Dome (follows player in RacingEngine so horizon never clips)
  const skyTex = trackTex(createSkyTexture(level));
  const skyGeo = trackGeo(new THREE.SphereGeometry(480, 28, 20));
  const skyMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: skyTex,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    })
  );
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.renderOrder = -10;
  root.add(skyDome);

  // 2. Curved & Undulating 3D Highway Ribbon Mesh
  const sMin = -80;
  const sMax = level.trackLength + 240;
  const roadStep = 6;
  const numRows = Math.ceil((sMax - sMin) / roadStep) + 1;

  const roadPos = new Float32Array(numRows * 2 * 3);
  const roadUv = new Float32Array(numRows * 2 * 2);
  const roadIdx: number[] = [];

  for (let i = 0; i < numRows; i++) {
    const s = Math.min(sMax, sMin + i * roadStep);
    const sample = sampleTrack(level, s);
    // Perpendicular right vector in XZ plane
    const len = Math.hypot(1, sample.dx);
    const rx = 1 / len;
    const rz = sample.dx / len;

    const leftX = sample.x - rx * ROAD_HALF_WIDTH;
    const leftZ = sample.z - rz * ROAD_HALF_WIDTH;
    const rightX = sample.x + rx * ROAD_HALF_WIDTH;
    const rightZ = sample.z + rz * ROAD_HALF_WIDTH;

    const v0 = i * 2;
    const v1 = v0 + 1;

    roadPos[v0 * 3] = leftX;
    roadPos[v0 * 3 + 1] = sample.y + 0.02;
    roadPos[v0 * 3 + 2] = leftZ;

    roadPos[v1 * 3] = rightX;
    roadPos[v1 * 3 + 1] = sample.y + 0.02;
    roadPos[v1 * 3 + 2] = rightZ;

    const vCoord = s / 26;
    roadUv[v0 * 2] = 0;
    roadUv[v0 * 2 + 1] = vCoord;
    roadUv[v1 * 2] = 1;
    roadUv[v1 * 2 + 1] = vCoord;

    if (i < numRows - 1) {
      const a = v0;
      const b = v1;
      const c = v0 + 2;
      const d = v1 + 2;
      roadIdx.push(a, b, c, b, d, c);
    }
  }

  const roadGeo = trackGeo(new THREE.BufferGeometry());
  roadGeo.setAttribute('position', new THREE.BufferAttribute(roadPos, 3));
  roadGeo.setAttribute('uv', new THREE.BufferAttribute(roadUv, 2));
  roadGeo.setIndex(roadIdx);
  roadGeo.computeVertexNormals();

  const roadTex = trackTex(createRoadTexture(level, maxAnisotropy));
  const isWet = level.weatherType === 'rain';
  const roadMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: roadTex,
      roughness: isWet ? 0.28 : 0.78,
      metalness: isWet ? 0.25 : 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  root.add(roadMesh);

  // 3. Wide Sculpted Vertex-Colored Terrain Mesh (extends ±170m on both sides, no boxed void!)
  const terrainStep = 14;
  const tRows = Math.ceil((sMax - sMin) / terrainStep) + 1;
  // Asymmetric dense lateral profile: fine resolution near road shoulders, wide sweep to horizon
  const lateralOffsets = [
    -175, -125, -85, -55, -34, -21, -13.5, -10.5, 0, 10.5, 13.5, 21, 34, 55, 85, 125, 175,
  ];
  const tCols = lateralOffsets.length;

  const tPos = new Float32Array(tRows * tCols * 3);
  const tCol = new Float32Array(tRows * tCols * 3);
  const tIdx: number[] = [];

  const colPrimary = new THREE.Color(level.terrainPrimary);
  const colSecondary = new THREE.Color(level.terrainSecondary);
  const colPeak = new THREE.Color(level.terrainPeak);
  const colShoulder = new THREE.Color(level.shoulderColor);
  const tmpColor = new THREE.Color();

  for (let r = 0; r < tRows; r++) {
    const s = Math.min(sMax, sMin + r * terrainStep);
    const sample = sampleTrack(level, s);
    const len = Math.hypot(1, sample.dx);
    const rx = 1 / len;
    const rz = sample.dx / len;

    for (let c = 0; c < tCols; c++) {
      const lat = lateralOffsets[c];
      const wx = sample.x + rx * lat;
      const wz = sample.z + rz * lat;
      const wy = getTerrainHeightAtOffset(level, s, lat, sample.y);

      const vi = r * tCols + c;
      tPos[vi * 3] = wx;
      tPos[vi * 3 + 1] = wy;
      tPos[vi * 3 + 2] = wz;

      // Height & distance-based vertex coloring for crisp natural landforms
      const relH = wy - sample.y;
      const absLat = Math.abs(lat);
      if (absLat <= ROAD_HALF_WIDTH + 5) {
        tmpColor.copy(colShoulder);
      } else if (level.biome === 'volcanic_caldera' && relH < -1.2) {
        // Glowing lava seams in deep volcanic troughs
        tmpColor.set('#ea580c');
      } else if (relH > 13) {
        const tPeak = Math.min(1, (relH - 13) / 18);
        tmpColor.copy(colPrimary).lerp(colPeak, tPeak);
      } else if (relH < 1.5) {
        tmpColor.copy(colSecondary).lerp(colPrimary, Math.max(0, (relH + 4) / 5.5));
      } else {
        const wave = Math.sin(s * 0.03 + lat * 0.05) * 0.5 + 0.5;
        tmpColor.copy(colPrimary).lerp(colSecondary, wave * 0.35);
      }

      tCol[vi * 3] = tmpColor.r;
      tCol[vi * 3 + 1] = tmpColor.g;
      tCol[vi * 3 + 2] = tmpColor.b;

      if (r < tRows - 1 && c < tCols - 1) {
        const a = vi;
        const b = vi + 1;
        const d = vi + tCols;
        const e = vi + tCols + 1;
        tIdx.push(a, b, d, b, e, d);
      }
    }
  }

  const terrainGeo = trackGeo(new THREE.BufferGeometry());
  terrainGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3));
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 3));
  terrainGeo.setIndex(tIdx);
  terrainGeo.computeVertexNormals();

  const terrainMat = trackMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: level.biome === 'snowy_mountain' ? 0.68 : 0.92,
      metalness: 0.04,
      flatShading: level.biome === 'snowy_mountain' || level.biome === 'volcanic_caldera' || level.biome === 'red_canyon',
    })
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  root.add(terrainMesh);

  // 4. Shimmering Ocean Plane for Coastal Cliff Levels
  if (level.biome === 'coastal_cliff' && level.waterColor) {
    const waterLength = sMax - sMin + 400;
    const waterGeo = trackGeo(new THREE.PlaneGeometry(520, waterLength));
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(level.waterColor),
        roughness: 0.14,
        metalness: 0.35,
        clearcoat: 0.9,
      })
    );
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.set(255, -13.5, -(sMin + sMax) / 2);
    root.add(waterMesh);
  }

  // 5. Start & Finish Checkered Gantries
  const startBannerTex = trackTex(
    createGantryBannerTexture(`LEVEL ${String(level.id).padStart(2, '0')} · START`, level.accentHex, maxAnisotropy)
  );
  const finishBannerTex = trackTex(
    createGantryBannerTexture('FINISH LINE', '#f59e0b', maxAnisotropy)
  );
  addGantry(root, level, 12, startBannerTex, level.accentHex, trackGeo, trackMat);
  addGantry(root, level, level.trackLength, finishBannerTex, '#f59e0b', trackGeo, trackMat);

  // 6. Track Boost Pads (Instanced or clean positioned meshes)
  const boostPads = getBoostPads(level);
  const boostTex = trackTex(createBoostPadTexture(maxAnisotropy));
  const boostGeo = trackGeo(new THREE.PlaneGeometry(3.4, 11.5));
  boostGeo.rotateX(-Math.PI / 2);
  const boostMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: boostTex,
      transparent: true,
      opacity: 0.94,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );

  for (const pad of boostPads) {
    const sample = sampleTrack(level, pad.s);
    const len = Math.hypot(1, sample.dx);
    const rx = 1 / len;
    const rz = sample.dx / len;
    const mesh = new THREE.Mesh(boostGeo, boostMat);
    mesh.position.set(
      sample.x + rx * pad.laneOffset,
      sample.y + 0.06,
      sample.z + rz * pad.laneOffset
    );
    mesh.rotation.y = sample.heading;
    root.add(mesh);
  }

  // 7. Biome-Specific Composite InstancedMesh Roadside Props
  populateBiomeProps(root, level, trackGeo, trackMat);

  // 8. Dynamic Weather Particle System (Snow, Sand, Rain, Leaves, Embers, Petals)
  const weather = createWeatherSystem(root, level, trackGeo, trackMat, trackTex);

  return {
    root,
    skyDome,
    boostPads,
    weather,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}

function addGantry(
  root: THREE.Group,
  level: LevelConfig,
  s: number,
  bannerTex: THREE.Texture,
  accentHex: string,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
): void {
  const sample = sampleTrack(level, s);
  const group = new THREE.Group();
  group.position.set(sample.x, sample.y, sample.z);
  group.rotation.y = sample.heading;

  const pillarMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x27272a,
      metalness: 0.72,
      roughness: 0.32,
    })
  );
  const accentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(accentHex),
      emissive: new THREE.Color(accentHex),
      emissiveIntensity: 0.65,
      roughness: 0.25,
    })
  );
  const bannerMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: bannerTex,
      roughness: 0.38,
      metalness: 0.15,
    })
  );

  const pillarGeo = trackGeo(new THREE.BoxGeometry(0.95, 8.8, 0.95));
  const halfSpan = ROAD_WIDTH / 2 + 1.1;

  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.set(side * halfSpan, 4.4, 0);
    group.add(pillar);

    const stripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.02, 0.45, 1.02)), accentMat);
    stripe.position.set(side * halfSpan, 6.2, 0);
    group.add(stripe);
  }

  const beamGeo = trackGeo(new THREE.BoxGeometry(ROAD_WIDTH + 3.4, 2.35, 0.75));
  const beam = new THREE.Mesh(beamGeo, [pillarMat, pillarMat, pillarMat, pillarMat, bannerMat, bannerMat]);
  beam.position.set(0, 7.8, 0);
  group.add(beam);

  root.add(group);
}

/**
 * Populates each biome with multi-part InstancedMesh foliage, rock formations,
 * cacti, palm trees, torii gates, obsidian lava spires, or aurora beacons.
 * Every prop is bottom-center pivoted and placed flush on terrain height.
 */
function populateBiomeProps(
  root: THREE.Group,
  level: LevelConfig,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
): void {
  const rng = createSeededRng(level.seed + 9001);
  const sEnd = level.trackLength + 120;

  // Helper to place a matrix flush on the sculpted terrain
  const samplePlacement = (s: number, lat: number) => {
    const sample = sampleTrack(level, s);
    const len = Math.hypot(1, sample.dx);
    const rx = 1 / len;
    const rz = sample.dx / len;
    const x = sample.x + rx * lat;
    const z = sample.z + rz * lat;
    const y = getTerrainHeightAtOffset(level, s, lat, sample.y);
    return { x, y, z, heading: sample.heading };
  };

  // --- A. Roadside Guide Posts / Lamps (every level gets subtle rhythmic speed markers!) ---
  const postStep = level.biome === 'aurora_tundra' || level.timeOfDay === 'night' ? 36 : 48;
  const postPositions: Array<{ x: number; y: number; z: number; heading: number }> = [];
  for (let s = 30; s < sEnd; s += postStep) {
    postPositions.push(samplePlacement(s, -(ROAD_HALF_WIDTH + 1.35)));
    postPositions.push(samplePlacement(s, ROAD_HALF_WIDTH + 1.35));
  }

  const postGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.14, 2.2, 6));
  postGeo.translate(0, 1.1, 0);
  const postMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: level.biome === 'dense_forest' ? 0x5c4033 : 0x3f3f46,
      roughness: 0.72,
      metalness: 0.25,
    })
  );
  const postInst = new THREE.InstancedMesh(postGeo, postMat, postPositions.length);

  const beaconGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.42, 0.28));
  beaconGeo.translate(0, 2.15, 0);
  const isNight = level.timeOfDay === 'night' || level.timeOfDay === 'twilight';
  const beaconMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(level.accentHex),
      emissive: new THREE.Color(level.accentHex),
      emissiveIntensity: isNight ? 2.4 : 0.75,
      roughness: 0.25,
    })
  );
  const beaconInst = new THREE.InstancedMesh(beaconGeo, beaconMat, postPositions.length);

  postPositions.forEach((p, idx) => {
    _dummy.position.set(p.x, p.y, p.z);
    _dummy.rotation.set(0, p.heading, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    postInst.setMatrixAt(idx, _dummy.matrix);
    beaconInst.setMatrixAt(idx, _dummy.matrix);
  });
  postInst.instanceMatrix.needsUpdate = true;
  beaconInst.instanceMatrix.needsUpdate = true;
  postInst.frustumCulled = false;
  beaconInst.frustumCulled = false;
  root.add(postInst, beaconInst);

  // --- B. Biome-Specific Composite Landmarks & Vegetation ---
  if (level.biome === 'snowy_mountain' || level.biome === 'aurora_tundra') {
    // Composite Frosted Pine Trees (trunk + 2 snow-dusted conifer tiers)
    const count = 320;
    const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.26, 0.42, 2.6, 7));
    trunkGeo.translate(0, 1.3, 0);
    const tier1Geo = trackGeo(new THREE.ConeGeometry(2.3, 4.8, 7));
    tier1Geo.translate(0, 4.4, 0);
    const tier2Geo = trackGeo(new THREE.ConeGeometry(1.75, 4.2, 7));
    tier2Geo.translate(0, 7.1, 0);
    const snowCapGeo = trackGeo(new THREE.ConeGeometry(1.18, 2.4, 7));
    snowCapGeo.translate(0, 8.6, 0);

    const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x452c1e, roughness: 0.9 }));
    const pineMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: level.biome === 'aurora_tundra' ? 0x164e4a : 0x1e4d38,
        roughness: 0.85,
      })
    );
    const snowMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: level.biome === 'aurora_tundra' ? 0xcffafe : 0xf8fafc,
        roughness: 0.55,
      })
    );

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    const tier1 = new THREE.InstancedMesh(tier1Geo, pineMat, count);
    const tier2 = new THREE.InstancedMesh(tier2Geo, pineMat, count);
    const caps = new THREE.InstancedMesh(snowCapGeo, snowMat, count);

    for (let i = 0; i < count; i++) {
      const s = -30 + rng() * (sEnd + 30);
      const side = rng() < 0.5 ? -1 : 1;
      const lat = side * (ROAD_HALF_WIDTH + 5.5 + rng() * 52);
      const p = samplePlacement(s, lat);
      const sc = 0.82 + rng() * 0.72;

      _dummy.position.set(p.x, p.y - 0.15, p.z);
      _dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      _dummy.scale.set(sc, sc * (0.9 + rng() * 0.3), sc);
      _dummy.updateMatrix();

      trunks.setMatrixAt(i, _dummy.matrix);
      tier1.setMatrixAt(i, _dummy.matrix);
      tier2.setMatrixAt(i, _dummy.matrix);
      caps.setMatrixAt(i, _dummy.matrix);

      _color.setHex(level.biome === 'aurora_tundra' ? 0x164e4a : 0x1e4d38);
      _color.offsetHSL(0, (rng() - 0.5) * 0.08, (rng() - 0.5) * 0.08);
      tier1.setColorAt(i, _color);
      tier2.setColorAt(i, _color);
    }
    [trunks, tier1, tier2, caps].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.frustumCulled = false;
      root.add(m);
    });

    // Alpine Granite Boulders or Glowing Aurora Ice Crystals
    const rockCount = 130;
    const rockGeo = trackGeo(
      level.biome === 'aurora_tundra'
        ? new THREE.OctahedronGeometry(1.8, 0)
        : new THREE.DodecahedronGeometry(1.9, 0)
    );
    rockGeo.translate(0, 1.0, 0);
    const rockMat = trackMat(
      level.biome === 'aurora_tundra'
        ? new THREE.MeshPhysicalMaterial({
            color: 0x38bdf8,
            emissive: 0x0ea5e9,
            emissiveIntensity: 0.45,
            roughness: 0.22,
            metalness: 0.2,
          })
        : new THREE.MeshStandardMaterial({
            color: 0x64748b,
            roughness: 0.88,
            flatShading: true,
          })
    );
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    for (let i = 0; i < rockCount; i++) {
      const s = -20 + rng() * (sEnd + 20);
      const side = rng() < 0.5 ? -1 : 1;
      const lat = side * (ROAD_HALF_WIDTH + 4.5 + rng() * 44);
      const p = samplePlacement(s, lat);
      _dummy.position.set(p.x, p.y - 0.2, p.z);
      _dummy.rotation.set(rng() * 0.5, rng() * Math.PI * 2, rng() * 0.4);
      _dummy.scale.set(0.8 + rng() * 1.4, 0.7 + rng() * 1.6, 0.8 + rng() * 1.4);
      _dummy.updateMatrix();
      rocks.setMatrixAt(i, _dummy.matrix);
    }
    rocks.instanceMatrix.needsUpdate = true;
    rocks.frustumCulled = false;
    root.add(rocks);
  } else if (level.biome === 'desert') {
    // Composite Multi-Armed Saguaro Cacti + Desert Sandstone Rock Formations
    const cactusCount = 210;
    const stemGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.36, 4.4, 8));
    stemGeo.translate(0, 2.2, 0);
    const armLGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.24, 1.8, 7));
    armLGeo.rotateZ(Math.PI / 5);
    armLGeo.translate(-0.72, 2.6, 0);
    const armRGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.24, 1.5, 7));
    armRGeo.rotateZ(-Math.PI / 5);
    armRGeo.translate(0.68, 2.1, 0);

    const cactusMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3f6e34, roughness: 0.82 }));
    const stems = new THREE.InstancedMesh(stemGeo, cactusMat, cactusCount);
    const armsL = new THREE.InstancedMesh(armLGeo, cactusMat, cactusCount);
    const armsR = new THREE.InstancedMesh(armRGeo, cactusMat, cactusCount);

    for (let i = 0; i < cactusCount; i++) {
      const s = -20 + rng() * (sEnd + 20);
      const side = rng() < 0.5 ? -1 : 1;
      const lat = side * (ROAD_HALF_WIDTH + 5.5 + rng() * 48);
      const p = samplePlacement(s, lat);
      const sc = 0.8 + rng() * 0.75;
      _dummy.position.set(p.x, p.y - 0.1, p.z);
      _dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      _dummy.scale.set(sc, sc * (0.85 + rng() * 0.35), sc);
      _dummy.updateMatrix();

      stems.setMatrixAt(i, _dummy.matrix);
      armsL.setMatrixAt(i, _dummy.matrix);
      armsR.setMatrixAt(i, _dummy.matrix);

      _color.setHex(0x3f6e34).offsetHSL((rng() - 0.5) * 0.04, 0, (rng() - 0.5) * 0.1);
      stems.setColorAt(i, _color);
      armsL.setColorAt(i, _color);
      armsR.setColorAt(i, _color);
    }
    [stems, armsL, armsR].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.frustumCulled = false;
      root.add(m);
    });

    // Sandstone Mesa Monoliths & Boulders
    const mesaCount = 140;
    const mesaGeo = trackGeo(new THREE.CylinderGeometry(2.4, 4.2, 7.5, 6));
    mesaGeo.translate(0, 3.4, 0);
    const mesaMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(level.terrainSecondary),
        roughness: 0.92,
        flatShading: true,
      })
    );
    const mesas = new THREE.InstancedMesh(mesaGeo, mesaMat, mesaCount);
    for (let i = 0; i < mesaCount; i++) {
      const s = -20 + rng() * (sEnd + 30);
      const side = rng() < 0.5 ? -1 : 1;
      const lat = side * (ROAD_HALF_WIDTH + 14 + rng() * 72);
      const p = samplePlacement(s, lat);
      _dummy.position.set(p.x, p.y - 0.8, p.z);
      _dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      _dummy.scale.set(0.9 + rng() * 2.2, 0.7 + rng() * 2.4, 0.9 + rng() * 2.0);
      _dummy.updateMatrix();
      mesas.setMatrixAt(i, _dummy.matrix);
    }
    mesas.instanceMatrix.needsUpdate = true;
    mesas.frustumCulled = false;
    root.add(mesas);
  } else if (level.biome === 'dense_forest') {
    // Dense towering multi-tier conifers + broadleaf forest lining both sides closely!
    const isAutumn = level.name.toLowerCase().includes('autumn');
    const count = 460;
    const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.5, 4.2, 7));
    trunkGeo.translate(0, 2.1, 0);
    const lowerCanopyGeo = trackGeo(
      isAutumn ? new THREE.DodecahedronGeometry(3.1, 0) : new THREE.ConeGeometry(3.2, 6.4, 7)
    );
    lowerCanopyGeo.translate(0, isAutumn ? 5.6 : 6.0, 0);
    const upperCanopyGeo = trackGeo(
      isAutumn ? new THREE.DodecahedronGeometry(2.3, 0) : new THREE.ConeGeometry(2.3, 5.4, 7)
    );
    upperCanopyGeo.translate(0, isAutumn ? 8.2 : 9.4, 0);

    const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b2416, roughness: 0.92 }));
    const foliageMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: isAutumn ? 0xd97706 : 0x166534,
        roughness: 0.86,
        flatShading: true,
      })
    );

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    const low = new THREE.InstancedMesh(lowerCanopyGeo, foliageMat, count);
    const high = new THREE.InstancedMesh(upperCanopyGeo, foliageMat, count);

    const autumnPalette = [0xd97706, 0xea580c, 0xb91c1c, 0xca8a04, 0x65a30d];
    const greenPalette = [0x14532d, 0x166534, 0x15803d, 0x1e4d2b, 0x365314];

    for (let i = 0; i < count; i++) {
      const s = -30 + rng() * (sEnd + 40);
      const side = rng() < 0.5 ? -1 : 1;
      // Pack first band close to road edges for an immersive dense forest tunnel feel
      const near = i % 2 === 0;
      const lat = side * (ROAD_HALF_WIDTH + (near ? 4.2 + rng() * 14 : 18 + rng() * 48));
      const p = samplePlacement(s, lat);
      const sc = 0.9 + rng() * 0.85;

      _dummy.position.set(p.x, p.y - 0.2, p.z);
      _dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      _dummy.scale.set(sc, sc * (0.95 + rng() * 0.45), sc);
      _dummy.updateMatrix();

      trunks.setMatrixAt(i, _dummy.matrix);
      low.setMatrixAt(i, _dummy.matrix);
      high.setMatrixAt(i, _dummy.matrix);

      const pal = isAutumn ? autumnPalette : greenPalette;
      _color.setHex(pal[Math.floor(rng() * pal.length)]);
      _color.offsetHSL(0, (rng() - 0.5) * 0.08, (rng() - 0.5) * 0.08);
      low.setColorAt(i, _color);
      _color.offsetHSL(0, 0, 0.05);
      high.setColorAt(i, _color);
    }

    [trunks, low, high].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.frustumCulled = false;
      root.add(m);
    });
  } else if (level.biome === 'coastal_cliff') {
    // Tall Coastal Palm Trees along cliffside & seaward edge + cliff boulders
    const palmCount = 240;
    const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.38, 7.8, 7));
    trunkGeo.translate(0, 3.9, 0);
    trunkGeo.rotateZ(0.08);

    const frondGeo = trackGeo(new THREE.ConeGeometry(3.4, 1.5, 6));
    frondGeo.translate(-0.32, 7.9, 0);

    const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x7c5c3e, roughness: 0.9 }));
    const frondMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2f855a, roughness: 0.78, flatShading: true })
    );

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, palmCount);
    const fronds = new THREE.InstancedMesh(frondGeo, frondMat, palmCount);

    for (let i = 0; i < palmCount; i++) {
      const s = -20 + rng() * (sEnd + 20);
      // Mostly along the left cliffside and occasional palms on the right shoulder
      const onLeft = rng() < 0.72;
      const lat = onLeft
        ? -(ROAD_HALF_WIDTH + 4.5 + rng() * 34)
        : ROAD_HALF_WIDTH + 3.2 + rng() * 4.5;
      const p = samplePlacement(s, lat);
      const sc = 0.85 + rng() * 0.55;

      _dummy.position.set(p.x, p.y - 0.15, p.z);
      _dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      _dummy.scale.set(sc, sc * (0.9 + rng() * 0.35), sc);
      _dummy.updateMatrix();
      trunks.setMatrixAt(i, _dummy.matrix);
      fronds.setMatrixAt(i, _dummy.matrix);

      _color.setHex(0x2f855a).offsetHSL((rng() - 0.5) * 0.05, 0, (rng() - 0.5) * 0.08);
      fronds.setColorAt(i, _color);
    }
    [trunks, fronds].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.frustumCulled = false;
      root.add(m);
    });
  } else if (level.biome === 'volcanic_caldera') {
    // Jagged Obsidian Spires + Glowing Magma Crystal Vents
    const spireCount = 240;
    const spireGeo = trackGeo(new THREE.ConeGeometry(2.6, 11.5, 5));
    spireGeo.translate(0, 5.2, 0);
    const spireMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1c1917,
        roughness: 0.75,
        metalness: 0.25,
        flatShading: true,
      })
    );
    const spires = new THREE.InstancedMesh(spireGeo, spireMat, spireCount);

    const ventCount = 110;
    const ventGeo = trackGeo(new THREE.OctahedronGeometry(1.4, 0));
    ventGeo.translate(0, 0.8, 0);
    const ventMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf97316,
        emissive: 0xea580c,
        emissiveIntensity: 2.0,
        roughness: 0.3,
      })
    );
    const vents = new THREE.InstancedMesh(ventGeo, ventMat, ventCount);

    for (let i = 0; i < spireCount; i++) {
      const s = -20 + rng() * (sEnd + 30);
      const side = rng() < 0.5 ? -1 : 1;
      const lat = side * (ROAD_HALF_WIDTH + 6.5 + rng() * 64);
      const p = samplePlacement(s, lat);
      _dummy.position.set(p.x, p.y - 0.8, p.z);
      _dummy.rotation.set((rng() - 0.5) * 0.25, rng() * Math.PI * 2, (rng() - 0.5) * 0.25);
      _dummy.scale.set(0.8 + rng() * 1.5, 0.8 + rng() * 2.1, 0.8 + rng() * 1.5);
      _dummy.updateMatrix();
      spires.setMatrixAt(i, _dummy.matrix);
    }

    for (let i = 0; i < ventCount; i++) {
      const s = -10 + rng() * (sEnd + 10);
      const side = rng() < 0.5 ? -1 : 1;
      const lat = side * (ROAD_HALF_WIDTH + 5 + rng() * 26);
      const p = samplePlacement(s, lat);
      _dummy.position.set(p.x, p.y - 0.1, p.z);
      _dummy.rotation.set(rng(), rng() * Math.PI, rng());
      _dummy.scale.setScalar(0.7 + rng() * 1.1);
      _dummy.updateMatrix();
      vents.setMatrixAt(i, _dummy.matrix);
    }

    [spires, vents].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      m.frustumCulled = false;
      root.add(m);
    });
  } else if (level.biome === 'red_canyon') {
    // Terracotta Hoodoo Stone Spires + Dry Canyon Scrub Bushes
    const pillarCount = 190;
    const baseGeo = trackGeo(new THREE.CylinderGeometry(1.9, 3.2, 9.5, 6));
    baseGeo.translate(0, 4.5, 0);
    const capGeo = trackGeo(new THREE.CylinderGeometry(2.7, 2.1, 2.2, 6));
    capGeo.translate(0, 9.8, 0);

    const stoneMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(level.terrainPrimary),
        roughness: 0.9,
        flatShading: true,
      })
    );
    const capMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(level.terrainPeak),
        roughness: 0.88,
        flatShading: true,
      })
    );

    const bases = new THREE.InstancedMesh(baseGeo, stoneMat, pillarCount);
    const caps = new THREE.InstancedMesh(capGeo, capMat, pillarCount);

    for (let i = 0; i < pillarCount; i++) {
      const s = -20 + rng() * (sEnd + 30);
      const side = rng() < 0.5 ? -1 : 1;
      const lat = side * (ROAD_HALF_WIDTH + 8 + rng() * 60);
      const p = samplePlacement(s, lat);
      const sc = 0.75 + rng() * 1.65;
      _dummy.position.set(p.x, p.y - 0.6, p.z);
      _dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      _dummy.scale.set(sc, sc * (0.8 + rng() * 0.9), sc);
      _dummy.updateMatrix();
      bases.setMatrixAt(i, _dummy.matrix);
      caps.setMatrixAt(i, _dummy.matrix);
    }
    [bases, caps].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      m.frustumCulled = false;
      root.add(m);
    });
  } else if (level.biome === 'sakura_valley') {
    // Cherry Blossom Trees (dark wood trunks + multi-cluster pink canopies) + Crimson Torii Gates
    const treeCount = 320;
    const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.42, 3.6, 7));
    trunkGeo.translate(0, 1.8, 0);
    const crown1Geo = trackGeo(new THREE.DodecahedronGeometry(2.8, 0));
    crown1Geo.translate(0, 4.9, 0);
    const crown2Geo = trackGeo(new THREE.DodecahedronGeometry(2.1, 0));
    crown2Geo.translate(1.2, 4.3, 0.7);

    const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b2322, roughness: 0.9 }));
    const blossomMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf472b6,
        emissive: level.timeOfDay === 'night' ? 0x831843 : 0x000000,
        emissiveIntensity: level.timeOfDay === 'night' ? 0.35 : 0,
        roughness: 0.75,
        flatShading: true,
      })
    );

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const c1 = new THREE.InstancedMesh(crown1Geo, blossomMat, treeCount);
    const c2 = new THREE.InstancedMesh(crown2Geo, blossomMat, treeCount);

    const pinkPalette = [0xf472b6, 0xf9a8d4, 0xfbcfe8, 0xec4899, 0xfda4af];
    for (let i = 0; i < treeCount; i++) {
      const s = -20 + rng() * (sEnd + 30);
      const side = rng() < 0.5 ? -1 : 1;
      const lat = side * (ROAD_HALF_WIDTH + 4.8 + rng() * 48);
      const p = samplePlacement(s, lat);
      const sc = 0.85 + rng() * 0.7;

      _dummy.position.set(p.x, p.y - 0.15, p.z);
      _dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      _dummy.scale.set(sc, sc, sc);
      _dummy.updateMatrix();
      trunks.setMatrixAt(i, _dummy.matrix);
      c1.setMatrixAt(i, _dummy.matrix);
      c2.setMatrixAt(i, _dummy.matrix);

      _color.setHex(pinkPalette[Math.floor(rng() * pinkPalette.length)]);
      c1.setColorAt(i, _color);
      c2.setColorAt(i, _color);
    }
    [trunks, c1, c2].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.frustumCulled = false;
      root.add(m);
    });

    // Iconic Crimson Torii Arches spanning the highway every ~380m
    const toriiMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.42, metalness: 0.12 })
    );
    const toriiDarkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.6 }));
    const colGeo = trackGeo(new THREE.CylinderGeometry(0.45, 0.55, 9.6, 10));
    const topBeamGeo = trackGeo(new THREE.BoxGeometry(ROAD_WIDTH + 6.2, 0.72, 1.15));
    const subBeamGeo = trackGeo(new THREE.BoxGeometry(ROAD_WIDTH + 3.2, 0.48, 0.72));

    for (let s = 340; s < level.trackLength - 220; s += 380) {
      const sample = sampleTrack(level, s);
      const arch = new THREE.Group();
      arch.position.set(sample.x, sample.y, sample.z);
      arch.rotation.y = sample.heading;

      for (const side of [-1, 1]) {
        const col = new THREE.Mesh(colGeo, toriiMat);
        col.position.set(side * (ROAD_HALF_WIDTH + 1.4), 4.8, 0);
        arch.add(col);
      }
      const topBeam = new THREE.Mesh(topBeamGeo, toriiMat);
      topBeam.position.set(0, 9.4, 0);
      const topCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(ROAD_WIDTH + 6.8, 0.25, 1.25)), toriiDarkMat);
      topCap.position.set(0, 9.88, 0);
      const subBeam = new THREE.Mesh(subBeamGeo, toriiMat);
      subBeam.position.set(0, 7.9, 0);
      arch.add(topBeam, topCap, subBeam);
      root.add(arch);
    }
  }
}

/**
 * Creates a dynamic localized weather particle field (snow, sand, rain, leaves, embers, petals)
 * that smoothly recycles inside a 3D box anchored around the player's car.
 */
function createWeatherSystem(
  root: THREE.Group,
  level: LevelConfig,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  trackTex: <T extends THREE.Texture>(t: T) => T
): WeatherSystem | null {
  if (level.weatherType === 'none' || level.weatherIntensity <= 0) {
    return null;
  }

  const count = Math.round(280 + level.weatherIntensity * 520);
  const positions = new Float32Array(count * 3);
  const velocities = new Float32Array(count * 3);
  const rng = createSeededRng(level.seed + 777);

  const boxX = 68;
  const boxY = 30;
  const boxZ = 95;

  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rng() - 0.5) * boxX;
    positions[i * 3 + 1] = rng() * boxY;
    positions[i * 3 + 2] = (rng() - 0.5) * boxZ;

    switch (level.weatherType) {
      case 'snow':
        velocities[i * 3] = (rng() - 0.5) * 4.5;
        velocities[i * 3 + 1] = -(3.5 + rng() * 4.0);
        velocities[i * 3 + 2] = (rng() - 0.5) * 3.0;
        break;
      case 'sand':
        velocities[i * 3] = 14 + rng() * 12;
        velocities[i * 3 + 1] = -(0.6 + rng() * 1.4);
        velocities[i * 3 + 2] = 6 + rng() * 8;
        break;
      case 'rain':
        velocities[i * 3] = -2.0;
        velocities[i * 3 + 1] = -(32 + rng() * 14);
        velocities[i * 3 + 2] = 4.0;
        break;
      case 'leaves':
        velocities[i * 3] = (rng() - 0.5) * 5.0;
        velocities[i * 3 + 1] = -(2.4 + rng() * 2.5);
        velocities[i * 3 + 2] = (rng() - 0.5) * 4.0;
        break;
      case 'embers':
        velocities[i * 3] = (rng() - 0.5) * 4.5;
        velocities[i * 3 + 1] = 2.8 + rng() * 4.5; // rising volcanic sparks
        velocities[i * 3 + 2] = (rng() - 0.5) * 3.5;
        break;
      case 'petals':
        velocities[i * 3] = 2.5 + rng() * 3.5;
        velocities[i * 3 + 1] = -(1.6 + rng() * 2.0);
        velocities[i * 3 + 2] = (rng() - 0.5) * 3.0;
        break;
    }
  }

  const geo = trackGeo(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const particleColor: Record<string, number> = {
    snow: 0xffffff,
    sand: 0xfde68a,
    rain: 0xbae6fd,
    leaves: level.name.toLowerCase().includes('autumn') ? 0xfb923c : 0x86efac,
    embers: 0xfb923c,
    petals: 0xf9a8d4,
  };

  const particleSize: Record<string, number> = {
    snow: 0.45,
    sand: 0.36,
    rain: 0.28,
    leaves: 0.52,
    embers: 0.42,
    petals: 0.48,
  };

  const tex = trackTex(createParticleTexture());
  const mat = trackMat(
    new THREE.PointsMaterial({
      map: tex,
      color: particleColor[level.weatherType] ?? 0xffffff,
      size: particleSize[level.weatherType] ?? 0.4,
      transparent: true,
      opacity: level.weatherType === 'sand' ? 0.55 : 0.85,
      depthWrite: false,
      blending: level.weatherType === 'embers' ? THREE.AdditiveBlending : THREE.NormalBlending,
    })
  );

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  root.add(points);

  const update = (dt: number, anchorX: number, anchorY: number, anchorZ: number, speed: number) => {
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const halfX = boxX / 2;
    const halfZ = boxZ / 2;

    for (let i = 0; i < count; i++) {
      const ix = i * 3;
      let px = arr[ix] + velocities[ix] * dt;
      let py = arr[ix + 1] + velocities[ix + 1] * dt;
      let pz = arr[ix + 2] + (velocities[ix + 2] + speed * 0.25) * dt;

      // Wrap smoothly inside bounding box centered slightly ahead of the car
      const centerZ = anchorZ - 26;
      if (px < anchorX - halfX) px += boxX;
      else if (px > anchorX + halfX) px -= boxX;

      if (py < anchorY - 2) py += boxY;
      else if (py > anchorY + boxY) py -= boxY;

      if (pz < centerZ - halfZ) pz += boxZ;
      else if (pz > centerZ + halfZ) pz -= boxZ;

      arr[ix] = px;
      arr[ix + 1] = py;
      arr[ix + 2] = pz;
    }
    posAttr.needsUpdate = true;
  };

  return { points, velocities, update };
}
