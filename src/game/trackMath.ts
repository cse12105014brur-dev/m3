import { LevelConfig } from './levels';

export const ROAD_WIDTH = 17.5;
export const ROAD_HALF_WIDTH = ROAD_WIDTH / 2;
export const MAX_LATERAL_OFFSET = ROAD_HALF_WIDTH + 6.5;

export interface TrackSample {
  x: number;
  y: number;
  z: number;
  dx: number; // dX / dS (lateral slope)
  dy: number; // dY / dS (vertical slope)
  heading: number; // yaw angle along -Z forward direction
  curvature: number; // second derivative proxy for banking & AI braking
}

export interface BoostPadDef {
  s: number;
  laneOffset: number; // lateral offset from center (-5.5 to +5.5)
}

/**
 * Deterministic pseudo-random generator (Mulberry32) so every level's trees,
 * rocks, boost pads, and hills are 100% consistent and reproducible.
 */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Smooth ease-in envelope so the starting grid (s <= 90) and finish straight
 * stay straight and flat for clean launches and dramatic finishes.
 */
function trackEnvelope(s: number, trackLength: number): number {
  const startRamp = Math.min(1, Math.max(0, (s - 35) / 110));
  const startSmooth = startRamp * startRamp * (3 - 2 * startRamp);
  const endRamp = Math.min(1, Math.max(0, (trackLength - 60 - s) / 110));
  const endSmooth = endRamp * endRamp * (3 - 2 * endRamp);
  return startSmooth * endSmooth;
}

/**
 * Evaluates the 3D centerline of the road at longitudinal coordinate `s` (meters).
 * In Three.js world space, the track progresses along `-Z` (`z = -s`).
 */
export function sampleTrack(level: LevelConfig, s: number): TrackSample {
  const phase1 = (level.seed % 97) * 0.13;
  const phase2 = (level.seed % 53) * 0.21;
  const phaseY = (level.seed % 71) * 0.17;

  const env = trackEnvelope(s, level.trackLength);

  const rawX =
    Math.sin(s * level.curveFreq1 + phase1) * level.curveAmp1 +
    Math.sin(s * level.curveFreq2 + phase2) * level.curveAmp2;

  const rawY =
    Math.sin(s * level.hillFreq + phaseY) * level.hillAmp +
    Math.cos(s * level.hillFreq * 1.9 + phase1) * (level.hillAmp * 0.35);

  const x = rawX * env;
  const y = rawY * env;

  // Finite differences for rock-solid exact tangents & curvature
  const eps = 1.0;
  const envP = trackEnvelope(s + eps, level.trackLength);
  const envM = trackEnvelope(s - eps, level.trackLength);

  const xP =
    (Math.sin((s + eps) * level.curveFreq1 + phase1) * level.curveAmp1 +
      Math.sin((s + eps) * level.curveFreq2 + phase2) * level.curveAmp2) *
    envP;
  const xM =
    (Math.sin((s - eps) * level.curveFreq1 + phase1) * level.curveAmp1 +
      Math.sin((s - eps) * level.curveFreq2 + phase2) * level.curveAmp2) *
    envM;

  const yP =
    (Math.sin((s + eps) * level.hillFreq + phaseY) * level.hillAmp +
      Math.cos((s + eps) * level.hillFreq * 1.9 + phase1) * (level.hillAmp * 0.35)) *
    envP;
  const yM =
    (Math.sin((s - eps) * level.hillFreq + phaseY) * level.hillAmp +
      Math.cos((s - eps) * level.hillFreq * 1.9 + phase1) * (level.hillAmp * 0.35)) *
    envM;

  const dx = (xP - xM) / (2 * eps);
  const dy = (yP - yM) / (2 * eps);
  const curvature = (xP - 2 * x + xM) / (eps * eps);

  // Forward is -Z, so yaw around Y pointing along (dx, 0, -1) is atan2(-dx, 1)
  const heading = Math.atan2(-dx, 1);

  return {
    x,
    y,
    z: -s,
    dx,
    dy,
    heading,
    curvature,
  };
}

/**
 * Computes biome-sculpted terrain elevation at lateral offset `lat` from road centerline
 * at longitudinal coordinate `s`.
 * Ensures a smooth flat roadbed + shoulders near `|lat| <= ROAD_HALF_WIDTH + 2.5`
 * and dramatic natural landforms beyond (mountain peaks, sand dunes, ocean cliffs, canyon walls).
 */
