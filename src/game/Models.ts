import * as THREE from 'three';
import { VEHICLE_SPECS, VehicleDamageVisualState, VehicleTypeId } from '../types/game';
import { ProceduralTextureSet } from './ProceduralTextures';
import { KitAssetId, RallyVehicleAssetId } from './ModelAssetManager';

// Helper: Extrude a 2D longitudinal-vertical profile (x = +Z forward, y = +Y up) centered along vehicle X width
function createProfileExtrudeGeometry(
  points: [number, number][],
  width: number,
  bevelSize = 0.04,
  bevelThickness = 0.04,
  bevelSegments = 2,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  points.forEach(([px, py], idx) => {
    if (idx === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  });
  shape.closePath();

  const innerWidth = Math.max(0.04, width - bevelThickness * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    steps: 1,
    depth: innerWidth,
    bevelEnabled: bevelSize > 0,
    bevelThickness,
    bevelSize,
    bevelSegments,
  });
  geo.translate(0, 0, -innerWidth * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

// Shared geometries & materials for P13 Blue Gas Cylinders
let sharedCylinderGroup: THREE.Group | null = null;
let sharedCylinderTankMat: THREE.MeshPhysicalMaterial | null = null;
let sharedCylinderCollarMat: THREE.MeshStandardMaterial | null = null;

export function applyP13CylinderPbr(textures: ProceduralTextureSet): void {
  const pbr = textures.externalPbr.metal_botijao;
  const normalMap = pbr?.normalMap ?? textures.metalNormalMap;
  const roughnessMap = pbr?.roughnessMap ?? textures.metalRoughnessMap;
  if (sharedCylinderTankMat) {
    sharedCylinderTankMat.normalMap = normalMap;
    sharedCylinderTankMat.normalScale.set(0.42, 0.42);
    sharedCylinderTankMat.roughnessMap = roughnessMap;
    sharedCylinderTankMat.roughness = 0.34;
    sharedCylinderTankMat.needsUpdate = true;
  }
  if (sharedCylinderCollarMat) {
    sharedCylinderCollarMat.normalMap = normalMap;
    sharedCylinderCollarMat.normalScale.set(0.35, 0.35);
    sharedCylinderCollarMat.roughnessMap = roughnessMap;
    sharedCylinderCollarMat.needsUpdate = true;
  }
}

export function createGasCylinderMesh(): THREE.Group {
  if (!sharedCylinderGroup) {
    const group = new THREE.Group();

    // Lathe profile for classic Brazilian P13 13kg LPG cylinder (height ~0.58m, radius ~0.185m)
    const pts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.155, 0.0),
      new THREE.Vector2(0.155, 0.042),
      new THREE.Vector2(0.184, 0.075),
      new THREE.Vector2(0.186, 0.355),
      new THREE.Vector2(0.146, 0.44),
      new THREE.Vector2(0.056, 0.472),
      new THREE.Vector2(0.056, 0.51),
      new THREE.Vector2(0.0, 0.51),
    ];
    const tankGeo = new THREE.LatheGeometry(pts, 20);
    const blueTankMat = new THREE.MeshPhysicalMaterial({
      color: 0x1a75ff,
      roughness: 0.28,
      metalness: 0.56,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
      envMapIntensity: 1.5,
    });
    sharedCylinderTankMat = blueTankMat;
    const tankMesh = new THREE.Mesh(tankGeo, blueTankMat);
    tankMesh.castShadow = true;
    tankMesh.receiveShadow = true;
    group.add(tankMesh);

    // Center horizontal weld seam ring
    const seamGeo = new THREE.TorusGeometry(0.186, 0.005, 6, 20);
    seamGeo.rotateX(Math.PI / 2);
    const seamMesh = new THREE.Mesh(
      seamGeo,
      new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.4, metalness: 0.55 }),
    );
    seamMesh.position.y = 0.22;
    group.add(seamMesh);

    // Top protective collar (alça)
    const collarGeo = new THREE.CylinderGeometry(0.115, 0.125, 0.095, 16, 1, true);
    const collarMat = new THREE.MeshStandardMaterial({
      color: 0x155eef,
      roughness: 0.38,
      metalness: 0.5,
      side: THREE.DoubleSide,
    });
    sharedCylinderCollarMat = collarMat;
    const collar = new THREE.Mesh(collarGeo, collarMat);
    collar.position.y = 0.518;
    group.add(collar);

    // Brass valve & black safety seal
    const valveGeo = new THREE.CylinderGeometry(0.022, 0.026, 0.065, 10);
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      roughness: 0.22,
      metalness: 0.88,
    });
    const valve = new THREE.Mesh(valveGeo, brassMat);
    valve.position.y = 0.532;
    group.add(valve);

    const capGeo = new THREE.CylinderGeometry(0.029, 0.029, 0.024, 10);
    const capMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.8,
      metalness: 0.1,
    });
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.position.y = 0.566;
    group.add(cap);

    sharedCylinderGroup = group;
  }

  return sharedCylinderGroup.clone();
}

export interface ArticulatedCharacter {
  root: THREE.Group;
  proceduralGroup: THREE.Group;
  externalSlot: THREE.Group;
  torsoGroup: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  leftForearm: THREE.Group;
  rightArm: THREE.Group;
  rightForearm: THREE.Group;
  leftLeg: THREE.Group;
  leftShin: THREE.Group;
  rightLeg: THREE.Group;
  rightShin: THREE.Group;
  carriedCylinder: THREE.Group;
  cashProp: THREE.Mesh;
  cardProp: THREE.Mesh;
}

