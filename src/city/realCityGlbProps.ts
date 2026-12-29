import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ElevationModel } from './elevationLoader';
import { bakeGlbSceneToGeometry, type SharedGlbAssetLoader } from './glbBuildingCatalog';
import type { OsmCompactDataset, RealCustomerHouse, RealRoadSegment } from './osmTypes';
import type { RealRoadGraph } from './roadGraph';
import type { RealCityCollisionSystem } from './spatialCollision';

export type PropCategory = 'tree' | 'lamp' | 'parked_car' | 'furniture' | 'depot';

interface PropSpec {
  id: string;
  kitAssetId: string;
  filePath: string;
  category: PropCategory;
  baseScale: number;
  rotationY: number;
  centerXZ: boolean;
  poolCapacity: number;
}

const PROP_SPECS: PropSpec[] = [
  // Depot gas station (1 instance at depot)
  {
    id: 'estacao_gas',
    kitAssetId: 'kit_com_estacao_gas',
    filePath: '/assets/models/comercial/estacao_gas.glb',
    category: 'depot',
    baseScale: 2.75,
    rotationY: Math.PI,
    centerXZ: true,
    poolCapacity: 2,
  },
  // Traffic cones flanking depot bay
  {
    id: 'cone_transito',
    kitAssetId: 'kit_prop_cone_transito',
    filePath: '/assets/models/props/cone_transito.glb',
    category: 'depot',
    baseScale: 2.7,
    rotationY: 0,
    centerXZ: true,
    poolCapacity: 8,
  },
  // Brazilian CC0 urban trees
  {
    id: 'ipe_amarelo',
    kitAssetId: 'kit_veg_ipe_amarelo',
    filePath: '/assets/models/vegetacao/ipe_amarelo.glb',
    category: 'tree',
    baseScale: 3.4,
    rotationY: 0,
    centerXZ: true,
    poolCapacity: 90,
  },
  {
    id: 'araucaria',
    kitAssetId: 'kit_veg_araucaria',
    filePath: '/assets/models/vegetacao/araucaria.glb',
    category: 'tree',
    baseScale: 3.5,
    rotationY: 0,
    centerXZ: true,
    poolCapacity: 60,
  },
  {
    id: 'buriti',
    kitAssetId: 'kit_veg_buriti',
    filePath: '/assets/models/vegetacao/buriti.glb',
    category: 'tree',
    baseScale: 3.2,
    rotationY: 0,
    centerXZ: true,
    poolCapacity: 60,
  },
  // Streetlights (arm points +X; yaw places +X toward road center)
  {
    id: 'poste_luz',
    kitAssetId: 'kit_mob_poste_luz',
    filePath: '/assets/models/mobiliario/poste_luz.glb',
    category: 'lamp',
    baseScale: 3.2,
    rotationY: 0,
    centerXZ: false,
    poolCapacity: 80,
  },
  // Urban sidewalk furniture
  {
    id: 'ponto_onibus',
    kitAssetId: 'kit_mob_ponto_onibus',
    filePath: '/assets/models/mobiliario/ponto_onibus.glb',
    category: 'furniture',
    baseScale: 2.85,
    rotationY: Math.PI,
    centerXZ: true,
    poolCapacity: 24,
  },
  {
    id: 'banco_praca',
    kitAssetId: 'kit_mob_banco_praca',
    filePath: '/assets/models/mobiliario/banco_praca.glb',
    category: 'furniture',
    baseScale: 2.3,
    rotationY: Math.PI,
    centerXZ: true,
    poolCapacity: 32,
  },
  {
    id: 'placa_pare',
    kitAssetId: 'kit_mob_placa_pare',
    filePath: '/assets/models/mobiliario/placa_pare.glb',
    category: 'furniture',
    baseScale: 2.7,
    rotationY: Math.PI,
    centerXZ: true,
    poolCapacity: 36,
  },
  {
    id: 'lixeira',
    kitAssetId: 'kit_mob_lixeira',
    filePath: '/assets/models/mobiliario/lixeira.glb',
    category: 'furniture',
    baseScale: 2.1,
    rotationY: Math.PI,
    centerXZ: true,
    poolCapacity: 32,
  },
  // Parked lightweight CC0 vehicles along wide curbs
  {
    id: 'carro',
    kitAssetId: 'kit_vei_carro',
    filePath: '/assets/models/veiculos/carro.glb',
    category: 'parked_car',
    baseScale: 4.1,
    rotationY: Math.PI,
    centerXZ: true,
    poolCapacity: 24,
  },
  {
    id: 'taxi',
    kitAssetId: 'kit_vei_taxi',
    filePath: '/assets/models/veiculos/taxi.glb',
    category: 'parked_car',
    baseScale: 4.1,
    rotationY: Math.PI,
    centerXZ: true,
    poolCapacity: 16,
  },
  {
    id: 'carro_eletrico',
    kitAssetId: 'kit_vei_carro_eletrico',
    filePath: '/assets/models/veiculos/carro_eletrico.glb',
    category: 'parked_car',
    baseScale: 4.1,
    rotationY: Math.PI,
    centerXZ: true,
    poolCapacity: 16,
  },
  {
    id: 'caminhao',
    kitAssetId: 'kit_vei_caminhao',
    filePath: '/assets/models/veiculos/caminhao.glb',
    category: 'parked_car',
    baseScale: 4.2,
    rotationY: Math.PI,
    centerXZ: true,
    poolCapacity: 10,
  },
];

