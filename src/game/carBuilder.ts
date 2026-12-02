import * as THREE from 'three';
import { CarLivery } from './levels';

export interface CarModelRig {
  root: THREE.Group;
  bodyGroup: THREE.Group; // tilts subtly for suspension pitch & roll
  wheels: THREE.Object3D[];
  frontWheelPivots: THREE.Object3D[];
  brakeLightMat: THREE.MeshStandardMaterial;
  nitroFlames: THREE.Mesh[];
  headlightBeamGroup: THREE.Group;
  bodyMaterial: THREE.MeshPhysicalMaterial;
  stripeMaterial: THREE.MeshStandardMaterial;
  dispose: () => void;
}

/**
 * Builds a composite 11-part procedural GT sports car (THREE.Group) with:
 * - Beveled ExtrudeGeometry sculpted main chassis
 * - Tinted clearcoat glass cockpit canopy
 * - Aero front splitter & rear diffuser
 * - Twin-strut GT rear wing spoiler
 * - Center racing stripe
 * - 4 rotating wheels with metallic rims & dark rubber tires
 * - Emissive LED headlights & dynamic brake light strip
 * - Twin chrome exhaust pipes + animated nitro flame cones
 * - Grounded radial contact shadow plane
 *
 * Pivot sits at bottom-center (y = 0) with nose pointing toward -Z.
 */
