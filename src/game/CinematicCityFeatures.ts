import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import {
  generateProceduralDistricts,
  ProceduralBuildingSpec,
  RIVER_BOUNDS,
} from './ProceduralCityGenerator';
import { ExternalPbrBundle, ProceduralTextureSet } from './ProceduralTextures';
import { groundHeightAt } from './WorldLayout';
import type { KitAssetId } from './ModelAssetManager';
import type { BuildingCollider, CircleCollider } from './WorldBuilder';

export interface KitVisualSlot {
  id: KitAssetId;
  rootGroup: THREE.Group;
  kitSlot: THREE.Group;
  fallbackGroup: THREE.Group | null;
  x: number;
  z: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  applied: boolean;
}

export type SignalColor = 'green' | 'yellow' | 'red';

export interface TrafficIntersectionController {
  group: THREE.Group;
  update: (dt: number, nightFactor: number) => void;
  getSignalForApproach: (
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
  ) => SignalColor;
}

export type EnvironmentRegime = 'day' | 'sunset' | 'night' | 'rain';

export interface CityRiverHandle {
  group: THREE.Group;
  waterMat: THREE.ShaderMaterial;
  bridgeGroup: THREE.Group;
  update: (
    time: number,
    nightFactor: number,
    sunsetFactor: number,
    rainFactor: number,
    sunDir: THREE.Vector3,
    skyHorizonColor: THREE.Color,
    skyZenithColor: THREE.Color,
  ) => void;
  setPlanarReflection: (enabled: boolean, size?: number) => void;
  dispose: () => void;
}

export interface SkyDomeHandle {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  update: (
    camPos: THREE.Vector3,
    time: number,
    nightFactor: number,
    sunsetFactor: number,
    rainFactor: number,
    sunDir: THREE.Vector3,
    zenithCol: THREE.Color,
    horizonCol: THREE.Color,
  ) => void;
}

export interface ProceduralDistrictsHandle {
  group: THREE.Group;
  kitSlots: KitVisualSlot[];
  windowMaterials: THREE.MeshStandardMaterial[];
  glassMaterials: THREE.MeshStandardMaterial[];
  signMaterials: THREE.MeshStandardMaterial[];
  updateNightGlow: (nightFactor: number, cinematic: boolean) => void;
  applyExternalPbr: (bundle: ExternalPbrBundle, enabled: boolean) => void;
}

/**
 * 5. LUZ BASEADA EM IMAGEM (IBL) — Dynamic Procedural PMREM Environment Map.
 * Adapts sky dome, sun orb & city skyline glow to day / sunset / night / rain
 * without downloading heavy external HDR files. Zero per-frame CubeCamera cost.
 */
