import * as THREE from 'three';
import { LevelConfig } from './levels';

/**
 * Generates a high-detail procedural asphalt/rally road CanvasTexture tailored
 * to the level's biome (snow frost edges, desert sand dusting, wet rain sheen,
 * or crisp highway markings).
 */
export function createRoadTexture(level: LevelConfig, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Base asphalt surface
  ctx.fillStyle = level.roadColor;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle asphalt aggregate grain & tire tracks
  for (let i = 0; i < 4200; i++) {
    const x = (i * 97) % 512;
    const y = (i * 193 + (i >> 3) * 31) % 512;
    const bright = (i % 3 === 0) ? 255 : 0;
    const alpha = 0.03 + (i % 5) * 0.008;
    ctx.fillStyle = `rgba(${bright},${bright},${bright},${alpha})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle darker rubber tire-wear lanes
  const wearLanes = [108, 178, 334, 404];
  for (const lx of wearLanes) {
    const grad = ctx.createLinearGradient(lx - 26, 0, lx + 26, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.5, 'rgba(0,0,0,0.14)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(lx - 26, 0, 52, 512);
  }

  // Biome-specific edge dusting (snow on alpine/aurora, sand on desert/canyon)
  if (level.biome === 'snowy_mountain' || level.biome === 'aurora_tundra') {
    const leftFrost = ctx.createLinearGradient(0, 0, 76, 0);
    leftFrost.addColorStop(0, 'rgba(235, 245, 255, 0.55)');
    leftFrost.addColorStop(1, 'rgba(235, 245, 255, 0)');
    ctx.fillStyle = leftFrost;
    ctx.fillRect(0, 0, 76, 512);

    const rightFrost = ctx.createLinearGradient(512, 0, 436, 0);
    rightFrost.addColorStop(0, 'rgba(235, 245, 255, 0.55)');
    rightFrost.addColorStop(1, 'rgba(235, 245, 255, 0)');
    ctx.fillStyle = rightFrost;
    ctx.fillRect(436, 0, 76, 512);
  } else if (level.biome === 'desert' || level.biome === 'red_canyon') {
    const leftSand = ctx.createLinearGradient(0, 0, 70, 0);
    leftSand.addColorStop(0, 'rgba(218, 165, 98, 0.45)');
    leftSand.addColorStop(1, 'rgba(218, 165, 98, 0)');
    ctx.fillStyle = leftSand;
    ctx.fillRect(0, 0, 70, 512);

    const rightSand = ctx.createLinearGradient(512, 0, 442, 0);
    rightSand.addColorStop(0, 'rgba(218, 165, 98, 0.45)');
    rightSand.addColorStop(1, 'rgba(218, 165, 98, 0)');
    ctx.fillStyle = rightSand;
    ctx.fillRect(442, 0, 70, 512);
  }

  // Alternating painted racing curbs at outer edges
  const curbW = 24;
  const segments = 4;
  const segH = 512 / segments;
  for (let i = 0; i < segments; i++) {
    ctx.fillStyle = i % 2 === 0 ? level.curbPrimary : level.curbSecondary;
    ctx.fillRect(0, i * segH, curbW, segH);
    ctx.fillRect(512 - curbW, i * segH, curbW, segH);
  }

  // Crisp solid inner edge lines
  ctx.fillStyle = level.roadStripeColor;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(curbW + 10, 0, 6, 512);
  ctx.fillRect(512 - curbW - 16, 0, 6, 512);

  // Center dashed lane dividers (3-lane highway feel)
  ctx.globalAlpha = 0.9;
  const dashCount = 4;
  const dashPeriod = 512 / dashCount;
  const dashLen = dashPeriod * 0.48;
  for (let i = 0; i < dashCount; i++) {
    const y = i * dashPeriod + dashPeriod * 0.12;
    ctx.fillRect(178, y, 7, dashLen);
    ctx.fillRect(327, y, 7, dashLen);
  }
  ctx.globalAlpha = 1.0;

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a gradient sky dome texture with sun glow, twilight bands, stars,
 * and glowing northern lights (aurora ribbons) for night/aurora levels.
 */
export function createSkyTexture(level: LevelConfig): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, level.skyTop);
  grad.addColorStop(0.46, level.skyHorizon);
  grad.addColorStop(0.56, level.fogColor);
  grad.addColorStop(1.0, level.fogColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Stars for night and twilight levels
  if (level.timeOfDay === 'night' || level.timeOfDay === 'twilight') {
    const count = level.timeOfDay === 'night' ? 320 : 120;
    for (let i = 0; i < count; i++) {
      const sx = ((i * 157 + level.seed * 7) % 512);
      const sy = ((i * 89 + level.seed * 3) % 210);
      const radius = i % 9 === 0 ? 1.6 : 0.9;
      ctx.fillStyle = `rgba(255,255,255,${0.35 + (i % 5) * 0.13})`;
      ctx.beginPath();
      ctx.arc(sx, sy, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Shimmering Aurora curtains on aurora_tundra levels
  if (level.biome === 'aurora_tundra') {
    ctx.save();
    for (let band = 0; band < 3; band++) {
      const baseY = 95 + band * 34;
      const auroraGrad = ctx.createLinearGradient(0, baseY - 36, 0, baseY + 36);
      auroraGrad.addColorStop(0, 'rgba(16, 185, 129, 0)');
      auroraGrad.addColorStop(0.45, band === 1 ? 'rgba(56, 189, 248, 0.42)' : 'rgba(52, 211, 153, 0.48)');
      auroraGrad.addColorStop(0.75, 'rgba(168, 85, 247, 0.24)');
      auroraGrad.addColorStop(1, 'rgba(16, 185, 129, 0)');

      ctx.fillStyle = auroraGrad;
      ctx.beginPath();
      ctx.moveTo(0, baseY + 38);
      for (let x = 0; x <= 512; x += 16) {
        const wave = Math.sin(x * 0.025 + band * 1.7 + level.id) * 18 + Math.cos(x * 0.06 - band) * 7;
        ctx.lineTo(x, baseY + wave - 28);
      }
      ctx.lineTo(512, baseY + 38);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Soft solar halo on daylight/sunset/dawn levels
  if (level.timeOfDay !== 'night') {
    const sunX = 256 + (level.sunPosition[0] > 0 ? 70 : -70);
    const sunY = level.timeOfDay === 'sunset' || level.timeOfDay === 'dawn' ? 215 : 140;
    const halo = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 90);
    halo.addColorStop(0, 'rgba(255,255,255,0.85)');
    halo.addColorStop(0.25, 'rgba(255,244,210,0.4)');
    halo.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, 512, 320);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a crisp checkered finish banner texture with level title.
 */
export function createGantryBannerTexture(
  label: string,
  accentHex: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  // Dark obsidian base
  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, 512, 128);

  // Checkered left & right end blocks
  const sq = 16;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 5; col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? '#f8fafc' : '#18181b';
      ctx.fillRect(col * sq, row * sq, sq, sq);
      ctx.fillRect(512 - (col + 1) * sq, row * sq, sq, sq);
    }
  }

  // Top & bottom accent rules
  ctx.fillStyle = accentHex;
  ctx.fillRect(80, 0, 352, 8);
  ctx.fillRect(80, 120, 352, 8);

  // Bold center typography
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 38px "Oxanium", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 66);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Glowing turbo chevron strip texture for track boost pads.
 */
export function createBoostPadTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#082f49';
  ctx.fillRect(0, 0, 256, 512);

  // Side neon rails
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(10, 0, 12, 512);
  ctx.fillRect(234, 0, 12, 512);

  // Three bright forward chevrons
  ctx.strokeStyle = '#67e8f9';
  ctx.lineWidth = 24;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < 3; i++) {
    const cy = 110 + i * 145;
    ctx.beginPath();
    ctx.moveTo(48, cy + 50);
    ctx.lineTo(128, cy - 35);
    ctx.lineTo(208, cy + 50);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Soft radial contact shadow placed beneath each car to ground it firmly to the asphalt.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(64, 128, 14, 64, 128, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.36)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');

  ctx.save();
  ctx.scale(1, 2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Soft circular sprite texture for snow, embers, sakura petals, leaves, and sand particles.
 */
export function createParticleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.75)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}