export function createPlayerCharacter(uniformColorHex = 0xf97316): ArticulatedCharacter {
  const root = new THREE.Group();
  root.name = 'PlayerCourierRoot';

  const proceduralGroup = new THREE.Group();
  proceduralGroup.name = 'ProceduralCourierRig';
  root.add(proceduralGroup);

  const externalSlot = new THREE.Group();
  externalSlot.name = 'ExternalBlenderCourierSlot';
  externalSlot.visible = false;
  root.add(externalSlot);

  // Vibrant, realistic Brazilian gas distributor palette (Depósito São Jorge)
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xcf8e64, roughness: 0.58, metalness: 0.04 });
  const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.2, metalness: 0.1 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.72, metalness: 0.05 }); // Royal blue uniform polo
  const collarMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.68, metalness: 0.05 });
  const vestMat = new THREE.MeshStandardMaterial({ color: uniformColorHex, roughness: 0.56, metalness: 0.08 }); // High-vis distributor vest
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xf0fdf4,
    emissive: 0xd9f99d,
    emissiveIntensity: 0.22,
    roughness: 0.24,
    metalness: 0.45,
  });
  const jeansMat = new THREE.MeshStandardMaterial({ color: 0x2c4b75, roughness: 0.84, metalness: 0.04 }); // Washed work denim
  const beltMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.65, metalness: 0.12 });
  const buckleMat = new THREE.MeshStandardMaterial({ color: 0xd4d4d8, roughness: 0.22, metalness: 0.88 });
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.62, metalness: 0.16 });
  const gloveAccentMat = new THREE.MeshStandardMaterial({ color: uniformColorHex, roughness: 0.48, metalness: 0.1 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x5c3419, roughness: 0.72, metalness: 0.1 }); // Brown leather work boot
  const bootSoleMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.9, metalness: 0.05 });
  const helmetWhiteMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.16,
    metalness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.65,
  });
  const helmetOrangeMat = new THREE.MeshPhysicalMaterial({
    color: uniformColorHex,
    roughness: 0.18,
    metalness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.07,
    envMapIntensity: 1.55,
  });
  const chinGuardMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.32, metalness: 0.35 });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f172a,
    transparent: true,
    opacity: 0.44,
    roughness: 0.05,
    metalness: 0.55,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // Back emblem texture ("CHAMA VERDE · SÃO JORGE") so back silhouette reads clearly from chase camera
  const backCanvas = document.createElement('canvas');
  backCanvas.width = 256;
  backCanvas.height = 128;
  const bctx = backCanvas.getContext('2d')!;
  bctx.fillStyle = '#065f46';
  bctx.fillRect(0, 0, 256, 128);
  bctx.fillStyle = '#0f172a';
  bctx.fillRect(10, 14, 236, 100);
  bctx.strokeStyle = '#34d399';
  bctx.lineWidth = 5;
  bctx.strokeRect(14, 18, 228, 92);
  bctx.fillStyle = '#ffffff';
  bctx.font = '900 42px "Barlow Condensed", sans-serif';
  bctx.textAlign = 'center';
  bctx.textBaseline = 'middle';
  bctx.fillText('CHAMA VERDE', 128, 52);
  bctx.fillStyle = '#fde047';
  bctx.font = '800 20px "Plus Jakarta Sans", sans-serif';
  bctx.fillText('GÁS · SÃO JORGE', 128, 90);
  const backTex = new THREE.CanvasTexture(backCanvas);
  backTex.colorSpace = THREE.SRGBColorSpace;
  const backPatchMat = new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.45, metalness: 0.1 });

  // Hip-pivoted Upper Body Torso Group (y = 0.86m -> realistic 1.76m total standing height)
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.86, 0);
  proceduralGroup.add(torsoGroup);

  // Pelvis / Denim hips + Leather belt + Silver buckle
  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.14, 0.23), jeansMat);
  pelvis.position.y = 0.03;
  pelvis.castShadow = true;
  torsoGroup.add(pelvis);

  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.405, 0.045, 0.245), beltMat);
  belt.position.y = 0.095;
  torsoGroup.add(belt);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.052, 0.025), buckleMat);
  buckle.position.set(0, 0.095, 0.125);
  torsoGroup.add(buckle);

  // Belt loops & side trouser cargo pockets
  [-0.14, 0.14].forEach((lx) => {
    const loop = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.068, 0.252), jeansMat);
    loop.position.set(lx, 0.095, 0);
    torsoGroup.add(loop);
  });
  [-0.205, 0.205].forEach((px) => {
    const sidePocket = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.09, 0.11), collarMat);
    sidePocket.position.set(px, 0.02, 0.01);
    torsoGroup.add(sidePocket);
  });

  // Sculpted Torso (uniform polo shirt beneath high-vis reflective distributor vest)
  const shirtBody = new THREE.Mesh(new THREE.BoxGeometry(0.41, 0.52, 0.23), shirtMat);
  shirtBody.position.y = 0.35;
  shirtBody.castShadow = true;
  torsoGroup.add(shirtBody);

  // Rounded chest / shoulder taper so silhouette never looks boxy
  const shoulderBar = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.44, 12), shirtMat);
  shoulderBar.rotation.z = Math.PI / 2;
  shoulderBar.position.set(0, 0.54, 0);
  shoulderBar.castShadow = true;
  torsoGroup.add(shoulderBar);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.115, 0.06, 12), collarMat);
  collar.position.set(0, 0.61, 0);
  torsoGroup.add(collar);

  // High-Vis Orange Reflective Safety Vest
  const vestBody = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.44, 0.255), vestMat);
  vestBody.position.y = 0.35;
  vestBody.castShadow = true;
  torsoGroup.add(vestBody);

  // Double horizontal reflective bands + vertical shoulder stripes
  [0.24, 0.38].forEach((sy) => {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.442, 0.042, 0.268), stripeMat);
    band.position.y = sy;
    torsoGroup.add(band);
  });
  [-0.12, 0.12].forEach((sx) => {
    const vBand = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.44, 0.266), stripeMat);
    vBand.position.set(sx, 0.36, 0);
    torsoGroup.add(vBand);
  });

  // Back "GÁS P13 · SÃO JORGE" patch (clearly visible while riding!)
  const backPatch = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.145), backPatchMat);
  backPatch.position.set(0, 0.41, -0.136);
  backPatch.rotation.y = Math.PI;
  torsoGroup.add(backPatch);

  // Chest ID badge + clip-on radio/walkie-talkie
  const idBadge = new THREE.Mesh(
    new THREE.BoxGeometry(0.075, 0.095, 0.015),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 }),
  );
  idBadge.position.set(0.115, 0.44, 0.132);
  torsoGroup.add(idBadge);

  const radioBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.055, 0.095, 0.032),
    gloveMat,
  );
  radioBody.position.set(-0.135, 0.48, 0.135);
  torsoGroup.add(radioBody);

  const radioAntenna = new THREE.Mesh(
    new THREE.CylinderGeometry(0.005, 0.007, 0.11, 6),
    chinGuardMat,
  );
  radioAntenna.position.set(-0.15, 0.56, 0.135);
  torsoGroup.add(radioAntenna);

  // Shirt chest pocket flap
  const chestPocket = new THREE.Mesh(
    new THREE.BoxGeometry(0.085, 0.065, 0.018),
    collarMat,
  );
  chestPocket.position.set(0.115, 0.36, 0.134);
  torsoGroup.add(chestPocket);

  // Head + Detailed Sculpted Face + Open-Visor White/Orange Safety Helmet
  const head = new THREE.Group();
  head.position.set(0, 0.65, 0);

  const hairMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.88, metalness: 0.04 });
  const stubbleMat = new THREE.MeshStandardMaterial({ color: 0x4b3526, roughness: 0.9, metalness: 0.02 });
  const strapMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72, metalness: 0.12 });
  const stickerMat = new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.3, metalness: 0.2 });

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.082, 0.12, 10), skinMat);
  neck.position.y = 0.035;
  head.add(neck);

  // Human head inside helmet aperture
  const faceSphere = new THREE.Mesh(new THREE.SphereGeometry(0.142, 14, 12), skinMat);
  faceSphere.position.set(0, 0.19, 0.01);
  faceSphere.scale.set(0.92, 1.04, 0.98);
  faceSphere.castShadow = true;
  head.add(faceSphere);

  // Hair fringe & nape visible beneath helmet rim
  const hairBack = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.06, 0.06),
    hairMat,
  );
  hairBack.position.set(0, 0.10, -0.105);
  head.add(hairBack);

  // Light beard stubble along jawline
  const stubble = new THREE.Mesh(
    new THREE.CylinderGeometry(0.126, 0.112, 0.052, 12, 1, true, -1.1, 2.2),
    stubbleMat,
  );
  stubble.position.set(0, 0.125, 0.024);
  head.add(stubble);

  // Ears (left & right)
  [-0.128, 0.128].forEach((ex) => {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), skinMat);
    ear.scale.set(0.55, 1.15, 0.85);
    ear.position.set(ex, 0.185, 0.0);
    head.add(ear);
  });

  // Eyes, eyebrows, nose bridge & mouth (readable through semi-transparent tinted visor)
  [-0.048, 0.048].forEach((ex) => {
    const eyeW = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), eyeWhiteMat);
    eyeW.position.set(ex, 0.21, 0.132);
    head.add(eyeW);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), pupilMat);
    pupil.position.set(ex, 0.21, 0.148);
    head.add(pupil);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.012, 0.015), hairMat);
    brow.position.set(ex, 0.238, 0.138);
    head.add(brow);
  });
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.042, 0.035), skinMat);
  nose.position.set(0, 0.175, 0.148);
  head.add(nose);
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.012, 0.012), beltMat);
  mouth.position.set(0, 0.132, 0.14);
  head.add(mouth);

  // Outer Helmet Shell (Upper & back wrap so face stays visible through visor)
  const helmetShell = new THREE.Mesh(
    new THREE.SphereGeometry(0.188, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.68),
    helmetWhiteMat,
  );
  helmetShell.position.set(0, 0.20, -0.01);
  helmetShell.scale.set(0.95, 1.02, 1.12);
  helmetShell.castShadow = true;
  head.add(helmetShell);

  // Safety-orange racing stripe over top of helmet
  const helmetStripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.075, 0.04, 0.34),
    helmetOrangeMat,
  );
  helmetStripe.position.set(0, 0.372, -0.015);
  helmetStripe.rotation.x = -0.14;
  head.add(helmetStripe);

  // Fictional distributor side decals on helmet
  [-0.174, 0.174].forEach((sx) => {
    const decal = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.048, 0.095), stickerMat);
    decal.position.set(sx, 0.235, -0.02);
    head.add(decal);
  });

  // Chin bar, chin strap & metallic clasp buckle
  const chinBar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.075, 0.11), chinGuardMat);
  chinBar.position.set(0, 0.095, 0.135);
  head.add(chinBar);

  [-0.105, 0.105].forEach((sx) => {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.095, 0.026), strapMat);
    strap.position.set(sx, 0.105, 0.045);
    strap.rotation.x = 0.25;
    head.add(strap);
  });
  const strapBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.022, 0.026), buckleMat);
  strapBuckle.position.set(0, 0.068, 0.078);
  head.add(strapBuckle);

  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.045, 0.11), helmetOrangeMat);
  spoiler.position.set(0, 0.285, -0.19);
  spoiler.rotation.x = 0.28;
  head.add(spoiler);

  // Rear reflective strip on helmet
  const rearStrip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.028, 0.02), stripeMat);
  rearStrip.position.set(0, 0.19, -0.215);
  head.add(rearStrip);

  // Semi-transparent tinted motorcycle visor
  const visor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.175, 0.175, 0.115, 16, 1, true, -0.92, 1.84),
    visorMat,
  );
  visor.position.set(0, 0.205, 0.032);
  head.add(visor);
  torsoGroup.add(head);

  // Articulated Multi-Joint Arms: Shoulder -> Upper Arm -> Elbow -> Forearm -> Wrist -> Gloved Hand
  const makeArm = (side: -1 | 1) => {
    const armGroup = new THREE.Group();
    armGroup.position.set(side * 0.275, 0.54, 0);

    const shoulderJoint = new THREE.Mesh(new THREE.SphereGeometry(0.074, 10, 8), shirtMat);
    armGroup.add(shoulderJoint);

    const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.054, 0.25, 10), shirtMat);
    upperArm.position.y = -0.125;
    upperArm.castShadow = true;
    armGroup.add(upperArm);

    const sleeveCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.035, 10), collarMat);
    sleeveCuff.position.y = -0.22;
    armGroup.add(sleeveCuff);

    const forearmGroup = new THREE.Group();
    forearmGroup.position.set(0, -0.25, 0);

    const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 8), skinMat);
    forearmGroup.add(elbowJoint);

    const forearmMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.042, 0.24, 10), skinMat);
    forearmMesh.position.y = -0.12;
    forearmMesh.castShadow = true;
    forearmGroup.add(forearmMesh);

    const wristCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.046, 0.045, 8), gloveAccentMat);
    wristCuff.position.y = -0.22;
    forearmGroup.add(wristCuff);

    // Sculpted riding glove (palm + knuckle guard + 4 sculpted fingers + thumb)
    const handGroup = new THREE.Group();
    handGroup.position.set(0, -0.265, 0.015);
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.074, 0.082), gloveMat);
    palm.castShadow = true;
    handGroup.add(palm);
    const knuckle = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.028, 0.038), gloveAccentMat);
    knuckle.position.set(0, 0.022, 0.036);
    handGroup.add(knuckle);
    for (let f = 0; f < 4; f++) {
      const fx = -0.03 + f * 0.02;
      const fLen = f === 1 || f === 2 ? 0.056 : 0.048;
      const finger = new THREE.Mesh(new THREE.BoxGeometry(0.016, fLen, 0.022), gloveMat);
      finger.position.set(fx, -0.052, 0.022);
      finger.rotation.x = 0.28;
      handGroup.add(finger);
    }
    const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.048, 0.028), gloveMat);
    thumb.position.set(-side * 0.048, -0.01, 0.028);
    thumb.rotation.z = side * 0.35;
    handGroup.add(thumb);
    forearmGroup.add(handGroup);

    if (side === -1) {
      const watch = new THREE.Mesh(
        new THREE.CylinderGeometry(0.054, 0.054, 0.032, 10),
        buckleMat,
      );
      watch.position.set(0, -0.195, 0);
      forearmGroup.add(watch);
    }

    armGroup.add(forearmGroup);
    torsoGroup.add(armGroup);
    return { armGroup, forearmGroup };
  };

  const left = makeArm(-1);
  const right = makeArm(1);

  // Articulated Multi-Joint Legs: Hip -> Thigh -> Knee -> Shin/Calf -> Ankle -> Leather Work Boot
  const makeLeg = (side: -1 | 1) => {
    const legGroup = new THREE.Group();
    legGroup.position.set(side * 0.125, 0.86, 0);

    const hipJoint = new THREE.Mesh(new THREE.SphereGeometry(0.088, 8, 8), jeansMat);
    legGroup.add(hipJoint);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.072, 0.39, 10), jeansMat);
    thigh.position.y = -0.195;
    thigh.castShadow = true;
    legGroup.add(thigh);

    const shinGroup = new THREE.Group();
    shinGroup.position.set(0, -0.39, 0);

    const kneeJoint = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), jeansMat);
    shinGroup.add(kneeJoint);

    const shinMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.054, 0.35, 10), jeansMat);
    shinMesh.position.y = -0.175;
    shinMesh.castShadow = true;
    shinGroup.add(shinMesh);

    // Ankle cuff & sculpted leather work boot with rubber tread sole
    const ankleCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.064, 0.075, 10), bootMat);
    ankleCollar.position.set(0, -0.355, 0);
    shinGroup.add(ankleCollar);

    const bootBody = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.095, 0.24), bootMat);
    bootBody.position.set(0, -0.41, 0.04);
    bootBody.castShadow = true;
    shinGroup.add(bootBody);

    const toeCap = new THREE.Mesh(new THREE.BoxGeometry(0.138, 0.065, 0.085), gloveAccentMat);
    toeCap.position.set(0, -0.422, 0.125);
    shinGroup.add(toeCap);

    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.032, 0.255), bootSoleMat);
    sole.position.set(0, -0.462, 0.04);
    shinGroup.add(sole);

    legGroup.add(shinGroup);
    proceduralGroup.add(legGroup);
    return { legGroup, shinGroup };
  };

  const leftL = makeLeg(-1);
  const rightL = makeLeg(1);

  // Carried P13 Cylinder attached to torso so crouch/lean/shoulder carry moves it naturally
  const carriedCylinder = createGasCylinderMesh();
  carriedCylinder.position.set(0, 0.12, 0.36);
  carriedCylinder.scale.setScalar(0.86);
  carriedCylinder.visible = false;
  torsoGroup.add(carriedCylinder);

  const cashProp = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.02, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.6 }),
  );
  cashProp.position.set(0, -0.25, 0.08);
  cashProp.visible = false;
  right.forearmGroup.add(cashProp);

  const cardProp = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.03, 0.16),
    new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.35, metalness: 0.4 }),
  );
  cardProp.position.set(0, -0.25, 0.08);
  cardProp.visible = false;
  right.forearmGroup.add(cardProp);

  return {
    root,
    proceduralGroup,
    externalSlot,
    torsoGroup,
    head,
    leftArm: left.armGroup,
    leftForearm: left.forearmGroup,
    rightArm: right.armGroup,
    rightForearm: right.forearmGroup,
    leftLeg: leftL.legGroup,
    leftShin: leftL.shinGroup,
    rightLeg: rightL.legGroup,
    rightShin: rightL.shinGroup,
    carriedCylinder,
    cashProp,
    cardProp,
  };
}

export function createCustomerNpc(): {
  root: THREE.Group;
  proceduralGroup: THREE.Group;
  externalSlot: THREE.Group;
  torsoGroup: THREE.Group;
  leftArm: THREE.Group;
  leftForearm: THREE.Group;
  rightArm: THREE.Group;
  rightForearm: THREE.Group;
  leftLeg: THREE.Group;
  leftShin: THREE.Group;
  rightLeg: THREE.Group;
  rightShin: THREE.Group;
  shirtMat: THREE.MeshStandardMaterial;
  propCash: THREE.Mesh;
  propCard: THREE.Mesh;
} {
  const root = new THREE.Group();
  const proceduralGroup = new THREE.Group();
  proceduralGroup.name = 'ProceduralCustomerRig';
  root.add(proceduralGroup);
  const externalSlot = new THREE.Group();
  externalSlot.name = 'ExternalCustomerGlbSlot';
  externalSlot.visible = false;
  root.add(externalSlot);

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xc6865c, roughness: 0.65 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.7 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.75 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.85 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 });

  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.82, 0);
  proceduralGroup.add(torsoGroup);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.54, 0.24), shirtMat);
  torso.position.y = 0.29;
  torso.castShadow = true;
  torsoGroup.add(torso);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.155, 14, 12), skinMat);
  head.position.y = 0.72;
  head.castShadow = true;
  torsoGroup.add(head);

  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.162, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
    hairMat,
  );
  hair.position.set(0, 0.74, -0.01);
  torsoGroup.add(hair);

  const makeNpcArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.285, 0.52, 0);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.05, 0.24, 8), shirtMat);
    upper.position.y = -0.12;
    upper.castShadow = true;
    arm.add(upper);

    const forearm = new THREE.Group();
    forearm.position.set(0, -0.24, 0);
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.042, 0.23, 8), skinMat);
    lower.position.y = -0.115;
    lower.castShadow = true;
    forearm.add(lower);

    arm.add(forearm);
    torsoGroup.add(arm);
    return { arm, forearm };
  };

  const makeNpcLeg = (side: -1 | 1) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.12, 0.82, 0);
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.068, 0.38, 8), pantsMat);
    thigh.position.y = -0.19;
    thigh.castShadow = true;
    leg.add(thigh);

    const shin = new THREE.Group();
    shin.position.set(0, -0.38, 0);
    const calf = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.055, 0.36, 8), pantsMat);
    calf.position.y = -0.18;
    calf.castShadow = true;
    shin.add(calf);

    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.1, 0.21), shoeMat);
    shoe.position.set(0, -0.38, 0.03);
    shin.add(shoe);

    leg.add(shin);
    proceduralGroup.add(leg);
    return { leg, shin };
  };

  const la = makeNpcArm(-1);
  const ra = makeNpcArm(1);
  const ll = makeNpcLeg(-1);
  const rl = makeNpcLeg(1);

  const propCash = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.025, 0.09),
    new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.5 }),
  );
  propCash.position.set(0, -0.24, 0.1);
  propCash.visible = false;
  ra.forearm.add(propCash);

  const propCard = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.035, 0.18),
    new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.3, metalness: 0.5 }),
  );
  propCard.position.set(0, -0.24, 0.12);
  propCard.visible = false;
  ra.forearm.add(propCard);

  return {
    root,
    proceduralGroup,
    externalSlot,
    torsoGroup,
    leftArm: la.arm,
    leftForearm: la.forearm,
    rightArm: ra.arm,
    rightForearm: ra.forearm,
    leftLeg: ll.leg,
    leftShin: ll.shin,
    rightLeg: rl.leg,
    rightShin: rl.shin,
    shirtMat,
    propCash,
    propCard,
  };
}