export function createCinematicEnvironment(
  renderer: THREE.WebGLRenderer,
  regime: EnvironmentRegime = 'day',
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();

  const palettes: Record<
    EnvironmentRegime,
    {
      top: number;
      mid: number;
      horizon: number;
      ground: number;
      sun: [number, number, number];
      sunPos: [number, number, number];
      warm: [number, number, number];
      cool: [number, number, number];
    }
  > = {
    day: {
      top: 0x1f5ca8,
      mid: 0x6fb1e8,
      horizon: 0xffdfa8,
      ground: 0x18202c,
      sun: [3.2, 2.5, 1.6],
      sunPos: [28, 22, 18],
      warm: [1.3, 0.95, 0.62],
      cool: [0.55, 0.85, 1.35],
    },
    sunset: {
      top: 0x1e2c59,
      mid: 0x9b5466,
      horizon: 0xff8a3d,
      ground: 0x18141c,
      sun: [3.8, 1.75, 0.72],
      sunPos: [34, 8, 16],
      warm: [1.9, 1.05, 0.48],
      cool: [0.45, 0.52, 0.95],
    },
    night: {
      top: 0x050b18,
      mid: 0x0f1d38,
      horizon: 0x1f3052,
      ground: 0x080b12,
      sun: [0.75, 0.9, 1.35],
      sunPos: [-20, 26, -18],
      warm: [1.75, 1.15, 0.55],
      cool: [0.38, 0.68, 1.28],
    },
    rain: {
      top: 0x94a6b8,
      mid: 0xb0c0d0,
      horizon: 0xc8d5e2,
      ground: 0x3d4852,
      sun: [1.35, 1.38, 1.42],
      sunPos: [18, 38, 14],
      warm: [1.10, 1.05, 0.98],
      cool: [0.82, 0.90, 1.02],
    },
  };
  const pal = palettes[regime];

  // Gradient sky sphere inside env scene
  const skyGeo = new THREE.SphereGeometry(50, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uTop: { value: new THREE.Color(pal.top) },
      uMid: { value: new THREE.Color(pal.mid) },
      uHorizon: { value: new THREE.Color(pal.horizon) },
      uGround: { value: new THREE.Color(pal.ground) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      void main() {
        vPos = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      varying vec3 vPos;
      void main() {
        float h = vPos.y;
        vec3 col;
        if (h >= 0.0) {
          float t1 = smoothstep(0.0, 0.28, h);
          float t2 = smoothstep(0.22, 0.9, h);
          col = mix(uHorizon, uMid, t1);
          col = mix(col, uTop, t2);
        } else {
          col = mix(uHorizon * 0.45, uGround, smoothstep(0.0, -0.4, h));
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(skyGeo, skyMat));

  // Sun / Moon highlight orb & subtle glowing city skyline ring for vivid glass reflections
  const sunGeo = new THREE.SphereGeometry(4, 12, 12);
  const sunMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(pal.sun[0], pal.sun[1], pal.sun[2]),
  });
  const sunOrb = new THREE.Mesh(sunGeo, sunMat);
  sunOrb.position.set(pal.sunPos[0], pal.sunPos[1], pal.sunPos[2]);
  envScene.add(sunOrb);

  const cityStripMatWarm = new THREE.MeshBasicMaterial({
    color: new THREE.Color(pal.warm[0], pal.warm[1], pal.warm[2]),
  });
  const cityStripMatCool = new THREE.MeshBasicMaterial({
    color: new THREE.Color(pal.cool[0], pal.cool[1], pal.cool[2]),
  });
  const stripGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2;
    const bx = Math.cos(angle) * 34;
    const bz = Math.sin(angle) * 34;
    const bh = 3.5 + (i % 4) * 2.4;
    const bGeo = new THREE.BoxGeometry(3.2, bh, 2.2);
    stripGeos.push(bGeo);
    const bMesh = new THREE.Mesh(
      bGeo,
      i % 3 === 0 ? cityStripMatCool : cityStripMatWarm,
    );
    bMesh.position.set(bx, -1.5 + bh * 0.35, bz);
    bMesh.lookAt(0, 0, 0);
    envScene.add(bMesh);
  }

  const rt = pmrem.fromScene(envScene, 0.03);
  skyGeo.dispose();
  skyMat.dispose();
  sunGeo.dispose();
  sunMat.dispose();
  stripGeos.forEach((g) => g.dispose());
  cityStripMatWarm.dispose();
  cityStripMatCool.dispose();
  pmrem.dispose();

  return rt.texture;
}

/**
 * 1. GERAÇÃO PROCEDURAL + 2. TEXTURAS PBR + 4. LUZ EMISSIVA
 * Builds all seeded procedural neighborhood blocks using PBR concrete, brick,
 * reflective glass curtain walls, and 4 varied emissive window facade atlases.
 */
export function buildProceduralCityDistricts(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  colliders: BuildingCollider[],
): ProceduralDistrictsHandle {
  const group = new THREE.Group();
  group.name = 'ProceduralCityDistricts';
  scene.add(group);

  const kitSlots: KitVisualSlot[] = [];
  const specs: ProceduralBuildingSpec[] = generateProceduralDistricts(20261228);

  // Shared PBR material pools (keeps draw calls low & Android FPS rock-solid!)
  const brickPbrMat = new THREE.MeshStandardMaterial({
    map: textures.brickMap,
    normalMap: textures.brickNormalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: textures.brickRoughnessMap,
    roughness: 0.92,
    metalness: 0.04,
  });

  const concreteMatCache = new Map<number, THREE.MeshStandardMaterial>();
  const getConcreteMat = (hex: number): THREE.MeshStandardMaterial => {
    const existing = concreteMatCache.get(hex);
    if (existing) return existing;
    const mat = new THREE.MeshStandardMaterial({
      color: hex,
      map: textures.concreteMap,
      normalMap: textures.concreteNormalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: textures.concreteRoughnessMap,
      roughness: 0.84,
      metalness: 0.06,
    });
    concreteMatCache.set(hex, mat);
    return mat;
  };

  const roofMatCache = new Map<number, THREE.MeshStandardMaterial>();
  const getRoofMat = (hex: number): THREE.MeshStandardMaterial => {
    const existing = roofMatCache.get(hex);
    if (existing) return existing;
    const mat = new THREE.MeshStandardMaterial({
      color: hex,
      map: textures.roofTileMap,
      roughness: 0.82,
      metalness: 0.08,
    });
    roofMatCache.set(hex, mat);
    return mat;
  };

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.55,
    metalness: 0.65,
  });

  const metalRoofMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.38,
    metalness: 0.78,
    envMapIntensity: 1.2,
  });

  const waterTankMat = new THREE.MeshStandardMaterial({
    color: 0x0284c7,
    roughness: 0.35,
    metalness: 0.15,
  });

  const glassMaterials: THREE.MeshStandardMaterial[] = [];
  for (let i = 0; i < 4; i++) {
    const gMat = new THREE.MeshStandardMaterial({
      map: textures.glassFacadeMap,
      normalMap: textures.glassFacadeNormalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughnessMap: textures.glassFacadeRoughnessMap,
      metalnessMap: textures.glassFacadeMetalnessMap,
      emissiveMap: textures.glassFacadeEmissiveMaps[i],
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.1,
      roughness: 0.16,
      metalness: 0.9,
      envMapIntensity: 2.35,
    });
    glassMaterials.push(gMat);
  }

  const windowMaterials: THREE.MeshStandardMaterial[] = [];
  for (let i = 0; i < 4; i++) {
    const wMat = new THREE.MeshStandardMaterial({
      map: textures.windowShutterMap,
      emissiveMap: textures.windowEmissiveMaps[i],
      color: 0xdbeafe,
      emissive: new THREE.Color(i === 2 ? 0xffe4b5 : 0xffcb74),
      emissiveIntensity: 0.08,
      roughness: 0.12,
      metalness: 0.78,
      envMapIntensity: 1.85,
    });
    windowMaterials.push(wMat);
  }

  const signMaterials: THREE.MeshStandardMaterial[] = [];
  const accentMatCache = new Map<number, THREE.MeshStandardMaterial>();
  const getAccentMat = (hex: number): THREE.MeshStandardMaterial => {
    let m = accentMatCache.get(hex);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.52, metalness: 0.25 });
      accentMatCache.set(hex, m);
    }
    return m;
  };

  // Shared unit geometries for rooftop details & windows
  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  const winBoxGeo = new THREE.BoxGeometry(1.5, 1.25, 0.08);
  const tankGeo = new THREE.CylinderGeometry(0.66, 0.58, 1.05, 10);
  const beaconRedMat = new THREE.MeshStandardMaterial({
    color: 0xff2222,
    emissive: 0xff1111,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });

  // Instanced rooftop HVAC units + skyscraper warning lights for crisp detail at low draw calls
  const hvacMatrices: THREE.Matrix4[] = [];
  const beaconMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  specs.forEach((b) => {
    const bg = new THREE.Group();
    const gy = groundHeightAt(b.x, b.z);
    bg.position.set(b.x, gy, b.z);
    bg.rotation.y = b.yaw;

    const fallbackGroup = new THREE.Group();
    bg.add(fallbackGroup);
    const kitSlot = new THREE.Group();
    kitSlot.visible = false;
    bg.add(kitSlot);

    const wallMat = b.useGlassCurtain
      ? glassMaterials[b.windowAtlasIndex]
      : b.useBrick
        ? brickPbrMat
        : getConcreteMat(b.wallColor);

    const roofMat = getRoofMat(b.roofColor);
    const accentMat = getAccentMat(b.accentColor);

    // Foundation plinth
    const plinth = new THREE.Mesh(unitBoxGeo, darkTrimMat);
    plinth.scale.set(b.width + 0.16, 0.4, b.depth + 0.16);
    plinth.position.y = 0.2;
    fallbackGroup.add(plinth);

    // Main architectural mass
    const lowerH = b.hasSetback ? b.height * 0.62 : b.height;
    const body = new THREE.Mesh(unitBoxGeo, wallMat);
    body.scale.set(b.width, lowerH, b.depth);
    body.position.y = lowerH * 0.5;
    body.castShadow = !b.useGlassCurtain || b.height < 36;
    body.receiveShadow = true;
    fallbackGroup.add(body);

    // Varied Architectural Archetypes
    if (b.archetype === 'torre_vidro') {
      // Modern stepped reflective glass tower with architectural crown & mullions
      const topW = b.width * b.setbackRatio;
      const topD = b.depth * b.setbackRatio;
      const upperH = b.hasSetback ? b.height - lowerH : 0;
      if (upperH > 1.5) {
        const upper = new THREE.Mesh(unitBoxGeo, wallMat);
        upper.scale.set(topW, upperH, topD);
        upper.position.y = lowerH + upperH * 0.5;
        fallbackGroup.add(upper);
      }

      // Metallic floor cornice & crown spire
      const crownY = b.height;
      const cw = upperH > 1.5 ? topW : b.width;
      const cd = upperH > 1.5 ? topD : b.depth;
      const crown = new THREE.Mesh(unitBoxGeo, darkTrimMat);
      crown.scale.set(cw + 0.35, 0.65, cd + 0.35);
      crown.position.y = crownY + 0.25;
      fallbackGroup.add(crown);

      // Aviation red beacon on tall skyscrapers
      if (b.height > 26) {
        const spire = new THREE.Mesh(unitBoxGeo, darkTrimMat);
        spire.scale.set(0.24, 4.5, 0.24);
        spire.position.y = crownY + 2.5;
        fallbackGroup.add(spire);

        dummy.position.set(b.x, gy + crownY + 4.85, b.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.32, 0.32, 0.32);
        dummy.updateMatrix();
        beaconMatrices.push(dummy.matrix.clone());
      }
    } else if (b.archetype === 'predio_escalonado' || b.archetype === 'predio_comercial') {
      const upperH = b.hasSetback ? b.height - lowerH : 0;
      if (upperH > 1.5) {
        const upper = new THREE.Mesh(unitBoxGeo, getConcreteMat(b.wallColor));
        upper.scale.set(b.width * b.setbackRatio, upperH, b.depth * b.setbackRatio);
        upper.position.y = lowerH + upperH * 0.5;
        upper.receiveShadow = true;
        fallbackGroup.add(upper);
      }

      // Parapet rim
      const topW = upperH > 1.5 ? b.width * b.setbackRatio : b.width;
      const topD = upperH > 1.5 ? b.depth * b.setbackRatio : b.depth;
      const parapet = new THREE.Mesh(unitBoxGeo, darkTrimMat);
      parapet.scale.set(topW + 0.28, 0.45, topD + 0.28);
      parapet.position.y = b.height + 0.18;
      fallbackGroup.add(parapet);

      // Multi-floor window grid with varied emissive atlases
      const floors = Math.max(2, Math.floor(lowerH / 3.4));
      const wMat = windowMaterials[b.windowAtlasIndex];
      const cols = b.width > 13 ? 3 : 2;
      for (let fl = 0; fl < Math.min(floors, 6); fl++) {
        const wy = 2.6 + fl * 3.3;
        if (wy > lowerH - 1.1) break;
        for (let ci = 0; ci < cols; ci++) {
          const offset = (ci - (cols - 1) * 0.5) * (b.width / (cols + 0.4));
          const wf = new THREE.Mesh(winBoxGeo, wMat);
          wf.position.set(offset, wy, b.depth * 0.5 + 0.04);
          fallbackGroup.add(wf);

          if (b.hasBalconies && fl >= 1 && ci === Math.floor(cols / 2)) {
            const balc = new THREE.Mesh(unitBoxGeo, darkTrimMat);
            balc.scale.set(2.8, 0.16, 1.05);
            balc.position.set(offset, wy - 0.72, b.depth * 0.5 + 0.5);
            fallbackGroup.add(balc);
          }
        }
      }
      // Side reflective strip windows
      const sideFl = Math.min(4, floors);
      for (let fl = 0; fl < sideFl; fl++) {
        const wy = 2.6 + fl * 3.3;
        if (wy > lowerH - 1.1) break;
        const wl = new THREE.Mesh(winBoxGeo, windowMaterials[(b.windowAtlasIndex + fl) % 4]);
        wl.rotation.y = -Math.PI / 2;
        wl.position.set(-b.width * 0.5 - 0.04, wy, 0);
        fallbackGroup.add(wl);
        const wr = new THREE.Mesh(winBoxGeo, windowMaterials[(b.windowAtlasIndex + fl + 1) % 4]);
        wr.rotation.y = Math.PI / 2;
        wr.position.set(b.width * 0.5 + 0.04, wy, 0);
        fallbackGroup.add(wr);
      }
    } else if (b.archetype === 'galpao_serra') {
      // Sawtooth industrial roof (telhado dente-de-serra) + loading roll-up door
      const teeth = 3;
      const toothD = b.depth / teeth;
      for (let t = 0; t < teeth; t++) {
        const wedge = new THREE.Mesh(unitBoxGeo, metalRoofMat);
        wedge.scale.set(b.width + 0.2, 0.5, toothD * 0.9);
        wedge.position.set(0, b.height + 0.65, -b.depth * 0.5 + toothD * (t + 0.5));
        wedge.rotation.x = 0.24;
        fallbackGroup.add(wedge);
      }
      const bayDoor = new THREE.Mesh(unitBoxGeo, darkTrimMat);
      bayDoor.scale.set(b.width * 0.34, 3.6, 0.16);
      bayDoor.position.set(0, 1.8, b.depth * 0.5 + 0.05);
      fallbackGroup.add(bayDoor);

      const stripe = new THREE.Mesh(unitBoxGeo, accentMat);
      stripe.scale.set(b.width + 0.08, 0.45, b.depth + 0.08);
      stripe.position.y = b.height - 0.9;
      fallbackGroup.add(stripe);
    } else if (b.archetype === 'mansao_moderna') {
      // Contemporary cantilevered villa with warm upper glass wall
      const overhang = new THREE.Mesh(unitBoxGeo, getConcreteMat(0xf8fafc));
      overhang.scale.set(b.width + 1.4, 0.38, b.depth + 1.6);
      overhang.position.set(0, b.height + 0.18, 0.4);
      fallbackGroup.add(overhang);

      const bigWin = new THREE.Mesh(winBoxGeo, windowMaterials[b.windowAtlasIndex]);
      bigWin.scale.set(b.width * 0.4, 1.6, 1);
      bigWin.position.set(0, 2.4, b.depth * 0.5 + 0.05);
      fallbackGroup.add(bigWin);

      const upperWin = new THREE.Mesh(winBoxGeo, windowMaterials[(b.windowAtlasIndex + 1) % 4]);
      upperWin.scale.set(b.width * 0.44, 1.45, 1);
      upperWin.position.set(0, 5.2, b.depth * 0.5 + 0.05);
      fallbackGroup.add(upperWin);
    } else if (b.archetype === 'casa_l') {
      // Authentic L-shaped Brazilian home with pitched terracotta roof & annex wing
      const wingW = b.width * 0.48;
      const wingD = b.depth * 0.52;
      const wing = new THREE.Mesh(unitBoxGeo, wallMat);
      wing.scale.set(wingW, b.height * 0.92, wingD);
      wing.position.set(b.width * 0.25, b.height * 0.46, b.depth * 0.5 + wingD * 0.38);
      fallbackGroup.add(wing);

      const roofH = Math.min(2.1, b.width * 0.22);
      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(Math.max(b.width, b.depth) * 0.75, roofH, 4),
        roofMat,
      );
      roof.position.y = b.height + roofH * 0.5;
      roof.rotation.y = Math.PI / 4;
      fallbackGroup.add(roof);

      const wFront = new THREE.Mesh(winBoxGeo, windowMaterials[b.windowAtlasIndex]);
      wFront.position.set(-b.width * 0.2, 2.1, b.depth * 0.5 + 0.04);
      fallbackGroup.add(wFront);
    } else {
      // casa_gabled, sobrado_varanda, loja_esquina
      if (b.archetype === 'loja_esquina') {
        const cornice = new THREE.Mesh(unitBoxGeo, accentMat);
        cornice.scale.set(b.width + 0.3, 0.5, b.depth + 0.3);
        cornice.position.y = b.height + 0.15;
        fallbackGroup.add(cornice);
      } else {
        const roofH = Math.min(2.1, b.width * 0.21);
        const roof = new THREE.Mesh(
          new THREE.ConeGeometry(Math.max(b.width, b.depth) * 0.76, roofH, 4),
          roofMat,
        );
        roof.position.y = b.height + roofH * 0.5;
        roof.rotation.y = Math.PI / 4;
        fallbackGroup.add(roof);
      }

      const w1 = new THREE.Mesh(winBoxGeo, windowMaterials[b.windowAtlasIndex]);
      w1.position.set(-b.width * 0.24, 2.1, b.depth * 0.5 + 0.04);
      fallbackGroup.add(w1);
      const w2 = new THREE.Mesh(winBoxGeo, windowMaterials[(b.windowAtlasIndex + 2) % 4]);
      w2.position.set(b.width * 0.24, 2.1, b.depth * 0.5 + 0.04);
      fallbackGroup.add(w2);

      if (b.height > 6.0) {
        const w3 = new THREE.Mesh(winBoxGeo, windowMaterials[(b.windowAtlasIndex + 1) % 4]);
        w3.position.set(0, 4.9, b.depth * 0.5 + 0.04);
        fallbackGroup.add(w3);
      }
    }

    // Commercial awning (toldo) & glowing signboard (letreiro emissivo)
    if (b.hasAwning) {
      const awning = new THREE.Mesh(unitBoxGeo, accentMat);
      awning.scale.set(b.width * 0.78, 0.14, 1.35);
      awning.position.set(0, 3.15, b.depth * 0.5 + 0.62);
      awning.rotation.x = 0.26;
      fallbackGroup.add(awning);
    }

    if (b.signText) {
      const sTex = textures.createSignTexture(
        b.signText,
        b.signBg || '#0f172a',
        b.signFg || '#fde047',
      );
      const sMat = new THREE.MeshStandardMaterial({
        map: sTex,
        emissiveMap: sTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.18,
        roughness: 0.35,
      });
      signMaterials.push(sMat);
      const signMesh = new THREE.Mesh(unitBoxGeo, sMat);
      signMesh.scale.set(Math.min(b.width * 0.8, 8.2), 1.3, 0.22);
      signMesh.position.set(0, Math.min(b.height - 0.75, 4.3), b.depth * 0.5 + 0.15);
      bg.add(signMesh);
    }

    // Rooftop Brazilian water tank or instanced HVAC unit
    if (b.hasWaterTank && !b.useGlassCurtain) {
      const tank = new THREE.Mesh(tankGeo, waterTankMat);
      tank.position.set(b.width * 0.22, b.height + 0.56, -b.depth * 0.18);
      fallbackGroup.add(tank);
    }
    if (b.hasRooftopUnits) {
      dummy.position.set(
        b.x + (b.seed % 2 === 0 ? -1.4 : 1.4),
        gy + b.height + 0.55,
        b.z,
      );
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(1.8, 0.85, 1.4);
      dummy.updateMatrix();
      hvacMatrices.push(dummy.matrix.clone());
    }

    // Map CC0 kit GLB archetype cleanly by district & lot type (keep tall reflective skyscrapers & industrial sheds as skyline variety)
    let kitId: KitAssetId | null = null;
    if (b.archetype === 'casa_l' || b.archetype === 'casa_gabled') {
      if (b.district === 'morro') {
        const morroPool: KitAssetId[] = [
          'kit_res_casa_economica',
          'kit_res_casa_encosta',
          'kit_res_casa_simples_precario',
          'kit_res_casa_simples_regular',
          'kit_res_casa_simples',
        ];
        kitId = morroPool[b.seed % morroPool.length];
      } else {
        const vilaPool: KitAssetId[] = [
          'kit_res_casa_simples',
          'kit_res_casa_simples_b',
          'kit_res_casa_simples_c',
          'kit_res_casa_media',
          'kit_res_casa_simples_regular',
        ];
        kitId = vilaPool[b.seed % vilaPool.length];
      }
    } else if (b.archetype === 'sobrado_varanda') {
      const sobPool: KitAssetId[] =
        b.district === 'morro'
          ? ['kit_res_casa_encosta', 'kit_res_casa_simples_regular', 'kit_res_casa_sobrado']
          : ['kit_res_casa_sobrado', 'kit_res_casa_sotao', 'kit_res_casa_terraco', 'kit_res_casa_medio_alta'];
      kitId = sobPool[b.seed % sobPool.length];
    } else if (b.archetype === 'mansao_moderna') {
      const nobrePool: KitAssetId[] = [
        'kit_res_casa_alto_padrao',
        'kit_res_casa_medio_alta',
        'kit_res_casa_madeira_sul',
      ];
      kitId = nobrePool[b.seed % nobrePool.length];
    } else if (b.archetype === 'loja_esquina' || b.archetype === 'predio_comercial') {
      kitId =
        b.seed % 3 === 0
          ? 'kit_com_loja_esquina'
          : b.seed % 3 === 1
            ? 'kit_com_loja_simples'
            : 'kit_res_predio_economico';
    } else if (b.archetype === 'predio_escalonado') {
      const aptPool: KitAssetId[] =
        b.height > 26
          ? ['kit_res_predio_alto', 'kit_res_predio_apartamentos']
          : [
              'kit_res_predio_apartamentos',
              'kit_res_predio_apartamentos_regular',
              'kit_res_predio_apartamentos_precario',
              'kit_res_predio_economico',
            ];
      kitId = aptPool[b.seed % aptPool.length];
    }

    if (kitId) {
      const isDoubleLot = kitId === 'kit_res_casa_alto_padrao';
      const targetLotSize = isDoubleLot ? 16.0 : 10.26;
      const sx = Math.min(1.22, Math.max(0.72, b.width / targetLotSize));
      const sz = Math.min(1.22, Math.max(0.72, b.depth / targetLotSize));
      kitSlots.push({
        id: kitId,
        rootGroup: bg,
        kitSlot,
        fallbackGroup,
        x: b.x,
        z: b.z,
        scaleX: sx,
        scaleY: sx * 0.96,
        scaleZ: sz,
        applied: false,
      });
    }

    group.add(bg);

    // Axis-aligned collision box matching visual footprint exactly
    const rot90 = Math.abs(Math.sin(b.yaw)) > 0.7;
    const halfX = (rot90 ? b.depth : b.width) * 0.5;
    const halfZ = (rot90 ? b.width : b.depth) * 0.5;
    colliders.push({
      minX: b.x - halfX,
      maxX: b.x + halfX,
      minZ: b.z - halfZ,
      maxZ: b.z + halfZ,
    });
  });

  if (hvacMatrices.length > 0) {
    const hvacInst = new THREE.InstancedMesh(unitBoxGeo, metalRoofMat, hvacMatrices.length);
    hvacMatrices.forEach((m, i) => hvacInst.setMatrixAt(i, m));
    hvacInst.instanceMatrix.needsUpdate = true;
    hvacInst.computeBoundingSphere();
    group.add(hvacInst);
  }

  if (beaconMatrices.length > 0) {
    const beaconGeo = new THREE.SphereGeometry(0.55, 8, 8);
    const beaconInst = new THREE.InstancedMesh(beaconGeo, beaconRedMat, beaconMatrices.length);
    beaconMatrices.forEach((m, i) => beaconInst.setMatrixAt(i, m));
    beaconInst.instanceMatrix.needsUpdate = true;
    beaconInst.computeBoundingSphere();
    group.add(beaconInst);
  }

  const updateNightGlow = (nightFactor: number, cinematic: boolean) => {
    const glowScale = cinematic ? 1.0 : 0.45;
    glassMaterials.forEach((m, idx) => {
      m.emissiveIntensity =
        THREE.MathUtils.lerp(0.06, 1.25 + (idx % 2) * 0.35, nightFactor) * glowScale;
      m.envMapIntensity = cinematic ? 2.35 : 0.65;
    });
    windowMaterials.forEach((m, idx) => {
      m.emissiveIntensity =
        THREE.MathUtils.lerp(0.05, 1.15 + idx * 0.18, nightFactor) * glowScale;
      m.envMapIntensity = cinematic ? 1.85 : 0.45;
    });
    signMaterials.forEach((m) => {
      m.emissiveIntensity =
        THREE.MathUtils.lerp(0.12, 1.45, nightFactor) * glowScale;
    });
    beaconRedMat.emissiveIntensity = THREE.MathUtils.lerp(0.9, 3.0, nightFactor);
  };

  const applyExternalPbr = (bundle: ExternalPbrBundle, enabled: boolean) => {
    if (bundle.tijolo) {
      brickPbrMat.map = bundle.tijolo.map;
      brickPbrMat.normalMap = enabled ? bundle.tijolo.normalMap : null;
      brickPbrMat.roughnessMap = enabled ? bundle.tijolo.roughnessMap : null;
      brickPbrMat.normalScale.set(enabled ? 0.9 : 0, enabled ? 0.9 : 0);
      brickPbrMat.needsUpdate = true;
    }
    if (bundle.reboco) {
      concreteMatCache.forEach((mat) => {
        mat.map = bundle.reboco!.map;
        mat.normalMap = enabled ? bundle.reboco!.normalMap : null;
        mat.roughnessMap = enabled ? bundle.reboco!.roughnessMap : null;
        mat.normalScale.set(enabled ? 0.58 : 0, enabled ? 0.58 : 0);
        mat.needsUpdate = true;
      });
    }
    if (bundle.telha) {
      roofMatCache.forEach((mat) => {
        mat.map = bundle.telha!.map;
        mat.normalMap = enabled ? bundle.telha!.normalMap : null;
        mat.roughnessMap = enabled ? bundle.telha!.roughnessMap : null;
        mat.normalScale.set(enabled ? 0.85 : 0, enabled ? 0.85 : 0);
        mat.needsUpdate = true;
      });
    }
  };

  return { group, kitSlots, windowMaterials, glassMaterials, signMaterials, updateNightGlow, applyExternalPbr };
}