export function buildSportsCar(
  livery: CarLivery,
  shadowTexture: THREE.Texture,
  isPlayer: boolean
): CarModelRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // --- Materials with distinct roughness/metalness contrast ---
  const bodyMaterial = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(livery.bodyHex),
      metalness: 0.62,
      roughness: 0.2,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    })
  );

  const stripeMaterial = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(livery.stripeHex),
      metalness: 0.35,
      roughness: 0.28,
    })
  );

  const carbonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x18181b,
      metalness: 0.25,
      roughness: 0.62,
    })
  );

  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x0b1220,
      metalness: 0.15,
      roughness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    })
  );

  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x161618,
      metalness: 0.05,
      roughness: 0.88,
    })
  );

  const rimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd4d4d8,
      metalness: 0.92,
      roughness: 0.18,
    })
  );

  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe4e4e7,
      metalness: 0.95,
      roughness: 0.12,
    })
  );

  const headlightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfffbeb,
      emissiveIntensity: 2.2,
      roughness: 0.15,
    })
  );

  const brakeLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: 0xef4444,
      emissiveIntensity: 1.4,
      roughness: 0.2,
    })
  );

  const flameMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    })
  );

  // 1. Primary Silhouette: Sculpted Lower Chassis via beveled ExtrudeGeometry
  // Drawn in side profile (X = length along Z, Y = height), then rotated so nose faces -Z.
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-2.15, 0.24); // rear bottom
  hullShape.lineTo(2.15, 0.22); // front bottom
  hullShape.lineTo(2.26, 0.42); // front nose lip
  hullShape.lineTo(1.82, 0.64); // hood nose
  hullShape.lineTo(0.85, 0.78); // base of windshield
  hullShape.lineTo(-1.18, 0.84); // rear deck
  hullShape.lineTo(-2.12, 0.78); // tail top
  hullShape.lineTo(-2.22, 0.46); // rear bumper
  hullShape.closePath();

  const hullGeo = trackGeo(
    new THREE.ExtrudeGeometry(hullShape, {
      depth: 1.72,
      bevelEnabled: true,
      bevelThickness: 0.11,
      bevelSize: 0.08,
      bevelSegments: 2,
    })
  );
  // Center extrusion depth around X=0 and align profile X -> -Z
  hullGeo.translate(0, 0, -0.86);
  hullGeo.rotateY(Math.PI / 2);

  const hullMesh = new THREE.Mesh(hullGeo, bodyMaterial);
  hullMesh.castShadow = isPlayer;
  hullMesh.receiveShadow = true;
  bodyGroup.add(hullMesh);

  // 2. Sculpted Wheel Arch Fenders (wider rear & front haunches)
  const fenderGeo = trackGeo(new THREE.BoxGeometry(2.04, 0.34, 1.08));
  const rearFender = new THREE.Mesh(fenderGeo, bodyMaterial);
  rearFender.position.set(0, 0.56, 1.24);
  rearFender.castShadow = isPlayer;
  bodyGroup.add(rearFender);

  const frontFender = new THREE.Mesh(fenderGeo, bodyMaterial);
  frontFender.scale.set(0.97, 0.9, 0.95);
  frontFender.position.set(0, 0.52, -1.24);
  frontFender.castShadow = isPlayer;
  bodyGroup.add(frontFender);

  // 3. Secondary Read: Sleek Tinted Glass Cockpit Canopy
  const cabinShape = new THREE.Shape();
  cabinShape.moveTo(-1.12, 0.76);
  cabinShape.lineTo(0.92, 0.74);
  cabinShape.lineTo(0.32, 1.22);
  cabinShape.lineTo(-0.56, 1.22);
  cabinShape.closePath();

  const cabinGeo = trackGeo(
    new THREE.ExtrudeGeometry(cabinShape, {
      depth: 1.24,
      bevelEnabled: true,
      bevelThickness: 0.09,
      bevelSize: 0.07,
      bevelSegments: 2,
    })
  );
  cabinGeo.translate(0, 0, -0.62);
  cabinGeo.rotateY(Math.PI / 2);

  const cabinMesh = new THREE.Mesh(cabinGeo, glassMat);
  cabinMesh.castShadow = isPlayer;
  bodyGroup.add(cabinMesh);

  // Painted Roof Cap atop the glass canopy
  const roofGeo = trackGeo(new THREE.BoxGeometry(1.18, 0.07, 0.88));
  const roofMesh = new THREE.Mesh(roofGeo, bodyMaterial);
  roofMesh.position.set(0, 1.27, 0.12);
  bodyGroup.add(roofMesh);

  // 4. Center Racing Stripe along hood & roof
  const hoodStripeGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.03, 1.32));
  const hoodStripe = new THREE.Mesh(hoodStripeGeo, stripeMaterial);
  hoodStripe.position.set(0, 0.76, -1.35);
  hoodStripe.rotation.x = 0.13;
  bodyGroup.add(hoodStripe);

  const roofStripeGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.025, 0.9));
  const roofStripe = new THREE.Mesh(roofStripeGeo, stripeMaterial);
  roofStripe.position.set(0, 1.315, 0.12);
  bodyGroup.add(roofStripe);

  // 5. Carbon Front Aero Splitter & Side Skirts & Rear Diffuser
  const splitterGeo = trackGeo(new THREE.BoxGeometry(1.98, 0.07, 0.42));
  const splitter = new THREE.Mesh(splitterGeo, carbonMat);
  splitter.position.set(0, 0.22, -2.14);
  bodyGroup.add(splitter);

  const skirtGeo = trackGeo(new THREE.BoxGeometry(2.02, 0.1, 2.3));
  const skirt = new THREE.Mesh(skirtGeo, carbonMat);
  skirt.position.set(0, 0.24, 0.02);
  bodyGroup.add(skirt);

  const diffuserGeo = trackGeo(new THREE.BoxGeometry(1.76, 0.22, 0.28));
  const diffuser = new THREE.Mesh(diffuserGeo, carbonMat);
  diffuser.position.set(0, 0.3, 2.18);
  bodyGroup.add(diffuser);

  // 6. GT Rear Wing Spoiler (wing blade + twin struts + side endplates)
  const wingBladeGeo = trackGeo(new THREE.BoxGeometry(1.94, 0.06, 0.34));
  const wingBlade = new THREE.Mesh(wingBladeGeo, carbonMat);
  wingBlade.position.set(0, 1.18, 2.02);
  wingBlade.rotation.x = 0.12;
  wingBlade.castShadow = isPlayer;
  bodyGroup.add(wingBlade);

  const strutGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.36, 0.18));
  for (const sx of [-0.52, 0.52]) {
    const strut = new THREE.Mesh(strutGeo, carbonMat);
    strut.position.set(sx, 0.99, 1.98);
    bodyGroup.add(strut);
  }
  const endplateGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.22, 0.42));
  for (const ex of [-0.97, 0.97]) {
    const ep = new THREE.Mesh(endplateGeo, bodyMaterial);
    ep.position.set(ex, 1.17, 2.02);
    bodyGroup.add(ep);
  }

  // 7. Accent Details: Headlights & Dynamic Rear LED Lightbar
  const hlGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.1, 0.12));
  for (const hx of [-0.66, 0.66]) {
    const hl = new THREE.Mesh(hlGeo, headlightMat);
    hl.position.set(hx, 0.56, -2.18);
    bodyGroup.add(hl);
  }

  const tailBarGeo = trackGeo(new THREE.BoxGeometry(1.72, 0.11, 0.08));
  const tailBar = new THREE.Mesh(tailBarGeo, brakeLightMat);
  tailBar.position.set(0, 0.68, 2.24);
  bodyGroup.add(tailBar);

  // 8. Twin Chrome Exhaust Pipes & Nitro Flame Cones
  const exhaustGeo = trackGeo(new THREE.CylinderGeometry(0.075, 0.085, 0.26, 12));
  exhaustGeo.rotateX(Math.PI / 2);

  const flameGeo = trackGeo(new THREE.ConeGeometry(0.12, 0.95, 10));
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 0.48);

  const nitroFlames: THREE.Mesh[] = [];
  for (const px of [-0.42, 0.42]) {
    const pipe = new THREE.Mesh(exhaustGeo, chromeMat);
    pipe.position.set(px, 0.31, 2.28);
    bodyGroup.add(pipe);

    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(px, 0.31, 2.36);
    flame.visible = false;
    bodyGroup.add(flame);
    nitroFlames.push(flame);
  }

  // 9. Optional Headlight Ground Glow Cones (toggled on in night/twilight levels)
  const headlightBeamGroup = new THREE.Group();
  const beamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfffbeb,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const beamGeo = trackGeo(new THREE.PlaneGeometry(3.2, 18));
  beamGeo.rotateX(-Math.PI / 2);
  for (const bx of [-0.68, 0.68]) {
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(bx, 0.1, -11.2);
    headlightBeamGroup.add(beam);
  }
  headlightBeamGroup.visible = false;
  root.add(headlightBeamGroup);

  // 10. Four Composite Wheels (Tire + Metallic Rim + Spoke Bar)
  const wheelRadius = 0.36;
  const tireGeo = trackGeo(new THREE.CylinderGeometry(wheelRadius, wheelRadius, 0.3, 18));
  tireGeo.rotateZ(Math.PI / 2);

  const rimGeo = trackGeo(new THREE.CylinderGeometry(wheelRadius * 0.64, wheelRadius * 0.64, 0.315, 14));
  rimGeo.rotateZ(Math.PI / 2);

  const spokeGeo = trackGeo(new THREE.BoxGeometry(0.33, 0.08, wheelRadius * 1.15));

  const wheels: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Object3D[] = [];

  const wheelPositions: Array<{ x: number; z: number; isFront: boolean }> = [
    { x: -0.96, z: -1.32, isFront: true },
    { x: 0.96, z: -1.32, isFront: true },
    { x: -0.98, z: 1.28, isFront: false },
    { x: 0.98, z: 1.28, isFront: false },
  ];

  for (const wp of wheelPositions) {
    const pivot = new THREE.Group();
    pivot.position.set(wp.x, wheelRadius, wp.z);

    const spinGroup = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    const spokeA = new THREE.Mesh(spokeGeo, carbonMat);
    const spokeB = new THREE.Mesh(spokeGeo, carbonMat);
    spokeB.rotation.x = Math.PI / 2;

    spinGroup.add(tire, rim, spokeA, spokeB);
    pivot.add(spinGroup);
    root.add(pivot);

    wheels.push(spinGroup);
    if (wp.isFront) {
      frontWheelPivots.push(pivot);
    }
  }

  // 11. Contact Shadow Plane directly underneath car (grounded at y = 0.04)
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(2.65, 5.1));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: shadowTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    })
  );
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.position.set(0, 0.04, 0);
  root.add(shadowPlane);

  return {
    root,
    bodyGroup,
    wheels,
    frontWheelPivots,
    brakeLightMat,
    nitroFlames,
    headlightBeamGroup,
    bodyMaterial,
    stripeMaterial,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