export interface PedestrianInstance {
  root: THREE.Group;
  proceduralGroup: THREE.Group;
  externalSlot: THREE.Group;
  torsoGroup: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  leftForearm: THREE.Group;
  rightArm: THREE.Group;
  rightForearm: THREE.Group;
  leftLeg: THREE.Group;
  leftShin: THREE.Group;
  rightLeg: THREE.Group;
  rightShin: THREE.Group;
}

export function createPedestrianMesh(variantIndex: number): PedestrianInstance {
  const root = new THREE.Group();
  const proceduralGroup = new THREE.Group();
  proceduralGroup.name = 'ProceduralPedestrianRig';
  root.add(proceduralGroup);
  const externalSlot = new THREE.Group();
  externalSlot.name = 'ExternalPedestrianGlbSlot';
  externalSlot.visible = false;
  root.add(externalSlot);

  // Authentic Brazilian urban pedestrian styles (10 varied original variants)
  const variants = [
    { skin: 0xd99b72, shirt: 0xfacc15, collar: 0x15803d, pants: 0x1d4ed8, shoes: 0xf8fafc, hair: 0x1c1917, hairStyle: 'short', bag: 'none', hasCap: false, hasBackpack: false, shortSleeves: true, shorts: true, scale: 1.0 },
    { skin: 0xc6865c, shirt: 0xdc2626, collar: 0xdc2626, pants: 0x60a5fa, shoes: 0x0284c7, hair: 0x292524, hairStyle: 'cap', bag: 'none', hasCap: true, hasBackpack: false, shortSleeves: false, shorts: true, scale: 1.03 },
    { skin: 0xa1623d, shirt: 0x059669, collar: 0x047857, pants: 0xb45309, shoes: 0x1e293b, hair: 0x0f172a, hairStyle: 'curly', bag: 'backpack', hasCap: false, hasBackpack: true, shortSleeves: true, shorts: false, scale: 0.97 },
    { skin: 0xe29d72, shirt: 0x0284c7, collar: 0x0369a1, pants: 0x334155, shoes: 0x451a03, hair: 0x1c1917, hairStyle: 'short', bag: 'shoulder', hasCap: false, hasBackpack: false, shortSleeves: true, shorts: false, scale: 1.05 },
    { skin: 0x8d5538, shirt: 0xf8fafc, collar: 0xe2e8f0, pants: 0x0f172a, shoes: 0xf8fafc, hair: 0x0f172a, hairStyle: 'cap', bag: 'none', hasCap: true, hasBackpack: false, shortSleeves: true, shorts: true, scale: 0.99 },
    { skin: 0xd4956a, shirt: 0xf43f5e, collar: 0xe11d48, pants: 0xd6d3d1, shoes: 0x78350f, hair: 0x1c1917, hairStyle: 'bun', bag: 'shoulder', hasCap: false, hasBackpack: false, shortSleeves: true, shorts: false, scale: 0.94 },
    { skin: 0x71422a, shirt: 0x9333ea, collar: 0x7e22ce, pants: 0x1e293b, shoes: 0xe2e8f0, hair: 0x09090b, hairStyle: 'curly', bag: 'none', hasCap: false, hasBackpack: false, shortSleeves: true, shorts: false, scale: 1.06 },
    { skin: 0xe5b18c, shirt: 0x0d9488, collar: 0x0f766e, pants: 0x57534e, shoes: 0x451a03, hair: 0x78350f, hairStyle: 'ponytail', bag: 'backpack', hasCap: false, hasBackpack: true, shortSleeves: true, shorts: true, scale: 0.93 },
    { skin: 0xb8764c, shirt: 0xf97316, collar: 0xea580c, pants: 0x3f3f46, shoes: 0x18181b, hair: 0x1c1917, hairStyle: 'short', bag: 'shoulder', hasCap: false, hasBackpack: false, shortSleeves: true, shorts: true, scale: 1.02 },
    { skin: 0x9c603e, shirt: 0x4f46e5, collar: 0x4338ca, pants: 0x64748b, shoes: 0xd97706, hair: 0x27272a, hairStyle: 'bun', bag: 'backpack', hasCap: false, hasBackpack: true, shortSleeves: false, shorts: false, scale: 0.96 },
  ];

  const cfg = variants[variantIndex % variants.length];
  proceduralGroup.scale.setScalar(cfg.scale);

  const skinMat = new THREE.MeshStandardMaterial({ color: cfg.skin, roughness: 0.65 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: cfg.shirt, roughness: 0.72 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: cfg.pants, roughness: 0.75 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: cfg.shoes, roughness: 0.6 });
  const hairMat = new THREE.MeshStandardMaterial({ color: cfg.hair, roughness: 0.85 });
  const capMat = new THREE.MeshStandardMaterial({ color: variantIndex % 2 === 0 ? 0x1e293b : 0x7c2d12, roughness: 0.6 });
  const darkDetailMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.8 });
  const bagColors = [0x92400e, 0x334155, 0x065f46, 0x7f1d1d];
  const bagMat = new THREE.MeshStandardMaterial({ color: bagColors[variantIndex % bagColors.length], roughness: 0.76 });

  // Torso Group centered at hip pivot (y = 0.82)
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.82, 0);
  proceduralGroup.add(torsoGroup);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.23), shirtMat);
  torso.position.y = 0.28;
  torso.castShadow = true;
  torsoGroup.add(torso);

  if (cfg.collar !== cfg.shirt) {
    const collar = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.05, 0.24),
      new THREE.MeshStandardMaterial({ color: cfg.collar, roughness: 0.65 }),
    );
    collar.position.set(0, 0.54, 0);
    torsoGroup.add(collar);
  }

  // Backpack or crossbody shoulder bag
  if (cfg.hasBackpack) {
    const bp = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.16), bagMat);
    bp.position.set(0, 0.32, -0.19);
    bp.castShadow = true;
    torsoGroup.add(bp);

    const bpPocket = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.2, 0.06),
      darkDetailMat,
    );
    bpPocket.position.set(0, 0.24, -0.29);
    torsoGroup.add(bpPocket);
  } else if (cfg.bag === 'shoulder') {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.52, 0.26), darkDetailMat);
    strap.position.set(0.02, 0.29, 0);
    strap.rotation.z = -0.58;
    torsoGroup.add(strap);
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.21, 0.24), bagMat);
    pouch.position.set(-0.22, 0.06, -0.02);
    torsoGroup.add(pouch);
  }

  // Head
  const head = new THREE.Group();
  head.position.set(0, 0.62, 0);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.1, 8), skinMat);
  neck.position.y = 0.04;
  head.add(neck);

  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.145, 12, 10), skinMat);
  headMesh.position.y = 0.16;
  headMesh.castShadow = true;
  head.add(headMesh);

  // Subtle ears, nose & eyes
  [-0.14, 0.14].forEach((ex) => {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 5), skinMat);
    ear.scale.set(0.6, 1.1, 0.8);
    ear.position.set(ex, 0.16, 0);
    head.add(ear);
  });
  const pedNose = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.036, 0.028), skinMat);
  pedNose.position.set(0, 0.155, 0.142);
  head.add(pedNose);

  const pedEyeMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.3 });
  [-0.044, 0.044].forEach((ex) => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.015, 6, 5), pedEyeMat);
    eye.position.set(ex, 0.175, 0.132);
    head.add(eye);
  });
  const pedShoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.42, 8), shirtMat);
  pedShoulder.rotation.z = Math.PI / 2;
  pedShoulder.position.set(0, 0.51, 0);
  torsoGroup.add(pedShoulder);

  if (cfg.hasCap) {
    const capDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.155, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
      capMat,
    );
    capDome.position.set(0, 0.19, 0);
    head.add(capDome);

    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 0.12), capMat);
    brim.position.set(0, 0.17, 0.17);
    head.add(brim);
  } else if (cfg.hairStyle === 'curly') {
    const curly = new THREE.Mesh(
      new THREE.SphereGeometry(0.168, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
      hairMat,
    );
    curly.position.set(0, 0.185, -0.01);
    head.add(curly);
  } else {
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.152, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
      hairMat,
    );
    hair.position.set(0, 0.18, -0.01);
    head.add(hair);
    if (cfg.hairStyle === 'bun') {
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.068, 8, 8), hairMat);
      bun.position.set(0, 0.23, -0.145);
      head.add(bun);
    } else if (cfg.hairStyle === 'ponytail') {
      const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.024, 0.19, 8), hairMat);
      tail.position.set(0, 0.13, -0.165);
      tail.rotation.x = 0.28;
      head.add(tail);
    }
  }
  torsoGroup.add(head);

  // Arms
  const makePedArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.275, 0.5, 0);

    const upperMat = cfg.shortSleeves ? shirtMat : skinMat;
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.046, 0.24, 8), upperMat);
    upper.position.y = -0.12;
    upper.castShadow = true;
    arm.add(upper);

    const forearm = new THREE.Group();
    forearm.position.set(0, -0.24, 0);
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.038, 0.23, 8), skinMat);
    lower.position.y = -0.115;
    lower.castShadow = true;
    forearm.add(lower);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.042, 6, 6), skinMat);
    hand.position.y = -0.24;
    forearm.add(hand);

    arm.add(forearm);
    torsoGroup.add(arm);
    return { arm, forearm };
  };

  // Legs
  const makePedLeg = (side: -1 | 1) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.11, 0.82, 0);

    const thighMat = pantsMat;
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.076, 0.064, 0.38, 8), thighMat);
    thigh.position.y = -0.19;
    thigh.castShadow = true;
    leg.add(thigh);

    const shin = new THREE.Group();
    shin.position.set(0, -0.38, 0);

    const shinMat = cfg.shorts ? skinMat : pantsMat;
    const calf = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.36, 8), shinMat);
    calf.position.y = -0.18;
    calf.castShadow = true;
    shin.add(calf);

    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.2), shoeMat);
    shoe.position.set(0, -0.37, 0.03);
    shin.add(shoe);

    leg.add(shin);
    proceduralGroup.add(leg);
    return { leg, shin };
  };

  const la = makePedArm(-1);
  const ra = makePedArm(1);
  const ll = makePedLeg(-1);
  const rl = makePedLeg(1);

  return {
    root,
    proceduralGroup,
    externalSlot,
    torsoGroup,
    head,
    leftArm: la.arm,
    leftForearm: la.forearm,
    rightArm: ra.arm,
    rightForearm: ra.forearm,
    leftLeg: ll.leg,
    leftShin: ll.shin,
    rightLeg: rl.leg,
    rightShin: rl.shin,
  };
}

export interface VehicleInstance {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  proceduralBodyGroup: THREE.Group;
  externalSlot?: THREE.Group;
  frontForkGroup?: THREE.Group;
  forkInner?: THREE.Group;
  frontFender?: THREE.Mesh;
  frontBumper?: THREE.Mesh;
  leftMirror?: THREE.Object3D;
  rightMirror?: THREE.Object3D;
  steeringWheelMesh?: THREE.Object3D;
  turnSignalLeftMat?: THREE.MeshStandardMaterial;
  turnSignalRightMat?: THREE.MeshStandardMaterial;
  bodyPaintMat: THREE.MeshStandardMaterial;
  bodyMeshes: THREE.Mesh[];
  wheels: THREE.Group[];
  frontSteerWheels: THREE.Group[];
  headlightMeshes: THREE.Mesh[];
  taillightMeshes: THREE.Mesh[];
  headlightBeam: THREE.SpotLight;
  headlightConeMat?: THREE.ShaderMaterial;
  headlightConeMesh?: THREE.Mesh;
  cylinderMeshes: THREE.Group[];
  riderSeatAnchor: THREE.Vector3;
  glbActive?: boolean;
  glbWheels?: THREE.Object3D[];
  glbFrontWheels?: THREE.Object3D[];
  glbDoorsL?: THREE.Object3D[];
  glbDoorsR?: THREE.Object3D[];
  glbHeadlightMat?: THREE.MeshStandardMaterial | null;
  glbTaillightMat?: THREE.MeshStandardMaterial | null;
}

