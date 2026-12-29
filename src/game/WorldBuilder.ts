import * as THREE from 'three';
import { createGasCylinderMesh } from './Models';
import { ExternalPbrBundle, ProceduralTextureSet } from './ProceduralTextures';
import {
  buildCinematicSkyDome,
  buildCityRiver,
  buildProceduralCityDistricts,
  buildTrafficLightsAndCrosswalks,
  KitVisualSlot,
  SignalColor,
} from './CinematicCityFeatures';
import type { KitAssetId } from './ModelAssetManager';
import { isInRiverChannel } from './ProceduralCityGenerator';
import {
  AMBIENT_BUILDINGS,
  BuildingBlock,
  CITY_LANDMARKS,
  CITY_PARK_RECT,
  CUSTOMER_HOUSES,
  DEPOT_GARAGE_X,
  DEPOT_GARAGE_Z,
  getSurfaceAt,
  groundHeightAt,
  PLAYABLE_RAMPS,
  ROAD_SEGMENTS,
  SPEED_BUMPS,
  WORLD_POIS,
} from './WorldLayout';
import { DynamicPropManager, SpatialHashGrid } from './SpatialPhysics';
import { ParticleEngine } from './ParticleEngine';

export interface BuildingCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  isNarrowAlleyWall?: boolean;
}

export interface CircleCollider {
  x: number;
  z: number;
  radius: number;
}

export interface CustomerGateHandle {
  pivot: THREE.Group;
  bellRing: THREE.Mesh;
  approachX: number;
  approachZ: number;
}

export interface BuiltWorld {
  colliders: BuildingCollider[];
  circleColliders: CircleCollider[];
  spatialGrid: SpatialHashGrid;
  dynamicProps: DynamicPropManager;
  particles: ParticleEngine;
  customerGates: Map<string, CustomerGateHandle>;
  kitSlots: KitVisualSlot[];
  plazaBenches: { x: number; z: number; yaw: number }[];
  asphaltMat: THREE.MeshStandardMaterial;
  dirtMat: THREE.MeshStandardMaterial;
  windowMat: THREE.MeshStandardMaterial;
  streetLampMat: THREE.MeshStandardMaterial;
  beaconGroup: THREE.Group;
  beaconRing: THREE.Mesh;
  gpsLine: THREE.Line;
  updateGpsRoute: (
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
    active: boolean,
    routePoints?: [number, number][],
    flatGround?: boolean,
    heightFn?: (x: number, z: number) => number,
  ) => void;
  setProceduralCityVisible: (visible: boolean, hideFallbackGround?: boolean) => void;
  updateWeatherVisuals: (
    isRaining: boolean,
    nightFactor: number,
    dt: number,
    camPos: THREE.Vector3,
    smogFactor?: number,
    allowSplashes?: boolean,
    isAsphaltAt?: (x: number, z: number) => boolean,
  ) => void;
  spawnBurstParticles: (x: number, y: number, z: number, colorHex: number, count?: number) => void;
  spawnExhaustPuff: (
    x: number,
    y: number,
    z: number,
    driftVx: number,
    driftVz: number,
    isThrottling: boolean,
  ) => void;
  spawnDustPuff: (
    x: number,
    y: number,
    z: number,
    driftVx: number,
    driftVz: number,
    intensity: number,
  ) => void;
  updateParticles: (dt: number) => void;
  getTrafficSignal: (x: number, z: number, dirX: number, dirZ: number) => SignalColor;
  updateCinematicEnvironment: (
    camPos: THREE.Vector3,
    time: number,
    nightFactor: number,
    sunsetFactor: number,
    rainFactor: number,
    sunDir: THREE.Vector3,
    zenithCol: THREE.Color,
    horizonCol: THREE.Color,
  ) => void;
  setCinematicMode: (enabled: boolean) => void;
  applyExternalPbrTextures: (bundle: ExternalPbrBundle) => void;
  setPlanarReflection: (enabled: boolean, size?: number) => void;
  setVolumetricLights: (enabled: boolean) => void;
  setGpuParticles: (enabled: boolean) => void;
  dispose: () => void;
}

