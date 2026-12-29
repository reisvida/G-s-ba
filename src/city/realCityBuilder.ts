import * as THREE from 'three';
import type { ElevationModel } from './elevationLoader';
import {
  buildGlbInstancedCity,
  type GlbInstancedCityHandle,
  type SharedGlbAssetLoader,
} from './glbBuildingCatalog';
import {
  OsmCompactDataset,
  RealCustomerHouse,
  RealRoadSegment,
} from './osmTypes';
import { RealRoadGraph } from './roadGraph';
import { RealCityCollisionSystem } from './spatialCollision';
import type { WorldPOI } from '../types/game';

export interface BuiltRealCityScene {
  rootGroup: THREE.Group;
  roadsGroup: THREE.Group;
  buildingsGroup: THREE.Group;
  areasGroup: THREE.Group;
  treesMesh: THREE.InstancedMesh;
  treePositions: [number, number][];
  relocatedPropsCount: number;
  customers: RealCustomerHouse[];
  reachableCustomersCount: number;
  totalCandidateCustomersCount: number;
  depotPos: { x: number; z: number; yaw: number; streetName: string };
  spawnPos: { x: number; z: number; yaw: number; streetName: string };
  realPois: WorldPOI[];
  drawCallsEstimate: number;
  visibleChunks: number;
  totalChunks: number;
  visibleGlbInstances: number;
  loadedGlbPrototypes: number;
  failedGlbPrototypes: number;
  buildingsNearCorridor: number;
  spawnNearestBldgDist: number;
  getSurfaceY: (x: number, z: number) => number;
  updateCulling: (
    px: number,
    pz: number,
    maxDist?: number,
    buildingDist?: number,
    treeRadius?: number,
    maxTrees?: number,
    maxBuildings?: number,
    camPosX?: number,
    camPosZ?: number,
    camFwdX?: number,
    camFwdZ?: number,
  ) => void;
  dispose: () => void;
}

const CLIENT_FIRST_NAMES = [
  'Dona Maria', 'Seu Jorge', 'Dona Lurdes', 'Seu Antônio', 'Dona Fátima',
  'Seu Carlos', 'Dona Tereza', 'Seu Sebastião', 'Dona Aparecida', 'Seu Manoel',
  'Padaria Pão Dourado', 'Mercado Vista Alegre', 'Restaurante Central', 'Oficina do Beto',
];

function pointToSegDist(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return Math.hypot(px - x1, pz - z1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq));
  return Math.hypot(px - (x1 + dx * t), pz - (z1 + dz * t));
}

function pointToSegParam(
  px: number,
  pz: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
): { dist: number; t: number } {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return { dist: Math.hypot(px - x1, pz - z1), t: 0 };
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq));
  return { dist: Math.hypot(px - (x1 + dx * t), pz - (z1 + dz * t)), t };
}

function signedArea2D(pts: [number, number][]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area * 0.5;
}

function createAsphaltTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#3c3e42';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 1600; i++) {
      const x = (i * 73) % 128;
      const y = (i * 41 + Math.floor(i / 128) * 19) % 128;
      const v = 50 + ((i * 29) % 24);
      ctx.fillStyle = `rgb(${v},${v},${v - 1})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function getBarraMansaDistrictInfo(x: number, z: number): {
  district: RealCustomerHouse['district'];
  label: string;
} {
  if (z > 2050) {
    return { district: 'centro', label: 'Centro de Barra Mansa' };
  }
  if (z > 1350 && x > 650) {
    return { district: 'industrial', label: 'Ano Bom' };
  }
  if (z > 820) {
    return { district: 'vila_nova', label: 'Boa Sorte / Beira Rio' };
  }
  if (x < -420) {
    return { district: 'morro', label: 'Vista Alegre Oeste' };
  }
  return { district: 'jardim', label: 'Vista Alegre' };
}

/**
 * Builds the chunked, terrain-draped 3D city of Barra Mansa + Vista Alegre + Rio Paraíba do Sul:
 * - Smoothed two-tier vertex-colored 3D terrain mesh flattened near road corridors
 * - River water surfaces & grass banks
 * - Bridges with elevated decks, concrete guard-rails, and pillars
 * - 220m chunks with merged roads, sidewalks, dashed yellow centerlines
 * - 100% CC0 GLB houses & shops via shared InstancedMesh pools (ZERO procedural box buildings)
 * - Instanced urban trees seated on terrain strictly outside road corridors and rivers
 */
export async function buildRealCityScene(
  dataset: OsmCompactDataset,
  roadGraph: RealRoadGraph,
  collisionSystem: RealCityCollisionSystem,
  elevation: ElevationModel,
  sharedGlbLoader?: SharedGlbAssetLoader,
): Promise<BuiltRealCityScene> {
  const rootGroup = new THREE.Group();
  rootGroup.name = 'RealCity_BarraMansa';

  const roadsGroup = new THREE.Group();
  roadsGroup.name = 'RealRoads';
  rootGroup.add(roadsGroup);

  const buildingsGroup = new THREE.Group();
  buildingsGroup.name = 'RealBuildings';
  rootGroup.add(buildingsGroup);

  const areasGroup = new THREE.Group();
  areasGroup.name = 'RealAreas';
  rootGroup.add(areasGroup);

  const bounds = dataset.meta.bounds ?? { minX: -760, maxX: 2860, minZ: -380, maxZ: 3740 };

  // --- 0. TWO-TIER 3D SMOOTHED TERRAIN ---
  const tMinX = elevation.minX;
  const tMaxX = elevation.maxX;
  const tMinZ = elevation.minZ;
  const tMaxZ = elevation.maxZ;
  const tWidth = tMaxX - tMinX;
  const tDepth = tMaxZ - tMinZ;

  const cBed = new THREE.Color(0x5b6457);
  const cBank = new THREE.Color(0x4c7c3a);
  const cValley = new THREE.Color(0x5d8445);
  const cHill = new THREE.Color(0x768b4b);
  const cPeak = new THREE.Color(0x888454);
  const tmpCol = new THREE.Color();

  const colorForElevation = (vy: number, out: THREE.Color) => {
    const relH = vy - elevation.waterLevelY;
    if (relH < 0.1) {
      out.copy(cBed);
    } else if (relH < 2.1) {
      out.copy(cBed).lerp(cBank, Math.min(1, (relH - 0.1) / 2.0));
    } else if (relH < 10) {
      out.copy(cBank).lerp(cValley, Math.min(1, (relH - 2.1) / 7.9));
    } else if (relH < 28) {
      out.copy(cValley).lerp(cHill, Math.min(1, (relH - 10) / 18));
    } else {
      out.copy(cHill).lerp(cPeak, Math.min(1, (relH - 28) / 24));
    }
  };

  const coarseSegX = 64;
  const coarseSegZ = 72;
  const coarseGeo = new THREE.PlaneGeometry(tWidth, tDepth, coarseSegX, coarseSegZ);
  coarseGeo.rotateX(-Math.PI / 2);
  coarseGeo.translate((tMinX + tMaxX) * 0.5, 0, (tMinZ + tMaxZ) * 0.5);

  const halfCellX = (tWidth / coarseSegX) * 0.65;
  const halfCellZ = (tDepth / coarseSegZ) * 0.65;
  const tPos = coarseGeo.attributes.position as THREE.BufferAttribute;
  const tCols = new Float32Array(tPos.count * 3);
  for (let i = 0; i < tPos.count; i++) {
    const vx = tPos.getX(i);
    const vz = tPos.getZ(i);
    const yc = elevation.sampleTerrainY(vx, vz);
    const yMin = Math.min(
      yc,
      elevation.sampleTerrainY(vx - halfCellX, vz),
      elevation.sampleTerrainY(vx + halfCellX, vz),
      elevation.sampleTerrainY(vx, vz - halfCellZ),
      elevation.sampleTerrainY(vx, vz + halfCellZ),
    );
    const vy = Math.max(elevation.waterLevelY - 1.9, yMin - 0.55);
    tPos.setY(i, vy);
    colorForElevation(yc, tmpCol);
    tCols[i * 3] = tmpCol.r;
    tCols[i * 3 + 1] = tmpCol.g;
    tCols[i * 3 + 2] = tmpCol.b;
  }
  coarseGeo.setAttribute('color', new THREE.BufferAttribute(tCols, 3));
  coarseGeo.computeVertexNormals();

  const coarseMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: 4,
    polygonOffsetUnits: 4,
  });
  const coarseTerrainMesh = new THREE.Mesh(coarseGeo, coarseMat);
  coarseTerrainMesh.receiveShadow = true;
  areasGroup.add(coarseTerrainMesh);

  const LOCAL_PATCH_SIZE = 420;
  const LOCAL_PATCH_SEGS = 48;
  const localTerrainGeo = new THREE.PlaneGeometry(LOCAL_PATCH_SIZE, LOCAL_PATCH_SIZE, LOCAL_PATCH_SEGS, LOCAL_PATCH_SEGS);
  localTerrainGeo.rotateX(-Math.PI / 2);
  const localCols = new Float32Array(localTerrainGeo.attributes.position.count * 3);
  localTerrainGeo.setAttribute('color', new THREE.BufferAttribute(localCols, 3));
  const localMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const localTerrainMesh = new THREE.Mesh(localTerrainGeo, localMat);
  localTerrainMesh.receiveShadow = true;
  localTerrainMesh.frustumCulled = false;
  areasGroup.add(localTerrainMesh);

  const localBaseX = new Float32Array(localTerrainGeo.attributes.position.count);
  const localBaseZ = new Float32Array(localTerrainGeo.attributes.position.count);
  {
    const lPos = localTerrainGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < lPos.count; i++) {
      localBaseX[i] = lPos.getX(i);
      localBaseZ[i] = lPos.getZ(i);
    }
  }

  let lastTerrainSnapX = NaN;
  let lastTerrainSnapZ = NaN;
  const updateLocalTerrain = (px: number, pz: number) => {
    const snapX = Math.round(px / 16) * 16;
    const snapZ = Math.round(pz / 16) * 16;
    if (snapX === lastTerrainSnapX && snapZ === lastTerrainSnapZ) return;
    lastTerrainSnapX = snapX;
    lastTerrainSnapZ = snapZ;

    const lPos = localTerrainGeo.attributes.position as THREE.BufferAttribute;
    const lCol = localTerrainGeo.attributes.color as THREE.BufferAttribute;
    const halfInner = LOCAL_PATCH_SIZE * 0.405;
    const halfOuter = LOCAL_PATCH_SIZE * 0.50;

    for (let i = 0; i < lPos.count; i++) {
      const lx = localBaseX[i];
      const lz = localBaseZ[i];
      const wx = snapX + lx;
      const wz = snapZ + lz;
      const rawY = elevation.sampleTerrainY(wx, wz);
      const edgeDist = Math.max(Math.abs(lx), Math.abs(lz));
      const inRoad = elevation.isRoadCorridor ? elevation.isRoadCorridor(wx, wz) : false;
      const innerOffset = inRoad ? -0.11 : -0.02;
      const skirtDrop =
        edgeDist > halfInner
          ? innerOffset - 2.1 * Math.min(1, (edgeDist - halfInner) / Math.max(1, halfOuter - halfInner))
          : innerOffset;
      lPos.setXYZ(i, wx, rawY + skirtDrop, wz);
      colorForElevation(rawY, tmpCol);
      lCol.setXYZ(i, tmpCol.r, tmpCol.g, tmpCol.b);
    }
    lPos.needsUpdate = true;
    lCol.needsUpdate = true;
    localTerrainGeo.computeVertexNormals();
  };

  // --- 1. PRECOMPUTE BRIDGE DECK ELEVATIONS ---
  const vehicleSegments = roadGraph.segments.filter(
    (s) => s.type !== 'footway' && s.type !== 'steps' && s.type !== 'path',
  );

  const nodeKey = (x: number, z: number) => `${Math.round(x * 2) / 2},${Math.round(z * 2) / 2}`;
  const minDeckY = elevation.waterLevelY + 3.4;
  const bridgeNodeHeights = new Map<string, number>();

  for (const [, node] of roadGraph.nodesMap) {
    if (!node.isBridge) continue;
    const rawY = elevation.sampleTerrainY(node.x, node.z);
    const touchesLandRoad = node.edges.some((e) => !e.isBridge);
    bridgeNodeHeights.set(
      node.id,
      touchesLandRoad ? Math.max(minDeckY - 0.6, rawY) : Math.max(minDeckY, rawY),
    );
  }

  for (let pass = 0; pass < 8; pass++) {
    const updates: [string, number][] = [];
    for (const [id, curH] of bridgeNodeHeights) {
      const node = roadGraph.nodesMap.get(id);
      if (!node) continue;
      const touchesLandRoad = node.edges.some((e) => !e.isBridge);
      if (touchesLandRoad) continue;
      let sum = 0;
      let cnt = 0;
      for (const edge of node.edges) {
        if (!edge.isBridge) continue;
        const nh = bridgeNodeHeights.get(edge.toId);
        if (nh !== undefined) {
          sum += nh;
          cnt++;
        }
      }
      if (cnt > 0) {
        const target = Math.max(minDeckY, Math.max(curH, sum / cnt));
        updates.push([id, target]);
      }
    }
    for (const [id, val] of updates) {
      bridgeNodeHeights.set(id, val);
    }
  }

  const getRoadEndY = (x: number, z: number, isBridge: boolean): number => {
    if (isBridge) {
      const k = nodeKey(x, z);
      const bh = bridgeNodeHeights.get(k);
      if (bh !== undefined) return bh;
    }
    return elevation.sampleTerrainY(x, z);
  };

  const bridgeCellSize = 48;
  const bridgeGrid = new Map<string, RealRoadSegment[]>();
  for (let i = 0; i < roadGraph.bridgeSegments.length; i++) {
    const b = roadGraph.bridgeSegments[i];
    const pad = b.width * 0.5 + 3.0;
    const x0 = Math.floor((Math.min(b.x1, b.x2) - pad) / bridgeCellSize);
    const x1 = Math.floor((Math.max(b.x1, b.x2) + pad) / bridgeCellSize);
    const z0 = Math.floor((Math.min(b.z1, b.z2) - pad) / bridgeCellSize);
    const z1 = Math.floor((Math.max(b.z1, b.z2) + pad) / bridgeCellSize);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gz = z0; gz <= z1; gz++) {
        const k = `${gx}_${gz}`;
        let list = bridgeGrid.get(k);
        if (!list) {
          list = [];
          bridgeGrid.set(k, list);
        }
        list.push(b);
      }
    }
  }

  const getSurfaceY = (x: number, z: number): number => {
    const gx = Math.floor(x / bridgeCellSize);
    const gz = Math.floor(z / bridgeCellSize);
    const nearbyBridges = bridgeGrid.get(`${gx}_${gz}`);
    if (nearbyBridges) {
      for (let i = 0; i < nearbyBridges.length; i++) {
        const seg = nearbyBridges[i];
        const halfW = seg.width * 0.5 + 1.4;
        const { dist, t } = pointToSegParam(x, z, seg.x1, seg.z1, seg.x2, seg.z2);
        if (dist <= halfW) {
          const y1 = getRoadEndY(seg.x1, seg.z1, true);
          const y2 = getRoadEndY(seg.x2, seg.z2, true);
          return y1 + (y2 - y1) * t + 0.28;
        }
      }
    }
    return elevation.sampleTerrainY(x, z) + 0.23;
  };

  const roadCheckCell = 64;
  const roadCheckGrid = new Map<string, RealRoadSegment[]>();
  for (let i = 0; i < vehicleSegments.length; i++) {
    const s = vehicleSegments[i];
    const pad = s.width * 0.5 + 4.5;
    const x0 = Math.floor((Math.min(s.x1, s.x2) - pad) / roadCheckCell);
    const x1 = Math.floor((Math.max(s.x1, s.x2) + pad) / roadCheckCell);
    const z0 = Math.floor((Math.min(s.z1, s.z2) - pad) / roadCheckCell);
    const z1 = Math.floor((Math.max(s.z1, s.z2) + pad) / roadCheckCell);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gz = z0; gz <= z1; gz++) {
        const k = `${gx}_${gz}`;
        let arr = roadCheckGrid.get(k);
        if (!arr) {
          arr = [];
          roadCheckGrid.set(k, arr);
        }
        arr.push(s);
      }
    }
  }

  const isClearOfAllRoads = (px: number, pz: number, extraMargin = 1.6): boolean => {
    const gx = Math.floor(px / roadCheckCell);
    const gz = Math.floor(pz / roadCheckCell);
    const list = roadCheckGrid.get(`${gx}_${gz}`);
    if (!list) return true;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const sw = s.width >= 9 ? 1.6 : 1.25;
      const minDist = s.width * 0.5 + sw + extraMargin;
      if (pointToSegDist(px, pz, s.x1, s.z1, s.x2, s.z2) < minDist) {
        return false;
      }
    }
    return true;
  };

  // --- 2. MERGED WATERWAYS & PARKS ---
  const waterPositions: number[] = [];
  const waterIndices: number[] = [];
  const parkPositions: number[] = [];
  const parkIndices: number[] = [];
  const wy = elevation.waterLevelY;

  dataset.areas.forEach((area) => {
    const kind = area[0];
    const pts = area[2];
    if (pts.length < 2) return;

    if (kind === 'river') {
      const halfW = Math.max(5.5, (area[3] && area[3] > 0 ? area[3] : 22) * 0.5);
      const bBase = waterPositions.length / 3;
      let addedPairs = 0;
      for (let i = 0; i < pts.length; i++) {
        const x = pts[i][0];
        const z = pts[i][1];
        if (x < tMinX || x > tMaxX || z < tMinZ || z > tMaxZ) continue;
        let nx = 0;
        let nz = 1;
        if (i < pts.length - 1) {
          const dx = pts[i + 1][0] - x;
          const dz = pts[i + 1][1] - z;
          const len = Math.hypot(dx, dz) || 1;
          nx = -dz / len;
          nz = dx / len;
        } else if (i > 0) {
          const dx = x - pts[i - 1][0];
          const dz = z - pts[i - 1][1];
          const len = Math.hypot(dx, dz) || 1;
          nx = -dz / len;
          nz = dx / len;
        }
        waterPositions.push(x - nx * halfW, wy, z - nz * halfW, x + nx * halfW, wy, z + nz * halfW);
        addedPairs++;
      }
      for (let i = 0; i < addedPairs - 1; i++) {
        const v = bBase + i * 2;
        waterIndices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
    } else if (kind === 'water' && pts.length >= 3) {
      const contourPts = signedArea2D(pts) < 0 ? [...pts].reverse() : pts;
      const contour = contourPts.map((p) => new THREE.Vector2(p[0], p[1]));
      const tris = THREE.ShapeUtils.triangulateShape(contour, []);
      if (tris.length > 0) {
        const base = waterPositions.length / 3;
        for (let i = 0; i < contourPts.length; i++) {
          waterPositions.push(contourPts[i][0], wy, contourPts[i][1]);
        }
        for (let t = 0; t < tris.length; t++) {
          const tri = tris[t];
          waterIndices.push(base + tri[0], base + tri[2], base + tri[1]);
        }
      }
    } else if (kind === 'park' && pts.length >= 3) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      let sumX = 0;
      let sumZ = 0;
      for (let i = 0; i < pts.length; i++) {
        if (pts[i][0] < minX) minX = pts[i][0];
        if (pts[i][0] > maxX) maxX = pts[i][0];
        if (pts[i][1] < minZ) minZ = pts[i][1];
        if (pts[i][1] > maxZ) maxZ = pts[i][1];
        sumX += pts[i][0];
        sumZ += pts[i][1];
      }
      if (maxX - minX > 110 || maxZ - minZ > 110) return;
      if (!isClearOfAllRoads(sumX / pts.length, sumZ / pts.length, 0)) return;
      const contourPts = signedArea2D(pts) < 0 ? [...pts].reverse() : pts;
      const contour = contourPts.map((p) => new THREE.Vector2(p[0], p[1]));
      const tris = THREE.ShapeUtils.triangulateShape(contour, []);
      if (tris.length > 0) {
        const pBase = parkPositions.length / 3;
        for (let i = 0; i < contourPts.length; i++) {
          const px = contourPts[i][0];
          const pz = contourPts[i][1];
          const py = elevation.sampleTerrainY(px, pz) - 0.01;
          parkPositions.push(px, py, pz);
        }
        for (let t = 0; t < tris.length; t++) {
          const tri = tris[t];
          parkIndices.push(pBase + tri[0], pBase + tri[2], pBase + tri[1]);
        }
      }
    }
  });

  const disposableGeos: THREE.BufferGeometry[] = [coarseGeo, localTerrainGeo];
  const disposableMats: THREE.Material[] = [coarseMat, localMat];
  const disposableTexs: THREE.Texture[] = [];

  if (waterPositions.length > 0) {
    const waterGeo = new THREE.BufferGeometry();
    waterGeo.setAttribute('position', new THREE.Float32BufferAttribute(waterPositions, 3));
    waterGeo.setIndex(waterIndices);
    waterGeo.computeVertexNormals();
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0369a1,
      roughness: 0.16,
      metalness: 0.28,
      side: THREE.DoubleSide,
    });
    areasGroup.add(new THREE.Mesh(waterGeo, waterMat));
    disposableGeos.push(waterGeo);
    disposableMats.push(waterMat);
  }

  if (parkPositions.length > 0) {
    const parkGeo = new THREE.BufferGeometry();
    parkGeo.setAttribute('position', new THREE.Float32BufferAttribute(parkPositions, 3));
    parkGeo.setIndex(parkIndices);
    parkGeo.computeVertexNormals();
    const parkMat = new THREE.MeshLambertMaterial({
      color: 0x457b39,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    });
    areasGroup.add(new THREE.Mesh(parkGeo, parkMat));
    disposableGeos.push(parkGeo);
    disposableMats.push(parkMat);
  }

  // --- 3. CHUNKED 220m x 220m MERGED ROAD INFRASTRUCTURE (NO BOX BUILDINGS!) ---
  const CHUNK_SIZE = 220;

  interface ChunkMeshBuffers {
    gx: number;
    gz: number;
    cx: number;
    cz: number;
    asphaltPos: number[];
    asphaltNorm: number[];
    asphaltUv: number[];
    asphaltIdx: number[];
    infraPos: number[];
    infraNorm: number[];
    infraCol: number[];
    infraIdx: number[];
  }

  const chunkMap = new Map<string, ChunkMeshBuffers>();
  const getChunk = (x: number, z: number): ChunkMeshBuffers => {
    const gx = Math.floor(x / CHUNK_SIZE);
    const gz = Math.floor(z / CHUNK_SIZE);
    const k = `${gx}_${gz}`;
    let cb = chunkMap.get(k);
    if (!cb) {
      cb = {
        gx,
        gz,
        cx: (gx + 0.5) * CHUNK_SIZE,
        cz: (gz + 0.5) * CHUNK_SIZE,
        asphaltPos: [],
        asphaltNorm: [],
        asphaltUv: [],
        asphaltIdx: [],
        infraPos: [],
        infraNorm: [],
        infraCol: [],
        infraIdx: [],
      };
      chunkMap.set(k, cb);
    }
    return cb;
  };

  const nodeMaxWidth = new Map<
    string,
    { x: number; z: number; maxW: number; deg: number; isBridge: boolean }
  >();
  const registerNodeW = (x: number, z: number, width: number, isBridge: boolean) => {
    const k = nodeKey(x, z);
    const prev = nodeMaxWidth.get(k);
    if (prev) {
      prev.maxW = Math.max(prev.maxW, width);
      prev.deg++;
      if (isBridge) prev.isBridge = true;
    } else {
      nodeMaxWidth.set(k, { x, z, maxW: width, deg: 1, isBridge });
    }
  };

  const classYOffset = (seg: { width: number; isBridge?: boolean; type: string }) => {
    if (seg.isBridge) return 0.28;
    if (seg.width >= 11) return 0.25;
    if (seg.width >= 8.5) return 0.23;
    if (seg.type === 'service' || seg.type === 'living_street') return 0.20;
    return 0.22;
  };

  const SIDEWALK_COL = new THREE.Color(0xb8bcc2);
  const MARKING_COL = new THREE.Color(0xedd264);
  const BRIDGE_COL = new THREE.Color(0xc8cdd4);

  const pushInfraQuad = (
    cb: ChunkMeshBuffers,
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
    x3: number, y3: number, z3: number,
    nx: number, ny: number, nz: number,
    col: THREE.Color,
  ) => {
    const b = cb.infraPos.length / 3;
    cb.infraPos.push(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3);
    cb.infraNorm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
    for (let i = 0; i < 4; i++) {
      cb.infraCol.push(col.r, col.g, col.b);
    }
    cb.infraIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  };

  vehicleSegments.forEach((seg) => {
    const dx = seg.x2 - seg.x1;
    const dz = seg.z2 - seg.z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.35) return;

    registerNodeW(seg.x1, seg.z1, seg.width, Boolean(seg.isBridge));
    registerNodeW(seg.x2, seg.z2, seg.width, Boolean(seg.isBridge));

    const cb = getChunk((seg.x1 + seg.x2) * 0.5, (seg.z1 + seg.z2) * 0.5);
    const nx = -dz / len;
    const nz = dx / len;
    const halfW = seg.width * 0.5;
    const swWidth = seg.width >= 9 ? 1.5 : 1.15;
    const sidewalkHalfW = halfW + swWidth;
    const cyOff = classYOffset(seg);
    const syOff = seg.isBridge ? 0.16 : 0.14;

    const endY1 = getRoadEndY(seg.x1, seg.z1, Boolean(seg.isBridge));
    const endY2 = getRoadEndY(seg.x2, seg.z2, Boolean(seg.isBridge));

    let maxDev = 0;
    if (!seg.isBridge && len > 14) {
      for (const st of [0.25, 0.5, 0.75]) {
        const sy = elevation.sampleTerrainY(seg.x1 + dx * st, seg.z1 + dz * st);
        const ly = endY1 + (endY2 - endY1) * st;
        const d = Math.abs(sy - ly);
        if (d > maxDev) maxDev = d;
      }
    }
    const slopeDiff = Math.abs(endY2 - endY1);

    let subSteps = 1;
    if (seg.isBridge) {
      subSteps = Math.max(1, Math.min(4, Math.ceil(len / 28)));
    } else if (len > 14 && (maxDev >= 0.08 || slopeDiff >= 0.45)) {
      const stepLen = maxDev >= 0.4 || slopeDiff >= 1.8 ? 14 : 24;
      subSteps = Math.max(2, Math.min(8, Math.ceil(len / stepLen)));
    }

    const aBase = cb.asphaltPos.length / 3;
    const sBase = cb.infraPos.length / 3;

    for (let s = 0; s <= subSteps; s++) {
      const t = s / subSteps;
      const cx = seg.x1 + dx * t;
      const cz = seg.z1 + dz * t;
      const groundY = seg.isBridge
        ? endY1 + (endY2 - endY1) * t
        : elevation.sampleTerrainY(cx, cz);

      const ay = groundY + cyOff;
      const sy = groundY + syOff;
      const vUv = (len * t) / 5.0;

      cb.asphaltPos.push(cx - nx * halfW, ay, cz - nz * halfW, cx + nx * halfW, ay, cz + nz * halfW);
      cb.asphaltNorm.push(0, 1, 0, 0, 1, 0);
      cb.asphaltUv.push(0, vUv, 1, vUv);

      cb.infraPos.push(
        cx - nx * sidewalkHalfW, sy, cz - nz * sidewalkHalfW,
        cx + nx * sidewalkHalfW, sy, cz + nz * sidewalkHalfW,
      );
      cb.infraNorm.push(0, 1, 0, 0, 1, 0);
      cb.infraCol.push(
        SIDEWALK_COL.r, SIDEWALK_COL.g, SIDEWALK_COL.b,
        SIDEWALK_COL.r, SIDEWALK_COL.g, SIDEWALK_COL.b,
      );
    }

    for (let s = 0; s < subSteps; s++) {
      const v0 = aBase + s * 2;
      cb.asphaltIdx.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);
      const sv0 = sBase + s * 2;
      cb.infraIdx.push(sv0, sv0 + 1, sv0 + 2, sv0 + 1, sv0 + 3, sv0 + 2);
    }

    if (seg.width >= 6.2 && len >= 10) {
      const inset = Math.min(3.5, len * 0.16);
      const usableLen = Math.max(0, len - inset * 2);
      const period = 6.8;
      const count = usableLen >= 2.6 ? Math.max(1, Math.floor(usableLen / period)) : 0;
      const mxHalf = seg.width >= 9 ? 0.095 : 0.075;

      for (let d = 0; d < count; d++) {
        const d0 = inset + d * period;
        const d1 = Math.min(len - inset, d0 + 3.0);
        if (d1 - d0 < 1.0) continue;
        const t0 = d0 / len;
        const t1 = d1 / len;
        const ax = seg.x1 + dx * t0;
        const az = seg.z1 + dz * t0;
        const bx = seg.x1 + dx * t1;
        const bz = seg.z1 + dz * t1;
        const ay0 = (seg.isBridge ? endY1 + (endY2 - endY1) * t0 : elevation.sampleTerrainY(ax, az)) + cyOff + 0.036;
        const by0 = (seg.isBridge ? endY1 + (endY2 - endY1) * t1 : elevation.sampleTerrainY(bx, bz)) + cyOff + 0.036;

        pushInfraQuad(
          cb,
          ax - nx * mxHalf, ay0, az - nz * mxHalf,
          ax + nx * mxHalf, ay0, az + nz * mxHalf,
          bx - nx * mxHalf, by0, bz - nz * mxHalf,
          bx + nx * mxHalf, by0, bz + nz * mxHalf,
          0, 1, 0,
          MARKING_COL,
        );
      }
    }

    if (seg.isBridge) {
      const y1 = endY1 + 0.16;
      const y2 = endY2 + 0.16;
      const railH = 1.05;
      const deckThick = 0.65;

      pushInfraQuad(
        cb,
        seg.x1 - nx * halfW, y1 - deckThick, seg.z1 - nz * halfW,
        seg.x2 - nx * halfW, y2 - deckThick, seg.z2 - nz * halfW,
        seg.x1 - nx * halfW, y1 + railH, seg.z1 - nz * halfW,
        seg.x2 - nx * halfW, y2 + railH, seg.z2 - nz * halfW,
        -nx, 0, -nz,
        BRIDGE_COL,
      );
      pushInfraQuad(
        cb,
        seg.x2 - nx * halfW, y2 - deckThick, seg.z2 - nz * halfW,
        seg.x1 - nx * halfW, y1 - deckThick, seg.z1 - nz * halfW,
        seg.x2 - nx * halfW, y2 + railH, seg.z2 - nz * halfW,
        seg.x1 - nx * halfW, y1 + railH, seg.z1 - nz * halfW,
        nx, 0, nz,
        BRIDGE_COL,
      );
      pushInfraQuad(
        cb,
        seg.x2 + nx * halfW, y2 - deckThick, seg.z2 + nz * halfW,
        seg.x1 + nx * halfW, y1 - deckThick, seg.z1 + nz * halfW,
        seg.x2 + nx * halfW, y2 + railH, seg.z2 + nz * halfW,
        seg.x1 + nx * halfW, y1 + railH, seg.z1 + nz * halfW,
        nx, 0, nz,
        BRIDGE_COL,
      );
      pushInfraQuad(
        cb,
        seg.x1 + nx * halfW, y1 - deckThick, seg.z1 + nz * halfW,
        seg.x2 + nx * halfW, y2 - deckThick, seg.z2 + nz * halfW,
        seg.x1 + nx * halfW, y1 + railH, seg.z1 + nz * halfW,
        seg.x2 + nx * halfW, y2 + railH, seg.z2 + nz * halfW,
        -nx, 0, -nz,
        BRIDGE_COL,
      );
      pushInfraQuad(
        cb,
        seg.x1 - nx * (halfW + 0.4), y1 - deckThick, seg.z1 - nz * (halfW + 0.4),
        seg.x2 - nx * (halfW + 0.4), y2 - deckThick, seg.z2 - nz * (halfW + 0.4),
        seg.x1 + nx * (halfW + 0.4), y1 - deckThick, seg.z1 + nz * (halfW + 0.4),
        seg.x2 + nx * (halfW + 0.4), y2 - deckThick, seg.z2 + nz * (halfW + 0.4),
        0, -1, 0,
        BRIDGE_COL,
      );

      const pierCount = Math.max(1, Math.floor(len / 26));
      for (let p = 0; p < pierCount; p++) {
        const ptT = (p + 0.5) / pierCount;
        const px = seg.x1 + dx * ptT;
        const pz = seg.z1 + dz * ptT;
        const topP = y1 + (y2 - y1) * ptT - deckThick;
        const botP = Math.min(wy - 4.0, elevation.sampleTerrainY(px, pz) - 2.0);
        if (topP - botP < 0.8) continue;

        for (const side of [-0.55, 0.55]) {
          const cxP = px + nx * (halfW * side);
          const czP = pz + nz * (halfW * side);
          const rP = 0.55;
          const pBase = cb.infraPos.length / 3;
          cb.infraPos.push(
            cxP - rP, botP, czP - rP,
            cxP + rP, botP, czP - rP,
            cxP + rP, botP, czP + rP,
            cxP - rP, botP, czP + rP,
            cxP - rP, topP, czP - rP,
            cxP + rP, topP, czP - rP,
            cxP + rP, topP, czP + rP,
            cxP - rP, topP, czP + rP,
          );
          for (let k = 0; k < 8; k++) {
            cb.infraNorm.push(0, 0.5, 0.5);
            cb.infraCol.push(BRIDGE_COL.r, BRIDGE_COL.g, BRIDGE_COL.b);
          }
          cb.infraIdx.push(
            pBase, pBase + 1, pBase + 5, pBase, pBase + 5, pBase + 4,
            pBase + 1, pBase + 2, pBase + 6, pBase + 1, pBase + 6, pBase + 5,
            pBase + 2, pBase + 3, pBase + 7, pBase + 2, pBase + 7, pBase + 6,
            pBase + 3, pBase + 0, pBase + 4, pBase + 3, pBase + 4, pBase + 7,
          );
        }
      }
    }
  });

  const DISC_SIDES = 10;
  nodeMaxWidth.forEach((info) => {
    if (info.deg < 3) return;
    const cb = getChunk(info.x, info.z);
    const r = Math.min(info.maxW * 0.5, 4.8);
    const swR = r + 1.25;
    const groundY = getRoadEndY(info.x, info.z, info.isBridge);
    const ay = groundY + (info.isBridge ? 0.282 : 0.255);
    const sy = groundY + (info.isBridge ? 0.162 : 0.142);

    const aCenter = cb.asphaltPos.length / 3;
    cb.asphaltPos.push(info.x, ay, info.z);
    cb.asphaltNorm.push(0, 1, 0);
    cb.asphaltUv.push(0.5, 0.5);
    for (let k = 0; k < DISC_SIDES; k++) {
      const ang = (k / DISC_SIDES) * Math.PI * 2;
      cb.asphaltPos.push(info.x + Math.cos(ang) * r, ay, info.z + Math.sin(ang) * r);
      cb.asphaltNorm.push(0, 1, 0);
      cb.asphaltUv.push(0.5 + Math.cos(ang) * 0.5, 0.5 + Math.sin(ang) * 0.5);
    }
    for (let k = 0; k < DISC_SIDES; k++) {
      const next = (k + 1) % DISC_SIDES;
      cb.asphaltIdx.push(aCenter, aCenter + 1 + next, aCenter + 1 + k);
    }

    const sCenter = cb.infraPos.length / 3;
    cb.infraPos.push(info.x, sy, info.z);
    cb.infraNorm.push(0, 1, 0);
    cb.infraCol.push(SIDEWALK_COL.r, SIDEWALK_COL.g, SIDEWALK_COL.b);
    for (let k = 0; k < DISC_SIDES; k++) {
      const ang = (k / DISC_SIDES) * Math.PI * 2;
      cb.infraPos.push(info.x + Math.cos(ang) * swR, sy, info.z + Math.sin(ang) * swR);
      cb.infraNorm.push(0, 1, 0);
      cb.infraCol.push(SIDEWALK_COL.r, SIDEWALK_COL.g, SIDEWALK_COL.b);
    }
    for (let k = 0; k < DISC_SIDES; k++) {
      const next = (k + 1) % DISC_SIDES;
      cb.infraIdx.push(sCenter, sCenter + 1 + next, sCenter + 1 + k);
    }
  });

  const asphaltTex = createAsphaltTexture();
  disposableTexs.push(asphaltTex);
  const sharedAsphaltMat = new THREE.MeshLambertMaterial({
    map: asphaltTex,
    color: 0xffffff,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const sharedInfraMaterial = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.FrontSide,
  });
  disposableMats.push(sharedAsphaltMat, sharedInfraMaterial);

  interface ChunkRuntimeRef {
    group: THREE.Group;
    cx: number;
    cz: number;
  }
  const chunkRefs: ChunkRuntimeRef[] = [];

  chunkMap.forEach((cb) => {
    const chunkGroup = new THREE.Group();

    if (cb.infraPos.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(cb.infraPos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(cb.infraNorm, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(cb.infraCol, 3));
      geo.setIndex(cb.infraIdx);
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, sharedInfraMaterial);
      mesh.receiveShadow = true;
      chunkGroup.add(mesh);
      disposableGeos.push(geo);
    }

    if (cb.asphaltPos.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(cb.asphaltPos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(cb.asphaltNorm, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(cb.asphaltUv, 2));
      geo.setIndex(cb.asphaltIdx);
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, sharedAsphaltMat);
      mesh.receiveShadow = true;
      chunkGroup.add(mesh);
      disposableGeos.push(geo);
    }

    if (chunkGroup.children.length > 0) {
      roadsGroup.add(chunkGroup);
      chunkRefs.push({ group: chunkGroup, cx: cb.cx, cz: cb.cz });
    }
  });

  // --- 4. URBAN TREES (Low-poly instanced + short-radius & count-capped culling) ---
  const treePositions: [number, number][] = [];
  const treeGrid = new Map<string, [number, number][]>();
  let relocatedPropsCount = 0;

  const tryAddTree = (tx: number, tz: number) => {
    if (tx < bounds.minX + 20 || tx > bounds.maxX - 20 || tz < bounds.minZ + 20 || tz > bounds.maxZ - 20) return;
    if (
      !isClearOfAllRoads(tx, tz, 2.2) ||
      collisionSystem.checkCircle(tx, tz, 2.2) ||
      collisionSystem.isInsideRiverWater(tx, tz)
    ) {
      relocatedPropsCount++;
      return;
    }
    const gx = Math.floor(tx / 16);
    const gz = Math.floor(tz / 16);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = treeGrid.get(`${gx + dx}_${gz + dz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          if (Math.hypot(list[i][0] - tx, list[i][1] - tz) < 10.0) return;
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
  };

  (dataset.trees ?? []).forEach(([x, z]) => tryAddTree(x, z));
  dataset.areas
    .filter((a) => a[0] === 'park' || a[0] === 'wood' || a[0] === 'scrub')
    .forEach((a) => {
      for (let i = 0; i < a[2].length; i += 2) {
        tryAddTree(a[2][i][0], a[2][i][1]);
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
      tryAddTree(mx + nx * offset, mz + nz * offset);
    });

  const treeTrunkNonIdx = new THREE.CylinderGeometry(0.10, 0.16, 2.2, 5).toNonIndexed();
  treeTrunkNonIdx.translate(0, 1.1, 0);
  const treeCrownLowerNonIdx = new THREE.IcosahedronGeometry(1.12, 0).toNonIndexed();
  treeCrownLowerNonIdx.scale(1.06, 0.82, 1.06);
  treeCrownLowerNonIdx.translate(0, 2.75, 0);
  const treeCrownUpperNonIdx = new THREE.IcosahedronGeometry(0.74, 0).toNonIndexed();
  treeCrownUpperNonIdx.scale(1.04, 0.85, 1.04);
  treeCrownUpperNonIdx.translate(0.12, 3.45, -0.08);

  const trunkArr = Array.from(treeTrunkNonIdx.attributes.position.array);
  const crownLowArr = Array.from(treeCrownLowerNonIdx.attributes.position.array);
  const crownUpArr = Array.from(treeCrownUpperNonIdx.attributes.position.array);
  const trunkVerts = trunkArr.length / 3;
  const crownLowVerts = crownLowArr.length / 3;
  const crownUpVerts = crownUpArr.length / 3;

  const treeColors = new Float32Array((trunkVerts + crownLowVerts + crownUpVerts) * 3);
  for (let i = 0; i < trunkVerts; i++) {
    treeColors[i * 3] = 0.39;
    treeColors[i * 3 + 1] = 0.26;
    treeColors[i * 3 + 2] = 0.16;
  }
  for (let i = trunkVerts; i < trunkVerts + crownLowVerts; i++) {
    treeColors[i * 3] = 0.2;
    treeColors[i * 3 + 1] = 0.48;
    treeColors[i * 3 + 2] = 0.19;
  }
  for (let i = trunkVerts + crownLowVerts; i < trunkVerts + crownLowVerts + crownUpVerts; i++) {
    treeColors[i * 3] = 0.26;
    treeColors[i * 3 + 1] = 0.56;
    treeColors[i * 3 + 2] = 0.22;
  }

  const combinedTreeGeo = new THREE.BufferGeometry();
  combinedTreeGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([...trunkArr, ...crownLowArr, ...crownUpArr], 3),
  );
  combinedTreeGeo.setAttribute('color', new THREE.BufferAttribute(treeColors, 3));
  combinedTreeGeo.computeVertexNormals();
  treeTrunkNonIdx.dispose();
  treeCrownLowerNonIdx.dispose();
  treeCrownUpperNonIdx.dispose();

  const treeMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
  });
  disposableGeos.push(combinedTreeGeo);
  disposableMats.push(treeMat);

  const treeTotal = treePositions.length;
  const treeYArr = new Float32Array(treeTotal);
  const treeScaleArr = new Float32Array(treeTotal);
  const treeRotArr = new Float32Array(treeTotal);
  for (let i = 0; i < treeTotal; i++) {
    const [tx, tz] = treePositions[i];
    treeYArr[i] = elevation.sampleTerrainY(tx, tz) - 0.15;
    treeScaleArr[i] = 0.78 + ((i * 17) % 8) * 0.05;
    treeRotArr[i] = ((i * 73) % 360) * (Math.PI / 180);
  }

  const MAX_TREE_INSTANCES = 260;
  const treePoolCapacity = Math.max(1, Math.min(MAX_TREE_INSTANCES, treeTotal));
  const treesMesh = new THREE.InstancedMesh(combinedTreeGeo, treeMat, treePoolCapacity);
  treesMesh.castShadow = false;
  treesMesh.receiveShadow = false;
  treesMesh.frustumCulled = false;
  const dummy = new THREE.Object3D();
  treesMesh.count = 0;
  rootGroup.add(treesMesh);

  let lastTreePx = NaN;
  let lastTreePz = NaN;
  let lastTreeRad = -1;
  let lastTreeCap = -1;
  const updateVisibleTrees = (px: number, pz: number, radius: number, maxCap: number) => {
    const cap = Math.min(treePoolCapacity, Math.max(0, maxCap));
    if (treeTotal === 0 || cap === 0) {
      treesMesh.count = 0;
      return;
    }
    if (
      radius === lastTreeRad &&
      cap === lastTreeCap &&
      Math.hypot(px - lastTreePx, pz - lastTreePz) < 14
    ) {
      return;
    }
    lastTreePx = px;
    lastTreePz = pz;
    lastTreeRad = radius;
    lastTreeCap = cap;

    const rSq = radius * radius;
    let count = 0;
    for (let i = 0; i < treeTotal; i++) {
      const [tx, tz] = treePositions[i];
      const dx = tx - px;
      const dz = tz - pz;
      if (dx * dx + dz * dz > rSq) continue;
      dummy.position.set(tx, treeYArr[i], tz);
      const sc = treeScaleArr[i];
      dummy.scale.set(sc, sc, sc);
      dummy.rotation.y = treeRotArr[i];
      dummy.updateMatrix();
      treesMesh.setMatrixAt(count++, dummy.matrix);
      if (count >= cap) break;
    }
    treesMesh.count = count;
    treesMesh.instanceMatrix.needsUpdate = true;
  };

  // --- 5. DEPÓSITO SÃO JORGE (VISTA ALEGRE) & VALIDATED SPAWN ---
  const clearSpawn = roadGraph.findClearRoadSpawn(1.7, 3.0, (x, z, r) => {
    if (collisionSystem.checkCircle(x, z, r) || collisionSystem.isInsideRiverWater(x, z)) return true;
    for (let i = 0; i < treePositions.length; i++) {
      if (Math.hypot(treePositions[i][0] - x, treePositions[i][1] - z) < r + 1.4) return true;
    }
    return false;
  });

  const depotPos = {
    x: clearSpawn.x,
    z: clearSpawn.z,
    yaw: clearSpawn.yaw,
    streetName: clearSpawn.streetName || 'Vista Alegre',
  };
  const spawnPos = { ...depotPos };

  // Guarantee zero buildings overlap the final validated spawn radius
  collisionSystem.pruneClearanceZone(spawnPos.x, spawnPos.z, 13.5);

  const depotY = getSurfaceY(depotPos.x, depotPos.z);
  const depotMarkerGroup = new THREE.Group();
  depotMarkerGroup.position.set(depotPos.x, depotY + 0.06, depotPos.z);

  const ringGeo = new THREE.RingGeometry(1.38, 1.72, 24);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x0ea5e9,
    transparent: true,
    opacity: 0.68,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const bayRing = new THREE.Mesh(ringGeo, ringMat);
  bayRing.rotation.x = -Math.PI / 2;
  depotMarkerGroup.add(bayRing);
  disposableGeos.push(ringGeo);
  disposableMats.push(ringMat);

  const rightX = Math.cos(depotPos.yaw);
  const rightZ = -Math.sin(depotPos.yaw);
  const candDist = clearSpawn.width * 0.5 + 2.4;
  for (const side of [1, -1]) {
    const tx = depotPos.x + rightX * candDist * side;
    const tz = depotPos.z + rightZ * candDist * side;
    if (isClearOfAllRoads(tx, tz, 0.5) && !collisionSystem.checkCircle(tx, tz, 0.9)) {
      const signY = elevation.sampleTerrainY(tx, tz) - depotY;
      const poleGeo = new THREE.CylinderGeometry(0.06, 0.08, 2.3, 6);
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.5, metalness: 0.4 });
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(tx - depotPos.x, signY + 1.15, tz - depotPos.z);
      depotMarkerGroup.add(pole);

      const plaqueGeo = new THREE.BoxGeometry(1.15, 0.42, 0.14);
      const plaqueMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.45 });
      const plaque = new THREE.Mesh(plaqueGeo, plaqueMat);
      plaque.position.set(tx - depotPos.x, signY + 2.35, tz - depotPos.z);
      plaque.rotation.y = depotPos.yaw;
      depotMarkerGroup.add(plaque);
      disposableGeos.push(poleGeo, plaqueGeo);
      disposableMats.push(poleMat, plaqueMat);
      break;
    } else {
      relocatedPropsCount++;
    }
  }
  rootGroup.add(depotMarkerGroup);

  // --- 6. REAL POIs ACROSS VISTA ALEGRE & CENTRO BARRA MANSA ---
  const findNearestMainPoint = (pattern: string, fallbackX: number, fallbackZ: number) => {
    const seg = roadGraph.mainSegments.find((s) =>
      s.name.toLowerCase().includes(pattern.toLowerCase()),
    );
    if (seg) {
      return {
        x: Number(((seg.x1 + seg.x2) * 0.5).toFixed(1)),
        z: Number(((seg.z1 + seg.z2) * 0.5).toFixed(1)),
      };
    }
    const n = roadGraph.getNearestNode(fallbackX, fallbackZ, true);
    return n ? { x: n.x, z: n.z } : { x: fallbackX, z: fallbackZ };
  };

  const gasPt = findNearestMainPoint('Beira Rio', -120, 320);
  const workshopPt = findNearestMainPoint('São Pedro', 320, 120);
  const wholesalePt = findNearestMainPoint('Joaquim Leite', 1800, 2600);
  const centroGasPt = findNearestMainPoint('Domingos Mariano', 1550, 2450);

  const realPois: WorldPOI[] = [
    {
      id: 'poi_depot',
      type: 'depot',
      name: 'Depósito São Jorge (Vista Alegre)',
      district: 'jardim',
      x: depotPos.x,
      z: depotPos.z,
      radius: 14,
    },
    {
      id: 'poi_gas_1',
      type: 'gas_station',
      name: 'Posto Vista Alegre',
      district: 'vila_nova',
      x: gasPt.x,
      z: gasPt.z,
      radius: 12,
    },
    {
      id: 'poi_gas_2',
      type: 'gas_station',
      name: 'Posto Centro Barra Mansa',
      district: 'centro',
      x: centroGasPt.x,
      z: centroGasPt.z,
      radius: 12,
    },
    {
      id: 'poi_workshop_1',
      type: 'workshop',
      name: 'Oficina São Pedro',
      district: 'industrial',
      x: workshopPt.x,
      z: workshopPt.z,
      radius: 12,
    },
    {
      id: 'poi_wholesale',
      type: 'wholesale',
      name: 'Atacadão Barra Mansa Centro',
      district: 'centro',
      x: wholesalePt.x,
      z: wholesalePt.z,
      radius: 13,
    },
  ];

  const poiRingGeo = new THREE.RingGeometry(1.5, 1.85, 24);
  disposableGeos.push(poiRingGeo);
  [
    { pt: gasPt, color: 0x22c55e },
    { pt: centroGasPt, color: 0x22c55e },
    { pt: workshopPt, color: 0xeab308 },
    { pt: wholesalePt, color: 0x3b82f6 },
  ].forEach(({ pt, color }) => {
    const py = getSurfaceY(pt.x, pt.z) + 0.05;
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(poiRingGeo, mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pt.x, py, pt.z);
    rootGroup.add(ring);
    disposableMats.push(mat);
  });

  // --- 7. REAL CUSTOMER DELIVERY HOUSES (Curbside drop points clear of GLB bodies) ---
  const validBuildings = collisionSystem.validBuildings;
  const depotNode = roadGraph.getNearestNode(depotPos.x, depotPos.z, true);
  const osmPois = dataset.pois ?? [];

  const nearVistaAlegre = validBuildings.filter(
    (b) => Math.hypot(b.centerX - depotPos.x, b.centerZ - depotPos.z) <= 520,
  );
  const midCity = validBuildings.filter((b) => {
    const d = Math.hypot(b.centerX - depotPos.x, b.centerZ - depotPos.z);
    return d > 520 && d <= 1650;
  });
  const centroArea = validBuildings.filter((b) => b.centerZ > 1650);

  const sampledCandidates = [
    ...candidateSample(nearVistaAlegre, 30),
    ...candidateSample(midCity, 18),
    ...candidateSample(centroArea, 24),
  ];

  const customers: RealCustomerHouse[] = [];

  sampledCandidates.forEach((b, idx) => {
    const proj = roadGraph.projectToNearestSegment(b.centerX, b.centerZ, true);
    if (!proj || !depotNode || proj.dist < 5.5 || proj.dist > 34) return;
    const nearestNode = roadGraph.nodesMap.get(proj.startNodeId);
    if (!nearestNode) return;

    const routeCheck = roadGraph.findPath(depotNode.id, nearestNode.id);
    if (routeCheck.length === 0) return;

    let crossesBridge = false;
    for (let r = 0; r < routeCheck.length; r++) {
      if (roadGraph.nodesMap.get(routeCheck[r])?.isBridge) {
        crossesBridge = true;
        break;
      }
    }

    const streetName =
      b.addrStreet ||
      proj.seg.name ||
      roadGraph.getStreetNameAt(proj.px, proj.pz) ||
      depotPos.streetName;

    let clientName = CLIENT_FIRST_NAMES[customers.length % CLIENT_FIRST_NAMES.length];
    for (let pi = 0; pi < osmPois.length; pi++) {
      if (Math.hypot(osmPois[pi][2] - b.centerX, osmPois[pi][3] - b.centerZ) < 28) {
        clientName = osmPois[pi][0];
        break;
      }
    }

    const doorNumber = b.doorNumber;
    const toBldgX = b.centerX - proj.px;
    const toBldgZ = b.centerZ - proj.pz;
    const toBldgLen = Math.hypot(toBldgX, toBldgZ) || 1;
    const normX = toBldgX / toBldgLen;
    const normZ = toBldgZ / toBldgLen;
    const curbOffset = proj.seg.width * 0.5 + 1.15;
    let dropX = proj.px + normX * curbOffset;
    let dropZ = proj.pz + normZ * curbOffset;

    if (collisionSystem.checkCircle(dropX, dropZ, 1.0)) {
      dropX = proj.px + normX * (proj.seg.width * 0.5 + 0.35);
      dropZ = proj.pz + normZ * (proj.seg.width * 0.5 + 0.35);
    }
    if (collisionSystem.checkCircle(dropX, dropZ, 0.8) || collisionSystem.isInsideRiverWater(dropX, dropZ)) {
      return;
    }

    const distInfo = getBarraMansaDistrictInfo(b.centerX, b.centerZ);

    customers.push({
      id: `real_cust_${idx}`,
      buildingId: b.id,
      clientName,
      streetName,
      doorNumber,
      address: `${streetName}, ${doorNumber}`,
      district: distInfo.district,
      districtLabel: distInfo.label,
      dropX: Number(dropX.toFixed(2)),
      dropZ: Number(dropZ.toFixed(2)),
      accessNodeId: nearestNode.id,
      crossesBridge,
    });
  });

  // --- 8. MOUNT 100% CC0 GLB HOUSES & SHOPS (ZERO BOX FALLBACK!) ---
  const glbLibrary: GlbInstancedCityHandle = await buildGlbInstancedCity(
    validBuildings,
    sharedGlbLoader,
  );
  buildingsGroup.add(glbLibrary.group);

  const corridorDiag = collisionSystem.measureCorridorDiagnostics(
    roadGraph.segments,
    spawnPos.x,
    spawnPos.z,
    2.0,
  );
  console.log(
    `[RealCityDiagnostics] glbBuildings=${validBuildings.length} glbProtos=${glbLibrary.loadedPrototypeIds.length} failed=${glbLibrary.failedPrototypeIds.length} nearCorridor(<2m)=${corridorDiag.buildingsNearCorridor} spawnNearestBldg=${corridorDiag.spawnNearestBldgDist}m chunks=${chunkRefs.length} bridges=${roadGraph.bridgeSegments.length} elev=${elevation.source} trees=${treePositions.length}`,
  );

  let visibleChunks = chunkRefs.length;
  let visibleGlbInstances = 0;

  const updateCulling = (
    px: number,
    pz: number,
    maxDist = 225,
    buildingDist = 200,
    treeRadius = 155,
    maxTrees = 155,
    maxBuildings = 75,
    camPosX?: number,
    camPosZ?: number,
    camFwdX?: number,
    camFwdZ?: number,
  ) => {
    let vis = 0;
    const pad = CHUNK_SIZE * 0.56;
    const roadDistSq = (maxDist + pad) ** 2;
    for (let i = 0; i < chunkRefs.length; i++) {
      const ch = chunkRefs[i];
      const dx = ch.cx - px;
      const dz = ch.cz - pz;
      const showRoad = dx * dx + dz * dz <= roadDistSq;
      ch.group.visible = showRoad;
      if (showRoad) vis++;
    }
    visibleChunks = vis;
    builtSceneRef.visibleChunks = vis;

    visibleGlbInstances = glbLibrary.updateVisible(
      px,
      pz,
      buildingDist,
      maxBuildings,
      camPosX,
      camPosZ,
      camFwdX,
      camFwdZ,
    );
    builtSceneRef.visibleGlbInstances = visibleGlbInstances;

    updateLocalTerrain(px, pz);
    updateVisibleTrees(px, pz, treeRadius, maxTrees);
  };

  const dispose = () => {
    glbLibrary.dispose();
    for (let i = 0; i < disposableGeos.length; i++) {
      disposableGeos[i].dispose();
    }
    for (let i = 0; i < disposableMats.length; i++) {
      disposableMats[i].dispose();
    }
    for (let i = 0; i < disposableTexs.length; i++) {
      disposableTexs[i].dispose();
    }
    treesMesh.dispose();
  };

  const drawCallsEstimate =
    Math.min(8, chunkRefs.length) * 2 +
    Math.min(18, glbLibrary.loadedPrototypeIds.length) +
    (waterPositions.length > 0 ? 1 : 0) +
    (parkPositions.length > 0 ? 1 : 0) +
    5;

  const builtSceneRef: BuiltRealCityScene = {
    rootGroup,
    roadsGroup,
    buildingsGroup,
    areasGroup,
    treesMesh,
    treePositions,
    relocatedPropsCount,
    customers,
    reachableCustomersCount: customers.length,
    totalCandidateCustomersCount: sampledCandidates.length,
    depotPos,
    spawnPos,
    realPois,
    drawCallsEstimate,
    visibleChunks,
    totalChunks: chunkRefs.length,
    visibleGlbInstances,
    loadedGlbPrototypes: glbLibrary.loadedPrototypeIds.length,
    failedGlbPrototypes: glbLibrary.failedPrototypeIds.length,
    buildingsNearCorridor: corridorDiag.buildingsNearCorridor,
    spawnNearestBldgDist: corridorDiag.spawnNearestBldgDist,
    getSurfaceY,
    updateCulling,
    dispose,
  };

  updateCulling(spawnPos.x, spawnPos.z, 225, 200, 155, 155, 75);
  return builtSceneRef;
}

function candidateSample<T>(arr: T[], maxCount: number): T[] {
  if (arr.length <= maxCount) return arr;
  const step = Math.max(1, Math.floor(arr.length / maxCount));
  const result: T[] = [];
  for (let i = 0; i < arr.length && result.length < maxCount; i += step) {
    result.push(arr[i]);
  }
  return result;
}