export function createVehicleMesh(
  typeId: VehicleTypeId,
  colorHex: number,
  _cargoLevel: number,
  textures: ProceduralTextureSet,
): VehicleInstance {
  const spec = VEHICLE_SPECS[typeId];
  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  root.add(chassisGroup);
  const proceduralBodyGroup = new THREE.Group();
  proceduralBodyGroup.name = `ProceduralVehicleBody_${typeId}`;
  chassisGroup.add(proceduralBodyGroup);
  const externalSlot = new THREE.Group();
  externalSlot.name = `ExternalVehicleSlot_${typeId}`;
  externalSlot.visible = false;
  chassisGroup.add(externalSlot);
  let steeringWheelMesh: THREE.Object3D | undefined;
  let turnSignalLeftMat: THREE.MeshStandardMaterial | undefined;
  let turnSignalRightMat: THREE.MeshStandardMaterial | undefined;

  const bodyPaintMat = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    roughness: 0.18,
    metalness: 0.72,
    clearcoat: 1.0,
    clearcoatRoughness: 0.07,
    envMapIntensity: 1.8,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x18181b,
    roughness: 0.38,
    metalness: 0.78,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.22,
    metalness: 0.88,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.08,
    metalness: 0.98,
    envMapIntensity: 2.2,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x121417,
    roughness: 0.86,
    metalness: 0.04,
  });
  const seatLeatherMat = new THREE.MeshStandardMaterial({
    color: 0x171717,
    roughness: 0.72,
    metalness: 0.12,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    roughness: 0.06,
    metalness: 0.52,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
    envMapIntensity: 2.3,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfef9c3,
    emissive: 0xfef08a,
    emissiveIntensity: 0.75,
    roughness: 0.15,
  });
  const amberBlinkerMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0xea580c,
    emissiveIntensity: 0.4,
    roughness: 0.2,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 0.55,
    roughness: 0.22,
  });
  const plateMat = new THREE.MeshStandardMaterial({
    map: textures.licensePlateMap,
    roughness: 0.35,
    metalness: 0.15,
  });

  const wheels: THREE.Group[] = [];
  const frontSteerWheels: THREE.Group[] = [];
  const headlightMeshes: THREE.Mesh[] = [];
  const taillightMeshes: THREE.Mesh[] = [];
  const bodyMeshes: THREE.Mesh[] = [];
  const cylinderSlots: { pos: THREE.Vector3; rot: THREE.Euler; scale: number }[] = [];
  const riderSeatAnchor = new THREE.Vector3(0, 0.85, 0);
  let frontForkGroup: THREE.Group | undefined;
  let forkInner: THREE.Group | undefined;
  let frontFender: THREE.Mesh | undefined;
  let frontBumper: THREE.Mesh | undefined;
  let leftMirror: THREE.Object3D | undefined;
  let rightMirror: THREE.Object3D | undefined;

  // Spoked Wire Motorcycle Wheel (matches CG 125 / Titan 160 in Images 1 & 2!)
  const makeSpokedMotoWheel = (radius: number, width: number, hasDiscBrake: boolean) => {
    const wg = new THREE.Group();
    const tubeR = width * 0.42;
    const tireGeo = new THREE.TorusGeometry(radius - tubeR, tubeR, 12, 24);
    tireGeo.rotateY(Math.PI / 2);
    const tire = new THREE.Mesh(tireGeo, rubberMat);
    tire.castShadow = true;
    wg.add(tire);

    const rimR = radius - tubeR * 1.9;
    const rimGeo = new THREE.TorusGeometry(rimR, 0.015, 8, 24);
    rimGeo.rotateY(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, chromeMat);
    wg.add(rim);

    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, width * 0.85, 12),
      alloyMat,
    );
    hub.rotation.z = Math.PI / 2;
    wg.add(hub);

    // 16 radial chrome wire spokes for realistic motorcycle wheels
    const spokeLen = rimR * 1.94;
    const spokeGeo = new THREE.CylinderGeometry(0.0036, 0.0036, spokeLen, 5);
    for (let i = 0; i < 8; i++) {
      const sp = new THREE.Mesh(spokeGeo, chromeMat);
      sp.rotation.x = (i / 8) * Math.PI;
      sp.position.x = i % 2 === 0 ? 0.014 : -0.014;
      wg.add(sp);
    }

    if (hasDiscBrake) {
      // Drilled ventilated brake rotor
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(rimR * 0.62, rimR * 0.62, 0.009, 18),
        chromeMat,
      );
      disc.rotation.z = Math.PI / 2;
      disc.position.x = 0.042;
      wg.add(disc);

      // Gold anodized front brake caliper (Pinça de freio esportiva)
      const caliperMat = new THREE.MeshStandardMaterial({
        color: 0xd97706,
        roughness: 0.35,
        metalness: 0.75,
      });
      const caliper = new THREE.Mesh(
        new THREE.BoxGeometry(0.028, 0.065, 0.055),
        caliperMat,
      );
      caliper.position.set(0.042, rimR * 0.45, 0.05);
      wg.add(caliper);
    }

    return wg;
  };

  // 5-Spoke Car / Truck Wheel
  const makeCarWheel = (radius: number, width: number) => {
    const wg = new THREE.Group();
    const tire = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, width, 20),
      rubberMat,
    );
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    wg.add(tire);

    const rimBarrel = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.65, radius * 0.65, width + 0.012, 16),
      darkMetalMat,
    );
    rimBarrel.rotation.z = Math.PI / 2;
    wg.add(rimBarrel);

    const spokeGeo = new THREE.BoxGeometry(width + 0.022, radius * 1.18, radius * 0.14);
    for (let i = 0; i < 5; i++) {
      const spoke = new THREE.Mesh(spokeGeo, alloyMat);
      spoke.rotation.x = (i * Math.PI) / 5;
      wg.add(spoke);
    }

    const hubCap = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.22, radius * 0.22, width + 0.032, 12),
      chromeMat,
    );
    hubCap.rotation.z = Math.PI / 2;
    wg.add(hubCap);

    return wg;
  };

  if (spec.isMoto) {
    // High-Detail Honda CG 125 / Titan 160 Brazilian Delivery Motorcycle
    const r = spec.wheelRadius;

    // 1. Steerable Front Fork Assembly (pivots at steering head)
    frontForkGroup = new THREE.Group();
    frontForkGroup.position.set(0, 0.46 + r, 0.52);
    proceduralBodyGroup.add(frontForkGroup);

    const motoForkInner = new THREE.Group();
    motoForkInner.rotation.x = -0.25; // authentic 14.5-deg caster rake
    frontForkGroup.add(motoForkInner);
    forkInner = motoForkInner;

    // Dual chrome stanchions + silver lower sliders + triple trees
    [-0.085, 0.085].forEach((fx) => {
      const stanchion = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.52, 10), chromeMat);
      stanchion.position.set(fx, -0.06, 0);
      motoForkInner.add(stanchion);

      const slider = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.024, 0.34, 10), alloyMat);
      slider.position.set(fx, -0.34, 0);
      motoForkInner.add(slider);
    });

    const upperClamp = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.07), darkMetalMat);
    upperClamp.position.set(0, 0.16, 0);
    motoForkInner.add(upperClamp);

    const lowerClamp = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.035, 0.07), darkMetalMat);
    lowerClamp.position.set(0, -0.04, 0);
    motoForkInner.add(lowerClamp);

    // Front Wheel mounted at bottom of fork
    const frontWheel = makeSpokedMotoWheel(r, 0.115, true);
    frontWheel.position.set(0, -0.475, 0.02);
    motoForkInner.add(frontWheel);
    wheels.push(frontWheel);

    // Front Mudguard (Paralama dianteiro) hugging front wheel
    const frontFenderGeo = new THREE.CylinderGeometry(r + 0.035, r + 0.035, 0.14, 14, 1, true, -0.75, 1.5);
    frontFenderGeo.rotateZ(Math.PI / 2);
    frontFender = new THREE.Mesh(frontFenderGeo, bodyPaintMat);
    frontFender.position.set(0, -0.465, 0.02);
    frontFender.userData = { baseY: -0.465, baseZ: 0.02 };
    motoForkInner.add(frontFender);
    bodyMeshes.push(frontFender);

    // Round Chrome-Ringed Halogen Headlight + Amber Turn Signals + Twin Gauges + Mirrors
    const hlBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.08, 0.11, 16), chromeMat);
    hlBezel.rotation.x = Math.PI / 2;
    hlBezel.position.set(0, 0.11, 0.09);
    motoForkInner.add(hlBezel);

    const hlLens = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.02, 16), headlightMat);
    hlLens.rotation.x = Math.PI / 2;
    hlLens.position.set(0, 0.11, 0.142);
    motoForkInner.add(hlLens);
    headlightMeshes.push(hlLens);

    [-0.145, 0.145].forEach((bx) => {
      const blinker = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), amberBlinkerMat);
      blinker.position.set(bx, 0.12, 0.06);
      motoForkInner.add(blinker);
    });

    // Twin-pod analog/digital speedometer cluster
    [-0.042, 0.042].forEach((gx) => {
      const gauge = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.035, 0.045, 12), darkMetalMat);
      gauge.rotation.x = 0.55;
      gauge.position.set(gx, 0.23, 0.03);
      motoForkInner.add(gauge);
    });

    // Swept Handlebars + Grips + Brake Levers + Rearview Mirrors
    const barCenter = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.64, 10), chromeMat);
    barCenter.rotation.z = Math.PI / 2;
    barCenter.position.set(0, 0.24, -0.02);
    motoForkInner.add(barCenter);

    [-0.27, 0.27].forEach((gx) => {
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.13, 10), rubberMat);
      grip.rotation.z = Math.PI / 2;
      grip.position.set(gx, 0.24, -0.025);
      motoForkInner.add(grip);

      // Mirror stalk & housing
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.16, 6), darkMetalMat);
      stalk.position.set(gx * 0.86, 0.32, -0.01);
      stalk.rotation.z = gx > 0 ? -0.22 : 0.22;
      motoForkInner.add(stalk);

      const mirrorHead = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.065, 0.028), darkMetalMat);
      mirrorHead.position.set(gx * 0.96, 0.4, -0.02);
      mirrorHead.userData = { baseRotZ: gx > 0 ? -0.22 : 0.22 };
      motoForkInner.add(mirrorHead);
      if (gx < 0) leftMirror = mirrorHead;
      else rightMirror = mirrorHead;
    });

    // 2. Rear Wheel, Swingarm & Twin Coil-Over Shocks
    const rearWheel = makeSpokedMotoWheel(r, 0.135, false);
    rearWheel.position.set(0, r, -0.66);
    proceduralBodyGroup.add(rearWheel);
    wheels.push(rearWheel);

    [-0.125, 0.125].forEach((sx) => {
      const swingarm = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.055, 0.56), alloyMat);
      swingarm.position.set(sx, r + 0.02, -0.38);
      proceduralBodyGroup.add(swingarm);

      // Hydraulic damper body
      const shock = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.34, 10), darkMetalMat);
      shock.position.set(sx * 1.12, r + 0.22, -0.54);
      shock.rotation.x = 0.34;
      proceduralBodyGroup.add(shock);

      // Chrome coil spring wrapped around shock absorber
      const spring = new THREE.Mesh(
        new THREE.CylinderGeometry(0.038, 0.038, 0.22, 12, 1, true),
        chromeMat,
      );
      spring.position.set(sx * 1.12, r + 0.23, -0.54);
      spring.rotation.x = 0.34;
      proceduralBodyGroup.add(spring);
    });

    // Enclosed black steel chain guard (Capa de corrente)
    const chainGuard = new THREE.Mesh(
      new THREE.BoxGeometry(0.022, 0.065, 0.46),
      darkMetalMat,
    );
    chainGuard.position.set(-0.135, r + 0.03, -0.42);
    proceduralBodyGroup.add(chainGuard);

    // 3. Detailed Air-Cooled Single-Cylinder Engine + Cooling Fins + Swept Chrome Exhaust
    const crankcase = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.14, 0.24, 14), alloyMat);
    crankcase.rotation.z = Math.PI / 2;
    crankcase.position.set(0, 0.36, 0.02);
    crankcase.castShadow = true;
    proceduralBodyGroup.add(crankcase);

    const cylBlock = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.08, 0.22, 12), alloyMat);
    cylBlock.position.set(0, 0.54, 0.1);
    cylBlock.rotation.x = 0.22;
    proceduralBodyGroup.add(cylBlock);

    // 4 Stacked Cylinder Cooling Fins
    for (let f = 0; f < 4; f++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.012, 0.21), chromeMat);
      fin.position.set(0, 0.47 + f * 0.042, 0.085 + f * 0.008);
      fin.rotation.x = 0.22;
      proceduralBodyGroup.add(fin);
    }

    // Rider Footpegs (Pedaleiras)
    const footpegBar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.54, 8), darkMetalMat);
    footpegBar.rotation.z = Math.PI / 2;
    footpegBar.position.set(0, 0.32, -0.06);
    proceduralBodyGroup.add(footpegBar);

    // Brazilian Engine Crash Guard ("Mata-Cachorro" com pedaleira avançada - Matches Screenshot!)
    const crashBarMat = darkMetalMat;
    const crashCenterMount = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.44, 8), crashBarMat);
    crashCenterMount.position.set(0, 0.42, 0.24);
    crashCenterMount.rotation.x = -0.24;
    proceduralBodyGroup.add(crashCenterMount);

    [-0.25, 0.25].forEach((cx) => {
      const loop = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.013, 8, 14, Math.PI * 0.95), crashBarMat);
      loop.position.set(cx, 0.40, 0.20);
      loop.rotation.y = cx > 0 ? 0.32 : -0.32;
      loop.rotation.z = cx > 0 ? -0.22 : 0.22;
      proceduralBodyGroup.add(loop);

      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.30, 6), crashBarMat);
      strut.position.set(cx * 0.72, 0.34, 0.10);
      strut.rotation.x = 0.56;
      strut.rotation.z = cx > 0 ? -0.32 : 0.32;
      proceduralBodyGroup.add(strut);
    });

    // Swept Chrome Exhaust Header & Muffler (Escapamento on right side)
    const exhaustCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.08, 0.52, 0.22),
      new THREE.Vector3(0.16, 0.30, 0.16),
      new THREE.Vector3(0.18, 0.27, -0.14),
      new THREE.Vector3(0.19, 0.37, -0.68),
    ]);
    const headerGeo = new THREE.TubeGeometry(exhaustCurve, 16, 0.024, 8, false);
    const headerMesh = new THREE.Mesh(headerGeo, chromeMat);
    proceduralBodyGroup.add(headerMesh);

    const muffler = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.042, 0.54, 12), chromeMat);
    muffler.rotation.x = Math.PI / 2 - 0.15;
    muffler.position.set(0.195, 0.38, -0.56);
    muffler.castShadow = true;
    proceduralBodyGroup.add(muffler);

    // Chrome anti-burn heat shield with perforated styling (Protetor de escape cromado)
    const heatShield = new THREE.Mesh(
      new THREE.CylinderGeometry(0.054, 0.046, 0.36, 12, 1, true, -1.2, 2.4),
      chromeMat,
    );
    heatShield.rotation.x = Math.PI / 2 - 0.15;
    heatShield.position.set(0.198, 0.39, -0.52);
    proceduralBodyGroup.add(heatShield);

    // 4. Sculpted Teardrop Fuel Tank (ExtrudeGeometry) + Side Covers + Stepped Seat
    const tankGeo = createProfileExtrudeGeometry(
      [
        [-0.14, 0.74],
        [0.14, 0.77],
        [0.34, 0.84],
        [0.36, 0.94],
        [0.18, 1.01],
        [-0.04, 0.97],
        [-0.16, 0.85],
      ],
      0.32,
      0.045,
      0.045,
      3,
    );
    const tank = new THREE.Mesh(tankGeo, bodyPaintMat);
    tank.castShadow = true;
    proceduralBodyGroup.add(tank);
    bodyMeshes.push(tank);

    // Iconic White Honda Wing Tank Decals on Left & Right Sides (Matches reference photo!)
    const tankWingMat = new THREE.MeshStandardMaterial({
      map: textures.tankWingDecalMap,
      roughness: 0.16,
      metalness: 0.32,
    });
    [-0.174, 0.174].forEach((tx) => {
      const wingPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.20, 0.10), tankWingMat);
      wingPlate.position.set(tx, 0.88, 0.14);
      wingPlate.rotation.y = tx > 0 ? Math.PI / 2 - 0.16 : -Math.PI / 2 + 0.16;
      if (tx < 0) wingPlate.rotation.y += Math.PI; // flip so wing points forward on both sides
      proceduralBodyGroup.add(wingPlate);
    });

    // Optional Aerodynamic Shrouds for Titan 160 Pro variant
    if (typeId === 'moto_carga') {
      [-0.175, 0.175].forEach((ax) => {
        const shroudGeo = createProfileExtrudeGeometry(
          [
            [-0.06, 0.73],
            [0.26, 0.76],
            [0.36, 0.90],
            [0.18, 0.96],
            [-0.04, 0.88],
          ],
          0.032,
          0.012,
          0.012,
          2,
        );
        const shroud = new THREE.Mesh(shroudGeo, bodyPaintMat);
        shroud.position.set(ax, 0, 0.04);
        shroud.rotation.y = ax > 0 ? -0.12 : 0.12;
        proceduralBodyGroup.add(shroud);
        bodyMeshes.push(shroud);

        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.07, 0.15), darkMetalMat);
        vent.position.set(ax > 0 ? ax + 0.018 : ax - 0.018, 0.82, 0.18);
        proceduralBodyGroup.add(vent);
      });
    }

    // Chrome Fuel Filler Cap & Side Battery Cover Decal Plates
    const fuelCap = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.038, 0.018, 12), chromeMat);
    fuelCap.position.set(0, 1.01, 0.16);
    proceduralBodyGroup.add(fuelCap);

    const decalMat = new THREE.MeshStandardMaterial({
      map: textures.motoDecalMap,
      roughness: 0.3,
      metalness: 0.4,
    });
    [-0.162, 0.162].forEach((dx) => {
      const sidePanel = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.18, 0.32), decalMat);
      sidePanel.position.set(dx, 0.64, -0.14);
      proceduralBodyGroup.add(sidePanel);
    });

    // Sculpted Two-Up Contoured Seat (Banco)
    const seatGeo = createProfileExtrudeGeometry(
      [
        [-0.54, 0.74],
        [-0.08, 0.73],
        [-0.06, 0.82],
        [-0.26, 0.82],
        [-0.36, 0.87],
        [-0.56, 0.86],
      ],
      0.27,
      0.03,
      0.03,
      2,
    );
    const seat = new THREE.Mesh(seatGeo, seatLeatherMat);
    seat.castShadow = true;
    proceduralBodyGroup.add(seat);

    // Rear Mudguard, Red Taillight & Mercosul License Plate
    const rearFender = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.42), darkMetalMat);
    rearFender.position.set(0, 0.70, -0.76);
    rearFender.rotation.x = 0.28;
    proceduralBodyGroup.add(rearFender);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.065, 0.055), taillightMat);
    tl.position.set(0, 0.76, -0.92);
    proceduralBodyGroup.add(tl);
    taillightMeshes.push(tl);

    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.11, 0.015), plateMat);
    plate.position.set(0, 0.62, -0.94);
    plate.rotation.x = 0.25;
    proceduralBodyGroup.add(plate);

    // Heavy-Duty Brazilian Gas Delivery Rack ("Suporte de Gás Tubular Reforçado" - Matches Screenshot!)
    const rackMat = darkMetalMat;

    // 1. Central Bed Platform behind seat
    const rackBed = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.035, 0.54), rackMat);
    rackBed.position.set(0, 0.77, -0.72);
    proceduralBodyGroup.add(rackBed);

    // Tubular side rails for the horizontal top cylinder cradle
    [-0.19, 0.19].forEach((rx) => {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.54, 8), rackMat);
      rail.rotation.x = Math.PI / 2;
      rail.position.set(rx, 0.81, -0.72);
      proceduralBodyGroup.add(rail);
    });

    // Rear safety stop arch
    const rearStop = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.012, 8, 14, Math.PI), rackMat);
    rearStop.position.set(0, 0.84, -0.96);
    proceduralBodyGroup.add(rearStop);

    // Ratchet safety tie-down straps across top bed holding horizontal cylinder
    const strapMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.65, metalness: 0.1 });
    [-0.60, -0.82].forEach((sz) => {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.018, 0.04), strapMat);
      strap.position.set(0, 0.82, sz);
      proceduralBodyGroup.add(strap);
    });

    // 2. Heavy-Duty Side Basket Holders for Vertical P13 Cylinders (Left & Right)
    // Matches the left-side vertical cylinder in the user's reference photo!
    [-0.38, 0.38].forEach((bx) => {
      // Upper retention hoop ring holding cylinder body
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.013, 8, 16), rackMat);
      hoop.position.set(bx, 0.68, -0.68);
      hoop.rotation.x = Math.PI / 2;
      proceduralBodyGroup.add(hoop);

      // Lower base shelf ring & solid foot support plate
      const baseRing = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.012, 8, 16), rackMat);
      baseRing.position.set(bx, 0.44, -0.68);
      baseRing.rotation.x = Math.PI / 2;
      proceduralBodyGroup.add(baseRing);

      const basePlate = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.018, 12), rackMat);
      basePlate.position.set(bx, 0.44, -0.68);
      proceduralBodyGroup.add(basePlate);

      // Steel truss struts connecting side basket to main frame
      [-0.16, 0.16].forEach((bz) => {
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.30, 6), rackMat);
        strut.position.set(bx * 0.72, 0.58, -0.68 + bz);
        strut.rotation.z = bx > 0 ? -0.38 : 0.38;
        proceduralBodyGroup.add(strut);
      });
    });

    // P13 Blue Cylinder Slots (Configured to match user's screenshot exactly!)
    // Slot 0: Left side basket vertical cylinder (standing upright in left holder)
    // Slot 1: Top rack horizontal cylinder (lying lengthwise along top bed, valve facing forward)
    // Slot 2: Right side basket vertical cylinder (standing upright in right holder)
    // Slot 3: Upper tier horizontal cylinder (for higher cargo capacity upgrades)
    cylinderSlots.push(
      { pos: new THREE.Vector3(-0.38, 0.45, -0.68), rot: new THREE.Euler(0, 0, 0), scale: 0.90 },
      { pos: new THREE.Vector3(0, 0.95, -0.88), rot: new THREE.Euler(Math.PI / 2, 0, 0), scale: 0.90 },
      { pos: new THREE.Vector3(0.38, 0.45, -0.68), rot: new THREE.Euler(0, 0, 0), scale: 0.90 },
      { pos: new THREE.Vector3(0, 1.34, -0.88), rot: new THREE.Euler(Math.PI / 2, 0, 0), scale: 0.88 },
    );

    if (typeId === 'moto_carga') {
      cylinderSlots.push(
        { pos: new THREE.Vector3(-0.38, 0.96, -0.68), rot: new THREE.Euler(0, 0, 0), scale: 0.84 },
        { pos: new THREE.Vector3(0.38, 0.96, -0.68), rot: new THREE.Euler(0, 0, 0), scale: 0.84 },
      );
    }

    riderSeatAnchor.set(0, 0.80, -0.15);
  } else {
    // 4-Wheeled Vehicles: Fiorino, Kombi, Caminhão Pequeno, Caminhão Distribuidor
    const r = spec.wheelRadius;
    const halfW = spec.width * 0.45;
    const zFront = spec.length * 0.32;
    const zRear = -spec.length * 0.32;

    const wheelCoords = [
      { x: -halfW, z: zFront, steer: true },
      { x: halfW, z: zFront, steer: true },
      { x: -halfW, z: zRear, steer: false },
      { x: halfW, z: zRear, steer: false },
    ];
    if (typeId === 'caminhao_dist') {
      wheelCoords.push(
        { x: -halfW, z: zRear + 0.95, steer: false },
        { x: halfW, z: zRear + 0.95, steer: false },
      );
    }

    wheelCoords.forEach((wc) => {
      const w = makeCarWheel(r, 0.24);
      w.position.set(wc.x, r, wc.z);
      root.add(w);
      wheels.push(w);
      if (wc.steer) frontSteerWheels.push(w);
    });

    // Dark chassis underbody & front/rear bumpers
    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width * 0.92, 0.22, spec.length * 0.94),
      darkMetalMat,
    );
    chassis.position.set(0, r + 0.06, 0);
    chassis.castShadow = true;
    proceduralBodyGroup.add(chassis);

    const bumperGeo = new THREE.BoxGeometry(spec.width * 1.02, 0.2, 0.16);
    frontBumper = new THREE.Mesh(bumperGeo, darkMetalMat);
    frontBumper.position.set(0, r + 0.12, spec.length * 0.49);
    frontBumper.userData = { baseY: r + 0.12, baseZ: spec.length * 0.49 };
    proceduralBodyGroup.add(frontBumper);

    const rearBumper = new THREE.Mesh(bumperGeo, darkMetalMat);
    rearBumper.position.set(0, r + 0.12, -spec.length * 0.49);
    proceduralBodyGroup.add(rearBumper);

    if (typeId === 'picape_util' || typeId === 'pickup_riacho') {
      // Bespoke original utility pickup ("Picape Sol 1.8 Carga"): sculpted hood/cab,
      // transparent glass showing interior cabin (seats, dashboard, glowing gauges, steering wheel),
      // open steel cargo bed holding 10 P13 cylinders, and blinking turn signals.
      const hl = spec.length * 0.49;
      const baseH = r + 0.14;
      const beltY = baseH + 0.62;
      const roofY = baseH + spec.height * 0.85;

      // Sculpted lower pickup body (hood + doors + rear quarter panels)
      const lowerBodyGeo = createProfileExtrudeGeometry(
        [
          [-hl, baseH],
          [hl, baseH],
          [hl, beltY - 0.08],
          [hl * 0.88, beltY],
          [-hl * 0.98, beltY],
        ],
        spec.width,
        0.045,
        0.045,
      );
      const lowerBody = new THREE.Mesh(lowerBodyGeo, bodyPaintMat);
      lowerBody.castShadow = true;
      lowerBody.receiveShadow = true;
      proceduralBodyGroup.add(lowerBody);
      bodyMeshes.push(lowerBody);

      // Cab roof & A/B/C pillars so the cabin interior is clearly visible through transparent glass
      const cabRoof = new THREE.Mesh(
        new THREE.BoxGeometry(spec.width * 0.9, 0.09, 1.38),
        bodyPaintMat,
      );
      cabRoof.position.set(0, roofY, 0.24);
      cabRoof.castShadow = true;
      proceduralBodyGroup.add(cabRoof);
      bodyMeshes.push(cabRoof);

      const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.4 });
      // Front A-pillars
      [-spec.width * 0.42, spec.width * 0.42].forEach((px) => {
        const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.66, 0.09), pillarMat);
        aPillar.position.set(px, beltY + 0.29, 0.98);
        aPillar.rotation.x = -0.36;
        proceduralBodyGroup.add(aPillar);

        const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.6, 0.14), pillarMat);
        bPillar.position.set(px, beltY + 0.29, -0.34);
        proceduralBodyGroup.add(bPillar);
      });

      // Transparent cab glass (front windshield, side windows, rear window) with depthWrite: false
      const clearCabGlassMat = new THREE.MeshPhysicalMaterial({
        color: 0x93c5fd,
        transparent: true,
        opacity: 0.34,
        roughness: 0.06,
        metalness: 0.25,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const frontGlass = new THREE.Mesh(
        new THREE.PlaneGeometry(spec.width * 0.82, 0.62),
        clearCabGlassMat,
      );
      frontGlass.position.set(0, beltY + 0.29, 1.01);
      frontGlass.rotation.x = -0.36;
      frontGlass.renderOrder = 4;
      proceduralBodyGroup.add(frontGlass);

      const rearGlass = new THREE.Mesh(
        new THREE.PlaneGeometry(spec.width * 0.82, 0.54),
        clearCabGlassMat,
      );
      rearGlass.position.set(0, beltY + 0.29, -0.39);
      rearGlass.renderOrder = 4;
      proceduralBodyGroup.add(rearGlass);

      [-spec.width * 0.455, spec.width * 0.455].forEach((gx) => {
        const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 0.5), clearCabGlassMat);
        sideGlass.position.set(gx, beltY + 0.28, 0.28);
        sideGlass.rotation.y = Math.PI / 2;
        sideGlass.renderOrder = 4;
        proceduralBodyGroup.add(sideGlass);
      });

      // Visible interior cabin: dashboard, emissive gauges, 2 sculpted seats, rotating steering wheel
      const interiorDarkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85, metalness: 0.08 });
      const seatFabricMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.9, metalness: 0.04 });
      const cabinFloor = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.82, 0.08, 1.38), interiorDarkMat);
      cabinFloor.position.set(0, baseH + 0.14, 0.28);
      proceduralBodyGroup.add(cabinFloor);

      const dash = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.82, 0.28, 0.36), interiorDarkMat);
      dash.position.set(0, beltY - 0.04, 0.86);
      proceduralBodyGroup.add(dash);

      const gaugeCluster = new THREE.Mesh(
        new THREE.PlaneGeometry(0.28, 0.09),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x38bdf8, emissiveIntensity: 0.85, roughness: 0.3 }),
      );
      gaugeCluster.position.set(-0.36, beltY + 0.03, 0.675);
      gaugeCluster.rotation.y = Math.PI;
      proceduralBodyGroup.add(gaugeCluster);

      [-0.36, 0.36].forEach((sx) => {
        const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.46), seatFabricMat);
        seatBase.position.set(sx, baseH + 0.34, 0.12);
        proceduralBodyGroup.add(seatBase);
        const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.11), seatFabricMat);
        seatBack.position.set(sx, baseH + 0.65, -0.08);
        seatBack.rotation.x = -0.16;
        proceduralBodyGroup.add(seatBack);
        const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.09), interiorDarkMat);
        headrest.position.set(sx, baseH + 0.99, -0.13);
        proceduralBodyGroup.add(headrest);
      });

      const steerGroup = new THREE.Group();
      steerGroup.position.set(-0.36, beltY + 0.07, 0.56);
      steerGroup.rotation.x = -0.45;
      const steerRim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.022, 8, 18), interiorDarkMat);
      steerGroup.add(steerRim);
      const steerSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.032, 0.024), pillarMat);
      steerGroup.add(steerSpoke);
      const steerCenter = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.035, 10), pillarMat);
      steerCenter.rotation.x = Math.PI / 2;
      steerGroup.add(steerCenter);
      proceduralBodyGroup.add(steerGroup);
      steeringWheelMesh = steerGroup;

      // Side rearview mirrors
      [-spec.width * 0.54, spec.width * 0.54].forEach((mx) => {
        const mir = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.08), darkMetalMat);
        mir.position.set(mx, beltY + 0.12, 0.78);
        mir.userData = { baseRotZ: 0 };
        proceduralBodyGroup.add(mir);
        if (mx < 0) leftMirror = mir;
        else rightMirror = mir;
      });

      // Open steel cargo bed + safety orange distributor cage ("CHAMA VERDE")
      const bedY = beltY - 0.12;
      const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.86, 0.08, 1.72), darkMetalMat);
      bedFloor.position.set(0, bedY, -1.26);
      bedFloor.receiveShadow = true;
      proceduralBodyGroup.add(bedFloor);

      const cageMat = new THREE.MeshStandardMaterial({ color: 0x059669, roughness: 0.36, metalness: 0.58 });
      [-spec.width * 0.44, spec.width * 0.44].forEach((rx) => {
        const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.52, 1.72), cageMat);
        sideRail.position.set(rx, bedY + 0.3, -1.26);
        proceduralBodyGroup.add(sideRail);
      });
      const backRail = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.88, 0.52, 0.055), cageMat);
      backRail.position.set(0, bedY + 0.3, -2.09);
      proceduralBodyGroup.add(backRail);

      // Brand banner on side doors
      const doorBand = new THREE.Mesh(
        new THREE.BoxGeometry(spec.width + 0.015, 0.14, 1.32),
        new THREE.MeshStandardMaterial({ color: 0x059669, roughness: 0.4, metalness: 0.25 }),
      );
      doorBand.position.set(0, baseH + 0.38, 0.16);
      proceduralBodyGroup.add(doorBand);

      // Turn signal blinker materials (left & right amber emissive)
      turnSignalLeftMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.05,
        roughness: 0.25,
      });
      turnSignalRightMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.05,
        roughness: 0.25,
      });
      const sigPositionsZ = [hl + 0.02, -hl - 0.02];
      sigPositionsZ.forEach((sz) => {
        const lSig = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.05), turnSignalLeftMat!);
        lSig.position.set(-spec.width * 0.43, r + 0.42, sz);
        proceduralBodyGroup.add(lSig);
        const rSig = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.05), turnSignalRightMat!);
        rSig.position.set(spec.width * 0.43, r + 0.42, sz);
        proceduralBodyGroup.add(rSig);
      });

      // P13 blue gas cylinder slots in the open pickup bed
      const maxBedCyls = spec.cargoCapacity;
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 3; col++) {
          if (cylinderSlots.length >= maxBedCyls) break;
          cylinderSlots.push({
            pos: new THREE.Vector3(
              (col - 1) * 0.42,
              bedY + 0.04,
              -0.66 - row * 0.41,
            ),
            rot: new THREE.Euler(0, 0, 0),
            scale: 0.84,
          });
        }
      }
      riderSeatAnchor.set(-0.36, baseH + 0.46, 0.18);
    } else if (typeId === 'fiorino' || typeId === 'kombi' || typeId === 'van_cafune') {
      const isKombi = typeId === 'kombi';
      const hl = spec.length * 0.48;
      const baseH = r + 0.15;
      const topY = baseH + spec.height * 0.88;

      if (isKombi) {
        // Iconic Two-Tone VW Kombi Silhouette (rounded nose, panoramic windshield, upper cream roof)
        const lowerGeo = createProfileExtrudeGeometry(
          [
            [-hl, baseH],
            [hl, baseH],
            [hl * 0.98, baseH + spec.height * 0.48],
            [-hl * 0.98, baseH + spec.height * 0.48],
          ],
          spec.width,
          0.04,
          0.04,
        );
        const lowerBody = new THREE.Mesh(lowerGeo, bodyPaintMat);
        lowerBody.castShadow = true;
        lowerBody.receiveShadow = true;
        proceduralBodyGroup.add(lowerBody);
        bodyMeshes.push(lowerBody);

        const creamMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.28, metalness: 0.2 });
        const upperGeo = createProfileExtrudeGeometry(
          [
            [-hl * 0.96, baseH + spec.height * 0.48],
            [hl * 0.96, baseH + spec.height * 0.48],
            [hl * 0.84, topY],
            [-hl * 0.90, topY],
          ],
          spec.width * 0.96,
          0.05,
          0.05,
        );
        const upperBody = new THREE.Mesh(upperGeo, creamMat);
        upperBody.castShadow = true;
        proceduralBodyGroup.add(upperBody);

        // Front VW V-trim & round emblem
        const vTrim = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.65, 0.08, 0.05), chromeMat);
        vTrim.position.set(0, baseH + spec.height * 0.45, hl + 0.01);
        proceduralBodyGroup.add(vTrim);
      } else {
        // Classic Brazilian Fiat Fiorino High-Cube Furgão (sloped hood + cab + tall rear box)
        const fiorinoGeo = createProfileExtrudeGeometry(
          [
            [-hl, baseH],
            [hl, baseH],
            [hl, baseH + spec.height * 0.34],
            [hl * 0.56, baseH + spec.height * 0.46],
            [hl * 0.24, topY * 0.92],
            [hl * 0.06, topY],
            [-hl * 0.98, topY],
          ],
          spec.width,
          0.045,
          0.045,
        );
        const bodyMesh = new THREE.Mesh(fiorinoGeo, bodyPaintMat);
        bodyMesh.castShadow = true;
        bodyMesh.receiveShadow = true;
        proceduralBodyGroup.add(bodyMesh);
        bodyMeshes.push(bodyMesh);
      }

      // Sloped Windshield & Side Cab Windows + Side Mirrors
      const windshield = new THREE.Mesh(
        new THREE.BoxGeometry(spec.width * 0.86, spec.height * 0.30, 0.06),
        glassMat,
      );
      windshield.position.set(
        0,
        baseH + spec.height * 0.65,
        isKombi ? hl * 0.91 : hl * 0.41,
      );
      windshield.rotation.x = isKombi ? -0.18 : -0.44;
      proceduralBodyGroup.add(windshield);

      const sideWin = new THREE.Mesh(
        new THREE.BoxGeometry(spec.width + 0.02, spec.height * 0.24, isKombi ? spec.length * 0.72 : spec.length * 0.26),
        glassMat,
      );
      sideWin.position.set(0, baseH + spec.height * 0.66, isKombi ? -0.1 : hl * 0.22);
      proceduralBodyGroup.add(sideWin);

      // Side Rearview Mirrors
      [-spec.width * 0.54, spec.width * 0.54].forEach((mx) => {
        const mir = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 0.08), darkMetalMat);
        mir.position.set(mx, baseH + spec.height * 0.56, isKombi ? hl * 0.78 : hl * 0.36);
        mir.userData = { baseRotZ: 0 };
        proceduralBodyGroup.add(mir);
        if (mx < 0) leftMirror = mir;
        else rightMirror = mir;
      });

      // Roof Rack for Visible Gas Cylinders
      const roofRack = new THREE.Mesh(
        new THREE.BoxGeometry(spec.width * 0.86, 0.06, spec.length * 0.62),
        darkMetalMat,
      );
      roofRack.position.set(0, topY + 0.02, -0.25);
      proceduralBodyGroup.add(roofRack);

      const cols = 3;
      const rows = Math.ceil((spec.cargoCapacity + 4) / cols);
      for (let i = 0; i < rows; i++) {
        for (let j = 0; j < cols; j++) {
          cylinderSlots.push({
            pos: new THREE.Vector3(
              (j - 1) * 0.44,
              topY + 0.05,
              -0.25 + (i - (rows - 1) * 0.5) * 0.44,
            ),
            rot: new THREE.Euler(0, 0, 0),
            scale: 0.84,
          });
        }
      }
      riderSeatAnchor.set(-0.38, r + 0.55, spec.length * 0.22);
    } else {
      // Trucks: Caminhão Pequeno VUC & Caminhão Distribuidor 1620
      const cabLen = spec.length * 0.32;
      const cabZ = spec.length * 0.5 - cabLen * 0.5 - 0.1;
      const cabH = spec.height * 0.76;
      const cabBaseY = r + 0.18;

      const cabProfile = createProfileExtrudeGeometry(
        [
          [-cabLen * 0.5, cabBaseY],
          [cabLen * 0.5, cabBaseY],
          [cabLen * 0.5, cabBaseY + cabH * 0.48],
          [cabLen * 0.34, cabBaseY + cabH],
          [-cabLen * 0.5, cabBaseY + cabH],
        ],
        spec.width * 0.96,
        0.045,
        0.045,
      );
      cabProfile.translate(0, 0, cabZ);
      const cab = new THREE.Mesh(cabProfile, bodyPaintMat);
      cab.castShadow = true;
      proceduralBodyGroup.add(cab);

      // Sloped Windshield, Sun Visor (Quebra-Sol) & Wide Truck Mirrors
      const windshield = new THREE.Mesh(
        new THREE.BoxGeometry(spec.width * 0.86, cabH * 0.32, 0.06),
        glassMat,
      );
      windshield.position.set(0, cabBaseY + cabH * 0.68, cabZ + cabLen * 0.42);
      windshield.rotation.x = -0.26;
      proceduralBodyGroup.add(windshield);

      const visor = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.94, 0.12, 0.22), darkMetalMat);
      visor.position.set(0, cabBaseY + cabH * 0.94, cabZ + cabLen * 0.4);
      proceduralBodyGroup.add(visor);

      [-spec.width * 0.56, spec.width * 0.56].forEach((mx) => {
        const mir = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.28, 0.12), darkMetalMat);
        mir.position.set(mx, cabBaseY + cabH * 0.62, cabZ + cabLen * 0.32);
        mir.userData = { baseRotZ: 0 };
        proceduralBodyGroup.add(mir);
        if (mx < 0) leftMirror = mir;
        else rightMirror = mir;
      });

      // Open Steel Gas Cage Bed (Carroceria Gaiola)
      const bedLen = spec.length * 0.62;
      const bedZ = -spec.length * 0.5 + bedLen * 0.5 + 0.1;
      const bedY = r + 0.24;

      const bedFloor = new THREE.Mesh(
        new THREE.BoxGeometry(spec.width, 0.12, bedLen),
        darkMetalMat,
      );
      bedFloor.position.set(0, bedY, bedZ);
      bedFloor.castShadow = true;
      bedFloor.receiveShadow = true;
      proceduralBodyGroup.add(bedFloor);

      const railMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        roughness: 0.38,
        metalness: 0.55,
      });
      const sideRailL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.88, bedLen), railMat);
      sideRailL.position.set(-spec.width * 0.48, bedY + 0.48, bedZ);
      proceduralBodyGroup.add(sideRailL);

      const sideRailR = sideRailL.clone();
      sideRailR.position.x = spec.width * 0.48;
      proceduralBodyGroup.add(sideRailR);

      const backRail = new THREE.Mesh(new THREE.BoxGeometry(spec.width, 0.88, 0.06), railMat);
      backRail.position.set(0, bedY + 0.48, bedZ - bedLen * 0.49);
      proceduralBodyGroup.add(backRail);

      const cols = typeId === 'caminhao_dist' ? 5 : 4;
      const rows = typeId === 'caminhao_dist' ? 5 : 4;
      for (let layer = 0; layer < 2; layer++) {
        for (let row = 0; row < rows; row++) {
          for (let col = 0; col < cols; col++) {
            cylinderSlots.push({
              pos: new THREE.Vector3(
                (col - (cols - 1) * 0.5) * 0.42,
                bedY + 0.06 + layer * 0.54,
                bedZ + (row - (rows - 1) * 0.5) * 0.44,
              ),
              rot: new THREE.Euler(0, 0, 0),
              scale: 0.88,
            });
          }
        }
      }

      riderSeatAnchor.set(-0.45, r + 0.72, cabZ);
    }

    // Front Grille, Mercosul License Plates, Headlights & Taillights
    const hlY = r + 0.42;
    const hlZ = spec.length * 0.485;
    const grille = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.48, 0.22, 0.06), darkMetalMat);
    grille.position.set(0, hlY, hlZ);
    proceduralBodyGroup.add(grille);

    const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.02), plateMat);
    frontPlate.position.set(0, r + 0.14, hlZ + 0.07);
    proceduralBodyGroup.add(frontPlate);

    const rearPlate = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.02), plateMat);
    rearPlate.position.set(0, r + 0.26, -hlZ - 0.02);
    proceduralBodyGroup.add(rearPlate);

    [-spec.width * 0.34, spec.width * 0.34].forEach((hx) => {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.15, 0.06), headlightMat);
      hl.position.set(hx, hlY, hlZ);
      proceduralBodyGroup.add(hl);
      headlightMeshes.push(hl);

      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.15, 0.06), taillightMat);
      tl.position.set(hx, hlY, -hlZ);
      proceduralBodyGroup.add(tl);
      taillightMeshes.push(tl);
    });
  }

  // Instantiate cylinder slots inside chassisGroup so cylinders bounce/lean with vehicle suspension!
  const maxPossibleSlots = Math.min(cylinderSlots.length, spec.cargoCapacity + 4);
  const cylinderMeshes: THREE.Group[] = [];
  for (let i = 0; i < maxPossibleSlots; i++) {
    const slot = cylinderSlots[i];
    const cyl = createGasCylinderMesh();
    cyl.position.copy(slot.pos);
    cyl.rotation.copy(slot.rot);
    cyl.scale.setScalar(slot.scale);
    cyl.visible = false;
    chassisGroup.add(cyl);
    cylinderMeshes.push(cyl);
  }

  // Grounded radial contact shadow beneath vehicle
  const shadowGeo = new THREE.PlaneGeometry(spec.width * 1.45, spec.length * 1.3);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    depthWrite: false,
    opacity: 0.55,
  });
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.y = 0.03;
  root.add(contactShadow);

  // Night headlight spotlight
  const headlightBeam = new THREE.SpotLight(0xfffbeb, 0, 38, Math.PI / 5, 0.45, 1.5);
  headlightBeam.position.set(0, 1.0, spec.length * 0.48);
  const beamTarget = new THREE.Object3D();
  beamTarget.position.set(0, 0.2, spec.length * 0.5 + 14);
  root.add(headlightBeam);
  root.add(beamTarget);
  headlightBeam.target = beamTarget;

  // 10. LUZ VOLUMÉTRICA: Soft additive fake volumetric headlight cone (visible at dusk/night/rain)
  const coneLen = spec.isMoto ? 11.5 : 14.5;
  const coneRadius = spec.isMoto ? 2.4 : 3.2;
  const coneGeo = new THREE.ConeGeometry(coneRadius, coneLen, 16, 1, true);
  coneGeo.translate(0, -coneLen * 0.5, 0);
  coneGeo.rotateX(-Math.PI / 2);
  const headlightConeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(0xfff1c4) },
      uOpacity: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        float edge = pow(abs(dot(vNormalV, vViewDir)), 1.5);
        float along = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
        float alpha = edge * along * uOpacity;
        if (alpha <= 0.004) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
  const headlightConeMesh = new THREE.Mesh(coneGeo, headlightConeMat);
  headlightConeMesh.position.set(0, spec.isMoto ? 0.92 : 0.85, spec.length * 0.5);
  headlightConeMesh.rotation.x = 0.08;
  headlightConeMesh.renderOrder = 5;
  headlightConeMesh.visible = false;
  root.add(headlightConeMesh);

  return {
    root,
    chassisGroup,
    proceduralBodyGroup,
    externalSlot,
    frontForkGroup,
    forkInner,
    frontFender,
    frontBumper,
    leftMirror,
    rightMirror,
    steeringWheelMesh,
    turnSignalLeftMat,
    turnSignalRightMat,
    bodyPaintMat,
    bodyMeshes,
    wheels,
    frontSteerWheels,
    headlightMeshes,
    taillightMeshes,
    headlightBeam,
    headlightConeMat,
    headlightConeMesh,
    cylinderMeshes,
    riderSeatAnchor,
  };
}