const SPEC_BY_ID = new Map(PROP_SPECS.map((s) => [s.id, s]));

interface PropInstancePlacement {
  specId: string;
  category: PropCategory;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
}

interface PropPoolRuntime {
  spec: PropSpec;
  geometry: THREE.BufferGeometry | null;
  mesh: THREE.InstancedMesh | null;
  loadFailed: boolean;
}

export interface RealCityGlbPropsInput {
  dataset: OsmCompactDataset;
  roadGraph: RealRoadGraph;
  collisionSystem: RealCityCollisionSystem;
  elevation: ElevationModel;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  spawnPos: { x: number; z: number; yaw: number; width: number };
  customers?: RealCustomerHouse[];
  isClearOfAllRoads: (px: number, pz: number, margin: number) => boolean;
  sharedLoader?: SharedGlbAssetLoader;
}

export interface RealCityGlbPropsHandle {
  group: THREE.Group;
  treePositions: [number, number][];
  parkedVehiclesCount: number;
  lampsCount: number;
  furnitureCount: number;
  depotPropsCount: number;
  loadedPropModels: string[];
  failedPropModels: string[];
  relocatedCount: number;
  updateVisible: (
    px: number,
    pz: number,
    treeRadius: number,
    maxTrees: number,
    maxBuildingsHint: number,
    camPosX?: number,
    camPosZ?: number,
    camFwdX?: number,
    camFwdZ?: number,
  ) => void;
  dispose: () => void;
}

async function fetchLocalGlb(loader: GLTFLoader, filePath: string): Promise<GLTF | null> {
  try {
    const head = await fetch(filePath, { method: 'HEAD' });
    const ct = (head.headers.get('content-type') || '').toLowerCase();
    if (!head.ok || ct.includes('text/html')) return null;
    return await new Promise<GLTF>((resolve, reject) => {
      loader.load(filePath, resolve, undefined, reject);
    });
  } catch {
    return null;
  }
}