function createSubdividedRibbonGeometry(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  width: number,
  yOffset: number,
  segments = 24,
): THREE.BufferGeometry {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  const halfW = width * 0.5;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const cx = x1 + dx * t;
    const cz = z1 + dz * t;

    const lx = cx - nx * halfW;
    const lz = cz - nz * halfW;
    const rx = cx + nx * halfW;
    const rz = cz + nz * halfW;

    const ly = groundHeightAt(lx, lz) + yOffset;
    const ry = groundHeightAt(rx, rz) + yOffset;

    positions.push(lx, ly, lz, rx, ry, rz);
    const vCoord = (len * t) / 14;
    uvs.push(0, vCoord, 1, vCoord);

    if (i < segments) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildOpenWorld(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
): BuiltWorld {
  const colliders: BuildingCollider[] = [];
  const circleColliders: CircleCollider[] = [];

  // 1. Continuous Open-World Terrain
  const terrainSize = 1120;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, 112, 112);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const cGrass = new THREE.Color(0x527a43);
  const cHill = new THREE.Color(0x7c6a43);
  const cDirt = new THREE.Color(0x8c6848);
  const cUrban = new THREE.Color(0x90969e); // Readable warm urban concrete/paving ground inside city
  const cInd = new THREE.Color(0x838991);   // Industrial compacted yard
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    const vy = groundHeightAt(vx, vz);
    posAttr.setY(i, vy);

    if (vy > 1.35) {
      const t = Math.min(1, (vy - 1.35) / 8.5);
      tmpColor.copy(cDirt).lerp(cHill, t);
    } else if (vx >= 45 && vx <= 240 && vz >= 40 && vz <= 255) {
      tmpColor.copy(cInd);
    } else if (vx >= -245 && vx <= 245 && vz >= -265 && vz <= 250) {
      // Softly blend urban concrete base inside city grid so no empty green patches show
      const edgeDist = Math.min(
        vx - -245,
        245 - vx,
        vz - -265,
        250 - vz,
      );
      const urbanT = Math.max(0, Math.min(1, edgeDist / 28));
      tmpColor.copy(cGrass).lerp(cUrban, urbanT * 0.88);
    } else {
      tmpColor.copy(cGrass);
    }
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // Flat ground plane used when Real OSM City (Vista Alegre) replaces procedural hills
  const realGroundGeo = new THREE.PlaneGeometry(1800, 1800);
  realGroundGeo.rotateX(-Math.PI / 2);
  const realGroundMat = new THREE.MeshStandardMaterial({
    color: 0x6c7d57,
    roughness: 0.96,
    metalness: 0.0,
  });
  const realGroundMesh = new THREE.Mesh(realGroundGeo, realGroundMat);
  realGroundMesh.position.y = 0.0;
  realGroundMesh.receiveShadow = true;
  realGroundMesh.visible = false;
  scene.add(realGroundMesh);

  // Snapshot children added before procedural city meshes so we can hide them cleanly when OSM loads
  const preProceduralChildren = new Set<THREE.Object3D>(scene.children);

  // 2. Road Network & Sidewalks (upgraded with PBR normal + roughness maps & puddle mask)
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: textures.asphaltMap,
    normalMap: textures.asphaltNormalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: textures.asphaltRoughnessMap,
    roughness: 0.85,
    metalness: 0.08,
    envMapIntensity: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const alleyMat = new THREE.MeshStandardMaterial({
    color: 0x4b5563,
    normalMap: textures.concreteNormalMap,
    roughness: 0.88,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const dirtMat = new THREE.MeshStandardMaterial({
    map: textures.dirtMap,
    roughness: 0.94,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: textures.sidewalkMap,
    normalMap: textures.sidewalkNormalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: textures.sidewalkRoughnessMap,
    roughness: 0.86,
    metalness: 0.04,
  });

  ROAD_SEGMENTS.forEach((seg) => {
    const isAlley = seg.surface === 'alley';
    const mat =
      seg.surface === 'dirt'
        ? dirtMat
        : isAlley
          ? alleyMat
          : asphaltMat;

    const roadGeo = createSubdividedRibbonGeometry(
      seg.x1,
      seg.z1,
      seg.x2,
      seg.z2,
      seg.width,
      isAlley ? 0.055 : 0.045,
      26,
    );
    const roadMesh = new THREE.Mesh(roadGeo, mat);
    roadMesh.receiveShadow = true;
    scene.add(roadMesh);

    if (seg.hasSidewalk) {
      const swGeo = createSubdividedRibbonGeometry(
        seg.x1,
        seg.z1,
        seg.x2,
        seg.z2,
        seg.width + 3.4,
        0.025,
        26,
      );
      const swMesh = new THREE.Mesh(swGeo, sidewalkMat);
      swMesh.receiveShadow = true;
      scene.add(swMesh);
    }
  });

  // Raised concrete curbs (meio-fio) batched via single InstancedMesh for low draw calls
  const curbTransforms: THREE.Matrix4[] = [];
  const curbDummy = new THREE.Object3D();
  ROAD_SEGMENTS.forEach((seg) => {
    if (!seg.hasSidewalk) return;
    const dx = seg.x2 - seg.x1;
    const dz = seg.z2 - seg.z1;
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len;
    const uz = dz / len;
    const nx = -uz;
    const nz = ux;
    const yaw = Math.atan2(ux, uz);
    const pieceLen = 12;
    const steps = Math.max(1, Math.floor(len / pieceLen));
    for (let i = 0; i < steps; i++) {
      const dist = (i + 0.5) * (len / steps);
      const cx = seg.x1 + ux * dist;
      const cz = seg.z1 + uz * dist;
      // Leave small gap at major avenue crossings (multiples of 100 or -50/50/150/-150)
      for (const side of [-1, 1]) {
        const halfRoad = seg.width * 0.5 + 0.14;
        const kx = cx + nx * side * halfRoad;
        const kz = cz + nz * side * halfRoad;
        if (isInRiverChannel(kx, kz, 2.5)) continue;
        const ky = groundHeightAt(kx, kz) + 0.095;
        curbDummy.position.set(kx, ky, kz);
        curbDummy.rotation.set(0, yaw, 0);
        curbDummy.scale.set(0.24, 0.19, (len / steps) * 0.94);
        curbDummy.updateMatrix();
        curbTransforms.push(curbDummy.matrix.clone());
      }
    }
  });
  if (curbTransforms.length > 0) {
    const curbGeo = new THREE.BoxGeometry(1, 1, 1);
    const curbMat = new THREE.MeshStandardMaterial({
      color: 0xb8bec6,
      normalMap: textures.concreteNormalMap,
      roughness: 0.88,
      metalness: 0.04,
    });
    const curbInst = new THREE.InstancedMesh(curbGeo, curbMat, curbTransforms.length);
    curbInst.receiveShadow = true;
    curbTransforms.forEach((m, idx) => curbInst.setMatrixAt(idx, m));
    curbInst.instanceMatrix.needsUpdate = true;
    curbInst.computeBoundingSphere();
    scene.add(curbInst);
  }

  // Playable jump/loading ramps matching PLAYABLE_RAMPS heightfield math
  PLAYABLE_RAMPS.forEach((r) => {
    const rampGeo = new THREE.BufferGeometry();
    const hw = r.width * 0.5;
    const hl = r.length * 0.5;
    const lipZ = -hl + r.length * 0.85;
    const h = r.height;
    const verts = new Float32Array([
      // Ascending deck
      -hw, 0, -hl,  hw, 0, -hl,  hw, h, lipZ,
      -hw, 0, -hl,  hw, h, lipZ, -hw, h, lipZ,
      // Descending back
      -hw, h, lipZ,  hw, h, lipZ,  hw, 0, hl,
      -hw, h, lipZ,  hw, 0, hl,   -hw, 0, hl,
      // Left side
      -hw, 0, -hl, -hw, h, lipZ, -hw, 0, hl,
      // Right side
       hw, 0, -hl,  hw, 0, hl,   hw, h, lipZ,
    ]);
    rampGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    rampGeo.computeVertexNormals();
    const rampMat = new THREE.MeshStandardMaterial({
      color: r.surface === 'dirt' ? 0x8d5a3b : 0x64748b,
      roughness: 0.86,
      metalness: 0.05,
      ...(r.surface === 'concrete' ? { normalMap: textures.concreteNormalMap } : {}),
    });
    const rampMesh = new THREE.Mesh(rampGeo, rampMat);
    // Compute base ground ignoring the ramp itself (flat nearby)
    const baseY = groundHeightAt(r.x + r.width, r.z);
    rampMesh.position.set(r.x, baseY, r.z);
    rampMesh.rotation.y = r.yaw;
    rampMesh.castShadow = true;
    rampMesh.receiveShadow = true;
    scene.add(rampMesh);
  });

  // Speed Bumps (Lombadas)
  const sbMat = new THREE.MeshStandardMaterial({
    map: textures.speedBumpMap,
    roughness: 0.75,
  });
  SPEED_BUMPS.forEach((sb) => {
    const geo = new THREE.CylinderGeometry(0.28, 0.28, sb.width, 10, 1, false, 0, Math.PI);
    geo.rotateZ(Math.PI / 2);
    const mesh = new THREE.Mesh(geo, sbMat);
    mesh.position.set(sb.x, groundHeightAt(sb.x, sb.z) + 0.02, sb.z);
    mesh.rotation.y = sb.yaw;
    mesh.scale.set(1, 0.42, 1.8);
    scene.add(mesh);
  });

  // Shared Architectural Materials (Material Maker equiv. PBR)
  const roofMat = new THREE.MeshStandardMaterial({
    map: textures.roofTileMap,
    normalMap: textures.roofTileNormalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: textures.roofTileRoughnessMap,
    roughness: 0.82,
    metalness: 0.05,
  });
  const brickMat = new THREE.MeshStandardMaterial({
    map: textures.brickMap,
    normalMap: textures.brickNormalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: textures.brickRoughnessMap,
    roughness: 0.92,
    metalness: 0.04,
  });
  const windowMat = new THREE.MeshStandardMaterial({
    map: textures.windowShutterMap,
    emissiveMap: textures.windowEmissiveMaps[0],
    color: 0xdbeafe,
    emissive: 0xffcb74,
    emissiveIntensity: 0.08,
    roughness: 0.12,
    metalness: 0.78,
    envMapIntensity: 1.85,
  });
  const frameTrimMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.65,
    metalness: 0.05,
  });
  const woodTrimMat = new THREE.MeshStandardMaterial({
    color: 0x5c3a21,
    roughness: 0.78,
    metalness: 0.05,
  });
  const gateSlatsMat = new THREE.MeshStandardMaterial({
    map: textures.gateSlatsMap,
    roughness: 0.48,
    metalness: 0.65,
  });
  const graffitiMat = new THREE.MeshStandardMaterial({
    map: textures.brickGraffitiMap,
    roughness: 0.85,
    metalness: 0.04,
  });
  const waterTankMat = new THREE.MeshStandardMaterial({
    color: 0x0284c7,
    roughness: 0.35,
    metalness: 0.15,
  });
  const darkIronMat = new THREE.MeshStandardMaterial({
    color: 0x1f2937,
    roughness: 0.52,
    metalness: 0.72,
  });
  const streetLampMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xfde047,
    emissiveIntensity: 0.1,
    roughness: 0.25,
  });

  const customerGates = new Map<string, CustomerGateHandle>();
  const kitSlots: KitVisualSlot[] = [];
  const wallMatCache = new Map<number, THREE.MeshStandardMaterial>();
  const winPaneGeo = new THREE.BoxGeometry(1.54, 1.24, 0.1);

  const KIT_LOT_BASE_WIDTH: Partial<Record<KitAssetId, number>> = {
    kit_res_casa_alto_padrao: 15.99,
    kit_com_loja_esquina: 11.02,
    kit_com_loja_simples: 11.02,
    kit_com_mercado: 11.4,
    kit_com_posto_combustivel: 12.92,
    kit_res_predio_economico: 11.02,
    kit_res_predio_apartamentos: 12.16,
    kit_res_predio_apartamentos_regular: 12.16,
    kit_res_predio_apartamentos_precario: 12.16,
    kit_res_predio_alto: 14.06,
  };

  const addBrazilianBuilding = (cfg: {
    id?: string;
    x: number;
    z: number;
    w: number;
    d: number;
    h: number;
    yaw: number;
    wallColor: number;
    useBrick?: boolean;
    hasGraffitiMural?: boolean;
    hasPitchedRoof?: boolean;
    hasWaterTank?: boolean;
    hasPorch?: boolean;
    signText?: string;
    signBg?: string;
    signFg?: string;
    isCustomer?: boolean;
    kitId?: KitAssetId;
  }) => {
    const group = new THREE.Group();
    const gy = groundHeightAt(cfg.x, cfg.z);
    group.position.set(cfg.x, gy, cfg.z);
    group.rotation.y = cfg.yaw;

    const fallbackGroup = new THREE.Group();
    group.add(fallbackGroup);
    const kitSlot = new THREE.Group();
    kitSlot.visible = false;
    group.add(kitSlot);

    let wallMat: THREE.MeshStandardMaterial;
    if (cfg.useBrick) {
      wallMat = brickMat;
    } else {
      const cached = wallMatCache.get(cfg.wallColor);
      if (cached) {
        wallMat = cached;
      } else {
        wallMat = new THREE.MeshStandardMaterial({
          color: cfg.wallColor,
          map: textures.concreteMap,
          normalMap: textures.concreteNormalMap,
          normalScale: new THREE.Vector2(0.55, 0.55),
          roughnessMap: textures.concreteRoughnessMap,
          roughness: 0.84,
          metalness: 0.05,
        });
        wallMatCache.set(cfg.wallColor, wallMat);
      }
    }

    // Concrete foundation plinth (rodapé) + main facade body
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(cfg.w + 0.14, 0.35, cfg.d + 0.14),
      darkIronMat,
    );
    plinth.position.y = 0.175;
    fallbackGroup.add(plinth);

    const body = new THREE.Mesh(new THREE.BoxGeometry(cfg.w, cfg.h, cfg.d), wallMat);
    body.position.y = cfg.h * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    fallbackGroup.add(body);

    // Optional vibrant Brazilian street-art graffiti mural on lower side/front wall
    if (cfg.hasGraffitiMural) {
      const mural = new THREE.Mesh(
        new THREE.BoxGeometry(cfg.w * 0.72, Math.min(2.4, cfg.h * 0.52), 0.06),
        graffitiMat,
      );
      mural.position.set(0, Math.min(1.4, cfg.h * 0.3), -cfg.d * 0.5 - 0.02);
      fallbackGroup.add(mural);
    }

    // Pitched terracotta roof with overhanging timber eaves (beiral) & ridge cap (cumeeira), or parapet laje
    if (cfg.hasPitchedRoof !== false) {
      const eaveTrim = new THREE.Mesh(
        new THREE.BoxGeometry(cfg.w + 0.58, 0.14, cfg.d + 0.58),
        woodTrimMat,
      );
      eaveTrim.position.y = cfg.h - 0.02;
      fallbackGroup.add(eaveTrim);

      const roofH = Math.min(2.25, cfg.w * 0.22);
      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(Math.max(cfg.w, cfg.d) * 0.77, roofH, 4),
        roofMat,
      );
      roof.position.y = cfg.h + roofH * 0.5 + 0.02;
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      fallbackGroup.add(roof);

      const ridgeCap = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.18, Math.max(cfg.w, cfg.d) * 0.65),
        roofMat,
      );
      ridgeCap.position.y = cfg.h + roofH - 0.02;
      fallbackGroup.add(ridgeCap);
    } else {
      const parapet = new THREE.Mesh(
        new THREE.BoxGeometry(cfg.w + 0.26, 0.28, cfg.d + 0.26),
        frameTrimMat,
      );
      parapet.position.y = cfg.h + 0.1;
      fallbackGroup.add(parapet);
    }

    // Iconic Brazilian blue fiberglass rooftop water tank (Caixa d'água) + supply pipe + TV antenna
    if (cfg.hasWaterTank) {
      const basePad = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.14, 1.5), frameTrimMat);
      basePad.position.set(cfg.w * 0.25, cfg.h + 0.12, -cfg.d * 0.22);
      fallbackGroup.add(basePad);

      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.74, 0.64, 1.15, 14), waterTankMat);
      tank.position.set(cfg.w * 0.25, cfg.h + 0.72, -cfg.d * 0.22);
      tank.castShadow = true;
      fallbackGroup.add(tank);

      const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.78, 0.12, 14), waterTankMat);
      lid.position.set(cfg.w * 0.25, cfg.h + 1.32, -cfg.d * 0.22);
      fallbackGroup.add(lid);

      // Rooftop Yagi TV Antenna mast
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, 1.65, 6), frameTrimMat);
      mast.position.set(-cfg.w * 0.26, cfg.h + 1.1, -cfg.d * 0.18);
      fallbackGroup.add(mast);

      const crossbar = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.03, 0.03), frameTrimMat);
      crossbar.position.set(-cfg.w * 0.26, cfg.h + 1.78, -cfg.d * 0.18);
      fallbackGroup.add(crossbar);
    }

    // Recessed Framed Front Door with Stoop & Brass Handle (facing +Z in local space)
    const doorstep = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.12, 0.68), frameTrimMat);
    doorstep.position.set(0, 0.06, cfg.d * 0.5 + 0.32);
    fallbackGroup.add(doorstep);

    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.48, 2.34, 0.1), frameTrimMat);
    doorFrame.position.set(0, 1.22, cfg.d * 0.5 + 0.03);
    fallbackGroup.add(doorFrame);

    const door = new THREE.Mesh(new THREE.BoxGeometry(1.26, 2.22, 0.14), woodTrimMat);
    door.position.set(0, 1.18, cfg.d * 0.5 + 0.05);
    fallbackGroup.add(door);

    const knob = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.25, metalness: 0.85 }),
    );
    knob.position.set(0.46, 1.12, cfg.d * 0.5 + 0.14);
    fallbackGroup.add(knob);

    // Front Porch Terracotta Awning (Varanda) on residential homes
    if (cfg.hasPorch) {
      const awning = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.12, 1.38), roofMat);
      awning.position.set(0, 2.68, cfg.d * 0.5 + 0.65);
      awning.rotation.x = 0.22;
      awning.castShadow = true;
      fallbackGroup.add(awning);

      [-1.08, 1.08].forEach((px) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.48, 6), frameTrimMat);
        post.position.set(px, 1.3, cfg.d * 0.5 + 1.18);
        fallbackGroup.add(post);
      });
    }

    [-cfg.w * 0.28, cfg.w * 0.28].forEach((wx) => {
      if (Math.abs(wx) + 0.95 < cfg.w * 0.5) {
        const w1 = new THREE.Mesh(winPaneGeo, windowMat);
        w1.position.set(wx, 2.22, cfg.d * 0.5 + 0.03);
        fallbackGroup.add(w1);
        if (cfg.h > 6.2) {
          const w2 = new THREE.Mesh(winPaneGeo, windowMat);
          w2.position.set(wx, 4.92, cfg.d * 0.5 + 0.03);
          fallbackGroup.add(w2);
        }
      }
    });

    if (cfg.d >= 8.5) {
      const wSideL = new THREE.Mesh(winPaneGeo, windowMat);
      wSideL.rotation.y = -Math.PI / 2;
      wSideL.position.set(-cfg.w * 0.5 - 0.03, 2.22, 0);
      fallbackGroup.add(wSideL);

      const wSideR = new THREE.Mesh(winPaneGeo, windowMat);
      wSideR.rotation.y = Math.PI / 2;
      wSideR.position.set(cfg.w * 0.5 + 0.03, 2.22, 0);
      fallbackGroup.add(wSideR);
    }

    // Front yard plastered muro, electric meter, swinging iron gate & doorbell for residential houses
    let gatePivot: THREE.Group | undefined;
    let bellRing: THREE.Mesh | undefined;
    const gateZ = cfg.d * 0.5 + 1.75;

    if (cfg.isCustomer) {
      const muroMat = new THREE.MeshStandardMaterial({ color: 0xe7e5e4, roughness: 0.84 });
      const sideW = Math.max(1.2, cfg.w * 0.5 - 1.15);
      const sideOffset = 1.15 + sideW * 0.5;

      [-sideOffset, sideOffset].forEach((mx) => {
        const muro = new THREE.Mesh(new THREE.BoxGeometry(sideW, 1.42, 0.22), muroMat);
        muro.position.set(mx, 0.71, gateZ);
        muro.castShadow = true;
        group.add(muro);

        const coping = new THREE.Mesh(new THREE.BoxGeometry(sideW + 0.06, 0.09, 0.28), frameTrimMat);
        coping.position.set(mx, 1.44, gateZ);
        group.add(coping);
      });

      // Left & Right Gate Pillars
      [-1.08, 1.08].forEach((px) => {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.62, 0.28), muroMat);
        pillar.position.set(px, 0.81, gateZ);
        pillar.castShadow = true;
        group.add(pillar);

        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.34), frameTrimMat);
        cap.position.set(px, 1.65, gateZ);
        group.add(cap);
      });

      // Electric Meter Box (Relógio de Luz) on left pillar
      const meterBox = new THREE.Mesh(
        new THREE.BoxGeometry(0.26, 0.36, 0.08),
        new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.4, metalness: 0.5 }),
      );
      meterBox.position.set(-1.55, 1.1, gateZ + 0.12);
      group.add(meterBox);

      // Swinging Galvanized Iron Gate pivoted at left pillar (-0.95)
      gatePivot = new THREE.Group();
      gatePivot.position.set(-0.95, 0, gateZ);

      const gateLeaf = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.42, 0.07), gateSlatsMat);
      gateLeaf.position.set(0.95, 0.75, 0);
      gatePivot.add(gateLeaf);

      const gateTopBar = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.07, 0.1), darkIronMat);
      gateTopBar.position.set(0.95, 1.46, 0);
      gatePivot.add(gateTopBar);

      group.add(gatePivot);

      // Doorbell push-button & pulsing halo ring on right pillar
      const bellBtn = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, 0.06, 10),
        new THREE.MeshStandardMaterial({
          color: 0xf59e0b,
          emissive: 0xf59e0b,
          emissiveIntensity: 0.5,
          roughness: 0.3,
        }),
      );
      bellBtn.rotation.x = Math.PI / 2;
      bellBtn.position.set(1.08, 1.24, gateZ + 0.15);
      group.add(bellBtn);

      bellRing = new THREE.Mesh(
        new THREE.RingGeometry(0.08, 0.14, 16),
        new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
        }),
      );
      bellRing.position.set(1.08, 1.24, gateZ + 0.19);
      group.add(bellRing);
    } else if (cfg.id) {
      // Commercial / Restaurant customer entrance doorbell + door pivot
      gatePivot = new THREE.Group();
      gatePivot.position.set(-0.63, 0, cfg.d * 0.5 + 0.08);
      group.add(gatePivot);

      bellRing = new THREE.Mesh(
        new THREE.RingGeometry(0.07, 0.13, 16),
        new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
        }),
      );
      bellRing.position.set(0.92, 1.28, cfg.d * 0.5 + 0.11);
      group.add(bellRing);
    }

    if (cfg.id && gatePivot && bellRing) {
      const standLocalZ = cfg.isCustomer ? gateZ + 0.65 : cfg.d * 0.5 + 0.85;
      const approachX = cfg.x + Math.sin(cfg.yaw) * standLocalZ;
      const approachZ = cfg.z + Math.cos(cfg.yaw) * standLocalZ;
      customerGates.set(cfg.id, {
        pivot: gatePivot,
        bellRing,
        approachX,
        approachZ,
      });
    }

    // Commercial Signboard + Outdoor AC Condenser Box
    if (cfg.signText) {
      const signTex = textures.createSignTexture(
        cfg.signText,
        cfg.signBg || '#1e293b',
        cfg.signFg || '#facc15',
      );
      const signMesh = new THREE.Mesh(
        new THREE.BoxGeometry(Math.min(cfg.w * 0.88, 9.5), 1.45, 0.18),
        new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.4 }),
      );
      signMesh.position.set(0, Math.min(cfg.h - 0.8, 4.2), cfg.d * 0.5 + 0.28);
      group.add(signMesh);

      const acUnit = new THREE.Mesh(
        new THREE.BoxGeometry(0.78, 0.52, 0.34),
        frameTrimMat,
      );
      acUnit.position.set(cfg.w * 0.36, 3.15, cfg.d * 0.5 + 0.18);
      fallbackGroup.add(acUnit);
    }

    if (cfg.kitId) {
      const baseLotW = KIT_LOT_BASE_WIDTH[cfg.kitId] ?? 10.26;
      const maxZRatio = cfg.isCustomer ? 0.90 : 0.98;
      const sx = Math.min(1.26, Math.max(0.72, cfg.w / baseLotW));
      const sz = Math.min(1.22, Math.max(0.68, (cfg.d * maxZRatio) / baseLotW));
      const sy = (sx + sz) * 0.5;
      kitSlots.push({
        id: cfg.kitId,
        rootGroup: group,
        kitSlot,
        fallbackGroup,
        x: cfg.x,
        z: cfg.z,
        scaleX: sx,
        scaleY: sy,
        scaleZ: sz,
        applied: false,
      });
    }

    scene.add(group);

    // Axis-aligned world collider (accounting for 90-deg rotations & customer front walls)
    const rot90 = Math.abs(Math.sin(cfg.yaw)) > 0.7;
    const halfX = (rot90 ? cfg.d : cfg.w) * 0.52;
    const halfZ = (rot90 ? cfg.w : cfg.d) * 0.52;
    const fwdX = Math.sin(cfg.yaw);
    const fwdZ = Math.cos(cfg.yaw);
    const wallExtra = cfg.isCustomer ? 1.85 : 0;

    colliders.push({
      minX: cfg.x - halfX + Math.min(0, fwdX * wallExtra),
      maxX: cfg.x + halfX + Math.max(0, fwdX * wallExtra),
      minZ: cfg.z - halfZ + Math.min(0, fwdZ * wallExtra),
      maxZ: cfg.z + halfZ + Math.max(0, fwdZ * wallExtra),
    });
  };

  // 3. Build All Customer Houses (with district-matched CC0 kit models)
  const morroHouseKits: KitAssetId[] = [
    'kit_res_casa_encosta',
    'kit_res_casa_economica',
    'kit_res_casa_simples_precario',
    'kit_res_casa_simples_regular',
  ];
  const vilaHouseKits: KitAssetId[] = [
    'kit_res_casa_simples',
    'kit_res_casa_simples_b',
    'kit_res_casa_simples_c',
    'kit_res_casa_media',
  ];
  const sobradoKits: KitAssetId[] = [
    'kit_res_casa_sobrado',
    'kit_res_casa_sotao',
    'kit_res_casa_terraco',
    'kit_res_casa_medio_alta',
  ];

  CUSTOMER_HOUSES.forEach((ch, idx) => {
    const isRest = ch.buildingType === 'restaurante';
    const isCom = ch.buildingType === 'comercio';
    const isSob = ch.buildingType === 'sobrado' || ch.buildingType === 'mansao';
    const w = ch.buildingType === 'mansao' ? 15 : isRest || isCom ? 12.5 : 9.5;
    const d = ch.buildingType === 'mansao' ? 12 : 9.0;
    const h = isSob ? 6.8 : isRest ? 5.6 : 4.4;

    let kitId: KitAssetId;
    if (ch.buildingType === 'mansao') {
      kitId = idx % 2 === 0 ? 'kit_res_casa_alto_padrao' : 'kit_res_casa_madeira_sul';
    } else if (isRest || isCom) {
      kitId = idx % 2 === 0 ? 'kit_com_loja_esquina' : 'kit_com_loja_simples';
    } else if (ch.buildingType === 'sobrado') {
      kitId = ch.district === 'morro'
        ? 'kit_res_casa_encosta'
        : sobradoKits[idx % sobradoKits.length];
    } else {
      kitId = ch.district === 'morro'
        ? morroHouseKits[idx % morroHouseKits.length]
        : vilaHouseKits[idx % vilaHouseKits.length];
    }

    addBrazilianBuilding({
      id: ch.id,
      x: ch.houseX,
      z: ch.houseZ,
      w,
      d,
      h,
      yaw: ch.yaw,
      wallColor: ch.wallColor,
      useBrick: ch.district === 'morro' && idx % 2 === 1,
      hasGraffitiMural: ch.district === 'morro' && idx % 3 === 0,
      hasPitchedRoof: ch.buildingType !== 'comercio',
      hasWaterTank: ch.buildingType !== 'mansao',
      hasPorch: ch.buildingType === 'casa' || ch.buildingType === 'sobrado',
      signText: isRest || isCom ? ch.name.toUpperCase() : undefined,
      signBg: isRest ? '#991b1b' : '#1e3a8a',
      signFg: '#fef08a',
      isCustomer: !isRest && !isCom,
      kitId,
    });
  });

  // 4. Build Ambient Neighborhood Buildings
  AMBIENT_BUILDINGS.forEach((b: BuildingBlock, idx: number) => {
    const isMorro = b.x < -145 && b.z < 20;
    let kitId: KitAssetId | undefined;
    if (b.style === 'casa') {
      kitId = isMorro
        ? morroHouseKits[idx % morroHouseKits.length]
        : vilaHouseKits[idx % vilaHouseKits.length];
    } else if (b.style === 'sobrado') {
      kitId = isMorro ? 'kit_res_casa_encosta' : sobradoKits[idx % sobradoKits.length];
    } else if (b.style === 'loja') {
      kitId = idx % 3 === 0 ? 'kit_com_loja_esquina' : idx % 3 === 1 ? 'kit_com_loja_simples' : 'kit_res_predio_economico';
    } else if (b.style === 'predio') {
      const predPool: KitAssetId[] = [
        'kit_res_predio_apartamentos',
        'kit_res_predio_apartamentos_regular',
        'kit_res_predio_apartamentos_precario',
        'kit_res_predio_alto',
      ];
      kitId = predPool[idx % predPool.length];
    } else if (b.style === 'mansao') {
      kitId = idx % 2 === 0 ? 'kit_res_casa_alto_padrao' : 'kit_res_casa_madeira_sul';
    }

    addBrazilianBuilding({
      x: b.x,
      z: b.z,
      w: b.width,
      d: b.depth,
      h: b.height,
      yaw: b.yaw,
      wallColor: b.wallColor,
      useBrick: b.style === 'casa' && idx % 3 === 1,
      hasGraffitiMural: (b.style === 'loja' || b.style === 'casa') && idx % 4 === 2,
      hasPitchedRoof: b.style !== 'predio' && b.style !== 'galpao',
      hasWaterTank: b.hasWaterTank,
      hasPorch: b.style === 'casa' && idx % 2 === 0,
      signText: b.signText,
      signBg: b.style === 'galpao' ? '#ea580c' : '#0f172a',
      signFg: '#f8fafc',
      kitId,
    });
  });

  // 5. Build Special Landmarks (Depósito São Jorge, Postos, Oficinas, Atacadão, Radares)
  // A) Depósito São Jorge (Matriz) at (-124, 88)
  {
    const depotGroup = new THREE.Group();
    depotGroup.position.set(-124, 0, 88);

    // Expanded concrete urban plaza apron flush with terrain connecting straight to Rua das Flores (z=40)
    const yard = new THREE.Mesh(
      new THREE.BoxGeometry(46, 0.03, 62),
      new THREE.MeshStandardMaterial({
        color: 0x9aa3ad,
        map: textures.concreteMap,
        normalMap: textures.concreteNormalMap,
        roughnessMap: textures.concreteRoughnessMap,
        roughness: 0.88,
      }),
    );
    yard.position.set(4, 0.015, -16);
    yard.receiveShadow = true;
    depotGroup.add(yard);

    // Painted parking stripes right next to Rua das Flores entrance
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    for (let sx = -1; sx <= 1; sx++) {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 4.2), stripeMat);
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(10 + sx * 2.8, 0.045, -39);
      depotGroup.add(stripe);
    }

    // Street-facing depot archway / totem sign right beside the Rua das Flores spawn (-114, 42.2)
    const totemPole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.13, 4.6, 8),
      darkIronMat,
    );
    totemPole.position.set(4.5, 2.3, -40.5);
    totemPole.castShadow = true;
    depotGroup.add(totemPole);

    const totemSignTex = textures.createSignTexture('DEPÓSITO SÃO JORGE · GÁS', '#ea580c', '#ffffff');
    const totemBoard = new THREE.Mesh(
      new THREE.BoxGeometry(3.4, 0.95, 0.18),
      new THREE.MeshStandardMaterial({ map: totemSignTex, roughness: 0.35 }),
    );
    totemBoard.position.set(4.5, 4.4, -40.5);
    depotGroup.add(totemBoard);

    // Warehouse building with iconic orange fascia (inspired by Image 1!)
    const whBody = new THREE.Mesh(
      new THREE.BoxGeometry(11, 5.2, 16),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.72 }),
    );
    whBody.position.set(-4.5, 2.6, 0);
    whBody.castShadow = true;
    whBody.receiveShadow = true;
    depotGroup.add(whBody);

    const orangeFascia = new THREE.Mesh(
      new THREE.BoxGeometry(11.8, 1.1, 16.8),
      new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.45 }),
    );
    orangeFascia.position.set(-4.5, 5.5, 0);
    orangeFascia.castShadow = true;
    depotGroup.add(orangeFascia);

    // Roll-up steel doors
    [-4, 4].forEach((dz) => {
      const shutter = new THREE.Mesh(
        new THREE.BoxGeometry(0.15, 3.6, 4.2),
        new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.5, metalness: 0.6 }),
      );
      shutter.position.set(1.05, 1.8, dz);
      depotGroup.add(shutter);
    });

    // Signboard
    const signTex = textures.createSignTexture('DEPÓSITO SÃO JORGE · GÁS P13', '#0f172a', '#f97316');
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 1.4, 11),
      new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.35 }),
    );
    sign.position.set(1.45, 5.5, 0);
    depotGroup.add(sign);

    // Outdoor steel cylinder cage with stacked blue 3D P13 cylinders
    const cageFloor = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 0.18, 6.4),
      darkIronMat,
    );
    cageFloor.position.set(4.5, 0.15, -5.5);
    depotGroup.add(cageFloor);

    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 3; c++) {
        const cyl = createGasCylinderMesh();
        cyl.position.set(3.6 + c * 0.85, 0.24, -7.2 + r * 1.1);
        depotGroup.add(cyl);
      }
    }

    // Glowing cyan/amber loading bay pad on ground
    const padRing = new THREE.Mesh(
      new THREE.RingGeometry(2.6, 3.2, 28),
      new THREE.MeshBasicMaterial({
        color: 0x06b6d4,
        side: THREE.DoubleSide,
      }),
    );
    padRing.rotation.x = -Math.PI / 2;
    padRing.position.set(4.2, 0.04, 3.5);
    depotGroup.add(padRing);

    scene.add(depotGroup);

    colliders.push({
      minX: -124 - 10,
      maxX: -124 + 1.2,
      minZ: 88 - 8.2,
      maxZ: 88 + 8.2,
    });
    // Outdoor steel cylinder cage collider
    colliders.push({
      minX: -124 + 2.4,
      maxX: -124 + 6.6,
      minZ: 88 - 8.7,
      maxZ: 88 - 2.3,
    });
  }

  // B) Gas Stations (Postos de Combustível), Workshops & Wholesale Plant
  WORLD_POIS.forEach((poi) => {
    const gy = groundHeightAt(poi.x, poi.z);

    if (poi.type === 'gas_station') {
      const g = new THREE.Group();
      g.position.set(poi.x, gy, poi.z);

      const stationFallback = new THREE.Group();
      g.add(stationFallback);
      const stationKitSlot = new THREE.Group();
      stationKitSlot.position.set(0, 0, -1.35);
      stationKitSlot.visible = false;
      g.add(stationKitSlot);

      const pad = new THREE.Mesh(
        new THREE.BoxGeometry(16, 0.06, 14),
        new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.8 }),
      );
      pad.position.y = 0.03;
      pad.receiveShadow = true;
      g.add(pad);

      // Canopy roof (PetroBrasil Yellow & Green) — inside procedural fallback
      const canopy = new THREE.Mesh(
        new THREE.BoxGeometry(13, 0.75, 10),
        new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35 }),
      );
      canopy.position.set(0, 4.6, 0);
      canopy.castShadow = true;
      stationFallback.add(canopy);

      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(13.2, 0.3, 10.2),
        new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.4 }),
      );
      trim.position.set(0, 4.15, 0);
      stationFallback.add(trim);

      // 4 Canopy Pillars & 2 Fuel Dispensers
      [
        [-4.5, -3.2],
        [4.5, -3.2],
        [-4.5, 3.2],
        [4.5, 3.2],
      ].forEach(([px, pz]) => {
        const pil = new THREE.Mesh(
          new THREE.CylinderGeometry(0.22, 0.25, 4.2, 10),
          new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 }),
        );
        pil.position.set(px, 2.1, pz);
        pil.castShadow = true;
        stationFallback.add(pil);
      });

      [-2.2, 2.2].forEach((bx) => {
        const pump = new THREE.Mesh(
          new THREE.BoxGeometry(0.9, 1.85, 0.65),
          new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.35 }),
        );
        pump.position.set(bx, 1.0, 0);
        pump.castShadow = true;
        stationFallback.add(pump);
      });

      const refuelRing = new THREE.Mesh(
        new THREE.RingGeometry(2.4, 2.9, 24),
        new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide }),
      );
      refuelRing.rotation.x = -Math.PI / 2;
      refuelRing.position.set(0, 0.58, 3.9);
      g.add(refuelRing);

      kitSlots.push({
        id: 'kit_com_posto_combustivel',
        rootGroup: g,
        kitSlot: stationKitSlot,
        fallbackGroup: stationFallback,
        x: poi.x,
        z: poi.z,
        scaleX: 1.04,
        scaleY: 0.96,
        scaleZ: 0.92,
        applied: false,
      });

      scene.add(g);

      // Fuel pump islands & canopy pillar colliders
      [-2.2, 2.2].forEach((bx) => {
        colliders.push({
          minX: poi.x + bx - 0.55,
          maxX: poi.x + bx + 0.55,
          minZ: poi.z - 0.45,
          maxZ: poi.z + 0.45,
        });
      });
      [
        [-4.5, -3.2],
        [4.5, -3.2],
        [-4.5, 3.2],
        [4.5, 3.2],
      ].forEach(([px, pz]) => {
        circleColliders.push({ x: poi.x + px, z: poi.z + pz, radius: 0.32 });
      });
    } else if (poi.type === 'workshop') {
      addBrazilianBuilding({
        x: poi.x,
        z: poi.z,
        w: 13,
        d: 11,
        h: 5.2,
        yaw: 0,
        wallColor: 0x334155,
        hasPitchedRoof: false,
        hasWaterTank: true,
        signText: poi.name.toUpperCase(),
        signBg: '#ea580c',
        signFg: '#ffffff',
      });

      const repairRing = new THREE.Mesh(
        new THREE.RingGeometry(2.3, 2.8, 24),
        new THREE.MeshBasicMaterial({ color: 0xf97316, side: THREE.DoubleSide }),
      );
      repairRing.rotation.x = -Math.PI / 2;
      repairRing.position.set(poi.x, gy + 0.08, poi.z + 7.5);
      scene.add(repairRing);
    } else if (poi.type === 'wholesale') {
      addBrazilianBuilding({
        x: poi.x,
        z: poi.z,
        w: 20,
        d: 15,
        h: 7.5,
        yaw: 0,
        wallColor: 0xf1f5f9,
        hasPitchedRoof: false,
        hasWaterTank: false,
        signText: 'ATACADÃO DO GÁS · ENVASE',
        signBg: '#1d4ed8',
        signFg: '#facc15',
      });

      // Giant industrial LPG storage sphere beside plant
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(4.2, 20, 16),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3, metalness: 0.5 }),
      );
      sphere.position.set(poi.x - 14, gy + 4.8, poi.z);
      sphere.castShadow = true;
      scene.add(sphere);
      circleColliders.push({ x: poi.x - 14, z: poi.z, radius: 4.3 });

      const buyRing = new THREE.Mesh(
        new THREE.RingGeometry(2.8, 3.4, 24),
        new THREE.MeshBasicMaterial({ color: 0x3b82f6, side: THREE.DoubleSide }),
      );
      buyRing.rotation.x = -Math.PI / 2;
      buyRing.position.set(poi.x, gy + 0.08, poi.z + 10);
      scene.add(buyRing);
    } else if (poi.type === 'speed_camera') {
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.16, 5.2, 8),
        darkIronMat,
      );
      pole.position.set(poi.x + 6.2, gy + 2.6, poi.z);
      pole.castShadow = true;
      scene.add(pole);

      const camBox = new THREE.Mesh(
        new THREE.BoxGeometry(0.65, 0.55, 0.85),
        new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 }),
      );
      camBox.position.set(poi.x + 6.2, gy + 5.1, poi.z);
      scene.add(camBox);
    }
  });

  // 5B. Brazilian Regulatory Traffic Signs (Placas PARE, 40 km/h, Direção)
  const signPlacements: {
    x: number;
    z: number;
    yaw: number;
    kind: 'pare' | 'limite40' | 'siga_esq';
  }[] = [
    { x: -144, z: 46, yaw: 0, kind: 'pare' },
    { x: -108, z: 46, yaw: -Math.PI / 2, kind: 'limite40' },
    { x: -56, z: 34, yaw: Math.PI, kind: 'pare' },
    { x: -44, z: 46, yaw: -Math.PI / 2, kind: 'siga_esq' },
    { x: -56, z: -54, yaw: 0, kind: 'pare' },
    { x: 44, z: -54, yaw: Math.PI / 2, kind: 'limite40' },
    { x: -156, z: -54, yaw: Math.PI / 2, kind: 'siga_esq' },
    { x: -234, z: -66, yaw: 0, kind: 'siga_esq' },
    { x: -234, z: -154, yaw: Math.PI / 2, kind: 'limite40' },
    { x: -144, z: 134, yaw: Math.PI, kind: 'pare' },
    { x: 56, z: 46, yaw: -Math.PI / 2, kind: 'limite40' },
    { x: 144, z: 134, yaw: 0, kind: 'pare' },
    { x: 232, z: -54, yaw: 0, kind: 'limite40' },
    { x: 44, z: -166, yaw: Math.PI, kind: 'siga_esq' },
  ];

  const signBackMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.45,
    metalness: 0.5,
  });
  const signPlateGeo = new THREE.BoxGeometry(0.76, 0.76, 0.035);
  const signPoleGeo = new THREE.CylinderGeometry(0.042, 0.052, 2.75, 8);

  signPlacements.forEach((sp) => {
    const sy = groundHeightAt(sp.x, sp.z);
    const sg = new THREE.Group();
    sg.position.set(sp.x, sy, sp.z);
    sg.rotation.y = sp.yaw;

    const pole = new THREE.Mesh(signPoleGeo, signBackMat);
    pole.position.y = 1.375;
    sg.add(pole);

    const faceTex = textures.getTrafficSignTexture(sp.kind);
    const faceMat = new THREE.MeshStandardMaterial({
      map: faceTex,
      roughness: 0.35,
      metalness: 0.1,
      transparent: true,
      alphaTest: 0.15,
    });
    const plate = new THREE.Mesh(signPlateGeo, [
      signBackMat,
      signBackMat,
      signBackMat,
      signBackMat,
      faceMat,
      signBackMat,
    ]);
    plate.position.set(0, 2.55, 0.04);
    sg.add(plate);

    scene.add(sg);
    circleColliders.push({ x: sp.x, z: sp.z, radius: 0.18 });
  });

  // 5C. Brazilian Urban Landmarks: Praça da Matriz, Igreja São Jorge, Escola Castro Alves, Pontos de Ônibus & Ponte Rio Azul
  const plazaBenches: { x: number; z: number; yaw: number }[] = [];
  // 1) Praça da Matriz (central plaza with tiered fountain, walkways, benches, shade trees & lamps)
  {
    const plazaGroup = new THREE.Group();
    const px = CITY_PARK_RECT.x;
    const pz = CITY_PARK_RECT.z;
    plazaGroup.position.set(px, groundHeightAt(px, pz), pz);

    const lawnMat = new THREE.MeshStandardMaterial({ color: 0x3f7d3a, roughness: 0.94, metalness: 0.02 });
    const plazaBase = new THREE.Mesh(
      new THREE.BoxGeometry(CITY_PARK_RECT.w, 0.08, CITY_PARK_RECT.d),
      lawnMat,
    );
    plazaBase.position.y = 0.04;
    plazaBase.receiveShadow = true;
    plazaGroup.add(plazaBase);

    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      map: textures.sidewalkMap,
      roughness: 0.85,
      metalness: 0.04,
    });
    // Cross-shaped stone walkways & central circular patio
    const walkX = new THREE.Mesh(new THREE.BoxGeometry(CITY_PARK_RECT.w, 0.11, 4.2), stoneMat);
    walkX.position.y = 0.055;
    walkX.receiveShadow = true;
    plazaGroup.add(walkX);

    const walkZ = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.11, CITY_PARK_RECT.d), stoneMat);
    walkZ.position.y = 0.055;
    walkZ.receiveShadow = true;
    plazaGroup.add(walkZ);

    const centerPatio = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 7.4, 0.12, 24), stoneMat);
    centerPatio.position.y = 0.06;
    centerPatio.receiveShadow = true;
    plazaGroup.add(centerPatio);

    // Tiered stone water fountain (Chafariz)
    const basin = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.0, 0.72, 20),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.65 }),
    );
    basin.position.y = 0.42;
    basin.castShadow = true;
    plazaGroup.add(basin);

    const waterDisk = new THREE.Mesh(
      new THREE.CylinderGeometry(2.85, 2.85, 0.08, 20),
      new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.12, metalness: 0.65, envMapIntensity: 1.8 }),
    );
    waterDisk.position.y = 0.75;
    plazaGroup.add(waterDisk);

    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.65, 2.1, 14),
      new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.6 }),
    );
    pillar.position.y = 1.4;
    pillar.castShadow = true;
    plazaGroup.add(pillar);

    const upperBowl = new THREE.Mesh(
      new THREE.CylinderGeometry(1.3, 0.45, 0.45, 16),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 }),
    );
    upperBowl.position.y = 2.45;
    upperBowl.castShadow = true;
    plazaGroup.add(upperBowl);

    const finial = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.15, metalness: 0.4, emissive: 0x0284c7, emissiveIntensity: 0.25 }),
    );
    finial.position.y = 2.95;
    plazaGroup.add(finial);

    // 4 Corner shade trees + wooden benches + warm lamps
    const plazaBenchMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.85 });
    const treeTrunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3728, roughness: 0.92 });
    const treeLeafMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.84 });
    [
      [-11, -10, Math.PI * 0.25],
      [11, -10, -Math.PI * 0.25],
      [-11, 10, Math.PI * 0.75],
      [11, 10, -Math.PI * 0.75],
    ].forEach(([ox, oz, ry]) => {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 3.0, 8), treeTrunkMat);
      trunk.position.set(ox, 1.5, oz);
      trunk.castShadow = true;
      plazaGroup.add(trunk);
      const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(2.4, 2), treeLeafMat);
      crown.position.set(ox, 4.0, oz);
      crown.castShadow = true;
      plazaGroup.add(crown);
      circleColliders.push({ x: px + ox, z: pz + oz, radius: 0.42 });

      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 3.8, 8), darkIronMat);
      lamp.position.set(ox * 0.52, 1.9, oz * 0.52);
      plazaGroup.add(lamp);
      const globe = new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 8), streetLampMat);
      globe.position.set(ox * 0.52, 3.9, oz * 0.52);
      plazaGroup.add(globe);

      const bench = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.48, 0.58), plazaBenchMat);
      bench.position.set(ox * 0.62, 0.32, oz * 0.2);
      bench.rotation.y = ry;
      bench.castShadow = true;
      plazaGroup.add(bench);
      plazaBenches.push({ x: px + ox * 0.62, z: pz + oz * 0.2, yaw: ry });
    });

    scene.add(plazaGroup);
    circleColliders.push({ x: px, z: pz, radius: 3.15 });
  }

  // 2) Igreja São Jorge (Brazilian colonial church with bell tower & golden cross)
  {
    const ch = CITY_LANDMARKS.find((l) => l.kind === 'church');
    if (ch) {
      const g = new THREE.Group();
      g.position.set(ch.x, groundHeightAt(ch.x, ch.z), ch.z);
      const whiteWall = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.78 });
      const blueTrim = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.5 });
      const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.25, metalness: 0.85 });

      const nave = new THREE.Mesh(new THREE.BoxGeometry(9.5, 6.2, 14.5), whiteWall);
      nave.position.y = 3.1;
      nave.castShadow = true;
      nave.receiveShadow = true;
      g.add(nave);

      const roof = new THREE.Mesh(new THREE.ConeGeometry(8.8, 2.8, 4), roofMat);
      roof.position.y = 7.5;
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(0.95, 1, 1.38);
      roof.castShadow = true;
      g.add(roof);

      const tower = new THREE.Mesh(new THREE.BoxGeometry(3.2, 12.2, 3.2), whiteWall);
      tower.position.set(0, 6.1, 6.0);
      tower.castShadow = true;
      g.add(tower);

      const spire = new THREE.Mesh(new THREE.ConeGeometry(2.45, 3.2, 4), blueTrim);
      spire.position.set(0, 13.7, 6.0);
      spire.rotation.y = Math.PI / 4;
      spire.castShadow = true;
      g.add(spire);

      // Golden cross atop bell tower
      const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.9, 0.18), goldMat);
      crossV.position.set(0, 15.9, 6.0);
      g.add(crossV);
      const crossH = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.18, 0.18), goldMat);
      crossH.position.set(0, 16.25, 6.0);
      g.add(crossH);

      // Colonial blue front door & steps
      const door = new THREE.Mesh(new THREE.BoxGeometry(2.2, 3.4, 0.2), blueTrim);
      door.position.set(0, 1.9, 7.62);
      g.add(door);
      const step = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.28, 1.2), frameTrimMat);
      step.position.set(0, 0.14, 7.85);
      g.add(step);

      scene.add(g);
      colliders.push({
        minX: ch.x - 5.1,
        maxX: ch.x + 5.1,
        minZ: ch.z - 7.5,
        maxZ: ch.z + 7.9,
      });
    }
  }

  // 3) Escola Municipal Castro Alves (school building + mini sports court + flagpole)
  {
    const sc = CITY_LANDMARKS.find((l) => l.kind === 'school');
    if (sc) {
      addBrazilianBuilding({
        x: sc.x,
        z: sc.z,
        w: 17,
        d: 10,
        h: 5.4,
        yaw: 0,
        wallColor: 0xfef3c7,
        hasPitchedRoof: false,
        hasWaterTank: true,
        signText: 'ESCOLA MUNICIPAL CASTRO ALVES',
        signBg: '#1e3a8a',
        signFg: '#fde047',
      });

      const courtMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.78 });
      const court = new THREE.Mesh(new THREE.BoxGeometry(14, 0.08, 8.5), courtMat);
      court.position.set(sc.x, groundHeightAt(sc.x, sc.z) + 0.04, sc.z + 10.5);
      court.receiveShadow = true;
      scene.add(court);

      const courtLine = new THREE.Mesh(
        new THREE.BoxGeometry(13.2, 0.095, 0.16),
        new THREE.MeshBasicMaterial({ color: 0xffffff }),
      );
      courtLine.position.set(sc.x, groundHeightAt(sc.x, sc.z) + 0.05, sc.z + 10.5);
      scene.add(courtLine);

      // Flagpole with Brazilian-inspired green/yellow banner
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 6.2, 8), frameTrimMat);
      pole.position.set(sc.x - 9.8, groundHeightAt(sc.x, sc.z) + 3.1, sc.z + 6.5);
      scene.add(pole);
      const flag = new THREE.Mesh(
        new THREE.BoxGeometry(1.7, 1.05, 0.05),
        new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.75 }),
      );
      flag.position.set(sc.x - 8.9, groundHeightAt(sc.x, sc.z) + 5.6, sc.z + 6.5);
      scene.add(flag);
      const diamond = new THREE.Mesh(
        new THREE.BoxGeometry(0.75, 0.55, 0.07),
        new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.6 }),
      );
      diamond.position.set(sc.x - 8.9, groundHeightAt(sc.x, sc.z) + 5.6, sc.z + 6.5);
      scene.add(diamond);
      circleColliders.push({ x: sc.x - 9.8, z: sc.z + 6.5, radius: 0.25 });
    }
  }

  // 4) 3 Pontos de Ônibus (covered shelters with glass back, bench & ÔNIBUS sign)
  {
    const busStops = CITY_LANDMARKS.filter((l) => l.kind === 'bus_stop');
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.42,
      roughness: 0.12,
      metalness: 0.35,
    });
    const busTex = textures.createSignTexture('ÔNIBUS', '#1d4ed8', '#ffffff');
    const busSignMat = new THREE.MeshStandardMaterial({ map: busTex, roughness: 0.35 });
    busStops.forEach((bs) => {
      const g = new THREE.Group();
      const sy = groundHeightAt(bs.x, bs.z);
      g.position.set(bs.x, sy, bs.z);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.14, 1.75), darkIronMat);
      roof.position.set(0, 2.55, 0);
      roof.castShadow = true;
      g.add(roof);
      const backGlass = new THREE.Mesh(new THREE.BoxGeometry(3.5, 2.1, 0.08), glassMat);
      backGlass.position.set(0, 1.35, 0.72);
      g.add(backGlass);
      [-1.7, 1.7].forEach((px) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 2.55, 8), darkIronMat);
        post.position.set(px, 1.275, 0.72);
        g.add(post);
      });
      const bench = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.44, 0.45), woodTrimMat);
      bench.position.set(0, 0.38, 0.35);
      g.add(bench);
      const signPlate = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.48, 0.12), busSignMat);
      signPlate.position.set(1.9, 2.85, -0.35);
      g.add(signPlate);
      scene.add(g);
    });
  }

  // 5) Ponte Rio Azul (traversable concrete bridge deck, guardrails & piers across east river channel)
  {
    const bridgeDeckMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      normalMap: textures.concreteNormalMap,
      roughness: 0.85,
      metalness: 0.08,
    });
    const brGroup = new THREE.Group();
    brGroup.position.set(310, 0, -60);
    // Support slab under road
    const slab = new THREE.Mesh(new THREE.BoxGeometry(74, 0.6, 15.2), bridgeDeckMat);
    slab.position.set(0, -0.27, 0);
    slab.receiveShadow = true;
    brGroup.add(slab);
    // Guardrails on north and south edges
    [-7.1, 7.1].forEach((gz) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(74, 1.05, 0.42), bridgeDeckMat);
      rail.position.set(0, 0.52, gz);
      rail.castShadow = true;
      brGroup.add(rail);
      colliders.push({
        minX: 310 - 37,
        maxX: 310 + 37,
        minZ: -60 + gz - 0.28,
        maxZ: -60 + gz + 0.28,
      });
    });
    // Bridge concrete piers reaching into river bed
    [-22, 0, 22].forEach((px) => {
      [-5.2, 5.2].forEach((pz) => {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(2.6, 4.5, 2.2), bridgeDeckMat);
        pier.position.set(px, -2.55, pz);
        brGroup.add(pier);
      });
    });
    // Bridge entrance green/white sign
    const brSignTex = textures.createSignTexture('PONTE RIO AZUL', '#15803d', '#ffffff');
    const brSign = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 0.82, 0.14),
      new THREE.MeshStandardMaterial({ map: brSignTex, roughness: 0.35 }),
    );
    brSign.position.set(-34, 4.4, 7.2);
    brGroup.add(brSign);
    const brPole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 4.6, 8), darkIronMat);
    brPole.position.set(-34, 2.3, 7.2);
    brGroup.add(brPole);
    scene.add(brGroup);

    // 6) Ponte Nova Esperança (second traversable bridge at z = 140 across east river channel)
    const brNova = new THREE.Group();
    brNova.position.set(310, 0, 140);
    const slabN = new THREE.Mesh(new THREE.BoxGeometry(74, 0.6, 15.2), bridgeDeckMat);
    slabN.position.set(0, -0.27, 0);
    slabN.receiveShadow = true;
    brNova.add(slabN);
    [-7.1, 7.1].forEach((gz) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(74, 1.05, 0.42), bridgeDeckMat);
      rail.position.set(0, 0.52, gz);
      rail.castShadow = true;
      brNova.add(rail);
      colliders.push({
        minX: 310 - 37,
        maxX: 310 + 37,
        minZ: 140 + gz - 0.28,
        maxZ: 140 + gz + 0.28,
      });
    });
    [-22, 0, 22].forEach((px) => {
      [-5.2, 5.2].forEach((pz) => {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(2.6, 4.5, 2.2), bridgeDeckMat);
        pier.position.set(px, -2.55, pz);
        brNova.add(pier);
      });
    });
    const brNovaSignTex = textures.createSignTexture('PONTE NOVA ESPERANÇA', '#15803d', '#ffffff');
    const brNovaSign = new THREE.Mesh(
      new THREE.BoxGeometry(5.0, 0.82, 0.14),
      new THREE.MeshStandardMaterial({ map: brNovaSignTex, roughness: 0.35 }),
    );
    brNovaSign.position.set(-34, 4.4, 7.2);
    brNova.add(brNovaSign);
    const brNovaPole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 4.6, 8), darkIronMat);
    brNovaPole.position.set(-34, 2.3, 7.2);
    brNova.add(brNovaPole);
    scene.add(brNova);

    // 7) Passarela Rodoviária pedestrian overpass over Rodovia BR-116 at (240, 0, -10)
    const overpass = new THREE.Group();
    overpass.position.set(240, 0, -10);
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.65 });
    const deck = new THREE.Mesh(new THREE.BoxGeometry(24, 0.48, 3.2), bridgeDeckMat);
    deck.position.set(0, 5.8, 0);
    deck.castShadow = true;
    overpass.add(deck);
    [-1.48, 1.48].forEach((gz) => {
      const fence = new THREE.Mesh(
        new THREE.BoxGeometry(24, 1.35, 0.14),
        new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4, metalness: 0.45 }),
      );
      fence.position.set(0, 6.72, gz);
      overpass.add(fence);
    });
    [-11.2, 11.2].forEach((px) => {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 6.0, 1.4), bridgeDeckMat);
      pillar.position.set(px, 3.0, 0);
      pillar.castShadow = true;
      overpass.add(pillar);
      const stair = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.4, 2.4), steelMat);
      stair.position.set(px + (px < 0 ? -3.4 : 3.4), 2.8, 2.8);
      stair.rotation.z = px < 0 ? 0.68 : -0.68;
      overpass.add(stair);
      colliders.push({ minX: 240 + px - 0.7, maxX: 240 + px + 0.7, minZ: -10 - 0.8, maxZ: -10 + 0.8 });
    });
    scene.add(overpass);

    // 8) Depósito São Jorge Garagem Coberta (visible starter pickup bay!)
    const garGroup = new THREE.Group();
    garGroup.position.set(DEPOT_GARAGE_X, 0, DEPOT_GARAGE_Z);
    const padMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.88,
      metalness: 0.05,
    });
    const pad = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.08, 9.6), padMat);
    pad.position.set(0, 0.04, 0);
    pad.receiveShadow = true;
    garGroup.add(pad);

    // Painted yellow bay stripes
    const yellowLineMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    [-2.5, 2.5].forEach((lx) => {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 7.6), yellowLineMat);
      line.rotation.x = -Math.PI / 2;
      line.position.set(lx, 0.09, -0.3);
      garGroup.add(line);
    });

    // 4 steel pillars + pitched corrugated green roof (open North facing Rua das Flores!)
    const garRoofMat = new THREE.MeshStandardMaterial({ color: 0x065f46, roughness: 0.45, metalness: 0.35 });
    [
      [-3.8, -4.3],
      [3.8, -4.3],
      [-3.8, 4.3],
      [3.8, 4.3],
    ].forEach(([px, pz]) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, 3.8, 0.28), darkIronMat);
      post.position.set(px, 1.9, pz);
      post.castShadow = true;
      garGroup.add(post);
      colliders.push({
        minX: DEPOT_GARAGE_X + px - 0.22,
        maxX: DEPOT_GARAGE_X + px + 0.22,
        minZ: DEPOT_GARAGE_Z + pz - 0.22,
        maxZ: DEPOT_GARAGE_Z + pz + 0.22,
      });
    });
    const roof = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.24, 10.2), garRoofMat);
    roof.position.set(0, 3.92, 0);
    roof.castShadow = true;
    garGroup.add(roof);

    // Back wall of garage bay (South side, keeps North open for smooth drive-out!)
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(8.0, 3.6, 0.3), bridgeDeckMat);
    backWall.position.set(0, 1.8, 4.5);
    backWall.castShadow = true;
    garGroup.add(backWall);
    colliders.push({
      minX: DEPOT_GARAGE_X - 4.0,
      maxX: DEPOT_GARAGE_X + 4.0,
      minZ: DEPOT_GARAGE_Z + 4.25,
      maxZ: DEPOT_GARAGE_Z + 4.75,
    });

    // Fascia sign ("GARAGEM · FROTA") clearly readable from Rua das Flores spawn
    const garSignTex = textures.createSignTexture('GARAGEM · FROTA', '#065f46', '#fde047');
    const garSign = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 0.85, 0.16),
      new THREE.MeshStandardMaterial({ map: garSignTex, roughness: 0.35 }),
    );
    garSign.position.set(0, 4.28, -5.05);
    garGroup.add(garSign);

    // Warm overhead garage bay lamp + subtle point light
    const bayBulb = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 0.1, 0.28),
      new THREE.MeshStandardMaterial({ color: 0xfef3c7, emissive: 0xfde68a, emissiveIntensity: 1.3 }),
    );
    bayBulb.position.set(0, 3.74, -0.2);
    garGroup.add(bayBulb);

    // Stacked blue P13 cylinders & orange safety cones framing the garage corner
    [
      [-3.1, 3.2],
      [-2.5, 3.2],
      [3.1, 3.2],
      [2.5, 3.2],
    ].forEach(([cx, cz]) => {
      const cyl = createGasCylinderMesh();
      cyl.position.set(cx, 0.08, cz);
      garGroup.add(cyl);
    });
    const coneMatG = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.55 });
    [
      [-3.3, -4.7],
      [3.3, -4.7],
    ].forEach(([cx, cz]) => {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.62, 10), coneMatG);
      cone.position.set(cx, 0.35, cz);
      cone.castShadow = true;
      garGroup.add(cone);
    });
    scene.add(garGroup);

    // 9) Av. Central Royal Palm Trees (palmeiras imperiais) median (z = -60, skipping intersections)
    const palmPositions: [number, number][] = [];
    for (let px = -132; px <= 132; px += 22) {
      if (Math.abs(px - -50) < 12 || Math.abs(px - 0) < 12 || Math.abs(px - 50) < 12) continue;
      palmPositions.push([px, -60]);
    }
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.32, 9.5, 8);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x78716c, roughness: 0.9 });
    const frondGeo = new THREE.ConeGeometry(2.3, 1.8, 7);
    const frondMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.8 });
    const islandGeo = new THREE.BoxGeometry(8.5, 0.22, 1.4);
    const islandMat = new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.9 });

    const trunksIM = new THREE.InstancedMesh(trunkGeo, trunkMat, palmPositions.length);
    const frondsIM = new THREE.InstancedMesh(frondGeo, frondMat, palmPositions.length);
    const islandsIM = new THREE.InstancedMesh(islandGeo, islandMat, palmPositions.length);
    const dummyM = new THREE.Matrix4();
    palmPositions.forEach(([px, pz], idx) => {
      dummyM.makeTranslation(px, 0.11, pz);
      islandsIM.setMatrixAt(idx, dummyM);
      dummyM.makeTranslation(px, 4.75, pz);
      trunksIM.setMatrixAt(idx, dummyM);
      dummyM.makeTranslation(px, 9.6, pz);
      frondsIM.setMatrixAt(idx, dummyM);
      circleColliders.push({ x: px, z: pz, radius: 0.42 });
    });
    trunksIM.castShadow = true;
    frondsIM.castShadow = true;
    scene.add(islandsIM, trunksIM, frondsIM);

    // 10) Instanced Red Fire Hydrants (hidrantes) along major sidewalks
    const hydrantCoords: [number, number][] = [
      [-102, 46.8], [-64, 46.8], [-22, 46.8], [26, 46.8], [76, 46.8],
      [-128, -53.2], [-66, -53.2], [-22, -53.2], [28, -53.2], [86, -53.2],
      [-56.5, 10], [-56.5, -30], [43.5, 10], [43.5, -90], [-143.5, 76],
    ];
    const hydGeo = new THREE.CylinderGeometry(0.14, 0.18, 0.72, 8);
    const hydMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.35 });
    const hydIM = new THREE.InstancedMesh(hydGeo, hydMat, hydrantCoords.length);
    hydrantCoords.forEach(([hx, hz], i) => {
      dummyM.makeTranslation(hx, groundHeightAt(hx, hz) + 0.36, hz);
      hydIM.setMatrixAt(i, dummyM);
      circleColliders.push({ x: hx, z: hz, radius: 0.25 });
    });
    hydIM.castShadow = true;
    scene.add(hydIM);
  }

  // 5D. Legible Brazilian Green/White Street-Name Signs at Major Intersections
  const streetSignBoards: { x: number; z: number; yaw: number; labelA: string; labelB: string }[] = [
    { x: -144.2, z: 33.8, yaw: Math.PI * 0.25, labelA: 'RUA DAS FLORES', labelB: 'AV. SÃO JORGE' },
    { x: -56.4, z: 33.6, yaw: -Math.PI * 0.25, labelA: 'RUA DAS FLORES', labelB: 'AV. BRASIL' },
    { x: -56.4, z: -53.6, yaw: Math.PI * 0.25, labelA: 'AV. CENTRAL', labelB: 'AV. BRASIL' },
    { x: 43.6, z: -53.6, yaw: -Math.PI * 0.25, labelA: 'AV. CENTRAL', labelB: 'AV. PAULISTA SUL' },
    { x: -56.4, z: 133.6, yaw: Math.PI * 0.25, labelA: 'RUA DA PAZ', labelB: 'AV. BRASIL' },
    { x: 56.4, z: -253.6, yaw: -Math.PI * 0.25, labelA: 'AV. DOS IPÊS', labelB: 'AV. PAULISTA SUL' },
    { x: 143.6, z: 33.6, yaw: Math.PI * 0.25, labelA: 'RUA DAS FLORES', labelB: 'AV. INDUSTRIAL' },
    { x: -233.6, z: -66.4, yaw: Math.PI * 0.25, labelA: 'AV. CENTRAL', labelB: 'RUA DA SERRA' },
  ];
  streetSignBoards.forEach((ss) => {
    const sy = groundHeightAt(ss.x, ss.z);
    const sg = new THREE.Group();
    sg.position.set(ss.x, sy, ss.z);
    sg.rotation.y = ss.yaw;

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 3.15, 8), signBackMat);
    pole.position.y = 1.575;
    sg.add(pole);

    const texA = textures.createSignTexture(ss.labelA, '#166534', '#f8fafc');
    const plateA = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, 0.36, 0.06),
      new THREE.MeshStandardMaterial({ map: texA, roughness: 0.35 }),
    );
    plateA.position.set(0.45, 3.05, 0);
    sg.add(plateA);

    const texB = textures.createSignTexture(ss.labelB, '#166534', '#f8fafc');
    const plateB = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, 0.36, 0.06),
      new THREE.MeshStandardMaterial({ map: texB, roughness: 0.35 }),
    );
    plateB.position.set(0, 2.66, 0.45);
    plateB.rotation.y = Math.PI / 2;
    sg.add(plateB);

    scene.add(sg);
    circleColliders.push({ x: ss.x, z: ss.z, radius: 0.14 });
  });

  // 5E. Instanced Parked Cars (tucked against curbs, 2 draw calls) & Municipal Trash Bins (Lixeiras, 1 draw call)
  {
    const parkedSpecs: [number, number, number, number][] = [
      [-86, 36.2, Math.PI / 2, 0xe11d48],
      [-74, 43.8, -Math.PI / 2, 0x2563eb],
      [-32, 36.2, Math.PI / 2, 0xf59e0b],
      [22, 43.8, -Math.PI / 2, 0xf8fafc],
      [-45.8, 12, 0, 0x475569],
      [-54.2, -24, Math.PI, 0x10b981],
      [-28, -55.8, Math.PI / 2, 0x94a3b8],
      [18, -64.2, -Math.PI / 2, 0xdc2626],
      [54.2, -16, Math.PI, 0x3b82f6],
      [54.2, 16, Math.PI, 0xe2e8f0],
      [-145.8, 12, 0, 0x1e293b],
      [-154.2, -18, Math.PI, 0xf97316],
      [-98, 136.2, Math.PI / 2, 0x64748b],
      [-18, 143.8, -Math.PI / 2, 0x0ea5e9],
      [88, 43.8, -Math.PI / 2, 0x334155],
      [154.2, 12, Math.PI, 0xf8fafc],
      [-10, -155.8, Math.PI / 2, 0xb91c1c],
      [96, -164.2, -Math.PI / 2, 0x15803d],
    ];
    const carBodyGeo = new THREE.BoxGeometry(1.78, 0.72, 3.85);
    carBodyGeo.translate(0, 0.56, 0);
    const carBodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.45 });
    const carBodyInst = new THREE.InstancedMesh(carBodyGeo, carBodyMat, parkedSpecs.length);
    const carCabinGeo = new THREE.BoxGeometry(1.52, 0.56, 2.05);
    carCabinGeo.translate(0, 1.18, -0.15);
    const carCabinMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.16, metalness: 0.72 });
    const carCabinInst = new THREE.InstancedMesh(carCabinGeo, carCabinMat, parkedSpecs.length);
    const cDummy = new THREE.Object3D();
    const tmpCol = new THREE.Color();
    parkedSpecs.forEach(([cx, cz, yaw, hex], i) => {
      cDummy.position.set(cx, groundHeightAt(cx, cz), cz);
      cDummy.rotation.set(0, yaw, 0);
      cDummy.scale.setScalar(1);
      cDummy.updateMatrix();
      carBodyInst.setMatrixAt(i, cDummy.matrix);
      carCabinInst.setMatrixAt(i, cDummy.matrix);
      carBodyInst.setColorAt(i, tmpCol.setHex(hex));
    });
    carBodyInst.instanceMatrix.needsUpdate = true;
    carCabinInst.instanceMatrix.needsUpdate = true;
    if (carBodyInst.instanceColor) carBodyInst.instanceColor.needsUpdate = true;
    carBodyInst.castShadow = true;
    carBodyInst.receiveShadow = true;
    carCabinInst.castShadow = true;
    scene.add(carBodyInst);
    scene.add(carCabinInst);

    const binCoords: [number, number][] = [
      [-120, 46.2], [-96, 46.2], [-64, 46.2], [-40, 33.4], [-10, 33.4], [28, 33.4],
      [-56.8, -46], [-43.2, -46], [-24, -52.8], [16, -52.8], [56.8, -46],
      [-143.2, 64], [-143.2, 120], [-82, 133.4], [143.2, 46],
    ];
    const binGeo = new THREE.CylinderGeometry(0.24, 0.21, 0.86, 10);
    binGeo.translate(0, 0.43, 0);
    const binMat = new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.55, metalness: 0.28 });
    const binInst = new THREE.InstancedMesh(binGeo, binMat, binCoords.length);
    binCoords.forEach(([bx, bz], i) => {
      cDummy.position.set(bx, groundHeightAt(bx, bz), bz);
      cDummy.rotation.set(0, 0, 0);
      cDummy.updateMatrix();
      binInst.setMatrixAt(i, cDummy.matrix);
    });
    binInst.instanceMatrix.needsUpdate = true;
    binInst.castShadow = true;
    scene.add(binInst);
  }

  // 6. Concrete Utility Poles (Postes) & Overhead Electrical Wires
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.85 });
  const polePositions: THREE.Vector3[] = [];
  const avenueXs = [-240, -150, -50, 50, 150];
  const streetZs = [-260, -160, -60, 40, 140, 240];

  avenueXs.forEach((px) => {
    streetZs.forEach((pz) => {
      if (px === -240 && pz === 240) return;
      const wx = px + 6.2;
      const wz = pz + 6.2;
      const wy = groundHeightAt(wx, wz);

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.17, 7.2, 8), poleMat);
      pole.position.set(wx, wy + 3.6, wz);
      pole.castShadow = true;
      scene.add(pole);

      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 0.12), poleMat);
      arm.position.set(wx - 0.5, wy + 6.9, wz);
      scene.add(arm);

      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), streetLampMat);
      bulb.position.set(wx - 1.1, wy + 6.75, wz);
      scene.add(bulb);

      polePositions.push(new THREE.Vector3(wx, wy + 6.8, wz));
      circleColliders.push({ x: wx, z: wz, radius: 0.26 });
    });
  });

  // 4. LUZ EMISSIVA & 5. REFLEXOS: Additive radial light pools & wet-asphalt reflection streaks
  const lightPoolGeo = new THREE.PlaneGeometry(14.5, 14.5);
  lightPoolGeo.rotateX(-Math.PI / 2);
  const lightPoolMat = new THREE.MeshBasicMaterial({
    map: textures.lightPoolMap,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const reflectionStreakGeo = new THREE.PlaneGeometry(3.8, 17.5);
  reflectionStreakGeo.rotateX(-Math.PI / 2);
  const reflectionStreakMat = new THREE.MeshBasicMaterial({
    map: textures.reflectionStreakMap,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  polePositions.forEach((pp) => {
    const gy = groundHeightAt(pp.x - 1.1, pp.z);
    const pool = new THREE.Mesh(lightPoolGeo, lightPoolMat);
    pool.position.set(pp.x - 1.1, gy + 0.085, pp.z);
    scene.add(pool);

    const streak = new THREE.Mesh(reflectionStreakGeo, reflectionStreakMat);
    streak.position.set(pp.x - 1.8, gy + 0.09, pp.z);
    scene.add(streak);
  });

  // 10. LUZ VOLUMÉTRICA — Soft Fresnel-faded streetlamp light cones (single shared shader material, InstancedMesh)
  const lampConeGeo = new THREE.ConeGeometry(3.4, 6.7, 12, 1, true);
  lampConeGeo.translate(0, -3.35, 0);
  const lampConeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(0xffd27d) },
      uOpacity: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vec4 mvPos = viewMatrix * worldPos;
        vec3 instNormal = mat3(modelMatrix) * mat3(instanceMatrix) * normal;
        vNormalV = normalize(mat3(viewMatrix) * instNormal);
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
        float edge = pow(abs(dot(vNormalV, vViewDir)), 1.45);
        float vertical = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.85, vUv.y);
        float alpha = edge * vertical * uOpacity;
        if (alpha <= 0.004) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
  const lampConeInst = new THREE.InstancedMesh(lampConeGeo, lampConeMat, polePositions.length);
  const coneDummy = new THREE.Object3D();
  polePositions.forEach((pp, idx) => {
    coneDummy.position.set(pp.x - 1.1, pp.y - 0.05, pp.z);
    coneDummy.rotation.set(0, 0, 0);
    coneDummy.scale.setScalar(1);
    coneDummy.updateMatrix();
    lampConeInst.setMatrixAt(idx, coneDummy.matrix);
  });
  lampConeInst.instanceMatrix.needsUpdate = true;
  lampConeInst.renderOrder = 4;
  lampConeInst.visible = false;
  scene.add(lampConeInst);

  // Build Cinematic Techniques: 1. Procedural Districts, 3. Traffic Lights & Crosswalks, 5. Mirror River, 6. Sky Dome
  const proceduralDistricts = buildProceduralCityDistricts(scene, textures, colliders);
  kitSlots.push(...proceduralDistricts.kitSlots);
  const trafficLights = buildTrafficLightsAndCrosswalks(scene, circleColliders);
  const cityRiver = buildCityRiver(scene, textures);
  const skyDome = buildCinematicSkyDome(scene);
  let cinematicEnabled = true;
  let volumetricEnabled = true;

  // 5D. CC0 Landmark Supermarkets & Non-Blocking Modular Street/Scenic Assets (Mercado, Estacionamento, Praça, Ciclovia, Ferrovia, Pedágio, Ponte Terra)
  {
    const addScenicKitProp = (
      id: KitAssetId,
      x: number,
      z: number,
      yaw = 0,
      scaleX = 1,
      scaleY = 1,
      scaleZ = 1,
      yOffset = 0,
    ) => {
      const root = new THREE.Group();
      root.position.set(x, groundHeightAt(x, z) + yOffset, z);
      root.rotation.y = yaw;
      const slot = new THREE.Group();
      slot.visible = false;
      root.add(slot);
      scene.add(root);
      kitSlots.push({
        id,
        rootGroup: root,
        kitSlot: slot,
        fallbackGroup: null,
        x,
        z,
        scaleX,
        scaleY,
        scaleZ,
        applied: false,
      });
    };

    // 1) Mercado Municipal (-16, -112) & Supermercado Bom Preço (96, -108) — synced with CITY_LANDMARKS
    const markets = [
      { x: -16, z: -112, yaw: 0, label: 'MERCADO MUNICIPAL', bg: '#15803d' },
      { x: 96, z: -108, yaw: 0, label: 'SUPERMERCADO BOM PREÇO', bg: '#b91c1c' },
    ];
    markets.forEach((mk) => {
      addBrazilianBuilding({
        x: mk.x,
        z: mk.z,
        w: 12.2,
        d: 12.2,
        h: 5.4,
        yaw: mk.yaw,
        wallColor: 0xf8fafc,
        hasPitchedRoof: false,
        hasWaterTank: false,
        signText: mk.label,
        signBg: mk.bg,
        signFg: '#fef08a',
        kitId: 'kit_com_mercado',
      });
    });

    // 2) Modular Parking Lots (estacionamento) beside markets & Atacadão
    addScenicKitProp('kit_ruas_estacionamento', -30, -112, 0, 1, 1, 1);
    addScenicKitProp('kit_ruas_estacionamento', 110, -108, 0, 1, 1, 1);
    addScenicKitProp('kit_ruas_estacionamento', 184, 214, Math.PI, 1.15, 1, 1);

    // 3) Neighborhood Modular Plazas (praca) in clear interior block spaces
    addScenicKitProp('kit_ruas_praca', -118, -115, 0, 1.2, 1.2, 1.2);
    addScenicKitProp('kit_ruas_praca', 105, -18, Math.PI / 2, 1.15, 1.15, 1.15);

    // 4) Scenic Bike Lane Strip (ciclovia) parallel to Av. Beira-Rio (x = 270.5, east of asphalt)
    for (let bz = -40; bz <= 40; bz += 10) {
      addScenicKitProp('kit_ruas_ciclovia', 270.5, bz, Math.PI / 2, 1, 1, 1, 0.02);
    }

    // 5) Scenic Northern Railway Corridor + Passagem de Nível at z = -308 (flush across BR-116)
    addScenicKitProp('kit_ruas_passagem_nivel', 240, -308, Math.PI / 2, 1.05, 1.0, 1.0, 0.05);
    addScenicKitProp('kit_ruas_trilho_curva', -131, -308, 0, 1, 1, 1, 0.03);
    for (let rx = -120; rx <= 221; rx += 11) {
      addScenicKitProp('kit_ruas_trilho_reta', rx, -308, 0, 1, 1, 1, 0.03);
    }
    addScenicKitProp('kit_ruas_trilho_curva', 253, -308, Math.PI / 2, 1, 1, 1, 0.03);

    // 6) Highway Toll Plaza (praca_pedagio) straddling Rodovia BR-116 at (240, -210)
    addScenicKitProp('kit_ruas_praca_pedagio', 240, -210, 0, 1.56, 1.15, 1.0, 0.045);

    // 7) Rural Wooden Creek Bridge (ponte_terra) along Estrada da Pedreira (-310, 55)
    addScenicKitProp('kit_ruas_ponte_terra', -310, 55, 0, 1, 1, 1, 0.14);
  }

  // Overhead power cables connecting adjacent poles (authentic Brazilian street silhouette!)
  const wireMat = new THREE.LineBasicMaterial({ color: 0x1e293b, transparent: true, opacity: 0.65 });
  for (let i = 0; i < polePositions.length; i++) {
    for (let j = i + 1; j < polePositions.length; j++) {
      const a = polePositions[i];
      const b = polePositions[j];
      const dist = a.distanceTo(b);
      if (dist > 85 && dist < 112) {
        const mid = a.clone().add(b).multiplyScalar(0.5);
        mid.y -= 1.35; // natural catenary sag
        const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
        const wireGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(8));
        scene.add(new THREE.Line(wireGeo, wireMat));
      }
    }
  }

  // 7. Instanced Realistic Brazilian Trees (Ipê-Amarelo, Flamboyant & Urban Shade Trees)
  const treeCoords: {
    x: number;
    z: number;
    scale: number;
    type: 'ipe' | 'flamboyant' | 'tropical1' | 'tropical2';
  }[] = [];

  for (let x = -340; x <= 320; x += 26) {
    for (let z = -320; z <= 300; z += 26) {
      // Skip if near any road, building or POI
      const nearRoad = ROAD_SEGMENTS.some((s) => {
        const minX = Math.min(s.x1, s.x2) - s.width * 0.92;
        const maxX = Math.max(s.x1, s.x2) + s.width * 0.92;
        const minZ = Math.min(s.z1, s.z2) - s.width * 0.92;
        const maxZ = Math.max(s.z1, s.z2) + s.width * 0.92;
        return x >= minX && x <= maxX && z >= minZ && z <= maxZ;
      });
      const nearCollider = colliders.some(
        (c) => x >= c.minX - 5 && x <= c.maxX + 5 && z >= c.minZ - 5 && z <= c.maxZ + 5,
      );
      const nearPoi = WORLD_POIS.some((p) => Math.hypot(x - p.x, z - p.z) < 18);
      const inRiver = isInRiverChannel(x, z, 7);

      if (!nearRoad && !nearCollider && !nearPoi && !inRiver && Math.random() > 0.32) {
        const rnd = Math.random();
        const treeType =
          rnd > 0.72
            ? 'ipe'
            : rnd > 0.52
              ? 'flamboyant'
              : rnd > 0.26
                ? 'tropical1'
                : 'tropical2';

        treeCoords.push({
          x: x + (Math.random() - 0.5) * 8,
          z: z + (Math.random() - 0.5) * 8,
          scale: 0.9 + Math.random() * 0.45,
          type: treeType,
        });
      }
    }
  }

  if (treeCoords.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.24, 0.38, 3.4, 8);
    trunkGeo.translate(0, 1.7, 0);
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x4a3728,
      roughness: 0.92,
      metalness: 0.05,
    });
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCoords.length);
    trunkInst.castShadow = true;

    // Multi-tiered organic foliage crowns (Upper dome & Lower skirt)
    const crownUpperGeo = new THREE.IcosahedronGeometry(2.1, 2);
    crownUpperGeo.translate(0, 4.6, 0);
    const crownLowerGeo = new THREE.IcosahedronGeometry(2.4, 2);
    crownLowerGeo.scale(1.2, 0.75, 1.2);
    crownLowerGeo.translate(0, 3.3, 0);

    const crownMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.82,
      metalness: 0.04,
    });
    const crownUpperInst = new THREE.InstancedMesh(crownUpperGeo, crownMat, treeCoords.length);
    const crownLowerInst = new THREE.InstancedMesh(crownLowerGeo, crownMat, treeCoords.length);
    crownUpperInst.castShadow = true;
    crownLowerInst.castShadow = true;

    const dummy = new THREE.Object3D();
    const colIpe = new THREE.Color(0xfacc15); // Ipê Amarelo ouro
    const colFlamboyant = new THREE.Color(0xe11d48); // Flamboyant rubro
    const colTrop1 = new THREE.Color(0x15803d); // Verde tropical mata
    const colTrop2 = new THREE.Color(0x166534); // Verde escuro sombra

    treeCoords.forEach((tc, i) => {
      const ty = groundHeightAt(tc.x, tc.z);
      dummy.position.set(tc.x, ty, tc.z);
      dummy.rotation.y = Math.random() * Math.PI * 2;
      dummy.scale.setScalar(tc.scale);
      dummy.updateMatrix();

      trunkInst.setMatrixAt(i, dummy.matrix);
      crownUpperInst.setMatrixAt(i, dummy.matrix);
      crownLowerInst.setMatrixAt(i, dummy.matrix);

      const color =
        tc.type === 'ipe'
          ? colIpe
          : tc.type === 'flamboyant'
            ? colFlamboyant
            : tc.type === 'tropical1'
              ? colTrop1
              : colTrop2;

      crownUpperInst.setColorAt(i, color);
      crownLowerInst.setColorAt(i, color);
      circleColliders.push({ x: tc.x, z: tc.z, radius: 0.45 * tc.scale });
    });

    trunkInst.instanceMatrix.needsUpdate = true;
    crownUpperInst.instanceMatrix.needsUpdate = true;
    crownLowerInst.instanceMatrix.needsUpdate = true;
    if (crownUpperInst.instanceColor) crownUpperInst.instanceColor.needsUpdate = true;
    if (crownLowerInst.instanceColor) crownLowerInst.instanceColor.needsUpdate = true;
    trunkInst.computeBoundingSphere();
    crownUpperInst.computeBoundingSphere();
    crownLowerInst.computeBoundingSphere();

    scene.add(trunkInst);
    scene.add(crownUpperInst);
    scene.add(crownLowerInst);
  }

  // Snapshot procedural city meshes created before dynamic overlays/particles
  const proceduralCityObjects: THREE.Object3D[] = scene.children.filter(
    (obj) => !preProceduralChildren.has(obj),
  );

  // 8. Discrete 3D Floating Delivery Pin & Subtle 3m-diameter Ground Ring
  const beaconGroup = new THREE.Group();
  const beaconCone = new THREE.Mesh(
    new THREE.ConeGeometry(0.36, 0.85, 14),
    new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.92 }),
  );
  beaconCone.rotation.x = Math.PI;
  beaconCone.position.y = 2.05;
  beaconGroup.add(beaconCone);

  const beaconHead = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.92 }),
  );
  beaconHead.position.y = 2.68;
  beaconGroup.add(beaconHead);

  const beaconRing = new THREE.Mesh(
    new THREE.RingGeometry(1.30, 1.52, 28),
    new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  beaconRing.rotation.x = -Math.PI / 2;
  beaconRing.position.y = 0.11;
  beaconGroup.add(beaconRing);
  beaconGroup.visible = false;
  scene.add(beaconGroup);

  // GPS Route Ribbon (0.9m wide 3D street-following path strip along road graph nodes)
  const MAX_GPS_SEGMENTS = 128;
  const gpsPositions = new Float32Array((MAX_GPS_SEGMENTS + 1) * 2 * 3);
  const gpsUvs = new Float32Array((MAX_GPS_SEGMENTS + 1) * 2 * 2);
  const gpsIndices: number[] = [];
  for (let i = 0; i < MAX_GPS_SEGMENTS; i++) {
    const b = i * 2;
    gpsIndices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }
  const gpsGeo = new THREE.BufferGeometry();
  gpsGeo.setAttribute('position', new THREE.BufferAttribute(gpsPositions, 3));
  gpsGeo.setAttribute('uv', new THREE.BufferAttribute(gpsUvs, 2));
  gpsGeo.setIndex(gpsIndices);
  gpsGeo.setDrawRange(0, 0);

  // Procedural scrolling chevron arrow texture so route direction is unmistakable
  const gpsArrowCanvas = document.createElement('canvas');
  gpsArrowCanvas.width = 128;
  gpsArrowCanvas.height = 128;
  const gCtx = gpsArrowCanvas.getContext('2d');
  if (gCtx) {
    gCtx.clearRect(0, 0, 128, 128);
    // Subtle translucent cyan lane backing
    gCtx.fillStyle = 'rgba(14, 165, 233, 0.42)';
    gCtx.fillRect(10, 0, 108, 128);
    // Edge rail highlights
    gCtx.fillStyle = 'rgba(125, 211, 252, 0.72)';
    gCtx.fillRect(10, 0, 7, 128);
    gCtx.fillRect(111, 0, 7, 128);
    // Bold forward-pointing chevron arrow (v increases along route -> points toward -Y/top on UV)
    gCtx.strokeStyle = '#ffffff';
    gCtx.lineWidth = 14;
    gCtx.lineCap = 'round';
    gCtx.lineJoin = 'round';
    gCtx.beginPath();
    gCtx.moveTo(26, 86);
    gCtx.lineTo(64, 34);
    gCtx.lineTo(102, 86);
    gCtx.stroke();
  }
  const gpsArrowTex = new THREE.CanvasTexture(gpsArrowCanvas);
  gpsArrowTex.colorSpace = THREE.SRGBColorSpace;
  gpsArrowTex.wrapS = THREE.ClampToEdgeWrapping;
  gpsArrowTex.wrapT = THREE.RepeatWrapping;

  const gpsLine = new THREE.Mesh(
    gpsGeo,
    new THREE.MeshBasicMaterial({
      map: gpsArrowTex,
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
  ) as unknown as THREE.Line;
  gpsLine.visible = false;
  gpsLine.frustumCulled = false;
  gpsLine.renderOrder = 3;
  scene.add(gpsLine);

  const updateGpsRoute = (
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
    active: boolean,
    routePoints?: [number, number][],
    flatGround = false,
    heightFn?: (x: number, z: number) => number,
  ) => {
    beaconGroup.visible = active && proceduralCityVisible;
    gpsLine.visible = active;
    if (!active) {
      gpsGeo.setDrawRange(0, 0);
      return;
    }

    const ty = heightFn ? heightFn(toX, toZ) : flatGround ? 0.1 : groundHeightAt(toX, toZ);
    beaconGroup.position.set(toX, ty, toZ);

    const rawPts: [number, number][] =
      routePoints && routePoints.length >= 2
        ? routePoints
        : [
            [fromX, fromZ],
            [toX, toZ],
          ];

    // Subdivide segments > 14m so 3D GPS ribbon drapes smoothly over hills and bridge decks
    const densePts: [number, number][] = [rawPts[0]];
    for (let i = 0; i < rawPts.length - 1; i++) {
      const ax = rawPts[i][0];
      const az = rawPts[i][1];
      const bx = rawPts[i + 1][0];
      const bz = rawPts[i + 1][1];
      const segLen = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(1, Math.min(18, Math.ceil(segLen / 14)));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        densePts.push([ax + (bx - ax) * t, az + (bz - az) * t]);
      }
    }

    // Simplify/subsample polyline to fit MAX_GPS_SEGMENTS + 1 vertices cleanly
    const sampled: [number, number][] = [];
    if (densePts.length <= MAX_GPS_SEGMENTS + 1) {
      for (let i = 0; i < densePts.length; i++) {
        sampled.push(densePts[i]);
      }
    } else {
      for (let i = 0; i <= MAX_GPS_SEGMENTS; i++) {
        const idx = Math.round((i / MAX_GPS_SEGMENTS) * (densePts.length - 1));
        sampled.push(densePts[idx]);
      }
    }

    const segCount = Math.max(0, Math.min(MAX_GPS_SEGMENTS, sampled.length - 1));
    if (segCount === 0) {
      gpsGeo.setDrawRange(0, 0);
      return;
    }

    const pos = gpsGeo.attributes.position as THREE.BufferAttribute;
    const uvAttr = gpsGeo.attributes.uv as THREE.BufferAttribute;
    const halfWidth = flatGround || heightFn ? 0.34 : 0.32;
    let arcLen = 0;
    for (let i = 0; i <= segCount; i++) {
      const [cx, cz] = sampled[i];
      if (i > 0) {
        arcLen += Math.hypot(cx - sampled[i - 1][0], cz - sampled[i - 1][1]);
      }
      const prev = sampled[Math.max(0, i - 1)];
      const next = sampled[Math.min(segCount, i + 1)];
      let dx = next[0] - prev[0];
      let dz = next[1] - prev[1];
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
      const nx = -dz * halfWidth;
      const nz = dx * halfWidth;
      const baseH = heightFn ? heightFn(cx, cz) : flatGround ? 0.085 : groundHeightAt(cx, cz);
      const cy = baseH + 0.16;
      pos.setXYZ(i * 2, cx - nx, cy, cz - nz);
      pos.setXYZ(i * 2 + 1, cx + nx, cy, cz + nz);
      const vCoord = arcLen / 3.4;
      uvAttr.setXY(i * 2, 0, vCoord);
      uvAttr.setXY(i * 2 + 1, 1, vCoord);
    }
    pos.needsUpdate = true;
    uvAttr.needsUpdate = true;
    gpsGeo.setDrawRange(0, segCount * 6);
  };

  // 9. PARTÍCULAS GPU — Compact Instanced Rain Streaks strictly around camera (zero CPU loop!)
  const rainCount = 190;
  const baseRainGeo = new THREE.BoxGeometry(0.028, 1.25, 0.028);
  const rainGeo = new THREE.InstancedBufferGeometry();
  rainGeo.index = baseRainGeo.index;
  rainGeo.attributes.position = baseRainGeo.attributes.position;
  rainGeo.attributes.normal = baseRainGeo.attributes.normal;
  rainGeo.instanceCount = rainCount;

  const rainSeeds = new Float32Array(rainCount * 4);
  for (let i = 0; i < rainCount; i++) {
    rainSeeds[i * 4] = (Math.random() - 0.5) * 36; // compact offset X around camera
    rainSeeds[i * 4 + 1] = Math.random() * 22;     // initial phase Y
    rainSeeds[i * 4 + 2] = (Math.random() - 0.5) * 36; // compact offset Z around camera
    rainSeeds[i * 4 + 3] = 0.8 + Math.random() * 0.45; // speed multiplier
  }
  rainGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(rainSeeds, 4));
  baseRainGeo.dispose();

  const rainMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uCamPos: { value: new THREE.Vector3() },
      uColor: { value: new THREE.Color(0xcbd5e1) },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform vec3 uCamPos;
      varying float vFade;
      void main() {
        float boxY = 22.0;
        float relY = mod(aSeed.y - uTime * 27.0 * aSeed.w, boxY);
        vec3 wrapOffset = vec3(
          mod(aSeed.x - uCamPos.x + 18.0, 36.0) - 18.0,
          relY - 4.0,
          mod(aSeed.z - uCamPos.z + 18.0, 36.0) - 18.0
        );
        // Subtle wind slant matching storm direction
        vec3 localPos = position;
        localPos.x += localPos.y * 0.08;
        vec3 worldPos = vec3(uCamPos.x, uCamPos.y, uCamPos.z) + wrapOffset + localPos;
        vFade = smoothstep(0.0, 2.5, relY) * smoothstep(28.0, 22.0, relY);
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vFade;
      void main() {
        float a = 0.48 * vFade;
        if (a <= 0.01) discard;
        gl_FragColor = vec4(uColor, a);
      }
    `,
  });
  const rainMesh = new THREE.Mesh(rainGeo, rainMat);
  rainMesh.frustumCulled = false;
  rainMesh.visible = false;
  rainMesh.renderOrder = 3;
  scene.add(rainMesh);

  // 10. Effekseer-equiv. Zero-GC Pooled ParticleEngine + Instanced Street Props + Dynamic Props
  const particles = new ParticleEngine(scene, 240);
  const dynamicProps = new DynamicPropManager(scene);

  // Instanced urban street furniture (shrubs, yellow bollards, benches — only 3 draw calls!)
  const shrubCoords: [number, number, number][] = [
    [-124, 34.4, 1.0], [-102, 34.4, 0.95], [-84, 34.4, 1.1], [-66, 34.4, 0.9],
    [-122, 46.2, 1.0], [-100, 46.2, 1.1], [-78, 46.2, 0.95], [-40, 34.4, 1.0],
    [-20, 34.4, 1.15], [4, 34.4, 0.95], [26, 34.4, 1.0], [-42, -52.5, 1.1],
    [-18, -52.5, 0.95], [14, -52.5, 1.0], [36, -52.5, 1.1], [68, -52.5, 0.95],
  ];
  const shrubGeo = new THREE.DodecahedronGeometry(0.55, 0);
  const shrubMat = new THREE.MeshStandardMaterial({ color: 0x2f6b2f, roughness: 0.92, metalness: 0.02 });
  const shrubInst = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubCoords.length);
  const propDummy = new THREE.Object3D();
  shrubCoords.forEach(([sx, sz, sc], idx) => {
    propDummy.position.set(sx, groundHeightAt(sx, sz) + 0.36 * sc, sz);
    propDummy.rotation.set(0, idx * 0.9, 0);
    propDummy.scale.set(sc * 1.1, sc * 0.78, sc);
    propDummy.updateMatrix();
    shrubInst.setMatrixAt(idx, propDummy.matrix);
  });
  shrubInst.instanceMatrix.needsUpdate = true;
  shrubInst.castShadow = true;
  shrubInst.receiveShadow = true;
  scene.add(shrubInst);

  const bollardCoords: [number, number][] = [
    [-117.5, 45.8], [-110.5, 45.8], [-109.2, 45.8], [-118.8, 45.8],
    [-55.5, 34.5], [-44.5, 34.5], [-55.5, 45.5], [-44.5, 45.5],
    [-55.5, -54.5], [-44.5, -54.5], [44.5, -54.5], [55.5, -54.5],
  ];
  const bollardGeo = new THREE.CylinderGeometry(0.08, 0.09, 0.85, 8);
  const bollardMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.42, metalness: 0.35 });
  const bollardInst = new THREE.InstancedMesh(bollardGeo, bollardMat, bollardCoords.length);
  bollardCoords.forEach(([bx, bz], idx) => {
    propDummy.position.set(bx, groundHeightAt(bx, bz) + 0.425, bz);
    propDummy.rotation.set(0, 0, 0);
    propDummy.scale.setScalar(1);
    propDummy.updateMatrix();
    bollardInst.setMatrixAt(idx, propDummy.matrix);
  });
  bollardInst.instanceMatrix.needsUpdate = true;
  scene.add(bollardInst);

  const benchCoords: [number, number, number][] = [
    [-98, 33.8, 0], [-70, 33.8, 0], [-14, 33.8, 0], [18, -53.2, 0],
    [-82, -53.2, 0], [34, -66.8, Math.PI],
  ];
  const benchGeo = new THREE.BoxGeometry(1.7, 0.48, 0.56);
  const benchMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.84, metalness: 0.05 });
  const benchInst = new THREE.InstancedMesh(benchGeo, benchMat, benchCoords.length);
  benchCoords.forEach(([bx, bz, yaw], idx) => {
    propDummy.position.set(bx, groundHeightAt(bx, bz) + 0.24, bz);
    propDummy.rotation.set(0, yaw, 0);
    propDummy.scale.setScalar(1);
    propDummy.updateMatrix();
    benchInst.setMatrixAt(idx, propDummy.matrix);
  });
  benchInst.instanceMatrix.needsUpdate = true;
  benchInst.castShadow = true;
  scene.add(benchInst);

  const spawnBurstParticles = (
    x: number,
    y: number,
    z: number,
    colorHex: number,
    count = 12,
  ) => {
    particles.spawnBurst(x, y, z, colorHex, count);
  };

  const spawnExhaustPuff = (
    x: number,
    y: number,
    z: number,
    driftVx: number,
    driftVz: number,
    isThrottling: boolean,
  ) => {
    particles.spawnExhaust(x, y, z, driftVx, driftVz, isThrottling);
  };

  const spawnDustPuff = (
    x: number,
    y: number,
    z: number,
    driftVx: number,
    driftVz: number,
    intensity: number,
  ) => {
    particles.spawnDust(x, y, z, driftVx, driftVz, intensity);
  };

  const updateParticles = (dt: number) => {
    particles.update(dt);
    dynamicProps.update(dt);
  };

  // 11. Pooled Rain Ground Splashes (subtle translucent ripples, asphalt-only!)
  const maxRainSplashes = 28;
  const splashGeo = new THREE.RingGeometry(0.04, 0.19, 10);
  splashGeo.rotateX(-Math.PI / 2); // Lay flat horizontally on ground
  const splashMat = new THREE.MeshBasicMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const splashInst = new THREE.InstancedMesh(splashGeo, splashMat, maxRainSplashes);
  splashInst.frustumCulled = false;
  splashInst.visible = false;
  scene.add(splashInst);

  const splashes: {
    active: boolean;
    x: number;
    y: number;
    z: number;
    life: number;
    maxLife: number;
    maxScale: number;
  }[] = [];
  for (let i = 0; i < maxRainSplashes; i++) {
    splashes.push({
      active: false,
      x: 0,
      y: -100,
      z: 0,
      life: 0,
      maxLife: 0.28,
      maxScale: 1.6,
    });
  }
  const sDummy = new THREE.Object3D();

  // 12. Industrial Smog / Vapor Ground Overlays
  const smogZones = [
    // Gas Stations
    { x: -24, z: 66, radius: 26, color: 0xc8bfaf, baseOpacity: 0.28 }, // Posto PetroBrasil Vila Nova
    { x: 214, z: -105, radius: 36, color: 0xcdbeac, baseOpacity: 0.32 }, // Auto Posto Rodovia BR-116
    // Main Depot & Wholesale
    { x: -124, z: 88, radius: 28, color: 0xc8bcab, baseOpacity: 0.25 }, // Depósito São Jorge
    { x: 184, z: 196, radius: 42, color: 0xbfb3a0, baseOpacity: 0.35 }, // Atacadão do Gás
    // Industrial District Galpões & Factory
    { x: 95, z: 75, radius: 38, color: 0xc4b7a4, baseOpacity: 0.32 },
    { x: 185, z: 85, radius: 40, color: 0xbfae9a, baseOpacity: 0.34 },
    { x: 25, z: 195, radius: 35, color: 0xc5b8a6, baseOpacity: 0.30 },
    { x: 128, z: 105, radius: 36, color: 0xbdaea0, baseOpacity: 0.32 }, // Fábrica de Doces
    { x: 78, z: 166, radius: 32, color: 0xc0b4a2, baseOpacity: 0.30 }, // Oficina Mecânica Industrial
    { x: 135, z: 165, radius: 52, color: 0xb5a794, baseOpacity: 0.36 }, // Centro Distrito Industrial
  ];

  const smogGeo = new THREE.PlaneGeometry(1, 1);
  smogGeo.rotateX(-Math.PI / 2);
  const smogPlanes: {
    mesh: THREE.Mesh;
    baseY: number;
    phase: number;
    baseOpacity: number;
    mat: THREE.MeshBasicMaterial;
  }[] = [];

  smogZones.forEach((zone, idx) => {
    const mat = new THREE.MeshBasicMaterial({
      map: textures.smogHazeMap,
      color: zone.color,
      transparent: true,
      opacity: zone.baseOpacity,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(smogGeo, mat);
    mesh.scale.set(zone.radius * 2, 1, zone.radius * 2);
    const gy = groundHeightAt(zone.x, zone.z) + 0.34;
    mesh.position.set(zone.x, gy, zone.z);
    mesh.renderOrder = 2;
    scene.add(mesh);
    smogPlanes.push({
      mesh,
      baseY: gy,
      phase: idx * 0.9,
      baseOpacity: zone.baseOpacity,
      mat,
    });
  });

  let beaconTime = 0;

  const updateWeatherVisuals = (
    isRaining: boolean,
    nightFactor: number,
    dt: number,
    camPos: THREE.Vector3,
    _smogFactor = 0,
    allowSplashes = true,
    isAsphaltAt?: (x: number, z: number) => boolean,
  ) => {
    beaconTime += dt;
    if (gpsLine.visible) {
      gpsArrowTex.offset.y -= dt * 1.45;
    }
    if (beaconGroup.visible) {
      const bob = Math.sin(beaconTime * 3.6) * 0.2;
      beaconGroup.children[0].position.y = 2.05 + bob;
      beaconGroup.children[0].rotation.y = beaconTime * 1.8;
      beaconGroup.children[1].position.y = 2.68 + bob;
      const ringScale = 1 + Math.sin(beaconTime * 3.6) * 0.08;
      beaconRing.scale.setScalar(ringScale);
    }

    // Wet asphalt puddle mirror sheen during rain (Technique 5: REFLEXOS)
    const targetRoughness = cinematicEnabled
      ? isRaining
        ? 0.16
        : 0.86
      : 0.88;
    asphaltMat.roughness = THREE.MathUtils.lerp(asphaltMat.roughness, targetRoughness, dt * 1.8);
    asphaltMat.envMapIntensity = cinematicEnabled
      ? isRaining
        ? 2.35
        : 0.92
      : 0.35;

    // 4. LUZ EMISSIVA: Warm window, streetlamp glow, additive light pools & wet reflection streaks
    const glowScale = cinematicEnabled ? 1.0 : 0.45;
    windowMat.emissiveIntensity = THREE.MathUtils.lerp(0.06, 1.35, nightFactor) * glowScale;
    streetLampMat.emissiveIntensity = THREE.MathUtils.lerp(0.1, 2.8, nightFactor) * glowScale;
    lightPoolMat.opacity =
      proceduralCityVisible && cinematicEnabled
        ? THREE.MathUtils.lerp(0.0, 0.56, nightFactor) + (isRaining ? 0.1 * nightFactor : 0)
        : 0;
    reflectionStreakMat.opacity =
      proceduralCityVisible && cinematicEnabled && isRaining
        ? THREE.MathUtils.lerp(0.16, 0.62, nightFactor)
        : proceduralCityVisible && cinematicEnabled
          ? THREE.MathUtils.lerp(0.0, 0.18, nightFactor)
          : 0;

    // Volumetric streetlamp cones (active at dusk/night or heavy rain only in legacy procedural mode)
    const coneIntensity =
      proceduralCityVisible && volumetricEnabled && cinematicEnabled
        ? Math.max(nightFactor * 0.22, isRaining ? 0.1 : 0)
        : 0;
    lampConeInst.visible = proceduralCityVisible && coneIntensity > 0.008;
    lampConeMat.uniforms.uOpacity.value = coneIntensity;

    // Update animated procedural buildings & traffic light signals
    proceduralDistricts.updateNightGlow(nightFactor, cinematicEnabled);
    trafficLights.update(dt, nightFactor);

    // GPU-driven rain particle streaks (zero CPU loop!)
    rainMesh.visible = isRaining;
    splashInst.visible = isRaining && allowSplashes;

    if (isRaining) {
      rainMat.uniforms.uTime.value = beaconTime;
      rainMat.uniforms.uCamPos.value.copy(camPos);

      if (allowSplashes) {
        // Spawn new splash impacts strictly on asphalt near camera view
        const newSplashes = 3;
        let spawned = 0;
        for (let i = 0; i < maxRainSplashes && spawned < newSplashes; i++) {
          const sp = splashes[i];
          if (!sp.active) {
            const angle = Math.random() * Math.PI * 2;
            const dist = 1.5 + Math.random() * 14;
            const sx = camPos.x + Math.cos(angle) * dist;
            const sz = camPos.z + Math.sin(angle) * dist;
            const onAsphalt = isAsphaltAt ? isAsphaltAt(sx, sz) : getSurfaceAt(sx, sz) === 'asphalt';
            if (!onAsphalt) continue;
            sp.active = true;
            sp.x = sx;
            sp.z = sz;
            sp.y = (isAsphaltAt ? 0.105 : groundHeightAt(sx, sz) + 0.025);
            sp.life = 0;
            sp.maxLife = 0.20 + Math.random() * 0.12;
            sp.maxScale = 0.9 + Math.random() * 0.6;
            spawned++;
          }
        }
      }

      // Update active splashes
      for (let i = 0; i < maxRainSplashes; i++) {
        const sp = splashes[i];
        if (!sp.active) {
          sDummy.position.set(0, -100, 0);
          sDummy.scale.setScalar(0.001);
          sDummy.updateMatrix();
          splashInst.setMatrixAt(i, sDummy.matrix);
          continue;
        }
        sp.life += dt;
        if (sp.life >= sp.maxLife) {
          sp.active = false;
          continue;
        }
        const progress = sp.life / sp.maxLife;
        // Expand ring outward while fading
        const scale = THREE.MathUtils.lerp(0.2, sp.maxScale, Math.sqrt(progress));
        sDummy.position.set(sp.x, sp.y, sp.z);
        sDummy.rotation.set(0, 0, 0);
        sDummy.scale.set(scale, 1, scale);
        sDummy.updateMatrix();
        splashInst.setMatrixAt(i, sDummy.matrix);
      }
      splashInst.instanceMatrix.needsUpdate = true;
    } else {
      for (let i = 0; i < maxRainSplashes; i++) {
        splashes[i].active = false;
      }
    }

    // Smog planes gentle thermal breathing & drifting in industrial zones
    for (let i = 0; i < smogPlanes.length; i++) {
      const sp = smogPlanes[i];
      sp.mesh.rotation.y = beaconTime * 0.04 + sp.phase;
      sp.mesh.position.y = sp.baseY + Math.sin(beaconTime * 0.45 + sp.phase) * 0.12;
      const rainMult = isRaining ? 1.25 : 1.0;
      sp.mat.opacity = sp.baseOpacity * rainMult * (1 + Math.sin(beaconTime * 0.6 + sp.phase) * 0.12);
    }
  };

  // Gather remaining static street props (excluding ParticleEngine/DynamicPropManager/rain/splashes)
  const keepAlwaysVisible = new Set<THREE.Object3D>([
    terrainMesh,
    realGroundMesh,
    skyDome.mesh,
    beaconGroup,
    gpsLine,
    rainMesh,
    splashInst,
  ]);
  const extraProc = [shrubInst, bollardInst, benchInst, lampConeInst, proceduralDistricts.group, cityRiver.group, trafficLights.group];
  extraProc.forEach((obj) => {
    if (obj && !proceduralCityObjects.includes(obj) && !keepAlwaysVisible.has(obj)) {
      proceduralCityObjects.push(obj);
    }
  });
  let proceduralCityVisible = true;

  const setProceduralCityVisible = (visible: boolean, hideFallbackGround = false) => {
    proceduralCityVisible = visible;
    terrainMesh.visible = visible;
    realGroundMesh.visible = !visible && !hideFallbackGround;
    dynamicProps.setVisible(visible);
    for (let i = 0; i < kitSlots.length; i++) {
      kitSlots[i].rootGroup.visible = visible;
    }
    for (let i = 0; i < proceduralCityObjects.length; i++) {
      const obj = proceduralCityObjects[i];
      if (!obj || keepAlwaysVisible.has(obj)) continue;
      obj.visible = visible;
    }
    smogPlanes.forEach((sp) => {
      sp.mesh.visible = visible;
    });
    if (!visible) {
      beaconGroup.visible = false;
      lampConeInst.visible = false;
      lightPoolMat.opacity = 0;
      reflectionStreakMat.opacity = 0;
    } else {
      proceduralDistricts.group.visible = cinematicEnabled;
      cityRiver.group.visible = cinematicEnabled;
      trafficLights.group.visible = cinematicEnabled;
    }
  };

  // Build O(1) broadphase Spatial Hash Grid after all static buildings/poles/trees are registered
  const spatialGrid = new SpatialHashGrid(24);
  spatialGrid.rebuild(colliders, circleColliders);

  return {
    colliders,
    circleColliders,
    spatialGrid,
    dynamicProps,
    particles,
    customerGates,
    kitSlots,
    plazaBenches,
    asphaltMat,
    dirtMat,
    windowMat,
    streetLampMat,
    beaconGroup,
    beaconRing,
    gpsLine,
    updateGpsRoute,
    setProceduralCityVisible,
    updateWeatherVisuals,
    spawnBurstParticles,
    spawnExhaustPuff,
    spawnDustPuff,
    updateParticles,
    getTrafficSignal: trafficLights.getSignalForApproach,
    updateCinematicEnvironment: (
      camPos: THREE.Vector3,
      time: number,
      nightFactor: number,
      sunsetFactor: number,
      rainFactor: number,
      sunDir: THREE.Vector3,
      zenithCol: THREE.Color,
      horizonCol: THREE.Color,
    ) => {
      skyDome.update(camPos, time, nightFactor, sunsetFactor, rainFactor, sunDir, zenithCol, horizonCol);
      cityRiver.update(time, nightFactor, sunsetFactor, rainFactor, sunDir, horizonCol, zenithCol);
    },
    setCinematicMode: (enabled: boolean) => {
      cinematicEnabled = enabled;
      proceduralDistricts.group.visible = enabled && proceduralCityVisible;
      cityRiver.group.visible = enabled && proceduralCityVisible;
      skyDome.mesh.visible = enabled;
      trafficLights.group.visible = enabled && proceduralCityVisible;

      const ext = textures.externalPbr;
      asphaltMat.normalMap = ext.asfalto?.normalMap ?? textures.asphaltNormalMap;
      asphaltMat.normalScale.set(enabled ? 0.85 : 0.0, enabled ? 0.85 : 0.0);
      asphaltMat.roughnessMap = enabled
        ? (ext.asfalto?.roughnessMap ?? textures.asphaltRoughnessMap)
        : null;
      asphaltMat.needsUpdate = true;

      sidewalkMat.normalMap = ext.calcada?.normalMap ?? textures.sidewalkNormalMap;
      sidewalkMat.normalScale.set(enabled ? 0.9 : 0.0, enabled ? 0.9 : 0.0);
      sidewalkMat.roughnessMap = enabled
        ? (ext.calcada?.roughnessMap ?? textures.sidewalkRoughnessMap)
        : null;
      sidewalkMat.needsUpdate = true;

      brickMat.normalMap = ext.tijolo?.normalMap ?? textures.brickNormalMap;
      brickMat.normalScale.set(enabled ? 0.95 : 0.0, enabled ? 0.95 : 0.0);
      brickMat.roughnessMap = enabled
        ? (ext.tijolo?.roughnessMap ?? textures.brickRoughnessMap)
        : null;
      brickMat.needsUpdate = true;

      roofMat.normalMap = ext.telha?.normalMap ?? textures.roofTileNormalMap;
      roofMat.normalScale.set(enabled ? 0.9 : 0.0, enabled ? 0.9 : 0.0);
      roofMat.roughnessMap = enabled
        ? (ext.telha?.roughnessMap ?? textures.roofTileRoughnessMap)
        : null;
      roofMat.needsUpdate = true;

      if (ext.grama_terra) {
        terrainMat.normalMap = enabled ? ext.grama_terra.normalMap : null;
        terrainMat.normalScale.set(enabled ? 0.65 : 0.0, enabled ? 0.65 : 0.0);
        terrainMat.roughnessMap = enabled ? ext.grama_terra.roughnessMap : null;
        terrainMat.needsUpdate = true;
      }

      wallMatCache.forEach((mat) => {
        mat.normalMap = enabled ? (ext.reboco?.normalMap ?? textures.concreteNormalMap) : null;
        mat.normalScale.set(enabled ? 0.55 : 0, enabled ? 0.55 : 0);
        mat.roughnessMap = enabled ? (ext.reboco?.roughnessMap ?? textures.concreteRoughnessMap) : null;
        mat.needsUpdate = true;
      });

      proceduralDistricts.applyExternalPbr(ext, enabled);

      windowMat.metalness = enabled ? 0.78 : 0.22;
      windowMat.roughness = enabled ? 0.12 : 0.3;
      windowMat.envMapIntensity = enabled ? 1.85 : 0.5;
      if (!enabled) {
        lightPoolMat.opacity = 0;
        reflectionStreakMat.opacity = 0;
        lampConeInst.visible = false;
      }
    },
    applyExternalPbrTextures: (ext: ExternalPbrBundle) => {
      if (ext.asfalto) {
        asphaltMat.map = ext.asfalto.map;
        asphaltMat.normalMap = ext.asfalto.normalMap;
        asphaltMat.normalScale.set(cinematicEnabled ? 0.85 : 0, cinematicEnabled ? 0.85 : 0);
        asphaltMat.roughnessMap = cinematicEnabled ? ext.asfalto.roughnessMap : null;
        asphaltMat.needsUpdate = true;
      }
      if (ext.calcada) {
        sidewalkMat.map = ext.calcada.map;
        sidewalkMat.normalMap = ext.calcada.normalMap;
        sidewalkMat.normalScale.set(cinematicEnabled ? 0.9 : 0, cinematicEnabled ? 0.9 : 0);
        sidewalkMat.roughnessMap = cinematicEnabled ? ext.calcada.roughnessMap : null;
        sidewalkMat.needsUpdate = true;
      }
      if (ext.tijolo) {
        brickMat.map = ext.tijolo.map;
        brickMat.normalMap = ext.tijolo.normalMap;
        brickMat.normalScale.set(cinematicEnabled ? 0.95 : 0, cinematicEnabled ? 0.95 : 0);
        brickMat.roughnessMap = cinematicEnabled ? ext.tijolo.roughnessMap : null;
        brickMat.needsUpdate = true;
      }
      if (ext.telha) {
        roofMat.map = ext.telha.map;
        roofMat.normalMap = ext.telha.normalMap;
        roofMat.normalScale.set(cinematicEnabled ? 0.9 : 0, cinematicEnabled ? 0.9 : 0);
        roofMat.roughnessMap = cinematicEnabled ? ext.telha.roughnessMap : null;
        roofMat.needsUpdate = true;
      }
      if (ext.grama_terra) {
        terrainMat.map = ext.grama_terra.map;
        terrainMat.normalMap = cinematicEnabled ? ext.grama_terra.normalMap : null;
        terrainMat.normalScale.set(cinematicEnabled ? 0.65 : 0, cinematicEnabled ? 0.65 : 0);
        terrainMat.roughnessMap = cinematicEnabled ? ext.grama_terra.roughnessMap : null;
        terrainMat.needsUpdate = true;
      }
      if (ext.reboco) {
        wallMatCache.forEach((mat) => {
          mat.map = ext.reboco!.map;
          mat.normalMap = cinematicEnabled ? ext.reboco!.normalMap : null;
          mat.normalScale.set(cinematicEnabled ? 0.55 : 0, cinematicEnabled ? 0.55 : 0);
          mat.roughnessMap = cinematicEnabled ? ext.reboco!.roughnessMap : null;
          mat.needsUpdate = true;
        });
      }
      proceduralDistricts.applyExternalPbr(ext, cinematicEnabled);
    },
    setPlanarReflection: (enabled: boolean, size = 256) => {
      cityRiver.setPlanarReflection(enabled && cinematicEnabled, size);
    },
    setVolumetricLights: (enabled: boolean) => {
      volumetricEnabled = enabled;
      if (!enabled) {
        lampConeInst.visible = false;
        lampConeMat.uniforms.uOpacity.value = 0;
      }
    },
    setGpuParticles: (enabled: boolean) => {
      particles.setEnabled(enabled);
    },
    dispose: () => {
      particles.dispose();
      cityRiver.dispose();
      rainGeo.dispose();
      rainMat.dispose();
      lampConeGeo.dispose();
      lampConeMat.dispose();
    },
  };
}