export function applyVehicleDamageState(
  inst: VehicleInstance,
  health: number,
  damage: VehicleDamageVisualState | undefined,
  textures: ProceduralTextureSet,
): void {
  // 1. Texture swap & paint degradation
  if (health >= 85) {
    if (inst.bodyPaintMat.map !== null) {
      inst.bodyPaintMat.map = null;
      inst.bodyPaintMat.needsUpdate = true;
    }
    inst.bodyPaintMat.roughness = 0.25;
    inst.bodyPaintMat.metalness = 0.52;
  } else if (health >= 50) {
    if (inst.bodyPaintMat.map !== textures.scratchDentMapLight) {
      inst.bodyPaintMat.map = textures.scratchDentMapLight;
      inst.bodyPaintMat.needsUpdate = true;
    }
    inst.bodyPaintMat.roughness = 0.44;
    inst.bodyPaintMat.metalness = 0.44;
  } else {
    // Severe damage (< 50%)
    if (inst.bodyPaintMat.map !== textures.scratchDentMapHeavy) {
      inst.bodyPaintMat.map = textures.scratchDentMapHeavy;
      inst.bodyPaintMat.needsUpdate = true;
    }
    inst.bodyPaintMat.roughness = 0.66;
    inst.bodyPaintMat.metalness = 0.35;
  }

  // 2. Headlight glass cracking & beam dimming
  const isBroken = Boolean(damage?.headlightBroken || health < 35);
  inst.headlightMeshes.forEach((hl, idx) => {
    const mat = hl.material as THREE.MeshStandardMaterial;
    if (isBroken && idx === 0) {
      mat.map = textures.headlightCrackMap;
      mat.emissiveIntensity = 0.06;
      mat.color.setHex(0x64748b);
      mat.needsUpdate = true;
    } else if (health < 60 && idx === 0) {
      mat.map = null;
      mat.emissiveIntensity = 0.35;
      mat.color.setHex(0xfef08a);
      mat.needsUpdate = true;
    } else {
      mat.map = null;
      mat.emissiveIntensity = 0.75;
      mat.color.setHex(0xfef9c3);
      mat.needsUpdate = true;
    }
  });

  if (inst.headlightBeam) {
    inst.headlightBeam.intensity = isBroken ? 2.2 : health < 60 ? 5.2 : 9.0;
  }

  // 3. Physical mesh deformation (crumple, pushback, sag)
  const d = damage || {
    frontDentZ: 0,
    frontDentY: 0,
    twistAngleY: 0,
    forkBendAngle: 0,
    mirrorDroopLeft: 0,
    mirrorDroopRight: 0,
    headlightBroken: false,
  };

  // Car / Truck front bumper denting
  if (inst.frontBumper) {
    const baseZ = (inst.frontBumper.userData.baseZ as number) ?? 0;
    const baseY = (inst.frontBumper.userData.baseY as number) ?? 0;
    inst.frontBumper.position.z = baseZ - d.frontDentZ;
    inst.frontBumper.position.y = baseY + d.frontDentY;
    inst.frontBumper.rotation.y = d.twistAngleY;
    inst.frontBumper.rotation.x = d.frontDentZ * 0.45;
  }

  // Motorcycle fork & front fender denting
  if (inst.forkInner) {
    inst.forkInner.rotation.x = -0.25 + d.forkBendAngle;
    inst.forkInner.rotation.z = d.twistAngleY * 0.5;
  }
  if (inst.frontFender) {
    const baseZ = (inst.frontFender.userData.baseZ as number) ?? 0.02;
    const baseY = (inst.frontFender.userData.baseY as number) ?? -0.465;
    inst.frontFender.position.z = baseZ - d.frontDentZ * 0.5;
    inst.frontFender.position.y = baseY + d.frontDentY * 0.4;
    inst.frontFender.rotation.x = d.forkBendAngle * 1.4;
  }

  // Rearview mirrors drooping
  if (inst.leftMirror) {
    const baseRot = (inst.leftMirror.userData.baseRotZ as number) ?? 0;
    inst.leftMirror.rotation.z = baseRot + d.mirrorDroopLeft;
    inst.leftMirror.rotation.x = d.mirrorDroopLeft * 0.6;
  }
  if (inst.rightMirror) {
    const baseRot = (inst.rightMirror.userData.baseRotZ as number) ?? 0;
    inst.rightMirror.rotation.z = baseRot - d.mirrorDroopRight;
    inst.rightMirror.rotation.x = d.mirrorDroopRight * 0.6;
  }
}