export async function buildRealCityGlbProps(
  input: RealCityGlbPropsInput,
): Promise<RealCityGlbPropsHandle> {
  const {
    dataset,
    roadGraph,
    collisionSystem,
    elevation,
    bounds,
    spawnPos,
    customers = [],
    isClearOfAllRoads,
    sharedLoader,
  } = input;

  const group = new THREE.Group();
  group.name = 'RealCityGlbProps';

  const placements: PropInstancePlacement[] = [];
  const treePositions: [number, number][] = [];
  let relocatedCount = 0;

  const isNearDropPoint = (px: number, pz: number, minDist: number): boolean => {
    const rSq = minDist * minDist;
    for (let i = 0; i < customers.length; i++) {
      const dx = customers[i].dropX - px;
      const dz = customers[i].dropZ - pz;
      if (dx * dx + dz * dz < rSq) return true;
    }
    return false;
  };

  // --- 1. DEPOT GLB STATION (estacao_gas.glb) & CONES ---
  let depotPropsCount = 0;
  const depotRightX = Math.cos(spawnPos.yaw);
  const depotRightZ = -Math.sin(spawnPos.yaw);
  const depotFwdX = Math.sin(spawnPos.yaw);
  const depotFwdZ = Math.cos(spawnPos.yaw);

  let depotPlaced = false;
  const candidateOffsets = [
    spawnPos.width * 0.5 + 8.2,
    spawnPos.width * 0.5 + 9.5,
  ];
  for (const distOff of candidateOffsets) {
    if (depotPlaced) break;
    for (const side of [1, -1]) {
      const dx = spawnPos.x + depotRightX * distOff * side + depotFwdX * 4.5;
      const dz = spawnPos.z + depotRightZ * distOff * side + depotFwdZ * 4.5;
      if (
        isClearOfAllRoads(dx, dz, 5.8) &&
        !collisionSystem.isInsideRiverWater(dx, dz)
      ) {
        collisionSystem.pruneClearanceZone(dx, dz, 7.6);
        const dy = elevation.sampleTerrainY(dx, dz) - 0.14;
        const faceYaw = Math.atan2(-depotRightX * side, -depotRightZ * side);
        placements.push({
          specId: 'estacao_gas',
          category: 'depot',
          x: Number(dx.toFixed(2)),
          y: dy,
          z: Number(dz.toFixed(2)),
          yaw: faceYaw,
          scale: 1,
        });
        collisionSystem.registerPropCollider('depot_estacao_gas', dx, dz, 5.2, 5.2, faceYaw, dy, 5.1);
        depotPropsCount++;
        depotPlaced = true;
        break;
      }
    }
  }

  // 2 traffic cones safely tucked along curb edge near depot spawn (outside driving lane)
  const coneSideDist = spawnPos.width * 0.5 + 1.05;
  for (const side of [1, -1]) {
    for (const along of [-3.5, 4.5]) {
      const cx = spawnPos.x + depotRightX * coneSideDist * side + depotFwdX * along;
      const cz = spawnPos.z + depotRightZ * coneSideDist * side + depotFwdZ * along;
      if (
        isClearOfAllRoads(cx, cz, 0.35) &&
        !collisionSystem.checkCircle(cx, cz, 0.5) &&
        !collisionSystem.isInsideRiverWater(cx, cz)
      ) {
        placements.push({
          specId: 'cone_transito',
          category: 'depot',
          x: Number(cx.toFixed(2)),
          y: elevation.sampleTerrainY(cx, cz),
          z: Number(cz.toFixed(2)),
          yaw: spawnPos.yaw,
          scale: 1,
        });
        depotPropsCount++;
      }
    }
  }

  // --- 2. BRAZILIAN GLB TREES (Ipê Amarelo, Araucária, Buriti) ---
  const treeGrid = new Map<string, [number, number][]>();
  const TREE_SPECIES = ['ipe_amarelo', 'araucaria', 'buriti'] as const;

  const tryAddTree = (tx: number, tz: number, isRiverside = false) => {
    if (
      tx < bounds.minX + 20 ||
      tx > bounds.maxX - 20 ||
      tz < bounds.minZ + 20 ||
      tz > bounds.maxZ - 20
    ) {
      return;
    }
    if (
      !isClearOfAllRoads(tx, tz, 2.3) ||
      collisionSystem.checkCircle(tx, tz, 2.2) ||
      collisionSystem.isInsideRiverWater(tx, tz) ||
      Math.hypot(tx - spawnPos.x, tz - spawnPos.z) < 9.5
    ) {
      relocatedCount++;
      return;
    }
    const gx = Math.floor(tx / 16);
    const gz = Math.floor(tz / 16);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = treeGrid.get(`${gx + dx}_${gz + dz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          if (Math.hypot(list[i][0] - tx, list[i][1] - tz) < 10.5) return;
        }
      }
    }
    const pt: [number, number] = [Number(tx.toFixed(1)), Number(tz.toFixed(1))];
    treePositions.push(pt);
    const k = `${gx}_${gz}`;
    let arr = treeGrid.get(k);
    if (!arr) {
      arr = [];
      treeGrid.set(k, arr);
    }
    arr.push(pt);

    const idx = treePositions.length - 1;
    const specId = isRiverside
      ? 'buriti'
      : TREE_SPECIES[(idx + Math.abs(Math.floor(tx + tz))) % TREE_SPECIES.length];
    const ty = elevation.sampleTerrainY(tx, tz) - 0.12;
    const yaw = ((idx * 73) % 360) * (Math.PI / 180);
    const scale = 0.86 + ((idx * 17) % 7) * 0.05;

    placements.push({
      specId,
      category: 'tree',
      x: pt[0],
      y: ty,
      z: pt[1],
      yaw,
      scale,
    });
    collisionSystem.registerPropCollider(`tree_${idx}`, pt[0], pt[1], 0.36, 0.36, 0, ty, 3.8);
  };

  (dataset.trees ?? []).forEach(([x, z]) => tryAddTree(x, z, false));
  dataset.areas
    .filter((a) => a[0] === 'park' || a[0] === 'wood' || a[0] === 'scrub')
    .forEach((a) => {
      for (let i = 0; i < a[2].length; i += 2) {
        tryAddTree(a[2][i][0], a[2][i][1], false);
      }
    });
  dataset.areas
    .filter((a) => a[0] === 'river')
    .forEach((a) => {
      for (let i = 0; i < a[2].length; i += 3) {
        const [rx, rz] = a[2][i];
        tryAddTree(rx + 26, rz + 26, true);
      }
    });

  roadGraph.mainSegments
    .filter((s) => !s.isBridge && s.width >= 10 && s.length >= 26)
    .forEach((s, idx) => {
      if (idx % 6 !== 0) return;
      const dx = s.x2 - s.x1;
      const dz = s.z2 - s.z1;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;
      const offset = s.width * 0.5 + 3.4;
      const mx = (s.x1 + s.x2) * 0.5;
      const mz = (s.z1 + s.z2) * 0.5;
      tryAddTree(mx + nx * offset, mz + nz * offset, false);
    });

  // --- 3. STREETLIGHTS & SIDEWALK FURNITURE (ZERO LANE INTRUSION) ---
  let lampsCount = 0;
  let furnitureCount = 0;
  const lampGrid = new Map<string, [number, number][]>();
  const isNearExistingLamp = (lx: number, lz: number, minDist = 34): boolean => {
    const rSq = minDist * minDist;
    const gx = Math.floor(lx / 40);
    const gz = Math.floor(lz / 40);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = lampGrid.get(`${gx + dx}_${gz + dz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          if ((list[i][0] - lx) ** 2 + (list[i][1] - lz) ** 2 < rSq) return true;
        }
      }
    }
    return false;
  };

  const addLampPos = (lx: number, lz: number) => {
    const gx = Math.floor(lx / 40);
    const gz = Math.floor(lz / 40);
    const k = `${gx}_${gz}`;
    let arr = lampGrid.get(k);
    if (!arr) {
      arr = [];
      lampGrid.set(k, arr);
    }
    arr.push([lx, lz]);
  };

  const furnPositions: [number, number][] = [];
  const isNearFurnOrTree = (fx: number, fz: number, minDist = 9.0): boolean => {
    const rSq = minDist * minDist;
    for (let i = 0; i < furnPositions.length; i++) {
      if ((furnPositions[i][0] - fx) ** 2 + (furnPositions[i][1] - fz) ** 2 < rSq) return true;
    }
    for (let i = 0; i < treePositions.length; i++) {
      if ((treePositions[i][0] - fx) ** 2 + (treePositions[i][1] - fz) ** 2 < 16) return true;
    }
    return false;
  };

  roadGraph.mainSegments.forEach((s: RealRoadSegment, idx: number) => {
    if (s.isBridge || s.length < 22 || s.width < 7.5) return;
    const dx = s.x2 - s.x1;
    const dz = s.z2 - s.z1;
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len;
    const uz = dz / len;
    const nx = -uz;
    const nz = ux;
    const halfW = s.width * 0.5;

    // Streetlight outside driving road + inner sidewalk clearance
    if (idx % 3 === 0) {
      const side = idx % 2 === 0 ? 1 : -1;
      const offset = halfW + 1.85;
      const mx = (s.x1 + s.x2) * 0.5 + nx * side * offset;
      const mz = (s.z1 + s.z2) * 0.5 + nz * side * offset;

      if (
        !isNearExistingLamp(mx, mz, 36) &&
        isClearOfAllRoads(mx, mz, 0.95) &&
        !collisionSystem.checkCircle(mx, mz, 0.9) &&
        !collisionSystem.isInsideRiverWater(mx, mz) &&
        Math.hypot(mx - spawnPos.x, mz - spawnPos.z) > 11
      ) {
        addLampPos(mx, mz);
        // Point +X arm toward road center (-nx*side, -nz*side)
        const toRoadX = -nx * side;
        const toRoadZ = -nz * side;
        const lampYaw = Math.atan2(-toRoadZ, toRoadX);
        const ly = elevation.sampleTerrainY(mx, mz) - 0.08;
        placements.push({
          specId: 'poste_luz',
          category: 'lamp',
          x: Number(mx.toFixed(2)),
          y: ly,
          z: Number(mz.toFixed(2)),
          yaw: lampYaw,
          scale: 1,
        });
        collisionSystem.registerPropCollider(`lamp_${lampsCount}`, mx, mz, 0.24, 0.24, 0, ly, 5.2);
        lampsCount++;
      }
    }

    // Selective urban furniture on wide streets (off driving path & clear of drop points)
    if (s.width >= 9.0 && idx % 11 === 0 && !isNearExistingLamp((s.x1 + s.x2) * 0.5, (s.z1 + s.z2) * 0.5, 4)) {
      const side = idx % 2 === 0 ? -1 : 1;
      const swOff = halfW + 2.25;
      const fx = s.x1 + dx * 0.32 + nx * side * swOff;
      const fz = s.z1 + dz * 0.32 + nz * side * swOff;
      if (
        isClearOfAllRoads(fx, fz, 1.05) &&
        !collisionSystem.checkCircle(fx, fz, 1.35) &&
        !collisionSystem.isInsideRiverWater(fx, fz) &&
        !isNearFurnOrTree(fx, fz, 14) &&
        !isNearDropPoint(fx, fz, 9) &&
        Math.hypot(fx - spawnPos.x, fz - spawnPos.z) > 16
      ) {
        const toRoadX = -nx * side;
        const toRoadZ = -nz * side;
        const faceYaw = Math.atan2(toRoadX, toRoadZ);
        const fy = elevation.sampleTerrainY(fx, fz) - 0.06;
        const choice = idx % 4;
        const specId =
          choice === 0
            ? 'ponto_onibus'
            : choice === 1
              ? 'banco_praca'
              : choice === 2
                ? 'lixeira'
                : 'placa_pare';
        const yaw =
          specId === 'placa_pare' ? Math.atan2(-ux, -uz) : faceYaw;
        placements.push({
          specId,
          category: 'furniture',
          x: Number(fx.toFixed(2)),
          y: fy,
          z: Number(fz.toFixed(2)),
          yaw,
          scale: 1,
        });
        furnPositions.push([fx, fz]);
        if (specId === 'ponto_onibus' || specId === 'banco_praca') {
          collisionSystem.registerPropCollider(
            `furn_${furnitureCount}`,
            fx,
            fz,
            specId === 'ponto_onibus' ? 1.55 : 0.85,
            0.55,
            yaw,
            fy,
            2.2,
          );
        }
        furnitureCount++;
      }
    }
  });

  // --- 4. PARKED GLB VEHICLES PARALLEL TO CURBS (OUTSIDE TRAVEL LANES!) ---
  let parkedVehiclesCount = 0;
  const parkedCenters: [number, number][] = [];
  const PARKED_SPECS = ['carro', 'taxi', 'carro_eletrico', 'caminhao'] as const;

  const degMap = new Map<string, number>();
  roadGraph.mainSegments.forEach((s) => {
    const k1 = `${Math.round(s.x1 * 2)}_${Math.round(s.z1 * 2)}`;
    const k2 = `${Math.round(s.x2 * 2)}_${Math.round(s.z2 * 2)}`;
    degMap.set(k1, (degMap.get(k1) ?? 0) + 1);
    degMap.set(k2, (degMap.get(k2) ?? 0) + 1);
  });

  roadGraph.mainSegments.forEach((s: RealRoadSegment, idx: number) => {
    if (s.isBridge || s.width < 9.6 || s.length < 30 || idx % 5 !== 0) return;

    const k1 = `${Math.round(s.x1 * 2)}_${Math.round(s.z1 * 2)}`;
    const k2 = `${Math.round(s.x2 * 2)}_${Math.round(s.z2 * 2)}`;
    if ((degMap.get(k1) ?? 0) >= 3 && s.length < 40) return;
    if ((degMap.get(k2) ?? 0) >= 3 && s.length < 40) return;

    const dx = s.x2 - s.x1;
    const dz = s.z2 - s.z1;
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len;
    const uz = dz / len;
    const nx = -uz;
    const nz = ux;

    const side = idx % 2 === 0 ? 1 : -1;
    // Parked parallel right against curb edge leaving wide >= 6.4m clear drivable roadway
    const parkOff = s.width * 0.5 - 1.15;
    const px = (s.x1 + s.x2) * 0.5 + nx * side * parkOff;
    const pz = (s.z1 + s.z2) * 0.5 + nz * side * parkOff;

    if (
      Math.hypot(px - spawnPos.x, pz - spawnPos.z) < 28 ||
      isNearDropPoint(px, pz, 11) ||
      collisionSystem.checkCircle(px, pz, 1.8) ||
      collisionSystem.isInsideRiverWater(px, pz)
    ) {
      return;
    }

    for (let i = 0; i < parkedCenters.length; i++) {
      if ((parkedCenters[i][0] - px) ** 2 + (parkedCenters[i][1] - pz) ** 2 < 24 * 24) return;
    }

    const specId = idx % 25 === 0 ? 'caminhao' : PARKED_SPECS[parkedVehiclesCount % 3];
    const dirSign = side > 0 ? 1 : -1;
    const yaw = Math.atan2(ux * dirSign, uz * dirSign);
    const py = elevation.sampleTerrainY(px, pz) + 0.22;

    placements.push({
      specId,
      category: 'parked_car',
      x: Number(px.toFixed(2)),
      y: py,
      z: Number(pz.toFixed(2)),
      yaw,
      scale: 1,
    });
    parkedCenters.push([px, pz]);

    const halfD = specId === 'caminhao' ? 2.85 : 1.85;
    collisionSystem.registerPropCollider(
      `parked_veh_${parkedVehiclesCount}`,
      px,
      pz,
      1.02,
      halfD,
      yaw,
      py,
      specId === 'caminhao' ? 2.6 : 1.6,
    );
    parkedVehiclesCount++;
  });

  // --- 5. BAKE USED CC0 GLB PROTOTYPES INTO INSTANCED MESHES (ZERO FALLBACK) ---
  const usedSpecIds = new Set(placements.map((p) => p.specId));
  const activeSpecs = PROP_SPECS.filter((s) => usedSpecIds.has(s.id));

  const sharedMaterial = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.FrontSide,
  });

  const directLoader = sharedLoader ? null : new GLTFLoader();
  const poolsBySpecId = new Map<string, PropPoolRuntime>();
  const loadedPropModels: string[] = [];
  const failedPropModels: string[] = [];

  let cursor = 0;
  const workers = Array.from({ length: Math.min(6, activeSpecs.length) }, async () => {
    while (cursor < activeSpecs.length) {
      const spec = activeSpecs[cursor++];
      let gltf: GLTF | null = null;
      try {
        if (sharedLoader) {
          const rec = await sharedLoader.loadAsset(spec.kitAssetId);
          if (rec && rec.source !== 'procedural' && rec.gltf) {
            gltf = rec.gltf;
          }
        } else if (directLoader) {
          gltf = await fetchLocalGlb(directLoader, spec.filePath);
        }
      } catch (err) {
        console.error(`[RealCityGlbProps] Erro ao carregar ${spec.filePath}:`, err);
      }

      if (!gltf) {
        console.error(
          `[RealCityGlbProps] GLB ausente/inválido (${spec.filePath}) — instâncias omitidas sem placeholder procedural.`,
        );
        failedPropModels.push(spec.id);
        poolsBySpecId.set(spec.id, { spec, geometry: null, mesh: null, loadFailed: true });
        continue;
      }

      const geo = bakeGlbSceneToGeometry(gltf, {
        baseScale: spec.baseScale,
        rotationY: spec.rotationY,
        centerXZ: spec.centerXZ,
      });

      if (!geo) {
        failedPropModels.push(spec.id);
        poolsBySpecId.set(spec.id, { spec, geometry: null, mesh: null, loadFailed: true });
        continue;
      }

      const mesh = new THREE.InstancedMesh(geo, sharedMaterial, spec.poolCapacity);
      mesh.name = `GLB_PROP_${spec.id}`;
      mesh.castShadow = false;
      mesh.receiveShadow = spec.category !== 'tree';
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.visible = false;
      group.add(mesh);

      loadedPropModels.push(spec.id);
      poolsBySpecId.set(spec.id, { spec, geometry: geo, mesh, loadFailed: false });
    }
  });
  await Promise.all(workers);

  // --- 6. FAST SPATIAL BUCKET CULLING (ZERO ALLOC PER FRAME) ---
  const CELL = 64;
  const buckets = new Map<string, number[]>();
  const placementPools: (PropPoolRuntime | null)[] = new Array(placements.length);

  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    placementPools[i] = poolsBySpecId.get(p.specId) ?? null;
    const k = `${Math.floor(p.x / CELL)}_${Math.floor(p.z / CELL)}`;
    let arr = buckets.get(k);
    if (!arr) {
      arr = [];
      buckets.set(k, arr);
    }
    arr.push(i);
  }

  const allPools = Array.from(poolsBySpecId.values()).filter((p) => p.mesh !== null);
  const dummy = new THREE.Object3D();
  const candidates: { idx: number; distSq: number }[] = [];

  let lastPx = NaN;
  let lastPz = NaN;
  let lastMaxTrees = -1;
  let lastHint = -1;
  let lastFwdX = NaN;
  let lastFwdZ = NaN;

  const updateVisible = (
    px: number,
    pz: number,
    treeRadius: number,
    maxTrees: number,
    maxBuildingsHint: number,
    camPosX?: number,
    camPosZ?: number,
    camFwdX?: number,
    camFwdZ?: number,
  ) => {
    const hasCam =
      typeof camPosX === 'number' &&
      typeof camPosZ === 'number' &&
      typeof camFwdX === 'number' &&
      typeof camFwdZ === 'number';
    const fwdDot =
      hasCam && !Number.isNaN(lastFwdX)
        ? camFwdX! * lastFwdX + camFwdZ! * lastFwdZ
        : 1;

    if (
      lastMaxTrees === maxTrees &&
      lastHint === maxBuildingsHint &&
      Math.hypot(px - lastPx, pz - lastPz) < 10 &&
      fwdDot > 0.94
    ) {
      return;
    }
    lastPx = px;
    lastPz = pz;
    lastMaxTrees = maxTrees;
    lastHint = maxBuildingsHint;
    if (hasCam) {
      lastFwdX = camFwdX!;
      lastFwdZ = camFwdZ!;
    }

    // Adaptive budgets aligned with quality tier (low <= 48 buildings, medium <= 62, high > 62)
    const isLow = maxBuildingsHint <= 48;
    const isMed = maxBuildingsHint > 48 && maxBuildingsHint <= 64;

    const treeRad = Math.min(treeRadius, isLow ? 105 : isMed ? 132 : 160);
    const lampRad = isLow ? 90 : isMed ? 120 : 145;
    const carRad = isLow ? 90 : isMed ? 115 : 138;
    const furnRad = isLow ? 82 : isMed ? 105 : 126;

    const capTree = Math.min(maxTrees, isLow ? 52 : isMed ? 100 : 165);
    const capLamp = isLow ? 24 : isMed ? 45 : 72;
    const capCar = isLow ? 14 : isMed ? 26 : 40;
    const capFurn = isLow ? 12 : isMed ? 26 : 42;
    const capDepot = 10;

    const queryRad = Math.max(treeRad, lampRad, carRad, furnRad);
    const minGx = Math.floor((px - queryRad) / CELL);
    const maxGx = Math.floor((px + queryRad) / CELL);
    const minGz = Math.floor((pz - queryRad) / CELL);
    const maxGz = Math.floor((pz + queryRad) / CELL);

    candidates.length = 0;
    for (let gx = minGx; gx <= maxGx; gx++) {
      for (let gz = minGz; gz <= maxGz; gz++) {
        const arr = buckets.get(`${gx}_${gz}`);
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const idx = arr[i];
          const pool = placementPools[idx];
          if (!pool || !pool.mesh) continue;
          const p = placements[idx];
          const dx = p.x - px;
          const dz = p.z - pz;
          const dSq = dx * dx + dz * dz;
          const catRad =
            p.category === 'tree'
              ? treeRad
              : p.category === 'lamp'
                ? lampRad
                : p.category === 'parked_car'
                  ? carRad
                  : p.category === 'depot'
                    ? 165
                    : furnRad;
          if (dSq > catRad * catRad) continue;

          let score = dSq;
          if (hasCam && dSq > 400) {
            const cdx = p.x - camPosX!;
            const cdz = p.z - camPosZ!;
            const cDist = Math.hypot(cdx, cdz) || 1;
            const dot = (cdx * camFwdX! + cdz * camFwdZ!) / cDist;
            if (dot < -0.18 && p.category !== 'depot') continue;
            score = dot > 0.35 ? dSq * 0.72 : dSq * 1.15;
          }
          candidates.push({ idx, distSq: score });
        }
      }
    }

    candidates.sort((a, b) => a.distSq - b.distSq);

    for (let i = 0; i < allPools.length; i++) {
      allPools[i].mesh!.count = 0;
    }

    let cTree = 0;
    let cLamp = 0;
    let cCar = 0;
    let cFurn = 0;
    let cDepot = 0;

    for (let ci = 0; ci < candidates.length; ci++) {
      const p = placements[candidates[ci].idx];
      const pool = placementPools[candidates[ci].idx];
      if (!pool || !pool.mesh) continue;

      if (p.category === 'tree') {
        if (cTree >= capTree) continue;
        cTree++;
      } else if (p.category === 'lamp') {
        if (cLamp >= capLamp) continue;
        cLamp++;
      } else if (p.category === 'parked_car') {
        if (cCar >= capCar) continue;
        cCar++;
      } else if (p.category === 'furniture') {
        if (cFurn >= capFurn) continue;
        cFurn++;
      } else {
        if (cDepot >= capDepot) continue;
        cDepot++;
      }

      const m = pool.mesh;
      if (m.count >= pool.spec.poolCapacity) continue;

      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.set(p.scale, p.scale, p.scale);
      dummy.updateMatrix();
      m.setMatrixAt(m.count++, dummy.matrix);
    }

    for (let i = 0; i < allPools.length; i++) {
      const m = allPools[i].mesh!;
      m.visible = m.count > 0;
      if (m.count > 0) {
        m.instanceMatrix.needsUpdate = true;
      }
    }
  };

  const dispose = () => {
    for (let i = 0; i < allPools.length; i++) {
      allPools[i].geometry?.dispose();
    }
    sharedMaterial.dispose();
  };

  void SPEC_BY_ID;

  return {
    group,
    treePositions,
    parkedVehiclesCount,
    lampsCount,
    furnitureCount,
    depotPropsCount,
    loadedPropModels,
    failedPropModels,
    relocatedCount,
    updateVisible,
    dispose,
  };
}