/**
 * 3. SIMULAÇÃO DE TRÁFEGO — Faixas de pedestres & Semáforos animados nos cruzamentos.
 * Cycles NS vs EW phases cleanly (Green 10s -> Yellow 2.2s -> All-Red 0.8s -> swap)
 * and provides fast lookup so vehicles obey stop lines smoothly.
 */
export function buildTrafficLightsAndCrosswalks(
  scene: THREE.Scene,
  circleColliders: CircleCollider[],
): TrafficIntersectionController {
  const group = new THREE.Group();
  group.name = 'TrafficLightsAndCrosswalks';
  scene.add(group);

  const intersections: { x: number; z: number; phaseOffset: number }[] = [
    { x: -150, z: -160, phaseOffset: 0 },
    { x: -50, z: -160, phaseOffset: 6 },
    { x: 50, z: -160, phaseOffset: 12 },
    { x: -150, z: -60, phaseOffset: 4 },
    { x: -50, z: -60, phaseOffset: 10 },
    { x: 50, z: -60, phaseOffset: 16 },
    { x: 150, z: -60, phaseOffset: 2 },
    { x: -150, z: 40, phaseOffset: 8 },
    { x: -50, z: 40, phaseOffset: 14 },
    { x: 50, z: 40, phaseOffset: 20 },
    { x: 150, z: 40, phaseOffset: 5 },
    { x: -50, z: 140, phaseOffset: 11 },
    { x: 50, z: 140, phaseOffset: 17 },
  ];

  // Shared materials for zebra stripes, steel poles & housing
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.45,
    metalness: 0.78,
  });
  const housingMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.55,
    metalness: 0.5,
  });

  const stripeGeo = new THREE.PlaneGeometry(0.55, 2.8);
  stripeGeo.rotateX(-Math.PI / 2);

  interface SignalHead {
    ix: number;
    iz: number;
    phaseOffset: number;
    nsRed: THREE.MeshStandardMaterial;
    nsYellow: THREE.MeshStandardMaterial;
    nsGreen: THREE.MeshStandardMaterial;
    ewRed: THREE.MeshStandardMaterial;
    ewYellow: THREE.MeshStandardMaterial;
    ewGreen: THREE.MeshStandardMaterial;
  }

  const signalHeads: SignalHead[] = [];
  const bulbGeo = new THREE.SphereGeometry(0.14, 8, 8);

  const makeBulbMat = (color: number) =>
    new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.1,
      roughness: 0.2,
    });

  intersections.forEach((inter) => {
    const gy = groundHeightAt(inter.x, inter.z);

    // 4 Zebra Crosswalks around each intersection
    const offsets: { ox: number; oz: number; horiz: boolean }[] = [
      { ox: 0, oz: 7.4, horiz: false },
      { ox: 0, oz: -7.4, horiz: false },
      { ox: 7.4, oz: 0, horiz: true },
      { ox: -7.4, oz: 0, horiz: true },
    ];
    offsets.forEach(({ ox, oz, horiz }) => {
      for (let s = -3.6; s <= 3.6; s += 1.2) {
        const stripe = new THREE.Mesh(stripeGeo, stripeMat);
        stripe.position.set(
          inter.x + ox + (horiz ? 0 : s),
          gy + 0.068,
          inter.z + oz + (horiz ? s : 0),
        );
        if (horiz) stripe.rotation.y = Math.PI / 2;
        group.add(stripe);
      }
    });

    // Signal head materials per intersection (independent staggered timing!)
    const nsRed = makeBulbMat(0xef4444);
    const nsYellow = makeBulbMat(0xfacc15);
    const nsGreen = makeBulbMat(0x22c55e);
    const ewRed = makeBulbMat(0xef4444);
    const ewYellow = makeBulbMat(0xfacc15);
    const ewGreen = makeBulbMat(0x22c55e);

    signalHeads.push({
      ix: inter.x,
      iz: inter.z,
      phaseOffset: inter.phaseOffset,
      nsRed,
      nsYellow,
      nsGreen,
      ewRed,
      ewYellow,
      ewGreen,
    });

    // Two diagonal cantilever signal poles per intersection (controls NS & EW cleanly)
    const buildCornerPole = (cornerX: number, cornerZ: number, armDirX: number, armDirZ: number, isNS: boolean) => {
      const px = inter.x + cornerX;
      const pz = inter.z + cornerZ;
      const py = groundHeightAt(px, pz);

      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 5.4, 8), poleMat);
      mast.position.set(px, py + 2.7, pz);
      group.add(mast);

      const armLen = 3.8;
      const arm = new THREE.Mesh(
        new THREE.BoxGeometry(isNS ? armLen : 0.14, 0.14, isNS ? 0.14 : armLen),
        poleMat,
      );
      arm.position.set(px + armDirX * armLen * 0.45, py + 5.15, pz + armDirZ * armLen * 0.45);
      group.add(arm);

      const headX = px + armDirX * armLen * 0.72;
      const headZ = pz + armDirZ * armLen * 0.72;
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.05, 0.34), housingMat);
      box.position.set(headX, py + 4.7, headZ);
      if (!isNS) box.rotation.y = Math.PI / 2;
      group.add(box);

      const rMat = isNS ? nsRed : ewRed;
      const yMat = isNS ? nsYellow : ewYellow;
      const gMat = isNS ? nsGreen : ewGreen;

      [
        [0.32, rMat],
        [0, yMat],
        [-0.32, gMat],
      ].forEach(([by, mat]) => {
        const bulbF = new THREE.Mesh(bulbGeo, mat as THREE.Material);
        bulbF.position.set(
          headX + (isNS ? 0 : 0.16),
          py + 4.7 + (by as number),
          headZ + (isNS ? 0.16 : 0),
        );
        group.add(bulbF);

        const bulbB = new THREE.Mesh(bulbGeo, mat as THREE.Material);
        bulbB.position.set(
          headX - (isNS ? 0 : 0.16),
          py + 4.7 + (by as number),
          headZ - (isNS ? 0.16 : 0),
        );
        group.add(bulbB);
      });

      circleColliders.push({ x: px, z: pz, radius: 0.22 });
    };

    buildCornerPole(6.8, 6.8, -1, 0, true);
    buildCornerPole(-6.8, -6.8, 0, 1, false);
  });

  // 26s full cycle: 0-10 NS green, 10-12.2 NS yellow, 12.2-13 all-red, 13-23 EW green, 23-25.2 EW yellow, 25.2-26 all-red
  const CYCLE = 26.0;
  let elapsed = 0;

  const evalPhase = (t: number): { ns: SignalColor; ew: SignalColor } => {
    const p = ((t % CYCLE) + CYCLE) % CYCLE;
    if (p < 10.0) return { ns: 'green', ew: 'red' };
    if (p < 12.2) return { ns: 'yellow', ew: 'red' };
    if (p < 13.0) return { ns: 'red', ew: 'red' };
    if (p < 23.0) return { ns: 'red', ew: 'green' };
    if (p < 25.2) return { ns: 'red', ew: 'yellow' };
    return { ns: 'red', ew: 'red' };
  };

  const update = (dt: number, nightFactor: number) => {
    elapsed += dt;
    const onI = THREE.MathUtils.lerp(2.0, 3.6, nightFactor);
    const offI = 0.04;
    signalHeads.forEach((h) => {
      const ph = evalPhase(elapsed + h.phaseOffset);
      h.nsRed.emissiveIntensity = ph.ns === 'red' ? onI : offI;
      h.nsYellow.emissiveIntensity = ph.ns === 'yellow' ? onI : offI;
      h.nsGreen.emissiveIntensity = ph.ns === 'green' ? onI : offI;
      h.ewRed.emissiveIntensity = ph.ew === 'red' ? onI : offI;
      h.ewYellow.emissiveIntensity = ph.ew === 'yellow' ? onI : offI;
      h.ewGreen.emissiveIntensity = ph.ew === 'green' ? onI : offI;
    });
  };

  const getSignalForApproach = (
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
  ): SignalColor => {
    for (let i = 0; i < intersections.length; i++) {
      const inter = intersections[i];
      const dx = inter.x - x;
      const dz = inter.z - z;
      const dist = Math.hypot(dx, dz);
      // Stop window: approaching between 8m and 19m ahead of intersection center
      if (dist > 8.2 && dist < 19.5) {
        const fwdDot = (dx * dirX + dz * dirZ) / dist;
        if (fwdDot > 0.85) {
          const ph = evalPhase(elapsed + inter.phaseOffset);
          const isNS = Math.abs(dirZ) >= Math.abs(dirX);
          return isNS ? ph.ns : ph.ew;
        }
      }
    }
    return 'green';
  };

  return { group, update, getSignalForApproach };
}