export type TrafficVehicleVariant =
  | 'hatch'
  | 'sedan'
  | 'wagon'
  | 'suv'
  | 'pickup'
  | 'van'
  | 'minivan'
  | 'bus';

export type TrafficGlbId = RallyVehicleAssetId | KitAssetId;

const TRAFFIC_GLB_POOLS: Record<TrafficVehicleVariant, TrafficGlbId[]> = {
  hatch: [
    'street_hatchback_cocada',
    'street_hatchback_brigadeiro',
    'street_hatchback_jujuba',
  ],
  sedan: ['rally_sedan_quindim'],
  wagon: ['street_wagon_rapadura'],
  suv: ['rally_suv_cateto', 'rally_suv_pamonha'],
  pickup: ['rally_pickup_cuscuz', 'rally_pickup_riacho'],
  van: ['rally_van_cafune', 'rally_van_correio'],
  minivan: ['street_minivan_pudim'],
  bus: ['kit_vei_caminhao'],
};

// Cached extruded body & wheel geometries per traffic variant so all 32 agents share GPU buffers!
const trafficBodyGeoCache: Partial<Record<TrafficVehicleVariant, THREE.BufferGeometry>> = {};
const trafficWheelGeoCache: Partial<Record<TrafficVehicleVariant, { tire: THREE.BufferGeometry; rim: THREE.BufferGeometry }>> = {};