export function getTerrainHeightAtOffset(
  level: LevelConfig,
  s: number,
  lat: number,
  roadY: number
): number {
  const absLat = Math.abs(lat);
  const shoulderEdge = ROAD_HALF_WIDTH + 2.4;

  // Flat slightly recessed roadbed underneath the road mesh (prevents any Z-fighting)
  if (absLat <= shoulderEdge) {
    return roadY - 0.14;
  }

  const dist = absLat - shoulderEdge;
  const blend = Math.min(1, dist / 14);
  const smoothBlend = blend * blend * (3 - 2 * blend);

  const n1 = Math.sin(s * 0.019 + lat * 0.032 + level.seed * 0.1);
  const n2 = Math.cos(s * 0.043 - lat * 0.025 + level.seed * 0.23);
  const n3 = Math.sin(s * 0.008 + lat * 0.014);

  let deltaY = 0;

  switch (level.biome) {
    case 'snowy_mountain': {
      // Dramatic jagged alpine ridges rising steeply on both sides
      const ridge = Math.pow(dist * 0.14, 1.38) * 3.8;
      const crag = Math.abs(n1 * 9.5 + n2 * 5.2) * (dist / 28);
      deltaY = (ridge + crag) * smoothBlend;
      break;
    }
    case 'desert': {
      // Sweeping golden sand dunes with wind-carved crests
      const dune = (Math.sin(s * 0.015 + lat * 0.038 + level.seed) * 0.5 + 0.5) * 14;
      const roll = (n3 * 0.5 + 0.5) * 8 + dist * 0.09;
      deltaY = (dune + roll - 1.2) * smoothBlend;
      break;
    }
    case 'dense_forest': {
      // Gently rising forested hillsides cradling the highway
      const slope = dist * 0.22 + (n1 * 3.8 + n2 * 2.4) * (0.4 + dist * 0.02);
      deltaY = slope * smoothBlend;
      break;
    }
    case 'coastal_cliff': {
      // Right side (lat > 0) drops sharply down to ocean level; left side climbs into coastal cliffs
      if (lat > 0) {
        const drop = -Math.min(18, dist * 0.52) + n2 * 1.4;
        deltaY = drop * smoothBlend;
      } else {
        const cliff = Math.pow(dist * 0.15, 1.35) * 4.4 + Math.abs(n1 * 6.5);
        deltaY = cliff * smoothBlend;
      }
      break;
    }
    case 'volcanic_caldera': {
      // Craggy dark lava ridges with deep glowing troughs
      const spires = Math.pow(dist * 0.13, 1.32) * 3.2;
      const jagged = (Math.abs(n1) * 11 - 2.5) * (dist / 26) + n2 * 3.5;
      deltaY = (spires + jagged) * smoothBlend;
      break;
    }
    case 'red_canyon': {
      // Stepped terraced sandstone canyon walls (flat mesas + steep risers)
      const rawWall = dist * 0.55 + n1 * 4.0;
      const terraced = Math.floor(rawWall / 6.5) * 6.5 + Math.min(6.5, (rawWall % 6.5) * 1.4);
      deltaY = (terraced + n2 * 1.8) * smoothBlend;
      break;
    }
    case 'sakura_valley': {
      // Rolling serene Japanese valley hills
      const hills = dist * 0.19 + (Math.sin(s * 0.012 + lat * 0.025) * 5.5 + n2 * 2.8);
      deltaY = hills * smoothBlend;
      break;
    }
    case 'aurora_tundra': {
      // Wide icy tundra rolling into distant sub-arctic mountains
      const tundra = Math.pow(dist * 0.09, 1.45) * 2.8 + (n1 * 3.2 + n3 * 4.5);
      deltaY = tundra * smoothBlend;
      break;
    }
  }

  return roadY - 0.14 + deltaY;
}

/**
 * Deterministically places glowing turbo boost strips along the track.
 */
export function getBoostPads(level: LevelConfig): BoostPadDef[] {
  const rng = createSeededRng(level.seed + 4242);
  const pads: BoostPadDef[] = [];
  const spacing = 220;
  for (let s = 240; s < level.trackLength - 180; s += spacing) {
    const jitterS = s + (rng() - 0.5) * 55;
    const laneChoices = [-4.6, 0, 4.6];
    const laneOffset = laneChoices[Math.floor(rng() * laneChoices.length)];
    pads.push({ s: jitterS, laneOffset });
  }
  return pads;
}