/**
 * 5. REFLEXOS — Rio da Cidade com Shader GLSL Otimizado para Celular.
 * Reflects sky gradient, sunset/night colors, procedural skyline silhouettes,
 * glowing waterfront lamp columns & sun/moon glints with smooth Fresnel ripples.
 */
export function buildCityRiver(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
): CityRiverHandle {
  const group = new THREE.Group();
  group.name = 'CityRiverWaterfront';
  scene.add(group);

  const waterMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uNightFactor: { value: 0 },
      uSunsetFactor: { value: 0 },
      uRainFactor: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.5).normalize() },
      uSkyHorizon: { value: new THREE.Color(0x93c5fd) },
      uSkyZenith: { value: new THREE.Color(0x1d4ed8) },
      uPlanarEnabled: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uNightFactor;
      uniform float uSunsetFactor;
      uniform float uRainFactor;
      uniform vec3 uSunDir;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSkyZenith;
      uniform float uPlanarEnabled;
      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float wave(vec2 p, float t) {
        float w = 0.0;
        w += sin(p.x * 0.24 + t * 1.15) * 0.4;
        w += cos(p.y * 0.19 - t * 0.85) * 0.35;
        w += sin((p.x + p.y) * 0.38 + t * 1.6) * 0.22;
        w += cos((p.x * 0.6 - p.y * 0.45) - t * 2.1) * 0.12;
        return w;
      }

      void main() {
        vec2 wp = vWorldPos.xz;
        float t = uTime;
        float eps = 0.35;
        float h0 = wave(wp, t);
        float hx = wave(wp + vec2(eps, 0.0), t);
        float hz = wave(wp + vec2(0.0, eps), t);

        float rippleAmp = 0.045 + uRainFactor * 0.05;
        vec3 N = normalize(vec3((h0 - hx) * rippleAmp, 1.0, (h0 - hz) * rippleAmp));
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 R = reflect(-V, N);

        // Fresnel mirror factor (grazing angles reflect like a crisp mirror!)
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.6);
        fresnel = clamp(0.18 + fresnel * 0.82, 0.18, 0.96);

        // Reflected sky gradient
        float skyH = clamp(R.y * 1.4, 0.0, 1.0);
        vec3 reflCol = mix(uSkyHorizon, uSkyZenith, pow(skyH, 0.65));

        // Stylized reflected skyline silhouette & shimmering night window lights
        float silFreq = sin(wp.x * 0.075 + R.x * 8.0) * 0.5 + 0.5;
        float silHeight = 0.08 + silFreq * 0.22 + (sin(wp.y * 0.09 + R.z * 6.0) * 0.5 + 0.5) * 0.12;
        if (R.y < silHeight) {
          vec3 bDark = mix(vec3(0.09, 0.13, 0.19), vec3(0.02, 0.03, 0.07), uNightFactor);
          reflCol = mix(reflCol, bDark, 0.72);
          // Warm city light columns dancing on the water at dusk/night
          float colId = floor((wp.x + wp.y * 0.3) * 0.22);
          float shimmer = smoothstep(0.62, 0.95, sin(wp.x * 0.48 + sin(t * 2.2 + colId) * 0.6));
          float lampHash = hash(vec2(colId, 3.1));
          float nightBoost = max(uNightFactor, uSunsetFactor * 0.65);
          vec3 lightTint = lampHash > 0.72 ? vec3(0.55, 0.82, 1.0) : vec3(1.0, 0.76, 0.36);
          reflCol += lightTint * shimmer * nightBoost * (0.45 + 0.55 * fresnel) * 0.95;
        }

        // Crisp sun / moon specular glint path
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(N, H), 0.0), mix(90.0, 48.0, uRainFactor));
        vec3 sunCol = mix(vec3(1.0, 0.94, 0.82), vec3(1.0, 0.58, 0.26), uSunsetFactor);
        sunCol = mix(sunCol, vec3(0.75, 0.86, 1.0), uNightFactor);
        reflCol += sunCol * spec * mix(1.4, 0.7, uRainFactor);

        // Deep river water base tint
        vec3 deepWater = mix(vec3(0.03, 0.14, 0.19), vec3(0.01, 0.04, 0.08), uNightFactor);
        vec3 col = mix(deepWater, reflCol, fresnel);

        // Rain ring sparkle
        if (uRainFactor > 0.05) {
          float rainDot = hash(floor(wp * 0.9 + floor(t * 5.0)));
          col += vec3(0.28, 0.34, 0.42) * step(0.985, rainDot) * uRainFactor;
        }

        // Let real inverted planar Reflector mirror show clearly underneath when enabled
        float alpha = mix(0.94, 0.50 + (1.0 - fresnel) * 0.14, uPlanarEnabled);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
  });

  // Southern river channel
  const southW = RIVER_BOUNDS.southMaxX - RIVER_BOUNDS.southMinX;
  const southD = RIVER_BOUNDS.southMaxZ - RIVER_BOUNDS.southMinZ;
  const southCenterX = (RIVER_BOUNDS.southMinX + RIVER_BOUNDS.southMaxX) * 0.5;
  const southCenterZ = (RIVER_BOUNDS.southMinZ + RIVER_BOUNDS.southMaxZ) * 0.5;
  const southWater = new THREE.Mesh(new THREE.PlaneGeometry(southW, southD), waterMat);
  southWater.rotation.x = -Math.PI / 2;
  southWater.position.set(southCenterX, -0.08, southCenterZ);
  southWater.renderOrder = 1;
  group.add(southWater);

  // Eastern river channel (joins southern bend seamlessly)
  const eastW = RIVER_BOUNDS.eastMaxX - RIVER_BOUNDS.eastMinX;
  const eastD = RIVER_BOUNDS.eastMaxZ - RIVER_BOUNDS.eastMinZ;
  const eastCenterX = (RIVER_BOUNDS.eastMinX + RIVER_BOUNDS.eastMaxX) * 0.5;
  const eastCenterZ = (RIVER_BOUNDS.eastMinZ + RIVER_BOUNDS.eastMaxZ) * 0.5;
  const eastWater = new THREE.Mesh(new THREE.PlaneGeometry(eastW, eastD), waterMat);
  eastWater.rotation.x = -Math.PI / 2;
  eastWater.position.set(eastCenterX, -0.075, eastCenterZ);
  eastWater.renderOrder = 1;
  group.add(eastWater);

  // Lazy planar Reflector mirror planes (zero RT allocation on Low / SoftwareGL!)
  let southReflector: Reflector | null = null;
  let eastReflector: Reflector | null = null;
  let currentReflectorSize = 0;

  const disposeReflectors = () => {
    if (southReflector) {
      group.remove(southReflector);
      southReflector.geometry.dispose();
      southReflector.dispose();
      southReflector = null;
    }
    if (eastReflector) {
      group.remove(eastReflector);
      eastReflector.geometry.dispose();
      eastReflector.dispose();
      eastReflector = null;
    }
    currentReflectorSize = 0;
  };

  const setPlanarReflection = (enabled: boolean, size = 256) => {
    if (!enabled) {
      waterMat.uniforms.uPlanarEnabled.value = 0.0;
      if (southReflector) southReflector.visible = false;
      if (eastReflector) eastReflector.visible = false;
      return;
    }

    const clampedSize = size >= 512 ? 512 : 256;
    if (!southReflector || !eastReflector || currentReflectorSize !== clampedSize) {
      disposeReflectors();
      currentReflectorSize = clampedSize;

      southReflector = new Reflector(new THREE.PlaneGeometry(southW, southD), {
        clipBias: 0.004,
        textureWidth: clampedSize,
        textureHeight: clampedSize,
        color: 0xa6bfd6,
        multisample: 0,
      });
      southReflector.rotation.x = -Math.PI / 2;
      southReflector.position.set(southCenterX, -0.105, southCenterZ);
      group.add(southReflector);

      eastReflector = new Reflector(new THREE.PlaneGeometry(eastW, eastD), {
        clipBias: 0.004,
        textureWidth: clampedSize,
        textureHeight: clampedSize,
        color: 0xa6bfd6,
        multisample: 0,
      });
      eastReflector.rotation.x = -Math.PI / 2;
      eastReflector.position.set(eastCenterX, -0.10, eastCenterZ);
      group.add(eastReflector);
    }

    southReflector.visible = true;
    eastReflector.visible = true;
    waterMat.uniforms.uPlanarEnabled.value = 1.0;
  };

  // Concrete embankment seawalls framing both channels
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    map: textures.concreteMap,
    normalMap: textures.concreteNormalMap,
    roughnessMap: textures.concreteRoughnessMap,
    roughness: 0.85,
  });
  const sBankN = new THREE.Mesh(new THREE.BoxGeometry(southW - 60, 1.0, 2.2), wallMat);
  sBankN.position.set(-28, 0.28, RIVER_BOUNDS.southMinZ);
  group.add(sBankN);

  const sBankS = new THREE.Mesh(new THREE.BoxGeometry(southW, 1.0, 2.2), wallMat);
  sBankS.position.set(
    (RIVER_BOUNDS.southMinX + RIVER_BOUNDS.southMaxX) * 0.5,
    0.28,
    RIVER_BOUNDS.southMaxZ,
  );
  group.add(sBankS);

  const eBankW = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.0, eastD - 56), wallMat);
  eBankW.position.set(RIVER_BOUNDS.eastMinX, 0.28, -40);
  group.add(eBankW);

  const eBankE = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.0, eastD), wallMat);
  eBankE.position.set(RIVER_BOUNDS.eastMaxX, 0.28, (RIVER_BOUNDS.eastMinZ + RIVER_BOUNDS.eastMaxZ) * 0.5);
  group.add(eBankE);

  // Sleek concrete bridge deck + illuminated railings where Rodovia BR-116 passes south channel
  const bridgeGroup = new THREE.Group();
  const bridgeRailMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.4,
    metalness: 0.72,
  });
  const bridgeLampMat = new THREE.MeshStandardMaterial({
    color: 0xffe4a8,
    emissive: 0xffb347,
    emissiveIntensity: 1.8,
  });
  const deck = new THREE.Mesh(
    new THREE.BoxGeometry(19, 0.5, 42),
    wallMat,
  );
  deck.position.set(240, -0.18, 286);
  bridgeGroup.add(deck);
  [-8.6, 8.6].forEach((bx) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.15, 42), bridgeRailMat);
    rail.position.set(240 + bx, 0.55, 286);
    bridgeGroup.add(rail);
    for (let bz = 270; bz <= 302; bz += 10.5) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 4.4, 6), bridgeRailMat);
      post.position.set(240 + bx, 2.2, bz);
      bridgeGroup.add(post);
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), bridgeLampMat);
      orb.position.set(240 + bx, 4.45, bz);
      bridgeGroup.add(orb);
    }
  });
  group.add(bridgeGroup);

  const update = (
    time: number,
    nightFactor: number,
    sunsetFactor: number,
    rainFactor: number,
    sunDir: THREE.Vector3,
    skyHorizonColor: THREE.Color,
    skyZenithColor: THREE.Color,
  ) => {
    waterMat.uniforms.uTime.value = time;
    waterMat.uniforms.uNightFactor.value = nightFactor;
    waterMat.uniforms.uSunsetFactor.value = sunsetFactor;
    waterMat.uniforms.uRainFactor.value = rainFactor;
    waterMat.uniforms.uSunDir.value.copy(sunDir);
    waterMat.uniforms.uSkyHorizon.value.copy(skyHorizonColor);
    waterMat.uniforms.uSkyZenith.value.copy(skyZenithColor);
    bridgeLampMat.emissiveIntensity = THREE.MathUtils.lerp(0.15, 2.5, nightFactor);
  };

  return {
    group,
    waterMat,
    bridgeGroup,
    update,
    setPlanarReflection,
    dispose: () => {
      disposeReflectors();
      southWater.geometry.dispose();
      eastWater.geometry.dispose();
      waterMat.dispose();
    },
  };
}