export function createTrafficVehicleMesh(
  variant: TrafficVehicleVariant,
  textures?: ProceduralTextureSet,
  variantIndex = 0,
): {
  root: THREE.Group;
  proceduralGroup: THREE.Group;
  kitSlot: THREE.Group;
  variant: TrafficVehicleVariant;
  glbAssetId: TrafficGlbId;
  paintColor: number;
  wheels: THREE.Mesh[];
  taillightMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  headlightConeMat: THREE.MeshBasicMaterial | null;
  length: number;
  width: number;
  wheelRadius: number;
} {
  const pool = TRAFFIC_GLB_POOLS[variant];
  const glbAssetId = pool[Math.abs(variantIndex) % pool.length];
  const root = new THREE.Group();
  const proceduralGroup = new THREE.Group();
  root.add(proceduralGroup);
  const kitSlot = new THREE.Group();
  kitSlot.visible = false;
  root.add(kitSlot);
  const wheels: THREE.Mesh[] = [];

  // Realistic urban automotive palette (metallic tones, pearl whites, taxis, navy, burgundy)
  const palette = [
    0x1e3a5f, // metallic navy
    0x8b1e24, // burgundy
    0x14532d, // deep emerald
    0xb45309, // copper bronze
    0x475569, // graphite slate
    0xe5e7eb, // pearl silver
    0x991b1b, // crimson
    0x0369a1, // steel blue
    0x1f2937, // obsidian charcoal
    0xeab308, // taxi yellow
    0xd6d3d1, // champagne
    0xf8fafc, // pure white
  ];
  const color = palette[Math.floor(Math.random() * palette.length)];

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: variant === 'bus' ? 0x0369a1 : color,
    roughness: 0.22,
    metalness: 0.65,
    clearcoat: 0.92,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.75,
  });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.72, metalness: 0.25 });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.22,
    metalness: 0.88,
    envMapIntensity: 1.5,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0f1e2e,
    roughness: 0.06,
    metalness: 0.92,
    envMapIntensity: 2.6,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfff8d6,
    emissive: 0xffe89e,
    emissiveIntensity: 0.85,
    roughness: 0.12,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0xef4444,
    emissiveIntensity: 0.65,
    roughness: 0.22,
  });

  const dims =
    variant === 'bus'
      ? { w: 2.35, h: 2.75, l: 8.4, r: 0.48 }
      : variant === 'pickup'
        ? { w: 1.82, h: 1.76, l: 4.86, r: 0.34 }
        : variant === 'van'
          ? { w: 1.86, h: 2.22, l: 4.95, r: 0.35 }
          : variant === 'minivan'
            ? { w: 1.94, h: 1.84, l: 4.25, r: 0.34 }
            : variant === 'suv'
              ? { w: 1.84, h: 1.96, l: 4.5, r: 0.35 }
              : variant === 'wagon'
                ? { w: 1.76, h: 1.62, l: 4.65, r: 0.32 }
                : variant === 'hatch'
                  ? { w: 1.72, h: 1.58, l: 4.08, r: 0.31 }
                  : { w: 1.78, h: 1.50, l: 4.58, r: 0.32 };

  if (!trafficBodyGeoCache[variant]) {
    const hl = dims.l * 0.48;
    const baseY = dims.r * 0.65;
    const beltY = dims.r + dims.h * 0.48;
    const roofY = dims.r + dims.h * 0.92;

    if (variant === 'pickup') {
      trafficBodyGeoCache[variant] = createProfileExtrudeGeometry(
        [
          [-hl, baseY],
          [hl, baseY],
          [hl, beltY * 0.88],
          [hl * 0.55, beltY],
          [hl * 0.32, roofY],
          [-hl * 0.05, roofY],
          [-hl * 0.08, beltY],
          [-hl, beltY],
        ],
        dims.w,
        0.04,
        0.04,
      );
    } else if (variant === 'sedan') {
      trafficBodyGeoCache[variant] = createProfileExtrudeGeometry(
        [
          [-hl, baseY],
          [hl, baseY],
          [hl, beltY * 0.84],
          [hl * 0.54, beltY],
          [hl * 0.28, roofY],
          [-hl * 0.32, roofY],
          [-hl * 0.62, beltY],
          [-hl, beltY * 0.94],
        ],
        dims.w,
        0.04,
        0.04,
      );
    } else if (variant === 'hatch' || variant === 'suv' || variant === 'wagon') {
      trafficBodyGeoCache[variant] = createProfileExtrudeGeometry(
        [
          [-hl, baseY],
          [hl, baseY],
          [hl, beltY * 0.86],
          [hl * 0.56, beltY],
          [hl * 0.28, roofY],
          [-hl * 0.78, roofY],
          [-hl, beltY * 0.95],
        ],
        dims.w,
        0.04,
        0.04,
      );
    } else {
      trafficBodyGeoCache[variant] = createProfileExtrudeGeometry(
        [
          [-hl, baseY],
          [hl, baseY],
          [hl, beltY * 0.9],
          [hl * 0.86, roofY],
          [-hl * 0.94, roofY],
          [-hl, beltY],
        ],
        dims.w,
        0.045,
        0.045,
      );
    }
  }

  const bodyMesh = new THREE.Mesh(trafficBodyGeoCache[variant]!, paintMat);
  bodyMesh.castShadow = true;
  proceduralGroup.add(bodyMesh);

  // Front & rear bumpers + grille
  const bumperGeo = new THREE.BoxGeometry(dims.w * 1.02, 0.16, 0.14);
  const frontBumper = new THREE.Mesh(bumperGeo, darkMat);
  frontBumper.position.set(0, dims.r + 0.06, dims.l * 0.49);
  proceduralGroup.add(frontBumper);

  const rearBumper = new THREE.Mesh(bumperGeo, darkMat);
  rearBumper.position.set(0, dims.r + 0.06, -dims.l * 0.49);
  proceduralGroup.add(rearBumper);

  // Windshield & Side Greenhouse Glass
  const cabinLen =
    variant === 'pickup'
      ? dims.l * 0.34
      : variant === 'bus'
        ? dims.l * 0.88
        : variant === 'van' || variant === 'suv'
          ? dims.l * 0.62
          : dims.l * 0.50;
  const cabinZ =
    variant === 'pickup'
      ? dims.l * 0.12
      : variant === 'bus'
        ? 0
        : -dims.l * 0.08;

  const win = new THREE.Mesh(
    new THREE.BoxGeometry(dims.w * 0.94, dims.h * 0.27, cabinLen),
    glassMat,
  );
  win.position.set(0, dims.r + dims.h * 0.68, cabinZ);
  proceduralGroup.add(win);

  // Bus white upper roof band & glowing LED route sign
  if (variant === 'bus') {
    const busTop = new THREE.Mesh(
      new THREE.BoxGeometry(dims.w * 0.96, 0.35, dims.l * 0.92),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 }),
    );
    busTop.position.set(0, dims.r + dims.h * 0.88, 0);
    proceduralGroup.add(busTop);

    const ledSign = new THREE.Mesh(
      new THREE.BoxGeometry(1.45, 0.24, 0.08),
      new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.5,
      }),
    );
    ledSign.position.set(0, dims.r + dims.h * 0.86, dims.l * 0.48 + 0.02);
    proceduralGroup.add(ledSign);
  }

  // Headlights & Taillights
  [-dims.w * 0.34, dims.w * 0.34].forEach((lx) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.13, 0.06), headlightMat);
    hl.position.set(lx, dims.r + dims.h * 0.32, dims.l * 0.49);
    proceduralGroup.add(hl);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.06), taillightMat);
    tl.position.set(lx, dims.r + dims.h * 0.34, -dims.l * 0.49);
    proceduralGroup.add(tl);
  });

  // Grounded additive headlight beam cone decal (ultra-fast on Android, zero SpotLight cost!)
  let headlightConeMat: THREE.MeshBasicMaterial | null = null;
  if (textures?.headlightConeMap) {
    const coneLen = variant === 'bus' ? 9.5 : 7.5;
    const coneGeo = new THREE.PlaneGeometry(dims.w * 2.2, coneLen);
    coneGeo.rotateX(-Math.PI / 2);
    headlightConeMat = new THREE.MeshBasicMaterial({
      map: textures.headlightConeMap,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coneMesh = new THREE.Mesh(coneGeo, headlightConeMat);
    coneMesh.position.set(0, 0.08, dims.l * 0.48 + coneLen * 0.5);
    coneMesh.rotation.y = Math.PI;
    root.add(coneMesh);
  }

  // Cached Wheel + Alloy Rim
  if (!trafficWheelGeoCache[variant]) {
    const tire = new THREE.CylinderGeometry(dims.r, dims.r, 0.22, 14);
    tire.rotateZ(Math.PI / 2);
    const rim = new THREE.CylinderGeometry(dims.r * 0.58, dims.r * 0.58, 0.235, 10);
    rim.rotateZ(Math.PI / 2);
    trafficWheelGeoCache[variant] = { tire, rim };
  }
  const wGeos = trafficWheelGeoCache[variant]!;
  [
    [-dims.w * 0.46, dims.l * 0.32],
    [dims.w * 0.46, dims.l * 0.32],
    [-dims.w * 0.46, -dims.l * 0.32],
    [dims.w * 0.46, -dims.l * 0.32],
  ].forEach(([wx, wz]) => {
    const wm = new THREE.Mesh(wGeos.tire, darkMat);
    const rm = new THREE.Mesh(wGeos.rim, rimMat);
    wm.add(rm);
    wm.position.set(wx, dims.r, wz);
    proceduralGroup.add(wm);
    wheels.push(wm);
  });

  return {
    root,
    proceduralGroup,
    kitSlot,
    variant,
    glbAssetId,
    paintColor: variant === 'bus' ? 0x0369a1 : color,
    wheels,
    taillightMat,
    headlightMat,
    headlightConeMat,
    length: dims.l,
    width: dims.w,
    wheelRadius: dims.r,
  };
}

export interface RemoteNameplateHandle {
  sprite: THREE.Sprite;
  update: (name: string, colorHex: number, emoteText?: string | null, isBot?: boolean) => void;
  dispose: () => void;
}

export function createRemoteNameplateSprite(
  initialName: string,
  initialColorHex: number,
  initialBot = false,
): RemoteNameplateHandle {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;

  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.9, 0.87, 1);

  let lastKey = '';

  const update = (
    name: string,
    colorHex: number,
    emoteText?: string | null,
    isBot = false,
  ) => {
    const key = `${name}|${colorHex}|${emoteText ?? ''}|${isBot ? 1 : 0}`;
    if (key === lastKey) return;
    lastKey = key;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Optional transient emote badge above nameplate
    if (emoteText) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.beginPath();
      ctx.roundRect(108, 4, 104, 34, 10);
      ctx.fill();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#fef3c7';
      ctx.font = 'bold 20px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(emoteText.slice(0, 12), 160, 22);
    }

    // Nameplate pill
    const label = isBot ? `${name} (Bot)` : name;
    ctx.font = '700 20px "Plus Jakarta Sans", sans-serif';
    const textW = Math.min(260, ctx.measureText(label).width);
    const boxW = Math.max(110, textW + 46);
    const boxX = (canvas.width - boxW) * 0.5;
    const boxY = 46;

    ctx.fillStyle = 'rgba(9, 14, 28, 0.86)';
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, 38, 10);
    ctx.fill();

    const hexCss = `#${colorHex.toString(16).padStart(6, '0')}`;
    ctx.strokeStyle = hexCss;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Player color dot
    ctx.fillStyle = hexCss;
    ctx.beginPath();
    ctx.arc(boxX + 18, boxY + 19, 7, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label.slice(0, 18), boxX + 32, boxY + 20);

    texture.needsUpdate = true;
  };

  update(initialName, initialColorHex, null, initialBot);

  return {
    sprite,
    update,
    dispose: () => {
      texture.dispose();
      mat.dispose();
    },
  };
}