/**
 * 6. COLOR GRADING & ATMOSFERA — Dynamic Cinematic Sky Dome Shader
 * Smooth golden-hour warmth, crisp deep blue zenith, starry night sky & glowing sun disc.
 */
export function buildCinematicSkyDome(scene: THREE.Scene): SkyDomeHandle {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenith: { value: new THREE.Color(0x1b4d89) },
      uHorizon: { value: new THREE.Color(0x9bc7f0) },
      uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.5).normalize() },
      uNightFactor: { value: 0 },
      uSunsetFactor: { value: 0 },
      uRainFactor: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uSunDir;
      uniform float uNightFactor;
      uniform float uSunsetFactor;
      uniform float uRainFactor;
      uniform float uTime;
      varying vec3 vDir;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uZenith, pow(h, 0.52));

        // Warm atmospheric horizon band during golden hour
        float band = exp(-pow(d.y * 5.0, 2.0));
        col += vec3(1.0, 0.42, 0.12) * band * uSunsetFactor * 0.42 * (1.0 - uRainFactor * 0.65);

        // Solar / Lunar disc & soft Mie scattering halo
        float sunAmt = max(dot(d, uSunDir), 0.0);
        float halo = pow(sunAmt, 10.0) * (1.0 - uRainFactor * 0.8);
        float disc = smoothstep(0.9965, 0.9992, sunAmt) * (1.0 - uRainFactor * 0.9);
        vec3 sunColor = mix(vec3(1.0, 0.92, 0.72), vec3(1.0, 0.55, 0.22), uSunsetFactor);
        sunColor = mix(sunColor, vec3(0.75, 0.86, 1.0), uNightFactor);
        col += sunColor * (halo * 0.36 + disc * 1.45);

        // Subtle crisp stars at night
        if (uNightFactor > 0.2 && d.y > 0.08 && uRainFactor < 0.6) {
          vec3 starCell = floor(d * 210.0);
          float s = hash(starCell);
          float twinkle = 0.7 + 0.3 * sin(uTime * 2.5 + s * 60.0);
          float star = step(0.997, s) * smoothstep(0.08, 0.45, d.y) * uNightFactor * twinkle;
          col += vec3(0.85, 0.92, 1.0) * star * (1.0 - uRainFactor);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const geo = new THREE.SphereGeometry(520, 28, 16);
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  scene.add(mesh);

  const update = (
    camPos: THREE.Vector3,
    time: number,
    nightFactor: number,
    sunsetFactor: number,
    rainFactor: number,
    sunDir: THREE.Vector3,
    zenithCol: THREE.Color,
    horizonCol: THREE.Color,
  ) => {
    mesh.position.copy(camPos);
    material.uniforms.uTime.value = time;
    material.uniforms.uNightFactor.value = nightFactor;
    material.uniforms.uSunsetFactor.value = sunsetFactor;
    material.uniforms.uRainFactor.value = rainFactor;
    material.uniforms.uSunDir.value.copy(sunDir);
    material.uniforms.uZenith.value.copy(zenithCol);
    material.uniforms.uHorizon.value.copy(horizonCol);
  };

  return { mesh, material, update };
}
